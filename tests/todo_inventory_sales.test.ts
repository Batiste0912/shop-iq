import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient } from '../public/js/api.js';
import { getLocale, onLocaleChange, setLocale, t } from '../public/js/i18n.js';

const CATALOG_VIEW_PATH = '../public/js/views/catalogView.js';
const SALES_VIEW_PATH = '../public/js/views/salesView.js';

// ---------------------------------------------------------------------------
// Lightweight Mock DOM & Storage (no jsdom)
// ---------------------------------------------------------------------------

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function camelToKebab(name: string): string {
  return name.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

class MockTextNode {
  nodeType = 3;
  parentNode: MockElement | null = null;
  private _text: string;

  constructor(text: string) {
    this._text = text;
  }

  get textContent(): string {
    return this._text;
  }

  set textContent(value: string) {
    this._text = String(value ?? '');
    this.parentNode?._markDirty();
  }

  toHtml(): string {
    return escapeHtml(this._text);
  }
}

class MockEvent {
  type: string;
  target: MockElement | null;
  currentTarget: MockElement | null = null;
  bubbles: boolean;
  defaultPrevented = false;
  propagationStopped = false;
  key?: string;

  constructor(type: string, options: { bubbles?: boolean; key?: string } = {}) {
    this.type = type;
    this.target = null;
    this.bubbles = options.bubbles ?? true;
    this.key = options.key;
  }

  preventDefault(): void {
    this.defaultPrevented = true;
  }

  stopPropagation(): void {
    this.propagationStopped = true;
  }
}

class MockClassList {
  private el: MockElement;

  constructor(el: MockElement) {
    this.el = el;
  }

  private getClasses(): string[] {
    return (this.el.getAttribute('class') ?? '')
      .split(/\s+/)
      .filter(Boolean);
  }

  private setClasses(classes: string[]): void {
    this.el.setAttribute('class', classes.join(' '));
  }

  contains(cls: string): boolean {
    return this.getClasses().includes(cls);
  }

  add(...tokens: string[]): void {
    const classes = this.getClasses();
    for (const token of tokens) {
      if (token && !classes.includes(token)) {
        classes.push(token);
      }
    }
    this.setClasses(classes);
  }

  remove(...tokens: string[]): void {
    const removeSet = new Set(tokens);
    this.setClasses(this.getClasses().filter((c) => !removeSet.has(c)));
  }

  toggle(token: string, force?: boolean): boolean {
    const has = this.contains(token);
    const shouldHave = force !== undefined ? force : !has;
    if (shouldHave && !has) {
      this.add(token);
    } else if (!shouldHave && has) {
      this.remove(token);
    }
    return shouldHave;
  }
}

class MockElement {
  nodeType = 1;
  tagName: string;
  parentNode: MockElement | null = null;
  childNodes: Array<MockElement | MockTextNode> = [];
  attributes: Record<string, string> = {};
  style: Record<string, string> = {};
  files: Array<{ name: string; type?: string; text: () => Promise<string> }> = [];
  classList: MockClassList;
  dataset: Record<string, string>;

  private listeners = new Map<string, Array<(event: MockEvent) => unknown>>();
  private _rawInnerHTML = '';
  private _dirty = false;
  private _valueOverride: string | undefined = undefined;
  private _checkedOverride: boolean | undefined = undefined;

  constructor(tagName: string, attrs: Record<string, string> = {}) {
    this.tagName = tagName.toUpperCase();
    this.attributes = { ...attrs };
    this.classList = new MockClassList(this);
    this.dataset = new Proxy(
      {},
      {
        get: (_target, prop: string) => {
          const attrName = `data-${camelToKebab(String(prop))}`;
          return this.attributes[attrName];
        },
        set: (_target, prop: string, val: unknown) => {
          const attrName = `data-${camelToKebab(String(prop))}`;
          this.setAttribute(attrName, String(val ?? ''));
          return true;
        },
        has: (_target, prop: string) => {
          const attrName = `data-${camelToKebab(String(prop))}`;
          return attrName in this.attributes;
        },
      }
    );
  }

  _markDirty(): void {
    this._dirty = true;
    this.parentNode?._markDirty();
  }

  get children(): MockElement[] {
    return this.childNodes.filter((n): n is MockElement => n instanceof MockElement);
  }

  get id(): string {
    return this.attributes.id ?? '';
  }

  set id(val: string) {
    this.setAttribute('id', val);
  }

  get className(): string {
    return this.attributes.class ?? '';
  }

  set className(val: string) {
    this.setAttribute('class', val);
  }

  get name(): string {
    return this.attributes.name ?? '';
  }

  set name(val: string) {
    this.setAttribute('name', val);
  }

  get type(): string {
    if (this.attributes.type) {
      return this.attributes.type.toLowerCase();
    }
    if (this.tagName === 'BUTTON') return 'submit';
    if (this.tagName === 'INPUT') return 'text';
    return '';
  }

  set type(val: string) {
    this.setAttribute('type', val);
  }

  get placeholder(): string {
    return this.attributes.placeholder ?? '';
  }

  set placeholder(val: string) {
    this.setAttribute('placeholder', val);
  }

  get title(): string {
    return this.attributes.title ?? '';
  }

  set title(val: string) {
    this.setAttribute('title', val);
  }

  get disabled(): boolean {
    return 'disabled' in this.attributes;
  }

  set disabled(val: boolean) {
    if (val) this.setAttribute('disabled', '');
    else this.removeAttribute('disabled');
  }

  get hidden(): boolean {
    return 'hidden' in this.attributes;
  }

  set hidden(val: boolean) {
    if (val) this.setAttribute('hidden', '');
    else this.removeAttribute('hidden');
  }

  get checked(): boolean {
    if (this._checkedOverride !== undefined) return this._checkedOverride;
    return 'checked' in this.attributes;
  }

  set checked(val: boolean) {
    this._checkedOverride = Boolean(val);
    if (val) this.attributes.checked = '';
    else delete this.attributes.checked;
    this._markDirty();
  }

  get value(): string {
    if (this._valueOverride !== undefined) return this._valueOverride;
    if (this.tagName === 'SELECT') {
      const options = this.querySelectorAll('option');
      const selected = options.find((o) => 'selected' in o.attributes) ?? options[0];
      if (!selected) return '';
      return selected.attributes.value ?? selected.textContent.trim();
    }
    if (this.tagName === 'TEXTAREA') {
      return this.textContent;
    }
    return this.attributes.value ?? '';
  }

  set value(val: string) {
    const str = String(val ?? '');
    this._valueOverride = str;
    if (this.tagName === 'SELECT') {
      for (const opt of this.querySelectorAll('option')) {
        const optVal = opt.attributes.value ?? opt.textContent.trim();
        if (optVal === str) opt.attributes.selected = '';
        else delete opt.attributes.selected;
      }
    } else if (this.tagName === 'TEXTAREA') {
      this.textContent = str;
    } else {
      this.attributes.value = str;
    }
    this._markDirty();
  }

  getAttribute(name: string): string | null {
    return name in this.attributes ? this.attributes[name] : null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes[name] = String(value ?? '');
    if (name === 'value') this._valueOverride = undefined;
    if (name === 'checked') this._checkedOverride = undefined;
    this._markDirty();
  }

  hasAttribute(name: string): boolean {
    return name in this.attributes;
  }

  removeAttribute(name: string): void {
    delete this.attributes[name];
    if (name === 'checked') this._checkedOverride = false;
    this._markDirty();
  }

  appendChild<T extends MockElement | MockTextNode>(child: T): T {
    child.parentNode = this;
    this.childNodes.push(child);
    this._markDirty();
    return child;
  }

  removeChild(child: MockElement | MockTextNode): void {
    const idx = this.childNodes.indexOf(child);
    if (idx !== -1) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
      this._markDirty();
    }
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  get textContent(): string {
    return this.childNodes.map((n) => n.textContent).join('');
  }

  set textContent(value: string) {
    this.childNodes = [];
    const text = String(value ?? '');
    if (text.length > 0) {
      this.appendChild(new MockTextNode(text));
    }
    this._markDirty();
  }

  get innerHTML(): string {
    if (!this._dirty && this._rawInnerHTML) {
      return this._rawInnerHTML;
    }
    return this.childNodes
      .map((node) => (node instanceof MockTextNode ? node.toHtml() : node.outerHTML))
      .join('');
  }

  set innerHTML(html: string) {
    const str = String(html ?? '');
    this._rawInnerHTML = str;
    this._dirty = false;
    this.childNodes = parseHtmlIntoNodes(str, this);
  }

  get outerHTML(): string {
    const tag = this.tagName.toLowerCase();
    const attrs = Object.entries(this.attributes)
      .map(([k, v]) => (v === '' ? k : `${k}="${escapeHtml(v)}"`))
      .join(' ');
    const open = attrs ? `<${tag} ${attrs}>` : `<${tag}>`;
    if (VOID_TAGS.has(tag)) {
      return open;
    }
    return `${open}${this.innerHTML}</${tag}>`;
  }

  addEventListener(type: string, listener: (event: MockEvent) => unknown): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: (event: MockEvent) => unknown): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(
      type,
      list.filter((fn) => fn !== listener)
    );
  }

  dispatchEvent(event: MockEvent): boolean {
    event.target = this;
    let current: MockElement | null = this;
    while (current) {
      event.currentTarget = current;
      const list = current.listeners.get(event.type) ?? [];
      for (const listener of [...list]) {
        listener.call(current, event);
      }
      if (!event.bubbles || event.propagationStopped) break;
      current = current.parentNode;
    }
    return !event.defaultPrevented;
  }

  click(): void {
    this.dispatchEvent(new MockEvent('click', { bubbles: true }));
  }

  focus(): void {}

  reset(): void {
    for (const field of this.querySelectorAll('input, select, textarea')) {
      if (field.type === 'checkbox' || field.type === 'radio') {
        field._checkedOverride = undefined;
      } else {
        field._valueOverride = undefined;
      }
    }
  }

  matches(selector: string): boolean {
    return selector
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .some((branch) => matchesSelectorBranch(this, branch));
  }

  closest(selector: string): MockElement | null {
    let current: MockElement | null = this;
    while (current) {
      if (current.matches(selector)) return current;
      current = current.parentNode;
    }
    return null;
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
    const stack = [...this.children];
    while (stack.length > 0) {
      const next = stack.shift()!;
      if (next.matches(selector)) return next;
      stack.unshift(...next.children);
    }
    return null;
  }

  getElementById(id: string): MockElement | null {
    return this.querySelector(`[id="${id}"]`);
  }
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(raw)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = decodeEntities(val);
  }
  return attrs;
}

function parseHtmlIntoNodes(html: string, root: MockElement): Array<MockElement | MockTextNode> {
  const clean = html.replace(/<!--[\s\S]*?-->/g, '');
  const tokenRegex = /<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)\s*\/?>/g;
  const stack: MockElement[] = [root];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(clean)) !== null) {
    const currentParent = stack[stack.length - 1];
    if (match.index > lastIndex) {
      const text = decodeEntities(clean.slice(lastIndex, match.index));
      if (text.length > 0) {
        const textNode = new MockTextNode(text);
        textNode.parentNode = currentParent;
        currentParent.childNodes.push(textNode);
      }
    }

    const full = match[0];
    const tagName = match[1].toLowerCase();
    const isClosing = full.startsWith('</');
    const isSelfClosing = full.endsWith('/>') || VOID_TAGS.has(tagName);

    if (isClosing) {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tagName.toLowerCase() === tagName) {
          stack.length = i;
          break;
        }
      }
    } else {
      const attrs = parseAttributes(match[2] ?? '');
      const el = new MockElement(tagName, attrs);
      el.parentNode = currentParent;
      currentParent.childNodes.push(el);
      if (!isSelfClosing) {
        stack.push(el);
      }
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < clean.length) {
    const tail = decodeEntities(clean.slice(lastIndex));
    if (tail.length > 0) {
      const currentParent = stack[stack.length - 1];
      const textNode = new MockTextNode(tail);
      textNode.parentNode = currentParent;
      currentParent.childNodes.push(textNode);
    }
  }

  return root.childNodes;
}

function matchesSimpleSelector(el: MockElement, selector: string): boolean {
  let rest = selector.trim();
  if (!rest || rest === '*') return true;

  if (rest.includes(':checked')) {
    if (!el.checked) return false;
    rest = rest.replace(/:checked/g, '');
  }
  if (rest.includes(':disabled')) {
    if (!el.disabled) return false;
    rest = rest.replace(/:disabled/g, '');
  }

  const attrPattern = /\[([a-zA-Z0-9_-]+)(?:([*^$]?=)(?:"([^"]*)"|'([^']*)'|([^\s\]]+))(?:\s+([iI]))?)?\]/g;
  let attrMatch: RegExpExecArray | null;
  while ((attrMatch = attrPattern.exec(rest)) !== null) {
    const attrName = attrMatch[1].toLowerCase();
    const op = attrMatch[2];
    const expectedRaw = attrMatch[3] ?? attrMatch[4] ?? attrMatch[5] ?? '';
    const caseInsensitive = Boolean(attrMatch[6]);
    const actualRaw = el.getAttribute(attrName);

    if (actualRaw === null) return false;
    if (op) {
      const actual = caseInsensitive ? actualRaw.toLowerCase() : actualRaw;
      const expected = caseInsensitive ? expectedRaw.toLowerCase() : expectedRaw;
      if (op === '=' && actual !== expected) return false;
      if (op === '*=' && !actual.includes(expected)) return false;
      if (op === '^=' && !actual.startsWith(expected)) return false;
      if (op === '$=' && !actual.endsWith(expected)) return false;
    }
  }
  rest = rest.replace(attrPattern, '');

  const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
  if (idMatch) {
    if (el.id !== idMatch[1]) return false;
    rest = rest.replace(/#[a-zA-Z0-9_-]+/g, '');
  }

  const classMatches = [...rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
  for (const cm of classMatches) {
    if (!el.classList.contains(cm[1])) return false;
  }
  rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, '');

  const tag = rest.trim();
  if (tag && tag !== '*') {
    if (el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
  }

  return true;
}

function matchesSelectorBranch(el: MockElement, branch: string): boolean {
  const normalized = branch.replace(/\s*>\s*/g, ' > ').trim();
  const tokens = normalized.split(/\s+/);
  if (tokens.length === 0) return false;

  if (!matchesSimpleSelector(el, tokens[tokens.length - 1])) {
    return false;
  }

  let current: MockElement | null = el;
  for (let i = tokens.length - 2; i >= 0; i--) {
    const token = tokens[i];
    if (token === '>') {
      i -= 1;
      if (i < 0) return false;
      current = current?.parentNode ?? null;
      if (!current || !matchesSimpleSelector(current, tokens[i])) {
        return false;
      }
    } else {
      let ancestor = current?.parentNode ?? null;
      while (ancestor && !matchesSimpleSelector(ancestor, token)) {
        ancestor = ancestor.parentNode;
      }
      if (!ancestor) return false;
      current = ancestor;
    }
  }
  return true;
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
  };
}

const OriginalFormData = globalThis.FormData;
const originalDocument = (globalThis as Record<string, unknown>).document;
const originalLocalStorage = (globalThis as Record<string, unknown>).localStorage;
let activeContainer: MockElement | null = null;

class MockFormData extends OriginalFormData {
  constructor(form?: unknown) {
    if (form instanceof MockElement) {
      super();
      for (const field of form.querySelectorAll('input, select, textarea')) {
        if (!field.name || field.disabled) continue;
        if (field.type === 'checkbox' || field.type === 'radio') {
          if (field.checked) {
            this.append(field.name, field.value || 'on');
          }
        } else if (field.type === 'file') {
          if (field.files[0]) {
            this.append(field.name, field.files[0] as unknown as Blob);
          }
        } else {
          this.append(field.name, field.value);
        }
      }
      return;
    }
    super(form as HTMLFormElement | undefined);
  }
}

beforeEach(() => {
  globalThis.FormData = MockFormData as unknown as typeof FormData;
  (globalThis as Record<string, unknown>).localStorage = createMockStorage({ shopiq_lang: 'fr' });
  (globalThis as Record<string, unknown>).document = {
    documentElement: { lang: 'fr' },
    createElement: (tag: string) => new MockElement(tag),
    createTextNode: (text: string) => new MockTextNode(text),
    getElementById: (id: string) => activeContainer?.getElementById(id) ?? null,
    querySelector: (sel: string) => activeContainer?.querySelector(sel) ?? null,
    querySelectorAll: (sel: string) => activeContainer?.querySelectorAll(sel) ?? [],
  };
  setLocale('fr');
});

afterEach(() => {
  activeContainer = null;
  globalThis.FormData = OriginalFormData;
  if (originalLocalStorage === undefined) {
    delete (globalThis as Record<string, unknown>).localStorage;
  } else {
    (globalThis as Record<string, unknown>).localStorage = originalLocalStorage;
  }
  if (originalDocument === undefined) {
    delete (globalThis as Record<string, unknown>).document;
  } else {
    (globalThis as Record<string, unknown>).document = originalDocument;
  }
});

// ---------------------------------------------------------------------------
// Test Helpers & Fixtures
// ---------------------------------------------------------------------------

function isoDateOffset(daysOffset: number): string {
  const date = new Date(Date.now() + daysOffset * 86_400_000);
  return date.toISOString().slice(0, 10);
}

async function flushAsync(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 25));
}

function createContainer(): MockElement {
  const el = new MockElement('div', { id: 'view-root' });
  activeContainer = el;
  return el;
}

interface ProductFixture {
  id: number;
  name: string;
  category: string;
  price: number;
  cost: number;
  stock: number;
  threshold: number;
  perishable: number;
  expiry_date: string | null;
  sensitivity: string;
}

function makeSampleProducts(): ProductFixture[] {
  return [
    {
      id: 1,
      name: 'Chocolat Chaud Épicé',
      category: 'Boissons Chaudes',
      price: 6.5,
      cost: 1.8,
      stock: 40,
      threshold: 15,
      perishable: 1,
      expiry_date: isoDateOffset(1),
      sensitivity: 'Froid',
    },
    {
      id: 2,
      name: 'Gaufre de Liège',
      category: 'Snacks Sucrés',
      price: 5.0,
      cost: 1.2,
      stock: 5,
      threshold: 10,
      perishable: 1,
      expiry_date: isoDateOffset(60),
      sensitivity: 'Neutre',
    },
    {
      id: 3,
      name: 'Bonnet Laine Boston',
      category: 'Merchandise',
      price: 24.0,
      cost: 8.0,
      stock: 20,
      threshold: 5,
      perishable: 0,
      expiry_date: null,
      sensitivity: 'Neutre',
    },
  ];
}

function makeSampleSales() {
  return [
    {
      id: 1,
      date: '2026-11-15',
      product_name: 'Chocolat Chaud Épicé',
      quantity: 30,
      revenue: 195.0,
      total_revenue: 195.0,
      transaction_count: 25,
      star_product: 'Chocolat Chaud Épicé',
      context_notes: 'Froid matinal à Boston Common',
    },
    {
      id: 2,
      date: '2026-11-16',
      product_name: 'Gaufre de Liège',
      quantity: 22,
      revenue: 110.0,
      total_revenue: 110.0,
    },
  ];
}

interface MockCtxOptions {
  createError?: Error;
  patchError?: Error;
  deleteError?: Error;
  patchResponseOverride?: (product: ProductFixture, payload: { delta?: number; stock?: number }) => ProductFixture;
}

function createMockCtx(
  initialProducts = makeSampleProducts(),
  initialSales = makeSampleSales(),
  options: MockCtxOptions = {}
) {
  let products = [...initialProducts];
  let sales = [...initialSales];
  const calls = {
    getProducts: 0,
    createProduct: [] as unknown[],
    patchProduct: [] as Array<{ id: string | number; payload: { delta?: number; stock?: number } }>,
    deleteProduct: [] as Array<string | number>,
    getSales: 0,
    createDailySale: [] as unknown[],
    importSalesBatch: [] as unknown[],
    refreshData: 0,
    toasts: [] as Array<{ message: string; type?: string }>,
  };

  const ctx = {
    api: {
      async getProducts() {
        calls.getProducts += 1;
        return products;
      },
      async createProduct(payload: Record<string, unknown>) {
        calls.createProduct.push(payload);
        if (options.createError) throw options.createError;
        const created = { id: products.length + 100, ...payload } as ProductFixture;
        products = [...products, created];
        return created;
      },
      async patchProduct(id: string | number, payload: { delta?: number; stock?: number }) {
        calls.patchProduct.push({ id, payload });
        if (options.patchError) throw options.patchError;
        const idx = products.findIndex((p) => String(p.id) === String(id));
        if (idx === -1) throw new Error('Product not found');
        const current = products[idx];
        const nextProduct = options.patchResponseOverride
          ? options.patchResponseOverride(current, payload)
          : {
              ...current,
              stock:
                typeof payload.stock === 'number'
                  ? payload.stock
                  : Math.max(0, current.stock + Number(payload.delta ?? 0)),
            };
        products = products.map((p, i) => (i === idx ? nextProduct : p));
        return nextProduct;
      },
      async deleteProduct(id: string | number) {
        calls.deleteProduct.push(id);
        if (options.deleteError) throw options.deleteError;
        products = products.filter((p) => String(p.id) !== String(id));
        return { success: true, id };
      },
      async getSales() {
        calls.getSales += 1;
        return sales;
      },
      async createDailySale(payload: Record<string, unknown>) {
        calls.createDailySale.push(payload);
        const created = { id: sales.length + 100, ...payload };
        sales = [...sales, created as typeof sales[number]];
        return created;
      },
      async importSalesBatch(records: unknown[]) {
        calls.importSalesBatch.push(records);
        return { imported: records.length, count: records.length };
      },
    },
    getState() {
      return { products, sales };
    },
    async refreshData() {
      calls.refreshData += 1;
    },
    showToast(message: string, type?: string) {
      calls.toasts.push({ message, type });
    },
  };

  return {
    ctx,
    calls,
    setProducts(next: ProductFixture[]) {
      products = [...next];
    },
    setSales(next: ReturnType<typeof makeSampleSales>) {
      sales = [...next];
    },
  };
}

function findField(root: MockElement, candidates: string[]): MockElement | null {
  for (const key of candidates) {
    const byName = root.querySelector(`[name="${key}"]`);
    if (byName) return byName;
  }
  for (const key of candidates) {
    const byId = root.querySelector(`[id*="${key}" i]`);
    if (byId) return byId;
  }
  return null;
}

function setFieldValue(field: MockElement, value: string): void {
  field.value = value;
  field.dispatchEvent(new MockEvent('input', { bubbles: true }));
  field.dispatchEvent(new MockEvent('change', { bubbles: true }));
}

function findKpiCardText(container: MockElement, labelPattern: RegExp): string {
  const leaf = container
    .querySelectorAll('*')
    .find((el) => el.children.length === 0 && labelPattern.test(el.textContent.trim()));
  if (!leaf) return '';
  let current: MockElement | null = leaf.parentNode;
  while (current && current !== container) {
    const text = current.textContent.trim();
    if (/\d/.test(text)) {
      return text;
    }
    current = current.parentNode;
  }
  return '';
}

function findRowForProduct(container: MockElement, productId: number | string): MockElement | null {
  const rows = container.querySelectorAll('tbody tr, tr[data-id], tr[data-product-id]');
  return (
    rows.find(
      (r) =>
        r.dataset.id === String(productId) ||
        r.dataset.productId === String(productId) ||
        r.querySelector(`[data-id="${productId}"], [data-product-id="${productId}"]`) !== null
    ) ?? null
  );
}

function findRestockOneBtn(container: MockElement, productId: number | string): MockElement | null {
  const row = findRowForProduct(container, productId);
  const scope = row ?? container;
  return (
    scope.querySelector(`[data-action="restock-one"][data-id="${productId}"]`) ??
    scope.querySelector(`[data-delta="1"][data-id="${productId}"]`) ??
    scope
      .querySelectorAll('button')
      .find(
        (b) =>
          (b.dataset.id === String(productId) || b.dataset.productId === String(productId)) &&
          (b.dataset.action === 'restock-one' || b.dataset.delta === '1' || /^\s*\+1\s*$/.test(b.textContent))
      ) ??
    null
  );
}

function findRestockTenBtn(container: MockElement, productId: number | string): MockElement | null {
  const row = findRowForProduct(container, productId);
  const scope = row ?? container;
  return (
    scope.querySelector(`[data-action="restock"][data-id="${productId}"]`) ??
    scope.querySelector(`[data-delta="10"][data-id="${productId}"]`) ??
    scope
      .querySelectorAll('button')
      .find(
        (b) =>
          (b.dataset.id === String(productId) || b.dataset.productId === String(productId)) &&
          ((b.dataset.action === 'restock' && b.dataset.delta !== '1') ||
            b.dataset.delta === '10' ||
            /^\s*\+10\s*$/.test(b.textContent))
      ) ??
    null
  );
}

// ---------------------------------------------------------------------------
// 1. Catalog Modal Inputs: step="0.01" & price >= 0
// ---------------------------------------------------------------------------

test('inventory_sales_views: #modalProdPrice and #modalProdCost inputs use step="0.01"', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const priceInput = container.getElementById('modalProdPrice');
  const costInput = container.getElementById('modalProdCost');

  assert.ok(priceInput, '#modalProdPrice input must exist');
  assert.ok(costInput, '#modalProdCost input must exist');
  assert.equal(priceInput.getAttribute('step'), '0.01', '#modalProdPrice must use step="0.01"');
  assert.equal(costInput.getAttribute('step'), '0.01', '#modalProdCost must use step="0.01"');
});

test('inventory_sales_views: #addProductForm accepts decimal price and cost (e.g. 4.25 and 1.75)', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const form = container.getElementById('addProductForm');
  assert.ok(form, '#addProductForm must exist');

  const nameInput = findField(form, ['name', 'productName', 'modalProdName']);
  const priceInput = form.querySelector('#modalProdPrice') ?? findField(form, ['price']);
  const costInput = form.querySelector('#modalProdCost') ?? findField(form, ['cost']);
  const stockInput = findField(form, ['stock', 'modalProdStock']);

  assert.ok(nameInput && priceInput && costInput && stockInput);
  setFieldValue(nameInput, 'Cookie Vanille');
  setFieldValue(priceInput, '4.25');
  setFieldValue(costInput, '1.75');
  setFieldValue(stockInput, '18');

  form.dispatchEvent(new MockEvent('submit', { bubbles: true }));
  await flushAsync();

  assert.equal(calls.createProduct.length, 1, 'createProduct must be called for decimal price 4.25');
  const payload = calls.createProduct[0] as Record<string, unknown>;
  assert.equal(Number(payload.price), 4.25);
  assert.equal(Number(payload.cost), 1.75);
});

test('inventory_sales_views: #addProductForm accepts price === 0 instead of rejecting zero price', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const form = container.getElementById('addProductForm');
  assert.ok(form, '#addProductForm must exist');

  const nameInput = findField(form, ['name', 'productName', 'modalProdName']);
  const priceInput = form.querySelector('#modalProdPrice') ?? findField(form, ['price']);
  const costInput = form.querySelector('#modalProdCost') ?? findField(form, ['cost']);
  const stockInput = findField(form, ['stock', 'modalProdStock']);

  assert.ok(nameInput && priceInput && stockInput);
  setFieldValue(nameInput, 'Échantillon Dégustation');
  setFieldValue(priceInput, '0');
  if (costInput) setFieldValue(costInput, '0.25');
  setFieldValue(stockInput, '50');

  form.dispatchEvent(new MockEvent('submit', { bubbles: true }));
  await flushAsync();

  assert.equal(calls.createProduct.length, 1, 'Submitting with price=0 must call api.createProduct');
  const payload = calls.createProduct[0] as Record<string, unknown>;
  assert.equal(payload.price, 0, 'Payload price must be 0');
  assert.ok(
    !calls.toasts.some((toast) => toast.type === 'error'),
    'Zero price must not trigger a validation error toast'
  );
});

test('inventory_sales_views: #addProductForm rejects negative price without calling API and shows error toast', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const form = container.getElementById('addProductForm');
  assert.ok(form, '#addProductForm must exist');

  const nameInput = findField(form, ['name', 'productName', 'modalProdName'])!;
  const priceInput = form.querySelector('#modalProdPrice') ?? findField(form, ['price'])!;
  const stockInput = findField(form, ['stock', 'modalProdStock'])!;

  setFieldValue(nameInput, 'Produit Invalide');
  setFieldValue(priceInput, '-2.5');
  setFieldValue(stockInput, '10');

  form.dispatchEvent(new MockEvent('submit', { bubbles: true }));
  await flushAsync();

  assert.equal(calls.createProduct.length, 0, 'Negative price must not call api.createProduct');
  assert.ok(
    calls.toasts.some((toast) => toast.type === 'error'),
    'Negative price must trigger an error toast'
  );
});

// ---------------------------------------------------------------------------
// 2. Catalog Add & Delete Sync (DOM, KPIs, refreshData, Error handling)
// ---------------------------------------------------------------------------

test('inventory_sales_views: #addProductForm updates catalog list, KPIs, and invokes ctx.refreshData()', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const initialRefreshCount = calls.refreshData;
  const kpiBefore = findKpiCardText(container, /références actives|active skus/i);
  assert.ok(kpiBefore.includes('3'), `Expected initial SKU count 3 in "${kpiBefore}"`);

  const form = container.getElementById('addProductForm')!;
  setFieldValue(findField(form, ['name', 'productName', 'modalProdName'])!, 'Brioche Maple');
  setFieldValue(form.querySelector('#modalProdPrice') ?? findField(form, ['price'])!, '4.5');
  setFieldValue(findField(form, ['stock', 'modalProdStock'])!, '12');

  form.dispatchEvent(new MockEvent('submit', { bubbles: true }));
  await flushAsync();

  assert.equal(calls.createProduct.length, 1);
  assert.ok(container.textContent.includes('Brioche Maple'), 'New product must appear in catalog list');
  const kpiAfter = findKpiCardText(container, /références actives|active skus/i);
  assert.ok(kpiAfter.includes('4'), `Total SKUs KPI must refresh from 3 to 4, got "${kpiAfter}"`);
  assert.ok(
    calls.refreshData > initialRefreshCount,
    'Submitting #addProductForm must invoke ctx.refreshData()'
  );
});

test('inventory_sales_views: delete button calls api.deleteProduct, removes row, updates KPIs, and calls ctx.refreshData()', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const initialRefreshCount = calls.refreshData;
  const deleteBtn = container.querySelector('[data-action="delete"][data-id="2"]');
  assert.ok(deleteBtn, 'Delete button with data-action="delete" and data-id="2" must exist');

  deleteBtn.click();
  await flushAsync();

  assert.equal(calls.deleteProduct.length, 1);
  assert.equal(Number(calls.deleteProduct[0]), 2);
  assert.ok(!container.textContent.includes('Gaufre de Liège'), 'Deleted product must be removed from DOM');
  const kpiAfter = findKpiCardText(container, /références actives|active skus/i);
  assert.ok(kpiAfter.includes('2'), `Total SKUs KPI must decrease from 3 to 2, got "${kpiAfter}"`);
  assert.ok(
    calls.refreshData > initialRefreshCount,
    'Deleting a product must invoke ctx.refreshData()'
  );
});

test('inventory_sales_views: delete failure preserves row, keeps KPIs unchanged, and shows error toast', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx(undefined, undefined, {
    deleteError: new Error('Server 500 delete error'),
  });

  mountCatalogView(container, ctx);
  await flushAsync();

  const initialRefreshCount = calls.refreshData;
  const deleteBtn = container.querySelector('[data-action="delete"][data-id="2"]')!;
  deleteBtn.click();
  await flushAsync();

  assert.equal(calls.deleteProduct.length, 1);
  assert.ok(
    container.textContent.includes('Gaufre de Liège'),
    'Product must NOT be removed from DOM when api.deleteProduct fails'
  );
  const kpiAfter = findKpiCardText(container, /références actives|active skus/i);
  assert.ok(kpiAfter.includes('3'), `KPI total must remain 3 when delete fails, got "${kpiAfter}"`);
  assert.equal(calls.refreshData, initialRefreshCount, 'refreshData must not be called on delete error');
  assert.ok(
    calls.toasts.some((toast) => toast.type === 'error'),
    'Error toast must be shown on delete failure'
  );
});

// ---------------------------------------------------------------------------
// 3. Restock +1 and +10 Buttons & Real patchProduct Persistence
// ---------------------------------------------------------------------------

test('inventory_sales_views: every product row renders both +1 and +10 buttons with data-id and action/delta attributes', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const products = makeSampleProducts();
  const { ctx } = createMockCtx(products);

  mountCatalogView(container, ctx);
  await flushAsync();

  for (const prod of products) {
    const plusOne = findRestockOneBtn(container, prod.id);
    const plusTen = findRestockTenBtn(container, prod.id);

    assert.ok(plusOne, `Product ${prod.id} row must render a +1 button`);
    assert.ok(plusTen, `Product ${prod.id} row must render a +10 button`);

    assert.equal(plusOne.textContent.trim(), '+1', `Product ${prod.id} +1 button must be labeled "+1"`);
    assert.equal(plusTen.textContent.trim(), '+10', `Product ${prod.id} +10 button must be labeled "+10"`);

    assert.equal(
      plusOne.dataset.id ?? plusOne.dataset.productId,
      String(prod.id),
      `+1 button must carry data-id="${prod.id}"`
    );
    assert.equal(
      plusTen.dataset.id ?? plusTen.dataset.productId,
      String(prod.id),
      `+10 button must carry data-id="${prod.id}"`
    );

    assert.ok(
      plusOne.dataset.action === 'restock-one' || plusOne.dataset.delta === '1',
      `+1 button must have data-action="restock-one" or data-delta="1"`
    );
    assert.ok(
      plusTen.dataset.action === 'restock' || plusTen.dataset.delta === '10',
      `+10 button must have data-action="restock" or data-delta="10"`
    );
  }
});

test('inventory_sales_views: clicking +1 calls api.patchProduct(id, { delta: 1 }), updates stock & KPIs from response, and calls refreshData', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  // Return server-authoritative stock 11 when delta 1 is applied to product 2 (stock 5 -> 11)
  // so we verify the UI uses the API response and clears low-stock KPI (threshold 10)
  const { ctx, calls } = createMockCtx(undefined, undefined, {
    patchResponseOverride: (prod) => ({ ...prod, stock: 11 }),
  });

  mountCatalogView(container, ctx);
  await flushAsync();

  const lowBefore = findKpiCardText(container, /sous le seuil|below threshold/i);
  assert.ok(lowBefore.includes('1'), `Expected initial low-stock KPI 1 in "${lowBefore}"`);
  const initialRefreshCount = calls.refreshData;

  const plusOneBtn = findRestockOneBtn(container, 2);
  assert.ok(plusOneBtn, '+1 button for product 2 must exist');

  plusOneBtn.click();
  await flushAsync();

  assert.equal(calls.patchProduct.length, 1, 'Clicking +1 must call api.patchProduct once');
  assert.equal(Number(calls.patchProduct[0].id), 2);
  assert.deepEqual(calls.patchProduct[0].payload, { delta: 1 });

  const row2 = findRowForProduct(container, 2);
  assert.ok(row2 && row2.textContent.includes('11'), 'Row must display updated stock from API response (11)');
  const lowAfter = findKpiCardText(container, /sous le seuil|below threshold/i);
  assert.ok(
    lowAfter.includes('0'),
    `Low-stock KPI must refresh from 1 to 0 when stock crosses threshold, got "${lowAfter}"`
  );
  assert.ok(calls.refreshData > initialRefreshCount, 'Clicking +1 must invoke ctx.refreshData()');
});

test('inventory_sales_views: clicking +10 calls api.patchProduct(id, { delta: 10 }), updates stock & KPIs, and calls refreshData', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const initialRefreshCount = calls.refreshData;
  const valueBefore = findKpiCardText(container, /valeur du stock|stock value/i);

  const plusTenBtn = findRestockTenBtn(container, 3);
  assert.ok(plusTenBtn, '+10 button for product 3 must exist');

  plusTenBtn.click();
  await flushAsync();

  assert.equal(calls.patchProduct.length, 1, 'Clicking +10 must persist via api.patchProduct (not local-only mock)');
  assert.equal(Number(calls.patchProduct[0].id), 3);
  assert.deepEqual(calls.patchProduct[0].payload, { delta: 10 });

  const row3 = findRowForProduct(container, 3);
  assert.ok(row3 && row3.textContent.includes('30'), 'Product 3 stock must update from 20 to 30');

  const valueAfter = findKpiCardText(container, /valeur du stock|stock value/i);
  assert.notEqual(valueAfter, valueBefore, 'Stock value KPI must update after +10 restock');
  assert.ok(calls.refreshData > initialRefreshCount, 'Clicking +10 must invoke ctx.refreshData()');
});

test('inventory_sales_views: patchProduct API error on +1/+10 does not falsely mutate stock or KPIs and shows error toast', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx(undefined, undefined, {
    patchError: new Error('Network failure'),
  });

  mountCatalogView(container, ctx);
  await flushAsync();

  const valueBefore = findKpiCardText(container, /valeur du stock|stock value/i);
  const initialRefreshCount = calls.refreshData;

  const plusOneBtn = findRestockOneBtn(container, 3)!;
  plusOneBtn.click();
  await flushAsync();

  assert.equal(calls.patchProduct.length, 1);
  const row3AfterOne = findRowForProduct(container, 3)!;
  assert.ok(row3AfterOne.textContent.includes('20'), 'Stock must remain 20 after failed +1');
  assert.ok(!row3AfterOne.textContent.includes('21'), 'Stock must not falsely become 21');
  assert.equal(findKpiCardText(container, /valeur du stock|stock value/i), valueBefore);
  assert.equal(calls.refreshData, initialRefreshCount);
  assert.ok(calls.toasts.some((toast) => toast.type === 'error'), 'Error toast must be shown on +1 failure');

  const plusTenBtn = findRestockTenBtn(container, 3)!;
  plusTenBtn.click();
  await flushAsync();

  assert.equal(calls.patchProduct.length, 2);
  const row3AfterTen = findRowForProduct(container, 3)!;
  assert.ok(row3AfterTen.textContent.includes('20'), 'Stock must remain 20 after failed +10');
  assert.ok(!row3AfterTen.textContent.includes('30'), 'Stock must not falsely become 30');
  assert.equal(calls.toasts.filter((toast) => toast.type === 'error').length, 2);
});

// ---------------------------------------------------------------------------
// 4. Full FR/EN i18n in catalogView.js
// ---------------------------------------------------------------------------

test('inventory_sales_views: catalogView renders FR strings initially and live-translates all sections on setLocale("en") and back to "fr"', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx } = createMockCtx();

  setLocale('fr');
  mountCatalogView(container, ctx);
  await flushAsync();

  assert.ok(container.textContent.includes(t('catalog.title', undefined, 'fr')), 'FR title must render');
  assert.ok(container.textContent.includes(t('catalog.kpiTotalLabel', undefined, 'fr')), 'FR KPI label must render');
  assert.ok(container.textContent.includes(t('catalog.filterExpiring', undefined, 'fr')), 'FR filter must render');
  assert.ok(container.textContent.includes(t('catalog.colFreshness', undefined, 'fr')), 'FR table header must render');
  assert.ok(container.textContent.includes(t('common.nonPerishable', undefined, 'fr')), 'FR badge must render');
  assert.ok(container.textContent.includes(t('common.delete', undefined, 'fr')), 'FR delete button must render');
  assert.ok(container.textContent.includes(t('catalog.modalSubmitBtn', undefined, 'fr')), 'FR modal button must render');

  setLocale('en');
  await flushAsync();

  assert.equal(getLocale(), 'en');
  assert.ok(container.textContent.includes(t('catalog.title', undefined, 'en')), 'EN title must update on locale change');
  assert.ok(container.textContent.includes(t('catalog.addBtn', undefined, 'en')), 'EN add button must update');
  assert.ok(container.textContent.includes(t('catalog.kpiTotalLabel', undefined, 'en')), 'EN KPI total label must update');
  assert.ok(container.textContent.includes(t('catalog.kpiValueLabel', undefined, 'en')), 'EN KPI value label must update');
  assert.ok(container.textContent.includes(t('catalog.filterAll', undefined, 'en')), 'EN filter "All" must update');
  assert.ok(container.textContent.includes(t('catalog.filterExpiring', undefined, 'en')), 'EN filter "Expiring soon" must update');
  assert.ok(container.textContent.includes(t('catalog.filterLow', undefined, 'en')), 'EN filter "Low stock" must update');
  assert.ok(container.textContent.includes(t('catalog.colFreshness', undefined, 'en')), 'EN table header must update');
  assert.ok(container.textContent.includes(t('catalog.colStock', undefined, 'en')), 'EN stock header must update');
  assert.ok(container.textContent.includes(t('common.nonPerishable', undefined, 'en')), 'EN Non-perishable badge must update');
  assert.ok(container.textContent.includes(t('common.healthy', undefined, 'en')), 'EN Healthy badge must update');
  assert.ok(container.textContent.includes(t('common.lowStock', undefined, 'en')), 'EN Low stock badge must update');
  assert.ok(container.textContent.includes(t('catalog.modalTitle', undefined, 'en')), 'EN modal title must update');
  assert.ok(container.textContent.includes(t('catalog.modalSubmitBtn', undefined, 'en')), 'EN modal submit must update');
  assert.ok(container.textContent.includes(t('common.delete', undefined, 'en')), 'EN Delete button must update');
  assert.ok(!container.textContent.includes('Supprimer'), 'Old FR Delete label must not remain in EN mode');

  setLocale('fr');
  await flushAsync();

  assert.ok(container.textContent.includes(t('catalog.title', undefined, 'fr')), 'FR title must restore on switch back');
  assert.ok(container.textContent.includes(t('common.delete', undefined, 'fr')), 'FR delete button must restore');
});

// ---------------------------------------------------------------------------
// 5. Full FR/EN i18n in salesView.js + Preserved Functionality
// ---------------------------------------------------------------------------

test('inventory_sales_views: salesView translates labels, buttons, and history source tags when switching fr <-> en', async () => {
  const { mountSalesView } = await import(SALES_VIEW_PATH);
  const container = createContainer();
  const { ctx } = createMockCtx();

  setLocale('fr');
  mountSalesView(container, ctx);
  await flushAsync();

  assert.ok(container.textContent.includes(t('sales.title', undefined, 'fr')));
  assert.ok(container.textContent.includes(t('sales.dailyTitle', undefined, 'fr')));
  assert.ok(container.textContent.includes(t('sales.saveDailyBtn', undefined, 'fr')));
  assert.ok(container.textContent.includes(t('sales.csvTitle', undefined, 'fr')));
  assert.ok(container.textContent.includes(t('sales.historyTitle', undefined, 'fr')));
  assert.ok(container.textContent.includes(t('sales.sourceDeclared', undefined, 'fr')));
  assert.ok(container.textContent.includes(t('sales.sourceCsv', undefined, 'fr')));

  setLocale('en');
  await flushAsync();

  assert.ok(container.textContent.includes(t('sales.title', undefined, 'en')), 'EN sales title must render');
  assert.ok(container.textContent.includes(t('sales.dailyTitle', undefined, 'en')), 'EN daily heading must render');
  assert.ok(container.textContent.includes(t('sales.saveDailyBtn', undefined, 'en')), 'EN save button must render');
  assert.ok(container.textContent.includes(t('sales.csvTitle', undefined, 'en')), 'EN CSV heading must render');
  assert.ok(container.textContent.includes(t('sales.csvImportBtn', undefined, 'en')), 'EN CSV import button must render');
  assert.ok(container.textContent.includes(t('sales.csvSimulateBtn', undefined, 'en')), 'EN CSV simulate button must render');
  assert.ok(container.textContent.includes(t('sales.historyTitle', undefined, 'en')), 'EN history title must render');
  assert.ok(container.textContent.includes(t('sales.sourceDeclared', undefined, 'en')), 'EN "Logged" source tag must render');
  assert.ok(container.textContent.includes(t('sales.sourceCsv', undefined, 'en')), 'EN "CSV" source tag must render');
  assert.ok(!container.textContent.includes('Déclaré'), 'FR "Déclaré" tag must be translated in EN mode');

  setLocale('fr');
  await flushAsync();

  assert.ok(container.textContent.includes(t('sales.title', undefined, 'fr')));
  assert.ok(container.textContent.includes(t('sales.sourceDeclared', undefined, 'fr')));
});

test('inventory_sales_views: salesView translates empty history state and toasts in EN and FR', async () => {
  const { mountSalesView } = await import(SALES_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx(makeSampleProducts(), []);

  setLocale('fr');
  mountSalesView(container, ctx);
  await flushAsync();

  assert.ok(
    container.textContent.includes(t('sales.historyEmpty', undefined, 'fr')),
    'FR empty history state must render'
  );

  setLocale('en');
  await flushAsync();

  assert.ok(
    container.textContent.includes(t('sales.historyEmpty', undefined, 'en')),
    'EN empty history state must render after setLocale("en")'
  );

  const form =
    container.querySelectorAll('form').find((f) => findField(f, ['total_revenue', 'revenue']) !== null) ??
    container.querySelector('form')!;
  const revInput = findField(form, ['total_revenue', 'revenue'])!;
  setFieldValue(revInput, '');
  form.dispatchEvent(new MockEvent('submit', { bubbles: true }));
  await flushAsync();

  assert.ok(
    calls.toasts.some(
      (toast) => toast.type === 'error' && toast.message === t('sales.toastDailyRequired', undefined, 'en')
    ),
    'Error toast must use English translation when locale is "en"'
  );

  const dateInput = findField(form, ['date'])!;
  setFieldValue(dateInput, '2026-11-24');
  setFieldValue(revInput, '640.5');
  form.dispatchEvent(new MockEvent('submit', { bubbles: true }));
  await flushAsync();

  assert.equal(calls.createDailySale.length, 1);
  assert.ok(
    calls.toasts.some((toast) => toast.type === 'success' && /saved/i.test(toast.message)),
    'Success toast must be in English when locale is "en"'
  );
});

test('inventory_sales_views: salesView preserves parseCsvSalesText and importSalesBatch after locale switch to EN', async () => {
  const { mountSalesView, parseCsvSalesText } = await import(SALES_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  setLocale('en');
  const parsed = parseCsvSalesText('date,produit,quantite,total\n2026-11-21,Chocolat Chaud Épicé,12,78');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].quantity, 12);

  mountSalesView(container, ctx);
  await flushAsync();

  const csvTextarea =
    container.querySelector('textarea[name*="csv" i], textarea[id*="csv" i]') ??
    container.querySelectorAll('textarea').find((el) => !el.closest('form')?.querySelector('[name="total_revenue"]')) ??
    container.querySelector('textarea')!;
  setFieldValue(csvTextarea, 'date,produit,quantite,total\n2026-11-22,Gaufre de Liège,15,75.00');

  const importBtn =
    container.querySelector('[data-action="import-csv"]') ??
    container.querySelectorAll('button').find((b) => b.textContent.includes(t('sales.csvImportBtn', undefined, 'en')));
  assert.ok(importBtn, 'EN Import CSV button must be found');
  importBtn.click();
  await flushAsync();

  assert.equal(calls.importSalesBatch.length, 1, 'importSalesBatch must be called after EN locale switch');
  const records = calls.importSalesBatch[0] as Array<Record<string, unknown>>;
  assert.equal(records[0].date, '2026-11-22');
  assert.equal(records[0].product_name, 'Gaufre de Liège');
  assert.equal(Number(records[0].quantity), 15);
  assert.equal(Number(records[0].revenue), 75);
});

// ---------------------------------------------------------------------------
// 6. Contract Tests: public/js/api.js (patchProduct) & public/js/i18n.js (onLocaleChange)
// ---------------------------------------------------------------------------

test('inventory_sales_views: contract test - catalogView calls api.patchProduct exported by public/js/api.js with PATCH /api/products/:id', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();

  const requests: Array<{ url: string; method: string; body: unknown }> = [];
  let products = makeSampleProducts();

  const api = createApiClient('', async (url: string | URL | Request, options?: RequestInit) => {
    const method = (options?.method ?? 'GET').toUpperCase();
    const body = typeof options?.body === 'string' ? JSON.parse(options.body) : null;
    requests.push({ url: String(url), method, body });

    const patchMatch = String(url).match(/^\/api\/products\/(\d+)$/);
    if (method === 'PATCH' && patchMatch) {
      const id = Number(patchMatch[1]);
      products = products.map((p) =>
        p.id === id ? { ...p, stock: p.stock + Number(body?.delta ?? 0) } : p
      );
      const updated = products.find((p) => p.id === id);
      return new Response(JSON.stringify(updated), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    return new Response(JSON.stringify(products), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  });

  mountCatalogView(container, {
    api,
    getState: () => ({ products, sales: [] }),
    refreshData: async () => {},
    showToast: () => {},
  });
  await flushAsync();

  const plusOne = findRestockOneBtn(container, 1);
  assert.ok(plusOne, '+1 button for product 1 must exist');
  plusOne.click();
  await flushAsync();

  const plusTen = findRestockTenBtn(container, 2);
  assert.ok(plusTen, '+10 button for product 2 must exist');
  plusTen.click();
  await flushAsync();

  const patchOneCall = requests.find((r) => r.method === 'PATCH' && r.url === '/api/products/1');
  const patchTenCall = requests.find((r) => r.method === 'PATCH' && r.url === '/api/products/2');

  assert.ok(patchOneCall, 'Clicking +1 must send PATCH /api/products/1 via public/js/api.js');
  assert.deepEqual(patchOneCall.body, { delta: 1 });

  assert.ok(patchTenCall, 'Clicking +10 must send PATCH /api/products/2 via public/js/api.js');
  assert.deepEqual(patchTenCall.body, { delta: 10 });
});

test('inventory_sales_views: contract test - catalogView and salesView react to onLocaleChange from public/js/i18n.js', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const { mountSalesView } = await import(SALES_VIEW_PATH);

  const observedLocales: string[] = [];
  const unsubscribe = onLocaleChange((locale: string) => {
    observedLocales.push(locale);
  });

  try {
    const catalogContainer = createContainer();
    const { ctx } = createMockCtx();
    mountCatalogView(catalogContainer, ctx);
    await flushAsync();

    assert.ok(catalogContainer.textContent.includes(t('catalog.title', undefined, 'fr')));

    setLocale('en');
    await flushAsync();
    assert.ok(observedLocales.includes('en'), 'i18n.js onLocaleChange must fire for "en"');
    assert.ok(
      catalogContainer.textContent.includes(t('catalog.title', undefined, 'en')),
      'catalogView must react to onLocaleChange("en")'
    );

    const salesContainer = createContainer();
    mountSalesView(salesContainer, ctx);
    await flushAsync();
    assert.ok(salesContainer.textContent.includes(t('sales.title', undefined, 'en')));

    setLocale('fr');
    await flushAsync();
    assert.ok(observedLocales.includes('fr'), 'i18n.js onLocaleChange must fire for "fr"');
    assert.ok(
      salesContainer.textContent.includes(t('sales.title', undefined, 'fr')),
      'salesView must react to onLocaleChange("fr")'
    );
  } finally {
    unsubscribe();
  }
});
