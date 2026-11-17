import test from 'node:test';
import assert from 'node:assert';
import { DatabaseSync } from 'node:sqlite';

test('db_context_seed: merchants table supports onboarding_completed column', async () => {
  const { getDatabase, initSchema } = await import('../src/db/connection.ts');
  const db = getDatabase(':memory:');
  initSchema(db);

  // Check columns of merchants
  const columns = db.prepare(`PRAGMA table_info(merchants)`).all() as any[];
  const onboardingCol = columns.find(c => c.name === 'onboarding_completed');
  assert.ok(onboardingCol, 'Column onboarding_completed must exist in merchants table');
  assert.strictEqual(onboardingCol.dflt_value, '0', 'Default value should be 0');
});

test('db_context_seed: autonomousBostonData provides multi-day Boston weather and events', async () => {
  const { generateBostonWinterWeather, getBostonEventsCalendar } = await import('../src/db/autonomousBostonData.ts');

  const weather = generateBostonWinterWeather();
  assert.ok(Array.isArray(weather), 'Weather must be an array');
  assert.ok(weather.length >= 24 * 7, 'Should have at least 7 days of hourly weather');
  assert.ok(weather.some(w => w.condition === 'snow'), 'Should contain snow conditions');
  assert.ok(weather.some(w => w.temperature_c <= 0), 'Should contain sub-zero Boston winter temperatures');

  const events = getBostonEventsCalendar();
  assert.ok(Array.isArray(events), 'Events must be an array');
  assert.ok(events.length >= 5, 'Should have multiple scheduled Boston events');
  assert.ok(events.some(e => e.title.includes('Celtics')), 'Must include Celtics games at TD Garden');
});

test('db_context_seed: seed populates autonomous context and sets up clean onboarding flow', async () => {
  const { getDatabase, initSchema } = await import('../src/db/connection.ts');
  const { seedAutonomousContext } = await import('../src/db/autonomousBostonData.ts');
  const { getMerchant, getBostonWeather, getBostonEvents, setOnboardingStatus } = await import('../src/db/repositories.ts');

  const db = getDatabase(':memory:');
  initSchema(db);
  seedAutonomousContext(db);

  // Weather and events should be populated autonomously
  const weather = getBostonWeather(db);
  const events = getBostonEvents(db);
  assert.ok(weather.length > 50, 'Autonomous weather should be seeded');
  assert.ok(events.length >= 5, 'Autonomous events should be seeded');

  // Initial state should have no completed merchant onboarding
  let merchant = getMerchant(db);
  assert.ok(!merchant || merchant.onboarding_completed === 0, 'Initial merchant onboarding should be incomplete');

  // Test updating onboarding status
  if (merchant) {
    setOnboardingStatus(db, merchant.id, 1);
    const updated = getMerchant(db);
    assert.strictEqual(updated?.onboarding_completed, 1);
  }
});
