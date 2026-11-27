import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { getDatabase, initSchema } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { createServer } from '../src/api/server.ts';
import { createApiClient } from '../public/js/api.js';
import {
  TRANSLATIONS,
  getLocale,
  setLocale,
  t,
  translateCategory,
} from '../public/js/i18n.js';
import { initLandingPage } from '../public/js/landing.js';
import { initAuthPage } from '../public/js/auth.js';
import { initAppShell } from '../public/js/appShell.js';
import { mountCatalogView } from '../public/js/views/catalogView.js';
import { mountDashboardView } from '../public/js/views/dashboardView.js';
import { mountSalesView, parseCsvSalesText } from '../public/js/views/salesView.js';
import { mountSocialView } from '../public/js/views/socialView.js';
import { mountCopilotView } from '../public/js/views/copilotView.js';
import { renderMarkdown } from '../public/js/markdown.js';

// ---------------------------------------------------------------------------
// Lightweight MockDOM, MockStorage, Cookie Jar & Real HTTP Server Harness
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

function toCamelCase(kebab: string): string {
  return kebab.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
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

  replace(oldCls: string, newCls: string): boolean {
    if (!this.contains(oldCls)) return false;
    this.remove(oldCls);
    this.add(newCls);
    return true;
  }
}

class MockElement {
  nodeType: number;
  tagName: string;
  nodeName: string;
  parentNode: MockElement | null;
  childNodes: Array<MockElement | MockTextNode>;
  attributes: Map<string, string>;
  style: MockStyle;
  classList: MockClassList;
  dataset: Record<string, string | undefined>;
  files: Array<{ name: string; type?: string; size?: number; text: () => Promise<string> }>;
  ownerDocument: MockDocument | null;
  scrollTop: number;
  scrollHeight: number;
  [prop: string]: unknown;

  private listeners: Map<string, ListenerFn[]>;
  private _valueOverride: string | undefined;
  private _checkedOverride: boolean | undefined;
  private _selected: boolean;
  private _templateContent: MockElement | null;

  constructor(tagName: string, attrs: Record<string, string> = {}, ownerDocument: MockDocument | null = null) {
    this.nodeType = 1;
    this.tagName = tagName.toUpperCase();
    this.nodeName = this.tagName;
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
    this._selected = this.attributes.has('selected');
    this._templateContent = this.tagName === 'TEMPLATE' ? new MockElement('fragment', {}, ownerDocument) : null;

    this.dataset = new Proxy<Record<string, string | undefined>>(
      {},
      {
        get: (_target, prop: string | symbol) => {
          if (typeof prop !== 'string') return undefined;
          return this.attributes.get(`data-${toKebabCase(prop)}`);
        },
        set: (_target, prop: string | symbol, value: string | undefined) => {
          if (typeof prop !== 'string') return false;
          this.attributes.set(`data-${toKebabCase(prop)}`, String(value ?? ''));
          return true;
        },
        deleteProperty: (_target, prop: string | symbol) => {
          if (typeof prop !== 'string') return false;
          this.attributes.delete(`data-${toKebabCase(prop)}`);
          return true;
        },
        ownKeys: () => {
          const keys: string[] = [];
          for (const k of this.attributes.keys()) {
            if (k.startsWith('data-')) keys.push(toCamelCase(k.slice(5)));
          }
          return keys;
        },
        getOwnPropertyDescriptor: (_target, prop: string | symbol) => {
          if (typeof prop !== 'string') return undefined;
          const attr = `data-${toKebabCase(prop)}`;
          if (!this.attributes.has(attr)) return undefined;
          return {
            enumerable: true,
            configurable: true,
            value: this.attributes.get(attr),
          };
        },
      }
    );
  }

  get content(): MockElement {
    return this._templateContent ?? this;
  }

  get isConnected(): boolean {
    if (!this.ownerDocument) return false;
    let cur: MockElement | null = this;
    while (cur) {
      if (cur === this.ownerDocument.documentElement) return true;
      cur = cur.parentNode;
    }
    return false;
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
    const clean = String(val ?? '').trim();
    if (clean) this.setAttribute('class', clean);
    else this.removeAttribute('class');
  }

  get name(): string {
    return this.attributes.get('name') ?? '';
  }

  set name(val: string) {
    this.setAttribute('name', val);
  }

  get type(): string {
    return (this.attributes.get('type') ?? (this.tagName === 'BUTTON' ? 'submit' : 'text')).toLowerCase();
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

  get src(): string {
    return this.attributes.get('src') ?? '';
  }

  set src(val: string) {
    this.setAttribute('src', val);
  }

  get lang(): string {
    return this.attributes.get('lang') ?? '';
  }

  set lang(val: string) {
    this.setAttribute('lang', val);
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

  get step(): string {
    return this.attributes.get('step') ?? '';
  }

  set step(val: string) {
    this.setAttribute('step', val);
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

  get selected(): boolean {
    return this._selected;
  }

  set selected(val: boolean) {
    this._selected = Boolean(val);
    if (this._selected) this.attributes.set('selected', '');
    else this.attributes.delete('selected');
  }

  get value(): string {
    if (this._valueOverride !== undefined) return this._valueOverride;
    if (this.tagName === 'SELECT') {
      const options = this.querySelectorAll('option');
      const selected = options.find((opt) => opt.selected || opt.hasAttribute('selected'));
      if (selected) return selected.value;
      if (options.length > 0) return options[0].value;
    }
    if (this.tagName === 'OPTION' && !this.attributes.has('value')) {
      return this.textContent.trim();
    }
    return this.attributes.get('value') ?? '';
  }

  set value(val: string) {
    this._valueOverride = String(val ?? '');
    if (this.tagName === 'SELECT') {
      for (const opt of this.querySelectorAll('option')) {
        opt.selected = opt.value === this._valueOverride;
      }
    } else {
      this.attributes.set('value', this._valueOverride);
    }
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
    const key = name.toLowerCase();
    return this.attributes.has(key)
      ? (this.attributes.get(key) ?? '')
      : (this.attributes.get(name) ?? null);
  }

  setAttribute(name: string, value: string): void {
    const key = name.toLowerCase();
    const str = String(value ?? '');
    this.attributes.set(key, str);
    if (key === 'value') this._valueOverride = str;
    if (key === 'checked') this._checkedOverride = true;
    if (key === 'selected') this._selected = true;
  }

  removeAttribute(name: string): void {
    const key = name.toLowerCase();
    this.attributes.delete(key);
    if (key === 'checked') this._checkedOverride = false;
    if (key === 'selected') this._selected = false;
  }

  hasAttribute(name: string): boolean {
    const key = name.toLowerCase();
    return this.attributes.has(key) || this.attributes.has(name);
  }

  appendChild<T extends MockElement | MockTextNode>(node: T): T {
    if (node instanceof MockElement && node.tagName === 'FRAGMENT') {
      for (const ch of [...node.childNodes]) {
        this.appendChild(ch);
      }
      return node;
    }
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
    if (node instanceof MockElement && node.tagName === 'FRAGMENT') {
      for (const ch of [...node.childNodes]) {
        this.insertBefore(ch, refNode);
      }
      return node;
    }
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
    if (this.tagName === 'TITLE' && this.ownerDocument) {
      this.ownerDocument._syncTitleFromElement(text);
    }
  }

  get innerText(): string {
    return this.textContent;
  }

  set innerText(value: string) {
    this.textContent = value;
  }

  get innerHTML(): string {
    if (this._templateContent) return this._templateContent.innerHTML;
    return this.childNodes.map((n) => n.toHtml()).join('');
  }

  set innerHTML(html: string) {
    const target = this._templateContent ?? this;
    for (const ch of target.childNodes) {
      ch.parentNode = null;
    }
    target.childNodes = [];
    target._valueOverride = undefined;
    const parsed = parseHtmlFragment(String(html ?? ''), this.ownerDocument);
    for (const node of parsed) {
      target.appendChild(node);
    }
    if (this.tagName === 'TITLE' && this.ownerDocument) {
      this.ownerDocument._syncTitleFromElement(this.textContent);
    }
  }

  get outerHTML(): string {
    return this.toHtml();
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
    if (this.disabled) return;
    if (this.tagName === 'INPUT' && this.type === 'checkbox') {
      this.checked = !this.checked;
    }
    const ev = new MockEvent('click', { bubbles: true, cancelable: true });
    this.dispatchEvent(ev);
    if (this.tagName === 'INPUT' && this.type === 'checkbox') {
      this.dispatchEvent(new MockEvent('change', { bubbles: true }));
    }
    if (!ev.defaultPrevented) {
      const isSubmitBtn =
        (this.tagName === 'BUTTON' && this.type === 'submit') ||
        (this.tagName === 'INPUT' && this.type === 'submit');
      if (isSubmitBtn) {
        const form = this.closest('form');
        if (form) form.submit();
      }
    }
  }

  submit(): void {
    this.dispatchEvent(new MockEvent('submit', { bubbles: true, cancelable: true }));
  }

  reset(): void {
    for (const input of this.querySelectorAll('input, textarea, select')) {
      if (input.tagName === 'INPUT' && (input.type === 'checkbox' || input.type === 'radio')) {
        input.checked = input.hasAttribute('checked');
      } else if (input.tagName === 'SELECT') {
        const firstOpt = input.querySelector('option');
        input.value = firstOpt ? firstOpt.value : '';
      } else {
        input.value = input.getAttribute('value') ?? '';
      }
    }
  }

  focus(): void {}
  blur(): void {}
  scrollTo(): void {}
  checkValidity(): boolean { return true; }
  reportValidity(): boolean { return true; }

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

  getElementById(id: string): MockElement | null {
    const walk = (node: MockElement): MockElement | null => {
      for (const ch of node.children) {
        if (ch.id === id) return ch;
        const found = walk(ch);
        if (found) return found;
      }
      return null;
    };
    return walk(this);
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
      if (current.trim()) {
        tokens.push({ type: 'compound', value: current.trim() });
        current = '';
      }
      if (tokens.length > 0 && tokens[tokens.length - 1].type === 'comb') {
        tokens.pop();
      }
      tokens.push({ type: 'comb', value: '>' });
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
  readyState: string;
  location: {
    href: string;
    pathname: string;
    search: string;
    hash: string;
    assign: (url: string) => void;
    replace: (url: string) => void;
  };
  private listeners: Map<string, ListenerFn[]>;
  private _title = '';

  constructor(pathname = '/') {
    this.documentElement = new MockElement('html', {}, this);
    this.head = new MockElement('head', {}, this);
    this.body = new MockElement('body', {}, this);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
    this.readyState = 'complete';
    this.listeners = new Map();
    this.location = {
      href: pathname,
      pathname,
      search: '',
      hash: '',
      assign: (url: string) => {
        this.location.href = url;
        this.location.pathname = url.split('?')[0].split('#')[0];
      },
      replace: (url: string) => {
        this.location.href = url;
        this.location.pathname = url.split('?')[0].split('#')[0];
      },
    };
  }

  static fromHtml(html: string, pathname = '/'): MockDocument {
    const doc = new MockDocument(pathname);
    const cleaned = html.replace(/<!doctype[^>]*>/i, '');
    const nodes = parseHtmlFragment(cleaned, doc);
    const htmlEl = nodes.find((n): n is MockElement => n instanceof MockElement && n.tagName === 'HTML');
    if (htmlEl) {
      doc.documentElement = htmlEl;
      doc.documentElement._assignOwnerDocument(doc);
      doc.head = htmlEl.querySelector('head') ?? doc.head;
      doc.body = htmlEl.querySelector('body') ?? doc.body;
      const titleEl = doc.head.querySelector('title');
      if (titleEl) doc._title = titleEl.textContent;
    } else {
      for (const n of nodes) doc.body.appendChild(n);
    }
    return doc;
  }

  get title(): string {
    const titleEl = this.head.querySelector('title');
    return titleEl ? titleEl.textContent : this._title;
  }

  set title(v: string) {
    this._title = String(v ?? '');
    const titleEl = this.head.querySelector('title');
    if (titleEl) titleEl.textContent = this._title;
  }

  _syncTitleFromElement(val: string): void {
    this._title = val;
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

  createDocumentFragment(): MockElement {
    return new MockElement('fragment', {}, this);
  }

  getElementById(id: string): MockElement | null {
    return this.documentElement.getElementById(id);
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

function createMockWindow(doc: MockDocument, storage: MockStorage, copiedTexts: string[] = []) {
  return {
    Event: MockEvent,
    document: doc,
    location: doc.location,
    localStorage: storage,
    scrollTo: () => {},
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }),
    requestAnimationFrame(cb: () => void) {
      return setTimeout(cb, 0);
    },
    cancelAnimationFrame(id: ReturnType<typeof setTimeout>) {
      clearTimeout(id);
    },
    navigator: {
      clipboard: {
        writeText: async (txt: string) => {
          copiedTexts.push(txt);
        },
      },
    },
  };
}

const MANAGED_GLOBAL_KEYS = [
  'document',
  'window',
  'localStorage',
  'location',
  'navigator',
  'fetch',
  'Event',
  'requestAnimationFrame',
  'cancelAnimationFrame',
] as const;

let savedGlobalDescriptors = new Map<string, PropertyDescriptor | undefined>();

beforeEach(() => {
  savedGlobalDescriptors = new Map();
  for (const key of MANAGED_GLOBAL_KEYS) {
    savedGlobalDescriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
});

afterEach(() => {
  for (const key of MANAGED_GLOBAL_KEYS) {
    const desc = savedGlobalDescriptors.get(key);
    if (desc) {
      Object.defineProperty(globalThis, key, desc);
    } else {
      delete (globalThis as Record<string, unknown>)[key];
    }
  }
});

function installBrowserGlobals(
  doc: MockDocument,
  storage: MockStorage,
  fetchImpl?: typeof globalThis.fetch,
  copiedTexts: string[] = []
) {
  const win = createMockWindow(doc, storage, copiedTexts);
  const assignments: Record<string, unknown> = {
    document: doc,
    window: win,
    localStorage: storage,
    location: doc.location,
    navigator: win.navigator,
    Event: MockEvent,
    requestAnimationFrame: win.requestAnimationFrame,
    cancelAnimationFrame: win.cancelAnimationFrame,
  };
  if (fetchImpl) assignments.fetch = fetchImpl;

  for (const [k, v] of Object.entries(assignments)) {
    Object.defineProperty(globalThis, k, {
      value: v,
      configurable: true,
      writable: true,
    });
  }
  return win;
}

function createCleanDb(): DatabaseSync {
  const db = getDatabase(':memory:');
  initSchema(db);
  seedDatabase(db);
  return db;
}

async function withServer(
  fn: (baseUrl: string, realFetch: typeof globalThis.fetch, db: DatabaseSync) => Promise<void>
): Promise<void> {
  const realFetch = globalThis.fetch;
  const db = createCleanDb();
  const server: http.Server = createServer(db);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await fn(baseUrl, realFetch, db);
  } finally {
    globalThis.fetch = realFetch;
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
}

interface RecordedRequest {
  method: string;
  pathWithQuery: string;
  body?: any;
}

function createCookieJarFetch(
  baseUrl: string,
  realFetch: typeof globalThis.fetch,
  options: {
    requestLog?: RecordedRequest[];
    externalHandler?: (url: string, init?: RequestInit) => Promise<Response> | Response;
  } = {}
) {
  const cookies = new Map<string, string>();

  const storeSetCookies = (res: Response) => {
    const hdrs = res.headers as Headers & { getSetCookie?: () => string[] };
    const rawList = typeof hdrs.getSetCookie === 'function'
      ? hdrs.getSetCookie()
      : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')!] : []);

    for (const raw of rawList) {
      const parts = raw.split(';').map((p) => p.trim());
      const [pair] = parts;
      if (!pair) continue;
      const eqIdx = pair.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = pair.slice(0, eqIdx).trim();
      const val = pair.slice(eqIdx + 1).trim();
      const isExpired = parts.some((p) => /^max-age=0$/i.test(p)) || val === '';
      if (isExpired) {
        cookies.delete(name);
      } else {
        cookies.set(name, val);
      }
    }
  };

  const fetchWithCookies = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const isLocal = rawUrl.startsWith('/') || rawUrl.startsWith(baseUrl);

    if (!isLocal) {
      if (options.externalHandler) {
        return options.externalHandler(rawUrl, init);
      }
      return realFetch(input, init);
    }

    const resolvedUrl = rawUrl.startsWith('/') ? `${baseUrl}${rawUrl}` : rawUrl;
    const parsed = new URL(resolvedUrl);
    const method = (init?.method ?? 'GET').toUpperCase();
    let parsedBody: any;
    if (typeof init?.body === 'string') {
      try {
        parsedBody = JSON.parse(init.body);
      } catch {
        parsedBody = init.body;
      }
    }
    options.requestLog?.push({
      method,
      pathWithQuery: `${parsed.pathname}${parsed.search}`,
      body: parsedBody,
    });

    const headers = new Headers(init?.headers || {});
    if (cookies.size > 0 && !headers.has('Cookie')) {
      const cookieHeader = Array.from(cookies.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
      headers.set('Cookie', cookieHeader);
    }

    const res = await realFetch(resolvedUrl, { ...init, headers });
    storeSetCookies(res);
    return res;
  }) as typeof globalThis.fetch;

  return { fetchWithCookies, cookies };
}

async function flushAsync(ms = 35): Promise<void> {
  await Promise.resolve();
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
    }
    await new Promise((r) => setTimeout(r, 15));
  }
}

function setFieldValue(el: MockElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new MockEvent('input', { bubbles: true }));
  el.dispatchEvent(new MockEvent('change', { bubbles: true }));
}

// ---------------------------------------------------------------------------
// Strict French-leak detector for EN mode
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
  { label: "Aujourd'hui", regex: /\baujourd['’]?hui\b/i },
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
  { label: 'Match (FR)', regex: /\bmatch\b/i },
  { label: 'DLUO', regex: /\bDLUO\b/ },
  { label: 'CA prévisionnel', regex: /\bCA\s+pr[eé]visionnel\b/i },
  { label: 'Affluence', regex: /\baffluence\b/i },
  { label: 'Froid sec / Froid vif', regex: /\b(froid\s+sec|froid\s+vif|averses|couvert|enneig)\b/i },
  { label: 'Prioritaire / Seuil / Boissons / Patisserie / Epicerie / Sale', regex: /\b(prioritaire|seuil|boissons|p[aâ]tisserie|[eé]picerie|sal[eé])\b/i },
  { label: 'French determiner/preposition', regex: /\b(votre|vos|notre|nos|dans|avec|sans|chez|avant|pendant|chaque|gratuit|gratuite|matin|ouverture|fermeture|emplacement|commerces|engagement|activit[eé])\b/i },
];

function findFrenchLeak(rawText: string): string | null {
  const sanitized = rawText
    .replace(/\bcaf[eé]s?(?=\s|$|[^a-zA-Z0-9_À-ÿ])/gi, 'cafe')
    .replace(/\bfran[cç]ais\s+or\s+english\b/gi, 'French or English')
    .replace(/\bLyon\s+Croix-Rousse\b/gi, 'Boston Common')
    .replace(/\bBoston\b/gi, 'Boston');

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

    for (const attrName of ['placeholder', 'aria-label', 'title']) {
      const val = el.getAttribute(attrName);
      if (val && val.trim()) {
        segments.push({ tag: `${tag}[${attrName}]`, id: el.id, text: val.trim() });
      }
    }

    for (const child of el.children) {
      walk(child);
    }
  };

  walk(root);
  return segments;
}

function isHiddenElement(el: MockElement): boolean {
  return (
    el.hidden ||
    el.hasAttribute('hidden') ||
    el.classList.contains('is-hidden') ||
    String(el.style.display ?? '').toLowerCase() === 'none'
  );
}

function assertZeroFrenchLeaks(
  root: MockElement,
  contextLabel: string,
  skipPredicate: (el: MockElement) => boolean = (el) =>
    isHiddenElement(el) ||
    (el.classList.contains('lang-switch-btn') && el.getAttribute('data-lang') === 'fr')
): void {
  const segments = collectVisibleTextSegments(root, skipPredicate);
  for (const seg of segments) {
    const leak = findFrenchLeak(seg.text);
    assert.equal(
      leak,
      null,
      `${contextLabel} <${seg.tag}${seg.id ? `#${seg.id}` : ''}> leaked French (${leak}) in EN mode: "${seg.text}"`
    );
  }
}

// ---------------------------------------------------------------------------
// Gate: gate_e2e_ux_fixes
// ---------------------------------------------------------------------------

describe('gate_e2e_ux_fixes: Full E2E HTTP + Frontend UX Fixes Verification', () => {
  it('1. Signup + Onboarding (auth.html + auth.js): auto-suggests 28% cost, respects manual cost=0 & threshold overrides (0, 5, default 14), and persists in SQLite', async () => {
    await withServer(async (baseUrl, realFetch) => {
      const { fetchWithCookies, cookies } = createCookieJarFetch(baseUrl, realFetch);
      const api = createApiClient(baseUrl, fetchWithCookies);
      const storage = new MockStorage();

      const authRes = await realFetch(`${baseUrl}/auth.html`);
      assert.equal(authRes.status, 200);
      const authDoc = MockDocument.fromHtml(await authRes.text(), '/auth.html');
      installBrowserGlobals(authDoc, storage, fetchWithCookies);

      const navigations: string[] = [];
      await initAuthPage({
        document: authDoc,
        api,
        storage,
        navigate: (url: string) => navigations.push(url),
        search: '?mode=signup',
      });

      // Step 1: Account registration -> POST /api/auth/register
      setFieldValue(authDoc.getElementById('ownerNameInput')!, 'Claire Bennett');
      setFieldValue(authDoc.getElementById('ownerEmailInput')!, 'claire@bostonstand.test');
      setFieldValue(authDoc.getElementById('ownerPassInput')!, 'BostonSecure2026!');
      authDoc.getElementById('accountForm')!.submit();

      await waitFor(() => !authDoc.getElementById('stepViewShop')!.classList.contains('is-hidden'));
      assert.ok(cookies.has('shopiq_session'), 'Registration must set shopiq_session cookie');

      // Step 2: Shop details
      setFieldValue(authDoc.getElementById('merchant-name')!, 'Harbor Maple Stand');
      setFieldValue(authDoc.getElementById('merchant-location')!, 'Boston Common - Tremont St');
      setFieldValue(authDoc.getElementById('merchant-category')!, 'Boissons Chaudes');
      setFieldValue(authDoc.getElementById('merchant-instagram')!, '@harbormaple');
      authDoc.getElementById('shopForm')!.submit();

      await waitFor(() => !authDoc.getElementById('stepViewProducts')!.classList.contains('is-hidden'));

      const addBtn = authDoc.getElementById('add-product-btn')!;
      const listEl = authDoc.getElementById('onboardingProductsList')!;
      assert.equal(listEl.querySelectorAll('.product-item-card').length, 0);

      // Add 3 product rows
      addBtn.click();
      addBtn.click();
      addBtn.click();
      const cards = listEl.querySelectorAll('.product-item-card');
      assert.equal(cards.length, 3, 'Should add 3 onboarding product rows');

      // Row 0: auto-suggested cost (28% of 10.00 = 2.80) + custom threshold = 5 + perishable
      const r0Name = cards[0].querySelector('.ob-name')!;
      const r0Price = cards[0].querySelector('.ob-price')!;
      const r0Cost = cards[0].querySelector('.ob-cost')!;
      const r0Stock = cards[0].querySelector('.ob-stock')!;
      const r0Threshold = cards[0].querySelector('.ob-threshold')!;
      const r0Perishable = cards[0].querySelector('.ob-perishable')!;
      const r0Expiry = cards[0].querySelector('.ob-expiry')!;

      setFieldValue(r0Name, 'Maple Hot Cocoa');
      setFieldValue(r0Price, '10');
      assert.equal(r0Cost.value, '2.80', 'Auto-suggested cost must be 28% of selling price (2.80)');
      setFieldValue(r0Stock, '20');
      setFieldValue(r0Threshold, '5');
      r0Perishable.click();
      assert.equal(r0Expiry.disabled, false, 'Checking perishable must enable expiry input');
      setFieldValue(r0Expiry, '2026-11-18');

      // Row 1: manual cost override to 0 + explicit threshold = 0
      const r1Name = cards[1].querySelector('.ob-name')!;
      const r1Price = cards[1].querySelector('.ob-price')!;
      const r1Cost = cards[1].querySelector('.ob-cost')!;
      const r1Stock = cards[1].querySelector('.ob-stock')!;
      const r1Threshold = cards[1].querySelector('.ob-threshold')!;

      setFieldValue(r1Name, 'Free Tasting Cup');
      setFieldValue(r1Price, '5.00');
      assert.equal(r1Cost.value, '1.40', 'Initial auto-suggestion should populate 1.40');
      setFieldValue(r1Cost, '0');
      // Subsequent price edit must NOT overwrite manually edited cost=0
      setFieldValue(r1Price, '6.00');
      assert.equal(r1Cost.value, '0', 'Manually edited cost=0 must be preserved on later price edits');
      setFieldValue(r1Stock, '40');
      setFieldValue(r1Threshold, '0');

      // Row 2: manual cost override + empty threshold -> default 14
      const r2Name = cards[2].querySelector('.ob-name')!;
      const r2Price = cards[2].querySelector('.ob-price')!;
      const r2Cost = cards[2].querySelector('.ob-cost')!;
      const r2Stock = cards[2].querySelector('.ob-stock')!;
      const r2Threshold = cards[2].querySelector('.ob-threshold')!;

      setFieldValue(r2Name, 'Spiced Cider');
      setFieldValue(r2Cost, '2.10');
      setFieldValue(r2Price, '8.00');
      assert.equal(r2Cost.value, '2.10', 'Manual cost must not be overwritten by price edit');
      setFieldValue(r2Stock, '18');
      setFieldValue(r2Threshold, '');

      // Submit Step 3 -> POST /api/onboarding/setup
      authDoc.getElementById('onboarding-form')!.submit();
      await waitFor(() => navigations.length > 0);
      assert.deepEqual(navigations, ['/app.html']);

      // Verify persistence in SQLite via GET /api/products & GET /api/onboarding/status
      const status = await api.getOnboardingStatus();
      assert.equal(status.completed, true);
      assert.equal(status.merchant.name, 'Harbor Maple Stand');
      assert.equal(status.merchant.owner_name, 'Claire Bennett');

      const products = await api.getProducts();
      assert.equal(products.length, 3);

      const cocoa = products.find((p: any) => p.name === 'Maple Hot Cocoa');
      const tasting = products.find((p: any) => p.name === 'Free Tasting Cup');
      const cider = products.find((p: any) => p.name === 'Spiced Cider');

      assert.ok(cocoa, 'Maple Hot Cocoa must persist in SQLite');
      assert.equal(Number(cocoa.price), 10);
      assert.equal(Number(cocoa.cost), 2.8);
      assert.equal(Number(cocoa.stock), 20);
      assert.equal(Number(cocoa.threshold), 5);
      assert.equal(Number(cocoa.perishable), 1);
      assert.equal(cocoa.expiry_date, '2026-11-18');

      assert.ok(tasting, 'Free Tasting Cup must persist in SQLite');
      assert.equal(Number(tasting.price), 6);
      assert.equal(Number(tasting.cost), 0);
      assert.equal(Number(tasting.stock), 40);
      assert.equal(Number(tasting.threshold), 0);

      assert.ok(cider, 'Spiced Cider must persist in SQLite');
      assert.equal(Number(cider.price), 8);
      assert.equal(Number(cider.cost), 2.1);
      assert.equal(Number(cider.stock), 18);
      assert.equal(Number(cider.threshold), 14);
    });
  });

  it('2. Catalog Add & Edit (catalogView.js -> POST /api/products & PATCH /api/products/:id): auto-cost, threshold 0/14, edit modal persistence, and translated categories', async () => {
    await withServer(async (baseUrl, realFetch) => {
      const requestLog: RecordedRequest[] = [];
      const { fetchWithCookies } = createCookieJarFetch(baseUrl, realFetch, { requestLog });
      const api = createApiClient(baseUrl, fetchWithCookies);
      const storage = new MockStorage();

      await api.register({
        owner_name: 'Claire Bennett',
        email: 'catalog@bostonstand.test',
        password: 'BostonSecure2026!',
      });
      await api.submitOnboardingSetup({
        name: 'Harbor Maple Stand',
        owner_name: 'Claire Bennett',
        location: 'Boston Common',
        category: 'Boissons Chaudes',
        instagram: '@harbormaple',
        products: [],
      });

      const appHtml = await (await realFetch(`${baseUrl}/app.html`)).text();
      const appDoc = MockDocument.fromHtml(appHtml, '/app.html');
      const appWin = installBrowserGlobals(appDoc, storage, fetchWithCookies);
      setLocale('fr', { storage, document: appDoc });

      const shell = await initAppShell({
        document: appDoc,
        window: appWin,
        api,
        storage,
        navigate: () => {},
      });
      assert.ok(shell && !('redirected' in shell));
      await flushAsync(60);

      try {
        shell.switchView('products');
        const catalogEl = appDoc.getElementById('view-products')!;
        const openModalBtn = catalogEl.querySelector('#openProductModalBtn')!;
        const addForm = catalogEl.querySelector('#addProductForm')!;
        const nameInput = catalogEl.querySelector('#modalProdName')!;
        const catSelect = catalogEl.querySelector('#modalProdCategory')!;
        const sensSelect = catalogEl.querySelector('#modalProdSensitivity')!;
        const stockInput = catalogEl.querySelector('#modalProdStock')!;
        const thresholdInput = catalogEl.querySelector('#modalProdThreshold')!;
        const priceInput = catalogEl.querySelector('#modalProdPrice')!;
        const costInput = catalogEl.querySelector('#modalProdCost')!;
        const costHint = catalogEl.querySelector('#modalSuggestedCostHint')!;

        // A. Add product with auto-suggested cost (28% of 10 = 2.80) and empty threshold -> defaults to 14
        openModalBtn.click();
        setFieldValue(nameInput, 'Iced Matcha');
        setFieldValue(catSelect, 'Boissons Chaudes');
        setFieldValue(sensSelect, 'Neutre');
        setFieldValue(priceInput, '10');
        assert.equal(costInput.value, '2.80', 'Modal must auto-suggest 28% cost');
        assert.equal(costHint.hidden, false, 'Suggested cost hint must be visible');
        setFieldValue(stockInput, '25');
        setFieldValue(thresholdInput, '');
        addForm.submit();

        await waitFor(() => catalogEl.textContent.includes('Iced Matcha'));
        await flushAsync(40);

        // B. Add product with explicit threshold = 0
        openModalBtn.click();
        setFieldValue(nameInput, 'Seasonal Sticker');
        setFieldValue(catSelect, 'Merchandise');
        setFieldValue(priceInput, '3.50');
        setFieldValue(costInput, '0.75');
        setFieldValue(stockInput, '50');
        setFieldValue(thresholdInput, '0');
        addForm.submit();

        await waitFor(() => catalogEl.textContent.includes('Seasonal Sticker'));
        await flushAsync(40);

        const afterCreates = await api.getProducts();
        const matcha = afterCreates.find((p: any) => p.name === 'Iced Matcha');
        const sticker = afterCreates.find((p: any) => p.name === 'Seasonal Sticker');
        assert.ok(matcha, 'Iced Matcha must persist in SQLite');
        assert.equal(Number(matcha.cost), 2.8);
        assert.equal(Number(matcha.threshold), 14);
        assert.ok(sticker, 'Seasonal Sticker must persist in SQLite');
        assert.equal(Number(sticker.threshold), 0);

        // C. Edit Iced Matcha via [data-action="edit"] -> real PATCH /api/products/:id
        const editBtn = catalogEl.querySelector(`[data-action="edit"][data-id="${matcha.id}"]`);
        assert.ok(editBtn, 'Expected [data-action="edit"] button for Iced Matcha');
        editBtn.click();

        const modal = catalogEl.querySelector('#productModal')!;
        assert.equal(modal.classList.contains('is-hidden'), false, 'Edit modal must open');
        assert.equal(nameInput.value, 'Iced Matcha');
        assert.equal(thresholdInput.value, '14');
        assert.equal(costInput.value, '2.8');

        setFieldValue(nameInput, 'Caramel Liege Waffle');
        setFieldValue(catSelect, 'Pâtisserie');
        setFieldValue(priceInput, '7.50');
        setFieldValue(costInput, '2.15');
        setFieldValue(stockInput, '30');
        setFieldValue(thresholdInput, '6');
        addForm.submit();

        await waitFor(() => catalogEl.textContent.includes('Caramel Liege Waffle'));
        await flushAsync(40);

        const patchReq = requestLog.find(
          (r) => r.method === 'PATCH' && r.pathWithQuery === `/api/products/${matcha.id}`
        );
        assert.ok(patchReq, 'Editing via modal must issue real PATCH /api/products/:id');

        const afterEdit = await api.getProducts();
        const edited = afterEdit.find((p: any) => p.id === matcha.id);
        assert.ok(edited, 'Edited product must remain in SQLite');
        assert.equal(edited.name, 'Caramel Liege Waffle');
        assert.equal(edited.category, 'Pâtisserie');
        assert.equal(Number(edited.price), 7.5);
        assert.equal(Number(edited.cost), 2.15);
        assert.equal(Number(edited.stock), 30);
        assert.equal(Number(edited.threshold), 6);

        // Verify catalog table reflects updated values in FR
        const editedRowFr = catalogEl
          .querySelectorAll('#catalogTableBody tr')
          .find((tr) => tr.getAttribute('data-product-id') === String(matcha.id));
        assert.ok(editedRowFr);
        assert.ok(editedRowFr.textContent.includes('Caramel Liege Waffle'));
        assert.ok(editedRowFr.textContent.includes('Pâtisserie'));
        assert.ok(editedRowFr.textContent.includes('30'));
        assert.ok(editedRowFr.textContent.includes('6'));
        assert.ok(editedRowFr.textContent.includes('$7.50'));
        assert.ok(editedRowFr.textContent.includes('2.15'));

        // Switch to EN -> category in table translates to 'Pastry'
        setLocale('en', { storage, document: appDoc });
        await flushAsync(40);

        const editedRowEn = catalogEl
          .querySelectorAll('#catalogTableBody tr')
          .find((tr) => tr.getAttribute('data-product-id') === String(matcha.id));
        assert.ok(editedRowEn);
        assert.equal(translateCategory('Pâtisserie', 'en'), 'Pastry');
        assert.ok(editedRowEn.textContent.includes('Pastry'), 'EN catalog table must display translated category "Pastry"');
        assert.equal(editedRowEn.textContent.includes('Pâtisserie'), false, 'EN catalog table must not leak "Pâtisserie"');
      } finally {
        shell.destroy?.();
      }
    });
  });

  it('3. Full EN switch end-to-end: backend APIs (/api/context, /api/copilot/generate, /api/copilot/sos), appShell fr->en refetch, all views + EN sample CSV, auth.html, and index.html with zero French leaks', async () => {
    await withServer(async (baseUrl, realFetch) => {
      const requestLog: RecordedRequest[] = [];
      const { fetchWithCookies } = createCookieJarFetch(baseUrl, realFetch, { requestLog });
      const api = createApiClient(baseUrl, fetchWithCookies);
      const storage = new MockStorage();

      await api.register({
        owner_name: 'Claire Bennett',
        email: 'en-switch@bostonstand.test',
        password: 'BostonSecure2026!',
      });
      await api.submitOnboardingSetup({
        name: 'Beacon Hill Stand',
        owner_name: 'Claire Bennett',
        location: 'Boston Common - Tremont St',
        category: 'Boissons Chaudes',
        instagram: '@beaconhillstand',
        products: [
          {
            name: 'Spiced Hot Chocolate',
            category: 'Boissons Chaudes',
            price: 6.5,
            cost: 1.8,
            stock: 42,
            threshold: 15,
            perishable: true,
            expiry_date: '2026-11-18',
            sensitivity: 'Froid',
          },
          {
            name: 'Liege Waffle',
            category: 'Pâtisserie',
            price: 5.0,
            cost: 1.2,
            stock: 10,
            threshold: 14,
            perishable: true,
            expiry_date: '2026-11-18',
            sensitivity: 'Neutre',
          },
        ],
      });

      // A. Direct HTTP EN API verification
      const contextEn = await api.getContext('2026-11-17', 'en');
      assert.ok(Array.isArray(contextEn.weather) && contextEn.weather.length > 0);
      assert.ok(Array.isArray(contextEn.events) && contextEn.events.length > 0);
      assert.equal(findFrenchLeak(JSON.stringify(contextEn.weather)), null, 'GET /api/context?lang=en weather must have zero French leaks');
      assert.equal(findFrenchLeak(JSON.stringify(contextEn.events)), null, 'GET /api/context?lang=en events must have zero French leaks');

      const copilotEn = await api.generateCopilot('2026-11-17', 'en');
      assert.equal(copilotEn.brief?.language, 'en');
      assert.equal(copilotEn.sos?.language, 'en');
      const copilotStrings = JSON.stringify({
        headline: copilotEn.brief?.headline,
        text: copilotEn.brief?.text,
        actions: copilotEn.brief?.actions,
        context_summary: copilotEn.brief?.context_summary,
        dominant_weather: copilotEn.forecast?.dominant_weather,
        sos_caption: copilotEn.sos?.caption,
      });
      assert.equal(findFrenchLeak(copilotStrings), null, `POST /api/copilot/generate (en) leaked French: ${copilotStrings}`);

      const sosWarmEn = await api.generateSocialPost('warm', '2026-11-17', 'en');
      assert.equal(sosWarmEn.sos?.language, 'en');
      assert.equal(
        findFrenchLeak(JSON.stringify({
          caption: sosWarmEn.sos?.caption,
          weather: sosWarmEn.sos?.weather_summary,
          event: sosWarmEn.sos?.event_summary,
        })),
        null,
        'POST /api/copilot/sos warm (en) must have zero French leaks'
      );

      const sosCelticsEn = await api.generateSocialPost('celtics', '2026-11-17', 'en');
      assert.equal(sosCelticsEn.sos?.language, 'en');
      assert.equal(
        findFrenchLeak(JSON.stringify({
          caption: sosCelticsEn.sos?.caption,
          weather: sosCelticsEn.sos?.weather_summary,
          event: sosCelticsEn.sos?.event_summary,
        })),
        null,
        'POST /api/copilot/sos celtics (en) must have zero French leaks'
      );

      // B. app.html + initAppShell: start in FR, click topbar EN switcher -> refetches /api/context?lang=en + updates all views
      const appHtml = await (await realFetch(`${baseUrl}/app.html`)).text();
      const appDoc = MockDocument.fromHtml(appHtml, '/app.html');
      const appWin = installBrowserGlobals(appDoc, storage, fetchWithCookies);
      setLocale('fr', { storage, document: appDoc });

      const shell = await initAppShell({
        document: appDoc,
        window: appWin,
        api,
        storage,
        navigate: () => {},
      });
      assert.ok(shell && !('redirected' in shell));
      await flushAsync(80);

      try {
        const beforeSwitchLogLen = requestLog.length;
        const enBtn = appDoc.querySelector('.app-topbar .lang-switch-btn[data-lang="en"]');
        assert.ok(enBtn, 'Topbar EN switcher button must exist in app.html');
        enBtn.click();

        await waitFor(() =>
          requestLog
            .slice(beforeSwitchLogLen)
            .some((r) => r.method === 'GET' && r.pathWithQuery.includes('/api/context') && r.pathWithQuery.includes('lang=en'))
        );
        await waitFor(() =>
          requestLog
            .slice(beforeSwitchLogLen)
            .some((r) => r.method === 'POST' && r.pathWithQuery === '/api/copilot/generate' && r.body?.lang === 'en')
        );
        await waitFor(
          () => !appDoc.getElementById('dashBriefHeadline')!.textContent.includes('Affluence'),
          3000
        );
        await flushAsync(80);

        assert.equal(getLocale(storage), 'en');
        assert.equal(appDoc.documentElement.lang, 'en');

        // Verify shell chrome & all views in EN
        assertZeroFrenchLeaks(appDoc.querySelector('.app-sidebar')!, 'appSidebar (EN)');
        assertZeroFrenchLeaks(appDoc.querySelector('.app-topbar')!, 'appTopbar (EN)');
        assertZeroFrenchLeaks(appDoc.getElementById('view-dashboard')!, 'dashboardView (EN)');

        // Check dashboard weekly chart mode in EN too
        const weeklyBtn = appDoc
          .getElementById('view-dashboard')!
          .querySelector('[data-chart-mode="weekly"]');
        assert.ok(weeklyBtn, 'Weekly chart mode toggle must exist');
        weeklyBtn.click();
        assertZeroFrenchLeaks(appDoc.getElementById('view-dashboard')!, 'dashboardView weekly (EN)');

        // Catalog view in EN
        shell.switchView('products');
        const catalogEl = appDoc.getElementById('view-products')!;
        assert.ok(catalogEl.textContent.includes('Hot Drinks'), 'Catalog must translate Boissons Chaudes -> Hot Drinks');
        assert.ok(catalogEl.textContent.includes('Pastry'), 'Catalog must translate Pâtisserie -> Pastry');
        assertZeroFrenchLeaks(catalogEl, 'catalogView (EN)');

        // Sales view in EN + EN sample CSV import via real POST /api/sales/import-batch
        shell.switchView('sales');
        const salesEl = appDoc.getElementById('view-sales')!;
        assertZeroFrenchLeaks(salesEl, 'salesView initial (EN)');
        const sampleCsvBtn = salesEl.querySelector('#loadSampleCsvBtn')!;
        assert.ok(sampleCsvBtn, '#loadSampleCsvBtn must exist in salesView');
        sampleCsvBtn.click();

        await waitFor(() => salesEl.textContent.includes('Spiced Hot Cider'));
        await flushAsync(60);

        const salesFromDb = await api.getSales();
        assert.equal(salesFromDb.history.length, 3, 'EN sample CSV must persist 3 history rows in SQLite');
        assert.ok(salesFromDb.history.some((h: any) => h.product_name === 'Spiced Hot Chocolate'));
        assert.ok(salesFromDb.history.some((h: any) => h.product_name === 'Liege Waffle'));
        assert.ok(salesFromDb.history.some((h: any) => h.product_name === 'Spiced Hot Cider'));
        assertZeroFrenchLeaks(salesEl, 'salesView after EN sample CSV (EN)');

        // Social view in EN (including sample photo analysis)
        shell.switchView('sos');
        const socialEl = appDoc.getElementById('view-sos')!;
        await flushAsync(60);
        assertZeroFrenchLeaks(socialEl, 'socialView (EN)');

        const samplePhotoBtn = socialEl.querySelector('#sosSamplePhotoBtn')!;
        samplePhotoBtn.click();
        await waitFor(() => socialEl.textContent.includes(t('social.statusAnalyzed', undefined, 'en')), 1500);
        assertZeroFrenchLeaks(socialEl, 'socialView after sample photo (EN)');

        // Copilot & Settings views in EN
        shell.switchView('chat');
        await flushAsync(40);
        assertZeroFrenchLeaks(appDoc.getElementById('view-chat')!, 'copilotView (EN)');

        shell.switchView('settings');
        await flushAsync(40);
        assertZeroFrenchLeaks(appDoc.getElementById('view-settings')!, 'settingsView (EN)');
      } finally {
        shell.destroy?.();
      }

      // C. auth.html + auth.js in EN (all 3 steps, fresh unauthenticated session)
      const authCookieJar = createCookieJarFetch(baseUrl, realFetch);
      const authApi = createApiClient(baseUrl, authCookieJar.fetchWithCookies);
      const authHtml = await (await realFetch(`${baseUrl}/auth.html`)).text();
      const authDoc = MockDocument.fromHtml(authHtml, '/auth.html');
      const authStorage = new MockStorage();
      setLocale('fr', { storage: authStorage, document: authDoc });
      installBrowserGlobals(authDoc, authStorage, authCookieJar.fetchWithCookies);

      await initAuthPage({
        document: authDoc,
        api: authApi,
        storage: authStorage,
        navigate: () => {},
        search: '?mode=signup',
      });
      authDoc.querySelector('.lang-switch-btn[data-lang="en"]')!.click();
      await flushAsync(40);
      assert.equal(authDoc.documentElement.lang, 'en');
      assertZeroFrenchLeaks(authDoc.body, 'auth.html step 1 (EN)');

      // Step 2 & Step 3 visibility audit in EN
      setFieldValue(authDoc.getElementById('ownerNameInput')!, 'Claire Bennett');
      setFieldValue(authDoc.getElementById('ownerEmailInput')!, 'en-auth-steps@bostonstand.test');
      setFieldValue(authDoc.getElementById('ownerPassInput')!, 'BostonSecure2026!');
      authDoc.getElementById('accountForm')!.submit();
      await waitFor(() => !authDoc.getElementById('stepViewShop')!.classList.contains('is-hidden'));
      assertZeroFrenchLeaks(authDoc.body, 'auth.html step 2 (EN)');

      setFieldValue(authDoc.getElementById('merchant-name')!, 'Beacon Hill Stand');
      authDoc.getElementById('shopForm')!.submit();
      await waitFor(() => !authDoc.getElementById('stepViewProducts')!.classList.contains('is-hidden'));
      authDoc.getElementById('add-product-btn')!.click();
      assertZeroFrenchLeaks(authDoc.body, 'auth.html step 3 (EN)');

      // D. index.html + landing.js in EN
      const indexHtml = await (await realFetch(`${baseUrl}/index.html`)).text();
      const landingDoc = MockDocument.fromHtml(indexHtml, '/index.html');
      const landingStorage = new MockStorage();
      setLocale('fr', { storage: landingStorage, document: landingDoc });
      installBrowserGlobals(landingDoc, landingStorage, fetchWithCookies);

      await initLandingPage({
        document: landingDoc,
        api,
        storage: landingStorage,
        clipboard: { writeText: async () => {} },
      });
      landingDoc.querySelector('.lang-switch-btn[data-lang="en"]')!.click();
      await flushAsync(40);
      assert.equal(landingDoc.documentElement.lang, 'en');

      for (const tab of landingDoc.querySelectorAll('[data-day-tab]')) {
        tab.click();
        assertZeroFrenchLeaks(landingDoc.body, `index.html tab=${tab.getAttribute('data-day-tab')} (EN)`);
      }
      landingDoc.querySelector('[data-billing="yearly"], [data-billing="annual"]')?.click();
      assertZeroFrenchLeaks(landingDoc.body, 'index.html annual billing (EN)');
    });
  });

  it('4. AI Copilot Markdown rendering (copilotView.js + markdown.js over real POST /api/chat): renders headings, lists, bold, inline code, fenced code blocks, and tables inside .chat-markdown while escaping <script> / raw HTML', async () => {
    const prevGeminiKey = process.env.GEMINI_API_KEY;
    const prevOpenAiKey = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    process.env.GEMINI_API_KEY = 'AIzaSyTestIntegrationKeyForCopilotMarkdown123456';

    const markdownReply = [
      '# Morning Action Plan',
      '',
      '## Priority Stock Overview',
      '',
      '### Key Takeaways',
      '',
      '- Push **Spiced Hot Chocolate** before `18:00`',
      '- Highlight **Liege Waffle** bundles',
      '',
      'Run the quick check: `npm run test:e2e`',
      '',
      '```js',
      'const targetMargin = 0.72;',
      'console.log("Ready", targetMargin);',
      '```',
      '',
      '| Item | Stock | Margin |',
      '| :--- | :---: | ---: |',
      '| Spiced Hot Chocolate | 42 | 72% |',
      '| Liege Waffle | 10 | 76% |',
      '',
      '<script>window.__assistantXss = true;</script><img src=x onerror=alert(1)>',
    ].join('\n');

    try {
      await withServer(async (baseUrl, realFetch) => {
        const requestLog: RecordedRequest[] = [];
        const { fetchWithCookies } = createCookieJarFetch(baseUrl, realFetch, { requestLog });

        // Route localhost HTTP to real server; mock upstream Gemini API response
        const wrappedFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
          const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
          if (urlStr.includes('generativelanguage.googleapis.com')) {
            return new Response(
              JSON.stringify({
                candidates: [
                  {
                    content: {
                      role: 'model',
                      parts: [{ text: markdownReply }],
                    },
                  },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return fetchWithCookies(input, init);
        }) as typeof globalThis.fetch;

        const api = createApiClient(baseUrl, wrappedFetch);
        const storage = new MockStorage();

        await api.register({
          owner_name: 'Claire Bennett',
          email: 'copilot-md@bostonstand.test',
          password: 'BostonSecure2026!',
        });
        await api.submitOnboardingSetup({
          name: 'Beacon Hill Stand',
          owner_name: 'Claire Bennett',
          location: 'Boston Common',
          category: 'Boissons Chaudes',
          instagram: '@beaconhillstand',
          products: [
            {
              name: 'Spiced Hot Chocolate',
              category: 'Boissons Chaudes',
              price: 6.5,
              cost: 1.8,
              stock: 42,
              threshold: 15,
              perishable: true,
              expiry_date: '2026-11-18',
              sensitivity: 'Froid',
            },
          ],
        });

        const appHtml = await (await realFetch(`${baseUrl}/app.html`)).text();
        const appDoc = MockDocument.fromHtml(appHtml, '/app.html');
        const appWin = installBrowserGlobals(appDoc, storage, wrappedFetch);
        setLocale('en', { storage, document: appDoc });

        const shell = await initAppShell({
          document: appDoc,
          window: appWin,
          api,
          storage,
          navigate: () => {},
        });
        assert.ok(shell && !('redirected' in shell));
        await flushAsync(60);

        try {
          shell.switchView('chat');
          const chatEl = appDoc.getElementById('view-chat')!;
          const chatInput = chatEl.querySelector('#chatInput')!;
          const chatForm = chatEl.querySelector('#chatForm')!;
          const chatMessages = chatEl.querySelector('#chatMessages')!;

          const userXssPrompt = 'Show plan <script>alert("user_xss")</script> **not-bold**';
          setFieldValue(chatInput, userXssPrompt);
          chatForm.submit();

          await waitFor(() => chatMessages.querySelectorAll('div.chat-markdown').length > 0, 3000);
          await flushAsync(40);

          // Confirm real POST /api/chat was invoked
          const chatReq = requestLog.find((r) => r.method === 'POST' && r.pathWithQuery === '/api/chat');
          assert.ok(chatReq, 'Submitting chat form must hit real POST /api/chat');
          assert.equal(chatReq.body?.lang, 'en');

          // User message must be safely escaped plain text, never rendered as Markdown or HTML
          const userBubbles = chatMessages.querySelectorAll('.chat-bubble.is-user');
          assert.equal(userBubbles.length, 1);
          assert.equal(userBubbles[0].querySelectorAll('div.chat-markdown').length, 0);
          assert.equal(userBubbles[0].querySelectorAll('script').length, 0);
          assert.equal(userBubbles[0].querySelectorAll('strong').length, 0);
          assert.ok(userBubbles[0].textContent.includes('<script>alert("user_xss")</script>'));

          // Assistant response must render inside <div class="chat-markdown">
          const mdBlocks = chatMessages.querySelectorAll('div.chat-markdown');
          assert.equal(mdBlocks.length, 1);
          const md = mdBlocks[0];

          assert.equal(md.querySelector('h1')?.textContent.trim(), 'Morning Action Plan');
          assert.equal(md.querySelector('h2')?.textContent.trim(), 'Priority Stock Overview');
          assert.equal(md.querySelector('h3')?.textContent.trim(), 'Key Takeaways');

          const ul = md.querySelector('ul');
          assert.ok(ul, 'Expected <ul> inside .chat-markdown');
          assert.equal(ul.querySelectorAll('li').length, 2, 'Expected 2 <li> items');
          assert.ok(
            md.querySelectorAll('strong').some((el) => el.textContent.includes('Spiced Hot Chocolate')),
            'Expected <strong> for **Spiced Hot Chocolate**'
          );

          const preCode = md.querySelector('pre > code');
          assert.ok(preCode, 'Expected <pre><code> fenced code block');
          assert.ok(preCode.textContent.includes('const targetMargin = 0.72;'));

          const inlineCodeNodes = md.querySelectorAll('code').filter((c) => c.parentNode?.tagName !== 'PRE');
          assert.ok(
            inlineCodeNodes.some((c) => c.textContent.includes('18:00') || c.textContent.includes('npm run test:e2e')),
            'Expected inline <code> elements'
          );

          const table = md.querySelector('table');
          assert.ok(table, 'Expected <table> inside .chat-markdown');
          assert.equal(table.querySelectorAll('thead th').length, 3);
          assert.equal(table.querySelectorAll('tbody tr').length, 2);

          // Raw # heading markers must NOT leak into rendered textContent
          assert.equal(md.textContent.includes('# Morning Action Plan'), false);
          assert.equal(md.textContent.includes('## Priority Stock Overview'), false);
          assert.equal(md.textContent.includes('### Key Takeaways'), false);

          // XSS tags in assistant response must be escaped, never live DOM nodes
          assert.equal(chatMessages.querySelectorAll('script').length, 0);
          assert.equal(chatMessages.querySelectorAll('img').length, 0);
          assert.ok(md.textContent.includes('<script>window.__assistantXss = true;</script>'));

          // Direct renderMarkdown unit sanity check for exported function
          const renderedDirect = renderMarkdown('# Hello\n\n- **Bold** `code`');
          assert.ok(renderedDirect.includes('<h1>Hello</h1>'));
          assert.ok(renderedDirect.includes('<ul><li><strong>Bold</strong> <code>code</code></li></ul>'));
        } finally {
          shell.destroy?.();
        }
      });
    } finally {
      if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGeminiKey;
      if (prevOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevOpenAiKey;
    }
  });
});
