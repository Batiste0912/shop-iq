import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { addProduct, updateUserOwnerName, upsertMerchantForUser } from '../../db/repositories.ts';
import { getAuthenticatedSession } from '../../auth/authService.ts';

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
      sendJson(res, 401, { error: 'Authentication required' });
      return true;
    }

    const existing = auth.merchant;
    const resolvedName = body && body.name !== undefined ? String(body.name).trim() : existing?.name;

    if (!body || typeof body !== 'object' || !resolvedName) {
      sendJson(res, 400, { error: 'Le champ name est requis' });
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
      sendJson(res, 401, { error: 'Authentication required' });
      return true;
    }

    const shopName = body && typeof body.name === 'string' ? body.name.trim() : '';
    if (!body || typeof body !== 'object' || !shopName) {
      sendJson(res, 400, {
        error: 'Validation error: name is required',
      });
      return true;
    }

    if (body.products !== undefined && !Array.isArray(body.products)) {
      sendJson(res, 400, {
        error: 'Validation error: products must be an array',
      });
      return true;
    }

    const products = Array.isArray(body.products) ? body.products : [];
    const resolvedOwnerName = resolveOwnerName(body);
    if (resolvedOwnerName !== undefined) {
      updateUserOwnerName(db, auth.user.id, resolvedOwnerName);
    }

    const category = typeof (body.category ?? body.activity_type) === 'string'
      ? String(body.category ?? body.activity_type).trim()
      : '';
    const location = typeof body.location === 'string' ? body.location.trim() : '';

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

    for (const p of products) {
      const parsedStock = parseInt(String(p.stock ?? 0), 10);
      const parsedThreshold = parseInt(String(p.threshold ?? p.alert_threshold ?? 10), 10);
      addProduct(
        db,
        {
          name: String(p.name ?? '').trim(),
          category: p.category || category || 'Général',
          price: Number(p.price) || 0,
          cost: Number(p.cost) || 0,
          stock: Number.isFinite(parsedStock) ? parsedStock : 0,
          threshold: Number.isFinite(parsedThreshold) ? parsedThreshold : 10,
          perishable: p.perishable ? 1 : 0,
          expiry_date: p.expiry_date || null,
          sensitivity: p.sensitivity || 'Neutre',
        },
        updatedMerchant.id
      );
    }

    sendJson(res, 201, {
      success: true,
      merchantId: updatedMerchant.id,
      productsCount: products.length,
      merchant: updatedMerchant,
    });
    return true;
  }

  return false;
}
