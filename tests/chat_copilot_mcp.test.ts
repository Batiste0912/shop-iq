import test from 'node:test';
import assert from 'node:assert';
import { MCPServer } from '../src/mcp/server.ts';
import { addProduct, upsertMerchant } from '../src/db/repositories.ts';
import { handleChatRoutes } from '../src/api/routes/chat.ts';

test('chat_copilot_mcp: handleChatRoutes status, config, and key requirement security', async () => {
  const mcp = new MCPServer(':memory:');
  const db = mcp.getDb();

  // 1. GET /api/chat/status
  let statusWritten = '';
  let statusHead = 0;
  const mockReqStatus: any = { method: 'GET', headers: {} };
  const mockResStatus: any = {
    writeHead: (code: number) => { statusHead = code; },
    end: (str: string) => { statusWritten = str; }
  };
  const handledStatus = handleChatRoutes(mockReqStatus, mockResStatus, db, new URL('http://localhost:3000/api/chat/status'));
  assert.strictEqual(handledStatus, true);
  assert.strictEqual(statusHead, 200);
  const statusObj = JSON.parse(statusWritten);
  assert.strictEqual(statusObj.mcpToolsCount, 6);
  assert.strictEqual(statusObj.defaultModel, 'gemini-3-flash-preview');

  // 2. POST /api/chat without any key -> MUST reject with 401 and requiresApiKey (NO prefabricated fake answers)
  let chatWritten = '';
  let chatHead = 0;
  const mockReqChat: any = { method: 'POST', headers: {} };
  const mockResChat: any = {
    writeHead: (code: number) => { chatHead = code; },
    end: (str: string) => { chatWritten = str; }
  };
  const handledChat = handleChatRoutes(
    mockReqChat,
    mockResChat,
    db,
    new URL('http://localhost:3000/api/chat'),
    { message: 'Bonjour, qui es-tu et que peux-tu faire ?', ignoreEnvKey: true }
  );
  assert.strictEqual(handledChat, true);
  assert.strictEqual(chatHead, 401);
  const rejectObj = JSON.parse(chatWritten);
  assert.strictEqual(rejectObj.success, false);
  assert.strictEqual(rejectObj.requiresApiKey, true);
  assert.ok(rejectObj.message.includes('clé API'));

  // 3. POST /api/chat/config -> Updates server session API key (with persist: false)
  let configWritten = '';
  let configHead = 0;
  const mockReqConfig: any = { method: 'POST', headers: {} };
  const mockResConfig: any = {
    writeHead: (code: number) => { configHead = code; },
    end: (str: string) => { configWritten = str; }
  };
  const handledConfig = handleChatRoutes(
    mockReqConfig,
    mockResConfig,
    db,
    new URL('http://localhost:3000/api/chat/config'),
    { apiKey: 'test-fake-key-gemini', provider: 'gemini', persist: false }
  );
  assert.strictEqual(handledConfig, true);
  assert.strictEqual(configHead, 200);
  const configObj = JSON.parse(configWritten);
  assert.strictEqual(configObj.success, true);
});

test('chat_copilot_mcp: MCP tools integrate properly with database context for LLM', async () => {
  const mcp = new MCPServer(':memory:');
  const db = mcp.getDb();

  // Setup test merchant & product
  upsertMerchant(db, {
    id: 'test_merchant_llm',
    name: 'Cannoli & Espresso Boston',
    location: 'North End, Boston',
    activity_type: 'Pâtisserie Italienne',
    instagram_handle: '@boston_cannoli',
    notification_sms: 1,
    notification_email: 1,
    onboarding_completed: 1
  });

  addProduct(db, {
    name: 'Cannoli Traditionnel Ricotta',
    category: 'Pâtisserie',
    price: 5.00,
    cost: 1.20,
    stock: 40,
    threshold: 15,
    perishable: 1,
    expiry_date: '2026-11-19',
    sensitivity: 'Frais'
  });

  // Verify all 6 MCP tools execute cleanly and return typed JSON
  const tools = mcp.listTools();
  assert.strictEqual(tools.length, 6);

  const profileRes = await mcp.executeTool('get_merchant_profile', {});
  assert.strictEqual(profileRes.data.name, 'Cannoli & Espresso Boston');

  const invRes = await mcp.executeTool('get_stand_inventory', {});
  assert.ok(invRes.data.total_references >= 1);
  assert.strictEqual(invRes.data.products[0].name, 'Cannoli Traditionnel Ricotta');

  const weatherRes = await mcp.executeTool('get_boston_weather', { date: '2026-11-17' });
  assert.ok(weatherRes.data.weather.length > 0);

  const eventsRes = await mcp.executeTool('get_boston_events', { date: '2026-11-17' });
  assert.ok(Array.isArray(eventsRes.data.events));
});
