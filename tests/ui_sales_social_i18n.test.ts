import test from 'node:test';
import assert from 'node:assert/strict';
import { setLocale, t } from '../public/js/i18n.js';

const SALES_VIEW_PATH = '../public/js/views/salesView.js';
const SOCIAL_VIEW_PATH = '../public/js/views/socialView.js';

// ---------------------------------------------------------------------------
// Lightweight Mock DOM + Browser Environment (no jsdom)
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

const OriginalFormData = globalThis.FormData;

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

interface CapturedSampleAsset {
  names: string[];
  contents: string[];
}

function setupMockEnv(locale: 'fr' | 'en') {
  const prevDocument = (globalThis as any).document;
  const prevWindow = (globalThis as any).window;
  const prevLocalStorage = (globalThis as any).localStorage;
  const prevFormData = globalThis.FormData;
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

  const capturedAssets: CapturedSampleAsset = {
    names: [],
    contents: [],
  };
  let blobCounter = 0;

  class MockFileReader {
    result: string | null = null;
    readyState = 0;
    onload: ((e: any) => void) | null = null;
    onloadend: ((e: any) => void) | null = null;
    private listeners = new Map<string, Array<(e: any) => void>>();

    addEventListener(type: string, fn: (e: any) => void): void {
      const k = type.toLowerCase();
      if (!this.listeners.has(k)) this.listeners.set(k, []);
      this.listeners.get(k)!.push(fn);
    }

    readAsDataURL(file: any): void {
      this.readyState = 1;
      if (file?.name) {
        capturedAssets.names.push(String(file.name));
      }
      Promise.resolve()
        .then(async () => {
          let rawText = '';
          if (file && typeof file.text === 'function') {
            rawText = await file.text();
          }
          if (rawText) {
            capturedAssets.contents.push(rawText);
          }
          const mime = file?.type || 'image/svg+xml';
          this.readyState = 2;
          this.result = rawText
            ? `data:${mime};base64,${Buffer.from(rawText, 'utf8').toString('base64')}`
            : `data:image/png;base64,MOCK_${encodeURIComponent(file?.name ?? 'photo.png')}`;
          const evt = { target: this };
          if (typeof this.onload === 'function') this.onload(evt);
          for (const fn of this.listeners.get('load') ?? []) fn(evt);
          if (typeof this.onloadend === 'function') this.onloadend(evt);
          for (const fn of this.listeners.get('loadend') ?? []) fn(evt);
        });
    }
  }

  const mockDocument: any = {
    documentElement: htmlEl,
    body,
    createElement: (tag: string) => new MockElement(tag),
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
  globalThis.FormData = MockFormData as unknown as typeof FormData;
  (globalThis as any).FileReader = MockFileReader;
  (globalThis.URL as any).createObjectURL = (blob: any) => {
    if (blob?.name) capturedAssets.names.push(String(blob.name));
    if (blob && typeof blob.text === 'function') {
      blob.text().then((txt: string) => {
        if (txt) capturedAssets.contents.push(txt);
      });
    }
    return `blob:mock-local-${++blobCounter}`;
  };
  (globalThis.URL as any).revokeObjectURL = () => {};
  (globalThis as any).window = {
    document: mockDocument,
    localStorage,
    FileReader: MockFileReader,
    URL: globalThis.URL,
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  setLocale(locale, { storage: localStorage, document: mockDocument });

  return {
    container,
    localStorage,
    capturedAssets,
    restore() {
      (globalThis as any).document = prevDocument;
      (globalThis as any).window = prevWindow;
      (globalThis as any).localStorage = prevLocalStorage;
      globalThis.FormData = prevFormData;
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
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function collectElementStrings(root: MockElement): string {
  const parts = [root.textContent, root.innerHTML];
  for (const el of root.querySelectorAll('input, textarea, select')) {
    if (el.value) parts.push(el.value);
    if (el.placeholder) parts.push(el.placeholder);
    const aria = el.getAttribute('aria-label');
    if (aria) parts.push(aria);
  }
  return parts.join('\n');
}

function decodeImageSrcText(src: string): string {
  if (!src) return '';
  const base64Match = src.match(/^data:[^;,]+;base64,(.+)$/i);
  if (base64Match) {
    try {
      return Buffer.from(base64Match[1], 'base64').toString('utf8');
    } catch {
      return '';
    }
  }
  const utf8Match = src.match(/^data:[^,]+,(.+)$/i);
  if (utf8Match) {
    try {
      return decodeURIComponent(utf8Match[1]);
    } catch {
      return utf8Match[1];
    }
  }
  return '';
}

function createSalesCtx(initialSales: Array<Record<string, unknown>> = []) {
  const products = [
    { id: 1, name: 'Spiced Hot Chocolate', category: 'Hot Drinks', price: 6.5, cost: 1.8, stock: 40, threshold: 15, perishable: 1 },
    { id: 2, name: 'Liege Waffle', category: 'Sweet Snacks', price: 5.0, cost: 1.2, stock: 18, threshold: 10, perishable: 1 },
  ];
  let sales = [...initialSales];
  const calls = {
    importSalesBatch: [] as Array<Array<Record<string, unknown>>>,
    createDailySale: [] as Array<Record<string, unknown>>,
    toasts: [] as Array<{ message: string; title?: string; type?: string }>,
  };

  const ctx: any = {
    api: {
      async getProducts() {
        return products;
      },
      async getSales() {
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
        return { imported: records.length, count: records.length };
      },
    },
    getState() {
      return { products, sales };
    },
    async refreshData() {},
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

  return { ctx, calls };
}

function createSocialCtx(overrides?: {
  weather?: unknown;
  events?: Array<Record<string, unknown>>;
  products?: Array<Record<string, unknown>>;
}) {
  const merchant = {
    id: 'default',
    name: 'Boston Winter Stand',
    location: 'Boston Common',
    activity_type: 'Waffles & Hot Drinks',
    instagram_handle: '@bostonstand',
  };
  const products = overrides?.products ?? [
    { id: 1, name: 'Liege Waffle', category: 'Sweet Snacks', price: 5.0, stock: 12, threshold: 10, perishable: 1 },
  ];
  const state = {
    date: '2026-11-23',
    merchant,
    products,
    weather: overrides?.weather,
    events: overrides?.events,
  };
  const calls = {
    toasts: [] as Array<{ title?: string; message: string; type?: string }>,
  };

  const ctx: any = {
    date: '2026-11-23',
    selectedDate: '2026-11-23',
    merchant,
    weather: overrides?.weather,
    events: overrides?.events,
    state,
    getState() {
      return state;
    },
    api: {
      async generateSocialPost(tone: string) {
        return {
          success: true,
          merchant,
          sos: {
            tone,
            optimal_time: '16:15',
            caption: 'Fresh warm waffles waiting for you on Boston Common!',
            hashtags: ['#BostonCommon', '#WinterStand'],
          },
        };
      },
    },
    notify() {},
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

  return { ctx, calls };
}

// ---------------------------------------------------------------------------
// 1. salesView i18n tests
// ---------------------------------------------------------------------------

test('salesView (EN): renders English labels and placeholders with zero French leaks', async () => {
  const env = setupMockEnv('en');
  try {
    const { mountSalesView } = await import(SALES_VIEW_PATH);
    const { ctx } = createSalesCtx();
    mountSalesView(env.container, ctx);
    await flushAsync();

    const all = collectElementStrings(env.container);
    const hasEnglishLabels =
      all.includes(t('sales.title', undefined, 'en')) &&
      all.includes(t('sales.dailyTitle', undefined, 'en')) &&
      all.includes(t('sales.csvTitle', undefined, 'en')) &&
      all.includes(t('sales.historyTitle', undefined, 'en')) &&
      all.includes(t('sales.csvPastePlaceholder', undefined, 'en'));

    assert.equal(hasEnglishLabels, true, 'EN salesView must display English labels and placeholders');

    const frenchLeaks = [
      'Suivi du chiffre quotidien',
      'Ventes & Import CSV',
      'Déclarer la journée',
      'Enregistrez votre caisse',
      "Chiffre d'affaires",
      'Nombre de tickets',
      'Produit vedette',
      'Choisir un produit',
      'Enregistrer la journée',
      'Importer un historique CSV',
      'Colonnes attendues : date, produit, quantite, total',
      'date,produit,quantite,total',
      'Simuler un import CSV',
      'Historique enregistré',
      'Aucune vente enregistrée',
    ];
    const hasFrenchLeak = frenchLeaks.some((leak) => all.includes(leak));
    assert.equal(hasFrenchLeak, false, 'EN salesView must have zero French label/placeholder leaks');
  } finally {
    env.restore();
  }
});

test('salesView (EN): history entries display "Logged" and "Overall sales" instead of French labels', async () => {
  const env = setupMockEnv('en');
  try {
    const { mountSalesView } = await import(SALES_VIEW_PATH);
    const { ctx } = createSalesCtx([
      {
        id: 1,
        date: '2026-11-20',
        total_revenue: 320,
        transaction_count: 24,
        star_product: '',
        context_notes: 'Cold evening rush',
      },
      {
        id: 2,
        date: '2026-11-21',
        product_name: 'Liege Waffle',
        quantity: 14,
        revenue: 70,
      },
    ]);
    mountSalesView(env.container, ctx);
    await flushAsync();

    const text = env.container.textContent;
    assert.equal(text.includes('Logged'), true, 'EN sales history must display "Logged"');
    assert.equal(text.includes('Overall sales'), true, 'EN sales history fallback must display "Overall sales"');
    assert.equal(text.includes('Déclaré'), false, 'EN sales history must not leak "Déclaré"');
    assert.equal(text.includes('Ventes globales'), false, 'EN sales history must not leak "Ventes globales"');
    assert.equal(text.includes('entrée'), false, 'EN sales history count must not leak "entrée(s)"');
  } finally {
    env.restore();
  }
});

test('salesView (FR): history entries display "Déclaré" in French mode', async () => {
  const env = setupMockEnv('fr');
  try {
    const { mountSalesView } = await import(SALES_VIEW_PATH);
    const { ctx } = createSalesCtx([
      {
        id: 1,
        date: '2026-11-20',
        total_revenue: 320,
        transaction_count: 24,
        star_product: 'Chocolat Chaud Épicé',
      },
    ]);
    mountSalesView(env.container, ctx);
    await flushAsync();

    const text = env.container.textContent;
    assert.equal(text.includes('Déclaré'), true, 'FR sales history must display "Déclaré"');
    assert.equal(text.includes('Logged'), false, 'FR sales history must not display English "Logged"');
  } finally {
    env.restore();
  }
});

test('salesView (EN): parseCsvSalesText parses English CSV headers "date,product,quantity,total"', async () => {
  const env = setupMockEnv('en');
  try {
    const { parseCsvSalesText } = await import(SALES_VIEW_PATH);
    const csv = `date,product,quantity,total
2026-11-18,Spiced Hot Chocolate,24,156.00
2026-11-18,Liege Waffle,18,90.00`;

    const records = parseCsvSalesText(csv);
    const valid =
      Array.isArray(records) &&
      records.length === 2 &&
      records[0].product_name === 'Spiced Hot Chocolate' &&
      records[1].product_name === 'Liege Waffle';
    assert.equal(valid, true, 'parseCsvSalesText must parse English headers "date,product,quantity,total"');
  } finally {
    env.restore();
  }
});

test('salesView (EN): clicking #loadSampleCsvBtn provides English sample product names and headers', async () => {
  const env = setupMockEnv('en');
  try {
    const { mountSalesView } = await import(SALES_VIEW_PATH);
    const { ctx, calls } = createSalesCtx();
    mountSalesView(env.container, ctx);
    await flushAsync();

    const sampleBtn = env.container.querySelector('#loadSampleCsvBtn');
    assert.equal(Boolean(sampleBtn), true, '#loadSampleCsvBtn must exist in salesView');
    sampleBtn!.click();
    await flushAsync();

    const csvTextarea =
      env.container.querySelector('textarea[name*="csv" i], textarea[id*="csv" i]') ??
      env.container.querySelectorAll('textarea').find((el) => !el.closest('form')?.querySelector('[name="total_revenue"]'));
    const csvText = csvTextarea?.value ?? '';

    if (calls.importSalesBatch.length === 0) {
      const importBtn =
        env.container.querySelector('[data-action="import-csv"]') ??
        env.container.querySelectorAll('button').find((b) => b.id !== 'loadSampleCsvBtn' && /import csv/i.test(b.textContent));
      if (importBtn) {
        importBtn.click();
        await flushAsync();
      }
    }

    if (csvText.trim().length > 0) {
      assert.equal(
        csvText.includes('date,product,quantity,total'),
        true,
        'When populated in EN, sample CSV must use English headers "date,product,quantity,total"'
      );
    }

    const imported = calls.importSalesBatch.flat();
    const names = imported.map((r) => String(r.product_name ?? ''));
    const hasEnglishProducts =
      names.includes('Spiced Hot Chocolate') ||
      names.includes('Liege Waffle') ||
      names.includes('Spiced Hot Cider');
    assert.equal(hasEnglishProducts, true, 'EN sample CSV must import English sample product names');

    const hasFrenchProducts =
      names.some((n) => /Chocolat Chaud|Gaufre de Liège|Cidre Chaud/i.test(n)) ||
      /date,produit,quantite,total/i.test(csvText);
    assert.equal(hasFrenchProducts, false, 'EN sample CSV must not contain French headers or product names');
  } finally {
    env.restore();
  }
});

test('salesView (FR): clicking #loadSampleCsvBtn provides French sample product names and headers', async () => {
  const env = setupMockEnv('fr');
  try {
    const { mountSalesView } = await import(SALES_VIEW_PATH);
    const { ctx, calls } = createSalesCtx();
    mountSalesView(env.container, ctx);
    await flushAsync();

    const sampleBtn = env.container.querySelector('#loadSampleCsvBtn');
    assert.equal(Boolean(sampleBtn), true, '#loadSampleCsvBtn must exist in salesView');
    sampleBtn!.click();
    await flushAsync();

    const csvTextarea =
      env.container.querySelector('textarea[name*="csv" i], textarea[id*="csv" i]') ??
      env.container.querySelectorAll('textarea').find((el) => !el.closest('form')?.querySelector('[name="total_revenue"]'));
    const csvText = csvTextarea?.value ?? '';

    if (calls.importSalesBatch.length === 0) {
      const importBtn =
        env.container.querySelector('[data-action="import-csv"]') ??
        env.container.querySelectorAll('button').find((b) => b.id !== 'loadSampleCsvBtn' && /importer csv/i.test(b.textContent));
      if (importBtn) {
        importBtn.click();
        await flushAsync();
      }
    }

    if (csvText.trim().length > 0) {
      assert.equal(
        csvText.includes('date,produit,quantite,total'),
        true,
        'When populated in FR, sample CSV must use French headers "date,produit,quantite,total"'
      );
    }

    const imported = calls.importSalesBatch.flat();
    const names = imported.map((r) => String(r.product_name ?? ''));
    const hasFrenchProducts =
      names.some((n) => /Chocolat Chaud|Gaufre de Liège|Cidre Chaud/i.test(n));
    assert.equal(hasFrenchProducts, true, 'FR sample CSV must import French sample product names');
  } finally {
    env.restore();
  }
});

test('salesView (EN): empty CSV import surfaces English error message with no French leak', async () => {
  const env = setupMockEnv('en');
  try {
    const { mountSalesView } = await import(SALES_VIEW_PATH);
    const { ctx, calls } = createSalesCtx();
    mountSalesView(env.container, ctx);
    await flushAsync();

    const csvTextarea =
      env.container.querySelector('textarea[name*="csv" i], textarea[id*="csv" i]') ??
      env.container.querySelectorAll('textarea').find((el) => !el.closest('form')?.querySelector('[name="total_revenue"]'));
    if (csvTextarea) {
      csvTextarea.value = '';
    }

    const importBtn =
      env.container.querySelector('[data-action="import-csv"]') ??
      env.container.querySelectorAll('button').find((b) => b.id !== 'loadSampleCsvBtn' && /import csv/i.test(b.textContent));
    assert.equal(Boolean(importBtn), true, 'Import CSV button must exist');
    importBtn!.click();
    await flushAsync();

    const feedback = [
      env.container.textContent,
      ...calls.toasts.map((item) => `${item.title ?? ''} ${item.message}`),
    ].join('\n');

    const hasEnglishErr =
      feedback.includes(t('sales.errCsvEmpty', undefined, 'en')) ||
      feedback.includes(t('sales.toastCsvError', undefined, 'en'));
    assert.equal(hasEnglishErr, true, 'Empty CSV import in EN must show an English error');

    const hasFrenchLeak = /Le contenu CSV est vide|Erreur lors de l’import|invalide/i.test(feedback);
    assert.equal(hasFrenchLeak, false, 'Empty CSV error in EN must not leak French text');
  } finally {
    env.restore();
  }
});

test('salesView (EN): invalid CSV headers surface English error message with no French leak', async () => {
  const env = setupMockEnv('en');
  try {
    const { mountSalesView } = await import(SALES_VIEW_PATH);
    const { ctx, calls } = createSalesCtx();
    mountSalesView(env.container, ctx);
    await flushAsync();

    const csvTextarea =
      env.container.querySelector('textarea[name*="csv" i], textarea[id*="csv" i]') ??
      env.container.querySelectorAll('textarea').find((el) => !el.closest('form')?.querySelector('[name="total_revenue"]'));
    assert.equal(Boolean(csvTextarea), true, 'CSV textarea must exist');
    csvTextarea!.value = 'foo,bar,baz\n1,2,3';

    const importBtn =
      env.container.querySelector('[data-action="import-csv"]') ??
      env.container.querySelectorAll('button').find((b) => b.id !== 'loadSampleCsvBtn' && /import csv/i.test(b.textContent));
    assert.equal(Boolean(importBtn), true, 'Import CSV button must exist');
    importBtn!.click();
    await flushAsync();

    const feedback = [
      env.container.textContent,
      ...calls.toasts.map((item) => `${item.title ?? ''} ${item.message}`),
    ].join('\n');

    const hasEnglishErr =
      feedback.includes(t('sales.errCsvHeaders', undefined, 'en')) ||
      /Invalid CSV columns|Expected headers/i.test(feedback);
    assert.equal(hasEnglishErr, true, 'Invalid CSV headers in EN must surface English header error');

    const hasFrenchLeak = /Colonnes CSV invalides|En-têtes attendus|Erreur lors/i.test(feedback);
    assert.equal(hasFrenchLeak, false, 'Invalid CSV header error in EN must not leak French text');
  } finally {
    env.restore();
  }
});

test('salesView (EN): invalid daily sale submission surfaces English validation message', async () => {
  const env = setupMockEnv('en');
  try {
    const { mountSalesView } = await import(SALES_VIEW_PATH);
    const { ctx, calls } = createSalesCtx();
    mountSalesView(env.container, ctx);
    await flushAsync();

    const form =
      env.container.querySelectorAll('form').find((f) => f.querySelector('[name="total_revenue"]') !== null) ??
      env.container.querySelector('form');
    assert.equal(Boolean(form), true, 'Daily sale form must exist');

    const revenueInput = form!.querySelector('[name="total_revenue"]');
    if (revenueInput) revenueInput.value = '';
    form!.dispatchEvent(new MockEvent('submit', { bubbles: true }));
    await flushAsync();

    const feedback = [
      env.container.textContent,
      ...calls.toasts.map((item) => `${item.title ?? ''} ${item.message}`),
    ].join('\n');

    const hasEnglishErr = feedback.includes(t('sales.toastDailyRequired', undefined, 'en'));
    assert.equal(hasEnglishErr, true, 'Missing daily revenue in EN must surface English required message');
    assert.equal(/requis|Chiffre d'affaires/i.test(feedback), false, 'Daily validation error in EN must not leak French');
  } finally {
    env.restore();
  }
});

// ---------------------------------------------------------------------------
// 2. socialView i18n tests
// ---------------------------------------------------------------------------

test('socialView (EN): renders English UI labels with zero French leaks', async () => {
  const env = setupMockEnv('en');
  try {
    const { mountSocialView } = await import(SOCIAL_VIEW_PATH);
    const { ctx } = createSocialCtx();
    mountSocialView(env.container, ctx);
    await flushAsync();

    const all = collectElementStrings(env.container);
    const hasEnglishLabels =
      all.includes(t('social.title', undefined, 'en')) &&
      all.includes(t('social.panelTitle', undefined, 'en')) &&
      all.includes(t('social.samplePhotoBtn', undefined, 'en')) &&
      all.includes(t('social.metaWeatherLabel', undefined, 'en')) &&
      all.includes(t('social.metaEventLabel', undefined, 'en')) &&
      all.includes(t('social.toneWarm', undefined, 'en')) &&
      all.includes(t('social.toneCeltics', undefined, 'en')) &&
      all.includes(t('social.regenerateBtn', undefined, 'en')) &&
      all.includes(t('social.copyCaptionBtn', undefined, 'en'));

    assert.equal(hasEnglishLabels, true, 'EN socialView must display English UI labels');

    const frenchLeaks = [
      'Réseaux sociaux',
      'Publication géolocalisée',
      'Visuel & paramètres du message',
      'Essayer avec une photo exemple',
      'Météo injectée',
      'Événement local',
      'Produit mis en avant',
      'Tonalité du post',
      'Chaleureux & Artisanal',
      'Match & Celtics',
      'Générer une autre variante',
      'Édition Hiver',
      'Copier la légende',
      'Froid sec',
      'Spécialité du jour',
    ];
    const hasFrenchLeak = frenchLeaks.some((leak) => all.includes(leak));
    assert.equal(hasFrenchLeak, false, 'EN socialView must have zero French leaks');
  } finally {
    env.restore();
  }
});

test('socialView (EN): clicking #sosSamplePhotoBtn uses English filename "stand-waffles-chocolate.svg"', async () => {
  const env = setupMockEnv('en');
  try {
    const { mountSocialView } = await import(SOCIAL_VIEW_PATH);
    const { ctx } = createSocialCtx();
    mountSocialView(env.container, ctx);
    await flushAsync();

    const sampleBtn = env.container.querySelector('#sosSamplePhotoBtn');
    assert.equal(Boolean(sampleBtn), true, '#sosSamplePhotoBtn must exist in socialView');
    sampleBtn!.click();
    await flushAsync();

    const combined = `${env.capturedAssets.names.join(' ')}\n${env.container.textContent}`;
    assert.equal(
      combined.includes('stand-waffles-chocolate.svg'),
      true,
      'EN sample photo must use filename "stand-waffles-chocolate.svg"'
    );
    assert.equal(
      combined.includes('chalet-gaufres-chocolat.svg'),
      false,
      'EN sample photo must not use French filename "chalet-gaufres-chocolat.svg"'
    );
  } finally {
    env.restore();
  }
});

test('socialView (EN): clicking #sosSamplePhotoBtn generates SVG artwork with "Waffles & Hot Chocolate"', async () => {
  const env = setupMockEnv('en');
  try {
    const { mountSocialView } = await import(SOCIAL_VIEW_PATH);
    const { ctx } = createSocialCtx();
    mountSocialView(env.container, ctx);
    await flushAsync();

    const sampleBtn = env.container.querySelector('#sosSamplePhotoBtn');
    assert.equal(Boolean(sampleBtn), true, '#sosSamplePhotoBtn must exist in socialView');
    sampleBtn!.click();
    await flushAsync();

    const decodedImgs = env.container
      .querySelectorAll('img')
      .map((img) => decodeImageSrcText(img.src))
      .join('\n');
    const svgText = `${env.capturedAssets.contents.join('\n')}\n${decodedImgs}\n${env.container.innerHTML}`;

    assert.equal(
      svgText.includes('Waffles & Hot Chocolate') || svgText.includes('Waffles &amp; Hot Chocolate'),
      true,
      'EN sample SVG artwork must contain "Waffles & Hot Chocolate"'
    );
    assert.equal(
      svgText.includes('Gaufres & Chocolat Chaud') || svgText.includes('Gaufres &amp; Chocolat Chaud'),
      false,
      'EN sample SVG artwork must not contain French "Gaufres & Chocolat Chaud"'
    );
  } finally {
    env.restore();
  }
});

test('socialView (FR): clicking #sosSamplePhotoBtn uses French filename and "Gaufres & Chocolat Chaud" artwork', async () => {
  const env = setupMockEnv('fr');
  try {
    const { mountSocialView } = await import(SOCIAL_VIEW_PATH);
    const { ctx } = createSocialCtx();
    mountSocialView(env.container, ctx);
    await flushAsync();

    const sampleBtn = env.container.querySelector('#sosSamplePhotoBtn');
    assert.equal(Boolean(sampleBtn), true, '#sosSamplePhotoBtn must exist in socialView');
    sampleBtn!.click();
    await flushAsync();

    const namesAndDom = `${env.capturedAssets.names.join(' ')}\n${env.container.textContent}`;
    assert.equal(
      namesAndDom.includes('chalet-gaufres-chocolat.svg'),
      true,
      'FR sample photo must use filename "chalet-gaufres-chocolat.svg"'
    );

    const decodedImgs = env.container
      .querySelectorAll('img')
      .map((img) => decodeImageSrcText(img.src))
      .join('\n');
    const svgText = `${env.capturedAssets.contents.join('\n')}\n${decodedImgs}\n${env.container.innerHTML}`;
    assert.equal(
      svgText.includes('Gaufres & Chocolat Chaud') || svgText.includes('Gaufres &amp; Chocolat Chaud'),
      true,
      'FR sample SVG artwork must contain "Gaufres & Chocolat Chaud"'
    );
  } finally {
    env.restore();
  }
});

test('socialView (EN): displays localized weather and event metadata from array weather shape with no French leaks', async () => {
  const env = setupMockEnv('en');
  try {
    const { mountSocialView } = await import(SOCIAL_VIEW_PATH);
    const { ctx } = createSocialCtx({
      weather: [
        {
          hour: 16,
          temperature_c: -3,
          description: 'Clear & Freezing',
          condition_label: 'Crisp Cold',
        },
      ],
      events: [{ title: 'Celtics vs Heat at TD Garden', start_time: '19:30' }],
    });
    mountSocialView(env.container, ctx);
    await flushAsync();

    const text = env.container.textContent;
    const hasWeather = text.includes('Clear & Freezing') || text.includes('Crisp Cold');
    assert.equal(hasWeather, true, 'EN socialView must display weather description or condition_label from array weather');
    assert.equal(text.includes('Celtics vs Heat at TD Garden'), true, 'EN socialView must display events[0].title');
    assert.equal(/Froid sec|19h30/i.test(text), false, 'EN socialView array weather metadata must not leak French fallback');
  } finally {
    env.restore();
  }
});

test('socialView (EN): handles { hourly } weather shape cleanly without French leaks', async () => {
  const env = setupMockEnv('en');
  try {
    const { mountSocialView } = await import(SOCIAL_VIEW_PATH);
    const { ctx } = createSocialCtx({
      weather: {
        hourly: [
          {
            hour: 15,
            temperature_c: 4,
            description: 'Light Coastal Breeze',
            condition_label: 'Cool Breeze',
          },
        ],
      },
      events: [{ title: 'Winter Market Night' }],
    });
    mountSocialView(env.container, ctx);
    await flushAsync();

    const text = env.container.textContent;
    const hasWeather = text.includes('Light Coastal Breeze') || text.includes('Cool Breeze');
    assert.equal(hasWeather, true, 'EN socialView must extract weather description/condition_label from { hourly } shape');
    assert.equal(text.includes('Winter Market Night'), true, 'EN socialView must display events[0].title alongside { hourly } weather');
    assert.equal(/Froid sec|Celtics au TD Garden/i.test(text), false, 'EN socialView { hourly } weather must not leak French fallback');
  } finally {
    env.restore();
  }
});

test('socialView (EN): handles { summary } weather shape cleanly without French leaks', async () => {
  const env = setupMockEnv('en');
  try {
    const { mountSocialView } = await import(SOCIAL_VIEW_PATH);
    const { ctx } = createSocialCtx({
      weather: {
        summary: {
          temperature_c: -1,
          description: 'Light Snow Showers',
          condition_label: 'Snowy',
        },
      },
      events: [{ title: 'Bruins Evening Game' }],
    });
    mountSocialView(env.container, ctx);
    await flushAsync();

    const text = env.container.textContent;
    const hasWeather = text.includes('Light Snow Showers') || text.includes('Snowy');
    assert.equal(hasWeather, true, 'EN socialView must extract weather description/condition_label from { summary } shape');
    assert.equal(text.includes('Bruins Evening Game'), true, 'EN socialView must display events[0].title alongside { summary } weather');
    assert.equal(/Froid sec|Celtics au TD Garden/i.test(text), false, 'EN socialView { summary } weather must not leak French fallback');
  } finally {
    env.restore();
  }
});
