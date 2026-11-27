import test from 'node:test';
import assert from 'node:assert/strict';

const API_MODULE_PATH = '../public/js/api.js';
const I18N_MODULE_PATH = '../public/js/i18n.js';

interface RecordedCall {
  url: string;
  options: RequestInit | undefined;
}

function createMockFetch(
  responseFactory: (url: string, options?: RequestInit) => Response,
) {
  const calls: RecordedCall[] = [];
  const fetchImpl = async (
    url: string | URL | Request,
    options?: RequestInit,
  ): Promise<Response> => {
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

function parseJsonBody(options: RequestInit | undefined): Record<string, unknown> {
  assert.equal(typeof options?.body, 'string', 'Request body must be a JSON string');
  return JSON.parse(options.body as string) as Record<string, unknown>;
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

function flattenTranslations(
  node: unknown,
  prefix = '',
): Record<string, unknown> {
  const flat: Record<string, unknown> = {};
  if (node === null || typeof node !== 'object' || Array.isArray(node)) {
    if (prefix) flat[prefix] = node;
    return flat;
  }
  const entries = Object.entries(node as Record<string, unknown>);
  if (entries.length === 0 && prefix) {
    flat[prefix] = node;
    return flat;
  }
  for (const [key, value] of entries) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(flat, flattenTranslations(value, fullKey));
    } else {
      flat[fullKey] = value;
    }
  }
  return flat;
}

function getNestedValue(obj: Record<string, unknown>, dottedKey: string): unknown {
  return dottedKey.split('.').reduce<unknown>((acc, segment) => {
    if (acc !== null && typeof acc === 'object' && segment in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[segment];
    }
    return undefined;
  }, obj);
}

test('api.js exports ApiError, createApiClient, and top-level auth/copilot/chat named functions', async () => {
  const api = await import(API_MODULE_PATH);

  assert.equal(typeof api.ApiError, 'function');
  assert.equal(typeof api.createApiClient, 'function');
  for (const fnName of [
    'register',
    'login',
    'logout',
    'getMe',
    'generateCopilot',
    'generateSocialPost',
    'sendChatMessage',
  ]) {
    assert.equal(
      typeof api[fnName],
      'function',
      `Expected top-level named export ${fnName} in public/js/api.js`,
    );
  }

  // Failure mode: ApiError preserves status and error message on construction
  const err = new api.ApiError('Unauthorized', 401, { error: 'Unauthorized' });
  assert.equal(err instanceof Error, true);
  assert.equal(err.status, 401);
  assert.equal(err.message, 'Unauthorized');
});

test('api.js register, login, logout, and getMe send expected requests with credentials: same-origin and handle HTTP errors', async () => {
  const api = await import(API_MODULE_PATH);
  const { fetchImpl, calls } = createMockFetch((url) => {
    if (url.endsWith('/api/auth/register')) {
      return jsonResponse({ user: { id: 1, email: 'owner@shop.test' } }, 201);
    }
    if (url.endsWith('/api/auth/login')) {
      return jsonResponse({ user: { id: 1, email: 'owner@shop.test' } }, 200);
    }
    if (url.endsWith('/api/auth/logout')) {
      return jsonResponse({ ok: true }, 200);
    }
    if (url.endsWith('/api/auth/me')) {
      return jsonResponse({ user: { id: 1, email: 'owner@shop.test' } }, 200);
    }
    return jsonResponse({ error: 'Not found' }, 404);
  });

  const client = api.createApiClient('https://shop.local', fetchImpl);

  const regRes = await client.register({
    email: 'owner@shop.test',
    password: 'password123',
    owner_name: 'Owner Name',
  });
  assert.equal(regRes.user.email, 'owner@shop.test');
  assert.equal(calls[0].url, 'https://shop.local/api/auth/register');
  assert.equal(calls[0].options?.method?.toUpperCase(), 'POST');
  assert.equal(calls[0].options?.credentials, 'same-origin');
  assert.match(getHeader(calls[0].options?.headers, 'content-type') ?? '', /application\/json/i);
  assert.deepEqual(parseJsonBody(calls[0].options), {
    email: 'owner@shop.test',
    password: 'password123',
    owner_name: 'Owner Name',
  });

  const loginRes = await client.login({
    email: 'owner@shop.test',
    password: 'password123',
  });
  assert.equal(loginRes.user.id, 1);
  assert.equal(calls[1].url, 'https://shop.local/api/auth/login');
  assert.equal(calls[1].options?.method?.toUpperCase(), 'POST');
  assert.equal(calls[1].options?.credentials, 'same-origin');
  assert.deepEqual(parseJsonBody(calls[1].options), {
    email: 'owner@shop.test',
    password: 'password123',
  });

  const logoutRes = await client.logout();
  assert.equal(logoutRes.ok, true);
  assert.equal(calls[2].url, 'https://shop.local/api/auth/logout');
  assert.equal(calls[2].options?.method?.toUpperCase(), 'POST');
  assert.equal(calls[2].options?.credentials, 'same-origin');

  const meRes = await client.getMe();
  assert.equal(meRes.user.email, 'owner@shop.test');
  assert.equal(calls[3].url, 'https://shop.local/api/auth/me');
  assert.equal((calls[3].options?.method ?? 'GET').toUpperCase(), 'GET');
  assert.equal(calls[3].options?.credentials, 'same-origin');

  // Failure modes: 409 on register, 401 on login and getMe throw ApiError
  const failingFetch = createMockFetch((url) => {
    if (url.endsWith('/api/auth/register')) {
      return jsonResponse({ error: 'Email already exists' }, 409);
    }
    return jsonResponse({ message: 'Invalid credentials' }, 401);
  });
  const failingClient = api.createApiClient('', failingFetch.fetchImpl);

  await assert.rejects(
    () =>
      failingClient.register({
        email: 'dup@shop.test',
        password: 'password123',
        owner_name: 'Dup Owner',
      }),
    (err: unknown) =>
      err instanceof api.ApiError &&
      err.status === 409 &&
      err.message === 'Email already exists',
  );

  await assert.rejects(
    () => failingClient.login({ email: 'bad@shop.test', password: 'wrong' }),
    (err: unknown) =>
      err instanceof api.ApiError &&
      err.status === 401 &&
      err.message === 'Invalid credentials',
  );

  await assert.rejects(
    () => failingClient.getMe(),
    (err: unknown) => err instanceof api.ApiError && err.status === 401,
  );
});

test('api.js top-level named auth exports pass credentials: same-origin and delegate to auth endpoints', async () => {
  const api = await import(API_MODULE_PATH);
  const originalFetch = globalThis.fetch;
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse({ ok: true }, 200));

  globalThis.fetch = fetchImpl as typeof fetch;
  try {
    await api.register({
      email: 'named@shop.test',
      password: 'password123',
      owner_name: 'Named User',
    });
    await api.login({ email: 'named@shop.test', password: 'password123' });
    await api.logout();
    await api.getMe();

    assert.equal(calls.length, 4);
    assert.equal(calls[0].url, '/api/auth/register');
    assert.equal(calls[1].url, '/api/auth/login');
    assert.equal(calls[2].url, '/api/auth/logout');
    assert.equal(calls[3].url, '/api/auth/me');
    for (const call of calls) {
      assert.equal(call.options?.credentials, 'same-origin');
    }

    // Failure mode: top-level named export rejects with ApiError on non-OK HTTP status
    globalThis.fetch = (async () =>
      jsonResponse({ error: 'Authentication required' }, 401)) as typeof fetch;
    await assert.rejects(
      () => api.getMe(),
      (err: unknown) =>
        err instanceof api.ApiError &&
        err.status === 401 &&
        err.message === 'Authentication required',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('api.js generateCopilot, generateSocialPost, and sendChatMessage forward lang and credentials: same-origin', async () => {
  const api = await import(API_MODULE_PATH);
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse({ ok: true }, 200));
  const client = api.createApiClient('', fetchImpl);

  await client.generateCopilot('2026-11-27', 'en');
  assert.equal(calls[0].url, '/api/copilot/generate');
  assert.equal(calls[0].options?.method?.toUpperCase(), 'POST');
  assert.equal(calls[0].options?.credentials, 'same-origin');
  assert.deepEqual(parseJsonBody(calls[0].options), {
    date: '2026-11-27',
    lang: 'en',
  });

  await client.generateCopilot('2026-11-27');
  assert.equal(calls[1].url, '/api/copilot/generate');
  assert.equal(calls[1].options?.credentials, 'same-origin');
  const omittedLangBody = parseJsonBody(calls[1].options);
  assert.equal(omittedLangBody.date, '2026-11-27');
  assert.equal(
    Object.keys(omittedLangBody).every((k) => k === 'date' || k === 'lang'),
    true,
  );

  await client.generateSocialPost('warm', '2026-11-27', 'en');
  assert.equal(calls[2].url, '/api/copilot/sos');
  assert.equal(calls[2].options?.method?.toUpperCase(), 'POST');
  assert.equal(calls[2].options?.credentials, 'same-origin');
  assert.deepEqual(parseJsonBody(calls[2].options), {
    tone: 'warm',
    date: '2026-11-27',
    lang: 'en',
  });

  await client.sendChatMessage({
    message: 'How are sales today?',
    date: '2026-11-27',
    lang: 'en',
  });
  assert.equal(calls[3].url, '/api/chat');
  assert.equal(calls[3].options?.method?.toUpperCase(), 'POST');
  assert.equal(calls[3].options?.credentials, 'same-origin');
  assert.deepEqual(parseJsonBody(calls[3].options), {
    message: 'How are sales today?',
    date: '2026-11-27',
    lang: 'en',
  });

  // Failure mode: error responses on AI endpoints throw ApiError with status & message
  const failingFetch = createMockFetch(() =>
    jsonResponse({ error: 'Copilot unavailable' }, 503),
  );
  const failingClient = api.createApiClient('', failingFetch.fetchImpl);
  await assert.rejects(
    () => failingClient.generateCopilot('2026-11-27', 'fr'),
    (err: unknown) =>
      err instanceof api.ApiError &&
      err.status === 503 &&
      err.message === 'Copilot unavailable',
  );
  await assert.rejects(
    () => failingClient.generateSocialPost('warm', '2026-11-27', 'fr'),
    (err: unknown) =>
      err instanceof api.ApiError &&
      err.status === 503 &&
      err.message === 'Copilot unavailable',
  );
  await assert.rejects(
    () => failingClient.sendChatMessage({ message: 'Hi', lang: 'fr' }),
    (err: unknown) =>
      err instanceof api.ApiError &&
      err.status === 503 &&
      err.message === 'Copilot unavailable',
  );
});

test('api.js passes credentials: same-origin on existing REST client endpoints too', async () => {
  const api = await import(API_MODULE_PATH);
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse({ items: [] }, 200));
  const client = api.createApiClient('', fetchImpl);

  await client.getOnboardingStatus();
  await client.getContext('2026-11-27');
  await client.getProducts();
  await client.getSales('2026-11-27');

  assert.equal(calls.length, 4);
  for (const call of calls) {
    assert.equal(
      call.options?.credentials,
      'same-origin',
      `Expected credentials: 'same-origin' for ${call.url}`,
    );
  }

  // Failure mode: non-JSON error payload still throws ApiError with HTTP status
  const badFetch = createMockFetch(
    () => new Response('Gateway Timeout', { status: 504 }),
  );
  const badClient = api.createApiClient('', badFetch.fetchImpl);
  await assert.rejects(
    () => badClient.getProducts(),
    (err: unknown) =>
      err instanceof api.ApiError &&
      err.status === 504 &&
      typeof err.message === 'string' &&
      err.message.length > 0,
  );
});

test('i18n.js TRANSLATIONS.fr and TRANSLATIONS.en have strict 1:1 key parity with non-empty string leaves', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  assert.ok(i18n.TRANSLATIONS?.fr && typeof i18n.TRANSLATIONS.fr === 'object');
  assert.ok(i18n.TRANSLATIONS?.en && typeof i18n.TRANSLATIONS.en === 'object');

  const frFlat = flattenTranslations(i18n.TRANSLATIONS.fr);
  const enFlat = flattenTranslations(i18n.TRANSLATIONS.en);

  const frKeys = Object.keys(frFlat).sort();
  const enKeys = Object.keys(enFlat).sort();

  assert.ok(frKeys.length > 0, 'FR translations must not be empty');
  assert.ok(enKeys.length > 0, 'EN translations must not be empty');

  const missingInEn = frKeys.filter((k) => !(k in enFlat));
  const missingInFr = enKeys.filter((k) => !(k in frFlat));

  assert.deepEqual(
    missingInEn,
    [],
    `Keys present in TRANSLATIONS.fr but missing in TRANSLATIONS.en: ${missingInEn.join(', ')}`,
  );
  assert.deepEqual(
    missingInFr,
    [],
    `Keys present in TRANSLATIONS.en but missing in TRANSLATIONS.fr: ${missingInFr.join(', ')}`,
  );

  for (const key of frKeys) {
    const frVal = frFlat[key];
    const enVal = enFlat[key];
    assert.equal(
      typeof frVal === 'string' && frVal.trim().length > 0,
      true,
      `TRANSLATIONS.fr.${key} must be a non-empty string`,
    );
    assert.equal(
      typeof enVal === 'string' && enVal.trim().length > 0,
      true,
      `TRANSLATIONS.en.${key} must be a non-empty string`,
    );
  }

  // Failure mode: unknown translation key does not crash and falls back to the key itself
  assert.equal(i18n.t('nonexistent.section.missingKey', {}, 'en'), 'nonexistent.section.missingKey');
});

test('i18n.js includes all required new auth, dashboard, and social keys in both fr and en', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  const requiredNewKeys = [
    'auth.errorEmailExists',
    'auth.errorPasswordMin',
    'auth.errorInvalidLogin',
    'auth.errorNameRequired',
    'auth.previewEmptyShop',
    'auth.previewEmptyMeta',
    'auth.previewProductsZero',
    'auth.step3OptionalHint',
    'dashboard.weeklyEmptyText',
    'social.emptyCatalogMessage',
  ];

  for (const key of requiredNewKeys) {
    const frVal = getNestedValue(i18n.TRANSLATIONS.fr, key);
    const enVal = getNestedValue(i18n.TRANSLATIONS.en, key);

    assert.equal(
      typeof frVal === 'string' && frVal.trim().length > 0,
      true,
      `Missing or empty fr translation for ${key}`,
    );
    assert.equal(
      typeof enVal === 'string' && enVal.trim().length > 0,
      true,
      `Missing or empty en translation for ${key}`,
    );

    // Contract check with t(): resolved value must match dictionary, not return the raw key
    assert.equal(i18n.t(key, {}, 'fr'), frVal);
    assert.equal(i18n.t(key, {}, 'en'), enVal);
    assert.notEqual(i18n.t(key, {}, 'fr'), key);
    assert.notEqual(i18n.t(key, {}, 'en'), key);
  }
});

test('i18n.js auth placeholders are neutral and contain no fake personal/demo strings in fr or en', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  const placeholderKeys = [
    'auth.ownerNamePlaceholder',
    'auth.ownerEmailPlaceholder',
    'auth.shopNamePlaceholder',
    'auth.instagramPlaceholder',
  ];

  const forbiddenSubstrings = [
    'camille laurent',
    'le chalet gourmand',
    'camille@',
    'chaletgourmand',
  ];

  for (const locale of ['fr', 'en'] as const) {
    for (const key of placeholderKeys) {
      const value = getNestedValue(i18n.TRANSLATIONS[locale], key);
      assert.equal(
        typeof value === 'string' && value.trim().length > 0,
        true,
        `Placeholder ${locale}.${key} must be a non-empty string`,
      );
      const lower = (value as string).toLowerCase();
      for (const forbidden of forbiddenSubstrings) {
        assert.equal(
          lower.includes(forbidden),
          false,
          `Placeholder ${locale}.${key} ("${value}") must not contain "${forbidden}"`,
        );
      }
    }
  }
});
