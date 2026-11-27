import test from 'node:test';
import assert from 'node:assert/strict';
import { setLocale, t } from '../public/js/i18n.js';

const SALES_VIEW_PATH = '../public/js/views/salesView.js';

// ---------------------------------------------------------------------------
// Minimal MockDOM & Browser Environment (Node built-ins only, zero npm deps)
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
  _checked = false;
  _selected = false;
  files: any[] = [];
  style: Record<string, string> = {};
  classList: MockClassList;
  lang = '';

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

  get href(): string {
    return this._attrs.get('href') ?? '';
  }

  set href(val: string) {
    if (val === '' || val === null || val === undefined) {
      this._attrs.delete('href');
    } else {
      this._attrs.set('href', String(val));
    }
  }

  get download(): string {
    return this._attrs.get('download') ?? '';
  }

  set download(val: string) {
    if (val === null || val === undefined) {
      this._attrs.delete('download');
    } else {
      this._attrs.set('download', String(val));
    }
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
    } else {
      this._attrs.set('value', str);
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
    if (this.tagName === 'TEXTAREA') {
      this._value = str;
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

  submit(): void {
    const evt = new MockEvent('submit', { bubbles: true, cancelable: true });
    this.dispatchEvent(evt);
  }

  reset(): void {
    for (const field of this.querySelectorAll('input, select, textarea')) {
      if (field.type === 'checkbox' || field.type === 'radio') {
        field._checked = false;
        field._attrs.delete('checked');
      } else {
        field._value = undefined;
      }
    }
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

  getElementById(id: string): MockElement | null {
    return this.querySelector(`[id="${id}"]`);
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
}

interface CapturedBlobRecord {
  url: string;
  blob: Blob;
}

interface CapturedAnchorDownload {
  href: string;
  download: string;
  hasDownloadAttr: boolean;
}

function setupMockEnv(locale: 'fr' | 'en') {
  const prevDocument = (globalThis as any).document;
  const prevWindow = (globalThis as any).window;
  const prevLocalStorage = (globalThis as any).localStorage;
  const prevCreateObjectURL = (globalThis.URL as any).createObjectURL;
  const prevRevokeObjectURL = (globalThis.URL as any).revokeObjectURL;

  const localStorage = new MockStorage();
  const body = new MockElement('body');
  const htmlEl = new MockElement('html');
  htmlEl.appendChild(body);
  const container = new MockElement('div');
  container.id = 'view-root';
  body.appendChild(container);

  const createdBlobs: CapturedBlobRecord[] = [];
  const revokedUrls: string[] = [];
  const downloadedAnchors: CapturedAnchorDownload[] = [];
  let blobCounter = 0;

  const mockDocument: any = {
    documentElement: htmlEl,
    body,
    createElement: (tag: string) => {
      const el = new MockElement(tag);
      if (tag.toLowerCase() === 'a') {
        el.addEventListener('click', () => {
          downloadedAnchors.push({
            href: el.href,
            download: el.download,
            hasDownloadAttr: el.hasAttribute('download'),
          });
        });
      }
      return el;
    },
    createTextNode: (text: string) => new MockTextNode(text),
    getElementById: (id: string) => body.querySelector(`#${id}`),
    querySelector: (sel: string) => body.querySelector(sel),
    querySelectorAll: (sel: string) => body.querySelectorAll(sel),
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  };

  (globalThis as any).document = mockDocument;
  (globalThis as any).localStorage = localStorage;
  (globalThis.URL as any).createObjectURL = (blob: Blob) => {
    const url = `blob:mock-csv-${++blobCounter}`;
    createdBlobs.push({ url, blob });
    return url;
  };
  (globalThis.URL as any).revokeObjectURL = (url: string) => {
    revokedUrls.push(String(url));
  };
  (globalThis as any).window = {
    document: mockDocument,
    localStorage,
    Blob: globalThis.Blob,
    URL: globalThis.URL,
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  setLocale(locale, { storage: localStorage, document: mockDocument });

  return {
    container,
    localStorage,
    createdBlobs,
    revokedUrls,
    downloadedAnchors,
    restore() {
      (globalThis as any).document = prevDocument;
      (globalThis as any).window = prevWindow;
      (globalThis as any).localStorage = prevLocalStorage;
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
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function getCsvTextarea(container: MockElement): MockElement | null {
  return (
    container.querySelector('#csvInput') ??
    container.querySelector('textarea[name*="csv" i], textarea[id*="csv" i]') ??
    container.querySelectorAll('textarea').find((el) => !el.closest('form')?.querySelector('[name="total_revenue"]')) ??
    null
  );
}

interface SalesCtxOptions {
  products?: Array<Record<string, unknown>>;
  initialSales?: Array<Record<string, unknown>>;
  getSalesCsvTemplate?: (lang?: string, date?: string) => Promise<string>;
  includeGetSalesCsvTemplate?: boolean;
  importSalesBatchImpl?: (records: Array<Record<string, unknown>>) => Promise<Record<string, unknown>>;
}

function createSalesCtx(options: SalesCtxOptions = {}) {
  const products = options.products ?? [
    { id: 1, name: 'Spiced Hot Chocolate', category: 'Hot Drinks', price: 6.5, cost: 1.8, stock: 40, threshold: 15, perishable: 1 },
    { id: 2, name: 'Liege Waffle', category: 'Sweet Snacks', price: 5.0, cost: 1.2, stock: 18, threshold: 10, perishable: 1 },
  ];
  let sales = [...(options.initialSales ?? [])];

  const calls = {
    getSales: 0,
    refreshData: 0,
    getSalesCsvTemplate: [] as Array<{ lang?: string; date?: string }>,
    importSalesBatch: [] as Array<Array<Record<string, unknown>>>,
    createDailySale: [] as Array<Record<string, unknown>>,
    toasts: [] as Array<{ message: string; title?: string; type?: string }>,
  };

  const api: Record<string, any> = {
    async getProducts() {
      return products;
    },
    async getSales() {
      calls.getSales += 1;
      return sales;
    },
    async createDailySale(payload: Record<string, unknown>) {
      calls.createDailySale.push(payload);
      const created = { id: sales.length + 10, ...payload };
      sales = [...sales, created];
      return created;
    },
    async importSalesBatch(records: Array<Record<string, unknown>>) {
      calls.importSalesBatch.push(records);
      if (options.importSalesBatchImpl) {
        return options.importSalesBatchImpl(records);
      }
      return { imported: records.length, count: records.length };
    },
  };

  if (options.includeGetSalesCsvTemplate !== false) {
    api.getSalesCsvTemplate = async (lang?: string, date?: string) => {
      calls.getSalesCsvTemplate.push({ lang, date });
      if (options.getSalesCsvTemplate) {
        return options.getSalesCsvTemplate(lang, date);
      }
      const header = lang === 'en' ? 'date,product,quantity,total' : 'date,produit,quantite,total';
      const rows = products.map((p) => `2026-11-27,${p.name},0,0.00`);
      return `${header}\n${rows.join('\n')}\n`;
    };
  }

  const ctx: any = {
    api,
    getState() {
      return { products, sales };
    },
    async refreshData() {
      calls.refreshData += 1;
    },
    showToast(messageOrOpts: any, type?: string) {
      if (messageOrOpts && typeof messageOrOpts === 'object') {
        calls.toasts.push({
          title: String(messageOrOpts.title ?? ''),
          message: String(messageOrOpts.message ?? messageOrOpts.description ?? ''),
          type: messageOrOpts.type,
        });
      } else {
        calls.toasts.push({ message: String(messageOrOpts ?? ''), type });
      }
    },
  };

  return {
    ctx,
    calls,
    setSales(nextSales: Array<Record<string, unknown>>) {
      sales = [...nextSales];
    },
  };
}

// ---------------------------------------------------------------------------
// 1. #downloadCsvTemplateBtn rendering inside CSV import card (FR & EN)
// ---------------------------------------------------------------------------

for (const locale of ['fr', 'en'] as const) {
  test(`salesView (${locale.toUpperCase()}): renders #downloadCsvTemplateBtn inside CSV import card with expected attributes`, async () => {
    const env = setupMockEnv(locale);
    try {
      const { mountSalesView } = await import(SALES_VIEW_PATH);
      const { ctx } = createSalesCtx();
      mountSalesView(env.container, ctx);
      await flushAsync();

      const btn = env.container.querySelector('#downloadCsvTemplateBtn');
      assert.equal(Boolean(btn), true, '#downloadCsvTemplateBtn must be rendered');
      assert.equal(
        btn!.getAttribute('data-action'),
        'download-csv-template',
        '#downloadCsvTemplateBtn must have data-action="download-csv-template"'
      );
      assert.equal(
        btn!.getAttribute('data-i18n'),
        'sales.csvDownloadTemplateBtn',
        '#downloadCsvTemplateBtn must have data-i18n="sales.csvDownloadTemplateBtn"'
      );
      assert.equal(
        btn!.textContent.trim(),
        t('sales.csvDownloadTemplateBtn', undefined, locale),
        `#downloadCsvTemplateBtn label must match ${locale} translation`
      );

      // Verify it sits inside the CSV import card alongside #importCsvBtn and #loadSampleCsvBtn
      const importBtn = env.container.querySelector('#importCsvBtn');
      const sampleBtn = env.container.querySelector('#loadSampleCsvBtn');
      assert.equal(Boolean(importBtn), true, '#importCsvBtn must be rendered');
      assert.equal(Boolean(sampleBtn), true, '#loadSampleCsvBtn must be rendered');

      const csvCard = btn!.closest('.card, section, article, .panel') ?? btn!.parentElement?.parentElement;
      assert.equal(Boolean(csvCard), true, '#downloadCsvTemplateBtn must reside inside a card container');
      assert.equal(
        Boolean(csvCard!.querySelector('#importCsvBtn')) && Boolean(csvCard!.querySelector('#loadSampleCsvBtn')),
        true,
        '#downloadCsvTemplateBtn must be inside the same CSV import card as #importCsvBtn and #loadSampleCsvBtn'
      );
    } finally {
      env.restore();
    }
  });
}

// ---------------------------------------------------------------------------
// 2. Clicking #downloadCsvTemplateBtn: API path, Blob, anchor, revoke, toast
// ---------------------------------------------------------------------------

test('salesView (FR): clicking #downloadCsvTemplateBtn calls ctx.api.getSalesCsvTemplate("fr"), downloads ventes-template-YYYY-MM-DD.csv, revokes URL, and shows toast', async () => {
  const env = setupMockEnv('fr');
  try {
    const { mountSalesView } = await import(SALES_VIEW_PATH);
    const serverCsv = 'date,produit,quantite,total\n2026-11-27,Chocolat Chaud,0,0.00\n2026-11-27,Gaufre Maison,0,0.00\n';
    const { ctx, calls } = createSalesCtx({
      products: [
        { id: 1, name: 'Chocolat Chaud', price: 6.5, stock: 20 },
        { id: 2, name: 'Gaufre Maison', price: 5.0, stock: 12 },
      ],
      getSalesCsvTemplate: async () => serverCsv,
    });
    mountSalesView(env.container, ctx);
    await flushAsync();

    const btn = env.container.querySelector('#downloadCsvTemplateBtn');
    assert.equal(Boolean(btn), true);
    btn!.click();
    await flushAsync();

    assert.equal(calls.getSalesCsvTemplate.length, 1, 'getSalesCsvTemplate must be called once');
    assert.equal(calls.getSalesCsvTemplate[0].lang, 'fr', 'getSalesCsvTemplate must receive locale "fr"');

    assert.equal(env.createdBlobs.length, 1, 'One Blob object URL must be created');
    const { url, blob } = env.createdBlobs[0];
    assert.equal(String(blob.type).toLowerCase().includes('text/csv'), true, 'Blob MIME type must be text/csv');
    assert.equal(await blob.text(), serverCsv, 'Blob content must match CSV returned by getSalesCsvTemplate');

    assert.equal(env.downloadedAnchors.length, 1, 'One <a download> click must be triggered');
    assert.equal(env.downloadedAnchors[0].href, url, 'Anchor href must match created object URL');
    assert.equal(
      /^ventes-template-\d{4}-\d{2}-\d{2}\.csv$/.test(env.downloadedAnchors[0].download),
      true,
      `FR download filename must match ventes-template-YYYY-MM-DD.csv (got "${env.downloadedAnchors[0].download}")`
    );

    assert.equal(env.revokedUrls.includes(url), true, 'URL.revokeObjectURL must be called with created URL');

    const expectedToast = t('sales.toastTemplateDownloaded', { count: 2 }, 'fr');
    assert.equal(
      calls.toasts.some((item) => item.message.includes(expectedToast)),
      true,
      `Success toast must include "${expectedToast}"`
    );
  } finally {
    env.restore();
  }
});

test('salesView (EN): clicking #downloadCsvTemplateBtn calls ctx.api.getSalesCsvTemplate("en"), downloads sales-template-YYYY-MM-DD.csv, revokes URL, and shows toast', async () => {
  const env = setupMockEnv('en');
  try {
    const { mountSalesView } = await import(SALES_VIEW_PATH);
    const serverCsv = 'date,product,quantity,total\n2026-11-27,Spiced Hot Chocolate,0,0.00\n2026-11-27,Liege Waffle,0,0.00\n';
    const { ctx, calls } = createSalesCtx({
      getSalesCsvTemplate: async () => serverCsv,
    });
    mountSalesView(env.container, ctx);
    await flushAsync();

    const btn = env.container.querySelector('#downloadCsvTemplateBtn');
    assert.equal(Boolean(btn), true);
    btn!.click();
    await flushAsync();

    assert.equal(calls.getSalesCsvTemplate.length, 1, 'getSalesCsvTemplate must be called once');
    assert.equal(calls.getSalesCsvTemplate[0].lang, 'en', 'getSalesCsvTemplate must receive locale "en"');

    assert.equal(env.createdBlobs.length, 1, 'One Blob object URL must be created');
    const { url, blob } = env.createdBlobs[0];
    assert.equal(String(blob.type).toLowerCase().includes('text/csv'), true, 'Blob MIME type must be text/csv');
    assert.equal(await blob.text(), serverCsv, 'Blob content must match CSV returned by getSalesCsvTemplate');

    assert.equal(env.downloadedAnchors.length, 1, 'One <a download> click must be triggered');
    assert.equal(env.downloadedAnchors[0].href, url, 'Anchor href must match created object URL');
    assert.equal(
      /^sales-template-\d{4}-\d{2}-\d{2}\.csv$/.test(env.downloadedAnchors[0].download),
      true,
      `EN download filename must match sales-template-YYYY-MM-DD.csv (got "${env.downloadedAnchors[0].download}")`
    );

    assert.equal(env.revokedUrls.includes(url), true, 'URL.revokeObjectURL must be called with created URL');

    const expectedToast = t('sales.toastTemplateDownloaded', { count: 2 }, 'en');
    assert.equal(
      calls.toasts.some((item) => item.message.includes(expectedToast)),
      true,
      `Success toast must include "${expectedToast}"`
    );
  } finally {
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 3. Local fallback when ctx.api.getSalesCsvTemplate is absent
// ---------------------------------------------------------------------------

test('salesView (FR): falls back locally using ctx.getState().products with French headers and 0,0.00 rows', async () => {
  const env = setupMockEnv('fr');
  try {
    const { mountSalesView, parseCsvSalesText } = await import(SALES_VIEW_PATH);
    const { ctx, calls } = createSalesCtx({
      includeGetSalesCsvTemplate: false,
      products: [
        { id: 1, name: 'Chocolat Chaud', price: 6.5, stock: 20 },
        { id: 2, name: 'Gaufre de Liège', price: 5.0, stock: 12 },
      ],
    });
    mountSalesView(env.container, ctx);
    await flushAsync();

    const btn = env.container.querySelector('#downloadCsvTemplateBtn');
    assert.equal(Boolean(btn), true);
    btn!.click();
    await flushAsync();

    assert.equal(env.createdBlobs.length, 1, 'Fallback must create a text/csv Blob');
    const { url, blob } = env.createdBlobs[0];
    assert.equal(String(blob.type).toLowerCase().includes('text/csv'), true);

    const csvText = await blob.text();
    const lines = csvText.trim().split(/\r?\n/).filter(Boolean);
    assert.equal(lines.length, 3, 'Fallback CSV must contain header + 2 product rows');
    assert.equal(lines[0], 'date,produit,quantite,total', 'FR fallback CSV header must be date,produit,quantite,total');
    assert.equal(/^\d{4}-\d{2}-\d{2},.*Chocolat Chaud.*,0,0\.00$/.test(lines[1]), true);
    assert.equal(/^\d{4}-\d{2}-\d{2},.*Gaufre de Liège.*,0,0\.00$/.test(lines[2]), true);

    const parsed = parseCsvSalesText(csvText);
    assert.equal(parsed.length, 2, 'Fallback CSV must be valid and parseable by parseCsvSalesText');
    assert.equal(parsed[0].quantity, 0);
    assert.equal(parsed[0].revenue, 0);

    assert.equal(env.downloadedAnchors.length, 1);
    assert.equal(/^ventes-template-\d{4}-\d{2}-\d{2}\.csv$/.test(env.downloadedAnchors[0].download), true);
    assert.equal(env.revokedUrls.includes(url), true);

    const expectedToast = t('sales.toastTemplateDownloaded', { count: 2 }, 'fr');
    assert.equal(calls.toasts.some((item) => item.message.includes(expectedToast)), true);
  } finally {
    env.restore();
  }
});

test('salesView (EN): falls back locally using ctx.getState().products with English headers and 0,0.00 rows', async () => {
  const env = setupMockEnv('en');
  try {
    const { mountSalesView, parseCsvSalesText } = await import(SALES_VIEW_PATH);
    const { ctx, calls } = createSalesCtx({
      includeGetSalesCsvTemplate: false,
      products: [
        { id: 1, name: 'Spiced Hot Chocolate', price: 6.5, stock: 40 },
        { id: 2, name: 'Liege Waffle', price: 5.0, stock: 18 },
      ],
    });
    mountSalesView(env.container, ctx);
    await flushAsync();

    const btn = env.container.querySelector('#downloadCsvTemplateBtn');
    assert.equal(Boolean(btn), true);
    btn!.click();
    await flushAsync();

    assert.equal(env.createdBlobs.length, 1, 'Fallback must create a text/csv Blob');
    const { url, blob } = env.createdBlobs[0];
    assert.equal(String(blob.type).toLowerCase().includes('text/csv'), true);

    const csvText = await blob.text();
    const lines = csvText.trim().split(/\r?\n/).filter(Boolean);
    assert.equal(lines.length, 3, 'Fallback CSV must contain header + 2 product rows');
    assert.equal(lines[0], 'date,product,quantity,total', 'EN fallback CSV header must be date,product,quantity,total');
    assert.equal(/^\d{4}-\d{2}-\d{2},.*Spiced Hot Chocolate.*,0,0\.00$/.test(lines[1]), true);
    assert.equal(/^\d{4}-\d{2}-\d{2},.*Liege Waffle.*,0,0\.00$/.test(lines[2]), true);

    const parsed = parseCsvSalesText(csvText);
    assert.equal(parsed.length, 2, 'Fallback CSV must be valid and parseable by parseCsvSalesText');
    assert.equal(parsed[1].quantity, 0);
    assert.equal(parsed[1].revenue, 0);

    assert.equal(env.downloadedAnchors.length, 1);
    assert.equal(/^sales-template-\d{4}-\d{2}-\d{2}\.csv$/.test(env.downloadedAnchors[0].download), true);
    assert.equal(env.revokedUrls.includes(url), true);

    const expectedToast = t('sales.toastTemplateDownloaded', { count: 2 }, 'en');
    assert.equal(calls.toasts.some((item) => item.message.includes(expectedToast)), true);
  } finally {
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 4. Error toast when getSalesCsvTemplate rejects
// ---------------------------------------------------------------------------

for (const locale of ['fr', 'en'] as const) {
  test(`salesView (${locale.toUpperCase()}): displays sales.toastTemplateError when getSalesCsvTemplate rejects`, async () => {
    const env = setupMockEnv(locale);
    try {
      const { mountSalesView } = await import(SALES_VIEW_PATH);
      const { ctx, calls } = createSalesCtx({
        getSalesCsvTemplate: async () => {
          throw new Error('Template download failed');
        },
      });
      mountSalesView(env.container, ctx);
      await flushAsync();

      const btn = env.container.querySelector('#downloadCsvTemplateBtn');
      assert.equal(Boolean(btn), true);
      btn!.click();
      await flushAsync();

      assert.equal(env.createdBlobs.length, 0, 'No Blob must be created when template download fails');
      assert.equal(env.downloadedAnchors.length, 0, 'No download must be triggered when template download fails');

      const expectedErrToast = t('sales.toastTemplateError', undefined, locale);
      assert.equal(
        calls.toasts.some((item) => item.message.includes(expectedErrToast) && item.type !== 'success'),
        true,
        `Error toast must include "${expectedErrToast}"`
      );
    } finally {
      env.restore();
    }
  });
}

// ---------------------------------------------------------------------------
// 5. importCsvText() / CSV import toast feedback & refresh
// ---------------------------------------------------------------------------

for (const locale of ['fr', 'en'] as const) {
  test(`salesView (${locale.toUpperCase()}): CSV import with applied_count & no ignored products shows toastImportedWithStock and refreshes`, async () => {
    const env = setupMockEnv(locale);
    try {
      const { mountSalesView } = await import(SALES_VIEW_PATH);
      const { ctx, calls } = createSalesCtx({
        importSalesBatchImpl: async () => ({
          success: true,
          count: 2,
          applied_count: 2,
          stock_updates: [
            { product_id: 1, product_name: 'Spiced Hot Chocolate', delta: -5 },
            { product_id: 2, product_name: 'Liege Waffle', delta: -3 },
          ],
          ignored_products: [],
        }),
      });
      mountSalesView(env.container, ctx);
      await flushAsync();

      const initialGetSalesCalls = calls.getSales;
      const csvTextarea = getCsvTextarea(env.container);
      assert.equal(Boolean(csvTextarea), true, 'CSV textarea must exist');
      const header = locale === 'en' ? 'date,product,quantity,total' : 'date,produit,quantite,total';
      csvTextarea!.value = `${header}\n2026-11-26,Spiced Hot Chocolate,5,32.50\n2026-11-26,Liege Waffle,3,15.00`;

      const importBtn = env.container.querySelector('#importCsvBtn');
      assert.equal(Boolean(importBtn), true, '#importCsvBtn must exist');
      importBtn!.click();
      await flushAsync();

      assert.equal(calls.importSalesBatch.length, 1, 'importSalesBatch must be called once');
      assert.equal(calls.importSalesBatch[0].length, 2, 'importSalesBatch must receive 2 records');

      const expectedToast = t('sales.toastImportedWithStock', { count: 2, applied: 2 }, locale);
      assert.equal(
        calls.toasts.some((item) => item.message.includes(expectedToast)),
        true,
        `Toast must display "${expectedToast}"`
      );
      assert.equal(calls.getSales > initialGetSalesCalls, true, 'refresh() must reload sales via ctx.api.getSales()');
      assert.equal(calls.refreshData >= 1, true, 'ctx.refreshData() must be called after CSV import');
    } finally {
      env.restore();
    }
  });

  test(`salesView (${locale.toUpperCase()}): CSV import with ignored_products shows toastImportedWithIgnored`, async () => {
    const env = setupMockEnv(locale);
    try {
      const { mountSalesView } = await import(SALES_VIEW_PATH);
      const { ctx, calls } = createSalesCtx({
        importSalesBatchImpl: async () => ({
          success: true,
          count: 3,
          applied_count: 1,
          stock_updates: [{ product_id: 1, product_name: 'Spiced Hot Chocolate', delta: -4 }],
          ignored_products: ['Unknown A', 'Unknown B'],
        }),
      });
      mountSalesView(env.container, ctx);
      await flushAsync();

      const initialGetSalesCalls = calls.getSales;
      const csvTextarea = getCsvTextarea(env.container);
      assert.equal(Boolean(csvTextarea), true, 'CSV textarea must exist');
      const header = locale === 'en' ? 'date,product,quantity,total' : 'date,produit,quantite,total';
      csvTextarea!.value = [
        header,
        '2026-11-26,Spiced Hot Chocolate,4,26.00',
        '2026-11-26,Unknown A,2,10.00',
        '2026-11-26,Unknown B,1,5.00',
      ].join('\n');

      const importBtn = env.container.querySelector('#importCsvBtn');
      assert.equal(Boolean(importBtn), true);
      importBtn!.click();
      await flushAsync();

      const expectedToast = t('sales.toastImportedWithIgnored', { count: 3, applied: 1, ignored: 2 }, locale);
      assert.equal(
        calls.toasts.some((item) => item.message.includes(expectedToast)),
        true,
        `Toast must display "${expectedToast}"`
      );
      assert.equal(calls.getSales > initialGetSalesCalls, true, 'refresh() must reload sales via ctx.api.getSales()');
      assert.equal(calls.refreshData >= 1, true, 'ctx.refreshData() must be called after CSV import');
    } finally {
      env.restore();
    }
  });

  test(`salesView (${locale.toUpperCase()}): backward compatibility when importSalesBatch returns only { count: 2 } without applied_count`, async () => {
    const env = setupMockEnv(locale);
    try {
      const { mountSalesView } = await import(SALES_VIEW_PATH);
      const { ctx, calls } = createSalesCtx({
        importSalesBatchImpl: async () => ({ count: 2 }),
      });
      mountSalesView(env.container, ctx);
      await flushAsync();

      const csvTextarea = getCsvTextarea(env.container);
      assert.equal(Boolean(csvTextarea), true);
      const header = locale === 'en' ? 'date,product,quantity,total' : 'date,produit,quantite,total';
      csvTextarea!.value = `${header}\n2026-11-26,Spiced Hot Chocolate,5,32.50\n2026-11-26,Liege Waffle,3,15.00`;

      const importBtn = env.container.querySelector('#importCsvBtn');
      assert.equal(Boolean(importBtn), true);
      importBtn!.click();
      await flushAsync();

      const expectedToast = t('sales.toastImported', { count: 2, source: 'CSV' }, locale);
      assert.equal(
        calls.toasts.some((item) => item.message.includes(expectedToast)),
        true,
        `Backward-compatible toast must display "${expectedToast}"`
      );
    } finally {
      env.restore();
    }
  });
}

// ---------------------------------------------------------------------------
// 6. Existing parseCsvSalesText, #loadSampleCsvBtn, and #importCsvBtn behavior
// ---------------------------------------------------------------------------

test('parseCsvSalesText: parses FR and EN headers and rejects empty or invalid headers', async () => {
  const env = setupMockEnv('fr');
  try {
    const { parseCsvSalesText } = await import(SALES_VIEW_PATH);

    const frRecords = parseCsvSalesText(
      'date,produit,quantite,total\n2026-11-18,Chocolat Chaud Épicé,24,156.00\n2026-11-18,Gaufre de Liège,18,90.00'
    );
    assert.equal(frRecords.length, 2);
    assert.deepEqual(
      {
        date: frRecords[0].date,
        product_name: frRecords[0].product_name,
        quantity: frRecords[0].quantity,
        revenue: frRecords[0].revenue,
      },
      {
        date: '2026-11-18',
        product_name: 'Chocolat Chaud Épicé',
        quantity: 24,
        revenue: 156,
      }
    );

    const enRecords = parseCsvSalesText(
      'date,product,quantity,total\n2026-11-19,Spiced Hot Cider,12,54.00'
    );
    assert.equal(enRecords.length, 1);
    assert.deepEqual(
      {
        date: enRecords[0].date,
        product_name: enRecords[0].product_name,
        quantity: enRecords[0].quantity,
        revenue: enRecords[0].revenue,
      },
      {
        date: '2026-11-19',
        product_name: 'Spiced Hot Cider',
        quantity: 12,
        revenue: 54,
      }
    );

    assert.throws(() => parseCsvSalesText('   '));
    assert.throws(() => parseCsvSalesText('foo,bar,baz\n1,2,3'));
  } finally {
    env.restore();
  }
});

test('salesView (EN): preserves #loadSampleCsvBtn and #importCsvBtn end-to-end behavior', async () => {
  const env = setupMockEnv('en');
  try {
    const { mountSalesView } = await import(SALES_VIEW_PATH);
    const { ctx, calls, setSales } = createSalesCtx({
      importSalesBatchImpl: async (records) => {
        setSales(
          records.map((r, idx) => ({
            id: idx + 100,
            date: r.date,
            product_name: r.product_name,
            quantity: r.quantity,
            revenue: r.revenue,
          }))
        );
        return { success: true, count: records.length, applied_count: records.length, ignored_products: [] };
      },
    });
    mountSalesView(env.container, ctx);
    await flushAsync();

    // 1. #loadSampleCsvBtn
    const sampleBtn = env.container.querySelector('#loadSampleCsvBtn');
    assert.equal(Boolean(sampleBtn), true, '#loadSampleCsvBtn must exist');
    sampleBtn!.click();
    await flushAsync();

    assert.equal(calls.importSalesBatch.length >= 1, true, '#loadSampleCsvBtn must trigger sample CSV import');
    assert.equal(calls.importSalesBatch[0].length > 0, true, 'Sample CSV import must pass parsed records');
    assert.equal(calls.refreshData >= 1, true, 'Sample CSV import must call ctx.refreshData()');

    // 2. #importCsvBtn
    const csvTextarea = getCsvTextarea(env.container);
    assert.equal(Boolean(csvTextarea), true, 'CSV textarea must exist');
    csvTextarea!.value = 'date,product,quantity,total\n2026-11-25,Liege Waffle,9,45.00';

    const importBtn = env.container.querySelector('#importCsvBtn');
    assert.equal(Boolean(importBtn), true, '#importCsvBtn must exist');
    importBtn!.click();
    await flushAsync();

    assert.equal(calls.importSalesBatch.length >= 2, true, '#importCsvBtn must call importSalesBatch');
    const lastBatch = calls.importSalesBatch[calls.importSalesBatch.length - 1];
    assert.equal(lastBatch.length, 1);
    assert.equal(lastBatch[0].product_name, 'Liege Waffle');
    assert.equal(lastBatch[0].quantity, 9);
    assert.equal(lastBatch[0].revenue, 45);
    assert.equal(env.container.textContent.includes('Liege Waffle'), true, 'Sales history must render imported product');
  } finally {
    env.restore();
  }
});
