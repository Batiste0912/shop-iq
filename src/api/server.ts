import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getDatabase, initSchema } from '../db/connection.ts';
import { seedDatabase } from '../db/seed.ts';
import { getConfig } from '../config/env.ts';
import { handleProductsRoutes } from './routes/products.ts';
import { handleSalesRoutes } from './routes/sales.ts';
import { handleContextRoutes } from './routes/context.ts';
import { handleOnboardingRoutes } from './routes/onboarding.ts';
import { handleCopilotRoutes } from './routes/copilot.ts';
import { handleChatRoutes } from './routes/chat.ts';

export function createServer(dbOrPath?: string | DatabaseSync): http.Server {
  let db: DatabaseSync;
  if (dbOrPath && typeof dbOrPath === 'object' && 'exec' in dbOrPath) {
    db = dbOrPath as DatabaseSync;
  } else {
    db = getDatabase(dbOrPath as string | undefined);
    initSchema(db);
    if (dbOrPath === ':memory:') {
      seedDatabase(db);
    }
  }

  const server = http.createServer(async (req, res) => {
    // Enable CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-gemini-api-key');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const host = req.headers.host || 'localhost:3000';
    const parsedUrl = new URL(req.url || '/', `http://${host}`);

    // Parse JSON body for POST/PUT requests
    let body: any = null;
    if (req.method === 'POST' || req.method === 'PUT') {
      try {
        const buffers: Buffer[] = [];
        for await (const chunk of req) {
          buffers.push(chunk);
        }
        const text = Buffer.concat(buffers).toString('utf8');
        if (text) {
          body = JSON.parse(text);
        }
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'JSON malformé' }));
        return;
      }
    }

    // Health check
    if (parsedUrl.pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', time: new Date().toISOString() }));
      return;
    }

    // API Routes dispatching
    if (handleOnboardingRoutes(req, res, db, parsedUrl, body)) return;
    if (handleCopilotRoutes(req, res, db, parsedUrl, body)) return;
    if (handleChatRoutes(req, res, db, parsedUrl, body)) return;
    if (handleProductsRoutes(req, res, db, parsedUrl, body)) return;
    if (handleSalesRoutes(req, res, db, parsedUrl, body)) return;
    if (handleContextRoutes(req, res, db, parsedUrl)) return;

    // Static files serving (index.html, dashboard.html)
    if (req.method === 'GET') {
      let filePath = parsedUrl.pathname === '/' ? '/index.html' : parsedUrl.pathname;
      const safePath = path.normalize(path.join(process.cwd(), filePath));
      
      if (safePath.startsWith(process.cwd()) && fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
        const ext = path.extname(safePath);
        const mimeTypes: Record<string, string> = {
          '.html': 'text/html; charset=utf-8',
          '.css': 'text/css; charset=utf-8',
          '.js': 'text/javascript; charset=utf-8',
          '.json': 'application/json; charset=utf-8',
          '.png': 'image/png',
          '.jpg': 'image/jpeg'
        };
        res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'text/plain' });
        fs.createReadStream(safePath).pipe(res);
        return;
      }
    }

    // 404 fallback
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Route non trouvée' }));
  });

  return server;
}

// Standalone execution if started directly
if (import.meta.filename === process.argv[1]) {
  const config = getConfig();
  const server = createServer();
  server.listen(config.port, () => {
    console.log(`LocalPilot API & Web Server démarré sur http://localhost:${config.port}`);
  });
}
