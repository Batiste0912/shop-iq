import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient } from '../public/js/api.js';

const CATALOG_VIEW_PATH = '../public/js/views/catalogView.js';
const SALES_VIEW_PATH = '../public/js/views/salesView.js';

// ---------------------------------------------------------------------------
// Lightweight Mock DOM (no jsdom)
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

function kebabToCamel(name: string): string {
  return name.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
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

  // Pseudo-classes (:checked, :disabled)
  if (rest.includes(':checked')) {
    if (!el.checked) return false;
    rest = rest.replace(/:checked/g, '');
  }
  if (rest.includes(':disabled')) {
    if (!el.disabled) return false;
    rest = rest.replace(/:disabled/g, '');
  }

  // Attribute selectors [attr], [attr="val"], [attr*="val"], etc.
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

  // ID selector
  const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
  if (idMatch) {
    if (el.id !== idMatch[1]) return false;
    rest = rest.replace(/#[a-zA-Z0-9_-]+/g, '');
  }

  // Class selectors
  const classMatches = [...rest.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
  for (const cm of classMatches) {
    if (!el.classList.contains(cm[1])) return false;
  }
  rest = rest.replace(/\.[a-zA-Z0-9_-]+/g, '');

  // Tag selector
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
// Global FormData & document shims for Node view execution
// ---------------------------------------------------------------------------

const OriginalFormData = globalThis.FormData;
const originalDocument = (globalThis as Record<string, unknown>).document;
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
  (globalThis as Record<string, unknown>).document = {
    createElement: (tag: string) => new MockElement(tag),
    createTextNode: (text: string) => new MockTextNode(text),
    getElementById: (id: string) => activeContainer?.getElementById(id) ?? null,
    querySelector: (sel: string) => activeContainer?.querySelector(sel) ?? null,
    querySelectorAll: (sel: string) => activeContainer?.querySelectorAll(sel) ?? [],
  };
});

afterEach(() => {
  activeContainer = null;
  globalThis.FormData = OriginalFormData;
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
      transaction_count: 18,
      star_product: 'Gaufre de Liège',
      context_notes: 'Affluence midi',
    },
  ];
}

function createMockCtx(initialProducts = makeSampleProducts(), initialSales = makeSampleSales()) {
  let products = [...initialProducts];
  let sales = [...initialSales];
  const calls = {
    getProducts: 0,
    createProduct: [] as unknown[],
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
        const created = { id: products.length + 100, ...payload } as ProductFixture;
        products = [...products, created];
        return created;
      },
      async deleteProduct(id: string | number) {
        calls.deleteProduct.push(id);
        products = products.filter((p) => String(p.id) !== String(id));
        return { deleted: true, id };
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

function findFilterControl(container: MockElement, key: 'all' | 'expiring' | 'low'): MockElement | null {
  const byData = container.querySelector(`[data-filter="${key}"]`);
  if (byData) return byData;

  const patterns: Record<'all' | 'expiring' | 'low', RegExp> = {
    all: /\b(all|tous|tout)\b/i,
    expiring: /(expir|pér|perish|dluo|dlc)/i,
    low: /(low|bas|critique|faible|alerte)/i,
  };
  const buttons = container.querySelectorAll('button, [role="tab"]');
  return buttons.find((btn) => patterns[key].test(btn.textContent)) ?? null;
}

// ---------------------------------------------------------------------------
// 1. Contract Exports
// ---------------------------------------------------------------------------

test('catalog_sales_views: catalogView exports mountCatalogView and filterCatalogProducts', async () => {
  const mod = await import(CATALOG_VIEW_PATH);
  assert.equal(typeof mod.mountCatalogView, 'function', 'catalogView must export mountCatalogView');
  assert.equal(typeof mod.filterCatalogProducts, 'function', 'catalogView must export filterCatalogProducts');
});

test('catalog_sales_views: salesView exports mountSalesView and parseCsvSalesText', async () => {
  const mod = await import(SALES_VIEW_PATH);
  assert.equal(typeof mod.mountSalesView, 'function', 'salesView must export mountSalesView');
  assert.equal(typeof mod.parseCsvSalesText, 'function', 'salesView must export parseCsvSalesText');
});

// ---------------------------------------------------------------------------
// 2. Pure helper filterCatalogProducts
// ---------------------------------------------------------------------------

test('catalog_sales_views: filterCatalogProducts returns all products for filter "all" and empty search', async () => {
  const { filterCatalogProducts } = await import(CATALOG_VIEW_PATH);
  const products = makeSampleProducts();

  const result = filterCatalogProducts(products, { filter: 'all', search: '' });
  assert.equal(result.length, 3);
});

test('catalog_sales_views: filterCatalogProducts returns only soon-expiring perishables for filter "expiring"', async () => {
  const { filterCatalogProducts } = await import(CATALOG_VIEW_PATH);
  const products = makeSampleProducts();

  const result = filterCatalogProducts(products, { filter: 'expiring', search: '' });
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 1);
  assert.equal(result[0].name, 'Chocolat Chaud Épicé');
});

test('catalog_sales_views: filterCatalogProducts returns only low-stock products for filter "low"', async () => {
  const { filterCatalogProducts } = await import(CATALOG_VIEW_PATH);
  const products = makeSampleProducts();

  const result = filterCatalogProducts(products, { filter: 'low', search: '' });
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 2);
  assert.equal(result[0].name, 'Gaufre de Liège');
});

test('catalog_sales_views: filterCatalogProducts filters case-insensitively by search query', async () => {
  const { filterCatalogProducts } = await import(CATALOG_VIEW_PATH);
  const products = makeSampleProducts();

  const result = filterCatalogProducts(products, { filter: 'all', search: 'bonnet' });
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 3);
  assert.equal(result[0].name, 'Bonnet Laine Boston');
});

// ---------------------------------------------------------------------------
// 3. Catalog View Rendering, Filters, Search, CRUD & Local +10 Mockup
// ---------------------------------------------------------------------------

test('catalog_sales_views: mountCatalogView renders products, prices, stock, and margins into container.innerHTML', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, setProducts } = createMockCtx();

  const handle = mountCatalogView(container, ctx);
  await flushAsync();

  assert.equal(typeof handle?.refresh, 'function', 'mountCatalogView must return { refresh() }');
  assert.ok(container.innerHTML.includes('Chocolat Chaud Épicé'), 'Must render product name');
  assert.ok(container.innerHTML.includes('Bonnet Laine Boston'), 'Must render non-perishable product name');
  assert.ok(container.innerHTML.includes('6.5') || container.innerHTML.includes('6,5'), 'Must render product price');
  assert.ok(container.innerHTML.includes('40'), 'Must render product stock');
  // Margin for Chocolat Chaud Épicé: (6.5 - 1.8)/6.5 = 72.3% (or unit margin 4.70)
  assert.ok(
    /72|4[.,]7/.test(container.innerHTML),
    'Must render calculated margin (% or unit margin) from price and cost'
  );

  // Verify refresh() reflects updated state
  setProducts([
    ...makeSampleProducts(),
    {
      id: 4,
      name: 'Cidre Chaud Érable',
      category: 'Boissons Chaudes',
      price: 6.0,
      cost: 1.5,
      stock: 32,
      threshold: 10,
      perishable: 1,
      expiry_date: isoDateOffset(15),
      sensitivity: 'Froid',
    },
  ]);
  await handle.refresh();
  await flushAsync();
  assert.ok(container.innerHTML.includes('Cidre Chaud Érable'), 'refresh() must re-render updated products');
});

test('catalog_sales_views: mountCatalogView UI filter buttons and search input filter displayed products', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const lowFilterBtn = findFilterControl(container, 'low');
  assert.ok(lowFilterBtn, 'Catalog view must expose a "low" stock filter button/tab');
  lowFilterBtn.click();
  await flushAsync();

  assert.ok(container.innerHTML.includes('Gaufre de Liège'), 'Low filter must keep low-stock product');
  assert.ok(!container.innerHTML.includes('Bonnet Laine Boston'), 'Low filter must hide healthy-stock product');

  const allFilterBtn = findFilterControl(container, 'all');
  assert.ok(allFilterBtn, 'Catalog view must expose an "all" filter button/tab');
  allFilterBtn.click();
  await flushAsync();

  const searchInput =
    container.querySelector('input[type="search"]') ??
    findField(container, ['search', 'query', 'q']) ??
    container.querySelector('input[placeholder*="recherch" i], input[placeholder*="search" i]');
  assert.ok(searchInput, 'Catalog view must render a search input');
  setFieldValue(searchInput, 'Bonnet');
  await flushAsync();

  assert.ok(container.innerHTML.includes('Bonnet Laine Boston'), 'Search must display matching product');
  assert.ok(!container.innerHTML.includes('Gaufre de Liège'), 'Search must exclude non-matching product');
});

test('catalog_sales_views: mountCatalogView calls api.createProduct on add-product form submit', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const openModalBtn =
    container.querySelector('[data-action="open-add-modal"], [data-action="add-product"]') ??
    container.querySelectorAll('button').find((b) => /(ajouter|nouveau|add)/i.test(b.textContent));
  if (openModalBtn) {
    openModalBtn.click();
    await flushAsync();
  }

  const form =
    container.querySelectorAll('form').find((f) => findField(f, ['name', 'productName']) !== null) ??
    container.querySelector('form');
  assert.ok(form, 'Catalog view must render an add-product <form>');

  const nameInput = findField(form, ['name', 'productName']);
  const categoryInput = findField(form, ['category']);
  const priceInput = findField(form, ['price']);
  const costInput = findField(form, ['cost']);
  const stockInput = findField(form, ['stock']);
  const thresholdInput = findField(form, ['threshold']);

  assert.ok(nameInput && priceInput && stockInput, 'Product form must expose name, price, and stock inputs');

  setFieldValue(nameInput, 'Tartelette Citron');
  if (categoryInput) setFieldValue(categoryInput, 'Snacks Sucrés');
  setFieldValue(priceInput, '7.5');
  if (costInput) setFieldValue(costInput, '2.1');
  setFieldValue(stockInput, '25');
  if (thresholdInput) setFieldValue(thresholdInput, '8');

  form.dispatchEvent(new MockEvent('submit', { bubbles: true }));
  await flushAsync();

  assert.equal(calls.createProduct.length, 1, 'Submitting product form must call api.createProduct once');
  const payload = calls.createProduct[0] as Record<string, unknown>;
  assert.equal(payload.name, 'Tartelette Citron');
  assert.equal(Number(payload.price), 7.5);
  assert.equal(Number(payload.stock), 25);
});

test('catalog_sales_views: mountCatalogView calls api.deleteProduct on delete action', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const deleteBtn =
    container.querySelector('[data-action="delete"][data-id="2"], [data-action="delete"][data-product-id="2"], [data-delete-id="2"]') ??
    container
      .querySelectorAll('button')
      .find(
        (b) =>
          (/(supprimer|delete|✕|🗑)/i.test(b.textContent) || b.dataset.action === 'delete') &&
          (b.dataset.id === '2' || b.dataset.productId === '2' || b.closest('tr, .product-card, [data-product-id]')?.textContent.includes('Gaufre de Liège'))
      ) ??
    container.querySelector('[data-action="delete"]');

  assert.ok(deleteBtn, 'Catalog view must render a delete button for products');
  deleteBtn.click();
  await flushAsync();

  assert.equal(calls.deleteProduct.length, 1, 'Delete action must call api.deleteProduct once');
  assert.equal(Number(calls.deleteProduct[0]), 2);
});

test('catalog_sales_views: mountCatalogView +10 mockup button increments displayed stock locally without calling write API', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountCatalogView(container, ctx);
  await flushAsync();

  const plusTenBtn =
    container.querySelector('[data-action="restock"][data-id="3"], [data-action="quick-add"][data-id="3"], [data-action="mock-restock"][data-id="3"]') ??
    container
      .querySelectorAll('button')
      .find(
        (b) =>
          b.textContent.includes('+10') &&
          (b.dataset.id === '3' || b.dataset.productId === '3' || b.closest('tr, .product-card, [data-product-id]')?.textContent.includes('Bonnet Laine Boston'))
      ) ??
    container.querySelectorAll('button').find((b) => b.textContent.includes('+10'));

  assert.ok(plusTenBtn, 'Catalog view must render a quick +10 mockup button');

  assert.doesNotThrow(() => {
    plusTenBtn.click();
  });
  await flushAsync();

  assert.equal(calls.createProduct.length, 0, '+10 mockup must not call api.createProduct');
  assert.equal(calls.deleteProduct.length, 0, '+10 mockup must not call api.deleteProduct');
  assert.ok(container.innerHTML.includes('30'), 'Local +10 mockup must update displayed stock from 20 to 30');
});

// ---------------------------------------------------------------------------
// 4. Pure helper parseCsvSalesText
// ---------------------------------------------------------------------------

test('catalog_sales_views: parseCsvSalesText parses comma-separated CSV (date, produit, quantite, total)', async () => {
  const { parseCsvSalesText } = await import(SALES_VIEW_PATH);
  const csv = `date,produit,quantite,total
2026-11-15,Chocolat Chaud Épicé,30,195.00
2026-11-15,Sablés Pur Beurre,20,140.00`;

  const records = parseCsvSalesText(csv);
  assert.equal(records.length, 2);
  assert.equal(records[0].date, '2026-11-15');
  assert.equal(records[0].product_name, 'Chocolat Chaud Épicé');
  assert.equal(records[0].quantity, 30);
  assert.equal(records[0].revenue, 195);
  assert.equal(records[1].product_name, 'Sablés Pur Beurre');
  assert.equal(records[1].quantity, 20);
  assert.equal(records[1].revenue, 140);
});

test('catalog_sales_views: parseCsvSalesText parses semicolon-separated CSV (date;produit;quantite;total)', async () => {
  const { parseCsvSalesText } = await import(SALES_VIEW_PATH);
  const csv = `date;produit;quantite;total
2026-11-16;Gaufre de Liège;15;75.50`;

  const records = parseCsvSalesText(csv);
  assert.equal(records.length, 1);
  assert.equal(records[0].date, '2026-11-16');
  assert.equal(records[0].product_name, 'Gaufre de Liège');
  assert.equal(records[0].quantity, 15);
  assert.equal(records[0].revenue, 75.5);
});

test('catalog_sales_views: parseCsvSalesText throws on invalid headers or empty CSV text', async () => {
  const { parseCsvSalesText } = await import(SALES_VIEW_PATH);
  assert.throws(() => parseCsvSalesText(''), /csv|vide|invalide|colonne/i);
  assert.throws(() => parseCsvSalesText('col1,col2,col3\n1,2,3'), /csv|invalide|colonne|header/i);
});

// ---------------------------------------------------------------------------
// 5. Sales View Rendering, Daily Sale & CSV Import
// ---------------------------------------------------------------------------

test('catalog_sales_views: mountSalesView renders daily sale section, history section, and returns refresh()', async () => {
  const { mountSalesView } = await import(SALES_VIEW_PATH);
  const container = createContainer();
  const { ctx, setSales } = createMockCtx();

  const handle = mountSalesView(container, ctx);
  await flushAsync();

  assert.equal(typeof handle?.refresh, 'function', 'mountSalesView must return { refresh() }');
  assert.ok(container.innerHTML.includes('2026-11-15'), 'Must render sales history date');
  assert.ok(container.innerHTML.includes('Chocolat Chaud Épicé'), 'Must render sales history star product');
  assert.ok(container.innerHTML.includes('195'), 'Must render sales history revenue');
  assert.ok(findField(container, ['total_revenue', 'revenue']), 'Must render daily sale revenue input');

  setSales([
    ...makeSampleSales(),
    {
      id: 3,
      date: '2026-11-17',
      product_name: 'Cidre Chaud',
      quantity: 40,
      revenue: 240.0,
      total_revenue: 240.0,
      transaction_count: 32,
      star_product: 'Cidre Chaud',
      context_notes: 'Soirée marché',
    },
  ]);
  await handle.refresh();
  await flushAsync();
  assert.ok(container.innerHTML.includes('Cidre Chaud'), 'refresh() must render newly added sales history');
});

test('catalog_sales_views: mountSalesView submits daily sale form and calls api.createDailySale', async () => {
  const { mountSalesView } = await import(SALES_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountSalesView(container, ctx);
  await flushAsync();

  const form =
    container.querySelectorAll('form').find((f) => findField(f, ['total_revenue']) !== null) ??
    container.querySelector('form');
  assert.ok(form, 'Sales view must render a daily sale <form>');

  const dateInput = findField(form, ['date']);
  const revenueInput = findField(form, ['total_revenue', 'revenue']);
  const countInput = findField(form, ['transaction_count', 'transactions']);
  const starInput = findField(form, ['star_product']);
  const notesInput = findField(form, ['context_notes', 'notes']);

  assert.ok(dateInput && revenueInput && countInput, 'Daily sale form must expose date, total_revenue, and transaction_count');

  setFieldValue(dateInput, '2026-11-23');
  setFieldValue(revenueInput, '1450.5');
  setFieldValue(countInput, '95');
  if (starInput) setFieldValue(starInput, 'Chocolat Chaud Épicé');
  if (notesInput) setFieldValue(notesInput, 'Match Celtics + froid sec');

  form.dispatchEvent(new MockEvent('submit', { bubbles: true }));
  await flushAsync();

  assert.equal(calls.createDailySale.length, 1, 'Submitting daily sale form must call api.createDailySale once');
  const payload = calls.createDailySale[0] as Record<string, unknown>;
  assert.equal(payload.date, '2026-11-23');
  assert.equal(Number(payload.total_revenue), 1450.5);
  assert.equal(Number(payload.transaction_count), 95);
  assert.equal(payload.star_product, 'Chocolat Chaud Épicé');
  assert.equal(payload.context_notes, 'Match Celtics + froid sec');
});

test('catalog_sales_views: mountSalesView imports parsed CSV records via api.importSalesBatch', async () => {
  const { mountSalesView } = await import(SALES_VIEW_PATH);
  const container = createContainer();
  const { ctx, calls } = createMockCtx();

  mountSalesView(container, ctx);
  await flushAsync();

  const csvContent = `date,produit,quantite,total
2026-11-20,Chocolat Chaud Épicé,25,162.50
2026-11-20,Gaufre de Liège,18,90.00`;

  const csvTextarea =
    container.querySelector('textarea[name*="csv" i], textarea[id*="csv" i]') ??
    container.querySelectorAll('textarea').find((t) => !t.closest('form')?.querySelector('[name="total_revenue"]')) ??
    container.querySelector('textarea');
  const fileInput = container.querySelector('input[type="file"]');

  assert.ok(csvTextarea || fileInput, 'Sales view must expose a CSV textarea or file input for CSV import');

  if (csvTextarea) {
    setFieldValue(csvTextarea, csvContent);
  }
  if (fileInput) {
    fileInput.files = [
      {
        name: 'boston-sales.csv',
        type: 'text/csv',
        text: async () => csvContent,
      },
    ];
    fileInput.dispatchEvent(new MockEvent('change', { bubbles: true }));
    await flushAsync();
  }

  // Trigger import button or CSV form submit if not already triggered on file change
  if (calls.importSalesBatch.length === 0) {
    const csvForm =
      (csvTextarea ?? fileInput)?.closest('form') ??
      container.querySelectorAll('form').find((f) => f.querySelector('input[type="file"], textarea[name*="csv" i], textarea[id*="csv" i]'));
    const importBtn =
      container.querySelector('[data-action="import-csv"]') ??
      container.querySelectorAll('button').find((b) => /(importer|import|csv)/i.test(b.textContent));

    if (csvForm) {
      csvForm.dispatchEvent(new MockEvent('submit', { bubbles: true }));
    } else if (importBtn) {
      importBtn.click();
    }
    await flushAsync();
  }

  assert.equal(calls.importSalesBatch.length, 1, 'CSV import must call api.importSalesBatch once');
  const importedRecords = calls.importSalesBatch[0] as Array<Record<string, unknown>>;
  assert.equal(importedRecords.length, 2);
  assert.equal(importedRecords[0].date, '2026-11-20');
  assert.equal(importedRecords[0].product_name, 'Chocolat Chaud Épicé');
  assert.equal(Number(importedRecords[0].quantity), 25);
  assert.equal(Number(importedRecords[0].revenue), 162.5);
});

// ---------------------------------------------------------------------------
// 6. Real public/js/api.js Contract Integration Tests
// ---------------------------------------------------------------------------

test('catalog_sales_views: contract integration with public/js/api.js sends DELETE /api/products/:id', async () => {
  const { mountCatalogView } = await import(CATALOG_VIEW_PATH);
  const container = createContainer();

  const requests: Array<{ url: string; method: string; body: unknown }> = [];
  const sampleProducts = makeSampleProducts();
  const api = createApiClient('', async (url: string | URL | Request, options?: RequestInit) => {
    const method = (options?.method ?? 'GET').toUpperCase();
    const body = typeof options?.body === 'string' ? JSON.parse(options.body) : null;
    requests.push({ url: String(url), method, body });
    if (method === 'POST' && String(url) === '/api/products') {
      return new Response(JSON.stringify({ id: 99, ...body }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (method === 'DELETE' && String(url).startsWith('/api/products/')) {
      return new Response(JSON.stringify({ deleted: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify(sampleProducts), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  });

  mountCatalogView(container, {
    api,
    getState: () => ({ products: sampleProducts, sales: [] }),
    refreshData: async () => {},
    showToast: () => {},
  });
  await flushAsync();

  const deleteBtn =
    container.querySelector('[data-action="delete"][data-id="1"], [data-action="delete"][data-product-id="1"], [data-delete-id="1"]') ??
    container.querySelector('[data-action="delete"]') ??
    container.querySelectorAll('button').find((b) => /(supprimer|delete)/i.test(b.textContent));
  assert.ok(deleteBtn, 'Delete button must exist for contract test');
  deleteBtn.click();
  await flushAsync();

  assert.ok(
    requests.some((r) => r.method === 'DELETE' && r.url === '/api/products/1'),
    'Catalog delete must issue DELETE /api/products/1 through public/js/api.js'
  );
});

test('catalog_sales_views: contract integration with public/js/api.js sends POST /api/sales/daily', async () => {
  const { mountSalesView } = await import(SALES_VIEW_PATH);
  const container = createContainer();

  const requests: Array<{ url: string; method: string; body: unknown }> = [];
  const sampleSales = makeSampleSales();
  const api = createApiClient('', async (url: string | URL | Request, options?: RequestInit) => {
    const method = (options?.method ?? 'GET').toUpperCase();
    const body = typeof options?.body === 'string' ? JSON.parse(options.body) : null;
    requests.push({ url: String(url), method, body });
    if (method === 'POST' && String(url) === '/api/sales/daily') {
      return new Response(JSON.stringify({ id: 77, ...body }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify(sampleSales), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  });

  mountSalesView(container, {
    api,
    getState: () => ({ products: makeSampleProducts(), sales: sampleSales }),
    refreshData: async () => {},
    showToast: () => {},
  });
  await flushAsync();

  const form =
    container.querySelectorAll('form').find((f) => findField(f, ['total_revenue']) !== null) ??
    container.querySelector('form');
  assert.ok(form, 'Daily sale form must exist for contract test');

  setFieldValue(findField(form, ['date'])!, '2026-11-23');
  setFieldValue(findField(form, ['total_revenue', 'revenue'])!, '980');
  setFieldValue(findField(form, ['transaction_count', 'transactions'])!, '64');
  form.dispatchEvent(new MockEvent('submit', { bubbles: true }));
  await flushAsync();

  const postCall = requests.find((r) => r.method === 'POST' && r.url === '/api/sales/daily');
  assert.ok(postCall, 'Daily sale submit must issue POST /api/sales/daily through public/js/api.js');
  assert.equal(Number((postCall.body as Record<string, unknown>).total_revenue), 980);
});
