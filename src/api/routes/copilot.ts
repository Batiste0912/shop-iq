import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { MCPServer } from '../../mcp/server.ts';
import { ForecastEngine } from '../../ai/forecastEngine.ts';
import { BriefGenerator } from '../../ai/briefGenerator.ts';
import { SosMarketingGenerator } from '../../ai/sosMarketing.ts';
import { getMerchantById, getProducts } from '../../db/repositories.ts';
import { getAuthenticatedSession } from '../../auth/authService.ts';

function resolveLocale(req: http.IncomingMessage, body?: any): 'fr' | 'en' {
  const headerLang = Array.isArray(req.headers['accept-language'])
    ? req.headers['accept-language'][0]
    : req.headers['accept-language'];
  const raw = body?.lang ?? body?.locale ?? headerLang;
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (normalized.startsWith('en')) {
      return 'en';
    }
  }
  return 'fr';
}

function sendUnauthorized(res: http.ServerResponse, lang: 'fr' | 'en'): void {
  res.writeHead(401, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({
    success: false,
    error: 'unauthorized',
    message: lang === 'en' ? 'Authentication required.' : 'Authentification requise.',
  }));
}

export function handleCopilotRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  db: DatabaseSync,
  url: URL,
  body?: any
): boolean {
  // POST /api/copilot/generate
  if (url.pathname === '/api/copilot/generate' && req.method === 'POST') {
    const lang = resolveLocale(req, body);
    const session = getAuthenticatedSession(req, db);
    if (!session) {
      sendUnauthorized(res, lang);
      return true;
    }

    const merchantId = session.merchant?.id;
    const products = merchantId ? getProducts(db, merchantId) : [];
    if (!session.merchant || products.length === 0) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: false,
        error: 'no_products',
        message: lang === 'en'
          ? 'Your catalog is empty. Please add at least one product so the AI can generate your forecast and brief.'
          : "Votre catalogue est vide. Ajoutez au moins un produit pour permettre à l'IA de calculer vos prévisions et votre brief.",
      }));
      return true;
    }

    const date = body?.date || '2026-11-17';
    const mcp = new MCPServer(db, session.merchant.id);
    const forecastEngine = new ForecastEngine(mcp);
    const briefGenerator = new BriefGenerator(mcp);
    const sosGenerator = new SosMarketingGenerator(mcp);

    Promise.all([
      forecastEngine.generateDailyForecast(date, lang),
      briefGenerator.generateMorningBrief(date, lang),
      sosGenerator.generatePost('warm', date, lang),
      mcp.executeTool('get_critical_perishables', { threshold_days: 3 }),
    ])
      .then(([forecast, brief, sos, perishablesRes]) => {
        const merchant = getMerchantById(db, session.merchant!.id);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          merchant,
          forecast,
          brief,
          sos,
          critical_perishables: perishablesRes.data?.critical_perishables || [],
        }));
      })
      .catch(err => {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: false,
          error: err.message,
        }));
      });

    return true;
  }

  // POST /api/copilot/sos (Generate or re-tone marketing post)
  if (url.pathname === '/api/copilot/sos' && req.method === 'POST') {
    const lang = resolveLocale(req, body);
    const session = getAuthenticatedSession(req, db);
    if (!session) {
      sendUnauthorized(res, lang);
      return true;
    }

    const tone = body?.tone || 'warm';
    const date = body?.date || '2026-11-17';
    const scopedMerchantId = session.merchant?.id || '__none__';
    const mcp = new MCPServer(db, scopedMerchantId);
    const sosGenerator = new SosMarketingGenerator(mcp);

    sosGenerator
      .generatePost(tone, date, lang)
      .then(sos => {
        const merchant = session.merchant ? getMerchantById(db, session.merchant.id) : null;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          merchant,
          sos,
        }));
      })
      .catch(err => {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: false,
          error: err.message,
        }));
      });

    return true;
  }

  return false;
}
