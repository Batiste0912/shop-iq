import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const WORKTREE_ROOT = path.resolve(import.meta.dirname, '..');
const AUTH_HTML_PATH = path.join(WORKTREE_ROOT, 'auth.html');
const AUTH_CSS_PATH = path.join(WORKTREE_ROOT, 'public', 'styles', 'auth.css');
const AUTH_JS_PATH = path.join(WORKTREE_ROOT, 'public', 'js', 'auth.js');
const TOKENS_CSS_PATH = path.join(WORKTREE_ROOT, 'public', 'styles', 'tokens.css');
const FONT_PATH = path.join(WORKTREE_ROOT, 'public', 'fonts', 'sailors-slant.ttf');

// ---------------------------------------------------------------------------
// Lightweight Mock DOM (node:test / node:assert / node:fs / node:path only)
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

  get placeholder(): string {
    return this.attributes.get('placeholder') ?? '';
  }

  set placeholder(v: string) {
    this.setAttribute('placeholder', v);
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
    this.childNodes = [];
    const nodes = parseFragment(String(html ?? ''), this.ownerDocument);
    for (const node of nodes) {
      this.appendChild(node);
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
  location: { href: string; pathname: string; assign: (url: string) => void; replace: (url: string) => void };

  constructor() {
    this.documentElement = new MockElement('html', this);
    this.head = new MockElement('head', this);
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
    this.readyState = 'complete';
    this.listeners = new Map();
    this.location = {
      href: '/auth.html',
      pathname: '/auth.html',
      assign: (url: string) => { this.location.href = url; },
      replace: (url: string) => { this.location.href = url; },
    };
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

// ---------------------------------------------------------------------------
// Minimal CSS Selector Engine & HTML Parser
// ---------------------------------------------------------------------------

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

  // Handle :not(...)
  const notMatches = [...s.matchAll(/:not\(([^)]+)\)/g)];
  for (const m of notMatches) {
    if (matchesSimpleSelector(el, m[1])) return false;
    s = s.replace(m[0], '');
  }

  // Handle pseudo-classes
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

  // Handle attributes [attr...]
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

  // Handle #id
  const idMatch = /#([a-zA-Z0-9_-]+)/.exec(s);
  if (idMatch) {
    if (el.id !== idMatch[1]) return false;
    s = s.replace(idMatch[0], '');
  }

  // Handle .class
  const classMatches = [...s.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
  for (const cm of classMatches) {
    if (!el.classList.contains(cm[1])) return false;
    s = s.replace(cm[0], '');
  }

  // Handle remaining tagName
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

function buildMockDocumentFromHtml(html: string): MockDocument {
  const doc = new MockDocument();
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
// Semantic DOM Helpers for Contract Tests
// ---------------------------------------------------------------------------

function labelTextFor(doc: MockDocument, el: MockElement): string {
  if (el.id) {
    const lbl = doc.querySelector(`label[for="${el.id}"]`);
    if (lbl) return lbl.textContent.trim();
  }
  const parentLabel = el.closest('label');
  return parentLabel ? parentLabel.textContent.trim() : '';
}

function describeElement(doc: MockDocument, el: MockElement): string {
  return [
    el.id,
    el.name,
    el.className,
    el.placeholder,
    el.getAttribute('aria-label') ?? '',
    el.getAttribute('data-field') ?? '',
    el.getAttribute('data-mode') ?? '',
    el.getAttribute('data-provider') ?? '',
    labelTextFor(doc, el),
    el.textContent,
  ]
    .join(' ')
    .toLowerCase();
}

function findButton(doc: MockDocument, pattern: RegExp): MockElement | null {
  const candidates = doc.querySelectorAll('button, [role="button"], [role="tab"], input[type="submit"], a');
  return candidates.find((el) => pattern.test(describeElement(doc, el))) ?? null;
}

function findField(doc: MockDocument, preferredIds: string[], pattern: RegExp, excludePattern?: RegExp): MockElement | null {
  for (const id of preferredIds) {
    const byId = doc.getElementById(id);
    if (byId) return byId;
  }
  const fields = doc.querySelectorAll('input, select, textarea');
  return (
    fields.find((el) => {
      const desc = describeElement(doc, el);
      if (excludePattern && excludePattern.test(desc)) return false;
      return pattern.test(desc);
    }) ?? null
  );
}

function setFieldValue(el: MockElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new MockEvent('input', { bubbles: true }));
  el.dispatchEvent(new MockEvent('change', { bubbles: true }));
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await new Promise<void>((resolve) => setTimeout(resolve, 10));
}

function snapshotModeState(doc: MockDocument, loginBtn: MockElement, signupBtn: MockElement): string {
  const form = doc.querySelector('form');
  const activeEls = doc.querySelectorAll('[aria-selected="true"], .active, .is-active, [data-active="true"]');
  const submitBtns = doc.querySelectorAll('button[type="submit"], form button');
  return JSON.stringify({
    loginAttr: [loginBtn.className, loginBtn.getAttribute('aria-selected'), loginBtn.getAttribute('data-active')],
    signupAttr: [signupBtn.className, signupBtn.getAttribute('aria-selected'), signupBtn.getAttribute('data-active')],
    formMode: form?.getAttribute('data-mode') ?? form?.getAttribute('data-auth-mode') ?? '',
    activeCount: activeEls.map((e) => e.textContent.trim()),
    submitLabels: submitBtns.map((b) => b.textContent.trim()),
    headings: doc.querySelectorAll('h1, h2, h3').map((h) => h.textContent.trim()),
  });
}

// ---------------------------------------------------------------------------
// 1. Design Foundation & API Contract Reads
// ---------------------------------------------------------------------------

test('auth_onboarding: reads public/styles/tokens.css and public/fonts/sailors-slant.ttf exist with ShopIQ tokens', () => {
  assert.strictEqual(fs.existsSync(TOKENS_CSS_PATH), true, 'public/styles/tokens.css must exist');
  assert.strictEqual(fs.existsSync(FONT_PATH), true, 'public/fonts/sailors-slant.ttf must exist');

  const tokensCss = fs.readFileSync(TOKENS_CSS_PATH, 'utf8');
  assert.ok(tokensCss.includes('--bg-canvas'), 'tokens.css must define --bg-canvas');
  assert.ok(tokensCss.includes('--color-marine'), 'tokens.css must define --color-marine');
  assert.ok(tokensCss.includes('--color-patine'), 'tokens.css must define --color-patine');
  assert.ok(tokensCss.includes('--color-brique'), 'tokens.css must define --color-brique');
  assert.ok(fs.statSync(FONT_PATH).size > 0, 'sailors-slant.ttf must be non-empty');
});

test('auth_onboarding: reads public/js/api.js exports getOnboardingStatus and submitOnboardingSetup', async () => {
  const api = await import('../public/js/api.js');
  assert.strictEqual(typeof api.getOnboardingStatus, 'function', 'api.js must export getOnboardingStatus()');
  assert.strictEqual(typeof api.submitOnboardingSetup, 'function', 'api.js must export submitOnboardingSetup()');
});

// ---------------------------------------------------------------------------
// 2. HTML & CSS Deliverables
// ---------------------------------------------------------------------------

test('auth_onboarding: auth.html exists and links /styles/tokens.css, /styles/auth.css, and /js/auth.js', () => {
  assert.strictEqual(fs.existsSync(AUTH_HTML_PATH), true, 'auth.html must exist at repository root');
  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');

  assert.match(html, /href=["']\/?styles\/tokens\.css["']/, 'auth.html must link /styles/tokens.css');
  assert.match(html, /href=["']\/?styles\/auth\.css["']/, 'auth.html must link /styles/auth.css');
  assert.match(html, /src=["']\/?js\/auth\.js["']/, 'auth.html must load /js/auth.js');
});

test('auth_onboarding: auth.html contains local account mockup controls and steps 2 & 3 onboarding fields', () => {
  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  assert.strictEqual(html.includes('indigo-'), false, 'auth.html must not contain Tailwind indigo- classes');
  assert.match(html, /type=["']email["']/i, 'auth.html must include an email input');
  assert.match(html, /type=["']password["']/i, 'auth.html must include a password input');
  assert.match(html, /Apple/i, 'auth.html must include Apple SSO mockup control');
  assert.match(html, /Google/i, 'auth.html must include Google SSO mockup control');
  assert.match(html, /Inscription|S'inscrire|Créer/i, 'auth.html must include Inscription mode control');
  assert.match(html, /Connexion|Se connecter/i, 'auth.html must include Connexion mode control');
  assert.match(html, /Instagram/i, 'auth.html must include Instagram field');
  assert.match(html, /DLUO|expiry|expiration|type=["']date["']/i, 'auth.html must include DLUO / expiry date field');
});

test('auth_onboarding: public/styles/auth.css exists, is non-empty, and references ShopIQ tokens', () => {
  assert.strictEqual(fs.existsSync(AUTH_CSS_PATH), true, 'public/styles/auth.css must exist');
  const css = fs.readFileSync(AUTH_CSS_PATH, 'utf8');
  assert.ok(css.trim().length > 0, 'public/styles/auth.css must not be empty');
  assert.ok(css.includes('var(--'), 'public/styles/auth.css must reference ShopIQ CSS variables');
  assert.strictEqual(css.includes('indigo-'), false, 'public/styles/auth.css must not contain indigo-');
});

// ---------------------------------------------------------------------------
// 3. src/ui/onboardingView.ts Contract
// ---------------------------------------------------------------------------

test('auth_onboarding: src/ui/onboardingView.ts exports renderOnboardingViewHtml() with #onboarding-form and core controls', async () => {
  const mod = await import('../src/ui/onboardingView.ts');
  assert.strictEqual(typeof mod.renderOnboardingViewHtml, 'function', 'onboardingView.ts must export renderOnboardingViewHtml');

  const html = mod.renderOnboardingViewHtml();
  assert.strictEqual(typeof html, 'string');
  assert.ok(html.includes('id="onboarding-form"'), 'renderOnboardingViewHtml() must preserve id="onboarding-form"');
  assert.ok(html.includes('id="merchant-name"'), 'renderOnboardingViewHtml() must preserve #merchant-name');
  assert.ok(html.includes('id="merchant-location"'), 'renderOnboardingViewHtml() must preserve #merchant-location');
  assert.ok(html.includes('id="merchant-category"'), 'renderOnboardingViewHtml() must preserve #merchant-category');
  assert.ok(html.includes('id="merchant-instagram"'), 'renderOnboardingViewHtml() must preserve #merchant-instagram');
  assert.ok(html.includes('id="products-table-body"'), 'renderOnboardingViewHtml() must preserve #products-table-body');
  assert.ok(html.includes('id="add-product-btn"'), 'renderOnboardingViewHtml() must preserve #add-product-btn');
  assert.ok(html.includes('id="finish-onboarding-btn"'), 'renderOnboardingViewHtml() must preserve #finish-onboarding-btn');
});

test('auth_onboarding: src/ui/onboardingView.ts aligns with ShopIQ design system without indigo- or slate-', async () => {
  const { renderOnboardingViewHtml } = await import('../src/ui/onboardingView.ts');
  const html = renderOnboardingViewHtml();

  assert.strictEqual(html.includes('indigo-'), false, 'onboardingView must contain zero indigo- utility classes');
  assert.strictEqual(html.includes('slate-'), false, 'onboardingView must contain zero slate- utility classes');
  const usesShopIqTokens =
    html.includes('var(--') ||
    /#(?:F5F2EC|EFEAE0|14213D|5B8E7D|3E6E5E|B5412F)/i.test(html);
  assert.strictEqual(usesShopIqTokens, true, 'onboardingView must use ShopIQ design tokens or palette colors');
});

// ---------------------------------------------------------------------------
// 4. public/js/auth.js Contract Tests
// ---------------------------------------------------------------------------

test('auth_onboarding: public/js/auth.js exports initAuthPage', async () => {
  assert.strictEqual(fs.existsSync(AUTH_JS_PATH), true, 'public/js/auth.js must exist');
  const mod = await import('../public/js/auth.js');
  assert.strictEqual(typeof mod.initAuthPage, 'function', 'public/js/auth.js must export initAuthPage(options)');
});

test('auth_onboarding: initAuthPage calls api.getOnboardingStatus() on init and does not navigate when incomplete', async () => {
  const { initAuthPage } = await import('../public/js/auth.js');
  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html);
  const storage = createMockStorage();
  const navigated: string[] = [];
  let statusCalls = 0;

  const mockApi = {
    async getOnboardingStatus() {
      statusCalls += 1;
      return { completed: false, merchant: null };
    },
    async submitOnboardingSetup() {
      throw new Error('submitOnboardingSetup should not be called on init');
    },
  };

  await initAuthPage({
    document: doc,
    api: mockApi,
    storage,
    navigate: (url: string) => navigated.push(url),
  });
  await flushMicrotasks();

  assert.strictEqual(statusCalls, 1, 'initAuthPage must call api.getOnboardingStatus() once on init');
  assert.deepStrictEqual(navigated, [], 'Must not navigate away when onboarding is incomplete');
});

test('auth_onboarding: initAuthPage handles api.getOnboardingStatus() failure gracefully', async () => {
  const { initAuthPage } = await import('../public/js/auth.js');
  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html);
  const storage = createMockStorage();
  const navigated: string[] = [];

  await assert.doesNotReject(async () => {
    await initAuthPage({
      document: doc,
      api: {
        async getOnboardingStatus() {
          throw new Error('Network unavailable');
        },
        async submitOnboardingSetup() {
          return { success: true };
        },
      },
      storage,
      navigate: (url: string) => navigated.push(url),
    });
    await flushMicrotasks();
  }, 'initAuthPage must not throw unhandled error if getOnboardingStatus rejects');
});

test('auth_onboarding: initAuthPage toggles account mockup mode between Inscription and Connexion locally', async () => {
  const { initAuthPage } = await import('../public/js/auth.js');
  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html);
  const storage = createMockStorage();
  let setupCalls = 0;

  await initAuthPage({
    document: doc,
    api: {
      async getOnboardingStatus() {
        return { completed: false, merchant: null };
      },
      async submitOnboardingSetup() {
        setupCalls += 1;
        return { success: true };
      },
    },
    storage,
    navigate: () => {},
  });
  await flushMicrotasks();

  const loginBtn = findButton(doc, /connexion|se connecter|login|sign\s*in/i);
  const signupBtn = findButton(doc, /inscription|s'inscrire|créer.*compte|signup|register/i);
  assert.ok(loginBtn, 'auth.html must expose a Connexion mode toggle button');
  assert.ok(signupBtn, 'auth.html must expose an Inscription mode toggle button');

  signupBtn.click();
  await flushMicrotasks();
  const signupState = snapshotModeState(doc, loginBtn, signupBtn);

  loginBtn.click();
  await flushMicrotasks();
  const loginState = snapshotModeState(doc, loginBtn, signupBtn);

  assert.notStrictEqual(loginState, signupState, 'Toggling between Inscription and Connexion must change observable DOM state');

  signupBtn.click();
  await flushMicrotasks();
  const restoredState = snapshotModeState(doc, loginBtn, signupBtn);
  assert.strictEqual(restoredState, signupState, 'Toggling back to Inscription must restore Inscription state');
  assert.strictEqual(setupCalls, 0, 'Account mode toggling must remain a local mockup');
});

test('auth_onboarding: initAuthPage handles local account email/password and SSO mockup without calling submitOnboardingSetup', async () => {
  const { initAuthPage } = await import('../public/js/auth.js');
  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html);
  const storage = createMockStorage();
  const navigated: string[] = [];
  let setupCalls = 0;

  await initAuthPage({
    document: doc,
    api: {
      async getOnboardingStatus() {
        return { completed: false, merchant: null };
      },
      async submitOnboardingSetup() {
        setupCalls += 1;
        return { success: true };
      },
    },
    storage,
    navigate: (url: string) => navigated.push(url),
  });
  await flushMicrotasks();

  const googleBtn = findButton(doc, /google/i);
  const appleBtn = findButton(doc, /apple/i);
  assert.ok(googleBtn, 'auth.html must expose a Google SSO mockup button');
  assert.ok(appleBtn, 'auth.html must expose an Apple SSO mockup button');

  googleBtn.click();
  await flushMicrotasks();

  assert.strictEqual(setupCalls, 0, 'SSO mockup must not submit onboarding setup prematurely');
  assert.deepStrictEqual(navigated, [], 'SSO mockup with incomplete onboarding must not skip to /app.html');
});

test('auth_onboarding: initAuthPage submits steps 2 & 3 payload to api.submitOnboardingSetup and navigates to /app.html', async () => {
  const { initAuthPage } = await import('../public/js/auth.js');
  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html);
  const storage = createMockStorage();
  const navigated: string[] = [];
  const submittedPayloads: Array<Record<string, unknown>> = [];

  await initAuthPage({
    document: doc,
    api: {
      async getOnboardingStatus() {
        return { completed: false, merchant: null };
      },
      async submitOnboardingSetup(payload: Record<string, unknown>) {
        submittedPayloads.push(payload);
        return { success: true, productsCount: Array.isArray(payload.products) ? payload.products.length : 0 };
      },
    },
    storage,
    navigate: (url: string) => navigated.push(url),
  });
  await flushMicrotasks();

  // Step 1: Complete local account mockup
  const emailInput = findField(doc, ['auth-email', 'email'], /email|courriel/i);
  const passwordInput = findField(doc, ['auth-password', 'password'], /password|mot de passe/i);
  if (emailInput) setFieldValue(emailInput, 'claire@bostonbakery.com');
  if (passwordInput) setFieldValue(passwordInput, 'Boston2026!');

  const step1Form = emailInput?.closest('form');
  if (step1Form) {
    step1Form.submit();
  } else {
    const step1Btn = findButton(doc, /continuer|suivant|créer|valider|se connecter/i);
    step1Btn?.click();
  }
  await flushMicrotasks();

  // Step 2: Fill merchant profile
  const nameInput = findField(
    doc,
    ['merchant-name', 'shop-name', 'store-name'],
    /merchant-name|enseigne|nom.*boutique|boutique|stand|^name$/i,
    /product|produit/i,
  );
  const locationInput = findField(
    doc,
    ['merchant-location', 'shop-location', 'location'],
    /location|emplacement|quartier|ville|adresse/i,
  );
  const categoryInput = findField(
    doc,
    ['merchant-category', 'merchant-activity', 'activity', 'category'],
    /merchant-category|activit|activity|secteur|^category$/i,
    /product|produit/i,
  );
  const instagramInput = findField(
    doc,
    ['merchant-instagram', 'instagram'],
    /instagram|insta/i,
  );

  assert.ok(nameInput, 'Step 2 must provide merchant name / enseigne input');
  assert.ok(locationInput, 'Step 2 must provide merchant location / emplacement input');
  assert.ok(categoryInput, 'Step 2 must provide merchant category / activité input');
  assert.ok(instagramInput, 'Step 2 must provide Instagram input');

  setFieldValue(nameInput, 'Beacon Hill Boulangerie');
  setFieldValue(locationInput, 'Beacon Hill - Charles St');
  setFieldValue(categoryInput, 'Boulangerie & Café');
  setFieldValue(instagramInput, '@beaconhill_boulangerie');

  // Advance from Step 2 to Step 3 if a step-2 next button exists
  const step2Container = nameInput.closest('[data-step], .step, .wizard-step, section, form');
  const nextFromStep2 = step2Container
    ? step2Container.querySelectorAll('button').find((b) => /suivant|continuer|next|étape\s*3/i.test(b.textContent))
    : null;
  if (nextFromStep2) {
    nextFromStep2.click();
    await flushMicrotasks();
  }

  // Step 3: Fill initial product & DLUO
  const addProductBtn = doc.getElementById('add-product-btn') ?? findButton(doc, /ajouter.*produit|add.*product|\+\s*ajouter/i);
  const findProductInputs = () => ({
    prodName: doc.querySelector('[data-field="name"], input[name*="product_name" i], input[name*="productName" i], .product-name, .prod-name')
      ?? findField(doc, ['product-name'], /product.*name|nom.*produit|libell/i),
    prodPrice: doc.querySelector('[data-field="price"], input[name*="price" i], input[name*="prix" i], .product-price, .prod-price')
      ?? findField(doc, ['product-price'], /price|prix/i),
    prodStock: doc.querySelector('[data-field="stock"], input[name*="stock" i], input[name*="qty" i], .product-stock, .prod-stock')
      ?? findField(doc, ['product-stock'], /stock|quantit/i),
    prodExpiry: doc.querySelector('[data-field="expiry_date"], [data-field="expiry"], input[type="date"], input[name*="expiry" i], input[name*="dluo" i], .product-expiry')
      ?? findField(doc, ['product-expiry', 'product-dluo'], /expiry|dluo|expiration/i),
    prodPerishable: doc.querySelector('[data-field="perishable"], input[type="checkbox"][name*="perish" i], .product-perishable'),
  });

  let prodFields = findProductInputs();
  if (!prodFields.prodName && addProductBtn) {
    addProductBtn.click();
    await flushMicrotasks();
    prodFields = findProductInputs();
  }

  assert.ok(prodFields.prodName, 'Step 3 must provide a product name input');
  assert.ok(prodFields.prodPrice, 'Step 3 must provide a product price input');
  assert.ok(prodFields.prodStock, 'Step 3 must provide a product stock input');
  assert.ok(prodFields.prodExpiry, 'Step 3 must provide a product DLUO / expiry date input');

  setFieldValue(prodFields.prodName, 'Croissant Beurre AOP');
  setFieldValue(prodFields.prodPrice, '4.5');
  setFieldValue(prodFields.prodStock, '40');
  setFieldValue(prodFields.prodExpiry, '2026-11-28');
  if (prodFields.prodPerishable && prodFields.prodPerishable.type === 'checkbox') {
    prodFields.prodPerishable.checked = true;
    prodFields.prodPerishable.dispatchEvent(new MockEvent('change', { bubbles: true }));
  }

  // Submit onboarding setup
  const onboardingForm = doc.getElementById('onboarding-form') ?? prodFields.prodName.closest('form');
  const finishBtn =
    doc.getElementById('finish-onboarding-btn') ??
    findButton(doc, /terminer|lancer|finaliser|démarrer|valider.*config|enregistrer/i);

  if (finishBtn) {
    finishBtn.click();
  } else if (onboardingForm) {
    onboardingForm.submit();
  } else {
    assert.fail('Expected a finish onboarding button or onboarding form to submit steps 2 & 3');
  }
  await flushMicrotasks();

  assert.strictEqual(submittedPayloads.length, 1, 'submitOnboardingSetup must be called once on finish');
  const payload = submittedPayloads[0] as {
    name?: string;
    location?: string;
    category?: string;
    instagram?: string;
    products?: Array<Record<string, unknown>>;
  };

  assert.strictEqual(payload.name, 'Beacon Hill Boulangerie');
  assert.strictEqual(payload.location, 'Beacon Hill - Charles St');
  assert.strictEqual(payload.category, 'Boulangerie & Café');
  assert.strictEqual(payload.instagram, '@beaconhill_boulangerie');
  assert.ok(Array.isArray(payload.products) && payload.products.length >= 1, 'Payload must include at least one product');

  const firstProduct = payload.products[0];
  assert.strictEqual(firstProduct.name, 'Croissant Beurre AOP');
  assert.strictEqual(Number(firstProduct.price), 4.5);
  assert.strictEqual(Number(firstProduct.stock), 40);
  assert.strictEqual(firstProduct.expiry_date, '2026-11-28');

  assert.deepStrictEqual(navigated, ['/app.html'], 'Must navigate to /app.html after submitOnboardingSetup succeeds');
});

test('auth_onboarding: initAuthPage does not navigate to /app.html when api.submitOnboardingSetup rejects', async () => {
  const { initAuthPage } = await import('../public/js/auth.js');
  const html = fs.readFileSync(AUTH_HTML_PATH, 'utf8');
  const doc = buildMockDocumentFromHtml(html);
  const storage = createMockStorage();
  const navigated: string[] = [];

  await initAuthPage({
    document: doc,
    api: {
      async getOnboardingStatus() {
        return { completed: false, merchant: null };
      },
      async submitOnboardingSetup() {
        throw new Error('Validation failed');
      },
    },
    storage,
    navigate: (url: string) => navigated.push(url),
  });
  await flushMicrotasks();

  const nameInput = findField(
    doc,
    ['merchant-name', 'shop-name', 'store-name'],
    /merchant-name|enseigne|nom.*boutique|boutique|stand|^name$/i,
    /product|produit/i,
  );
  const locationInput = findField(
    doc,
    ['merchant-location', 'shop-location', 'location'],
    /location|emplacement|quartier|ville|adresse/i,
  );
  const categoryInput = findField(
    doc,
    ['merchant-category', 'merchant-activity', 'activity', 'category'],
    /merchant-category|activit|activity|secteur|^category$/i,
    /product|produit/i,
  );
  if (nameInput) setFieldValue(nameInput, 'Test Stand');
  if (locationInput) setFieldValue(locationInput, 'Back Bay');
  if (categoryInput) setFieldValue(categoryInput, 'Café');

  const prodName = doc.querySelector('[data-field="name"], input[name*="product_name" i], input[name*="productName" i], .product-name, .prod-name')
    ?? findField(doc, ['product-name'], /product.*name|nom.*produit|libell/i);
  const prodPrice = doc.querySelector('[data-field="price"], input[name*="price" i], input[name*="prix" i], .product-price, .prod-price')
    ?? findField(doc, ['product-price'], /price|prix/i);
  const prodStock = doc.querySelector('[data-field="stock"], input[name*="stock" i], input[name*="qty" i], .product-stock, .prod-stock')
    ?? findField(doc, ['product-stock'], /stock|quantit/i);
  if (prodName) setFieldValue(prodName, 'Espresso');
  if (prodPrice) setFieldValue(prodPrice, '3');
  if (prodStock) setFieldValue(prodStock, '20');

  const finishBtn =
    doc.getElementById('finish-onboarding-btn') ??
    findButton(doc, /terminer|lancer|finaliser|démarrer|valider.*config|enregistrer/i);
  const onboardingForm = doc.getElementById('onboarding-form') ?? nameInput?.closest('form');
  if (finishBtn) {
    finishBtn.click();
  } else if (onboardingForm) {
    onboardingForm.submit();
  }
  await flushMicrotasks();

  assert.deepStrictEqual(navigated, [], 'Must NOT navigate to /app.html when submitOnboardingSetup fails');
});
