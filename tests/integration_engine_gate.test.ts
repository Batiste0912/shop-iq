import test from 'node:test';
import assert from 'node:assert';
import { MCPServer } from '../src/mcp/server.ts';
import { SalesService } from '../src/services/salesService.ts';
import { ForecastEngine } from '../src/ai/forecastEngine.ts';
import { BriefGenerator } from '../src/ai/briefGenerator.ts';

test('engine_gate: CSV ingestion immediately updates MCP baseline and AI forecasts', async () => {
  const mcp = new MCPServer(':memory:');
  const salesService = new SalesService(mcp.getDb());
  const forecastEngine = new ForecastEngine(mcp);
  const briefGen = new BriefGenerator(mcp);

  // 1. Initial forecast
  const initialForecast = await forecastEngine.generateDailyForecast();
  assert.ok(initialForecast.projected_revenue > 0);

  // 2. Import massive sales batch on Saturdays
  const massiveSalesCSV = `date,produit,quantite,total
2026-11-21,Chocolat Chaud Épicé,300,1950.00
2026-11-21,Sablés Pur Beurre,200,1400.00
2026-11-28,Chocolat Chaud Épicé,400,2600.00`;

  salesService.importCSV(massiveSalesCSV);

  // 3. New forecast must automatically reflect higher baseline from MCP
  const updatedForecast = await forecastEngine.generateDailyForecast();
  assert.ok(
    updatedForecast.baseline_revenue > initialForecast.baseline_revenue,
    'Baseline revenue must increase after high-volume CSV import'
  );
  assert.ok(
    updatedForecast.projected_revenue > initialForecast.projected_revenue,
    'Projected revenue must increase accordingly'
  );

  // 4. Brief generation remains robust and reflects data
  const brief = await briefGen.generateMorningBrief();
  assert.ok(brief.headline && brief.headline.length > 5);
  assert.ok(brief.actions.stock);
});
