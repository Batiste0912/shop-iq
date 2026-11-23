import test from 'node:test';
import assert from 'node:assert/strict';

const API_MODULE_PATH = '../public/js/api.js';
const SOCIAL_VIEW_PATH = '../public/js/views/socialView.js';
const COPILOT_VIEW_PATH = '../public/js/views/copilotView.js';
const SETTINGS_VIEW_PATH = '../public/js/views/settingsView.js';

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
    this.save(this.tokens().filter((t) => !removeSet.has(t)));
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
  files: any[] = [];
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

  get src(): string {
    return this._attrs.get('src') ?? '';
  }

  set src(val: string) {
    if (val === '' || val === null || val === undefined) {
      this._attrs.delete('src');
    } else {
      this._attrs.set('src', String(val));
    }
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
      get(_t, prop: string) {
        return el._attrs.get(`data-${toKebabCase(prop)}`);
      },
      set(_t, prop: string, value: unknown) {
        el._attrs.set(`data-${toKebabCase(prop)}`, String(value));
        return true;
      },
      deleteProperty(_t, prop: string) {
        el._attrs.delete(`data-${toKebabCase(prop)}`);
        return true;
      },
      has(_t, prop: string) {
        return el._attrs.has(`data-${toKebabCase(prop)}`);
      },
      ownKeys() {
        const keys: string[] = [];
        for (const k of el._attrs.keys()) {
          if (k.startsWith('data-')) keys.push(toCamelCase(k.slice(5)));
        }
        return keys;
      },
      getOwnPropertyDescriptor(_t, prop: string) {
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

class MockFileReader {
  result: string | null = null;
  readyState = 0;
  onload: ((e: any) => void) | null = null;
  onloadend: ((e: any) => void) | null = null;
  onerror: ((e: any) => void) | null = null;
  private listeners = new Map<string, Array<(e: any) => void>>();

  addEventListener(type: string, fn: (e: any) => void): void {
    const k = type.toLowerCase();
    if (!this.listeners.has(k)) this.listeners.set(k, []);
    this.listeners.get(k)!.push(fn);
  }

  readAsDataURL(file: { name?: string }): void {
    this.readyState = 1;
    queueMicrotask(() => {
      this.readyState = 2;
      this.result = `data:image/png;base64,MOCK_${encodeURIComponent(file?.name ?? 'photo.png')}`;
      const evt = { target: this };
      if (typeof this.onload === 'function') this.onload(evt);
      for (const fn of this.listeners.get('load') ?? []) fn(evt);
      if (typeof this.onloadend === 'function') this.onloadend(evt);
      for (const fn of this.listeners.get('loadend') ?? []) fn(evt);
    });
  }
}

interface EnvHarness {
  container: MockElement;
  localStorage: MockStorage;
  restore: () => void;
}

function setupMockBrowserEnv(): EnvHarness {
  const prevDocument = (globalThis as any).document;
  const prevWindow = (globalThis as any).window;
  const prevLocalStorage = (globalThis as any).localStorage;
  const prevFileReader = (globalThis as any).FileReader;
  const prevCreateObjectURL = (globalThis.URL as any).createObjectURL;
  const prevRevokeObjectURL = (globalThis.URL as any).revokeObjectURL;

  const localStorage = new MockStorage();
  const body = new MockElement('body');
  const htmlEl = new MockElement('html');
  htmlEl.appendChild(body);
  const container = new MockElement('div');
  container.id = 'view-root';
  body.appendChild(container);

  let blobCounter = 0;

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
  (globalThis as any).FileReader = MockFileReader;
  (globalThis.URL as any).createObjectURL = () => `blob:mock-local-${++blobCounter}`;
  (globalThis.URL as any).revokeObjectURL = () => {};
  (globalThis as any).window = {
    document: mockDocument,
    localStorage,
    FileReader: MockFileReader,
    URL: globalThis.URL,
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  return {
    container,
    localStorage,
    restore() {
      (globalThis as any).document = prevDocument;
      (globalThis as any).window = prevWindow;
      (globalThis as any).localStorage = prevLocalStorage;
      (globalThis as any).FileReader = prevFileReader;
      if (prevCreateObjectURL) {
        (globalThis.URL as any).createObjectURL = prevCreateObjectURL;
      } else {
        delete (globalThis.URL as any).createObjectURL;
      }
      if (prevRevokeObjectURL) {
        (globalThis.URL as any).revokeObjectURL = prevRevokeObjectURL;
      } else {
        delete (globalThis.URL as any).revokeObjectURL;
      }
    },
  };
}

async function flushAsync(ticks = 6): Promise<void> {
  for (let i = 0; i < ticks; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function getAllTextAndValues(root: MockElement): string {
  const parts = [root.textContent];
  for (const el of root.querySelectorAll('input, textarea, select')) {
    if (el.value) parts.push(el.value);
  }
  return parts.join(' ');
}

function setControlValue(el: MockElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new MockEvent('input', { bubbles: true }));
  el.dispatchEvent(new MockEvent('change', { bubbles: true }));
}

function createMockCtx(overrides?: {
  chatStatus?: any;
  sendChatImpl?: (payload: any) => Promise<any>;
  socialPostImpl?: (tone: string, date?: string) => Promise<any>;
  aiUsage?: { used: number; limit: number; hardLimit: boolean };
}) {
  const calls = {
    generateSocialPost: [] as Array<{ tone: string; date?: string }>,
    getChatStatus: 0,
    saveChatConfig: [] as Array<{ apiKey: string; provider?: string }>,
    sendChatMessage: [] as Array<any>,
    updateMerchant: [] as Array<any>,
    setTheme: [] as Array<string>,
    setSidebar: [] as Array<any>,
    getAiUsage: 0,
    setAiLimit: [] as Array<number>,
    setAiHardLimit: [] as Array<boolean>,
    resetAiUsage: 0,
  };

  let currentUsage = {
    used: overrides?.aiUsage?.used ?? 4,
    count: overrides?.aiUsage?.used ?? 4,
    calls: overrides?.aiUsage?.used ?? 4,
    limit: overrides?.aiUsage?.limit ?? 20,
    hardLimit: overrides?.aiUsage?.hardLimit ?? false,
  };

  const merchant = {
    id: 'default',
    name: 'Chalet Gourmand de Boston',
    location: 'Boston Common',
    activity_type: 'Crêpes & Boissons Chaudes',
    category: 'Crêpes & Boissons Chaudes',
    instagram_handle: '@chaletgourmand',
    instagram: '@chaletgourmand',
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
      async generateSocialPost(tone: string, date?: string) {
        calls.generateSocialPost.push({ tone, date });
        if (overrides?.socialPostImpl) {
          return overrides.socialPostImpl(tone, date);
        }
        return {
          success: true,
          merchant,
          sos: {
            account: '@chaletgourmand',
            location: 'Boston Common',
            tone,
            optimal_time: tone === 'celtics' ? '16:15' : '14:30',
            caption: tone === 'celtics'
              ? 'Celtics Match Day à Boston Common ! Venez chercher votre chocolat chaud.'
              : 'Douceur d’hiver chaleureuse chez Chalet Gourmand à Boston Common !',
            hashtags: ['#Boston', tone === 'celtics' ? '#CelticsNation' : '#WarmWinter'],
          },
        };
      },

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
          message: 'Clé API configurée avec succès.',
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
          text: `Réponse IA MCP pour: ${payload.message}`,
          toolCalls: ['get_stand_inventory'],
          model: 'gemini-3-flash-preview',
          provider: 'gemini',
        };
      },

      async updateMerchant(payload: any) {
        calls.updateMerchant.push(payload);
        return {
          success: true,
          merchant: {
            ...merchant,
            name: payload.name,
            location: payload.location,
            activity_type: payload.category ?? merchant.activity_type,
            instagram_handle: payload.instagram ?? merchant.instagram_handle,
          },
        };
      },
    },
    setTheme(theme: string) {
      calls.setTheme.push(theme);
      ctx.theme = theme;
      ctx.state.theme = theme;
    },
    setSidebar(mode: any) {
      calls.setSidebar.push(mode);
      ctx.sidebar = mode;
      ctx.state.sidebar = mode;
    },
    getAiUsage() {
      calls.getAiUsage += 1;
      return { ...currentUsage };
    },
    setAiLimit(limit: number) {
      calls.setAiLimit.push(Number(limit));
      currentUsage.limit = Number(limit);
    },
    setAiHardLimit(enabled: boolean) {
      calls.setAiHardLimit.push(Boolean(enabled));
      currentUsage.hardLimit = Boolean(enabled);
    },
    resetAiUsage() {
      calls.resetAiUsage += 1;
      currentUsage.used = 0;
      currentUsage.count = 0;
      currentUsage.calls = 0;
    },
    notify() {},
    showToast() {},
  };

  return { ctx, calls };
}

// ---------------------------------------------------------------------------
// 1. Contract tests for consumed `reads` interface: public/js/api.js
// ---------------------------------------------------------------------------

test('contract(api.js): generateSocialPost calls POST /api/copilot/sos with { tone, date }', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const recorded: Array<{ url: string; options: RequestInit | undefined }> = [];
  const client = createApiClient('', async (url: string | URL | Request, options?: RequestInit) => {
    recorded.push({ url: String(url), options });
    return new Response(JSON.stringify({ success: true, sos: { tone: 'celtics', caption: 'Go Celtics!' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  });

  const res = await client.generateSocialPost('celtics', '2026-11-23');
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].url, '/api/copilot/sos');
  assert.equal(recorded[0].options?.method?.toUpperCase(), 'POST');
  assert.deepStrictEqual(JSON.parse(recorded[0].options?.body as string), {
    tone: 'celtics',
    date: '2026-11-23',
  });
  assert.equal(res.sos.tone, 'celtics');
});

test('contract(api.js): getChatStatus, saveChatConfig and sendChatMessage match /api/chat endpoints', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const recorded: Array<{ url: string; method: string; body: unknown }> = [];
  const client = createApiClient('', async (url: string | URL | Request, options?: RequestInit) => {
    recorded.push({
      url: String(url),
      method: (options?.method ?? 'GET').toUpperCase(),
      body: options?.body ? JSON.parse(options.body as string) : undefined,
    });
    return new Response(JSON.stringify({ success: true, hasServerApiKey: true, mcpToolsCount: 6, text: 'OK' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  });

  await client.getChatStatus();
  await client.saveChatConfig('AIzaTest123', 'gemini');
  await client.sendChatMessage({ message: 'Stock ?', history: [], apiKey: 'AIzaTest123' });

  assert.deepStrictEqual(recorded, [
    { url: '/api/chat/status', method: 'GET', body: undefined },
    { url: '/api/chat/config', method: 'POST', body: { apiKey: 'AIzaTest123', provider: 'gemini' } },
    { url: '/api/chat', method: 'POST', body: { message: 'Stock ?', history: [], apiKey: 'AIzaTest123' } },
  ]);
});

test('contract(api.js): updateMerchant calls PUT /api/merchant with merchant identity payload', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const recorded: Array<{ url: string; method: string; body: unknown }> = [];
  const client = createApiClient('', async (url: string | URL | Request, options?: RequestInit) => {
    recorded.push({
      url: String(url),
      method: (options?.method ?? 'GET').toUpperCase(),
      body: options?.body ? JSON.parse(options.body as string) : undefined,
    });
    return new Response(JSON.stringify({ success: true, merchant: { name: 'Back Bay Waffles' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  });

  const payload = {
    name: 'Back Bay Waffles',
    location: 'Copley Square',
    category: 'Gaufres',
    instagram: '@backbaywaffles',
  };
  const res = await client.updateMerchant(payload);
  assert.equal(recorded[0].url, '/api/merchant');
  assert.equal(recorded[0].method, 'PUT');
  assert.deepStrictEqual(recorded[0].body, payload);
  assert.equal(res.success, true);
});

// ---------------------------------------------------------------------------
// 2. Social View (`public/js/views/socialView.js`)
// ---------------------------------------------------------------------------

function findToneControl(container: MockElement, tone: 'warm' | 'celtics'): MockElement | null {
  const direct =
    container.querySelector(`[data-tone="${tone}"]`) ??
    container.querySelector(`[data-value="${tone}"]`) ??
    container.querySelector(`input[value="${tone}"]`) ??
    container.querySelector(`button[value="${tone}"]`);
  if (direct) return direct;

  const pattern = tone === 'celtics'
    ? /celtics|match|sport|event|événement/i
    : /warm|chaleur|cosy|hivern|doux/i;
  const buttons = container.querySelectorAll('button, [role="button"], label');
  const byText = buttons.find((el) => pattern.test(el.textContent));
  if (byText) return byText;

  const selectWithOpt = container.querySelectorAll('select').find((sel) =>
    sel.querySelectorAll('option').some((o) => o.value === tone),
  );
  return selectWithOpt ?? null;
}

function findRegenerateButton(container: MockElement): MockElement | null {
  return (
    container.querySelector('[data-action="regenerate"]') ??
    container.querySelector('[data-action="generate"]') ??
    container.querySelectorAll('button').find((b) =>
      /régénér|regener|nouveau post|générer/i.test(b.textContent) &&
      !b.hasAttribute('data-tone'),
    ) ??
    null
  );
}

test('socialView: exports mountSocialView returning { refresh } and renders social UI', async () => {
  const env = setupMockBrowserEnv();
  try {
    const mod = await import(SOCIAL_VIEW_PATH);
    assert.equal(typeof mod.mountSocialView, 'function');

    const { ctx } = createMockCtx();
    const handle = mod.mountSocialView(env.container, ctx);
    await flushAsync();

    assert.ok(handle && typeof handle === 'object', 'mountSocialView must return an object');
    assert.equal(typeof handle.refresh, 'function', 'mountSocialView must return { refresh() }');
    assert.ok(env.container.children.length > 0, 'mountSocialView must render DOM elements into container');
  } finally {
    env.restore();
  }
});

test('socialView: switching to celtics tone calls ctx.api.generateSocialPost("celtics", date) and renders caption', async () => {
  const env = setupMockBrowserEnv();
  try {
    const { mountSocialView } = await import(SOCIAL_VIEW_PATH);
    const { ctx, calls } = createMockCtx({
      socialPostImpl: async (tone) => ({
        success: true,
        sos: {
          tone,
          caption: tone === 'celtics' ? 'SPECIAL_CELTICS_CAPTION_2026' : 'SPECIAL_WARM_CAPTION_2026',
          hashtags: ['#CelticsNation'],
          optimal_time: '16:15',
        },
      }),
    });

    mountSocialView(env.container, ctx);
    await flushAsync();
    calls.generateSocialPost.length = 0;

    const celticsCtrl = findToneControl(env.container, 'celtics');
    assert.ok(celticsCtrl, 'Social view must expose a celtics tone control');

    if (celticsCtrl.tagName === 'SELECT') {
      setControlValue(celticsCtrl, 'celtics');
    } else {
      celticsCtrl.click();
    }
    await flushAsync();

    assert.ok(calls.generateSocialPost.length >= 1, 'Selecting celtics tone must call generateSocialPost');
    const lastCall = calls.generateSocialPost[calls.generateSocialPost.length - 1];
    assert.equal(lastCall.tone, 'celtics');
    assert.equal(lastCall.date, '2026-11-23');
    assert.ok(
      getAllTextAndValues(env.container).includes('SPECIAL_CELTICS_CAPTION_2026'),
      'Rendered view must display the caption returned by generateSocialPost',
    );
  } finally {
    env.restore();
  }
});

test('socialView: switching to warm tone calls ctx.api.generateSocialPost("warm", date) and updates caption', async () => {
  const env = setupMockBrowserEnv();
  try {
    const { mountSocialView } = await import(SOCIAL_VIEW_PATH);
    const { ctx, calls } = createMockCtx({
      socialPostImpl: async (tone) => ({
        success: true,
        sos: {
          tone,
          caption: tone === 'warm' ? 'WARM_COCOA_CAPTION_UNIQUE' : 'CELTICS_CAPTION_UNIQUE',
          hashtags: ['#BostonWinter'],
          optimal_time: '14:30',
        },
      }),
    });

    mountSocialView(env.container, ctx);
    await flushAsync();

    const celticsCtrl = findToneControl(env.container, 'celtics');
    assert.ok(celticsCtrl);
    if (celticsCtrl.tagName === 'SELECT') setControlValue(celticsCtrl, 'celtics');
    else celticsCtrl.click();
    await flushAsync();

    calls.generateSocialPost.length = 0;
    const warmCtrl = findToneControl(env.container, 'warm');
    assert.ok(warmCtrl, 'Social view must expose a warm tone control');
    if (warmCtrl.tagName === 'SELECT') setControlValue(warmCtrl, 'warm');
    else warmCtrl.click();
    await flushAsync();

    assert.ok(calls.generateSocialPost.length >= 1, 'Selecting warm tone must call generateSocialPost');
    assert.equal(calls.generateSocialPost[calls.generateSocialPost.length - 1].tone, 'warm');
    assert.ok(getAllTextAndValues(env.container).includes('WARM_COCOA_CAPTION_UNIQUE'));
  } finally {
    env.restore();
  }
});

test('socialView: clicking regenerate calls ctx.api.generateSocialPost and updates displayed caption', async () => {
  const env = setupMockBrowserEnv();
  try {
    const { mountSocialView } = await import(SOCIAL_VIEW_PATH);
    let version = 0;
    const { ctx, calls } = createMockCtx({
      socialPostImpl: async (tone) => {
        version += 1;
        return {
          success: true,
          sos: {
            tone,
            caption: `REGENERATED_CAPTION_V${version}`,
            hashtags: ['#LocalPilot'],
            optimal_time: '15:00',
          },
        };
      },
    });

    mountSocialView(env.container, ctx);
    await flushAsync();
    calls.generateSocialPost.length = 0;

    const regenBtn = findRegenerateButton(env.container);
    assert.ok(regenBtn, 'Social view must expose a regenerate button');
    regenBtn.click();
    await flushAsync();

    assert.ok(calls.generateSocialPost.length >= 1, 'Clicking regenerate must invoke generateSocialPost');
    assert.ok(
      getAllTextAndValues(env.container).includes(`REGENERATED_CAPTION_V${version}`),
      'Regenerated caption must appear in the DOM',
    );
  } finally {
    env.restore();
  }
});

test('socialView: attaching a local photo triggers preview and local AI visual mockup without API upload', async () => {
  const env = setupMockBrowserEnv();
  try {
    const { mountSocialView } = await import(SOCIAL_VIEW_PATH);
    const { ctx, calls } = createMockCtx();

    mountSocialView(env.container, ctx);
    await flushAsync();
    calls.generateSocialPost.length = 0;

    const fileInput = env.container.querySelector('input[type="file"]');
    assert.ok(fileInput, 'Social view must preserve a local file input for photo upload');

    fileInput.files = [{ name: 'waffle.png', type: 'image/png', size: 2048 }];
    fileInput.dispatchEvent(new MockEvent('change', { bubbles: true }));
    await flushAsync();

    const previewImg = env.container
      .querySelectorAll('img')
      .find((img) => img.src.startsWith('data:') || img.src.startsWith('blob:'));
    assert.ok(previewImg, 'Attaching a local photo must render an <img> preview with data: or blob: src');
    assert.equal(previewImg.hidden, false);
    assert.notEqual(previewImg.style.display, 'none');

    const renderedText = env.container.textContent;
    assert.ok(
      /analys|ia|vision|visuel|photo|chargement|scanning|waffle\.png/i.test(renderedText),
      'Attaching a photo must trigger local AI visual analysis loading/mockup feedback',
    );
  } finally {
    env.restore();
  }
});

test('socialView: resetting attached photo clears local preview and file state', async () => {
  const env = setupMockBrowserEnv();
  try {
    const { mountSocialView } = await import(SOCIAL_VIEW_PATH);
    const { ctx } = createMockCtx();

    mountSocialView(env.container, ctx);
    await flushAsync();

    const fileInput = env.container.querySelector('input[type="file"]');
    assert.ok(fileInput);
    fileInput.files = [{ name: 'cocoa.jpg', type: 'image/jpeg', size: 1024 }];
    fileInput.dispatchEvent(new MockEvent('change', { bubbles: true }));
    await flushAsync();

    const resetBtn =
      env.container.querySelector('[data-action*="reset" i]') ??
      env.container.querySelector('[data-action*="clear" i]') ??
      env.container.querySelector('[data-action*="remove" i]') ??
      env.container.querySelectorAll('button').find((b) =>
        /supprim|retir|effac|réinitial|reset|changer photo|enlever|×|✕/i.test(b.textContent),
      );
    assert.ok(resetBtn, 'Social view must expose a reset/remove photo button after attaching a photo');

    resetBtn.click();
    await flushAsync();

    const activePreview = env.container
      .querySelectorAll('img')
      .find((img) => (img.src.startsWith('data:') || img.src.startsWith('blob:')) && !img.hidden && img.style.display !== 'none');
    assert.equal(activePreview, undefined, 'Resetting photo must clear or hide the local photo preview');
  } finally {
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 3. Copilot View (`public/js/views/copilotView.js`)
// ---------------------------------------------------------------------------

function findApiKeyInput(container: MockElement): MockElement | null {
  return (
    container.querySelector('input[type="password"]') ??
    container.querySelectorAll('input').find((inp) =>
      /api.?key|clé|key/i.test(`${inp.id} ${inp.name} ${inp.placeholder} ${inp.getAttribute('aria-label') ?? ''}`),
    ) ??
    null
  );
}

function ensureApiKeyPanelOpen(container: MockElement): MockElement | null {
  let keyInput = findApiKeyInput(container);
  if (keyInput && !keyInput.hidden && keyInput.style.display !== 'none') {
    return keyInput;
  }
  const toggleBtn = container.querySelectorAll('button').find((b) =>
    /clé|api|config|param/i.test(b.textContent) && !/enregistr|sauvegard|save/i.test(b.textContent),
  );
  if (toggleBtn) {
    toggleBtn.click();
  }
  keyInput = findApiKeyInput(container);
  return keyInput;
}

function findChatInput(container: MockElement, keyInput: MockElement | null): MockElement | null {
  const textarea = container.querySelector('textarea');
  if (textarea) return textarea;
  return (
    container.querySelectorAll('input[type="text"], input:not([type])').find((inp) => inp !== keyInput) ??
    null
  );
}

test('copilotView: exports mountCopilotView returning { refresh } and checks getChatStatus on mount', async () => {
  const env = setupMockBrowserEnv();
  try {
    const mod = await import(COPILOT_VIEW_PATH);
    assert.equal(typeof mod.mountCopilotView, 'function');

    const { ctx, calls } = createMockCtx({
      chatStatus: {
        hasServerApiKey: true,
        keySource: 'server_env',
        provider: 'gemini',
        defaultModel: 'gemini-3-flash-preview',
        mcpToolsCount: 6,
      },
    });

    const handle = mod.mountCopilotView(env.container, ctx);
    await flushAsync();

    assert.ok(handle && typeof handle === 'object');
    assert.equal(typeof handle.refresh, 'function', 'mountCopilotView must return { refresh() }');
    assert.ok(calls.getChatStatus >= 1, 'mountCopilotView must call ctx.api.getChatStatus()');
    assert.ok(env.container.textContent.includes('6'), 'Copilot view must display 6 MCP tools count');
  } finally {
    env.restore();
  }
});

test('copilotView: saving API key panel calls ctx.api.saveChatConfig(apiKey, provider)', async () => {
  const env = setupMockBrowserEnv();
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx, calls } = createMockCtx({
      chatStatus: {
        hasServerApiKey: false,
        keySource: 'none',
        provider: 'gemini',
        defaultModel: 'gemini-3-flash-preview',
        mcpToolsCount: 6,
      },
    });

    mountCopilotView(env.container, ctx);
    await flushAsync();

    const keyInput = ensureApiKeyPanelOpen(env.container);
    await flushAsync();
    assert.ok(keyInput, 'Copilot view must provide an API key input in the config panel');

    const providerSelect = env.container.querySelectorAll('select').find((sel) =>
      sel.querySelectorAll('option').some((o) => /gemini|openai|groq/i.test(o.value)),
    );
    if (providerSelect) {
      setControlValue(providerSelect, 'openai');
    } else {
      const openaiBtn =
        env.container.querySelector('[data-provider="openai"]') ??
        env.container.querySelector('input[value="openai"]') ??
        env.container.querySelectorAll('button').find((b) => /openai/i.test(b.textContent));
      if (openaiBtn) openaiBtn.click();
    }

    setControlValue(keyInput, 'sk-openai-live-999');

    const configForm = keyInput.closest('form');
    const saveBtn =
      configForm?.querySelector('button[type="submit"], button') ??
      env.container.querySelector('[data-action="save-config"]') ??
      env.container.querySelectorAll('button').find((b) =>
        /enregistr|sauvegard|save|valid|appliquer|configurer/i.test(b.textContent),
      );
    assert.ok(saveBtn || configForm, 'API key panel must have a save button or form submit');

    if (saveBtn) saveBtn.click();
    else configForm!.submit();
    await flushAsync();

    assert.equal(calls.saveChatConfig.length, 1, 'Saving API key must call ctx.api.saveChatConfig');
    assert.equal(calls.saveChatConfig[0].apiKey, 'sk-openai-live-999');
    if (calls.saveChatConfig[0].provider !== undefined) {
      assert.equal(calls.saveChatConfig[0].provider, 'openai');
    }
  } finally {
    env.restore();
  }
});

test('copilotView: submitting a chat message calls ctx.api.sendChatMessage and renders reply + history', async () => {
  const env = setupMockBrowserEnv();
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx, calls } = createMockCtx({
      sendChatImpl: async (payload) => ({
        success: true,
        text: `ASSISTANT_REPLY_${calls.sendChatMessage.length}: ${payload.message}`,
        toolCalls: ['get_stand_inventory'],
        provider: 'gemini',
      }),
    });

    mountCopilotView(env.container, ctx);
    await flushAsync();

    const keyInput = findApiKeyInput(env.container);
    const chatInput = findChatInput(env.container, keyInput);
    assert.ok(chatInput, 'Copilot view must render a chat message input');

    const chatForm = chatInput.closest('form');
    const sendBtn =
      chatForm?.querySelector('button[type="submit"], button') ??
      env.container.querySelector('[data-action="send"]') ??
      env.container.querySelectorAll('button').find((b) => /envoy|send|demander|ask/i.test(b.textContent));
    assert.ok(sendBtn || chatForm, 'Copilot view must render a send button or chat form');

    // First turn
    setControlValue(chatInput, 'Quel est mon stock de gaufres ?');
    if (sendBtn) sendBtn.click();
    else chatForm!.submit();
    await flushAsync();

    assert.equal(calls.sendChatMessage.length, 1);
    assert.equal(calls.sendChatMessage[0].message, 'Quel est mon stock de gaufres ?');
    assert.ok(Array.isArray(calls.sendChatMessage[0].history), 'Payload must include history array');
    assert.ok(
      env.container.textContent.includes('ASSISTANT_REPLY_1: Quel est mon stock de gaufres ?'),
      'Assistant response must be rendered in the chat transcript',
    );

    // Second turn should carry conversation history
    setControlValue(chatInput, 'Et la météo de demain ?');
    if (sendBtn) sendBtn.click();
    else chatForm!.submit();
    await flushAsync();

    assert.equal(calls.sendChatMessage.length, 2);
    assert.equal(calls.sendChatMessage[1].message, 'Et la météo de demain ?');
    assert.ok(
      calls.sendChatMessage[1].history.length >= 2,
      'Second chat turn must include prior user and assistant messages in history',
    );
  } finally {
    env.restore();
  }
});

test('copilotView: clicking a quick-action pill sends its prompt via ctx.api.sendChatMessage', async () => {
  const env = setupMockBrowserEnv();
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx, calls } = createMockCtx({
      sendChatImpl: async (payload) => ({
        success: true,
        text: `PILL_RESPONSE_FOR(${payload.message})`,
        toolCalls: ['get_boston_weather'],
      }),
    });

    mountCopilotView(env.container, ctx);
    await flushAsync();

    const pillBtn =
      env.container.querySelector('[data-prompt]') ??
      env.container.querySelector('[data-pill]') ??
      env.container.querySelectorAll('button').find((b) =>
        /stock|météo|périssable|marge|ventes|brief|promo|événement|quel/i.test(b.textContent) &&
        !/envoy|send|enregistr|sauvegard|save|clé|api|config|effac|reset/i.test(b.textContent),
      );
    assert.ok(pillBtn, 'Copilot view must render at least one quick-action pill button');

    pillBtn.click();
    await flushAsync();

    assert.equal(calls.sendChatMessage.length, 1, 'Clicking a quick-action pill must call sendChatMessage');
    assert.ok(
      typeof calls.sendChatMessage[0].message === 'string' && calls.sendChatMessage[0].message.trim().length > 0,
      'Quick-action pill must send a non-empty prompt message',
    );
    assert.ok(
      env.container.textContent.includes('PILL_RESPONSE_FOR('),
      'Quick-action pill response must be rendered in the chat UI',
    );
  } finally {
    env.restore();
  }
});

test('copilotView: displays API key prompt without throwing when sendChatMessage rejects with 401 requiresApiKey', async () => {
  const env = setupMockBrowserEnv();
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx({
      chatStatus: { hasServerApiKey: false, keySource: 'none', provider: 'gemini', mcpToolsCount: 6 },
      sendChatImpl: async () => {
        const err: any = new Error("Aucune clé API IA n'est configurée.");
        err.status = 401;
        err.data = { success: false, requiresApiKey: true, message: 'Veuillez renseigner votre clé API.' };
        throw err;
      },
    });

    mountCopilotView(env.container, ctx);
    await flushAsync();

    const keyInput = findApiKeyInput(env.container);
    const chatInput = findChatInput(env.container, keyInput);
    assert.ok(chatInput);
    const chatForm = chatInput.closest('form');
    const sendBtn =
      chatForm?.querySelector('button[type="submit"], button') ??
      env.container.querySelectorAll('button').find((b) => /envoy|send/i.test(b.textContent));

    setControlValue(chatInput, 'Bonjour');
    if (sendBtn) sendBtn.click();
    else chatForm!.submit();
    await flushAsync();

    assert.ok(
      /clé api|api key/i.test(env.container.textContent),
      'Copilot view must inform the user about missing API key on 401 requiresApiKey error',
    );
  } finally {
    env.restore();
  }
});

test('copilotView: refresh() re-checks ctx.api.getChatStatus()', async () => {
  const env = setupMockBrowserEnv();
  try {
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx, calls } = createMockCtx();

    const handle = modRefreshCheck(mountCopilotView(env.container, ctx));
    await flushAsync();
    const before = calls.getChatStatus;

    await handle.refresh();
    await flushAsync();

    assert.ok(calls.getChatStatus > before, 'Calling refresh() on copilotView must re-check getChatStatus()');
  } finally {
    env.restore();
  }
});

function modRefreshCheck<T extends { refresh: () => any }>(h: T): T {
  assert.equal(typeof h.refresh, 'function');
  return h;
}

// ---------------------------------------------------------------------------
// 4. Settings View (`public/js/views/settingsView.js`)
// ---------------------------------------------------------------------------

function findInputByHint(container: MockElement, includeRe: RegExp, excludeRe?: RegExp): MockElement | null {
  const candidates = container.querySelectorAll('input, select');
  return (
    candidates.find((el) => {
      const meta = `${el.id} ${el.name} ${el.placeholder} ${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('data-field') ?? ''}`;
      if (excludeRe && excludeRe.test(meta)) return false;
      return includeRe.test(meta);
    }) ?? null
  );
}

test('settingsView: exports mountSettingsView returning { refresh } and calls getAiUsage()', async () => {
  const env = setupMockBrowserEnv();
  try {
    const mod = await import(SETTINGS_VIEW_PATH);
    assert.equal(typeof mod.mountSettingsView, 'function');

    const { ctx, calls } = createMockCtx({ aiUsage: { used: 7, limit: 25, hardLimit: false } });
    const handle = mod.mountSettingsView(env.container, ctx);
    await flushAsync();

    assert.ok(handle && typeof handle === 'object');
    assert.equal(typeof handle.refresh, 'function', 'mountSettingsView must return { refresh() }');
    assert.ok(calls.getAiUsage >= 1, 'Settings view must query ctx.getAiUsage()');
    assert.ok(env.container.textContent.includes('7'), 'Settings view must display current AI usage');
    assert.ok(
      getAllTextAndValues(env.container).includes('25'),
      'Settings view must display current AI quota limit',
    );
  } finally {
    env.restore();
  }
});

test('settingsView: submitting merchant identity form calls ctx.api.updateMerchant({ name, location, category, instagram })', async () => {
  const env = setupMockBrowserEnv();
  try {
    const { mountSettingsView } = await import(SETTINGS_VIEW_PATH);
    const { ctx, calls } = createMockCtx();

    mountSettingsView(env.container, ctx);
    await flushAsync();

    const nameInput = findInputByHint(env.container, /name|nom|commerce|shop|merchant|enseigne/i, /prénom|prenom|first/i);
    const locationInput = findInputByHint(env.container, /location|lieu|quartier|emplacement|adresse/i);
    const categoryInput = findInputByHint(env.container, /category|catégorie|activity|activité|type/i);
    const instaInput = findInputByHint(env.container, /instagram|insta|handle/i);

    assert.ok(nameInput, 'Settings view must render merchant name input');
    assert.ok(locationInput, 'Settings view must render merchant location input');
    assert.ok(categoryInput, 'Settings view must render merchant category input');
    assert.ok(instaInput, 'Settings view must render merchant instagram input');

    setControlValue(nameInput, 'Beacon Hill Crêperie');
    setControlValue(locationInput, 'Charles Street, Boston');
    setControlValue(categoryInput, 'Crêperie & Café');
    setControlValue(instaInput, '@beaconcreperie');

    const form = nameInput.closest('form');
    const saveBtn =
      form?.querySelector('button[type="submit"], button') ??
      env.container.querySelector('[data-action="save-merchant"]') ??
      env.container.querySelectorAll('button').find((b) => /enregistr|sauvegard|mettre à jour|update|save/i.test(b.textContent));
    assert.ok(saveBtn || form, 'Merchant identity form must have a submit button or form');

    if (saveBtn) saveBtn.click();
    else form!.submit();
    await flushAsync();

    assert.equal(calls.updateMerchant.length, 1, 'Submitting merchant form must call ctx.api.updateMerchant');
    assert.deepStrictEqual(calls.updateMerchant[0], {
      name: 'Beacon Hill Crêperie',
      location: 'Charles Street, Boston',
      category: 'Crêperie & Café',
      instagram: '@beaconcreperie',
    });
  } finally {
    env.restore();
  }
});

test('settingsView: preserves first name (prénom) and 3 granular toggles in localStorage across remounts', async () => {
  const env = setupMockBrowserEnv();
  try {
    const { mountSettingsView } = await import(SETTINGS_VIEW_PATH);
    const { ctx } = createMockCtx();

    mountSettingsView(env.container, ctx);
    await flushAsync();

    const firstNameInput = findInputByHint(env.container, /prénom|prenom|first.?name/i);
    assert.ok(firstNameInput, 'Settings view must preserve the first name (prénom) input');
    setControlValue(firstNameInput, 'Camille');

    const checkboxes = env.container.querySelectorAll('input[type="checkbox"]').filter((cb) => {
      const meta = `${cb.id} ${cb.name} ${cb.getAttribute('data-action') ?? ''} ${cb.closest('label')?.textContent ?? ''}`;
      return !/hard.?limit|limite stricte|bloquer/i.test(meta);
    });
    assert.ok(checkboxes.length >= 3, 'Settings view must preserve 3 granular toggle checkboxes');

    const toggleTargets = checkboxes.slice(0, 3);
    const expectedStates = toggleTargets.map((cb) => {
      const next = !cb.checked;
      cb.checked = next;
      cb.dispatchEvent(new MockEvent('change', { bubbles: true }));
      return next;
    });
    await flushAsync();

    // Remount into a fresh container while keeping the same localStorage
    const secondContainer = new MockElement('div');
    env.container.parentNode!.appendChild(secondContainer);
    mountSettingsView(secondContainer, ctx);
    await flushAsync();

    const restoredFirstName = findInputByHint(secondContainer, /prénom|prenom|first.?name/i);
    assert.equal(restoredFirstName?.value, 'Camille', 'First name must persist via localStorage across remounts');

    const restoredCheckboxes = secondContainer.querySelectorAll('input[type="checkbox"]').filter((cb) => {
      const meta = `${cb.id} ${cb.name} ${cb.getAttribute('data-action') ?? ''} ${cb.closest('label')?.textContent ?? ''}`;
      return !/hard.?limit|limite stricte|bloquer/i.test(meta);
    });
    assert.deepStrictEqual(
      restoredCheckboxes.slice(0, 3).map((cb) => cb.checked),
      expectedStates,
      'The 3 granular toggle states must persist via localStorage across remounts',
    );
  } finally {
    env.restore();
  }
});

test('settingsView: theme preference switch delegates to ctx.setTheme()', async () => {
  const env = setupMockBrowserEnv();
  try {
    const { mountSettingsView } = await import(SETTINGS_VIEW_PATH);
    const { ctx, calls } = createMockCtx();

    mountSettingsView(env.container, ctx);
    await flushAsync();

    const darkBtn =
      env.container.querySelector('[data-theme="dark"]') ??
      env.container.querySelector('input[value="dark"]') ??
      env.container.querySelectorAll('button').find((b) => /sombre|dark/i.test(b.textContent));
    const themeSelect = env.container.querySelectorAll('select').find((sel) =>
      sel.querySelectorAll('option').some((o) => /dark|sombre/i.test(o.value)),
    );
    const themeCheckbox = findInputByHint(env.container, /theme|thème|dark|sombre/i);

    if (darkBtn) {
      darkBtn.click();
    } else if (themeSelect) {
      setControlValue(themeSelect, 'dark');
    } else if (themeCheckbox && themeCheckbox.type === 'checkbox') {
      themeCheckbox.checked = !themeCheckbox.checked;
      themeCheckbox.dispatchEvent(new MockEvent('change', { bubbles: true }));
    } else {
      assert.fail('Settings view must expose a theme preference control');
    }
    await flushAsync();

    assert.ok(calls.setTheme.length >= 1, 'Changing theme preference must call ctx.setTheme');
  } finally {
    env.restore();
  }
});

test('settingsView: sidebar preference switch delegates to ctx.setSidebar()', async () => {
  const env = setupMockBrowserEnv();
  try {
    const { mountSettingsView } = await import(SETTINGS_VIEW_PATH);
    const { ctx, calls } = createMockCtx();

    mountSettingsView(env.container, ctx);
    await flushAsync();

    const sidebarBtn =
      env.container.querySelector('[data-sidebar="collapsed"]') ??
      env.container.querySelector('[data-sidebar="compact"]') ??
      env.container.querySelector('input[value="collapsed"]') ??
      env.container.querySelectorAll('button').find((b) => /réduit|compact|collapsed|repli|sidebar/i.test(b.textContent));
    const sidebarSelect = env.container.querySelectorAll('select').find((sel) =>
      sel.querySelectorAll('option').some((o) => /collapsed|compact|mini/i.test(o.value)),
    );
    const sidebarCheckbox = findInputByHint(env.container, /sidebar|barre|menu|compact|réduit/i);

    if (sidebarBtn) {
      sidebarBtn.click();
    } else if (sidebarSelect) {
      const opt = sidebarSelect.querySelectorAll('option').find((o) => /collapsed|compact|mini/i.test(o.value));
      setControlValue(sidebarSelect, opt!.value);
    } else if (sidebarCheckbox && sidebarCheckbox.type === 'checkbox') {
      sidebarCheckbox.checked = !sidebarCheckbox.checked;
      sidebarCheckbox.dispatchEvent(new MockEvent('change', { bubbles: true }));
    } else {
      assert.fail('Settings view must expose a sidebar preference control');
    }
    await flushAsync();

    assert.ok(calls.setSidebar.length >= 1, 'Changing sidebar preference must call ctx.setSidebar');
  } finally {
    env.restore();
  }
});

test('settingsView: AI quota limit control delegates to ctx.setAiLimit()', async () => {
  const env = setupMockBrowserEnv();
  try {
    const { mountSettingsView } = await import(SETTINGS_VIEW_PATH);
    const { ctx, calls } = createMockCtx({ aiUsage: { used: 4, limit: 20, hardLimit: false } });

    mountSettingsView(env.container, ctx);
    await flushAsync();

    const limitInput =
      findInputByHint(env.container, /limit|quota|plafond/i, /hard|strict|bloquer/i) ??
      env.container.querySelector('input[type="number"], input[type="range"]');
    assert.ok(limitInput, 'Settings view must render an AI quota limit control');

    setControlValue(limitInput, '50');
    await flushAsync();

    if (calls.setAiLimit.length === 0) {
      const applyBtn = env.container.querySelectorAll('button').find((b) =>
        /appliquer|valider|quota|limit/i.test(b.textContent),
      );
      if (applyBtn) {
        applyBtn.click();
        await flushAsync();
      }
    }

    assert.ok(calls.setAiLimit.includes(50), 'Updating AI quota limit must call ctx.setAiLimit(50)');
  } finally {
    env.restore();
  }
});

test('settingsView: AI hard-limit toggle delegates to ctx.setAiHardLimit()', async () => {
  const env = setupMockBrowserEnv();
  try {
    const { mountSettingsView } = await import(SETTINGS_VIEW_PATH);
    const { ctx, calls } = createMockCtx({ aiUsage: { used: 4, limit: 20, hardLimit: false } });

    mountSettingsView(env.container, ctx);
    await flushAsync();

    const hardToggle =
      env.container.querySelector('[data-action*="hard" i]') ??
      env.container.querySelectorAll('input[type="checkbox"]').find((cb) => {
        const meta = `${cb.id} ${cb.name} ${cb.closest('label')?.textContent ?? ''} ${cb.parentNode?.textContent ?? ''}`;
        return /hard|strict|bloquer|blocage/i.test(meta);
      });
    assert.ok(hardToggle, 'Settings view must render an AI hard-limit toggle');

    if (hardToggle.tagName === 'INPUT') {
      hardToggle.checked = true;
      hardToggle.dispatchEvent(new MockEvent('change', { bubbles: true }));
    } else {
      hardToggle.click();
    }
    await flushAsync();

    assert.deepStrictEqual(calls.setAiHardLimit, [true], 'Toggling hard limit must call ctx.setAiHardLimit(true)');
  } finally {
    env.restore();
  }
});

test('settingsView: reset AI usage button delegates to ctx.resetAiUsage() and refreshes usage display', async () => {
  const env = setupMockBrowserEnv();
  try {
    const { mountSettingsView } = await import(SETTINGS_VIEW_PATH);
    const { ctx, calls } = createMockCtx({ aiUsage: { used: 12, limit: 20, hardLimit: false } });

    const handle = mountSettingsView(env.container, ctx);
    await flushAsync();

    const resetBtn =
      env.container.querySelector('[data-action*="reset" i]') ??
      env.container.querySelectorAll('button').find((b) =>
        /réinitial|reset|remise à zéro|vider/i.test(b.textContent),
      );
    assert.ok(resetBtn, 'Settings view must render an AI usage reset button');

    resetBtn.click();
    await flushAsync();

    assert.equal(calls.resetAiUsage, 1, 'Clicking reset AI usage must call ctx.resetAiUsage()');
    await handle.refresh();
    await flushAsync();
    assert.ok(calls.getAiUsage >= 2, 'Calling refresh() on settingsView must re-read ctx.getAiUsage()');
  } finally {
    env.restore();
  }
});
