import test from 'node:test';
import assert from 'node:assert/strict';
import { getLocale, setLocale, t } from '../public/js/i18n.js';

const COPILOT_VIEW_PATH = '../public/js/views/copilotView.js';

// ---------------------------------------------------------------------------
// Minimal Mock DOM (Node.js built-ins only, zero external packages)
// ---------------------------------------------------------------------------

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

function decodeEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function toCamelCase(kebab: string): string {
  return kebab.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

function toKebabCase(camel: string): string {
  return camel.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

class MockClassList {
  private el: MockElement;

  constructor(el: MockElement) {
    this.el = el;
  }

  private tokens(): string[] {
    const raw = this.el._attrs.get('class') || '';
    return raw.trim() ? raw.trim().split(/\s+/) : [];
  }

  private save(list: string[]): void {
    const unique = Array.from(new Set(list.filter(Boolean)));
    if (unique.length === 0) {
      this.el._attrs.delete('class');
    } else {
      this.el._attrs.set('class', unique.join(' '));
    }
  }

  add(...classes: string[]): void {
    const list = this.tokens();
    for (const cls of classes) {
      for (const part of String(cls).split(/\s+/)) {
        if (part && !list.includes(part)) list.push(part);
      }
    }
    this.save(list);
  }

  remove(...classes: string[]): void {
    const removeSet = new Set(classes.flatMap((c) => String(c).split(/\s+/)));
    this.save(this.tokens().filter((tok) => !removeSet.has(tok)));
  }

  toggle(cls: string, force?: boolean): boolean {
    const has = this.contains(cls);
    const shouldAdd = force !== undefined ? Boolean(force) : !has;
    if (shouldAdd) {
      this.add(cls);
      return true;
    }
    this.remove(cls);
    return false;
  }

  contains(cls: string): boolean {
    return this.tokens().includes(cls);
  }

  toString(): string {
    return this.tokens().join(' ');
  }
}

class MockEvent {
  type: string;
  bubbles: boolean;
  cancelable: boolean;
  defaultPrevented = false;
  cancelBubble = false;
  target: unknown = null;
  currentTarget: unknown = null;

  constructor(type: string, init?: { bubbles?: boolean; cancelable?: boolean }) {
    this.type = type;
    this.bubbles = init?.bubbles ?? false;
    this.cancelable = init?.cancelable ?? true;
  }

  preventDefault(): void {
    if (this.cancelable) {
      this.defaultPrevented = true;
    }
  }

  stopPropagation(): void {
    this.cancelBubble = true;
  }
}

class MockTextNode {
  nodeType = 3;
  nodeName = '#text';
  parentNode: MockElement | null = null;
  data: string;

  constructor(text: string) {
    this.data = String(text ?? '');
  }

  get textContent(): string {
    return this.data;
  }

  set textContent(val: string) {
    this.data = String(val ?? '');
  }
}

type MockNode = MockElement | MockTextNode;

class MockElement {
  nodeType = 1;
  tagName: string;
  nodeName: string;
  parentNode: MockElement | null = null;
  childNodes: MockNode[] = [];
  _attrs = new Map<string, string>();
  _listeners = new Map<string, Array<{ fn: (e: any) => void; once?: boolean }>>();
  _value: string | undefined = undefined;
  scrollTop = 0;
  scrollHeight = 0;
  style: Record<string, string> = {};
  classList: MockClassList;

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
    this.nodeName = this.tagName;
    this.classList = new MockClassList(this);
  }

  get parentElement(): MockElement | null {
    return this.parentNode;
  }

  get children(): MockElement[] {
    return this.childNodes.filter((n): n is MockElement => n instanceof MockElement);
  }

  get id(): string {
    return this._attrs.get('id') ?? '';
  }

  set id(val: string) {
    this._attrs.set('id', String(val));
  }

  get className(): string {
    return this._attrs.get('class') ?? '';
  }

  set className(val: string) {
    const str = String(val ?? '').trim();
    if (str) this._attrs.set('class', str);
    else this._attrs.delete('class');
  }

  get type(): string {
    return (this._attrs.get('type') ?? (this.tagName === 'INPUT' ? 'text' : this.tagName === 'BUTTON' ? 'submit' : '')).toLowerCase();
  }

  set type(val: string) {
    this._attrs.set('type', String(val));
  }

  get name(): string {
    return this._attrs.get('name') ?? '';
  }

  set name(val: string) {
    this._attrs.set('name', String(val));
  }

  get placeholder(): string {
    return this._attrs.get('placeholder') ?? '';
  }

  set placeholder(val: string) {
    this._attrs.set('placeholder', String(val));
  }

  get disabled(): boolean {
    return this._attrs.has('disabled');
  }

  set disabled(val: boolean) {
    if (val) this._attrs.set('disabled', '');
    else this._attrs.delete('disabled');
  }

  get hidden(): boolean {
    return this._attrs.has('hidden');
  }

  set hidden(val: boolean) {
    if (val) this._attrs.set('hidden', '');
    else this._attrs.delete('hidden');
  }

  get value(): string {
    return this._value !== undefined ? this._value : (this._attrs.get('value') ?? '');
  }

  set value(val: string) {
    this._value = String(val ?? '');
  }

  get dataset(): Record<string, string> {
    const el = this;
    return new Proxy({}, {
      get(_target, prop: string) {
        return el._attrs.get(`data-${toKebabCase(prop)}`);
      },
      set(_target, prop: string, value: unknown) {
        el._attrs.set(`data-${toKebabCase(prop)}`, String(value));
        return true;
      },
      ownKeys() {
        const keys: string[] = [];
        for (const k of el._attrs.keys()) {
          if (k.startsWith('data-')) keys.push(toCamelCase(k.slice(5)));
        }
        return keys;
      },
      getOwnPropertyDescriptor(_target, prop: string) {
        const key = `data-${toKebabCase(prop)}`;
        if (!el._attrs.has(key)) return undefined;
        return { enumerable: true, configurable: true, value: el._attrs.get(key) };
      },
    });
  }

  getAttribute(name: string): string | null {
    const key = name.toLowerCase();
    return this._attrs.has(key) ? (this._attrs.get(key) ?? '') : null;
  }

  setAttribute(name: string, value: string): void {
    const key = name.toLowerCase();
    const str = String(value ?? '');
    this._attrs.set(key, str);
    if (key === 'value' && this._value === undefined) {
      this._value = str;
    }
  }

  removeAttribute(name: string): void {
    this._attrs.delete(name.toLowerCase());
  }

  hasAttribute(name: string): boolean {
    return this._attrs.has(name.toLowerCase());
  }

  appendChild<T extends MockNode>(node: T): T {
    if (node.parentNode) {
      node.parentNode.removeChild(node);
    }
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }

  removeChild<T extends MockNode>(node: T): T {
    const idx = this.childNodes.indexOf(node);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      node.parentNode = null;
    }
    return node;
  }

  remove(): void {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }

  get textContent(): string {
    return this.childNodes.map((n) => n.textContent).join('');
  }

  set textContent(val: string) {
    const str = String(val ?? '');
    for (const ch of this.childNodes) ch.parentNode = null;
    this.childNodes = [];
    if (str !== '') {
      const tn = new MockTextNode(str);
      tn.parentNode = this;
      this.childNodes.push(tn);
    }
  }

  get innerHTML(): string {
    return this.childNodes
      .map((n) => (n instanceof MockTextNode ? n.data : n.outerHTML))
      .join('');
  }

  set innerHTML(html: string) {
    for (const ch of this.childNodes) ch.parentNode = null;
    this.childNodes = [];
    const nodes = parseHtmlFragment(String(html ?? ''));
    for (const n of nodes) {
      this.appendChild(n);
    }
  }

  get outerHTML(): string {
    const tag = this.tagName.toLowerCase();
    const attrs = Array.from(this._attrs.entries())
      .map(([k, v]) => (v === '' ? k : `${k}="${v}"`))
      .join(' ');
    const open = attrs ? `<${tag} ${attrs}>` : `<${tag}>`;
    if (VOID_TAGS.has(tag)) return open;
    return `${open}${this.innerHTML}</${tag}>`;
  }

  addEventListener(type: string, fn: (e: any) => void, options?: { once?: boolean } | boolean): void {
    if (typeof fn !== 'function') return;
    const key = type.toLowerCase();
    if (!this._listeners.has(key)) this._listeners.set(key, []);
    const once = typeof options === 'object' ? Boolean(options?.once) : false;
    this._listeners.get(key)!.push({ fn, once });
  }

  removeEventListener(type: string, fn: (e: any) => void): void {
    const key = type.toLowerCase();
    const list = this._listeners.get(key);
    if (!list) return;
    this._listeners.set(key, list.filter((entry) => entry.fn !== fn));
  }

  dispatchEvent(event: any): boolean {
    const evt = typeof event === 'string' ? new MockEvent(event, { bubbles: true }) : event;
    if (!evt.target) evt.target = this;
    const type = String(evt.type).toLowerCase();

    let current: MockElement | null = this;
    while (current) {
      evt.currentTarget = current;
      const listeners = [...(current._listeners.get(type) ?? [])];
      for (const entry of listeners) {
        if (entry.once) {
          current.removeEventListener(type, entry.fn);
        }
        entry.fn.call(current, evt);
      }
      if (!evt.bubbles || evt.cancelBubble) break;
      current = current.parentNode;
    }
    return !evt.defaultPrevented;
  }

  click(): void {
    if (this.disabled) return;
    const evt = new MockEvent('click', { bubbles: true, cancelable: true });
    this.dispatchEvent(evt);
    if (!evt.defaultPrevented && this.tagName === 'BUTTON' && (this.type === 'submit' || !this._attrs.has('type'))) {
      const form = this.closest('form');
      if (form) form.submit();
    }
  }

  submit(): void {
    const evt = new MockEvent('submit', { bubbles: true, cancelable: true });
    this.dispatchEvent(evt);
  }

  matches(selector: string): boolean {
    return splitSelectorComma(selector).some((part) => matchesComplexSelector(this, part.trim()));
  }

  closest(selector: string): MockElement | null {
    let curr: MockElement | null = this;
    while (curr) {
      if (curr.matches(selector)) return curr;
      curr = curr.parentNode;
    }
    return null;
  }

  querySelectorAll(selector: string): MockElement[] {
    const results: MockElement[] = [];
    const visit = (el: MockElement) => {
      for (const child of el.children) {
        if (child.matches(selector)) results.push(child);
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

function splitSelectorComma(selector: string): string[] {
  const parts: string[] = [];
  let buf = '';
  let inBracket = false;
  let quote: string | null = null;
  for (const ch of selector) {
    if (quote) {
      buf += ch;
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
    } else if (ch === '[') {
      inBracket = true;
      buf += ch;
    } else if (ch === ']') {
      inBracket = false;
      buf += ch;
    } else if (ch === ',' && !inBracket) {
      parts.push(buf);
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) parts.push(buf);
  return parts;
}

function matchesComplexSelector(el: MockElement, selector: string): boolean {
  const tokens: Array<{ type: 'sel' | 'comb'; val: string }> = [];
  let buf = '';
  let inBracket = false;
  let quote: string | null = null;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (quote) {
      buf += ch;
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
    } else if (ch === '[') {
      inBracket = true;
      buf += ch;
    } else if (ch === ']') {
      inBracket = false;
      buf += ch;
    } else if (!inBracket && (ch === '>' || ch === ' ' || ch === '\t' || ch === '\n')) {
      if (buf) {
        tokens.push({ type: 'sel', val: buf });
        buf = '';
      }
      if (ch === '>') {
        if (tokens[tokens.length - 1]?.type === 'comb') {
          tokens[tokens.length - 1].val = '>';
        } else {
          tokens.push({ type: 'comb', val: '>' });
        }
      } else if (tokens.length > 0 && tokens[tokens.length - 1]?.type !== 'comb') {
        tokens.push({ type: 'comb', val: ' ' });
      }
    } else {
      buf += ch;
    }
  }
  if (buf) tokens.push({ type: 'sel', val: buf });
  if (tokens.length === 0) return false;
  if (tokens[tokens.length - 1].type === 'comb') tokens.pop();

  let idx = tokens.length - 1;
  if (!matchesCompound(el, tokens[idx].val)) return false;

  let current: MockElement | null = el;
  idx -= 1;
  while (idx >= 0) {
    const comb = tokens[idx].val;
    const targetSel = tokens[idx - 1].val;
    if (comb === '>') {
      current = current?.parentNode ?? null;
      if (!current || !matchesCompound(current, targetSel)) return false;
    } else {
      let ancestor = current?.parentNode ?? null;
      while (ancestor && !matchesCompound(ancestor, targetSel)) {
        ancestor = ancestor.parentNode;
      }
      if (!ancestor) return false;
      current = ancestor;
    }
    idx -= 2;
  }
  return true;
}

function matchesCompound(el: MockElement, compound: string): boolean {
  let rest = compound.trim();
  if (!rest) return false;
  if (rest === '*') return true;

  const tagMatch = rest.match(/^[a-zA-Z0-9_-]+/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }

  while (rest.length > 0) {
    if (rest[0] === '#') {
      const m = rest.slice(1).match(/^[a-zA-Z0-9_-]+/);
      if (!m) return false;
      if (el.id !== m[0]) return false;
      rest = rest.slice(1 + m[0].length);
    } else if (rest[0] === '.') {
      const m = rest.slice(1).match(/^[a-zA-Z0-9_-]+/);
      if (!m) return false;
      if (!el.classList.contains(m[0])) return false;
      rest = rest.slice(1 + m[0].length);
    } else if (rest[0] === '[') {
      const end = rest.indexOf(']');
      if (end === -1) return false;
      const expr = rest.slice(1, end).trim();
      if (!matchesAttr(el, expr)) return false;
      rest = rest.slice(end + 1);
    } else if (rest[0] === ':') {
      const m = rest.slice(1).match(/^[a-zA-Z0-9_-]+/);
      if (!m) return false;
      const pseudo = m[0].toLowerCase();
      if (pseudo === 'disabled' && !el.disabled) return false;
      rest = rest.slice(1 + m[0].length);
    } else {
      return false;
    }
  }
  return true;
}

function matchesAttr(el: MockElement, expr: string): boolean {
  const m = expr.match(/^([a-zA-Z0-9_:-]+)\s*(?:([*^$~|]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]"']+))(?:\s+([iI]))?)?$/);
  if (!m) return false;
  const attrName = m[1].toLowerCase();
  const op = m[2];
  const expected = m[3] ?? m[4] ?? m[5] ?? '';
  const caseInsensitive = Boolean(m[6]);

  if (!el.hasAttribute(attrName)) return false;
  if (!op) return true;

  let actual = el.getAttribute(attrName) ?? '';
  let cmp = expected;
  if (caseInsensitive) {
    actual = actual.toLowerCase();
    cmp = cmp.toLowerCase();
  }

  switch (op) {
    case '=': return actual === cmp;
    case '*=': return cmp !== '' && actual.includes(cmp);
    case '^=': return cmp !== '' && actual.startsWith(cmp);
    case '$=': return cmp !== '' && actual.endsWith(cmp);
    case '~=': return actual.split(/\s+/).includes(cmp);
    case '|=': return actual === cmp || actual.startsWith(`${cmp}-`);
    default: return false;
  }
}

function parseAttributes(rawAttrs: string, el: MockElement): void {
  const attrRegex = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(rawAttrs)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    el.setAttribute(key, decodeEntities(val));
  }
}

function parseHtmlFragment(html: string): MockNode[] {
  const root = new MockElement('div');
  const stack: MockElement[] = [root];
  const tokenRegex = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9_-]+)\s*>|<([a-zA-Z0-9_-]+)([^>]*?)(\/?)\s*>|([^<]+)/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(html)) !== null) {
    const parent = stack[stack.length - 1];
    if (match[0].startsWith('<!--')) {
      continue;
    } else if (match[1]) {
      const closing = match[1].toUpperCase();
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tagName === closing) {
          stack.length = i;
          break;
        }
      }
    } else if (match[2]) {
      const tag = match[2].toLowerCase();
      const el = new MockElement(tag);
      parseAttributes(match[3] ?? '', el);
      parent.appendChild(el);
      const selfClosing = Boolean(match[4]) || VOID_TAGS.has(tag);
      if (!selfClosing) {
        stack.push(el);
      }
    } else if (match[5]) {
      const text = decodeEntities(match[5]);
      if (text.length > 0) {
        parent.appendChild(new MockTextNode(text));
      }
    }
  }

  for (const child of root.childNodes) {
    child.parentNode = null;
  }
  return root.childNodes;
}

class MockStorage {
  private store = new Map<string, string>();

  getItem(key: string): string | null {
    return this.store.has(key) ? (this.store.get(key) ?? null) : null;
  }

  setItem(key: string, value: string): void {
    this.store.set(String(key), String(value));
  }
}

function setupMockBrowserEnv(initialLocale: 'fr' | 'en' = 'fr') {
  const prevDocument = (globalThis as any).document;
  const prevWindow = (globalThis as any).window;
  const prevLocalStorage = (globalThis as any).localStorage;

  const localStorage = new MockStorage();
  localStorage.setItem('shopiq_lang', initialLocale);

  const body = new MockElement('body');
  const htmlEl = new MockElement('html');
  htmlEl.setAttribute('lang', initialLocale);
  htmlEl.appendChild(body);
  const container = new MockElement('div');
  container.id = 'view-copilot';
  body.appendChild(container);

  const mockDocument: any = {
    documentElement: htmlEl,
    body,
    createElement: (tag: string) => new MockElement(tag),
    createTextNode: (text: string) => new MockTextNode(text),
    querySelector: (sel: string) => body.querySelector(sel),
    querySelectorAll: (sel: string) => body.querySelectorAll(sel),
  };

  (globalThis as any).document = mockDocument;
  (globalThis as any).localStorage = localStorage;
  (globalThis as any).window = {
    document: mockDocument,
    localStorage,
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  setLocale(initialLocale, { document: mockDocument, storage: localStorage });

  return {
    container,
    localStorage,
    document: mockDocument,
    restore() {
      (globalThis as any).document = prevDocument;
      (globalThis as any).window = prevWindow;
      (globalThis as any).localStorage = prevLocalStorage;
    },
  };
}

async function flushAsync(ticks = 8): Promise<void> {
  for (let i = 0; i < ticks; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function createDeferred<T>() {
  let resolve!: (val: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createMockCtx(overrides?: {
  getChatStatusImpl?: () => Promise<any>;
  sendChatImpl?: (payload: any) => Promise<any>;
  refreshDataImpl?: () => Promise<void> | void;
}) {
  const calls = {
    getChatStatus: 0,
    sendChatMessage: [] as Array<any>,
    refreshData: 0,
    refreshDataCompleted: 0,
    showToast: [] as Array<[string, string | undefined]>,
  };

  const merchant = {
    id: 'default',
    name: 'Boston Harbor Stand',
    location: 'Boston Common',
  };

  const ctx: any = {
    merchant,
    state: { merchant },
    api: {
      async getChatStatus() {
        calls.getChatStatus += 1;
        if (overrides?.getChatStatusImpl) {
          return overrides.getChatStatusImpl();
        }
        return {
          hasServerApiKey: true,
          keySource: 'server_env',
          provider: 'gemini',
          defaultModel: 'gemini-3-flash-preview',
          mcpToolsCount: 7,
        };
      },
      async sendChatMessage(payload: any) {
        calls.sendChatMessage.push(payload);
        if (overrides?.sendChatImpl) {
          return overrides.sendChatImpl(payload);
        }
        return {
          success: true,
          text: 'OK',
          toolCalls: [],
          provider: 'gemini',
        };
      },
    },
    async refreshData() {
      calls.refreshData += 1;
      if (overrides?.refreshDataImpl) {
        await overrides.refreshDataImpl();
      }
      calls.refreshDataCompleted += 1;
    },
    showToast(message: string, variant?: string) {
      calls.showToast.push([message, variant]);
    },
  };

  return { ctx, calls };
}

async function submitChatForm(container: MockElement, message: string): Promise<void> {
  const form = container.querySelector('#chatForm');
  const input = container.querySelector('#chatInput');
  assert.ok(form, 'Expected #chatForm in copilotView');
  assert.ok(input, 'Expected #chatInput in copilotView');
  input.value = message;
  form.dispatchEvent(new MockEvent('submit', { bubbles: true, cancelable: true }));
  await flushAsync();
}

// ---------------------------------------------------------------------------
// 1. Default fallback mcpToolsCount = 7 & dynamic status support
// ---------------------------------------------------------------------------

test('copilotView(fr): displays 7 MCP tools before /api/chat/status resolves and when status omits mcpToolsCount', async () => {
  const env = setupMockBrowserEnv('fr');
  let handle: { destroy?: () => void } | undefined;
  try {
    assert.equal(getLocale(), 'fr');
    const deferredStatus = createDeferred<any>();
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx({
      getChatStatusImpl: () => deferredStatus.promise,
    });

    handle = mountCopilotView(env.container, ctx);

    const badgeBefore = env.container.querySelector('#chatStatusBadge');
    const subtitleBefore = env.container.querySelector('#chatStatusSubtitle');
    assert.ok(badgeBefore);
    assert.ok(subtitleBefore);
    assert.equal(badgeBefore.textContent, t('copilot.badgeTools', { count: 7 }, 'fr'));
    assert.equal(badgeBefore.textContent, '7 outils MCP');
    assert.equal(subtitleBefore.textContent, t('copilot.checkingStatus', { count: 7 }, 'fr'));
    assert.equal(subtitleBefore.textContent.includes('7 outils MCP'), true);
    assert.equal(env.container.textContent.includes('7 outils MCP'), true);

    // Resolve status without mcpToolsCount
    deferredStatus.resolve({
      hasServerApiKey: true,
      keySource: 'server_env',
      provider: 'gemini',
      defaultModel: 'gemini-3-flash-preview',
    });
    await flushAsync();

    assert.equal(badgeBefore.textContent, t('copilot.badgeReady', { count: 7 }, 'fr'));
    assert.equal(badgeBefore.textContent.includes('7 outils MCP'), true);
    assert.equal(
      subtitleBefore.textContent,
      t('copilot.statusConnected', { provider: 'GEMINI', count: 7 }, 'fr'),
    );
    assert.equal(subtitleBefore.textContent.includes('7 outils MCP'), true);
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

test('copilotView(en): displays 7 MCP tools before /api/chat/status resolves and when status omits mcpToolsCount', async () => {
  const env = setupMockBrowserEnv('en');
  let handle: { destroy?: () => void } | undefined;
  try {
    assert.equal(getLocale(), 'en');
    const deferredStatus = createDeferred<any>();
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx({
      getChatStatusImpl: () => deferredStatus.promise,
    });

    handle = mountCopilotView(env.container, ctx);

    const badgeBefore = env.container.querySelector('#chatStatusBadge');
    const subtitleBefore = env.container.querySelector('#chatStatusSubtitle');
    assert.ok(badgeBefore);
    assert.ok(subtitleBefore);
    assert.equal(badgeBefore.textContent, t('copilot.badgeTools', { count: 7 }, 'en'));
    assert.equal(badgeBefore.textContent, '7 MCP tools');
    assert.equal(subtitleBefore.textContent, t('copilot.checkingStatus', { count: 7 }, 'en'));
    assert.equal(subtitleBefore.textContent.includes('7 MCP tools'), true);

    // Resolve status without mcpToolsCount
    deferredStatus.resolve({
      hasServerApiKey: true,
      keySource: 'server_env',
      provider: 'gemini',
      defaultModel: 'gemini-3-flash-preview',
    });
    await flushAsync();

    assert.equal(badgeBefore.textContent, t('copilot.badgeReady', { count: 7 }, 'en'));
    assert.equal(badgeBefore.textContent.includes('7 MCP tools'), true);
    assert.equal(
      subtitleBefore.textContent,
      t('copilot.statusConnected', { provider: 'GEMINI', count: 7 }, 'en'),
    );
    assert.equal(subtitleBefore.textContent.includes('7 MCP tools'), true);
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

test('copilotView: honors dynamic mcpToolsCount returned by GET /api/chat/status (6 and 7)', async () => {
  for (const [locale, dynamicCount] of [
    ['fr', 6],
    ['en', 7],
    ['en', 6],
  ] as const) {
    const env = setupMockBrowserEnv(locale);
    let handle: { destroy?: () => void } | undefined;
    try {
      const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
      const { ctx } = createMockCtx({
        getChatStatusImpl: async () => ({
          hasServerApiKey: true,
          keySource: 'server_env',
          provider: 'gemini',
          defaultModel: 'gemini-3-flash-preview',
          mcpToolsCount: dynamicCount,
        }),
      });

      handle = mountCopilotView(env.container, ctx);
      await flushAsync();

      const badge = env.container.querySelector('#chatStatusBadge');
      const subtitle = env.container.querySelector('#chatStatusSubtitle');
      assert.ok(badge);
      assert.ok(subtitle);
      assert.equal(badge.textContent, t('copilot.badgeReady', { count: dynamicCount }, locale));
      assert.equal(
        subtitle.textContent,
        t('copilot.statusConnected', { provider: 'GEMINI', count: dynamicCount }, locale),
      );
    } finally {
      handle?.destroy?.();
      env.restore();
    }
  }
});

// ---------------------------------------------------------------------------
// 2. Inventory mutation sync in submitPrompt() via #chatForm submit
// ---------------------------------------------------------------------------

test('copilotView(fr): submit via #chatForm with object toolCall update_stand_inventory awaits ctx.refreshData() and shows FR success toast', async () => {
  const env = setupMockBrowserEnv('fr');
  let handle: { destroy?: () => void } | undefined;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx, calls } = createMockCtx({
      sendChatImpl: async () => ({
        success: true,
        text: 'Stock mis à jour : **Gaufres Maison** à 25 unités.',
        toolCalls: [
          {
            name: 'update_stand_inventory',
            args: { productName: 'Gaufres Maison', stock: 25 },
          },
        ],
        provider: 'gemini',
      }),
      refreshDataImpl: async () => {
        await Promise.resolve();
      },
    });

    handle = mountCopilotView(env.container, ctx);
    await flushAsync();

    await submitChatForm(env.container, 'Passe les Gaufres Maison à 25 en stock');

    assert.equal(calls.sendChatMessage.length, 1);
    assert.equal(calls.refreshData, 1);
    assert.equal(calls.refreshDataCompleted, 1);
    assert.equal(calls.showToast.length, 1);
    assert.equal(calls.showToast[0][0], t('copilot.toastInventoryUpdated', undefined, 'fr'));
    assert.equal(calls.showToast[0][0], 'Stock mis à jour par le Copilote IA.');
    assert.equal(calls.showToast[0][1], 'success');
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

test('copilotView(en): submit via #chatForm with string toolCall update_stand_inventory awaits ctx.refreshData() and shows EN success toast', async () => {
  const env = setupMockBrowserEnv('en');
  let handle: { destroy?: () => void } | undefined;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx, calls } = createMockCtx({
      sendChatImpl: async () => ({
        success: true,
        text: 'Inventory updated: **Homemade Waffles** set to 25.',
        toolCalls: ['update_stand_inventory'],
        provider: 'gemini',
      }),
      refreshDataImpl: async () => {
        await Promise.resolve();
      },
    });

    handle = mountCopilotView(env.container, ctx);
    await flushAsync();

    await submitChatForm(env.container, 'Set Homemade Waffles stock to 25');

    assert.equal(calls.sendChatMessage.length, 1);
    assert.equal(calls.refreshData, 1);
    assert.equal(calls.refreshDataCompleted, 1);
    assert.equal(calls.showToast.length, 1);
    assert.equal(calls.showToast[0][0], t('copilot.toastInventoryUpdated', undefined, 'en'));
    assert.equal(calls.showToast[0][0], 'Inventory updated by AI Copilot.');
    assert.equal(calls.showToast[0][1], 'success');
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

test('copilotView: mixed toolCalls containing update_stand_inventory calls ctx.refreshData() and shows toast once', async () => {
  const env = setupMockBrowserEnv('en');
  let handle: { destroy?: () => void } | undefined;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx, calls } = createMockCtx({
      sendChatImpl: async () => ({
        success: true,
        text: 'Checked and updated stock.',
        toolCalls: [
          { name: 'get_stand_inventory', args: {} },
          { name: 'update_stand_inventory', args: { productName: 'Hot Cocoa', stock: 40 } },
        ],
        provider: 'gemini',
      }),
    });

    handle = mountCopilotView(env.container, ctx);
    await flushAsync();

    await submitChatForm(env.container, 'Restock Hot Cocoa to 40');

    assert.equal(calls.refreshData, 1);
    assert.equal(calls.refreshDataCompleted, 1);
    assert.equal(calls.showToast.length, 1);
    assert.equal(calls.showToast[0][0], t('copilot.toastInventoryUpdated', undefined, 'en'));
    assert.equal(calls.showToast[0][1], 'success');
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

test('copilotView: read-only toolCalls do NOT call ctx.refreshData or show inventory-updated toast', async () => {
  for (const toolCalls of [
    [{ name: 'get_stand_inventory' }],
    ['get_stand_inventory', 'get_boston_weather'],
  ]) {
    const env = setupMockBrowserEnv('fr');
    let handle: { destroy?: () => void } | undefined;
    try {
      const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
      const { ctx, calls } = createMockCtx({
        sendChatImpl: async () => ({
          success: true,
          text: 'Voici votre inventaire actuel.',
          toolCalls,
          provider: 'gemini',
        }),
      });

      handle = mountCopilotView(env.container, ctx);
      await flushAsync();

      await submitChatForm(env.container, 'Quel est mon stock ?');

      assert.equal(calls.sendChatMessage.length, 1);
      assert.equal(calls.refreshData, 0);
      assert.equal(calls.showToast.length, 0);
    } finally {
      handle?.destroy?.();
      env.restore();
    }
  }
});

test('copilotView: empty toolCalls [] does NOT call ctx.refreshData or show inventory-updated toast', async () => {
  const env = setupMockBrowserEnv('en');
  let handle: { destroy?: () => void } | undefined;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx, calls } = createMockCtx({
      sendChatImpl: async () => ({
        success: true,
        text: 'General advice without tool calls.',
        toolCalls: [],
        provider: 'gemini',
      }),
    });

    handle = mountCopilotView(env.container, ctx);
    await flushAsync();

    await submitChatForm(env.container, 'How should I display pastries?');

    assert.equal(calls.sendChatMessage.length, 1);
    assert.equal(calls.refreshData, 0);
    assert.equal(calls.showToast.length, 0);
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 3. Preserves .chat-markdown rendering and user message HTML escaping
// ---------------------------------------------------------------------------

test('copilotView: preserves .chat-markdown rendering and user HTML escaping when update_stand_inventory syncs', async () => {
  const env = setupMockBrowserEnv('en');
  let handle: { destroy?: () => void } | undefined;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx, calls } = createMockCtx({
      sendChatImpl: async () => ({
        success: true,
        text: '## Inventory Updated\n\n- **Gaufres Maison**: `25` units\n\n| Item | Stock |\n| --- | --- |\n| Gaufres | 25 |',
        toolCalls: [{ name: 'update_stand_inventory', args: { productName: 'Gaufres Maison', stock: 25 } }],
        provider: 'gemini',
      }),
    });

    handle = mountCopilotView(env.container, ctx);
    await flushAsync();

    const unsafeUserPrompt = '<script>alert(1)</script><img src=x onerror=alert(2)> **not-bold**';
    await submitChatForm(env.container, unsafeUserPrompt);

    assert.equal(calls.refreshData, 1);
    assert.equal(calls.showToast.length, 1);

    // User bubble must remain HTML-escaped plain text
    assert.equal(env.container.querySelectorAll('script').length, 0);
    assert.equal(env.container.querySelectorAll('img[onerror]').length, 0);
    const userBubbles = env.container.querySelectorAll('.chat-bubble.is-user');
    assert.equal(userBubbles.length, 1);
    const userBubble = userBubbles[0];
    assert.equal(userBubble.textContent.includes('<script>alert(1)</script>'), true);
    assert.equal(userBubble.querySelectorAll('div.chat-markdown').length, 0);
    assert.equal(userBubble.querySelectorAll('strong').length, 0);

    // Assistant reply must still render rich Markdown inside .chat-markdown
    const mdNodes = env.container.querySelectorAll('div.chat-markdown');
    assert.equal(mdNodes.length, 1);
    const md = mdNodes[0];
    assert.equal(md.querySelector('h2')?.textContent.trim(), 'Inventory Updated');
    assert.equal(Boolean(md.querySelector('ul > li')), true);
    assert.equal(md.querySelector('strong')?.textContent, 'Gaufres Maison');
    assert.equal(md.querySelector('code')?.textContent, '25');
    assert.equal(Boolean(md.querySelector('table')), true);
    assert.equal(md.querySelectorAll('td').length, 2);
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});
