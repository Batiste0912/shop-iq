import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { setLocale, t, translateCategory } from '../public/js/i18n.js';

const CATALOG_VIEW_PATH = '../public/js/views/catalogView.js';

// ---------------------------------------------------------------------------
// Lightweight Mock DOM (aligned with tests/catalog_sales_views.test.ts)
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

  get lang(): string {
    return this.attributes.lang ?? '';
  }

  set lang(val: string) {
    this.setAttribute('lang', val);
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

// ---------------------------------------------------------------------------
// Global FormData, document, & localStorage shims
// ---------------------------------------------------------------------------

const OriginalFormData = globalThis.FormData;
const originalDocument = (globalThis as Record<string, unknown>).document;
const originalLocalStorage = (globalThis as Record<string, unknown>).localStorage;
let activeContainer: MockElement | null = null;
let docElement = new MockElement('html');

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

function createMockStorage() {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

beforeEach(() => {
  docElement = new MockElement('html');
  globalThis.FormData = MockFormData as unknown as typeof FormData;
  (globalThis as Record<string, unknown>).localStorage = createMockStorage();
  (globalThis as Record<string, unknown>).document = {
    documentElement: docElement,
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
  if (originalDocument === undefined) {
    delete (globalThis as Record<string, unknown>).document;
  } else {
    (globalThis as Record<string, unknown>).document = originalDocument;
  }
  if (originalLocalStorage === undefined) {
    delete (globalThis as Record<string, unknown>).localStorage;
  } else {
    (globalThis as Record<string, unknown>).localStorage = originalLocalStorage;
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
  await new Promise((resolve) => setTimeout(resolve, 20));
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
      name: 'Croissant Amande',
      category: 'Pâtisserie',
      price: 5.0,
      cost: 1.4,
      stock: 5,
      threshold: 10,
      perishable: 1,
      expiry_date: isoDateOffset(3),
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

function createMockCtx(initialProducts = makeSampleProducts()) {
  let products = initialProducts.map((p) => ({ ...p }));
  const calls = {
    getProducts: 0,
    createProduct: [] as Array<Record<string, unknown>>,
    patchProduct: [] as Array<{ id: string | number; payload: Record<string, unknown> }>,
    deleteProduct: [] as Array<string | number>,
    refreshData: 0,
    toasts: [] as Array<{ message: string; type?: string }>,
  };

  const ctx = {
    api: {
      async getProducts() {
        calls.getProducts += 1;
        return products.map((p) => ({ ...p }));
      },
      async createProduct(payload: Record<string, unknown>) {
        calls.createProduct.push(payload);
        const created = { id: products.length + 100, ...payload } as ProductFixture;
        products = [...products, created];
        return created;
      },
      async patchProduct(id: string | number, payload: Record<string, unknown>) {
        calls.patchProduct.push({ id, payload });
        let updated: ProductFixture | undefined;
        products = products.map((p) => {
          if (String(p.id) === String(id)) {
            updated = { ...p, ...payload, id: p.id };
            return updated;
          }
          return p;
        });
        return updated ?? { id, ...payload };
      },
      async deleteProduct(id: string | number) {
        calls.deleteProduct.push(id);
        products = products.filter((p) => String(p.id) !== String(id));
        return { deleted: true, id };
      },
    },
    getState() {
      return { products };
    },
    async refreshData() {
      calls.refreshData += 1;
    },
    showToast(message: string, type?: string) {
      calls.toasts.push({ message, type });
    },
  };

  return { ctx, calls };
}

function setInputValue(el: MockElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new MockEvent('input', { bubbles: true }));
  el.dispatchEvent(new MockEvent('change', { bubbles: true }));
}

function isElementVisible(el: MockElement | null): boolean {
  if (!el) return false;
  if (el.hidden) return false;
  if (el.classList.contains('hidden')) return false;
  if (el.style.display === 'none') return false;
  return true;
}

// ---------------------------------------------------------------------------
// 1. Preserved Element IDs & Row Action Controls
// ---------------------------------------------------------------------------

test('ui_catalog_products: preserves all required catalog and modal element IDs', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const requiredIds = [
    'openProductModalBtn',
    'productModal',
    'addProductForm',
    'modalProdName',
    'modalProdCategory',
    'modalProdSensitivity',
    'modalProdStock',
    'modalProdThreshold',
    'modalProdPrice',
    'modalProdCost',
    'modalProdPerishable',
    'modalProdExpiry',
    'catalogTableBody',
  ];

  for (const id of requiredIds) {
    assert.ok(container.querySelector(`#${id}`) !== null, `Missing required element #${id}`);
  }
});

test('ui_catalog_products: each catalog row renders an edit button [data-action="edit"] alongside existing actions', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const tbody = container.querySelector('#catalogTableBody');
  assert.ok(tbody !== null, '#catalogTableBody must exist');

  const rows = tbody.querySelectorAll('tr');
  assert.equal(rows.length, 3, 'Should render one row per product');

  for (const row of rows) {
    const editBtn = row.querySelector('[data-action="edit"]');
    const deleteBtn = row.querySelector('[data-action="delete"]');
    assert.ok(editBtn !== null, 'Each row must include an Edit button with [data-action="edit"]');
    assert.ok(deleteBtn !== null, 'Each row must preserve its delete button [data-action="delete"]');
    assert.ok(row.textContent.includes('+1'), 'Each row must preserve +1 action');
    assert.ok(row.textContent.includes('+10'), 'Each row must preserve +10 action');
  }
});

// ---------------------------------------------------------------------------
// 2. Edit Mode Pre-fill & PATCH Contract
// ---------------------------------------------------------------------------

test('ui_catalog_products: clicking [data-action="edit"] opens #productModal in edit mode with pre-filled product values', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx } = createMockCtx();
  const products = makeSampleProducts();

  mountCatalogView(container, ctx);
  await flushAsync();

  const editBtn = container.querySelector('#catalogTableBody [data-action="edit"]');
  assert.ok(editBtn !== null, 'Edit button must exist in first product row');
  editBtn.click();
  await flushAsync();

  const modal = container.querySelector('#productModal');
  assert.ok(isElementVisible(modal), '#productModal must open when clicking [data-action="edit"]');

  assert.equal(container.querySelector('#modalProdName')?.value, products[0].name);
  assert.equal(container.querySelector('#modalProdCategory')?.value, products[0].category);
  assert.equal(container.querySelector('#modalProdSensitivity')?.value, products[0].sensitivity);
  assert.equal(Number(container.querySelector('#modalProdStock')?.value), products[0].stock);
  assert.equal(Number(container.querySelector('#modalProdThreshold')?.value), products[0].threshold);
  assert.equal(Number(container.querySelector('#modalProdPrice')?.value), products[0].price);
  assert.equal(Number(container.querySelector('#modalProdCost')?.value), products[0].cost);
  assert.equal(container.querySelector('#modalProdPerishable')?.checked, true);
  assert.equal(container.querySelector('#modalProdExpiry')?.value, products[0].expiry_date);

  assert.ok(
    modal!.textContent.includes(t('catalog.modalEditTitle')),
    'Modal title must reflect edit mode (catalog.modalEditTitle)'
  );
  assert.ok(
    modal!.textContent.includes(t('catalog.modalEditSubmitBtn')),
    'Submit button must reflect edit mode (catalog.modalEditSubmitBtn)'
  );
});

test('ui_catalog_products: submitting #addProductForm in edit mode calls api.patchProduct instead of api.createProduct', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const editBtn = container.querySelector('#catalogTableBody [data-action="edit"]');
  assert.ok(editBtn !== null, 'Edit button must exist');
  editBtn.click();
  await flushAsync();

  const nameInput = container.querySelector('#modalProdName')!;
  const stockInput = container.querySelector('#modalProdStock')!;
  const priceInput = container.querySelector('#modalProdPrice')!;
  const form = container.querySelector('#addProductForm')!;

  setInputValue(nameInput, 'Chocolat Chaud Grand Cru');
  setInputValue(stockInput, '55');
  setInputValue(priceInput, '7.00');

  form.dispatchEvent(new MockEvent('submit', { bubbles: true }));
  await flushAsync();

  assert.equal(calls.createProduct.length, 0, 'Edit submit must NOT call api.createProduct');
  assert.equal(calls.patchProduct.length, 1, 'Edit submit must call api.patchProduct once');
  assert.equal(Number(calls.patchProduct[0].id), 1, 'patchProduct must receive the edited product id');
  assert.equal(calls.patchProduct[0].payload.name, 'Chocolat Chaud Grand Cru');
  assert.equal(Number(calls.patchProduct[0].payload.stock), 55);
  assert.equal(Number(calls.patchProduct[0].payload.price), 7);
});

test('ui_catalog_products: opening Add mode after Edit mode resets form and submits via api.createProduct', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const editBtn = container.querySelector('#catalogTableBody [data-action="edit"]');
  assert.ok(editBtn !== null);
  editBtn.click();
  await flushAsync();

  const openAddBtn = container.querySelector('#openProductModalBtn')!;
  openAddBtn.click();
  await flushAsync();

  const nameInput = container.querySelector('#modalProdName')!;
  const priceInput = container.querySelector('#modalProdPrice')!;
  const stockInput = container.querySelector('#modalProdStock')!;
  const form = container.querySelector('#addProductForm')!;

  assert.equal(nameInput.value, '', 'Opening Add mode after Edit must clear previous product name');

  setInputValue(nameInput, 'Cidre Épicé');
  setInputValue(priceInput, '6.00');
  setInputValue(stockInput, '20');

  form.dispatchEvent(new MockEvent('submit', { bubbles: true }));
  await flushAsync();

  assert.equal(calls.patchProduct.length, 0, 'Add mode submit must NOT call api.patchProduct');
  assert.equal(calls.createProduct.length, 1, 'Add mode submit must call api.createProduct');
});

// ---------------------------------------------------------------------------
// 3. Purchase Price Suggestion (28%), Live Margin Preview & Manual Override
// ---------------------------------------------------------------------------

test('ui_catalog_products: typing selling price auto-suggests cost at 28% with visible hint and live margin preview', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  container.querySelector('#openProductModalBtn')!.click();
  await flushAsync();

  const priceInput = container.querySelector('#modalProdPrice')!;
  const costInput = container.querySelector('#modalProdCost')!;

  priceInput.value = '10';
  priceInput.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await flushAsync();

  assert.equal(costInput.value, '2.80', 'Auto-suggested cost must equal (price * 0.28).toFixed(2)');

  const modal = container.querySelector('#productModal')!;
  const hint = modal.querySelector('[data-i18n="catalog.suggestedCostHint"]');
  assert.ok(isElementVisible(hint), 'Suggested cost hint [data-i18n="catalog.suggestedCostHint"] must be visible');

  assert.ok(
    /72(?:\.0)?%|7[.,]20/.test(modal.textContent),
    'Modal must display live margin preview (72% / $7.20) for price 10 and cost 2.80'
  );
});

test('ui_catalog_products: manual override of #modalProdCost including 0 is not overwritten by price edits and submits cost: 0', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  container.querySelector('#openProductModalBtn')!.click();
  await flushAsync();

  const nameInput = container.querySelector('#modalProdName')!;
  const stockInput = container.querySelector('#modalProdStock')!;
  const priceInput = container.querySelector('#modalProdPrice')!;
  const costInput = container.querySelector('#modalProdCost')!;
  const form = container.querySelector('#addProductForm')!;

  setInputValue(nameInput, 'Eau Filtrée');
  setInputValue(stockInput, '30');

  // User types price first (auto-suggests 2.80), then overrides cost to 0
  priceInput.value = '10';
  priceInput.dispatchEvent(new MockEvent('input', { bubbles: true }));
  costInput.value = '0';
  costInput.dispatchEvent(new MockEvent('input', { bubbles: true }));

  // Changing price afterward must not clobber the manual override
  priceInput.value = '15';
  priceInput.dispatchEvent(new MockEvent('input', { bubbles: true }));
  await flushAsync();

  assert.equal(costInput.value, '0', 'Manually edited cost "0" must not be overwritten when price changes');

  form.dispatchEvent(new MockEvent('submit', { bubbles: true }));
  await flushAsync();

  assert.equal(calls.createProduct.length, 1);
  assert.equal(calls.createProduct[0].cost, 0, 'Manual cost 0 must be preserved in POST payload');
});

test('ui_catalog_products: edit mode preserves existing cost when editing non-price fields', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const editBtn = container.querySelector('#catalogTableBody [data-action="edit"]');
  assert.ok(editBtn !== null);
  editBtn.click();
  await flushAsync();

  const nameInput = container.querySelector('#modalProdName')!;
  const stockInput = container.querySelector('#modalProdStock')!;
  const costInput = container.querySelector('#modalProdCost')!;
  const form = container.querySelector('#addProductForm')!;

  setInputValue(nameInput, 'Chocolat Chaud Renommé');
  setInputValue(stockInput, '45');
  await flushAsync();

  assert.equal(Number(costInput.value), 1.8, 'Edit mode must preserve existing cost 1.8 when editing other fields');

  form.dispatchEvent(new MockEvent('submit', { bubbles: true }));
  await flushAsync();

  assert.equal(calls.patchProduct.length, 1);
  assert.equal(Number(calls.patchProduct[0].payload.cost), 1.8, 'PATCH payload must preserve existing cost 1.8');
});

// ---------------------------------------------------------------------------
// 4. Threshold Placeholder & Zero Override Contract
// ---------------------------------------------------------------------------

test('ui_catalog_products: #modalProdThreshold has placeholder "14" and defaults to 14 only when left empty', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  container.querySelector('#openProductModalBtn')!.click();
  await flushAsync();

  const thresholdInput = container.querySelector('#modalProdThreshold')!;
  assert.equal(thresholdInput.getAttribute('placeholder'), '14', 'Threshold placeholder must be "14"');

  setInputValue(container.querySelector('#modalProdName')!, 'Thé Chaï');
  setInputValue(container.querySelector('#modalProdPrice')!, '5.5');
  setInputValue(container.querySelector('#modalProdStock')!, '20');
  setInputValue(thresholdInput, '');

  container.querySelector('#addProductForm')!.dispatchEvent(new MockEvent('submit', { bubbles: true }));
  await flushAsync();

  assert.equal(calls.createProduct.length, 1);
  assert.equal(calls.createProduct[0].threshold, 14, 'Empty threshold must fallback to 14 on POST');
});

test('ui_catalog_products: explicit threshold 0 is preserved on POST /api/products', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  container.querySelector('#openProductModalBtn')!.click();
  await flushAsync();

  setInputValue(container.querySelector('#modalProdName')!, 'Article Sans Seuil');
  setInputValue(container.querySelector('#modalProdPrice')!, '12');
  setInputValue(container.querySelector('#modalProdStock')!, '10');
  setInputValue(container.querySelector('#modalProdThreshold')!, '0');

  container.querySelector('#addProductForm')!.dispatchEvent(new MockEvent('submit', { bubbles: true }));
  await flushAsync();

  assert.equal(calls.createProduct.length, 1);
  assert.equal(calls.createProduct[0].threshold, 0, 'Explicit threshold 0 must NOT fallback to 14 on POST');
});

test('ui_catalog_products: explicit threshold 0 is preserved on PATCH /api/products/:id', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const editBtn = container.querySelector('#catalogTableBody [data-action="edit"]');
  assert.ok(editBtn !== null, 'Edit button must exist');
  editBtn.click();
  await flushAsync();

  setInputValue(container.querySelector('#modalProdThreshold')!, '0');

  container.querySelector('#addProductForm')!.dispatchEvent(new MockEvent('submit', { bubbles: true }));
  await flushAsync();

  assert.equal(calls.patchProduct.length, 1);
  assert.equal(calls.patchProduct[0].payload.threshold, 0, 'Explicit threshold 0 must NOT fallback to 14 on PATCH');
});

// ---------------------------------------------------------------------------
// 5. Purchase Price Display & Category Localization
// ---------------------------------------------------------------------------

test('ui_catalog_products: catalog row displays purchase price alongside selling price and margin', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const firstRow = container.querySelector('#catalogTableBody tr');
  assert.ok(firstRow !== null, 'First catalog row must exist');

  const rowText = firstRow.textContent;
  assert.ok(/6\.50|\$6\.5/.test(rowText), 'Row must display selling price ($6.50)');
  assert.ok(/1\.80|\$1\.8/.test(rowText), 'Row must display purchase price ($1.80) alongside selling price');
  assert.ok(/72%|4\.70/.test(rowText), 'Row must display margin alongside selling and purchase prices');
});

test('ui_catalog_products: translateCategory contract maps French DB categories to English when locale is en', () => {
  setLocale('en');
  assert.equal(translateCategory('Boissons Chaudes'), 'Hot Drinks');
  assert.equal(translateCategory('Pâtisserie'), 'Pastry');
  assert.equal(translateCategory('Snacks Sucrés'), 'Sweet Snacks');
  assert.equal(translateCategory('Épicerie & Cadeaux'), 'Grocery & Gifts');
  assert.equal(translateCategory('Salé'), 'Savory');
});

test('ui_catalog_products: catalog rows localize categories in EN with zero leaked French category names', async () => {
  setLocale('en');
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx } = createMockCtx([
    {
      id: 1,
      name: 'Spiced Hot Chocolate',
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
      name: 'Almond Croissant',
      category: 'Pâtisserie',
      price: 5.0,
      cost: 1.4,
      stock: 5,
      threshold: 10,
      perishable: 1,
      expiry_date: isoDateOffset(3),
      sensitivity: 'Neutre',
    },
  ]);

  mountCatalogView(container, ctx);
  await flushAsync();

  const tbodyText = container.querySelector('#catalogTableBody')?.textContent ?? '';
  assert.ok(tbodyText.includes('Hot Drinks'), 'Must display localized "Hot Drinks" in EN');
  assert.ok(tbodyText.includes('Pastry'), 'Must display localized "Pastry" in EN');
  assert.equal(tbodyText.includes('Boissons Chaudes'), false, 'Must not leak French "Boissons Chaudes" in EN');
  assert.equal(tbodyText.includes('Pâtisserie'), false, 'Must not leak French "Pâtisserie" in EN');
});
