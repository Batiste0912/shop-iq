import test from 'node:test';
import assert from 'node:assert/strict';

const API_MODULE_PATH = '../public/js/api.js';
const I18N_MODULE_PATH = '../public/js/i18n.js';
const COPILOT_VIEW_PATH = '../public/js/views/copilotView.js';
const SETTINGS_VIEW_PATH = '../public/js/views/settingsView.js';
const SOCIAL_VIEW_PATH = '../public/js/views/socialView.js';

// ---------------------------------------------------------------------------
// Lightweight Mock Browser DOM Environment (no jsdom)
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
  dataTransfer: unknown = undefined;

  constructor(type: string, init?: { bubbles?: boolean; cancelable?: boolean; dataTransfer?: unknown }) {
    this.type = type;
    this.bubbles = init?.bubbles ?? false;
    this.cancelable = init?.cancelable ?? true;
    this.dataTransfer = init?.dataTransfer;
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
  scrollTop = 0;
  scrollHeight = 100;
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
    return (
      this._attrs.get('type') ??
      (this.tagName === 'INPUT' ? 'text' : this.tagName === 'BUTTON' ? 'submit' : '')
    ).toLowerCase();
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

  get lang(): string {
    return this._attrs.get('lang') ?? '';
  }

  set lang(val: string) {
    this._attrs.set('lang', String(val));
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
  const m = expr.match(
    /^([a-zA-Z0-9_:-]+)\s*(?:([*^$~|]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]"']+))(?:\s+([iI]))?)?$/
  );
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
  document: any;
  container: MockElement;
  localStorage: MockStorage;
  clipboardWrites: string[];
  restore: () => void;
}

function setupMockBrowserEnv(initialLocale: 'fr' | 'en' = 'fr'): EnvHarness {
  const prevDocument = (globalThis as any).document;
  const prevWindow = (globalThis as any).window;
  const prevLocalStorage = (globalThis as any).localStorage;
  const prevFileReader = (globalThis as any).FileReader;
  const prevNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevCreateObjectURL = (globalThis.URL as any).createObjectURL;
  const prevRevokeObjectURL = (globalThis.URL as any).revokeObjectURL;

  const localStorage = new MockStorage();
  localStorage.setItem('shopiq_lang', initialLocale);

  const clipboardWrites: string[] = [];
  const mockNavigator = {
    clipboard: {
      async writeText(text: string) {
        clipboardWrites.push(String(text));
      },
    },
  };

  const body = new MockElement('body');
  const htmlEl = new MockElement('html');
  htmlEl.lang = initialLocale;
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
  Object.defineProperty(globalThis, 'navigator', {
    value: mockNavigator,
    configurable: true,
  });
  (globalThis.URL as any).createObjectURL = () => `blob:mock-local-${++blobCounter}`;
  (globalThis.URL as any).revokeObjectURL = () => {};
  (globalThis as any).window = {
    document: mockDocument,
    localStorage,
    navigator: mockNavigator,
    FileReader: MockFileReader,
    URL: globalThis.URL,
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  return {
    document: mockDocument,
    container,
    localStorage,
    clipboardWrites,
    restore() {
      (globalThis as any).document = prevDocument;
      (globalThis as any).window = prevWindow;
      (globalThis as any).localStorage = prevLocalStorage;
      (globalThis as any).FileReader = prevFileReader;
      if (prevNavigatorDesc) {
        Object.defineProperty(globalThis, 'navigator', prevNavigatorDesc);
      } else {
        delete (globalThis as any).navigator;
      }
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

async function waitFor(predicate: () => boolean, timeoutMs = 2500): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

function getAllTextAndValues(root: MockElement): string {
  const parts = [root.textContent];
  for (const el of root.querySelectorAll('input, textarea, select')) {
    if (el.value) parts.push(el.value);
    if (el.placeholder) parts.push(el.placeholder);
    const aria = el.getAttribute('aria-label');
    if (aria) parts.push(aria);
  }
  return parts.join(' ');
}

function setControlValue(el: MockElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new MockEvent('input', { bubbles: true }));
  el.dispatchEvent(new MockEvent('change', { bubbles: true }));
}

function createMockCtx(overrides?: {
  merchant?: Record<string, any>;
  chatStatus?: any;
  omitSaveChatConfig?: boolean;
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
    onMerchantUpdated: [] as Array<any>,
    setTheme: [] as Array<string>,
    setSidebar: [] as Array<any>,
    getAiUsage: 0,
    setAiLimit: [] as Array<number>,
    setAiHardLimit: [] as Array<boolean>,
    resetAiUsage: 0,
    toasts: [] as Array<{ title?: string; message?: string; desc?: string; type?: string }>,
  };

  let currentUsage = {
    used: overrides?.aiUsage?.used ?? 4,
    count: overrides?.aiUsage?.used ?? 4,
    calls: overrides?.aiUsage?.used ?? 4,
    limit: overrides?.aiUsage?.limit ?? 20,
    hardLimit: overrides?.aiUsage?.hardLimit ?? false,
    breakdown: { chat: 2, sos: 1, brief: 1 },
  };

  const merchant: Record<string, any> = {
    id: 'default',
    owner_name: 'Camille',
    name: 'Chalet Gourmand de Boston',
    location: 'Boston Common',
    activity_type: 'Crêpes & Boissons Chaudes',
    category: 'Crêpes & Boissons Chaudes',
    instagram_handle: '@chaletgourmand',
    instagram: '@chaletgourmand',
    ...(overrides?.merchant ?? {}),
  };

  const api: Record<string, any> = {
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
          caption:
            tone === 'celtics'
              ? 'Celtics Match Day at Boston Common! Hot chocolate ready.'
              : 'Warm winter treats at Chalet Gourmand on Boston Common!',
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

    async sendChatMessage(payload: any) {
      calls.sendChatMessage.push(payload);
      if (overrides?.sendChatImpl) {
        return overrides.sendChatImpl(payload);
      }
      return {
        success: true,
        text: `MCP reply for: ${payload.message}`,
        toolCalls: ['get_stand_inventory'],
        model: 'gemini-3-flash-preview',
        provider: 'gemini',
      };
    },

    async updateMerchant(payload: any) {
      calls.updateMerchant.push(payload);
      const updated = {
        ...ctx.merchant,
        name: payload.name ?? ctx.merchant.name,
        owner_name: payload.owner_name ?? ctx.merchant.owner_name,
        location: payload.location ?? ctx.merchant.location,
        activity_type: payload.category ?? payload.activity_type ?? ctx.merchant.activity_type,
        instagram_handle: payload.instagram ?? payload.instagram_handle ?? ctx.merchant.instagram_handle,
      };
      return {
        success: true,
        merchant: updated,
      };
    },
  };

  if (!overrides?.omitSaveChatConfig) {
    api.saveChatConfig = async (apiKey: string, provider?: string) => {
      calls.saveChatConfig.push({ apiKey, provider });
      throw new Error('saveChatConfig must NOT be called by copilotView');
    };
  }

  const ctx: any = {
    date: '2026-11-23',
    selectedDate: '2026-11-23',
    theme: 'light',
    sidebar: 'expanded',
    merchant,
    context: {
      weather: { summary: '-2°C · Crisp cold', temp_c: -2 },
      events: [{ title: 'Celtics at TD Garden', time: '19:30' }],
    },
    products: [{ id: 1, name: 'Gaufres Maison', stock: 14, price: 6.5 }],
    state: {
      date: '2026-11-23',
      theme: 'light',
      sidebar: 'expanded',
      merchant,
    },
    api,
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
    onMerchantUpdated(updatedMerchant: any) {
      calls.onMerchantUpdated.push(updatedMerchant);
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
    showToast(titleOrOpts: any, desc?: string, type?: string) {
      if (titleOrOpts && typeof titleOrOpts === 'object') {
        calls.toasts.push(titleOrOpts);
      } else {
        calls.toasts.push({ title: titleOrOpts, desc, type });
      }
    },
  };

  return { ctx, calls };
}

// ===========================================================================
// 1. Contract Tests: public/js/api.js & public/js/i18n.js
// ===========================================================================

test('contract(api.js): getChatStatus calls GET /api/chat/status and returns server key & MCP metadata', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const requests: Array<{ url: string; method: string }> = [];

  const client = createApiClient('http://localhost:3000', async (url: any, options?: RequestInit) => {
    requests.push({ url: String(url), method: (options?.method ?? 'GET').toUpperCase() });
    return new Response(
      JSON.stringify({
        hasServerApiKey: true,
        keySource: 'server_env',
        provider: 'gemini',
        defaultModel: 'gemini-3-flash-preview',
        mcpToolsCount: 6,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  });

  const status = await client.getChatStatus();
  assert.deepStrictEqual(requests, [{ url: 'http://localhost:3000/api/chat/status', method: 'GET' }]);
  assert.equal(status.hasServerApiKey, true);
  assert.equal(status.keySource, 'server_env');
  assert.equal(status.mcpToolsCount, 6);
});

test('contract(api.js): sendChatMessage calls POST /api/chat and throws ApiError with status 401 when unauthorized', async () => {
  const { createApiClient, ApiError } = await import(API_MODULE_PATH);
  const requests: Array<{ url: string; method: string; body: any }> = [];

  let nextStatus = 200;
  const client = createApiClient('', async (url: any, options?: RequestInit) => {
    requests.push({
      url: String(url),
      method: (options?.method ?? 'GET').toUpperCase(),
      body: options?.body ? JSON.parse(String(options.body)) : null,
    });
    if (nextStatus === 401) {
      return new Response(
        JSON.stringify({ success: false, requiresApiKey: true, error: 'Missing server GEMINI_API_KEY' }),
        { status: 401, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        success: true,
        text: 'Inventory looks healthy.',
        toolCalls: ['get_stand_inventory'],
        provider: 'gemini',
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  });

  const payload = { message: 'Check my stock', history: [{ role: 'user', text: 'Hi' }] };
  const ok = await client.sendChatMessage(payload);
  assert.equal(requests[0].url, '/api/chat');
  assert.equal(requests[0].method, 'POST');
  assert.deepStrictEqual(requests[0].body, payload);
  assert.equal(ok.text, 'Inventory looks healthy.');
  assert.deepStrictEqual(ok.toolCalls, ['get_stand_inventory']);

  nextStatus = 401;
  await assert.rejects(
    () => client.sendChatMessage({ message: 'Check again', history: [] }),
    (err: any) => err instanceof ApiError && err.status === 401 && err.data?.requiresApiKey === true,
  );
});

test('contract(api.js): updateMerchant sends PUT /api/merchant with owner_name and returns merchant', async () => {
  const { createApiClient } = await import(API_MODULE_PATH);
  const requests: Array<{ url: string; method: string; body: any }> = [];

  const client = createApiClient('', async (url: any, options?: RequestInit) => {
    requests.push({
      url: String(url),
      method: (options?.method ?? 'GET').toUpperCase(),
      body: options?.body ? JSON.parse(String(options.body)) : null,
    });
    return new Response(
      JSON.stringify({
        success: true,
        merchant: { id: 'default', name: 'Stand Boston', owner_name: 'Nadia', location: 'Boston Common' },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  });

  const res = await client.updateMerchant({ name: 'Stand Boston', owner_name: 'Nadia', location: 'Boston Common' });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/api/merchant');
  assert.equal(requests[0].method, 'PUT');
  assert.equal(requests[0].body.owner_name, 'Nadia');
  assert.equal(res.merchant.owner_name, 'Nadia');
});

test('contract(i18n.js): setLocale persists locale, updates document lang, translates DOM, and notifies onLocaleChange', async () => {
  const env = setupMockBrowserEnv('fr');
  const { setLocale, getLocale, onLocaleChange, STORAGE_KEY } = await import(I18N_MODULE_PATH);

  const root = env.document.createElement('div');
  const label = env.document.createElement('span');
  label.setAttribute('data-i18n', 'common.send');
  const frBtn = env.document.createElement('button');
  frBtn.className = 'lang-switch-btn';
  frBtn.setAttribute('data-lang', 'fr');
  const enBtn = env.document.createElement('button');
  enBtn.className = 'lang-switch-btn';
  enBtn.setAttribute('data-lang', 'en');
  root.append(label, frBtn, enBtn);

  const events: string[] = [];
  const unsub = onLocaleChange((loc: string) => events.push(loc));

  try {
    const out = setLocale('en', { storage: env.localStorage, document: env.document, root });
    assert.equal(out, 'en');
    assert.equal(getLocale(env.localStorage), 'en');
    assert.equal(env.localStorage.getItem(STORAGE_KEY), 'en');
    assert.equal(env.document.documentElement.lang, 'en');
    assert.equal(label.textContent, 'Send');
    assert.equal(enBtn.classList.contains('is-active'), true);
    assert.equal(enBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(frBtn.classList.contains('is-active'), false);
    assert.deepStrictEqual(events, ['en']);

    unsub();
    setLocale('fr', { storage: env.localStorage, document: env.document, root });
    assert.deepStrictEqual(events, ['en'], 'Unsubscribed listener must not fire on subsequent setLocale');
    assert.equal(label.textContent, 'Envoyer');
  } finally {
    unsub();
    env.restore();
  }
});

// ===========================================================================
// 2. public/js/views/copilotView.js
// ===========================================================================

test('copilotView: completely removes all API-key configuration and account-linking UI', async () => {
  const env = setupMockBrowserEnv('fr');
  const { setLocale } = await import(I18N_MODULE_PATH);
  let handle: any;
  try {
    setLocale('fr');
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx, calls } = createMockCtx({
      omitSaveChatConfig: true,
      chatStatus: { hasServerApiKey: true, keySource: 'server_env', provider: 'gemini', mcpToolsCount: 6 },
    });

    handle = mountCopilotView(env.container, ctx);
    await flushAsync();

    const forbiddenIds = [
      '#toggleChatConfigBtn',
      '#chatConfigPanel',
      '#chatConfigForm',
      '#copilotProviderSelect',
      '#copilotApiKeyInput',
    ];
    for (const sel of forbiddenIds) {
      assert.equal(env.container.querySelector(sel), null, `Copilot DOM must not contain ${sel}`);
    }

    const fullText = getAllTextAndValues(env.container);
    const forbiddenPhrases = [
      'Configurer clé API',
      'Configure API key',
      'Clé API requise',
      'API key required',
      'Veuillez renseigner votre clé API',
      'Please enter your API key',
    ];
    for (const phrase of forbiddenPhrases) {
      assert.equal(
        fullText.toLowerCase().includes(phrase.toLowerCase()),
        false,
        `Copilot DOM must not contain "${phrase}"`,
      );
    }

    const keyInputs = env.container.querySelectorAll('input, select').filter((el) => {
      const meta = `${el.id} ${el.name} ${el.placeholder} ${el.getAttribute('aria-label') ?? ''}`;
      return /api.?key|cle.?api|clé.?api|provider|fournisseur/i.test(meta);
    });
    assert.equal(keyInputs.length, 0, 'Copilot DOM must not contain any API-key or provider input/select');
    assert.equal(calls.saveChatConfig.length, 0, 'Copilot must never call saveChatConfig');
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

test('copilotView: calls ctx.api.getChatStatus() on mount and refresh and shows ready status when hasServerApiKey is true', async () => {
  const env = setupMockBrowserEnv('fr');
  const { setLocale } = await import(I18N_MODULE_PATH);
  let handle: any;
  try {
    setLocale('fr');
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx, calls } = createMockCtx({
      chatStatus: {
        hasServerApiKey: true,
        keySource: 'server_env',
        provider: 'gemini',
        defaultModel: 'gemini-3-flash-preview',
        mcpToolsCount: 6,
      },
    });

    handle = mountCopilotView(env.container, ctx);
    await flushAsync();

    assert.equal(calls.getChatStatus, 1, 'Mount must call ctx.api.getChatStatus()');
    const text = env.container.textContent;
    assert.match(text, /6|mcp/i, 'Ready status must display active MCP tools');
    assert.match(text, /prêt|ready|actif|active|\.env|gemini/i, 'Ready status must indicate server readiness');
    assert.doesNotMatch(text, /clé api requise|api key required/i);

    await handle.refresh();
    await flushAsync();
    assert.equal(calls.getChatStatus, 2, 'refresh() must call ctx.api.getChatStatus() again');
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

test('copilotView: sends messages via ctx.api.sendChatMessage({ message, history }) from quick pills and form and renders replies & MCP tool badges', async () => {
  const env = setupMockBrowserEnv('fr');
  const { setLocale, TRANSLATIONS } = await import(I18N_MODULE_PATH);
  let handle: any;
  try {
    setLocale('fr');
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx, calls } = createMockCtx({
      chatStatus: { hasServerApiKey: true, keySource: 'server_env', provider: 'gemini', mcpToolsCount: 6 },
      sendChatImpl: async (payload: any) => ({
        success: true,
        text: `Analyse effectuée pour "${payload.message}"`,
        toolCalls: ['get_stand_inventory', 'get_weather_context'],
        provider: 'gemini',
      }),
    });

    handle = mountCopilotView(env.container, ctx);
    await flushAsync();

    // 1) Quick pill click
    const quickPill = env.container
      .querySelectorAll('button')
      .find((btn) => btn.textContent.includes(TRANSLATIONS.fr.copilot.quickExpiryLabel));
    assert.ok(quickPill, 'Copilot must render quick expiry pill');
    quickPill.click();
    await flushAsync();

    assert.equal(calls.sendChatMessage.length, 1, 'Clicking quick pill must call sendChatMessage');
    assert.equal(typeof calls.sendChatMessage[0].message, 'string');
    assert.ok(calls.sendChatMessage[0].message.length > 0);
    assert.ok(Array.isArray(calls.sendChatMessage[0].history), 'sendChatMessage payload must include history array');
    assert.ok(env.container.textContent.includes('Analyse effectuée'), 'Assistant reply must render in DOM');
    assert.ok(env.container.textContent.includes('get_stand_inventory'), 'MCP tool call badge must render in DOM');

    // 2) Form submission
    const input = env.container.querySelector('form input, form textarea');
    const form = env.container.querySelector('form');
    assert.ok(input && form, 'Copilot must render a chat message form and input');
    setControlValue(input, 'Combien de gaufres restent en stock ?');
    form.submit();
    await flushAsync();

    assert.equal(calls.sendChatMessage.length, 2, 'Submitting chat form must call sendChatMessage');
    assert.equal(calls.sendChatMessage[1].message, 'Combien de gaufres restent en stock ?');
    assert.ok(Array.isArray(calls.sendChatMessage[1].history) && calls.sendChatMessage[1].history.length >= 2);
    assert.ok(env.container.textContent.includes('get_weather_context'), 'Second reply MCP tool badges must render');
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

test('copilotView: displays clear non-blocking .env GEMINI_API_KEY notice with NO key input form when hasServerApiKey is false', async () => {
  const env = setupMockBrowserEnv('fr');
  const { setLocale } = await import(I18N_MODULE_PATH);
  let handle: any;
  try {
    setLocale('fr');
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx({
      omitSaveChatConfig: true,
      chatStatus: { hasServerApiKey: false, keySource: 'none', provider: 'gemini', mcpToolsCount: 6 },
    });

    handle = mountCopilotView(env.container, ctx);
    await flushAsync();

    const text = env.container.textContent;
    assert.ok(text.includes('.env'), 'Missing server key notice must mention .env');
    assert.ok(text.includes('GEMINI_API_KEY'), 'Missing server key notice must mention GEMINI_API_KEY');
    assert.equal(env.container.querySelector('#chatConfigForm'), null, 'Must NOT render #chatConfigForm');
    assert.equal(env.container.querySelector('#copilotApiKeyInput'), null, 'Must NOT render #copilotApiKeyInput');
    assert.equal(text.includes('Configurer clé API'), false, 'Must NOT render Configure API key text');
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

test('copilotView: displays clear non-blocking .env GEMINI_API_KEY notice with NO key input form when sendChatMessage returns 401', async () => {
  const env = setupMockBrowserEnv('en');
  const { setLocale } = await import(I18N_MODULE_PATH);
  const { ApiError } = await import(API_MODULE_PATH);
  let handle: any;
  try {
    setLocale('en');
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx, calls } = createMockCtx({
      omitSaveChatConfig: true,
      chatStatus: { hasServerApiKey: true, keySource: 'server_env', provider: 'gemini', mcpToolsCount: 6 },
      sendChatImpl: async () => {
        throw new ApiError('Unauthorized: missing GEMINI_API_KEY', 401, { requiresApiKey: true });
      },
    });

    handle = mountCopilotView(env.container, ctx);
    await flushAsync();

    const input = env.container.querySelector('form input, form textarea');
    const form = env.container.querySelector('form');
    assert.ok(input && form);
    setControlValue(input, 'Hello copilot');
    form.submit();
    await flushAsync();

    assert.equal(calls.sendChatMessage.length, 1);
    const text = env.container.textContent;
    assert.ok(text.includes('.env'), '401 notice must mention .env');
    assert.ok(text.includes('GEMINI_API_KEY'), '401 notice must mention GEMINI_API_KEY');
    assert.equal(env.container.querySelector('#chatConfigForm'), null, '401 handler must NOT render #chatConfigForm');
    assert.equal(env.container.querySelector('#copilotApiKeyInput'), null, '401 handler must NOT render #copilotApiKeyInput');
    assert.equal(input.disabled, false, '401 notice must be non-blocking');
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

test('copilotView: translates header, quick pills, welcome bubble, placeholder, send/reset buttons, and status text on FR/EN locale switch', async () => {
  const env = setupMockBrowserEnv('fr');
  const { setLocale, TRANSLATIONS } = await import(I18N_MODULE_PATH);
  let handle: any;
  try {
    setLocale('fr');
    const { mountCopilotView } = await import(COPILOT_VIEW_PATH);
    const { ctx } = createMockCtx({
      chatStatus: { hasServerApiKey: true, keySource: 'server_env', provider: 'gemini', mcpToolsCount: 6 },
    });

    handle = mountCopilotView(env.container, ctx);
    await flushAsync();

    const frText = env.container.textContent;
    const inputFr = env.container.querySelector('form input, form textarea');
    assert.ok(inputFr, 'Chat input must exist');
    assert.ok(frText.includes(TRANSLATIONS.fr.copilot.title), 'FR header title must render');
    assert.ok(frText.includes(TRANSLATIONS.fr.copilot.quickExpiryLabel), 'FR quick pill must render');
    assert.ok(frText.includes(TRANSLATIONS.fr.copilot.clearBtn), 'FR reset button must render');
    assert.ok(frText.includes(TRANSLATIONS.fr.common.send), 'FR send button must render');
    assert.equal(inputFr.placeholder, TRANSLATIONS.fr.copilot.inputPlaceholder, 'FR placeholder must match');
    assert.ok(frText.includes('Copilote IA de'), 'FR welcome bubble must render');

    const statusBadgeFr = env.container.querySelector('[class*="status"], [id*="status" i], [id*="badge" i]')?.textContent ?? frText;

    // Switch to EN
    setLocale('en');
    await flushAsync();

    const enText = env.container.textContent;
    const inputEn = env.container.querySelector('form input, form textarea');
    assert.ok(inputEn, 'Chat input must remain after locale switch');
    assert.ok(enText.includes(TRANSLATIONS.en.copilot.title), 'EN header title must update on locale switch');
    assert.ok(enText.includes(TRANSLATIONS.en.copilot.quickExpiryLabel), 'EN quick pill must update');
    assert.ok(enText.includes(TRANSLATIONS.en.copilot.quickWeatherLabel), 'EN weather pill must update');
    assert.ok(enText.includes(TRANSLATIONS.en.copilot.clearBtn), 'EN reset button must update');
    assert.ok(enText.includes(TRANSLATIONS.en.common.send), 'EN send button must update');
    assert.equal(inputEn.placeholder, TRANSLATIONS.en.copilot.inputPlaceholder, 'EN placeholder must update');
    assert.ok(enText.includes('I am the AI Copilot for'), 'EN welcome bubble must update');
    const statusBadgeEn = env.container.querySelector('[class*="status"], [id*="status" i], [id*="badge" i]')?.textContent ?? enText;
    assert.notEqual(statusBadgeEn, statusBadgeFr, 'Status text must update on locale switch');

    // Switch back to FR
    setLocale('fr');
    await flushAsync();
    assert.ok(env.container.textContent.includes(TRANSLATIONS.fr.copilot.title), 'FR header must restore on switch back');
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

// ===========================================================================
// 3. public/js/views/settingsView.js
// ===========================================================================

test('settingsView: hydrates #setFirstNameInput from ctx.merchant.owner_name first, falling back to localStorage', async () => {
  const env = setupMockBrowserEnv('fr');
  const { setLocale } = await import(I18N_MODULE_PATH);
  let handle1: any;
  let handle2: any;
  try {
    setLocale('fr');
    const { mountSettingsView } = await import(SETTINGS_VIEW_PATH);

    // Case A: ctx.merchant.owner_name takes precedence over localStorage
    env.localStorage.setItem('shopiq_owner_name', 'StaleLocalStorageName');
    env.localStorage.setItem('localpilot_owner_name', 'StaleLocalStorageName');
    const { ctx: ctxA } = createMockCtx({ merchant: { owner_name: 'Camille' } });
    handle1 = mountSettingsView(env.container, ctxA);
    await flushAsync();

    const firstNameA = env.container.querySelector('#setFirstNameInput');
    assert.ok(firstNameA, 'Settings view must render #setFirstNameInput');
    assert.equal(firstNameA.value, 'Camille', 'Must hydrate #setFirstNameInput from ctx.merchant.owner_name first');
    handle1?.destroy?.();

    // Case B: fallback to localStorage when ctx.merchant.owner_name is empty
    env.localStorage.setItem('shopiq_owner_name', 'Lucas');
    env.localStorage.setItem('localpilot_owner_name', 'Lucas');
    const { ctx: ctxB } = createMockCtx({ merchant: { owner_name: '' } });
    handle2 = mountSettingsView(env.container, ctxB);
    await flushAsync();

    const firstNameB = env.container.querySelector('#setFirstNameInput');
    assert.ok(firstNameB, 'Settings view must render #setFirstNameInput');
    assert.equal(firstNameB.value, 'Lucas', 'Must fall back to localStorage when ctx.merchant.owner_name is empty');
  } finally {
    handle1?.destroy?.();
    handle2?.destroy?.();
    env.restore();
  }
});

test('settingsView: sends owner_name in PUT /api/merchant, updates ctx.merchant, and calls ctx.onMerchantUpdated', async () => {
  const env = setupMockBrowserEnv('fr');
  const { setLocale } = await import(I18N_MODULE_PATH);
  let handle: any;
  try {
    setLocale('fr');
    const { mountSettingsView } = await import(SETTINGS_VIEW_PATH);
    const { ctx, calls } = createMockCtx({ merchant: { owner_name: 'Camille' } });

    handle = mountSettingsView(env.container, ctx);
    await flushAsync();

    const firstNameInput = env.container.querySelector('#setFirstNameInput');
    assert.ok(firstNameInput, '#setFirstNameInput must exist');
    setControlValue(firstNameInput, 'Nadia');

    const form = firstNameInput.closest('form') ?? env.container.querySelector('form');
    assert.ok(form, 'Merchant identity form must exist');
    form.submit();
    await flushAsync();

    assert.equal(calls.updateMerchant.length, 1, 'Submitting merchant form must call ctx.api.updateMerchant');
    assert.equal(calls.updateMerchant[0].owner_name, 'Nadia', 'updateMerchant payload must include owner_name');
    assert.equal(ctx.merchant.owner_name, 'Nadia', 'ctx.merchant must be updated with response merchant');
    assert.equal(calls.onMerchantUpdated.length, 1, 'ctx.onMerchantUpdated must be called with res.merchant');
    assert.equal(calls.onMerchantUpdated[0].owner_name, 'Nadia');
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

test('settingsView: renders FR/EN language switcher inside display preferences and switches locale via setLocale', async () => {
  const env = setupMockBrowserEnv('fr');
  const { setLocale, getLocale } = await import(I18N_MODULE_PATH);
  let handle: any;
  try {
    setLocale('fr');
    const { mountSettingsView } = await import(SETTINGS_VIEW_PATH);
    const { ctx } = createMockCtx();

    handle = mountSettingsView(env.container, ctx);
    await flushAsync();

    const frBtn = env.container.querySelector('.lang-switch-btn[data-lang="fr"]');
    const enBtn = env.container.querySelector('.lang-switch-btn[data-lang="en"]');
    assert.ok(frBtn, 'Settings view must render .lang-switch-btn[data-lang="fr"]');
    assert.ok(enBtn, 'Settings view must render .lang-switch-btn[data-lang="en"]');

    enBtn.click();
    await flushAsync();
    assert.equal(getLocale(env.localStorage), 'en', 'Clicking EN language button must call setLocale("en")');
    assert.equal(env.document.documentElement.lang, 'en');

    const frBtnAfter = env.container.querySelector('.lang-switch-btn[data-lang="fr"]');
    assert.ok(frBtnAfter);
    frBtnAfter.click();
    await flushAsync();
    assert.equal(getLocale(env.localStorage), 'fr', 'Clicking FR language button must call setLocale("fr")');
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

test('settingsView: keeps theme/sidebar controls, 3 alert toggles, and AI quota/rate-limit controls intact', async () => {
  const env = setupMockBrowserEnv('fr');
  const { setLocale } = await import(I18N_MODULE_PATH);
  let handle: any;
  try {
    setLocale('fr');
    const { mountSettingsView } = await import(SETTINGS_VIEW_PATH);
    const { ctx, calls } = createMockCtx({ aiUsage: { used: 4, limit: 20, hardLimit: false } });

    handle = mountSettingsView(env.container, ctx);
    await flushAsync();

    // Theme control
    const darkBtn = env.container
      .querySelectorAll('button')
      .find((b) => /sombre|dark/i.test(b.textContent) || b.getAttribute('data-theme') === 'dark');
    assert.ok(darkBtn, 'Dark theme control must exist');
    darkBtn.click();
    await flushAsync();
    assert.ok(calls.setTheme.includes('dark'), 'Theme control must invoke ctx.setTheme');

    // Sidebar control
    const sidebarBtn = env.container
      .querySelectorAll('button')
      .find((b) => /compact|collapsed|marine|navy/i.test(b.textContent));
    assert.ok(sidebarBtn, 'Sidebar preference control must exist');
    sidebarBtn.click();
    await flushAsync();
    assert.ok(calls.setSidebar.length >= 1, 'Sidebar control must invoke ctx.setSidebar');

    // 3 alert toggles + AI hard-limit toggle -> at least 4 checkboxes total (3 alert toggles outside quota)
    const checkboxes = env.container.querySelectorAll('input[type="checkbox"]');
    assert.ok(checkboxes.length >= 4, 'Settings must keep all 3 alert toggles plus the AI hard-limit toggle');

    // AI rate-limit / quota controls
    const limitInput = env.container.querySelector('input[type="number"], input[type="range"]');
    assert.ok(limitInput, 'AI quota limit input must exist');
    setControlValue(limitInput, '50');
    await flushAsync();
    assert.ok(calls.setAiLimit.includes(50), 'Quota control must call ctx.setAiLimit(50)');

    const resetBtn = env.container
      .querySelectorAll('button')
      .find((b) => /réinitial|reset/i.test(b.textContent));
    assert.ok(resetBtn, 'AI usage reset button must exist');
    resetBtn.click();
    await flushAsync();
    assert.equal(calls.resetAiUsage, 1, 'Reset button must call ctx.resetAiUsage()');
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

test('settingsView: re-renders FR/EN labels via onLocaleChange while preserving merchant inputs and AI usage state', async () => {
  const env = setupMockBrowserEnv('fr');
  const { setLocale, TRANSLATIONS } = await import(I18N_MODULE_PATH);
  let handle: any;
  try {
    setLocale('fr');
    const { mountSettingsView } = await import(SETTINGS_VIEW_PATH);
    const { ctx } = createMockCtx({
      merchant: { owner_name: 'Camille', name: 'Chalet Gourmand' },
      aiUsage: { used: 7, limit: 50, hardLimit: true },
    });

    handle = mountSettingsView(env.container, ctx);
    await flushAsync();

    assert.ok(env.container.textContent.includes(TRANSLATIONS.fr.settings.title));
    assert.ok(env.container.textContent.includes(TRANSLATIONS.fr.settings.languageTitle));

    // Mutate merchant form input before switching locale
    const firstNameInput = env.container.querySelector('#setFirstNameInput');
    assert.ok(firstNameInput);
    setControlValue(firstNameInput, 'MayaUnsaved');

    setLocale('en');
    await flushAsync();

    const enText = env.container.textContent;
    assert.ok(enText.includes(TRANSLATIONS.en.settings.title), 'Page title must switch to EN');
    assert.ok(enText.includes(TRANSLATIONS.en.settings.identityTitle), 'Identity title must switch to EN');
    assert.ok(enText.includes(TRANSLATIONS.en.settings.quotaTitle), 'Quota title must switch to EN');
    assert.ok(enText.includes(TRANSLATIONS.en.settings.displayTitle), 'Display title must switch to EN');
    assert.ok(enText.includes(TRANSLATIONS.en.settings.languageTitle), 'Language label must switch to EN');
    assert.ok(enText.includes(TRANSLATIONS.en.settings.alertsTitle), 'Alerts title must switch to EN');
    assert.ok(enText.includes(TRANSLATIONS.en.settings.saveMerchantBtn), 'Save button must switch to EN');

    // Merchant form value & AI usage state preserved
    const firstNameAfter = env.container.querySelector('#setFirstNameInput');
    assert.ok(firstNameAfter);
    assert.equal(firstNameAfter.value, 'MayaUnsaved', 'Unsaved merchant input value must be preserved across locale switch');
    assert.ok(enText.includes('7') && enText.includes('50'), 'AI usage numbers (7 / 50) must remain preserved');
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

// ===========================================================================
// 4. public/js/views/socialView.js
// ===========================================================================

test('socialView: preserves POST /api/copilot/sos tone flow and sample photo generation', async () => {
  const env = setupMockBrowserEnv('fr');
  const { setLocale, TRANSLATIONS } = await import(I18N_MODULE_PATH);
  let handle: any;
  try {
    setLocale('fr');
    const { mountSocialView } = await import(SOCIAL_VIEW_PATH);
    const { ctx, calls } = createMockCtx();

    handle = mountSocialView(env.container, ctx);
    await flushAsync();

    const celticsBtn = env.container
      .querySelectorAll('button')
      .find((b) => b.dataset.tone === 'celtics' || b.textContent.includes(TRANSLATIONS.fr.social.toneCeltics));
    assert.ok(celticsBtn, 'Social view must render celtics tone button');
    celticsBtn.click();
    await flushAsync();

    assert.ok(
      calls.generateSocialPost.some((c) => c.tone === 'celtics'),
      'Clicking celtics tone button must call ctx.api.generateSocialPost("celtics", ...)',
    );
    assert.ok(env.container.textContent.includes('Celtics Match Day'), 'Generated caption must render in preview');

    const sampleBtn = env.container
      .querySelectorAll('button')
      .find((b) => b.textContent.includes(TRANSLATIONS.fr.social.samplePhotoBtn));
    assert.ok(sampleBtn, 'Sample photo button must exist');
    sampleBtn.click();
    await flushAsync();

    await waitFor(() => {
      const previewImg = env.container
        .querySelectorAll('img')
        .find((img) => Boolean(img.src) && !img.hidden && img.style.display !== 'none');
      return Boolean(previewImg);
    });

    const previewImg = env.container
      .querySelectorAll('img')
      .find((img) => Boolean(img.src) && !img.hidden && img.style.display !== 'none');
    assert.ok(previewImg, 'Sample photo flow must render a visible preview <img>');
    assert.match(
      env.container.textContent,
      /analys|ia|visuel|photo|hiver|gaufre/i,
      'Sample photo flow must display visual analysis feedback',
    );
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

test('socialView: translates dropzone, tone buttons, context metadata labels, and phone preview controls on FR/EN locale switch', async () => {
  const env = setupMockBrowserEnv('fr');
  const { setLocale, TRANSLATIONS } = await import(I18N_MODULE_PATH);
  let handle: any;
  try {
    setLocale('fr');
    const { mountSocialView } = await import(SOCIAL_VIEW_PATH);
    const { ctx } = createMockCtx();

    handle = mountSocialView(env.container, ctx);
    await flushAsync();

    const frText = env.container.textContent;
    assert.ok(frText.includes(TRANSLATIONS.fr.social.title), 'FR title must render');
    assert.ok(frText.includes(TRANSLATIONS.fr.social.dropzoneTitle), 'FR dropzone title must render');
    assert.ok(frText.includes(TRANSLATIONS.fr.social.samplePhotoBtn), 'FR sample photo button must render');
    assert.ok(frText.includes(TRANSLATIONS.fr.social.toneWarm), 'FR warm tone button must render');
    assert.ok(frText.includes(TRANSLATIONS.fr.social.toneCeltics), 'FR celtics tone button must render');
    assert.ok(frText.includes(TRANSLATIONS.fr.social.metaWeatherLabel), 'FR weather label must render');
    assert.ok(frText.includes(TRANSLATIONS.fr.social.metaEventLabel), 'FR event label must render');
    assert.ok(frText.includes(TRANSLATIONS.fr.social.metaProductLabel), 'FR product label must render');
    assert.ok(frText.includes(TRANSLATIONS.fr.social.copyCaptionBtn), 'FR copy caption button must render');
    assert.ok(frText.includes(TRANSLATIONS.fr.social.regenerateBtn), 'FR regenerate button must render');

    setLocale('en');
    await flushAsync();

    const enText = env.container.textContent;
    assert.ok(enText.includes(TRANSLATIONS.en.social.title), 'EN title must update');
    assert.ok(enText.includes(TRANSLATIONS.en.social.dropzoneTitle), 'EN dropzone title must update');
    assert.ok(enText.includes(TRANSLATIONS.en.social.samplePhotoBtn), 'EN sample photo button must update');
    assert.ok(enText.includes(TRANSLATIONS.en.social.toneWarm), 'EN warm tone button must update');
    assert.ok(enText.includes(TRANSLATIONS.en.social.toneCeltics), 'EN celtics tone button must update');
    assert.ok(enText.includes(TRANSLATIONS.en.social.metaWeatherLabel), 'EN weather label must update');
    assert.ok(enText.includes(TRANSLATIONS.en.social.metaEventLabel), 'EN event label must update');
    assert.ok(enText.includes(TRANSLATIONS.en.social.metaProductLabel), 'EN product label must update');
    assert.ok(enText.includes(TRANSLATIONS.en.social.copyCaptionBtn), 'EN copy caption button must update');
    assert.ok(enText.includes(TRANSLATIONS.en.social.regenerateBtn), 'EN regenerate button must update');

    setLocale('fr');
    await flushAsync();
    assert.ok(env.container.textContent.includes(TRANSLATIONS.fr.social.copyCaptionBtn), 'FR copy button must restore');
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});

test('socialView: translates copy notice, unsupported-file notice, and generation error notice in active EN locale', async () => {
  const env = setupMockBrowserEnv('en');
  const { setLocale, TRANSLATIONS } = await import(I18N_MODULE_PATH);
  let handle: any;
  try {
    setLocale('en');
    const { mountSocialView } = await import(SOCIAL_VIEW_PATH);
    let shouldFail = false;
    const { ctx, calls } = createMockCtx({
      socialPostImpl: async (tone: string) => {
        if (shouldFail) {
          throw new Error('Backend error');
        }
        return {
          success: true,
          sos: {
            account: '@chaletgourmand',
            location: 'Boston Common',
            tone,
            optimal_time: '16:15',
            caption: 'Fresh waffles ready!',
            hashtags: ['#Boston'],
          },
        };
      },
    });

    handle = mountSocialView(env.container, ctx);
    await flushAsync();

    // 1) Copy notice in EN
    const copyBtn = env.container
      .querySelectorAll('button')
      .find((b) => b.textContent.includes(TRANSLATIONS.en.social.copyCaptionBtn));
    assert.ok(copyBtn, 'EN copy caption button must exist');
    copyBtn.click();
    await flushAsync();

    const copyTextOrToast = `${env.container.textContent} ${JSON.stringify(calls.toasts)}`;
    assert.ok(
      copyTextOrToast.includes(TRANSLATIONS.en.social.toastCopiedTitle) ||
        copyTextOrToast.includes(TRANSLATIONS.en.common.copied) ||
        copyTextOrToast.includes(TRANSLATIONS.en.common.copiedToClipboard),
      'Copy action in EN must emit English copy feedback',
    );

    // 2) Unsupported file notice in EN
    const fileInput = env.container.querySelector('input[type="file"]');
    assert.ok(fileInput, 'Photo file input must exist');
    fileInput.files = [{ name: 'notes.txt', type: 'text/plain', size: 120 }];
    fileInput.dispatchEvent(new MockEvent('change', { bubbles: true }));
    await flushAsync();

    const unsupportedTextOrToast = `${env.container.textContent} ${JSON.stringify(calls.toasts)}`;
    assert.ok(
      unsupportedTextOrToast.includes(TRANSLATIONS.en.social.toastUnsupportedTitle) ||
        unsupportedTextOrToast.includes(TRANSLATIONS.en.social.toastUnsupportedDesc),
      'Unsupported file upload in EN must emit English unsupported-format notice',
    );

    // 3) Generation error notice in EN
    shouldFail = true;
    const regenBtn = env.container
      .querySelectorAll('button')
      .find((b) => b.textContent.includes(TRANSLATIONS.en.social.regenerateBtn));
    assert.ok(regenBtn, 'EN regenerate button must exist');
    regenBtn.click();
    await flushAsync();

    const errorTextOrToast = `${env.container.textContent} ${JSON.stringify(calls.toasts)}`;
    assert.ok(
      errorTextOrToast.includes(TRANSLATIONS.en.social.errorGenerate),
      'Failed generation in EN must show English errorGenerate notice',
    );
  } finally {
    handle?.destroy?.();
    env.restore();
  }
});
