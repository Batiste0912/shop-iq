import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { getDailySales, addDailySale, getSalesHistory, insertSalesHistoryBatch } from '../../db/repositories.ts';
import { getAuthenticatedSession } from '../../auth/authService.ts';

function sendJson(res: http.ServerResponse, statusCode: number, payload: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

export function handleSalesRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  db: DatabaseSync,
  url: URL,
  body?: any
): boolean {
  if (url.pathname === '/api/sales' && req.method === 'GET') {
    const auth = getAuthenticatedSession(req, db);
    if (!auth) {
      sendJson(res, 401, { error: 'Authentication required' });
      return true;
    }

    if (!auth.merchant) {
      sendJson(res, 200, { daily: [], history: [] });
      return true;
    }

    const daily = getDailySales(db, auth.merchant.id);
    const history = getSalesHistory(db, auth.merchant.id);
    sendJson(res, 200, { daily, history });
    return true;
  }

  if (url.pathname === '/api/sales/daily' && req.method === 'POST') {
    const auth = getAuthenticatedSession(req, db);
    if (!auth) {
      sendJson(res, 401, { error: 'Authentication required' });
      return true;
    }

    if (!auth.merchant) {
      sendJson(res, 400, { error: 'Onboarding required before recording sales' });
      return true;
    }

    if (!body || !body.date || body.total_revenue === undefined) {
      sendJson(res, 400, { error: 'Champs date et total_revenue requis' });
      return true;
    }

    const created = addDailySale(
      db,
      {
        date: body.date,
        total_revenue: parseFloat(body.total_revenue),
        transaction_count: parseInt(body.transaction_count || '0', 10),
        star_product: body.star_product || '',
        context_notes: body.context_notes || '',
      },
      auth.merchant.id
    );
    sendJson(res, 201, created);
    return true;
  }

  if (url.pathname === '/api/sales/import-batch' && req.method === 'POST') {
    const auth = getAuthenticatedSession(req, db);
    if (!auth) {
      sendJson(res, 401, { error: 'Authentication required' });
      return true;
    }

    if (!auth.merchant) {
      sendJson(res, 400, { error: 'Onboarding required before importing sales' });
      return true;
    }

    if (!body || !Array.isArray(body.records)) {
      sendJson(res, 400, { error: 'records array requis' });
      return true;
    }

    const count = insertSalesHistoryBatch(db, body.records, auth.merchant.id);
    sendJson(res, 200, { success: true, count });
    return true;
  }

  return false;
}
