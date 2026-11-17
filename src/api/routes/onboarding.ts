import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { getMerchant, upsertMerchant, addProduct } from '../../db/repositories.ts';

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

  // POST /api/onboarding/setup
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
      location: body.location.trim(),
      activity_type: body.category.trim(),
      instagram_handle: (body.instagram || '').trim(),
      notification_sms: 0,
      notification_email: 0,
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
