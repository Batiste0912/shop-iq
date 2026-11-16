import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

test('db_schema_seed: .env.example exists and contains required environment variables', () => {
  const envExamplePath = path.resolve(process.cwd(), '.env.example');
  assert.ok(fs.existsSync(envExamplePath), '.env.example must exist at root');
  const content = fs.readFileSync(envExamplePath, 'utf8');
  assert.ok(content.includes('PORT='), '.env.example must declare PORT');
  assert.ok(content.includes('GEMINI_API_KEY='), '.env.example must declare GEMINI_API_KEY');
  assert.ok(content.includes('DATABASE_URL='), '.env.example must declare DATABASE_URL');
});

test('db_schema_seed: env module correctly parses and validates config', async () => {
  const envModule = await import('../src/config/env.js').catch(() => import('../src/config/env.ts'));
  const config = envModule.getConfig();
  assert.ok(typeof config.port === 'number', 'port must be a number');
  assert.ok(typeof config.databaseUrl === 'string', 'databaseUrl must be a string');
  assert.ok('geminiApiKey' in config, 'config must expose geminiApiKey property');
});

test('db_schema_seed: database schema initializes and seed populates realistic Boston fake data', async () => {
  const connModule = await import('../src/db/connection.js').catch(() => import('../src/db/connection.ts'));
  const seedModule = await import('../src/db/seed.js').catch(() => import('../src/db/seed.ts'));
  const repoModule = await import('../src/db/repositories.js').catch(() => import('../src/db/repositories.ts'));

  const db = connModule.getDatabase(':memory:');
  connModule.initSchema(db);

  // Seed database
  seedModule.seedDatabase(db);

  // Check Merchant
  const merchant = repoModule.getMerchant(db);
  assert.ok(merchant, 'Merchant profile should exist in DB');
  assert.strictEqual(merchant.location, 'Boston Common Holiday Market (Chalet #14)');

  // Check Products (including perishable tracking & DLUO)
  const products = repoModule.getProducts(db);
  assert.ok(products.length >= 6, 'Should have at least 6 products seeded');

  const hotCocoa = products.find(p => p.name.includes('Chocolat'));
  assert.ok(hotCocoa, 'Hot cocoa product must exist');
  assert.strictEqual(hotCocoa.perishable, 1, 'Hot cocoa should be perishable');
  assert.ok(hotCocoa.expiry_date, 'Perishable product must have expiry_date');

  // Check Weather simulation
  const weather = repoModule.getBostonWeather(db);
  assert.ok(weather.length > 0, 'Weather data must be seeded');
  assert.ok(weather[0].temperature_c <= 5, 'Boston winter weather should reflect cold temperatures');

  // Check Events (Celtics at TD Garden)
  const events = repoModule.getBostonEvents(db);
  assert.ok(events.length > 0, 'Boston events must be seeded');
  const celticsGame = events.find(e => e.title.includes('Celtics'));
  assert.ok(celticsGame, 'Celtics game event must be present in Boston calendar');

  // Check Sales History
  const salesHistory = repoModule.getSalesHistory(db);
  assert.ok(salesHistory.length >= 10, 'Historical sales data should have multiple records');
});
