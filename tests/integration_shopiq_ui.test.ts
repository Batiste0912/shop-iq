import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type http from 'node:http';

const WORKTREE_ROOT = path.resolve(import.meta.dirname, '..');
const PUBLIC_DIR = path.join(WORKTREE_ROOT, 'public');

async function withServer(fn: (baseUrl: string, port: number) => Promise<void>): Promise<void> {
  const { createServer } = await import('../src/api/server.ts');
  const server: http.Server = createServer(':memory:');
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    await fn(baseUrl, address.port);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function isValidJsContentType(contentType: string): boolean {
  const ct = contentType.toLowerCase();
  return ct.includes('application/javascript') || ct.includes('text/javascript');
}

// ============================================================================
// 1. HTTP GET serving (200 OK + Content-Type + non-empty body + expected DOM)
// ============================================================================

test('integration_shopiq_ui: GET / serves ShopIQ landing HTML with links and #app-root', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    assert.ok(ct.includes('text/html'), `Expected text/html, got "${ct}"`);

    const html = await res.text();
    assert.ok(html.trim().length > 0, 'Response body must be non-empty');
    assert.ok(html.includes('ShopIQ'), 'Landing HTML must contain ShopIQ brand content');
    assert.ok(html.includes('/auth.html'), 'Landing HTML must link to /auth.html');
    assert.ok(html.includes('/app.html'), 'Landing HTML must link to /app.html');
    assert.match(html, /<main[^>]+id=["']app-root["']/i, 'Landing HTML must include <main id="app-root">');
  });
});

test('integration_shopiq_ui: GET /index.html serves identical landing HTML document', async () => {
  await withServer(async (baseUrl) => {
    const [rootRes, indexRes] = await Promise.all([
      fetch(`${baseUrl}/`),
      fetch(`${baseUrl}/index.html`),
    ]);
    assert.equal(indexRes.status, 200);
    const ct = (indexRes.headers.get('content-type') ?? '').toLowerCase();
    assert.ok(ct.includes('text/html'), `Expected text/html, got "${ct}"`);
    assert.equal(await indexRes.text(), await rootRes.text());
  });
});

test('integration_shopiq_ui: GET /auth.html serves onboarding setup form and asset links', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/auth.html`);
    assert.equal(res.status, 200);
    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    assert.ok(ct.includes('text/html'), `Expected text/html, got "${ct}"`);

    const html = await res.text();
    assert.ok(html.trim().length > 0, 'auth.html must be non-empty');
    assert.ok(html.includes('/styles/auth.css'), 'auth.html must link /styles/auth.css');
    assert.ok(html.includes('/js/auth.js'), 'auth.html must link /js/auth.js');
    assert.match(html, /<form[^>]+id=["']onboarding-form["']/i, 'auth.html must contain #onboarding-form');
  });
});

test('integration_shopiq_ui: GET /app.html serves Doctorz x Apple shell with all 6 view containers', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/app.html`);
    assert.equal(res.status, 200);
    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    assert.ok(ct.includes('text/html'), `Expected text/html, got "${ct}"`);

    const html = await res.text();
    assert.ok(html.trim().length > 0, 'app.html must be non-empty');
    assert.ok(html.includes('app-shell') && html.includes('app-sidebar') && html.includes('app-topbar'));
    assert.ok(html.includes('/styles/tokens.css'), 'app.html must link /styles/tokens.css');
    assert.ok(html.includes('/styles/app.css'), 'app.html must link /styles/app.css');
    assert.ok(html.includes('/js/appShell.js'), 'app.html must load /js/appShell.js');

    const expectedViewIds = [
      'view-dashboard',
      'view-products',
      'view-sales',
      'view-sos',
      'view-chat',
      'view-settings',
    ];
    for (const viewId of expectedViewIds) {
      assert.match(
        html,
        new RegExp(`id=["']${viewId}["']`),
        `app.html must contain container #${viewId}`
      );
    }
  });
});

const CSS_ASSETS = [
  '/styles/tokens.css',
  '/styles/landing.css',
  '/styles/auth.css',
  '/styles/app.css',
];

for (const cssPath of CSS_ASSETS) {
  test(`integration_shopiq_ui: GET ${cssPath} serves 200 text/css non-empty body`, async () => {
    await withServer(async (baseUrl) => {
      const res = await fetch(`${baseUrl}${cssPath}`);
      assert.equal(res.status, 200);
      const ct = (res.headers.get('content-type') ?? '').toLowerCase();
      assert.ok(ct.includes('text/css'), `Expected text/css for ${cssPath}, got "${ct}"`);
      const body = await res.text();
      assert.ok(body.trim().length > 0, `${cssPath} must not be empty`);
    });
  });
}

test('integration_shopiq_ui: GET /fonts/sailors-slant.ttf serves 200 font/ttf with valid TTF header', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/fonts/sailors-slant.ttf`);
    assert.equal(res.status, 200);
    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    assert.ok(ct.includes('font/ttf'), `Expected font/ttf, got "${ct}"`);

    const buf = Buffer.from(await res.arrayBuffer());
    assert.ok(buf.length > 0, 'Font file must not be empty');
    const sfntTag = buf.subarray(0, 4);
    const isTtf = sfntTag.equals(Buffer.from([0x00, 0x01, 0x00, 0x00])) || sfntTag.toString('ascii') === 'true';
    assert.ok(isTtf, `Expected valid TTF magic bytes, got ${sfntTag.toString('hex')}`);
  });
});

const JS_ASSETS = [
  '/js/api.js',
  '/js/landing.js',
  '/js/auth.js',
  '/js/appShell.js',
  '/js/views/dashboardView.js',
  '/js/views/catalogView.js',
  '/js/views/salesView.js',
  '/js/views/socialView.js',
  '/js/views/copilotView.js',
  '/js/views/settingsView.js',
];

for (const jsPath of JS_ASSETS) {
  test(`integration_shopiq_ui: GET ${jsPath} serves 200 JS MIME type and non-empty body`, async () => {
    await withServer(async (baseUrl) => {
      const res = await fetch(`${baseUrl}${jsPath}`);
      assert.equal(res.status, 200);
      const ct = res.headers.get('content-type') ?? '';
      assert.ok(isValidJsContentType(ct), `Expected JS MIME type for ${jsPath}, got "${ct}"`);
      const body = await res.text();
      assert.ok(body.trim().length > 0, `${jsPath} must not be empty`);
    });
  });
}

// ============================================================================
// 2. Import & contract wiring check across modules
// ============================================================================

test('integration_shopiq_ui: all relative ES imports in public/js modules resolve on disk and export named bindings', async () => {
  const entryModules = [
    path.join(PUBLIC_DIR, 'js', 'appShell.js'),
    path.join(PUBLIC_DIR, 'js', 'auth.js'),
    path.join(PUBLIC_DIR, 'js', 'landing.js'),
    ...fs.readdirSync(path.join(PUBLIC_DIR, 'js', 'views'))
      .filter((f) => f.endsWith('.js'))
      .map((f) => path.join(PUBLIC_DIR, 'js', 'views', f)),
  ];

  const importRegex = /import\s*\{([^}]+)\}\s*from\s*['"](\.[^'"]+)['"]\s*;/g;

  for (const modPath of entryModules) {
    assert.equal(fs.existsSync(modPath), true, `Module must exist: ${modPath}`);
    const source = fs.readFileSync(modPath, 'utf8');

    let match: RegExpExecArray | null;
    importRegex.lastIndex = 0;
    while ((match = importRegex.exec(source)) !== null) {
      const rawSpecifiers = match[1];
      const relSpecifier = match[2];
      const resolvedTarget = path.resolve(path.dirname(modPath), relSpecifier);

      assert.equal(
        fs.existsSync(resolvedTarget),
        true,
        `Relative import "${relSpecifier}" from ${path.relative(PUBLIC_DIR, modPath)} must resolve to an existing file`
      );

      const targetExports = await import(pathToFileURL(resolvedTarget).href);
      const specifiers = rawSpecifiers
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => s.split(/\s+as\s+/i)[0].trim());

      for (const symbol of specifiers) {
        assert.ok(
          symbol in targetExports,
          `Export "${symbol}" imported by ${path.relative(PUBLIC_DIR, modPath)} must exist in ${relSpecifier}`
        );
      }
    }
  }
});

test('integration_shopiq_ui: view modules, shells, and api.js export all expected contract functions', async () => {
  const [
    apiMod,
    landingMod,
    authMod,
    appShellMod,
    dashboardMod,
    catalogMod,
    salesMod,
    socialMod,
    copilotMod,
    settingsMod,
  ] = await Promise.all([
    import(pathToFileURL(path.join(PUBLIC_DIR, 'js', 'api.js')).href),
    import(pathToFileURL(path.join(PUBLIC_DIR, 'js', 'landing.js')).href),
    import(pathToFileURL(path.join(PUBLIC_DIR, 'js', 'auth.js')).href),
    import(pathToFileURL(path.join(PUBLIC_DIR, 'js', 'appShell.js')).href),
    import(pathToFileURL(path.join(PUBLIC_DIR, 'js', 'views', 'dashboardView.js')).href),
    import(pathToFileURL(path.join(PUBLIC_DIR, 'js', 'views', 'catalogView.js')).href),
    import(pathToFileURL(path.join(PUBLIC_DIR, 'js', 'views', 'salesView.js')).href),
    import(pathToFileURL(path.join(PUBLIC_DIR, 'js', 'views', 'socialView.js')).href),
    import(pathToFileURL(path.join(PUBLIC_DIR, 'js', 'views', 'copilotView.js')).href),
    import(pathToFileURL(path.join(PUBLIC_DIR, 'js', 'views', 'settingsView.js')).href),
  ]);

  assert.equal(typeof dashboardMod.mountDashboardView, 'function');
  assert.equal(typeof catalogMod.mountCatalogView, 'function');
  assert.equal(typeof salesMod.mountSalesView, 'function');
  assert.equal(typeof socialMod.mountSocialView, 'function');
  assert.equal(typeof copilotMod.mountCopilotView, 'function');
  assert.equal(typeof settingsMod.mountSettingsView, 'function');

  assert.equal(typeof appShellMod.initAppShell, 'function');
  assert.equal(typeof authMod.initAuthPage, 'function');
  assert.equal(typeof landingMod.initLandingPage, 'function');

  const expectedApiFunctions = [
    'ApiError',
    'createApiClient',
    'getOnboardingStatus',
    'submitOnboardingSetup',
    'updateMerchant',
    'getContext',
    'getProducts',
    'createProduct',
    'deleteProduct',
    'getSales',
    'createDailySale',
    'importSalesBatch',
    'generateCopilot',
    'generateSocialPost',
    'getChatStatus',
    'saveChatConfig',
    'sendChatMessage',
  ];
  for (const fnName of expectedApiFunctions) {
    assert.equal(typeof apiMod[fnName], 'function', `api.js must export ${fnName}`);
  }
});

// ============================================================================
// 3. Live public/js/api.js client wired against running HTTP server + SQLite
// ============================================================================

test('integration_shopiq_ui: live public/js/api.js client executes end-to-end API flow with SQLite persistence', async () => {
  const { createApiClient } = await import(pathToFileURL(path.join(PUBLIC_DIR, 'js', 'api.js')).href);

  await withServer(async (baseUrl) => {
    const client = createApiClient(baseUrl);

    // 1. Onboarding status before setup
    const initialStatus = await client.getOnboardingStatus();
    assert.equal(initialStatus.completed, false);
    assert.equal(initialStatus.merchant, null);

    // 2. Onboarding setup persists merchant and initial products
    const setupRes = await client.submitOnboardingSetup({
      name: 'Le Chalet Gourmand',
      location: 'Boston Common - Tremont St',
      category: 'Crêpes, Gaufres & Boissons Chaudes',
      instagram: '@chaletgourmand_boston',
      products: [
        {
          name: 'Chocolat Chaud Grand Cru',
          category: 'Boissons Chaudes',
          price: 5.5,
          cost: 1.45,
          stock: 18,
          threshold: 10,
          perishable: true,
          expiry_date: '2026-11-19',
          sensitivity: 'Froid',
        },
        {
          name: 'Gaufres Maison Liège',
          category: 'Pâtisserie',
          price: 6.0,
          cost: 1.6,
          stock: 14,
          threshold: 12,
          perishable: true,
          expiry_date: '2026-11-18',
          sensitivity: 'Neutre',
        },
      ],
    });
    assert.equal(setupRes.success, true);
    assert.equal(setupRes.productsCount, 2);
    assert.equal(setupRes.merchant.name, 'Le Chalet Gourmand');

    const completedStatus = await client.getOnboardingStatus();
    assert.equal(completedStatus.completed, true);
    assert.equal(completedStatus.merchant.name, 'Le Chalet Gourmand');

    // 3. Context endpoint returns Boston weather, events, and merchant
    const context = await client.getContext('2026-11-17');
    assert.ok(Array.isArray(context.weather) && context.weather.length > 0, 'Context must include weather');
    assert.ok(Array.isArray(context.events), 'Context must include events array');
    assert.equal(context.merchant.name, 'Le Chalet Gourmand');

    // 4. Products CRUD persistence
    const seededProducts = await client.getProducts();
    assert.equal(seededProducts.length, 2);

    const createdProduct = await client.createProduct({
      name: 'Cidre Chaud Épicé',
      category: 'Boissons Chaudes',
      price: 4.75,
      cost: 1.1,
      stock: 30,
      threshold: 10,
      perishable: 1,
      expiry_date: '2026-11-22',
      sensitivity: 'Froid',
    });
    assert.equal(createdProduct.name, 'Cidre Chaud Épicé');
    assert.ok(createdProduct.id, 'Created product must have an id');

    const productsAfterCreate = await client.getProducts();
    assert.equal(productsAfterCreate.length, 3);

    // 5. Daily sales persistence
    const createdSale = await client.createDailySale({
      date: '2026-11-17',
      total_revenue: 1480.5,
      transaction_count: 192,
      star_product: 'Chocolat Chaud Grand Cru',
      context_notes: 'Match Celtics 19h30',
    });
    assert.equal(Number(createdSale.total_revenue), 1480.5);

    const salesData = await client.getSales();
    assert.ok(Array.isArray(salesData.daily));
    assert.ok(salesData.daily.some((s: any) => s.date === '2026-11-17' && Number(s.total_revenue) === 1480.5));

    // 6. Copilot forecast & brief generation
    const copilot = await client.generateCopilot('2026-11-17');
    assert.equal(copilot.success, true);
    assert.ok(copilot.forecast, 'Copilot response must include forecast');
    assert.ok(copilot.brief, 'Copilot response must include brief');
    assert.ok(copilot.sos, 'Copilot response must include sos');

    // 7. Social post generation
    const sosRes = await client.generateSocialPost('urgent', '2026-11-17');
    assert.equal(sosRes.success, true);
    assert.ok(sosRes.sos, 'Social post response must include sos payload');

    // 8. Chat status
    const chatStatus = await client.getChatStatus();
    assert.equal(typeof chatStatus.hasServerApiKey, 'boolean');
    assert.equal(typeof chatStatus.mcpToolsCount, 'number');

    // 9. Merchant profile update persistence
    const merchantUpdate = await client.updateMerchant({
      name: 'Le Chalet Gourmand Boston',
      location: 'Faneuil Hall Marketplace',
      category: 'Crêpes, Gaufres & Boissons Chaudes',
      instagram: '@chaletgourmand_fh',
    });
    assert.equal(merchantUpdate.success, true);
    assert.equal(merchantUpdate.merchant.name, 'Le Chalet Gourmand Boston');

    const statusAfterUpdate = await client.getOnboardingStatus();
    assert.equal(statusAfterUpdate.merchant.name, 'Le Chalet Gourmand Boston');
    assert.equal(statusAfterUpdate.merchant.location, 'Faneuil Hall Marketplace');

    // Cleanup created product and verify deletion persists
    const delRes = await client.deleteProduct(createdProduct.id);
    assert.equal(delRes.success, true);
    const productsAfterDelete = await client.getProducts();
    assert.equal(productsAfterDelete.length, 2);
  });
});
