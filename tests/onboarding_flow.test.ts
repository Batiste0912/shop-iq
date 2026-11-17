import test from 'node:test';
import assert from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import { initSchema } from '../src/db/connection.ts';
import { createServer } from '../src/api/server.ts';
import { upsertMerchant, getProducts } from '../src/db/repositories.ts';

test('onboarding_flow: GET /api/onboarding/status returns status of merchant', async () => {
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  upsertMerchant(db, {
    id: 'default',
    name: 'Initial Unconfigured Stand',
    location: 'Boston Common',
    activity_type: 'Gaufres & Boissons',
    instagram_handle: '@init',
    notification_sms: 0,
    notification_email: 0,
    onboarding_completed: 0
  });

  const server = createServer(db);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as { port: number }).port;

  try {
    const res = await fetch(`http://localhost:${port}/api/onboarding/status`);
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.completed, false);
    assert.strictEqual(data.merchant.name, 'Initial Unconfigured Stand');
    assert.strictEqual(data.merchant.onboarding_completed, 0);
  } finally {
    server.close();
  }
});

test('onboarding_flow: POST /api/onboarding/setup validates required fields and sets up merchant & products', async () => {
  const db = new DatabaseSync(':memory:');
  initSchema(db);

  const server = createServer(db);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as { port: number }).port;

  try {
    // 1. Validation failure: missing products
    const invalidRes = await fetch(`http://localhost:${port}/api/onboarding/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Chalet Boston Common',
        location: 'Boston Common',
        category: 'Food stand',
        products: []
      })
    });
    assert.strictEqual(invalidRes.status, 400);

    // 2. Successful setup
    const validRes = await fetch(`http://localhost:${port}/api/onboarding/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Chalet Gourmand de Boston',
        location: 'Boston Common - Tremont St',
        category: 'Crêpes & Boissons Chaudes',
        instagram: '@chaletgourmand_boston',
        products: [
          {
            name: 'Chocolat Chaud Grand Cru Valrhona',
            category: 'Boissons Chaudes',
            price: 6.50,
            cost: 1.80,
            stock: 80,
            threshold: 15,
            perishable: 1,
            expiry_date: '2026-11-20',
            sensitivity: 'Froid'
          },
          {
            name: 'Gaufre de Liège Sucre Perlé',
            category: 'Snacks Sucrés',
            price: 5.00,
            cost: 1.10,
            stock: 50,
            threshold: 10,
            perishable: 1,
            expiry_date: '2026-11-19',
            sensitivity: 'Neutre'
          },
          {
            name: 'Bonnet Laine LocalPilot',
            category: 'Merchandise',
            price: 22.00,
            cost: 7.00,
            stock: 25,
            threshold: 5,
            perishable: 0,
            expiry_date: null,
            sensitivity: 'Neutre'
          }
        ]
      })
    });

    assert.strictEqual(validRes.status, 201);
    const setupData = await validRes.json();
    assert.strictEqual(setupData.success, true);
    assert.strictEqual(setupData.productsCount, 3);

    // 3. Verify status is now completed
    const statusRes = await fetch(`http://localhost:${port}/api/onboarding/status`);
    const statusData = await statusRes.json();
    assert.strictEqual(statusData.completed, true);
    assert.strictEqual(statusData.merchant.name, 'Chalet Gourmand de Boston');
    assert.strictEqual(statusData.merchant.location, 'Boston Common - Tremont St');
    assert.strictEqual(statusData.merchant.onboarding_completed, 1);

    // 4. Verify products in DB via getProducts
    const products = getProducts(db);
    assert.strictEqual(products.length, 3);
    const perishableProd = products.find(p => p.perishable === 1);
    assert.ok(perishableProd, 'Should have perishable product with DLUO');
    assert.ok(perishableProd?.expiry_date, 'Perishable product should have expiry_date');
  } finally {
    server.close();
  }
});

test('onboarding_flow: onboardingView UI module generates structured onboarding wizard HTML', async () => {
  const { renderOnboardingViewHtml } = await import('../src/ui/onboardingView.ts');
  const html = renderOnboardingViewHtml();
  assert.ok(html.includes('id="onboarding-form"'), 'Must contain onboarding-form');
  assert.ok(html.includes('id="merchant-name"'), 'Must contain merchant-name input');
  assert.ok(html.includes('id="merchant-location"'), 'Must contain Boston location selector/input');
  assert.ok(html.includes('id="merchant-category"'), 'Must contain activity category input');
  assert.ok(html.includes('id="merchant-instagram"'), 'Must contain Instagram handle input');
  assert.ok(html.includes('id="products-table-body"'), 'Must contain products table/list container');
  assert.ok(html.includes('id="add-product-btn"'), 'Must contain add product button');
  assert.ok(html.includes('id="finish-onboarding-btn"'), 'Must contain finish onboarding submit button');
});
