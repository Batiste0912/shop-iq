import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { addProduct, updateUserOwnerName, upsertMerchantForUser } from '../../db/repositories.ts';
import { getAuthenticatedSession } from '../../auth/authService.ts';

type Lang = 'en' | 'fr';

const ONBOARDING_MESSAGES: Record<string, Record<Lang, string>> = {
  authRequired: {
    en: 'Authentication required',
    fr: 'Authentification requise',
  },
  nameRequired: {
    en: 'Validation error: shop name is required',
    fr: 'Erreur de validation : le nom du commerce est requis',
  },
  productsArray: {
    en: 'Validation error: products must be an array',
    fr: 'Erreur de validation : le champ produits doit être un tableau',
  },
  invalidProductItem: {
    en: 'Validation error: each product must be an object',
    fr: 'Erreur de validation : chaque produit doit être un objet valide',
  },
  invalidProductPrice: {
    en: 'Validation error: product price must be a finite non-negative number',
    fr: 'Erreur de validation : le prix du produit doit être un nombre valide supérieur ou égal à 0',
  },
  invalidProductCost: {
    en: 'Validation error: product cost must be a finite non-negative number',
    fr: 'Erreur de validation : le coût du produit doit être un nombre valide supérieur ou égal à 0',
  },
  invalidProductStock: {
    en: 'Validation error: product stock must be a finite non-negative number',
    fr: 'Erreur de validation : le stock du produit doit être un nombre valide supérieur ou égal à 0',
  },
  invalidProductThreshold: {
    en: 'Validation error: product threshold must be a finite non-negative number',
    fr: 'Erreur de validation : le seuil du produit doit être un nombre valide supérieur ou égal à 0',
  },
};

function resolveLang(req: http.IncomingMessage, url: URL, body?: any): Lang {
  const queryLang = url.searchParams.get('lang');
  const bodyLang = body && typeof body === 'object' && typeof body.lang === 'string' ? body.lang : undefined;
  const headerLang = typeof req.headers['accept-language'] === 'string' ? req.headers['accept-language'] : undefined;

  for (const candidate of [queryLang, bodyLang]) {
    if (!candidate) continue;
    const normalized = candidate.trim().toLowerCase();
    if (normalized.startsWith('fr')) return 'fr';
    if (normalized.startsWith('en')) return 'en';
  }

  if (headerLang) {
    for (const part of headerLang.split(',')) {
      const tag = part.split(';')[0]?.trim().toLowerCase() ?? '';
      if (tag.startsWith('fr')) return 'fr';
      if (tag.startsWith('en')) return 'en';
    }
  }

  return 'en';
}

function msg(key: keyof typeof ONBOARDING_MESSAGES, lang: Lang): string {
  return ONBOARDING_MESSAGES[key][lang];
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

function parseStrictNumber(value: unknown): number | null {
  if (typeof value === 'boolean' || value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string' && value.trim() === '') {
    return null;
  }
  if (typeof value !== 'number' && typeof value !== 'string') {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function resolveOwnerName(body: any): string | undefined {
  const raw = body?.owner_name ?? body?.ownerName ?? body?.firstName;
  if (typeof raw === 'string') {
    return raw.trim();
  }
  return undefined;
}

function resolveInstagramHandle(body: any, fallback: string): string {
  if (body && typeof body === 'object') {
    if ('instagram' in body && body.instagram !== undefined && body.instagram !== null) {
      return String(body.instagram).trim();
    }
    if ('instagram_handle' in body && body.instagram_handle !== undefined && body.instagram_handle !== null) {
      return String(body.instagram_handle).trim();
    }
  }
  return fallback;
}

function sendJson(res: http.ServerResponse, statusCode: number, payload: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

export function handleOnboardingRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  db: DatabaseSync,
  url: URL,
  body?: any
): boolean {
  const lang = resolveLang(req, url, body);

  // GET /api/onboarding/status
  if (url.pathname === '/api/onboarding/status' && req.method === 'GET') {
    const auth = getAuthenticatedSession(req, db);
    if (!auth) {
      sendJson(res, 200, {
        authenticated: false,
        completed: false,
        user: null,
        merchant: null,
      });
      return true;
    }

    const completed = Boolean(auth.merchant && auth.merchant.onboarding_completed === 1);
    sendJson(res, 200, {
      authenticated: true,
      completed,
      user: {
        id: auth.user.id,
        email: auth.user.email,
        owner_name: auth.user.owner_name,
      },
      merchant: auth.merchant || null,
    });
    return true;
  }

  // PUT or POST /api/merchant (Update authenticated user's merchant profile without touching products)
  if (url.pathname === '/api/merchant' && (req.method === 'PUT' || req.method === 'POST')) {
    const auth = getAuthenticatedSession(req, db);
    if (!auth) {
      sendJson(res, 401, { error: msg('authRequired', lang) });
      return true;
    }

    const existing = auth.merchant;
    const resolvedName = body && body.name !== undefined ? String(body.name).trim() : existing?.name;

    if (!body || typeof body !== 'object' || !resolvedName) {
      sendJson(res, 400, { error: msg('nameRequired', lang) });
      return true;
    }

    const resolvedOwnerName = resolveOwnerName(body);
    if (resolvedOwnerName !== undefined) {
      updateUserOwnerName(db, auth.user.id, resolvedOwnerName);
    }

    const updatedMerchant = upsertMerchantForUser(db, auth.user.id, {
      name: resolvedName,
      owner_name: resolvedOwnerName !== undefined ? resolvedOwnerName : (existing?.owner_name ?? auth.user.owner_name ?? ''),
      location: body.location !== undefined ? String(body.location).trim() : (existing?.location ?? ''),
      activity_type: (body.category ?? body.activity_type) !== undefined
        ? String(body.category ?? body.activity_type).trim()
        : (existing?.activity_type ?? ''),
      instagram_handle: resolveInstagramHandle(body, existing?.instagram_handle ?? ''),
      notification_sms: body.notification_sms !== undefined ? (body.notification_sms ? 1 : 0) : (existing?.notification_sms ?? 1),
      notification_email: body.notification_email !== undefined ? (body.notification_email ? 1 : 0) : (existing?.notification_email ?? 1),
      onboarding_completed: existing ? existing.onboarding_completed : 1,
    });

    sendJson(res, 200, {
      success: true,
      merchant: updatedMerchant,
    });
    return true;
  }

  // POST /api/onboarding/setup (Full initial setup for authenticated user)
  if (url.pathname === '/api/onboarding/setup' && req.method === 'POST') {
    const auth = getAuthenticatedSession(req, db);
    if (!auth) {
      sendJson(res, 401, { error: msg('authRequired', lang) });
      return true;
    }

    const shopName = body && typeof body.name === 'string' ? body.name.trim() : '';
    if (!body || typeof body !== 'object' || !shopName) {
      sendJson(res, 400, {
        error: msg('nameRequired', lang),
      });
      return true;
    }

    if (body.products !== undefined && !Array.isArray(body.products)) {
      sendJson(res, 400, {
        error: msg('productsArray', lang),
      });
      return true;
    }

    const category = typeof (body.category ?? body.activity_type) === 'string'
      ? String(body.category ?? body.activity_type).trim()
      : '';
    const location = typeof body.location === 'string' ? body.location.trim() : '';

    const rawProducts = Array.isArray(body.products) ? body.products : [];
    const normalizedProducts: Array<{
      name: string;
      category: string;
      price: number;
      cost: number;
      stock: number;
      threshold: number;
      perishable: number;
      expiry_date: string | null;
      sensitivity: string;
    }> = [];

    for (const p of rawProducts) {
      if (!p || typeof p !== 'object' || Array.isArray(p)) {
        sendJson(res, 400, { error: msg('invalidProductItem', lang) });
        return true;
      }

      let parsedPrice = 0;
      if (!isBlank(p.price)) {
        const parsed = parseStrictNumber(p.price);
        if (parsed === null || parsed < 0) {
          sendJson(res, 400, { error: msg('invalidProductPrice', lang) });
          return true;
        }
        parsedPrice = parsed;
      }

      let parsedCost: number;
      if (isBlank(p.cost)) {
        parsedCost = Number((parsedPrice * 0.28).toFixed(2));
      } else {
        const parsed = parseStrictNumber(p.cost);
        if (parsed === null || parsed < 0) {
          sendJson(res, 400, { error: msg('invalidProductCost', lang) });
          return true;
        }
        parsedCost = parsed;
      }

      let parsedStock = 0;
      if (!isBlank(p.stock)) {
        const parsed = parseStrictNumber(p.stock);
        if (parsed === null || parsed < 0) {
          sendJson(res, 400, { error: msg('invalidProductStock', lang) });
          return true;
        }
        parsedStock = Math.round(parsed);
      }

      const rawThreshold = !isBlank(p.threshold) ? p.threshold : p.alert_threshold;
      let parsedThreshold = 14;
      if (!isBlank(rawThreshold)) {
        const parsed = parseStrictNumber(rawThreshold);
        if (parsed === null || parsed < 0) {
          sendJson(res, 400, { error: msg('invalidProductThreshold', lang) });
          return true;
        }
        parsedThreshold = Math.round(parsed);
      }

      normalizedProducts.push({
        name: String(p.name ?? '').trim(),
        category: p.category || category || 'Général',
        price: parsedPrice,
        cost: parsedCost,
        stock: parsedStock,
        threshold: parsedThreshold,
        perishable: p.perishable ? 1 : 0,
        expiry_date: p.expiry_date || null,
        sensitivity: p.sensitivity || 'Neutre',
      });
    }

    const resolvedOwnerName = resolveOwnerName(body);
    if (resolvedOwnerName !== undefined) {
      updateUserOwnerName(db, auth.user.id, resolvedOwnerName);
    }

    const updatedMerchant = upsertMerchantForUser(db, auth.user.id, {
      name: shopName,
      owner_name: resolvedOwnerName !== undefined ? resolvedOwnerName : auth.user.owner_name,
      location,
      activity_type: category,
      instagram_handle: resolveInstagramHandle(body, ''),
      notification_sms: body.notification_sms !== undefined ? (body.notification_sms ? 1 : 0) : 1,
      notification_email: body.notification_email !== undefined ? (body.notification_email ? 1 : 0) : 1,
      onboarding_completed: 1,
    });

    // Replace ONLY this merchant's products
    db.prepare('DELETE FROM products WHERE merchant_id = ?').run(updatedMerchant.id);

    for (const prod of normalizedProducts) {
      addProduct(db, prod, updatedMerchant.id);
    }

    sendJson(res, 201, {
      success: true,
      merchantId: updatedMerchant.id,
      productsCount: normalizedProducts.length,
      merchant: updatedMerchant,
    });
    return true;
  }

  return false;
}
