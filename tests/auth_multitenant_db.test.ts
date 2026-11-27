import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import { getDatabase, initSchema } from '../src/db/connection.ts';
import * as authService from '../src/auth/authService.ts';
import * as repositories from '../src/db/repositories.ts';
import { seedDatabase } from '../src/db/seed.ts';

function getTableColumns(db: DatabaseSync, tableName: string): Array<{ name: string; type: string; notnull: number; dflt_value: string | null }> {
  return db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{
    name: string;
    type: string;
    notnull: number;
    dflt_value: string | null;
  }>;
}

function createSampleProduct(name: string, stock = 20) {
  return {
    name,
    category: 'Boissons Chaudes',
    price: 6.5,
    cost: 1.5,
    stock,
    threshold: 5,
    perishable: 1,
    expiry_date: '2026-12-01',
    sensitivity: 'Froid',
  };
}

// ============================================================================
// 1. Schema & Connection (src/db/schema.sql & src/db/connection.ts)
// ============================================================================

test('schema: initSchema creates users and sessions tables with required columns and unique email', () => {
  const db = getDatabase(':memory:');
  initSchema(db);

  const userCols = getTableColumns(db, 'users').map(c => c.name);
  for (const col of ['id', 'email', 'password_hash', 'password_salt', 'owner_name', 'created_at']) {
    assert.ok(userCols.includes(col), `users table must contain column ${col}`);
  }

  const sessionCols = getTableColumns(db, 'sessions').map(c => c.name);
  for (const col of ['token', 'user_id', 'created_at', 'expires_at']) {
    assert.ok(sessionCols.includes(col), `sessions table must contain column ${col}`);
  }

  db.prepare(
    `INSERT INTO users (id, email, password_hash, password_salt, owner_name, created_at)
     VALUES ('u1', 'dup@boston.test', 'h1', 's1', 'Owner 1', '2026-11-26T00:00:00Z')`
  ).run();

  assert.throws(
    () => {
      db.prepare(
        `INSERT INTO users (id, email, password_hash, password_salt, owner_name, created_at)
         VALUES ('u2', 'dup@boston.test', 'h2', 's2', 'Owner 2', '2026-11-26T00:00:00Z')`
      ).run();
    },
    'users.email must enforce UNIQUE constraint'
  );
});

test('schema: deleting a user cascades and deletes their sessions (ON DELETE CASCADE)', () => {
  const db = getDatabase(':memory:');
  initSchema(db);

  db.prepare(
    `INSERT INTO users (id, email, password_hash, password_salt, owner_name, created_at)
     VALUES ('u_del', 'cascade@boston.test', 'h', 's', 'Cascade', '2026-11-26T00:00:00Z')`
  ).run();
  db.prepare(
    `INSERT INTO sessions (token, user_id, created_at, expires_at)
     VALUES ('tok_cascade', 'u_del', '2026-11-26T00:00:00Z', '2026-12-26T00:00:00Z')`
  ).run();

  db.prepare(`DELETE FROM users WHERE id = 'u_del'`).run();

  const remaining = db.prepare(`SELECT token FROM sessions WHERE token = 'tok_cascade'`).get();
  assert.equal(remaining ?? null, null, 'session should be deleted when parent user is deleted');
});

test('schema: merchants has user_id with partial unique index and tenant tables have merchant_id NOT NULL DEFAULT empty', () => {
  const db = getDatabase(':memory:');
  initSchema(db);

  const merchantUserCol = getTableColumns(db, 'merchants').find(c => c.name === 'user_id');
  assert.ok(merchantUserCol, 'merchants table must have user_id column');

  const indexes = db.prepare(`PRAGMA index_list('merchants')`).all() as Array<{ name: string; unique: number }>;
  const idx = indexes.find(i => i.name === 'idx_merchants_user_id');
  assert.ok(idx && idx.unique === 1, 'merchants must have unique index idx_merchants_user_id');

  // Multiple NULL user_id rows must be allowed by partial index (WHERE user_id IS NOT NULL)
  db.prepare(
    `INSERT INTO merchants (id, user_id, name, location, activity_type, instagram_handle)
     VALUES ('m_null_1', NULL, 'Shop 1', 'Boston', 'Cafe', '@s1')`
  ).run();
  db.prepare(
    `INSERT INTO merchants (id, user_id, name, location, activity_type, instagram_handle)
     VALUES ('m_null_2', NULL, 'Shop 2', 'Boston', 'Cafe', '@s2')`
  ).run();

  // Duplicate non-null user_id must fail
  db.prepare(
    `INSERT INTO users (id, email, password_hash, password_salt, created_at)
     VALUES ('u_idx', 'idx@boston.test', 'h', 's', '2026-11-26T00:00:00Z')`
  ).run();
  db.prepare(
    `INSERT INTO merchants (id, user_id, name, location, activity_type, instagram_handle)
     VALUES ('m_u1', 'u_idx', 'Shop U1', 'Boston', 'Cafe', '@u1')`
  ).run();
  assert.throws(() => {
    db.prepare(
      `INSERT INTO merchants (id, user_id, name, location, activity_type, instagram_handle)
       VALUES ('m_u2', 'u_idx', 'Shop U2', 'Boston', 'Cafe', '@u2')`
    ).run();
  }, 'duplicate non-null user_id in merchants must violate idx_merchants_user_id');

  for (const table of ['products', 'daily_sales', 'sales_history']) {
    const col = getTableColumns(db, table).find(c => c.name === 'merchant_id');
    assert.ok(col, `${table} must have merchant_id column`);
    assert.equal(col.notnull, 1, `${table}.merchant_id must be NOT NULL`);
    assert.equal(col.dflt_value, "''", `${table}.merchant_id must default to ''`);
  }
});

test('schema: calling initSchema twice is idempotent and preserves existing data', () => {
  const db = getDatabase(':memory:');
  initSchema(db);

  db.prepare(
    `INSERT INTO users (id, email, password_hash, password_salt, owner_name, created_at)
     VALUES ('u_idem', 'idem@boston.test', 'h', 's', 'Idem', '2026-11-26T00:00:00Z')`
  ).run();

  initSchema(db);

  const row = db.prepare(`SELECT id, email FROM users WHERE id = 'u_idem'`).get() as { id: string; email: string } | undefined;
  assert.equal(row?.id, 'u_idem');
  assert.equal(row?.email, 'idem@boston.test');
});

test('schema: initSchema migrates older pre-existing tables missing user_id and merchant_id via ALTER TABLE', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE merchants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      activity_type TEXT NOT NULL DEFAULT '',
      instagram_handle TEXT NOT NULL DEFAULT '',
      notification_sms TEXT DEFAULT '',
      notification_email TEXT DEFAULT '',
      onboarding_completed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT ''
    );
    CREATE TABLE products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '',
      price REAL NOT NULL DEFAULT 0,
      cost REAL NOT NULL DEFAULT 0,
      stock INTEGER NOT NULL DEFAULT 0,
      threshold INTEGER NOT NULL DEFAULT 5,
      perishable INTEGER NOT NULL DEFAULT 0,
      expiry_date TEXT,
      sensitivity TEXT DEFAULT ''
    );
    CREATE TABLE daily_sales (
      id TEXT PRIMARY KEY,
      date TEXT NOT NULL,
      total_revenue REAL NOT NULL DEFAULT 0,
      transaction_count INTEGER NOT NULL DEFAULT 0,
      star_product TEXT DEFAULT '',
      context_notes TEXT DEFAULT ''
    );
    CREATE TABLE sales_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      product_name TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 0,
      revenue REAL NOT NULL DEFAULT 0
    );
    INSERT INTO merchants (id, name) VALUES ('legacy_m1', 'Legacy Shop');
    INSERT INTO products (id, name, stock) VALUES ('legacy_p1', 'Legacy Cocoa', 12);
  `);

  initSchema(db);

  assert.ok(
    getTableColumns(db, 'merchants').some(c => c.name === 'user_id'),
    'migrated merchants table must have user_id'
  );
  for (const table of ['products', 'daily_sales', 'sales_history']) {
    assert.ok(
      getTableColumns(db, table).some(c => c.name === 'merchant_id'),
      `migrated ${table} table must have merchant_id`
    );
  }

  const migratedProduct = db.prepare(`SELECT merchant_id FROM products WHERE id = 'legacy_p1'`).get() as { merchant_id: string };
  assert.equal(migratedProduct.merchant_id, '');
});

// ============================================================================
// 2. Auth Service (src/auth/authService.ts)
// ============================================================================

test('authService: exports SESSION_COOKIE_NAME and generateSessionToken produces unique 64-char hex tokens', () => {
  assert.equal(authService.SESSION_COOKIE_NAME, 'shopiq_session');

  const t1 = authService.generateSessionToken();
  const t2 = authService.generateSessionToken();
  assert.match(t1, /^[0-9a-f]{64}$/i, 'session token must be a 64-char hex string');
  assert.match(t2, /^[0-9a-f]{64}$/i, 'session token must be a 64-char hex string');
  assert.notEqual(t1, t2, 'session tokens must be unique across calls');
});

test('authService: hashPassword uses random 16-byte salt and verifyPassword validates matching vs wrong passwords', () => {
  const password = 'BostonWinter!2026';
  const res1 = authService.hashPassword(password);
  const res2 = authService.hashPassword(password);

  assert.equal(typeof res1.hash, 'string');
  assert.equal(typeof res1.salt, 'string');
  assert.notEqual(res1.hash, password);
  assert.ok(!res1.hash.includes(password), 'hash must not contain plaintext password');
  assert.notEqual(res1.salt, res2.salt, 'each call must generate a random salt');
  assert.notEqual(res1.hash, res2.hash, 'different salts must yield different hashes');

  const is16ByteHex = /^[0-9a-f]{32}$/i.test(res1.salt);
  const is16ByteBase64 = Buffer.from(res1.salt, 'base64').length === 16 && res1.salt.length >= 22;
  assert.ok(is16ByteHex || is16ByteBase64, 'salt must encode 16 random bytes');

  assert.equal(authService.verifyPassword(password, res1.hash, res1.salt), true);
  assert.equal(authService.verifyPassword('WrongPassword!', res1.hash, res1.salt), false);
});

test('authService: parseCookies, buildSessionCookie, and buildClearSessionCookie format and parse cookies', () => {
  const parsed = authService.parseCookies('theme=winter; shopiq_session=abc123def; extra=a=b');
  assert.equal(parsed.theme, 'winter');
  assert.equal(parsed.shopiq_session, 'abc123def');
  assert.equal(parsed.extra, 'a=b');

  assert.deepEqual(authService.parseCookies(undefined), {});
  assert.deepEqual(authService.parseCookies(''), {});

  const cookie = authService.buildSessionCookie('tok_abc', 7200);
  assert.ok(cookie.includes('shopiq_session=tok_abc'), 'cookie must include shopiq_session=<token>');
  assert.ok(/HttpOnly/i.test(cookie), 'cookie must include HttpOnly');
  assert.ok(/SameSite=Lax/i.test(cookie), 'cookie must include SameSite=Lax');
  assert.ok(/Path=\//i.test(cookie), 'cookie must include Path=/');
  assert.ok(/Max-Age=7200/i.test(cookie), 'cookie must include requested Max-Age');

  const cleared = authService.buildClearSessionCookie();
  assert.ok(cleared.includes('shopiq_session='), 'clear cookie must clear shopiq_session');
  assert.ok(/Max-Age=0/i.test(cleared) || /Expires=Thu, 01 Jan 1970/i.test(cleared), 'clear cookie must expire immediately');
  assert.ok(/HttpOnly/i.test(cleared), 'clear cookie must include HttpOnly');
  assert.ok(/SameSite=Lax/i.test(cleared), 'clear cookie must include SameSite=Lax');
  assert.ok(/Path=\//i.test(cleared), 'clear cookie must include Path=/');
});

test('authService: extractSessionToken reads Bearer and Cookie headers and returns null when absent', () => {
  assert.equal(
    authService.extractSessionToken({ headers: { authorization: 'Bearer bearer_tok_1' } } as any),
    'bearer_tok_1'
  );
  assert.equal(
    authService.extractSessionToken({ headers: { cookie: 'foo=1; shopiq_session=cookie_tok_2; bar=2' } } as any),
    'cookie_tok_2'
  );
  assert.equal(authService.extractSessionToken({ headers: {} } as any), null);
  assert.equal(
    authService.extractSessionToken({ headers: { authorization: 'Basic dXNlcjpwYXNz' } } as any),
    null
  );
});

test('authService: getAuthenticatedSession returns { user, session, merchant } for valid active Bearer and Cookie sessions', () => {
  const db = getDatabase(':memory:');
  initSchema(db);

  const { hash, salt } = authService.hashPassword('pass1234');
  const user = repositories.createUser(db, {
    email: 'owner@chalet.boston',
    password_hash: hash,
    password_salt: salt,
    owner_name: 'Claire',
  });
  const merchant = repositories.upsertMerchantForUser(db, user.id, {
    name: 'Chalet Claire',
    owner_name: 'Claire',
    location: 'Boston Common',
    activity_type: 'Boulangerie',
    instagram_handle: '@chaletclaire',
  });
  const token = authService.generateSessionToken();
  const futureExpiry = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  repositories.createSession(db, { token, user_id: user.id, expires_at: futureExpiry });

  const fromBearer = authService.getAuthenticatedSession(
    { headers: { authorization: `Bearer ${token}` } } as any,
    db
  );
  assert.ok(fromBearer, 'valid Bearer session must resolve');
  assert.equal(fromBearer.user.id, user.id);
  assert.equal(fromBearer.session.token, token);
  assert.equal(fromBearer.merchant?.id, merchant.id);

  const fromCookie = authService.getAuthenticatedSession(
    { headers: { cookie: `shopiq_session=${token}` } } as any,
    db
  );
  assert.ok(fromCookie, 'valid Cookie session must resolve');
  assert.equal(fromCookie.user.id, user.id);
});

test('authService: getAuthenticatedSession returns null when token is missing', () => {
  const db = getDatabase(':memory:');
  initSchema(db);

  const result = authService.getAuthenticatedSession({ headers: {} } as any, db);
  assert.equal(result, null);
});

test('authService: getAuthenticatedSession returns null when token is unknown', () => {
  const db = getDatabase(':memory:');
  initSchema(db);

  const result = authService.getAuthenticatedSession(
    { headers: { authorization: `Bearer ${authService.generateSessionToken()}` } } as any,
    db
  );
  assert.equal(result, null);
});

test('authService: getAuthenticatedSession returns null when session is expired', () => {
  const db = getDatabase(':memory:');
  initSchema(db);

  const { hash, salt } = authService.hashPassword('pass1234');
  const user = repositories.createUser(db, {
    email: 'expired@chalet.boston',
    password_hash: hash,
    password_salt: salt,
  });
  const token = authService.generateSessionToken();
  const pastExpiry = new Date(Date.now() - 60 * 1000).toISOString();
  repositories.createSession(db, { token, user_id: user.id, expires_at: pastExpiry });

  const result = authService.getAuthenticatedSession(
    { headers: { cookie: `shopiq_session=${token}` } } as any,
    db
  );
  assert.equal(result, null);
});

// ============================================================================
// 3. Repositories & Strict Tenant Scoping (src/db/repositories.ts)
// ============================================================================

test('repositories: createUser normalizes email, getUserByEmail matches case-insensitively, and duplicate email fails', () => {
  const db = getDatabase(':memory:');
  initSchema(db);

  const user = repositories.createUser(db, {
    email: '  Marc.Dupont@Boston.EDU  ',
    password_hash: 'h1',
    password_salt: 's1',
    owner_name: 'Marc',
  });

  assert.equal(user.email, 'marc.dupont@boston.edu');
  assert.equal(repositories.getUserByEmail(db, 'MARC.DUPONT@boston.edu ')?.id, user.id);
  assert.equal(repositories.getUserById(db, user.id)?.email, 'marc.dupont@boston.edu');
  assert.equal(repositories.getUserByEmail(db, 'nobody@boston.edu') ?? null, null);

  assert.throws(() => {
    repositories.createUser(db, {
      email: 'MARC.DUPONT@BOSTON.EDU',
      password_hash: 'h2',
      password_salt: 's2',
    });
  }, 'duplicate email with different casing must be rejected');
});

test('repositories: updateUserOwnerName updates only the specified user', () => {
  const db = getDatabase(':memory:');
  initSchema(db);

  const u1 = repositories.createUser(db, {
    email: 'u1@shop.test',
    password_hash: 'h1',
    password_salt: 's1',
    owner_name: 'Old Name',
  });
  const u2 = repositories.createUser(db, {
    email: 'u2@shop.test',
    password_hash: 'h2',
    password_salt: 's2',
    owner_name: 'Other Name',
  });

  repositories.updateUserOwnerName(db, u1.id, 'New Name');

  assert.equal(repositories.getUserById(db, u1.id)?.owner_name, 'New Name');
  assert.equal(repositories.getUserById(db, u2.id)?.owner_name, 'Other Name');
});

test('repositories: session CRUD supports createSession, getSessionByToken, deleteSession, and deleteUserSessions', () => {
  const db = getDatabase(':memory:');
  initSchema(db);

  const u1 = repositories.createUser(db, { email: 's1@shop.test', password_hash: 'h', password_salt: 's' });
  const u2 = repositories.createUser(db, { email: 's2@shop.test', password_hash: 'h', password_salt: 's' });
  const exp = new Date(Date.now() + 3600_000).toISOString();

  repositories.createSession(db, { token: 'tok_a1', user_id: u1.id, expires_at: exp });
  repositories.createSession(db, { token: 'tok_a2', user_id: u1.id, expires_at: exp });
  repositories.createSession(db, { token: 'tok_b1', user_id: u2.id, expires_at: exp });

  assert.equal(repositories.getSessionByToken(db, 'tok_a1')?.user_id, u1.id);
  assert.equal(repositories.getSessionByToken(db, 'missing') ?? null, null);

  repositories.deleteSession(db, 'tok_a1');
  assert.equal(repositories.getSessionByToken(db, 'tok_a1') ?? null, null);
  assert.equal(repositories.getSessionByToken(db, 'tok_a2')?.user_id, u1.id);

  repositories.deleteUserSessions(db, u1.id);
  assert.equal(repositories.getSessionByToken(db, 'tok_a2') ?? null, null);
  assert.equal(repositories.getSessionByToken(db, 'tok_b1')?.user_id, u2.id);
});

test('repositories: upsertMerchantForUser isolates User A and User B and updates same user without collision', () => {
  const db = getDatabase(':memory:');
  initSchema(db);

  const userA = repositories.createUser(db, { email: 'a@shop.test', password_hash: 'h', password_salt: 's', owner_name: 'Alice' });
  const userB = repositories.createUser(db, { email: 'b@shop.test', password_hash: 'h', password_salt: 's', owner_name: 'Bob' });

  const merchantA = repositories.upsertMerchantForUser(db, userA.id, {
    name: 'Alice Cocoa',
    owner_name: 'Alice',
    location: 'Back Bay',
    activity_type: 'Cafe',
    instagram_handle: '@alicecocoa',
    notification_email: 'a@shop.test',
    onboarding_completed: 0,
  });
  const merchantB = repositories.upsertMerchantForUser(db, userB.id, {
    name: 'Bob Pastries',
    owner_name: 'Bob',
    location: 'Seaport',
    activity_type: 'Bakery',
    instagram_handle: '@bobpastries',
    onboarding_completed: 1,
  });

  assert.notEqual(merchantA.id, merchantB.id);
  assert.equal(repositories.getMerchantByUserId(db, userA.id)?.id, merchantA.id);
  assert.equal(repositories.getMerchantById(db, merchantB.id)?.name, 'Bob Pastries');

  const updatedA = repositories.upsertMerchantForUser(db, userA.id, {
    name: 'Alice Cocoa Updated',
    owner_name: 'Alice M.',
    location: 'Newbury St',
    activity_type: 'Cafe',
    instagram_handle: '@alicecocoa_new',
    onboarding_completed: 1,
  });

  assert.equal(updatedA.id, merchantA.id, 'upsert for same user must update existing merchant row');
  assert.equal(updatedA.name, 'Alice Cocoa Updated');
  assert.equal(updatedA.onboarding_completed, 1);
  assert.equal(repositories.getMerchantByUserId(db, userB.id)?.name, 'Bob Pastries');

  const countA = (db.prepare(`SELECT COUNT(*) AS cnt FROM merchants WHERE user_id = ?`).get(userA.id) as { cnt: number }).cnt;
  assert.equal(countA, 1);
});

test('repositories: products CRUD enforces strict merchantId tenant scoping', () => {
  const db = getDatabase(':memory:');
  initSchema(db);

  const userA = repositories.createUser(db, { email: 'pa@shop.test', password_hash: 'h', password_salt: 's' });
  const userB = repositories.createUser(db, { email: 'pb@shop.test', password_hash: 'h', password_salt: 's' });
  const merchantA = repositories.upsertMerchantForUser(db, userA.id, {
    name: 'Shop A',
    location: 'Boston',
    activity_type: 'Cafe',
    instagram_handle: '@shopa',
  });
  const merchantB = repositories.upsertMerchantForUser(db, userB.id, {
    name: 'Shop B',
    location: 'Cambridge',
    activity_type: 'Cafe',
    instagram_handle: '@shopb',
  });

  const prodA = repositories.addProduct(db, createSampleProduct('Chocolat Chaud A', 25), merchantA.id);
  const prodB = repositories.addProduct(db, createSampleProduct('Matcha Latte B', 15), merchantB.id);

  const listA = repositories.getProducts(db, merchantA.id);
  const listB = repositories.getProducts(db, merchantB.id);
  assert.equal(listA.length, 1);
  assert.equal(listA[0].id, prodA.id);
  assert.equal(listB.length, 1);
  assert.equal(listB[0].id, prodB.id);

  // Cross-tenant stock update must fail and leave Merchant A untouched
  const crossUpdate = repositories.updateProductStock(db, prodA.id, { delta: 5 }, merchantB.id);
  assert.equal(crossUpdate, null);
  assert.equal(repositories.getProducts(db, merchantA.id)[0].stock, 25);

  // Own-tenant stock update succeeds
  const ownUpdate = repositories.updateProductStock(db, prodA.id, { delta: 5 }, merchantA.id);
  assert.ok(ownUpdate);
  assert.equal(ownUpdate.stock, 30);

  // Cross-tenant delete must return false and leave Merchant A product intact
  const crossDelete = repositories.deleteProduct(db, prodA.id, merchantB.id);
  assert.equal(crossDelete, false);
  assert.equal(repositories.getProducts(db, merchantA.id).length, 1);

  // Own-tenant delete succeeds
  const ownDelete = repositories.deleteProduct(db, prodA.id, merchantA.id);
  assert.equal(ownDelete, true);
  assert.equal(repositories.getProducts(db, merchantA.id).length, 0);
  assert.equal(repositories.getProducts(db, merchantB.id).length, 1);
});

test('repositories: daily_sales and sales_history enforce strict merchantId tenant scoping', () => {
  const db = getDatabase(':memory:');
  initSchema(db);

  const userA = repositories.createUser(db, { email: 'sa@shop.test', password_hash: 'h', password_salt: 's' });
  const userB = repositories.createUser(db, { email: 'sb@shop.test', password_hash: 'h', password_salt: 's' });
  const merchantA = repositories.upsertMerchantForUser(db, userA.id, {
    name: 'Sales Shop A',
    location: 'Boston',
    activity_type: 'Cafe',
    instagram_handle: '@salesa',
  });
  const merchantB = repositories.upsertMerchantForUser(db, userB.id, {
    name: 'Sales Shop B',
    location: 'Boston',
    activity_type: 'Cafe',
    instagram_handle: '@salesb',
  });

  repositories.addDailySale(
    db,
    {
      date: '2026-11-26',
      total_revenue: 920.5,
      transaction_count: 64,
      star_product: 'Cidre Chaud A',
      context_notes: 'Merchant A note',
    },
    merchantA.id
  );
  repositories.addDailySale(
    db,
    {
      date: '2026-11-26',
      total_revenue: 310.0,
      transaction_count: 20,
      star_product: 'Brioche B',
      context_notes: 'Merchant B note',
    },
    merchantB.id
  );

  const dailyA = repositories.getDailySales(db, merchantA.id);
  const dailyB = repositories.getDailySales(db, merchantB.id);
  assert.equal(dailyA.length, 1);
  assert.equal(dailyA[0].star_product, 'Cidre Chaud A');
  assert.equal(dailyB.length, 1);
  assert.equal(dailyB[0].star_product, 'Brioche B');

  repositories.insertSalesHistoryBatch(
    db,
    [
      { date: '2026-11-25', product_name: 'Cidre Chaud A', quantity: 18, revenue: 117.0 },
      { date: '2026-11-26', product_name: 'Sablé A', quantity: 10, revenue: 55.0 },
    ],
    merchantA.id
  );
  repositories.insertSalesHistoryBatch(
    db,
    [{ date: '2026-11-26', product_name: 'Brioche B', quantity: 7, revenue: 42.0 }],
    merchantB.id
  );

  const histA = repositories.getSalesHistory(db, merchantA.id);
  const histB = repositories.getSalesHistory(db, merchantB.id);
  assert.equal(histA.length, 2);
  assert.ok(histA.every(r => r.product_name.endsWith('A')));
  assert.equal(histB.length, 1);
  assert.equal(histB[0].product_name, 'Brioche B');
});

// ============================================================================
// 4. Seed & Autonomous Boston Context (src/db/seed.ts)
// ============================================================================

test('seed: seedDatabase wipes all user and tenant tables even when pre-populated and seeds only Boston context', () => {
  const db = getDatabase(':memory:');
  initSchema(db);

  // Pre-populate every user/tenant table to ensure seedDatabase wipes them all
  const user = repositories.createUser(db, {
    email: 'stale@shop.test',
    password_hash: 'h',
    password_salt: 's',
    owner_name: 'Stale Owner',
  });
  repositories.createSession(db, {
    token: 'stale_token',
    user_id: user.id,
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
  });
  const merchant = repositories.upsertMerchantForUser(db, user.id, {
    name: 'Stale Merchant',
    location: 'Boston',
    activity_type: 'Cafe',
    instagram_handle: '@stale',
  });
  repositories.addProduct(db, createSampleProduct('Stale Product', 10), merchant.id);
  repositories.addDailySale(
    db,
    { date: '2026-11-20', total_revenue: 100, transaction_count: 10, star_product: 'Stale Product', context_notes: '' },
    merchant.id
  );
  repositories.insertSalesHistoryBatch(
    db,
    [{ date: '2026-11-20', product_name: 'Stale Product', quantity: 5, revenue: 25 }],
    merchant.id
  );

  seedDatabase(db);

  for (const table of ['sessions', 'users', 'merchants', 'products', 'daily_sales', 'sales_history']) {
    const count = (db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as { cnt: number }).cnt;
    assert.equal(count, 0, `${table} must have 0 rows after seedDatabase(db)`);
  }

  const weatherCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM boston_weather`).get() as { cnt: number }).cnt;
  const eventsCount = (db.prepare(`SELECT COUNT(*) AS cnt FROM boston_events`).get() as { cnt: number }).cnt;
  assert.ok(weatherCount > 0, 'boston_weather must have > 0 rows');
  assert.ok(eventsCount > 0, 'boston_events must have > 0 rows');
});

test('seed: seedDatabase populates Boston weather/events covering 2026-11-17 and 2026-11-26 through 2026-12-05', () => {
  const db = getDatabase(':memory:');
  initSchema(db);
  seedDatabase(db);

  const weatherRows = db.prepare(`SELECT * FROM boston_weather`).all() as Array<Record<string, unknown>>;
  const eventRows = db.prepare(`SELECT * FROM boston_events`).all() as Array<Record<string, unknown>>;

  const serializedContext = JSON.stringify({ weatherRows, eventRows });

  const requiredDates = [
    '2026-11-17',
    '2026-11-26',
    '2026-11-27',
    '2026-11-28',
    '2026-11-29',
    '2026-11-30',
    '2026-12-01',
    '2026-12-02',
    '2026-12-03',
    '2026-12-04',
    '2026-12-05',
  ];

  for (const date of requiredDates) {
    assert.ok(
      serializedContext.includes(date),
      `seeded boston_weather / boston_events must cover date ${date}`
    );
  }
});
