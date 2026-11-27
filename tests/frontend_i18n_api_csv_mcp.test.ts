import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { TRANSLATIONS, t } from '../public/js/i18n.js';
import * as apiModule from '../public/js/api.js';

const { ApiError, createApiClient } = apiModule;

function collectLeafKeys(node, prefix = '') {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) {
    return [prefix];
  }
  const keys = [];
  for (const key of Object.keys(node).sort()) {
    const path = prefix ? `${prefix}.${key}` : key;
    const value = node[key];
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      keys.push(...collectLeafKeys(value, path));
    } else {
      keys.push(path);
    }
  }
  return keys;
}

function getByPath(obj, dotPath) {
  return dotPath.split('.').reduce((acc, part) => (acc && typeof acc === 'object' ? acc[part] : undefined), obj);
}

describe('public/js/i18n.js — CSV template, stock import, and 7-tool MCP strings', () => {
  it('maintains strict 1:1 key parity between TRANSLATIONS.fr and TRANSLATIONS.en', () => {
    const frKeys = collectLeafKeys(TRANSLATIONS.fr);
    const enKeys = collectLeafKeys(TRANSLATIONS.en);

    const missingInEn = frKeys.filter((k) => !enKeys.includes(k));
    const missingInFr = enKeys.filter((k) => !frKeys.includes(k));

    assert.deepEqual(missingInEn, [], `Keys present in fr but missing in en: ${missingInEn.join(', ')}`);
    assert.deepEqual(missingInFr, [], `Keys present in en but missing in fr: ${missingInFr.join(', ')}`);
    assert.deepEqual(frKeys, enKeys);
  });

  const requiredKeys = [
    { key: 'sales.csvDownloadTemplateBtn', placeholders: [] },
    { key: 'sales.toastTemplateDownloaded', placeholders: ['count'] },
    { key: 'sales.toastTemplateError', placeholders: [] },
    { key: 'sales.toastImportedWithStock', placeholders: ['count', 'applied'] },
    { key: 'sales.toastImportedWithIgnored', placeholders: ['count', 'applied', 'ignored'] },
    { key: 'copilot.toastInventoryUpdated', placeholders: [] },
  ];

  for (const { key, placeholders } of requiredKeys) {
    it(`defines non-empty localized FR and EN strings for ${key}`, () => {
      const frVal = getByPath(TRANSLATIONS.fr, key);
      const enVal = getByPath(TRANSLATIONS.en, key);

      assert.equal(typeof frVal, 'string', `Expected FR translation for ${key} to be a string`);
      assert.equal(typeof enVal, 'string', `Expected EN translation for ${key} to be a string`);
      assert.ok(frVal.trim().length > 0, `Expected FR translation for ${key} to be non-empty`);
      assert.ok(enVal.trim().length > 0, `Expected EN translation for ${key} to be non-empty`);
      assert.notEqual(frVal.trim(), enVal.trim(), `Expected FR and EN translations for ${key} to be localized`);

      for (const placeholder of placeholders) {
        const token = `{${placeholder}}`;
        assert.ok(frVal.includes(token), `Expected FR ${key} to include placeholder ${token}`);
        assert.ok(enVal.includes(token), `Expected EN ${key} to include placeholder ${token}`);
      }

      if (placeholders.length > 0) {
        const sampleParams = Object.fromEntries(
          placeholders.map((name, index) => [name, (index + 1) * 3]),
        );
        const renderedFr = t(key, sampleParams, 'fr');
        const renderedEn = t(key, sampleParams, 'en');

        for (const [name, value] of Object.entries(sampleParams)) {
          assert.ok(renderedFr.includes(String(value)), `Expected FR t(${key}) to interpolate ${name}`);
          assert.ok(renderedEn.includes(String(value)), `Expected EN t(${key}) to interpolate ${name}`);
          assert.ok(!renderedFr.includes(`{${name}}`), `Expected FR t(${key}) not to leave raw {${name}}`);
          assert.ok(!renderedEn.includes(`{${name}}`), `Expected EN t(${key}) not to leave raw {${name}}`);
        }
      }
    });
  }

  it('mentions 7 MCP tools in copilot.configHintDefault for both FR and EN', () => {
    const frHint = getByPath(TRANSLATIONS.fr, 'copilot.configHintDefault');
    const enHint = getByPath(TRANSLATIONS.en, 'copilot.configHintDefault');

    assert.equal(typeof frHint, 'string');
    assert.equal(typeof enHint, 'string');
    assert.ok(frHint.includes('7 outils MCP'), `Expected FR copilot.configHintDefault to mention "7 outils MCP", got: ${frHint}`);
    assert.ok(enHint.includes('7 MCP tools'), `Expected EN copilot.configHintDefault to mention "7 MCP tools", got: ${enHint}`);
  });
});

describe('public/js/api.js — getSalesCsvTemplate', () => {
  it('exports named getSalesCsvTemplate and exposes it on createApiClient()', () => {
    assert.equal(typeof apiModule.getSalesCsvTemplate, 'function');

    const client = createApiClient('', async () => new Response('', { status: 200 }));
    assert.equal(typeof client.getSalesCsvTemplate, 'function');
  });

  it('sends GET /api/sales/template?lang=en&date=2026-11-27 with credentials same-origin and returns raw CSV text', async () => {
    const calls = [];
    const expectedCsv = 'date,product_name,quantity_sold,unit_price\n2026-11-27,Croissant,12,3.50\n';

    const client = createApiClient('', async (url, options) => {
      calls.push({ url, options });
      return new Response(expectedCsv, {
        status: 200,
        headers: { 'Content-Type': 'text/csv; charset=utf-8' },
      });
    });

    const result = await client.getSalesCsvTemplate('en', '2026-11-27');

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/api/sales/template?lang=en&date=2026-11-27');
    assert.equal(calls[0].options.method, 'GET');
    assert.equal(calls[0].options.credentials, 'same-origin');
    assert.equal(typeof result, 'string');
    assert.equal(result, expectedCsv);
  });

  it('respects baseUrl when calling getSalesCsvTemplate(lang, date)', async () => {
    const calls = [];
    const expectedCsv = 'date,product_name,quantity_sold\n2026-11-27,Muffin,5\n';

    const client = createApiClient('http://localhost:3000/', async (url, options) => {
      calls.push({ url, options });
      return new Response(expectedCsv, { status: 200 });
    });

    const result = await client.getSalesCsvTemplate('fr', '2026-11-27');

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'http://localhost:3000/api/sales/template?lang=fr&date=2026-11-27');
    assert.equal(calls[0].options.method, 'GET');
    assert.equal(calls[0].options.credentials, 'same-origin');
    assert.equal(result, expectedCsv);
  });

  it('sends GET /api/sales/template without empty query parameters when called without args', async () => {
    const calls = [];
    const expectedCsv = 'date,product_name,quantity_sold\n';

    const client = createApiClient('', async (url, options) => {
      calls.push({ url, options });
      return new Response(expectedCsv, { status: 200 });
    });

    const resultNoArgs = await client.getSalesCsvTemplate();
    const resultEmptyStrings = await client.getSalesCsvTemplate('', '');

    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, '/api/sales/template');
    assert.equal(calls[0].options.method, 'GET');
    assert.equal(calls[0].options.credentials, 'same-origin');
    assert.equal(calls[1].url, '/api/sales/template');
    assert.equal(resultNoArgs, expectedCsv);
    assert.equal(resultEmptyStrings, expectedCsv);
  });

  it('throws ApiError with status and message on non-OK HTTP responses', async () => {
    const jsonErrorClient = createApiClient('', async () =>
      new Response(JSON.stringify({ error: 'Invalid template date' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await assert.rejects(
      () => jsonErrorClient.getSalesCsvTemplate('en', 'invalid-date'),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 400);
        assert.equal(err.message, 'Invalid template date');
        return true;
      },
    );

    const textErrorClient = createApiClient('', async () =>
      new Response('Unauthorized merchant', {
        status: 401,
        statusText: 'Unauthorized',
        headers: { 'Content-Type': 'text/plain' },
      }),
    );

    await assert.rejects(
      () => textErrorClient.getSalesCsvTemplate(),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 401);
        assert.equal(err.message, 'Unauthorized merchant');
        return true;
      },
    );
  });

  it('named export getSalesCsvTemplate delegates through the default client using global fetch', async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    const expectedCsv = 'date,product_name,quantity_sold\n2026-11-27,Chai,0\n';

    globalThis.fetch = async (url, options) => {
      calls.push({ url, options });
      return new Response(expectedCsv, { status: 200 });
    };

    try {
      assert.equal(typeof apiModule.getSalesCsvTemplate, 'function');
      const result = await apiModule.getSalesCsvTemplate('en', '2026-11-27');
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, '/api/sales/template?lang=en&date=2026-11-27');
      assert.equal(calls[0].options.method, 'GET');
      assert.equal(calls[0].options.credentials, 'same-origin');
      assert.equal(result, expectedCsv);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
