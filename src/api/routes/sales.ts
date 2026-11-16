import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { getDailySales, addDailySale, getSalesHistory, insertSalesHistoryBatch } from '../../db/repositories.ts';

export function handleSalesRoutes(req: http.IncomingMessage, res: http.ServerResponse, db: DatabaseSync, url: URL, body?: any): boolean {
  if (url.pathname === '/api/sales' && req.method === 'GET') {
    const daily = getDailySales(db);
    const history = getSalesHistory(db);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ daily, history }));
    return true;
  }

  if (url.pathname === '/api/sales/daily' && req.method === 'POST') {
    if (!body || !body.date || body.total_revenue === undefined) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Champs date et total_revenue requis' }));
      return true;
    }
    const created = addDailySale(db, {
      date: body.date,
      total_revenue: parseFloat(body.total_revenue),
      transaction_count: parseInt(body.transaction_count || '0', 10),
      star_product: body.star_product || '',
      context_notes: body.context_notes || ''
    });
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(created));
    return true;
  }

  if (url.pathname === '/api/sales/import-batch' && req.method === 'POST') {
    if (!body || !Array.isArray(body.records)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'records array requis' }));
      return true;
    }
    const count = insertSalesHistoryBatch(db, body.records);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, count }));
    return true;
  }

  return false;
}
