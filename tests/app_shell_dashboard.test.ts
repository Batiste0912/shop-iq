import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createApiClient } from '../public/js/api.js';

const WORKTREE_ROOT = path.resolve(import.meta.dirname, '..');
const APP_HTML_PATH = path.join(WORKTREE_ROOT, 'app.html');
const APP_CSS_PATH = path.join(WORKTREE_ROOT, 'public', 'styles', 'app.css');
const TOKENS_CSS_PATH = path.join(WORKTREE_ROOT, 'public', 'styles', 'tokens.css');
const FONT_PATH = path.join(WORKTREE_ROOT, 'public', 'fonts', 'sailors-slant.ttf');

const APP_SHELL_PATH = '../public/js/appShell.js';
const DASHBOARD_VIEW_PATH = '../public/js/views/dashboardView.js';
const CATALOG_VIEW_PATH = '../public/js/views/catalogView.js';
const SALES_VIEW_PATH = '../public/js/views/salesView.js';
const SOCIAL_VIEW_PATH = '../public/js/views/socialView.js';
const COPILOT_VIEW_PATH = '../public/js/views/copilotView.js';
const SETTINGS_VIEW_PATH = '../public/js/views/settingsView.js';
const RENDER_REAL_UI_PATH = '../src/ui/renderRealUI.ts';

// ---------------------------------------------------------------------------
// Lightweight Mock DOM (no jsdom)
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

function toCamelCase(kebab: string): string {
  return kebab.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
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
      .map((n) => (n instanceof MockTextNode ? n.textContent : n.textContent))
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

  // Handle :not(...)
  const notMatches: string[] = [];
  rest = rest.replace(/:not\(([^)]+)\)/g, (_m, inner: string) => {
    notMatches.push(inner);
    return '';
  });

  for (const inner of notMatches) {
    if (matchesSimpleCompound(el, inner)) return false;
  }

  // Handle pseudo-classes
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

  // Extract attribute selectors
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

  // Extract tag, #id, .class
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
  documentElement: MockElement;
  head: MockElement;
  body: MockElement;
  private listeners: Map<string, ListenerFn[]>;

  constructor() {
    this.documentElement = new MockElement('html', {}, this);
    this.head = new MockElement('head', {}, this);
    this.body = new MockElement('body', {}, this);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
    this.listeners = new Map();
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
// Realistic Boston Fixtures
// ---------------------------------------------------------------------------

function makeSampleProducts(count = 3) {
  const catalog = [
    {
      id: 1,
      name: 'Chocolat Chaud Épicé',
      category: 'Boissons Chaudes',
      price: 6.5,
      cost: 1.8,
      stock: 42,
      threshold: 15,
      perishable: 1,
      expiry_date: '2026-11-24',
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
      expiry_date: '2026-11-24',
      sensitivity: 'Neutre',
    },
    {
      id: 3,
      name: 'Cidre Chaud aux Épices',
      category: 'Boissons Chaudes',
      price: 5.5,
      cost: 1.3,
      stock: 60,
      threshold: 10,
      perishable: 1,
      expiry_date: '2026-11-26',
      sensitivity: 'Froid',
    },
    {
      id: 4,
      name: 'Brioche Fleur d’Oranger',
      category: 'Viennoiserie',
      price: 4.8,
      cost: 1.1,
      stock: 8,
      threshold: 12,
      perishable: 1,
      expiry_date: '2026-11-24',
      sensitivity: 'Neutre',
    },
    {
      id: 5,
      name: 'Café Espresso Boston',
      category: 'Boissons Chaudes',
      price: 3.8,
      cost: 0.7,
      stock: 95,
      threshold: 20,
      perishable: 0,
      expiry_date: null,
      sensitivity: 'Froid',
    },
    {
      id: 6,
      name: 'Cookie Pécan Érable',
      category: 'Snacks Sucrés',
      price: 4.2,
      cost: 0.9,
      stock: 28,
      threshold: 10,
      perishable: 1,
      expiry_date: '2026-11-27',
      sensitivity: 'Neutre',
    },
    {
      id: 7,
      name: 'Thé Chai Latte',
      category: 'Boissons Chaudes',
      price: 5.2,
      cost: 1.0,
      stock: 34,
      threshold: 10,
      perishable: 0,
      expiry_date: null,
      sensitivity: 'Froid',
    },
    {
      id: 8,
      name: 'Bonnet Laine Beacon',
      category: 'Merchandise',
      price: 22.0,
      cost: 7.0,
      stock: 19,
      threshold: 5,
      perishable: 0,
      expiry_date: null,
      sensitivity: 'Froid',
    },
  ];
  return catalog.slice(0, count);
}

function makeSampleContext() {
  return {
    merchant: {
      id: 'default',
      name: 'Le Chalet Beacon Hill',
      location: 'Boston Common - Tremont St',
      activity_type: 'Crêpes & Boissons Chaudes',
      instagram_handle: '@chalet_beaconhill',
      onboarding_completed: 1,
    },
    weather: [
      { hour: 10, temp_c: -2, condition: 'Froid Sec', icon: 'snow' },
      { hour: 14, temp_c: 0, condition: 'Couvert', icon: 'cloud' },
      { hour: 18, temp_c: -3, condition: 'Neige Légère', icon: 'snow' },
    ],
    events: [
      {
        title: 'Match Boston Celtics vs Heat',
        name: 'Match Boston Celtics vs Heat',
        time: '19:00',
        location: 'TD Garden',
        impact: 'Forte affluence piétonne',
      },
    ],
    live_location: 'Boston Common - Tremont St',
    updated_at: '2026-11-23T10:00:00Z',
  };
}

function makeSampleCopilot(overrides: { headline?: string; revenue?: number } = {}) {
  const revenue = overrides.revenue ?? 1480;
  return {
    success: true,
    merchant: makeSampleContext().merchant,
    forecast: {
      date: '2026-11-23',
      projected_revenue: revenue,
      baseline_revenue: 1120,
      boost_percentage: 32,
      pedestrian_footfall: 5900,
      dominant_weather: '-2°C Froid Sec',
      hourly_curve: [
        { hour: 10, label: '10h', projected_revenue: 118, pedestrian_traffic: 450, weather_condition: '-2°C Froid Sec', is_peak: false },
        { hour: 12, label: '12h', projected_revenue: 207, pedestrian_traffic: 820, weather_condition: '-1°C Froid Sec', is_peak: false },
        { hour: 14, label: '14h', projected_revenue: 222, pedestrian_traffic: 900, weather_condition: '0°C Couvert', is_peak: false },
        { hour: 16, label: '16h', projected_revenue: 296, pedestrian_traffic: 1200, weather_condition: '-1°C Couvert', is_peak: false },
        { hour: 18, label: '18h', projected_revenue: 444, pedestrian_traffic: 1850, weather_condition: '-3°C Neige', is_peak: true },
        { hour: 20, label: '20h', projected_revenue: 193, pedestrian_traffic: 680, weather_condition: '-3°C Neige', is_peak: false },
      ],
    },
    brief: {
      generated_at: '08h15',
      headline: overrides.headline ?? 'Soirée Celtics & froid sec : pic de demande attendu à 18h sur Boston Common.',
      text: 'Bonjour Le Chalet Beacon Hill. Avec -2°C et le match des Celtics, préparez un stock renforcé de boissons chaudes.',
      actions: {
        stock: 'Écouler Gaufre de Liège Caramélisée en priorité DLUO avant 17h.',
        hours: 'Renforcer la cadence entre 16h30 et 19h30.',
        promotion: 'Proposer un duo Chocolat Chaud + Gaufre avant le coup d’envoi.',
      },
      context_summary: {
        temperature: '-2°C (Froid Sec)',
        events: ['Match Boston Celtics vs Heat'],
        critical_stock: 'Gaufre de Liège Caramélisée (12 unités)',
      },
    },
    sos: {
      caption: 'Grand froid sur Boston Common ? Passez au Chalet Beacon Hill pour un Chocolat Chaud Épicé avant le match des Celtics ! #BostonCommon #Celtics',
      optimal_time: '16:15',
      tone: 'warm',
      account: '@chalet_beaconhill',
      location: 'Boston Common - Tremont St',
    },
    critical_perishables: [
      { id: 2, name: 'Gaufre de Liège Caramélisée', stock: 12, threshold: 15, expiry_date: '2026-11-24' },
    ],
  };
}

function createMockApi(options: {
  onboardingCompleted?: boolean;
  products?: Array<Record<string, unknown>>;
  context?: Record<string, unknown>;
  copilot?: Record<string, unknown>;
  generateCopilotFactory?: (date?: string) => Record<string, unknown>;
} = {}) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const completed = options.onboardingCompleted ?? true;
  const products = options.products ?? makeSampleProducts(3);
  const context = options.context ?? makeSampleContext();
  const copilot = options.copilot ?? makeSampleCopilot();

  return {
    calls,
    async getOnboardingStatus() {
      calls.push({ method: 'getOnboardingStatus', args: [] });
      return {
        completed,
        merchant: completed ? (context as { merchant: unknown }).merchant : null,
      };
    },
    async getContext(date?: string) {
      calls.push({ method: 'getContext', args: [date] });
      return context;
    },
    async getProducts() {
      calls.push({ method: 'getProducts', args: [] });
      return products;
    },
    async generateCopilot(date?: string) {
      calls.push({ method: 'generateCopilot', args: [date] });
      return options.generateCopilotFactory ? options.generateCopilotFactory(date) : copilot;
    },
    async createProduct(payload: Record<string, unknown>) {
      calls.push({ method: 'createProduct', args: [payload] });
      return { id: 99, ...payload };
    },
    async deleteProduct(id: string | number) {
      calls.push({ method: 'deleteProduct', args: [id] });
      return { success: true };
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
    async generateSocialPost(tone?: string, date?: string) {
      calls.push({ method: 'generateSocialPost', args: [tone, date] });
      return { merchant: (context as { merchant: unknown }).merchant, sos: (copilot as { sos: unknown }).sos };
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
      return { reply: 'Réponse test IA', toolCalls: [] };
    },
    async updateMerchant(payload: Record<string, unknown>) {
      calls.push({ method: 'updateMerchant', args: [payload] });
      return { success: true, merchant: { ...(context as { merchant: Record<string, unknown> }).merchant, ...payload } };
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

function isElementVisible(el: MockElement | null): boolean {
  if (!el) return false;
  if (el.hidden || el.hasAttribute('hidden')) return false;
  if (el.classList.contains('is-hidden') || el.classList.contains('hidden')) return false;
  if (el.style.display === 'none') return false;
  return true;
}

// ---------------------------------------------------------------------------
// 1. Consumed `reads` interface contract tests
// ---------------------------------------------------------------------------

test('reads contract: tokens.css defines ShopIQ theme/sidebar tokens and sailors-slant.ttf is non-empty', () => {
  assert.strictEqual(fs.existsSync(TOKENS_CSS_PATH), true, 'public/styles/tokens.css must exist');
  const tokensCss = fs.readFileSync(TOKENS_CSS_PATH, 'utf8');
  assert.ok(tokensCss.includes('--bg-canvas'), 'tokens.css must define --bg-canvas');
  assert.ok(tokensCss.includes('--color-marine'), 'tokens.css must define --color-marine');
  assert.ok(tokensCss.includes('--color-patine'), 'tokens.css must define --color-patine');
  assert.ok(tokensCss.includes('--color-brique'), 'tokens.css must define --color-brique');
  assert.ok(tokensCss.includes('[data-theme="dark"]'), 'tokens.css must define dark theme tokens');
  assert.ok(tokensCss.includes('[data-sidebar="marine"]'), 'tokens.css must define marine sidebar tokens');

  assert.strictEqual(fs.existsSync(FONT_PATH), true, 'public/fonts/sailors-slant.ttf must exist');
  assert.ok(fs.statSync(FONT_PATH).size > 0, 'sailors-slant.ttf must be non-empty');
});

test('reads contract: public/js/api.js provides getOnboardingStatus, getContext, getProducts, and generateCopilot', async () => {
  const requests: Array<{ url: string; method: string; body?: string }> = [];
  const client = createApiClient('', async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({
      url: String(url),
      method: String(init?.method ?? 'GET').toUpperCase(),
      body: typeof init?.body === 'string' ? init.body : undefined,
    });
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  });

  await client.getOnboardingStatus();
  await client.getContext('2026-11-23');
  await client.getProducts();
  await client.generateCopilot('2026-11-23');

  assert.strictEqual(requests[0].method, 'GET');
  assert.strictEqual(requests[0].url, '/api/onboarding/status');
  assert.strictEqual(requests[1].method, 'GET');
  assert.strictEqual(requests[1].url, '/api/context?date=2026-11-23');
  assert.strictEqual(requests[2].method, 'GET');
  assert.strictEqual(requests[2].url, '/api/products');
  assert.strictEqual(requests[3].method, 'POST');
  assert.strictEqual(requests[3].url, '/api/copilot/generate');
  assert.deepStrictEqual(JSON.parse(requests[3].body ?? '{}'), { date: '2026-11-23' });
});

test('reads contract: all 5 existing view controllers export mount*View(container, ctx) and return { refresh }', async () => {
  const storage = new MockStorage();
  const win = createMockWindow(storage);
  const doc = new MockDocument();
  installGlobals(doc, win, storage);

  const api = createMockApi();
  const ctx = {
    api,
    merchant: makeSampleContext().merchant,
    state: {
      merchant: makeSampleContext().merchant,
      products: makeSampleProducts(3),
      context: makeSampleContext(),
      sales: [],
      theme: 'light',
      sidebar: 'expanded',
    },
    getState: () => ctx.state,
    navigateTo: () => {},
    showToast: () => {},
    setTheme: () => {},
    setSidebar: () => {},
    getAiUsage: () => ({ used: 1, limit: 20, hardLimit: false, chat: 1, sos: 0, brief: 0 }),
    consumeAiQuota: () => true,
  };

  const modules = [
    { path: CATALOG_VIEW_PATH, fnName: 'mountCatalogView' },
    { path: SALES_VIEW_PATH, fnName: 'mountSalesView' },
    { path: SOCIAL_VIEW_PATH, fnName: 'mountSocialView' },
    { path: COPILOT_VIEW_PATH, fnName: 'mountCopilotView' },
    { path: SETTINGS_VIEW_PATH, fnName: 'mountSettingsView' },
  ];

  for (const modSpec of modules) {
    const mod = await import(modSpec.path);
    assert.strictEqual(typeof mod[modSpec.fnName], 'function', `${modSpec.fnName} must be exported`);
    const container = doc.createElement('section');
    doc.body.appendChild(container);
    const controller = mod[modSpec.fnName](container, ctx);
    assert.ok(controller && typeof controller.refresh === 'function', `${modSpec.fnName} must return { refresh }`);
    assert.ok(container.innerHTML.trim().length > 0, `${modSpec.fnName} must render into container`);
  }
});

// ---------------------------------------------------------------------------
// 2. app.html & public/styles/app.css contracts
// ---------------------------------------------------------------------------

test('app.html: exists and links /styles/tokens.css, /styles/app.css, and /js/appShell.js', () => {
  assert.strictEqual(fs.existsSync(APP_HTML_PATH), true, 'app.html must exist');
  const html = fs.readFileSync(APP_HTML_PATH, 'utf8');
  assert.ok(html.includes('/styles/tokens.css'), 'app.html must link /styles/tokens.css');
  assert.ok(html.includes('/styles/app.css'), 'app.html must link /styles/app.css');
  assert.ok(html.includes('/js/appShell.js'), 'app.html must load /js/appShell.js');
});

test('app.html: contains sidebar nav items for all 6 views (dashboard, products, sales, sos, chat, settings)', () => {
  const doc = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  const requiredViews = ['dashboard', 'products', 'sales', 'sos', 'chat', 'settings'];

  for (const view of requiredViews) {
    const navItem = doc.querySelector(`[data-view="${view}"]`);
    assert.ok(navItem, `app.html must include sidebar nav item [data-view="${view}"]`);
  }
});

test('app.html: contains view mount containers (#view-dashboard through #view-settings)', () => {
  const doc = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  const requiredViews = ['dashboard', 'products', 'sales', 'sos', 'chat', 'settings'];

  for (const view of requiredViews) {
    const container = doc.getElementById(`view-${view}`);
    assert.ok(container, `app.html must include mount container #view-${view}`);
  }
});

test('app.html: contains theme toggle (Clair/Sombre) and topbar search, context, notifications, and account popovers', () => {
  const html = fs.readFileSync(APP_HTML_PATH, 'utf8');
  const doc = MockDocument.fromHtml(html);

  assert.ok(html.includes('Clair') && html.includes('Sombre'), 'app.html must contain Clair/Sombre theme toggle');

  const searchInput = doc.querySelector('input[type="search"], input[placeholder*="Recherch"], input[id*="search" i]');
  assert.ok(searchInput, 'app.html must contain topbar search input');

  const hasContextControl = /context|météo|boston/i.test(html) && Boolean(doc.querySelector('[id*="context" i], [data-popover*="context" i], .context-pill, .topbar-context'));
  assert.ok(hasContextControl, 'app.html must contain topbar context control/popover');

  const hasNotifControl = Boolean(doc.querySelector('[id*="notif" i], [data-popover*="notif" i], [aria-label*="notif" i]'));
  assert.ok(hasNotifControl, 'app.html must contain topbar notifications control/popover');

  const hasAccountControl = Boolean(doc.querySelector('[id*="account" i], [data-popover*="account" i], [aria-label*="compte" i], [id*="profile" i]'));
  assert.ok(hasAccountControl, 'app.html must contain topbar account control/popover');
});

test('app.html: contains zero indigo- or slate- legacy Tailwind classes', () => {
  const html = fs.readFileSync(APP_HTML_PATH, 'utf8');
  assert.strictEqual(html.includes('indigo-'), false, 'app.html must not contain indigo- classes');
  assert.strictEqual(html.includes('slate-'), false, 'app.html must not contain slate- classes');
});

test('public/styles/app.css: exists, is non-empty, uses ShopIQ CSS variables (var(--), and contains zero indigo-', () => {
  assert.strictEqual(fs.existsSync(APP_CSS_PATH), true, 'public/styles/app.css must exist');
  const css = fs.readFileSync(APP_CSS_PATH, 'utf8');
  assert.ok(css.trim().length > 0, 'public/styles/app.css must not be empty');
  assert.ok(css.includes('var(--'), 'public/styles/app.css must use ShopIQ CSS variables var(--...)');
  assert.strictEqual(css.includes('indigo-'), false, 'public/styles/app.css must contain zero indigo-');
});

// ---------------------------------------------------------------------------
// 3. public/js/views/dashboardView.js contracts
// ---------------------------------------------------------------------------

test('dashboardView: exports mountDashboardView returning { refresh() } and renders Brief Matinal IA spotlight card at top', async () => {
  const { mountDashboardView } = await import(DASHBOARD_VIEW_PATH);
  assert.strictEqual(typeof mountDashboardView, 'function');

  const doc = new MockDocument();
  const container = doc.createElement('section');
  doc.body.appendChild(container);
  installGlobals(doc, createMockWindow(new MockStorage()), new MockStorage());

  const copilot = makeSampleCopilot();
  const ctx = {
    api: createMockApi({ copilot }),
    merchant: makeSampleContext().merchant,
    context: makeSampleContext(),
    products: makeSampleProducts(4),
    copilot,
    getState: () => ({
      merchant: makeSampleContext().merchant,
      context: makeSampleContext(),
      products: makeSampleProducts(4),
      copilot,
    }),
    navigateTo: () => {},
  };

  const controller = mountDashboardView(container, ctx);
  assert.ok(controller && typeof controller.refresh === 'function', 'mountDashboardView must return { refresh }');

  const renderedText = container.textContent;
  assert.ok(/Brief\s+Matinal/i.test(renderedText), 'Dashboard must render Brief Matinal IA spotlight card');
  assert.ok(
    renderedText.includes('Soirée Celtics & froid sec'),
    'Brief Matinal IA card must display real brief headline'
  );
  // Brief Matinal must appear near the top (before stock health or social preview)
  const briefIdx = renderedText.search(/Brief\s+Matinal/i);
  const stockIdx = renderedText.search(/Santé\s+du\s+stock/i);
  assert.ok(briefIdx >= 0 && (stockIdx === -1 || briefIdx < stockIdx), 'Brief Matinal IA spotlight must be positioned at the top');
});

test('dashboardView: renders 4 KPIs with real forecast and catalog metrics', async () => {
  const { mountDashboardView } = await import(DASHBOARD_VIEW_PATH);
  const doc = new MockDocument();
  const container = doc.createElement('section');
  doc.body.appendChild(container);
  installGlobals(doc, createMockWindow(new MockStorage()), new MockStorage());

  const copilot = makeSampleCopilot({ revenue: 1640 });
  const products = makeSampleProducts(4);
  const ctx = {
    api: createMockApi({ copilot, products }),
    merchant: makeSampleContext().merchant,
    context: makeSampleContext(),
    products,
    copilot,
    getState: () => ({
      merchant: makeSampleContext().merchant,
      context: makeSampleContext(),
      products,
      copilot,
    }),
  };

  mountDashboardView(container, ctx);

  const explicitKpis = container.querySelectorAll('.kpi-card, .kpi-tile, .stat-card, .metric-card, [data-kpi]');
  const gridChildren = container.querySelector('.kpi-grid, .kpis-grid')?.children ?? [];
  const kpiCount = Math.max(explicitKpis.length, gridChildren.length);
  assert.ok(kpiCount >= 4, `Expected at least 4 KPI cards, got ${kpiCount}`);
  assert.ok(
    container.textContent.includes('1640') || container.textContent.includes('1 640') || container.textContent.includes('1,640'),
    'KPI cards must display real projected revenue from copilot.forecast'
  );
});

test('dashboardView: renders Heure par heure chart from copilot.forecast.hourly_curve and switches to Semaine mockup', async () => {
  const { mountDashboardView } = await import(DASHBOARD_VIEW_PATH);
  const doc = new MockDocument();
  const container = doc.createElement('section');
  doc.body.appendChild(container);
  installGlobals(doc, createMockWindow(new MockStorage()), new MockStorage());

  const copilot = makeSampleCopilot();
  const ctx = {
    api: createMockApi({ copilot }),
    merchant: makeSampleContext().merchant,
    context: makeSampleContext(),
    products: makeSampleProducts(3),
    copilot,
    getState: () => ({
      merchant: makeSampleContext().merchant,
      context: makeSampleContext(),
      products: makeSampleProducts(3),
      copilot,
    }),
  };

  mountDashboardView(container, ctx);

  // Default view: Heure par heure backed by hourly_curve (10h .. 20h)
  const initialText = container.textContent;
  assert.ok(initialText.includes('10h') && initialText.includes('18h') && initialText.includes('20h'), 'Hourly curve must render 10h-20h labels');
  assert.ok(initialText.includes('444') || initialText.includes('296'), 'Hourly curve must reflect real hourly_curve projected_revenue');

  // Switch to Semaine mockup
  const allButtons = container.querySelectorAll('button');
  const weekBtn = allButtons.find((b) => /Semaine/i.test(b.textContent));
  const hourBtn = allButtons.find((b) => /Heure/i.test(b.textContent));
  assert.ok(weekBtn, 'Chart must provide a Semaine toggle button');
  assert.ok(hourBtn, 'Chart must provide an Heure par heure toggle button');

  weekBtn.click();
  const weekText = container.textContent;
  assert.ok(
    /Lun|Mar|Mer|Jeu|Ven|Sam|Dim/i.test(weekText),
    'Semaine chart view must render weekly mockup labels'
  );

  // Switch back to Heure par heure
  hourBtn.click();
  assert.ok(container.textContent.includes('18h'), 'Switching back to Heure par heure must restore hourly_curve');
});

test('dashboardView: renders Santé du stock capped at max 5 products with clickable links to products view', async () => {
  const { mountDashboardView } = await import(DASHBOARD_VIEW_PATH);
  const doc = new MockDocument();
  const container = doc.createElement('section');
  doc.body.appendChild(container);
  installGlobals(doc, createMockWindow(new MockStorage()), new MockStorage());

  const products = makeSampleProducts(8);
  const copilot = makeSampleCopilot();
  const navigatedViews: string[] = [];

  const ctx = {
    api: createMockApi({ products, copilot }),
    merchant: makeSampleContext().merchant,
    context: makeSampleContext(),
    products,
    copilot,
    getState: () => ({
      merchant: makeSampleContext().merchant,
      context: makeSampleContext(),
      products,
      copilot,
    }),
    navigateTo: (view: string) => navigatedViews.push(view),
    setView: (view: string) => navigatedViews.push(view),
    onNavigate: (view: string) => navigatedViews.push(view),
  };

  mountDashboardView(container, ctx);

  // Locate the Santé du stock section/card
  const cards = container.querySelectorAll('article, section, .card');
  const stockCard = cards.find((el) => /Santé\s+du\s+stock/i.test(el.textContent)) ?? container;
  const stockText = stockCard.textContent;

  const renderedProductNames = products.filter((p) => stockText.includes(p.name));
  assert.ok(renderedProductNames.length >= 1, 'Santé du stock must render products');
  assert.ok(
    renderedProductNames.length <= 5,
    `Santé du stock must display at most 5 products, found ${renderedProductNames.length}`
  );

  // Must contain clickable links/buttons to navigate to products view
  const productLinks = stockCard.querySelectorAll('[data-view="products"], [data-nav="products"], a, button, [role="button"]');
  assert.ok(productLinks.length > 0, 'Santé du stock must have clickable link(s) to products view');
  productLinks[0].click();
  assert.ok(
    navigatedViews.includes('products'),
    'Clicking a Santé du stock product link must navigate to products view'
  );
});

test('dashboardView: renders Priorités du jour and Réseaux sociaux preview card', async () => {
  const { mountDashboardView } = await import(DASHBOARD_VIEW_PATH);
  const doc = new MockDocument();
  const container = doc.createElement('section');
  doc.body.appendChild(container);
  installGlobals(doc, createMockWindow(new MockStorage()), new MockStorage());

  const copilot = makeSampleCopilot();
  const products = makeSampleProducts(4);
  const ctx = {
    api: createMockApi({ copilot, products }),
    merchant: makeSampleContext().merchant,
    context: makeSampleContext(),
    products,
    copilot,
    getState: () => ({
      merchant: makeSampleContext().merchant,
      context: makeSampleContext(),
      products,
      copilot,
    }),
  };

  mountDashboardView(container, ctx);
  const text = container.textContent;

  assert.ok(/Priorités\s+du\s+jour/i.test(text), 'Dashboard must render Priorités du jour section');
  assert.ok(
    text.includes('Gaufre de Liège Caramélisée') || text.includes('16h30') || text.includes('combo'),
    'Priorités du jour must display real brief actions or DLUO alerts'
  );
  assert.ok(/Réseaux\s+sociaux/i.test(text), 'Dashboard must render Réseaux sociaux preview card');
  assert.ok(
    text.includes('Grand froid sur Boston Common') || text.includes('16:15'),
    'Réseaux sociaux preview card must display generated SOS post preview'
  );
});

test('dashboardView: clicking #refreshBriefBtn calls ctx.api.generateCopilot(date) and refreshes rendered brief', async () => {
  const { mountDashboardView } = await import(DASHBOARD_VIEW_PATH);
  const doc = new MockDocument();
  const container = doc.createElement('section');
  doc.body.appendChild(container);
  installGlobals(doc, createMockWindow(new MockStorage()), new MockStorage());

  let callCount = 0;
  const initialCopilot = makeSampleCopilot({ headline: 'Brief initial du matin' });
  const refreshedCopilot = makeSampleCopilot({ headline: 'Brief actualisé après clic sur rafraîchir' });

  const api = createMockApi({
    copilot: initialCopilot,
    generateCopilotFactory: () => {
      callCount += 1;
      return refreshedCopilot;
    },
  });

  const state = {
    merchant: makeSampleContext().merchant,
    context: makeSampleContext(),
    products: makeSampleProducts(3),
    copilot: initialCopilot,
  };

  const ctx = {
    api,
    ...state,
    getState: () => state,
    setCopilot: (next: ReturnType<typeof makeSampleCopilot>) => {
      state.copilot = next;
    },
  };

  mountDashboardView(container, ctx);
  assert.ok(container.textContent.includes('Brief initial du matin'));

  const refreshBtn = container.querySelector('#refreshBriefBtn');
  assert.ok(refreshBtn, 'Dashboard must render #refreshBriefBtn');

  refreshBtn.click();
  // Allow async handler to settle
  await new Promise((r) => setTimeout(r, 20));

  assert.ok(callCount >= 1, 'Clicking #refreshBriefBtn must call ctx.api.generateCopilot');
  const copilotCall = api.calls.find((c) => c.method === 'generateCopilot');
  assert.ok(copilotCall, 'generateCopilot must be recorded on api.calls');
  assert.ok(
    container.textContent.includes('Brief actualisé après clic sur rafraîchir'),
    'Dashboard must update rendered Brief Matinal after #refreshBriefBtn completes'
  );
});

test('dashboardView: renders graceful empty state when products array is empty', async () => {
  const { mountDashboardView } = await import(DASHBOARD_VIEW_PATH);
  const doc = new MockDocument();
  const container = doc.createElement('section');
  doc.body.appendChild(container);
  installGlobals(doc, createMockWindow(new MockStorage()), new MockStorage());

  const ctx = {
    api: createMockApi({ products: [] }),
    merchant: makeSampleContext().merchant,
    context: makeSampleContext(),
    products: [],
    copilot: null,
    getState: () => ({
      merchant: makeSampleContext().merchant,
      context: makeSampleContext(),
      products: [],
      copilot: null,
    }),
  };

  assert.doesNotThrow(() => {
    mountDashboardView(container, ctx);
  });
  assert.ok(container.innerHTML.trim().length > 0, 'Empty state must still render dashboard layout');
});

// ---------------------------------------------------------------------------
// 4. public/js/appShell.js contracts
// ---------------------------------------------------------------------------

test('appShell: redirects to /auth.html when api.getOnboardingStatus() returns completed: false', async () => {
  const { initAppShell } = await import(APP_SHELL_PATH);
  assert.strictEqual(typeof initAppShell, 'function');

  const storage = new MockStorage();
  const win = createMockWindow(storage);
  const doc = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  installGlobals(doc, win, storage);

  const api = createMockApi({ onboardingCompleted: false });
  const redirects: string[] = [];

  await initAppShell({
    document: doc,
    window: win,
    api,
    storage,
    navigate: (url: string) => redirects.push(url),
  });

  assert.ok(
    api.calls.some((c) => c.method === 'getOnboardingStatus'),
    'initAppShell must call api.getOnboardingStatus()'
  );
  assert.ok(
    redirects.includes('/auth.html') || win.location.href.includes('/auth.html'),
    'initAppShell must redirect to /auth.html when onboarding is incomplete'
  );
  assert.strictEqual(
    api.calls.some((c) => c.method === 'generateCopilot'),
    false,
    'initAppShell must not call generateCopilot before onboarding is completed'
  );
});

test('appShell: loads context, products, and calls generateCopilot when onboarding is completed and products exist', async () => {
  const { initAppShell } = await import(APP_SHELL_PATH);

  const storage = new MockStorage();
  const win = createMockWindow(storage);
  const doc = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  installGlobals(doc, win, storage);

  const api = createMockApi({
    onboardingCompleted: true,
    products: makeSampleProducts(4),
  });
  const redirects: string[] = [];

  await initAppShell({
    document: doc,
    window: win,
    api,
    storage,
    navigate: (url: string) => redirects.push(url),
  });

  assert.strictEqual(redirects.length, 0, 'Must not redirect when onboarding is completed');
  assert.ok(api.calls.some((c) => c.method === 'getContext'), 'Must load real context via api.getContext');
  assert.ok(api.calls.some((c) => c.method === 'getProducts'), 'Must load real products via api.getProducts');
  assert.ok(api.calls.some((c) => c.method === 'generateCopilot'), 'Must initialize generateCopilot when products exist');

  // Topbar context should display real weather or event info
  const bodyText = doc.body.textContent;
  assert.ok(
    bodyText.includes('Froid Sec') || bodyText.includes('-2') || bodyText.includes('Celtics') || bodyText.includes('Boston Common'),
    'App shell must reflect real context data from GET /api/context'
  );
});

test('appShell: handles empty products without calling generateCopilot or crashing', async () => {
  const { initAppShell } = await import(APP_SHELL_PATH);

  const storage = new MockStorage();
  const win = createMockWindow(storage);
  const doc = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  installGlobals(doc, win, storage);

  const api = createMockApi({
    onboardingCompleted: true,
    products: [],
  });

  await initAppShell({
    document: doc,
    window: win,
    api,
    storage,
    navigate: () => {},
  });

  assert.ok(api.calls.some((c) => c.method === 'getProducts'));
  assert.strictEqual(
    api.calls.some((c) => c.method === 'generateCopilot'),
    false,
    'Must not call generateCopilot when products array is empty'
  );
});

test('appShell: mounts all 6 views and switches active view container on sidebar clicks', async () => {
  const { initAppShell } = await import(APP_SHELL_PATH);

  const storage = new MockStorage();
  const win = createMockWindow(storage);
  const doc = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  installGlobals(doc, win, storage);

  const api = createMockApi({
    onboardingCompleted: true,
    products: makeSampleProducts(4),
  });

  await initAppShell({
    document: doc,
    window: win,
    api,
    storage,
    navigate: () => {},
  });

  const viewIds = ['dashboard', 'products', 'sales', 'sos', 'chat', 'settings'];

  // All 6 view containers should be mounted with non-empty HTML
  for (const viewId of viewIds) {
    const viewEl = doc.getElementById(`view-${viewId}`);
    assert.ok(viewEl && viewEl.innerHTML.trim().length > 0, `View #view-${viewId} must be mounted`);
  }

  // Initially dashboard should be visible
  assert.strictEqual(isElementVisible(doc.getElementById('view-dashboard')), true, 'Dashboard must be visible initially');

  // Clicking each sidebar nav item switches to that view and hides others
  for (const targetView of ['products', 'sales', 'sos', 'chat', 'settings', 'dashboard']) {
    const navBtn = doc.querySelector(`[data-view="${targetView}"]`);
    assert.ok(navBtn, `Sidebar nav item [data-view="${targetView}"] must exist`);
    navBtn.click();

    for (const candidate of viewIds) {
      const container = doc.getElementById(`view-${candidate}`);
      if (candidate === targetView) {
        assert.strictEqual(isElementVisible(container), true, `#view-${candidate} must become visible when selected`);
      } else {
        assert.strictEqual(isElementVisible(container), false, `#view-${candidate} must be hidden when ${targetView} is active`);
      }
    }
  }
});

test('appShell: persists theme (Clair/Sombre) in storage and restores it on re-init', async () => {
  const { initAppShell } = await import(APP_SHELL_PATH);

  const storage = new MockStorage();
  const win1 = createMockWindow(storage);
  const doc1 = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  installGlobals(doc1, win1, storage);

  const api = createMockApi({ onboardingCompleted: true, products: makeSampleProducts(2) });
  await initAppShell({ document: doc1, window: win1, api, storage, navigate: () => {} });

  // Find Sombre / dark theme toggle button in shell or settings
  const darkBtn =
    doc1.querySelector('[data-theme="dark"]') ??
    doc1.querySelectorAll('button').find((b) => /Sombre/i.test(b.textContent));
  assert.ok(darkBtn, 'Must provide a Sombre/dark theme toggle button');

  darkBtn.click();
  assert.strictEqual(
    doc1.documentElement.getAttribute('data-theme'),
    'dark',
    'Clicking Sombre toggle must set data-theme="dark" on documentElement'
  );
  assert.ok(
    storage.calls.some((c) => c.op === 'set' && c.value?.includes('dark')),
    'Theme preference must be persisted in storage'
  );

  // Re-initialize on a fresh DOM using the same storage
  const win2 = createMockWindow(storage);
  const doc2 = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  installGlobals(doc2, win2, storage);

  await initAppShell({ document: doc2, window: win2, api, storage, navigate: () => {} });
  assert.strictEqual(
    doc2.documentElement.getAttribute('data-theme'),
    'dark',
    'Saved dark theme must be restored from storage on initAppShell'
  );

  // Switch back to Clair / light
  const lightBtn =
    doc2.querySelector('[data-theme="light"]') ??
    doc2.querySelectorAll('button').find((b) => /Clair/i.test(b.textContent));
  assert.ok(lightBtn, 'Must provide a Clair/light theme toggle button');
  lightBtn.click();
  assert.strictEqual(
    doc2.documentElement.getAttribute('data-theme'),
    'light',
    'Clicking Clair toggle must restore data-theme="light"'
  );
});

test('appShell: persists sidebar color (Patine/Marine) in storage and restores it on re-init', async () => {
  const { initAppShell } = await import(APP_SHELL_PATH);

  const storage = new MockStorage();
  const win1 = createMockWindow(storage);
  const doc1 = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  installGlobals(doc1, win1, storage);

  const api = createMockApi({ onboardingCompleted: true, products: makeSampleProducts(2) });
  await initAppShell({ document: doc1, window: win1, api, storage, navigate: () => {} });

  // Find Marine sidebar color toggle (either in app shell or inside mounted settingsView)
  const marineBtn =
    doc1.querySelector('[data-sidebar-style="marine"]') ??
    doc1.querySelectorAll('button').find((b) => /Marine/i.test(b.textContent));
  assert.ok(marineBtn, 'Must provide a Marine sidebar color control');

  marineBtn.click();
  assert.strictEqual(
    doc1.documentElement.getAttribute('data-sidebar'),
    'marine',
    'Selecting Marine sidebar color must set data-sidebar="marine" on documentElement'
  );
  assert.ok(
    storage.calls.some((c) => c.op === 'set' && c.value?.includes('marine')),
    'Sidebar color preference must be persisted in storage'
  );

  // Re-initialize on a fresh DOM using the same storage
  const win2 = createMockWindow(storage);
  const doc2 = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  installGlobals(doc2, win2, storage);

  await initAppShell({ document: doc2, window: win2, api, storage, navigate: () => {} });
  assert.strictEqual(
    doc2.documentElement.getAttribute('data-sidebar'),
    'marine',
    'Saved Marine sidebar color must be restored from storage on initAppShell'
  );
});

test('appShell: topbar popover triggers and search input operate without errors', async () => {
  const { initAppShell } = await import(APP_SHELL_PATH);

  const storage = new MockStorage();
  const win = createMockWindow(storage);
  const doc = MockDocument.fromHtml(fs.readFileSync(APP_HTML_PATH, 'utf8'));
  installGlobals(doc, win, storage);

  const api = createMockApi({ onboardingCompleted: true, products: makeSampleProducts(3) });
  await initAppShell({ document: doc, window: win, api, storage, navigate: () => {} });

  const searchInput = doc.querySelector('input[type="search"], input[placeholder*="Recherch"], input[id*="search" i]');
  assert.ok(searchInput, 'Topbar search input must exist');
  searchInput.value = 'Chocolat';
  assert.doesNotThrow(() => {
    searchInput.dispatchEvent(new MockEvent('input', { bubbles: true }));
  });

  const popoverTriggers = doc.querySelectorAll('[aria-haspopup], [data-popover-target], [id*="Btn" i]');
  for (const trigger of popoverTriggers.slice(0, 6)) {
    assert.doesNotThrow(() => {
      trigger.click();
    });
  }
});

// ---------------------------------------------------------------------------
// 5. src/ui/renderRealUI.ts contracts
// ---------------------------------------------------------------------------

test('renderRealUI: renders onboarding form when onboardingCompleted is false', async () => {
  const { getActiveViewHtml } = await import(RENDER_REAL_UI_PATH);
  assert.strictEqual(typeof getActiveViewHtml, 'function');

  const html = getActiveViewHtml({
    onboardingCompleted: false,
    merchant: null,
    products: [],
    weather: [],
    events: [],
  });

  assert.ok(html.includes('id="onboarding-form"'), 'Must render onboarding form when incomplete');
  assert.strictEqual(html.includes('indigo-'), false, 'Onboarding HTML must not contain indigo-');
  assert.strictEqual(html.includes('slate-'), false, 'Onboarding HTML must not contain slate-');
});

test('renderRealUI: renders merchant, location, products, weather, and events with ShopIQ tokens and zero indigo-/slate-', async () => {
  const { getActiveViewHtml } = await import(RENDER_REAL_UI_PATH);

  const html = getActiveViewHtml({
    onboardingCompleted: true,
    merchant: {
      name: 'Boulangerie ShopIQ Newbury',
      location: 'Back Bay - Newbury St',
      activity_type: 'Boulangerie & Boissons Chaudes',
      instagram_handle: '@boulangerie_shopiq',
      onboarding_completed: 1,
    },
    products: [
      { id: 1, name: 'Brioche Érable Boston', price: 5.5, cost: 1.3, stock: 24, threshold: 8, perishable: 1, expiry_date: '2026-11-24', sensitivity: 'Froid' },
    ],
    weather: [{ hour: 12, temp_c: -1, condition: 'Ensoleillé & Froid', icon: 'sun' }],
    events: [{ name: 'Marché Hivernal Copley', time: '15:00', impact: 'Forte affluence' }],
  });

  assert.strictEqual(html.includes('id="onboarding-form"'), false, 'Completed state must not render onboarding form');
  assert.ok(html.includes('Boulangerie ShopIQ Newbury'), 'Must display merchant name');
  assert.ok(html.includes('Back Bay - Newbury St'), 'Must display merchant location');
  assert.ok(html.includes('Brioche Érable Boston'), 'Must display product name');
  assert.ok(html.includes('Ensoleillé & Froid') || html.includes('-1'), 'Must display weather data');
  assert.ok(html.includes('Marché Hivernal Copley'), 'Must display Boston events data');
  assert.ok(
    html.includes('tokens.css') || html.includes('var(--') || html.includes('card') || html.includes('pill-badge'),
    'Must use ShopIQ design tokens or classes'
  );
  assert.strictEqual(html.includes('indigo-'), false, 'Must contain zero indigo- Tailwind classes');
  assert.strictEqual(html.includes('slate-'), false, 'Must contain zero slate- Tailwind classes');
});
