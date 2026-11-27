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

function withMockLocalStorage(locale: string | null, fn: () => void): void {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const store = new Map<string, string>();
  if (locale !== null) {
    store.set('shopiq_lang', locale);
  }
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  });
  try {
    fn();
  } finally {
    if (descriptor) {
      Object.defineProperty(globalThis, 'localStorage', descriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
}

// ============================================================================
// 1) public/js/i18n.js — New keys, EN leak fixes, parity, and DB translators
// ============================================================================

test('i18n.js defines shell.logout in fr ("Déconnexion") and en ("Log out")', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  assert.equal(getNestedValue(i18n.TRANSLATIONS.fr, 'shell.logout'), 'Déconnexion');
  assert.equal(getNestedValue(i18n.TRANSLATIONS.en, 'shell.logout'), 'Log out');
  assert.equal(i18n.t('shell.logout', {}, 'fr'), 'Déconnexion');
  assert.equal(i18n.t('shell.logout', {}, 'en'), 'Log out');
});

test('i18n.js fixes EN leak in sales.csvSub using English column names (date, product, quantity, total)', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  const enCsvSub = getNestedValue(i18n.TRANSLATIONS.en, 'sales.csvSub');
  assert.equal(typeof enCsvSub, 'string');
  assert.equal((enCsvSub as string).includes('date, product, quantity, total'), true);
  assert.equal(/\b(produit|quantite)\b/i.test(enCsvSub as string), false);

  const frCsvSub = getNestedValue(i18n.TRANSLATIONS.fr, 'sales.csvSub');
  assert.equal(typeof frCsvSub, 'string');
  assert.equal((frCsvSub as string).includes('date, produit, quantite, total'), true);
});

test('i18n.js defines auth.productCostPlaceholder in both fr and en', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  const frVal = getNestedValue(i18n.TRANSLATIONS.fr, 'auth.productCostPlaceholder');
  const enVal = getNestedValue(i18n.TRANSLATIONS.en, 'auth.productCostPlaceholder');

  assert.equal(typeof frVal === 'string' && frVal.trim().length > 0, true);
  assert.equal(typeof enVal === 'string' && enVal.trim().length > 0, true);
  assert.equal(i18n.t('auth.productCostPlaceholder', {}, 'fr'), frVal);
  assert.equal(i18n.t('auth.productCostPlaceholder', {}, 'en'), enVal);
});

test('i18n.js defines auth.productThresholdPlaceholder in both fr and en', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  const frVal = getNestedValue(i18n.TRANSLATIONS.fr, 'auth.productThresholdPlaceholder');
  const enVal = getNestedValue(i18n.TRANSLATIONS.en, 'auth.productThresholdPlaceholder');

  assert.equal(typeof frVal === 'string' && frVal.trim().length > 0, true);
  assert.equal(typeof enVal === 'string' && enVal.trim().length > 0, true);
  assert.equal(i18n.t('auth.productThresholdPlaceholder', {}, 'fr'), frVal);
  assert.equal(i18n.t('auth.productThresholdPlaceholder', {}, 'en'), enVal);
});

test('i18n.js sets catalog.modalCostLabel to "Prix d\'achat ($)" in fr and "Purchase price ($)" in en', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  assert.equal(getNestedValue(i18n.TRANSLATIONS.fr, 'catalog.modalCostLabel'), "Prix d'achat ($)");
  assert.equal(getNestedValue(i18n.TRANSLATIONS.en, 'catalog.modalCostLabel'), 'Purchase price ($)');
  assert.equal(i18n.t('catalog.modalCostLabel', {}, 'fr'), "Prix d'achat ($)");
  assert.equal(i18n.t('catalog.modalCostLabel', {}, 'en'), 'Purchase price ($)');
});

test('i18n.js defines catalog.suggestedCostHint in both fr and en', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  const frVal = getNestedValue(i18n.TRANSLATIONS.fr, 'catalog.suggestedCostHint');
  const enVal = getNestedValue(i18n.TRANSLATIONS.en, 'catalog.suggestedCostHint');

  assert.equal(typeof frVal === 'string' && frVal.trim().length > 0, true);
  assert.equal(typeof enVal === 'string' && enVal.trim().length > 0, true);
  assert.equal(i18n.t('catalog.suggestedCostHint', {}, 'fr'), frVal);
  assert.equal(i18n.t('catalog.suggestedCostHint', {}, 'en'), enVal);
});

test('i18n.js defines catalog.editBtn in both fr and en', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  const frVal = getNestedValue(i18n.TRANSLATIONS.fr, 'catalog.editBtn');
  const enVal = getNestedValue(i18n.TRANSLATIONS.en, 'catalog.editBtn');

  assert.equal(typeof frVal === 'string' && frVal.trim().length > 0, true);
  assert.equal(typeof enVal === 'string' && enVal.trim().length > 0, true);
  assert.equal(i18n.t('catalog.editBtn', {}, 'fr'), frVal);
  assert.equal(i18n.t('catalog.editBtn', {}, 'en'), enVal);
});

test('i18n.js defines catalog.modalEditTitle in both fr and en', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  const frVal = getNestedValue(i18n.TRANSLATIONS.fr, 'catalog.modalEditTitle');
  const enVal = getNestedValue(i18n.TRANSLATIONS.en, 'catalog.modalEditTitle');

  assert.equal(typeof frVal === 'string' && frVal.trim().length > 0, true);
  assert.equal(typeof enVal === 'string' && enVal.trim().length > 0, true);
  assert.equal(i18n.t('catalog.modalEditTitle', {}, 'fr'), frVal);
  assert.equal(i18n.t('catalog.modalEditTitle', {}, 'en'), enVal);
});

test('i18n.js defines catalog.modalEditSubmitBtn in both fr and en', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  const frVal = getNestedValue(i18n.TRANSLATIONS.fr, 'catalog.modalEditSubmitBtn');
  const enVal = getNestedValue(i18n.TRANSLATIONS.en, 'catalog.modalEditSubmitBtn');

  assert.equal(typeof frVal === 'string' && frVal.trim().length > 0, true);
  assert.equal(typeof enVal === 'string' && enVal.trim().length > 0, true);
  assert.equal(i18n.t('catalog.modalEditSubmitBtn', {}, 'fr'), frVal);
  assert.equal(i18n.t('catalog.modalEditSubmitBtn', {}, 'en'), enVal);
});

test('i18n.js defines catalog.costLine in both fr and en', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  const frVal = getNestedValue(i18n.TRANSLATIONS.fr, 'catalog.costLine');
  const enVal = getNestedValue(i18n.TRANSLATIONS.en, 'catalog.costLine');

  assert.equal(typeof frVal === 'string' && frVal.trim().length > 0, true);
  assert.equal(typeof enVal === 'string' && enVal.trim().length > 0, true);
  assert.equal(i18n.t('catalog.costLine', {}, 'fr'), frVal);
  assert.equal(i18n.t('catalog.costLine', {}, 'en'), enVal);
});

test('i18n.js defines catalog.toastUpdated in both fr and en', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  const frVal = getNestedValue(i18n.TRANSLATIONS.fr, 'catalog.toastUpdated');
  const enVal = getNestedValue(i18n.TRANSLATIONS.en, 'catalog.toastUpdated');

  assert.equal(typeof frVal === 'string' && frVal.trim().length > 0, true);
  assert.equal(typeof enVal === 'string' && enVal.trim().length > 0, true);
  assert.equal(i18n.t('catalog.toastUpdated', {}, 'fr'), frVal);
  assert.equal(i18n.t('catalog.toastUpdated', {}, 'en'), enVal);
});

test('i18n.js defines catalog.toastUpdateError in both fr and en', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  const frVal = getNestedValue(i18n.TRANSLATIONS.fr, 'catalog.toastUpdateError');
  const enVal = getNestedValue(i18n.TRANSLATIONS.en, 'catalog.toastUpdateError');

  assert.equal(typeof frVal === 'string' && frVal.trim().length > 0, true);
  assert.equal(typeof enVal === 'string' && enVal.trim().length > 0, true);
  assert.equal(i18n.t('catalog.toastUpdateError', {}, 'fr'), frVal);
  assert.equal(i18n.t('catalog.toastUpdateError', {}, 'en'), enVal);
});

test('i18n.js maintains strict 1:1 FR/EN key parity across TRANSLATIONS.fr and TRANSLATIONS.en', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  const frFlat = flattenTranslations(i18n.TRANSLATIONS.fr);
  const enFlat = flattenTranslations(i18n.TRANSLATIONS.en);

  const frKeys = Object.keys(frFlat).sort();
  const enKeys = Object.keys(enFlat).sort();

  assert.deepEqual(
    frKeys.filter((k) => !(k in enFlat)),
    [],
    'Every key in TRANSLATIONS.fr must exist in TRANSLATIONS.en',
  );
  assert.deepEqual(
    enKeys.filter((k) => !(k in frFlat)),
    [],
    'Every key in TRANSLATIONS.en must exist in TRANSLATIONS.fr',
  );

  for (const key of frKeys) {
    assert.equal(
      typeof frFlat[key] === 'string' && (frFlat[key] as string).trim().length > 0,
      true,
      `TRANSLATIONS.fr.${key} must be a non-empty string`,
    );
    assert.equal(
      typeof enFlat[key] === 'string' && (enFlat[key] as string).trim().length > 0,
      true,
      `TRANSLATIONS.en.${key} must be a non-empty string`,
    );
  }
});

test('i18n.js exports translateCategory mapping stored DB categories to en and fr', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  assert.equal(typeof i18n.translateCategory, 'function');

  const cases: Array<[string, string, string]> = [
    ['Boissons Chaudes', 'Boissons Chaudes', 'Hot Drinks'],
    ['Pâtisserie', 'Pâtisserie', 'Pastry'],
    ['Snacks Sucrés', 'Snacks Sucrés', 'Sweet Snacks'],
    ['Salé', 'Salé', 'Savory'],
    ['Épicerie & Cadeaux', 'Épicerie & Cadeaux', 'Grocery & Gifts'],
  ];

  for (const [dbVal, expectedFr, expectedEn] of cases) {
    assert.equal(i18n.translateCategory(dbVal, 'fr'), expectedFr);
    assert.equal(i18n.translateCategory(dbVal, 'en'), expectedEn);
  }
});

test('i18n.js translateCategory falls back gracefully for unknown values and defaults to active locale', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  assert.equal(typeof i18n.translateCategory, 'function');
  assert.equal(i18n.translateCategory('Artisan Cheese', 'en'), 'Artisan Cheese');
  assert.equal(i18n.translateCategory('Artisan Cheese', 'fr'), 'Artisan Cheese');
  assert.equal(i18n.translateCategory('', 'en'), '');

  withMockLocalStorage('en', () => {
    assert.equal(i18n.translateCategory('Boissons Chaudes'), 'Hot Drinks');
  });
});

test('i18n.js exports translateSensitivity mapping stored DB sensitivities to en and fr', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  assert.equal(typeof i18n.translateSensitivity, 'function');

  const cases: Array<[string, string, string]> = [
    ['Neutre', 'Neutre', 'Neutral'],
    ['Froid', 'Froid', 'Cold'],
    ['Chaud', 'Chaud', 'Hot'],
    ['Pluie', 'Pluie', 'Rain'],
  ];

  for (const [dbVal, expectedFr, expectedEn] of cases) {
    assert.equal(i18n.translateSensitivity(dbVal, 'fr'), expectedFr);
    assert.equal(i18n.translateSensitivity(dbVal, 'en'), expectedEn);
  }
});

test('i18n.js translateSensitivity falls back gracefully for unknown values and defaults to active locale', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  assert.equal(typeof i18n.translateSensitivity, 'function');
  assert.equal(i18n.translateSensitivity('Windy', 'en'), 'Windy');
  assert.equal(i18n.translateSensitivity('Windy', 'fr'), 'Windy');
  assert.equal(i18n.translateSensitivity('', 'en'), '');

  withMockLocalStorage('en', () => {
    assert.equal(i18n.translateSensitivity('Froid'), 'Cold');
  });
});

test('i18n.js exports translateActivity mapping stored DB activities to en and fr', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  assert.equal(typeof i18n.translateActivity, 'function');

  const frenchStoredActivities = [
    'Crêpes, Gaufres & Boissons Chaudes',
    'Café Artisanal & Pâtisseries',
    'Boutique & Cadeaux locaux',
  ];

  for (const activity of frenchStoredActivities) {
    const frResult = i18n.translateActivity(activity, 'fr');
    const enResult = i18n.translateActivity(activity, 'en');

    assert.equal(typeof frResult === 'string' && frResult.trim().length > 0, true);
    assert.equal(typeof enResult === 'string' && enResult.trim().length > 0, true);
    assert.notEqual(
      enResult,
      activity,
      `translateActivity("${activity}", "en") must translate the French DB string into English`,
    );
  }

  const truckFr = i18n.translateActivity('Food Truck Street Food', 'fr');
  const truckEn = i18n.translateActivity('Food Truck Street Food', 'en');
  assert.equal(typeof truckFr === 'string' && truckFr.trim().length > 0, true);
  assert.equal(typeof truckEn === 'string' && truckEn.trim().length > 0, true);
});

test('i18n.js translateActivity falls back gracefully for unknown values and defaults to active locale', async () => {
  const i18n = await import(I18N_MODULE_PATH);

  assert.equal(typeof i18n.translateActivity, 'function');
  assert.equal(i18n.translateActivity('Vinyl & Bookshop', 'en'), 'Vinyl & Bookshop');
  assert.equal(i18n.translateActivity('Vinyl & Bookshop', 'fr'), 'Vinyl & Bookshop');
  assert.equal(i18n.translateActivity('', 'en'), '');

  withMockLocalStorage('en', () => {
    const enResult = i18n.translateActivity('Crêpes, Gaufres & Boissons Chaudes');
    assert.equal(typeof enResult === 'string' && enResult.trim().length > 0, true);
    assert.notEqual(enResult, 'Crêpes, Gaufres & Boissons Chaudes');
  });
});

// ============================================================================
// 2) public/js/api.js — getContext(date, lang) query forwarding
// ============================================================================

test('api.js createApiClient().getContext(date, lang) forwards both date and lang query parameters', async () => {
  const api = await import(API_MODULE_PATH);
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse({ ok: true }, 200));
  const client = api.createApiClient('', fetchImpl);

  await client.getContext('2026-11-17', 'en');
  assert.equal(calls[0].url, '/api/context?date=2026-11-17&lang=en');
  assert.equal((calls[0].options?.method ?? 'GET').toUpperCase(), 'GET');
  assert.equal(calls[0].options?.credentials, 'same-origin');

  await client.getContext('2026-11-17', 'fr');
  assert.equal(calls[1].url, '/api/context?date=2026-11-17&lang=fr');
});

test('api.js createApiClient().getContext(undefined, lang) forwards ?lang=en|fr when date is omitted', async () => {
  const api = await import(API_MODULE_PATH);
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse({ ok: true }, 200));
  const client = api.createApiClient('https://shop.local', fetchImpl);

  await client.getContext(undefined, 'en');
  assert.equal(calls[0].url, 'https://shop.local/api/context?lang=en');

  await client.getContext('', 'fr');
  assert.equal(calls[1].url, 'https://shop.local/api/context?lang=fr');
});

test('api.js createApiClient().getContext handles omitted lang and omitted date cleanly', async () => {
  const api = await import(API_MODULE_PATH);
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse({ ok: true }, 200));
  const client = api.createApiClient('', fetchImpl);

  await client.getContext('2026-11-17');
  assert.equal(calls[0].url, '/api/context?date=2026-11-17');

  await client.getContext();
  assert.equal(calls[1].url, '/api/context');
});

test('api.js default export getContext(date, lang) forwards date and lang to /api/context', async () => {
  const api = await import(API_MODULE_PATH);
  const originalFetch = globalThis.fetch;
  const { fetchImpl, calls } = createMockFetch(() => jsonResponse({ ok: true }, 200));

  globalThis.fetch = fetchImpl as typeof fetch;
  try {
    await api.getContext('2026-11-17', 'en');
    await api.getContext(undefined, 'fr');

    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, '/api/context?date=2026-11-17&lang=en');
    assert.equal(calls[0].options?.credentials, 'same-origin');
    assert.equal(calls[1].url, '/api/context?lang=fr');
    assert.equal(calls[1].options?.credentials, 'same-origin');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('api.js getContext(date, lang) rejects with ApiError on non-OK HTTP response', async () => {
  const api = await import(API_MODULE_PATH);
  const { fetchImpl } = createMockFetch(() =>
    jsonResponse({ error: 'Context unavailable' }, 503),
  );
  const client = api.createApiClient('', fetchImpl);

  await assert.rejects(
    () => client.getContext('2026-11-17', 'en'),
    (err: unknown) =>
      err instanceof api.ApiError &&
      err.status === 503 &&
      err.message === 'Context unavailable',
  );
});
