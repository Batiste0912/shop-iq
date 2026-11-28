import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { getDatabase, initSchema } from '../src/db/connection.ts';
import { upsertMerchant, addProduct, getProducts } from '../src/db/repositories.ts';
import { MCPServer } from '../src/mcp/server.ts';
import { updateStandInventory } from '../src/mcp/tools/inventoryTools.ts';
import { buildSystemPrompt } from '../src/ai/geminiClient.ts';
import { handleChatRoutes } from '../src/api/routes/chat.ts';

function setupTestDb() {
  const db = getDatabase(':memory:');
  initSchema(db);

  upsertMerchant(db, {
    id: 'merchant_a',
    name: 'Stand Gaufres Boston',
    owner_name: 'Alice',
    location: 'Boston Common',
    activity_type: 'Bakery',
    instagram_handle: '@gaufresboston',
  });

  upsertMerchant(db, {
    id: 'merchant_b',
    name: 'Stand Cafés Fenway',
    owner_name: 'Bob',
    location: 'Fenway',
    activity_type: 'Coffee',
    instagram_handle: '@cafesfenway',
  });

  const waffle = addProduct(
    db,
    {
      name: 'Gaufre de Liège',
      category: 'Pastry',
      price: 5.5,
      cost: 1.5,
      stock: 20,
      threshold: 5,
      perishable: 1,
      expiry_date: '2026-12-01',
      sensitivity: 'cold',
    },
    'merchant_a'
  );

  const cider = addProduct(
    db,
    {
      name: 'Cidre Chaud Épicé',
      category: 'Beverage',
      price: 4.5,
      cost: 1.0,
      stock: 10,
      threshold: 4,
      perishable: 0,
      expiry_date: null,
      sensitivity: 'cold',
    },
    'merchant_a'
  );

  const espresso = addProduct(
    db,
    {
      name: 'Espresso Double',
      category: 'Beverage',
      price: 3.5,
      cost: 0.7,
      stock: 30,
      threshold: 6,
      perishable: 0,
      expiry_date: null,
      sensitivity: 'none',
    },
    'merchant_b'
  );

  return { db, waffle, cider, espresso };
}

function sendJsonRpcSession(
  dbPath: string,
  requests: Array<Record<string, unknown>>
): Promise<Array<Record<string, any>>> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--experimental-strip-types', 'src/mcp/stdio.ts'], {
      cwd: path.resolve(import.meta.dirname, '..'),
      env: { ...process.env, DATABASE_URL: dbPath },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const responses: Array<Record<string, any>> = [];
    let buffer = '';
    let stderr = '';

    const expectedCount = requests.filter((r) => 'id' in r && r.id !== undefined).length;

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Timed out waiting for ${expectedCount} JSON-RPC responses. Got ${responses.length}. Stderr: ${stderr}`));
    }, 10000);

    child.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          responses.push(JSON.parse(trimmed));
        } catch (err) {
          clearTimeout(timer);
          child.kill('SIGKILL');
          reject(new Error(`Invalid JSON line from stdio server: ${trimmed}`));
          return;
        }
      }
      if (responses.length >= expectedCount) {
        clearTimeout(timer);
        child.stdin.end();
        child.kill('SIGTERM');
        resolve(responses);
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    for (const req of requests) {
      child.stdin.write(JSON.stringify(req) + '\n');
    }
  });
}

test('updateStandInventory deducts quantity_sold by product_id and persists in SQLite', () => {
  const { db, waffle } = setupTestDb();

  const result = updateStandInventory(
    db,
    { product_id: waffle.id, quantity_sold: 4 },
    'merchant_a'
  );

  assert.equal(result.previous_stock, 20);
  assert.equal(result.new_stock, 16);
  assert.equal(result.delta_applied, -4);
  assert.equal(result.quantity_sold, 4);
  assert.equal(result.low_stock_alert, false);
  assert.equal(result.product.id, waffle.id);
  assert.equal(result.product.stock, 16);
  assert.equal(typeof result.message, 'string');
  assert.equal(result.message.length > 0, true);

  const persisted = getProducts(db, 'merchant_a').find((p) => p.id === waffle.id);
  assert.equal(persisted?.stock, 16);
  db.close();
});

test('updateStandInventory resolves product_name case-insensitively and accent-insensitively', () => {
  const { db, waffle } = setupTestDb();

  const result = updateStandInventory(
    db,
    { product_name: 'gaufre de liege', quantity_sold: 3 },
    'merchant_a'
  );

  assert.equal(result.product.id, waffle.id);
  assert.equal(result.product.name, 'Gaufre de Liège');
  assert.equal(result.previous_stock, 20);
  assert.equal(result.new_stock, 17);
  assert.equal(result.delta_applied, -3);

  const persisted = getProducts(db, 'merchant_a').find((p) => p.id === waffle.id);
  assert.equal(persisted?.stock, 17);
  db.close();
});

test('updateStandInventory clamps quantity_sold deduction to floor 0', () => {
  const { db, cider } = setupTestDb();

  const result = updateStandInventory(
    db,
    { product_id: cider.id, quantity_sold: 25 },
    'merchant_a'
  );

  assert.equal(result.previous_stock, 10);
  assert.equal(result.new_stock, 0);
  assert.equal(result.delta_applied, -10);
  assert.equal(result.low_stock_alert, true);

  const persisted = getProducts(db, 'merchant_a').find((p) => p.id === cider.id);
  assert.equal(persisted?.stock, 0);
  db.close();
});

test('updateStandInventory supports positive signed delta for restocking', () => {
  const { db, cider } = setupTestDb();

  const result = updateStandInventory(
    db,
    { product_name: 'cidre chaud epice', delta: 8 },
    'merchant_a'
  );

  assert.equal(result.previous_stock, 10);
  assert.equal(result.new_stock, 18);
  assert.equal(result.delta_applied, 8);
  assert.equal(result.low_stock_alert, false);

  const persisted = getProducts(db, 'merchant_a').find((p) => p.id === cider.id);
  assert.equal(persisted?.stock, 18);
  db.close();
});

test('updateStandInventory supports negative signed delta and clamps to floor 0', () => {
  const { db, cider } = setupTestDb();

  const result = updateStandInventory(
    db,
    { product_id: cider.id, delta: -15 },
    'merchant_a'
  );

  assert.equal(result.previous_stock, 10);
  assert.equal(result.new_stock, 0);
  assert.equal(result.delta_applied, -10);
  assert.equal(result.low_stock_alert, true);

  const persisted = getProducts(db, 'merchant_a').find((p) => p.id === cider.id);
  assert.equal(persisted?.stock, 0);
  db.close();
});

test('updateStandInventory supports setting absolute new_stock >= 0', () => {
  const { db, waffle } = setupTestDb();

  const result = updateStandInventory(
    db,
    { product_id: waffle.id, new_stock: 0 },
    'merchant_a'
  );

  assert.equal(result.previous_stock, 20);
  assert.equal(result.new_stock, 0);
  assert.equal(result.delta_applied, -20);
  assert.equal(result.low_stock_alert, true);

  const persisted = getProducts(db, 'merchant_a').find((p) => p.id === waffle.id);
  assert.equal(persisted?.stock, 0);
  db.close();
});

test('updateStandInventory sets low_stock_alert true when new_stock <= threshold', () => {
  const { db, waffle } = setupTestDb();

  const result = updateStandInventory(
    db,
    { product_id: waffle.id, quantity_sold: 15 },
    'merchant_a'
  );

  assert.equal(result.new_stock, 5);
  assert.equal(result.low_stock_alert, true);
  db.close();
});

test('updateStandInventory rejects unknown product with Error listing available stand product names', () => {
  const { db } = setupTestDb();

  assert.throws(
    () => {
      updateStandInventory(db, { product_name: 'Produit Inexistant', quantity_sold: 2 }, 'merchant_a');
    },
    (err: unknown) => {
      assert.equal(err instanceof Error, true);
      const msg = (err as Error).message;
      assert.equal(msg.includes('Gaufre de Liège'), true);
      assert.equal(msg.includes('Cidre Chaud Épicé'), true);
      return true;
    }
  );
  db.close();
});

test('updateStandInventory rejects cross-merchant product and does not expose or mutate other merchant stock', () => {
  const { db, espresso } = setupTestDb();

  assert.throws(
    () => {
      updateStandInventory(db, { product_id: espresso.id, quantity_sold: 2 }, 'merchant_a');
    },
    (err: unknown) => {
      assert.equal(err instanceof Error, true);
      const msg = (err as Error).message;
      assert.equal(msg.includes('Gaufre de Liège'), true);
      assert.equal(msg.includes('Espresso Double'), false);
      return true;
    }
  );

  const espressoPersisted = getProducts(db, 'merchant_b').find((p) => p.id === espresso.id);
  assert.equal(espressoPersisted?.stock, 30);
  db.close();
});

test('updateStandInventory rejects quantity_sold <= 0 with an explicit Error', () => {
  const { db, waffle } = setupTestDb();

  assert.throws(
    () => {
      updateStandInventory(db, { product_id: waffle.id, quantity_sold: 0 }, 'merchant_a');
    },
    (err: unknown) => err instanceof Error && err.message.length > 0
  );

  const persisted = getProducts(db, 'merchant_a').find((p) => p.id === waffle.id);
  assert.equal(persisted?.stock, 20);
  db.close();
});

test('updateStandInventory rejects new_stock < 0 with an explicit Error', () => {
  const { db, waffle } = setupTestDb();

  assert.throws(
    () => {
      updateStandInventory(db, { product_id: waffle.id, new_stock: -1 }, 'merchant_a');
    },
    (err: unknown) => err instanceof Error && err.message.length > 0
  );

  const persisted = getProducts(db, 'merchant_a').find((p) => p.id === waffle.id);
  assert.equal(persisted?.stock, 20);
  db.close();
});

test('updateStandInventory rejects missing operation with an explicit Error', () => {
  const { db, waffle } = setupTestDb();

  assert.throws(
    () => {
      updateStandInventory(db, { product_id: waffle.id }, 'merchant_a');
    },
    (err: unknown) => err instanceof Error && err.message.length > 0
  );

  const persisted = getProducts(db, 'merchant_a').find((p) => p.id === waffle.id);
  assert.equal(persisted?.stock, 20);
  db.close();
});

test('updateStandInventory rejects missing product identifier with an explicit Error', () => {
  const { db } = setupTestDb();

  assert.throws(
    () => {
      updateStandInventory(db, { quantity_sold: 2 }, 'merchant_a');
    },
    (err: unknown) => err instanceof Error && err.message.length > 0
  );
  db.close();
});

test('MCPServer.listTools exposes 7 tools including update_stand_inventory with flat scalar schema properties', () => {
  const { db } = setupTestDb();
  const mcp = new MCPServer(db, 'merchant_a');
  const tools = mcp.listTools();

  assert.equal(tools.length, 7);

  const updateTool = tools.find((t) => t.name === 'update_stand_inventory');
  assert.equal(Boolean(updateTool), true);

  const props = updateTool!.inputSchema.properties;
  const expectedKeys = ['product_name', 'product_id', 'quantity_sold', 'delta', 'new_stock'];
  for (const key of expectedKeys) {
    assert.equal(key in props, true);
    assert.equal(['string', 'number', 'integer'].includes(props[key].type), true);
  }
  db.close();
});

test('MCPServer.executeTool update_stand_inventory executes within merchantId scope and returns success data', async () => {
  const { db, waffle } = setupTestDb();
  const mcp = new MCPServer(db, 'merchant_a');

  const res = await mcp.executeTool('update_stand_inventory', {
    product_name: 'gaufre de liege',
    quantity_sold: 6,
  });

  assert.equal(res.success, true);
  assert.equal(res.data.previous_stock, 20);
  assert.equal(res.data.new_stock, 14);
  assert.equal(res.data.delta_applied, -6);

  const persisted = getProducts(db, 'merchant_a').find((p) => p.id === waffle.id);
  assert.equal(persisted?.stock, 14);
  db.close();
});

test('MCPServer.executeTool update_stand_inventory returns { success: false, error } on invalid input or cross-merchant product', async () => {
  const { db, espresso } = setupTestDb();
  const mcp = new MCPServer(db, 'merchant_a');

  const invalidRes = await mcp.executeTool('update_stand_inventory', {
    product_name: 'Gaufre de Liège',
    quantity_sold: -3,
  });
  assert.equal(invalidRes.success, false);
  assert.equal(typeof invalidRes.error, 'string');
  assert.equal(invalidRes.error!.length > 0, true);

  const crossMerchantRes = await mcp.executeTool('update_stand_inventory', {
    product_id: espresso.id,
    quantity_sold: 1,
  });
  assert.equal(crossMerchantRes.success, false);
  assert.equal(typeof crossMerchantRes.error, 'string');
  assert.equal(crossMerchantRes.error!.includes('Gaufre de Liège'), true);
  db.close();
});

test('stdio JSON-RPC tools/list returns 7 unique tools with no duplicate get_merchant_profile and includes update_stand_inventory', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-stdio-list-'));
  const dbPath = path.join(tmpDir, 'test.db');

  try {
    const db = getDatabase(dbPath);
    initSchema(db);
    db.close();

    const responses = await sendJsonRpcSession(dbPath, [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    ]);

    const listResp = responses.find((r) => r.id === 2);
    assert.equal(Boolean(listResp?.result?.tools), true);

    const tools: Array<{ name: string }> = listResp!.result.tools;
    const names = tools.map((t) => t.name);

    assert.equal(tools.length, 7);
    assert.equal(new Set(names).size, 7);
    assert.equal(names.filter((n) => n === 'get_merchant_profile').length, 1);
    assert.equal(names.includes('update_stand_inventory'), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('stdio JSON-RPC tools/call on update_stand_inventory updates SQLite stock and returns isError false', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-stdio-call-'));
  const dbPath = path.join(tmpDir, 'test.db');

  try {
    const db = getDatabase(dbPath);
    initSchema(db);
    upsertMerchant(db, {
      id: 'merchant_main',
      name: 'Stand Test Stdio',
      owner_name: 'Claire',
      location: 'Boston Common',
      activity_type: 'Bakery',
      instagram_handle: '@standtest',
    });
    const waffle = addProduct(
      db,
      {
        name: 'Gaufre de Liège',
        category: 'Pastry',
        price: 5.5,
        cost: 1.5,
        stock: 25,
        threshold: 5,
        perishable: 1,
        expiry_date: '2026-12-01',
        sensitivity: 'cold',
      },
      'merchant_main'
    );
    db.close();

    const responses = await sendJsonRpcSession(dbPath, [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'update_stand_inventory',
          arguments: { product_name: 'gaufre de liege', quantity_sold: 7 },
        },
      },
    ]);

    const callResp = responses.find((r) => r.id === 2);
    assert.equal(Boolean(callResp?.result), true);
    assert.equal(callResp!.result.isError, false);

    const payload = JSON.parse(callResp!.result.content[0].text);
    assert.equal(payload.previous_stock, 25);
    assert.equal(payload.new_stock, 18);

    const verifyDb = getDatabase(dbPath);
    const updated = getProducts(verifyDb, 'merchant_main').find((p) => p.id === waffle.id);
    assert.equal(updated?.stock, 18);
    verifyDb.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('buildSystemPrompt("fr") documents 7 MCP tools including update_stand_inventory and sales/stock update instructions', () => {
  const prompt = buildSystemPrompt('fr');

  assert.equal(prompt.includes('update_stand_inventory'), true);
  assert.equal(/7\s+outils?\s+MCP/i.test(prompt), true);
  assert.equal(/6\s+outils?\s+MCP/i.test(prompt), false);
  assert.equal(/vente|stock/i.test(prompt), true);
  assert.equal(/(pr[ée]c[ée]dent|ancien|initial|avant)/i.test(prompt), true);
  assert.equal(/(nouveau|apr[èe]s)/i.test(prompt), true);
  assert.equal(/confirm/i.test(prompt), true);
});

test('buildSystemPrompt("en") documents 7 MCP tools including update_stand_inventory and sales/stock update instructions', () => {
  const prompt = buildSystemPrompt('en');

  assert.equal(prompt.includes('update_stand_inventory'), true);
  assert.equal(/7\s+MCP\s+tools/i.test(prompt), true);
  assert.equal(/6\s+MCP\s+tools/i.test(prompt), false);
  assert.equal(/sales?|stock/i.test(prompt), true);
  assert.equal(/previous/i.test(prompt), true);
  assert.equal(/new\s+stock/i.test(prompt), true);
  assert.equal(/confirm/i.test(prompt), true);
});

test('GET /api/chat/status returns mcpToolsCount: 7 dynamically matching MCPServer.listTools().length', async () => {
  const { db } = setupTestDb();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const handled = handleChatRoutes(req, res, db, url);
    if (!handled) {
      res.writeHead(404);
      res.end();
    }
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const addr = server.address() as { port: number };
    const response = await fetch(`http://127.0.0.1:${addr.port}/api/chat/status`);
    assert.equal(response.status, 200);

    const body = (await response.json()) as { mcpToolsCount: number };
    assert.equal(body.mcpToolsCount, 7);
    assert.equal(body.mcpToolsCount, new MCPServer(db).listTools().length);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});
