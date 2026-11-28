import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from '../src/api/server.ts';
import { initSchema } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { MCPServer } from '../src/mcp/server.ts';
import { ForecastEngine } from '../src/ai/forecastEngine.ts';
import { BriefGenerator } from '../src/ai/briefGenerator.ts';
import { SosMarketingGenerator } from '../src/ai/sosMarketing.ts';
import { SalesService } from '../src/services/salesService.ts';
import { ApiError, createApiClient } from '../public/js/api.js';
import { initLandingPage } from '../public/js/landing.js';
import { initAuthPage } from '../public/js/auth.js';
import { initAppShell } from '../public/js/appShell.js';
import { parseCsvSalesText } from '../public/js/views/salesView.js';

const WORKTREE_ROOT = path.resolve(import.meta.dirname, '..');
const PUBLIC_JS_DIR = path.join(WORKTREE_ROOT, 'public', 'js');

// ---------------------------------------------------------------------------
// Lightweight Mock DOM (no external dependencies)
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

type ListenerFn = (event: MockEvent) => unknown;

class MockEvent {
  type: string;
  bubbles: boolean;
  cancelable: boolean;
  defaultPrevented: boolean;
  propagationStopped: boolean;
  target: MockElement | MockDocument | null;
  currentTarget: MockElement | MockDocument | null;

  constructor(type: string, options: { bubbles?: boolean; cancelable?: boolean } = {}) {
    this.type = type;
    this.bubbles = options.bubbles ?? true;
    this.cancelable = options.cancelable ?? true;
    this.defaultPrevented = false;
    this.propagationStopped = false;
    this.target = null;
    this.currentTarget = null;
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
  scrollTop: number;
  scrollHeight: number;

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
    this.scrollTop = 0;
    this.scrollHeight = 0;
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
    if (val) this.setAttribute('hidden', '');
    else this.removeAttribute('hidden');
  }

  get disabled(): boolean {
    return this.hasAttribute('disabled');
  }

  set disabled(val: boolean) {
    if (val) this.setAttribute('disabled', '');
    else this.removeAttribute('disabled');
  }

  get checked(): boolean {
    if (this._checkedOverride !== undefined) return this._checkedOverride;
    return this.hasAttribute('checked');
  }

  set checked(val: boolean) {
    this._checkedOverride = Boolean(val);
    if (val) this.setAttribute('checked', '');
    else this.removeAttribute('checked');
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
      if (typeof n === 'string') this.appendChild(new MockTextNode(n));
      else this.appendChild(n);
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
    if (idx === -1) this.childNodes.push(node);
    else this.childNodes.splice(idx, 0, node);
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
    return this.childNodes.map((n) => n.textContent).join('');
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
  return splitTopLevelCommas(selector).some((part) => matchesComplexSelector(el, part));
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
    if (full.startsWith('<!--')) continue;
    const parent = stack[stack.length - 1];
    if (text !== undefined) {
      const decoded = decodeEntities(text);
      if (decoded.length > 0) parent.appendChild(new MockTextNode(decoded));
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
      if (!isSelfClosing) stack.push(el);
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
      for (const n of nodes) doc.body.appendChild(n);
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
  private store = new Map<string, string>();

  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}

function createMockWindow(storage: MockStorage) {
  return {
    Event: MockEvent,
    location: {
      href: 'http://127.0.0.1/app.html',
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
    },
    localStorage: storage,
    scrollTo: () => {},
    navigator: {
      clipboard: { writeText: async () => {} },
    },
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function withServer(fn: (baseUrl: string) => Promise<void>): Promise<void> {
  const server: http.Server = createServer(':memory:');
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await fn(baseUrl);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
    }
    await new Promise((r) => setTimeout(r, 15));
  }
}

function listJsFilesRecursive(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listJsFilesRecursive(full));
    } else if (entry.name.endsWith('.js')) {
      files.push(full);
    }
  }
  return files;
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
// 1. Full E2E ShopIQ Integration Journey on Fresh SQLite (:memory:)
// ---------------------------------------------------------------------------

test('gate_e2e_shopiq: complete E2E journey from landing / to onboarding, app.html hydration, CRUD/CSV, copilot/SOS, chat status, and settings update', async () => {
  await withServer(async (baseUrl) => {
    const api = createApiClient(baseUrl);
    const storage = new MockStorage();
    const win = createMockWindow(storage);

    // -----------------------------------------------------------------------
    // STEP 1: Landing & pre-onboarding gate
    // -----------------------------------------------------------------------
    const landingRes = await fetch(`${baseUrl}/`);
    assert.equal(landingRes.status, 200);
    assert.ok((landingRes.headers.get('content-type') ?? '').includes('text/html'));
    const landingHtml = await landingRes.text();
    assert.ok(landingHtml.includes('ShopIQ'));
    assert.ok(landingHtml.includes('/auth.html'));
    assert.ok(landingHtml.includes('/app.html'));

    // Landing local JS interactions work with zero backend dependency
    const landingDoc = MockDocument.fromHtml(landingHtml);
    initLandingPage({ document: landingDoc, clipboard: { writeText: async () => {} } });
    const annualBtn = landingDoc.querySelector('[data-billing="annual"], [data-billing="yearly"]');
    annualBtn?.click();
    assert.equal(landingDoc.getElementById('proPriceValue')?.textContent.trim(), '500 $');

    // Fresh DB starts unconfigured
    const initialStatus = await api.getOnboardingStatus();
    assert.equal(initialStatus.completed, false);
    assert.equal(initialStatus.merchant, null);

    // Loading /app.html before onboarding redirects via initAppShell -> /auth.html
    const preAppRes = await fetch(`${baseUrl}/app.html`);
    assert.equal(preAppRes.status, 200);
    const preAppHtml = await preAppRes.text();
    const preAppDoc = MockDocument.fromHtml(preAppHtml);
    installGlobals(preAppDoc, win, storage);

    const redirectedUrls: string[] = [];
    const preShellResult = await initAppShell({
      document: preAppDoc,
      window: win,
      api,
      storage,
      navigate: (url: string) => redirectedUrls.push(url),
    });
    assert.deepEqual(preShellResult, { redirected: true });
    assert.deepEqual(redirectedUrls, ['/auth.html']);

    // -----------------------------------------------------------------------
    // STEP 2: Onboarding via /auth.html + auth.js -> POST /api/onboarding/setup
    // -----------------------------------------------------------------------
    const authRes = await fetch(`${baseUrl}/auth.html`);
    assert.equal(authRes.status, 200);
    assert.ok((authRes.headers.get('content-type') ?? '').includes('text/html'));
    const authHtml = await authRes.text();
    const authDoc = MockDocument.fromHtml(authHtml);
    installGlobals(authDoc, win, storage);

    const authNavigations: string[] = [];
    await initAuthPage({
      document: authDoc,
      api,
      storage,
      navigate: (url: string) => authNavigations.push(url),
      search: '?mode=signup',
    });

    // Step 1 of auth wizard: Account form (local mockup)
    const ownerNameInput = authDoc.getElementById('ownerNameInput')!;
    const ownerEmailInput = authDoc.getElementById('ownerEmailInput')!;
    const ownerPassInput = authDoc.getElementById('ownerPassInput')!;
    ownerNameInput.value = 'Camille Laurent';
    ownerEmailInput.value = 'camille@chaletgourmand.com';
    ownerPassInput.value = 'Boston2026!';
    authDoc.getElementById('accountForm')!.dispatchEvent(new MockEvent('submit'));
    assert.equal(authDoc.getElementById('stepViewShop')!.classList.contains('is-hidden'), false);

    // Step 2 of auth wizard: Shop metadata
    authDoc.getElementById('merchant-name')!.value = 'Le Chalet Gourmand';
    authDoc.getElementById('merchant-location')!.value = 'Boston Common - Tremont St';
    authDoc.getElementById('merchant-category')!.value = 'Crêpes, Gaufres & Boissons Chaudes';
    authDoc.getElementById('merchant-instagram')!.value = '@chaletgourmand_boston';
    authDoc.getElementById('shopForm')!.dispatchEvent(new MockEvent('submit'));
    assert.equal(authDoc.getElementById('stepViewProducts')!.classList.contains('is-hidden'), false);

    // Step 3 of auth wizard: Set critical perishable DLUO + add 3rd product + submit
    const firstExpiry = authDoc.querySelector('#onboardingProductsList .ob-expiry');
    if (firstExpiry) firstExpiry.value = '2026-11-18';
    authDoc.getElementById('add-product-btn')!.click();
    const cards = authDoc.querySelectorAll('#onboardingProductsList .product-item-card');
    assert.equal(cards.length, 3);
    const thirdCard = cards[2];
    thirdCard.querySelector('.ob-name')!.value = 'Cidre Chaud Épicé';
    thirdCard.querySelector('.ob-price')!.value = '5.50';
    thirdCard.querySelector('.ob-stock')!.value = '24';
    thirdCard.querySelector('.ob-expiry')!.value = '2026-11-19';

    authDoc.getElementById('onboarding-form')!.dispatchEvent(new MockEvent('submit'));
    await waitFor(() => authNavigations.length > 0);
    assert.deepEqual(authNavigations, ['/app.html']);

    // Verify SQLite persisted merchant & products + seeded sales history
    const statusAfterSetup = await api.getOnboardingStatus();
    assert.equal(statusAfterSetup.completed, true);
    assert.equal(statusAfterSetup.merchant.name, 'Le Chalet Gourmand');
    assert.equal(statusAfterSetup.merchant.location, 'Boston Common - Tremont St');
    assert.equal(statusAfterSetup.merchant.instagram_handle, '@chaletgourmand_boston');

    const seededProducts = await api.getProducts();
    assert.equal(seededProducts.length, 3);
    assert.ok(seededProducts.some((p: any) => p.name === 'Chocolat Chaud Grand Cru'));
    assert.ok(seededProducts.some((p: any) => p.name === 'Cidre Chaud Épicé'));

    const initialSales = await api.getSales();
    assert.ok(Array.isArray(initialSales.daily));
    assert.ok(Array.isArray(initialSales.history) && initialSales.history.length > 0);

    // -----------------------------------------------------------------------
    // STEP 3: App Shell & Context on /app.html
    // -----------------------------------------------------------------------
    const contextData = await api.getContext('2026-11-17');
    assert.ok(Array.isArray(contextData.weather) && contextData.weather.length > 0, 'Boston weather must be populated');
    assert.ok(Array.isArray(contextData.events) && contextData.events.length > 0, 'Boston events must be populated');
    assert.equal(contextData.merchant.name, 'Le Chalet Gourmand');

    const appRes = await fetch(`${baseUrl}/app.html`);
    assert.equal(appRes.status, 200);
    const appHtml = await appRes.text();
    const appDoc = MockDocument.fromHtml(appHtml);
    installGlobals(appDoc, win, storage);

    const appNavigations: string[] = [];
    const shell = await initAppShell({
      document: appDoc,
      window: win,
      api,
      storage,
      navigate: (url: string) => appNavigations.push(url),
    });

    assert.ok(shell && !('redirected' in shell), 'initAppShell must mount without redirecting after onboarding');
    assert.equal(appNavigations.length, 0);

    // Allow async child view initializers (chat status, etc.) to settle
    await new Promise((r) => setTimeout(r, 80));

    const shellState = shell.getState();
    assert.equal(shellState.merchant.name, 'Le Chalet Gourmand');
    assert.equal(shellState.products.length, 3);
    assert.ok(shellState.context.weather.length > 0);
    assert.equal(shellState.copilot.success, true);

    // Topbar chrome hydrated from live SQLite & context
    assert.equal(appDoc.getElementById('topbarShopName')?.textContent, 'Le Chalet Gourmand');
    assert.equal(appDoc.getElementById('topbarLocationText')?.textContent, 'Boston Common');
    assert.notEqual(appDoc.getElementById('topbarTempText')?.textContent, '--°C');

    // All 6 views hydrated cleanly
    for (const viewId of ['dashboard', 'products', 'sales', 'sos', 'chat', 'settings']) {
      const container = appDoc.getElementById(`view-${viewId}`);
      assert.ok(container, `#view-${viewId} must exist`);
      assert.ok(container.innerHTML.trim().length > 0, `#view-${viewId} must be hydrated`);
      shell.switchView(viewId);
      assert.equal(container.hidden, false, `switchView('${viewId}') must reveal #view-${viewId}`);
    }
    shell.switchView('dashboard');

    // -----------------------------------------------------------------------
    // STEP 4: Catalog CRUD + Daily Sale + CSV Batch Import
    // -----------------------------------------------------------------------
    const createdProduct = await api.createProduct({
      name: 'Tartelette Pommes Cannelle',
      category: 'Pâtisserie',
      price: 5.25,
      cost: 1.4,
      stock: 16,
      threshold: 10,
      perishable: 1,
      expiry_date: '2026-11-20',
      sensitivity: 'Neutre',
    });
    assert.equal(createdProduct.name, 'Tartelette Pommes Cannelle');
    assert.ok(createdProduct.id);

    const productsAfterAdd = await api.getProducts();
    assert.equal(productsAfterAdd.length, 4);
    assert.ok(productsAfterAdd.some((p: any) => p.id === createdProduct.id));

    await shell.refreshData();
    await shell.views.products?.refresh?.();
    assert.ok(appDoc.getElementById('view-products')!.innerHTML.includes('Tartelette Pommes Cannelle'));

    const delRes = await api.deleteProduct(createdProduct.id);
    assert.equal(delRes.success, true);
    const productsAfterDel = await api.getProducts();
    assert.equal(productsAfterDel.length, 3);
    assert.equal(productsAfterDel.some((p: any) => p.id === createdProduct.id), false);

    // Daily sale persistence
    const dailySale = await api.createDailySale({
      date: '2026-11-17',
      total_revenue: 1540.5,
      transaction_count: 196,
      star_product: 'Chocolat Chaud Grand Cru',
      context_notes: 'Match Celtics 19h30',
    });
    assert.equal(Number(dailySale.total_revenue), 1540.5);

    // CSV parsing via salesView.js + import-batch persistence
    const csvText = [
      'date,produit,quantite,total',
      '2026-11-15,Chocolat Chaud Grand Cru,48,264.00',
      '2026-11-15,Cidre Chaud Épicé,31,170.50',
    ].join('\n');
    const csvRecords = parseCsvSalesText(csvText);
    assert.equal(csvRecords.length, 2);

    const importRes = await api.importSalesBatch(csvRecords);
    assert.equal(importRes.success, true);
    assert.equal(importRes.count, 2);

    const salesAfterUpdates = await api.getSales();
    assert.ok(
      salesAfterUpdates.daily.some(
        (d: any) => d.date === '2026-11-17' && Number(d.total_revenue) === 1540.5
      ),
      'Daily sale must persist in SQLite GET /api/sales'
    );
    assert.ok(
      salesAfterUpdates.history.some(
        (h: any) => h.date === '2026-11-15' && h.product_name === 'Cidre Chaud Épicé' && Number(h.quantity) === 31
      ),
      'Imported CSV batch records must persist in SQLite GET /api/sales'
    );

    await shell.refreshData();
    assert.ok(appDoc.getElementById('view-sales')!.innerHTML.includes('Chocolat Chaud Grand Cru'));

    // -----------------------------------------------------------------------
    // STEP 5: Copilot Brief/Forecast + Social Post + Chat Status/401 + Settings
    // -----------------------------------------------------------------------
    const copilot = await api.generateCopilot('2026-11-17');
    assert.equal(copilot.success, true);
    assert.ok(copilot.forecast.projected_revenue > 0);
    assert.equal(copilot.forecast.hourly_curve.length, 6);
    assert.ok(copilot.brief.headline.length > 0);
    assert.ok(copilot.brief.actions.stock.length > 0);
    assert.ok(copilot.brief.actions.hours.length > 0);
    assert.ok(copilot.brief.actions.promotion.length > 0);
    assert.ok(Array.isArray(copilot.critical_perishables));

    const sosRes = await api.generateSocialPost('celtics', '2026-11-17');
    assert.equal(sosRes.success, true);
    assert.ok(sosRes.sos.caption.length > 10);
    assert.ok(sosRes.sos.optimal_time.length > 0);
    assert.equal(sosRes.sos.account, '@chaletgourmand_boston');
    assert.ok(sosRes.sos.location.includes('Boston Common'));

    // Chat status & 401 guard when no API key is active
    const prevGemini = process.env.GEMINI_API_KEY;
    const prevOpenAi = process.env.OPENAI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      const chatStatus = await api.getChatStatus();
      assert.equal(typeof chatStatus.hasServerApiKey, 'boolean');
      assert.equal(chatStatus.mcpToolsCount, 6);
      if (!fs.existsSync(path.join(process.cwd(), '.env'))) {
        assert.equal(chatStatus.hasServerApiKey, false);
        assert.equal(chatStatus.keySource, 'none');
      }

      const chatHttpRes = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Quels produits risquent de périmer ?', ignoreEnvKey: true }),
      });
      assert.equal(chatHttpRes.status, 401);
      const chatHttpJson = await chatHttpRes.json();
      assert.equal(chatHttpJson.success, false);
      assert.equal(chatHttpJson.requiresApiKey, true);

      await assert.rejects(
        () => api.sendChatMessage({ message: 'Test sans clé', ignoreEnvKey: true }),
        (err: unknown) => err instanceof ApiError && err.status === 401 && (err.data as any)?.requiresApiKey === true
      );
    } finally {
      if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
      if (prevOpenAi !== undefined) process.env.OPENAI_API_KEY = prevOpenAi;
    }

    // Merchant settings update via PUT /api/merchant persists in SQLite
    const merchantUpdate = await api.updateMerchant({
      name: 'Le Chalet Beacon Hill',
      location: 'Faneuil Hall Marketplace',
      category: 'Crêpes, Gaufres & Boissons Chaudes',
      instagram: '@chalet_beaconhill',
    });
    assert.equal(merchantUpdate.success, true);
    assert.equal(merchantUpdate.merchant.name, 'Le Chalet Beacon Hill');
    assert.equal(merchantUpdate.merchant.location, 'Faneuil Hall Marketplace');

    const statusAfterUpdate = await api.getOnboardingStatus();
    assert.equal(statusAfterUpdate.completed, true);
    assert.equal(statusAfterUpdate.merchant.name, 'Le Chalet Beacon Hill');
    assert.equal(statusAfterUpdate.merchant.location, 'Faneuil Hall Marketplace');
  });
});

// ---------------------------------------------------------------------------
// 2. Backend Non-Regression Suite
// ---------------------------------------------------------------------------

test('gate_e2e_shopiq backend non-regression: health, 404, 400 validations, and AI/MCP/CSV stack', async () => {
  await withServer(async (baseUrl) => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');

    const notFoundRes = await fetch(`${baseUrl}/api/non-existent-route`);
    assert.equal(notFoundRes.status, 404);

    // Validation 400 on incomplete onboarding setup
    const badSetup = await fetch(`${baseUrl}/api/onboarding/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Incomplete' }),
    });
    assert.equal(badSetup.status, 400);

    // Validation 400 on copilot generate when catalog is empty
    const emptyCopilot = await fetch(`${baseUrl}/api/copilot/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2026-11-17' }),
    });
    assert.equal(emptyCopilot.status, 400);

    // Validation 400 on invalid product / daily sale / import-batch
    const badProd = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Missing Price' }),
    });
    assert.equal(badProd.status, 400);

    const badSale = await fetch(`${baseUrl}/api/sales/daily`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2026-11-17' }),
    });
    assert.equal(badSale.status, 400);

    const badImport = await fetch(`${baseUrl}/api/sales/import-batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: 'invalid' }),
    });
    assert.equal(badImport.status, 400);
  });

  // Direct MCP + AI Engines + SalesService non-regression on clean SQLite DB
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  seedDatabase(db, true);

  const mcp = new MCPServer(db);
  assert.equal(mcp.listTools().length, 6);

  const forecastEngine = new ForecastEngine(mcp);
  const forecast = await forecastEngine.generateDailyForecast('2026-11-17');
  assert.ok(forecast.projected_revenue > 0);
  assert.equal(forecast.hourly_curve.length, 6);

  const nov16Forecast = await forecastEngine.generateDailyForecast('2026-11-16');
  assert.ok(nov16Forecast.projected_revenue > 0);

  const brief = await new BriefGenerator(mcp).generateMorningBrief('2026-11-17');
  assert.ok(brief.headline.length > 0);

  const sos = await new SosMarketingGenerator(mcp).generatePost('warm', '2026-11-17');
  assert.ok(sos.caption.length > 0);

  const csvCount = new SalesService(db).importCSV(
    'date,produit,quantite,total\n2026-11-16,Chocolat Chaud Épicé,20,130.00'
  );
  assert.equal(csvCount, 1);
});

// ---------------------------------------------------------------------------
// 3. Non-Functional Mockup Boundary Verification
// ---------------------------------------------------------------------------

test('gate_e2e_shopiq mockup boundary: frontend assets do not call non-existent /api/auth, /api/social/upload, /api/billing, or /api/quota', async () => {
  const htmlFiles = [
    path.join(WORKTREE_ROOT, 'index.html'),
    path.join(WORKTREE_ROOT, 'auth.html'),
    path.join(WORKTREE_ROOT, 'app.html'),
  ];
  const jsFiles = listJsFilesRecursive(PUBLIC_JS_DIR);
  const allClientFiles = [...htmlFiles, ...jsFiles];

  const forbiddenMockupEndpoints = [
    '/api/auth',
    '/api/login',
    '/api/signup',
    '/api/register',
    '/api/social/upload',
    '/api/billing',
    '/api/quota',
  ];

  const allowedApiEndpoints = new Set([
    '/api/health',
    '/api/onboarding/status',
    '/api/onboarding/setup',
    '/api/merchant',
    '/api/context',
    '/api/products',
    '/api/sales',
    '/api/sales/daily',
    '/api/sales/import-batch',
    '/api/copilot/generate',
    '/api/copilot/sos',
    '/api/chat/status',
    '/api/chat/config',
    '/api/chat',
  ]);

  for (const filePath of allClientFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    const rel = path.relative(WORKTREE_ROOT, filePath);

    for (const forbidden of forbiddenMockupEndpoints) {
      assert.equal(
        content.includes(forbidden),
        false,
        `${rel} must not reference non-backed mockup endpoint "${forbidden}"`
      );
    }

    const apiMatches = content.match(/\/api\/[a-zA-Z0-9/_-]+/g) ?? [];
    for (const match of apiMatches) {
      const normalized = match.replace(/\/$/, '');
      const isAllowed =
        allowedApiEndpoints.has(normalized) ||
        normalized.startsWith('/api/products/') ||
        normalized.startsWith('/api/context');
      assert.ok(isAllowed, `${rel} references unexpected API endpoint "${match}"`);
    }
  }

  // Confirm backend returns 404 for those non-backed mockup endpoints
  await withServer(async (baseUrl) => {
    for (const endpoint of ['/api/auth', '/api/social/upload', '/api/billing', '/api/quota']) {
      const res = await fetch(`${baseUrl}${endpoint}`);
      assert.equal(res.status, 404, `Backend must return 404 for unbacked route ${endpoint}`);
    }
  });
});
