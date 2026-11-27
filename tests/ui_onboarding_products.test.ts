import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { pathToFileURL } from 'node:url';

const WORKTREE_ROOT = path.resolve(import.meta.dirname, '..');
const AUTH_HTML_PATH = path.join(WORKTREE_ROOT, 'auth.html');
const AUTH_JS_PATH = path.join(WORKTREE_ROOT, 'public', 'js', 'auth.js');
const AUTH_CSS_PATH = path.join(WORKTREE_ROOT, 'public', 'styles', 'auth.css');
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

  get min(): string {
    return this.attributes.get('min') ?? '';
  }

  set min(v: string) {
    this.setAttribute('min', v);
  }

  get max(): string {
    return this.attributes.get('max') ?? '';
  }

  set max(v: string) {
    this.setAttribute('max', v);
  }

  get required(): boolean {
    return this.attributes.has('required');
  }

  set required(v: boolean) {
    if (v) {
      this.attributes.set('required', '');
    } else {
      this.attributes.delete('required');
    }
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
    if (this.tagName === 'INPUT' && this.type === 'radio') {
      this.checked = true;
      const ev = new MockEvent('click', { bubbles: true, cancelable: true });
      this.dispatchEvent(ev);
      if (!ev.defaultPrevented) {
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
  await new Promise<void>((resolve) => setTimeout(resolve, 20));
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

function setInputOnly(el: MockElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new MockEvent('input', { bubbles: true }));
}

async function withBrowserGlobals<T>(
  opts: {
    document: MockDocument;
    storage: ReturnType<typeof createMockStorage>;
  },
  fn: () => Promise<T>
): Promise<T> {
  const g = globalThis as Record<string, unknown>;
  const prevDoc = g.document;
  const prevStorage = g.localStorage;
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

  try {
    return await fn();
  } finally {
    if (prevDoc === undefined) delete g.document;
    else g.document = prevDoc;
    if (prevStorage === undefined) delete g.localStorage;
    else g.localStorage = prevStorage;
    if (prevWindow === undefined) delete g.window;
    else g.window = prevWindow;
  }
}

interface AuthHarness {
  doc: MockDocument;
  storage: ReturnType<typeof createMockStorage>;
  setupPayloads: Array<Record<string, unknown>>;
  navigations: string[];
  step1: MockElement;
  step2: MockElement;
  step3: MockElement;
}

async function mountAuthPage(opts: { locale?: 'fr' | 'en'; search?: string } = {}): Promise<AuthHarness> {
  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html, '/auth.html');
  const storage = createMockStorage();
  if (opts.locale) {
    storage.setItem('shopiq_lang', opts.locale);
  }

  const setupPayloads: Array<Record<string, unknown>> = [];
  const navigations: string[] = [];

  const api = {
    async getMe() {
      const err = new Error('Unauthorized') as Error & { status?: number };
      err.status = 401;
      throw err;
    },
    async getOnboardingStatus() {
      return { authenticated: false, completed: false, merchant: null };
    },
    async register(payload: Record<string, unknown>) {
      return {
        authenticated: true,
        onboardingCompleted: false,
        user: {
          id: 'usr_test',
          owner_name: payload.owner_name ?? 'Alice',
          email: payload.email ?? 'alice@shop.com',
        },
      };
    },
    async login() {
      return { authenticated: true, onboardingCompleted: true };
    },
    async logout() {
      return { success: true };
    },
    async submitOnboardingSetup(payload: Record<string, unknown>) {
      setupPayloads.push(payload);
      return {
        success: true,
        productsCount: Array.isArray(payload.products) ? payload.products.length : 0,
      };
    },
  };

  const authMod = await import(`${pathToFileURL(AUTH_JS_PATH).href}?t=${Date.now()}-${Math.random()}`);
  assert.equal(typeof authMod.initAuthPage, 'function', 'auth.js must export initAuthPage');

  await withBrowserGlobals({ document: doc, storage }, async () => {
    await authMod.initAuthPage({
      document: doc,
      api,
      storage,
      navigate: (url: string) => {
        navigations.push(url);
      },
      search: opts.search ?? '',
    });
    await flushMicrotasks();
  });

  const step1 = doc.getElementById('stepViewAccount') ?? doc.querySelector('[data-step="1"]');
  const step2 = doc.getElementById('stepViewShop') ?? doc.querySelector('[data-step="2"]');
  const step3 = doc.getElementById('stepViewProducts') ?? doc.querySelector('[data-step="3"]');
  assert.ok(step1 && step2 && step3, 'Expected Step 1, Step 2, and Step 3 view containers');

  return { doc, storage, setupPayloads, navigations, step1, step2, step3 };
}

async function advanceToStep2(h: AuthHarness): Promise<void> {
  await withBrowserGlobals({ document: h.doc, storage: h.storage }, async () => {
    const nameInput =
      h.step1.querySelector('[data-i18n-placeholder="auth.ownerNamePlaceholder"]') ??
      h.step1.querySelector('input[name="owner_name"], input[name="ownerName"], input[type="text"]');
    const emailInput = h.step1.querySelector('input[type="email"]');
    const passwordInput = h.step1.querySelector('input[type="password"]');
    const form = h.step1.querySelector('form');

    assert.ok(nameInput && emailInput && passwordInput && form, 'Step 1 signup form inputs must exist');
    setFieldValue(nameInput, 'Alice Boston');
    setFieldValue(emailInput, 'alice@bostonstand.com');
    setFieldValue(passwordInput, 'Password123!');
    form.submit();
    await flushMicrotasks();
  });
  assert.equal(isElementVisible(h.step2), true, 'Expected Step 2 to become visible after Step 1 signup');
}

function selectActivityInStep2(step2: MockElement, activityMatcher?: string): void {
  const radios = step2.querySelectorAll('input[type="radio"]');
  if (radios.length > 0) {
    const target = activityMatcher
      ? radios.find((r) => r.value === activityMatcher || r.value.includes(activityMatcher)) ?? radios[0]
      : radios[0];
    target.checked = true;
    target.dispatchEvent(new MockEvent('change', { bubbles: true }));
    target.dispatchEvent(new MockEvent('click', { bubbles: true }));
    return;
  }
  const activityCards = step2.querySelectorAll('[data-activity], .activity-card, .activity-option');
  if (activityCards.length > 0) {
    const target = activityMatcher
      ? activityCards.find((c) => (c.getAttribute('data-activity') ?? c.textContent).includes(activityMatcher)) ?? activityCards[0]
      : activityCards[0];
    target.click();
  }
}

async function advanceToStep3(h: AuthHarness, shop = { name: 'Boston Waffles', location: 'Boston Common' }): Promise<void> {
  await advanceToStep2(h);
  await withBrowserGlobals({ document: h.doc, storage: h.storage }, async () => {
    const shopNameInput =
      h.step2.querySelector('[data-i18n-placeholder="auth.shopNamePlaceholder"]') ??
      h.step2.querySelector('input[name="shopName"], input[name="name"], #shopName');
    const locationInput =
      h.step2.querySelector('[data-i18n-placeholder="auth.locationPlaceholder"]') ??
      h.step2.querySelector('input[name="location"], #shopLocation');
    const form = h.step2.querySelector('form');

    assert.ok(shopNameInput && locationInput && form, 'Step 2 shop form inputs must exist');
    setFieldValue(shopNameInput, shop.name);
    setFieldValue(locationInput, shop.location);
    selectActivityInStep2(h.step2);
    form.submit();
    await flushMicrotasks();
  });
  assert.equal(isElementVisible(h.step3), true, 'Expected Step 3 to become visible after Step 2');
}

function getProductRows(step3: MockElement): MockElement[] {
  const prices = step3.querySelectorAll('.ob-price');
  return prices.map((priceEl) => {
    const row = priceEl.closest('.product-item') ?? priceEl.parentElement?.parentElement ?? priceEl.parentElement;
    assert.ok(row, 'Expected product row container around .ob-price');
    return row;
  });
}

function getRowInputs(row: MockElement) {
  return {
    name: row.querySelector('.ob-name, input[name="name"], [data-i18n-placeholder="auth.productNamePlaceholder"]'),
    price: row.querySelector('.ob-price'),
    cost: row.querySelector('.ob-cost'),
    stock: row.querySelector('.ob-stock, input[name="stock"], [data-i18n-placeholder="auth.productStockPlaceholder"]'),
    threshold: row.querySelector('.ob-threshold'),
    perishable: row.querySelector('.ob-perishable, input[type="checkbox"]'),
    expiry: row.querySelector('.ob-expiry, input[type="date"]'),
  };
}

function clickAddProduct(h: AuthHarness): void {
  const addBtn =
    h.step3.querySelector('[data-i18n="auth.addProductBtn"]') ??
    h.doc.getElementById('addProductBtn') ??
    h.step3.querySelector('button[type="button"]');
  assert.ok(addBtn, 'Expected add product button in Step 3');
  addBtn.click();
}

function addAndGetRow(h: AuthHarness): MockElement {
  const before = getProductRows(h.step3).length;
  clickAddProduct(h);
  const rows = getProductRows(h.step3);
  assert.equal(rows.length, before + 1, 'Expected clicking add product to append one product row');
  return rows[rows.length - 1];
}

async function submitStep3(h: AuthHarness): Promise<void> {
  await withBrowserGlobals({ document: h.doc, storage: h.storage }, async () => {
    const form = h.step3.querySelector('form');
    if (form) {
      form.submit();
    } else {
      const finishBtn =
        h.step3.querySelector('[data-i18n="auth.finishBtn"]') ??
        h.step3.querySelector('button[type="submit"]');
      assert.ok(finishBtn, 'Expected Step 3 submit control');
      finishBtn.click();
    }
    await flushMicrotasks();
  });
}

function countGridTracks(gridTemplateColumns: string): number {
  const cleaned = gridTemplateColumns.trim();
  if (!cleaned || cleaned === 'none') return 0;

  const tokens: string[] = [];
  let current = '';
  let depth = 0;
  for (const ch of cleaned) {
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (/\s/.test(ch) && depth === 0) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);

  let count = 0;
  for (const tok of tokens) {
    const rep = /^repeat\(\s*(\d+)\s*,/i.exec(tok);
    if (rep) {
      count += Number(rep[1]);
    } else {
      count += 1;
    }
  }
  return count;
}

// ---------------------------------------------------------------------------
// 1. Contract Tests (`reads` interfaces)
// ---------------------------------------------------------------------------

test('contract(reads): i18n.js exports setLocale, t, translateActivity and defines auth product cost/threshold placeholders', async () => {
  const i18n = await import(pathToFileURL(I18N_JS_PATH).href);

  assert.equal(typeof i18n.setLocale, 'function');
  assert.equal(typeof i18n.t, 'function');
  assert.equal(typeof i18n.translateActivity, 'function');

  const costEn = i18n.t('auth.productCostPlaceholder', undefined, 'en');
  const costFr = i18n.t('auth.productCostPlaceholder', undefined, 'fr');
  const thresholdEn = i18n.t('auth.productThresholdPlaceholder', undefined, 'en');
  const thresholdFr = i18n.t('auth.productThresholdPlaceholder', undefined, 'fr');

  assert.notEqual(costEn, 'auth.productCostPlaceholder');
  assert.notEqual(costFr, 'auth.productCostPlaceholder');
  assert.notEqual(thresholdEn, 'auth.productThresholdPlaceholder');
  assert.notEqual(thresholdFr, 'auth.productThresholdPlaceholder');
  assert.notEqual(costEn, costFr);
  assert.notEqual(thresholdEn, thresholdFr);
});

test('contract(reads): translateActivity translates stored French activity names into English when locale is en', async () => {
  const i18n = await import(pathToFileURL(I18N_JS_PATH).href);

  assert.equal(
    i18n.translateActivity('Crêpes, Gaufres & Boissons Chaudes', 'en'),
    'Crepes, Waffles & Hot Drinks'
  );
  assert.equal(
    i18n.translateActivity('Café Artisanal & Pâtisseries', 'en'),
    'Artisan Café & Pastries'
  );
  assert.equal(
    i18n.translateActivity('Boutique & Cadeaux locaux', 'en'),
    'Local Boutique & Gifts'
  );
  assert.equal(
    i18n.translateActivity('Food Truck Street Food', 'en'),
    'Food Truck & Street Food'
  );
});

test('contract(reads): POST /api/onboarding/setup persists products preserving 0 for cost/threshold and applying 28%/14 fallback only when omitted', async () => {
  const { getDatabase, initSchema } = await import(
    pathToFileURL(path.join(WORKTREE_ROOT, 'src', 'db', 'connection.ts')).href
  );
  const { createUser, createSession } = await import(
    pathToFileURL(path.join(WORKTREE_ROOT, 'src', 'db', 'repositories.ts')).href
  );
  const { handleOnboardingRoutes } = await import(
    pathToFileURL(path.join(WORKTREE_ROOT, 'src', 'api', 'routes', 'onboarding.ts')).href
  );

  const db = getDatabase(':memory:');
  initSchema(db);

  const user = createUser(db, {
    email: 'contract@shop.com',
    password_hash: 'hash',
    password_salt: 'salt',
    owner_name: 'Contract Owner',
  });
  const token = 'tok_contract_test';
  createSession(db, {
    token,
    user_id: user.id,
    expires_at: new Date(Date.now() + 86400_000).toISOString(),
  });

  const req = {
    method: 'POST',
    headers: { cookie: `shopiq_session=${token}` },
  } as unknown as http.IncomingMessage;

  let statusCode = 0;
  let responseBody = '';
  const res = {
    writeHead(code: number) {
      statusCode = code;
    },
    end(chunk?: string) {
      responseBody = String(chunk ?? '');
    },
  } as unknown as http.ServerResponse;

  const handled = handleOnboardingRoutes(
    req,
    res,
    db,
    new URL('http://localhost/api/onboarding/setup'),
    {
      name: 'Contract Stand',
      location: 'Boston Common',
      category: 'Crêpes, Gaufres & Boissons Chaudes',
      products: [
        {
          name: 'Zero Cost Zero Threshold',
          category: 'Hot Drinks',
          price: 10,
          cost: 0,
          stock: 0,
          threshold: 0,
          perishable: false,
          expiry_date: null,
        },
        {
          name: 'Omitted Cost And Threshold',
          category: 'Pastry',
          price: 10,
          stock: 20,
          perishable: true,
          expiry_date: '2026-12-01',
        },
      ],
    }
  );

  assert.equal(handled, true);
  assert.equal(statusCode, 201);
  const parsed = JSON.parse(responseBody);
  assert.equal(parsed.success, true);

  const rows = db
    .prepare('SELECT name, price, cost, stock, threshold FROM products WHERE merchant_id = ? ORDER BY id ASC')
    .all(parsed.merchantId) as Array<{ name: string; price: number; cost: number; stock: number; threshold: number }>;

  assert.equal(rows.length, 2);
  assert.equal(rows[0].cost, 0);
  assert.equal(rows[0].threshold, 0);
  assert.equal(rows[0].stock, 0);
  assert.equal(rows[1].cost, 2.8);
  assert.equal(rows[1].threshold, 14);

  db.close();
});

// ---------------------------------------------------------------------------
// 2. Step 3 Product Row Inputs & Empty Forms Invariant
// ---------------------------------------------------------------------------

test('Step 3 product row includes .ob-cost input with name="cost", type="number", step="0.01", min="0"', async () => {
  const h = await mountAuthPage({ locale: 'en' });
  await advanceToStep3(h);

  const row = addAndGetRow(h);
  const { cost } = getRowInputs(row);

  assert.ok(cost, 'Expected .ob-cost input inside Step 3 product row');
  assert.equal(cost.getAttribute('name'), 'cost');
  assert.equal(cost.type, 'number');
  assert.equal(cost.getAttribute('step'), '0.01');
  assert.equal(cost.getAttribute('min'), '0');
});

test('Step 3 product row includes .ob-threshold input with name="threshold", type="number", min="0", placeholder="14"', async () => {
  const h = await mountAuthPage({ locale: 'en' });
  await advanceToStep3(h);

  const row = addAndGetRow(h);
  const { threshold } = getRowInputs(row);

  assert.ok(threshold, 'Expected .ob-threshold input inside Step 3 product row');
  assert.equal(threshold.getAttribute('name'), 'threshold');
  assert.equal(threshold.type, 'number');
  assert.equal(threshold.getAttribute('min'), '0');
  assert.equal(threshold.placeholder, '14');
});

test('Newly added product row via addProductRow keeps .ob-cost and .ob-threshold blank initially (value === "")', async () => {
  const h = await mountAuthPage({ locale: 'en' });
  await advanceToStep3(h);

  const row = addAndGetRow(h);
  const { cost, threshold } = getRowInputs(row);

  assert.ok(cost && threshold, 'Expected .ob-cost and .ob-threshold inputs');
  assert.equal(cost.value, '');
  assert.equal(threshold.value, '');
});

test('Newly added product row via addProductRow keeps name, price, and stock blank initially (value === "")', async () => {
  const h = await mountAuthPage({ locale: 'en' });
  await advanceToStep3(h);

  const row = addAndGetRow(h);
  const { name, price, stock } = getRowInputs(row);
  assert.ok(name && price && stock, 'Expected name, price, and stock inputs');
  assert.equal(name.value, '');
  assert.equal(price.value, '');
  assert.equal(stock.value, '');
});

// ---------------------------------------------------------------------------
// 3. Dynamic Cost Suggestion & Manual Override Behavior
// ---------------------------------------------------------------------------

test('Entering selling price in .ob-price dynamically suggests (price * 0.28).toFixed(2) in .ob-cost', async () => {
  const h = await mountAuthPage({ locale: 'en' });
  await advanceToStep3(h);

  const row = addAndGetRow(h);
  const { price, cost } = getRowInputs(row);
  assert.ok(price && cost, 'Expected .ob-price and .ob-cost inputs');

  setInputOnly(price, '10');
  assert.equal(cost.value, '2.80');

  setInputOnly(price, '5.50');
  assert.equal(cost.value, '1.54');
});

test('Manually editing .ob-cost prevents subsequent .ob-price changes from overwriting the custom cost', async () => {
  const h = await mountAuthPage({ locale: 'en' });
  await advanceToStep3(h);

  const row = addAndGetRow(h);
  const { price, cost } = getRowInputs(row);
  assert.ok(price && cost, 'Expected .ob-price and .ob-cost inputs');

  setInputOnly(price, '10');
  assert.equal(cost.value, '2.80');

  setInputOnly(cost, '4.25');
  setInputOnly(price, '20');
  assert.equal(cost.value, '4.25');
});

test('User can override .ob-cost and .ob-threshold to 0 without auto-suggestion overwriting cost', async () => {
  const h = await mountAuthPage({ locale: 'en' });
  await advanceToStep3(h);

  const row = addAndGetRow(h);
  const { price, cost, threshold } = getRowInputs(row);
  assert.ok(price && cost && threshold);

  setInputOnly(price, '10');
  setInputOnly(cost, '0');
  setInputOnly(threshold, '0');
  setInputOnly(price, '15');

  assert.equal(cost.value, '0');
  assert.equal(threshold.value, '0');
});

// ---------------------------------------------------------------------------
// 4. Form Submit Payload (`POST /api/onboarding/setup`)
// ---------------------------------------------------------------------------

test('Submitting Step 3 sends explicit numeric cost and threshold values when provided', async () => {
  const h = await mountAuthPage({ locale: 'en' });
  await advanceToStep3(h);

  const row = addAndGetRow(h);
  const { name, price, cost, stock, threshold } = getRowInputs(row);
  assert.ok(name && price && cost && stock && threshold);

  setFieldValue(name, 'Spiced Cider');
  setFieldValue(price, '6.00');
  setFieldValue(cost, '1.95');
  setFieldValue(stock, '30');
  setFieldValue(threshold, '8');

  await submitStep3(h);

  assert.equal(h.setupPayloads.length, 1);
  const products = h.setupPayloads[0].products as Array<Record<string, unknown>>;
  assert.equal(products.length, 1);
  assert.equal(products[0].cost, 1.95);
  assert.equal(products[0].threshold, 8);
});

test('Submitting Step 3 preserves explicit 0 for cost and threshold without applying fallbacks', async () => {
  const h = await mountAuthPage({ locale: 'en' });
  await advanceToStep3(h);

  const row = addAndGetRow(h);
  const { name, price, cost, stock, threshold } = getRowInputs(row);
  assert.ok(name && price && cost && stock && threshold);

  setFieldValue(name, 'Free Sample');
  setFieldValue(price, '5.00');
  setFieldValue(cost, '0');
  setFieldValue(stock, '0');
  setFieldValue(threshold, '0');

  await submitStep3(h);

  assert.equal(h.setupPayloads.length, 1);
  const products = h.setupPayloads[0].products as Array<Record<string, unknown>>;
  assert.equal(products.length, 1);
  assert.equal(products[0].cost, 0);
  assert.equal(products[0].threshold, 0);
  assert.equal(products[0].stock, 0);
});

test('Submitting Step 3 falls back to threshold=14 and cost=Number((price*0.28).toFixed(2)) when left empty', async () => {
  const h = await mountAuthPage({ locale: 'en' });
  await advanceToStep3(h);

  const row = addAndGetRow(h);
  const { name, price, cost, stock, threshold } = getRowInputs(row);
  assert.ok(name && price && cost && stock && threshold);

  setFieldValue(name, 'Hot Cocoa');
  setFieldValue(price, '5.50');
  // Explicitly clear cost so cost is left empty at submit time
  setFieldValue(cost, '');
  setFieldValue(stock, '25');
  setFieldValue(threshold, '');

  await submitStep3(h);

  assert.equal(h.setupPayloads.length, 1);
  const products = h.setupPayloads[0].products as Array<Record<string, unknown>>;
  assert.equal(products.length, 1);
  assert.equal(products[0].cost, 1.54);
  assert.equal(products[0].threshold, 14);
});

// ---------------------------------------------------------------------------
// 5. previewShopMeta Localization & Zero French Strings in English Mode
// ---------------------------------------------------------------------------

test('previewShopMeta localizes selected merchant activity via translateActivity() when locale is en', async () => {
  const h = await mountAuthPage({ locale: 'en' });
  await advanceToStep2(h);

  await withBrowserGlobals({ document: h.doc, storage: h.storage }, async () => {
    const shopNameInput =
      h.step2.querySelector('[data-i18n-placeholder="auth.shopNamePlaceholder"]') ??
      h.step2.querySelector('input[name="shopName"], input[name="name"], #shopName');
    const locationInput =
      h.step2.querySelector('[data-i18n-placeholder="auth.locationPlaceholder"]') ??
      h.step2.querySelector('input[name="location"], #shopLocation');
    assert.ok(shopNameInput && locationInput);

    setFieldValue(shopNameInput, 'Beacon Hill Stand');
    setFieldValue(locationInput, 'Boston Common');
    selectActivityInStep2(h.step2, 'Crêpes, Gaufres & Boissons Chaudes');
    await flushMicrotasks();
  });

  const metaEl = h.doc.getElementById('previewShopMeta') ?? h.doc.querySelector('.preview-shop-meta');
  assert.ok(metaEl, 'Expected #previewShopMeta element');
  const metaText = metaEl.textContent;

  assert.ok(metaText.includes('Boston Common'), `Expected location in previewShopMeta, got "${metaText}"`);
  assert.ok(
    metaText.includes('Crepes, Waffles & Hot Drinks'),
    `Expected translated English activity in previewShopMeta, got "${metaText}"`
  );
  assert.equal(
    metaText.includes('Crêpes, Gaufres & Boissons Chaudes'),
    false,
    `Unexpected French activity string in previewShopMeta: "${metaText}"`
  );
});

test('Zero French UI strings remain visible in auth DOM when locale === "en"', async () => {
  const i18n = await import(pathToFileURL(I18N_JS_PATH).href);
  const frAuth: Record<string, string> = i18n.TRANSLATIONS.fr.auth;
  const enAuth: Record<string, string> = i18n.TRANSLATIONS.en.auth;

  // Build set of French-only strings from i18n auth dictionary
  const frenchOnlyPhrases = Object.keys(frAuth)
    .filter((k) => frAuth[k] && frAuth[k] !== enAuth[k] && frAuth[k].length >= 4)
    .map((k) => frAuth[k].toLowerCase());

  const frenchTokensRegex =
    /\b(étape|enseigne|emplacement|périssable|dluo|seuil|prix d'achat|ajouter un produit|retirer ce produit|tableau de bord|crêpes|gaufres|boissons chaudes|pâtisseries|aperçu|connexion|inscription|mot de passe|facultatif)\b/i;

  const h = await mountAuthPage({ locale: 'en' });

  const collectVisibleStrings = (): string[] => {
    const collected: string[] = [];
    const allEls = h.doc.querySelectorAll('*');
    for (const el of allEls) {
      if (['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'META', 'LINK'].includes(el.tagName)) continue;
      if (!isElementVisible(el)) continue;

      const directText = el.childNodes
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent.trim())
        .filter(Boolean)
        .join(' ');
      if (directText) collected.push(directText);

      const placeholder = el.getAttribute('placeholder')?.trim();
      if (placeholder) collected.push(placeholder);

      const ariaLabel = el.getAttribute('aria-label')?.trim();
      if (ariaLabel) collected.push(ariaLabel);

      const title = el.getAttribute('title')?.trim();
      if (title) collected.push(title);
    }
    return collected;
  };

  const assertNoFrench = (stage: string) => {
    const strings = collectVisibleStrings();
    for (const s of strings) {
      const lower = s.toLowerCase();
      assert.equal(
        frenchOnlyPhrases.includes(lower),
        false,
        `French i18n string visible during ${stage} when locale=en: "${s}"`
      );
      assert.equal(
        frenchTokensRegex.test(s),
        false,
        `French UI text visible during ${stage} when locale=en: "${s}"`
      );
    }
  };

  assertNoFrench('Step 1');
  await advanceToStep2(h);
  assertNoFrench('Step 2');
  await advanceToStep3(h);
  assertNoFrench('Step 3');
  addAndGetRow(h);
  assertNoFrench('Step 3 with added product row');
});

// ---------------------------------------------------------------------------
// 6. Responsive .product-item-top Grid in public/styles/auth.css
// ---------------------------------------------------------------------------

test('public/styles/auth.css updates .product-item-top to a responsive grid accommodating cost and threshold inputs', () => {
  const css = fs.readFileSync(AUTH_CSS_PATH, 'utf8');

  const baseBlocks = [...css.matchAll(/\.product-item-top\s*\{([^}]*)\}/g)];
  assert.ok(baseBlocks.length > 0, 'Expected .product-item-top CSS rule in public/styles/auth.css');

  const desktopRule = baseBlocks[0][1];
  const displayMatch = /display\s*:\s*([^;]+)/i.exec(desktopRule);
  assert.ok(displayMatch && displayMatch[1].trim() === 'grid', 'Expected .product-item-top to use display: grid');

  const colsMatch = /grid-template-columns\s*:\s*([^;]+)/i.exec(desktopRule);
  assert.ok(colsMatch, 'Expected .product-item-top to define grid-template-columns');

  const trackCount = countGridTracks(colsMatch[1]);
  assert.ok(
    trackCount >= 5,
    `Expected desktop .product-item-top grid-template-columns to have at least 5 tracks for name, price, cost, stock, threshold, and remove controls; got ${trackCount} (${colsMatch[1].trim()})`
  );

  const mediaBlocks = [...css.matchAll(/@media[^{]+\{([\s\S]*?\})\s*\}/g)].map((m) => m[1]);
  const hasResponsiveProductTop = mediaBlocks.some((block) => /\.product-item-top\b/.test(block));
  assert.equal(
    hasResponsiveProductTop,
    true,
    'Expected at least one @media rule updating .product-item-top for smaller screens'
  );
});
