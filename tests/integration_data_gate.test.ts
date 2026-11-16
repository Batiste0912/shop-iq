import test from 'node:test';
import assert from 'node:assert';
import { createServer } from '../src/api/server.ts';
import { MCPServer } from '../src/mcp/server.ts';
import { getDatabase, initSchema } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';

test('data_gate: cross-parity between REST API and MCP Server on shared DB', async () => {
  const db = getDatabase(':memory:');
  initSchema(db);
  seedDatabase(db);

  const mcp = new MCPServer(db);
  const server = createServer(db);

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as { port: number }).port;

  try {
    // 1. Check initial inventory parity
    const apiRes = await fetch(`http://localhost:${port}/api/products`);
    const apiProducts = await apiRes.json();

    const mcpRes = await mcp.executeTool('get_stand_inventory', {});
    assert.ok(mcpRes.success);
    assert.strictEqual(apiProducts.length, mcpRes.data.products.length, 'Initial count must match');

    // 2. Add product through REST API and verify it appears in MCP
    const newProdRes = await fetch(`http://localhost:${port}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Gate 1 Cross-Parity Product',
        category: 'Boissons Chaudes',
        price: 9.99,
        cost: 2.00,
        stock: 50,
        threshold: 10,
        perishable: 1,
        expiry_date: '2026-11-17',
        sensitivity: 'Froid'
      })
    });
    assert.strictEqual(newProdRes.status, 201);

    // 3. Query MCP critical perishables tool
    const mcpPerishables = await mcp.executeTool('get_critical_perishables', { threshold_days: 2 });
    assert.ok(mcpPerishables.success);
    const foundInMcp = mcpPerishables.data.critical_perishables.some((p: any) => p.name === 'Gate 1 Cross-Parity Product');
    assert.ok(foundInMcp, 'Product created via REST must be detectable by MCP critical perishables tool');

    // 4. Parity on context (Weather & Events) for specific date
    const contextRes = await fetch(`http://localhost:${port}/api/context?date=2026-11-16`);
    const contextData = await contextRes.json();

    const mcpWeather = await mcp.executeTool('get_boston_weather', { date: '2026-11-16' });
    const mcpEvents = await mcp.executeTool('get_boston_events', { date: '2026-11-16' });

    assert.strictEqual(contextData.weather.length, mcpWeather.data.weather.length, 'Weather parity');
    assert.strictEqual(contextData.events.length, mcpEvents.data.events.length, 'Events parity');
  } finally {
    server.close();
  }
});
