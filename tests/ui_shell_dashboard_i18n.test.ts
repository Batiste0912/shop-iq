import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createApiClient } from '../public/js/api.js';
import { setLocale, t } from '../public/js/i18n.js';

const WORKTREE_ROOT = path.resolve(import.meta.dirname, '..');
const APP_HTML_PATH = path.join(WORKTREE_ROOT, 'app.html');
const INDEX_HTML_PATH = path.join(WORKTREE_ROOT, 'index.html');

const APP_SHELL_PATH = '../public/js/appShell.js';
const DASHBOARD_VIEW_PATH = '../public/js/views/dashboardView.js';
const LANDING_JS_PATH = '../public/js/landing.js';

// ---------------------------------------------------------------------------
// Lightweight Mock DOM (aligned with app_shell_dashboard.test.ts)
// ---------------------------------------------------------------------------

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const SELF_CLOSING_SVG_TAGS = new Set([
  'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'stop', 'use',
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
    .replace(/>/g, '>')
    .replace(/"/g, '&quot;');
}

function toKebabCase(camel: string): string {
  return camel.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

class MockEvent {
  type: string;
  bubbles: boolean;
  cancelable: boolean;
  defaultPrevented: boolean;
  propagationStopped: boolean;
  target: MockElement | MockDocument | null;
  currentTarget: MockElement | MockDocument | null;
  key?: string;

  constructor(type: string, options: { bubbles?: boolean; cancelable?: boolean; key?: string } = {}) {
    this.type = type;
    this.bubbles = options.bubbles ?? true;
    this.cancelable = options.cancelable ?? true;
    this.defaultPrevented = false;
    this.propagationStopped = false;
    this.target = null;
    this.currentTarget = null;
    this.key = options.key;
  }

  preventDefault(): void {
    if (this.cancelable) {
      this.defaultPrevented = true;
    }
  }

  stopPropagation(): void {
    this.propagationStopped = true;
  }
}

class MockTextNode {
  nodeType: number;
  nodeName: string;
  parentNode: MockElement | null;
  private _text: string;

  constructor(text: string) {
    this.nodeType = 3;
    this.nodeName = '#text';
    this.parentNode = null;
    this._text = String(text ?? '');
  }

  get textContent(): string {
    return this._text;
  }

  set textContent(value: string) {
    this._text = String(value ?? '');
  }

  remove(): void {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }

  toHtml(): string {
    return escapeHtml(this._text);
  }
}

type ListenerFn = (event: MockEvent) => unknown;

class MockStyle {
  [key: string]: unknown;

  setProperty(name: string, value: string): void {
    this[name] = value;
  }

  getPropertyValue(name: string): string {
    const v = this[name];
    return typeof v === 'string' ? v : '';
  }

  removeProperty(name: string): void {
    delete this[name];
  }
}

class MockClassList {
  private el: MockElement;

  constructor(el: MockElement) {
    this.el = el;
  }

  private tokens(): string[] {
    return (this.el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
  }

  private commit(list: string[]): void {
    const unique = Array.from(new Set(list.filter(Boolean)));
    if (unique.length === 0) {
      this.el.removeAttribute('class');
    } else {
      this.el.setAttribute('class', unique.join(' '));
    }
  }

  contains(cls: string): boolean {
    return this.tokens().includes(cls);
  }

  add(...classes: string[]): void {
    const list = this.tokens();
    for (const cls of classes) {
      for (const part of String(cls).split(/\s+/)) {
        if (part && !list.includes(part)) list.push(part);
      }
    }
    this.commit(list);
  }

  remove(...classes: string[]): void {
    const removeSet = new Set(classes.flatMap((c) => String(c).split(/\s+/)));
    this.commit(this.tokens().filter((c) => !removeSet.has(c)));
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
}

class MockElement {
  nodeType: number;
  tagName: string;
  parentNode: MockElement | null;
  childNodes: Array<MockElement | MockTextNode>;
  attributes: Map<string, string>;
  style: MockStyle;
  classList: MockClassList;
  dataset: Record<string, string>;
  files: Array<{ name: string; type?: string; text: () => Promise<string> }>;
  ownerDocument: MockDocument | null;

  private listeners: Map<string, ListenerFn[]>;
  private _valueOverride: string | undefined;
  private _checkedOverride: boolean | undefined;

  constructor(tagName: string, attrs: Record<string, string> = {}, ownerDocument: MockDocument | null = null) {
    this.nodeType = 1;
    this.tagName = tagName.toUpperCase();
    this.parentNode = null;
    this.childNodes = [];
    this.attributes = new Map(Object.entries(attrs));
    this.style = new MockStyle();
    this.classList = new MockClassList(this);
    this.files = [];
    this.ownerDocument = ownerDocument;
    this.listeners = new Map();
    this._valueOverride = undefined;
    this._checkedOverride = undefined;

    this.dataset = new Proxy(
      {},
      {
        get: (_target, prop: string | symbol) => {
          if (typeof prop !== 'string') return undefined;
          return this.attributes.get(`data-${toKebabCase(prop)}`);
        },
        set: (_target, prop: string | symbol, value: string) => {
          if (typeof prop !== 'string') return false;
          this.attributes.set(`data-${toKebabCase(prop)}`, String(value));
          return true;
        },
        deleteProperty: (_target, prop: string | symbol) => {
          if (typeof prop !== 'string') return false;
          this.attributes.delete(`data-${toKebabCase(prop)}`);
          return true;
        },
      }
    );
  }

  get id(): string {
    return this.attributes.get('id') ?? '';
  }

  set id(val: string) {
    this.setAttribute('id', val);
  }

  get lang(): string {
    return this.attributes.get('lang') ?? '';
  }

  set lang(val: string) {
    this.setAttribute('lang', val);
  }

  get className(): string {
    return this.attributes.get('class') ?? '';
  }

  set className(val: string) {
    this.setAttribute('class', val);
  }

  get name(): string {
    return this.attributes.get('name') ?? '';
  }

  set name(val: string) {
    this.setAttribute('name', val);
  }

  get type(): string {
    return this.attributes.get('type') ?? '';
  }

  set type(val: string) {
    this.setAttribute('type', val);
  }

  get placeholder(): string {
    return this.attributes.get('placeholder') ?? '';
  }

  set placeholder(val: string) {
    this.setAttribute('placeholder', val);
  }

  get title(): string {
    return this.attributes.get('title') ?? '';
  }

  set title(val: string) {
    this.setAttribute('title', val);
  }

  get href(): string {
    return this.attributes.get('href') ?? '';
  }

  set href(val: string) {
    this.setAttribute('href', val);
  }

  get hidden(): boolean {
    return this.hasAttribute('hidden');
  }

  set hidden(val: boolean) {
    if (val) {
      this.setAttribute('hidden', '');
    } else {
      this.removeAttribute('hidden');
    }
  }

  get disabled(): boolean {
    return this.hasAttribute('disabled');
  }

  set disabled(val: boolean) {
    if (val) {
      this.setAttribute('disabled', '');
    } else {
      this.removeAttribute('disabled');
    }
  }

  get checked(): boolean {
    if (this._checkedOverride !== undefined) return this._checkedOverride;
    return this.hasAttribute('checked');
  }

  set checked(val: boolean) {
    this._checkedOverride = Boolean(val);
    if (val) {
      this.setAttribute('checked', '');
    } else {
      this.removeAttribute('checked');
    }
  }

  get value(): string {
    if (this._valueOverride !== undefined) return this._valueOverride;
    if (this.tagName === 'SELECT') {
      const options = this.querySelectorAll('option');
      const selected = options.find((opt) => opt.hasAttribute('selected'));
      if (selected) return selected.getAttribute('value') ?? selected.textContent;
      if (options.length > 0) return options[0].getAttribute('value') ?? options[0].textContent;
    }
    return this.attributes.get('value') ?? '';
  }

  set value(val: string) {
    this._valueOverride = String(val ?? '');
    this.attributes.set('value', this._valueOverride);
  }

  get parentElement(): MockElement | null {
    return this.parentNode;
  }

  get children(): MockElement[] {
    return this.childNodes.filter((n): n is MockElement => n instanceof MockElement);
  }

  get firstElementChild(): MockElement | null {
    return this.children[0] ?? null;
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

  get previousElementSibling(): MockElement | null {
    if (!this.parentNode) return null;
    const siblings = this.parentNode.children;
    const idx = siblings.indexOf(this);
    return idx > 0 ? siblings[idx - 1] : null;
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name.toLowerCase()) ?? this.attributes.get(name) ?? null;
  }

  setAttribute(name: string, value: string): void {
    const key = name.toLowerCase();
    this.attributes.set(key, String(value ?? ''));
    if (key === 'value') this._valueOverride = String(value ?? '');
    if (key === 'checked') this._checkedOverride = true;
  }

  removeAttribute(name: string): void {
    const key = name.toLowerCase();
    this.attributes.delete(key);
    if (key === 'checked') this._checkedOverride = false;
  }

  hasAttribute(name: string): boolean {
    const key = name.toLowerCase();
    return this.attributes.has(key) || this.attributes.has(name);
  }

  appendChild<T extends MockElement | MockTextNode>(node: T): T {
    if (node.parentNode) {
      node.parentNode.removeChild(node);
    }
    node.parentNode = this;
    if (node instanceof MockElement && this.ownerDocument) {
      node._assignOwnerDocument(this.ownerDocument);
    }
    this.childNodes.push(node);
    return node;
  }

  append(...nodes: Array<MockElement | MockTextNode | string>): void {
    for (const n of nodes) {
      if (typeof n === 'string') {
        this.appendChild(new MockTextNode(n));
      } else {
        this.appendChild(n);
      }
    }
  }

  prepend(...nodes: Array<MockElement | MockTextNode | string>): void {
    const items = nodes.map((n) => (typeof n === 'string' ? new MockTextNode(n) : n));
    for (const item of items.reverse()) {
      this.insertBefore(item, this.childNodes[0] ?? null);
    }
  }

  insertBefore<T extends MockElement | MockTextNode>(node: T, refNode: MockElement | MockTextNode | null): T {
    if (node.parentNode) {
      node.parentNode.removeChild(node);
    }
    node.parentNode = this;
    if (node instanceof MockElement && this.ownerDocument) {
      node._assignOwnerDocument(this.ownerDocument);
    }
    if (!refNode) {
      this.childNodes.push(node);
      return node;
    }
    const idx = this.childNodes.indexOf(refNode);
    if (idx === -1) {
      this.childNodes.push(node);
    } else {
      this.childNodes.splice(idx, 0, node);
    }
    return node;
  }

  removeChild<T extends MockElement | MockTextNode>(node: T): T {
    const idx = this.childNodes.indexOf(node);
    if (idx !== -1) {
      this.childNodes.splice(idx, 1);
      node.parentNode = null;
    }
    return node;
  }

  replaceChildren(...nodes: Array<MockElement | MockTextNode | string>): void {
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

  _assignOwnerDocument(doc: MockDocument): void {
    this.ownerDocument = doc;
    for (const ch of this.children) {
      ch._assignOwnerDocument(doc);
    }
  }

  get textContent(): string {
    return this.childNodes
      .map((n) => n.textContent)
      .join('');
  }

  set textContent(value: string) {
    for (const ch of this.childNodes) {
      ch.parentNode = null;
    }
    this.childNodes = [];
    const text = String(value ?? '');
    if (text.length > 0) {
      this.appendChild(new MockTextNode(text));
    }
  }

  get innerText(): string {
    return this.textContent;
  }

  set innerText(value: string) {
    this.textContent = value;
  }

  get innerHTML(): string {
    return this.childNodes.map((n) => n.toHtml()).join('');
  }

  set innerHTML(html: string) {
    for (const ch of this.childNodes) {
      ch.parentNode = null;
    }
    this.childNodes = [];
    this._valueOverride = undefined;
    const parsed = parseHtmlFragment(String(html ?? ''), this.ownerDocument);
    for (const node of parsed) {
      this.appendChild(node);
    }
  }

  toHtml(): string {
    const tag = this.tagName.toLowerCase();
    const attrsStr = Array.from(this.attributes.entries())
      .map(([k, v]) => (v === '' ? k : `${k}="${escapeHtml(v)}"`))
      .join(' ');
    const open = attrsStr ? `<${tag} ${attrsStr}>` : `<${tag}>`;
    if (VOID_TAGS.has(tag)) return open;
    return `${open}${this.innerHTML}</${tag}>`;
  }

  addEventListener(type: string, fn: ListenerFn): void {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, []);
    }
    const list = this.listeners.get(type)!;
    if (!list.includes(fn)) {
      list.push(fn);
    }
  }

  removeEventListener(type: string, fn: ListenerFn): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx !== -1) list.splice(idx, 1);
  }

  dispatchEvent(event: MockEvent): boolean {
    if (!event.target) {
      event.target = this;
    }
    let current: MockElement | null = this;
    while (current) {
      event.currentTarget = current;
      const fns = [...(current.listeners.get(event.type) ?? [])];
      for (const fn of fns) {
        fn.call(current, event);
        if (event.propagationStopped) break;
      }
      if (!event.bubbles || event.propagationStopped) break;
      current = current.parentNode;
    }
    if (event.bubbles && !event.propagationStopped && this.ownerDocument) {
      this.ownerDocument.dispatchEvent(event);
    }
    return !event.defaultPrevented;
  }

  click(): void {
    if (this.tagName === 'INPUT' && this.type.toLowerCase() === 'checkbox') {
      this.checked = !this.checked;
    }
    this.dispatchEvent(new MockEvent('click', { bubbles: true, cancelable: true }));
  }

  focus(): void {}
  blur(): void {}
  scrollTo(): void {}

  reset(): void {
    for (const el of this.querySelectorAll('input, textarea, select')) {
      if (el.type === 'checkbox' || el.type === 'radio') {
        el.checked = false;
      } else {
        el.value = '';
      }
    }
  }

  getBoundingClientRect(): { top: number; left: number; width: number; height: number; right: number; bottom: number } {
    return { top: 0, left: 0, width: 120, height: 36, right: 120, bottom: 36 };
  }

  matches(selector: string): boolean {
    return matchesSelectorList(this, selector);
  }

  closest(selector: string): MockElement | null {
    let cur: MockElement | null = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }

  querySelector(selector: string): MockElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector: string): MockElement[] {
    const results: MockElement[] = [];
    const walk = (node: MockElement) => {
      for (const child of node.children) {
        if (child.matches(selector)) {
          results.push(child);
        }
        walk(child);
      }
    };
    walk(this);
    return results;
  }
}

function splitTopLevelCommas(selector: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < selector.length; i += 1) {
    const ch = selector[i];
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '(' || ch === '[') {
      depth += 1;
      current += ch;
    } else if (ch === ')' || ch === ']') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (ch === ',' && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function matchesSimpleCompound(el: MockElement, compound: string): boolean {
  let rest = compound.trim();
  if (!rest) return false;

  const notMatches: string[] = [];
  rest = rest.replace(/:not\(([^)]+)\)/g, (_m, inner: string) => {
    notMatches.push(inner);
    return '';
  });

  for (const inner of notMatches) {
    if (matchesSimpleCompound(el, inner)) return false;
  }

  if (rest.includes(':checked')) {
    rest = rest.replace(/:checked/g, '');
    if (!el.checked) return false;
  }
  if (rest.includes(':disabled')) {
    rest = rest.replace(/:disabled/g, '');
    if (!el.disabled) return false;
  }
  if (rest.includes(':first-child')) {
    rest = rest.replace(/:first-child/g, '');
    if (!el.parentNode || el.parentNode.firstElementChild !== el) return false;
  }
  if (rest.includes(':last-child')) {
    rest = rest.replace(/:last-child/g, '');
    if (!el.parentNode || el.parentNode.lastElementChild !== el) return false;
  }

  const attrRegex = /\[([^\]=^$*~|]+)(?:([*^$~|]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+))(?:\s+([iIsS]))?)?\s*\]/g;
  const attrs: Array<{ name: string; op?: string; val?: string; flag?: string }> = [];
  rest = rest.replace(attrRegex, (_m, name: string, op?: string, dq?: string, sq?: string, bare?: string, flag?: string) => {
    attrs.push({ name: name.trim(), op, val: dq ?? sq ?? bare, flag });
    return '';
  });

  for (const attr of attrs) {
    const actual = el.getAttribute(attr.name);
    if (!attr.op) {
      if (actual === null) return false;
    } else {
      if (actual === null) return false;
      const caseInsensitive = attr.flag?.toLowerCase() === 'i';
      const actualCmp = caseInsensitive ? actual.toLowerCase() : actual;
      const expectedCmp = caseInsensitive ? (attr.val ?? '').toLowerCase() : (attr.val ?? '');
      if (attr.op === '=' && actualCmp !== expectedCmp) return false;
      if (attr.op === '^=' && !actualCmp.startsWith(expectedCmp)) return false;
      if (attr.op === '$=' && !actualCmp.endsWith(expectedCmp)) return false;
      if (attr.op === '*=' && !actualCmp.includes(expectedCmp)) return false;
      if (attr.op === '~=' && !actualCmp.split(/\s+/).includes(expectedCmp)) return false;
    }
  }

  const tagMatch = rest.match(/^([a-zA-Z*][a-zA-Z0-9_-]*)/);
  if (tagMatch) {
    const tag = tagMatch[1];
    if (tag !== '*' && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
    rest = rest.slice(tag.length);
  }

  const idMatches = rest.match(/#[a-zA-Z0-9_-]+/g) ?? [];
  for (const idSel of idMatches) {
    if (el.id !== idSel.slice(1)) return false;
  }

  const classMatches = rest.match(/\.[a-zA-Z0-9_-]+/g) ?? [];
  for (const clsSel of classMatches) {
    if (!el.classList.contains(clsSel.slice(1))) return false;
  }

  return true;
}

function tokenizeCombinators(complexSelector: string): Array<{ type: 'compound' | 'comb'; value: string }> {
  const tokens: Array<{ type: 'compound' | 'comb'; value: string }> = [];
  let current = '';
  let quote: string | null = null;
  let bracketDepth = 0;

  for (let i = 0; i < complexSelector.length; i += 1) {
    const ch = complexSelector[i];
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '[' || ch === '(') {
      bracketDepth += 1;
      current += ch;
    } else if (ch === ']' || ch === ')') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      current += ch;
    } else if (bracketDepth === 0 && ch === '>') {
      if (current.trim()) tokens.push({ type: 'compound', value: current.trim() });
      tokens.push({ type: 'comb', value: '>' });
      current = '';
    } else if (bracketDepth === 0 && /\s/.test(ch)) {
      if (current.trim()) {
        tokens.push({ type: 'compound', value: current.trim() });
        current = '';
      }
      const last = tokens[tokens.length - 1];
      if (last && last.type === 'compound') {
        tokens.push({ type: 'comb', value: ' ' });
      }
    } else {
      current += ch;
    }
  }
  if (current.trim()) tokens.push({ type: 'compound', value: current.trim() });
  if (tokens.length > 0 && tokens[tokens.length - 1].type === 'comb') tokens.pop();
  return tokens;
}

function matchesComplexSelector(el: MockElement, complexSelector: string): boolean {
  const tokens = tokenizeCombinators(complexSelector);
  if (tokens.length === 0) return false;
  const last = tokens[tokens.length - 1];
  if (last.type !== 'compound' || !matchesSimpleCompound(el, last.value)) return false;

  let cur: MockElement | null = el;
  for (let i = tokens.length - 2; i >= 0; i -= 2) {
    const comb = tokens[i];
    const targetCompound = tokens[i - 1];
    if (!comb || !targetCompound) return false;

    if (comb.value === '>') {
      cur = cur.parentNode;
      if (!cur || !matchesSimpleCompound(cur, targetCompound.value)) return false;
    } else {
      let ancestor = cur.parentNode;
      let found: MockElement | null = null;
      while (ancestor) {
        if (matchesSimpleCompound(ancestor, targetCompound.value)) {
          found = ancestor;
          break;
        }
        ancestor = ancestor.parentNode;
      }
      if (!found) return false;
      cur = found;
    }
  }
  return true;
}

function matchesSelectorList(el: MockElement, selector: string): boolean {
  const parts = splitTopLevelCommas(selector);
  return parts.some((part) => matchesComplexSelector(el, part));
}

function parseAttributes(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const regex = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>/]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(attrString)) !== null) {
    const key = m[1].toLowerCase();
    const rawVal = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[key] = decodeEntities(rawVal);
  }
  return attrs;
}

function parseHtmlFragment(html: string, ownerDocument: MockDocument | null): Array<MockElement | MockTextNode> {
  const root = new MockElement('div', {}, ownerDocument);
  const stack: MockElement[] = [root];
  const tokenRegex = /<!--[\s\S]*?-->|<\/([a-zA-Z][a-zA-Z0-9-]*)\s*>|<([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^<>]*?)?)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;

  while ((m = tokenRegex.exec(html)) !== null) {
    const [full, closeTag, openTag, rawAttrs, selfClose, text] = m;
    if (full.startsWith('<!--')) {
      continue;
    }
    const parent = stack[stack.length - 1];
    if (text !== undefined) {
      const decoded = decodeEntities(text);
      if (decoded.length > 0) {
        parent.appendChild(new MockTextNode(decoded));
      }
      continue;
    }
    if (closeTag) {
      const target = closeTag.toLowerCase();
      for (let i = stack.length - 1; i >= 1; i -= 1) {
        if (stack[i].tagName.toLowerCase() === target) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    if (openTag) {
      const tag = openTag.toLowerCase();
      const attrs = parseAttributes(rawAttrs ?? '');
      const el = new MockElement(tag, attrs, ownerDocument);
      parent.appendChild(el);

      if (tag === 'script' || tag === 'style') {
        const endIdx = html.toLowerCase().indexOf(`</${tag}>`, tokenRegex.lastIndex);
        if (endIdx !== -1) {
          const inner = html.slice(tokenRegex.lastIndex, endIdx);
          if (inner) el.appendChild(new MockTextNode(inner));
          tokenRegex.lastIndex = endIdx + `</${tag}>`.length;
        }
        continue;
      }

      const isSelfClosing = Boolean(selfClose) || VOID_TAGS.has(tag) || SELF_CLOSING_SVG_TAGS.has(tag);
      if (!isSelfClosing) {
        stack.push(el);
      }
    }
  }

  return [...root.childNodes];
}

class MockDocument {
  readonly readyState = 'complete';
  documentElement: MockElement;
  head: MockElement;
  body: MockElement;
  private listeners: Map<string, ListenerFn[]>;
  private _title = '';

  constructor() {
    this.documentElement = new MockElement('html', {}, this);
    this.head = new MockElement('head', {}, this);
    this.body = new MockElement('body', {}, this);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
    this.listeners = new Map();
  }

  get title(): string {
    const titleEl = this.head.querySelector('title');
    return titleEl ? titleEl.textContent : this._title;
  }

  set title(val: string) {
    this._title = String(val ?? '');
    const titleEl = this.head.querySelector('title');
    if (titleEl) {
      titleEl.textContent = this._title;
    }
  }

  static fromHtml(html: string): MockDocument {
    const doc = new MockDocument();
    const cleaned = html.replace(/<!doctype[^>]*>/i, '');
    const nodes = parseHtmlFragment(cleaned, doc);
    const htmlEl = nodes.find((n): n is MockElement => n instanceof MockElement && n.tagName === 'HTML');
    if (htmlEl) {
      doc.documentElement = htmlEl;
      doc.documentElement._assignOwnerDocument(doc);
      doc.head = htmlEl.querySelector('head') ?? doc.head;
      doc.body = htmlEl.querySelector('body') ?? doc.body;
    } else {
      for (const n of nodes) {
        doc.body.appendChild(n);
      }
    }
    return doc;
  }

  createElement(tag: string): MockElement {
    return new MockElement(tag, {}, this);
  }

  createElementNS(_ns: string, tag: string): MockElement {
    return new MockElement(tag, {}, this);
  }

  createTextNode(text: string): MockTextNode {
    return new MockTextNode(text);
  }

  getElementById(id: string): MockElement | null {
    const walk = (el: MockElement): MockElement | null => {
      for (const ch of el.children) {
        if (ch.id === id) return ch;
        const found = walk(ch);
        if (found) return found;
      }
      return null;
    };
    return walk(this.documentElement);
  }

  querySelector(selector: string): MockElement | null {
    return this.documentElement.querySelector(selector);
  }

  querySelectorAll(selector: string): MockElement[] {
    return this.documentElement.querySelectorAll(selector);
  }

  addEventListener(type: string, fn: ListenerFn): void {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    const list = this.listeners.get(type)!;
    if (!list.includes(fn)) list.push(fn);
  }

  removeEventListener(type: string, fn: ListenerFn): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx !== -1) list.splice(idx, 1);
  }

  dispatchEvent(event: MockEvent): boolean {
    if (!event.target) event.target = this;
    event.currentTarget = this;
    const list = [...(this.listeners.get(event.type) ?? [])];
    for (const fn of list) {
      fn.call(this, event);
      if (event.propagationStopped) break;
    }
    return !event.defaultPrevented;
  }
}

class MockStorage {
  store: Map<string, string>;
  calls: Array<{ op: 'get' | 'set' | 'remove' | 'clear'; key?: string; value?: string }>;

  constructor(initial: Record<string, string> = {}) {
    this.store = new Map(Object.entries(initial));
    this.calls = [];
  }

  getItem(key: string): string | null {
    this.calls.push({ op: 'get', key });
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    const val = String(value);
    this.calls.push({ op: 'set', key, value: val });
    this.store.set(key, val);
  }

  removeItem(key: string): void {
    this.calls.push({ op: 'remove', key });
    this.store.delete(key);
  }

  clear(): void {
    this.calls.push({ op: 'clear' });
    this.store.clear();
  }
}

function createMockWindow(storage: MockStorage) {
  const listeners = new Map<string, ListenerFn[]>();
  const location = {
    href: 'http://localhost:3000/app.html',
    pathname: '/app.html',
    search: '',
    hash: '',
    assign(url: string) {
      this.href = url;
      this.pathname = url.split('?')[0].split('#')[0];
    },
    replace(url: string) {
      this.href = url;
      this.pathname = url.split('?')[0].split('#')[0];
    },
  };

  return {
    location,
    localStorage: storage,
    navigator: {
      clipboard: {
        writeText: async () => {},
      },
    },
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }),
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    requestAnimationFrame: (cb: () => void) => globalThis.setTimeout(cb, 0),
    addEventListener(type: string, fn: ListenerFn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type)!.push(fn);
    },
    removeEventListener(type: string, fn: ListenerFn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx !== -1) list.splice(idx, 1);
    },
    dispatchEvent(event: MockEvent) {
      const list = [...(listeners.get(event.type) ?? [])];
      for (const fn of list) fn(event);
      return !event.defaultPrevented;
    },
  };
}

// ---------------------------------------------------------------------------
// French-leak detection helper for EN mode
// ---------------------------------------------------------------------------

const FRENCH_LEAK_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'French accent', regex: /[àâäéèêëîïôöùûüçÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ]/ },
  { label: 'Euro sign', regex: /€/ },
  { label: 'Tableau de bord', regex: /\btableau\s+de\s+bord\b/i },
  { label: 'Déconnexion / Deconnexion', regex: /\bd[eé]connexion\b/i },
  { label: 'Rechercher', regex: /\brechercher\b/i },
  { label: 'Chargement', regex: /\bchargement\b/i },
  { label: 'Commerçant / Commercant', regex: /\bcommer[cç]ant/i },
  { label: 'Mon Commerce', regex: /\bmon\s+commerce\b/i },
  { label: 'Aujourd’hui / Aujourdhui', regex: /\baujourd['’]?hui\b/i },
  { label: 'Demain', regex: /\bdemain\b/i },
  { label: 'Bonjour', regex: /\bbonjour\b/i },
  { label: 'Aucun / Aucune', regex: /\baucune?\b/i },
  { label: 'Semaine', regex: /\bsemaine\b/i },
  { label: 'Heure par heure', regex: /\bheure\s+par\s+heure\b/i },
  { label: 'Mensuel / Annuel', regex: /\b(mensuel|annuel)\b/i },
  { label: 'Tarifs / Produit / Accueil', regex: /\b(tarifs|produit|produits|accueil)\b/i },
  { label: 'Se connecter / Créer un compte', regex: /\b(se\s+connecter|cr[eé]er\s+un\s+compte)\b/i },
  { label: 'Mois / Jours / Unités', regex: /\b(mois|jours|unit[eé]s)\b/i },
  { label: 'Français / Francais', regex: /\bfran[cç]ais\b/i },
  { label: 'Piétons / Pietons', regex: /\bpi[eé]tons?\b/i },
  { label: 'Clair / Sombre', regex: /\b(clair|sombre)\b/i },
  { label: 'Alertes', regex: /\balertes?\b/i },
  { label: 'En direct', regex: /\ben\s+direct\b/i },
  { label: 'Gaufres / Chocolat / Cidre', regex: /\b(gaufres?|chocolat|cidre)\b/i },
  { label: 'Sain / Stock bas', regex: /\b(sain|stock\s+bas)\b/i },
  { label: 'Copier / Copié', regex: /\bcopier\b/i },
  { label: 'Voir tout', regex: /\bvoir\s+tout\b/i },
  { label: 'Match', regex: /\bmatch\b/i },
  { label: 'DLUO', regex: /\bDLUO\b/ },
  { label: 'CA prévisionnel', regex: /\bCA\s+pr[eé]visionnel\b/i },
  { label: 'Affluence', regex: /\baffluence\b/i },
  { label: 'French determiner/preposition', regex: /\b(votre|vos|notre|nos|dans|avec|sans|chez|avant|pendant|chaque|gratuit|gratuite|matin|ouverture|fermeture|emplacement|commerces|engagement)\b/i },
];

function findFrenchLeak(rawText: string): string | null {
  // Allow legitimate English loanword "café" / "cafés" and "Français" when it is the explicit FR language option
  const sanitized = rawText
    .replace(/\bcaf[eé]s?\b/gi, 'cafe')
    .replace(/\bfran[cç]ais\s+or\s+english\b/gi, 'French or English');

  for (const { label, regex } of FRENCH_LEAK_PATTERNS) {
    if (regex.test(sanitized)) {
      return label;
    }
  }
  return null;
}

function collectVisibleTextSegments(
  root: MockElement,
  skipPredicate: (el: MockElement) => boolean = () => false,
): Array<{ tag: string; id: string; text: string }> {
  const segments: Array<{ tag: string; id: string; text: string }> = [];

  const walk = (el: MockElement) => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || skipPredicate(el)) {
      return;
    }

    const directText = el.childNodes
      .filter((n): n is MockTextNode => n instanceof MockTextNode)
      .map((n) => n.textContent.trim())
      .filter(Boolean)
      .join(' ');

    if (directText) {
      segments.push({ tag, id: el.id, text: directText });
    }

    const placeholder = el.getAttribute('placeholder');
    if (placeholder && placeholder.trim()) {
      segments.push({ tag: `${tag}[placeholder]`, id: el.id, text: placeholder.trim() });
    }

    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel && ariaLabel.trim()) {
      segments.push({ tag: `${tag}[aria-label]`, id: el.id, text: ariaLabel.trim() });
    }

    const titleAttr = el.getAttribute('title');
    if (titleAttr && titleAttr.trim()) {
      segments.push({ tag: `${tag}[title]`, id: el.id, text: titleAttr.trim() });
    }

    for (const child of el.children) {
      walk(child);
    }
  };

  walk(root);
  return segments;
}

// ---------------------------------------------------------------------------
// Localized Fixtures
// ---------------------------------------------------------------------------

function makeProducts(lang: 'fr' | 'en' = 'en') {
  if (lang === 'fr') {
    return [
      {
        id: 1,
        name: 'Chocolat Chaud Épicé',
        category: 'Boissons Chaudes',
        price: 6.5,
        cost: 1.8,
        stock: 42,
        threshold: 15,
        perishable: 1,
        expiry_date: '2026-11-18',
        sensitivity: 'Froid',
      },
      {
        id: 2,
        name: 'Gaufre de Liège Caramélisée',
        category: 'Pâtisserie',
        price: 5.0,
        cost: 1.2,
        stock: 12,
        threshold: 15,
        perishable: 1,
        expiry_date: '2026-11-18',
        sensitivity: 'Neutre',
      },
    ];
  }
  return [
    {
      id: 1,
      name: 'Spiced Hot Chocolate',
      category: 'Hot Drinks',
      price: 6.5,
      cost: 1.8,
      stock: 42,
      threshold: 15,
      perishable: 1,
      expiry_date: '2026-11-18',
      sensitivity: 'Cold',
    },
    {
      id: 2,
      name: 'Caramelized Liege Waffle',
      category: 'Pastry',
      price: 5.0,
      cost: 1.2,
      stock: 12,
      threshold: 15,
      perishable: 1,
      expiry_date: '2026-11-18',
      sensitivity: 'Neutral',
    },
  ];
}

function makeContext(lang: 'fr' | 'en' = 'en') {
  if (lang === 'fr') {
    return {
      merchant: {
        id: 'default',
        name: 'Beacon Hill Stand',
        owner_name: 'Camille',
        location: 'Boston Common - Tremont St',
        activity_type: 'Crêpes, Gaufres & Boissons Chaudes',
        instagram_handle: '@beaconhill_stand',
        onboarding_completed: 1,
      },
      weather: [
        { hour: 10, temp_c: -2, description: 'Froid sec et vent vif', condition_label: 'Froid Sec', condition: 'Froid Sec', icon: 'snow' },
        { hour: 14, temp_c: 0, description: 'Ciel couvert', condition_label: 'Couvert', condition: 'Couvert', icon: 'cloud' },
        { hour: 18, temp_c: -3, description: 'Averses de neige légère', condition_label: 'Neige Légère', condition: 'Neige Légère', icon: 'snow' },
      ],
      events: [
        {
          title: 'Soirée Match Celtics vs Raptors',
          name: 'Soirée Match Celtics vs Raptors',
          time: '19:30',
          location: 'TD Garden',
          impact: 'Forte affluence piétonne',
        },
      ],
      live_location: 'Boston Common - Tremont St',
      updated_at: '2026-11-17T10:00:00Z',
    };
  }

  return {
    merchant: {
      id: 'default',
      name: 'Beacon Hill Stand',
      owner_name: 'Camille',
      location: 'Boston Common - Tremont St',
      activity_type: 'Crepes, Waffles & Hot Drinks',
      instagram_handle: '@beaconhill_stand',
      onboarding_completed: 1,
    },
    weather: [
      { hour: 10, temp_c: -2, description: 'Dry cold with brisk wind', condition_label: 'Dry cold', condition: 'Dry cold', icon: 'snow' },
      { hour: 14, temp_c: 0, description: 'Overcast winter sky', condition_label: 'Overcast', condition: 'Overcast', icon: 'cloud' },
      { hour: 18, temp_c: -3, description: 'Light snow showers', condition_label: 'Light snow', condition: 'Light snow', icon: 'snow' },
    ],
    events: [
      {
        title: 'Celtics vs Raptors Game Night',
        name: 'Celtics vs Raptors Game Night',
        time: '19:30',
        location: 'TD Garden',
        impact: 'High pedestrian footfall',
      },
    ],
    live_location: 'Boston Common - Tremont St',
    updated_at: '2026-11-17T10:00:00Z',
  };
}

function makeCopilot(lang: 'fr' | 'en' = 'en') {
  const ctxData = makeContext(lang);
  if (lang === 'fr') {
    return {
      success: true,
      merchant: ctxData.merchant,
      forecast: {
        date: '2026-11-17',
        projected_revenue: 1480,
        baseline_revenue: 1120,
        boost_percentage: 32,
        pedestrian_footfall: 5900,
        dominant_weather: '-2°C Froid Sec',
        hourly_curve: [
          { hour: 10, label: '10h', projected_revenue: 118, pedestrian_traffic: 450, weather_condition: '-2°C Froid Sec', is_peak: false },
          { hour: 14, label: '14h', projected_revenue: 222, pedestrian_traffic: 900, weather_condition: '0°C Couvert', is_peak: false },
          { hour: 18, label: '18h', projected_revenue: 444, pedestrian_traffic: 1850, weather_condition: '-3°C Neige', is_peak: true },
          { hour: 20, label: '20h', projected_revenue: 193, pedestrian_traffic: 680, weather_condition: '-3°C Neige', is_peak: false },
        ],
      },
      brief: {
        generated_at: '08:15',
        headline: 'Soirée Celtics et froid sec : pic de demande attendu à 18h.',
        text: 'Préparez un stock renforcé de boissons chaudes pour les passants.',
        actions: {
          stock: 'Écouler Gaufre de Liège Caramélisée avant 17h.',
          hours: 'Renforcer la cadence entre 16h30 et 19h30.',
          promotion: 'Proposer un duo boisson chaude + gaufre.',
        },
        context_summary: {
          temperature: '-2°C (Froid Sec)',
          events: ['Soirée Match Celtics vs Raptors'],
          critical_stock: 'Gaufre de Liège Caramélisée (12 u.)',
        },
      },
      sos: {
        caption: 'Grand froid sur Boston Common : passez prendre un chocolat chaud !',
        optimal_time: '16:15',
        tone: 'warm',
        account: '@beaconhill_stand',
        location: 'Boston Common - Tremont St',
      },
      critical_perishables: [
        { id: 2, name: 'Gaufre de Liège Caramélisée', stock: 12, threshold: 15, expiry_date: '2026-11-18' },
      ],
    };
  }

  return {
    success: true,
    merchant: ctxData.merchant,
    forecast: {
      date: '2026-11-17',
      projected_revenue: 1480,
      baseline_revenue: 1120,
      boost_percentage: 32,
      pedestrian_footfall: 5900,
      dominant_weather: '-2°C Dry cold',
      hourly_curve: [
        // Intentionally pass legacy '10h' labels alongside numeric `hour` to verify dashboardView formats per active locale
        { hour: 10, label: '10h', projected_revenue: 118, pedestrian_traffic: 450, weather_condition: '-2°C Dry cold', is_peak: false },
        { hour: 14, label: '14h', projected_revenue: 222, pedestrian_traffic: 900, weather_condition: '0°C Overcast', is_peak: false },
        { hour: 18, label: '18h', projected_revenue: 444, pedestrian_traffic: 1850, weather_condition: '-3°C Light snow', is_peak: true },
        { hour: 20, label: '20h', projected_revenue: 193, pedestrian_traffic: 680, weather_condition: '-3°C Light snow', is_peak: false },
      ],
    },
    brief: {
      generated_at: '08:15',
      headline: 'Celtics game night and dry cold: peak demand expected at 6 PM.',
      text: 'Prepare extra hot beverage batches for foot traffic heading toward TD Garden.',
      actions: {
        stock: 'Spotlight Caramelized Liege Waffle before 5 PM.',
        hours: 'Boost counter staffing between 4:30 PM and 7:30 PM.',
        promotion: 'Offer a hot chocolate + waffle combo.',
      },
      context_summary: {
        temperature: '-2°C (Dry cold)',
        events: ['Celtics vs Raptors Game Night'],
        critical_stock: 'Caramelized Liege Waffle (12 u.)',
      },
    },
    sos: {
      caption: 'Crisp winter air on Boston Common: warm up with Spiced Hot Chocolate before tip-off!',
      optimal_time: '4:15 PM',
      tone: 'warm',
      account: '@beaconhill_stand',
      location: 'Boston Common - Tremont St',
    },
    critical_perishables: [
      { id: 2, name: 'Caramelized Liege Waffle', stock: 12, threshold: 15, expiry_date: '2026-11-18' },
    ],
  };
}

function createLocaleAwareMockApi(options: {
  productsByLang?: Record<'fr' | 'en', Array<Record<string, unknown>>>;
  emptyContext?: boolean;
} = {}) {
  const calls: Array<{ method: string; args: unknown[] }> = [];

  return {
    calls,
    async getMe() {
      calls.push({ method: 'getMe', args: [] });
      return {
        authenticated: true,
        user: { id: 1, email: 'camille@shopiq.test', owner_name: 'Camille' },
        merchant: makeContext('en').merchant,
        onboardingCompleted: true,
      };
    },
    async logout() {
      calls.push({ method: 'logout', args: [] });
      return { success: true };
    },
    async getOnboardingStatus() {
      calls.push({ method: 'getOnboardingStatus', args: [] });
      return {
        completed: true,
        merchant: makeContext('en').merchant,
      };
    },
    async getContext(date?: string, lang?: string) {
      calls.push({ method: 'getContext', args: [date, lang] });
      const activeLang = lang === 'en' ? 'en' : 'fr';
      const ctx = makeContext(activeLang);
      if (options.emptyContext) {
        return { ...ctx, weather: [], events: [] };
      }
      return ctx;
    },
    async getProducts() {
      calls.push({ method: 'getProducts', args: [] });
      if (options.productsByLang) {
        return options.productsByLang.en;
      }
      return makeProducts('en');
    },
    async createProduct(payload: Record<string, unknown>) {
      calls.push({ method: 'createProduct', args: [payload] });
      return { id: 99, ...payload };
    },
    async patchProduct(id: string | number, payload: Record<string, unknown>) {
      calls.push({ method: 'patchProduct', args: [id, payload] });
      return { id, ...payload };
    },
    async deleteProduct(id: string | number) {
      calls.push({ method: 'deleteProduct', args: [id] });
      return { success: true };
    },
    async generateCopilot(date?: string, lang?: string) {
      calls.push({ method: 'generateCopilot', args: [date, lang] });
      return makeCopilot(lang === 'en' ? 'en' : 'fr');
    },
    async getSales() {
      calls.push({ method: 'getSales', args: [] });
      return [];
    },
    async createDailySale(payload: Record<string, unknown>) {
      calls.push({ method: 'createDailySale', args: [payload] });
      return { success: true };
    },
    async importSalesBatch(records: unknown[]) {
      calls.push({ method: 'importSalesBatch', args: [records] });
      return { inserted: records.length };
    },
    async generateSocialPost(tone?: string, date?: string, lang?: string) {
      calls.push({ method: 'generateSocialPost', args: [tone, date, lang] });
      const activeLang = lang === 'en' ? 'en' : 'fr';
      return { merchant: makeContext(activeLang).merchant, sos: makeCopilot(activeLang).sos };
    },
    async getChatStatus() {
      calls.push({ method: 'getChatStatus', args: [] });
      return {
        hasServerApiKey: false,
        keySource: 'none',
        provider: 'gemini',
        defaultModel: 'gemini-3-flash-preview',
        mcpToolsCount: 6,
      };
    },
    async saveChatConfig(apiKey: string, provider: string) {
      calls.push({ method: 'saveChatConfig', args: [apiKey, provider] });
      return { success: true, provider };
    },
    async sendChatMessage(payload: Record<string, unknown>) {
      calls.push({ method: 'sendChatMessage', args: [payload] });
      return { reply: 'AI test reply', toolCalls: [] };
    },
    async updateMerchant(payload: Record<string, unknown>) {
      calls.push({ method: 'updateMerchant', args: [payload] });
      return { success: true, merchant: { ...makeContext('en').merchant, ...payload } };
    },
  };
}

let savedDocument: unknown;
let savedWindow: unknown;
let savedLocalStorage: unknown;

beforeEach(() => {
  savedDocument = (globalThis as Record<string, unknown>).document;
  savedWindow = (globalThis as Record<string, unknown>).window;
  savedLocalStorage = (globalThis as Record<string, unknown>).localStorage;
});

afterEach(() => {
  if (savedDocument === undefined) delete (globalThis as Record<string, unknown>).document;
  else (globalThis as Record<string, unknown>).document = savedDocument;

  if (savedWindow === undefined) delete (globalThis as Record<string, unknown>).window;
  else (globalThis as Record<string, unknown>).window = savedWindow;

  if (savedLocalStorage === undefined) delete (globalThis as Record<string, unknown>).localStorage;
  else (globalThis as Record<string, unknown>).localStorage = savedLocalStorage;
});

function installGlobals(doc: MockDocument, win: ReturnType<typeof createMockWindow>, storage: MockStorage): void {
  (globalThis as Record<string, unknown>).document = doc;
  (globalThis as Record<string, unknown>).window = win;
  (globalThis as Record<string, unknown>).localStorage = storage;
}

// ---------------------------------------------------------------------------
// 1. Contract Tests (`reads` interfaces)
// ---------------------------------------------------------------------------

test('contract(reads): api.getContext(date, lang) sends lang query parameter for both fr and en', async () => {
  const urls: string[] = [];
  const client = createApiClient('', async (url: string | URL | Request) => {
    urls.push(String(url));
    return new Response(JSON.stringify({ weather: [], events: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  });

  await client.getContext('2026-11-17', 'en');
  await client.getContext('2026-11-17', 'fr');

  assert.equal(urls[0], '/api/context?date=2026-11-17&lang=en');
  assert.equal(urls[1], '/api/context?date=2026-11-17&lang=fr');
});

test('contract(reads): i18n.js setLocale and t switch cleanly between fr and en', () => {
  const storage = new MockStorage();
  const doc = new MockDocument();
  setLocale('en', { storage, document: doc });

  assert.equal(doc.documentElement.lang, 'en');
  assert.equal(t('shell.logout', {}, 'en'), 'Log out');
  assert.equal(t('shell.logout', {}, 'fr'), 'Déconnexion');
  assert.equal(t('dashboard.chartModeHourly', {}, 'en'), 'Hour by hour');
});

// ---------------------------------------------------------------------------
// 2. app.html & public/js/appShell.js i18n Tests
// ---------------------------------------------------------------------------

test('app.html: #logoutBtn uses data-i18n="shell.logout"', () => {
  const doc = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  const logoutBtn = doc.getElementById('logoutBtn');

  assert.equal(logoutBtn !== null, true, '#logoutBtn must exist in app.html');
  assert.equal(
    logoutBtn?.getAttribute('data-i18n'),
    'shell.logout',
    '#logoutBtn must carry data-i18n="shell.logout"'
  );
});

test('app.html: applying EN locale translates #logoutBtn and leaves zero French leaks in static shell chrome', () => {
  const storage = new MockStorage({ shopiq_lang: 'en' });
  const doc = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  setLocale('en', { storage, document: doc });

  const logoutBtn = doc.getElementById('logoutBtn');
  assert.equal(logoutBtn?.textContent.trim(), 'Log out');

  // Inspect static shell outside view mount containers and FR language button
  const segments = collectVisibleTextSegments(doc.body, (el) => {
    if (el.id.startsWith('view-')) return true;
    if (el.classList.contains('lang-switch-btn') && el.getAttribute('data-lang') === 'fr') return true;
    return false;
  });

  for (const seg of segments) {
    const leak = findFrenchLeak(seg.text);
    assert.equal(
      leak,
      null,
      `app.html element <${seg.tag}${seg.id ? `#${seg.id}` : ''}> leaked French (${leak}) in EN mode: "${seg.text}"`
    );
  }
});

test('appShell: initAppShell passes active locale "en" to api.getContext(date, lang) on initial load', async () => {
  const { initAppShell } = await import(APP_SHELL_PATH);
  const storage = new MockStorage({ shopiq_lang: 'en' });
  const win = createMockWindow(storage);
  const doc = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  installGlobals(doc, win, storage);

  const api = createLocaleAwareMockApi();
  await initAppShell({ document: doc, window: win, api, storage, navigate: () => {} });

  const contextCalls = api.calls.filter((c) => c.method === 'getContext');
  assert.equal(contextCalls.length >= 1, true, 'initAppShell must call api.getContext on initial load');
  assert.equal(
    contextCalls[0].args[1],
    'en',
    'initAppShell must pass active locale "en" as second argument to api.getContext(date, lang)'
  );
});

test('appShell: initAppShell passes active locale "fr" to api.getContext(date, lang) on initial load', async () => {
  const { initAppShell } = await import(APP_SHELL_PATH);
  const storage = new MockStorage({ shopiq_lang: 'fr' });
  const win = createMockWindow(storage);
  const doc = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  installGlobals(doc, win, storage);

  const api = createLocaleAwareMockApi();
  await initAppShell({ document: doc, window: win, api, storage, navigate: () => {} });

  const contextCalls = api.calls.filter((c) => c.method === 'getContext');
  assert.equal(contextCalls.length >= 1, true, 'initAppShell must call api.getContext on initial load');
  assert.equal(
    contextCalls[0].args[1],
    'fr',
    'initAppShell must pass active locale "fr" as second argument to api.getContext(date, lang)'
  );
});

test('appShell: switching FR -> EN refetches api.getContext with "en" and updates topbar and context popover immediately', async () => {
  const { initAppShell } = await import(APP_SHELL_PATH);
  const storage = new MockStorage({ shopiq_lang: 'fr' });
  const win = createMockWindow(storage);
  const doc = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  installGlobals(doc, win, storage);

  const api = createLocaleAwareMockApi();
  await initAppShell({ document: doc, window: win, api, storage, navigate: () => {} });

  assert.equal(
    doc.body.textContent.includes('Soirée Match Celtics vs Raptors'),
    true,
    'Initial FR load should render French event title in topbar/popover'
  );

  const initialContextCount = api.calls.filter((c) => c.method === 'getContext').length;
  const enBtn = doc.querySelector('.lang-switch-btn[data-lang="en"]');
  assert.equal(enBtn !== null, true, 'An EN language switch button must be available in appShell');
  enBtn!.click();

  await new Promise((r) => setTimeout(r, 25));

  const contextCalls = api.calls.filter((c) => c.method === 'getContext');
  assert.equal(
    contextCalls.length > initialContextCount,
    true,
    'Switching FR -> EN must refetch /api/context'
  );
  assert.equal(
    contextCalls[contextCalls.length - 1].args[1],
    'en',
    'Refetched api.getContext must receive "en" locale'
  );
  assert.equal(
    doc.body.textContent.includes('Celtics vs Raptors Game Night'),
    true,
    'Topbar/popover must immediately display newly fetched EN event title'
  );
  assert.equal(
    doc.body.textContent.includes('Soirée Match Celtics vs Raptors'),
    false,
    'Stale FR event title must be cleared from topbar/popover after switching to EN'
  );
});

test('appShell: switching EN -> FR refetches api.getContext with "fr" and updates topbar and context popover immediately', async () => {
  const { initAppShell } = await import(APP_SHELL_PATH);
  const storage = new MockStorage({ shopiq_lang: 'en' });
  const win = createMockWindow(storage);
  const doc = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  installGlobals(doc, win, storage);

  const api = createLocaleAwareMockApi();
  await initAppShell({ document: doc, window: win, api, storage, navigate: () => {} });

  const initialContextCount = api.calls.filter((c) => c.method === 'getContext').length;
  const frBtn = doc.querySelector('.lang-switch-btn[data-lang="fr"]');
  assert.equal(frBtn !== null, true, 'An FR language switch button must be available in appShell');
  frBtn!.click();

  await new Promise((r) => setTimeout(r, 25));

  const contextCalls = api.calls.filter((c) => c.method === 'getContext');
  assert.equal(
    contextCalls.length > initialContextCount,
    true,
    'Switching EN -> FR must refetch /api/context'
  );
  assert.equal(
    contextCalls[contextCalls.length - 1].args[1],
    'fr',
    'Refetched api.getContext must receive "fr" locale'
  );
  assert.equal(
    doc.body.textContent.includes('Soirée Match Celtics vs Raptors'),
    true,
    'Topbar/popover must immediately display newly fetched FR event title'
  );
});

test('appShell: formats context popover weather hours as "10:00" in EN and "10h" in FR', async () => {
  const { initAppShell } = await import(APP_SHELL_PATH);

  // EN mode
  const enStorage = new MockStorage({ shopiq_lang: 'en' });
  const enWin = createMockWindow(enStorage);
  const enDoc = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  installGlobals(enDoc, enWin, enStorage);

  await initAppShell({
    document: enDoc,
    window: enWin,
    api: createLocaleAwareMockApi(),
    storage: enStorage,
    navigate: () => {},
  });

  const enPopover = enDoc.querySelector('#contextPopover, [id*="contextPopover" i], [id*="context" i][role="dialog"]');
  const enText = enPopover ? enPopover.textContent : enDoc.body.textContent;
  assert.equal(enText.includes('10:00'), true, 'EN context popover must format hour 10 as "10:00"');
  assert.equal(/\b10h\b/.test(enText), false, 'EN context popover must not format hour 10 as "10h"');

  // FR mode
  const frStorage = new MockStorage({ shopiq_lang: 'fr' });
  const frWin = createMockWindow(frStorage);
  const frDoc = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  installGlobals(frDoc, frWin, frStorage);

  await initAppShell({
    document: frDoc,
    window: frWin,
    api: createLocaleAwareMockApi(),
    storage: frStorage,
    navigate: () => {},
  });

  const frPopover = frDoc.querySelector('#contextPopover, [id*="contextPopover" i], [id*="context" i][role="dialog"]');
  const frText = frPopover ? frPopover.textContent : frDoc.body.textContent;
  assert.equal(/\b10h\b/.test(frText), true, 'FR context popover must format hour 10 as "10h"');
  assert.equal(frText.includes('10:00'), false, 'FR context popover must not format hour 10 as "10:00"');
});

test('appShell: topbar, popovers, and fallbacks contain zero French words or accents in EN mode', async () => {
  const { initAppShell } = await import(APP_SHELL_PATH);
  const storage = new MockStorage({ shopiq_lang: 'en' });
  const win = createMockWindow(storage);
  const doc = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  installGlobals(doc, win, storage);

  const api = createLocaleAwareMockApi({ emptyContext: true });
  await initAppShell({ document: doc, window: win, api, storage, navigate: () => {} });

  const segments = collectVisibleTextSegments(doc.body, (el) => {
    if (el.id.startsWith('view-')) return true;
    if (el.classList.contains('lang-switch-btn') && el.getAttribute('data-lang') === 'fr') return true;
    return false;
  });

  for (const seg of segments) {
    const leak = findFrenchLeak(seg.text);
    assert.equal(
      leak,
      null,
      `Shell chrome <${seg.tag}${seg.id ? `#${seg.id}` : ''}> leaked French (${leak}) in EN mode: "${seg.text}"`
    );
  }
});

// ---------------------------------------------------------------------------
// 3. public/js/views/dashboardView.js i18n Tests
// ---------------------------------------------------------------------------

test('dashboardView: formats hourly curve hours as "10:00" / "18:00" in EN mode without "10h" leaks', async () => {
  const { mountDashboardView } = await import(DASHBOARD_VIEW_PATH);
  const storage = new MockStorage({ shopiq_lang: 'en' });
  const win = createMockWindow(storage);
  const doc = new MockDocument();
  const container = doc.createElement('section');
  doc.body.appendChild(container);
  installGlobals(doc, win, storage);
  setLocale('en', { storage, document: doc });

  const copilot = makeCopilot('en');
  const context = makeContext('en');
  const products = makeProducts('en');
  const ctx = {
    api: createLocaleAwareMockApi(),
    merchant: context.merchant,
    context,
    products,
    copilot,
    getState: () => ({
      merchant: context.merchant,
      context,
      products,
      copilot,
      locale: 'en',
    }),
    navigateTo: () => {},
  };

  mountDashboardView(container, ctx);

  const text = container.textContent;
  assert.equal(text.includes('10:00'), true, 'EN hourly chart must display "10:00"');
  assert.equal(text.includes('18:00'), true, 'EN hourly chart must display "18:00"');
  assert.equal(/\b(10h|14h|18h|20h)\b/.test(text), false, 'EN hourly chart must not display French "10h"/"18h" labels');
});

test('dashboardView: formats hourly curve hours as "10h" / "18h" in FR mode', async () => {
  const { mountDashboardView } = await import(DASHBOARD_VIEW_PATH);
  const storage = new MockStorage({ shopiq_lang: 'fr' });
  const win = createMockWindow(storage);
  const doc = new MockDocument();
  const container = doc.createElement('section');
  doc.body.appendChild(container);
  installGlobals(doc, win, storage);
  setLocale('fr', { storage, document: doc });

  const copilot = makeCopilot('fr');
  const context = makeContext('fr');
  const products = makeProducts('fr');
  const ctx = {
    api: createLocaleAwareMockApi(),
    merchant: context.merchant,
    context,
    products,
    copilot,
    getState: () => ({
      merchant: context.merchant,
      context,
      products,
      copilot,
      locale: 'fr',
    }),
    navigateTo: () => {},
  };

  mountDashboardView(container, ctx);

  const text = container.textContent;
  assert.equal(/\b10h\b/.test(text), true, 'FR hourly chart must display "10h"');
  assert.equal(/\b18h\b/.test(text), true, 'FR hourly chart must display "18h"');
});

test('dashboardView: renders English weekday labels in Weekly chart mode with zero French weekday leaks', async () => {
  const { mountDashboardView } = await import(DASHBOARD_VIEW_PATH);
  const storage = new MockStorage({ shopiq_lang: 'en' });
  const win = createMockWindow(storage);
  const doc = new MockDocument();
  const container = doc.createElement('section');
  doc.body.appendChild(container);
  installGlobals(doc, win, storage);
  setLocale('en', { storage, document: doc });

  const copilot = makeCopilot('en');
  const context = makeContext('en');
  const products = makeProducts('en');
  const ctx = {
    api: createLocaleAwareMockApi(),
    merchant: context.merchant,
    context,
    products,
    copilot,
    getState: () => ({
      merchant: context.merchant,
      context,
      products,
      copilot,
      locale: 'en',
    }),
    navigateTo: () => {},
  };

  mountDashboardView(container, ctx);

  const weekBtn = container.querySelectorAll('button').find((b) => /Weekly/i.test(b.textContent));
  assert.equal(weekBtn !== undefined, true, 'Dashboard must render a "Weekly" chart mode button in EN');
  weekBtn!.click();

  const weekText = container.textContent;
  assert.equal(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/.test(weekText), true, 'Weekly chart in EN must use English weekday labels');
  assert.equal(/\b(Lun|Mar|Mer|Jeu|Ven|Sam|Dim)\b/.test(weekText), false, 'Weekly chart in EN must not contain French weekday labels');
});

test('dashboardView: displays zero French words or accents across rendered dashboard in EN mode', async () => {
  const { mountDashboardView } = await import(DASHBOARD_VIEW_PATH);
  const storage = new MockStorage({ shopiq_lang: 'en' });
  const win = createMockWindow(storage);
  const doc = new MockDocument();
  const container = doc.createElement('section');
  doc.body.appendChild(container);
  installGlobals(doc, win, storage);
  setLocale('en', { storage, document: doc });

  const copilot = makeCopilot('en');
  const context = makeContext('en');
  const products = makeProducts('en');
  const ctx = {
    api: createLocaleAwareMockApi(),
    merchant: context.merchant,
    context,
    products,
    copilot,
    getState: () => ({
      merchant: context.merchant,
      context,
      products,
      copilot,
      locale: 'en',
    }),
    navigateTo: () => {},
  };

  mountDashboardView(container, ctx);

  const segments = collectVisibleTextSegments(container);
  for (const seg of segments) {
    const leak = findFrenchLeak(seg.text);
    assert.equal(
      leak,
      null,
      `dashboardView <${seg.tag}${seg.id ? `#${seg.id}` : ''}> leaked French (${leak}) in EN mode: "${seg.text}"`
    );
  }
});

test('dashboardView: displays zero French words or accents in EN empty/fallback state when copilot is null', async () => {
  const { mountDashboardView } = await import(DASHBOARD_VIEW_PATH);
  const storage = new MockStorage({ shopiq_lang: 'en' });
  const win = createMockWindow(storage);
  const doc = new MockDocument();
  const container = doc.createElement('section');
  doc.body.appendChild(container);
  installGlobals(doc, win, storage);
  setLocale('en', { storage, document: doc });

  const context = makeContext('en');
  const ctx = {
    api: createLocaleAwareMockApi(),
    merchant: context.merchant,
    context,
    products: [],
    copilot: null,
    getState: () => ({
      merchant: context.merchant,
      context,
      products: [],
      copilot: null,
      locale: 'en',
    }),
    navigateTo: () => {},
  };

  mountDashboardView(container, ctx);

  const segments = collectVisibleTextSegments(container);
  for (const seg of segments) {
    const leak = findFrenchLeak(seg.text);
    assert.equal(
      leak,
      null,
      `dashboardView empty fallback <${seg.tag}> leaked French (${leak}) in EN mode: "${seg.text}"`
    );
  }
});

// ---------------------------------------------------------------------------
// 4. index.html & public/js/landing.js i18n Tests
// ---------------------------------------------------------------------------

test('index.html: includes FR and EN language switcher buttons', () => {
  const doc = MockDocument.fromHtml(fs.readFileSync(INDEX_HTML_PATH, 'utf8'));
  const frBtn = doc.querySelector('.lang-switch-btn[data-lang="fr"]');
  const enBtn = doc.querySelector('.lang-switch-btn[data-lang="en"]');

  assert.equal(frBtn !== null, true, 'index.html must include .lang-switch-btn[data-lang="fr"]');
  assert.equal(enBtn !== null, true, 'index.html must include .lang-switch-btn[data-lang="en"]');
});

test('index.html & landing.js: switching to EN translates every visible text element on landing page with zero French leaks', async () => {
  const { initLandingPage } = await import(LANDING_JS_PATH);
  const storage = new MockStorage({ shopiq_lang: 'fr' });
  const win = createMockWindow(storage);
  const doc = MockDocument.fromHtml(fs.readFileSync(INDEX_HTML_PATH, 'utf8'));
  installGlobals(doc, win, storage);

  initLandingPage({
    document: doc,
    clipboard: { writeText: async () => {} },
    storage,
  });

  const enBtn = doc.querySelector('.lang-switch-btn[data-lang="en"]');
  assert.equal(enBtn !== null, true, 'index.html must provide an EN language switcher button');
  enBtn!.click();

  assert.equal(doc.documentElement.lang, 'en', 'Clicking EN language switcher must set documentElement.lang="en"');

  const segments = collectVisibleTextSegments(doc.body, (el) => {
    return el.classList.contains('lang-switch-btn') && el.getAttribute('data-lang') === 'fr';
  });

  for (const seg of segments) {
    const leak = findFrenchLeak(seg.text);
    assert.equal(
      leak,
      null,
      `Landing element <${seg.tag}${seg.id ? `#${seg.id}` : ''}> leaked French (${leak}) in EN mode: "${seg.text}"`
    );
  }
});

test('index.html & landing.js: day switcher updates all day-rhythm elements in English when EN locale is active', async () => {
  const { initLandingPage } = await import(LANDING_JS_PATH);
  const storage = new MockStorage({ shopiq_lang: 'en' });
  const win = createMockWindow(storage);
  const doc = MockDocument.fromHtml(fs.readFileSync(INDEX_HTML_PATH, 'utf8'));
  installGlobals(doc, win, storage);

  initLandingPage({
    document: doc,
    clipboard: { writeText: async () => {} },
    storage,
  });

  const dayTabs = doc.querySelectorAll('[data-day-tab]');
  assert.equal(dayTabs.length >= 2, true, 'index.html must have at least 2 [data-day-tab] buttons');

  for (const tab of dayTabs) {
    tab.click();
    const dayRegionIds = ['dayTitle', 'dayDesc', 'dayBullets', 'dayCardHeading', 'dayCardBadge', 'dayCardRows'];
    for (const id of dayRegionIds) {
      const el = doc.getElementById(id);
      assert.equal(el !== null, true, `#${id} must exist in index.html`);
      const text = el!.textContent.trim();
      assert.equal(text.length > 0, true, `#${id} must be populated on tab click`);
      const leak = findFrenchLeak(text);
      assert.equal(
        leak,
        null,
        `Landing day switcher tab="${tab.getAttribute('data-day-tab')}" #${id} leaked French (${leak}): "${text}"`
      );
    }
  }
});

test('index.html & landing.js: billing toggle displays USD ($29 / $23) and English period text when EN locale is active', async () => {
  const { initLandingPage } = await import(LANDING_JS_PATH);
  const storage = new MockStorage({ shopiq_lang: 'en' });
  const win = createMockWindow(storage);
  const doc = MockDocument.fromHtml(fs.readFileSync(INDEX_HTML_PATH, 'utf8'));
  installGlobals(doc, win, storage);

  initLandingPage({
    document: doc,
    clipboard: { writeText: async () => {} },
    storage,
  });

  const billingBtns = doc.querySelectorAll('[data-billing]');
  const annualBtn = billingBtns.find((b) => /annu|year/i.test(b.getAttribute('data-billing') ?? ''));
  const monthlyBtn = billingBtns.find((b) => /mens|month/i.test(b.getAttribute('data-billing') ?? ''));
  assert.equal(annualBtn !== undefined && monthlyBtn !== undefined, true, 'Monthly and annual billing buttons must exist');

  const proPriceValue = doc.getElementById('proPriceValue');
  const proPricePeriod = doc.getElementById('proPricePeriod');
  assert.equal(proPriceValue !== null && proPricePeriod !== null, true, '#proPriceValue and #proPricePeriod must exist');

  annualBtn!.click();
  assert.equal(proPriceValue!.textContent.includes('$23'), true, 'EN annual price must be $23');
  assert.equal(findFrenchLeak(proPricePeriod!.textContent), null, 'EN annual period must not leak French');

  monthlyBtn!.click();
  assert.equal(proPriceValue!.textContent.includes('$29'), true, 'EN monthly price must be $29');
  assert.equal(findFrenchLeak(proPricePeriod!.textContent), null, 'EN monthly period must not leak French');
});
