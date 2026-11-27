import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../public/js/markdown.js';
import { setLocale, t } from '../public/js/i18n.js';

const COPILOT_VIEW_PATH = '../public/js/views/copilotView.js';

// ---------------------------------------------------------------------------
// Lightweight Mock DOM (no jsdom)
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

  cloneNode(): MockTextNode {
    return new MockTextNode(this.data);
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
  _checked = false;
  _selected = false;
  scrollTop = 0;
  scrollHeight = 0;
  style: Record<string, string> = {};
  classList: MockClassList;

  onclick: ((e: any) => void) | null = null;
  onchange: ((e: any) => void) | null = null;
  oninput: ((e: any) => void) | null = null;
  onsubmit: ((e: any) => void) | null = null;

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

  get firstChild(): MockNode | null {
    return this.childNodes[0] ?? null;
  }

  get firstElementChild(): MockElement | null {
    return this.children[0] ?? null;
  }

  get lastChild(): MockNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  get lastElementChild(): MockElement | null {
    const ch = this.children;
    return ch[ch.length - 1] ?? null;
  }

  get nextElementSibling(): MockElement | null {
    if (!this.parentNode) return null;
    const siblings = this.parentNode.children;
    const idx = siblings.indexOf(this);
    return idx >= 0 && idx + 1 < siblings.length ? siblings[idx + 1] : null;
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

  get title(): string {
    return this._attrs.get('title') ?? '';
  }

  set title(val: string) {
    this._attrs.set('title', String(val));
  }

  get href(): string {
    return this._attrs.get('href') ?? '';
  }

  set href(val: string) {
    this._attrs.set('href', String(val));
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

  get checked(): boolean {
    return this._checked;
  }

  set checked(val: boolean) {
    this._checked = Boolean(val);
    if (this._checked) this._attrs.set('checked', '');
    else this._attrs.delete('checked');
  }

  get selected(): boolean {
    return this._selected;
  }

  set selected(val: boolean) {
    this._selected = Boolean(val);
    if (this._selected) this._attrs.set('selected', '');
    else this._attrs.delete('selected');
  }

  get value(): string {
    if (this.tagName === 'SELECT') {
      const opts = this.querySelectorAll('option');
      const selectedOpt = opts.find((o) => o.selected) ?? opts[0];
      return selectedOpt ? selectedOpt.value : (this._value ?? '');
    }
    if (this.tagName === 'TEXTAREA') {
      return this._value !== undefined ? this._value : this.textContent;
    }
    if (this.tagName === 'OPTION') {
      return this._value !== undefined ? this._value : (this._attrs.get('value') ?? this.textContent);
    }
    return this._value !== undefined ? this._value : (this._attrs.get('value') ?? '');
  }

  set value(val: string) {
    const str = String(val ?? '');
    this._value = str;
    if (this.tagName === 'SELECT') {
      const opts = this.querySelectorAll('option');
      for (const opt of opts) {
        opt.selected = opt.value === str;
      }
    } else if (this.tagName === 'TEXTAREA') {
      this.childNodes = [new MockTextNode(str)];
      this.childNodes[0].parentNode = this;
    }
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
      deleteProperty(_target, prop: string) {
        el._attrs.delete(`data-${toKebabCase(prop)}`);
        return true;
      },
      has(_target, prop: string) {
        return el._attrs.has(`data-${toKebabCase(prop)}`);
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
    } else if (key === 'checked') {
      this._checked = true;
    } else if (key === 'selected') {
      this._selected = true;
    }
  }

  removeAttribute(name: string): void {
    const key = name.toLowerCase();
    this._attrs.delete(key);
    if (key === 'checked') this._checked = false;
    if (key === 'selected') this._selected = false;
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

  append(...nodes: Array<MockNode | string>): void {
    for (const n of nodes) {
      if (typeof n === 'string') {
        this.appendChild(new MockTextNode(n));
      } else {
        this.appendChild(n);
      }
    }
  }

  prepend(...nodes: Array<MockNode | string>): void {
    const normalized = nodes.map((n) => (typeof n === 'string' ? new MockTextNode(n) : n));
    for (let i = normalized.length - 1; i >= 0; i--) {
      const node = normalized[i];
      if (node.parentNode) node.parentNode.removeChild(node);
      node.parentNode = this;
      this.childNodes.unshift(node);
    }
  }

  insertBefore<T extends MockNode>(newNode: T, refNode: MockNode | null): T {
    if (!refNode) return this.appendChild(newNode);
    const idx = this.childNodes.indexOf(refNode);
    if (idx === -1) return this.appendChild(newNode);
    if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
    newNode.parentNode = this;
    this.childNodes.splice(idx, 0, newNode);
    return newNode;
  }

  removeChild<T extends MockNode>(node: T): T {
    const idx = this.childNodes.indexOf(node);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      node.parentNode = null;
    }
    return node;
  }

  replaceChildren(...nodes: Array<MockNode | string>): void {
    for (const ch of [...this.childNodes]) {
      ch.parentNode = null;
    }
    this.childNodes = [];
    this.append(...nodes);
  }

  remove(): void {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }

  contains(other: MockNode | null): boolean {
    let curr: MockNode | null = other;
    while (curr) {
      if (curr === this) return true;
      curr = curr.parentNode;
    }
    return false;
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
    if (this.tagName === 'TEXTAREA') {
      this._value = str;
    }
  }

  get innerText(): string {
    return this.textContent;
  }

  set innerText(val: string) {
    this.textContent = val;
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
      const inlineProp = (current as any)[`on${type}`];
      if (typeof inlineProp === 'function') {
        inlineProp.call(current, evt);
      }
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

  focus(): void {}
  blur(): void {}

  submit(): void {
    const evt = new MockEvent('submit', { bubbles: true, cancelable: true });
    this.dispatchEvent(evt);
  }

  matches(selector: string): boolean {
    const parts = splitSelectorComma(selector);
    return parts.some((part) => matchesComplexSelector(this, part.trim()));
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

  getElementsByTagName(tag: string): MockElement[] {
    const target = tag.toUpperCase();
    return this.querySelectorAll(target === '*' ? '*' : tag.toLowerCase());
  }

  getElementsByClassName(cls: string): MockElement[] {
    return this.querySelectorAll(`.${cls.trim().split(/\s+/).join('.')}`);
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
      if (pseudo === 'checked' && !el.checked) return false;
      if (pseudo === 'disabled' && !el.disabled) return false;
      if (pseudo === 'selected' && !el.selected) return false;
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

  get length(): number {
    return this.store.size;
  }

  getItem(key: string): string | null {
    return this.store.has(key) ? (this.store.get(key) ?? null) : null;
  }

  setItem(key: string, value: string): void {
    this.store.set(String(key), String(value));
  }

  removeItem(key: string): void {
    this.store.delete(String(key));
  }

  clear(): void {
    this.store.clear();
  }

  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
}

interface EnvHarness {
  container: MockElement;
  localStorage: MockStorage;
  document: any;
  restore: () => void;
}

function setupMockBrowserEnv(initialLocale: 'fr' | 'en' = 'fr'): EnvHarness {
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
    createElementNS: (_ns: string, tag: string) => new MockElement(tag),
    createTextNode: (text: string) => new MockTextNode(text),
    createDocumentFragment: () => new MockElement('fragment'),
    getElementById: (id: string) => body.querySelector(`#${id}`),
    querySelector: (sel: string) => body.querySelector(sel),
    querySelectorAll: (sel: string) => body.querySelectorAll(sel),
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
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

async function flushAsync(ticks = 6): Promise<void> {
  for (let i = 0; i < ticks; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function createMockCtx(overrides?: {
  merchant?: Record<string, any>;
  chatStatus?: any;
  sendChatImpl?: (payload: any) => Promise<any>;
}) {
  const calls = {
    getChatStatus: 0,
    saveChatConfig: [] as Array<{ apiKey: string; provider?: string }>,
    sendChatMessage: [] as Array<any>,
  };

  const merchant = overrides?.merchant ?? {
    id: 'default',
    name: 'Boston Harbor Stand',
    location: 'Boston Common',
    activity_type: 'Artisan Cafe',
    category: 'Artisan Cafe',
    instagram_handle: '@bostonharborstand',
    instagram: '@bostonharborstand',
  };

  const ctx: any = {
    date: '2026-11-23',
    selectedDate: '2026-11-23',
    theme: 'light',
    sidebar: 'expanded',
    merchant,
    state: {
      date: '2026-11-23',
      theme: 'light',
      sidebar: 'expanded',
      merchant,
    },
    api: {
      async getChatStatus() {
        calls.getChatStatus += 1;
        return overrides?.chatStatus ?? {
          hasServerApiKey: true,
          keySource: 'server_env',
          provider: 'gemini',
          defaultModel: 'gemini-3-flash-preview',
          mcpToolsCount: 6,
        };
      },

      async saveChatConfig(apiKey: string, provider?: string) {
        calls.saveChatConfig.push({ apiKey, provider });
        return {
          success: true,
          message: 'API key saved successfully.',
          provider: provider || 'gemini',
          hasServerApiKey: true,
        };
      },

      async sendChatMessage(payload: any) {
        calls.sendChatMessage.push(payload);
        if (overrides?.sendChatImpl) {
          return overrides.sendChatImpl(payload);
        }
        return {
          success: true,
          text: 'Default assistant reply',
          toolCalls: ['get_stand_inventory'],
          model: 'gemini-3-flash-preview',
          provider: 'gemini',
        };
      },
    },
    getAiUsage() {
      return { used: 2, count: 2, calls: 2, limit: 20, hardLimit: false };
    },
    notify() {},
    showToast() {},
  };

  return { ctx, calls };
}

function findChatInput(container: MockElement): MockElement {
  const byAttr = container.querySelector('[data-i18n-placeholder="copilot.inputPlaceholder"]');
  if (byAttr) return byAttr;

  const textarea = container.querySelector('textarea');
  if (textarea) return textarea;

  const inputs = container.querySelectorAll('input');
  for (const input of inputs) {
    const ph = input.placeholder.toLowerCase();
    if (ph.includes('inventory') || ph.includes('stocks') || ph.includes('question')) {
      return input;
    }
  }
  const fallback = inputs.find((el) => el.type !== 'password' && !el.placeholder.includes('AIza'));
  assert.ok(fallback, 'Expected a chat input control inside copilot view');
  return fallback;
}

async function sendMessageThroughUI(container: MockElement, message: string): Promise<void> {
  const input = findChatInput(container);
  input.value = message;
  input.dispatchEvent(new MockEvent('input', { bubbles: true }));
  input.dispatchEvent(new MockEvent('change', { bubbles: true }));

  const form = input.closest('form');
  if (form) {
    form.submit();
  } else {
    const sendBtn = container.querySelector('button[type="submit"]') ?? container.querySelector('button');
    assert.ok(sendBtn, 'Expected a submit form or send button in copilot view');
    sendBtn.click();
  }
  await flushAsync();
}

function collectVisibleAndAccessibleStrings(root: MockElement): string {
  const chunks: string[] = [root.textContent];
  for (const el of root.querySelectorAll('*')) {
    const ph = el.getAttribute('placeholder');
    if (ph) chunks.push(ph);
    const aria = el.getAttribute('aria-label');
    if (aria) chunks.push(aria);
    const title = el.getAttribute('title');
    if (title) chunks.push(title);
    if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.value) {
      chunks.push(el.value);
    }
  }
  return chunks.join('\n');
}

const FRENCH_LEAK_PATTERNS: RegExp[] = [
  /[àâäéèêëîïôöùûüçœÀÂÄÉÈÊËÎÏÔÖÙÛÜÇŒ]/,
  /\bcopilote\b/i,
  /\boutils\b/i,
  /\bbonjour\b/i,
  /\bfournisseur\b/i,
  /\breinitialiser\b/i,
  /\bsuggestions rapides\b/i,
  /\bdluo\b/i,
  /\boffre flash\b/i,
  /\banalyse en cours\b/i,
  /\berreur\b/i,
  /\bveuillez\b/i,
  /\baucune\b/i,
  /\bsaisir\b/i,
  /\benregistrer\b/i,
  /\bposez\b/i,
  /\benvoyer\b/i,
  /\brequise\b/i,
  /\bdisponibles\b/i,
  /\bconnectes\b/i,
  /\bmarges\b/i,
  /\bventes\b/i,
  /\bstocks\b/i,
  /\bce soir\b/i,
  /\bquel\b/i,
  /\bquels\b/i,
  /\bquelle\b/i,
  /\bque souhaitez\b/i,
];

function findFirstFrenchLeak(surfaceText: string): string | null {
  for (const pattern of FRENCH_LEAK_PATTERNS) {
    const match = surfaceText.match(pattern);
    if (match) return match[0];
  }
  return null;
}

// ---------------------------------------------------------------------------
// 1. Contract tests for relied-upon `reads` modules
// ---------------------------------------------------------------------------

test('contract(markdown.js): renderMarkdown transforms markdown syntax into rich HTML and escapes scripts', () => {
  const html = renderMarkdown(
    '# Heading\n\n- **Bold**\n\n<script>alert(1)</script>\n\n| A | B |\n| --- | --- |\n| 1 | 2 |'
  );
  assert.equal(html.includes('<h1>Heading</h1>'), true);
  assert.equal(html.includes('<ul><li><strong>Bold</strong></li></ul>'), true);
  assert.equal(html.includes('<table><thead><tr><th>A</th><th>B</th></tr></thead>'), true);
  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('&lt;script&gt;'), true);
});

test('contract(i18n.js): setLocale switches copilot translation keys from fr to en', () => {
  const env = setupMockBrowserEnv('fr');
  try {
    assert.equal(t('copilot.title'), 'Copilote IA');
    setLocale('en', { document: env.document, storage: env.localStorage });
    assert.equal(t('copilot.title'), 'AI Copilot');
    assert.equal(t('copilot.quickExpiryLabel'), 'Urgent expiry');
  } finally {
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 2. Live assistant chat Markdown rendering inside <div class="chat-markdown">
// ---------------------------------------------------------------------------

test('copilotView: renders markdown headings (h1, h2, h3) in div.chat-markdown without raw # markers', async () => {
  const env = setupMockBrowserEnv('en');
  let cleanup: unknown;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx({
      sendChatImpl: async () => ({
        success: true,
        text: '# Morning Action Plan\n\n## Inventory Focus\n\n### Top Priority',
        toolCalls: ['get_stand_inventory'],
        provider: 'gemini',
      }),
    });

    cleanup = mountCopilotView(env.container, ctx);
    await flushAsync();
    await sendMessageThroughUI(env.container, 'Give me a plan');

    const mdNodes = env.container.querySelectorAll('div.chat-markdown');
    assert.equal(mdNodes.length >= 1, true);
    const md = mdNodes[mdNodes.length - 1];
    assert.equal(Boolean(md.querySelector('h1')), true);
    assert.equal(Boolean(md.querySelector('h2')), true);
    assert.equal(Boolean(md.querySelector('h3')), true);
    assert.equal(md.querySelector('h1')?.textContent.trim(), 'Morning Action Plan');
    assert.equal(/(^|\n)#{1,3}\s+/.test(md.textContent), false);
  } finally {
    if (typeof cleanup === 'function') cleanup();
    env.restore();
  }
});

test('copilotView: renders markdown unordered and ordered lists inside div.chat-markdown', async () => {
  const env = setupMockBrowserEnv('en');
  let cleanup: unknown;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx({
      sendChatImpl: async () => ({
        success: true,
        text: '- Restock hot cocoa\n- Push cinnamon waffles\n\n1. Open at 7:30 AM\n2. Prep 20 batches',
        toolCalls: ['get_critical_perishables'],
        provider: 'gemini',
      }),
    });

    cleanup = mountCopilotView(env.container, ctx);
    await flushAsync();
    await sendMessageThroughUI(env.container, 'What should I prep?');

    const mdNodes = env.container.querySelectorAll('div.chat-markdown');
    assert.equal(mdNodes.length >= 1, true);
    const md = mdNodes[mdNodes.length - 1];
    assert.equal(Boolean(md.querySelector('ul')), true);
    assert.equal(Boolean(md.querySelector('ol')), true);
    assert.equal(md.querySelectorAll('li').length, 4);
  } finally {
    if (typeof cleanup === 'function') cleanup();
    env.restore();
  }
});

test('copilotView: renders markdown bold, inline code, and fenced code blocks inside div.chat-markdown', async () => {
  const env = setupMockBrowserEnv('en');
  let cleanup: unknown;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx({
      sendChatImpl: async () => ({
        success: true,
        text: 'Focus on **Grand Cru Cocoa** (`SKU-COCOA-01`).\n\n```json\n{"targetMargin": 0.72}\n```',
        toolCalls: ['get_sales_baseline'],
        provider: 'gemini',
      }),
    });

    cleanup = mountCopilotView(env.container, ctx);
    await flushAsync();
    await sendMessageThroughUI(env.container, 'Show cocoa margin config');

    const mdNodes = env.container.querySelectorAll('div.chat-markdown');
    assert.equal(mdNodes.length >= 1, true);
    const md = mdNodes[mdNodes.length - 1];
    assert.equal(md.querySelector('strong')?.textContent, 'Grand Cru Cocoa');
    assert.equal(Boolean(md.querySelector('code')), true);
    assert.equal(Boolean(md.querySelector('pre > code')), true);
    assert.equal(md.querySelector('pre > code')?.textContent.includes('"targetMargin": 0.72'), true);
  } finally {
    if (typeof cleanup === 'function') cleanup();
    env.restore();
  }
});

test('copilotView: renders markdown blockquotes and GFM tables inside div.chat-markdown', async () => {
  const env = setupMockBrowserEnv('en');
  let cleanup: unknown;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx({
      sendChatImpl: async () => ({
        success: true,
        text: '> Cold weather boosts warm beverage demand by 30%.\n\n| Product | Margin |\n| --- | --- |\n| Hot Cocoa | 72% |\n| Waffle | 64% |',
        toolCalls: ['get_boston_weather'],
        provider: 'gemini',
      }),
    });

    cleanup = mountCopilotView(env.container, ctx);
    await flushAsync();
    await sendMessageThroughUI(env.container, 'Compare margins');

    const mdNodes = env.container.querySelectorAll('div.chat-markdown');
    assert.equal(mdNodes.length >= 1, true);
    const md = mdNodes[mdNodes.length - 1];
    assert.equal(Boolean(md.querySelector('blockquote')), true);
    assert.equal(Boolean(md.querySelector('table')), true);
    assert.equal(md.querySelectorAll('th').length, 2);
    assert.equal(md.querySelectorAll('td').length, 4);
  } finally {
    if (typeof cleanup === 'function') cleanup();
    env.restore();
  }
});

test('copilotView: renders multiple live assistant turns inside separate div.chat-markdown containers', async () => {
  const env = setupMockBrowserEnv('en');
  let cleanup: unknown;
  try {
    let turn = 0;
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx({
      sendChatImpl: async () => {
        turn += 1;
        return turn === 1
          ? { success: true, text: '# Turn One\n\n- **Cocoa**', toolCalls: [], provider: 'gemini' }
          : { success: true, text: '## Turn Two\n\n1. **Waffles**', toolCalls: [], provider: 'gemini' };
      },
    });

    cleanup = mountCopilotView(env.container, ctx);
    await flushAsync();
    await sendMessageThroughUI(env.container, 'First question');
    await sendMessageThroughUI(env.container, 'Second question');

    const mdNodes = env.container.querySelectorAll('div.chat-markdown');
    assert.equal(mdNodes.length, 2);
    assert.equal(Boolean(mdNodes[0].querySelector('h1')), true);
    assert.equal(Boolean(mdNodes[1].querySelector('h2')), true);
  } finally {
    if (typeof cleanup === 'function') cleanup();
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 3. Transcript re-render on setLocale() change
// ---------------------------------------------------------------------------

test('copilotView: re-renders existing assistant markdown messages as rich HTML inside div.chat-markdown on setLocale("en")', async () => {
  const env = setupMockBrowserEnv('fr');
  let cleanup: unknown;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx({
      sendChatImpl: async () => ({
        success: true,
        text: '# Plan du Jour\n\n- **Chocolat Chaud**\n\n> Astuce terrain\n\n| Produit | Stock |\n| --- | --- |\n| Gaufre | 14 |',
        toolCalls: ['get_stand_inventory'],
        provider: 'gemini',
      }),
    });

    cleanup = mountCopilotView(env.container, ctx);
    await flushAsync();
    await sendMessageThroughUI(env.container, 'Quel est le plan ?');

    setLocale('en', { document: env.document, storage: env.localStorage });
    await flushAsync();

    const mdNodes = env.container.querySelectorAll('div.chat-markdown');
    assert.equal(mdNodes.length >= 1, true);
    const md = mdNodes[mdNodes.length - 1];
    assert.equal(Boolean(md.querySelector('h1')), true);
    assert.equal(Boolean(md.querySelector('ul > li')), true);
    assert.equal(Boolean(md.querySelector('strong')), true);
    assert.equal(Boolean(md.querySelector('blockquote')), true);
    assert.equal(Boolean(md.querySelector('table')), true);
    assert.equal(md.textContent.includes('# Plan du Jour'), false);
  } finally {
    if (typeof cleanup === 'function') cleanup();
    env.restore();
  }
});

test('copilotView: re-renders existing assistant markdown messages as rich HTML on setLocale("fr")', async () => {
  const env = setupMockBrowserEnv('en');
  let cleanup: unknown;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx({
      sendChatImpl: async () => ({
        success: true,
        text: '## Margin Summary\n\n1. **Hot Cider**: `75%`',
        toolCalls: ['get_sales_baseline'],
        provider: 'gemini',
      }),
    });

    cleanup = mountCopilotView(env.container, ctx);
    await flushAsync();
    await sendMessageThroughUI(env.container, 'Margin summary?');

    setLocale('fr', { document: env.document, storage: env.localStorage });
    await flushAsync();

    const mdNodes = env.container.querySelectorAll('div.chat-markdown');
    assert.equal(mdNodes.length >= 1, true);
    const md = mdNodes[mdNodes.length - 1];
    assert.equal(Boolean(md.querySelector('h2')), true);
    assert.equal(Boolean(md.querySelector('ol > li')), true);
    assert.equal(Boolean(md.querySelector('strong')), true);
    assert.equal(Boolean(md.querySelector('code')), true);
    assert.equal(md.textContent.includes('## Margin Summary'), false);
  } finally {
    if (typeof cleanup === 'function') cleanup();
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 4. XSS / HTML-escaping safety for user and assistant messages
// ---------------------------------------------------------------------------

test('copilotView: keeps user messages strictly HTML-escaped plain text and blocks script injection', async () => {
  const env = setupMockBrowserEnv('en');
  let cleanup: unknown;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx({
      sendChatImpl: async () => ({
        success: true,
        text: 'Acknowledged.',
        toolCalls: [],
        provider: 'gemini',
      }),
    });

    cleanup = mountCopilotView(env.container, ctx);
    await flushAsync();

    const payload = '<script>alert(1)</script><img src=x onerror=alert(2)> **not-bold**';
    await sendMessageThroughUI(env.container, payload);

    assert.equal(env.container.querySelectorAll('script').length, 0);
    assert.equal(env.container.querySelectorAll('img[onerror]').length, 0);
    assert.equal(env.container.textContent.includes('<script>alert(1)</script>'), true);

    const userBubbles = env.container.querySelectorAll('.chat-bubble.is-user');
    assert.equal(userBubbles.length >= 1, true);
    const userBubble = userBubbles[userBubbles.length - 1];
    assert.equal(userBubble.querySelectorAll('div.chat-markdown').length, 0);
    assert.equal(userBubble.querySelectorAll('strong').length, 0);
  } finally {
    if (typeof cleanup === 'function') cleanup();
    env.restore();
  }
});

test('copilotView: preserves HTML escaping for user messages after setLocale() re-render', async () => {
  const env = setupMockBrowserEnv('fr');
  let cleanup: unknown;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx({
      sendChatImpl: async () => ({
        success: true,
        text: 'Reçu.',
        toolCalls: [],
        provider: 'gemini',
      }),
    });

    cleanup = mountCopilotView(env.container, ctx);
    await flushAsync();
    await sendMessageThroughUI(env.container, '<script>alert(1)</script>');

    setLocale('en', { document: env.document, storage: env.localStorage });
    await flushAsync();

    assert.equal(env.container.querySelectorAll('script').length, 0);
    assert.equal(env.container.textContent.includes('<script>alert(1)</script>'), true);
  } finally {
    if (typeof cleanup === 'function') cleanup();
    env.restore();
  }
});

test('copilotView: escapes script tags and unsafe javascript links in assistant markdown responses', async () => {
  const env = setupMockBrowserEnv('en');
  let cleanup: unknown;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx({
      sendChatImpl: async () => ({
        success: true,
        text: '# Safe Heading\n\n<script>alert(1)</script>\n\n[Bad Link](javascript:alert(1))',
        toolCalls: [],
        provider: 'gemini',
      }),
    });

    cleanup = mountCopilotView(env.container, ctx);
    await flushAsync();
    await sendMessageThroughUI(env.container, 'Test XSS safety');

    assert.equal(env.container.querySelectorAll('script').length, 0);
    assert.equal(env.container.querySelectorAll('a[href^="javascript:"]').length, 0);
    const md = env.container.querySelector('div.chat-markdown');
    assert.equal(Boolean(md?.querySelector('h1')), true);
  } finally {
    if (typeof cleanup === 'function') cleanup();
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 5. Zero French text leaks when locale === 'en'
// ---------------------------------------------------------------------------

test('copilotView(en): initial welcome message, status chrome, quick pills, and placeholders have zero French text', async () => {
  const env = setupMockBrowserEnv('en');
  let cleanup: unknown;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx();

    cleanup = mountCopilotView(env.container, ctx);
    await flushAsync();

    const surface = collectVisibleAndAccessibleStrings(env.container);
    const leak = findFirstFrenchLeak(surface);
    assert.equal(leak, null, `Unexpected French text leak in English UI: ${leak}`);

    assert.equal(env.container.textContent.includes('AI Copilot for Boston Harbor Stand'), true);
    assert.equal(env.container.textContent.includes(t('copilot.quickExpiryLabel', undefined, 'en')), true);
    assert.equal(env.container.textContent.includes(t('copilot.quickWeatherLabel', undefined, 'en')), true);
    assert.equal(findChatInput(env.container).placeholder, t('copilot.inputPlaceholder', undefined, 'en'));
  } finally {
    if (typeof cleanup === 'function') cleanup();
    env.restore();
  }
});

test('copilotView(en): missing API key status chrome and error notice contain zero French text', async () => {
  const env = setupMockBrowserEnv('en');
  let cleanup: unknown;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx({
      chatStatus: {
        hasServerApiKey: false,
        keySource: 'none',
        provider: 'gemini',
        defaultModel: 'gemini-3-flash-preview',
        mcpToolsCount: 6,
      },
      sendChatImpl: async () => {
        throw new Error(t('copilot.errorKeyMissing', undefined, 'en'));
      },
    });

    cleanup = mountCopilotView(env.container, ctx);
    await flushAsync();
    await sendMessageThroughUI(env.container, 'Check inventory');

    const surface = collectVisibleAndAccessibleStrings(env.container);
    const leak = findFirstFrenchLeak(surface);
    assert.equal(leak, null, `Unexpected French text leak in missing-key UI: ${leak}`);
    const text = env.container.textContent;
    assert.equal(
      text.includes('API key required') ||
        text.includes('No AI API key configured') ||
        text.includes('No API key configured'),
      true
    );
  } finally {
    if (typeof cleanup === 'function') cleanup();
    env.restore();
  }
});

test('copilotView(en): request error notice contains zero French text when sendChatMessage fails', async () => {
  const env = setupMockBrowserEnv('en');
  let cleanup: unknown;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx({
      sendChatImpl: async () => {
        throw new Error('Upstream AI timeout');
      },
    });

    cleanup = mountCopilotView(env.container, ctx);
    await flushAsync();
    await sendMessageThroughUI(env.container, 'Check weather impact');

    const surface = collectVisibleAndAccessibleStrings(env.container);
    const leak = findFirstFrenchLeak(surface);
    assert.equal(leak, null, `Unexpected French text leak on request error: ${leak}`);
    assert.equal(
      env.container.textContent.includes('Upstream AI timeout') ||
        env.container.textContent.includes(t('copilot.errorRequest', undefined, 'en')),
      true
    );
  } finally {
    if (typeof cleanup === 'function') cleanup();
    env.restore();
  }
});

test('copilotView: switching locale from fr to en updates all chrome, welcome message, quick pills, and placeholders with zero French leaks', async () => {
  const env = setupMockBrowserEnv('fr');
  let cleanup: unknown;
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx();

    cleanup = mountCopilotView(env.container, ctx);
    await flushAsync();
    assert.equal(env.container.textContent.includes('Copilote IA'), true);

    setLocale('en', { document: env.document, storage: env.localStorage });
    await flushAsync();

    const surface = collectVisibleAndAccessibleStrings(env.container);
    const leak = findFirstFrenchLeak(surface);
    assert.equal(leak, null, `Unexpected French text leak after switching to en: ${leak}`);
    assert.equal(env.container.textContent.includes('AI Copilot for Boston Harbor Stand'), true);
    assert.equal(findChatInput(env.container).placeholder, t('copilot.inputPlaceholder', undefined, 'en'));
  } finally {
    if (typeof cleanup === 'function') cleanup();
    env.restore();
  }
});
