import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

test('ui_binding: apiClient exports methods for REST API and AI forecast endpoints', async () => {
  const { ApiClient } = await import('../src/ui/apiClient.ts');
  const client = new ApiClient('http://localhost:3000');

  assert.ok(typeof client.getProducts === 'function');
  assert.ok(typeof client.createProduct === 'function');
  assert.ok(typeof client.deleteProduct === 'function');
  assert.ok(typeof client.getContext === 'function');
  assert.ok(typeof client.getDailyForecast === 'function');
  assert.ok(typeof client.simulateScenario === 'function');
  assert.ok(typeof client.uploadCSV === 'function');
});

test('ui_binding: index.html contains API integration script and reactive elements', () => {
  const indexPath = path.resolve(process.cwd(), 'index.html');
  const html = fs.readFileSync(indexPath, 'utf8');

  assert.ok(html.includes('productsTableBody'), 'Table body container for products must exist');
  assert.ok(html.includes('kpiTotalProducts'), 'Total products KPI container must exist');
  assert.ok(html.includes('kpiExpiringCount'), 'Expiring products KPI container must exist');
  assert.ok(html.includes('scenarioSelector'), 'Scenario simulator selector must exist');
  assert.ok(html.includes('instagramCaption'), 'Instagram caption target must exist');
});
