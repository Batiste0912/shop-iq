import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { getDatabase, initSchema } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { createServer } from '../src/api/server.ts';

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
  db: DatabaseSync,
  fn: (baseUrl: string, server: http.Server) => Promise<void>
): Promise<void> {
  const server = createServer(db);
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

function findInputTagById(html: string, id: string): string {
  const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`<input\\b[^>]*\\bid=["']${escapedId}["'][^>]*>`, 'i');
  const match = html.match(regex);
  assert.ok(match, `Expected <input id="${id}"> element in auth.html`);
  return match[0];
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
  'commerce',
  'prévisions',
  'aujourd\'hui',
  'boulangerie',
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

describe('gate_e2e_auth_clean_brief: End-to-End Auth, Clean Slate, Isolation & Localized Brief', () => {
  it('1. seedDatabase(db) leaves tenant/user tables empty and seeds Boston weather and events', () => {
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
    } finally {
      db.close();
    }
  });

  it('2. Static HTML pages: /auth.html has zero pre-filled form values, zero fake SSO buttons, empty #onboardingProductsList; /app.html and /index.html serve 200 OK', async () => {
    const db = createCleanDb();
    try {
      await withServer(db, async (baseUrl) => {
        const authRes = await fetch(`${baseUrl}/auth.html`);
        assert.equal(authRes.status, 200);
        assert.ok((authRes.headers.get('content-type') || '').includes('text/html'));
        const authHtml = await authRes.text();

        const formInputIds = [
          'ownerNameInput',
          'ownerEmailInput',
          'ownerPassInput',
          'merchant-name',
          'merchant-instagram',
          'merchant-location',
          'merchant-category',
        ];
        for (const id of formInputIds) {
          const inputTag = findInputTagById(authHtml, id);
          assert.equal(
            /\bvalue\s*=\s*["'][^"']*["']/i.test(inputTag),
            false,
            `Input #${id} must not have a pre-filled value="..." attribute, got: ${inputTag}`
          );
        }

        assert.equal(authHtml.includes('ssoAppleBtn'), false, 'auth.html must not contain fake #ssoAppleBtn');
        assert.equal(authHtml.includes('ssoGoogleBtn'), false, 'auth.html must not contain fake #ssoGoogleBtn');

        const productsListMatch = authHtml.match(
          /<div\b[^>]*\bid=["']onboardingProductsList["'][^>]*>([\s\S]*?)<\/div>/i
        );
        assert.ok(productsListMatch, 'Expected #onboardingProductsList container in auth.html');
        assert.equal(
          productsListMatch[1].trim(),
          '',
          '#onboardingProductsList must be empty on initial render'
        );

        const appRes = await fetch(`${baseUrl}/app.html`);
        assert.equal(appRes.status, 200);
        assert.ok((appRes.headers.get('content-type') || '').includes('text/html'));
        const appHtml = await appRes.text();
        assert.ok(appHtml.length > 0, 'Expected non-empty app.html');

        const indexRes = await fetch(`${baseUrl}/index.html`);
        assert.equal(indexRes.status, 200);
        assert.ok((indexRes.headers.get('content-type') || '').includes('text/html'));
        const indexHtml = await indexRes.text();
        assert.ok(indexHtml.length > 0, 'Expected non-empty index.html');

        // Failure mode: unknown static HTML path returns 404
        const missingRes = await fetch(`${baseUrl}/does-not-exist.html`);
        assert.equal(missingRes.status, 404);
      });
    } finally {
      db.close();
    }
  });

  it('3. POST /api/auth/login with unknown account (nobody@example.com) returns 401 and sets no session', async () => {
    const db = createCleanDb();
    try {
      await withServer(db, async (baseUrl) => {
        const res = await apiJson(baseUrl, '/api/auth/login', {
          method: 'POST',
          body: { email: 'nobody@example.com', password: 'AnyPassword123!' },
        });
        assert.equal(res.status, 401);
        assert.equal(res.data?.token, undefined);
        assert.equal(res.headers.get('set-cookie'), null);

        const meRes = await apiJson(baseUrl, '/api/auth/me');
        assert.equal(meRes.status, 401);
        assert.equal(meRes.data?.authenticated, false);
      });
    } finally {
      db.close();
    }
  });

  it('4-7. Register User A -> empty workspace -> add product + FR/EN brief -> logout -> Register User B isolated + 404 cross-tenant -> Login back as User A', async () => {
    const db = createCleanDb();
    try {
      await withServer(db, async (baseUrl) => {
        // 4. Register User A (alice@example.com) and complete onboarding with 0 products
        const alicePassword = 'AlicePassword123!';
        const aliceReg = await apiJson(baseUrl, '/api/auth/register', {
          method: 'POST',
          body: {
            email: 'alice@example.com',
            password: alicePassword,
            owner_name: 'Alice Martin',
          },
        });
        assert.equal(aliceReg.status, 201);
        assert.equal(aliceReg.data?.success, true);
        assert.equal(aliceReg.data?.user?.email, 'alice@example.com');
        const aliceCookie = extractSessionCookie(aliceReg.rawResponse);

        const aliceSetup = await apiJson(baseUrl, '/api/onboarding/setup', {
          method: 'POST',
          headers: { Cookie: aliceCookie },
          body: {
            name: 'Alice Maple Stand',
            owner_name: 'Alice Martin',
            location: 'Boston Common',
            category: 'Bakery & Cafe',
            instagram_handle: '@alicemaple',
            products: [],
          },
        });
        assert.equal(aliceSetup.status, 201);
        assert.equal(aliceSetup.data?.success, true);
        assert.equal(aliceSetup.data?.productsCount, 0);
        const aliceMerchantId = String(aliceSetup.data?.merchant?.id || '');
        assert.ok(aliceMerchantId.length > 0, 'Expected Alice merchant id');

        const aliceMe = await apiJson(baseUrl, '/api/auth/me', {
          headers: { Cookie: aliceCookie },
        });
        assert.equal(aliceMe.status, 200);
        assert.equal(aliceMe.data?.authenticated, true);
        assert.equal(aliceMe.data?.onboardingCompleted, true);
        assert.equal(aliceMe.data?.user?.email, 'alice@example.com');
        assert.equal(aliceMe.data?.merchant?.id, aliceMerchantId);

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

        // Failure mode: copilot/generate before adding products returns 400 no_products
        const aliceCopilotEmpty = await apiJson(baseUrl, '/api/copilot/generate', {
          method: 'POST',
          headers: { Cookie: aliceCookie },
          body: { date: '2026-11-17', lang: 'en' },
        });
        assert.equal(aliceCopilotEmpty.status, 400);
        assert.equal(aliceCopilotEmpty.data?.error, 'no_products');

        // 5. Add 1 product for User A -> copilot generate FR and strictly EN
        const addProduct = await apiJson(baseUrl, '/api/products', {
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
            sensitivity: 'Cold',
          },
        });
        assert.equal(addProduct.status, 201);
        const aliceProductId = Number(addProduct.data?.id);
        assert.ok(Number.isInteger(aliceProductId) && aliceProductId > 0);
        assert.equal(addProduct.data?.name, 'Maple Brioche');

        const copilotFr = await apiJson(baseUrl, '/api/copilot/generate', {
          method: 'POST',
          headers: { Cookie: aliceCookie },
          body: { date: '2026-11-17', lang: 'fr' },
        });
        assert.equal(copilotFr.status, 200);
        assert.equal(copilotFr.data?.success, true);
        assert.equal(copilotFr.data?.brief?.language, 'fr');
        assert.equal(copilotFr.data?.sos?.language, 'fr');
        const frCombined = [
          copilotFr.data?.brief?.headline,
          copilotFr.data?.brief?.text,
          copilotFr.data?.brief?.actions?.stock,
          copilotFr.data?.brief?.actions?.hours,
          copilotFr.data?.brief?.actions?.promotion,
        ].join(' ');
        assert.ok(frCombined.includes('Maple Brioche'), 'Expected FR brief to reference Maple Brioche');
        assert.ok(frCombined.includes('Alice Maple Stand'), 'Expected FR brief to reference Alice Maple Stand');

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
          copilotEn.data?.brief?.headline,
          copilotEn.data?.brief?.text,
          copilotEn.data?.brief?.actions?.stock,
          copilotEn.data?.brief?.actions?.hours,
          copilotEn.data?.brief?.actions?.promotion,
          copilotEn.data?.brief?.context_summary?.temperature,
          copilotEn.data?.brief?.context_summary?.critical_stock,
        ].join(' ');
        assert.ok(enBriefText.includes('Maple Brioche'), 'Expected EN brief to reference Maple Brioche');
        assert.ok(enBriefText.includes('Alice Maple Stand'), 'Expected EN brief to reference Alice Maple Stand');
        assertNoFrenchBoilerplate(enBriefText, 'EN brief');
        if (copilotEn.data?.sos?.caption) {
          assertNoFrenchBoilerplate(String(copilotEn.data.sos.caption), 'EN SOS caption');
        }

        // 6. Logout User A -> Alice's old cookie returns 401 on GET /api/auth/me
        const aliceLogout = await apiJson(baseUrl, '/api/auth/logout', {
          method: 'POST',
          headers: { Cookie: aliceCookie },
        });
        assert.equal(aliceLogout.status, 200);
        assert.equal(aliceLogout.data?.success, true);

        const aliceMeAfterLogout = await apiJson(baseUrl, '/api/auth/me', {
          headers: { Cookie: aliceCookie },
        });
        assert.equal(aliceMeAfterLogout.status, 401);
        assert.equal(aliceMeAfterLogout.data?.authenticated, false);

        // Register User B (bob@example.com) -> complete onboarding with 0 products
        const bobReg = await apiJson(baseUrl, '/api/auth/register', {
          method: 'POST',
          body: {
            email: 'bob@example.com',
            password: 'BobPassword123!',
            owner_name: 'Bob Builder',
          },
        });
        assert.equal(bobReg.status, 201);
        assert.equal(bobReg.data?.user?.email, 'bob@example.com');
        const bobCookie = extractSessionCookie(bobReg.rawResponse);

        const bobSetup = await apiJson(baseUrl, '/api/onboarding/setup', {
          method: 'POST',
          headers: { Cookie: bobCookie },
          body: {
            name: 'Bob Coffee Cart',
            owner_name: 'Bob Builder',
            location: 'Copley Square',
            category: 'Coffee',
            products: [],
          },
        });
        assert.equal(bobSetup.status, 201);
        const bobMerchantId = String(bobSetup.data?.merchant?.id || '');
        assert.ok(bobMerchantId.length > 0, 'Expected Bob merchant id');
        assert.notEqual(bobMerchantId, aliceMerchantId);

        const bobProducts = await apiJson(baseUrl, '/api/products', {
          headers: { Cookie: bobCookie },
        });
        assert.equal(bobProducts.status, 200);
        assert.deepEqual(bobProducts.data, []);

        const bobSales = await apiJson(baseUrl, '/api/sales', {
          headers: { Cookie: bobCookie },
        });
        assert.equal(bobSales.status, 200);
        assert.deepEqual(bobSales.data, { daily: [], history: [] });

        const bobContext = await apiJson(baseUrl, '/api/context?date=2026-11-17', {
          headers: { Cookie: bobCookie },
        });
        assert.equal(bobContext.status, 200);
        assert.equal(bobContext.data?.merchant?.id, bobMerchantId);
        assert.equal(bobContext.data?.merchant?.name, 'Bob Coffee Cart');
        const bobContextJson = JSON.stringify(bobContext.data);
        assert.equal(bobContextJson.includes('Alice Maple Stand'), false, 'Bob context must not leak Alice merchant');
        assert.equal(bobContextJson.includes(aliceMerchantId), false, 'Bob context must not leak Alice merchant id');

        // Failure mode: Bob cannot PATCH or DELETE Alice's product -> 404
        const bobPatchAlice = await apiJson(baseUrl, `/api/products/${aliceProductId}`, {
          method: 'PATCH',
          headers: { Cookie: bobCookie },
          body: { stock: 99 },
        });
        assert.equal(bobPatchAlice.status, 404);

        const bobDeleteAlice = await apiJson(baseUrl, `/api/products/${aliceProductId}`, {
          method: 'DELETE',
          headers: { Cookie: bobCookie },
        });
        assert.equal(bobDeleteAlice.status, 404);

        // 7. Login back as User A -> Alice recovers her 1 product and isolated workspace
        const aliceRelogin = await apiJson(baseUrl, '/api/auth/login', {
          method: 'POST',
          body: {
            email: 'alice@example.com',
            password: alicePassword,
          },
        });
        assert.equal(aliceRelogin.status, 200);
        assert.equal(aliceRelogin.data?.success, true);
        assert.equal(aliceRelogin.data?.user?.email, 'alice@example.com');
        assert.equal(aliceRelogin.data?.onboardingCompleted, true);
        const aliceNewCookie = extractSessionCookie(aliceRelogin.rawResponse);

        const aliceMeRecovered = await apiJson(baseUrl, '/api/auth/me', {
          headers: { Cookie: aliceNewCookie },
        });
        assert.equal(aliceMeRecovered.status, 200);
        assert.equal(aliceMeRecovered.data?.authenticated, true);
        assert.equal(aliceMeRecovered.data?.onboardingCompleted, true);
        assert.equal(aliceMeRecovered.data?.merchant?.id, aliceMerchantId);

        const aliceProductsRecovered = await apiJson(baseUrl, '/api/products', {
          headers: { Cookie: aliceNewCookie },
        });
        assert.equal(aliceProductsRecovered.status, 200);
        assert.equal(Array.isArray(aliceProductsRecovered.data), true);
        assert.equal(aliceProductsRecovered.data.length, 1);
        assert.equal(aliceProductsRecovered.data[0]?.id, aliceProductId);
        assert.equal(aliceProductsRecovered.data[0]?.name, 'Maple Brioche');
        assert.equal(aliceProductsRecovered.data[0]?.stock, 24);

        const aliceSalesRecovered = await apiJson(baseUrl, '/api/sales', {
          headers: { Cookie: aliceNewCookie },
        });
        assert.equal(aliceSalesRecovered.status, 200);
        assert.deepEqual(aliceSalesRecovered.data, { daily: [], history: [] });

        const aliceContextRecovered = await apiJson(baseUrl, '/api/context?date=2026-11-17', {
          headers: { Cookie: aliceNewCookie },
        });
        assert.equal(aliceContextRecovered.status, 200);
        assert.equal(aliceContextRecovered.data?.merchant?.id, aliceMerchantId);
        const aliceContextJson = JSON.stringify(aliceContextRecovered.data);
        assert.equal(aliceContextJson.includes('Bob Coffee Cart'), false, 'Alice context must not leak Bob merchant');
        assert.equal(aliceContextJson.includes(bobMerchantId), false, 'Alice context must not leak Bob merchant id');
      });
    } finally {
      db.close();
    }
  });
});
