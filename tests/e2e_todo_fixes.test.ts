import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import { createServer } from '../src/api/server.ts';
import { loadDotEnv } from '../src/config/env.ts';
import { createApiClient } from '../public/js/api.js';
import {
  TRANSLATIONS,
  getLocale,
  setLocale,
  t,
} from '../public/js/i18n.js';
import { initLandingPage } from '../public/js/landing.js';
import { initAuthPage } from '../public/js/auth.js';
import { initAppShell } from '../public/js/appShell.js';

const WORKTREE_ROOT = path.resolve(import.meta.dirname, '..');

// ---------------------------------------------------------------------------
// Lightweight Mock DOM & Storage (supports CSS4 [attr="val" i], templates, SVG)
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

// ---------------------------------------------------------------------------
// Global & Server Helpers
// ---------------------------------------------------------------------------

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

async function withServer(fn: (baseUrl: string, realFetch: typeof globalThis.fetch) => Promise<void>): Promise<void> {
  const realFetch = globalThis.fetch;
  const server: http.Server = createServer(':memory:');
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await fn(baseUrl, realFetch);
  } finally {
    globalThis.fetch = realFetch;
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function createOriginFetch(
  baseUrl: string,
  realFetch: typeof globalThis.fetch,
  externalHandler?: (url: string, init?: RequestInit) => Promise<Response> | Response
): typeof globalThis.fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (raw.startsWith('/')) {
      return realFetch(`${baseUrl}${raw}`, init);
    }
    if (raw.startsWith(baseUrl) || raw.startsWith('http://127.0.0.1') || raw.startsWith('http://localhost')) {
      return realFetch(input, init);
    }
    if (externalHandler) {
      return externalHandler(raw, init);
    }
    return realFetch(input, init);
  }) as typeof globalThis.fetch;
}

async function flushAsync(ms = 25): Promise<void> {
  await Promise.resolve();
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate: () => boolean, timeoutMs = 2500): Promise<void> {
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

function isElementVisible(el: MockElement | null, stopAtContainer?: MockElement | null): boolean {
  if (!el || !el.isConnected) return false;
  let cur: MockElement | null = el;
  while (cur) {
    if (stopAtContainer && cur === stopAtContainer) break;
    if (cur.hidden || cur.hasAttribute('hidden')) return false;
    if (String(cur.style.display ?? '').toLowerCase() === 'none') return false;
    if (cur.classList.contains('hidden') || cur.classList.contains('is-hidden')) return false;
    if (cur.getAttribute('aria-hidden') === 'true') return false;
    cur = cur.parentNode;
  }
  return true;
}

function flattenDictionary(obj: Record<string, unknown>, prefix = ''): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flattenDictionary(v as Record<string, unknown>, key));
    } else {
      out[key] = v;
    }
  }
  return out;
}

function saveAndClearEnv(keys: string[]): () => void {
  const prev = new Map<string, string | undefined>();
  for (const key of keys) {
    prev.set(key, process.env[key]);
    delete process.env[key];
  }
  return () => {
    for (const [key, val] of prev.entries()) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  };
}

async function seedOnboardedMerchant(api: ReturnType<typeof createApiClient>) {
  return api.submitOnboardingSetup({
    name: 'Le Chalet Gourmand',
    owner_name: 'Camille Laurent',
    location: 'Boston Common - Tremont St',
    category: 'Crêpes, Gaufres & Boissons Chaudes',
    instagram: '@chaletgourmand_boston',
    products: [
      {
        name: 'Chocolat Chaud Grand Cru',
        category: 'Boissons Chaudes',
        price: 5.5,
        cost: 1.5,
        stock: 25,
        threshold: 8,
        perishable: true,
        expiry_date: '2026-11-18',
        sensitivity: 'Froid',
      },
      {
        name: 'Gaufre de Liège',
        category: 'Pâtisserie',
        price: 4.5,
        cost: 1.1,
        stock: 5,
        threshold: 10,
        perishable: true,
        expiry_date: '2026-11-19',
        sensitivity: 'Neutre',
      },
    ],
  });
}

// ---------------------------------------------------------------------------
// 1. E2E: Merchant & Owner Identity Persistence (TODO #1)
// ---------------------------------------------------------------------------

test('e2e(TODO #1): owner_name persists from auth.html onboarding through appShell topbar, settingsView update & instagram clearing across reloads', async () => {
  await withServer(async (baseUrl, realFetch) => {
    const originFetch = createOriginFetch(baseUrl, realFetch);
    const api = createApiClient(baseUrl, originFetch);
    const storage = new MockStorage();

    // 1. Register via auth.html + initAuthPage with #ownerNameInput
    const authRes = await realFetch(`${baseUrl}/auth.html`);
    assert.equal(authRes.status, 200);
    const authDoc = MockDocument.fromHtml(await authRes.text(), '/auth.html');
    installBrowserGlobals(authDoc, storage, originFetch);

    const authNavs: string[] = [];
    await initAuthPage({
      document: authDoc,
      api,
      storage,
      navigate: (url: string) => authNavs.push(url),
      search: '?mode=signup',
    });

    setFieldValue(authDoc.getElementById('ownerNameInput')!, 'Camille Laurent');
    setFieldValue(authDoc.getElementById('ownerEmailInput')!, 'camille@chaletgourmand.com');
    setFieldValue(authDoc.getElementById('ownerPassInput')!, 'Boston2026!');
    authDoc.getElementById('accountForm')!.submit();
    await flushAsync();

    setFieldValue(authDoc.getElementById('merchant-name')!, 'Le Chalet Gourmand');
    setFieldValue(authDoc.getElementById('merchant-location')!, 'Boston Common - Tremont St');
    setFieldValue(authDoc.getElementById('merchant-category')!, 'Crêpes, Gaufres & Boissons Chaudes');
    setFieldValue(authDoc.getElementById('merchant-instagram')!, '@chaletgourmand_boston');
    authDoc.getElementById('shopForm')!.submit();
    await flushAsync();

    authDoc.getElementById('onboarding-form')!.submit();
    await waitFor(() => authNavs.length > 0);
    assert.deepEqual(authNavs, ['/app.html']);

    // Verify SQLite persisted owner_name via GET /api/onboarding/status
    const statusAfterSetup = await api.getOnboardingStatus();
    assert.equal(statusAfterSetup.completed, true);
    assert.equal(statusAfterSetup.merchant.owner_name, 'Camille Laurent');
    assert.equal(statusAfterSetup.merchant.instagram_handle, '@chaletgourmand_boston');

    // 2. Mount app.html with stale localStorage overrides; topbar MUST prioritize merchant.owner_name
    storage.setItem('shopiq_owner_name', 'StaleLocalOwner');
    storage.setItem('shopiq_settings_prefs', JSON.stringify({ firstName: 'StalePrefOwner' }));

    const appHtml = await (await realFetch(`${baseUrl}/app.html`)).text();
    const appDoc = MockDocument.fromHtml(appHtml, '/app.html');
    const win = installBrowserGlobals(appDoc, storage, originFetch);

    const shell = await initAppShell({
      document: appDoc,
      window: win,
      api,
      storage,
      navigate: () => {},
    });
    assert.ok(shell && !('redirected' in shell));
    await flushAsync(60);

    try {
      assert.equal(appDoc.getElementById('topbarOwnerName')?.textContent.trim(), 'Camille Laurent');
      assert.equal(appDoc.getElementById('topbarAvatar')?.textContent.trim().toUpperCase(), 'C');

      // 3. Switch to settingsView, verify #setFirstNameInput hydration, update owner_name & clear instagram to ""
      shell.switchView('settings');
      const settingsContainer = appDoc.getElementById('view-settings')!;
      const firstNameInput = settingsContainer.querySelector('#setFirstNameInput');
      assert.ok(firstNameInput, '#setFirstNameInput must exist in settingsView');
      assert.equal(firstNameInput.value, 'Camille Laurent', '#setFirstNameInput must hydrate from SQLite owner_name');

      const instaInput =
        settingsContainer.querySelector('#setInstagramInput') ??
        settingsContainer.querySelectorAll('input').find((el) =>
          /instagram|insta|handle/i.test(`${el.id} ${el.name} ${el.placeholder}`)
        );
      assert.ok(instaInput, 'Instagram input must exist in settingsView');
      assert.equal(instaInput.value, '@chaletgourmand_boston');

      setFieldValue(firstNameInput, 'Camille Dupont');
      setFieldValue(instaInput, '');

      const settingsForm = firstNameInput.closest('form') ?? settingsContainer.querySelector('form')!;
      settingsForm.submit();
      await waitFor(() => appDoc.getElementById('topbarOwnerName')?.textContent.trim() === 'Camille Dupont');

      // Verify SQLite reflects updated owner_name & cleared instagram_handle
      const statusAfterPut = await api.getOnboardingStatus();
      assert.equal(statusAfterPut.merchant.owner_name, 'Camille Dupont');
      assert.equal(statusAfterPut.merchant.instagram_handle, '');
    } finally {
      shell.destroy?.();
    }

    // 4. Reload app.html fresh and confirm SQLite state hydrates topbar and settingsView cleanly
    const reloadedDoc = MockDocument.fromHtml(appHtml, '/app.html');
    const reloadedWin = installBrowserGlobals(reloadedDoc, storage, originFetch);
    const reloadedShell = await initAppShell({
      document: reloadedDoc,
      window: reloadedWin,
      api,
      storage,
      navigate: () => {},
    });
    assert.ok(reloadedShell && !('redirected' in reloadedShell));
    await flushAsync(60);

    try {
      assert.equal(reloadedDoc.getElementById('topbarOwnerName')?.textContent.trim(), 'Camille Dupont');
      const reloadedSettings = reloadedDoc.getElementById('view-settings')!;
      assert.equal(reloadedSettings.querySelector('#setFirstNameInput')?.value, 'Camille Dupont');
      const reloadedInsta =
        reloadedSettings.querySelector('#setInstagramInput') ??
        reloadedSettings.querySelectorAll('input').find((el) =>
          /instagram|insta|handle/i.test(`${el.id} ${el.name} ${el.placeholder}`)
        );
      assert.equal(reloadedInsta?.value, '');
    } finally {
      reloadedShell.destroy?.();
    }
  });
});

// ---------------------------------------------------------------------------
// 2. E2E: Connected Home Session & Logout (TODO #2)
// ---------------------------------------------------------------------------

test('e2e(TODO #2): connected session shows Dashboard CTA on /, #logoutBtn logs out to /index.html, and app reload / login clears shopiq_logged_out', async () => {
  await withServer(async (baseUrl, realFetch) => {
    const originFetch = createOriginFetch(baseUrl, realFetch);
    const api = createApiClient(baseUrl, originFetch);
    await seedOnboardedMerchant(api);

    const storage = new MockStorage();
    const landingHtml = await (await realFetch(`${baseUrl}/`)).text();
    const appHtml = await (await realFetch(`${baseUrl}/app.html`)).text();
    const authHtml = await (await realFetch(`${baseUrl}/auth.html`)).text();

    // 1. Connected landing page shows Dashboard CTA in both .header-actions and #mobileDrawer
    const landingDoc1 = MockDocument.fromHtml(landingHtml, '/index.html');
    installBrowserGlobals(landingDoc1, storage, originFetch);
    await initLandingPage({
      document: landingDoc1,
      api,
      storage,
      clipboard: { writeText: async () => {} },
    });
    await flushAsync();

    for (const [label, container] of [
      ['.header-actions', landingDoc1.querySelector('.header-actions')],
      ['#mobileDrawer', landingDoc1.getElementById('mobileDrawer')],
    ] as const) {
      assert.ok(container, `Missing ${label} on index.html`);
      assert.equal(
        container.querySelectorAll('a[href*="/auth.html?mode=login"]').some((el) => isElementVisible(el, container)),
        false,
        `${label} must hide Login when connected`
      );
      assert.equal(
        container.querySelectorAll('a[href*="/auth.html?mode=signup"]').some((el) => isElementVisible(el, container)),
        false,
        `${label} must hide Signup when connected`
      );
      const dashCta = container
        .querySelectorAll('[data-session-auth][href="/app.html"], a[data-session-auth][href="/app.html"], button[data-session-auth][data-href="/app.html"]')
        .find((el) => isElementVisible(el, container) && /dashboard|tableau de bord/i.test(el.textContent));
      assert.ok(dashCta, `${label} must show visible Dashboard CTA to /app.html when connected`);
    }

    // 2. Load /app.html and click #logoutBtn -> sets shopiq_logged_out='1' and redirects to /index.html
    const appDoc = MockDocument.fromHtml(appHtml, '/app.html');
    const appWin = installBrowserGlobals(appDoc, storage, originFetch);
    const appNavs: string[] = [];
    const shell = await initAppShell({
      document: appDoc,
      window: appWin,
      api,
      storage,
      navigate: (url: string) => appNavs.push(url),
    });
    assert.ok(shell && !('redirected' in shell));
    await flushAsync();

    try {
      const logoutBtn = appDoc.getElementById('logoutBtn');
      assert.ok(logoutBtn, '#logoutBtn must exist in app.html');
      logoutBtn.click();

      assert.equal(storage.getItem('shopiq_logged_out'), '1');
      const navigatedTarget = appNavs[0] ?? appDoc.location.href;
      assert.ok(navigatedTarget.endsWith('/index.html'), `Expected redirect to /index.html, got ${navigatedTarget}`);
    } finally {
      shell.destroy?.();
    }

    // 3. Returning to / while shopiq_logged_out === '1' restores Login & Signup links
    const landingDoc2 = MockDocument.fromHtml(landingHtml, '/index.html');
    installBrowserGlobals(landingDoc2, storage, originFetch);
    await initLandingPage({
      document: landingDoc2,
      api,
      storage,
      clipboard: { writeText: async () => {} },
    });
    await flushAsync();

    for (const [label, container] of [
      ['.header-actions', landingDoc2.querySelector('.header-actions')],
      ['#mobileDrawer', landingDoc2.getElementById('mobileDrawer')],
    ] as const) {
      assert.ok(container);
      assert.equal(
        container.querySelectorAll('a[href*="/auth.html?mode=login"]').some((el) => isElementVisible(el, container)),
        true,
        `${label} must show Login after logout`
      );
      assert.equal(
        container.querySelectorAll('a[href*="/auth.html?mode=signup"]').some((el) => isElementVisible(el, container)),
        true,
        `${label} must show Signup after logout`
      );
      assert.equal(
        container.querySelectorAll('[data-session-auth]').some((el) => isElementVisible(el, container)),
        false,
        `${label} must hide Dashboard CTA while logged out`
      );
    }

    // 4a. Logging back in via /auth.html clears shopiq_logged_out and navigates to /app.html
    const authDoc = MockDocument.fromHtml(authHtml, '/auth.html');
    installBrowserGlobals(authDoc, storage, originFetch);
    const loginNavs: string[] = [];
    await initAuthPage({
      document: authDoc,
      api,
      storage,
      navigate: (url: string) => loginNavs.push(url),
      search: '?mode=login',
    });
    await flushAsync();

    setFieldValue(authDoc.getElementById('ownerEmailInput')!, 'camille@chaletgourmand.com');
    setFieldValue(authDoc.getElementById('ownerPassInput')!, 'Boston2026!');
    authDoc.getElementById('accountForm')!.submit();
    await waitFor(() => loginNavs.length > 0);
    assert.deepEqual(loginNavs, ['/app.html']);
    assert.equal(storage.getItem('shopiq_logged_out'), null, 'Login must clear shopiq_logged_out');

    // 4b. Re-loading /app.html directly while shopiq_logged_out === '1' also clears shopiq_logged_out
    storage.setItem('shopiq_logged_out', '1');
    const appDoc2 = MockDocument.fromHtml(appHtml, '/app.html');
    const appWin2 = installBrowserGlobals(appDoc2, storage, originFetch);
    const shell2 = await initAppShell({
      document: appDoc2,
      window: appWin2,
      api,
      storage,
      navigate: () => {},
    });
    assert.ok(shell2 && !('redirected' in shell2));
    try {
      assert.equal(storage.getItem('shopiq_logged_out'), null, 'initAppShell must clear shopiq_logged_out');
    } finally {
      shell2.destroy?.();
    }
  });
});

// ---------------------------------------------------------------------------
// 3. E2E: Full FR/EN i18n Across 3 Pages & 6 Views + Key Parity (TODO #3)
// ---------------------------------------------------------------------------

test('e2e(TODO #3): i18n dictionary maintains 1-to-1 FR/EN parity and live-switches all 3 pages and 6 mounted views', async () => {
  // 1. Strict 1-to-1 key parity & non-empty leaf values in public/js/i18n.js
  const frFlat = flattenDictionary(TRANSLATIONS.fr as Record<string, unknown>);
  const enFlat = flattenDictionary(TRANSLATIONS.en as Record<string, unknown>);
  assert.deepEqual(Object.keys(frFlat).sort(), Object.keys(enFlat).sort(), 'FR and EN keys must match 1-to-1');
  for (const [key, val] of Object.entries(enFlat)) {
    assert.equal(typeof val, 'string');
    assert.ok((val as string).trim().length > 0, `Empty EN translation at ${key}`);
  }

  await withServer(async (baseUrl, realFetch) => {
    const originFetch = createOriginFetch(baseUrl, realFetch);
    const api = createApiClient(baseUrl, originFetch);
    await seedOnboardedMerchant(api);

    const storage = new MockStorage();

    // 2. Page 1: index.html + landing.js
    const landingDoc = MockDocument.fromHtml(await (await realFetch(`${baseUrl}/`)).text(), '/index.html');
    installBrowserGlobals(landingDoc, storage, originFetch);
    setLocale('fr', { storage, document: landingDoc });

    await initLandingPage({
      document: landingDoc,
      api,
      storage,
      clipboard: { writeText: async () => {} },
    });
    await flushAsync();

    landingDoc.querySelector('.lang-switch-btn[data-lang="en"]')?.click();
    await flushAsync();
    assert.equal(getLocale(storage), 'en');
    assert.equal(landingDoc.documentElement.lang, 'en');
    assert.equal(
      landingDoc.querySelector('[data-i18n="landing.heroTitle"]')?.textContent.trim(),
      t('landing.heroTitle', undefined, 'en')
    );
    landingDoc.querySelector('[data-billing="annual"], [data-billing="yearly"]')?.click();
    assert.equal(landingDoc.getElementById('proPriceValue')?.textContent.trim(), t('landing.planProPriceYearly', undefined, 'en'));

    landingDoc.querySelector('.lang-switch-btn[data-lang="fr"]')?.click();
    await flushAsync();
    assert.equal(getLocale(storage), 'fr');
    assert.equal(
      landingDoc.querySelector('[data-i18n="landing.heroTitle"]')?.textContent.trim(),
      t('landing.heroTitle', undefined, 'fr')
    );
    assert.equal(landingDoc.getElementById('proPriceValue')?.textContent.trim(), t('landing.planProPriceYearly', undefined, 'fr'));

    // 3. Page 2: auth.html + auth.js
    const authDoc = MockDocument.fromHtml(await (await realFetch(`${baseUrl}/auth.html`)).text(), '/auth.html');
    installBrowserGlobals(authDoc, storage, originFetch);
    await initAuthPage({
      document: authDoc,
      api,
      storage,
      navigate: () => {},
      search: '?mode=signup',
    });
    await flushAsync();

    authDoc.querySelector('.lang-switch-btn[data-lang="en"]')?.click();
    await flushAsync();
    assert.equal(authDoc.documentElement.lang, 'en');
    assert.ok(authDoc.body.textContent.includes(t('auth.asideTitleSignup', undefined, 'en')));

    authDoc.querySelector('.lang-switch-btn[data-lang="fr"]')?.click();
    await flushAsync();
    assert.equal(authDoc.documentElement.lang, 'fr');
    assert.ok(authDoc.body.textContent.includes(t('auth.asideTitleSignup', undefined, 'fr')));

    // 4. Page 3: app.html + appShell.js + all 6 mounted views
    const appDoc = MockDocument.fromHtml(await (await realFetch(`${baseUrl}/app.html`)).text(), '/app.html');
    const appWin = installBrowserGlobals(appDoc, storage, originFetch);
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
      // Switch to EN via topbar .lang-switch-btn
      const enSwitchBtn = appDoc.querySelector('.topbar .lang-switch-btn[data-lang="en" i], header .lang-switch-btn[data-lang="en" i]');
      assert.ok(enSwitchBtn, 'Topbar EN switcher must exist');
      enSwitchBtn.click();
      await flushAsync(40);

      assert.equal(getLocale(storage), 'en');
      assert.equal(appDoc.documentElement.lang, 'en');
      assert.equal(appDoc.title, t('shell.pageTitle', undefined, 'en'));
      assert.ok(appDoc.querySelector('[data-view="products"]')?.textContent.includes(t('shell.navProducts', undefined, 'en')));
      assert.equal(
        appDoc.querySelector('[data-i18n-placeholder="shell.searchPlaceholder"]')?.getAttribute('placeholder'),
        t('shell.searchPlaceholder', undefined, 'en')
      );

      // Assert all 6 mounted views translated to EN
      const dashEn = appDoc.getElementById('view-dashboard')!.textContent;
      assert.ok(dashEn.includes(t('dashboard.briefTitle', undefined, 'en')));
      assert.ok(dashEn.includes(t('dashboard.kpiRevenueLabel', undefined, 'en')));
      assert.ok(dashEn.includes(t('dashboard.stockHealthTitle', undefined, 'en')));

      const catEn = appDoc.getElementById('view-products')!.textContent;
      assert.ok(catEn.includes(t('catalog.title', undefined, 'en')));
      assert.ok(catEn.includes(t('catalog.addBtn', undefined, 'en')));
      assert.ok(catEn.includes(t('common.delete', undefined, 'en')));

      const salesEn = appDoc.getElementById('view-sales')!.textContent;
      assert.ok(salesEn.includes(t('sales.title', undefined, 'en')));
      assert.ok(salesEn.includes(t('sales.saveDailyBtn', undefined, 'en')));
      assert.ok(salesEn.includes(t('sales.csvImportBtn', undefined, 'en')));

      const socialEn = appDoc.getElementById('view-sos')!.textContent;
      assert.ok(socialEn.includes(t('social.title', undefined, 'en')));
      assert.ok(socialEn.includes(t('social.toneWarm', undefined, 'en')));
      assert.ok(socialEn.includes(t('social.copyCaptionBtn', undefined, 'en')));

      const copilotEl = appDoc.getElementById('view-chat')!;
      assert.ok(copilotEl.textContent.includes(t('copilot.title', undefined, 'en')));
      assert.ok(copilotEl.textContent.includes(t('copilot.quickExpiryLabel', undefined, 'en')));
      assert.equal(
        copilotEl.querySelector('form input, form textarea')?.placeholder,
        t('copilot.inputPlaceholder', undefined, 'en')
      );

      const settingsEn = appDoc.getElementById('view-settings')!.textContent;
      assert.ok(settingsEn.includes(t('settings.title', undefined, 'en')));
      assert.ok(settingsEn.includes(t('settings.identityTitle', undefined, 'en')));
      assert.ok(settingsEn.includes(t('settings.saveMerchantBtn', undefined, 'en')));

      // Switch back to FR via setLocale('fr') and verify shell + all 6 views restore FR
      setLocale('fr', { storage, document: appDoc });
      await flushAsync(40);

      assert.equal(getLocale(storage), 'fr');
      assert.equal(appDoc.documentElement.lang, 'fr');
      assert.equal(appDoc.title, t('shell.pageTitle', undefined, 'fr'));
      assert.ok(appDoc.getElementById('view-dashboard')!.textContent.includes(t('dashboard.briefTitle', undefined, 'fr')));
      assert.ok(appDoc.getElementById('view-products')!.textContent.includes(t('catalog.title', undefined, 'fr')));
      assert.ok(appDoc.getElementById('view-sales')!.textContent.includes(t('sales.title', undefined, 'fr')));
      assert.ok(appDoc.getElementById('view-sos')!.textContent.includes(t('social.title', undefined, 'fr')));
      assert.ok(appDoc.getElementById('view-chat')!.textContent.includes(t('copilot.title', undefined, 'fr')));
      assert.ok(appDoc.getElementById('view-settings')!.textContent.includes(t('settings.title', undefined, 'fr')));
    } finally {
      shell.destroy?.();
    }
  });
});

// ---------------------------------------------------------------------------
// 4. E2E: Inventory CRUD & Persisted +1 / +10 Stock Buttons (TODO #4)
// ---------------------------------------------------------------------------

test('e2e(TODO #4): catalogView creates decimal & zero-price products, persists +1 / +10 stock increments, and deletes products in SQLite', async () => {
  await withServer(async (baseUrl, realFetch) => {
    const originFetch = createOriginFetch(baseUrl, realFetch);
    const api = createApiClient(baseUrl, originFetch);
    await seedOnboardedMerchant(api);

    const storage = new MockStorage();
    const appDoc = MockDocument.fromHtml(await (await realFetch(`${baseUrl}/app.html`)).text(), '/app.html');
    const appWin = installBrowserGlobals(appDoc, storage, originFetch);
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
      const catalogContainer = appDoc.getElementById('view-products')!;
      assert.equal(catalogContainer.querySelector('#modalProdPrice')?.getAttribute('step'), '0.01');
      assert.equal(catalogContainer.querySelector('#modalProdCost')?.getAttribute('step'), '0.01');

      const fillAndSubmitCatalogForm = async (name: string, price: string, cost: string, stock: string) => {
        const form = catalogContainer.querySelector('#addProductForm')!;
        assert.ok(form, '#addProductForm must exist');
        const nameInput = form.querySelector('[name="name"], [id*="name" i]')!;
        const priceInput = form.querySelector('#modalProdPrice')!;
        const costInput = form.querySelector('#modalProdCost')!;
        const stockInput = form.querySelector('[name="stock"], [id*="stock" i]')!;
        setFieldValue(nameInput, name);
        setFieldValue(priceInput, price);
        setFieldValue(costInput, cost);
        setFieldValue(stockInput, stock);
        form.submit();
      };

      // 1. Create decimal-price product (4.25)
      await fillAndSubmitCatalogForm('Cookie Praline', '4.25', '1.75', '12');
      await waitFor(() => catalogContainer.textContent.includes('Cookie Praline'));

      // 2. Create zero-price product (0)
      await fillAndSubmitCatalogForm('Dégustation Offerte', '0', '0.20', '30');
      await waitFor(() => catalogContainer.textContent.includes('Dégustation Offerte'));

      const afterCreate = await api.getProducts();
      const cookie = afterCreate.find((p: any) => p.name === 'Cookie Praline');
      const sample = afterCreate.find((p: any) => p.name === 'Dégustation Offerte');
      assert.ok(cookie && Number(cookie.price) === 4.25 && Number(cookie.stock) === 12);
      assert.ok(sample && Number(sample.price) === 0 && Number(sample.stock) === 30);

      // 3. Click +1 -> PATCH /api/products/:id { delta: 1 } -> persists in SQLite & refreshes dashboard
      const plusOneBtn =
        catalogContainer.querySelector(`[data-action="restock-one"][data-id="${cookie.id}"]`) ??
        catalogContainer.querySelector(`[data-delta="1"][data-id="${cookie.id}"]`);
      assert.ok(plusOneBtn, '+1 button must exist for Cookie Praline');
      plusOneBtn.click();

      await waitFor(() => {
        const row = catalogContainer.querySelectorAll('tbody tr').find((tr) => tr.textContent.includes('Cookie Praline'));
        return Boolean(row && row.textContent.includes('13'));
      });
      await flushAsync(40);

      const afterPlusOne = await api.getProducts();
      assert.equal(afterPlusOne.find((p: any) => p.id === cookie.id)?.stock, 13);

      // 4. Click +10 -> PATCH /api/products/:id { delta: 10 } -> persists in SQLite & refreshes dashboard
      const plusTenBtn =
        catalogContainer.querySelector(`[data-action="restock"][data-id="${cookie.id}"]`) ??
        catalogContainer.querySelector(`[data-delta="10"][data-id="${cookie.id}"]`);
      assert.ok(plusTenBtn, '+10 button must exist for Cookie Praline');
      plusTenBtn.click();

      await waitFor(() => {
        const row = catalogContainer.querySelectorAll('tbody tr').find((tr) => tr.textContent.includes('Cookie Praline'));
        return Boolean(row && row.textContent.includes('23'));
      });
      await flushAsync(40);

      const afterPlusTen = await api.getProducts();
      assert.equal(afterPlusTen.find((p: any) => p.id === cookie.id)?.stock, 23);

      // Verify dashboardView reflects the refreshed catalog state
      const dashText = appDoc.getElementById('view-dashboard')!.textContent;
      assert.ok(dashText.includes('Cookie Praline') || dashText.includes('4 produits') || dashText.includes('4'));

      // 5. Delete Dégustation Offerte -> DELETE /api/products/:id -> removes from SQLite & 404 on second delete
      const deleteBtn = catalogContainer.querySelector(`[data-action="delete"][data-id="${sample.id}"]`);
      assert.ok(deleteBtn, 'Delete button must exist for Dégustation Offerte');
      deleteBtn.click();

      await waitFor(() => !catalogContainer.textContent.includes('Dégustation Offerte'));
      const afterDelete = await api.getProducts();
      assert.equal(afterDelete.some((p: any) => p.id === sample.id), false);

      const secondDeleteRes = await realFetch(`${baseUrl}/api/products/${sample.id}`, { method: 'DELETE' });
      assert.equal(secondDeleteRes.status, 404);
    } finally {
      shell.destroy?.();
    }
  });
});

// ---------------------------------------------------------------------------
// 5. E2E: .env GEMINI_API_KEY Recognition & Copilot Config UI Removal (TODO #5)
// ---------------------------------------------------------------------------

test('e2e(TODO #5): loadDotEnv finds root .env from worktrees for GET /api/chat/status and copilotView has zero key-config UI', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'boston-e2e-wt-'));
  const simulatedWorktreeSubdir = path.join(tmpRoot, '.graph', 'worktrees', 'e2e_fix_wt', 'src', 'api');
  fs.mkdirSync(simulatedWorktreeSubdir, { recursive: true });
  fs.writeFileSync(path.join(tmpRoot, '.env'), 'GEMINI_API_KEY=e2e-worktree-gemini-key-999\n', 'utf8');

  const prevCwd = process.cwd();
  const restoreEnv = saveAndClearEnv(['GEMINI_API_KEY', 'OPENAI_API_KEY']);

  try {
    // 1. Direct loadDotEnv check from simulated worktree subdir
    loadDotEnv(simulatedWorktreeSubdir);
    assert.equal(process.env.GEMINI_API_KEY, 'e2e-worktree-gemini-key-999');

    await withServer(async (baseUrl, realFetch) => {
      // Clear key again so GET /api/chat/status triggers loadDotEnv via cwd
      delete process.env.GEMINI_API_KEY;
      delete process.env.OPENAI_API_KEY;
      process.chdir(simulatedWorktreeSubdir);

      const configuredStatusRes = await realFetch(`${baseUrl}/api/chat/status`);
      assert.equal(configuredStatusRes.status, 200);
      const configuredStatus = await configuredStatusRes.json();
      assert.equal(configuredStatus.hasServerApiKey, true);
      assert.equal(configuredStatus.keySource, 'server_env');

      // Seed merchant for full appShell + copilotView mount
      let simulateUnconfigured = true;
      const originFetch = createOriginFetch(baseUrl, realFetch, async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [{ text: 'Votre stock de Chocolat Chaud est prêt pour ce soir.' }],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
      const e2eChatFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (simulateUnconfigured && raw.endsWith('/api/chat/status')) {
          return new Response(
            JSON.stringify({
              hasServerApiKey: false,
              keySource: 'none',
              provider: 'gemini',
              defaultModel: 'gemini-3-flash-preview',
              mcpToolsCount: 6,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (simulateUnconfigured && raw.endsWith('/api/chat') && (init?.method ?? 'GET').toUpperCase() === 'POST') {
          const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
          return originFetch(input, {
            ...init,
            body: JSON.stringify({ ...parsedBody, ignoreEnvKey: true }),
          });
        }
        return originFetch(input, init);
      }) as typeof globalThis.fetch;

      const api = createApiClient(baseUrl, e2eChatFetch);
      await seedOnboardedMerchant(api);

      const storage = new MockStorage();
      const appHtml = await (await realFetch(`${baseUrl}/app.html`)).text();
      const appDoc = MockDocument.fromHtml(appHtml, '/app.html');
      const appWin = installBrowserGlobals(appDoc, storage, e2eChatFetch);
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
        shell.switchView('chat');
        const copilotEl = appDoc.getElementById('view-chat')!;

        // Zero API-key input / provider config / account-linking UI
        for (const forbiddenSel of [
          '#toggleChatConfigBtn',
          '#chatConfigPanel',
          '#chatConfigForm',
          '#copilotApiKeyInput',
          '#copilotProviderSelect',
        ]) {
          assert.equal(copilotEl.querySelector(forbiddenSel), null, `${forbiddenSel} must NOT exist in copilotView`);
        }

        const keyOrProviderInputs = copilotEl.querySelectorAll('input, select').filter((el) =>
          /api.?key|cle.?api|clé.?api|provider|fournisseur/i.test(
            `${el.id} ${el.name} ${el.placeholder} ${el.getAttribute('aria-label') ?? ''}`
          )
        );
        assert.equal(keyOrProviderInputs.length, 0, 'Must not render any API key or provider input/select');

        // 2. Unconfigured status shows non-blocking .env GEMINI_API_KEY notice
        assert.ok(copilotEl.textContent.includes('.env'), 'Unconfigured notice must mention .env');
        assert.ok(copilotEl.textContent.includes('GEMINI_API_KEY'), 'Unconfigured notice must mention GEMINI_API_KEY');

        const chatInput = copilotEl.querySelector('form input, form textarea')!;
        const chatForm = copilotEl.querySelector('form')!;
        assert.ok(chatInput && chatForm);
        assert.equal(chatInput.disabled, false, 'Notice must remain non-blocking');

        // Sending message with ignoreEnvKey hits real POST /api/chat -> 401 -> non-blocking .env notice, still no config form
        setFieldValue(chatInput, 'Quels produits risquent de périmer ?');
        chatForm.submit();
        await flushAsync(80);
        assert.equal(copilotEl.querySelector('#chatConfigForm'), null);
        assert.ok(copilotEl.textContent.includes('.env') && copilotEl.textContent.includes('GEMINI_API_KEY'));

        // 3. Configured .env state -> refresh copilotView -> ready status & direct POST /api/chat returns reply
        simulateUnconfigured = false;
        process.chdir(simulatedWorktreeSubdir);
        await shell.views?.chat?.refresh?.();
        await flushAsync(80);

        setFieldValue(chatInput, 'Quel est mon stock de Chocolat Chaud ?');
        chatForm.submit();
        await waitFor(() => copilotEl.textContent.includes('Chocolat Chaud est prêt'), 2500);
        assert.ok(copilotEl.textContent.includes('Votre stock de Chocolat Chaud est prêt pour ce soir.'));
      } finally {
        shell.destroy?.();
      }
    });
  } finally {
    process.chdir(prevCwd);
    restoreEnv();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
