import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { MCPServer } from '../../mcp/server.ts';
import { ForecastEngine } from '../../ai/forecastEngine.ts';
import { BriefGenerator } from '../../ai/briefGenerator.ts';
import { SosMarketingGenerator } from '../../ai/sosMarketing.ts';
import { getMerchant, getProducts } from '../../db/repositories.ts';

export function handleCopilotRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  db: DatabaseSync,
  url: URL,
  body?: any
): boolean {
  // POST /api/copilot/generate
  if (url.pathname === '/api/copilot/generate' && req.method === 'POST') {
    const products = getProducts(db);
    if (!products || products.length === 0) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: false,
        error: 'no_products',
        message: 'Votre catalogue est vide. Ajoutez au moins un produit pour permettre à l\'IA de calculer vos prévisions et votre brief.'
      }));
      return true;
    }

    const date = body?.date || '2026-11-17';
    const mcp = new MCPServer(db);
    const forecastEngine = new ForecastEngine(mcp);
    const briefGenerator = new BriefGenerator(mcp);
    const sosGenerator = new SosMarketingGenerator(mcp);

    Promise.all([
      forecastEngine.generateDailyForecast(date),
      briefGenerator.generateMorningBrief(date),
      sosGenerator.generatePost('warm', date),
      mcp.executeTool('get_critical_perishables', { threshold_days: 3, date })
    ]).then(([forecast, brief, sos, perishablesRes]) => {
      const merchant = getMerchant(db);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        merchant,
        forecast,
        brief,
        sos,
        critical_perishables: perishablesRes.data?.critical_perishables || []
      }));
    }).catch(err => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: false,
        error: err.message
      }));
    });

    return true;
  }

  // POST /api/copilot/sos (Generate or re-tone marketing post)
  if (url.pathname === '/api/copilot/sos' && req.method === 'POST') {
    const tone = body?.tone || 'warm';
    const date = body?.date || '2026-11-17';
    const mcp = new MCPServer(db);
    const sosGenerator = new SosMarketingGenerator(mcp);

    sosGenerator.generatePost(tone, date)
      .then(sos => {
        const merchant = getMerchant(db);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          merchant,
          sos
        }));
      })
      .catch(err => {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: false,
          error: err.message
        }));
      });

    return true;
  }

  return false;
}
