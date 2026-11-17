import test from 'node:test';
import assert from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import { initSchema } from '../src/db/connection.ts';
import { upsertMerchant, addProduct } from '../src/db/repositories.ts';
import { seedAutonomousContext } from '../src/db/autonomousBostonData.ts';
import { MCPServer } from '../src/mcp/server.ts';
import { ForecastEngine } from '../src/ai/forecastEngine.ts';
import { BriefGenerator } from '../src/ai/briefGenerator.ts';
import { SosMarketingGenerator } from '../src/ai/sosMarketing.ts';

function setupRealMerchantDatabase(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  seedAutonomousContext(db);

  upsertMerchant(db, {
    id: 'default',
    name: 'Boulangerie Artisanale Beacon Hill',
    location: 'Beacon Hill - Charles St',
    activity_type: 'Boulangerie & Pâtisserie',
    instagram_handle: '@beaconhill_boulangerie',
    notification_sms: 0,
    notification_email: 0,
    onboarding_completed: 1
  });

  addProduct(db, {
    name: 'Brioche Dorée à la Fleur d\'Oranger',
    category: 'Viennoiserie',
    price: 4.80,
    cost: 1.20,
    stock: 45,
    threshold: 15,
    perishable: 1,
    expiry_date: '2026-11-19',
    sensitivity: 'Froid'
  });

  addProduct(db, {
    name: 'Café Espresso Grand Cru',
    category: 'Boissons Chaudes',
    price: 3.50,
    cost: 0.70,
    stock: 100,
    threshold: 20,
    perishable: 0,
    expiry_date: null,
    sensitivity: 'Froid'
  });

  return db;
}

test('dynamic_copilot_engine: ForecastEngine computes projection and 10h-20h curve based on real products and SQLite context', async () => {
  const db = setupRealMerchantDatabase();
  const mcp = new MCPServer(db);
  const engine = new ForecastEngine(mcp);

  const forecast = await engine.generateDailyForecast('2026-11-16');

  assert.ok(forecast.projected_revenue > 0, 'Projected revenue must be positive');
  assert.ok(Array.isArray(forecast.hourly_curve), 'Must provide hourly_curve');
  assert.strictEqual(forecast.hourly_curve.length, 6, 'Must contain 6 hourly checkpoints (10h to 20h)');
  assert.strictEqual(forecast.hourly_curve[0].hour, 10);
  assert.strictEqual(forecast.hourly_curve[5].hour, 20);
  assert.ok(forecast.hourly_curve.every(h => h.projected_revenue > 0), 'Every hour must have projected revenue');
});

test('dynamic_copilot_engine: BriefGenerator targets real merchant identity and perishable DLUO', async () => {
  const db = setupRealMerchantDatabase();
  const mcp = new MCPServer(db);
  const generator = new BriefGenerator(mcp);

  const brief = await generator.generateMorningBrief();

  // Must reference real merchant or real location
  const fullText = `${brief.headline} ${brief.text} ${brief.actions.stock} ${brief.context_summary.critical_stock}`;
  assert.ok(
    fullText.includes('Beacon Hill') || fullText.includes('Boulangerie Artisanale'),
    'Brief must reference real merchant name or location'
  );

  // Must target the real perishable product with DLUO
  assert.ok(
    fullText.includes('Brioche Dorée'),
    'Brief must target the merchant\'s real critical perishable product'
  );

  // Must NOT mention the old hardcoded demo mockups
  assert.ok(!fullText.includes('Thomas'), 'Must not hardcode demo merchant Thomas');
  assert.ok(!fullText.includes('Chalet #14'), 'Must not hardcode demo Chalet #14');
});

test('dynamic_copilot_engine: SosMarketingGenerator creates tailored copy-ready post with merchant handle and product', async () => {
  const db = setupRealMerchantDatabase();
  const mcp = new MCPServer(db);
  const generator = new SosMarketingGenerator(mcp);

  const post = await generator.generatePost('warm');

  assert.strictEqual(post.account, '@beaconhill_boulangerie');
  assert.ok(post.location.includes('Beacon Hill'), 'Post location must reflect merchant location');
  assert.ok(
    post.caption.includes('Brioche Dorée') || post.caption.includes('Boulangerie Artisanale'),
    'Post must feature the real product or store'
  );
  assert.ok(!post.caption.includes('Thomas'), 'Post must not refer to Thomas');
  assert.ok(!post.caption.includes('Chalet #14'), 'Post must not refer to Chalet #14');
});
