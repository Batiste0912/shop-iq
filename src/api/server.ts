import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getDatabase, initSchema } from '../db/connection.ts';
import { seedAutonomousContext } from '../db/autonomousBostonData.ts';
import { getConfig } from '../config/env.ts';
import { handleAuthRoutes } from './routes/auth.ts';
import { handleProductsRoutes } from './routes/products.ts';
import { handleSalesRoutes } from './routes/sales.ts';
import { handleContextRoutes } from './routes/context.ts';
import { handleOnboardingRoutes } from './routes/onboarding.ts';
import { handleCopilotRoutes } from './routes/copilot.ts';
import { handleChatRoutes } from './routes/chat.ts';

const STATIC_MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon'
};

/**
 * Resolves a static asset path from the workspace root or its `public/` directory.
 */
function resolveStaticFile(pathname: string): string | null {
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  const relativePath = (decodedPath === '/' ? 'index.html' : decodedPath).replace(/^\/+/, '');
  if (!relativePath) {
    return null;
  }

  const projectRoot = path.resolve(import.meta.dirname, '..', '..');
  const candidateRoots = Array.from(new Set([
    process.cwd(),
    path.join(process.cwd(), 'public'),
    projectRoot,
    path.join(projectRoot, 'public')
  ]));

  for (const rootDir of candidateRoots) {
    const resolvedRoot = path.resolve(rootDir);
    const candidatePath = path.resolve(resolvedRoot, relativePath);
    if (!candidatePath.startsWith(resolvedRoot + path.sep)) {
      continue;
    }
    if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
      return candidatePath;
    }
  }

  return null;
}

export function createServer(dbOrPath?: string | DatabaseSync): http.Server {
  let db: DatabaseSync;
  if (dbOrPath && typeof dbOrPath === 'object' && 'exec' in dbOrPath) {
    db = dbOrPath as DatabaseSync;
  } else {
    db = getDatabase(dbOrPath as string | undefined);
    initSchema(db);
    const weatherCount = (db.prepare('SELECT COUNT(*) AS count FROM boston_weather').get() as { count: number }).count;
    const eventsCount = (db.prepare('SELECT COUNT(*) AS count FROM boston_events').get() as { count: number }).count;
    if (weatherCount === 0 || eventsCount === 0) {
      seedAutonomousContext(db);
    }
  }

  const server = http.createServer(async (req, res) => {
    // Enable CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Cookie, x-gemini-api-key');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const host = req.headers.host || 'localhost:3000';
    const parsedUrl = new URL(req.url || '/', `http://${host}`);

    // Parse JSON body for POST/PUT/PATCH requests
    let body: any = null;
    if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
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
    if (handleAuthRoutes(req, res, db, parsedUrl, body)) return;
    if (handleOnboardingRoutes(req, res, db, parsedUrl, body)) return;
    if (handleCopilotRoutes(req, res, db, parsedUrl, body)) return;
    if (handleChatRoutes(req, res, db, parsedUrl, body)) return;
    if (handleProductsRoutes(req, res, db, parsedUrl, body)) return;
    if (handleSalesRoutes(req, res, db, parsedUrl, body)) return;
    if (handleContextRoutes(req, res, db, parsedUrl)) return;

    // Static files serving (root and public/ assets), never intercepting /api/*
    if (req.method === 'GET' && !parsedUrl.pathname.startsWith('/api/') && parsedUrl.pathname !== '/api') {
      const safePath = resolveStaticFile(parsedUrl.pathname);
      if (safePath) {
        const ext = path.extname(safePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': STATIC_MIME_TYPES[ext] || 'application/octet-stream' });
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
