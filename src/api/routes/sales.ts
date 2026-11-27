import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import {
  getDailySales,
  addDailySale,
  getSalesHistory,
  insertSalesHistoryBatch,
  getProducts,
} from '../../db/repositories.ts';
import { getAuthenticatedSession } from '../../auth/authService.ts';
import { generateSalesCSVTemplate } from '../../services/csvParser.ts';
import { applyImportedSalesToStock } from '../../services/salesService.ts';

function sendJson(res: http.ServerResponse, statusCode: number, payload: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

function resolveTemplateLocale(url: URL, req: http.IncomingMessage): 'fr' | 'en' {
  const langParam = (url.searchParams.get('lang') || '').trim().toLowerCase();
  if (langParam === 'en' || langParam.startsWith('en-')) return 'en';
  if (langParam === 'fr' || langParam.startsWith('fr-')) return 'fr';

  const acceptLang = String(req.headers['accept-language'] || '').toLowerCase();
  const primaryLang = acceptLang.split(',')[0]?.trim() || '';
  if (primaryLang.startsWith('en')) return 'en';
  return 'fr';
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
    const stockResult = applyImportedSalesToStock(db, body.records, auth.merchant.id);
    sendJson(res, 200, {
      success: true,
      count,
      applied_count: stockResult.appliedCount,
      stock_updates: stockResult.stockUpdates,
      ignored_products: stockResult.ignoredProducts,
    });
    return true;
  }

  if (url.pathname === '/api/sales/template' && req.method === 'GET') {
    const auth = getAuthenticatedSession(req, db);
    if (!auth) {
      sendJson(res, 401, { error: 'Authentication required' });
      return true;
    }

    if (!auth.merchant) {
      sendJson(res, 400, { error: 'Onboarding required before downloading sales template' });
      return true;
    }

    const locale = resolveTemplateLocale(url, req);
    const dateParam = (url.searchParams.get('date') || '').trim();
    const date = /^\d{4}-\d{2}-\d{2}$/.test(dateParam)
      ? dateParam
      : new Date().toISOString().slice(0, 10);

    const products = getProducts(db, auth.merchant.id);
    const csv = generateSalesCSVTemplate(products, { date, locale });
    const filename =
      locale === 'en' ? `sales-template-${date}.csv` : `ventes-template-${date}.csv`;

    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
    });
    res.end(csv);
    return true;
  }

  return false;
}
