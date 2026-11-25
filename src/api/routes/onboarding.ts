import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { getMerchant, upsertMerchant, addProduct } from '../../db/repositories.ts';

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

export function handleOnboardingRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  db: DatabaseSync,
  url: URL,
  body?: any
): boolean {
  // GET /api/onboarding/status
  if (url.pathname === '/api/onboarding/status' && req.method === 'GET') {
    const merchant = getMerchant(db);
    const completed = Boolean(merchant && merchant.onboarding_completed === 1);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      completed,
      merchant: merchant || null
    }));
    return true;
  }

  // PUT or POST /api/merchant (Update merchant profile without touching products)
  if (url.pathname === '/api/merchant' && (req.method === 'PUT' || req.method === 'POST')) {
    const existing = getMerchant(db);
    const resolvedName = body && body.name !== undefined ? String(body.name).trim() : existing?.name;

    if (!body || typeof body !== 'object' || !resolvedName) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Le champ name est requis' }));
      return true;
    }

    const resolvedOwnerName = resolveOwnerName(body);
    const updatedMerchant = upsertMerchant(db, {
      id: existing?.id || 'default',
      name: resolvedName,
      owner_name: resolvedOwnerName !== undefined ? resolvedOwnerName : (existing?.owner_name ?? ''),
      location: body.location !== undefined ? String(body.location).trim() : (existing?.location || 'Boston Common'),
      activity_type: (body.category ?? body.activity_type) !== undefined
        ? String(body.category ?? body.activity_type).trim()
        : (existing?.activity_type || 'Commerce'),
      instagram_handle: resolveInstagramHandle(body, existing?.instagram_handle ?? ''),
      notification_sms: body.notification_sms !== undefined ? (body.notification_sms ? 1 : 0) : (existing?.notification_sms ?? 1),
      notification_email: body.notification_email !== undefined ? (body.notification_email ? 1 : 0) : (existing?.notification_email ?? 1),
      onboarding_completed: existing ? existing.onboarding_completed : 1
    });

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      success: true,
      merchant: updatedMerchant
    }));
    return true;
  }

  // POST /api/onboarding/setup (Full initial setup)
  if (url.pathname === '/api/onboarding/setup' && req.method === 'POST') {
    if (
      !body ||
      !body.name ||
      typeof body.name !== 'string' ||
      !body.location ||
      !body.category ||
      !Array.isArray(body.products) ||
      body.products.length === 0
    ) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        error: 'Validation error: name, location, category and at least one product are required'
      }));
      return true;
    }

    // Upsert merchant with onboarding_completed = 1
    const updatedMerchant = upsertMerchant(db, {
      id: 'default',
      name: body.name.trim(),
      owner_name: resolveOwnerName(body) ?? '',
      location: body.location.trim(),
      activity_type: body.category.trim(),
      instagram_handle: resolveInstagramHandle(body, ''),
      notification_sms: 1,
      notification_email: 1,
      onboarding_completed: 1
    });

    // Clear previous demo/mockup products and insert real products
    db.prepare('DELETE FROM products').run();

    for (const p of body.products) {
      addProduct(db, {
        name: p.name,
        category: p.category || body.category || 'Général',
        price: Number(p.price) || 0,
        cost: Number(p.cost) || 0,
        stock: parseInt(String(p.stock ?? 0), 10),
        threshold: parseInt(String(p.threshold ?? p.alert_threshold ?? 10), 10),
        perishable: p.perishable ? 1 : 0,
        expiry_date: p.expiry_date || null,
        sensitivity: p.sensitivity || 'Neutre'
      });
    }

    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      success: true,
      merchantId: updatedMerchant.id,
      productsCount: body.products.length,
      merchant: updatedMerchant
    }));
    return true;
  }

  return false;
}
