import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { getProducts, addProduct, updateProduct, deleteProduct, type ProductUpdateInput } from '../../db/repositories.ts';
import { getAuthenticatedSession } from '../../auth/authService.ts';

type Lang = 'en' | 'fr';

const PRODUCT_MESSAGES: Record<string, Record<Lang, string>> = {
  authRequired: {
    en: 'Authentication required',
    fr: 'Authentification requise',
  },
  onboardingRequired: {
    en: 'Onboarding required before managing products',
    fr: 'Configuration initiale requise avant de gérer les produits',
  },
  nameAndPriceRequired: {
    en: 'Fields name and price (>= 0) are required',
    fr: 'Les champs nom et prix (>= 0) sont requis',
  },
  emptyBody: {
    en: 'At least one valid product field is required',
    fr: 'Au moins un champ de produit valide est requis',
  },
  invalidName: {
    en: 'Product name must be a non-empty string',
    fr: 'Le nom du produit ne doit pas être vide',
  },
  invalidCategory: {
    en: 'Product category must be a string',
    fr: 'La catégorie du produit doit être une chaîne valide',
  },
  invalidPrice: {
    en: 'Price must be a finite non-negative number',
    fr: 'Le prix doit être un nombre valide supérieur ou égal à 0',
  },
  invalidCost: {
    en: 'Cost must be a finite non-negative number',
    fr: 'Le coût doit être un nombre valide supérieur ou égal à 0',
  },
  invalidStock: {
    en: 'Stock must be a finite non-negative number',
    fr: 'Le stock doit être un nombre valide supérieur ou égal à 0',
  },
  invalidThreshold: {
    en: 'Threshold must be a finite non-negative number',
    fr: 'Le seuil doit être un nombre valide supérieur ou égal à 0',
  },
  invalidDelta: {
    en: 'Delta must be a finite number',
    fr: 'Le delta doit être un nombre valide',
  },
  invalidExpiryDate: {
    en: 'Expiry date must be a string or null',
    fr: 'La date de péremption est invalide',
  },
  invalidSensitivity: {
    en: 'Sensitivity must be a string',
    fr: 'La sensibilité doit être une chaîne valide',
  },
  notFound: {
    en: 'Product not found',
    fr: 'Produit introuvable',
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

function msg(key: keyof typeof PRODUCT_MESSAGES, lang: Lang): string {
  return PRODUCT_MESSAGES[key][lang];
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

function sendJson(res: http.ServerResponse, statusCode: number, payload: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

export function handleProductsRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  db: DatabaseSync,
  url: URL,
  body?: any
): boolean {
  const lang = resolveLang(req, url, body);

  if (url.pathname === '/api/products' && req.method === 'GET') {
    const auth = getAuthenticatedSession(req, db);
    if (!auth) {
      sendJson(res, 401, { error: msg('authRequired', lang) });
      return true;
    }

    if (!auth.merchant) {
      sendJson(res, 200, []);
      return true;
    }

    const products = getProducts(db, auth.merchant.id);
    sendJson(res, 200, products);
    return true;
  }

  if (url.pathname === '/api/products' && req.method === 'POST') {
    const auth = getAuthenticatedSession(req, db);
    if (!auth) {
      sendJson(res, 401, { error: msg('authRequired', lang) });
      return true;
    }

    if (!auth.merchant) {
      sendJson(res, 400, { error: msg('onboardingRequired', lang) });
      return true;
    }

    const rawName = body && typeof body.name === 'string' ? body.name.trim() : '';
    const parsedPrice = parseStrictNumber(body?.price);

    if (!body || !rawName || parsedPrice === null || parsedPrice < 0) {
      sendJson(res, 400, { error: msg('nameAndPriceRequired', lang) });
      return true;
    }

    let parsedCost = 0;
    if (!isBlank(body.cost)) {
      const c = parseStrictNumber(body.cost);
      if (c === null || c < 0) {
        sendJson(res, 400, { error: msg('invalidCost', lang) });
        return true;
      }
      parsedCost = c;
    }

    let parsedStock = 0;
    if (!isBlank(body.stock)) {
      const s = parseStrictNumber(body.stock);
      if (s === null || s < 0) {
        sendJson(res, 400, { error: msg('invalidStock', lang) });
        return true;
      }
      parsedStock = Math.round(s);
    }

    let parsedThreshold = 14;
    if (!isBlank(body.threshold)) {
      const t = parseStrictNumber(body.threshold);
      if (t === null || t < 0) {
        sendJson(res, 400, { error: msg('invalidThreshold', lang) });
        return true;
      }
      parsedThreshold = Math.round(t);
    }

    const created = addProduct(
      db,
      {
        name: rawName,
        category: body.category || 'Général',
        price: parsedPrice,
        cost: parsedCost,
        stock: parsedStock,
        threshold: parsedThreshold,
        perishable: body.perishable ? 1 : 0,
        expiry_date: body.expiry_date || null,
        sensitivity: body.sensitivity || 'Neutre',
      },
      auth.merchant.id
    );
    sendJson(res, 201, created);
    return true;
  }

  const productMatch = url.pathname.match(/^\/api\/products\/(\d+)$/);
  if (productMatch && req.method === 'PATCH') {
    const auth = getAuthenticatedSession(req, db);
    if (!auth) {
      sendJson(res, 401, { error: msg('authRequired', lang) });
      return true;
    }

    if (!auth.merchant) {
      sendJson(res, 400, { error: msg('onboardingRequired', lang) });
      return true;
    }

    const id = parseInt(productMatch[1], 10);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      sendJson(res, 400, { error: msg('emptyBody', lang) });
      return true;
    }

    const updates: ProductUpdateInput = {};

    if ('name' in body && body.name !== undefined) {
      if (typeof body.name !== 'string' || body.name.trim().length === 0) {
        sendJson(res, 400, { error: msg('invalidName', lang) });
        return true;
      }
      updates.name = body.name.trim();
    }

    if ('category' in body && body.category !== undefined) {
      if (typeof body.category !== 'string') {
        sendJson(res, 400, { error: msg('invalidCategory', lang) });
        return true;
      }
      updates.category = body.category.trim() || 'Général';
    }

    if ('price' in body && body.price !== undefined) {
      const price = parseStrictNumber(body.price);
      if (price === null || price < 0) {
        sendJson(res, 400, { error: msg('invalidPrice', lang) });
        return true;
      }
      updates.price = price;
    }

    if ('cost' in body && body.cost !== undefined) {
      const cost = parseStrictNumber(body.cost);
      if (cost === null || cost < 0) {
        sendJson(res, 400, { error: msg('invalidCost', lang) });
        return true;
      }
      updates.cost = cost;
    }

    if ('stock' in body && body.stock !== undefined) {
      const stock = parseStrictNumber(body.stock);
      if (stock === null || stock < 0) {
        sendJson(res, 400, { error: msg('invalidStock', lang) });
        return true;
      }
      updates.stock = Math.round(stock);
    }

    if ('delta' in body && body.delta !== undefined) {
      const delta = parseStrictNumber(body.delta);
      if (delta === null) {
        sendJson(res, 400, { error: msg('invalidDelta', lang) });
        return true;
      }
      updates.delta = delta;
    }

    if ('threshold' in body && body.threshold !== undefined) {
      const threshold = parseStrictNumber(body.threshold);
      if (threshold === null || threshold < 0) {
        sendJson(res, 400, { error: msg('invalidThreshold', lang) });
        return true;
      }
      updates.threshold = Math.round(threshold);
    }

    if ('perishable' in body && body.perishable !== undefined) {
      updates.perishable = body.perishable ? 1 : 0;
    }

    if ('expiry_date' in body && body.expiry_date !== undefined) {
      if (body.expiry_date === null || body.expiry_date === '') {
        updates.expiry_date = null;
      } else if (typeof body.expiry_date === 'string') {
        updates.expiry_date = body.expiry_date.trim() || null;
      } else {
        sendJson(res, 400, { error: msg('invalidExpiryDate', lang) });
        return true;
      }
    }

    if ('sensitivity' in body && body.sensitivity !== undefined) {
      if (typeof body.sensitivity !== 'string') {
        sendJson(res, 400, { error: msg('invalidSensitivity', lang) });
        return true;
      }
      updates.sensitivity = body.sensitivity.trim() || 'Neutre';
    }

    if (Object.keys(updates).length === 0) {
      sendJson(res, 400, { error: msg('emptyBody', lang) });
      return true;
    }

    const updated = updateProduct(db, id, updates, auth.merchant.id);
    if (!updated) {
      sendJson(res, 404, { error: msg('notFound', lang) });
      return true;
    }

    sendJson(res, 200, updated);
    return true;
  }

  if (productMatch && req.method === 'DELETE') {
    const auth = getAuthenticatedSession(req, db);
    if (!auth) {
      sendJson(res, 401, { error: msg('authRequired', lang) });
      return true;
    }

    if (!auth.merchant) {
      sendJson(res, 400, { error: msg('onboardingRequired', lang) });
      return true;
    }

    const id = parseInt(productMatch[1], 10);
    const deleted = deleteProduct(db, id, auth.merchant.id);
    if (!deleted) {
      sendJson(res, 404, { error: msg('notFound', lang) });
      return true;
    }
    sendJson(res, 200, { success: true, id });
    return true;
  }

  return false;
}
