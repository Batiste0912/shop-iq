import test from 'node:test';
import assert from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import { initSchema } from '../src/db/connection.ts';
import { seedAutonomousContext } from '../src/db/autonomousBostonData.ts';
import { createServer } from '../src/api/server.ts';
import { MCPServer } from '../src/mcp/server.ts';
import { ForecastEngine } from '../src/ai/forecastEngine.ts';
import { BriefGenerator } from '../src/ai/briefGenerator.ts';
import { SosMarketingGenerator } from '../src/ai/sosMarketing.ts';
import { getActiveViewHtml } from '../src/ui/renderRealUI.ts';

test('final_production_gate: complete end-to-end user lifecycle on real production stack', async () => {
  // 1. FRESH START: Initialize database with autonomous Boston context
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  seedAutonomousContext(db);

  const server = createServer(db);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as { port: number }).port;

  try {
    // 2. INITIAL ONBOARDING STATUS: Verify user starts unconfigured
    const initialStatusRes = await fetch(`http://localhost:${port}/api/onboarding/status`);
    assert.strictEqual(initialStatusRes.status, 200);
    const initialStatus = await initialStatusRes.json();
    assert.strictEqual(initialStatus.completed, false, 'New user must start with uncompleted onboarding');

    // UI Verification for unconfigured user
    const onboardingViewHtml = getActiveViewHtml({
      onboardingCompleted: false,
      merchant: null,
      products: [],
      weather: [],
      events: [],
      dailySales: []
    });
    assert.ok(onboardingViewHtml.includes('id="onboarding-form"'), 'Must present onboarding wizard');

    // 3. ONBOARDING SUBMISSION: Merchant completes the questionnaire
    const setupRes = await fetch(`http://localhost:${port}/api/onboarding/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Crêperie Bretonne de Newbury',
        location: 'Newbury Street - Back Bay',
        category: 'Crêpes & Boissons Chaudes',
        instagram: '@creperie_newbury',
        products: [
          {
            name: 'Crêpe Caramel Beurre Salé',
            category: 'Crêpes Sucrées',
            price: 6.00,
            cost: 1.50,
            stock: 60,
            threshold: 10,
            perishable: 1,
            expiry_date: '2026-11-20',
            sensitivity: 'Neutre'
          },
          {
            name: 'Cidre Chaud Artisanal Épicé',
            category: 'Boissons Chaudes',
            price: 5.50,
            cost: 1.20,
            stock: 40,
            threshold: 8,
            perishable: 1,
            expiry_date: '2026-11-19',
            sensitivity: 'Froid'
          },
          {
            name: 'Mug Collector Boston Newbury',
            category: 'Souvenirs',
            price: 18.00,
            cost: 5.00,
            stock: 20,
            threshold: 5,
            perishable: 0,
            expiry_date: null,
            sensitivity: 'Neutre'
          }
        ]
      })
    });
    assert.strictEqual(setupRes.status, 201);
    const setupResult = await setupRes.json();
    assert.strictEqual(setupResult.success, true);
    assert.strictEqual(setupResult.productsCount, 3);

    // 4. VERIFY ONBOARDING TRANSITION & REAL DATA APIS
    const updatedStatusRes = await fetch(`http://localhost:${port}/api/onboarding/status`);
    const updatedStatus = await updatedStatusRes.json();
    assert.strictEqual(updatedStatus.completed, true);
    assert.strictEqual(updatedStatus.merchant.name, 'Crêperie Bretonne de Newbury');
    assert.strictEqual(updatedStatus.merchant.location, 'Newbury Street - Back Bay');

    const productsRes = await fetch(`http://localhost:${port}/api/products`);
    const realProducts = await productsRes.json();
    assert.strictEqual(realProducts.length, 3);
    assert.ok(realProducts.some((p: any) => p.name === 'Cidre Chaud Artisanal Épicé'));

    const contextRes = await fetch(`http://localhost:${port}/api/context`);
    const contextData = await contextRes.json();
    assert.ok(contextData.weather.length > 0, 'Autonomous weather must be populated');
    assert.ok(contextData.events.length > 0, 'Autonomous events must be populated');

    // 5. REAL UI DASHBOARD RENDERING
    const realDashboardHtml = getActiveViewHtml({
      onboardingCompleted: true,
      merchant: updatedStatus.merchant,
      products: realProducts,
      weather: contextData.weather,
      events: contextData.events,
      dailySales: []
    });
    assert.ok(realDashboardHtml.includes('Crêperie Bretonne de Newbury'), 'Dashboard displays real store name');
    assert.ok(realDashboardHtml.includes('Newbury Street'), 'Dashboard displays real location');
    assert.ok(realDashboardHtml.includes('Cidre Chaud Artisanal Épicé'), 'Dashboard displays real products');
    assert.ok(!realDashboardHtml.includes('id="onboarding-form"'), 'Dashboard hides onboarding form');

    // 6. DYNAMIC AI COPILOT & MCP TOOLS ON REAL DATA
    const mcp = new MCPServer(db);
    const perishablesRes = await mcp.executeTool('get_critical_perishables', { threshold_days: 2 });
    assert.strictEqual(perishablesRes.success, true);
    assert.ok(perishablesRes.data.critical_perishables.length > 0);
    assert.strictEqual(perishablesRes.data.critical_perishables[0].name, 'Cidre Chaud Artisanal Épicé');

    const forecastEngine = new ForecastEngine(mcp);
    const forecast = await forecastEngine.generateDailyForecast();
    assert.ok(forecast.projected_revenue > 0);
    assert.strictEqual(forecast.hourly_curve.length, 6);

    const briefGenerator = new BriefGenerator(mcp);
    const brief = await briefGenerator.generateMorningBrief();
    assert.ok(brief.headline.includes('Newbury') || brief.text.includes('Crêperie Bretonne'));
    assert.ok(brief.actions.stock.includes('Cidre Chaud Artisanal Épicé'));

    const sosGenerator = new SosMarketingGenerator(mcp);
    const post = await sosGenerator.generatePost('warm');
    assert.strictEqual(post.account, '@creperie_newbury');
    assert.ok(post.location.includes('Newbury Street'));
    assert.ok(post.caption.includes('Cidre Chaud Artisanal Épicé') || post.caption.includes('Crêperie Bretonne'));

  } finally {
    server.close();
  }
});
