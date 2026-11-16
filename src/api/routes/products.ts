import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { getProducts, addProduct, deleteProduct } from '../../db/repositories.ts';

export function handleProductsRoutes(req: http.IncomingMessage, res: http.ServerResponse, db: DatabaseSync, url: URL, body?: any): boolean {
  if (url.pathname === '/api/products' && req.method === 'GET') {
    const products = getProducts(db);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(products));
    return true;
  }

  if (url.pathname === '/api/products' && req.method === 'POST') {
    if (!body || !body.name || !body.price) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Champs name et price requis' }));
      return true;
    }
    const created = addProduct(db, {
      name: body.name,
      category: body.category || 'Général',
      price: parseFloat(body.price),
      cost: parseFloat(body.cost || '0'),
      stock: parseInt(body.stock || '0', 10),
      threshold: parseInt(body.threshold || '10', 10),
      perishable: body.perishable ? 1 : 0,
      expiry_date: body.expiry_date || null,
      sensitivity: body.sensitivity || 'Neutre'
    });
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(created));
    return true;
  }

  const deleteMatch = url.pathname.match(/^\/api\/products\/(\d+)$/);
  if (deleteMatch && req.method === 'DELETE') {
    const id = parseInt(deleteMatch[1], 10);
    deleteProduct(db, id);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, id }));
    return true;
  }

  return false;
}
