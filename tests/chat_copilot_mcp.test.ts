import test from 'node:test';
import assert from 'node:assert';
import { MCPServer } from '../src/mcp/server.ts';
import { addProduct, upsertMerchant } from '../src/db/repositories.ts';
import { runAutonomousMcpChat } from '../src/ai/autonomousChatAgent.ts';

test('chat_copilot_mcp: autonomous chat agent answers questions using MCP tools', async () => {
  const mcp = new MCPServer(':memory:');
  const db = mcp.getDb();

  // Setup test merchant & product
  upsertMerchant(db, {
    id: 'test_merchant',
    name: 'Le Kiosque de Boston',
    location: 'Boston Common - Tremont St',
    activity_type: 'Boissons & Biscuits',
    instagram_handle: '@boston_kiosque',
    notification_sms: 1,
    notification_email: 1,
    onboarding_completed: 1
  });

  addProduct(db, {
    name: 'Chocolat Chaud Grand Cru',
    category: 'Boissons',
    price: 6.50,
    cost: 1.80,
    stock: 25,
    threshold: 10,
    perishable: 1,
    expiry_date: '2026-11-18', // 1 day left
    sensitivity: 'Froid'
  });

  // 1. Question about weather
  const weatherChat = await runAutonomousMcpChat('Quel temps fait-il aujourd’hui à Boston ?', mcp);
  assert.ok(weatherChat.text.includes('Météo Boston Common'));
  assert.ok(weatherChat.toolCalls.some(t => t.name === 'get_boston_weather'));

  // 2. Question about perishables
  const perishablesChat = await runAutonomousMcpChat('Quels sont mes produits périssables à écouler vite ?', mcp);
  assert.ok(perishablesChat.toolCalls.some(t => t.name === 'get_critical_perishables'));
  assert.ok(perishablesChat.text.includes('Chocolat Chaud Grand Cru'));

  // 3. Question about inventory
  const inventoryChat = await runAutonomousMcpChat('Combien ai-je de produits en stock dans mon inventaire ?', mcp);
  assert.ok(inventoryChat.toolCalls.some(t => t.name === 'get_stand_inventory'));
  assert.ok(inventoryChat.text.includes('1 référence(s) active(s)'));

  // 4. Question about Celtics game / events
  const eventsChat = await runAutonomousMcpChat('Y a-t-il un match des Celtics ce soir au TD Garden ?', mcp);
  assert.ok(eventsChat.toolCalls.some(t => t.name === 'get_boston_events'));
  assert.ok(eventsChat.text.includes('Événements'));
});

test('chat_copilot_mcp: handleChatRoutes handles POST /api/chat and GET /api/chat/status', async () => {
  const { handleChatRoutes } = await import('../src/api/routes/chat.ts');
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

  // 2. POST /api/chat without key (autonomous fallback)
  let chatWritten = '';
  let chatHead = 0;
  const mockReqChat: any = { method: 'POST', headers: {} };
  const mockResChat: any = {
    writeHead: (code: number) => { chatHead = code; },
    end: (str: string) => { chatWritten = str; }
  };
  const handledChat = handleChatRoutes(mockReqChat, mockResChat, db, new URL('http://localhost:3000/api/chat'), { message: 'Quel est mon inventaire ?' });
  assert.strictEqual(handledChat, true);

  await new Promise(r => setTimeout(r, 60));
  assert.strictEqual(chatHead, 200);
  const chatObj = JSON.parse(chatWritten);
  assert.strictEqual(chatObj.success, true);
  assert.ok(chatObj.toolCalls.length > 0);
  assert.ok(chatObj.text.length > 0);
});
