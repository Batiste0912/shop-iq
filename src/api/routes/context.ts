import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { getBostonWeather, getBostonEvents, getMerchant } from '../../db/repositories.ts';

export function handleContextRoutes(req: http.IncomingMessage, res: http.ServerResponse, db: DatabaseSync, url: URL): boolean {
  if (url.pathname === '/api/context' && req.method === 'GET') {
    const targetDate = url.searchParams.get('date') || undefined;
    const weather = getBostonWeather(db, targetDate);
    const events = getBostonEvents(db, targetDate);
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
