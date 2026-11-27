import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const I18N_PATH = path.join(ROOT_DIR, 'public', 'js', 'i18n.js');
const TOKENS_CSS_PATH = path.join(ROOT_DIR, 'public', 'styles', 'tokens.css');

const REQUIRED_SECTIONS = [
  'landing',
  'auth',
  'shell',
  'dashboard',
  'catalog',
  'sales',
  'social',
  'copilot',
  'settings',
  'common',
] as const;

type I18nModule = {
  SUPPORTED_LOCALES: string[];
  STORAGE_KEY: string;
  TRANSLATIONS: {
    fr: Record<string, unknown>;
    en: Record<string, unknown>;
  };
  getLocale: (storage?: unknown) => string;
  setLocale: (locale: unknown, opts?: Record<string, unknown>) => unknown;
  t: (key: string, params?: Record<string, unknown>, locale?: unknown) => string;
  applyTranslations: (root?: unknown, locale?: unknown) => void;
  onLocaleChange: (cb: (locale: string) => void) => () => void;
};

let cachedModule: I18nModule | null = null;

async function loadI18n(): Promise<I18nModule> {
  if (!cachedModule) {
    const url = pathToFileURL(I18N_PATH).href;
    cachedModule = (await import(url)) as I18nModule;
  }
  return cachedModule;
}

function flattenDictionary(
  obj: Record<string, unknown>,
  prefix = '',
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(
        result,
        flattenDictionary(value as Record<string, unknown>, fullKey),
      );
    } else {
      result[fullKey] = value;
    }
  }
  return result;
}

function createMockStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      store.set(key, String(value));
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    clear(): void {
      store.clear();
    },
    _store: store,
  };
}

function camelToKebab(str: string): string {
  return str.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

function kebabToCamel(str: string): string {
  return str.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

function splitSelectors(selectorList: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: string | null = null;
  let bracketDepth = 0;

  for (const ch of selectorList) {
    if (quote) {
      if (ch === quote) quote = null;
      current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '[') {
      bracketDepth++;
      current += ch;
    } else if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      current += ch;
    } else if (ch === ',' && bracketDepth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

class MockClassList {
  private owner: MockElement;
  private tokens = new Set<string>();

  constructor(owner: MockElement, initial = '') {
    this.owner = owner;
    this.syncFromString(initial);
  }

  syncFromString(value: string): void {
    this.tokens = new Set(value.split(/\s+/).filter(Boolean));
  }

  add(...names: string[]): void {
    for (const name of names) {
      if (name) this.tokens.add(name);
    }
    this.owner._syncClassAttribute();
  }

  remove(...names: string[]): void {
    for (const name of names) {
      this.tokens.delete(name);
    }
    this.owner._syncClassAttribute();
  }

  contains(name: string): boolean {
    return this.tokens.has(name);
  }

  toggle(name: string, force?: boolean): boolean {
    if (force === true) {
      this.tokens.add(name);
      this.owner._syncClassAttribute();
      return true;
    }
    if (force === false) {
      this.tokens.delete(name);
      this.owner._syncClassAttribute();
      return false;
    }
    if (this.tokens.has(name)) {
      this.tokens.delete(name);
      this.owner._syncClassAttribute();
      return false;
    }
    this.tokens.add(name);
    this.owner._syncClassAttribute();
    return true;
  }

  toString(): string {
    return Array.from(this.tokens).join(' ');
  }

  [Symbol.iterator](): IterableIterator<string> {
    return this.tokens.values();
  }
}

class MockElement {
  tagName: string;
  nodeType = 1;
  children: MockElement[] = [];
  textContent = '';
  innerHTML = '';
  classList: MockClassList;
  dataset: Record<string, string | undefined>;
  private attrs = new Map<string, string>();

  constructor(
    tagName = 'div',
    attrs: Record<string, string> = {},
    children: MockElement[] = [],
  ) {
    this.tagName = tagName.toUpperCase();
    this.classList = new MockClassList(this, attrs.class ?? '');
    for (const [k, v] of Object.entries(attrs)) {
      this.attrs.set(k, String(v));
    }
    this.children = children;

    this.dataset = new Proxy({} as Record<string, string | undefined>, {
      get: (_target, prop) => {
        if (typeof prop !== 'string') return undefined;
        return this.attrs.get(`data-${camelToKebab(prop)}`);
      },
      set: (_target, prop, value) => {
        if (typeof prop !== 'string') return false;
        this.setAttribute(`data-${camelToKebab(prop)}`, String(value));
        return true;
      },
      ownKeys: () => {
        const keys: string[] = [];
        for (const k of this.attrs.keys()) {
          if (k.startsWith('data-')) keys.push(kebabToCamel(k.slice(5)));
        }
        return keys;
      },
      getOwnPropertyDescriptor: (_target, prop) => {
        if (typeof prop !== 'string') return undefined;
        const val = this.attrs.get(`data-${camelToKebab(prop)}`);
        if (val === undefined) return undefined;
        return { enumerable: true, configurable: true, value: val };
      },
    });
  }

  _syncClassAttribute(): void {
    const str = this.classList.toString();
    if (str) {
      this.attrs.set('class', str);
    } else {
      this.attrs.delete('class');
    }
  }

  get className(): string {
    return this.classList.toString();
  }

  set className(value: string) {
    this.classList.syncFromString(value);
    this._syncClassAttribute();
  }

  get placeholder(): string {
    return this.attrs.get('placeholder') ?? '';
  }

  set placeholder(value: string) {
    this.attrs.set('placeholder', String(value));
  }

  get title(): string {
    return this.attrs.get('title') ?? '';
  }

  set title(value: string) {
    this.attrs.set('title', String(value));
  }

  get ariaLabel(): string | null {
    return this.attrs.get('aria-label') ?? null;
  }

  set ariaLabel(value: string | null) {
    if (value === null) this.attrs.delete('aria-label');
    else this.attrs.set('aria-label', String(value));
  }

  get lang(): string {
    return this.attrs.get('lang') ?? '';
  }

  set lang(value: string) {
    this.attrs.set('lang', String(value));
  }

  appendChild(child: MockElement): MockElement {
    this.children.push(child);
    return child;
  }

  getAttribute(name: string): string | null {
    if (name === 'class') {
      const cls = this.classList.toString();
      return cls || (this.attrs.has('class') ? this.attrs.get('class')! : null);
    }
    return this.attrs.has(name) ? this.attrs.get(name)! : null;
  }

  setAttribute(name: string, value: string): void {
    const str = String(value);
    this.attrs.set(name, str);
    if (name === 'class') {
      this.classList.syncFromString(str);
    }
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
    if (name === 'class') {
      this.classList.syncFromString('');
    }
  }

  private matchesSingle(selector: string): boolean {
    const attrChecks: Array<{ name: string; value?: string }> = [];
    const stripped = selector.replace(/\[([^\]]+)\]/g, (_m, inner: string) => {
      const eqIdx = inner.indexOf('=');
      if (eqIdx === -1) {
        attrChecks.push({ name: inner.trim() });
      } else {
        const name = inner.slice(0, eqIdx).trim();
        let val = inner.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        attrChecks.push({ name, value: val });
      }
      return '';
    });

    for (const check of attrChecks) {
      if (check.value === undefined) {
        if (!this.hasAttribute(check.name)) return false;
      } else if (this.getAttribute(check.name) !== check.value) {
        return false;
      }
    }

    const tagMatch = stripped.match(/^([a-zA-Z0-9_-]+)/);
    if (tagMatch && tagMatch[1].toUpperCase() !== this.tagName) {
      return false;
    }

    for (const m of stripped.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
      if (!this.classList.contains(m[1])) return false;
    }

    for (const m of stripped.matchAll(/#([a-zA-Z0-9_-]+)/g)) {
      if (this.getAttribute('id') !== m[1]) return false;
    }

    return true;
  }

  matches(selectorList: string): boolean {
    return splitSelectors(selectorList).some((sel) => this.matchesSingle(sel));
  }

  querySelectorAll(selectorList: string): MockElement[] {
    const selectors = splitSelectors(selectorList);
    const seen = new Set<MockElement>();
    const results: MockElement[] = [];

    const visit = (node: MockElement) => {
      for (const child of node.children) {
        if (
          !seen.has(child) &&
          selectors.some((sel) => child.matchesSingle(sel))
        ) {
          seen.add(child);
          results.push(child);
        }
        visit(child);
      }
    };

    visit(this);
    return results;
  }

  querySelector(selectorList: string): MockElement | null {
    return this.querySelectorAll(selectorList)[0] ?? null;
  }
}

function createMockDocument() {
  const body = new MockElement('body');
  const documentElement = new MockElement('html', { lang: 'fr' }, [body]);
  return {
    documentElement,
    body,
    createElement(tag: string) {
      return new MockElement(tag);
    },
    querySelectorAll(selectorList: string) {
      return documentElement.querySelectorAll(selectorList);
    },
    querySelector(selectorList: string) {
      return documentElement.querySelector(selectorList);
    },
  };
}

async function withMockGlobals(
  overrides: { localStorage?: unknown; document?: unknown },
  fn: () => void | Promise<void>,
) {
  const hadLocalStorage = Object.prototype.hasOwnProperty.call(
    globalThis,
    'localStorage',
  );
  const prevLocalStorageDesc = Object.getOwnPropertyDescriptor(
    globalThis,
    'localStorage',
  );
  const hadDocument = Object.prototype.hasOwnProperty.call(
    globalThis,
    'document',
  );
  const prevDocumentDesc = Object.getOwnPropertyDescriptor(
    globalThis,
    'document',
  );

  if ('localStorage' in overrides) {
    if (overrides.localStorage === undefined) {
      delete (globalThis as Record<string, unknown>).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        value: overrides.localStorage,
        configurable: true,
        writable: true,
      });
    }
  }

  if ('document' in overrides) {
    if (overrides.document === undefined) {
      delete (globalThis as Record<string, unknown>).document;
    } else {
      Object.defineProperty(globalThis, 'document', {
        value: overrides.document,
        configurable: true,
        writable: true,
      });
    }
  }

  try {
    await fn();
  } finally {
    if (hadLocalStorage && prevLocalStorageDesc) {
      Object.defineProperty(globalThis, 'localStorage', prevLocalStorageDesc);
    } else if ('localStorage' in overrides) {
      delete (globalThis as Record<string, unknown>).localStorage;
    }

    if (hadDocument && prevDocumentDesc) {
      Object.defineProperty(globalThis, 'document', prevDocumentDesc);
    } else if ('document' in overrides) {
      delete (globalThis as Record<string, unknown>).document;
    }
  }
}

describe('i18n_engine — module contract & constants', () => {
  it('exports SUPPORTED_LOCALES equal to ["fr", "en"]', async () => {
    const i18n = await loadI18n();
    assert.deepEqual(i18n.SUPPORTED_LOCALES, ['fr', 'en']);
  });

  it('exports STORAGE_KEY equal to "shopiq_lang"', async () => {
    const i18n = await loadI18n();
    assert.equal(i18n.STORAGE_KEY, 'shopiq_lang');
  });

  it('exports getLocale, setLocale, t, applyTranslations, and onLocaleChange functions', async () => {
    const i18n = await loadI18n();
    assert.equal(typeof i18n.getLocale, 'function');
    assert.equal(typeof i18n.setLocale, 'function');
    assert.equal(typeof i18n.t, 'function');
    assert.equal(typeof i18n.applyTranslations, 'function');
    assert.equal(typeof i18n.onLocaleChange, 'function');
  });

  it('public/js/i18n.js has zero external or node:* dependencies', async () => {
    const source = await fs.readFile(I18N_PATH, 'utf8');
    assert.doesNotMatch(source, /\bfrom\s+['"]node:/);
    assert.doesNotMatch(source, /\bimport\s*\(\s*['"]node:/);
    assert.doesNotMatch(source, /\brequire\s*\(/);
    const bareImports = [...source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map(
      (m) => m[1],
    );
    const external = bareImports.filter(
      (spec) => !spec.startsWith('./') && !spec.startsWith('../'),
    );
    assert.deepEqual(external, []);
  });
});

describe('i18n_engine — TRANSLATIONS dictionary', () => {
  it('exports TRANSLATIONS with .fr and .en plain dictionary objects', async () => {
    const i18n = await loadI18n();
    assert.equal(typeof i18n.TRANSLATIONS, 'object');
    assert.notEqual(i18n.TRANSLATIONS, null);
    assert.equal(typeof i18n.TRANSLATIONS.fr, 'object');
    assert.notEqual(i18n.TRANSLATIONS.fr, null);
    assert.equal(typeof i18n.TRANSLATIONS.en, 'object');
    assert.notEqual(i18n.TRANSLATIONS.en, null);
  });

  it('covers all 10 required sections in both .fr and .en', async () => {
    const i18n = await loadI18n();
    const frKeys = Object.keys(flattenDictionary(i18n.TRANSLATIONS.fr));
    const enKeys = Object.keys(flattenDictionary(i18n.TRANSLATIONS.en));

    for (const section of REQUIRED_SECTIONS) {
      const hasFr = frKeys.some(
        (k) => k === section || k.startsWith(`${section}.`),
      );
      const hasEn = enKeys.some(
        (k) => k === section || k.startsWith(`${section}.`),
      );
      assert.equal(hasFr, true, `Missing section "${section}" in TRANSLATIONS.fr`);
      assert.equal(hasEn, true, `Missing section "${section}" in TRANSLATIONS.en`);
    }
  });

  it('has strict 1-to-1 key parity between TRANSLATIONS.fr and TRANSLATIONS.en', async () => {
    const i18n = await loadI18n();
    const frKeys = Object.keys(flattenDictionary(i18n.TRANSLATIONS.fr)).sort();
    const enKeys = Object.keys(flattenDictionary(i18n.TRANSLATIONS.en)).sort();
    assert.deepEqual(frKeys, enKeys);
  });

  it('has non-empty string values for every leaf key in .fr and .en', async () => {
    const i18n = await loadI18n();
    for (const locale of ['fr', 'en'] as const) {
      const flat = flattenDictionary(i18n.TRANSLATIONS[locale]);
      for (const [key, value] of Object.entries(flat)) {
        assert.equal(
          typeof value,
          'string',
          `Expected string at ${locale}.${key}, got ${typeof value}`,
        );
        assert.ok(
          (value as string).trim().length > 0,
          `Expected non-empty string at ${locale}.${key}`,
        );
      }
    }
  });

  it('has distinct French and English UI strings across sections', async () => {
    const i18n = await loadI18n();
    const frFlat = flattenDictionary(i18n.TRANSLATIONS.fr);
    const enFlat = flattenDictionary(i18n.TRANSLATIONS.en);
    const keys = Object.keys(frFlat);

    assert.ok(keys.length > 0, 'Expected at least one translation key');
    const distinctCount = keys.filter((k) => frFlat[k] !== enFlat[k]).length;
    assert.ok(
      distinctCount / keys.length >= 0.8,
      `Expected >= 80% distinct FR/EN strings, got ${distinctCount}/${keys.length}`,
    );

    for (const section of REQUIRED_SECTIONS) {
      const sectionKeys = keys.filter(
        (k) => k === section || k.startsWith(`${section}.`),
      );
      const hasDistinctInSection = sectionKeys.some(
        (k) => frFlat[k] !== enFlat[k],
      );
      assert.equal(
        hasDistinctInSection,
        true,
        `Expected at least one distinct FR/EN string in section "${section}"`,
      );
    }
  });
});

describe('i18n_engine — getLocale', () => {
  it('returns "fr" by default when storage has no saved locale', async () => {
    const i18n = await loadI18n();
    const storage = createMockStorage();
    assert.equal(i18n.getLocale(storage), 'fr');
  });

  it('returns "en" when storage contains "en" under shopiq_lang', async () => {
    const i18n = await loadI18n();
    const storage = createMockStorage({ shopiq_lang: 'en' });
    assert.equal(i18n.getLocale(storage), 'en');
  });

  it('returns "fr" when storage contains "fr" under shopiq_lang', async () => {
    const i18n = await loadI18n();
    const storage = createMockStorage({ shopiq_lang: 'fr' });
    assert.equal(i18n.getLocale(storage), 'fr');
  });

  it('falls back to "fr" when storage holds an invalid locale value', async () => {
    const i18n = await loadI18n();
    const storage = createMockStorage({ shopiq_lang: 'de' });
    assert.equal(i18n.getLocale(storage), 'fr');
  });

  it('falls back safely to "fr" without throwing when storage.getItem throws', async () => {
    const i18n = await loadI18n();
    const throwingStorage = {
      getItem() {
        throw new Error('SecurityError');
      },
    };
    assert.equal(i18n.getLocale(throwingStorage), 'fr');
  });

  it('reads from globalThis.localStorage when no storage argument is passed and falls back when unavailable', async () => {
    const i18n = await loadI18n();
    await withMockGlobals(
      { localStorage: createMockStorage({ shopiq_lang: 'en' }) },
      () => {
        assert.equal(i18n.getLocale(), 'en');
      },
    );
    await withMockGlobals({ localStorage: undefined }, () => {
      assert.equal(i18n.getLocale(), 'fr');
    });
  });
});

describe('i18n_engine — setLocale', () => {
  afterEach(async () => {
    try {
      const i18n = await loadI18n();
      const storage = createMockStorage();
      i18n.setLocale('fr', { storage });
    } catch {
      // Ignore during pre-implementation test runs
    }
  });

  it('persists "en" to storage under STORAGE_KEY', async () => {
    const i18n = await loadI18n();
    const storage = createMockStorage();
    i18n.setLocale('en', { storage });
    assert.equal(storage.getItem('shopiq_lang'), 'en');
    assert.equal(i18n.getLocale(storage), 'en');
  });

  it('normalizes invalid locale values safely to "fr" when persisting', async () => {
    const i18n = await loadI18n();
    const storage = createMockStorage({ shopiq_lang: 'en' });
    i18n.setLocale('es', { storage });
    assert.equal(storage.getItem('shopiq_lang'), 'fr');
    assert.equal(i18n.getLocale(storage), 'fr');
  });

  it('does not throw when storage.setItem throws an error', async () => {
    const i18n = await loadI18n();
    const throwingStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    assert.doesNotThrow(() => {
      i18n.setLocale('en', { storage: throwingStorage });
    });
  });

  it('updates document.documentElement.lang when document exists', async () => {
    const i18n = await loadI18n();
    const storage = createMockStorage();
    const doc = createMockDocument();

    await withMockGlobals({ document: doc }, () => {
      i18n.setLocale('en', { storage, document: doc });
      assert.equal(doc.documentElement.lang, 'en');
    });
  });

  it('calls applyTranslations when root is provided in opts', async () => {
    const i18n = await loadI18n();
    const storage = createMockStorage();
    const frFlat = flattenDictionary(i18n.TRANSLATIONS.fr);
    const enFlat = flattenDictionary(i18n.TRANSLATIONS.en);
    const sampleKey = Object.keys(frFlat).find((k) => frFlat[k] !== enFlat[k]);
    assert.ok(sampleKey, 'Expected a key with distinct FR and EN translations');

    const root = new MockElement('div');
    const label = new MockElement('span', { 'data-i18n': sampleKey });
    root.appendChild(label);

    i18n.setLocale('en', { storage, root });
    assert.equal(label.textContent, enFlat[sampleKey]);
  });
});

describe('i18n_engine — t()', () => {
  it('resolves exact translation strings for explicit "fr" and "en" locales', async () => {
    const i18n = await loadI18n();
    const frFlat = flattenDictionary(i18n.TRANSLATIONS.fr);
    const enFlat = flattenDictionary(i18n.TRANSLATIONS.en);
    const sampleKey = Object.keys(frFlat).find((k) => frFlat[k] !== enFlat[k]);
    assert.ok(sampleKey, 'Expected a key with distinct FR and EN translations');

    assert.equal(i18n.t(sampleKey, undefined, 'fr'), frFlat[sampleKey]);
    assert.equal(i18n.t(sampleKey, undefined, 'en'), enFlat[sampleKey]);
  });

  it('uses current stored locale when locale argument is omitted', async () => {
    const i18n = await loadI18n();
    const frFlat = flattenDictionary(i18n.TRANSLATIONS.fr);
    const enFlat = flattenDictionary(i18n.TRANSLATIONS.en);
    const sampleKey = Object.keys(frFlat).find((k) => frFlat[k] !== enFlat[k]);
    assert.ok(sampleKey, 'Expected a key with distinct FR and EN translations');

    const storage = createMockStorage();
    await withMockGlobals({ localStorage: storage }, () => {
      i18n.setLocale('en', { storage });
      assert.equal(i18n.t(sampleKey), enFlat[sampleKey]);
      i18n.setLocale('fr', { storage });
      assert.equal(i18n.t(sampleKey), frFlat[sampleKey]);
    });
  });

  it('interpolates {paramName} placeholders when params are provided', async () => {
    const i18n = await loadI18n();
    const enFlat = flattenDictionary(i18n.TRANSLATIONS.en);
    const frFlat = flattenDictionary(i18n.TRANSLATIONS.fr);

    const paramEntry = Object.entries(enFlat).find(([, val]) =>
      /\{([a-zA-Z0-9_]+)\}/.test(String(val)),
    );

    if (paramEntry) {
      const [key, template] = paramEntry;
      const match = String(template).match(/\{([a-zA-Z0-9_]+)\}/)!;
      const paramName = match[1];
      const rendered = i18n.t(key, { [paramName]: 'SHOPIQ_42' }, 'en');
      assert.ok(
        rendered.includes('SHOPIQ_42'),
        `Expected interpolated value in "${rendered}"`,
      );
      assert.ok(
        !rendered.includes(`{${paramName}}`),
        `Expected placeholder {${paramName}} to be replaced in "${rendered}"`,
      );
    } else {
      assert.equal(
        Object.isFrozen(i18n.TRANSLATIONS.en),
        false,
        'No {param} key in TRANSLATIONS and object is frozen',
      );
      const testKey = '__todo_test_interp__';
      i18n.TRANSLATIONS.en[testKey] = 'Hello {name}!';
      i18n.TRANSLATIONS.fr[testKey] = 'Bonjour {name} !';
      try {
        assert.equal(
          i18n.t(testKey, { name: 'ShopIQ' }, 'en'),
          'Hello ShopIQ!',
        );
        assert.equal(
          i18n.t(testKey, { name: 'ShopIQ' }, 'fr'),
          'Bonjour ShopIQ !',
        );
      } finally {
        delete i18n.TRANSLATIONS.en[testKey];
        delete i18n.TRANSLATIONS.fr[testKey];
      }
      void frFlat;
    }
  });

  it('falls back gracefully without throwing when translation key is missing', async () => {
    const i18n = await loadI18n();
    const result = i18n.t('missing.section.nonexistent_key_999', undefined, 'en');
    assert.equal(typeof result, 'string');
    assert.ok(result.length > 0);
  });

  it('falls back safely to "fr" when given an invalid locale', async () => {
    const i18n = await loadI18n();
    const frFlat = flattenDictionary(i18n.TRANSLATIONS.fr);
    const sampleKey = Object.keys(frFlat)[0];
    assert.ok(sampleKey);
    assert.equal(i18n.t(sampleKey, undefined, 'zz'), frFlat[sampleKey]);
  });
});

describe('i18n_engine — applyTranslations', () => {
  it('updates textContent for [data-i18n] elements', async () => {
    const i18n = await loadI18n();
    const enFlat = flattenDictionary(i18n.TRANSLATIONS.en);
    const frFlat = flattenDictionary(i18n.TRANSLATIONS.fr);
    const key = Object.keys(frFlat).find((k) => frFlat[k] !== enFlat[k])!;

    const root = new MockElement('div');
    const el = new MockElement('h1', { 'data-i18n': key });
    root.appendChild(el);

    i18n.applyTranslations(root, 'en');
    assert.equal(el.textContent, enFlat[key]);
  });

  it('updates innerHTML for [data-i18n-html] elements', async () => {
    const i18n = await loadI18n();
    const enFlat = flattenDictionary(i18n.TRANSLATIONS.en);
    const key = Object.keys(enFlat)[0]!;

    const root = new MockElement('div');
    const el = new MockElement('p', { 'data-i18n-html': key });
    root.appendChild(el);

    i18n.applyTranslations(root, 'en');
    assert.equal(el.innerHTML, enFlat[key]);
  });

  it('updates placeholder for [data-i18n-placeholder] elements', async () => {
    const i18n = await loadI18n();
    const enFlat = flattenDictionary(i18n.TRANSLATIONS.en);
    const key = Object.keys(enFlat)[0]!;

    const root = new MockElement('form');
    const input = new MockElement('input', { 'data-i18n-placeholder': key });
    root.appendChild(input);

    i18n.applyTranslations(root, 'en');
    const actual = input.placeholder || input.getAttribute('placeholder');
    assert.equal(actual, enFlat[key]);
  });

  it('updates aria-label attribute for [data-i18n-aria] elements', async () => {
    const i18n = await loadI18n();
    const enFlat = flattenDictionary(i18n.TRANSLATIONS.en);
    const key = Object.keys(enFlat)[0]!;

    const root = new MockElement('nav');
    const btn = new MockElement('button', { 'data-i18n-aria': key });
    root.appendChild(btn);

    i18n.applyTranslations(root, 'en');
    assert.equal(btn.getAttribute('aria-label'), enFlat[key]);
  });

  it('updates title attribute for [data-i18n-title] elements', async () => {
    const i18n = await loadI18n();
    const enFlat = flattenDictionary(i18n.TRANSLATIONS.en);
    const key = Object.keys(enFlat)[0]!;

    const root = new MockElement('div');
    const btn = new MockElement('button', { 'data-i18n-title': key });
    root.appendChild(btn);

    i18n.applyTranslations(root, 'en');
    const actual = btn.title || btn.getAttribute('title');
    assert.equal(actual, enFlat[key]);
  });

  it('toggles is-active class and aria-pressed on .lang-switch-btn[data-lang] buttons', async () => {
    const i18n = await loadI18n();
    const root = new MockElement('div');
    const switcher = new MockElement('div', { class: 'lang-switch' });
    const frBtn = new MockElement('button', {
      class: 'lang-switch-btn is-active',
      'data-lang': 'fr',
      'aria-pressed': 'true',
    });
    const enBtn = new MockElement('button', {
      class: 'lang-switch-btn',
      'data-lang': 'en',
      'aria-pressed': 'false',
    });
    switcher.appendChild(frBtn);
    switcher.appendChild(enBtn);
    root.appendChild(switcher);

    i18n.applyTranslations(root, 'en');
    assert.equal(enBtn.classList.contains('is-active'), true);
    assert.equal(enBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(frBtn.classList.contains('is-active'), false);
    assert.equal(frBtn.getAttribute('aria-pressed'), 'false');
  });

  it('does not throw when called without root in Node without global document', async () => {
    const i18n = await loadI18n();
    await withMockGlobals({ document: undefined }, () => {
      assert.doesNotThrow(() => {
        i18n.applyTranslations(undefined, 'fr');
      });
    });
  });
});

describe('i18n_engine — onLocaleChange', () => {
  it('invokes registered callback with normalized locale when setLocale is called', async () => {
    const i18n = await loadI18n();
    const storage = createMockStorage();
    const events: string[] = [];
    const unsubscribe = i18n.onLocaleChange((loc) => events.push(loc));

    try {
      i18n.setLocale('en', { storage });
      i18n.setLocale('invalid_xx', { storage });
      assert.deepEqual(events, ['en', 'fr']);
    } finally {
      unsubscribe();
    }
  });

  it('stops invoking callback after unsubscribe() is called', async () => {
    const i18n = await loadI18n();
    const storage = createMockStorage();
    const events: string[] = [];
    const unsubscribe = i18n.onLocaleChange((loc) => events.push(loc));

    i18n.setLocale('en', { storage });
    unsubscribe();
    i18n.setLocale('fr', { storage });

    assert.deepEqual(events, ['en']);
  });

  it('notifies remaining subscribers after another subscriber unsubscribes', async () => {
    const i18n = await loadI18n();
    const storage = createMockStorage();
    const callsA: string[] = [];
    const callsB: string[] = [];

    const unsubA = i18n.onLocaleChange((loc) => callsA.push(loc));
    const unsubB = i18n.onLocaleChange((loc) => callsB.push(loc));

    try {
      i18n.setLocale('en', { storage });
      unsubA();
      i18n.setLocale('fr', { storage });

      assert.deepEqual(callsA, ['en']);
      assert.deepEqual(callsB, ['en', 'fr']);
    } finally {
      unsubB();
    }
  });
});

describe('i18n_engine — public/styles/tokens.css language switcher styles', () => {
  it('defines .lang-switch utility rules', async () => {
    const css = await fs.readFile(TOKENS_CSS_PATH, 'utf8');
    assert.equal(
      /\.lang-switch(?:\s*,[^{]*)?\s*\{/.test(css),
      true,
      'Expected .lang-switch CSS rule in public/styles/tokens.css',
    );
  });

  it('defines .lang-switch-btn and .is-active state rules', async () => {
    const css = await fs.readFile(TOKENS_CSS_PATH, 'utf8');
    assert.equal(
      /\.lang-switch-btn\b[^{]*\{/.test(css),
      true,
      'Expected .lang-switch-btn CSS rule in public/styles/tokens.css',
    );
    assert.equal(
      /\.lang-switch-btn\.is-active\b/.test(css),
      true,
      'Expected .lang-switch-btn.is-active CSS rule in public/styles/tokens.css',
    );
  });

  it('styles language switcher using ShopIQ CSS variables var(--...) or [data-theme="dark"]', async () => {
    const css = await fs.readFile(TOKENS_CSS_PATH, 'utf8');
    const langSwitchRules =
      css.match(/[^{}]*\.lang-switch[^{]*\{[^}]*\}/g) ?? [];
    assert.ok(
      langSwitchRules.length >= 2,
      'Expected .lang-switch and .lang-switch-btn CSS rule blocks',
    );
    const combinedRules = langSwitchRules.join('\n');
    const usesTokensOrDarkTheme =
      /var\(--[a-zA-Z0-9_-]+\)/.test(combinedRules) ||
      /\[data-theme=["']dark["']\][^{]*\.lang-switch/.test(css);
    assert.equal(
      usesTokensOrDarkTheme,
      true,
      'Expected .lang-switch rules to use var(--...) tokens or [data-theme="dark"] selectors',
    );
  });
});
