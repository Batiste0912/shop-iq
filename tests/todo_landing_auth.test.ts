import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const WORKTREE_ROOT = path.resolve(import.meta.dirname, '..');
const INDEX_HTML_PATH = path.join(WORKTREE_ROOT, 'index.html');
const LANDING_JS_PATH = path.join(WORKTREE_ROOT, 'public', 'js', 'landing.js');
const AUTH_HTML_PATH = path.join(WORKTREE_ROOT, 'auth.html');
const AUTH_JS_PATH = path.join(WORKTREE_ROOT, 'public', 'js', 'auth.js');
const API_JS_PATH = path.join(WORKTREE_ROOT, 'public', 'js', 'api.js');
const I18N_JS_PATH = path.join(WORKTREE_ROOT, 'public', 'js', 'i18n.js');

// ---------------------------------------------------------------------------
// Lightweight Mock DOM & Selector Engine (supports comma-separated & CSS attrs)
// ---------------------------------------------------------------------------

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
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

function toKebabCase(camel: string): string {
  return camel.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

function toCamelCase(kebab: string): string {
  return kebab.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

class MockEvent {
  type: string;
  bubbles: boolean;
  cancelable: boolean;
  defaultPrevented: boolean;
  propagationStopped: boolean;
  target: MockElement | MockDocument | null;
  currentTarget: MockElement | MockDocument | null;

  constructor(type: string, init: { bubbles?: boolean; cancelable?: boolean } = {}) {
    this.type = type;
    this.bubbles = init.bubbles ?? true;
    this.cancelable = init.cancelable ?? true;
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
  textContent: string;

  constructor(text: string) {
    this.nodeType = 3;
    this.nodeName = '#text';
    this.parentNode = null;
    this.textContent = text;
  }

  remove(): void {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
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
    return this.el.className.split(/\s+/).filter(Boolean);
  }

  private commit(list: string[]): void {
    this.el.className = list.join(' ');
  }

  add(...classes: string[]): void {
    const list = this.tokens();
    for (const c of classes) {
      if (c && !list.includes(c)) list.push(c);
    }
    this.commit(list);
  }

  remove(...classes: string[]): void {
    const set = new Set(classes);
    this.commit(this.tokens().filter((c) => !set.has(c)));
  }

  toggle(cls: string, force?: boolean): boolean {
    const has = this.contains(cls);
    const shouldAdd = force !== undefined ? force : !has;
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
  dataset: Record<string, string>;
  listeners: Map<string, ListenerFn[]>;
  ownerDocument: MockDocument | null;
  private _value: string;
  private _checked: boolean;
  private _disabled: boolean;
  private _hidden: boolean;
  private _selected: boolean;
  private _templateContent: MockElement | null;

  constructor(tagName: string, ownerDocument: MockDocument | null = null) {
    this.nodeType = 1;
    this.tagName = tagName.toUpperCase();
    this.nodeName = this.tagName;
    this.parentNode = null;
    this.childNodes = [];
    this.attributes = new Map();
    this.style = new MockStyle();
    this.classList = new MockClassList(this);
    this.listeners = new Map();
    this.ownerDocument = ownerDocument;
    this._value = '';
    this._checked = false;
    this._disabled = false;
    this._hidden = false;
    this._selected = false;
    this._templateContent = this.tagName === 'TEMPLATE' ? new MockElement('fragment', ownerDocument) : null;

    const el = this;
    this.dataset = new Proxy<Record<string, string>>({}, {
      get(_target, prop) {
        if (typeof prop !== 'string') return undefined;
        return el.attributes.get(`data-${toKebabCase(prop)}`);
      },
      set(_target, prop, val) {
        if (typeof prop !== 'string') return false;
        el.attributes.set(`data-${toKebabCase(prop)}`, String(val));
        return true;
      },
      deleteProperty(_target, prop) {
        if (typeof prop !== 'string') return false;
        el.attributes.delete(`data-${toKebabCase(prop)}`);
        return true;
      },
      ownKeys() {
        const keys: string[] = [];
        for (const k of el.attributes.keys()) {
          if (k.startsWith('data-')) {
            keys.push(toCamelCase(k.slice(5)));
          }
        }
        return keys;
      },
      getOwnPropertyDescriptor(_target, prop) {
        if (typeof prop === 'string' && el.attributes.has(`data-${toKebabCase(prop)}`)) {
          return {
            enumerable: true,
            configurable: true,
            value: el.attributes.get(`data-${toKebabCase(prop)}`),
          };
        }
        return undefined;
      },
    });
  }

  get content(): MockElement {
    return this._templateContent ?? this;
  }

  get parentElement(): MockElement | null {
    return this.parentNode;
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

  get children(): MockElement[] {
    return this.childNodes.filter((n): n is MockElement => n instanceof MockElement);
  }

  get firstElementChild(): MockElement | null {
    return this.children[0] ?? null;
  }

  get lastElementChild(): MockElement | null {
    const kids = this.children;
    return kids[kids.length - 1] ?? null;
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

  get id(): string {
    return this.attributes.get('id') ?? '';
  }

  set id(v: string) {
    this.setAttribute('id', v);
  }

  get className(): string {
    return this.attributes.get('class') ?? '';
  }

  set className(v: string) {
    this.attributes.set('class', String(v));
  }

  get href(): string {
    return this.attributes.get('href') ?? '';
  }

  set href(v: string) {
    this.setAttribute('href', v);
  }

  get lang(): string {
    return this.attributes.get('lang') ?? '';
  }

  set lang(v: string) {
    this.setAttribute('lang', v);
  }

  get type(): string {
    return (this.attributes.get('type') ?? (this.tagName === 'BUTTON' ? 'submit' : 'text')).toLowerCase();
  }

  set type(v: string) {
    this.setAttribute('type', v);
  }

  get name(): string {
    return this.attributes.get('name') ?? '';
  }

  set name(v: string) {
    this.setAttribute('name', v);
  }

  get step(): string {
    return this.attributes.get('step') ?? '';
  }

  set step(v: string) {
    this.setAttribute('step', v);
  }

  get placeholder(): string {
    return this.attributes.get('placeholder') ?? '';
  }

  set placeholder(v: string) {
    this.setAttribute('placeholder', v);
  }

  get title(): string {
    return this.attributes.get('title') ?? '';
  }

  set title(v: string) {
    this.setAttribute('title', v);
  }

  get value(): string {
    if (this.tagName === 'SELECT') {
      if (this._value !== '') return this._value;
      const options = this.querySelectorAll('option');
      const selected = options.find((opt) => opt.selected);
      if (selected) return selected.value;
      return options[0]?.value ?? '';
    }
    if (this.tagName === 'OPTION' && this._value === '' && !this.attributes.has('value')) {
      return this.textContent.trim();
    }
    return this._value;
  }

  set value(v: string) {
    this._value = String(v ?? '');
    if (this.tagName === 'SELECT') {
      for (const opt of this.querySelectorAll('option')) {
        opt.selected = opt.value === this._value;
      }
    }
  }

  get checked(): boolean {
    return this._checked;
  }

  set checked(v: boolean) {
    this._checked = Boolean(v);
    if (this._checked) {
      this.attributes.set('checked', '');
    } else {
      this.attributes.delete('checked');
    }
  }

  get disabled(): boolean {
    return this._disabled;
  }

  set disabled(v: boolean) {
    this._disabled = Boolean(v);
    if (this._disabled) {
      this.attributes.set('disabled', '');
    } else {
      this.attributes.delete('disabled');
    }
  }

  get hidden(): boolean {
    return this._hidden;
  }

  set hidden(v: boolean) {
    this._hidden = Boolean(v);
    if (this._hidden) {
      this.attributes.set('hidden', '');
    } else {
      this.attributes.delete('hidden');
    }
  }

  get selected(): boolean {
    return this._selected;
  }

  set selected(v: boolean) {
    this._selected = Boolean(v);
  }

  get textContent(): string {
    return this.childNodes.map((c) => c.textContent).join('');
  }

  set textContent(v: string) {
    this.childNodes = [];
    const text = v === null || v === undefined ? '' : String(v);
    if (text) {
      const node = new MockTextNode(text);
      node.parentNode = this;
      this.childNodes.push(node);
    }
  }

  get innerText(): string {
    return this.textContent;
  }

  set innerText(v: string) {
    this.textContent = v;
  }

  get innerHTML(): string {
    if (this._templateContent) {
      return this._templateContent.innerHTML;
    }
    return this.childNodes
      .map((c) => {
        if (c instanceof MockTextNode) return c.textContent;
        const attrs = Array.from(c.attributes.entries())
          .map(([k, val]) => (val === '' ? k : `${k}="${val}"`))
          .join(' ');
        const tag = c.tagName.toLowerCase();
        const open = attrs ? `<${tag} ${attrs}>` : `<${tag}>`;
        if (VOID_TAGS.has(tag)) return open;
        return `${open}${c.innerHTML}</${tag}>`;
      })
      .join('');
  }

  set innerHTML(html: string) {
    const target = this._templateContent ?? this;
    target.childNodes = [];
    const nodes = parseFragment(String(html ?? ''), this.ownerDocument);
    for (const node of nodes) {
      target.appendChild(node);
    }
  }

  getAttribute(name: string): string | null {
    const key = name.toLowerCase();
    return this.attributes.has(key) ? (this.attributes.get(key) ?? '') : null;
  }

  setAttribute(name: string, value: string): void {
    const key = name.toLowerCase();
    const str = String(value);
    this.attributes.set(key, str);
    if (key === 'value') this._value = str;
    if (key === 'checked') this._checked = true;
    if (key === 'disabled') this._disabled = true;
    if (key === 'hidden') this._hidden = true;
    if (key === 'selected') this._selected = true;
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name.toLowerCase());
  }

  removeAttribute(name: string): void {
    const key = name.toLowerCase();
    this.attributes.delete(key);
    if (key === 'checked') this._checked = false;
    if (key === 'disabled') this._disabled = false;
    if (key === 'hidden') this._hidden = false;
    if (key === 'selected') this._selected = false;
  }

  appendChild<T extends MockElement | MockTextNode>(node: T): T {
    if (node instanceof MockElement && node.tagName === 'FRAGMENT') {
      for (const child of [...node.childNodes]) {
        this.appendChild(child);
      }
      return node;
    }
    if (node.parentNode) {
      node.parentNode.removeChild(node);
    }
    node.parentNode = this;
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

  insertBefore<T extends MockElement | MockTextNode>(newNode: T, refNode: MockElement | MockTextNode | null): T {
    if (!refNode) return this.appendChild(newNode);
    if (newNode instanceof MockElement && newNode.tagName === 'FRAGMENT') {
      for (const child of [...newNode.childNodes]) {
        this.insertBefore(child, refNode);
      }
      return newNode;
    }
    const idx = this.childNodes.indexOf(refNode);
    if (idx === -1) return this.appendChild(newNode);
    if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
    newNode.parentNode = this;
    this.childNodes.splice(idx, 0, newNode);
    return newNode;
  }

  removeChild<T extends MockElement | MockTextNode>(node: T): T {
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

  replaceChildren(...nodes: Array<MockElement | MockTextNode | string>): void {
    this.childNodes = [];
    this.append(...nodes);
  }

  contains(other: MockElement | MockTextNode | null): boolean {
    let cur: MockElement | MockTextNode | null = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  addEventListener(type: string, listener: ListenerFn): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: ListenerFn): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(type, list.filter((fn) => fn !== listener));
  }

  dispatchEvent(event: MockEvent): boolean {
    if (!event.target) event.target = this;
    let current: MockElement | null = this;
    while (current) {
      event.currentTarget = current;
      const list = current.listeners.get(event.type) ?? [];
      for (const fn of [...list]) {
        fn.call(current, event);
      }
      if (!event.bubbles || event.propagationStopped) break;
      current = current.parentNode;
    }
    if (event.bubbles && !event.propagationStopped && this.ownerDocument) {
      event.currentTarget = this.ownerDocument;
      const docList = this.ownerDocument.listeners.get(event.type) ?? [];
      for (const fn of [...docList]) {
        fn.call(this.ownerDocument, event);
      }
    }
    return !event.defaultPrevented;
  }

  click(): void {
    if (this.disabled) return;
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
    const ev = new MockEvent('submit', { bubbles: true, cancelable: true });
    this.dispatchEvent(ev);
  }

  focus(): void {}
  blur(): void {}

  reset(): void {
    for (const input of this.querySelectorAll('input, textarea, select')) {
      if (input.type === 'checkbox' || input.type === 'radio') {
        input.checked = input.hasAttribute('checked');
      } else {
        input.value = input.getAttribute('value') ?? '';
      }
    }
  }

  checkValidity(): boolean {
    return true;
  }

  reportValidity(): boolean {
    return true;
  }

  matches(selector: string): boolean {
    return matchesSelector(this, selector);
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
    const visit = (node: MockElement) => {
      for (const child of node.children) {
        if (matchesSelector(child, selector)) {
          results.push(child);
        }
        visit(child);
      }
    };
    visit(this);
    return results;
  }

  getElementsByClassName(cls: string): MockElement[] {
    return this.querySelectorAll(`.${cls.trim()}`);
  }

  getElementsByTagName(tag: string): MockElement[] {
    return this.querySelectorAll(tag);
  }
}

class MockDocument {
  documentElement: MockElement;
  head: MockElement;
  body: MockElement;
  readyState: string;
  listeners: Map<string, ListenerFn[]>;
  location: { href: string; pathname: string; search: string; assign: (url: string) => void; replace: (url: string) => void };
  private _title = '';

  constructor(pathname = '/') {
    this.documentElement = new MockElement('html', this);
    this.head = new MockElement('head', this);
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
    this.readyState = 'complete';
    this.listeners = new Map();
    this.location = {
      href: pathname,
      pathname,
      search: '',
      assign: (url: string) => { this.location.href = url; },
      replace: (url: string) => { this.location.href = url; },
    };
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

  createElement(tagName: string): MockElement {
    return new MockElement(tagName, this);
  }

  createTextNode(text: string): MockTextNode {
    return new MockTextNode(text);
  }

  createDocumentFragment(): MockElement {
    return new MockElement('fragment', this);
  }

  getElementById(id: string): MockElement | null {
    const visit = (node: MockElement): MockElement | null => {
      if (node.id === id) return node;
      for (const child of node.children) {
        const found = visit(child);
        if (found) return found;
      }
      return null;
    };
    return visit(this.documentElement);
  }

  querySelector(selector: string): MockElement | null {
    return this.documentElement.querySelector(selector);
  }

  querySelectorAll(selector: string): MockElement[] {
    return this.documentElement.querySelectorAll(selector);
  }

  getElementsByClassName(cls: string): MockElement[] {
    return this.documentElement.getElementsByClassName(cls);
  }

  getElementsByTagName(tag: string): MockElement[] {
    return this.documentElement.getElementsByTagName(tag);
  }

  addEventListener(type: string, listener: ListenerFn): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: ListenerFn): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(type, list.filter((fn) => fn !== listener));
  }

  dispatchEvent(event: MockEvent): boolean {
    if (!event.target) event.target = this;
    event.currentTarget = this;
    const list = this.listeners.get(event.type) ?? [];
    for (const fn of [...list]) {
      fn.call(this, event);
    }
    return !event.defaultPrevented;
  }
}

function splitTopLevel(input: string, delimiter: string): string[] {
  const parts: string[] = [];
  let current = '';
  let bracketDepth = 0;
  let parenDepth = 0;
  let quote: string | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      current += ch;
      if (ch === quote && input[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '[') bracketDepth++;
    else if (ch === ']' && bracketDepth > 0) bracketDepth--;
    else if (ch === '(') parenDepth++;
    else if (ch === ')' && parenDepth > 0) parenDepth--;

    if (bracketDepth === 0 && parenDepth === 0 && ch === delimiter) {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function matchesSimpleSelector(el: MockElement, raw: string): boolean {
  let s = raw.trim();
  if (!s) return true;

  const notMatches = [...s.matchAll(/:not\(([^)]+)\)/g)];
  for (const m of notMatches) {
    if (matchesSimpleSelector(el, m[1])) return false;
    s = s.replace(m[0], '');
  }

  if (s.includes(':checked')) {
    if (!el.checked) return false;
    s = s.replace(/:checked/g, '');
  }
  if (s.includes(':disabled')) {
    if (!el.disabled) return false;
    s = s.replace(/:disabled/g, '');
  }
  if (s.includes(':enabled')) {
    if (el.disabled) return false;
    s = s.replace(/:enabled/g, '');
  }

  const attrRegex = /\[([^\]]+)\]/g;
  let attrMatch: RegExpExecArray | null;
  while ((attrMatch = attrRegex.exec(s)) !== null) {
    const expr = attrMatch[1].trim();
    const opMatch = /^([a-zA-Z0-9_-]+)\s*([~^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+))(?:\s+([iI]))?$/.exec(expr);
    if (opMatch) {
      const attrName = opMatch[1].toLowerCase();
      const op = opMatch[2];
      const expectedRaw = opMatch[3] ?? opMatch[4] ?? opMatch[5] ?? '';
      const caseInsensitive = Boolean(opMatch[6]);
      const actualRaw = el.getAttribute(attrName);
      if (actualRaw === null) return false;
      const actual = caseInsensitive ? actualRaw.toLowerCase() : actualRaw;
      const expected = caseInsensitive ? expectedRaw.toLowerCase() : expectedRaw;
      if (op === '=' && actual !== expected) return false;
      if (op === '*=' && !actual.includes(expected)) return false;
      if (op === '^=' && !actual.startsWith(expected)) return false;
      if (op === '$=' && !actual.endsWith(expected)) return false;
      if (op === '~=' && !actual.split(/\s+/).includes(expected)) return false;
    } else {
      const attrName = expr.toLowerCase();
      if (!el.hasAttribute(attrName)) return false;
    }
  }
  s = s.replace(attrRegex, '');

  const idMatch = /#([a-zA-Z0-9_-]+)/.exec(s);
  if (idMatch) {
    if (el.id !== idMatch[1]) return false;
    s = s.replace(idMatch[0], '');
  }

  const classMatches = [...s.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
  for (const cm of classMatches) {
    if (!el.classList.contains(cm[1])) return false;
    s = s.replace(cm[0], '');
  }

  const tag = s.trim();
  if (tag && tag !== '*') {
    if (el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
  }

  return true;
}

function tokenizeComplexSelector(sel: string): Array<{ comb: ' ' | '>'; simple: string }> {
  const tokens: Array<{ comb: ' ' | '>'; simple: string }> = [];
  let cur = '';
  let bracketDepth = 0;
  let parenDepth = 0;
  let quote: string | null = null;
  let pendingComb: ' ' | '>' = ' ';

  const flush = () => {
    if (cur.trim()) {
      tokens.push({ comb: pendingComb, simple: cur.trim() });
      cur = '';
      pendingComb = ' ';
    }
  };

  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (quote) {
      cur += ch;
      if (ch === quote && sel[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '[') bracketDepth++;
    else if (ch === ']' && bracketDepth > 0) bracketDepth--;
    else if (ch === '(') parenDepth++;
    else if (ch === ')' && parenDepth > 0) parenDepth--;

    if (bracketDepth === 0 && parenDepth === 0) {
      if (ch === '>') {
        flush();
        pendingComb = '>';
        continue;
      }
      if (/\s/.test(ch)) {
        flush();
        continue;
      }
    }
    cur += ch;
  }
  flush();
  return tokens;
}

function matchesSelector(el: MockElement, selector: string): boolean {
  const branches = splitTopLevel(selector, ',');
  for (const branch of branches) {
    const chain = tokenizeComplexSelector(branch);
    if (chain.length === 0) continue;

    const matchFrom = (node: MockElement, idx: number): boolean => {
      if (!matchesSimpleSelector(node, chain[idx].simple)) return false;
      if (idx === 0) return true;
      const comb = chain[idx].comb;
      if (comb === '>') {
        return node.parentNode ? matchFrom(node.parentNode, idx - 1) : false;
      }
      let anc = node.parentNode;
      while (anc) {
        if (matchFrom(anc, idx - 1)) return true;
        anc = anc.parentNode;
      }
      return false;
    };

    if (matchFrom(el, chain.length - 1)) return true;
  }
  return false;
}

function parseAttributes(rawAttrs: string): Array<[string, string]> {
  const attrs: Array<[string, string]> = [];
  const regex = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(rawAttrs)) !== null) {
    const key = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    attrs.push([key, decodeEntities(val)]);
  }
  return attrs;
}

function parseFragment(html: string, doc: MockDocument | null): Array<MockElement | MockTextNode> {
  const cleaned = html.replace(/<!DOCTYPE[^>]*>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  const root = new MockElement('fragment', doc);
  const stack: MockElement[] = [root];
  const tagRegex = /<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)(\/?)>/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      const text = decodeEntities(cleaned.slice(lastIndex, match.index));
      if (text) stack[stack.length - 1].appendChild(new MockTextNode(text));
    }

    const full = match[0];
    const tag = match[1].toLowerCase();
    const rawAttrs = match[2] ?? '';
    const selfClosing = match[3] === '/' || VOID_TAGS.has(tag);

    if (full.startsWith('</')) {
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tagName.toLowerCase() === tag) {
          stack.length = i;
          break;
        }
      }
      lastIndex = tagRegex.lastIndex;
      continue;
    }

    const el = new MockElement(tag, doc);
    for (const [k, v] of parseAttributes(rawAttrs)) {
      el.setAttribute(k, v);
    }
    stack[stack.length - 1].appendChild(el);

    if (tag === 'script' || tag === 'style') {
      const closeIdx = cleaned.toLowerCase().indexOf(`</${tag}>`, tagRegex.lastIndex);
      if (closeIdx !== -1) {
        const inner = cleaned.slice(tagRegex.lastIndex, closeIdx);
        if (inner) el.appendChild(new MockTextNode(inner));
        tagRegex.lastIndex = closeIdx + `</${tag}>`.length;
      }
      lastIndex = tagRegex.lastIndex;
      continue;
    }

    if (!selfClosing) {
      stack.push(el);
    }
    lastIndex = tagRegex.lastIndex;
  }

  if (lastIndex < cleaned.length) {
    const trailing = decodeEntities(cleaned.slice(lastIndex));
    if (trailing) stack[stack.length - 1].appendChild(new MockTextNode(trailing));
  }

  return root.childNodes;
}

function buildMockDocumentFromHtml(html: string, pathname = '/'): MockDocument {
  const doc = new MockDocument(pathname);
  const nodes = parseFragment(html, doc);

  const htmlEl = nodes.find((n): n is MockElement => n instanceof MockElement && n.tagName === 'HTML');
  if (htmlEl) {
    const head = htmlEl.querySelector('head');
    const body = htmlEl.querySelector('body');
    if (head) doc.head = head;
    if (body) doc.body = body;
    doc.documentElement = htmlEl;
    return doc;
  }

  for (const node of nodes) {
    doc.body.appendChild(node);
  }
  return doc;
}

function createMockStorage() {
  const map = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    setItem(key: string, value: string): void {
      map.set(key, String(value));
    },
    removeItem(key: string): void {
      map.delete(key);
    },
    clear(): void {
      map.clear();
    },
    key(index: number): string | null {
      return Array.from(map.keys())[index] ?? null;
    },
    get length(): number {
      return map.size;
    },
  };
}

// ---------------------------------------------------------------------------
// Test Helpers
// ---------------------------------------------------------------------------

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await new Promise<void>((resolve) => setTimeout(resolve, 15));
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

function setFieldValue(el: MockElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new MockEvent('input', { bubbles: true }));
  el.dispatchEvent(new MockEvent('change', { bubbles: true }));
}

function findProductPriceInputs(doc: MockDocument): MockElement[] {
  const scope = doc.getElementById('products-table-body') ?? doc.body;
  return scope.querySelectorAll(
    '[data-field="price"], input[name*="price" i], input[name*="prix" i], input[placeholder*="price" i], input[placeholder*="prix" i], .product-price, .prod-price'
  );
}

function findProductNameInputs(doc: MockDocument): MockElement[] {
  const scope = doc.getElementById('products-table-body') ?? doc.body;
  return scope.querySelectorAll(
    '[data-field="name"], input[name*="product_name" i], input[name*="productName" i], input[placeholder*="produit" i], input[placeholder*="product" i], .product-name, .prod-name'
  );
}

function findProductStockInputs(doc: MockDocument): MockElement[] {
  const scope = doc.getElementById('products-table-body') ?? doc.body;
  return scope.querySelectorAll(
    '[data-field="stock"], input[name*="stock" i], input[placeholder*="stock" i], .product-stock, .prod-stock'
  );
}

async function withBrowserGlobals<T>(
  opts: {
    document: MockDocument;
    storage: ReturnType<typeof createMockStorage>;
    fetchImpl?: typeof globalThis.fetch;
  },
  fn: () => Promise<T>
): Promise<T> {
  const g = globalThis as Record<string, unknown>;
  const prevDoc = g.document;
  const prevStorage = g.localStorage;
  const prevFetch = g.fetch;
  const prevWindow = g.window;

  g.document = opts.document;
  g.localStorage = opts.storage;
  g.window = {
    location: opts.document.location,
    localStorage: opts.storage,
    document: opts.document,
  };
  if (opts.fetchImpl) {
    g.fetch = opts.fetchImpl;
  }

  try {
    return await fn();
  } finally {
    if (prevDoc === undefined) delete g.document;
    else g.document = prevDoc;
    if (prevStorage === undefined) delete g.localStorage;
    else g.localStorage = prevStorage;
    if (prevFetch === undefined) delete g.fetch;
    else g.fetch = prevFetch;
    if (prevWindow === undefined) delete g.window;
    else g.window = prevWindow;
  }
}

function createOnboardingFetchMock(handler: {
  statusResponse: () => { status: number; body: unknown };
  setupResponse?: (payload: Record<string, unknown>) => { status: number; body: unknown };
}) {
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    const parsedBody = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path: urlStr, body: parsedBody });

    let result: { status: number; body: unknown } = { status: 404, body: { error: 'Not found' } };
    if (urlStr.endsWith('/api/onboarding/status') && method === 'GET') {
      result = handler.statusResponse();
    } else if (urlStr.endsWith('/api/onboarding/setup') && method === 'POST' && handler.setupResponse) {
      result = handler.setupResponse(parsedBody as Record<string, unknown>);
    }

    return new Response(JSON.stringify(result.body), {
      status: result.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof globalThis.fetch;

  return { fetchImpl, calls };
}

function createJsonResRecorder() {
  let statusCode = 0;
  let rawBody = '';
  const res = {
    writeHead(status: number) {
      statusCode = status;
    },
    end(chunk?: string) {
      if (chunk) rawBody += chunk;
    },
  };
  return {
    res,
    getStatus: () => statusCode,
    getJson: () => (rawBody ? JSON.parse(rawBody) : null),
  };
}

// ---------------------------------------------------------------------------
// 1. Contract Tests against Consumed Interfaces (i18n.js, api.js, onboarding.ts)
// ---------------------------------------------------------------------------

test('contract(reads): public/js/i18n.js exports locale engine and landing/auth translation dictionaries', async () => {
  const i18n = await import(pathToFileURL(I18N_JS_PATH).href);
  assert.equal(typeof i18n.getLocale, 'function');
  assert.equal(typeof i18n.setLocale, 'function');
  assert.equal(typeof i18n.t, 'function');
  assert.equal(typeof i18n.applyTranslations, 'function');
  assert.equal(typeof i18n.onLocaleChange, 'function');
  assert.equal(i18n.STORAGE_KEY, 'shopiq_lang');

  const storage = createMockStorage();
  const doc = buildMockDocumentFromHtml(
    `<html lang="fr"><body>
      <h1 data-i18n="landing.heroTitle">FR</h1>
      <button class="lang-switch-btn" data-lang="fr">FR</button>
      <button class="lang-switch-btn" data-lang="en">EN</button>
    </body></html>`
  );

  const observed: string[] = [];
  const unsubscribe = i18n.onLocaleChange((loc: string) => observed.push(loc));
  try {
    i18n.setLocale('en', { storage, document: doc });
    assert.equal(i18n.getLocale(storage), 'en');
    assert.equal(storage.getItem('shopiq_lang'), 'en');
    assert.equal(doc.documentElement.lang, 'en');
    assert.equal(doc.querySelector('h1')?.textContent, i18n.t('landing.heroTitle', undefined, 'en'));
    assert.equal(doc.querySelector('.lang-switch-btn[data-lang="en"]')?.classList.contains('is-active'), true);
    assert.deepEqual(observed, ['en']);
  } finally {
    unsubscribe();
  }
});

test('contract(reads): public/js/api.js submitOnboardingSetup sends owner_name to backend onboarding route and getOnboardingStatus reads it back', async () => {
  const { createApiClient } = await import(pathToFileURL(API_JS_PATH).href);
  const { handleOnboardingRoutes } = await import(
    pathToFileURL(path.join(WORKTREE_ROOT, 'src', 'api', 'routes', 'onboarding.ts')).href
  );

  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(WORKTREE_ROOT, 'src', 'db', 'schema.sql'), 'utf8'));

  try {
    const client = createApiClient('', async (url: string | URL, init?: RequestInit) => {
      const parsedUrl = new URL(String(url), 'http://localhost');
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      const rec = createJsonResRecorder();
      const handled = handleOnboardingRoutes(
        { method } as never,
        rec.res as never,
        db,
        parsedUrl,
        body
      );
      assert.equal(handled, true);
      return new Response(JSON.stringify(rec.getJson()), {
        status: rec.getStatus(),
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const setupRes = await client.submitOnboardingSetup({
      name: 'Le Chalet',
      owner_name: 'Camille Laurent',
      location: 'Boston Common',
      category: 'Marché & Chalet',
      instagram: '@chalet',
      products: [{ name: 'Gaufre', price: 4.5, stock: 20, perishable: true, expiry_date: '2026-12-01' }],
    });
    assert.equal(setupRes.success, true);

    const statusRes = await client.getOnboardingStatus();
    assert.equal(statusRes.completed, true);
    assert.equal(statusRes.merchant.owner_name, 'Camille Laurent');
  } finally {
    db.close();
  }
});

// ---------------------------------------------------------------------------
// 2. index.html & public/js/landing.js — Structure, i18n, and Persistent Session
// ---------------------------------------------------------------------------

test('landing_auth_session: index.html preserves <main id="app-root">, includes .lang-switch FR/EN buttons, and wires data-i18n* attributes', () => {
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/index.html');

  const appRoot = doc.querySelector('main#app-root');
  assert.ok(appRoot, 'index.html must preserve <main id="app-root">');

  const langSwitch = doc.querySelector('.lang-switch');
  assert.ok(langSwitch, 'index.html must include .lang-switch container');

  const frBtn = langSwitch.querySelector('.lang-switch-btn[data-lang="fr"]');
  const enBtn = langSwitch.querySelector('.lang-switch-btn[data-lang="en"]');
  assert.ok(frBtn, '.lang-switch must contain .lang-switch-btn[data-lang="fr"]');
  assert.ok(enBtn, '.lang-switch must contain .lang-switch-btn[data-lang="en"]');

  const i18nEls = doc.querySelectorAll('[data-i18n], [data-i18n-html], [data-i18n-aria], [data-i18n-placeholder]');
  assert.ok(i18nEls.length >= 10, 'index.html must attach data-i18n* attributes to visible UI elements');
});

test('landing_auth_session: clicking EN on landing switches headings, CTAs, DAY_STATES, pricing, and copy toast to English and persists via i18n.js; clicking FR switches back', async () => {
  const { initLandingPage } = await import(pathToFileURL(LANDING_JS_PATH).href);
  const i18n = await import(pathToFileURL(I18N_JS_PATH).href);

  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/index.html');
  const storage = createMockStorage();
  const { fetchImpl } = createOnboardingFetchMock({
    statusResponse: () => ({ status: 200, body: { completed: false, merchant: null } }),
  });

  await withBrowserGlobals({ document: doc, storage, fetchImpl }, async () => {
    await initLandingPage({
      document: doc,
      storage,
      clipboard: { writeText: async () => {} },
    });
    await flushMicrotasks();

    const enBtn = doc.querySelector('.lang-switch-btn[data-lang="en"]');
    const frBtn = doc.querySelector('.lang-switch-btn[data-lang="fr"]');
    assert.ok(enBtn && frBtn, 'FR and EN switcher buttons must exist in index.html');

    // Switch to EN
    enBtn.click();
    await flushMicrotasks();

    assert.equal(storage.getItem('shopiq_lang'), 'en', 'Clicking EN must persist shopiq_lang="en"');
    assert.equal(i18n.getLocale(storage), 'en');
    assert.equal(doc.documentElement.lang, 'en');
    assert.equal(enBtn.classList.contains('is-active'), true);
    assert.equal(frBtn.classList.contains('is-active'), false);

    // Headings & CTAs in English
    const heroHeading = doc.querySelector('[data-i18n="landing.heroTitle"]') ?? doc.querySelector('h1');
    assert.equal(
      heroHeading?.textContent.trim(),
      i18n.t('landing.heroTitle', undefined, 'en'),
      'Hero heading must translate to English'
    );
    const heroCta = doc.querySelector('[data-i18n="landing.heroPrimaryCta"]');
    assert.equal(
      heroCta?.textContent.trim(),
      i18n.t('landing.heroPrimaryCta', undefined, 'en'),
      'Hero primary CTA must translate to English'
    );

    // DAY_STATES in English
    const dayTabs = doc.querySelectorAll('[data-day-tab]');
    assert.ok(dayTabs.length >= 2, 'Expected [data-day-tab] controls');
    dayTabs[1].click();
    await flushMicrotasks();
    const dayTitle = doc.getElementById('dayTitle');
    assert.equal(
      dayTitle?.textContent.trim(),
      i18n.t('landing.dayNoonTitle', undefined, 'en'),
      'Clicking a day tab in EN mode must render English DAY_STATES title'
    );
    const dayCardHeading = doc.getElementById('dayCardHeading');
    assert.equal(
      dayCardHeading?.textContent.trim(),
      i18n.t('landing.dayNoonHeading', undefined, 'en'),
      'DAY_STATES card heading must be in English'
    );

    // Pricing in English ($29 / $23)
    const billingBtns = doc.querySelectorAll('[data-billing]');
    assert.ok(billingBtns.length >= 2, 'Expected [data-billing] controls');
    billingBtns[1].click();
    await flushMicrotasks();
    assert.equal(
      doc.getElementById('proPriceValue')?.textContent.trim(),
      i18n.t('landing.planProPriceYearly', undefined, 'en'),
      'Yearly pricing must switch to English ($23)'
    );
    assert.equal(
      doc.getElementById('proPricePeriod')?.textContent.trim(),
      i18n.t('landing.planProPeriodYearly', undefined, 'en'),
      'Yearly pricing period must switch to English'
    );

    // Copy toast in English
    const copyBtn = doc.getElementById('landingCopySosBtn');
    assert.ok(copyBtn, 'Expected #landingCopySosBtn');
    copyBtn.click();
    await flushMicrotasks();
    const toastTitleEl = doc.querySelector('[data-i18n="landing.toastTitle"], .toast-title, #landingToastTitle');
    const toastDescEl = doc.querySelector('[data-i18n="landing.toastDesc"], .toast-desc, #landingToastDesc');
    const toastRoot = doc.querySelector('#landingToast, #toast, .toast, [role="status"], [id*="toast" i]');
    const toastCombined = [
      toastTitleEl?.textContent ?? '',
      toastDescEl?.textContent ?? '',
      toastRoot?.textContent ?? '',
    ].join(' ');
    assert.ok(
      toastCombined.includes(i18n.t('landing.toastTitle', undefined, 'en')) ||
        toastCombined.includes(i18n.t('landing.toastDesc', undefined, 'en')),
      'Copy toast must display English text after clicking copy in EN mode'
    );

    // Switch back to FR
    frBtn.click();
    await flushMicrotasks();

    assert.equal(storage.getItem('shopiq_lang'), 'fr', 'Clicking FR must persist shopiq_lang="fr"');
    assert.equal(doc.documentElement.lang, 'fr');
    assert.equal(
      heroHeading?.textContent.trim(),
      i18n.t('landing.heroTitle', undefined, 'fr'),
      'Hero heading must switch back to French'
    );
    assert.equal(
      doc.getElementById('dayTitle')?.textContent.trim(),
      i18n.t('landing.dayNoonTitle', undefined, 'fr'),
      'DAY_STATES title must switch back to French'
    );
    assert.equal(
      doc.getElementById('proPriceValue')?.textContent.trim(),
      i18n.t('landing.planProPriceYearly', undefined, 'fr'),
      'Pricing must switch back to French (23 €)'
    );

    copyBtn.click();
    await flushMicrotasks();
    const frToastCombined = [
      toastTitleEl?.textContent ?? '',
      toastDescEl?.textContent ?? '',
      toastRoot?.textContent ?? '',
    ].join(' ');
    assert.ok(
      frToastCombined.includes(i18n.t('landing.toastTitle', undefined, 'fr')) ||
        frToastCombined.includes(i18n.t('landing.toastDesc', undefined, 'fr')),
      'Copy toast must switch back to French after clicking FR'
    );
  });
});

test('landing_auth_session: connected session (completed=true, not logged out) replaces/hides Login & Signup with visible Dashboard link to /app.html in .header-actions and #mobileDrawer and keeps it on locale switch', async () => {
  const { initLandingPage } = await import(pathToFileURL(LANDING_JS_PATH).href);
  const i18n = await import(pathToFileURL(I18N_JS_PATH).href);

  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/index.html');
  const storage = createMockStorage();
  const { fetchImpl, calls } = createOnboardingFetchMock({
    statusResponse: () => ({
      status: 200,
      body: { completed: true, merchant: { id: 'default', name: 'Le Chalet' } },
    }),
  });

  await withBrowserGlobals({ document: doc, storage, fetchImpl }, async () => {
    await initLandingPage({
      document: doc,
      storage,
      clipboard: { writeText: async () => {} },
    });
    await flushMicrotasks();

    assert.ok(
      calls.some((c) => c.method === 'GET' && c.path.includes('/api/onboarding/status')),
      'initLandingPage must query GET /api/onboarding/status (contract with api.js)'
    );

    const headerActions = doc.querySelector('.header-actions');
    const mobileDrawer = doc.getElementById('mobileDrawer');
    assert.ok(headerActions, 'index.html must contain .header-actions');
    assert.ok(mobileDrawer, 'index.html must contain #mobileDrawer');

    for (const [label, container] of [
      ['.header-actions', headerActions],
      ['#mobileDrawer', mobileDrawer],
    ] as const) {
      const loginLinks = container.querySelectorAll('a[href*="/auth.html?mode=login"]');
      const signupLinks = container.querySelectorAll('a[href*="/auth.html?mode=signup"]');
      assert.equal(
        loginLinks.some((el) => isElementVisible(el, container)),
        false,
        `Login action in ${label} must be hidden/removed when connected`
      );
      assert.equal(
        signupLinks.some((el) => isElementVisible(el, container)),
        false,
        `Signup action in ${label} must be hidden/removed when connected`
      );

      const dashboardLinks = container.querySelectorAll('a[href="/app.html"], button[data-href="/app.html"]');
      const visibleDash = dashboardLinks.find(
        (el) => isElementVisible(el, container) && /dashboard|tableau de bord/i.test(el.textContent)
      );
      assert.ok(
        visibleDash,
        `${label} must show a visible Dashboard CTA pointing to /app.html when connected`
      );
    }

    // Switching locale must keep the Dashboard CTA visible in both desktop and mobile
    doc.querySelector('.lang-switch-btn[data-lang="en"]')?.click();
    await flushMicrotasks();
    assert.equal(i18n.getLocale(storage), 'en');

    for (const [label, container] of [
      ['.header-actions', headerActions],
      ['#mobileDrawer', mobileDrawer],
    ] as const) {
      const visibleDashEn = container
        .querySelectorAll('a[href="/app.html"], button[data-href="/app.html"]')
        .find((el) => isElementVisible(el, container) && /dashboard|tableau de bord/i.test(el.textContent));
      assert.ok(visibleDashEn, `Dashboard CTA in ${label} must remain visible after switching to EN`);
      assert.equal(
        container.querySelectorAll('a[href*="/auth.html?mode=login"]').some((el) => isElementVisible(el, container)),
        false,
        `Login action in ${label} must remain hidden after switching to EN`
      );
    }
  });
});

test('landing_auth_session: shows Login & Signup (not connected Dashboard CTA) when completed=false', async () => {
  const { initLandingPage } = await import(pathToFileURL(LANDING_JS_PATH).href);

  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/index.html');
  const storage = createMockStorage();
  const { fetchImpl } = createOnboardingFetchMock({
    statusResponse: () => ({ status: 200, body: { completed: false, merchant: null } }),
  });

  await withBrowserGlobals({ document: doc, storage, fetchImpl }, async () => {
    await initLandingPage({
      document: doc,
      storage,
      clipboard: { writeText: async () => {} },
    });
    await flushMicrotasks();

    const headerActions = doc.querySelector('.header-actions');
    const mobileDrawer = doc.getElementById('mobileDrawer');
    assert.ok(headerActions && mobileDrawer);

    for (const [label, container] of [
      ['.header-actions', headerActions],
      ['#mobileDrawer', mobileDrawer],
    ] as const) {
      assert.equal(
        container.querySelectorAll('a[href*="/auth.html?mode=login"]').some((el) => isElementVisible(el, container)),
        true,
        `Login link in ${label} must be visible when completed=false`
      );
      assert.equal(
        container.querySelectorAll('a[href*="/auth.html?mode=signup"]').some((el) => isElementVisible(el, container)),
        true,
        `Signup link in ${label} must be visible when completed=false`
      );
    }

    assert.equal(
      headerActions.querySelectorAll('a[href="/app.html"]').some((el) => isElementVisible(el, headerActions)),
      false,
      '.header-actions must not show connected Dashboard CTA when completed=false'
    );
  });
});

test('landing_auth_session: shows Login & Signup when shopiq_logged_out="1" even if getOnboardingStatus returns completed=true', async () => {
  const { initLandingPage } = await import(pathToFileURL(LANDING_JS_PATH).href);

  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/index.html');
  const storage = createMockStorage();
  storage.setItem('shopiq_logged_out', '1');
  const { fetchImpl } = createOnboardingFetchMock({
    statusResponse: () => ({
      status: 200,
      body: { completed: true, merchant: { id: 'default', name: 'Le Chalet' } },
    }),
  });

  await withBrowserGlobals({ document: doc, storage, fetchImpl }, async () => {
    await initLandingPage({
      document: doc,
      storage,
      clipboard: { writeText: async () => {} },
    });
    await flushMicrotasks();

    const headerActions = doc.querySelector('.header-actions');
    const mobileDrawer = doc.getElementById('mobileDrawer');
    assert.ok(headerActions && mobileDrawer);

    for (const [label, container] of [
      ['.header-actions', headerActions],
      ['#mobileDrawer', mobileDrawer],
    ] as const) {
      assert.equal(
        container.querySelectorAll('a[href*="/auth.html?mode=login"]').some((el) => isElementVisible(el, container)),
        true,
        `Login link in ${label} must be visible when shopiq_logged_out="1"`
      );
      assert.equal(
        container.querySelectorAll('a[href*="/auth.html?mode=signup"]').some((el) => isElementVisible(el, container)),
        true,
        `Signup link in ${label} must be visible when shopiq_logged_out="1"`
      );
    }

    assert.equal(
      headerActions.querySelectorAll('a[href="/app.html"]').some((el) => isElementVisible(el, headerActions)),
      false,
      '.header-actions must not show connected Dashboard CTA when shopiq_logged_out="1"'
    );
  });
});

// ---------------------------------------------------------------------------
// 3. auth.html & public/js/auth.js — Session, Dirty Guard, Step 0.01, i18n
// ---------------------------------------------------------------------------

test('landing_auth_session: auth.html includes #ownerNameInput, FR/EN .lang-switch buttons, and step="0.01" on initial product price input', () => {
  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/auth.html');

  assert.ok(doc.getElementById('ownerNameInput'), 'auth.html must contain #ownerNameInput');

  const langSwitch = doc.querySelector('.lang-switch');
  assert.ok(langSwitch, 'auth.html must contain .lang-switch');
  assert.ok(langSwitch.querySelector('.lang-switch-btn[data-lang="fr"]'), 'auth.html must have FR switcher button');
  assert.ok(langSwitch.querySelector('.lang-switch-btn[data-lang="en"]'), 'auth.html must have EN switcher button');

  const priceInputs = findProductPriceInputs(doc);
  assert.ok(priceInputs.length >= 1, 'auth.html must contain at least one initial product price input');
  for (const input of priceInputs) {
    assert.equal(input.getAttribute('step'), '0.01', 'Initial product price input must use step="0.01"');
    assert.notEqual(input.getAttribute('step'), '0.10', 'Product price input must not use step="0.10"');
  }
});

test('landing_auth_session: #add-product-btn creates new product rows with price step="0.01"', async () => {
  const { initAuthPage } = await import(pathToFileURL(AUTH_JS_PATH).href);

  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/auth.html');
  const storage = createMockStorage();

  await withBrowserGlobals({ document: doc, storage }, async () => {
    await initAuthPage({
      document: doc,
      storage,
      api: {
        async getOnboardingStatus() {
          return { completed: false, merchant: null };
        },
        async submitOnboardingSetup() {
          return { success: true };
        },
      },
      navigate: () => {},
    });
    await flushMicrotasks();

    const beforeCount = findProductPriceInputs(doc).length;
    const addBtn = doc.getElementById('add-product-btn');
    assert.ok(addBtn, 'auth.html must expose #add-product-btn');

    addBtn.click();
    await flushMicrotasks();

    const afterInputs = findProductPriceInputs(doc);
    assert.ok(afterInputs.length > beforeCount, 'Clicking #add-product-btn must append a new product row');
    for (const input of afterInputs) {
      assert.equal(input.getAttribute('step'), '0.01', 'All dynamic product price inputs must use step="0.01"');
    }
  });
});

test('landing_auth_session: onboarding completion sends owner_name via real api.js, syncs firstName to shopiq_settings_prefs, and clears shopiq_logged_out', async () => {
  const { initAuthPage } = await import(pathToFileURL(AUTH_JS_PATH).href);
  const realApi = await import(pathToFileURL(API_JS_PATH).href);

  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/auth.html');
  const storage = createMockStorage();
  storage.setItem('shopiq_logged_out', '1');
  const navigated: string[] = [];

  const { fetchImpl, calls } = createOnboardingFetchMock({
    statusResponse: () => ({ status: 200, body: { completed: false, merchant: null } }),
    setupResponse: (payload) => ({ status: 201, body: { success: true, productsCount: (payload.products as unknown[])?.length ?? 0 } }),
  });

  await withBrowserGlobals({ document: doc, storage, fetchImpl }, async () => {
    await initAuthPage({
      document: doc,
      storage,
      api: realApi,
      navigate: (url: string) => navigated.push(url),
    });
    await flushMicrotasks();

    // Step 1
    const ownerInput = doc.getElementById('ownerNameInput');
    const emailInput = doc.querySelector('input[type="email"]');
    const passwordInput = doc.querySelector('input[type="password"]');
    assert.ok(ownerInput && emailInput && passwordInput, 'Step 1 inputs must exist');
    setFieldValue(ownerInput, 'Camille Laurent');
    setFieldValue(emailInput, 'camille@chalet.com');
    setFieldValue(passwordInput, 'Chalet2026!');

    const step1Form = emailInput.closest('form');
    assert.ok(step1Form, 'Step 1 inputs must belong to a form');
    step1Form.submit();
    await flushMicrotasks();

    // Step 2
    const nameInput = doc.getElementById('merchant-name');
    const locationInput = doc.getElementById('merchant-location');
    const categoryInput = doc.getElementById('merchant-category');
    const instagramInput = doc.getElementById('merchant-instagram');
    assert.ok(nameInput && locationInput && categoryInput && instagramInput);
    setFieldValue(nameInput, 'Le Chalet Gourmand');
    setFieldValue(locationInput, 'Boston Common');
    setFieldValue(categoryInput, 'Marché & Chalet');
    setFieldValue(instagramInput, '@chalet_boston');

    const step2Container = nameInput.closest('[data-step], .step, .wizard-step, section, form');
    const nextFromStep2 = step2Container?.querySelectorAll('button').find((b) =>
      /suivant|continuer|next|continue/i.test(b.textContent)
    );
    nextFromStep2?.click();
    await flushMicrotasks();

    // Step 3
    let prodName = findProductNameInputs(doc)[0];
    let prodPrice = findProductPriceInputs(doc)[0];
    let prodStock = findProductStockInputs(doc)[0];
    if ((!prodName || !prodPrice || !prodStock) && doc.getElementById('add-product-btn')) {
      doc.getElementById('add-product-btn')?.click();
      await flushMicrotasks();
      prodName = findProductNameInputs(doc)[0];
      prodPrice = findProductPriceInputs(doc)[0];
      prodStock = findProductStockInputs(doc)[0];
    }
    const prodExpiry = doc.querySelector('[data-field="expiry_date"], [data-field="expiry"], input[type="date"], .product-expiry');
    assert.ok(prodName && prodPrice && prodStock, 'Step 3 must have product name, price, and stock inputs');
    setFieldValue(prodName, 'Gaufres Maison');
    setFieldValue(prodPrice, '5.25');
    setFieldValue(prodStock, '30');
    if (prodExpiry) setFieldValue(prodExpiry, '2026-12-01');

    const finishBtn = doc.getElementById('finish-onboarding-btn');
    assert.ok(finishBtn, 'Expected #finish-onboarding-btn');
    finishBtn.click();
    await flushMicrotasks();

    const setupCall = calls.find((c) => c.method === 'POST' && c.path.includes('/api/onboarding/setup'));
    assert.ok(setupCall, 'Must POST to /api/onboarding/setup via public/js/api.js');
    const payload = setupCall.body as Record<string, unknown>;
    assert.equal(payload.owner_name, 'Camille Laurent', 'Payload must include owner_name from #ownerNameInput');

    const prefsRaw = storage.getItem('shopiq_settings_prefs');
    assert.ok(prefsRaw, 'shopiq_settings_prefs must be persisted in localStorage');
    const prefs = JSON.parse(prefsRaw) as { firstName?: string };
    assert.equal(
      typeof prefs.firstName === 'string' && prefs.firstName.trim().startsWith('Camille'),
      true,
      'shopiq_settings_prefs.firstName must be synced from #ownerNameInput'
    );

    assert.equal(
      storage.getItem('shopiq_logged_out'),
      null,
      'shopiq_logged_out must be cleared upon onboarding completion'
    );
    assert.deepEqual(navigated, ['/app.html']);
  });
});

test('landing_auth_session: login continuation clears shopiq_logged_out and navigates to /app.html when onboarding is completed', async () => {
  const { initAuthPage } = await import(pathToFileURL(AUTH_JS_PATH).href);

  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/auth.html');
  const storage = createMockStorage();
  storage.setItem('shopiq_logged_out', '1');
  const navigated: string[] = [];

  await withBrowserGlobals({ document: doc, storage }, async () => {
    await initAuthPage({
      document: doc,
      storage,
      api: {
        async getOnboardingStatus() {
          return {
            completed: true,
            merchant: {
              id: 'default',
              name: 'Le Chalet',
              owner_name: 'Camille Laurent',
              location: 'Boston Common',
              activity_type: 'Marché & Chalet',
              instagram_handle: '@chalet',
            },
          };
        },
        async submitOnboardingSetup() {
          throw new Error('Should not re-submit setup on login continuation');
        },
      },
      navigate: (url: string) => navigated.push(url),
    });
    await flushMicrotasks();

    const loginModeBtn = doc
      .querySelectorAll('button, [role="tab"], [data-mode], [data-auth-mode]')
      .find((b) => /^(connexion|log in|se connecter|sign in)$/i.test(b.textContent.trim()) || b.getAttribute('data-mode') === 'login' || b.getAttribute('data-auth-mode') === 'login');
    assert.ok(loginModeBtn, 'Must find login mode toggle button');
    loginModeBtn.click();
    await flushMicrotasks();

    const emailInput = doc.querySelector('input[type="email"]');
    const passwordInput = doc.querySelector('input[type="password"]');
    assert.ok(emailInput && passwordInput);
    setFieldValue(emailInput, 'camille@chalet.com');
    setFieldValue(passwordInput, 'Chalet2026!');

    const step1Form = emailInput.closest('form');
    assert.ok(step1Form);
    step1Form.submit();
    await flushMicrotasks();

    assert.equal(
      storage.getItem('shopiq_logged_out'),
      null,
      'shopiq_logged_out must be cleared on login continuation'
    );
    assert.deepEqual(navigated, ['/app.html'], 'Login continuation with completed onboarding must navigate to /app.html');
  });
});

test('landing_auth_session: late async api.getOnboardingStatus() resolution does NOT overwrite dirty #merchant-name, #merchant-location, #merchant-instagram, or #ownerNameInput', async () => {
  const { initAuthPage } = await import(pathToFileURL(AUTH_JS_PATH).href);

  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/auth.html');
  const storage = createMockStorage();

  let resolveStatus!: (val: unknown) => void;
  const deferredStatus = new Promise((resolve) => {
    resolveStatus = resolve;
  });

  await withBrowserGlobals({ document: doc, storage }, async () => {
    const initPromise = initAuthPage({
      document: doc,
      storage,
      api: {
        getOnboardingStatus() {
          return deferredStatus;
        },
        async submitOnboardingSetup() {
          return { success: true };
        },
      },
      navigate: () => {},
    });

    await Promise.resolve();

    const ownerInput = doc.getElementById('ownerNameInput');
    const nameInput = doc.getElementById('merchant-name');
    const locationInput = doc.getElementById('merchant-location');
    const instagramInput = doc.getElementById('merchant-instagram');
    assert.ok(ownerInput && nameInput && locationInput && instagramInput);

    setFieldValue(ownerInput, 'User Edited Owner');
    setFieldValue(nameInput, 'User Edited Shop');
    setFieldValue(locationInput, 'User Edited Location');
    setFieldValue(instagramInput, '@user_edited_insta');

    resolveStatus({
      completed: true,
      merchant: {
        id: 'default',
        name: 'Server Overwrite Shop',
        owner_name: 'Server Overwrite Owner',
        location: 'Server Overwrite Location',
        activity_type: 'Food Truck',
        instagram_handle: '@server_overwrite',
      },
    });

    await initPromise;
    await flushMicrotasks();

    assert.equal(ownerInput.value, 'User Edited Owner', 'Dirty #ownerNameInput must not be overwritten');
    assert.equal(nameInput.value, 'User Edited Shop', 'Dirty #merchant-name must not be overwritten');
    assert.equal(locationInput.value, 'User Edited Location', 'Dirty #merchant-location must not be overwritten');
    assert.equal(instagramInput.value, '@user_edited_insta', 'Dirty #merchant-instagram must not be overwritten');
  });
});

test('landing_auth_session: auth FR/EN switcher translates asideTitle, step texts, error messages, dynamic product rows, and live preview', async () => {
  const { initAuthPage } = await import(pathToFileURL(AUTH_JS_PATH).href);
  const i18n = await import(pathToFileURL(I18N_JS_PATH).href);

  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/auth.html');
  const storage = createMockStorage();

  await withBrowserGlobals({ document: doc, storage }, async () => {
    await initAuthPage({
      document: doc,
      storage,
      api: {
        async getOnboardingStatus() {
          return { completed: false, merchant: null };
        },
        async submitOnboardingSetup() {
          return { success: true };
        },
      },
      navigate: () => {},
    });
    await flushMicrotasks();

    const enBtn = doc.querySelector('.lang-switch-btn[data-lang="en"]');
    const frBtn = doc.querySelector('.lang-switch-btn[data-lang="fr"]');
    assert.ok(enBtn && frBtn);

    // Switch to English
    enBtn.click();
    await flushMicrotasks();

    assert.equal(storage.getItem('shopiq_lang'), 'en');
    assert.equal(doc.documentElement.lang, 'en');
    assert.ok(
      doc.body.textContent.includes(i18n.t('auth.asideTitleSignup', undefined, 'en')),
      'asideTitle must translate to English in signup mode'
    );

    // Switching to Login mode updates asideTitle in English
    const loginModeBtn = doc
      .querySelectorAll('button, [role="tab"], [data-mode], [data-auth-mode]')
      .find((b) => /^(connexion|log in|se connecter|sign in)$/i.test(b.textContent.trim()) || b.getAttribute('data-mode') === 'login' || b.getAttribute('data-auth-mode') === 'login');
    assert.ok(loginModeBtn);
    loginModeBtn.click();
    await flushMicrotasks();

    assert.ok(
      doc.body.textContent.includes(i18n.t('auth.asideTitleLogin', undefined, 'en')),
      'asideTitle must translate to English in login mode'
    );

    // Trigger Step 1 invalid credentials error in English
    const emailInput = doc.querySelector('input[type="email"]');
    const passwordInput = doc.querySelector('input[type="password"]');
    assert.ok(emailInput && passwordInput);
    setFieldValue(emailInput, '');
    setFieldValue(passwordInput, '');
    emailInput.closest('form')?.submit();
    await flushMicrotasks();

    assert.ok(
      doc.body.textContent.includes(i18n.t('auth.errorInvalidCredentials', undefined, 'en')),
      'Step 1 validation error must display in English'
    );

    // Switch back to Signup mode and advance to Step 2
    const signupModeBtn = doc
      .querySelectorAll('button, [role="tab"], [data-mode], [data-auth-mode]')
      .find((b) => /^(inscription|sign up)$/i.test(b.textContent.trim()) || b.getAttribute('data-mode') === 'signup' || b.getAttribute('data-auth-mode') === 'signup');
    signupModeBtn?.click();
    await flushMicrotasks();

    setFieldValue(emailInput, 'camille@chalet.com');
    setFieldValue(passwordInput, 'Chalet2026!');
    emailInput.closest('form')?.submit();
    await flushMicrotasks();

    assert.ok(
      doc.body.textContent.includes(i18n.t('auth.asideTitleStep2', undefined, 'en')),
      'Step 2 asideTitle must translate to English'
    );

    // Trigger Step 2 required shop/location error in English
    const nameInput = doc.getElementById('merchant-name');
    const locationInput = doc.getElementById('merchant-location');
    assert.ok(nameInput && locationInput);
    setFieldValue(nameInput, '');
    setFieldValue(locationInput, '');
    const step2Container = nameInput.closest('[data-step], .step, .wizard-step, section, form');
    const nextFromStep2 = step2Container?.querySelectorAll('button').find((b) =>
      /continue|next|suivant|continuer/i.test(b.textContent)
    );
    assert.ok(nextFromStep2);
    nextFromStep2.click();
    await flushMicrotasks();

    assert.ok(
      doc.body.textContent.includes(i18n.t('auth.errorShopRequired', undefined, 'en')),
      'Step 2 validation error must display in English'
    );

    // Fill Step 2 and advance to Step 3
    setFieldValue(nameInput, 'Chalet Boston');
    setFieldValue(locationInput, 'Boston Common');
    nextFromStep2.click();
    await flushMicrotasks();

    assert.ok(
      doc.body.textContent.includes(i18n.t('auth.asideTitleStep3', undefined, 'en')),
      'Step 3 asideTitle must translate to English'
    );

    // Dynamic product row & live preview in English
    const addBtn = doc.getElementById('add-product-btn');
    assert.ok(addBtn);
    addBtn.click();
    await flushMicrotasks();

    const prodNames = findProductNameInputs(doc);
    assert.ok(prodNames.length >= 2);
    const lastProdName = prodNames[prodNames.length - 1];
    assert.equal(
      lastProdName.getAttribute('placeholder') || lastProdName.placeholder,
      i18n.t('auth.productNamePlaceholder', undefined, 'en'),
      'Dynamically added product row must use English placeholder'
    );
    assert.ok(
      doc.body.textContent.includes(i18n.t('auth.perishableLabel', undefined, 'en')),
      'Dynamic product row perishable label must be in English'
    );
    assert.ok(
      doc.body.textContent.includes(i18n.t('auth.previewProductsCountPlural', { count: prodNames.length }, 'en')),
      'Live preview product count must be in English'
    );

    // Switch back to French and verify live preview & step 3 texts revert
    frBtn.click();
    await flushMicrotasks();

    assert.equal(storage.getItem('shopiq_lang'), 'fr');
    assert.ok(
      doc.body.textContent.includes(i18n.t('auth.asideTitleStep3', undefined, 'fr')),
      'Step 3 asideTitle must revert to French'
    );
    assert.ok(
      doc.body.textContent.includes(i18n.t('auth.previewProductsCountPlural', { count: prodNames.length }, 'fr')),
      'Live preview product count must revert to French'
    );
    assert.equal(
      lastProdName.getAttribute('placeholder') || lastProdName.placeholder,
      i18n.t('auth.productNamePlaceholder', undefined, 'fr'),
      'Dynamic product row placeholder must revert to French'
    );
  });
});
