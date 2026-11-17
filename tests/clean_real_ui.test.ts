import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

test('clean_real_ui: index.html has no mock hypothesis selector or hardcoded demo scenarios', () => {
  const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');

  // Verify complete removal of hypothesis selector and demo mock objects
  assert.ok(!html.includes('id="scenarioSelector"'), 'index.html must not contain scenarioSelector');
  assert.ok(!html.includes('applyScenario('), 'index.html must not contain applyScenario function call');
  assert.ok(!html.includes('Tester une hypothèse'), 'index.html must not contain hypothesis testing label');
  assert.ok(!html.includes('const scenarios ='), 'index.html must not contain hardcoded scenarios dictionary');

  // Must contain mount points for dynamic UI rendering
  assert.ok(
    html.includes('id="app-root"') || (html.includes('id="onboarding-root"') && html.includes('id="dashboard-root"')),
    'index.html must contain dynamic container roots'
  );
});

test('clean_real_ui: appState fetches real API data and determines onboarding status', async () => {
  const { AppState } = await import('../src/ui/appState.ts');
  const state = new AppState();

  assert.strictEqual(typeof state.checkOnboardingStatus, 'function');
  assert.strictEqual(typeof state.loadInitialData, 'function');
});

test('clean_real_ui: renderRealUI directs user to onboarding if incomplete, or real dashboard if completed', async () => {
  const { getActiveViewHtml } = await import('../src/ui/renderRealUI.ts');

  // 1. When onboarding is not completed
  const uncompletedState = {
    onboardingCompleted: false,
    merchant: null,
    products: [],
    weather: [],
    events: []
  };
  const onboardingHtml = getActiveViewHtml(uncompletedState);
  assert.ok(onboardingHtml.includes('id="onboarding-form"'), 'Must render onboarding form when not completed');

  // 2. When onboarding is completed
  const completedState = {
    onboardingCompleted: true,
    merchant: {
      name: 'Chalet de Test Boston',
      location: 'Boston Common',
      activity_type: 'Crêpes & Boissons',
      instagram_handle: '@chalet_test',
      onboarding_completed: 1
    },
    products: [
      { id: 1, name: 'Café Glacé', price: 4.5, cost: 1.0, stock: 20, threshold: 5, perishable: 0, expiry_date: null, sensitivity: 'Chaud' }
    ],
    weather: [{ hour: 12, temp_c: 2, condition: 'Nuageux', icon: 'cloud' }],
    events: [{ name: 'Boston Winter Market', time: '14:00', impact: 'Forte affluence' }]
  };
  const dashboardHtml = getActiveViewHtml(completedState);
  assert.ok(!dashboardHtml.includes('id="onboarding-form"'), 'Must not render onboarding form when completed');
  assert.ok(dashboardHtml.includes('Chalet de Test Boston'), 'Must display merchant name dynamically');
  assert.ok(dashboardHtml.includes('Café Glacé'), 'Must display real product name from state');
});
