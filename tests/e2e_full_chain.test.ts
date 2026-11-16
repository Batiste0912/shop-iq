import test from 'node:test';
import assert from 'node:assert';
import { createServer } from '../src/api/server.ts';
import { MCPServer } from '../src/mcp/server.ts';
import { ForecastEngine } from '../src/ai/forecastEngine.ts';
import { BriefGenerator } from '../src/ai/briefGenerator.ts';
import { SosMarketingGenerator } from '../src/ai/sosMarketing.ts';
import { SalesService } from '../src/services/salesService.ts';
import { getDatabase, initSchema } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import fs from 'node:fs';
import path from 'node:path';

test('final_gate: Full E2E User Journey & System Architecture', async () => {
  // 1. Initialize Shared In-Memory DB
  const db = getDatabase(':memory:');
  initSchema(db);
  seedDatabase(db);

  // 2. Initialize MCP Server
  const mcp = new MCPServer(db);
  const tools = mcp.listTools();
  assert.ok(tools.length >= 5, 'All 5 MCP tools must be registered');

  // 3. Initialize AI Engines (Gemini & Context)
  const forecastEngine = new ForecastEngine(mcp);
  const briefGenerator = new BriefGenerator(mcp);
  const sosGenerator = new SosMarketingGenerator(mcp);

  // 4. Generate Initial Forecast and Morning Brief
  const forecast = await forecastEngine.generateDailyForecast('2026-11-16');
  assert.ok(forecast.projected_revenue >= 1000);
  assert.strictEqual(forecast.hourly_curve.length, 6);

  const brief = await briefGenerator.generateMorningBrief();
  assert.ok(brief.headline);
  assert.ok(brief.actions.stock);
  assert.ok(brief.actions.hours);

  // 5. Simulate Scenario (Rain)
  const rainSim = await forecastEngine.simulateScenario('rain');
  assert.ok(rainSim.projected_revenue < forecast.projected_revenue);

  // 6. Generate SOS Marketing post
  const sosWarm = await sosGenerator.generatePost('warm');
  assert.ok(sosWarm.caption.includes('Boston Common'));
  const sosCeltics = await sosGenerator.generatePost('celtics');
  assert.ok(sosCeltics.caption.includes('Celtics') || sosCeltics.caption.includes('TD Garden'));

  // 7. Start REST API Server on the shared DB
  const server = createServer(db);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as { port: number }).port;

  try {
    // Health check
    const health = await fetch(`http://localhost:${port}/api/health`);
    assert.strictEqual(health.status, 200);

    // Context endpoint
    const ctxRes = await fetch(`http://localhost:${port}/api/context`);
    const ctx = await ctxRes.json();
    assert.ok(ctx.weather.length > 0);
    assert.ok(ctx.events.length > 0);

    // Products endpoint & CRUD
    const prodsRes = await fetch(`http://localhost:${port}/api/products`);
    const prods = await prodsRes.json();
    assert.ok(prods.length >= 6);

    // Ingest new CSV sales record via service
    const salesService = new SalesService(db);
    const csv = `date,produit,quantite,total
2026-11-16,Chocolat Chaud Épicé,50,325.00`;
    const count = salesService.importCSV(csv);
    assert.strictEqual(count, 1);

    // Daily sale declaration
    const dailyRes = await fetch(`http://localhost:${port}/api/sales/daily`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: '2026-11-16',
        total_revenue: 1650,
        transaction_count: 104,
        star_product: 'Chocolat Chaud Épicé',
        context_notes: 'Froid polaire, stand plein d\'amateurs de basket'
      })
    });
    assert.strictEqual(dailyRes.status, 201);
  } finally {
    server.close();
  }

  // 8. Containerization & k3s Manifests checks
  assert.ok(fs.existsSync(path.resolve(process.cwd(), 'Dockerfile')));
  assert.ok(fs.existsSync(path.resolve(process.cwd(), 'k8s/deployment.yaml')));
  assert.ok(fs.existsSync(path.resolve(process.cwd(), 'k8s/service.yaml')));
  assert.ok(fs.existsSync(path.resolve(process.cwd(), 'k8s/pvc.yaml')));
  assert.ok(fs.existsSync(path.resolve(process.cwd(), 'k8s/secret.example.yaml')));
});
