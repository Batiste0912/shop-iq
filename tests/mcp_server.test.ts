import test from 'node:test';
import assert from 'node:assert';

test('mcp_server: exposes tool definitions and schema correctly', async () => {
  const { MCPServer } = await import('../src/mcp/server.ts');
  const server = new MCPServer(':memory:');
  const tools = server.listTools();

  assert.ok(Array.isArray(tools), 'Tools should be an array');
  const toolNames = tools.map(t => t.name);
  assert.ok(toolNames.includes('get_stand_inventory'), 'Must expose get_stand_inventory tool');
  assert.ok(toolNames.includes('get_critical_perishables'), 'Must expose get_critical_perishables tool');
  assert.ok(toolNames.includes('get_boston_weather'), 'Must expose get_boston_weather tool');
  assert.ok(toolNames.includes('get_boston_events'), 'Must expose get_boston_events tool');
  assert.ok(toolNames.includes('get_sales_baseline'), 'Must expose get_sales_baseline tool');
});

test('mcp_server: executing tool calls queries database correctly', async () => {
  const { MCPServer } = await import('../src/mcp/server.ts');
  const { addProduct } = await import('../src/db/repositories.ts');
  const server = new MCPServer(':memory:');

  addProduct(server.getDb(), {
    name: 'Chocolat Chaud Grand Cru',
    category: 'Boissons',
    price: 6.5,
    cost: 1.8,
    stock: 45,
    threshold: 15,
    perishable: 1,
    expiry_date: '2026-11-18',
    sensitivity: 'Froid'
  });

  // 1. Tool call: get_stand_inventory
  const invRes = await server.executeTool('get_stand_inventory', {});
  assert.ok(invRes.success, 'get_stand_inventory should succeed');
  assert.ok(Array.isArray(invRes.data.products), 'Should return products array');
  assert.ok(invRes.data.total_references >= 1);

  // 1b. Tool call: get_merchant_profile
  const merchRes = await server.executeTool('get_merchant_profile', {});
  assert.ok(merchRes.success, 'get_merchant_profile should succeed');

  // 2. Tool call: get_critical_perishables
  const perRes = await server.executeTool('get_critical_perishables', { threshold_days: 2 });
  assert.ok(perRes.success, 'get_critical_perishables should succeed');
  assert.ok(Array.isArray(perRes.data.critical_perishables));

  // 3. Tool call: get_boston_weather
  const weatherRes = await server.executeTool('get_boston_weather', { date: '2026-11-16' });
  assert.ok(weatherRes.success, 'get_boston_weather should succeed');
  assert.ok(weatherRes.data.weather.length > 0);

  // 4. Tool call: get_boston_events
  const eventsRes = await server.executeTool('get_boston_events', { date: '2026-11-16' });
  assert.ok(eventsRes.success, 'get_boston_events should succeed');
  assert.ok(eventsRes.data.events.some((e: any) => e.title.includes('Celtics')));

  // 5. Tool call: get_sales_baseline
  const baselineRes = await server.executeTool('get_sales_baseline', { day_of_week: 6 });
  assert.ok(baselineRes.success, 'get_sales_baseline should succeed');
  assert.ok(baselineRes.data.average_revenue > 0);
});
