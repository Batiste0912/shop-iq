import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase, initSchema } from '../src/db/connection.ts';
import {
  createUser,
  createSession,
  upsertMerchantForUser,
  addProduct,
  getProducts,
  getSalesHistory,
} from '../src/db/repositories.ts';
import { createServer } from '../src/api/server.ts';
import {
  normalizeProductKey,
  generateSalesCSVTemplate,
} from '../src/services/csvParser.ts';
import {
  SalesService,
  applyImportedSalesToStock,
} from '../src/services/salesService.ts';

function createAuthContext(
  db: DatabaseSync,
  options: { withMerchant?: boolean; emailPrefix?: string; shopName?: string } = {}
) {
  const prefix = options.emailPrefix ?? crypto.randomUUID().slice(0, 8);
  const user = createUser(db, {
    email: `${prefix}@example.com`,
    password_hash: 'hash_value',
    password_salt: 'salt_value',
    owner_name: `Owner ${prefix}`,
  });

  const token = `tok_${crypto.randomUUID()}`;
  createSession(db, {
    token,
    user_id: user.id,
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
  });

  const merchant =
    options.withMerchant !== false
      ? upsertMerchantForUser(db, user.id, {
          name: options.shopName ?? `Shop ${prefix}`,
          owner_name: `Owner ${prefix}`,
          location: 'Boston',
          activity_type: 'bakery',
          instagram_handle: `@${prefix}`,
          onboarding_completed: 1,
        })
      : null;

  return { user, token, merchant };
}

function seedProduct(
  db: DatabaseSync,
  merchantId: string,
  name: string,
  stock: number,
  price = 4.5
) {
  return addProduct(
    db,
    {
      name,
      category: 'viennoiserie',
      price,
      cost: 1.5,
      stock,
      threshold: 5,
      perishable: 1,
      expiry_date: null,
      sensitivity: 'medium',
    },
    merchantId
  );
}

interface HttpResult {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

async function startTestServer(db: DatabaseSync): Promise<{ server: http.Server; port: number }> {
  const server = createServer(db);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Expected TCP address from server.address()');
  }
  return { server, port: address.port };
}

function httpRequest(
  port: number,
  method: string,
  path: string,
  options: { token?: string; body?: unknown } = {}
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const payload = options.body !== undefined ? JSON.stringify(options.body) : undefined;
    const headers: Record<string, string> = {};
    if (options.token) {
      headers['Authorization'] = `Bearer ${options.token}`;
    }
    if (payload !== undefined) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload).toString();
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );

    req.on('error', reject);
    if (payload !== undefined) {
      req.write(payload);
    }
    req.end();
  });
}

function getAllowedTodayDates(): string[] {
  const now = new Date();
  const utcDate = now.toISOString().slice(0, 10);
  const localYear = now.getFullYear();
  const localMonth = String(now.getMonth() + 1).padStart(2, '0');
  const localDay = String(now.getDate()).padStart(2, '0');
  const localDate = `${localYear}-${localMonth}-${localDay}`;
  return Array.from(new Set([utcDate, localDate]));
}

describe('csvParser: normalizeProductKey', () => {
  it('trims whitespace, collapses spaces, lowercases, and strips NFD diacritics', () => {
    assert.equal(normalizeProductKey('  Gaufre   de Liège  '), 'gaufre de liege');
  });

  it('normalizes mixed accents and whitespace characters to single-spaced ascii lowercase', () => {
    assert.equal(normalizeProductKey('  Café\t  Crème   Épicé \n'), 'cafe creme epice');
  });

  it('returns an empty string for whitespace-only input', () => {
    assert.equal(normalizeProductKey('   '), '');
  });
});

describe('csvParser: generateSalesCSVTemplate', () => {
  it('uses French localized headers by default and pre-fills date with 0,0.00', () => {
    const csv = generateSalesCSVTemplate(
      [{ name: 'Croissant' }, { name: 'Pain au chocolat' }],
      { date: '2026-11-27' }
    );
    const lines = csv.trim().split(/\r?\n/);
    assert.deepEqual(lines, [
      'date,produit,quantite,total',
      '2026-11-27,Croissant,0,0.00',
      '2026-11-27,Pain au chocolat,0,0.00',
    ]);
  });

  it('uses English localized headers when locale is en', () => {
    const csv = generateSalesCSVTemplate(
      [{ name: 'Lobster Roll' }],
      { date: '2026-11-27', locale: 'en' }
    );
    const lines = csv.trim().split(/\r?\n/);
    assert.deepEqual(lines, [
      'date,product,quantity,total',
      '2026-11-27,Lobster Roll,0,0.00',
    ]);
  });

  it('defaults date to today in YYYY-MM-DD format when date option is omitted', () => {
    const csv = generateSalesCSVTemplate([{ name: 'Brioche' }]);
    const lines = csv.trim().split(/\r?\n/);
    assert.equal(lines.length, 2);
    const [dateCol, productCol, qtyCol, totalCol] = lines[1].split(',');
    assert.ok(getAllowedTodayDates().includes(dateCol));
    assert.equal(productCol, 'Brioche');
    assert.equal(qtyCol, '0');
    assert.equal(totalCol, '0.00');
  });

  it('escapes product names containing commas or double quotes per RFC-4180', () => {
    const csv = generateSalesCSVTemplate(
      [
        { name: 'Café, Crème' },
        { name: 'Gaufre "Royale"' },
      ],
      { date: '2026-11-27', locale: 'fr' }
    );
    const lines = csv.trim().split(/\r?\n/);
    assert.deepEqual(lines, [
      'date,produit,quantite,total',
      '2026-11-27,"Café, Crème",0,0.00',
      '2026-11-27,"Gaufre ""Royale""",0,0.00',
    ]);
  });

  it('returns only the header row when products array is empty', () => {
    const csvFr = generateSalesCSVTemplate([], { locale: 'fr' });
    assert.deepEqual(csvFr.trim().split(/\r?\n/), ['date,produit,quantite,total']);

    const csvEn = generateSalesCSVTemplate([], { locale: 'en' });
    assert.deepEqual(csvEn.trim().split(/\r?\n/), ['date,product,quantity,total']);
  });
});

describe('salesService: applyImportedSalesToStock and SalesService', () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = getDatabase(':memory:');
    initSchema(db);
  });

  afterEach(() => {
    db.close();
  });

  it('matches products via normalizeProductKey, aggregates quantities > 0, and returns stockUpdates', () => {
    const { merchant } = createAuthContext(db, { emailPrefix: 'agg' });
    const gaufre = seedProduct(db, merchant!.id, 'Gaufre de Liège', 20, 5.0);

    const result = applyImportedSalesToStock(
      db,
      [
        { date: '2026-11-27', product_name: '  gaufre   de liege ', quantity: 3, revenue: 15 },
        { date: '2026-11-27', product_name: 'GAUFRE DE LIÈGE', quantity: 4, revenue: 20 },
      ],
      merchant!.id
    );

    const updatedProducts = getProducts(db, merchant!.id);
    assert.equal(updatedProducts[0].stock, 13);
    assert.equal(result.importedCount, 2);
    assert.ok(result.appliedCount >= 1);
    assert.deepEqual(result.ignoredProducts, []);
    assert.equal(result.stockUpdates.length, 1);
    assert.deepEqual(result.stockUpdates[0], {
      product_id: gaufre.id,
      product_name: 'Gaufre de Liège',
      previous_stock: 20,
      new_stock: 13,
      quantity_deducted: 7,
    });
  });

  it('clamps stock at floor 0 without going negative', () => {
    const { merchant } = createAuthContext(db, { emailPrefix: 'clamp' });
    const cookie = seedProduct(db, merchant!.id, 'Cookie', 5, 3.0);

    const result = applyImportedSalesToStock(
      db,
      [{ date: '2026-11-27', product_name: 'Cookie', quantity: 12, revenue: 36 }],
      merchant!.id
    );

    const updated = getProducts(db, merchant!.id);
    assert.equal(updated[0].stock, 0);
    assert.equal(result.stockUpdates.length, 1);
    assert.equal(result.stockUpdates[0].product_id, cookie.id);
    assert.equal(result.stockUpdates[0].previous_stock, 5);
    assert.equal(result.stockUpdates[0].new_stock, 0);
    assert.ok(result.stockUpdates[0].quantity_deducted > 0);
  });

  it('ignores unrecognized products silently without creating phantom products', () => {
    const { merchant } = createAuthContext(db, { emailPrefix: 'unrec' });
    seedProduct(db, merchant!.id, 'Croissant', 10, 2.5);

    const result = applyImportedSalesToStock(
      db,
      [{ date: '2026-11-27', product_name: 'Produit Inconnu', quantity: 5, revenue: 25 }],
      merchant!.id
    );

    const products = getProducts(db, merchant!.id);
    assert.equal(products.length, 1);
    assert.equal(products[0].name, 'Croissant');
    assert.equal(products[0].stock, 10);
    assert.equal(result.appliedCount, 0);
    assert.deepEqual(result.stockUpdates, []);
    assert.deepEqual(result.ignoredProducts, ['Produit Inconnu']);
  });

  it('ignores quantity <= 0 for stock deduction without marking recognized products as ignored', () => {
    const { merchant } = createAuthContext(db, { emailPrefix: 'zeroqty' });
    seedProduct(db, merchant!.id, 'Espresso', 15, 3.0);

    const result = applyImportedSalesToStock(
      db,
      [
        { date: '2026-11-27', product_name: 'Espresso', quantity: 0, revenue: 0 },
        { date: '2026-11-27', product_name: 'espresso', quantity: -2, revenue: -6 },
      ],
      merchant!.id
    );

    const products = getProducts(db, merchant!.id);
    assert.equal(products[0].stock, 15);
    assert.equal(result.appliedCount, 0);
    assert.deepEqual(result.stockUpdates, []);
    assert.deepEqual(result.ignoredProducts, []);
  });

  it('SalesService.importCSV inserts into sales_history, deducts stock, and returns numeric count', () => {
    const { merchant } = createAuthContext(db, { emailPrefix: 'svc_num' });
    seedProduct(db, merchant!.id, 'Baguette', 25, 2.0);

    const service = new SalesService(db);
    const csv = [
      'date,produit,quantite,total',
      '2026-11-27,Baguette,6,12.00',
      '2026-11-27,Inexistant,2,8.00',
    ].join('\n');

    const count = service.importCSV(csv, merchant!.id);
    assert.equal(typeof count, 'number');
    assert.equal(count, 2);

    const history = getSalesHistory(db, merchant!.id);
    assert.equal(history.length, 2);

    const products = getProducts(db, merchant!.id);
    assert.equal(products[0].stock, 19);
  });

  it('SalesService.importCSVWithDetails returns count, appliedCount, stockUpdates, and ignoredProducts', () => {
    const { merchant } = createAuthContext(db, { emailPrefix: 'svc_det' });
    const muffin = seedProduct(db, merchant!.id, 'Muffin Myrtille', 12, 4.0);

    const service = new SalesService(db);
    const csv = [
      'date,produit,quantite,total',
      '2026-11-27,  muffin myrtille ,5,20.00',
      '2026-11-27,Smoothie Mangue,3,18.00',
    ].join('\n');

    const details = service.importCSVWithDetails(csv, merchant!.id);
    assert.equal(details.count, 2);
    assert.equal(details.appliedCount, 1);
    assert.deepEqual(details.ignoredProducts, ['Smoothie Mangue']);
    assert.deepEqual(details.stockUpdates, [
      {
        product_id: muffin.id,
        product_name: 'Muffin Myrtille',
        previous_stock: 12,
        new_stock: 7,
        quantity_deducted: 5,
      },
    ]);
  });

  it('enforces multi-tenant isolation so merchant A import never modifies merchant B identically named product', () => {
    const ctxA = createAuthContext(db, { emailPrefix: 'tenant_a' });
    const ctxB = createAuthContext(db, { emailPrefix: 'tenant_b' });

    const prodA = seedProduct(db, ctxA.merchant!.id, 'Croissant', 18, 3.5);
    const prodB = seedProduct(db, ctxB.merchant!.id, 'Croissant', 30, 3.5);

    const service = new SalesService(db);
    const csv = [
      'date,produit,quantite,total',
      '2026-11-27,Croissant,8,28.00',
    ].join('\n');

    const details = service.importCSVWithDetails(csv, ctxA.merchant!.id);
    assert.equal(details.stockUpdates.length, 1);
    assert.equal(details.stockUpdates[0].product_id, prodA.id);

    const productsA = getProducts(db, ctxA.merchant!.id);
    const productsB = getProducts(db, ctxB.merchant!.id);
    assert.equal(productsA[0].stock, 10);
    assert.equal(productsB[0].stock, 30);
    assert.equal(productsB[0].id, prodB.id);
    assert.equal(getSalesHistory(db, ctxB.merchant!.id).length, 0);
  });
});

describe('API /api/sales/import-batch and /api/sales/template', () => {
  let db: DatabaseSync;
  let server: http.Server;
  let port: number;

  beforeEach(async () => {
    db = getDatabase(':memory:');
    initSchema(db);
    const started = await startTestServer(db);
    server = started.server;
    port = started.port;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  });

  it('POST /api/sales/import-batch persists sales_history, deducts merchant stock, ignores unknown products, and returns detailed JSON', async () => {
    const ctxA = createAuthContext(db, { emailPrefix: 'api_a' });
    const ctxB = createAuthContext(db, { emailPrefix: 'api_b' });

    const prodA = seedProduct(db, ctxA.merchant!.id, 'Éclair Chocolat', 14, 4.5);
    seedProduct(db, ctxB.merchant!.id, 'Éclair Chocolat', 50, 4.5);

    const res = await httpRequest(port, 'POST', '/api/sales/import-batch', {
      token: ctxA.token,
      body: {
        records: [
          { date: '2026-11-27', product_name: 'eclair chocolat', quantity: 4, revenue: 18 },
          { date: '2026-11-27', product_name: 'Tarte Fantome', quantity: 2, revenue: 10 },
        ],
      },
    });

    assert.equal(res.status, 200);
    const data = JSON.parse(res.body);
    assert.equal(data.success, true);
    assert.equal(data.count, 2);
    assert.equal(data.applied_count, 1);
    assert.deepEqual(data.ignored_products, ['Tarte Fantome']);
    assert.deepEqual(data.stock_updates, [
      {
        product_id: prodA.id,
        product_name: 'Éclair Chocolat',
        previous_stock: 14,
        new_stock: 10,
        quantity_deducted: 4,
      },
    ]);

    assert.equal(getSalesHistory(db, ctxA.merchant!.id).length, 2);
    assert.equal(getProducts(db, ctxA.merchant!.id)[0].stock, 10);
    assert.equal(getProducts(db, ctxB.merchant!.id)[0].stock, 50);
  });

  it('GET /api/sales/template returns 401 when unauthenticated', async () => {
    const res = await httpRequest(port, 'GET', '/api/sales/template');
    assert.equal(res.status, 401);
  });

  it('GET /api/sales/template returns 400 when authenticated without a merchant', async () => {
    const { token } = createAuthContext(db, { withMerchant: false, emailPrefix: 'no_merch' });
    const res = await httpRequest(port, 'GET', '/api/sales/template', { token });
    assert.equal(res.status, 400);
  });

  it('GET /api/sales/template returns French CSV template with only the authenticated merchant products', async () => {
    const ctxA = createAuthContext(db, { emailPrefix: 'tpl_a' });
    const ctxB = createAuthContext(db, { emailPrefix: 'tpl_b' });

    seedProduct(db, ctxA.merchant!.id, 'Gaufre de Liège', 10, 5.0);
    seedProduct(db, ctxA.merchant!.id, 'Café, Crème', 20, 3.5);
    seedProduct(db, ctxB.merchant!.id, 'Produit Autre Marchand', 99, 9.0);

    const res = await httpRequest(port, 'GET', '/api/sales/template', { token: ctxA.token });

    assert.equal(res.status, 200);
    assert.equal(res.headers['content-type'], 'text/csv; charset=utf-8');

    const disposition = String(res.headers['content-disposition'] || '');
    const dispMatch = disposition.match(/^attachment;\s*filename="ventes-template-(\d{4}-\d{2}-\d{2})\.csv"$/);
    assert.ok(dispMatch, `Unexpected Content-Disposition: ${disposition}`);
    assert.ok(getAllowedTodayDates().includes(dispMatch[1]));

    const lines = res.body.trim().split(/\r?\n/);
    assert.equal(lines[0], 'date,produit,quantite,total');
    assert.equal(lines.length, 3);
    assert.equal(lines[1], `${dispMatch[1]},Gaufre de Liège,0,0.00`);
    assert.equal(lines[2], `${dispMatch[1]},"Café, Crème",0,0.00`);
    assert.equal(res.body.includes('Produit Autre Marchand'), false);
  });

  it('GET /api/sales/template?lang=en returns English CSV template headers and filename', async () => {
    const ctx = createAuthContext(db, { emailPrefix: 'tpl_en' });
    seedProduct(db, ctx.merchant!.id, 'Clam Chowder', 15, 8.0);

    const res = await httpRequest(port, 'GET', '/api/sales/template?lang=en', { token: ctx.token });

    assert.equal(res.status, 200);
    assert.equal(res.headers['content-type'], 'text/csv; charset=utf-8');

    const disposition = String(res.headers['content-disposition'] || '');
    const dispMatch = disposition.match(/^attachment;\s*filename="sales-template-(\d{4}-\d{2}-\d{2})\.csv"$/);
    assert.ok(dispMatch, `Unexpected Content-Disposition: ${disposition}`);
    assert.ok(getAllowedTodayDates().includes(dispMatch[1]));

    const lines = res.body.trim().split(/\r?\n/);
    assert.deepEqual(lines, [
      'date,product,quantity,total',
      `${dispMatch[1]},Clam Chowder,0,0.00`,
    ]);
  });
});
