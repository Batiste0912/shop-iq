import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import {
  createSession,
  createUser,
  deleteSession,
  getMerchantByUserId,
  getUserByEmail,
} from '../../db/repositories.ts';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  extractSessionToken,
  generateSessionToken,
  getAuthenticatedSession,
  hashPassword,
  verifyPassword,
} from '../../auth/authService.ts';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function sendJson(
  res: http.ServerResponse,
  statusCode: number,
  payload: unknown,
  extraHeaders?: Record<string, string>
): void {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

export function handleAuthRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  db: DatabaseSync,
  url: URL,
  body?: any
): boolean {
  if (url.pathname === '/api/auth/register' && req.method === 'POST') {
    const rawEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const ownerName = typeof body?.owner_name === 'string' ? body.owner_name.trim() : '';

    if (!body || typeof body !== 'object' || !EMAIL_REGEX.test(rawEmail) || password.length < 8) {
      sendJson(res, 400, {
        error: 'Validation error: valid email and password (minimum 8 characters) are required',
      });
      return true;
    }

    if (getUserByEmail(db, rawEmail)) {
      sendJson(res, 409, { error: 'An account with this email already exists' });
      return true;
    }

    const { hash, salt } = hashPassword(password);
    let user;
    try {
      user = createUser(db, {
        email: rawEmail,
        password_hash: hash,
        password_salt: salt,
        owner_name: ownerName,
      });
    } catch (err: any) {
      if (String(err?.message || '').toLowerCase().includes('unique')) {
        sendJson(res, 409, { error: 'An account with this email already exists' });
        return true;
      }
      throw err;
    }

    const token = generateSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    createSession(db, { token, user_id: user.id, expires_at: expiresAt });

    sendJson(
      res,
      201,
      {
        success: true,
        user: {
          id: user.id,
          email: user.email,
          owner_name: user.owner_name,
        },
        merchant: null,
        onboardingCompleted: false,
        token,
      },
      { 'Set-Cookie': buildSessionCookie(token) }
    );
    return true;
  }

  if (url.pathname === '/api/auth/login' && req.method === 'POST') {
    if (!body || typeof body !== 'object' || typeof body.email !== 'string' || typeof body.password !== 'string') {
      sendJson(res, 401, { error: 'Invalid email or password' });
      return true;
    }

    const email = body.email.trim().toLowerCase();
    const password = body.password;
    const user = email ? getUserByEmail(db, email) : null;

    if (!user || !verifyPassword(password, user.password_hash, user.password_salt)) {
      sendJson(res, 401, { error: 'Invalid email or password' });
      return true;
    }

    const token = generateSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    createSession(db, { token, user_id: user.id, expires_at: expiresAt });

    const merchant = getMerchantByUserId(db, user.id);

    sendJson(
      res,
      200,
      {
        success: true,
        user: {
          id: user.id,
          email: user.email,
          owner_name: user.owner_name,
        },
        merchant: merchant || null,
        onboardingCompleted: Boolean(merchant?.onboarding_completed === 1),
        token,
      },
      { 'Set-Cookie': buildSessionCookie(token) }
    );
    return true;
  }

  if (url.pathname === '/api/auth/logout' && req.method === 'POST') {
    const token = extractSessionToken(req);
    if (token) {
      deleteSession(db, token);
    }

    sendJson(res, 200, { success: true }, { 'Set-Cookie': buildClearSessionCookie() });
    return true;
  }

  if (url.pathname === '/api/auth/me' && req.method === 'GET') {
    const auth = getAuthenticatedSession(req, db);
    if (!auth) {
      sendJson(res, 401, {
        authenticated: false,
        user: null,
        merchant: null,
        onboardingCompleted: false,
      });
      return true;
    }

    sendJson(res, 200, {
      authenticated: true,
      user: {
        id: auth.user.id,
        email: auth.user.email,
        owner_name: auth.user.owner_name,
      },
      merchant: auth.merchant || null,
      onboardingCompleted: Boolean(auth.merchant?.onboarding_completed === 1),
    });
    return true;
  }

  return false;
}
