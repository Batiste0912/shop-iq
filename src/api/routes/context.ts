import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { getBostonWeather, getBostonEvents } from '../../db/repositories.ts';
import { getAuthenticatedSession } from '../../auth/authService.ts';
import {
  localizeWeatherData,
  localizeBostonEvent,
  type ContextLocale,
} from '../../db/autonomousBostonData.ts';

function resolveContextLocale(req: http.IncomingMessage, url: URL): ContextLocale {
  const queryLang = url.searchParams.get('lang');
  if (typeof queryLang === 'string' && queryLang.trim().length > 0) {
    return queryLang.trim().toLowerCase().startsWith('en') ? 'en' : 'fr';
  }

  const headerLang = Array.isArray(req.headers['accept-language'])
    ? req.headers['accept-language'][0]
    : req.headers['accept-language'];
  if (typeof headerLang === 'string' && headerLang.trim().toLowerCase().startsWith('en')) {
    return 'en';
  }

  return 'fr';
}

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
    const lang = resolveContextLocale(req, url);
    const weather = getBostonWeather(db, targetDate).map((entry) => localizeWeatherData(entry, lang));
    const events = getBostonEvents(db, targetDate).map((event) => localizeBostonEvent(event, lang));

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
