import test from 'node:test';
import assert from 'node:assert/strict';

const API_MODULE_PATH = '../public/js/api.js';

interface RecordedCall {
  url: string;
  options: RequestInit | undefined;
}

function createMockFetch(responseFactory: (url: string, options?: RequestInit) => Response) {
  const calls: RecordedCall[] = [];
  const fetchImpl = async (url: string | URL | Request, options?: RequestInit): Promise<Response> => {
    calls.push({ url: String(url), options });
    return responseFactory(String(url), options);
  };
  return { fetchImpl, calls };
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function getHeader(headers: HeadersInit | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  if (headers instanceof Headers) {
    return headers.get(name) ?? undefined;
  }
  if (Array.isArray(headers)) {
    const found = headers.find(([key]) => key.toLowerCase() === target);
    return found?.[1];
  }
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      return value;
    }
  }
  return undefined;
}

function parseJsonBody(options: RequestInit | undefined): unknown {
  assert.equal(typeof options?.body, 'string', 'Request body must be a JSON string');
  return JSON.parse(options.body as string);
}

const REQUIRED_METHODS = [
  'getOnboardingStatus',
  'submitOnboardingSetup',
  'updateMerchant',
  'getContext',
  'getProducts',
  'createProduct',
  'deleteProduct',
  'getSales',
  'createDailySale',
  'importSalesBatch',
  'generateCopilot',
  'generateSocialPost',
  'getChatStatus',
  'saveChatConfig',
  'sendChatMessage',
] as const;

test('frontend_api_bridge: createApiClient returns an object exposing all required endpoint methods', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const { fetchImpl } = createMockFetch(() => jsonResponse({}));
  const client = createApiClient('', fetchImpl);

  assert.equal(typeof createApiClient, 'function');
  for (const method of REQUIRED_METHODS) {
    assert.equal(typeof client[method], 'function', `Expected client.${method} to be a function`);
  }
});

test('frontend_api_bridge: module exports all default named helper functions', async () => {
  const apiModule = await import(API_MODULE_PATH);

  for (const helper of REQUIRED_METHODS) {
    assert.equal(typeof apiModule[helper], 'function', `Expected named export ${helper} to be a function`);
  }
});

test('frontend_api_bridge: createApiClient defaults baseUrl to relative /api paths', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse({ initialized: true }));
  const client = createApiClient(undefined, fetchImpl);

  await client.getOnboardingStatus();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/onboarding/status');
});

test('frontend_api_bridge: createApiClient prepends custom baseUrl to endpoint URLs', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse({ initialized: true }));
  const client = createApiClient('http://localhost:3000', fetchImpl);

  await client.getOnboardingStatus();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://localhost:3000/api/onboarding/status');
});

test('frontend_api_bridge: getOnboardingStatus calls GET /api/onboarding/status and returns JSON', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const expected = { onboarded: false, merchant: null };
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse(expected));
  const client = createApiClient('', fetchImpl);

  const result = await client.getOnboardingStatus();

  assert.equal(calls[0].url, '/api/onboarding/status');
  assert.equal((calls[0].options?.method ?? 'GET').toUpperCase(), 'GET');
  assert.equal(calls[0].options?.body, undefined);
  assert.deepStrictEqual(result, expected);
});

test('frontend_api_bridge: submitOnboardingSetup calls POST /api/onboarding/setup with JSON payload', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const payload = { shopName: 'Boulangerie Beacon', city: 'Boston', category: 'bakery' };
  const expected = { ok: true, merchantId: 1 };
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse(expected, 201));
  const client = createApiClient('', fetchImpl);

  const result = await client.submitOnboardingSetup(payload);

  assert.equal(calls[0].url, '/api/onboarding/setup');
  assert.equal(calls[0].options?.method?.toUpperCase(), 'POST');
  assert.match(getHeader(calls[0].options?.headers, 'content-type') ?? '', /^application\/json/i);
  assert.deepStrictEqual(parseJsonBody(calls[0].options), payload);
  assert.deepStrictEqual(result, expected);
});

test('frontend_api_bridge: updateMerchant calls PUT /api/merchant with JSON payload', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const payload = { shopName: 'Beacon Hill Bakery', neighborhood: 'Beacon Hill' };
  const expected = { id: 1, ...payload };
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse(expected));
  const client = createApiClient('', fetchImpl);

  const result = await client.updateMerchant(payload);

  assert.equal(calls[0].url, '/api/merchant');
  assert.equal(calls[0].options?.method?.toUpperCase(), 'PUT');
  assert.match(getHeader(calls[0].options?.headers, 'content-type') ?? '', /^application\/json/i);
  assert.deepStrictEqual(parseJsonBody(calls[0].options), payload);
  assert.deepStrictEqual(result, expected);
});

test('frontend_api_bridge: getContext without date calls GET /api/context without query param', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const expected = { date: '2026-11-23', weather: { temp: 8 } };
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse(expected));
  const client = createApiClient('', fetchImpl);

  const result = await client.getContext();

  assert.equal(calls[0].url, '/api/context');
  assert.equal((calls[0].options?.method ?? 'GET').toUpperCase(), 'GET');
  assert.deepStrictEqual(result, expected);
});

test('frontend_api_bridge: getContext with date appends ?date=... query parameter', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const expected = { date: '2026-11-24', events: [] };
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse(expected));
  const client = createApiClient('', fetchImpl);

  const result = await client.getContext('2026-11-24');

  assert.equal(calls[0].url, '/api/context?date=2026-11-24');
  assert.equal((calls[0].options?.method ?? 'GET').toUpperCase(), 'GET');
  assert.deepStrictEqual(result, expected);
});

test('frontend_api_bridge: getProducts calls GET /api/products and returns JSON', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const expected = [{ id: 1, name: 'Croissant', stock: 24 }];
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse(expected));
  const client = createApiClient('', fetchImpl);

  const result = await client.getProducts();

  assert.equal(calls[0].url, '/api/products');
  assert.equal((calls[0].options?.method ?? 'GET').toUpperCase(), 'GET');
  assert.deepStrictEqual(result, expected);
});

test('frontend_api_bridge: createProduct calls POST /api/products with JSON payload', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const payload = { name: 'Pain au chocolat', price: 4.5, stock: 15 };
  const expected = { id: 9, ...payload };
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse(expected, 201));
  const client = createApiClient('', fetchImpl);

  const result = await client.createProduct(payload);

  assert.equal(calls[0].url, '/api/products');
  assert.equal(calls[0].options?.method?.toUpperCase(), 'POST');
  assert.match(getHeader(calls[0].options?.headers, 'content-type') ?? '', /^application\/json/i);
  assert.deepStrictEqual(parseJsonBody(calls[0].options), payload);
  assert.deepStrictEqual(result, expected);
});

test('frontend_api_bridge: deleteProduct calls DELETE /api/products/:id', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const expected = { deleted: true, id: 42 };
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse(expected));
  const client = createApiClient('', fetchImpl);

  const result = await client.deleteProduct(42);

  assert.equal(calls[0].url, '/api/products/42');
  assert.equal(calls[0].options?.method?.toUpperCase(), 'DELETE');
  assert.deepStrictEqual(result, expected);
});

test('frontend_api_bridge: getSales calls GET /api/sales and returns JSON', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const expected = [{ id: 1, date: '2026-11-23', total: 420 }];
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse(expected));
  const client = createApiClient('', fetchImpl);

  const result = await client.getSales();

  assert.equal(calls[0].url, '/api/sales');
  assert.equal((calls[0].options?.method ?? 'GET').toUpperCase(), 'GET');
  assert.deepStrictEqual(result, expected);
});

test('frontend_api_bridge: createDailySale calls POST /api/sales/daily with JSON payload', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const payload = { date: '2026-11-23', productId: 1, quantity: 12, revenue: 54 };
  const expected = { id: 101, ...payload };
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse(expected, 201));
  const client = createApiClient('', fetchImpl);

  const result = await client.createDailySale(payload);

  assert.equal(calls[0].url, '/api/sales/daily');
  assert.equal(calls[0].options?.method?.toUpperCase(), 'POST');
  assert.match(getHeader(calls[0].options?.headers, 'content-type') ?? '', /^application\/json/i);
  assert.deepStrictEqual(parseJsonBody(calls[0].options), payload);
  assert.deepStrictEqual(result, expected);
});

test('frontend_api_bridge: importSalesBatch calls POST /api/sales/import-batch with { records } JSON body', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const records = [
    { date: '2026-11-22', product: 'Croissant', quantity: 20 },
    { date: '2026-11-23', product: 'Baguette', quantity: 35 },
  ];
  const expected = { imported: 2 };
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse(expected));
  const client = createApiClient('', fetchImpl);

  const result = await client.importSalesBatch(records);

  assert.equal(calls[0].url, '/api/sales/import-batch');
  assert.equal(calls[0].options?.method?.toUpperCase(), 'POST');
  assert.match(getHeader(calls[0].options?.headers, 'content-type') ?? '', /^application\/json/i);
  assert.deepStrictEqual(parseJsonBody(calls[0].options), { records });
  assert.deepStrictEqual(result, expected);
});

test('frontend_api_bridge: generateCopilot calls POST /api/copilot/generate with { date } JSON body', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const expected = { actions: ['Pack croissants at 4pm'] };
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse(expected));
  const client = createApiClient('', fetchImpl);

  const result = await client.generateCopilot('2026-11-23');

  assert.equal(calls[0].url, '/api/copilot/generate');
  assert.equal(calls[0].options?.method?.toUpperCase(), 'POST');
  assert.match(getHeader(calls[0].options?.headers, 'content-type') ?? '', /^application\/json/i);
  assert.deepStrictEqual(parseJsonBody(calls[0].options), { date: '2026-11-23' });
  assert.deepStrictEqual(result, expected);
});

test('frontend_api_bridge: generateSocialPost calls POST /api/copilot/sos with { tone, date } JSON body', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const expected = { caption: 'Fresh croissants waiting on Beacon Hill!' };
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse(expected));
  const client = createApiClient('', fetchImpl);

  const result = await client.generateSocialPost('warm', '2026-11-23');

  assert.equal(calls[0].url, '/api/copilot/sos');
  assert.equal(calls[0].options?.method?.toUpperCase(), 'POST');
  assert.match(getHeader(calls[0].options?.headers, 'content-type') ?? '', /^application\/json/i);
  assert.deepStrictEqual(parseJsonBody(calls[0].options), { tone: 'warm', date: '2026-11-23' });
  assert.deepStrictEqual(result, expected);
});

test('frontend_api_bridge: getChatStatus calls GET /api/chat/status and returns JSON', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const expected = { configured: true, provider: 'openai' };
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse(expected));
  const client = createApiClient('', fetchImpl);

  const result = await client.getChatStatus();

  assert.equal(calls[0].url, '/api/chat/status');
  assert.equal((calls[0].options?.method ?? 'GET').toUpperCase(), 'GET');
  assert.deepStrictEqual(result, expected);
});

test('frontend_api_bridge: saveChatConfig calls POST /api/chat/config with { apiKey, provider } JSON body', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const expected = { saved: true, provider: 'anthropic' };
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse(expected));
  const client = createApiClient('', fetchImpl);

  const result = await client.saveChatConfig('sk-secret-123', 'anthropic');

  assert.equal(calls[0].url, '/api/chat/config');
  assert.equal(calls[0].options?.method?.toUpperCase(), 'POST');
  assert.match(getHeader(calls[0].options?.headers, 'content-type') ?? '', /^application\/json/i);
  assert.deepStrictEqual(parseJsonBody(calls[0].options), {
    apiKey: 'sk-secret-123',
    provider: 'anthropic',
  });
  assert.deepStrictEqual(result, expected);
});

test('frontend_api_bridge: sendChatMessage calls POST /api/chat with { message, history, apiKey } JSON body', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const payload = {
    message: 'Quelle promotion lancer ce soir ?',
    history: [{ role: 'user', content: 'Bonjour' }],
    apiKey: 'sk-chat-456',
  };
  const expected = { reply: 'Proposez -20% sur les viennoiseries après 17h.' };
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse(expected));
  const client = createApiClient('', fetchImpl);

  const result = await client.sendChatMessage(payload);

  assert.equal(calls[0].url, '/api/chat');
  assert.equal(calls[0].options?.method?.toUpperCase(), 'POST');
  assert.match(getHeader(calls[0].options?.headers, 'content-type') ?? '', /^application\/json/i);
  assert.deepStrictEqual(parseJsonBody(calls[0].options), {
    message: 'Quelle promotion lancer ce soir ?',
    history: [{ role: 'user', content: 'Bonjour' }],
    apiKey: 'sk-chat-456',
  });
  assert.deepStrictEqual(result, expected);
});

test('frontend_api_bridge: throws normalized Error with status and data on 4xx JSON error response', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const errorPayload = { error: 'Validation failed', field: 'price' };
  const { fetchImpl } = createMockFetch(() => jsonResponse(errorPayload, 400));
  const client = createApiClient('', fetchImpl);

  await assert.rejects(
    () => client.createProduct({ name: 'Bad' }),
    (err: unknown) => {
      assert.ok(err instanceof Error, 'Thrown error must be an instance of Error');
      const apiErr = err as Error & { status?: number; data?: unknown };
      assert.equal(apiErr.status, 400);
      assert.deepStrictEqual(apiErr.data, errorPayload);
      assert.ok(apiErr.message.length > 0, 'Error message must be non-empty');
      return true;
    },
  );
});

test('frontend_api_bridge: throws normalized Error with status and data on 5xx JSON error response', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const errorPayload = { error: 'Database unavailable' };
  const { fetchImpl } = createMockFetch(() => jsonResponse(errorPayload, 500));
  const client = createApiClient('', fetchImpl);

  await assert.rejects(
    () => client.getProducts(),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      const apiErr = err as Error & { status?: number; data?: unknown };
      assert.equal(apiErr.status, 500);
      assert.deepStrictEqual(apiErr.data, errorPayload);
      return true;
    },
  );
});

test('frontend_api_bridge: throws normalized Error with status and data on non-JSON error response', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const { fetchImpl } = createMockFetch(
    () =>
      new Response('Bad Gateway', {
        status: 502,
        headers: { 'content-type': 'text/plain' },
      }),
  );
  const client = createApiClient('', fetchImpl);

  await assert.rejects(
    () => client.getSales(),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      const apiErr = err as Error & { status?: number; data?: unknown };
      assert.equal(apiErr.status, 502);
      assert.ok('data' in apiErr, 'Normalized error must expose .data property');
      assert.ok(apiErr.message.length > 0);
      return true;
    },
  );
});

test('frontend_api_bridge: handles 204 No Content 2xx response without JSON parse failure', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const { fetchImpl } = createMockFetch(() => new Response(null, { status: 204 }));
  const client = createApiClient('', fetchImpl);

  const result = await client.deleteProduct(7);
  assert.ok(result === null || result === undefined);
});
