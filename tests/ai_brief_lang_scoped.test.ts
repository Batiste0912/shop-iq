import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Readable } from 'node:stream';
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase, initSchema } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import {
  addDailySale,
  addProduct,
  createSession,
  createUser,
  getMerchantById,
  getMerchantByUserId,
  getProducts,
  insertSalesHistoryBatch,
  upsertMerchantForUser,
  type Merchant,
  type User,
} from '../src/db/repositories.ts';
import {
  generateSessionToken,
  getAuthenticatedSession,
  hashPassword,
} from '../src/auth/authService.ts';
import { MCPServer } from '../src/mcp/server.ts';
import { ForecastEngine } from '../src/ai/forecastEngine.ts';
import { BriefGenerator } from '../src/ai/briefGenerator.ts';
import { SosMarketingGenerator } from '../src/ai/sosMarketing.ts';
import { createServer } from '../src/api/server.ts';

const TEST_DATE = '2026-11-17';

const FRENCH_BRIEF_BOILERPLATE = [
  'Affluence attendue',
  "Bonjour à l'équipe",
  'Priorité DLUO',
  'Maintenir un service',
  'Mettre en avant une offre',
  'Activité normale',
  "Pas d'événement",
  'Aucun produit',
];

const ENGLISH_BRIEF_BOILERPLATE = [
  'Good morning',
  'Expected footfall',
  'Expiry priority',
  'Maintain service',
  'Promote an offer',
  'Normal activity',
  'No critical stock',
];

const FRENCH_SOS_BOILERPLATE = [
  "Froid d'hiver",
  'Réchauffez-vous',
  'Match & Sortie',
  'Stock limité',
  'Passez nous voir',
  'À ne pas manquer',
];

const ENGLISH_SOS_BOILERPLATE = [
  'Winter chill',
  'Warm up',
  'Game day',
  'Limited stock',
  'Stop by',
  "Don't miss",
];

interface TenantFixture {
  user: User;
  token: string;
  merchant: Merchant;
}

function setupCleanDb(): DatabaseSync {
  const db = getDatabase(':memory:');
  initSchema(db);
  seedDatabase(db);
  return db;
}

function createTenant(
  db: DatabaseSync,
  opts: {
    email: string;
    ownerName: string;
    merchantName: string;
    location: string;
    activityType: string;
    instagramHandle: string;
  }
): TenantFixture {
  const { hash, salt } = hashPassword('secret-pass-123');
  const user = createUser(db, {
    email: opts.email,
    password_hash: hash,
    password_salt: salt,
    owner_name: opts.ownerName,
  });
  const token = generateSessionToken();
  createSession(db, {
    token,
    user_id: user.id,
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });
  const merchant = upsertMerchantForUser(db, user.id, {
    name: opts.merchantName,
    owner_name: opts.ownerName,
    location: opts.location,
    activity_type: opts.activityType,
    instagram_handle: opts.instagramHandle,
    onboarding_completed: 1,
  });
  return { user, token, merchant };
}

function upcomingIsoDate(daysAhead = 1): string {
  return new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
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

    const res = {
      setHeader(name: string, value: string | string[]) {
        responseHeaders[name.toLowerCase()] = value;
      },
      getHeader(name: string) {
        return responseHeaders[name.toLowerCase()];
      },
      writeHead(code: number, hdrs?: Record<string, string | string[]>) {
        statusCode = code;
        if (hdrs) {
          for (const [k, v] of Object.entries(hdrs)) {
            responseHeaders[k.toLowerCase()] = v;
          }
        }
        return res;
      },
      write(chunk: string | Buffer) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
        return true;
      },
      end(chunk?: string | Buffer) {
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

function assertContainsNone(haystack: string, forbidden: string[], contextLabel: string): void {
  const lower = haystack.toLowerCase();
  for (const phrase of forbidden) {
    assert.ok(
      !lower.includes(phrase.toLowerCase()),
      `${contextLabel} must not contain "${phrase}", got: ${haystack}`
    );
  }
}

// ============================================================================
// 1. Contract tests for consumed `reads` interfaces from `db_auth_foundation`
// ============================================================================

test('reads contract(db_auth_foundation): auth, repositories, connection & seed work with tenant isolation', () => {
  const db = setupCleanDb();

  const tenantA = createTenant(db, {
    email: 'alice@boston.test',
    ownerName: 'Alice',
    merchantName: 'Beacon Hill Cocoa',
    location: 'Beacon Hill',
    activityType: 'Cafe',
    instagramHandle: '@beacon_cocoa',
  });
  const tenantB = createTenant(db, {
    email: 'bob@boston.test',
    ownerName: 'Bob',
    merchantName: 'North End Cannoli',
    location: 'North End',
    activityType: 'Bakery',
    instagramHandle: '@northend_cannoli',
  });

  // Merchant lookups
  assert.equal(getMerchantByUserId(db, tenantA.user.id)?.id, tenantA.merchant.id);
  assert.equal(getMerchantById(db, tenantB.merchant.id)?.name, 'North End Cannoli');

  // Auth session extraction via Cookie and Bearer
  const cookieAuth = getAuthenticatedSession(
    { headers: { cookie: `shopiq_session=${tenantA.token}` } },
    db
  );
  assert.equal(cookieAuth?.merchant?.id, tenantA.merchant.id);

  const bearerAuth = getAuthenticatedSession(
    { headers: { authorization: `Bearer ${tenantB.token}` } },
    db
  );
  assert.equal(bearerAuth?.merchant?.id, tenantB.merchant.id);

  // Failure mode: invalid token and non-existent merchant return null
  assert.equal(
    getAuthenticatedSession({ headers: { authorization: 'Bearer invalid-token-xyz' } }, db),
    null
  );
  assert.equal(getMerchantById(db, 'non_existent_merchant_id'), null);

  // Scoped product and sales writes
  addProduct(
    db,
    {
      name: 'Beacon Spiced Cocoa',
      category: 'Hot Drinks',
      price: 6.5,
      cost: 1.5,
      stock: 30,
      threshold: 10,
      perishable: 1,
      expiry_date: upcomingIsoDate(1),
      sensitivity: 'Cold',
    },
    tenantA.merchant.id
  );
  addDailySale(
    db,
    {
      date: TEST_DATE,
      total_revenue: 420,
      transaction_count: 45,
      star_product: 'Beacon Spiced Cocoa',
      context_notes: 'Cold morning rush',
    },
    tenantA.merchant.id
  );
  const insertedCount = insertSalesHistoryBatch(
    db,
    [
      {
        date: '2026-11-10',
        day_of_week: 2,
        product_name: 'Beacon Spiced Cocoa',
        quantity: 60,
        revenue: 390,
      },
    ],
    tenantA.merchant.id
  );
  assert.equal(insertedCount, 1);

  assert.equal(getProducts(db, tenantA.merchant.id).length, 1);
  assert.equal(getProducts(db, tenantB.merchant.id).length, 0);
});

// ============================================================================
// 2. MCPServer scoping & isolation (server.ts, inventoryTools.ts, salesTools.ts)
// ============================================================================

test('MCPServer: scopes profile, inventory, perishables, and sales baseline strictly to merchantId', async () => {
  const db = setupCleanDb();

  const tenantA = createTenant(db, {
    email: 'mcp-a@boston.test',
    ownerName: 'Alice',
    merchantName: 'Beacon Hill Cocoa',
    location: 'Beacon Hill',
    activityType: 'Cafe',
    instagramHandle: '@beacon_cocoa',
  });
  const tenantB = createTenant(db, {
    email: 'mcp-b@boston.test',
    ownerName: 'Bob',
    merchantName: 'North End Cannoli',
    location: 'North End',
    activityType: 'Bakery',
    instagramHandle: '@northend_cannoli',
  });

  const soonExpiry = upcomingIsoDate(1);
  addProduct(
    db,
    {
      name: 'Beacon Spiced Cocoa',
      category: 'Hot Drinks',
      price: 6.5,
      cost: 1.5,
      stock: 40,
      threshold: 10,
      perishable: 1,
      expiry_date: soonExpiry,
      sensitivity: 'Cold',
    },
    tenantA.merchant.id
  );
  addProduct(
    db,
    {
      name: 'Pistachio Cannoli',
      category: 'Pastry',
      price: 5.5,
      cost: 1.4,
      stock: 25,
      threshold: 8,
      perishable: 1,
      expiry_date: soonExpiry,
      sensitivity: 'Neutral',
    },
    tenantB.merchant.id
  );

  insertSalesHistoryBatch(
    db,
    [
      { date: '2026-11-10', day_of_week: 2, product_name: 'Beacon Spiced Cocoa', quantity: 50, revenue: 325 },
    ],
    tenantA.merchant.id
  );
  insertSalesHistoryBatch(
    db,
    [
      { date: '2026-11-10', day_of_week: 2, product_name: 'Pistachio Cannoli', quantity: 100, revenue: 910 },
    ],
    tenantB.merchant.id
  );

  const mcpA = new MCPServer(db, tenantA.merchant.id);
  const mcpB = new MCPServer(db, tenantB.merchant.id);

  assert.equal(mcpA.getMerchantId(), tenantA.merchant.id);
  assert.equal(mcpB.getMerchantId(), tenantB.merchant.id);

  const profileA = await mcpA.executeTool('get_merchant_profile', {});
  assert.equal(profileA.success, true);
  assert.equal(profileA.data.id, tenantA.merchant.id);
  assert.equal(profileA.data.name, 'Beacon Hill Cocoa');

  const invA = await mcpA.executeTool('get_stand_inventory', {});
  assert.equal(invA.success, true);
  const invAProducts = invA.data.products || invA.data.items || [];
  assert.equal(invAProducts.length, 1);
  assert.equal(invAProducts[0].name, 'Beacon Spiced Cocoa');

  const perA = await mcpA.executeTool('get_critical_perishables', { threshold_days: 5 });
  assert.equal(perA.success, true);
  const perAList = perA.data.critical_perishables || [];
  assert.ok(perAList.every((p: { name: string }) => p.name !== 'Pistachio Cannoli'));

  const baseA = await mcpA.executeTool('get_sales_baseline', { day_of_week: 2 });
  assert.equal(baseA.success, true);
  assert.equal(baseA.data.average_revenue, 325);

  const invB = await mcpB.executeTool('get_stand_inventory', {});
  const invBProducts = invB.data.products || invB.data.items || [];
  assert.equal(invBProducts.length, 1);
  assert.equal(invBProducts[0].name, 'Pistachio Cannoli');

  const baseB = await mcpB.executeTool('get_sales_baseline', { day_of_week: 2 });
  assert.equal(baseB.success, true);
  assert.equal(baseB.data.average_revenue, 910);

  // Failure mode: unknown MCP tool must fail cleanly
  const unknownRes = await mcpA.executeTool('non_existent_tool', {});
  assert.equal(unknownRes.success, false);
});

test('MCPServer: merchant with 0 products and 0 sales returns empty inventory and average_revenue 0 (never 1080)', async () => {
  const db = setupCleanDb();

  const tenantA = createTenant(db, {
    email: 'full@boston.test',
    ownerName: 'Alice',
    merchantName: 'Beacon Hill Cocoa',
    location: 'Beacon Hill',
    activityType: 'Cafe',
    instagramHandle: '@beacon_cocoa',
  });
  const tenantEmpty = createTenant(db, {
    email: 'empty@boston.test',
    ownerName: 'Eve',
    merchantName: 'Empty Stand',
    location: 'Back Bay',
    activityType: 'Retail',
    instagramHandle: '@empty_stand',
  });

  addProduct(
    db,
    {
      name: 'Beacon Spiced Cocoa',
      category: 'Hot Drinks',
      price: 6.5,
      cost: 1.5,
      stock: 40,
      threshold: 10,
      perishable: 1,
      expiry_date: upcomingIsoDate(1),
      sensitivity: 'Cold',
    },
    tenantA.merchant.id
  );
  insertSalesHistoryBatch(
    db,
    [
      { date: '2026-11-10', day_of_week: 2, product_name: 'Beacon Spiced Cocoa', quantity: 80, revenue: 520 },
    ],
    tenantA.merchant.id
  );

  const mcpEmpty = new MCPServer(db, tenantEmpty.merchant.id);
  const invEmpty = await mcpEmpty.executeTool('get_stand_inventory', {});
  assert.equal(invEmpty.success, true);
  assert.equal((invEmpty.data.products || invEmpty.data.items || []).length, 0);

  const perEmpty = await mcpEmpty.executeTool('get_critical_perishables', { threshold_days: 5 });
  assert.equal(perEmpty.success, true);
  assert.equal((perEmpty.data.critical_perishables || []).length, 0);

  const baseEmpty = await mcpEmpty.executeTool('get_sales_baseline', { day_of_week: 2 });
  assert.equal(baseEmpty.success, true);
  assert.equal(baseEmpty.data.average_revenue, 0);
  assert.notEqual(baseEmpty.data.average_revenue, 1080);

  // Failure mode: empty merchant must not read Merchant A's profile
  const profileEmpty = await mcpEmpty.executeTool('get_merchant_profile', {});
  assert.equal(profileEmpty.data.id, tenantEmpty.merchant.id);
  assert.notEqual(profileEmpty.data.name, 'Beacon Hill Cocoa');
});

// ============================================================================
// 3. ForecastEngine (`src/ai/forecastEngine.ts`)
// ============================================================================

test('ForecastEngine: 0 products & 0 sales returns 0 revenue/footfall and empty curve while populating weather', async () => {
  const db = setupCleanDb();

  const tenantA = createTenant(db, {
    email: 'forecast-a@boston.test',
    ownerName: 'Alice',
    merchantName: 'Beacon Hill Cocoa',
    location: 'Beacon Hill',
    activityType: 'Cafe',
    instagramHandle: '@beacon_cocoa',
  });
  const tenantEmpty = createTenant(db, {
    email: 'forecast-empty@boston.test',
    ownerName: 'Eve',
    merchantName: 'Empty Stand',
    location: 'Back Bay',
    activityType: 'Retail',
    instagramHandle: '@empty_stand',
  });

  addProduct(
    db,
    {
      name: 'Beacon Spiced Cocoa',
      category: 'Hot Drinks',
      price: 7.0,
      cost: 1.5,
      stock: 50,
      threshold: 10,
      perishable: 0,
      expiry_date: null,
      sensitivity: 'Cold',
    },
    tenantA.merchant.id
  );

  const engineEmpty = new ForecastEngine(new MCPServer(db, tenantEmpty.merchant.id));
  const emptyForecast = await engineEmpty.generateDailyForecast(TEST_DATE, 'fr');

  assert.equal(emptyForecast.projected_revenue, 0);
  assert.equal(emptyForecast.baseline_revenue, 0);
  assert.equal(emptyForecast.boost_percentage, 0);
  assert.equal(emptyForecast.pedestrian_footfall, 0);
  assert.deepEqual(emptyForecast.hourly_curve, []);
  assert.ok(
    typeof emptyForecast.dominant_weather === 'string' && emptyForecast.dominant_weather.trim().length > 0,
    'dominant_weather must still be populated for seeded Boston date'
  );
  // Failure mode: must never emit hardcoded 850 / 950 fallback
  assert.notEqual(emptyForecast.projected_revenue, 850);
  assert.notEqual(emptyForecast.projected_revenue, 950);

  // Scoped merchant with real products calculates non-zero forecast
  const engineA = new ForecastEngine(new MCPServer(db, tenantA.merchant.id));
  const forecastEn = await engineA.generateDailyForecast(TEST_DATE, 'en');
  const forecastFr = await engineA.generateDailyForecast(TEST_DATE, 'fr');

  assert.ok(forecastEn.projected_revenue > 0);
  assert.ok(Array.isArray(forecastEn.hourly_curve) && forecastEn.hourly_curve.length > 0);
  assert.ok(forecastFr.projected_revenue > 0);
  assert.ok(Array.isArray(forecastFr.hourly_curve) && forecastFr.hourly_curve.length > 0);
});

// ============================================================================
// 4. BriefGenerator (`src/ai/briefGenerator.ts`)
// ============================================================================

test('BriefGenerator: produces strictly scoped EN and FR morning briefs without cross-language leakage', async () => {
  const db = setupCleanDb();

  const tenantA = createTenant(db, {
    email: 'brief-a@boston.test',
    ownerName: 'Alice',
    merchantName: 'Beacon Hill Cocoa',
    location: 'Beacon Hill - Charles St',
    activityType: 'Hot Drinks',
    instagramHandle: '@beacon_cocoa',
  });
  const tenantB = createTenant(db, {
    email: 'brief-b@boston.test',
    ownerName: 'Bob',
    merchantName: 'North End Cannoli',
    location: 'North End - Hanover St',
    activityType: 'Bakery',
    instagramHandle: '@northend_cannoli',
  });

  addProduct(
    db,
    {
      name: 'Beacon Spiced Cocoa',
      category: 'Hot Drinks',
      price: 6.5,
      cost: 1.5,
      stock: 35,
      threshold: 10,
      perishable: 1,
      expiry_date: upcomingIsoDate(1),
      sensitivity: 'Cold',
    },
    tenantA.merchant.id
  );
  addProduct(
    db,
    {
      name: 'Pistachio Cannoli',
      category: 'Pastry',
      price: 5.5,
      cost: 1.4,
      stock: 20,
      threshold: 8,
      perishable: 1,
      expiry_date: upcomingIsoDate(1),
      sensitivity: 'Neutral',
    },
    tenantB.merchant.id
  );

  const genA = new BriefGenerator(new MCPServer(db, tenantA.merchant.id));
  const genB = new BriefGenerator(new MCPServer(db, tenantB.merchant.id));

  const briefEn = await genA.generateMorningBrief(TEST_DATE, 'en');
  assert.equal(briefEn.language, 'en');
  assert.ok(typeof briefEn.generated_at === 'string' && briefEn.generated_at.length > 0);
  assert.ok(typeof briefEn.headline === 'string' && briefEn.headline.length > 0);
  assert.ok(typeof briefEn.text === 'string' && briefEn.text.length > 0);
  assert.ok(typeof briefEn.actions?.stock === 'string' && briefEn.actions.stock.length > 0);
  assert.ok(typeof briefEn.actions?.hours === 'string' && briefEn.actions.hours.length > 0);
  assert.ok(typeof briefEn.actions?.promotion === 'string' && briefEn.actions.promotion.length > 0);
  assert.ok(briefEn.context_summary !== undefined && briefEn.context_summary !== null);

  const enFieldsText = JSON.stringify({
    generated_at: briefEn.generated_at,
    headline: briefEn.headline,
    text: briefEn.text,
    actions: briefEn.actions,
    context_summary: briefEn.context_summary,
  });
  assertContainsNone(enFieldsText, FRENCH_BRIEF_BOILERPLATE, 'English MorningBrief');
  assert.ok(
    enFieldsText.includes('Beacon Hill') || enFieldsText.includes('Beacon Spiced Cocoa'),
    'Merchant A brief must reference Merchant A identity or product'
  );
  // Failure mode: must never leak Merchant B
  assertContainsNone(
    enFieldsText,
    ['North End', 'Pistachio Cannoli', '@northend_cannoli'],
    'Merchant A brief'
  );

  const briefFr = await genA.generateMorningBrief(TEST_DATE, 'fr');
  const briefDefault = await genA.generateMorningBrief(TEST_DATE);
  assert.equal(briefFr.language, 'fr');
  assert.equal(briefDefault.language, 'fr');

  const frFieldsText = JSON.stringify({
    generated_at: briefFr.generated_at,
    headline: briefFr.headline,
    text: briefFr.text,
    actions: briefFr.actions,
    context_summary: briefFr.context_summary,
  });
  assertContainsNone(frFieldsText, ENGLISH_BRIEF_BOILERPLATE, 'French MorningBrief');
  assert.notEqual(briefEn.headline, briefFr.headline);
  assert.notEqual(briefEn.text, briefFr.text);
  assert.notEqual(briefEn.actions.stock, briefFr.actions.stock);
  assert.notEqual(briefEn.actions.hours, briefFr.actions.hours);
  assert.notEqual(briefEn.actions.promotion, briefFr.actions.promotion);

  // Scoped Merchant B brief must reference B and never A
  const briefBEn = await genB.generateMorningBrief(TEST_DATE, 'en');
  const briefBText = JSON.stringify(briefBEn);
  assert.ok(
    briefBText.includes('North End') || briefBText.includes('Pistachio Cannoli'),
    'Merchant B brief must reference Merchant B identity or product'
  );
  assertContainsNone(
    briefBText,
    ['Beacon Hill', 'Beacon Spiced Cocoa', '@beacon_cocoa'],
    'Merchant B brief'
  );
});

// ============================================================================
// 5. SosMarketingGenerator (`src/ai/sosMarketing.ts`)
// ============================================================================

test('SosMarketingGenerator: generates strictly scoped EN and FR posts without French templates in EN mode', async () => {
  const db = setupCleanDb();

  const tenantA = createTenant(db, {
    email: 'sos-a@boston.test',
    ownerName: 'Alice',
    merchantName: 'Beacon Hill Cocoa',
    location: 'Beacon Hill',
    activityType: 'Cafe',
    instagramHandle: '@beacon_cocoa',
  });
  const tenantB = createTenant(db, {
    email: 'sos-b@boston.test',
    ownerName: 'Bob',
    merchantName: 'North End Cannoli',
    location: 'North End',
    activityType: 'Bakery',
    instagramHandle: '@northend_cannoli',
  });

  addProduct(
    db,
    {
      name: 'Beacon Spiced Cocoa',
      category: 'Hot Drinks',
      price: 6.5,
      cost: 1.5,
      stock: 30,
      threshold: 10,
      perishable: 1,
      expiry_date: upcomingIsoDate(1),
      sensitivity: 'Cold',
    },
    tenantA.merchant.id
  );
  addProduct(
    db,
    {
      name: 'Pistachio Cannoli',
      category: 'Pastry',
      price: 5.5,
      cost: 1.4,
      stock: 20,
      threshold: 8,
      perishable: 1,
      expiry_date: upcomingIsoDate(1),
      sensitivity: 'Neutral',
    },
    tenantB.merchant.id
  );

  const sosGenA = new SosMarketingGenerator(new MCPServer(db, tenantA.merchant.id));

  const warmEn = await sosGenA.generatePost('warm', TEST_DATE, 'en');
  const celticsEn = await sosGenA.generatePost('celtics', TEST_DATE, 'en');

  assert.equal(warmEn.language, 'en');
  assert.equal(celticsEn.language, 'en');
  assert.equal(warmEn.account, '@beacon_cocoa');
  assert.ok(warmEn.location.includes('Beacon Hill'));
  assert.ok(
    warmEn.caption.includes('Beacon Spiced Cocoa') || warmEn.caption.includes('Beacon Hill'),
    'SOS post must feature scoped merchant product or brand'
  );

  assertContainsNone(JSON.stringify(warmEn), FRENCH_SOS_BOILERPLATE, 'EN SOS warm post');
  assertContainsNone(JSON.stringify(celticsEn), FRENCH_SOS_BOILERPLATE, 'EN SOS celtics post');
  // Failure mode: must never leak Merchant B
  assertContainsNone(
    JSON.stringify(warmEn),
    ['North End', 'Pistachio Cannoli', '@northend_cannoli'],
    'Merchant A SOS post'
  );

  const warmFr = await sosGenA.generatePost('warm', TEST_DATE, 'fr');
  const warmDefault = await sosGenA.generatePost('warm', TEST_DATE);
  assert.equal(warmFr.language, 'fr');
  assert.equal(warmDefault.language, 'fr');
  assert.notEqual(warmEn.caption, warmFr.caption);
  assertContainsNone(JSON.stringify(warmFr), ENGLISH_SOS_BOILERPLATE, 'FR SOS warm post');
});

// ============================================================================
// 6. GeminiClient (`src/ai/geminiClient.ts`)
// ============================================================================

test('geminiClient: buildSystemPrompt(locale) and mocked fetch enforce EN vs FR system instructions', async () => {
  const geminiMod = (await import('../src/ai/geminiClient.ts')) as Record<string, any>;
  assert.equal(typeof geminiMod.buildSystemPrompt, 'function', 'buildSystemPrompt must be exported');
  const enPrompt = geminiMod.buildSystemPrompt('en');
  const frPrompt = geminiMod.buildSystemPrompt('fr');

  assert.equal(typeof enPrompt, 'string');
  assert.equal(typeof frPrompt, 'string');
  assert.ok(enPrompt.length > 20);
  assert.ok(frPrompt.length > 20);
  assert.notEqual(enPrompt, frPrompt);
  assert.match(enPrompt, /english/i);
  assert.doesNotMatch(enPrompt, /réponds.*français|always respond in french/i);
  assert.match(frPrompt, /français|french/i);

  // Verify via POST /api/chat with mocked globalThis.fetch
  const db = setupCleanDb();
  const tenantA = createTenant(db, {
    email: 'gemini@boston.test',
    ownerName: 'Alice',
    merchantName: 'Beacon Hill Cocoa',
    location: 'Beacon Hill',
    activityType: 'Cafe',
    instagramHandle: '@beacon_cocoa',
  });

  const capturedPayloads: Array<{ url: string; body: Record<string, any> }> = [];
  const originalFetch = globalThis.fetch;
  const server = createServer(db);

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
    capturedPayloads.push({ url, body: parsedBody });

    const isOpenAi = url.includes('chat/completions');
    const mockResponse = isOpenAi
      ? { choices: [{ message: { role: 'assistant', content: 'Mocked assistant reply' } }] }
      : { candidates: [{ content: { role: 'model', parts: [{ text: 'Mocked Gemini reply' }] } }] };

    return new Response(JSON.stringify(mockResponse), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const resEn = await invokeServer(server, {
      method: 'POST',
      path: '/api/chat',
      headers: {
        Cookie: `shopiq_session=${tenantA.token}`,
      },
      body: {
        message: 'How is my stock today?',
        lang: 'en',
        apiKey: 'test-gemini-key',
      },
    });
    assert.equal(resEn.status, 200);

    const resFr = await invokeServer(server, {
      method: 'POST',
      path: '/api/chat',
      headers: {
        Cookie: `shopiq_session=${tenantA.token}`,
      },
      body: {
        message: 'Quel est mon stock ?',
        lang: 'fr',
        apiKey: 'test-gemini-key',
      },
    });
    assert.equal(resFr.status, 200);

    assert.equal(capturedPayloads.length, 2);

    const extractSystemText = (payload: Record<string, any>): string => {
      if (payload.systemInstruction) {
        return JSON.stringify(payload.systemInstruction);
      }
      if (Array.isArray(payload.messages)) {
        const sys = payload.messages.find((m: { role?: string }) => m.role === 'system');
        return sys ? JSON.stringify(sys) : '';
      }
      return JSON.stringify(payload);
    };

    const sysEn = extractSystemText(capturedPayloads[0].body);
    const sysFr = extractSystemText(capturedPayloads[1].body);

    assert.match(sysEn, /english/i);
    assert.doesNotMatch(sysEn, /réponds.*français|always respond in french/i);
    assert.match(sysFr, /français|french/i);

    // Failure mode: missing API key with ignoreEnvKey returns 401 requiresApiKey
    const resNoKey = await invokeServer(server, {
      method: 'POST',
      path: '/api/chat',
      headers: {
        Cookie: `shopiq_session=${tenantA.token}`,
      },
      body: {
        message: 'Hello',
        lang: 'en',
        ignoreEnvKey: true,
      },
    });
    assert.equal(resNoKey.status, 401);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ============================================================================
// 7. HTTP API routes (`src/api/routes/copilot.ts` & `src/api/routes/chat.ts`)
// ============================================================================

test('API routes: unauthenticated /api/copilot/generate, /api/copilot/sos, and /api/chat return 401', async () => {
  const db = setupCleanDb();
  const server = createServer(db);

  const genRes = await invokeServer(server, {
    method: 'POST',
    path: '/api/copilot/generate',
    body: { date: TEST_DATE, lang: 'en' },
  });
  assert.equal(genRes.status, 401);

  const sosRes = await invokeServer(server, {
    method: 'POST',
    path: '/api/copilot/sos',
    body: { tone: 'warm', date: TEST_DATE, lang: 'en' },
  });
  assert.equal(sosRes.status, 401);

  // Even when an apiKey is passed in body, unauthenticated session must be rejected with 401
  const chatRes = await invokeServer(server, {
    method: 'POST',
    path: '/api/chat',
    body: { message: 'Hello', lang: 'en', apiKey: 'test-key' },
  });
  assert.equal(chatRes.status, 401);
});

test('API routes: 0-product /api/copilot/generate returns 400 with localized EN or FR no_products message', async () => {
  const db = setupCleanDb();
  const tenantA = createTenant(db, {
    email: 'empty-api@boston.test',
    ownerName: 'Alice',
    merchantName: 'Beacon Hill Cocoa',
    location: 'Beacon Hill',
    activityType: 'Cafe',
    instagramHandle: '@beacon_cocoa',
  });
  const server = createServer(db);

  const resEn = await invokeServer(server, {
    method: 'POST',
    path: '/api/copilot/generate',
    headers: {
      Cookie: `shopiq_session=${tenantA.token}`,
    },
    body: { date: TEST_DATE, lang: 'en' },
  });
  assert.equal(resEn.status, 400);
  const bodyEn = resEn.json() as Record<string, any>;
  const msgEn = String(bodyEn.message || bodyEn.error || '');
  assert.match(msgEn, /product/i);
  assert.doesNotMatch(msgEn, /produit|aucun|inventaire|veuillez/i);

  const resFr = await invokeServer(server, {
    method: 'POST',
    path: '/api/copilot/generate',
    headers: {
      Cookie: `shopiq_session=${tenantA.token}`,
    },
    body: { date: TEST_DATE, lang: 'fr' },
  });
  assert.equal(resFr.status, 400);
  const bodyFr = resFr.json() as Record<string, any>;
  const msgFr = String(bodyFr.message || bodyFr.error || '');
  assert.match(msgFr, /produit/i);
  assert.doesNotMatch(msgFr, /no products|please add/i);
});

test('API routes: /api/copilot/generate and /api/copilot/sos honor lang=en|fr and isolate tenants A and B', async () => {
  const db = setupCleanDb();

  const tenantA = createTenant(db, {
    email: 'api-a@boston.test',
    ownerName: 'Alice',
    merchantName: 'Beacon Hill Cocoa',
    location: 'Beacon Hill',
    activityType: 'Cafe',
    instagramHandle: '@beacon_cocoa',
  });
  const tenantB = createTenant(db, {
    email: 'api-b@boston.test',
    ownerName: 'Bob',
    merchantName: 'North End Gelato',
    location: 'North End',
    activityType: 'Gelato',
    instagramHandle: '@northend_gelato',
  });

  addProduct(
    db,
    {
      name: 'Beacon Spiced Cocoa',
      category: 'Hot Drinks',
      price: 6.5,
      cost: 1.5,
      stock: 30,
      threshold: 10,
      perishable: 1,
      expiry_date: upcomingIsoDate(1),
      sensitivity: 'Cold',
    },
    tenantA.merchant.id
  );

  const server = createServer(db);

  // Merchant A: lang=en
  const genEnRes = await invokeServer(server, {
    method: 'POST',
    path: '/api/copilot/generate',
    headers: {
      Cookie: `shopiq_session=${tenantA.token}`,
    },
    body: { date: TEST_DATE, lang: 'en' },
  });
  assert.equal(genEnRes.status, 200);
  const genEn = genEnRes.json() as Record<string, any>;
  assert.equal(genEn.brief.language, 'en');
  assert.equal(genEn.sos.language, 'en');
  assertContainsNone(JSON.stringify(genEn.brief), FRENCH_BRIEF_BOILERPLATE, 'API /copilot/generate EN brief');
  assertContainsNone(JSON.stringify(genEn.sos), FRENCH_SOS_BOILERPLATE, 'API /copilot/generate EN sos');

  // Merchant A: lang=fr
  const genFrRes = await invokeServer(server, {
    method: 'POST',
    path: '/api/copilot/generate',
    headers: {
      Cookie: `shopiq_session=${tenantA.token}`,
    },
    body: { date: TEST_DATE, lang: 'fr' },
  });
  assert.equal(genFrRes.status, 200);
  const genFr = genFrRes.json() as Record<string, any>;
  assert.equal(genFr.brief.language, 'fr');
  assert.equal(genFr.sos.language, 'fr');
  assertContainsNone(JSON.stringify(genFr.brief), ENGLISH_BRIEF_BOILERPLATE, 'API /copilot/generate FR brief');
  assertContainsNone(JSON.stringify(genFr.sos), ENGLISH_SOS_BOILERPLATE, 'API /copilot/generate FR sos');
  assert.notEqual(genEn.brief.headline, genFr.brief.headline);
  assert.notEqual(genEn.sos.caption, genFr.sos.caption);

  // Merchant A: POST /api/copilot/sos with lang=en
  const sosEnRes = await invokeServer(server, {
    method: 'POST',
    path: '/api/copilot/sos',
    headers: {
      Cookie: `shopiq_session=${tenantA.token}`,
    },
    body: { tone: 'warm', date: TEST_DATE, lang: 'en' },
  });
  assert.equal(sosEnRes.status, 200);
  const sosEnBody = sosEnRes.json() as Record<string, any>;
  assert.equal(sosEnBody.sos.language, 'en');
  assertContainsNone(JSON.stringify(sosEnBody.sos), FRENCH_SOS_BOILERPLATE, 'API /copilot/sos EN');

  // Failure mode (isolation): Merchant B with 0 products still gets 400, cannot see Merchant A's product
  const emptyBRes = await invokeServer(server, {
    method: 'POST',
    path: '/api/copilot/generate',
    headers: {
      Authorization: `Bearer ${tenantB.token}`,
    },
    body: { date: TEST_DATE, lang: 'en' },
  });
  assert.equal(emptyBRes.status, 400);

  // Give Merchant B its own product and verify B's copilot output never mentions A
  addProduct(
    db,
    {
      name: 'Amarena Cherry Gelato',
      category: 'Dessert',
      price: 5.75,
      cost: 1.5,
      stock: 25,
      threshold: 8,
      perishable: 1,
      expiry_date: upcomingIsoDate(1),
      sensitivity: 'Warm',
    },
    tenantB.merchant.id
  );

  const genBRes = await invokeServer(server, {
    method: 'POST',
    path: '/api/copilot/generate',
    headers: {
      Authorization: `Bearer ${tenantB.token}`,
    },
    body: { date: TEST_DATE, lang: 'en' },
  });
  assert.equal(genBRes.status, 200);
  const genB = genBRes.json() as Record<string, any>;
  const genBSerialized = JSON.stringify(genB);
  assert.ok(
    genBSerialized.includes('Amarena Cherry Gelato') || genBSerialized.includes('North End'),
    'Merchant B copilot output must reference Merchant B product or location'
  );
  assertContainsNone(
    genBSerialized,
    ['Beacon Spiced Cocoa', 'Beacon Hill', '@beacon_cocoa'],
    'Merchant B /copilot/generate output'
  );

  const sosBRes = await invokeServer(server, {
    method: 'POST',
    path: '/api/copilot/sos',
    headers: {
      Authorization: `Bearer ${tenantB.token}`,
    },
    body: { tone: 'warm', date: TEST_DATE, lang: 'en' },
  });
  assert.equal(sosBRes.status, 200);
  const sosB = sosBRes.json() as Record<string, any>;
  assert.equal(sosB.sos.account, '@northend_gelato');
  assertContainsNone(
    JSON.stringify(sosB),
    ['Beacon Spiced Cocoa', 'Beacon Hill', '@beacon_cocoa'],
    'Merchant B /copilot/sos output'
  );
});
