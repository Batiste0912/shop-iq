import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WORKTREE_ROOT = path.resolve(import.meta.dirname, '..');
const INDEX_HTML_PATH = path.join(WORKTREE_ROOT, 'index.html');
const LANDING_JS_PATH = path.join(WORKTREE_ROOT, 'public', 'js', 'landing.js');
const AUTH_HTML_PATH = path.join(WORKTREE_ROOT, 'auth.html');
const AUTH_JS_PATH = path.join(WORKTREE_ROOT, 'public', 'js', 'auth.js');
const API_JS_PATH = path.join(WORKTREE_ROOT, 'public', 'js', 'api.js');
const I18N_JS_PATH = path.join(WORKTREE_ROOT, 'public', 'js', 'i18n.js');

// ---------------------------------------------------------------------------
// Lightweight Mock DOM & Selector Engine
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
    if (this.tagName === 'INPUT' && this.type === 'checkbox') {
      const prev = this.checked;
      this.checked = !prev;
      const ev = new MockEvent('click', { bubbles: true, cancelable: true });
      this.dispatchEvent(ev);
      if (ev.defaultPrevented) {
        this.checked = prev;
      } else {
        this.dispatchEvent(new MockEvent('change', { bubbles: true }));
      }
      return;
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
    scrollTo: () => {},
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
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

interface MockRouteResult {
  status: number;
  body: unknown;
}

interface AuthFetchHandlers {
  getMe?: () => MockRouteResult;
  register?: (body: Record<string, unknown>) => MockRouteResult;
  login?: (body: Record<string, unknown>) => MockRouteResult;
  logout?: () => MockRouteResult;
  onboardingStatus?: () => MockRouteResult;
  onboardingSetup?: (body: Record<string, unknown>) => MockRouteResult;
}

function createApiFetchMock(handlers: AuthFetchHandlers) {
  const calls: Array<{ method: string; path: string; body: unknown }> = [];

  const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    const parsedBody = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path: urlStr, body: parsedBody });

    let result: MockRouteResult = { status: 404, body: { error: 'Not found' } };

    if (urlStr.endsWith('/api/auth/me') && method === 'GET') {
      result = handlers.getMe
        ? handlers.getMe()
        : { status: 401, body: { error: 'Unauthorized' } };
    } else if (urlStr.endsWith('/api/auth/register') && method === 'POST') {
      result = handlers.register
        ? handlers.register((parsedBody ?? {}) as Record<string, unknown>)
        : { status: 201, body: { authenticated: true, onboardingCompleted: false } };
    } else if (urlStr.endsWith('/api/auth/login') && method === 'POST') {
      result = handlers.login
        ? handlers.login((parsedBody ?? {}) as Record<string, unknown>)
        : { status: 401, body: { error: 'Invalid credentials' } };
    } else if (urlStr.endsWith('/api/auth/logout') && method === 'POST') {
      result = handlers.logout
        ? handlers.logout()
        : { status: 200, body: { success: true } };
    } else if (urlStr.endsWith('/api/onboarding/status') && method === 'GET') {
      result = handlers.onboardingStatus
        ? handlers.onboardingStatus()
        : { status: 200, body: { completed: false, merchant: null } };
    } else if (urlStr.endsWith('/api/onboarding/setup') && method === 'POST') {
      result = handlers.onboardingSetup
        ? handlers.onboardingSetup((parsedBody ?? {}) as Record<string, unknown>)
        : { status: 201, body: { success: true } };
    }

    return new Response(JSON.stringify(result.body), {
      status: result.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof globalThis.fetch;

  return { fetchImpl, calls };
}

function getStepElements(doc: MockDocument) {
  const step1 = doc.getElementById('stepViewAccount') ?? doc.querySelector('[data-step="1"]');
  const step2 = doc.getElementById('stepViewShop') ?? doc.querySelector('[data-step="2"]');
  const step3 = doc.getElementById('stepViewProducts') ?? doc.querySelector('[data-step="3"]');
  assert.ok(step1 && step2 && step3, 'Expected Step 1, Step 2, and Step 3 view containers');
  return { step1, step2, step3 };
}

// ---------------------------------------------------------------------------
// 1. Contract Tests for Consumed `reads` Interfaces (api.js & i18n.js)
// ---------------------------------------------------------------------------

test('contract(reads): public/js/api.js exports register, login, logout, getMe, submitOnboardingSetup, and ApiError with normalized HTTP error handling', async () => {
  const api = await import(pathToFileURL(API_JS_PATH).href);

  assert.equal(typeof api.register, 'function');
  assert.equal(typeof api.login, 'function');
  assert.equal(typeof api.logout, 'function');
  assert.equal(typeof api.getMe, 'function');
  assert.equal(typeof api.submitOnboardingSetup, 'function');
  assert.equal(typeof api.ApiError, 'function');

  const { fetchImpl, calls } = createApiFetchMock({
    register: (payload) =>
      payload.email === 'dup@shop.com'
        ? { status: 409, body: { error: 'Email already registered' } }
        : { status: 201, body: { authenticated: true, user: { owner_name: payload.owner_name, email: payload.email }, onboardingCompleted: false } },
    login: (payload) =>
      payload.password === 'correct-pass'
        ? { status: 200, body: { authenticated: true, onboardingCompleted: true } }
        : { status: 401, body: { error: 'Invalid email or password' } },
    logout: () => ({ status: 200, body: { success: true } }),
    getMe: () => ({ status: 401, body: { error: 'Not authenticated' } }),
    onboardingSetup: (payload) => ({ status: 201, body: { success: true, productsCount: Array.isArray(payload.products) ? payload.products.length : -1 } }),
  });

  const doc = new MockDocument('/auth.html');
  const storage = createMockStorage();

  await withBrowserGlobals({ document: doc, storage, fetchImpl }, async () => {
    const regOk = await api.register({ owner_name: 'Alice', email: 'alice@shop.com', password: 'Password123' });
    assert.equal(regOk.authenticated, true);

    await assert.rejects(
      () => api.register({ owner_name: 'Dup', email: 'dup@shop.com', password: 'Password123' }),
      (err: unknown) => err instanceof api.ApiError && err.status === 409 && err.message.includes('Email already registered')
    );

    const loginOk = await api.login({ email: 'alice@shop.com', password: 'correct-pass' });
    assert.equal(loginOk.onboardingCompleted, true);

    await assert.rejects(
      () => api.login({ email: 'alice@shop.com', password: 'wrong' }),
      (err: unknown) => err instanceof api.ApiError && err.status === 401
    );

    await assert.rejects(
      () => api.getMe(),
      (err: unknown) => err instanceof api.ApiError && err.status === 401
    );

    const logoutRes = await api.logout();
    assert.equal(logoutRes.success, true);

    const setupRes = await api.submitOnboardingSetup({
      name: 'Alice Stand',
      owner_name: 'Alice',
      location: '',
      category: '',
      instagram: '',
      products: [],
    });
    assert.equal(setupRes.success, true);
    assert.equal(setupRes.productsCount, 0);
  });

  assert.equal(calls.some((c) => c.method === 'POST' && c.path.endsWith('/api/auth/register')), true);
  assert.equal(calls.some((c) => c.method === 'POST' && c.path.endsWith('/api/auth/login')), true);
  assert.equal(calls.some((c) => c.method === 'POST' && c.path.endsWith('/api/auth/logout')), true);
  assert.equal(calls.some((c) => c.method === 'GET' && c.path.endsWith('/api/auth/me')), true);
  assert.equal(calls.some((c) => c.method === 'POST' && c.path.endsWith('/api/onboarding/setup')), true);
});

test('contract(reads): public/js/i18n.js exports getLocale, setLocale, t, applyTranslations, onLocaleChange and auth error/empty translations', async () => {
  const i18n = await import(pathToFileURL(I18N_JS_PATH).href);

  assert.equal(typeof i18n.getLocale, 'function');
  assert.equal(typeof i18n.setLocale, 'function');
  assert.equal(typeof i18n.t, 'function');
  assert.equal(typeof i18n.applyTranslations, 'function');
  assert.equal(typeof i18n.onLocaleChange, 'function');

  const storage = createMockStorage();
  const doc = buildMockDocumentFromHtml('<html lang="fr"><body><span data-i18n="auth.previewProductsZero"></span></body></html>');

  const seen: string[] = [];
  const unsub = i18n.onLocaleChange((loc: string) => seen.push(loc));
  try {
    i18n.setLocale('en', { storage, document: doc });
    assert.equal(i18n.getLocale(storage), 'en');
    assert.deepEqual(seen, ['en']);

    i18n.applyTranslations(doc, 'fr');
    assert.equal(doc.querySelector('span')?.textContent, i18n.t('auth.previewProductsZero', undefined, 'fr'));

    for (const key of [
      'auth.errorEmailExists',
      'auth.errorPasswordMin',
      'auth.errorInvalidLogin',
      'auth.errorNameRequired',
      'auth.previewProductsZero',
      'auth.step3OptionalHint',
    ]) {
      assert.ok(i18n.t(key, undefined, 'fr').length > 0 && i18n.t(key, undefined, 'fr') !== key);
      assert.ok(i18n.t(key, undefined, 'en').length > 0 && i18n.t(key, undefined, 'en') !== key);
    }
  } finally {
    unsub();
  }
});

// ---------------------------------------------------------------------------
// 2. auth.html Static Markup Tests
// ---------------------------------------------------------------------------

test('auth.html removes fake Apple/Google SSO buttons (#ssoAppleBtn, #ssoGoogleBtn, .sso-row, .auth-divider)', () => {
  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/auth.html');

  assert.equal(doc.getElementById('ssoAppleBtn') === null, true, '#ssoAppleBtn must be removed from auth.html');
  assert.equal(doc.getElementById('ssoGoogleBtn') === null, true, '#ssoGoogleBtn must be removed from auth.html');
  assert.equal(doc.querySelector('.sso-row') === null, true, '.sso-row must be removed from auth.html');
  assert.equal(doc.querySelector('.auth-divider') === null, true, '.auth-divider must be removed from auth.html');
});

test('auth.html has empty form inputs, no pre-selected .activity-card, empty #onboardingProductsList, and no hardcoded demo text in preview', () => {
  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/auth.html');

  const inputIds = [
    'ownerNameInput',
    'ownerEmailInput',
    'ownerPassInput',
    'merchant-name',
    'merchant-instagram',
    'merchant-location',
    'merchant-category',
  ];

  for (const id of inputIds) {
    const el = doc.getElementById(id);
    assert.ok(el, `auth.html must contain #${id}`);
    const attrVal = el.getAttribute('value');
    assert.equal(
      attrVal === null || attrVal === '',
      true,
      `#${id} must not have a pre-filled value="..." attribute (got "${attrVal}")`
    );
    assert.equal(el.value, '', `#${id}.value must start empty`);
  }

  const activityCards = doc.querySelectorAll('.activity-card');
  assert.ok(activityCards.length > 0, 'auth.html must contain .activity-card options');
  assert.equal(
    doc.querySelectorAll('.activity-card.is-selected').length,
    0,
    'No .activity-card may have is-selected by default'
  );

  const productsList = doc.getElementById('onboardingProductsList');
  assert.ok(productsList, 'auth.html must contain #onboardingProductsList');
  assert.equal(
    productsList.querySelectorAll('.product-item-card').length,
    0,
    '#onboardingProductsList must contain zero hardcoded .product-item-card blocks'
  );

  const previewText = [
    doc.getElementById('previewShopName')?.textContent ?? '',
    doc.getElementById('previewShopMeta')?.textContent ?? '',
    doc.getElementById('previewProdCount')?.textContent ?? '',
    doc.querySelector('.live-preview-card, .auth-preview, [class*="preview"]')?.textContent ?? '',
    doc.body.textContent,
  ].join(' ');

  assert.equal(
    previewText.includes('Le Chalet Gourmand'),
    false,
    'Live preview card must not contain hardcoded "Le Chalet Gourmand"'
  );
  assert.equal(
    previewText.includes('2 articles'),
    false,
    'Live preview card must not contain hardcoded "2 articles"'
  );
});

// ---------------------------------------------------------------------------
// 3. public/js/auth.js Behavior Tests
// ---------------------------------------------------------------------------

test('auth.js does not auto-populate DEFAULT_PRODUCTS or hardcoded demo values on initialization', async () => {
  const { initAuthPage } = await import(pathToFileURL(AUTH_JS_PATH).href);
  const realApi = await import(pathToFileURL(API_JS_PATH).href);

  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/auth.html');
  const storage = createMockStorage();
  const { fetchImpl } = createApiFetchMock({
    getMe: () => ({ status: 401, body: { error: 'Unauthorized' } }),
    onboardingStatus: () => ({ status: 200, body: { completed: false, merchant: null } }),
  });

  await withBrowserGlobals({ document: doc, storage, fetchImpl }, async () => {
    await initAuthPage({
      document: doc,
      storage,
      api: realApi,
      navigate: () => {},
    });
    await flushMicrotasks();

    const productsList = doc.getElementById('onboardingProductsList');
    assert.ok(productsList);
    assert.equal(
      productsList.querySelectorAll('.product-item-card').length,
      0,
      '#onboardingProductsList must remain empty after initAuthPage (no DEFAULT_PRODUCTS)'
    );

    const forbiddenValues = [
      'Camille Laurent',
      'Le Chalet Gourmand',
      '5.00',
      '20',
      '2026-11-19',
      '4.50',
      '25',
    ];
    const allInputs = doc.querySelectorAll('input');
    for (const input of allInputs) {
      for (const forbidden of forbiddenValues) {
        assert.notEqual(
          input.value,
          forbidden,
          `Input #${input.id || input.name} must not be auto-populated with "${forbidden}"`
        );
      }
    }
    assert.equal(doc.body.textContent.includes('Le Chalet Gourmand'), false);
    assert.equal(doc.body.textContent.includes('Camille Laurent'), false);
  });
});

test('auth.js Step 1 signup mode validates owner_name, email, and password >= 8 before calling api.register', async () => {
  const { initAuthPage } = await import(pathToFileURL(AUTH_JS_PATH).href);
  const realApi = await import(pathToFileURL(API_JS_PATH).href);

  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/auth.html');
  const storage = createMockStorage();
  const navigated: string[] = [];
  const { fetchImpl, calls } = createApiFetchMock({
    getMe: () => ({ status: 401, body: { error: 'Unauthorized' } }),
  });

  await withBrowserGlobals({ document: doc, storage, fetchImpl }, async () => {
    await initAuthPage({
      document: doc,
      storage,
      api: realApi,
      navigate: (url: string) => navigated.push(url),
    });
    await flushMicrotasks();

    const { step1, step2 } = getStepElements(doc);
    const ownerInput = doc.getElementById('ownerNameInput')!;
    const emailInput = doc.getElementById('ownerEmailInput')!;
    const passInput = doc.getElementById('ownerPassInput')!;
    const accountError = doc.getElementById('accountError')!;
    const form = doc.getElementById('accountForm')!;

    // Failure mode 1: empty owner name
    setFieldValue(ownerInput, '');
    setFieldValue(emailInput, 'alice@example.com');
    setFieldValue(passInput, 'Password123!');
    form.submit();
    await flushMicrotasks();

    assert.equal(calls.some((c) => c.path.includes('/api/auth/register')), false, 'Must not call register without owner_name');
    assert.equal(isElementVisible(accountError), true, '#accountError must be visible when owner name is empty');
    assert.ok(accountError.textContent.trim().length > 0);
    assert.equal(isElementVisible(step1), true, 'Must stay on Step 1 when owner name is missing');
    assert.equal(isElementVisible(step2), false);

    // Failure mode 2: invalid email
    setFieldValue(ownerInput, 'Alice Martin');
    setFieldValue(emailInput, 'not-an-email');
    setFieldValue(passInput, 'Password123!');
    form.submit();
    await flushMicrotasks();

    assert.equal(calls.some((c) => c.path.includes('/api/auth/register')), false, 'Must not call register with invalid email');
    assert.equal(isElementVisible(accountError), true, '#accountError must be visible on invalid email');
    assert.equal(isElementVisible(step1), true, 'Must stay on Step 1 on invalid email');

    // Failure mode 3: password shorter than 8 characters
    setFieldValue(ownerInput, 'Alice Martin');
    setFieldValue(emailInput, 'alice@example.com');
    setFieldValue(passInput, 'short7');
    form.submit();
    await flushMicrotasks();

    assert.equal(calls.some((c) => c.path.includes('/api/auth/register')), false, 'Must not call register when password < 8 chars');
    assert.equal(isElementVisible(accountError), true, '#accountError must be visible when password < 8 chars');
    assert.equal(isElementVisible(step1), true, 'Must stay on Step 1 when password < 8 chars');
    assert.equal(navigated.length, 0);
  });
});

test('auth.js Step 1 signup mode calls api.register({ owner_name, email, password }), shows error & stays on Step 1 on 409, and advances to Step 2 on success', async () => {
  const { initAuthPage } = await import(pathToFileURL(AUTH_JS_PATH).href);
  const realApi = await import(pathToFileURL(API_JS_PATH).href);

  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/auth.html');
  const storage = createMockStorage();
  const navigated: string[] = [];

  const { fetchImpl, calls } = createApiFetchMock({
    getMe: () => ({ status: 401, body: { error: 'Unauthorized' } }),
    register: (payload) => {
      if (payload.email === 'taken@example.com') {
        return { status: 409, body: { error: 'Email already exists' } };
      }
      return {
        status: 201,
        body: {
          authenticated: true,
          user: { id: 'u-1', owner_name: payload.owner_name, email: payload.email },
          onboardingCompleted: false,
        },
      };
    },
  });

  await withBrowserGlobals({ document: doc, storage, fetchImpl }, async () => {
    await initAuthPage({
      document: doc,
      storage,
      api: realApi,
      navigate: (url: string) => navigated.push(url),
    });
    await flushMicrotasks();

    const { step1, step2 } = getStepElements(doc);
    const ownerInput = doc.getElementById('ownerNameInput')!;
    const emailInput = doc.getElementById('ownerEmailInput')!;
    const passInput = doc.getElementById('ownerPassInput')!;
    const accountError = doc.getElementById('accountError')!;
    const form = doc.getElementById('accountForm')!;

    // 409 conflict -> displays error and stays on Step 1
    setFieldValue(ownerInput, 'Alice Martin');
    setFieldValue(emailInput, 'taken@example.com');
    setFieldValue(passInput, 'Password123!');
    form.submit();
    await flushMicrotasks();

    const conflictCall = calls.find((c) => c.method === 'POST' && c.path.endsWith('/api/auth/register'));
    assert.ok(conflictCall, 'Signup submit must call POST /api/auth/register');
    assert.deepEqual(conflictCall.body, {
      owner_name: 'Alice Martin',
      email: 'taken@example.com',
      password: 'Password123!',
    });
    assert.equal(isElementVisible(accountError), true, '#accountError must be visible on 409 conflict');
    assert.ok(accountError.textContent.trim().length > 0);
    assert.equal(isElementVisible(step1), true, 'Must stay on Step 1 after 409 conflict');
    assert.equal(isElementVisible(step2), false, 'Must not advance to Step 2 after 409 conflict');
    assert.equal(navigated.length, 0);

    // 201 success -> clears error and advances to Step 2
    setFieldValue(emailInput, 'new-merchant@example.com');
    form.submit();
    await flushMicrotasks();

    assert.equal(isElementVisible(accountError), false, '#accountError must hide after successful registration');
    assert.equal(isElementVisible(step1), false, 'Step 1 must hide after successful registration');
    assert.equal(isElementVisible(step2), true, 'Step 2 must become visible after successful registration');
    assert.equal(navigated.length, 0);
  });
});

test('auth.js Step 1 login mode displays #accountError and NEVER navigates on 401, advances to Step 2 if onboardingCompleted=false, and navigates to /app.html if onboardingCompleted=true', async () => {
  const { initAuthPage } = await import(pathToFileURL(AUTH_JS_PATH).href);
  const realApi = await import(pathToFileURL(API_JS_PATH).href);

  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');

  // Case 1: 401 failure then login with onboardingCompleted=false -> advances to Step 2
  {
    const doc = buildMockDocumentFromHtml(html, '/auth.html');
    const storage = createMockStorage();
    const navigated: string[] = [];
    const { fetchImpl, calls } = createApiFetchMock({
      getMe: () => ({ status: 401, body: { error: 'Unauthorized' } }),
      login: (payload) => {
        if (payload.password !== 'ValidPass123!') {
          return { status: 401, body: { error: 'Invalid email or password' } };
        }
        return {
          status: 200,
          body: {
            authenticated: true,
            user: { id: 'u-2', owner_name: 'Bob', email: payload.email },
            onboardingCompleted: false,
          },
        };
      },
    });

    await withBrowserGlobals({ document: doc, storage, fetchImpl }, async () => {
      await initAuthPage({
        document: doc,
        storage,
        api: realApi,
        navigate: (url: string) => navigated.push(url),
      });
      await flushMicrotasks();

      const loginToggle = doc.querySelector('[data-auth-mode="login"]');
      assert.ok(loginToggle, 'Expected [data-auth-mode="login"] button');
      loginToggle.click();
      await flushMicrotasks();

      const { step1, step2 } = getStepElements(doc);
      const emailInput = doc.getElementById('ownerEmailInput')!;
      const passInput = doc.getElementById('ownerPassInput')!;
      const accountError = doc.getElementById('accountError')!;
      const form = doc.getElementById('accountForm')!;

      // Invalid credentials -> 401
      setFieldValue(emailInput, 'bob@example.com');
      setFieldValue(passInput, 'wrongpass');
      form.submit();
      await flushMicrotasks();

      const loginCall = calls.find((c) => c.method === 'POST' && c.path.endsWith('/api/auth/login'));
      assert.ok(loginCall, 'Login submit must call POST /api/auth/login');
      assert.deepEqual(loginCall.body, { email: 'bob@example.com', password: 'wrongpass' });
      assert.equal(isElementVisible(accountError), true, '#accountError must be visible on 401');
      assert.ok(accountError.textContent.trim().length > 0);
      assert.equal(isElementVisible(step1), true, 'Must stay on Step 1 on 401');
      assert.equal(navigated.length, 0, 'Must NEVER navigate on 401');
      assert.equal(doc.location.href, '/auth.html', 'location.href must remain on /auth.html on 401');

      // Valid credentials with onboardingCompleted=false -> Step 2
      setFieldValue(passInput, 'ValidPass123!');
      form.submit();
      await flushMicrotasks();

      assert.equal(isElementVisible(step2), true, 'Login with onboardingCompleted=false must advance to Step 2');
      assert.equal(navigated.length, 0, 'Must not navigate to /app.html when onboardingCompleted=false');
    });
  }

  // Case 2: Login with onboardingCompleted=true -> /app.html
  {
    const doc = buildMockDocumentFromHtml(html, '/auth.html');
    const storage = createMockStorage();
    const navigated: string[] = [];
    const { fetchImpl } = createApiFetchMock({
      getMe: () => ({ status: 401, body: { error: 'Unauthorized' } }),
      login: (payload) => ({
        status: 200,
        body: {
          authenticated: true,
          user: { id: 'u-3', owner_name: 'Bob', email: payload.email },
          onboardingCompleted: true,
        },
      }),
    });

    await withBrowserGlobals({ document: doc, storage, fetchImpl }, async () => {
      await initAuthPage({
        document: doc,
        storage,
        api: realApi,
        navigate: (url: string) => navigated.push(url),
      });
      await flushMicrotasks();

      doc.querySelector('[data-auth-mode="login"]')?.click();
      await flushMicrotasks();

      setFieldValue(doc.getElementById('ownerEmailInput')!, 'bob@example.com');
      setFieldValue(doc.getElementById('ownerPassInput')!, 'ValidPass123!');
      doc.getElementById('accountForm')?.submit();
      await flushMicrotasks();

      const wentToApp = navigated.includes('/app.html') || doc.location.href.endsWith('/app.html');
      assert.equal(wentToApp, true, 'Login with onboardingCompleted=true must navigate to /app.html');
    });
  }
});

test('auth.js Step 2 requires shop name (#merchant-name) while location, category, and instagram are optional', async () => {
  const { initAuthPage } = await import(pathToFileURL(AUTH_JS_PATH).href);
  const realApi = await import(pathToFileURL(API_JS_PATH).href);

  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/auth.html');
  const storage = createMockStorage();

  const { fetchImpl } = createApiFetchMock({
    getMe: () => ({ status: 401, body: { error: 'Unauthorized' } }),
    register: (payload) => ({
      status: 201,
      body: { authenticated: true, user: { owner_name: payload.owner_name, email: payload.email }, onboardingCompleted: false },
    }),
  });

  await withBrowserGlobals({ document: doc, storage, fetchImpl }, async () => {
    await initAuthPage({
      document: doc,
      storage,
      api: realApi,
      navigate: () => {},
    });
    await flushMicrotasks();

    // Advance Step 1 -> Step 2
    setFieldValue(doc.getElementById('ownerNameInput')!, 'Claire');
    setFieldValue(doc.getElementById('ownerEmailInput')!, 'claire@shop.com');
    setFieldValue(doc.getElementById('ownerPassInput')!, 'Password123!');
    doc.getElementById('accountForm')?.submit();
    await flushMicrotasks();

    const { step2, step3 } = getStepElements(doc);
    assert.equal(isElementVisible(step2), true);

    const shopNameInput = doc.getElementById('merchant-name')!;
    const shopLocationInput = doc.getElementById('merchant-location')!;
    const shopCategoryInput = doc.getElementById('merchant-category')!;
    const shopInstaInput = doc.getElementById('merchant-instagram')!;
    const shopError = doc.getElementById('shopError')!;
    const shopForm = doc.getElementById('shopForm')!;

    // Failure mode: empty shop name
    setFieldValue(shopNameInput, '');
    shopForm.submit();
    await flushMicrotasks();

    assert.equal(isElementVisible(shopError), true, '#shopError must be visible when #merchant-name is blank');
    assert.ok(shopError.textContent.trim().length > 0);
    assert.equal(isElementVisible(step2), true, 'Must stay on Step 2 when #merchant-name is blank');
    assert.equal(isElementVisible(step3), false);

    // Success: only #merchant-name provided; location, category, instagram left blank
    setFieldValue(shopNameInput, 'Atelier Claire');
    setFieldValue(shopLocationInput, '');
    setFieldValue(shopCategoryInput, '');
    setFieldValue(shopInstaInput, '');
    shopForm.submit();
    await flushMicrotasks();

    assert.equal(isElementVisible(shopError), false, '#shopError must clear when #merchant-name is provided');
    assert.equal(isElementVisible(step2), false);
    assert.equal(isElementVisible(step3), true, 'Step 2 must advance to Step 3 with optional fields left blank');
  });
});

test('auth.js Step 3 allows submitting #onboarding-form with 0 products (products: []) and navigates to /app.html, and shows error on API failure', async () => {
  const { initAuthPage } = await import(pathToFileURL(AUTH_JS_PATH).href);
  const realApi = await import(pathToFileURL(API_JS_PATH).href);

  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/auth.html');
  const storage = createMockStorage();
  const navigated: string[] = [];
  let shouldFailSetup = true;

  const { fetchImpl, calls } = createApiFetchMock({
    getMe: () => ({ status: 401, body: { error: 'Unauthorized' } }),
    register: (payload) => ({
      status: 201,
      body: { authenticated: true, user: { owner_name: payload.owner_name, email: payload.email }, onboardingCompleted: false },
    }),
    onboardingSetup: (payload) => {
      if (shouldFailSetup) {
        return { status: 500, body: { error: 'Database error' } };
      }
      return { status: 201, body: { success: true, productsCount: (payload.products as unknown[])?.length ?? 0 } };
    },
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
    setFieldValue(doc.getElementById('ownerNameInput')!, 'Claire');
    setFieldValue(doc.getElementById('ownerEmailInput')!, 'claire@shop.com');
    setFieldValue(doc.getElementById('ownerPassInput')!, 'Password123!');
    doc.getElementById('accountForm')?.submit();
    await flushMicrotasks();

    // Step 2
    setFieldValue(doc.getElementById('merchant-name')!, 'Atelier Claire');
    doc.getElementById('shopForm')?.submit();
    await flushMicrotasks();

    const productsList = doc.getElementById('onboardingProductsList')!;
    assert.equal(productsList.querySelectorAll('.product-item-card').length, 0);

    const onboardingForm = doc.getElementById('onboarding-form')!;
    const setupError = doc.getElementById('productsSetupError')!;

    // Failure mode: API returns 500 -> shows error and does not navigate
    onboardingForm.submit();
    await flushMicrotasks();

    assert.equal(isElementVisible(setupError), true, '#productsSetupError must be visible if setup API fails');
    assert.equal(navigated.length, 0);

    // Success with 0 products -> sends products: [] and navigates to /app.html
    shouldFailSetup = false;
    onboardingForm.submit();
    await flushMicrotasks();

    const setupCalls = calls.filter((c) => c.method === 'POST' && c.path.endsWith('/api/onboarding/setup'));
    const lastSetup = setupCalls[setupCalls.length - 1];
    assert.ok(lastSetup, 'Must POST to /api/onboarding/setup');
    const body = lastSetup.body as Record<string, unknown>;
    assert.equal(body.name, 'Atelier Claire');
    assert.deepEqual(body.products, [], 'Submitting with 0 products must send products: []');

    const wentToApp = navigated.includes('/app.html') || doc.location.href.endsWith('/app.html');
    assert.equal(wentToApp, true, 'Successful empty-product onboarding must navigate to /app.html');
  });
});

test('auth.js clicking #add-product-btn adds a blank .product-item-card row with perishable unchecked and expiry empty & disabled until checked', async () => {
  const { initAuthPage } = await import(pathToFileURL(AUTH_JS_PATH).href);
  const realApi = await import(pathToFileURL(API_JS_PATH).href);

  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/auth.html');
  const storage = createMockStorage();

  const { fetchImpl } = createApiFetchMock({
    getMe: () => ({ status: 401, body: { error: 'Unauthorized' } }),
  });

  await withBrowserGlobals({ document: doc, storage, fetchImpl }, async () => {
    await initAuthPage({
      document: doc,
      storage,
      api: realApi,
      navigate: () => {},
    });
    await flushMicrotasks();

    const productsList = doc.getElementById('onboardingProductsList')!;
    assert.equal(productsList.querySelectorAll('.product-item-card').length, 0);

    const addBtn = doc.getElementById('add-product-btn')!;
    addBtn.click();
    await flushMicrotasks();

    const cards = productsList.querySelectorAll('.product-item-card');
    assert.equal(cards.length, 1, 'Clicking #add-product-btn must append 1 .product-item-card');

    const row = cards[0];
    const nameInput = row.querySelector('[data-field="name"], .prod-name, .ob-name')!;
    const priceInput = row.querySelector('[data-field="price"], .prod-price, .ob-price')!;
    const stockInput = row.querySelector('[data-field="stock"], .prod-stock, .ob-stock')!;
    const perishableInput = row.querySelector('[data-field="perishable"], .product-perishable, .ob-perishable, input[type="checkbox"]')!;
    const expiryInput = row.querySelector('[data-field="expiry_date"], .product-expiry, .ob-expiry, input[type="date"]')!;

    assert.ok(nameInput && priceInput && stockInput && perishableInput && expiryInput, 'New row must contain all product fields');
    assert.equal(nameInput.value, '', 'New row name must be empty');
    assert.equal(priceInput.value, '', 'New row price must be empty');
    assert.equal(priceInput.getAttribute('step'), '0.01', 'New row price must use step="0.01"');
    assert.equal(stockInput.value, '', 'New row stock must be empty');
    assert.equal(perishableInput.checked, false, 'New row perishable checkbox must be unchecked');
    assert.equal(expiryInput.value, '', 'New row expiry must be empty');
    assert.equal(expiryInput.disabled, true, 'New row expiry must be disabled while perishable is unchecked');

    // Checking perishable enables expiry
    perishableInput.click();
    await flushMicrotasks();
    assert.equal(perishableInput.checked, true);
    assert.equal(expiryInput.disabled, false, 'Checking perishable must enable expiry input');

    // Unchecking perishable disables expiry again
    perishableInput.click();
    await flushMicrotasks();
    assert.equal(perishableInput.checked, false);
    assert.equal(expiryInput.disabled, true, 'Unchecking perishable must disable expiry input');
  });
});

test('auth.js never hydrates signup form inputs with another account merchant when unauthenticated', async () => {
  const { initAuthPage } = await import(pathToFileURL(AUTH_JS_PATH).href);
  const realApi = await import(pathToFileURL(API_JS_PATH).href);

  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/auth.html');
  const storage = createMockStorage();

  const { fetchImpl } = createApiFetchMock({
    getMe: () => ({ status: 401, body: { error: 'Unauthorized' } }),
    onboardingStatus: () => ({
      status: 200,
      body: {
        completed: true,
        merchant: {
          id: 'other-id',
          name: 'Other Merchant Shop',
          owner_name: 'Other Owner',
          location: 'Other Location',
          activity_type: 'Food Truck',
          instagram_handle: '@other_merchant',
        },
      },
    }),
  });

  await withBrowserGlobals({ document: doc, storage, fetchImpl }, async () => {
    await initAuthPage({
      document: doc,
      storage,
      api: realApi,
      navigate: () => {},
    });
    await flushMicrotasks();

    assert.equal(doc.getElementById('ownerNameInput')?.value, '');
    assert.equal(doc.getElementById('merchant-name')?.value, '');
    assert.equal(doc.getElementById('merchant-location')?.value, '');
    assert.equal(doc.getElementById('merchant-category')?.value, '');
    assert.equal(doc.getElementById('merchant-instagram')?.value, '');
  });
});

// ---------------------------------------------------------------------------
// 4. index.html & public/js/landing.js Session Detection Tests
// ---------------------------------------------------------------------------

test('index.html preserves <main id="app-root"> and includes [data-session-auth] and [data-session-guest] header controls', () => {
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/index.html');

  assert.ok(doc.querySelector('main#app-root'), 'index.html must preserve <main id="app-root">');

  const headerActions = doc.querySelector('.header-actions');
  assert.ok(headerActions, 'index.html must include .header-actions');
  assert.ok(headerActions.querySelector('[data-session-auth]'), '.header-actions must contain [data-session-auth]');
  assert.ok(headerActions.querySelectorAll('[data-session-guest]').length >= 2, '.header-actions must contain login/signup [data-session-guest] links');
});

test('initLandingPage shows Dashboard CTA ([data-session-auth]) and hides login/signup ([data-session-guest]) when api.getMe() returns { authenticated: true }', async () => {
  const { initLandingPage } = await import(pathToFileURL(LANDING_JS_PATH).href);

  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/index.html');
  const storage = createMockStorage();

  const { fetchImpl, calls } = createApiFetchMock({
    getMe: () => ({
      status: 200,
      body: {
        authenticated: true,
        user: { id: 'u1', email: 'alice@shop.com', owner_name: 'Alice' },
        onboardingCompleted: true,
      },
    }),
    onboardingStatus: () => ({ status: 200, body: { completed: false, merchant: null } }),
  });

  await withBrowserGlobals({ document: doc, storage, fetchImpl }, async () => {
    await initLandingPage({
      document: doc,
      storage,
      clipboard: { writeText: async () => {} },
    });
    await flushMicrotasks();

    assert.equal(
      calls.some((c) => c.method === 'GET' && c.path.endsWith('/api/auth/me')),
      true,
      'initLandingPage must query GET /api/auth/me'
    );

    const headerActions = doc.querySelector('.header-actions')!;
    const authCtas = headerActions.querySelectorAll('[data-session-auth]');
    const guestLinks = headerActions.querySelectorAll('[data-session-guest]');

    assert.ok(authCtas.length > 0);
    assert.ok(guestLinks.length > 0);
    assert.equal(
      authCtas.every((el) => isElementVisible(el, headerActions)),
      true,
      'Dashboard CTA [data-session-auth] must be visible when getMe() returns authenticated: true'
    );
    assert.equal(
      guestLinks.some((el) => isElementVisible(el, headerActions)),
      false,
      'Login/signup [data-session-guest] links must be hidden when getMe() returns authenticated: true'
    );
  });
});

test('initLandingPage shows login/signup ([data-session-guest]) and hides Dashboard CTA ([data-session-auth]) when api.getMe() rejects (401) or returns { authenticated: false }', async () => {
  const { initLandingPage } = await import(pathToFileURL(LANDING_JS_PATH).href);
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');

  // Case 1: getMe() rejects with 401
  {
    const doc = buildMockDocumentFromHtml(html, '/index.html');
    const storage = createMockStorage();
    const { fetchImpl } = createApiFetchMock({
      getMe: () => ({ status: 401, body: { error: 'Unauthorized' } }),
      onboardingStatus: () => ({ status: 200, body: { completed: true, merchant: { id: 'default', name: 'Ignored' } } }),
    });

    await withBrowserGlobals({ document: doc, storage, fetchImpl }, async () => {
      await initLandingPage({
        document: doc,
        storage,
        clipboard: { writeText: async () => {} },
      });
      await flushMicrotasks();

      const headerActions = doc.querySelector('.header-actions')!;
      const authCtas = headerActions.querySelectorAll('[data-session-auth]');
      const guestLinks = headerActions.querySelectorAll('[data-session-guest]');

      assert.equal(
        guestLinks.every((el) => isElementVisible(el, headerActions)),
        true,
        '[data-session-guest] links must be visible when getMe() rejects with 401'
      );
      assert.equal(
        authCtas.some((el) => isElementVisible(el, headerActions)),
        false,
        '[data-session-auth] must be hidden when getMe() rejects with 401'
      );
    });
  }

  // Case 2: getMe() resolves with { authenticated: false }
  {
    const doc = buildMockDocumentFromHtml(html, '/index.html');
    const storage = createMockStorage();
    const { fetchImpl } = createApiFetchMock({
      getMe: () => ({ status: 200, body: { authenticated: false } }),
    });

    await withBrowserGlobals({ document: doc, storage, fetchImpl }, async () => {
      await initLandingPage({
        document: doc,
        storage,
        clipboard: { writeText: async () => {} },
      });
      await flushMicrotasks();

      const headerActions = doc.querySelector('.header-actions')!;
      const authCtas = headerActions.querySelectorAll('[data-session-auth]');
      const guestLinks = headerActions.querySelectorAll('[data-session-guest]');

      assert.equal(
        guestLinks.every((el) => isElementVisible(el, headerActions)),
        true,
        '[data-session-guest] links must be visible when getMe() returns authenticated: false'
      );
      assert.equal(
        authCtas.some((el) => isElementVisible(el, headerActions)),
        false,
        '[data-session-auth] must be hidden when getMe() returns authenticated: false'
      );
    });
  }
});
