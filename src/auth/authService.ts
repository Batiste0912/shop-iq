import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import {
  getMerchantByUserId,
  getSessionByToken,
  getUserById,
  type Merchant,
  type Session,
  type User,
} from '../db/repositories.ts';

export const SESSION_COOKIE_NAME = 'shopiq_session';
const DEFAULT_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const SCRYPT_KEYLEN = 64;

export interface AuthenticatedSession {
  user: User;
  session: Session;
  merchant: Merchant | null;
}

export type RequestWithHeaders =
  | IncomingMessage
  | {
      headers?: Record<string, string | string[] | undefined>;
    };

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  if (!password || !hash || !salt) {
    return false;
  }

  try {
    const expected = Buffer.from(hash, 'hex');
    const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
    if (expected.length === 0 || expected.length !== derived.length) {
      return false;
    }
    return crypto.timingSafeEqual(expected, derived);
  } catch {
    return false;
  }
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function parseCookies(header: string | undefined): Record<string, string> {
  if (!header) {
    return {};
  }

  const cookies: Record<string, string> = {};
  for (const part of header.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;

    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;

    const key = trimmed.slice(0, eqIdx).trim();
    const rawValue = trimmed.slice(eqIdx + 1).trim();
    if (!key) continue;

    try {
      cookies[key] = decodeURIComponent(rawValue);
    } catch {
      cookies[key] = rawValue;
    }
  }

  return cookies;
}

export function buildSessionCookie(token: string, maxAgeSeconds: number = DEFAULT_MAX_AGE_SECONDS): string {
  const safeMaxAge = Math.max(0, Math.floor(maxAgeSeconds));
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${safeMaxAge}`;
}

export function buildClearSessionCookie(): string {
  return `${SESSION_COOKIE_NAME}=; Max-Age=0; HttpOnly; SameSite=Lax; Path=/`;
}

function getHeaderString(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

export function extractSessionToken(req: RequestWithHeaders): string | null {
  const headers = req?.headers;
  if (!headers) {
    return null;
  }

  const authHeader = getHeaderString(headers.authorization);
  if (authHeader) {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match) {
      const token = match[1].trim();
      if (token) {
        return token;
      }
    }
  }

  const cookieRaw = Array.isArray(headers.cookie) ? headers.cookie.join('; ') : headers.cookie;
  const cookies = parseCookies(cookieRaw);
  const sessionCookie = cookies[SESSION_COOKIE_NAME];
  return sessionCookie ? sessionCookie : null;
}

export function getAuthenticatedSession(
  req: RequestWithHeaders,
  db: DatabaseSync
): AuthenticatedSession | null {
  const token = extractSessionToken(req);
  if (!token) {
    return null;
  }

  const session = getSessionByToken(db, token);
  if (!session) {
    return null;
  }

  const expiresMs = Date.parse(session.expires_at);
  if (Number.isNaN(expiresMs) || expiresMs <= Date.now()) {
    return null;
  }

  const user = getUserById(db, session.user_id);
  if (!user) {
    return null;
  }

  const merchant = getMerchantByUserId(db, user.id);
  return { user, session, merchant };
}
