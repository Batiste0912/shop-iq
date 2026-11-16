import test from 'node:test';
import assert from 'node:assert';

test('ai_mcp_copilot: forecast engine calculates revenue forecast and hourly curve via MCP context', async () => {
  const { MCPServer } = await import('../src/mcp/server.ts');
  const { ForecastEngine } = await import('../src/ai/forecastEngine.ts');

  const mcp = new MCPServer(':memory:');
  const engine = new ForecastEngine(mcp);

  const forecast = await engine.generateDailyForecast('2026-11-16');
  assert.ok(forecast.projected_revenue > 1000, 'Projected revenue should reflect Saturday baseline');
  assert.ok(forecast.hourly_curve.length === 6, 'Hourly curve from 10h to 20h');
  
  // High traffic around Celtics match (18h)
  const peakHour = forecast.hourly_curve.find((h: any) => h.hour === 18);
  assert.ok(peakHour, 'Peak hour 18h must exist in hourly curve');
  assert.ok(peakHour.projected_revenue >= 200, '18h should be a peak revenue hour');
});

test('ai_mcp_copilot: scenario simulator recalculates forecast and advice based on hypothesis', async () => {
  const { MCPServer } = await import('../src/mcp/server.ts');
  const { ForecastEngine } = await import('../src/ai/forecastEngine.ts');

  const mcp = new MCPServer(':memory:');
  const engine = new ForecastEngine(mcp);

  const baseForecast = await engine.generateDailyForecast('2026-11-16');
  const rainScenario = await engine.simulateScenario('rain');
  const celticsScenario = await engine.simulateScenario('celtics');

  assert.ok(rainScenario.projected_revenue < baseForecast.projected_revenue, 'Rain scenario reduces revenue');
  assert.ok(celticsScenario.projected_revenue >= baseForecast.projected_revenue, 'Celtics scenario boosts revenue');
});

test('ai_mcp_copilot: brief generator produces morning summary and 3 action items', async () => {
  const { MCPServer } = await import('../src/mcp/server.ts');
  const { BriefGenerator } = await import('../src/ai/briefGenerator.ts');

  const mcp = new MCPServer(':memory:');
  const generator = new BriefGenerator(mcp);

  const brief = await generator.generateMorningBrief();
  assert.ok(brief.headline && brief.headline.length > 10);
  assert.ok(brief.text && brief.text.includes('Boston Common'));
  assert.ok(brief.actions.stock, 'Action stock must exist');
  assert.ok(brief.actions.hours, 'Action hours must exist');
  assert.ok(brief.actions.promotion, 'Action promotion must exist');
});

test('ai_mcp_copilot: SOS marketing generates Instagram post targeting perishable stock and weather', async () => {
  const { MCPServer } = await import('../src/mcp/server.ts');
  const { SosMarketingGenerator } = await import('../src/ai/sosMarketing.ts');

  const mcp = new MCPServer(':memory:');
  const generator = new SosMarketingGenerator(mcp);

  const warmPost = await generator.generatePost('warm');
  assert.ok(warmPost.caption.includes('Boston Common'));
  assert.ok(warmPost.caption.includes('#'));
  assert.strictEqual(warmPost.optimal_time, '16:15');

  const celticsPost = await generator.generatePost('celtics');
  assert.ok(celticsPost.caption.toLowerCase().includes('celtics') || celticsPost.caption.toLowerCase().includes('garden'));
});
