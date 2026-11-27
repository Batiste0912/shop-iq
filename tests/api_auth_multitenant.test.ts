import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { initSchema } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import {
  addProduct,
  createSession,
  createUser,
  deleteSession,
  getDailySales,
  getMerchantByUserId,
  getProducts,
  getSalesHistory,
  getSessionByToken,
  getUserByEmail,
  getUserById,
  upsertMerchantForUser,
} from '../src/db/repositories.ts';
import {
  SESSION_COOKIE_NAME,
  buildClearSessionCookie,
  buildSessionCookie,
  extractSessionToken,
  generateSessionToken,
  getAuthenticatedSession,
  hashPassword,
  verifyPassword,
} from '../src/auth/authService.ts';
import { createServer } from '../src/api/server.ts';

function createCleanDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  seedDatabase(db);
  return db;
}

async function withServer(
  dbOrPath: DatabaseSync | string | undefined,
  fn: (baseUrl: string, server: http.Server) => Promise<void>
): Promise<void> {
  const server = createServer(dbOrPath as any);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await fn(baseUrl, server);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function extractCookiePair(setCookieHeader: string | null): string {
  assert.ok(setCookieHeader, 'Expected Set-Cookie header to be present');
  const firstPart = setCookieHeader.split(';')[0]?.trim();
  assert.ok(firstPart && firstPart.startsWith(`${SESSION_COOKIE_NAME}=`), 'Expected shopiq_session cookie');
  return firstPart;
}

async function registerUser(
  baseUrl: string,
  payload: { email: string; password: string; owner_name?: string }
) {
  const res = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  const cookieHeader = res.headers.get('set-cookie');
  return { res, data, cookieHeader };
}

// ---------------------------------------------------------------------------
// 1. Contract Tests for Consumed `reads` Interfaces
// ---------------------------------------------------------------------------

test('contract(authService): hashes/verifies passwords, builds cookies, and resolves active vs expired sessions', () => {
  assert.equal(SESSION_COOKIE_NAME, 'shopiq_session');

  const { hash, salt } = hashPassword('StrongPass123!');
  assert.equal(verifyPassword('StrongPass123!', hash, salt), true);
  assert.equal(verifyPassword('WrongPass999!', hash, salt), false);
  assert.equal(verifyPassword('', hash, salt), false);

  const token = generateSessionToken();
  assert.ok(token.length >= 32);

  const setCookie = buildSessionCookie(token);
  assert.equal(setCookie.includes(`${SESSION_COOKIE_NAME}=`), true);
  assert.equal(setCookie.includes('HttpOnly'), true);

  const clearCookie = buildClearSessionCookie();
  assert.equal(clearCookie.includes(`${SESSION_COOKIE_NAME}=;`), true);
  assert.equal(clearCookie.includes('Max-Age=0'), true);

  assert.equal(
    extractSessionToken({ headers: { authorization: `Bearer ${token}` } }),
    token
  );
  assert.equal(
    extractSessionToken({ headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` } }),
    token
  );
  assert.equal(extractSessionToken({ headers: {} }), null);

  const db = createCleanDb();
  const user = createUser(db, {
    email: 'contract-auth@boston.test',
    password_hash: hash,
    password_salt: salt,
    owner_name: 'Claire',
  });
  createSession(db, {
    token,
    user_id: user.id,
    expires_at: new Date(Date.now() + 60_000).toISOString(),
  });
  const active = getAuthenticatedSession({ headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` } }, db);
  assert.ok(active !== null);
  assert.equal(active.user.id, user.id);
  assert.equal(active.merchant, null);

  // Failure mode: expired or deleted session returns null
  const expiredToken = generateSessionToken();
  createSession(db, {
    token: expiredToken,
    user_id: user.id,
    expires_at: new Date(Date.now() - 60_000).toISOString(),
  });
  assert.equal(
    getAuthenticatedSession({ headers: { authorization: `Bearer ${expiredToken}` } }, db),
    null
  );
});

test('contract(repositories): user, session, merchant, product, and sales queries isolate per tenant', () => {
  const db = createCleanDb();
  const pw = hashPassword('TenantPass1!');
  const userA = createUser(db, {
    email: 'Alice@Boston.test',
    password_hash: pw.hash,
    password_salt: pw.salt,
    owner_name: 'Alice',
  });
  const userB = createUser(db, {
    email: 'bob@boston.test',
    password_hash: pw.hash,
    password_salt: pw.salt,
    owner_name: 'Bob',
  });

  assert.equal(getUserByEmail(db, 'alice@boston.test')?.id, userA.id);
  assert.equal(getUserById(db, userB.id)?.email, 'bob@boston.test');
  // Failure mode: unknown email returns null
  assert.equal(getUserByEmail(db, 'unknown@boston.test'), null);

  const sessionToken = generateSessionToken();
  createSession(db, {
    token: sessionToken,
    user_id: userA.id,
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
  });
  assert.equal(getSessionByToken(db, sessionToken)?.user_id, userA.id);
  assert.equal(deleteSession(db, sessionToken), true);
  assert.equal(getSessionByToken(db, sessionToken), null);

  const merchantA = upsertMerchantForUser(db, userA.id, {
    name: 'Stand Alice',
    location: 'Boston Common',
    activity_type: 'Bakery',
    instagram_handle: '@alice',
    onboarding_completed: 1,
  });
  const merchantB = upsertMerchantForUser(db, userB.id, {
    name: 'Stand Bob',
    location: 'Faneuil Hall',
    activity_type: 'Coffee',
    instagram_handle: '@bob',
    onboarding_completed: 1,
  });

  assert.equal(getMerchantByUserId(db, userA.id)?.id, merchantA.id);
  assert.equal(getMerchantByUserId(db, userB.id)?.id, merchantB.id);

  addProduct(
    db,
    {
      name: 'Croissant Alice',
      category: 'Pastry',
      price: 4.5,
      cost: 1.2,
      stock: 20,
      threshold: 5,
      perishable: 1,
      expiry_date: '2026-11-30',
      sensitivity: 'Neutre',
    },
    merchantA.id
  );

  assert.equal(getProducts(db, merchantA.id).length, 1);
  assert.equal(getProducts(db, merchantB.id).length, 0);
  assert.equal(getDailySales(db, merchantB.id).length, 0);
  assert.equal(getSalesHistory(db, merchantB.id).length, 0);
});

test('contract(seed): seedDatabase leaves 0 tenant rows and populates boston_weather & boston_events', () => {
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  // Pre-insert dirty tenant data to ensure seedDatabase wipes it (failure/recovery mode)
  const pw = hashPassword('DirtyData123!');
  const dirtyUser = createUser(db, {
    email: 'dirty@boston.test',
    password_hash: pw.hash,
    password_salt: pw.salt,
  });
  upsertMerchantForUser(db, dirtyUser.id, {
    name: 'Dirty Stand',
    location: 'Back Bay',
    activity_type: 'Tea',
    instagram_handle: '',
  });

  seedDatabase(db);

  const tablesZero = ['users', 'sessions', 'merchants', 'products', 'daily_sales', 'sales_history'];
  for (const table of tablesZero) {
    const row = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number };
    assert.equal(row.count, 0, `Expected 0 rows in ${table} after seedDatabase`);
  }

  const weatherRow = db.prepare('SELECT COUNT(*) AS count FROM boston_weather').get() as { count: number };
  const eventsRow = db.prepare('SELECT COUNT(*) AS count FROM boston_events').get() as { count: number };
  assert.equal(weatherRow.count > 0, true, 'Expected boston_weather to be populated');
  assert.equal(eventsRow.count > 0, true, 'Expected boston_events to be populated');
});

// ---------------------------------------------------------------------------
// 2. Auth Routes (`src/api/routes/auth.ts`)
// ---------------------------------------------------------------------------

test('auth routes: POST /api/auth/register validates email & password, rejects duplicates with 409, and creates session', async () => {
  const db = createCleanDb();
  await withServer(db, async (baseUrl) => {
    // Failure mode 1: invalid email -> 400
    const badEmailRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email', password: 'Password123!' }),
    });
    assert.equal(badEmailRes.status, 400);

    // Failure mode 2: short password (< 8 chars) -> 400
    const shortPwRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'valid@boston.test', password: 'short' }),
    });
    assert.equal(shortPwRes.status, 400);

    // Success: valid registration -> 201 + cookie + token + user + merchant: null
    const { res, data, cookieHeader } = await registerUser(baseUrl, {
      email: 'alice@boston.test',
      password: 'Password123!',
      owner_name: 'Alice',
    });
    assert.equal(res.status, 201);
    assert.equal(data.success, true);
    assert.ok(typeof data.user?.id === 'string' && data.user.id.length > 0);
    assert.equal(data.user.email, 'alice@boston.test');
    assert.equal(data.user.owner_name, 'Alice');
    assert.equal(data.merchant, null);
    assert.equal(data.onboardingCompleted, false);
    assert.ok(typeof data.token === 'string' && data.token.length > 0);
    assert.ok(cookieHeader && cookieHeader.includes(`${SESSION_COOKIE_NAME}=`));

    // Failure mode 3: duplicate email -> 409
    const dupRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ALICE@boston.test', password: 'Password123!' }),
    });
    assert.equal(dupRes.status, 409);
  });
});

test('auth routes: POST /api/auth/login rejects bad credentials with 401 and returns session + onboarding status on success', async () => {
  const db = createCleanDb();
  await withServer(db, async (baseUrl) => {
    const reg = await registerUser(baseUrl, {
      email: 'bob@boston.test',
      password: 'BobPassword1!',
      owner_name: 'Bob',
    });
    assert.equal(reg.res.status, 201);

    // Failure mode 1: unknown email -> 401
    const unknownRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ghost@boston.test', password: 'BobPassword1!' }),
    });
    assert.equal(unknownRes.status, 401);

    // Failure mode 2: wrong password -> 401
    const wrongPwRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@boston.test', password: 'WrongPassword!' }),
    });
    assert.equal(wrongPwRes.status, 401);

    // Success before onboarding
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@boston.test', password: 'BobPassword1!' }),
    });
    assert.equal(loginRes.status, 200);
    const loginData = await loginRes.json();
    assert.equal(loginData.success, true);
    assert.equal(loginData.user.email, 'bob@boston.test');
    assert.equal(loginData.merchant, null);
    assert.equal(loginData.onboardingCompleted, false);
    assert.ok(typeof loginData.token === 'string' && loginData.token.length > 0);
    assert.ok((loginRes.headers.get('set-cookie') ?? '').includes(`${SESSION_COOKIE_NAME}=`));

    // Complete onboarding and re-login to verify onboardingCompleted === true
    const setupRes = await fetch(`${baseUrl}/api/onboarding/setup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginData.token}`,
      },
      body: JSON.stringify({ name: 'Bob Coffee', products: [] }),
    });
    assert.equal(setupRes.status, 201);

    const loginAfterRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@boston.test', password: 'BobPassword1!' }),
    });
    assert.equal(loginAfterRes.status, 200);
    const loginAfterData = await loginAfterRes.json();
    assert.equal(loginAfterData.onboardingCompleted, true);
    assert.equal(loginAfterData.merchant?.name, 'Bob Coffee');
  });
});

test('auth routes: GET /api/auth/me & POST /api/auth/logout enforce session lifecycle and clear DB session', async () => {
  const db = createCleanDb();
  await withServer(db, async (baseUrl) => {
    // Failure mode: unauthenticated /api/auth/me -> 401 with explicit payload
    const unauthMe = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(unauthMe.status, 401);
    const unauthData = await unauthMe.json();
    assert.equal(unauthData.authenticated, false);
    assert.equal(unauthData.user, null);
    assert.equal(unauthData.merchant, null);
    assert.equal(unauthData.onboardingCompleted, false);

    const reg = await registerUser(baseUrl, {
      email: 'carol@boston.test',
      password: 'CarolPass123!',
      owner_name: 'Carol',
    });
    const cookie = extractCookiePair(reg.cookieHeader);
    const token = reg.data.token as string;
    assert.ok(getSessionByToken(db, token) !== null);

    // Authenticated via Cookie
    const meCookieRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie },
    });
    assert.equal(meCookieRes.status, 200);
    const meCookieData = await meCookieRes.json();
    assert.equal(meCookieData.authenticated, true);
    assert.equal(meCookieData.user.email, 'carol@boston.test');
    assert.equal(meCookieData.merchant, null);
    assert.equal(meCookieData.onboardingCompleted, false);

    // Logout deletes session from DB and sets clearing cookie
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(logoutRes.status, 200);
    const logoutData = await logoutRes.json();
    assert.equal(logoutData.success, true);
    const clearHeader = logoutRes.headers.get('set-cookie') ?? '';
    assert.equal(clearHeader.includes(`${SESSION_COOKIE_NAME}=`), true);
    assert.equal(clearHeader.includes('Max-Age=0'), true);
    assert.equal(getSessionByToken(db, token), null);

    // Failure mode: subsequent /api/auth/me with logged-out cookie/token returns 401
    const postLogoutCookieMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie },
    });
    assert.equal(postLogoutCookieMe.status, 401);

    const postLogoutBearerMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(postLogoutBearerMe.status, 401);
  });
});

// ---------------------------------------------------------------------------
// 3. Onboarding & Merchant Routes (`src/api/routes/onboarding.ts`)
// ---------------------------------------------------------------------------

test('onboarding routes: GET /api/onboarding/status isolates per user and never leaks another user merchant', async () => {
  const db = createCleanDb();
  await withServer(db, async (baseUrl) => {
    // Unauthenticated status
    const unauthStatus = await fetch(`${baseUrl}/api/onboarding/status`);
    assert.equal(unauthStatus.status, 200);
    assert.deepEqual(await unauthStatus.json(), {
      authenticated: false,
      completed: false,
      user: null,
      merchant: null,
    });

    // User A registers and completes onboarding
    const userA = await registerUser(baseUrl, {
      email: 'ownerA@boston.test',
      password: 'PasswordA1!',
      owner_name: 'Owner A',
    });
    const tokenA = userA.data.token as string;
    const setupA = await fetch(`${baseUrl}/api/onboarding/setup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({
        name: 'Shop A',
        location: 'Back Bay',
        category: 'Bakery',
        instagram: '@shopA',
        products: [],
      }),
    });
    assert.equal(setupA.status, 201);

    // Unauthenticated status STILL returns false & null even after User A completed onboarding
    const unauthAfterA = await fetch(`${baseUrl}/api/onboarding/status`);
    assert.equal(unauthAfterA.status, 200);
    assert.deepEqual(await unauthAfterA.json(), {
      authenticated: false,
      completed: false,
      user: null,
      merchant: null,
    });

    // User B registers (not onboarded yet) -> must see completed: false, merchant: null
    const userB = await registerUser(baseUrl, {
      email: 'ownerB@boston.test',
      password: 'PasswordB1!',
      owner_name: 'Owner B',
    });
    const statusB = await fetch(`${baseUrl}/api/onboarding/status`, {
      headers: { Authorization: `Bearer ${userB.data.token}` },
    });
    assert.equal(statusB.status, 200);
    const dataB = await statusB.json();
    assert.equal(dataB.authenticated, true);
    assert.equal(dataB.completed, false);
    assert.equal(dataB.user?.email, 'ownerb@boston.test');
    assert.equal(dataB.merchant, null);

    // User A sees completed: true and Shop A
    const statusA = await fetch(`${baseUrl}/api/onboarding/status`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(statusA.status, 200);
    const dataA = await statusA.json();
    assert.equal(dataA.authenticated, true);
    assert.equal(dataA.completed, true);
    assert.equal(dataA.merchant?.name, 'Shop A');
  });
});

test('onboarding routes: POST /api/onboarding/setup requires auth & name, allows 0 products, and isolates product replacement', async () => {
  const db = createCleanDb();
  await withServer(db, async (baseUrl) => {
    // Failure mode 1: unauthenticated -> 401
    const unauthSetup = await fetch(`${baseUrl}/api/onboarding/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'No Auth Shop' }),
    });
    assert.equal(unauthSetup.status, 401);

    const userA = await registerUser(baseUrl, {
      email: 'setupA@boston.test',
      password: 'PasswordA1!',
      owner_name: 'Initial A',
    });
    const userB = await registerUser(baseUrl, {
      email: 'setupB@boston.test',
      password: 'PasswordB1!',
      owner_name: 'Initial B',
    });
    const tokenA = userA.data.token as string;
    const tokenB = userB.data.token as string;

    // Failure mode 2: missing name -> 400
    const missingNameRes = await fetch(`${baseUrl}/api/onboarding/setup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ location: 'Boston Common', products: [] }),
    });
    assert.equal(missingNameRes.status, 400);

    // Success with 0 products (empty array) and optional fields omitted
    const zeroProductsRes = await fetch(`${baseUrl}/api/onboarding/setup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({
        name: 'Minimalist Stand A',
        owner_name: 'Updated Owner A',
        products: [],
      }),
    });
    assert.equal(zeroProductsRes.status, 201);

    // Verify owner_name updated in users table & merchant defaults location/category/instagram to ''
    const updatedUserA = getUserById(db, userA.data.user.id);
    assert.equal(updatedUserA?.owner_name, 'Updated Owner A');
    const merchantA = getMerchantByUserId(db, userA.data.user.id);
    assert.ok(merchantA !== null);
    assert.equal(merchantA.onboarding_completed, 1);
    assert.equal(merchantA.location, '');
    assert.equal(merchantA.activity_type, '');
    assert.equal(merchantA.instagram_handle, '');
    assert.equal(getProducts(db, merchantA.id).length, 0);

    // User A sets up 1 product
    const setupAWithProd = await fetch(`${baseUrl}/api/onboarding/setup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({
        name: 'Minimalist Stand A',
        products: [
          {
            name: 'Product A1',
            category: 'Drinks',
            price: 5,
            cost: 1.5,
            stock: 20,
            threshold: 5,
            perishable: 0,
            expiry_date: null,
            sensitivity: 'Neutre',
          },
        ],
      }),
    });
    assert.equal(setupAWithProd.status, 201);

    // User B sets up with omitted products (also 0 products allowed -> 201) -> must NOT delete User A's products
    const setupBRes = await fetch(`${baseUrl}/api/onboarding/setup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenB}`,
      },
      body: JSON.stringify({
        name: 'Stand B',
      }),
    });
    assert.equal(setupBRes.status, 201);

    // User A's Product A1 must still exist!
    const prodListA = getProducts(db, merchantA.id);
    assert.equal(prodListA.length, 1);
    assert.equal(prodListA[0].name, 'Product A1');

    // User B adds Product B1 via setup; then User A re-runs setup with Product A2 -> ONLY User A's products are replaced
    const setupBProd = await fetch(`${baseUrl}/api/onboarding/setup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenB}`,
      },
      body: JSON.stringify({
        name: 'Stand B',
        products: [
          {
            name: 'Product B1',
            category: 'Snacks',
            price: 4,
            cost: 1,
            stock: 15,
            threshold: 3,
            perishable: 0,
            expiry_date: null,
            sensitivity: 'Neutre',
          },
        ],
      }),
    });
    assert.equal(setupBProd.status, 201);

    const setupA2 = await fetch(`${baseUrl}/api/onboarding/setup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({
        name: 'Minimalist Stand A',
        products: [
          {
            name: 'Product A2',
            category: 'Drinks',
            price: 6,
            cost: 2,
            stock: 30,
            threshold: 5,
            perishable: 0,
            expiry_date: null,
            sensitivity: 'Froid',
          },
        ],
      }),
    });
    assert.equal(setupA2.status, 201);

    const merchantB = getMerchantByUserId(db, userB.data.user.id)!;
    assert.deepEqual(
      getProducts(db, merchantA.id).map((p) => p.name),
      ['Product A2']
    );
    assert.deepEqual(
      getProducts(db, merchantB.id).map((p) => p.name),
      ['Product B1']
    );
  });
});

test('onboarding routes: PUT /api/merchant & POST /api/merchant require auth and update only current user merchant & owner_name', async () => {
  const db = createCleanDb();
  await withServer(db, async (baseUrl) => {
    // Failure mode: unauthenticated PUT and POST -> 401
    const unauthPut = await fetch(`${baseUrl}/api/merchant`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hacked' }),
    });
    assert.equal(unauthPut.status, 401);

    const unauthPost = await fetch(`${baseUrl}/api/merchant`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hacked' }),
    });
    assert.equal(unauthPost.status, 401);

    const userA = await registerUser(baseUrl, {
      email: 'merchA@boston.test',
      password: 'PasswordA1!',
      owner_name: 'Alice',
    });
    const userB = await registerUser(baseUrl, {
      email: 'merchB@boston.test',
      password: 'PasswordB1!',
      owner_name: 'Bob',
    });

    await fetch(`${baseUrl}/api/onboarding/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA.data.token}` },
      body: JSON.stringify({ name: 'Alice Bakery', location: 'South End', products: [] }),
    });
    await fetch(`${baseUrl}/api/onboarding/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userB.data.token}` },
      body: JSON.stringify({ name: 'Bob Tea', location: 'Cambridge', products: [] }),
    });

    const putB = await fetch(`${baseUrl}/api/merchant`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userB.data.token}` },
      body: JSON.stringify({
        name: 'Bob Matcha Bar',
        owner_name: 'Robert',
        location: 'Harvard Square',
      }),
    });
    assert.equal(putB.status, 200);

    const postB = await fetch(`${baseUrl}/api/merchant`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userB.data.token}` },
      body: JSON.stringify({ instagram: '@bobmatcha' }),
    });
    assert.equal(postB.status, 200);

    const merchantA = getMerchantByUserId(db, userA.data.user.id)!;
    const merchantB = getMerchantByUserId(db, userB.data.user.id)!;
    assert.equal(merchantA.name, 'Alice Bakery');
    assert.equal(getUserById(db, userA.data.user.id)?.owner_name, 'Alice');

    assert.equal(merchantB.name, 'Bob Matcha Bar');
    assert.equal(merchantB.location, 'Harvard Square');
    assert.equal(merchantB.instagram_handle, '@bobmatcha');
    assert.equal(getUserById(db, userB.data.user.id)?.owner_name, 'Robert');
  });
});

// ---------------------------------------------------------------------------
// 4. Products & Sales Multi-Tenant Isolation (`products.ts` & `sales.ts`)
// ---------------------------------------------------------------------------

test('products & sales routes: return 401 when unauthenticated on all endpoints', async () => {
  const db = createCleanDb();
  await withServer(db, async (baseUrl) => {
    const endpoints: Array<{ method: string; path: string; body?: unknown }> = [
      { method: 'GET', path: '/api/products' },
      { method: 'POST', path: '/api/products', body: { name: 'X', price: 5, stock: 10 } },
      { method: 'PATCH', path: '/api/products/1', body: { stock: 5 } },
      { method: 'DELETE', path: '/api/products/1' },
      { method: 'GET', path: '/api/sales' },
      {
        method: 'POST',
        path: '/api/sales/daily',
        body: { date: '2026-11-26', total_revenue: 100, transaction_count: 10 },
      },
      {
        method: 'POST',
        path: '/api/sales/import-batch',
        body: { records: [{ date: '2026-11-26', product_name: 'X', quantity: 2, revenue: 10 }] },
      },
    ];

    for (const ep of endpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: ep.body ? { 'Content-Type': 'application/json' } : undefined,
        body: ep.body ? JSON.stringify(ep.body) : undefined,
      });
      assert.equal(res.status, 401, `Expected 401 for unauthenticated ${ep.method} ${ep.path}`);
    }
  });
});

test('products & sales routes: enforce strict multi-tenant isolation, 400 when user has no merchant, and 404 on cross-tenant product PATCH/DELETE', async () => {
  const db = createCleanDb();
  await withServer(db, async (baseUrl) => {
    const userA = await registerUser(baseUrl, {
      email: 'tenantA@boston.test',
      password: 'PasswordA1!',
      owner_name: 'Tenant A',
    });
    const userB = await registerUser(baseUrl, {
      email: 'tenantB@boston.test',
      password: 'PasswordB1!',
      owner_name: 'Tenant B',
    });
    const tokenA = userA.data.token as string;
    const tokenB = userB.data.token as string;

    // User A completes onboarding
    const setupA = await fetch(`${baseUrl}/api/onboarding/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ name: 'Tenant A Shop', products: [] }),
    });
    assert.equal(setupA.status, 201);

    // User A creates a product, a daily sale, and a sales batch
    const createProdA = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        name: 'Hot Cocoa A',
        category: 'Drinks',
        price: 6,
        cost: 1.5,
        stock: 40,
        threshold: 8,
        perishable: 1,
        expiry_date: '2026-11-30',
        sensitivity: 'Froid',
      }),
    });
    assert.equal(createProdA.status, 201);
    const prodA = await createProdA.json();
    const prodAId = prodA.id ?? prodA.product?.id;
    assert.ok(prodAId !== undefined, 'Created product must return an id');

    const dailyA = await fetch(`${baseUrl}/api/sales/daily`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        date: '2026-11-26',
        total_revenue: 850,
        transaction_count: 64,
        star_product: 'Hot Cocoa A',
        context_notes: 'Cold evening',
      }),
    });
    assert.equal(dailyA.status, 201);

    const batchA = await fetch(`${baseUrl}/api/sales/import-batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        records: [
          {
            date: '2026-11-25',
            product_name: 'Hot Cocoa A',
            quantity: 25,
            revenue: 150,
          },
        ],
      }),
    });
    assert.equal(batchA.status, 200);

    // User B (NO merchant yet): GET returns empty; writes return 400
    const getProdsBNoMerchant = await fetch(`${baseUrl}/api/products`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(getProdsBNoMerchant.status, 200);
    assert.deepEqual(await getProdsBNoMerchant.json(), []);

    const getSalesBNoMerchant = await fetch(`${baseUrl}/api/sales`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(getSalesBNoMerchant.status, 200);
    assert.deepEqual(await getSalesBNoMerchant.json(), { daily: [], history: [] });

    // Failure modes: User B writes without a merchant -> 400
    const writeProdBNoMerchant = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({
        name: 'Unauthorized Prod',
        category: 'Drinks',
        price: 5,
        cost: 1,
        stock: 10,
        threshold: 2,
        perishable: 0,
        expiry_date: null,
        sensitivity: 'Neutre',
      }),
    });
    assert.equal(writeProdBNoMerchant.status, 400);

    const writeDailyBNoMerchant = await fetch(`${baseUrl}/api/sales/daily`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({
        date: '2026-11-26',
        total_revenue: 100,
        transaction_count: 10,
      }),
    });
    assert.equal(writeDailyBNoMerchant.status, 400);

    const writeBatchBNoMerchant = await fetch(`${baseUrl}/api/sales/import-batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({
        records: [{ date: '2026-11-26', product_name: 'X', quantity: 1, revenue: 5 }],
      }),
    });
    assert.equal(writeBatchBNoMerchant.status, 400);

    // User B creates own merchant
    const setupB = await fetch(`${baseUrl}/api/onboarding/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ name: 'Tenant B Shop', products: [] }),
    });
    assert.equal(setupB.status, 201);

    // User B still sees [] products and { daily: [], history: [] }
    const getProdsB = await fetch(`${baseUrl}/api/products`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(getProdsB.status, 200);
    assert.deepEqual(await getProdsB.json(), []);

    const getSalesB = await fetch(`${baseUrl}/api/sales`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(getSalesB.status, 200);
    assert.deepEqual(await getSalesB.json(), { daily: [], history: [] });

    // Cross-tenant PATCH & DELETE by User B targeting User A's product ID -> 404, User A's product untouched
    const crossPatch = await fetch(`${baseUrl}/api/products/${prodAId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ stock: 999 }),
    });
    assert.equal(crossPatch.status, 404);

    const crossDelete = await fetch(`${baseUrl}/api/products/${prodAId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(crossDelete.status, 404);

    // Verify User A's product is intact and User A can still see/update/delete it
    const getProdsA = await fetch(`${baseUrl}/api/products`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(getProdsA.status, 200);
    const listA = await getProdsA.json();
    assert.equal(listA.length, 1);
    assert.equal(listA[0].stock, 40);

    const patchA = await fetch(`${baseUrl}/api/products/${prodAId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ stock: 55 }),
    });
    assert.equal(patchA.status, 200);

    const delA = await fetch(`${baseUrl}/api/products/${prodAId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(delA.status, 200);
  });
});

// ---------------------------------------------------------------------------
// 5. Context, Clean Server Boot & CORS (`context.ts` & `server.ts`)
// ---------------------------------------------------------------------------

test('context & server: createServer(":memory:") starts clean, GET /api/context never leaks merchants, and CORS includes Cookie/Authorization/PATCH', async () => {
  await withServer(':memory:', async (baseUrl) => {
    // 1. CORS headers check (OPTIONS preflight and GET response)
    const optionsRes = await fetch(`${baseUrl}/api/context`, { method: 'OPTIONS' });
    const allowHeaders = (optionsRes.headers.get('access-control-allow-headers') ?? '').toLowerCase();
    const allowMethods = (optionsRes.headers.get('access-control-allow-methods') ?? '').toUpperCase();
    assert.equal(allowHeaders.includes('cookie'), true, 'CORS Allow-Headers must include Cookie');
    assert.equal(allowHeaders.includes('authorization'), true, 'CORS Allow-Headers must include Authorization');
    assert.equal(allowMethods.includes('PATCH'), true, 'CORS Allow-Methods must include PATCH');

    // 2. Clean boot check: unauthenticated /api/context has merchant: null and populated weather/events
    const cleanContextRes = await fetch(`${baseUrl}/api/context`);
    assert.equal(cleanContextRes.status, 200);
    const cleanContext = await cleanContextRes.json();
    assert.equal(cleanContext.merchant, null);
    assert.equal(Array.isArray(cleanContext.weather) && cleanContext.weather.length > 0, true);
    assert.equal(Array.isArray(cleanContext.events) && cleanContext.events.length > 0, true);

    // 3. Register User A & complete onboarding
    const userA = await registerUser(baseUrl, {
      email: 'ctxA@boston.test',
      password: 'PasswordA1!',
      owner_name: 'Context Owner',
    });
    const tokenA = userA.data.token as string;
    const setupA = await fetch(`${baseUrl}/api/onboarding/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ name: 'Private Merchant A', location: 'Beacon Hill', products: [] }),
    });
    assert.equal(setupA.status, 201);

    // Failure mode: unauthenticated /api/context MUST still return merchant: null (never leaks User A's merchant)
    const unauthContextAfterA = await fetch(`${baseUrl}/api/context`);
    assert.equal(unauthContextAfterA.status, 200);
    const unauthData = await unauthContextAfterA.json();
    assert.equal(unauthData.merchant, null);

    // Authenticated as User A returns User A's merchant + weather + events
    const authContextA = await fetch(`${baseUrl}/api/context`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(authContextA.status, 200);
    const authDataA = await authContextA.json();
    assert.equal(authDataA.merchant?.name, 'Private Merchant A');
    assert.equal(Array.isArray(authDataA.weather) && authDataA.weather.length > 0, true);
    assert.equal(Array.isArray(authDataA.events) && authDataA.events.length > 0, true);
  });
});
