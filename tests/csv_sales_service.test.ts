import test from 'node:test';
import assert from 'node:assert';

test('csv_sales_service: parses valid CSV string into structured sales records', async () => {
  const { parseSalesCSV } = await import('../src/services/csvParser.ts');

  const validCSV = `date,produit,quantite,total
2026-11-15,Chocolat Chaud Épicé,30,195.00
2026-11-15,Sablés Pur Beurre,20,140.00`;

  const parsed = parseSalesCSV(validCSV);
  assert.strictEqual(parsed.length, 2);
  assert.strictEqual(parsed[0].product_name, 'Chocolat Chaud Épicé');
  assert.strictEqual(parsed[0].quantity, 30);
  assert.strictEqual(parsed[0].revenue, 195.00);
});

test('csv_sales_service: rejects CSV with invalid headers or malformed rows', async () => {
  const { parseSalesCSV } = await import('../src/services/csvParser.ts');

  const invalidCSV = `col1,col2,col3
val1,val2,val3`;

  assert.throws(() => {
    parseSalesCSV(invalidCSV);
  }, /Colonnes CSV invalides/);
});

test('csv_sales_service: ingests CSV and records daily sale into database', async () => {
  const { MCPServer } = await import('../src/mcp/server.ts');
  const { SalesService } = await import('../src/services/salesService.ts');

  const mcp = new MCPServer(':memory:');
  const service = new SalesService(mcp.getDb());

  const csv = `date,produit,quantite,total
2026-11-14,Caramels Cape Cod,15,82.50
2026-11-14,Bougie Pain d'Épices,5,90.00`;

  const count = service.importCSV(csv);
  assert.strictEqual(count, 2);

  const daily = service.declareDailySale({
    date: '2026-11-16',
    total_revenue: 1450.00,
    transaction_count: 95,
    star_product: 'Chocolat Chaud Épicé',
    context_notes: 'Froid polaire et affluence Celtics'
  });
  assert.strictEqual(daily.total_revenue, 1450.00);
  assert.strictEqual(daily.star_product, 'Chocolat Chaud Épicé');
});
