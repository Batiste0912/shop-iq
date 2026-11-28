import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer } from '../src/api/server.ts';
import { getDatabase, initSchema } from '../src/db/connection.ts';
import { seedAutonomousContext } from '../src/db/autonomousBostonData.ts';
import { MCPServer } from '../src/mcp/server.ts';
import { createApiClient } from '../public/js/api.js';
import { setLocale, t } from '../public/js/i18n.js';
import { mountSalesView } from '../public/js/views/salesView.js';
import { mountCopilotView } from '../public/js/views/copilotView.js';

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

class MockClassList {
  private owner: MockElement;

  constructor(owner: MockElement) {
    this.owner = owner;
  }

  private getTokens(): string[] {
    return String(this.owner.className || '')
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  private setTokens(tokens: string[]): void {
    this.owner.className = tokens.join(' ');
  }

  add(...names: string[]): void {
    const tokens = new Set(this.getTokens());
    for (const n of names) {
      if (n) tokens.add(n);
    }
    this.setTokens(Array.from(tokens));
  }

  remove(...names: string[]): void {
    const removeSet = new Set(names);
    this.setTokens(this.getTokens().filter((t) => !removeSet.has(t)));
  }

  contains(name: string): boolean {
    return this.getTokens().includes(name);
  }

  toggle(name: string, force?: boolean): boolean {
    const has = this.contains(name);
    const shouldAdd = force !== undefined ? Boolean(force) : !has;
    if (shouldAdd) {
      this.add(name);
    } else {
      this.remove(name);
    }
    return shouldAdd;
  }
}

function decodeBasicEntities(str: string): string {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function parseAttributes(attrString: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const re = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(attrString)) !== null) {
    const name = match[1];
    const rawVal = match[2] ?? match[3] ?? match[4] ?? '';
    attrs.set(name, decodeBasicEntities(rawVal));
  }
  return attrs;
}

class MockElement {
  public tagName: string;
  public id = '';
  public className = '';
  public classList: MockClassList;
  public attributes = new Map<string, string>();
  public style: Record<string, string> = {};
  public hidden = false;
  public disabled = false;
  public value = '';
  public href = '';
  public download = '';
  public scrollTop = 0;
  public scrollHeight = 0;
  public files: Array<{ name: string; text: () => Promise<string> }> = [];
  public children: MockElement[] = [];
  public parentNode: MockElement | null = null;
  private _text = '';
  private listeners = new Map<string, Set<(event: any) => unknown>>();
  private onClickHook?: (el: MockElement) => void;

  constructor(tagName: string, onClickHook?: (el: MockElement) => void) {
    this.tagName = tagName.toUpperCase();
    this.classList = new MockClassList(this);
    this.onClickHook = onClickHook;
  }

  get childNodes(): MockElement[] {
    return this.children;
  }

  get textContent(): string {
    if (this.children.length === 0) {
      return this._text;
    }
    return this._text + this.children.map((c) => c.textContent).join('');
  }

  set textContent(val: string) {
    this.children = [];
    this._text = String(val ?? '');
  }

  get innerHTML(): string {
    return this._text + this.children.map((c) => c.outerHTML).join('');
  }

  get outerHTML(): string {
    const tag = this.tagName.toLowerCase();
    const attrs: string[] = [];
    if (this.id) attrs.push(`id="${this.id}"`);
    if (this.className) attrs.push(`class="${this.className}"`);
    for (const [k, v] of this.attributes.entries()) {
      if (k === 'id' || k === 'class') continue;
      attrs.push(`${k}="${v}"`);
    }
    const attrStr = attrs.length ? ` ${attrs.join(' ')}` : '';
    if (VOID_TAGS.has(tag)) {
      return `<${tag}${attrStr}>`;
    }
    return `<${tag}${attrStr}>${this.innerHTML}</${tag}>`;
  }

  set innerHTML(html: string) {
    this.children = [];
    this._text = '';
    const source = String(html ?? '');
    if (!source) return;

    const stack: MockElement[] = [this];
    const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z][a-zA-Z0-9:-]*)\s*>|<([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+(?:[a-zA-Z_:][a-zA-Z0-9_.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?))*)?\s*(\/?)>/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = tokenRe.exec(source)) !== null) {
      if (match.index > lastIndex) {
        const textChunk = decodeBasicEntities(source.slice(lastIndex, match.index));
        if (textChunk) {
          stack[stack.length - 1]._text += textChunk;
        }
      }
      lastIndex = tokenRe.lastIndex;

      if (match[0].startsWith('<!--')) {
        continue;
      }

      if (match[1]) {
        const closingTag = match[1].toUpperCase();
        for (let i = stack.length - 1; i >= 1; i -= 1) {
          if (stack[i].tagName === closingTag) {
            stack.length = i;
            break;
          }
        }
        continue;
      }

      const tag = match[2].toLowerCase();
      const attrString = match[3] || '';
      const selfClosing = match[4] === '/' || VOID_TAGS.has(tag);

      const el = new MockElement(tag, this.onClickHook);
      const parsedAttrs = parseAttributes(attrString);
      for (const [k, v] of parsedAttrs.entries()) {
        el.setAttribute(k, v);
      }

      stack[stack.length - 1].appendChild(el);
      if (!selfClosing) {
        stack.push(el);
      }
    }

    if (lastIndex < source.length) {
      const trailing = decodeBasicEntities(source.slice(lastIndex));
      if (trailing) {
        stack[stack.length - 1]._text += trailing;
      }
    }
  }

  getAttribute(name: string): string | null {
    if (name === 'id' && this.id) return this.id;
    if (name === 'class' && this.className) return this.className;
    return this.attributes.has(name) ? this.attributes.get(name)! : null;
  }

  setAttribute(name: string, val: string): void {
    const str = String(val ?? '');
    this.attributes.set(name, str);
    if (name === 'id') this.id = str;
    if (name === 'class') this.className = str;
    if (name === 'value') this.value = str;
    if (name === 'hidden') this.hidden = true;
    if (name === 'disabled') this.disabled = true;
    if (name === 'href') this.href = str;
    if (name === 'download') this.download = str;
  }

  hasAttribute(name: string): boolean {
    if (name === 'id') return Boolean(this.id) || this.attributes.has('id');
    if (name === 'class') return Boolean(this.className) || this.attributes.has('class');
    return this.attributes.has(name);
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
    if (name === 'id') this.id = '';
    if (name === 'class') this.className = '';
    if (name === 'hidden') this.hidden = false;
    if (name === 'disabled') this.disabled = false;
  }

  appendChild(child: MockElement): MockElement {
    if (child.parentNode) {
      child.remove();
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  remove(): void {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }

  addEventListener(type: string, listener: (event: any) => unknown): void {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: (event: any) => unknown): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event: Record<string, any>): boolean {
    const evt = {
      ...event,
      target: event.target ?? this,
      currentTarget: this,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    };
    const handlers = this.listeners.get(evt.type);
    if (handlers) {
      for (const fn of handlers) {
        fn.call(this, evt);
      }
    }
    return !evt.defaultPrevented;
  }

  click(): void {
    if (this.onClickHook) {
      this.onClickHook(this);
    }
    this.dispatchEvent({ type: 'click', target: this });
  }

  private matchesSimpleSelector(part: string): boolean {
    let remaining = part.trim();
    if (!remaining) return false;

    const attrChecks: Array<{ name: string; value?: string }> = [];
    remaining = remaining.replace(/\[([^\]=]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g, (_m, name, dq, sq, uq) => {
      const hasVal = dq !== undefined || sq !== undefined || uq !== undefined;
      attrChecks.push({ name: name.trim(), value: hasVal ? (dq ?? sq ?? uq ?? '') : undefined });
      return '';
    });

    const idMatches = remaining.match(/#([a-zA-Z0-9_-]+)/g) || [];
    remaining = remaining.replace(/#[a-zA-Z0-9_-]+/g, '');

    const classMatches = remaining.match(/\.([a-zA-Z0-9_-]+)/g) || [];
    remaining = remaining.replace(/\.[a-zA-Z0-9_-]+/g, '');

    const tagName = remaining.trim();
    if (tagName && tagName !== '*' && this.tagName.toLowerCase() !== tagName.toLowerCase()) {
      return false;
    }

    for (const idSel of idMatches) {
      if (this.id !== idSel.slice(1)) return false;
    }

    for (const clsSel of classMatches) {
      if (!this.classList.contains(clsSel.slice(1))) return false;
    }

    for (const attr of attrChecks) {
      if (!this.hasAttribute(attr.name)) return false;
      if (attr.value !== undefined && this.getAttribute(attr.name) !== attr.value) {
        return false;
      }
    }

    return true;
  }

  matches(selector: string): boolean {
    const groups = selector.split(',').map((s) => s.trim()).filter(Boolean);
    for (const group of groups) {
      const parts = group.split(/\s+/).filter(Boolean);
      if (parts.length === 0) continue;
      if (!this.matchesSimpleSelector(parts[parts.length - 1])) continue;
      if (parts.length === 1) return true;

      let idx = parts.length - 2;
      let ancestor = this.parentNode;
      while (idx >= 0 && ancestor) {
        if (ancestor.matchesSimpleSelector(parts[idx])) {
          idx -= 1;
        }
        ancestor = ancestor.parentNode;
      }
      if (idx < 0) return true;
    }
    return false;
  }

  querySelectorAll(selector: string): MockElement[] {
    const results: MockElement[] = [];
    const visit = (node: MockElement) => {
      for (const child of node.children) {
        if (child.matches(selector)) {
          results.push(child);
        }
        visit(child);
      }
    };
    visit(this);
    return results;
  }

  querySelector(selector: string): MockElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

class MockDocument {
  public documentElement = new MockElement('html');
  public body = new MockElement('body');
  public downloads: Array<{ download: string; href: string }> = [];

  createElement(tag: string): MockElement {
    return new MockElement(tag, (el) => {
      if (el.tagName === 'A' && el.download) {
        this.downloads.push({ download: el.download, href: el.href });
      }
    });
  }

  querySelector(selector: string): MockElement | null {
    return this.body.querySelector(selector);
  }

  querySelectorAll(selector: string): MockElement[] {
    return this.body.querySelectorAll(selector);
  }
}

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, val: string): void {
      store.set(key, String(val));
    },
    removeItem(key: string): void {
      store.delete(key);
    },
  };
}

function createCookieJarFetch() {
  const cookies = new Map<string, string>();

  return async function cookieFetch(url: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers || {});
    if (cookies.size > 0) {
      const cookieHeader = Array.from(cookies.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
      headers.set('Cookie', cookieHeader);
    }

    const res = await globalThis.fetch(url, { ...init, headers });

    const setCookies: string[] =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie')!]
          : [];

    for (const raw of setCookies) {
      const firstPair = raw.split(';')[0] || '';
      const eqIdx = firstPair.indexOf('=');
      if (eqIdx > 0) {
        const name = firstPair.slice(0, eqIdx).trim();
        const value = firstPair.slice(eqIdx + 1).trim();
        if (value === '') {
          cookies.delete(name);
        } else {
          cookies.set(name, value);
        }
      }
    }

    return res;
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 4000, label = 'condition'): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

test('E2E: CSV template -> import -> stock deduction, MCP update_stand_inventory + copilotView refreshData, and multi-tenant isolation', async () => {
  const db = getDatabase(':memory:');
  initSchema(db);
  seedAutonomousContext(db);

  const server = createServer(db);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  assert.ok(addr && typeof addr === 'object', 'Server must listen on a valid address');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const realFetch = globalThis.fetch.bind(globalThis);
  const originalDocument = (globalThis as any).document;
  const originalLocalStorage = (globalThis as any).localStorage;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  const originalGeminiEnvKey = process.env.GEMINI_API_KEY;

  const mockDoc = new MockDocument();
  const mockStorage = createMemoryStorage();
  const blobTextsByObjectUrl = new Map<string, string>();
  let objectUrlSeq = 0;

  (globalThis as any).document = mockDoc;
  (globalThis as any).localStorage = mockStorage;
  setLocale('fr', { storage: mockStorage as any, document: mockDoc as any });

  URL.createObjectURL = ((blob: Blob) => {
    objectUrlSeq += 1;
    const objUrl = `blob:mock-${objectUrlSeq}`;
    void blob.text().then((txt) => {
      blobTextsByObjectUrl.set(objUrl, txt);
    });
    return objUrl;
  }) as typeof URL.createObjectURL;
  URL.revokeObjectURL = (() => {}) as typeof URL.revokeObjectURL;

  const geminiInterceptLog: Array<{
    url: string;
    body: any;
    turn: number;
  }> = [];

  let nextGeminiScript: Array<{
    product_name: string;
    quantity_sold: number;
    confirmationText: string;
  }> = [];
  let activeGeminiCallStep = 0;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;

    if (urlStr.includes('generativelanguage.googleapis.com')) {
      const parsedBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      const currentPlan = nextGeminiScript[0];
      assert.ok(currentPlan, 'Gemini mock script must be configured before POST /api/chat');

      activeGeminiCallStep += 1;
      geminiInterceptLog.push({
        url: urlStr,
        body: parsedBody,
        turn: activeGeminiCallStep,
      });

      if (activeGeminiCallStep === 1) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [
                    {
                      functionCall: {
                        name: 'update_stand_inventory',
                        args: {
                          product_name: currentPlan.product_name,
                          quantity_sold: currentPlan.quantity_sold,
                        },
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const confirmationText = currentPlan.confirmationText;
      nextGeminiScript.shift();
      activeGeminiCallStep = 0;

      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [{ text: confirmationText }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return realFetch(input as any, init);
  }) as typeof globalThis.fetch;

  const fetchMerchantA = createCookieJarFetch();
  const fetchMerchantB = createCookieJarFetch();
  const apiA = createApiClient(baseUrl, fetchMerchantA as any);
  const apiB = createApiClient(baseUrl, fetchMerchantB as any);

  try {
    // -------------------------------------------------------------------------
    // Register & onboard Merchant A and Merchant B
    // -------------------------------------------------------------------------
    const regA = await apiA.register({
      email: 'merchant.a@boston-test.local',
      password: 'PasswordA123!',
      owner_name: 'Camille A',
    });
    assert.equal(regA.success, true);

    const onboardA = await apiA.submitOnboardingSetup({
      name: 'Chalet Beacon A',
      location: 'Boston Common',
      category: 'Crêpes, Gaufres & Boissons Chaudes',
      products: [
        {
          name: 'Chocolat Chaud Épicé',
          category: 'Boissons Chaudes',
          price: 6.5,
          cost: 1.8,
          stock: 30,
          threshold: 10,
          perishable: true,
          expiry_date: '2026-11-29',
        },
        {
          name: 'Gaufre de Liège',
          category: 'Pâtisserie',
          price: 5.0,
          cost: 1.4,
          stock: 20,
          threshold: 8,
          perishable: true,
          expiry_date: '2026-11-28',
        },
      ],
    });
    assert.equal(onboardA.success, true);
    assert.equal(onboardA.productsCount, 2);
    const merchantAId: string = onboardA.merchantId;

    const regB = await apiB.register({
      email: 'merchant.b@boston-test.local',
      password: 'PasswordB123!',
      owner_name: 'Marc B',
    });
    assert.equal(regB.success, true);

    const onboardB = await apiB.submitOnboardingSetup({
      name: 'Stand Faneuil B',
      location: 'Faneuil Hall',
      category: 'Café Artisanal & Pâtisseries',
      products: [
        {
          name: 'Chocolat Chaud Épicé',
          category: 'Boissons Chaudes',
          price: 7.0,
          cost: 2.0,
          stock: 50,
          threshold: 10,
          perishable: true,
          expiry_date: '2026-11-30',
        },
        {
          name: 'Brioche Cannelle Exclusif B',
          category: 'Pâtisserie',
          price: 4.5,
          cost: 1.2,
          stock: 15,
          threshold: 5,
          perishable: true,
          expiry_date: '2026-11-29',
        },
      ],
    });
    assert.equal(onboardB.success, true);
    assert.equal(onboardB.productsCount, 2);
    const merchantBId: string = onboardB.merchantId;
    assert.notEqual(merchantAId, merchantBId);

    // -------------------------------------------------------------------------
    // 1) CSV template download -> fill -> import -> real stock deduction & isolation
    // -------------------------------------------------------------------------
    const templateFr = await apiA.getSalesCsvTemplate('fr', '2026-11-27');
    const frLines = templateFr.trim().split(/\r?\n/);
    assert.equal(frLines[0], 'date,produit,quantite,total');
    assert.equal(frLines.length, 3, 'Merchant A FR template must contain header + 2 products only');
    assert.ok(frLines.includes('2026-11-27,Chocolat Chaud Épicé,0,0.00'));
    assert.ok(frLines.includes('2026-11-27,Gaufre de Liège,0,0.00'));
    assert.equal(
      templateFr.includes('Brioche Cannelle Exclusif B'),
      false,
      'Merchant A template must never leak Merchant B products'
    );

    const templateEn = await apiA.getSalesCsvTemplate('en', '2026-11-27');
    const enLines = templateEn.trim().split(/\r?\n/);
    assert.equal(enLines[0], 'date,product,quantity,total');
    assert.equal(enLines.length, 3, 'Merchant A EN template must contain header + 2 products only');
    assert.ok(enLines.includes('2026-11-27,Chocolat Chaud Épicé,0,0.00'));
    assert.ok(enLines.includes('2026-11-27,Gaufre de Liège,0,0.00'));

    // Mount salesView for Merchant A
    const salesContainer = mockDoc.createElement('section');
    mockDoc.body.appendChild(salesContainer);

    const salesToasts: Array<{ message: string; type: string }> = [];
    let merchantAProductsCache = await apiA.getProducts();
    let salesRefreshDataCalls = 0;

    const salesViewHandle = mountSalesView(salesContainer as any, {
      api: apiA,
      getState: () => ({ products: merchantAProductsCache, sales: [] }),
      refreshData: async () => {
        salesRefreshDataCalls += 1;
        merchantAProductsCache = await apiA.getProducts();
      },
      showToast: (message: string, type = 'info') => {
        salesToasts.push({ message, type });
      },
    });

    const downloadBtn = salesContainer.querySelector('#downloadCsvTemplateBtn');
    assert.ok(downloadBtn, '#downloadCsvTemplateBtn must exist in salesView');
    downloadBtn.click();

    await waitFor(
      () => mockDoc.downloads.length >= 1 && salesToasts.length >= 1,
      4000,
      'CSV template download and toast'
    );

    const downloaded = mockDoc.downloads[0];
    assert.ok(
      downloaded.download.startsWith('ventes-template-') && downloaded.download.endsWith('.csv'),
      `Expected ventes-template-*.csv filename, got ${downloaded.download}`
    );
    await waitFor(
      () => blobTextsByObjectUrl.has(downloaded.href),
      4000,
      'Blob CSV content capture'
    );
    const downloadedCsvText = blobTextsByObjectUrl.get(downloaded.href)!;
    assert.ok(downloadedCsvText.startsWith('date,produit,quantite,total'));
    assert.ok(downloadedCsvText.includes('Chocolat Chaud Épicé,0,0.00'));
    assert.ok(downloadedCsvText.includes('Gaufre de Liège,0,0.00'));
    assert.equal(
      salesToasts[0].message,
      t('sales.toastTemplateDownloaded', { count: 2 }, 'fr')
    );

    // Fill out CSV with recognized product, accent/case variant, and unrecognized product
    const filledCsv = [
      'date,produit,quantite,total',
      '2026-11-27,Chocolat Chaud Épicé,10,65.00',
      '2026-11-27,gaufre de liege,6,30.00',
      '2026-11-27,Produit Fantôme Inconnu,5,25.00',
    ].join('\n');

    const csvPasteInput = salesContainer.querySelector('#csvPasteInput');
    const importCsvBtn = salesContainer.querySelector('#importCsvBtn');
    assert.ok(csvPasteInput && importCsvBtn, '#csvPasteInput and #importCsvBtn must exist');

    csvPasteInput.value = filledCsv;
    const toastCountBeforeImport = salesToasts.length;
    importCsvBtn.click();

    await waitFor(
      () => salesToasts.length > toastCountBeforeImport && salesRefreshDataCalls >= 1,
      4000,
      'CSV import completion and toast'
    );

    const importToast = salesToasts[salesToasts.length - 1];
    assert.equal(importToast.type, 'success');
    assert.equal(
      importToast.message,
      t('sales.toastImportedWithIgnored', { count: 3, applied: 2, ignored: 1 }, 'fr')
    );

    // Verify Merchant A stock via API & SQLite
    const productsAAfterCsv = await apiA.getProducts();
    assert.equal(productsAAfterCsv.length, 2, 'No phantom product should be created');
    const chocA1 = productsAAfterCsv.find((p: any) => p.name === 'Chocolat Chaud Épicé');
    const gaufreA1 = productsAAfterCsv.find((p: any) => p.name === 'Gaufre de Liège');
    assert.equal(chocA1?.stock, 20);
    assert.equal(gaufreA1?.stock, 14);

    const dbChocA1 = db
      .prepare('SELECT stock FROM products WHERE merchant_id = ? AND name = ?')
      .get(merchantAId, 'Chocolat Chaud Épicé') as { stock: number };
    const dbGaufreA1 = db
      .prepare('SELECT stock FROM products WHERE merchant_id = ? AND name = ?')
      .get(merchantAId, 'Gaufre de Liège') as { stock: number };
    const phantomCount = (
      db
        .prepare('SELECT COUNT(*) AS cnt FROM products WHERE name LIKE ?')
        .get('%Fantôme%') as { cnt: number }
    ).cnt;
    assert.equal(dbChocA1.stock, 20);
    assert.equal(dbGaufreA1.stock, 14);
    assert.equal(phantomCount, 0);

    // Verify Merchant B's identically named stock was NOT touched by Merchant A's CSV import
    const dbChocBAfterACsv = db
      .prepare('SELECT stock FROM products WHERE merchant_id = ? AND name = ?')
      .get(merchantBId, 'Chocolat Chaud Épicé') as { stock: number };
    assert.equal(dbChocBAfterACsv.stock, 50);

    salesViewHandle.destroy();

    // -------------------------------------------------------------------------
    // 2) MCP update_stand_inventory in POST /api/chat + copilotView auto refreshData()
    // -------------------------------------------------------------------------
    const configRes = await fetchMerchantA(`${baseUrl}/api/chat/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiKey: 'AIzaSyMockIntegrationKey987654321',
        provider: 'gemini',
        persist: false,
      }),
    });
    assert.equal(configRes.status, 200);

    const chatStatus = await apiA.getChatStatus();
    assert.equal(chatStatus.hasServerApiKey, true);
    assert.equal(chatStatus.mcpToolsCount, 7);

    const copilotContainer = mockDoc.createElement('section');
    mockDoc.body.appendChild(copilotContainer);

    const copilotToasts: Array<{ message: string; type: string }> = [];
    let copilotRefreshDataCalls = 0;
    let refreshedProductsFromCopilot: any[] = [];

    const copilotHandle = mountCopilotView(copilotContainer as any, {
      api: apiA,
      merchant: { name: 'Chalet Beacon A', location: 'Boston Common' },
      refreshData: async () => {
        copilotRefreshDataCalls += 1;
        refreshedProductsFromCopilot = await apiA.getProducts();
      },
      showToast: (message: string, type = 'info') => {
        copilotToasts.push({ message, type });
      },
    });

    await waitFor(
      () =>
        Boolean(
          copilotContainer
            .querySelector('#chatStatusBadge')
            ?.textContent.includes('7')
        ),
      4000,
      'copilotView initial status load'
    );

    nextGeminiScript.push({
      product_name: 'Chocolat Chaud Épicé',
      quantity_sold: 4,
      confirmationText: 'Stock mis à jour : Chocolat Chaud Épicé passe de 20 à 16 unités (-4).',
    });

    const chatInput = copilotContainer.querySelector('#chatInput');
    const chatForm = copilotContainer.querySelector('#chatForm');
    assert.ok(chatInput && chatForm, '#chatInput and #chatForm must exist in copilotView');

    chatInput.value = "J'ai vendu 4 Chocolat Chaud Épicé";
    chatForm.dispatchEvent({ type: 'submit', target: chatForm });

    await waitFor(
      () => copilotRefreshDataCalls >= 1 && copilotToasts.length >= 1,
      4000,
      'copilotView auto refreshData and inventory toast'
    );

    // Assert Gemini API was called for turn 1 (functionCall) and turn 2 (functionResponse -> text)
    assert.equal(geminiInterceptLog.length, 2, 'Expected 2 intercepted Gemini turns for Merchant A');
    const turn2Contents = geminiInterceptLog[1].body.contents;
    const functionRespEntry = turn2Contents.find((c: any) => c.role === 'function');
    assert.ok(functionRespEntry, 'Turn 2 Gemini payload must include functionResponse from MCPServer');
    assert.equal(functionRespEntry.parts[0].functionResponse.name, 'update_stand_inventory');
    assert.equal(functionRespEntry.parts[0].functionResponse.response.output.previous_stock, 20);
    assert.equal(functionRespEntry.parts[0].functionResponse.response.output.new_stock, 16);

    // Verify SQLite stock dropped from 20 to 16
    const dbChocA2 = db
      .prepare('SELECT stock FROM products WHERE merchant_id = ? AND name = ?')
      .get(merchantAId, 'Chocolat Chaud Épicé') as { stock: number };
    assert.equal(dbChocA2.stock, 16);

    // Verify copilotView automatically called ctx.refreshData() and got stock === 16
    assert.equal(copilotRefreshDataCalls, 1);
    const refreshedChocA = refreshedProductsFromCopilot.find(
      (p: any) => p.name === 'Chocolat Chaud Épicé'
    );
    assert.equal(refreshedChocA?.stock, 16);

    // Verify toast and rendered assistant message
    assert.equal(copilotToasts[0].type, 'success');
    assert.equal(
      copilotToasts[0].message,
      t('copilot.toastInventoryUpdated', undefined, 'fr')
    );

    const chatMessagesEl = copilotContainer.querySelector('#chatMessages');
    assert.ok(chatMessagesEl);
    assert.ok(chatMessagesEl.textContent.includes('20 à 16'));
    assert.ok(chatMessagesEl.textContent.includes('update_stand_inventory'));

    copilotHandle.destroy();

    // -------------------------------------------------------------------------
    // 3) Strict multi-tenant isolation for Merchant B's update_stand_inventory
    // -------------------------------------------------------------------------
    // Ensure Merchant B is still at 50 before Merchant B's update
    const productsBBefore = await apiB.getProducts();
    const chocBBefore = productsBBefore.find((p: any) => p.name === 'Chocolat Chaud Épicé');
    assert.equal(chocBBefore?.stock, 50);

    // Merchant B updates inventory via POST /api/chat (MCPServer scoped to Merchant B)
    nextGeminiScript.push({
      product_name: 'Chocolat Chaud Épicé',
      quantity_sold: 7,
      confirmationText: 'Stand B : Chocolat Chaud Épicé passe de 50 à 43 unités (-7).',
    });

    const chatResB = await apiB.sendChatMessage({
      message: "J'ai vendu 7 Chocolat Chaud Épicé",
      history: [],
      lang: 'fr',
    });
    assert.equal(chatResB.success, true);
    assert.equal(chatResB.toolCalls[0].name, 'update_stand_inventory');

    const dbChocBAfterChat = db
      .prepare('SELECT stock FROM products WHERE merchant_id = ? AND name = ?')
      .get(merchantBId, 'Chocolat Chaud Épicé') as { stock: number };
    assert.equal(dbChocBAfterChat.stock, 43);

    // Merchant B also executes update_stand_inventory directly via MCPServer scoped to merchantBId
    const mcpB = new MCPServer(db, merchantBId);
    const mcpBRes = await mcpB.executeTool('update_stand_inventory', {
      product_name: 'Chocolat Chaud Épicé',
      quantity_sold: 3,
    });
    assert.equal(mcpBRes.success, true);
    assert.equal(mcpBRes.data.previous_stock, 43);
    assert.equal(mcpBRes.data.new_stock, 40);

    // Merchant A's stock must STILL be 16 (and Gaufre de Liège still 14)
    const dbChocAFinal = db
      .prepare('SELECT stock FROM products WHERE merchant_id = ? AND name = ?')
      .get(merchantAId, 'Chocolat Chaud Épicé') as { stock: number };
    assert.equal(dbChocAFinal.stock, 16);

    const productsAFinal = await apiA.getProducts();
    assert.equal(
      productsAFinal.find((p: any) => p.name === 'Chocolat Chaud Épicé')?.stock,
      16
    );
    assert.equal(
      productsAFinal.find((p: any) => p.name === 'Gaufre de Liège')?.stock,
      14
    );
  } finally {
    // Reset in-memory chat config without touching .env on disk
    await fetchMerchantA(`${baseUrl}/api/chat/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: '', provider: 'gemini', persist: false }),
    }).catch(() => {});

    globalThis.fetch = realFetch;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    (globalThis as any).document = originalDocument;
    (globalThis as any).localStorage = originalLocalStorage;

    if (originalGeminiEnvKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiEnvKey;
    }

    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});
