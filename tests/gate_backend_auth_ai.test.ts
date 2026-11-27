import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { getDatabase, initSchema } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { createServer } from '../src/api/server.ts';
import { MCPServer } from '../src/mcp/server.ts';
import { ForecastEngine } from '../src/ai/forecastEngine.ts';

function createCleanDb(): DatabaseSync {
  const db = getDatabase(':memory:');
  initSchema(db);
  seedDatabase(db);
  return db;
}

function getTableCount(db: DatabaseSync, table: string): number {
  const row = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number };
  return Number(row.count);
}

async function withServer(
  dbOrPath: DatabaseSync | string,
  fn: (baseUrl: string, server: http.Server) => Promise<void>
): Promise<void> {
  const server = createServer(dbOrPath);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await fn(baseUrl, server);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie');
  assert.ok(setCookie, 'Expected Set-Cookie header in auth response');
  const pair = setCookie.split(';')[0]?.trim();
  assert.ok(pair && pair.startsWith('shopiq_session='), 'Expected shopiq_session cookie pair');
  return pair;
}

async function apiJson(
  baseUrl: string,
  pathname: string,
  options: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): Promise<{ status: number; headers: Headers; data: any; rawResponse: Response }> {
  const headers: Record<string, string> = { ...(options.headers || {}) };
  let payload: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(options.body);
  }

  const rawResponse = await fetch(`${baseUrl}${pathname}`, {
    method: options.method || 'GET',
    headers,
    body: payload,
  });

  const text = await rawResponse.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  return { status: rawResponse.status, headers: rawResponse.headers, data, rawResponse };
}

const FRENCH_BOILERPLATE_MARKERS = [
  'affluence attendue',
  "bonjour à l'équipe",
  'priorité dluo',
  'maintenir un service',
  'mettre en avant une offre',
  'activité normale',
  "pas d'événement",
  'aucun produit',
  'froid sec',
  "froid d'hiver",
  'réchauffez-vous',
  'réconfortants',
  'réconforter',
  'déguster',
  'unités',
  'évenement',
  'événement',
  'votre catalogue est vide',
  'ajoutez au moins un produit',
];

function assertNoFrenchBoilerplate(text: string, label: string): void {
  const lower = text.toLowerCase();
  for (const marker of FRENCH_BOILERPLATE_MARKERS) {
    assert.equal(
      lower.includes(marker),
      false,
      `${label} must not contain French boilerplate marker "${marker}", got: ${text}`
    );
  }
}

describe('gate_backend_auth_ai: End-to-End Backend Integration', () => {
  it('1. Clean AI-only seed leaves tenant tables empty while seeding Boston weather and events', async () => {
    const db = createCleanDb();
    try {
      assert.equal(getTableCount(db, 'users'), 0);
      assert.equal(getTableCount(db, 'sessions'), 0);
      assert.equal(getTableCount(db, 'merchants'), 0);
      assert.equal(getTableCount(db, 'products'), 0);
      assert.equal(getTableCount(db, 'daily_sales'), 0);
      assert.equal(getTableCount(db, 'sales_history'), 0);
      assert.ok(getTableCount(db, 'boston_weather') > 0, 'Expected boston_weather > 0');
      assert.ok(getTableCount(db, 'boston_events') > 0, 'Expected boston_events > 0');

      await withServer(':memory:', async (baseUrl) => {
        const health = await apiJson(baseUrl, '/api/health');
        assert.equal(health.status, 200);
        assert.equal(health.data?.status, 'ok');

        const ctx = await apiJson(baseUrl, '/api/context?date=2026-11-17');
        assert.equal(ctx.status, 200);
        assert.equal(ctx.data?.merchant, null);
        assert.ok(Array.isArray(ctx.data?.weather) && ctx.data.weather.length > 0);
        assert.ok(Array.isArray(ctx.data?.events) && ctx.data.events.length > 0);
      });
    } finally {
      db.close();
    }
  });

  it('2-7. Full multi-tenant auth, zero-product onboarding, localized AI copilot, isolation, MCP/Forecast contracts, and logout revocation', async () => {
    const db = createCleanDb();
    try {
      await withServer(db, async (baseUrl) => {
        // 2a. Rejected login (401) for unknown user
        const unknownLogin = await apiJson(baseUrl, '/api/auth/login', {
          method: 'POST',
          body: { email: 'unknown@example.com', password: 'AnyPassword123!' },
        });
        assert.equal(unknownLogin.status, 401);
        assert.equal(unknownLogin.data?.token, undefined);

        // 3. Unauthenticated endpoints return 401 or unauthenticated null merchant
        const unauthMe = await apiJson(baseUrl, '/api/auth/me');
        assert.equal(unauthMe.status, 401);
        assert.equal(unauthMe.data?.authenticated, false);

        const unauthProducts = await apiJson(baseUrl, '/api/products');
        assert.equal(unauthProducts.status, 401);

        const unauthSales = await apiJson(baseUrl, '/api/sales');
        assert.equal(unauthSales.status, 401);

        const unauthCopilot = await apiJson(baseUrl, '/api/copilot/generate', {
          method: 'POST',
          body: { date: '2026-11-17', lang: 'en' },
        });
        assert.equal(unauthCopilot.status, 401);

        const unauthOnboarding = await apiJson(baseUrl, '/api/onboarding/status');
        assert.equal(unauthOnboarding.status, 200);
        assert.deepEqual(
          {
            authenticated: unauthOnboarding.data?.authenticated,
            completed: unauthOnboarding.data?.completed,
            merchant: unauthOnboarding.data?.merchant,
          },
          { authenticated: false, completed: false, merchant: null }
        );

        const unauthContext = await apiJson(baseUrl, '/api/context?date=2026-11-17');
        assert.equal(unauthContext.status, 200);
        assert.equal(unauthContext.data?.merchant, null);

        // 4. Register User A (alice@shopiq.test) and complete onboarding with 0 products
        const alicePassword = 'AliceSecurePassword123!';
        const aliceReg = await apiJson(baseUrl, '/api/auth/register', {
          method: 'POST',
          body: {
            email: 'alice@shopiq.test',
            password: alicePassword,
            owner_name: 'Alice Martin',
          },
        });
        assert.equal(aliceReg.status, 201);
        assert.equal(aliceReg.data?.success, true);
        assert.equal(aliceReg.data?.user?.email, 'alice@shopiq.test');
        assert.ok(typeof aliceReg.data?.token === 'string' && aliceReg.data.token.length > 0);
        const aliceCookie = extractSessionCookie(aliceReg.rawResponse);
        const aliceToken = aliceReg.data.token as string;

        // 2b. Rejected login (401) for existing user with wrong password
        const wrongPassLogin = await apiJson(baseUrl, '/api/auth/login', {
          method: 'POST',
          body: { email: 'alice@shopiq.test', password: 'WrongPassword999!' },
        });
        assert.equal(wrongPassLogin.status, 401);
        assert.equal(wrongPassLogin.data?.token, undefined);

        // Complete onboarding for Alice with products: []
        const aliceSetup = await apiJson(baseUrl, '/api/onboarding/setup', {
          method: 'POST',
          headers: { Cookie: aliceCookie },
          body: {
            name: 'Alice Maple Stand',
            owner_name: 'Alice Martin',
            location: 'Boston Common',
            category: 'Boulangerie & Café',
            instagram_handle: '@alicemaple',
            products: [],
          },
        });
        assert.equal(aliceSetup.status, 201);
        assert.equal(aliceSetup.data?.success, true);
        assert.equal(aliceSetup.data?.productsCount, 0);
        assert.ok(aliceSetup.data?.merchant?.id, 'Expected Alice merchant id');

        const aliceProductsEmpty = await apiJson(baseUrl, '/api/products', {
          headers: { Cookie: aliceCookie },
        });
        assert.equal(aliceProductsEmpty.status, 200);
        assert.deepEqual(aliceProductsEmpty.data, []);

        const aliceSalesEmpty = await apiJson(baseUrl, '/api/sales', {
          headers: { Cookie: aliceCookie },
        });
        assert.equal(aliceSalesEmpty.status, 200);
        assert.deepEqual(aliceSalesEmpty.data, { daily: [], history: [] });

        // Unauthenticated /api/context must STILL return merchant: null even after Alice onboarded
        const unauthContextAfterAlice = await apiJson(baseUrl, '/api/context?date=2026-11-17');
        assert.equal(unauthContextAfterAlice.status, 200);
        assert.equal(unauthContextAfterAlice.data?.merchant, null);

        // Authenticated /api/context returns Alice's merchant
        const aliceContext = await apiJson(baseUrl, '/api/context?date=2026-11-17', {
          headers: { Cookie: aliceCookie },
        });
        assert.equal(aliceContext.status, 200);
        assert.equal(aliceContext.data?.merchant?.id, aliceSetup.data.merchant.id);

        // 5. User A adds a perishable product -> copilot generates localized FR and EN briefs & SOS
        const addPerishable = await apiJson(baseUrl, '/api/products', {
          method: 'POST',
          headers: { Cookie: aliceCookie },
          body: {
            name: 'Maple Brioche',
            category: 'Pastry',
            price: 6.5,
            cost: 2.1,
            stock: 24,
            threshold: 5,
            perishable: true,
            expiry_date: '2026-11-18',
            sensitivity: 'Froid',
          },
        });
        assert.equal(addPerishable.status, 201);
        assert.equal(addPerishable.data?.name, 'Maple Brioche');
        assert.equal(addPerishable.data?.perishable, 1);
        const aliceProductId = Number(addPerishable.data?.id);
        assert.ok(Number.isInteger(aliceProductId) && aliceProductId > 0);

        // FR generation
        const copilotFr = await apiJson(baseUrl, '/api/copilot/generate', {
          method: 'POST',
          headers: { Cookie: aliceCookie },
          body: { date: '2026-11-17', lang: 'fr' },
        });
        assert.equal(copilotFr.status, 200);
        assert.equal(copilotFr.data?.success, true);
        assert.equal(copilotFr.data?.brief?.language, 'fr');
        assert.equal(copilotFr.data?.sos?.language, 'fr');
        assert.ok(copilotFr.data?.forecast?.projected_revenue > 0);
        assert.ok(
          Array.isArray(copilotFr.data?.critical_perishables) &&
            copilotFr.data.critical_perishables.some((p: any) => p.name === 'Maple Brioche'),
          'Expected Maple Brioche in critical_perishables for 2026-11-17'
        );
        const frCombined = [
          copilotFr.data.brief.headline,
          copilotFr.data.brief.text,
          copilotFr.data.brief.actions?.stock,
          copilotFr.data.brief.actions?.hours,
          copilotFr.data.brief.actions?.promotion,
          copilotFr.data.sos.caption,
        ].join(' ');
        assert.ok(frCombined.includes('Maple Brioche'), 'Expected FR copilot output to reference Maple Brioche');
        assert.ok(frCombined.includes('Alice Maple Stand'), 'Expected FR copilot output to reference Alice Maple Stand');

        // EN generation: strictly English, zero French boilerplate
        const copilotEn = await apiJson(baseUrl, '/api/copilot/generate', {
          method: 'POST',
          headers: { Cookie: aliceCookie },
          body: { date: '2026-11-17', lang: 'en' },
        });
        assert.equal(copilotEn.status, 200);
        assert.equal(copilotEn.data?.success, true);
        assert.equal(copilotEn.data?.brief?.language, 'en');
        assert.equal(copilotEn.data?.sos?.language, 'en');

        const enBriefText = [
          copilotEn.data.brief.headline,
          copilotEn.data.brief.text,
          copilotEn.data.brief.actions?.stock,
          copilotEn.data.brief.actions?.hours,
          copilotEn.data.brief.actions?.promotion,
          copilotEn.data.brief.context_summary?.temperature,
          copilotEn.data.brief.context_summary?.critical_stock,
        ].join(' ');
        const enSosText = String(copilotEn.data.sos.caption || '');

        assert.ok(enBriefText.includes('Maple Brioche'), 'Expected EN brief to reference Maple Brioche');
        assert.ok(enBriefText.includes('Alice Maple Stand'), 'Expected EN brief to reference Alice Maple Stand');
        assert.ok(enSosText.includes('Maple Brioche'), 'Expected EN SOS caption to reference Maple Brioche');
        assertNoFrenchBoilerplate(enBriefText, 'EN brief');
        assertNoFrenchBoilerplate(enSosText, 'EN sos');

        const enCurve: any[] = copilotEn.data?.forecast?.hourly_curve || [];
        assert.ok(enCurve.length > 0, 'Expected non-empty hourly_curve for Alice in EN');
        for (const pt of enCurve) {
          assert.equal(String(pt.label).includes('h00'), false, `EN forecast label must not use French format: ${pt.label}`);
        }

        // 6. Register User B (bob@shopiq.test) using Bearer token -> complete onboarding with 0 products
        const bobReg = await apiJson(baseUrl, '/api/auth/register', {
          method: 'POST',
          body: {
            email: 'bob@shopiq.test',
            password: 'BobSecurePassword123!',
            owner_name: 'Bob Builder',
          },
        });
        assert.equal(bobReg.status, 201);
        const bobToken = bobReg.data?.token as string;
        assert.ok(typeof bobToken === 'string' && bobToken.length > 0);
        const bobHeaders = { Authorization: `Bearer ${bobToken}` };

        const bobSetup = await apiJson(baseUrl, '/api/onboarding/setup', {
          method: 'POST',
          headers: bobHeaders,
          body: {
            name: 'Bob Coffee Cart',
            owner_name: 'Bob Builder',
            location: 'Copley Square',
            category: 'Coffee',
            products: [],
          },
        });
        assert.equal(bobSetup.status, 201);
        const bobMerchant = bobSetup.data?.merchant;
        assert.ok(bobMerchant?.id, 'Expected Bob merchant id');
        assert.notEqual(bobMerchant.id, aliceSetup.data.merchant.id);

        // Bob sees 0 products and 0 sales
        const bobProducts = await apiJson(baseUrl, '/api/products', { headers: bobHeaders });
        assert.equal(bobProducts.status, 200);
        assert.deepEqual(bobProducts.data, []);

        const bobSales = await apiJson(baseUrl, '/api/sales', { headers: bobHeaders });
        assert.equal(bobSales.status, 200);
        assert.deepEqual(bobSales.data, { daily: [], history: [] });

        // Bob copilot returns 400 no_products localized in EN and FR
        const bobCopilotEn = await apiJson(baseUrl, '/api/copilot/generate', {
          method: 'POST',
          headers: bobHeaders,
          body: { date: '2026-11-17', lang: 'en' },
        });
        assert.equal(bobCopilotEn.status, 400);
        assert.equal(bobCopilotEn.data?.success, false);
        assert.equal(bobCopilotEn.data?.error, 'no_products');
        assertNoFrenchBoilerplate(String(bobCopilotEn.data?.message || ''), 'Bob 400 EN message');
        assert.ok(
          String(bobCopilotEn.data?.message || '').toLowerCase().includes('empty') ||
            String(bobCopilotEn.data?.message || '').toLowerCase().includes('product'),
          'Expected English no_products message for Bob'
        );

        const bobCopilotFr = await apiJson(baseUrl, '/api/copilot/generate', {
          method: 'POST',
          headers: bobHeaders,
          body: { date: '2026-11-17', lang: 'fr' },
        });
        assert.equal(bobCopilotFr.status, 400);
        assert.equal(bobCopilotFr.data?.success, false);
        assert.equal(bobCopilotFr.data?.error, 'no_products');
        assert.ok(
          String(bobCopilotFr.data?.message || '').toLowerCase().includes('catalogue') ||
            String(bobCopilotFr.data?.message || '').toLowerCase().includes('produit'),
          'Expected French no_products message for Bob'
        );

        // Direct MCPServer + ForecastEngine contract for Bob's merchant (0 products, 0 sales)
        const bobMcp = new MCPServer(db, bobMerchant.id);
        const bobBaseline = await bobMcp.executeTool('get_sales_baseline', { day_of_week: 2 });
        assert.equal(bobBaseline.success, true);
        assert.equal(bobBaseline.data?.average_revenue, 0);

        const bobForecast = await new ForecastEngine(bobMcp).generateDailyForecast('2026-11-17', 'en');
        assert.equal(bobForecast.projected_revenue, 0);

        // Bob gets 404 when trying PATCH / DELETE on Alice's product ID, leaving Alice's product intact
        const bobPatchAlice = await apiJson(baseUrl, `/api/products/${aliceProductId}`, {
          method: 'PATCH',
          headers: bobHeaders,
          body: { stock: 99 },
        });
        assert.equal(bobPatchAlice.status, 404);

        const bobDeleteAlice = await apiJson(baseUrl, `/api/products/${aliceProductId}`, {
          method: 'DELETE',
          headers: bobHeaders,
        });
        assert.equal(bobDeleteAlice.status, 404);

        const aliceProductsIntact = await apiJson(baseUrl, '/api/products', {
          headers: { Cookie: aliceCookie },
        });
        assert.equal(aliceProductsIntact.status, 200);
        assert.equal(aliceProductsIntact.data?.length, 1);
        assert.equal(aliceProductsIntact.data[0]?.id, aliceProductId);
        assert.equal(aliceProductsIntact.data[0]?.stock, 24);

        // 7. User A logs out -> subsequent /api/auth/me and /api/products with Alice's cookie or token return 401
        const aliceLogout = await apiJson(baseUrl, '/api/auth/logout', {
          method: 'POST',
          headers: { Cookie: aliceCookie },
        });
        assert.equal(aliceLogout.status, 200);
        assert.equal(aliceLogout.data?.success, true);

        const aliceMeAfterCookie = await apiJson(baseUrl, '/api/auth/me', {
          headers: { Cookie: aliceCookie },
        });
        assert.equal(aliceMeAfterCookie.status, 401);

        const aliceProductsAfterCookie = await apiJson(baseUrl, '/api/products', {
          headers: { Cookie: aliceCookie },
        });
        assert.equal(aliceProductsAfterCookie.status, 401);

        const aliceMeAfterBearer = await apiJson(baseUrl, '/api/auth/me', {
          headers: { Authorization: `Bearer ${aliceToken}` },
        });
        assert.equal(aliceMeAfterBearer.status, 401);

        const aliceProductsAfterBearer = await apiJson(baseUrl, '/api/products', {
          headers: { Authorization: `Bearer ${aliceToken}` },
        });
        assert.equal(aliceProductsAfterBearer.status, 401);

        // Bob's session remains valid after Alice logs out
        const bobMeStillOk = await apiJson(baseUrl, '/api/auth/me', { headers: bobHeaders });
        assert.equal(bobMeStillOk.status, 200);
        assert.equal(bobMeStillOk.data?.user?.email, 'bob@shopiq.test');
      });
    } finally {
      db.close();
    }
  });
});
