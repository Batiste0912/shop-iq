import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { getProducts, addProduct, updateProductStock, deleteProduct } from '../../db/repositories.ts';

export function handleProductsRoutes(req: http.IncomingMessage, res: http.ServerResponse, db: DatabaseSync, url: URL, body?: any): boolean {
  if (url.pathname === '/api/products' && req.method === 'GET') {
    const products = getProducts(db);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(products));
    return true;
  }

  if (url.pathname === '/api/products' && req.method === 'POST') {
    const rawName = body && typeof body.name === 'string' ? body.name.trim() : '';
    const rawPrice = body?.price;
    const isMissingPrice = rawPrice === undefined || rawPrice === null || rawPrice === '' || typeof rawPrice === 'boolean';
    const parsedPrice = isMissingPrice ? NaN : Number(rawPrice);

    if (!body || !rawName || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Champs name et price (>= 0) requis' }));
      return true;
    }

    const parsedCost = Number(body.cost ?? 0);
    const parsedStock = parseInt(String(body.stock ?? '0'), 10);
    const parsedThreshold = parseInt(String(body.threshold ?? '10'), 10);

    const created = addProduct(db, {
      name: rawName,
      category: body.category || 'Général',
      price: parsedPrice,
      cost: Number.isFinite(parsedCost) ? parsedCost : 0,
      stock: Number.isFinite(parsedStock) ? parsedStock : 0,
      threshold: Number.isFinite(parsedThreshold) ? parsedThreshold : 10,
      perishable: body.perishable ? 1 : 0,
      expiry_date: body.expiry_date || null,
      sensitivity: body.sensitivity || 'Neutre'
    });
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(created));
    return true;
  }

  const productMatch = url.pathname.match(/^\/api\/products\/(\d+)$/);
  if (productMatch && req.method === 'PATCH') {
    const id = parseInt(productMatch[1], 10);
    if (!body || typeof body !== 'object') {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Corps JSON requis avec delta ou stock' }));
      return true;
    }

    const hasDelta = body.delta !== undefined && body.delta !== null;
    const hasStock = body.stock !== undefined && body.stock !== null;
    if (!hasDelta && !hasStock) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Le champ delta ou stock est requis' }));
      return true;
    }

    if (hasDelta && (typeof body.delta !== 'number' || !Number.isFinite(body.delta))) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Le champ delta doit être un nombre valide' }));
      return true;
    }

    if (hasStock && (typeof body.stock !== 'number' || !Number.isFinite(body.stock))) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Le champ stock doit être un nombre valide' }));
      return true;
    }

    const updated = updateProductStock(db, id, hasStock ? { stock: body.stock } : { delta: body.delta });
    if (!updated) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Produit introuvable' }));
      return true;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(updated));
    return true;
  }

  if (productMatch && req.method === 'DELETE') {
    const id = parseInt(productMatch[1], 10);
    const deleted = deleteProduct(db, id);
    if (!deleted) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Produit introuvable' }));
      return true;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, id }));
    return true;
  }

  return false;
}
