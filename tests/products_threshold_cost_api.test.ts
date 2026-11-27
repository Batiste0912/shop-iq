import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { initSchema } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import * as repositories from '../src/db/repositories.ts';
import { createServer } from '../src/api/server.ts';

function createCleanDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  seedDatabase(db);
  return db;
}

async function invokeServer(
  server: http.Server,
  opts: { method: string; path: string; headers?: Record<string, string>; body?: unknown }
): Promise<{ status: number; headers: Record<string, string | string[]>; text: string; json: () => any }> {
  const payload = opts.body !== undefined ? Buffer.from(JSON.stringify(opts.body), 'utf8') : null;
  const req = Readable.from(payload ? [payload] : []) as unknown as http.IncomingMessage;
  req.method = opts.method;
  req.url = opts.path;
  req.headers = {
    host: 'localhost:3000',
    ...(payload ? { 'content-type': 'application/json' } : {}),
    ...Object.fromEntries(Object.entries(opts.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])),
  };

  return await new Promise((resolve, reject) => {
    const responseHeaders: Record<string, string | string[]> = {};
    const chunks: Buffer[] = [];
    let statusCode = 200;
    let headersSent = false;

    const res = {
      get statusCode() {
        return statusCode;
      },
      set statusCode(code: number) {
        statusCode = code;
      },
      get headersSent() {
        return headersSent;
      },
      setHeader(name: string, value: string | string[]) {
        responseHeaders[name.toLowerCase()] = value;
      },
      getHeader(name: string) {
        return responseHeaders[name.toLowerCase()];
      },
      removeHeader(name: string) {
        delete responseHeaders[name.toLowerCase()];
      },
      writeHead(code: number, hdrs?: Record<string, string | string[]>) {
        statusCode = code;
        headersSent = true;
        if (hdrs) {
          for (const [k, v] of Object.entries(hdrs)) {
            responseHeaders[k.toLowerCase()] = v;
          }
        }
        return res;
      },
      write(chunk: string | Buffer) {
        headersSent = true;
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
        return true;
      },
      end(chunk?: string | Buffer) {
        headersSent = true;
        if (chunk) {
          chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
        }
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: statusCode,
          headers: responseHeaders,
          text,
          json: () => JSON.parse(text),
        });
        return res;
      },
    } as unknown as http.ServerResponse;

    try {
      server.emit('request', req, res);
    } catch (err) {
      reject(err);
    }
  });
}

function extractCookiePair(headers: Record<string, string | string[]>): string {
  const rawSetCookie = headers['set-cookie'];
  const headerVal = Array.isArray(rawSetCookie) ? rawSetCookie[0] : rawSetCookie;
  assert.equal(typeof headerVal === 'string' && headerVal.length > 0, true, 'Expected Set-Cookie header');
  const firstPart = (headerVal as string).split(';')[0]?.trim() ?? '';
  assert.equal(firstPart.includes('='), true, 'Expected cookie key=value pair');
  return firstPart;
}

async function registerUser(
  server: http.Server,
  opts: { email: string; ownerName: string }
): Promise<string> {
  const regRes = await invokeServer(server, {
    method: 'POST',
    path: '/api/auth/register',
    body: {
      email: opts.email,
      password: 'Password123!',
      owner_name: opts.ownerName,
    },
  });
  assert.equal(regRes.status, 201);
  return extractCookiePair(regRes.headers);
}

async function registerAndOnboard(
  server: http.Server,
  opts: { email: string; ownerName: string; shopName: string }
): Promise<{ cookie: string; merchantId: string }> {
  const cookie = await registerUser(server, opts);

  const setupRes = await invokeServer(server, {
    method: 'POST',
    path: '/api/onboarding/setup',
    headers: { Cookie: cookie },
    body: {
      name: opts.shopName,
      location: 'Boston Common',
      category: 'Cafe',
      products: [],
    },
  });
  assert.equal(setupRes.status, 201);
  const setupData = setupRes.json() as { merchant?: { id?: string } };

  const statusRes = await invokeServer(server, {
    method: 'GET',
    path: '/api/onboarding/status',
    headers: { Cookie: cookie },
  });
  assert.equal(statusRes.status, 200);
  const statusData = statusRes.json() as { merchant?: { id?: string } };
  const merchantId = setupData.merchant?.id ?? statusData.merchant?.id ?? '';
  assert.equal(merchantId.length > 0, true);

  return { cookie, merchantId };
}

async function createProductViaApi(
  server: http.Server,
  cookie: string,
  overrides: Record<string, unknown> = {}
): Promise<Record<string, any>> {
  const res = await invokeServer(server, {
    method: 'POST',
    path: '/api/products',
    headers: { Cookie: cookie },
    body: {
      name: 'Hot Cocoa',
      category: 'Drinks',
      price: 6.5,
      cost: 1.8,
      stock: 40,
      threshold: 10,
      perishable: 1,
      expiry_date: '2026-12-15',
      sensitivity: 'Froid',
      ...overrides,
    },
  });
  assert.equal(res.status, 201);
  return res.json() as Record<string, any>;
}

function getErrorMessage(data: Record<string, any>): string {
  return String(data.error ?? data.message ?? '').trim();
}

function assertDistinctLocalizedMessages(msgEn: string, msgFr: string): void {
  assert.equal(msgEn.length > 0, true, 'Expected non-empty English error message');
  assert.equal(msgFr.length > 0, true, 'Expected non-empty French error message');
  assert.notEqual(msgEn, msgFr, 'Expected localized EN and FR error messages to differ');
  assert.equal(
    /[éèêàùç]|\b(seuil|coût|négatif|négative|aucune?|invalide|requis|requise|obligatoire|doit)\b/i.test(msgEn),
    false,
    `Expected EN error message without French markers, got: ${msgEn}`
  );
  assert.equal(
    /[éèêàùç]|\b(seuil|coût|négatif|négative|prix|stock|champ|champs|corps|vide|requis|requise|obligatoire|invalide|nombre|valeur|aucune?|modification|produit|commerce|nom|doit|être)\b/i.test(msgFr),
    true,
    `Expected FR error message with French markers, got: ${msgFr}`
  );
}

// ============================================================================
// 1. Repository layer: updateProduct & updateProductStock
// ============================================================================

test('repositories: updateProduct updates threshold and cost (including 0) and preserves unspecified fields', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { merchantId } = await registerAndOnboard(server, {
    email: 'repo-tc@boston.test',
    ownerName: 'Repo Owner',
    shopName: 'Repo Shop',
  });

  const added = repositories.addProduct(
    db,
    {
      name: 'Spiced Cider',
      category: 'Drinks',
      price: 5.5,
      cost: 1.4,
      stock: 30,
      threshold: 12,
      perishable: 1,
      expiry_date: '2026-12-20',
      sensitivity: 'Froid',
    },
    merchantId
  );

  const updateProduct = (repositories as Record<string, any>).updateProduct;
  assert.equal(typeof updateProduct, 'function');

  const updated = updateProduct(db, added.id, { threshold: 0, cost: 0 }, merchantId);
  assert.equal(updated !== null, true);
  assert.equal(updated.threshold, 0);
  assert.equal(updated.cost, 0);
  assert.equal(updated.name, 'Spiced Cider');
  assert.equal(updated.price, 5.5);
  assert.equal(updated.stock, 30);

  const stored = repositories.getProducts(db, merchantId).find((p) => p.id === added.id);
  assert.equal(stored?.threshold, 0);
  assert.equal(stored?.cost, 0);
});

test('repositories: updateProduct supports partial updates of metadata, price, stock, and nullable expiry_date', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { merchantId } = await registerAndOnboard(server, {
    email: 'repo-fields@boston.test',
    ownerName: 'Fields Owner',
    shopName: 'Fields Shop',
  });

  const added = repositories.addProduct(
    db,
    {
      name: 'Brioche',
      category: 'Bakery',
      price: 4.0,
      cost: 1.0,
      stock: 20,
      threshold: 8,
      perishable: 1,
      expiry_date: '2026-12-10',
      sensitivity: 'Neutre',
    },
    merchantId
  );

  const updateProduct = (repositories as Record<string, any>).updateProduct;
  assert.equal(typeof updateProduct, 'function');

  const updated = updateProduct(
    db,
    added.id,
    {
      name: 'Winter Wool Beanie',
      category: 'Merch',
      price: 0,
      stock: 55,
      perishable: 0,
      expiry_date: null,
      sensitivity: 'Froid',
    },
    merchantId
  );
  assert.equal(updated !== null, true);
  assert.equal(updated.name, 'Winter Wool Beanie');
  assert.equal(updated.category, 'Merch');
  assert.equal(updated.price, 0);
  assert.equal(updated.stock, 55);
  assert.equal(updated.perishable, 0);
  assert.equal(updated.expiry_date, null);
  assert.equal(updated.sensitivity, 'Froid');
  assert.equal(updated.threshold, 8);
  assert.equal(updated.cost, 1.0);
});

test('repositories: updateProduct supports delta updates and clamps negative resulting stock to 0', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { merchantId } = await registerAndOnboard(server, {
    email: 'repo-delta@boston.test',
    ownerName: 'Delta Owner',
    shopName: 'Delta Shop',
  });

  const added = repositories.addProduct(
    db,
    {
      name: 'Pretzel',
      category: 'Snacks',
      price: 4.5,
      cost: 1.2,
      stock: 10,
      threshold: 4,
      perishable: 1,
      expiry_date: '2026-12-05',
      sensitivity: 'Neutre',
    },
    merchantId
  );

  const updateProduct = (repositories as Record<string, any>).updateProduct;
  assert.equal(typeof updateProduct, 'function');

  const inc = updateProduct(db, added.id, { delta: 7 }, merchantId);
  assert.equal(inc?.stock, 17);

  const clamped = updateProduct(db, added.id, { delta: -50 }, merchantId);
  assert.equal(clamped?.stock, 0);
});

test('repositories: updateProduct enforces merchant_id scoping and returns null for cross-tenant or missing ids', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const tenantA = await registerAndOnboard(server, {
    email: 'repo-a@boston.test',
    ownerName: 'Tenant A',
    shopName: 'Shop A',
  });
  const tenantB = await registerAndOnboard(server, {
    email: 'repo-b@boston.test',
    ownerName: 'Tenant B',
    shopName: 'Shop B',
  });

  const prodA = repositories.addProduct(
    db,
    {
      name: 'Cocoa A',
      category: 'Drinks',
      price: 6.0,
      cost: 1.5,
      stock: 25,
      threshold: 10,
      perishable: 1,
      expiry_date: '2026-12-10',
      sensitivity: 'Froid',
    },
    tenantA.merchantId
  );

  const updateProduct = (repositories as Record<string, any>).updateProduct;
  assert.equal(typeof updateProduct, 'function');

  const crossTenantResult = updateProduct(db, prodA.id, { threshold: 2, cost: 0.5 }, tenantB.merchantId);
  assert.equal(crossTenantResult, null);

  const missingResult = updateProduct(db, 999999, { threshold: 2 }, tenantA.merchantId);
  assert.equal(missingResult, null);

  const unchanged = repositories.getProducts(db, tenantA.merchantId).find((p) => p.id === prodA.id);
  assert.equal(unchanged?.threshold, 10);
  assert.equal(unchanged?.cost, 1.5);
});

test('repositories: updateProductStock preserves backward compatibility for delta, stock, and merchant scoping', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const tenantA = await registerAndOnboard(server, {
    email: 'compat-a@boston.test',
    ownerName: 'Compat A',
    shopName: 'Compat Shop A',
  });
  const tenantB = await registerAndOnboard(server, {
    email: 'compat-b@boston.test',
    ownerName: 'Compat B',
    shopName: 'Compat Shop B',
  });

  const prod = repositories.addProduct(
    db,
    {
      name: 'Waffle',
      category: 'Snacks',
      price: 5.0,
      cost: 1.2,
      stock: 12,
      threshold: 5,
      perishable: 1,
      expiry_date: '2026-12-10',
      sensitivity: 'Neutre',
    },
    tenantA.merchantId
  );

  assert.equal(repositories.updateProductStock(db, prod.id, { delta: 8 }, tenantB.merchantId), null);

  const afterDelta = repositories.updateProductStock(db, prod.id, { delta: 8 }, tenantA.merchantId);
  assert.equal(afterDelta?.stock, 20);

  const afterStock = repositories.updateProductStock(db, prod.id, { stock: 33 }, tenantA.merchantId);
  assert.equal(afterStock?.stock, 33);
});

// ============================================================================
// 2. POST /api/products — threshold=14 default and 0 preservation
// ============================================================================

test('POST /api/products: preserves explicit threshold: 0 and cost: 0 without falsy fallback', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie, merchantId } = await registerAndOnboard(server, {
    email: 'post-zero@boston.test',
    ownerName: 'Zero Owner',
    shopName: 'Zero Shop',
  });

  const created = await createProductViaApi(server, cookie, {
    name: 'Free Promo Sticker',
    price: 2.0,
    cost: 0,
    stock: 100,
    threshold: 0,
  });

  assert.equal(created.threshold, 0);
  assert.equal(created.cost, 0);

  const stored = repositories.getProducts(db, merchantId).find((p) => p.id === created.id);
  assert.equal(stored?.threshold, 0);
  assert.equal(stored?.cost, 0);
});

test('POST /api/products: defaults threshold to 14 when omitted', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie, merchantId } = await registerAndOnboard(server, {
    email: 'post-omit@boston.test',
    ownerName: 'Omit Owner',
    shopName: 'Omit Shop',
  });

  const res = await invokeServer(server, {
    method: 'POST',
    path: '/api/products',
    headers: { Cookie: cookie },
    body: {
      name: 'Default Threshold Tea',
      category: 'Drinks',
      price: 4.5,
      cost: 1.0,
      stock: 25,
    },
  });
  assert.equal(res.status, 201);
  const created = res.json() as Record<string, any>;
  assert.equal(created.threshold, 14);

  const stored = repositories.getProducts(db, merchantId).find((p) => p.id === created.id);
  assert.equal(stored?.threshold, 14);
});

test('POST /api/products: defaults threshold to 14 when threshold is null or empty string', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie } = await registerAndOnboard(server, {
    email: 'post-null@boston.test',
    ownerName: 'Null Owner',
    shopName: 'Null Shop',
  });

  const nullProd = await createProductViaApi(server, cookie, {
    name: 'Null Threshold Item',
    threshold: null,
  });
  assert.equal(nullProd.threshold, 14);

  const emptyProd = await createProductViaApi(server, cookie, {
    name: 'Empty Threshold Item',
    threshold: '',
  });
  assert.equal(emptyProd.threshold, 14);
});

// ============================================================================
// 3. PATCH /api/products/:id — partial updates, validation & localization
// ============================================================================

test('PATCH /api/products/:id: updates threshold and cost (including 0) and persists in SQLite', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie, merchantId } = await registerAndOnboard(server, {
    email: 'patch-tc@boston.test',
    ownerName: 'Patch TC',
    shopName: 'Patch TC Shop',
  });

  const created = await createProductViaApi(server, cookie, {
    threshold: 14,
    cost: 2.5,
  });

  const patchZeroRes = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: { Cookie: cookie },
    body: { threshold: 0, cost: 0 },
  });
  assert.equal(patchZeroRes.status, 200);
  const patchedZero = patchZeroRes.json() as Record<string, any>;
  assert.equal(patchedZero.threshold, 0);
  assert.equal(patchedZero.cost, 0);

  const patchNonZeroRes = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: { Cookie: cookie },
    body: { threshold: 18, cost: 3.75 },
  });
  assert.equal(patchNonZeroRes.status, 200);
  const patchedNonZero = patchNonZeroRes.json() as Record<string, any>;
  assert.equal(patchedNonZero.threshold, 18);
  assert.equal(patchedNonZero.cost, 3.75);

  const stored = repositories.getProducts(db, merchantId).find((p) => p.id === created.id);
  assert.equal(stored?.threshold, 18);
  assert.equal(stored?.cost, 3.75);
});

test('PATCH /api/products/:id: updates name, category, price, stock, perishable, expiry_date, and sensitivity', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie } = await registerAndOnboard(server, {
    email: 'patch-all@boston.test',
    ownerName: 'Patch All',
    shopName: 'Patch All Shop',
  });

  const created = await createProductViaApi(server, cookie);

  const res = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: { Cookie: cookie },
    body: {
      name: 'Updated Scarf',
      category: 'Accessories',
      price: 24.5,
      stock: 15,
      perishable: 0,
      expiry_date: null,
      sensitivity: 'Neutre',
    },
  });
  assert.equal(res.status, 200);
  const updated = res.json() as Record<string, any>;
  assert.equal(updated.name, 'Updated Scarf');
  assert.equal(updated.category, 'Accessories');
  assert.equal(updated.price, 24.5);
  assert.equal(updated.stock, 15);
  assert.equal(updated.perishable, 0);
  assert.equal(updated.expiry_date, null);
  assert.equal(updated.sensitivity, 'Neutre');
});

test('PATCH /api/products/:id: supports delta updates and clamps negative resulting stock to 0', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie } = await registerAndOnboard(server, {
    email: 'patch-delta@boston.test',
    ownerName: 'Patch Delta',
    shopName: 'Patch Delta Shop',
  });

  const created = await createProductViaApi(server, cookie, { stock: 12 });

  const incRes = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: { Cookie: cookie },
    body: { delta: 8 },
  });
  assert.equal(incRes.status, 200);
  assert.equal((incRes.json() as Record<string, any>).stock, 20);

  const clampRes = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: { Cookie: cookie },
    body: { delta: -50 },
  });
  assert.equal(clampRes.status, 200);
  assert.equal((clampRes.json() as Record<string, any>).stock, 0);
});

test('PATCH /api/products/:id: rejects empty {} body with 400', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie } = await registerAndOnboard(server, {
    email: 'patch-empty@boston.test',
    ownerName: 'Patch Empty',
    shopName: 'Patch Empty Shop',
  });
  const created = await createProductViaApi(server, cookie);

  const res = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: { Cookie: cookie },
    body: {},
  });
  assert.equal(res.status, 400);
});

test('PATCH /api/products/:id: rejects negative threshold with 400', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie } = await registerAndOnboard(server, {
    email: 'neg-thresh@boston.test',
    ownerName: 'Neg Thresh',
    shopName: 'Neg Thresh Shop',
  });
  const created = await createProductViaApi(server, cookie);

  const res = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: { Cookie: cookie },
    body: { threshold: -1 },
  });
  assert.equal(res.status, 400);
});

test('PATCH /api/products/:id: rejects negative cost with 400', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie } = await registerAndOnboard(server, {
    email: 'neg-cost@boston.test',
    ownerName: 'Neg Cost',
    shopName: 'Neg Cost Shop',
  });
  const created = await createProductViaApi(server, cookie);

  const res = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: { Cookie: cookie },
    body: { cost: -0.5 },
  });
  assert.equal(res.status, 400);
});

test('PATCH /api/products/:id: rejects negative price with 400', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie } = await registerAndOnboard(server, {
    email: 'neg-price@boston.test',
    ownerName: 'Neg Price',
    shopName: 'Neg Price Shop',
  });
  const created = await createProductViaApi(server, cookie);

  const res = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: { Cookie: cookie },
    body: { price: -2 },
  });
  assert.equal(res.status, 400);
});

test('PATCH /api/products/:id: rejects negative stock with 400', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie } = await registerAndOnboard(server, {
    email: 'neg-stock@boston.test',
    ownerName: 'Neg Stock',
    shopName: 'Neg Stock Shop',
  });
  const created = await createProductViaApi(server, cookie);

  const res = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: { Cookie: cookie },
    body: { stock: -3 },
  });
  assert.equal(res.status, 400);
});

test('PATCH /api/products/:id: rejects non-finite threshold with 400', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie } = await registerAndOnboard(server, {
    email: 'nf-thresh@boston.test',
    ownerName: 'NF Thresh',
    shopName: 'NF Thresh Shop',
  });
  const created = await createProductViaApi(server, cookie);

  const res = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: { Cookie: cookie },
    body: { threshold: 'abc' },
  });
  assert.equal(res.status, 400);
});

test('PATCH /api/products/:id: rejects non-finite cost with 400', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie } = await registerAndOnboard(server, {
    email: 'nf-cost@boston.test',
    ownerName: 'NF Cost',
    shopName: 'NF Cost Shop',
  });
  const created = await createProductViaApi(server, cookie);

  const res = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: { Cookie: cookie },
    body: { cost: 'Infinity' },
  });
  assert.equal(res.status, 400);
});

test('PATCH /api/products/:id: rejects non-finite price with 400', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie } = await registerAndOnboard(server, {
    email: 'nf-price@boston.test',
    ownerName: 'NF Price',
    shopName: 'NF Price Shop',
  });
  const created = await createProductViaApi(server, cookie);

  const res = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: { Cookie: cookie },
    body: { price: 'NaN' },
  });
  assert.equal(res.status, 400);
});

test('PATCH /api/products/:id: rejects non-finite stock with 400', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie } = await registerAndOnboard(server, {
    email: 'nf-stock@boston.test',
    ownerName: 'NF Stock',
    shopName: 'NF Stock Shop',
  });
  const created = await createProductViaApi(server, cookie);

  const res = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: { Cookie: cookie },
    body: { stock: 'not-finite' },
  });
  assert.equal(res.status, 400);
});

test('PATCH /api/products/:id: rejects non-finite delta with 400', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie } = await registerAndOnboard(server, {
    email: 'nf-delta@boston.test',
    ownerName: 'NF Delta',
    shopName: 'NF Delta Shop',
  });
  const created = await createProductViaApi(server, cookie);

  const res = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: { Cookie: cookie },
    body: { delta: 'not-a-number' },
  });
  assert.equal(res.status, 400);
});

test('PATCH /api/products/:id: enforces multi-tenant isolation returning 404 for another merchant', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const tenantA = await registerAndOnboard(server, {
    email: 'patch-iso-a@boston.test',
    ownerName: 'Iso A',
    shopName: 'Iso Shop A',
  });
  const tenantB = await registerAndOnboard(server, {
    email: 'patch-iso-b@boston.test',
    ownerName: 'Iso B',
    shopName: 'Iso Shop B',
  });

  const prodA = await createProductViaApi(server, tenantA.cookie, {
    threshold: 10,
    cost: 2.0,
  });

  const crossPatch = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${prodA.id}`,
    headers: { Cookie: tenantB.cookie },
    body: { threshold: 1, cost: 0 },
  });
  assert.equal(crossPatch.status, 404);

  const stored = repositories.getProducts(db, tenantA.merchantId).find((p) => p.id === prodA.id);
  assert.equal(stored?.threshold, 10);
  assert.equal(stored?.cost, 2.0);
});

test('PATCH /api/products/:id: returns localized 400 error messages using lang query parameter (en vs fr)', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie } = await registerAndOnboard(server, {
    email: 'patch-lang-q@boston.test',
    ownerName: 'Lang Query',
    shopName: 'Lang Query Shop',
  });
  const created = await createProductViaApi(server, cookie);

  const resEn = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}?lang=en`,
    headers: { Cookie: cookie },
    body: { threshold: -5 },
  });
  assert.equal(resEn.status, 400);
  const msgEn = getErrorMessage(resEn.json() as Record<string, any>);

  const resFr = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}?lang=fr`,
    headers: { Cookie: cookie },
    body: { threshold: -5 },
  });
  assert.equal(resFr.status, 400);
  const msgFr = getErrorMessage(resFr.json() as Record<string, any>);

  assertDistinctLocalizedMessages(msgEn, msgFr);
});

test('PATCH /api/products/:id: returns localized 400 error messages using lang body field (en vs fr)', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie } = await registerAndOnboard(server, {
    email: 'patch-lang-b@boston.test',
    ownerName: 'Lang Body',
    shopName: 'Lang Body Shop',
  });
  const created = await createProductViaApi(server, cookie);

  const resEn = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: { Cookie: cookie },
    body: { cost: -1, lang: 'en' },
  });
  assert.equal(resEn.status, 400);
  const msgEn = getErrorMessage(resEn.json() as Record<string, any>);

  const resFr = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: { Cookie: cookie },
    body: { cost: -1, lang: 'fr' },
  });
  assert.equal(resFr.status, 400);
  const msgFr = getErrorMessage(resFr.json() as Record<string, any>);

  assertDistinctLocalizedMessages(msgEn, msgFr);
});

test('PATCH /api/products/:id: returns localized 400 error messages using Accept-Language header (en vs fr)', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const { cookie } = await registerAndOnboard(server, {
    email: 'patch-lang-h@boston.test',
    ownerName: 'Lang Header',
    shopName: 'Lang Header Shop',
  });
  const created = await createProductViaApi(server, cookie);

  const resEn = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: {
      Cookie: cookie,
      'Accept-Language': 'en-US,en;q=0.9',
    },
    body: {},
  });
  assert.equal(resEn.status, 400);
  const msgEn = getErrorMessage(resEn.json() as Record<string, any>);

  const resFr = await invokeServer(server, {
    method: 'PATCH',
    path: `/api/products/${created.id}`,
    headers: {
      Cookie: cookie,
      'Accept-Language': 'fr-FR,fr;q=0.9',
    },
    body: {},
  });
  assert.equal(resFr.status, 400);
  const msgFr = getErrorMessage(resFr.json() as Record<string, any>);

  assertDistinctLocalizedMessages(msgEn, msgFr);
});

// ============================================================================
// 4. POST /api/onboarding/setup — threshold & cost defaults + localized errors
// ============================================================================

test('POST /api/onboarding/setup: preserves explicit threshold: 0 and explicit cost: 0', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const cookie = await registerUser(server, {
    email: 'onb-zero@boston.test',
    ownerName: 'Onb Zero',
  });

  const setupRes = await invokeServer(server, {
    method: 'POST',
    path: '/api/onboarding/setup',
    headers: { Cookie: cookie },
    body: {
      name: 'Zero Onboarding Stand',
      location: 'Boston Common',
      category: 'Promo',
      products: [
        {
          name: 'Free Sample',
          category: 'Promo',
          price: 10,
          cost: 0,
          stock: 50,
          threshold: 0,
        },
      ],
    },
  });
  assert.equal(setupRes.status, 201);

  const listRes = await invokeServer(server, {
    method: 'GET',
    path: '/api/products',
    headers: { Cookie: cookie },
  });
  assert.equal(listRes.status, 200);
  const products = listRes.json() as Array<Record<string, any>>;
  assert.equal(products.length, 1);
  assert.equal(products[0].threshold, 0);
  assert.equal(products[0].cost, 0);
});

test('POST /api/onboarding/setup: defaults threshold to 14 only when omitted, null, or empty string', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const cookie = await registerUser(server, {
    email: 'onb-def-t@boston.test',
    ownerName: 'Onb Def T',
  });

  const setupRes = await invokeServer(server, {
    method: 'POST',
    path: '/api/onboarding/setup',
    headers: { Cookie: cookie },
    body: {
      name: 'Default Threshold Stand',
      products: [
        { name: 'Omitted Threshold', price: 6, cost: 2, stock: 20 },
        { name: 'Null Threshold', price: 6, cost: 2, stock: 20, threshold: null },
        { name: 'Empty Threshold', price: 6, cost: 2, stock: 20, threshold: '' },
      ],
    },
  });
  assert.equal(setupRes.status, 201);

  const listRes = await invokeServer(server, {
    method: 'GET',
    path: '/api/products',
    headers: { Cookie: cookie },
  });
  assert.equal(listRes.status, 200);
  const products = listRes.json() as Array<Record<string, any>>;
  assert.equal(products.length, 3);
  for (const prod of products) {
    assert.equal(prod.threshold, 14, `Expected threshold=14 for ${prod.name}`);
  }
});

test('POST /api/onboarding/setup: falls back cost to Number((price * 0.28).toFixed(2)) when omitted, null, or empty string', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const cookie = await registerUser(server, {
    email: 'onb-def-c@boston.test',
    ownerName: 'Onb Def C',
  });

  const setupRes = await invokeServer(server, {
    method: 'POST',
    path: '/api/onboarding/setup',
    headers: { Cookie: cookie },
    body: {
      name: 'Default Cost Stand',
      products: [
        { name: 'Omitted Cost', price: 10.55, stock: 20, threshold: 5 },
        { name: 'Null Cost', price: 7.99, cost: null, stock: 20, threshold: 5 },
        { name: 'Empty Cost', price: 5.0, cost: '', stock: 20, threshold: 5 },
      ],
    },
  });
  assert.equal(setupRes.status, 201);

  const listRes = await invokeServer(server, {
    method: 'GET',
    path: '/api/products',
    headers: { Cookie: cookie },
  });
  assert.equal(listRes.status, 200);
  const products = listRes.json() as Array<Record<string, any>>;
  const byName = new Map(products.map((p) => [p.name, p]));
  assert.equal(byName.get('Omitted Cost')?.cost, 2.95);
  assert.equal(byName.get('Null Cost')?.cost, 2.24);
  assert.equal(byName.get('Empty Cost')?.cost, 1.4);
});

test('POST /api/onboarding/setup: rejects negative product threshold with 400', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const cookie = await registerUser(server, {
    email: 'onb-neg-t@boston.test',
    ownerName: 'Onb Neg T',
  });

  const setupRes = await invokeServer(server, {
    method: 'POST',
    path: '/api/onboarding/setup',
    headers: { Cookie: cookie },
    body: {
      name: 'Invalid Threshold Stand',
      products: [{ name: 'Bad Item', price: 5, cost: 1, stock: 10, threshold: -2 }],
    },
  });
  assert.equal(setupRes.status, 400);
});

test('POST /api/onboarding/setup: rejects negative product cost with 400', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const cookie = await registerUser(server, {
    email: 'onb-neg-c@boston.test',
    ownerName: 'Onb Neg C',
  });

  const setupRes = await invokeServer(server, {
    method: 'POST',
    path: '/api/onboarding/setup',
    headers: { Cookie: cookie },
    body: {
      name: 'Invalid Cost Stand',
      products: [{ name: 'Bad Item', price: 5, cost: -1, stock: 10, threshold: 5 }],
    },
  });
  assert.equal(setupRes.status, 400);
});

test('POST /api/onboarding/setup: returns localized 400 validation errors via lang query parameter (en vs fr)', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const cookie = await registerUser(server, {
    email: 'onb-lang-q@boston.test',
    ownerName: 'Onb Lang Q',
  });

  const resEn = await invokeServer(server, {
    method: 'POST',
    path: '/api/onboarding/setup?lang=en',
    headers: { Cookie: cookie },
    body: { name: '', products: [] },
  });
  assert.equal(resEn.status, 400);
  const msgEn = getErrorMessage(resEn.json() as Record<string, any>);

  const resFr = await invokeServer(server, {
    method: 'POST',
    path: '/api/onboarding/setup?lang=fr',
    headers: { Cookie: cookie },
    body: { name: '', products: [] },
  });
  assert.equal(resFr.status, 400);
  const msgFr = getErrorMessage(resFr.json() as Record<string, any>);

  assertDistinctLocalizedMessages(msgEn, msgFr);
});

test('POST /api/onboarding/setup: returns localized 400 validation errors via lang body field (en vs fr)', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const cookie = await registerUser(server, {
    email: 'onb-lang-b@boston.test',
    ownerName: 'Onb Lang B',
  });

  const resEn = await invokeServer(server, {
    method: 'POST',
    path: '/api/onboarding/setup',
    headers: { Cookie: cookie },
    body: {
      name: 'Shop Lang B',
      lang: 'en',
      products: [{ name: 'Bad', price: 5, cost: -1, stock: 10 }],
    },
  });
  assert.equal(resEn.status, 400);
  const msgEn = getErrorMessage(resEn.json() as Record<string, any>);

  const resFr = await invokeServer(server, {
    method: 'POST',
    path: '/api/onboarding/setup',
    headers: { Cookie: cookie },
    body: {
      name: 'Shop Lang B',
      lang: 'fr',
      products: [{ name: 'Bad', price: 5, cost: -1, stock: 10 }],
    },
  });
  assert.equal(resFr.status, 400);
  const msgFr = getErrorMessage(resFr.json() as Record<string, any>);

  assertDistinctLocalizedMessages(msgEn, msgFr);
});

test('POST /api/onboarding/setup: returns localized 400 validation errors via Accept-Language header (en vs fr)', async () => {
  const db = createCleanDb();
  const server = createServer(db);
  const cookie = await registerUser(server, {
    email: 'onb-lang-h@boston.test',
    ownerName: 'Onb Lang H',
  });

  const resEn = await invokeServer(server, {
    method: 'POST',
    path: '/api/onboarding/setup',
    headers: {
      Cookie: cookie,
      'Accept-Language': 'en-US,en;q=0.9',
    },
    body: { name: '', products: [] },
  });
  assert.equal(resEn.status, 400);
  const msgEn = getErrorMessage(resEn.json() as Record<string, any>);

  const resFr = await invokeServer(server, {
    method: 'POST',
    path: '/api/onboarding/setup',
    headers: {
      Cookie: cookie,
      'Accept-Language': 'fr-FR,fr;q=0.9',
    },
    body: { name: '', products: [] },
  });
  assert.equal(resFr.status, 400);
  const msgFr = getErrorMessage(resFr.json() as Record<string, any>);

  assertDistinctLocalizedMessages(msgEn, msgFr);
});
