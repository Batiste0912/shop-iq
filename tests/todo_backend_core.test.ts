import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

async function startTestServer(dbOrPath?: string | DatabaseSync) {
  const { createServer } = await import('../src/api/server.ts');
  const server = createServer(dbOrPath ?? ':memory:');
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://localhost:${address.port}`;
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return { server, baseUrl, close };
}

function saveAndClearEnv(keys: string[]) {
  const snapshot = new Map<string, string | undefined>();
  for (const key of keys) {
    snapshot.set(key, process.env[key]);
    delete process.env[key];
  }
  return () => {
    for (const [key, value] of snapshot.entries()) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  };
}

// ============================================================================
// 1. src/config/env.ts — loadDotEnv
// ============================================================================

test('env: loadDotEnv walks parent directories from startDir to load GEMINI_API_KEY', async () => {
  const { loadDotEnv } = await import('../src/config/env.ts');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'boston-env-parent-'));
  const nestedDir = path.join(tmpRoot, 'a', 'b', 'c');
  fs.mkdirSync(nestedDir, { recursive: true });
  fs.writeFileSync(path.join(tmpRoot, '.env'), 'GEMINI_API_KEY=parent-dir-key-123\n', 'utf8');

  const restoreEnv = saveAndClearEnv(['GEMINI_API_KEY']);
  try {
    loadDotEnv(nestedDir);
    assert.equal(process.env.GEMINI_API_KEY, 'parent-dir-key-123');
  } finally {
    restoreEnv();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('env: loadDotEnv detects .graph/worktrees/<name> and loads .env from main repository root', async () => {
  const { loadDotEnv } = await import('../src/config/env.ts');
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'boston-env-worktree-'));
  const worktreeSubdir = path.join(repoRoot, '.graph', 'worktrees', 'backend_core_fixes', 'src', 'api');
  fs.mkdirSync(worktreeSubdir, { recursive: true });
  fs.writeFileSync(path.join(repoRoot, '.env'), 'GEMINI_API_KEY=worktree-root-key-456\n', 'utf8');

  const restoreEnv = saveAndClearEnv(['GEMINI_API_KEY']);
  try {
    loadDotEnv(worktreeSubdir);
    assert.equal(process.env.GEMINI_API_KEY, 'worktree-root-key-456');
  } finally {
    restoreEnv();
    fs.rmSync(repoRoot, { recursive: true, force: true });
  }
});

test('env: loadDotEnv supports export prefix, single/double quotes, CRLF line endings, and # comments', async () => {
  const { loadDotEnv } = await import('../src/config/env.ts');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'boston-env-syntax-'));
  const envContent = [
    '# Full line comment',
    'export GEMINI_API_KEY="double-quoted-crlf-key"',
    "TEST_TODO_SINGLE='single-quoted-val'",
    'export TEST_TODO_PLAIN=plain_value',
    '# TEST_TODO_COMMENTED=should_not_load',
    '',
  ].join('\r\n');
  fs.writeFileSync(path.join(tmpRoot, '.env'), envContent, 'utf8');

  const keys = ['GEMINI_API_KEY', 'TEST_TODO_SINGLE', 'TEST_TODO_PLAIN', 'TEST_TODO_COMMENTED'];
  const restoreEnv = saveAndClearEnv(keys);
  try {
    loadDotEnv(tmpRoot);
    assert.equal(process.env.GEMINI_API_KEY, 'double-quoted-crlf-key');
    assert.equal(process.env.TEST_TODO_SINGLE, 'single-quoted-val');
    assert.equal(process.env.TEST_TODO_PLAIN, 'plain_value');
    assert.equal(process.env.TEST_TODO_COMMENTED, undefined);
  } finally {
    restoreEnv();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

// ============================================================================
// 2. src/db/schema.sql & src/db/connection.ts — owner_name & idempotent migration
// ============================================================================

test('db: fresh initSchema creates merchants table with NOT NULL owner_name column defaulting to empty string', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);

  const columns = db.prepare('PRAGMA table_info(merchants)').all() as Array<{
    name: string;
    notnull: number;
    dflt_value: string | null;
  }>;
  const ownerCol = columns.find((c) => c.name === 'owner_name');
  assert.ok(ownerCol, 'merchants table must include owner_name column');
  assert.equal(ownerCol.notnull, 1, 'owner_name must be NOT NULL');

  db.prepare(
    `INSERT INTO merchants (id, name, location, activity_type) VALUES ('m1', 'Chalet Test', 'Boston Common', 'Food')`
  ).run();
  const row = db.prepare(`SELECT owner_name FROM merchants WHERE id = 'm1'`).get() as { owner_name: string };
  assert.equal(row.owner_name, '');
});

test('db: initSchema idempotently migrates legacy merchants table lacking owner_name without losing rows', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const db = new DatabaseSync(':memory:');

  db.exec(`
    CREATE TABLE merchants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      location TEXT NOT NULL,
      activity_type TEXT NOT NULL,
      instagram_handle TEXT,
      notification_sms INTEGER DEFAULT 0,
      notification_email INTEGER DEFAULT 0,
      onboarding_completed INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO merchants (id, name, location, activity_type, onboarding_completed)
    VALUES ('legacy_1', 'Legacy Chalet', 'Boston Common', 'Cocoa', 1);
  `);

  initSchema(db);
  // Second call must remain idempotent and not throw duplicate column error
  initSchema(db);

  const columns = db.prepare('PRAGMA table_info(merchants)').all() as Array<{ name: string }>;
  assert.ok(columns.some((c) => c.name === 'owner_name'), 'owner_name column must be added by migration');

  const legacyRow = db.prepare(`SELECT name, owner_name FROM merchants WHERE id = 'legacy_1'`).get() as {
    name: string;
    owner_name: string;
  };
  assert.equal(legacyRow.name, 'Legacy Chalet');
  assert.equal(legacyRow.owner_name, '');
});

// ============================================================================
// 3. src/db/repositories.ts — owner_name, updateProductStock, deleteProduct
// ============================================================================

test('repositories: upsertMerchant persists owner_name and getMerchant returns it', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const { upsertMerchant, getMerchant } = await import('../src/db/repositories.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);

  upsertMerchant(db, {
    id: 'default',
    name: 'Chalet Beacon',
    owner_name: 'Camille',
    location: 'Boston Common',
    activity_type: 'Crêpes',
    instagram_handle: '@chaletbeacon',
    notification_sms: 1,
    notification_email: 1,
    onboarding_completed: 1,
  });

  const merchant = getMerchant(db);
  assert.ok(merchant);
  assert.equal(merchant.owner_name, 'Camille');
});

test('repositories: updateProductStock with delta updates stock and clamps negative stock to 0', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const { addProduct, getProducts, updateProductStock } = await import('../src/db/repositories.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);

  const added = addProduct(db, {
    name: 'Chocolat Chaud',
    category: 'Boissons',
    price: 5.5,
    cost: 1.5,
    stock: 10,
    threshold: 3,
    perishable: 1,
    expiry_date: '2026-11-30',
    sensitivity: 'Froid',
  });
  const id = added && typeof added === 'object' && 'id' in added ? (added as { id: number | string }).id : getProducts(db)[0].id;

  const incremented = updateProductStock(db, id, { delta: 5 });
  assert.ok(incremented);
  assert.equal(incremented.stock, 15);

  const clamped = updateProductStock(db, id, { delta: -100 });
  assert.ok(clamped);
  assert.equal(clamped.stock, 0);
});

test('repositories: updateProductStock with explicit stock sets stock and clamps negative stock to 0', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const { addProduct, getProducts, updateProductStock } = await import('../src/db/repositories.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);

  const added = addProduct(db, {
    name: 'Gaufre Liégeoise',
    category: 'Snacks',
    price: 4.5,
    cost: 1.0,
    stock: 20,
    threshold: 5,
    perishable: 1,
    expiry_date: '2026-11-30',
    sensitivity: 'Neutre',
  });
  const id = added && typeof added === 'object' && 'id' in added ? (added as { id: number | string }).id : getProducts(db)[0].id;

  const setExact = updateProductStock(db, id, { stock: 42 });
  assert.ok(setExact);
  assert.equal(setExact.stock, 42);

  const clamped = updateProductStock(db, id, { stock: -7 });
  assert.ok(clamped);
  assert.equal(clamped.stock, 0);
});

test('repositories: updateProductStock returns null when product id does not exist', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const { updateProductStock } = await import('../src/db/repositories.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);

  const result = updateProductStock(db, 999999, { delta: 5 });
  assert.equal(result, null);
});

test('repositories: deleteProduct returns true when row is deleted and false when id does not exist', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const { addProduct, getProducts, deleteProduct } = await import('../src/db/repositories.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);

  const added = addProduct(db, {
    name: 'Cidre Chaud',
    category: 'Boissons',
    price: 6.0,
    cost: 2.0,
    stock: 12,
    threshold: 4,
    perishable: 1,
    expiry_date: '2026-11-30',
    sensitivity: 'Froid',
  });
  const id = added && typeof added === 'object' && 'id' in added ? (added as { id: number | string }).id : getProducts(db)[0].id;

  assert.equal(deleteProduct(db, id), true);
  assert.equal(deleteProduct(db, id), false);
  assert.equal(deleteProduct(db, 999999), false);
});

// ============================================================================
// 4. src/api/server.ts — CORS PATCH & PATCH JSON body parsing
// ============================================================================

test('server: CORS Access-Control-Allow-Methods includes PATCH', async () => {
  const { baseUrl, close } = await startTestServer(':memory:');
  try {
    const res = await fetch(`${baseUrl}/api/health`, { method: 'OPTIONS' });
    const allowMethods = res.headers.get('access-control-allow-methods') ?? '';
    assert.ok(
      allowMethods.toUpperCase().includes('PATCH'),
      `Expected Access-Control-Allow-Methods to include PATCH, got: "${allowMethods}"`
    );
  } finally {
    await close();
  }
});

test('server: parses JSON body for PATCH requests', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const { addProduct, getProducts } = await import('../src/db/repositories.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);

  const added = addProduct(db, {
    name: 'Brezel Boston',
    category: 'Snacks',
    price: 4.0,
    cost: 1.0,
    stock: 10,
    threshold: 2,
    perishable: 0,
    expiry_date: null,
    sensitivity: 'Neutre',
  });
  const id = added && typeof added === 'object' && 'id' in added ? (added as { id: number | string }).id : getProducts(db)[0].id;

  const { baseUrl, close } = await startTestServer(db);
  try {
    const res = await fetch(`${baseUrl}/api/products/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delta: 3 }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.stock, 13);
  } finally {
    await close();
  }
});

// ============================================================================
// 5. src/api/routes/onboarding.ts — owner_name & clearing instagram
// ============================================================================

test('onboarding: POST /api/onboarding/setup accepts owner_name and GET /api/onboarding/status returns it', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const { baseUrl, close } = await startTestServer(db);

  try {
    const setupRes = await fetch(`${baseUrl}/api/onboarding/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Chalet Tremont',
        owner_name: 'Claire',
        location: 'Boston Common',
        category: 'Boissons Chaudes',
        instagram: '@chalet_tremont',
        products: [
          { name: 'Chocolat Chaud', category: 'Boissons', price: 5.5, cost: 1.5, stock: 30, threshold: 5 },
        ],
      }),
    });
    assert.equal(setupRes.status, 201);

    const statusRes = await fetch(`${baseUrl}/api/onboarding/status`);
    assert.equal(statusRes.status, 200);
    const statusData = await statusRes.json();
    assert.equal(statusData.merchant.owner_name, 'Claire');
  } finally {
    await close();
  }
});

test('onboarding: POST /api/onboarding/setup accepts ownerName / firstName aliases as owner_name', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const { baseUrl, close } = await startTestServer(db);

  try {
    const setupRes = await fetch(`${baseUrl}/api/onboarding/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Chalet Alias',
        ownerName: 'Lucas',
        location: 'Boston Common',
        category: 'Snacks',
        products: [
          { name: 'Gaufre', category: 'Snacks', price: 4.5, cost: 1.0, stock: 20, threshold: 5 },
        ],
      }),
    });
    assert.equal(setupRes.status, 201);

    const statusRes = await fetch(`${baseUrl}/api/onboarding/status`);
    const statusData = await statusRes.json();
    assert.equal(statusData.merchant.owner_name, 'Lucas');
  } finally {
    await close();
  }
});

test('onboarding: PUT /api/merchant updates owner_name (including firstName alias) and persists in SQLite', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const { upsertMerchant } = await import('../src/db/repositories.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  upsertMerchant(db, {
    id: 'default',
    name: 'Chalet Initial',
    owner_name: 'Old Owner',
    location: 'Boston Common',
    activity_type: 'Food',
    instagram_handle: '@initial',
    notification_sms: 0,
    notification_email: 0,
    onboarding_completed: 1,
  });

  const { baseUrl, close } = await startTestServer(db);
  try {
    const putRes = await fetch(`${baseUrl}/api/merchant`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ firstName: 'Sophie' }),
    });
    assert.equal(putRes.status, 200);

    const statusRes = await fetch(`${baseUrl}/api/onboarding/status`);
    const statusData = await statusRes.json();
    assert.equal(statusData.merchant.owner_name, 'Sophie');
  } finally {
    await close();
  }
});

test('onboarding: PUT /api/merchant allows clearing instagram / instagram_handle to empty string', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const { upsertMerchant, getMerchant } = await import('../src/db/repositories.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  upsertMerchant(db, {
    id: 'default',
    name: 'Chalet Social',
    owner_name: 'Marc',
    location: 'Boston Common',
    activity_type: 'Food',
    instagram_handle: '@boston_chalet',
    notification_sms: 0,
    notification_email: 0,
    onboarding_completed: 1,
  });

  const { baseUrl, close } = await startTestServer(db);
  try {
    const putRes = await fetch(`${baseUrl}/api/merchant`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instagram: '' }),
    });
    assert.equal(putRes.status, 200);

    const statusRes = await fetch(`${baseUrl}/api/onboarding/status`);
    const statusData = await statusRes.json();
    assert.equal(statusData.merchant.instagram_handle, '');
    assert.equal(getMerchant(db)?.instagram_handle, '');
  } finally {
    await close();
  }
});

// ============================================================================
// 6. src/api/routes/products.ts — price >= 0, PATCH, DELETE 404
// ============================================================================

test('products: POST /api/products accepts price: 0 with status 201', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const { baseUrl, close } = await startTestServer(db);

  try {
    const res = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Échantillon Gratuit',
        category: 'Promo',
        price: 0,
        cost: 0.25,
        stock: 50,
        threshold: 10,
      }),
    });
    assert.equal(res.status, 201);
    const created = await res.json();
    assert.equal(created.price, 0);
  } finally {
    await close();
  }
});

test('products: POST /api/products rejects negative price with status 400', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const { baseUrl, close } = await startTestServer(db);

  try {
    const res = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Prix Négatif',
        category: 'Snacks',
        price: -1,
        cost: 1.0,
        stock: 10,
        threshold: 2,
      }),
    });
    assert.equal(res.status, 400);
  } finally {
    await close();
  }
});

test('products: PATCH /api/products/:id with positive delta updates stock and persists in SQLite', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const { addProduct, getProducts } = await import('../src/db/repositories.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const added = addProduct(db, {
    name: 'Vin Chaud Sans Alcool',
    category: 'Boissons',
    price: 5.0,
    cost: 1.4,
    stock: 15,
    threshold: 5,
    perishable: 1,
    expiry_date: '2026-11-30',
    sensitivity: 'Froid',
  });
  const id = added && typeof added === 'object' && 'id' in added ? (added as { id: number | string }).id : getProducts(db)[0].id;

  const { baseUrl, close } = await startTestServer(db);
  try {
    const patchRes = await fetch(`${baseUrl}/api/products/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delta: 10 }),
    });
    assert.equal(patchRes.status, 200);
    const updated = await patchRes.json();
    assert.equal(updated.stock, 25);

    const listRes = await fetch(`${baseUrl}/api/products`);
    const products = (await listRes.json()) as Array<{ id: number | string; stock: number }>;
    assert.equal(products.find((p) => p.id === id)?.stock, 25);
  } finally {
    await close();
  }
});

test('products: PATCH /api/products/:id with negative delta clamps stock to 0', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const { addProduct, getProducts } = await import('../src/db/repositories.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const added = addProduct(db, {
    name: 'Churros',
    category: 'Snacks',
    price: 4.5,
    cost: 1.0,
    stock: 5,
    threshold: 2,
    perishable: 1,
    expiry_date: '2026-11-30',
    sensitivity: 'Neutre',
  });
  const id = added && typeof added === 'object' && 'id' in added ? (added as { id: number | string }).id : getProducts(db)[0].id;

  const { baseUrl, close } = await startTestServer(db);
  try {
    const patchRes = await fetch(`${baseUrl}/api/products/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delta: -99 }),
    });
    assert.equal(patchRes.status, 200);
    const updated = await patchRes.json();
    assert.equal(updated.stock, 0);
  } finally {
    await close();
  }
});

test('products: PATCH /api/products/:id with explicit stock updates stock and persists in SQLite', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const { addProduct, getProducts } = await import('../src/db/repositories.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const added = addProduct(db, {
    name: 'Marrons Chauds',
    category: 'Snacks',
    price: 6.0,
    cost: 2.0,
    stock: 10,
    threshold: 5,
    perishable: 1,
    expiry_date: '2026-11-30',
    sensitivity: 'Froid',
  });
  const id = added && typeof added === 'object' && 'id' in added ? (added as { id: number | string }).id : getProducts(db)[0].id;

  const { baseUrl, close } = await startTestServer(db);
  try {
    const patchRes = await fetch(`${baseUrl}/api/products/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stock: 64 }),
    });
    assert.equal(patchRes.status, 200);
    const updated = await patchRes.json();
    assert.equal(updated.stock, 64);
    assert.equal(getProducts(db).find((p) => p.id === id)?.stock, 64);
  } finally {
    await close();
  }
});

test('products: PATCH /api/products/:id returns 404 for unknown product id', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const { baseUrl, close } = await startTestServer(db);

  try {
    const res = await fetch(`${baseUrl}/api/products/999999`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delta: 1 }),
    });
    assert.equal(res.status, 404);
  } finally {
    await close();
  }
});

test('products: PATCH /api/products/:id returns 400 for invalid body', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const { addProduct, getProducts } = await import('../src/db/repositories.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const added = addProduct(db, {
    name: 'Café Filtre',
    category: 'Boissons',
    price: 3.5,
    cost: 0.7,
    stock: 30,
    threshold: 10,
    perishable: 0,
    expiry_date: null,
    sensitivity: 'Froid',
  });
  const id = added && typeof added === 'object' && 'id' in added ? (added as { id: number | string }).id : getProducts(db)[0].id;

  const { baseUrl, close } = await startTestServer(db);
  try {
    const res = await fetch(`${baseUrl}/api/products/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delta: 'not-a-number' }),
    });
    assert.equal(res.status, 400);
  } finally {
    await close();
  }
});

test('products: DELETE /api/products/:id returns 200 and removes product from SQLite', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const { addProduct, getProducts } = await import('../src/db/repositories.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const added = addProduct(db, {
    name: 'Cookie Choco',
    category: 'Snacks',
    price: 3.5,
    cost: 1.0,
    stock: 15,
    threshold: 5,
    perishable: 1,
    expiry_date: '2026-11-30',
    sensitivity: 'Neutre',
  });
  const id = added && typeof added === 'object' && 'id' in added ? (added as { id: number | string }).id : getProducts(db)[0].id;

  const { baseUrl, close } = await startTestServer(db);
  try {
    const delRes = await fetch(`${baseUrl}/api/products/${id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    assert.equal(getProducts(db).length, 0);
  } finally {
    await close();
  }
});

test('products: DELETE /api/products/:id returns 404 when product id does not exist', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const { baseUrl, close } = await startTestServer(db);

  try {
    const delRes = await fetch(`${baseUrl}/api/products/999999`, { method: 'DELETE' });
    assert.equal(delRes.status, 404);
  } finally {
    await close();
  }
});

// ============================================================================
// 7. src/api/routes/chat.ts — loadDotEnv integration & POST /api/chat/config
// ============================================================================

test('chat: GET /api/chat/status loads GEMINI_API_KEY from .env via loadDotEnv and reports server_env', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'boston-chat-env-'));
  const nestedCwd = path.join(tmpRoot, 'sub', 'dir');
  fs.mkdirSync(nestedCwd, { recursive: true });
  fs.writeFileSync(path.join(tmpRoot, '.env'), 'GEMINI_API_KEY=chat-route-env-key\n', 'utf8');

  const prevCwd = process.cwd();
  const restoreEnv = saveAndClearEnv(['GEMINI_API_KEY']);
  const { baseUrl, close } = await startTestServer(db);

  try {
    process.chdir(nestedCwd);
    const res = await fetch(`${baseUrl}/api/chat/status`);
    assert.equal(res.status, 200);
    const status = await res.json();
    assert.equal(status.hasServerApiKey, true);
    assert.equal(status.keySource, 'server_env');
  } finally {
    process.chdir(prevCwd);
    restoreEnv();
    await close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('chat: POST /api/chat/config continues to accept apiKey and return 200', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const { baseUrl, close } = await startTestServer(db);

  try {
    const res = await fetch(`${baseUrl}/api/chat/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiKey: 'test-session-key-123',
        provider: 'gemini',
        persist: false,
      }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
  } finally {
    await close();
  }
});

// ============================================================================
// 8. public/js/api.js — patchProduct & live HTTP contract test
// ============================================================================

test('api.js: exposes patchProduct on createApiClient and as a named module export', async () => {
  const apiModule = await import('../public/js/api.js');
  assert.equal(typeof apiModule.patchProduct, 'function', 'Named export patchProduct must be a function');

  const client = apiModule.createApiClient('', async () => new Response('{}', { status: 200 }));
  assert.equal(typeof client.patchProduct, 'function', 'client.patchProduct must be a function');
});

test('api.js: patchProduct sends PATCH /api/products/:id with encoded id and JSON body', async () => {
  const { createApiClient } = await import('../public/js/api.js');
  const calls: Array<{ url: string; options?: RequestInit }> = [];
  const mockFetch = async (url: string | URL | Request, options?: RequestInit) => {
    calls.push({ url: String(url), options });
    return new Response(JSON.stringify({ id: 'prod/1 2', stock: 15 }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const client = createApiClient('http://localhost:3000', mockFetch);
  const result = await client.patchProduct('prod/1 2', { delta: 5 });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://localhost:3000/api/products/prod%2F1%202');
  assert.equal(calls[0].options?.method?.toUpperCase(), 'PATCH');
  assert.deepStrictEqual(JSON.parse(String(calls[0].options?.body)), { delta: 5 });
  assert.deepStrictEqual(result, { id: 'prod/1 2', stock: 15 });
});

test('contract: apiClient.patchProduct updates product stock against a live HTTP server and persists in SQLite', async () => {
  const { initSchema } = await import('../src/db/connection.ts');
  const { createApiClient } = await import('../public/js/api.js');
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  const { baseUrl, close } = await startTestServer(db);

  try {
    const client = createApiClient(baseUrl, fetch);
    const created = await client.createProduct({
      name: 'Cidre Épicé Contract',
      category: 'Boissons Chaudes',
      price: 5.5,
      cost: 1.5,
      stock: 10,
      threshold: 3,
      perishable: 1,
      expiry_date: '2026-11-30',
      sensitivity: 'Froid',
    });

    const patched = await client.patchProduct(created.id, { delta: 7 });
    assert.equal(patched.id, created.id);
    assert.equal(patched.stock, 17);

    const allProducts = await client.getProducts();
    assert.equal(allProducts.find((p: { id: number | string }) => p.id === created.id)?.stock, 17);
  } finally {
    await close();
  }
});
