import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { getBostonWeather, getBostonEvents, getMerchant } from '../../db/repositories.ts';

export function handleContextRoutes(req: http.IncomingMessage, res: http.ServerResponse, db: DatabaseSync, url: URL): boolean {
  if (url.pathname === '/api/context' && req.method === 'GET') {
    const weather = getBostonWeather(db);
    const events = getBostonEvents(db);
    const merchant = getMerchant(db);

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      merchant,
      weather,
      events,
      live_location: 'Boston Common',
      updated_at: new Date().toISOString()
    }));
    return true;
  }

  return false;
}
