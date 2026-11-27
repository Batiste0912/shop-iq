import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { getBostonWeather, getBostonEvents } from '../../db/repositories.ts';
import { getAuthenticatedSession } from '../../auth/authService.ts';

export function handleContextRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  db: DatabaseSync,
  url: URL
): boolean {
  if (url.pathname === '/api/context' && req.method === 'GET') {
    const auth = getAuthenticatedSession(req, db);
    const merchant = auth?.merchant ?? null;
    const targetDate = url.searchParams.get('date') || undefined;
    const weather = getBostonWeather(db, targetDate);
    const events = getBostonEvents(db, targetDate);

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        merchant,
        weather,
        events,
        live_location: merchant?.location || 'Boston Common',
        updated_at: new Date().toISOString(),
      })
    );
    return true;
  }

  return false;
}
