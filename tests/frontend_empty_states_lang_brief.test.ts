import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiClient } from '../public/js/api.js';
import { getLocale, setLocale, t, onLocaleChange } from '../public/js/i18n.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKTREE_ROOT = path.resolve(__dirname, '..');
const APP_HTML_PATH = path.join(WORKTREE_ROOT, 'app.html');

// ---------------------------------------------------------------------------
// Self-contained MockDOM, MockStorage & MockFormData (no jsdom)
// ---------------------------------------------------------------------------

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, '\u00a0');
}

function splitTopLevel(input: string, delimiter: string): string[] {
  const parts: string[] = [];
  let current = '';
  let bracketDepth = 0;
  let parenDepth = 0;
  let quote: string | null = null;

  for (let i = 0; i < input.length; i += 1) {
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
    if (ch === '[') bracketDepth += 1;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === '(') parenDepth += 1;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);

    if (ch === delimiter && bracketDepth === 0 && parenDepth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

interface SelectorSegment {
  combinator: ' ' | '>' | null;
  compound: string;
}

function parseComplexSelector(selector: string): SelectorSegment[] {
  const segments: SelectorSegment[] = [];
  let current = '';
  let pendingCombinator: ' ' | '>' | null = null;
  let bracketDepth = 0;
  let parenDepth = 0;
  let quote: string | null = null;

  const trimmed = selector.trim();
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (quote) {
      current += ch;
      if (ch === quote && trimmed[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '[') {
      bracketDepth += 1;
      current += ch;
      continue;
    }
    if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      current += ch;
      continue;
    }
    if (ch === '(') {
      parenDepth += 1;
      current += ch;
      continue;
    }
    if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      current += ch;
      continue;
    }

    if (bracketDepth === 0 && parenDepth === 0) {
      if (ch === '>') {
        if (current) {
          segments.push({ combinator: pendingCombinator, compound: current });
          current = '';
        }
        pendingCombinator = '>';
        continue;
      }
      if (/\s/.test(ch)) {
        if (current) {
          segments.push({ combinator: pendingCombinator, compound: current });
          current = '';
          pendingCombinator = ' ';
        }
        continue;
      }
    }
    current += ch;
  }

  if (current) {
    segments.push({ combinator: pendingCombinator, compound: current });
  }
  return segments;
}

function matchAttributeSelector(el: MockElement, expr: string): boolean {
  const m = expr.match(
    /^\s*([a-zA-Z0-9_:-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+))(?:\s+([iIsS]))?)?\s*$/,
  );
  if (!m) return false;
  const attrName = m[1].toLowerCase();
  const op = m[2] || '';
  const expectedRaw = m[3] ?? m[4] ?? m[5] ?? '';
  const flag = (m[6] || '').toLowerCase();

  if (!el.hasAttribute(attrName)) return false;
  if (!op) return true;

  let actual = el.getAttribute(attrName) ?? '';
  let expected = expectedRaw;
  if (flag === 'i') {
    actual = actual.toLowerCase();
    expected = expected.toLowerCase();
  }

  switch (op) {
    case '=':
      return actual === expected;
    case '~=':
      return expected !== '' && actual.split(/\s+/).includes(expected);
    case '|=':
      return actual === expected || actual.startsWith(`${expected}-`);
    case '^=':
      return expected !== '' && actual.startsWith(expected);
    case '$=':
      return expected !== '' && actual.endsWith(expected);
    case '*=':
      return expected !== '' && actual.includes(expected);
    default:
      return false;
  }
}

function matchCompoundSelector(el: MockElement, compound: string): boolean {
  let rest = compound.trim();
  if (!rest) return false;

  const notSelectors: string[] = [];
  rest = rest.replace(/:not\(([^()]+)\)/g, (_, inner) => {
    notSelectors.push(inner);
    return '';
  });

  let requireChecked = false;
  let requireDisabled = false;
  if (rest.includes(':checked')) {
    requireChecked = true;
    rest = rest.replace(/:checked/g, '');
  }
  if (rest.includes(':disabled')) {
    requireDisabled = true;
    rest = rest.replace(/:disabled/g, '');
  }

  const attrExprs: string[] = [];
  let stripped = '';
  let i = 0;
  while (i < rest.length) {
    if (rest[i] === '[') {
      let quote: string | null = null;
      let end = i + 1;
      while (end < rest.length) {
        const ch = rest[end];
        if (quote) {
          if (ch === quote && rest[end - 1] !== '\\') quote = null;
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === ']') {
          break;
        }
        end += 1;
      }
      attrExprs.push(rest.slice(i + 1, end));
      i = end + 1;
    } else {
      stripped += rest[i];
      i += 1;
    }
  }

  const tagMatch = stripped.match(/^(\*|[a-zA-Z][a-zA-Z0-9-]*)/);
  if (tagMatch) {
    const tag = tagMatch[1].toUpperCase();
    if (tag !== '*' && el.tagName !== tag) return false;
    stripped = stripped.slice(tagMatch[0].length);
  }

  const tokenRegex = /([#.])([a-zA-Z0-9_-]+)/g;
  let tokenMatch: RegExpExecArray | null;
  while ((tokenMatch = tokenRegex.exec(stripped)) !== null) {
    const prefix = tokenMatch[1];
    const name = tokenMatch[2];
    if (prefix === '#' && el.id !== name) return false;
    if (prefix === '.' && !el.classList.contains(name)) return false;
  }

  const leftover = stripped.replace(tokenRegex, '');
  if (leftover && leftover !== ':first-child' && leftover !== ':last-child') {
    return false;
  }

  if (requireChecked && !el.checked) return false;
  if (requireDisabled && !el.disabled) return false;

  for (const attrExpr of attrExprs) {
    if (!matchAttributeSelector(el, attrExpr)) return false;
  }

  for (const notSel of notSelectors) {
    if (matchesSelector(el, notSel)) return false;
  }

  return true;
}

function matchComplexSelector(el: MockElement, selector: string): boolean {
  const segments = parseComplexSelector(selector);
  if (segments.length === 0) return false;

  const last = segments[segments.length - 1];
  if (!matchCompoundSelector(el, last.compound)) return false;

  let current: MockElement | null = el;
  for (let idx = segments.length - 1; idx > 0; idx -= 1) {
    const combinator = segments[idx].combinator;
    const prevCompound = segments[idx - 1].compound;
    if (combinator === '>') {
      const parent = current?.parentElement ?? null;
      if (!parent || !matchCompoundSelector(parent, prevCompound)) return false;
      current = parent;
    } else {
      let ancestor = current?.parentElement ?? null;
      let found = false;
      while (ancestor) {
        if (matchCompoundSelector(ancestor, prevCompound)) {
          found = true;
          break;
        }
        ancestor = ancestor.parentElement;
      }
      if (!found) return false;
      current = ancestor;
    }
  }
  return true;
}

function matchesSelector(el: MockElement, selectorList: string): boolean {
  const selectors = splitTopLevel(selectorList, ',').map((s) => s.trim()).filter(Boolean);
  return selectors.some((sel) => matchComplexSelector(el, sel));
}

class MockClassList {
  private el: MockElement;
  constructor(el: MockElement) {
    this.el = el;
  }
  private getTokens(): string[] {
    return (this.el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
  }
  private setTokens(tokens: string[]) {
    const unique = Array.from(new Set(tokens));
    if (unique.length === 0) {
      this.el.removeAttribute('class');
    } else {
      this.el.setAttribute('class', unique.join(' '));
    }
  }
  add(...names: string[]) {
    const tokens = this.getTokens();
    for (const n of names) {
      if (n && !tokens.includes(n)) tokens.push(n);
    }
    this.setTokens(tokens);
  }
  remove(...names: string[]) {
    const set = new Set(names);
    this.setTokens(this.getTokens().filter((t) => !set.has(t)));
  }
  toggle(name: string, force?: boolean): boolean {
    const has = this.contains(name);
    const shouldAdd = force !== undefined ? Boolean(force) : !has;
    if (shouldAdd) this.add(name);
    else this.remove(name);
    return shouldAdd;
  }
  contains(name: string): boolean {
    return this.getTokens().includes(name);
  }
  toString(): string {
    return this.getTokens().join(' ');
  }
}

class MockNode {
  nodeType: number;
  parentNode: MockElement | null = null;
  ownerDocument: MockDocument;
  constructor(nodeType: number, ownerDocument: MockDocument) {
    this.nodeType = nodeType;
    this.ownerDocument = ownerDocument;
  }
  get parentElement(): MockElement | null {
    return this.parentNode instanceof MockElement ? this.parentNode : null;
  }
  remove() {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }
}

class MockTextNode extends MockNode {
  data: string;
  constructor(text: string, ownerDocument: MockDocument) {
    super(3, ownerDocument);
    this.data = text;
  }
  get textContent(): string {
    return this.data;
  }
  set textContent(v: string) {
    this.data = String(v ?? '');
  }
}

class MockElement extends MockNode {
  tagName: string;
  nodeName: string;
  childNodes: MockNode[] = [];
  classList: MockClassList;
  style: Record<string, string>;
  dataset: Record<string, string | undefined>;
  files: Array<{ name: string; type?: string; text: () => Promise<string> }> = [];
  scrollTop = 0;
  scrollHeight = 0;

  private attrs = new Map<string, string>();
  private listeners = new Map<string, Set<Function>>();
  private _value: string | undefined;
  private _checked: boolean | undefined;
  private _disabled = false;
  private _hidden = false;

  constructor(tagName: string, ownerDocument: MockDocument) {
    super(1, ownerDocument);
    this.tagName = tagName.toUpperCase();
    this.nodeName = this.tagName;
    this.classList = new MockClassList(this);

    const styleStore: Record<string, string> = {};
    this.style = new Proxy(styleStore, {
      set(target, prop, val) {
        target[String(prop)] = String(val ?? '');
        return true;
      },
      get(target, prop) {
        return target[String(prop)] ?? '';
      },
    });

    const el = this;
    this.dataset = new Proxy(
      {},
      {
        get(_target, prop) {
          const attr = `data-${String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
          return el.getAttribute(attr) ?? undefined;
        },
        set(_target, prop, val) {
          const attr = `data-${String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
          el.setAttribute(attr, String(val));
          return true;
        },
      },
    );
  }

  get children(): MockElement[] {
    return this.childNodes.filter((n): n is MockElement => n instanceof MockElement);
  }
  get firstChild(): MockNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): MockNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }
  get id(): string {
    return this.getAttribute('id') || '';
  }
  set id(v: string) {
    this.setAttribute('id', String(v ?? ''));
  }
  get name(): string {
    return this.getAttribute('name') || '';
  }
  set name(v: string) {
    this.setAttribute('name', String(v ?? ''));
  }
  get type(): string {
    const attrType = this.getAttribute('type');
    if (attrType) return attrType.toLowerCase();
    if (this.tagName === 'BUTTON') return 'submit';
    if (this.tagName === 'INPUT') return 'text';
    return '';
  }
  set type(v: string) {
    this.setAttribute('type', String(v ?? ''));
  }
  get className(): string {
    return this.getAttribute('class') || '';
  }
  set className(v: string) {
    const clean = String(v ?? '').trim();
    if (clean) this.setAttribute('class', clean);
    else this.removeAttribute('class');
  }
  get lang(): string {
    return this.getAttribute('lang') || '';
  }
  set lang(v: string) {
    this.setAttribute('lang', String(v ?? ''));
  }
  get placeholder(): string {
    return this.getAttribute('placeholder') || '';
  }
  set placeholder(v: string) {
    this.setAttribute('placeholder', String(v ?? ''));
  }
  get title(): string {
    return this.getAttribute('title') || '';
  }
  set title(v: string) {
    this.setAttribute('title', String(v ?? ''));
  }
  get href(): string {
    return this.getAttribute('href') || '';
  }
  set href(v: string) {
    this.setAttribute('href', String(v ?? ''));
  }
  get src(): string {
    return this.getAttribute('src') || '';
  }
  set src(v: string) {
    this.setAttribute('src', String(v ?? ''));
  }
  get hidden(): boolean {
    return this._hidden || this.hasAttribute('hidden');
  }
  set hidden(v: boolean) {
    this._hidden = Boolean(v);
    if (this._hidden) this.setAttribute('hidden', '');
    else this.removeAttribute('hidden');
  }
  get disabled(): boolean {
    return this._disabled || this.hasAttribute('disabled');
  }
  set disabled(v: boolean) {
    this._disabled = Boolean(v);
    if (this._disabled) this.setAttribute('disabled', '');
    else this.removeAttribute('disabled');
  }
  get checked(): boolean {
    if (this._checked !== undefined) return this._checked;
    return this.hasAttribute('checked');
  }
  set checked(v: boolean) {
    this._checked = Boolean(v);
    if (this._checked) this.attrs.set('checked', '');
    else this.attrs.delete('checked');
  }
  get value(): string {
    if (this.tagName === 'SELECT') {
      if (this._value !== undefined) return this._value;
      const selected = this.querySelector('option[selected]') || this.querySelector('option');
      return selected ? selected.value : '';
    }
    if (this.tagName === 'TEXTAREA') {
      if (this._value !== undefined) return this._value;
      return this.textContent;
    }
    if (this.tagName === 'OPTION') {
      return this.getAttribute('value') ?? this.textContent;
    }
    if (this._value !== undefined) return this._value;
    return this.getAttribute('value') ?? '';
  }
  set value(v: string) {
    const str = String(v ?? '');
    this._value = str;
    if (this.tagName === 'SELECT') {
      for (const opt of this.querySelectorAll('option')) {
        if (opt.value === str) opt.attrs.set('selected', '');
        else opt.attrs.delete('selected');
      }
    } else if (this.tagName === 'TEXTAREA') {
      this.textContent = str;
    } else {
      this.attrs.set('value', str);
    }
  }

  getAttribute(name: string): string | null {
    const key = name.toLowerCase();
    return this.attrs.has(key) ? (this.attrs.get(key) as string) : null;
  }
  setAttribute(name: string, value: string) {
    const key = name.toLowerCase();
    this.attrs.set(key, String(value ?? ''));
    if (key === 'hidden') this._hidden = true;
    if (key === 'disabled') this._disabled = true;
    if (key === 'value') this._value = undefined;
    if (key === 'checked') this._checked = undefined;
  }
  removeAttribute(name: string) {
    const key = name.toLowerCase();
    this.attrs.delete(key);
    if (key === 'hidden') this._hidden = false;
    if (key === 'disabled') this._disabled = false;
    if (key === 'checked') this._checked = false;
  }
  hasAttribute(name: string): boolean {
    return this.attrs.has(name.toLowerCase());
  }

  appendChild<T extends MockNode>(node: T): T {
    if (node.parentNode) node.parentNode.removeChild(node);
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
  insertBefore<T extends MockNode>(newNode: T, refNode: MockNode | null): T {
    if (!refNode) return this.appendChild(newNode);
    if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
    const idx = this.childNodes.indexOf(refNode);
    if (idx < 0) return this.appendChild(newNode);
    newNode.parentNode = this;
    this.childNodes.splice(idx, 0, newNode);
    return newNode;
  }
  replaceChildren(...nodes: MockNode[]) {
    for (const old of [...this.childNodes]) {
      old.parentNode = null;
    }
    this.childNodes = [];
    for (const n of nodes) this.appendChild(n);
  }

  get textContent(): string {
    let out = '';
    for (const child of this.childNodes) {
      if (child instanceof MockTextNode) out += child.data;
      else if (child instanceof MockElement) out += child.textContent;
    }
    return out;
  }
  set textContent(v: string) {
    for (const old of [...this.childNodes]) {
      old.parentNode = null;
    }
    this.childNodes = [];
    const str = String(v ?? '');
    if (str.length > 0) {
      this.appendChild(new MockTextNode(str, this.ownerDocument));
    }
  }

  get innerHTML(): string {
    return this.childNodes
      .map((child) => {
        if (child instanceof MockTextNode) return child.data;
        if (child instanceof MockElement) return child.outerHTML;
        return '';
      })
      .join('');
  }
  set innerHTML(html: string) {
    for (const old of [...this.childNodes]) {
      old.parentNode = null;
    }
    this.childNodes = [];
    parseHtmlInto(String(html ?? ''), this, this.ownerDocument);
    if (this.tagName === 'TITLE') {
      this.ownerDocument.title = this.textContent;
    }
  }

  get outerHTML(): string {
    const tag = this.tagName.toLowerCase();
    const attrStr = Array.from(this.attrs.entries())
      .map(([k, v]) => (v === '' ? k : `${k}="${v.replace(/"/g, '&quot;')}"`))
      .join(' ');
    const open = attrStr ? `<${tag} ${attrStr}>` : `<${tag}>`;
    if (VOID_TAGS.has(tag)) return open;
    return `${open}${this.innerHTML}</${tag}>`;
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
  matches(selector: string): boolean {
    return matchesSelector(this, selector);
  }
  closest(selector: string): MockElement | null {
    let curr: MockElement | null = this;
    while (curr) {
      if (matchesSelector(curr, selector)) return curr;
      curr = curr.parentElement;
    }
    return null;
  }

  addEventListener(type: string, fn: Function) {
    if (typeof fn !== 'function') return;
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }
  removeEventListener(type: string, fn: Function) {
    this.listeners.get(type)?.delete(fn);
  }
  dispatchEvent(eventObj: Record<string, any>): boolean {
    const ev: Record<string, any> = {
      type: eventObj.type,
      bubbles: eventObj.bubbles !== undefined ? Boolean(eventObj.bubbles) : true,
      target: eventObj.target || this,
      currentTarget: this,
      defaultPrevented: false,
      _stopped: false,
      ...eventObj,
      preventDefault() {
        ev.defaultPrevented = true;
      },
      stopPropagation() {
        ev._stopped = true;
      },
    };

    let curr: MockElement | null = this;
    while (curr) {
      ev.currentTarget = curr;
      const handlers = curr.listeners.get(ev.type);
      if (handlers) {
        for (const fn of [...handlers]) {
          fn.call(curr, ev);
        }
      }
      if (!ev.bubbles || ev._stopped) break;
      curr = curr.parentElement;
    }

    if (curr === null && ev.bubbles && !ev._stopped) {
      ev.currentTarget = this.ownerDocument;
      this.ownerDocument.dispatchEvent(ev);
    }
    return !ev.defaultPrevented;
  }

  click() {
    this.dispatchEvent({ type: 'click', bubbles: true });
  }
  focus() {}
  blur() {}
  reset() {
    for (const input of this.querySelectorAll('input, textarea, select')) {
      if (input.tagName === 'INPUT') {
        const type = (input.getAttribute('type') || 'text').toLowerCase();
        if (type === 'checkbox' || type === 'radio') {
          input.checked = input.hasAttribute('checked');
        } else {
          input.value = input.getAttribute('value') ?? '';
        }
      } else if (input.tagName === 'TEXTAREA') {
        input.value = '';
      } else if (input.tagName === 'SELECT') {
        const firstOpt = input.querySelector('option');
        input.value = firstOpt ? firstOpt.value : '';
      }
    }
  }
}

function parseAttributes(attrSource: string): Array<[string, string]> {
  const attrs: Array<[string, string]> = [];
  const regex = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(attrSource)) !== null) {
    const name = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    attrs.push([name, decodeHtmlEntities(val)]);
  }
  return attrs;
}

function findTagEnd(html: string, start: number): number {
  let quote: string | null = null;
  for (let i = start; i < html.length; i += 1) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

function parseHtmlInto(html: string, root: MockElement, doc: MockDocument) {
  const stack: MockElement[] = [root];
  let idx = 0;

  while (idx < html.length) {
    const lt = html.indexOf('<', idx);
    if (lt === -1) {
      const text = decodeHtmlEntities(html.slice(idx));
      if (text) stack[stack.length - 1].appendChild(new MockTextNode(text, doc));
      break;
    }
    if (lt > idx) {
      const text = decodeHtmlEntities(html.slice(idx, lt));
      if (text) stack[stack.length - 1].appendChild(new MockTextNode(text, doc));
    }

    if (html.startsWith('<!--', lt)) {
      const endComment = html.indexOf('-->', lt + 4);
      idx = endComment === -1 ? html.length : endComment + 3;
      continue;
    }

    if (html.slice(lt, lt + 9).toUpperCase() === '<!DOCTYPE') {
      const endDoc = html.indexOf('>', lt);
      idx = endDoc === -1 ? html.length : endDoc + 1;
      continue;
    }

    const gt = findTagEnd(html, lt + 1);
    if (gt === -1) break;

    const rawTag = html.slice(lt + 1, gt).trim();
    idx = gt + 1;
    if (!rawTag) continue;

    if (rawTag.startsWith('/')) {
      const closeName = rawTag.slice(1).trim().toUpperCase();
      for (let s = stack.length - 1; s >= 1; s -= 1) {
        if (stack[s].tagName === closeName) {
          stack.length = s;
          break;
        }
      }
      continue;
    }

    const selfClosing = rawTag.endsWith('/');
    const cleaned = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
    const spaceMatch = cleaned.match(/^([a-zA-Z0-9:-]+)([\s\S]*)$/);
    if (!spaceMatch) continue;

    const tagName = spaceMatch[1].toLowerCase();
    const attrSource = spaceMatch[2] || '';
    const el = new MockElement(tagName, doc);
    for (const [k, v] of parseAttributes(attrSource)) {
      el.setAttribute(k, v);
    }
    stack[stack.length - 1].appendChild(el);

    if (tagName === 'script' || tagName === 'style') {
      if (!selfClosing) {
        const closeTag = `</${tagName}>`;
        const closeIdx = html.toLowerCase().indexOf(closeTag, idx);
        if (closeIdx !== -1) {
          idx = closeIdx + closeTag.length;
        }
      }
      continue;
    }

    if (!selfClosing && !VOID_TAGS.has(tagName)) {
      stack.push(el);
    }
  }
}

class MockDocument {
  documentElement: MockElement;
  head: MockElement;
  body: MockElement;
  readyState = 'loading';
  private _title = '';
  private listeners = new Map<string, Set<Function>>();

  constructor(html?: string) {
    this.documentElement = new MockElement('html', this);
    this.head = new MockElement('head', this);
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);

    if (html) {
      this.loadHtml(html);
    }
  }

  loadHtml(html: string) {
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch) {
      this._title = decodeHtmlEntities(titleMatch[1].trim());
    }
    const langMatch = html.match(/<html[^>]*\blang=["']([^"']+)["']/i);
    if (langMatch) {
      this.documentElement.lang = langMatch[1];
    }
    const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    this.body.innerHTML = bodyMatch ? bodyMatch[1] : html;
  }

  get title(): string {
    return this._title;
  }
  set title(val: string) {
    this._title = String(val ?? '');
  }

  createElement(tagName: string): MockElement {
    return new MockElement(tagName, this);
  }
  createTextNode(text: string): MockTextNode {
    return new MockTextNode(String(text ?? ''), this);
  }
  getElementById(id: string): MockElement | null {
    return this.querySelector(`#${id}`);
  }
  querySelector(selector: string): MockElement | null {
    return this.documentElement.querySelector(selector);
  }
  querySelectorAll(selector: string): MockElement[] {
    return this.documentElement.querySelectorAll(selector);
  }
  addEventListener(type: string, fn: Function) {
    if (typeof fn !== 'function') return;
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }
  removeEventListener(type: string, fn: Function) {
    this.listeners.get(type)?.delete(fn);
  }
  dispatchEvent(ev: Record<string, any>) {
    const handlers = this.listeners.get(ev.type);
    if (handlers) {
      for (const fn of [...handlers]) fn.call(this, ev);
    }
  }
}

class MockStorage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  setItem(key: string, value: string) {
    this.map.set(String(key), String(value));
  }
  removeItem(key: string) {
    this.map.delete(String(key));
  }
  clear() {
    this.map.clear();
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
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

// ---------------------------------------------------------------------------
// Harness & Fixtures
// ---------------------------------------------------------------------------

function createJsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function readAppHtml(): string {
  return fs.readFileSync(APP_HTML_PATH, 'utf8');
}

function buildSampleProducts() {
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  return [
    {
      id: 1,
      name: 'Gaufre de Liège',
      category: 'Pâtisserie',
      price: 5.0,
      cost: 1.5,
      stock: 14,
      threshold: 15,
      perishable: 1,
      expiry_date: tomorrow,
      sensitivity: 'Neutre',
    },
    {
      id: 2,
      name: 'Chocolat Chaud Grand Cru',
      category: 'Boissons Chaudes',
      price: 4.5,
      cost: 1.1,
      stock: 8,
      threshold: 12,
      perishable: 1,
      expiry_date: tomorrow,
      sensitivity: 'Froid',
    },
  ];
}

function buildSampleContext() {
  return {
    date: '2026-11-17',
    weather: {
      temp_c: 4,
      condition: 'Clear',
      summary: '4°C · Clair',
      description: 'Temps clair',
      impact_score: 1.15,
      hourly: [
        { hour: 10, temp_c: 3, condition: 'Clear' },
        { hour: 14, temp_c: 5, condition: 'Clear' },
      ],
    },
    traffic: {
      estimated_visitors: 320,
      peak_hour: '17h',
      note: 'Flux standard',
    },
    events: [{ title: 'Marché du soir', venue: 'Boston Common', time: '17:30', impact: 'medium' }],
    forecast: {
      projected_revenue: 920,
      baseline_delta_pct: 12,
      hourly: Array.from({ length: 11 }, (_, idx) => ({
        hour: `${10 + idx}h`,
        revenue: 70 + idx * 8,
        traffic: 25 + idx * 4,
        isPeak: 10 + idx === 17,
      })),
    },
  };
}

function setupMockGlobals(html?: string) {
  const doc = new MockDocument(html);
  const storage = new MockStorage();
  const copiedTexts: string[] = [];

  const locationObj = {
    pathname: '/app.html',
    search: '',
    hash: '',
    href: 'http://localhost:3000/app.html',
    assign(url: string) {
      this.href = url;
    },
    replace(url: string) {
      this.href = url;
    },
  };

  const win: Record<string, any> = {
    document: doc,
    localStorage: storage,
    location: locationObj,
    navigator: {
      clipboard: {
        async writeText(text: string) {
          copiedTexts.push(text);
        },
      },
    },
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }),
    scrollTo() {},
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame(cb: Function) {
      return setTimeout(cb, 0);
    },
    cancelAnimationFrame(id: any) {
      clearTimeout(id);
    },
  };

  globalThis.FormData = MockFormData as unknown as typeof FormData;
  (globalThis as any).document = doc;
  (globalThis as any).window = win;
  (globalThis as any).localStorage = storage;
  Object.defineProperty(globalThis, 'location', {
    value: locationObj,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'navigator', {
    value: win.navigator,
    configurable: true,
    writable: true,
  });

  return { doc, storage, win, locationObj, copiedTexts };
}

async function flushAsync(ms = 25): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

function setFieldValue(field: MockElement, value: string): void {
  field.value = value;
  field.dispatchEvent({ type: 'input', bubbles: true });
  field.dispatchEvent({ type: 'change', bubbles: true });
}

// ---------------------------------------------------------------------------
// 1. app.html & public/js/appShell.js
// ---------------------------------------------------------------------------

describe('app.html & appShell.js — auth guard, logout, per-user storage & language brief', () => {
  let activeShell: any = null;
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    globalThis.FormData = OriginalFormData;
    if (typeof activeShell?.destroy === 'function') {
      activeShell.destroy();
    }
    activeShell = null;
  });

  test('redirects to /auth.html?mode=login when api.getMe() rejects with 401 and skips protected data calls', async () => {
    const { locationObj } = setupMockGlobals(readAppHtml());
    const requests: string[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost:3000');
      requests.push(`${(init?.method || 'GET').toUpperCase()} ${parsed.pathname}`);
      if (parsed.pathname === '/api/auth/me') {
        return createJsonResponse({ error: 'Unauthorized' }, 401);
      }
      return createJsonResponse({});
    }) as typeof globalThis.fetch;

    const { initAppShell } = await import('../public/js/appShell.js');
    activeShell = await initAppShell();

    assert.equal(requests.includes('GET /api/auth/me'), true, 'initAppShell must call GET /api/auth/me');
    assert.equal(
      locationObj.href.includes('/auth.html?mode=login'),
      true,
      `Expected redirect to /auth.html?mode=login on 401, got "${locationObj.href}"`,
    );
    assert.equal(
      requests.some((r) => r.includes('/api/products') || r.includes('/api/context')),
      false,
      'Must not load products or context after 401 getMe failure',
    );
  });

  test('redirects to /auth.html?mode=login when api.getMe() returns { authenticated: false }', async () => {
    const { locationObj } = setupMockGlobals(readAppHtml());
    const requests: string[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost:3000');
      requests.push(`${(init?.method || 'GET').toUpperCase()} ${parsed.pathname}`);
      if (parsed.pathname === '/api/auth/me') {
        return createJsonResponse({ authenticated: false });
      }
      return createJsonResponse({});
    }) as typeof globalThis.fetch;

    const { initAppShell } = await import('../public/js/appShell.js');
    activeShell = await initAppShell();

    assert.equal(
      locationObj.href.includes('/auth.html?mode=login'),
      true,
      `Expected redirect to /auth.html?mode=login when unauthenticated, got "${locationObj.href}"`,
    );
    assert.equal(
      requests.some((r) => r.includes('/api/products')),
      false,
      'Must not fetch /api/products when unauthenticated',
    );
  });

  test('redirects to /auth.html when authenticated: true and onboardingCompleted: false', async () => {
    const { locationObj } = setupMockGlobals(readAppHtml());
    const requests: string[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost:3000');
      requests.push(`${(init?.method || 'GET').toUpperCase()} ${parsed.pathname}`);
      if (parsed.pathname === '/api/auth/me') {
        return createJsonResponse({
          authenticated: true,
          onboardingCompleted: false,
          user: { id: 10, email: 'new@shop.test', name: 'Sam' },
        });
      }
      return createJsonResponse({});
    }) as typeof globalThis.fetch;

    const { initAppShell } = await import('../public/js/appShell.js');
    activeShell = await initAppShell();

    assert.equal(requests.includes('GET /api/auth/me'), true, 'initAppShell must call GET /api/auth/me');
    assert.equal(
      locationObj.href.endsWith('/auth.html'),
      true,
      `Expected redirect to /auth.html for incomplete onboarding, got "${locationObj.href}"`,
    );
    assert.equal(
      locationObj.href.includes('mode=login'),
      false,
      'Incomplete onboarding redirect must target /auth.html, not ?mode=login',
    );
    assert.equal(
      requests.some((r) => r.includes('/api/products')),
      false,
      'Must not fetch /api/products before onboarding completes',
    );
  });

  test('loads shell and exposes user on getState() and ctx when authenticated and onboardingCompleted: true', async () => {
    const { doc, storage, locationObj } = setupMockGlobals(readAppHtml());
    setLocale('fr', { storage, document: doc });

    const user = { id: 42, name: 'Claire Moreau', email: 'claire@shop.test' };
    const merchant = {
      id: 42,
      name: 'Atelier Claire',
      owner_name: 'Claire Moreau',
      location: 'Boston Common',
      activity_type: 'Café',
      instagram_handle: '@atelierclaire',
      onboarding_completed: 1,
    };

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const parsed = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost:3000');
      if (parsed.pathname === '/api/auth/me') {
        return createJsonResponse({ authenticated: true, onboardingCompleted: true, user, merchant });
      }
      if (parsed.pathname === '/api/context') return createJsonResponse(buildSampleContext());
      if (parsed.pathname === '/api/products') return createJsonResponse([]);
      if (parsed.pathname === '/api/sales') return createJsonResponse({ daily: [], history: [] });
      if (parsed.pathname === '/api/chat/status') {
        return createJsonResponse({ hasServerApiKey: false, provider: 'gemini', mcpToolsCount: 6 });
      }
      return createJsonResponse({});
    }) as typeof globalThis.fetch;

    const { initAppShell } = await import('../public/js/appShell.js');
    activeShell = await initAppShell();

    assert.ok(activeShell, 'initAppShell must return shell API object');
    assert.equal(locationObj.href, 'http://localhost:3000/app.html', 'Must stay on /app.html when authenticated');
    assert.equal(typeof activeShell.getState, 'function', 'Shell must expose getState()');

    const state = activeShell.getState();
    assert.deepEqual(state.user, user, 'getState().user must expose authenticated user');
    assert.equal(doc.getElementById('topbarOwnerName')?.textContent.trim(), 'Claire Moreau');
  });

  test('clicking #logoutBtn awaits api.logout(), clears session state, and navigates to /index.html', async () => {
    const { doc, storage, locationObj } = setupMockGlobals(readAppHtml());
    setLocale('fr', { storage, document: doc });

    let logoutCalls = 0;
    const user = { id: 42, name: 'Claire', email: 'claire@shop.test' };
    const merchant = { id: 42, name: 'Atelier Claire', owner_name: 'Claire', location: 'Boston', onboarding_completed: 1 };

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost:3000');
      const method = (init?.method || 'GET').toUpperCase();
      if (parsed.pathname === '/api/auth/me') {
        return createJsonResponse({ authenticated: true, onboardingCompleted: true, user, merchant });
      }
      if (parsed.pathname === '/api/auth/logout' && method === 'POST') {
        logoutCalls += 1;
        await flushAsync(10);
        return createJsonResponse({ ok: true });
      }
      if (parsed.pathname === '/api/context') return createJsonResponse(buildSampleContext());
      if (parsed.pathname === '/api/products') return createJsonResponse([]);
      if (parsed.pathname === '/api/sales') return createJsonResponse({ daily: [], history: [] });
      if (parsed.pathname === '/api/chat/status') return createJsonResponse({ hasServerApiKey: false, mcpToolsCount: 6 });
      return createJsonResponse({});
    }) as typeof globalThis.fetch;

    const { initAppShell } = await import('../public/js/appShell.js');
    activeShell = await initAppShell();

    const logoutBtn = doc.getElementById('logoutBtn');
    assert.ok(logoutBtn, 'Expected #logoutBtn in app.html');
    logoutBtn.click();
    await flushAsync(40);

    assert.equal(logoutCalls, 1, 'Clicking #logoutBtn must call POST /api/auth/logout via api.logout()');
    assert.equal(activeShell.getState().user, null, 'Session user in state must be cleared on logout');
    assert.equal(
      locationObj.href.endsWith('/index.html'),
      true,
      `Expected navigation to /index.html after logout, got "${locationObj.href}"`,
    );
  });

  test('scopes settings prefs & AI usage keys strictly by user.id starting at 0, ignoring legacy unscoped keys', async () => {
    const { doc, storage } = setupMockGlobals(readAppHtml());
    setLocale('fr', { storage, document: doc });

    // Seed legacy unscoped keys & another user's keys
    storage.setItem('shopiq_owner_name', 'LegacyGhost');
    storage.setItem('shopiq_prototype_state', JSON.stringify({ merchant: { name: 'LegacyFakeShop' } }));
    storage.setItem('shopiq_settings_prefs', JSON.stringify({ firstName: 'UnscopedPref', dailyLimit: 100 }));
    storage.setItem('shopiq_ai_usage', JSON.stringify({ used: 9, chat: 4, sos: 3, brief: 2 }));
    storage.setItem('shopiq_settings_prefs:999', JSON.stringify({ firstName: 'OtherUserPref', dailyLimit: 100 }));
    storage.setItem('shopiq_ai_usage:999', JSON.stringify({ used: 7, chat: 3, sos: 2, brief: 2 }));

    const user = { id: 42, name: '', email: 'u42@shop.test' };
    const merchant = { id: 42, name: 'Nouveau Stand', owner_name: '', location: 'Boston', onboarding_completed: 1 };

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const parsed = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost:3000');
      if (parsed.pathname === '/api/auth/me') {
        return createJsonResponse({ authenticated: true, onboardingCompleted: true, user, merchant });
      }
      if (parsed.pathname === '/api/context') return createJsonResponse(buildSampleContext());
      if (parsed.pathname === '/api/products') return createJsonResponse([]);
      if (parsed.pathname === '/api/sales') return createJsonResponse({ daily: [], history: [] });
      if (parsed.pathname === '/api/chat/status') return createJsonResponse({ hasServerApiKey: false, mcpToolsCount: 6 });
      return createJsonResponse({});
    }) as typeof globalThis.fetch;

    const { initAppShell } = await import('../public/js/appShell.js');
    activeShell = await initAppShell();

    const ownerText = doc.getElementById('topbarOwnerName')?.textContent.trim() || '';
    assert.equal(ownerText.includes('LegacyGhost'), false, 'Must never read legacy shopiq_owner_name');
    assert.equal(ownerText.includes('UnscopedPref'), false, 'Must never read unscoped shopiq_settings_prefs');
    assert.equal(ownerText.includes('OtherUserPref'), false, 'Must never read another user prefs');
    assert.equal(ownerText, 'Nouveau Stand', 'Should fall back to authenticated merchant shop name');

    const settingsViewText = doc.getElementById('view-settings')?.textContent || '';
    assert.equal(settingsViewText.includes('9 / 100'), false, 'Must not inherit unscoped AI usage');

    const scopedUsageRaw = storage.getItem('shopiq_ai_usage:42');
    if (scopedUsageRaw) {
      const parsedUsage = JSON.parse(scopedUsageRaw);
      assert.equal(parsedUsage.used, 0);
      assert.equal(parsedUsage.chat, 0);
      assert.equal(parsedUsage.sos, 0);
      assert.equal(parsedUsage.brief, 0);
    }

    // Triggering theme toggle or settings update must write only to user-scoped key
    const darkBtn = doc.querySelector('#view-settings [data-theme-choice="dark"], [data-theme-toggle="dark"]');
    darkBtn?.click();
    assert.ok(storage.getItem('shopiq_settings_prefs:42'), 'Prefs must be persisted under shopiq_settings_prefs:42');
    assert.equal(
      JSON.parse(storage.getItem('shopiq_settings_prefs:999')!).firstName,
      'OtherUserPref',
      'Other user scoped prefs must remain untouched',
    );
  });

  test('passes active getLocale() to api.generateCopilot(date, lang) on init when products > 0, and skips when 0 products', async () => {
    // Failure/empty case first: 0 products must NOT call generateCopilot
    const env1 = setupMockGlobals(readAppHtml());
    setLocale('en', { storage: env1.storage, document: env1.doc });
    const copilotBodiesEmpty: any[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost:3000');
      if (parsed.pathname === '/api/auth/me') {
        return createJsonResponse({
          authenticated: true,
          onboardingCompleted: true,
          user: { id: 1, name: 'Camille' },
          merchant: { id: 1, name: 'Stand Test', owner_name: 'Camille', location: 'Boston', onboarding_completed: 1 },
        });
      }
      if (parsed.pathname === '/api/context') return createJsonResponse(buildSampleContext());
      if (parsed.pathname === '/api/products') return createJsonResponse([]);
      if (parsed.pathname === '/api/sales') return createJsonResponse({ daily: [], history: [] });
      if (parsed.pathname === '/api/copilot/generate') {
        copilotBodiesEmpty.push(init?.body ? JSON.parse(String(init.body)) : {});
        return createJsonResponse({ brief: { headline: 'Should not happen' } });
      }
      if (parsed.pathname === '/api/chat/status') return createJsonResponse({ hasServerApiKey: false, mcpToolsCount: 6 });
      return createJsonResponse({});
    }) as typeof globalThis.fetch;

    const { initAppShell } = await import('../public/js/appShell.js');
    activeShell = await initAppShell();
    await flushAsync();
    assert.equal(copilotBodiesEmpty.length, 0, 'Must not call generateCopilot when products.length === 0');
    activeShell?.destroy?.();

    // Non-empty products in EN locale
    const env2 = setupMockGlobals(readAppHtml());
    setLocale('en', { storage: env2.storage, document: env2.doc });
    const copilotBodies: any[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost:3000');
      if (parsed.pathname === '/api/auth/me') {
        return createJsonResponse({
          authenticated: true,
          onboardingCompleted: true,
          user: { id: 1, name: 'Camille' },
          merchant: { id: 1, name: 'Stand Test', owner_name: 'Camille', location: 'Boston', onboarding_completed: 1 },
        });
      }
      if (parsed.pathname === '/api/context') return createJsonResponse(buildSampleContext());
      if (parsed.pathname === '/api/products') return createJsonResponse(buildSampleProducts());
      if (parsed.pathname === '/api/sales') return createJsonResponse({ daily: [], history: [] });
      if (parsed.pathname === '/api/copilot/sos') return createJsonResponse({ sos: { caption: 'Hello!' } });
      if (parsed.pathname === '/api/copilot/generate') {
        copilotBodies.push(init?.body ? JSON.parse(String(init.body)) : {});
        return createJsonResponse({
          brief: {
            headline: 'EN Initial Brief',
            summary: 'EN Summary',
            actions: { stock: 'Push waffles', hours: 'Stay open', promo: 'Combo deal' },
          },
        });
      }
      if (parsed.pathname === '/api/chat/status') return createJsonResponse({ hasServerApiKey: false, mcpToolsCount: 6 });
      return createJsonResponse({});
    }) as typeof globalThis.fetch;

    activeShell = await initAppShell();
    await flushAsync();

    assert.ok(copilotBodies.length >= 1, 'Must call generateCopilot on init when products.length > 0');
    assert.equal(copilotBodies[0].lang, 'en', 'Must pass active getLocale() ("en") to generateCopilot');
    assert.equal(
      env2.doc.getElementById('view-dashboard')?.textContent.includes('EN Initial Brief'),
      true,
      'Dashboard must render the EN brief received on init',
    );
  });

  test('contract: onLocaleChange re-fetches api.generateCopilot(date, nextLocale) when products > 0 and updates dashboard brief immediately', async () => {
    const { doc, storage } = setupMockGlobals(readAppHtml());
    setLocale('fr', { storage, document: doc });

    const copilotBodies: Array<{ date?: string; lang?: string }> = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost:3000');
      if (parsed.pathname === '/api/auth/me') {
        return createJsonResponse({
          authenticated: true,
          onboardingCompleted: true,
          user: { id: 5, name: 'Camille' },
          merchant: { id: 5, name: 'Stand Test', owner_name: 'Camille', location: 'Boston', onboarding_completed: 1 },
        });
      }
      if (parsed.pathname === '/api/context') return createJsonResponse(buildSampleContext());
      if (parsed.pathname === '/api/products') return createJsonResponse(buildSampleProducts());
      if (parsed.pathname === '/api/sales') return createJsonResponse({ daily: [], history: [] });
      if (parsed.pathname === '/api/copilot/sos') return createJsonResponse({ sos: { caption: 'Post' } });
      if (parsed.pathname === '/api/copilot/generate') {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        copilotBodies.push(body);
        if (body.lang === 'en') {
          return createJsonResponse({
            brief: {
              headline: 'Translated Morning Brief EN',
              summary: 'Fresh English brief from AI.',
              actions: { stock: 'Sell waffles', hours: 'Until 8 PM', promo: 'Hot cocoa combo' },
            },
          });
        }
        return createJsonResponse({
          brief: {
            headline: 'Brief Matinal FR',
            summary: 'Synthèse française.',
            actions: { stock: 'Vendre gaufres', hours: 'Jusqu’à 20h', promo: 'Combo chocolat' },
          },
        });
      }
      if (parsed.pathname === '/api/chat/status') return createJsonResponse({ hasServerApiKey: false, mcpToolsCount: 6 });
      return createJsonResponse({});
    }) as typeof globalThis.fetch;

    const { initAppShell } = await import('../public/js/appShell.js');
    activeShell = await initAppShell();
    await flushAsync();

    assert.equal(doc.getElementById('view-dashboard')?.textContent.includes('Brief Matinal FR'), true);
    const countBefore = copilotBodies.length;

    // Trigger locale switch -> fires onLocaleChange('en')
    setLocale('en', { storage, document: doc });
    await flushAsync(40);

    assert.ok(
      copilotBodies.length > countBefore,
      'Switching locale via onLocaleChange must re-fetch api.generateCopilot when products > 0',
    );
    const lastBody = copilotBodies[copilotBodies.length - 1];
    assert.equal(lastBody.lang, 'en', 'Re-fetched generateCopilot must receive nextLocale "en"');
    assert.equal(
      doc.getElementById('view-dashboard')?.textContent.includes('Translated Morning Brief EN'),
      true,
      'Dashboard AI brief must immediately update to reflect the new language',
    );
  });
});

// ---------------------------------------------------------------------------
// 2. public/js/views/dashboardView.js
// ---------------------------------------------------------------------------

describe('dashboardView.js — zero fake data, "--°C" fallback & refresh brief locale', () => {
  let activeView: any = null;

  afterEach(() => {
    globalThis.FormData = OriginalFormData;
    activeView?.destroy?.();
    activeView = null;
  });

  test('renders empty chart states in BOTH hourly and weekly modes when 0 products and 0 sales, and uses "--°C" weather fallback', async () => {
    const { doc, storage } = setupMockGlobals();
    const container = doc.createElement('section');
    doc.body.appendChild(container);
    setLocale('fr', { storage, document: doc });

    const { mountDashboardView } = await import('../public/js/views/dashboardView.js');
    const state = {
      merchant: { name: 'Nouveau Commerce', owner_name: 'Alex', location: 'Boston' },
      products: [],
      sales: { daily: [], history: [] },
      context: { date: '2026-11-17', weather: {}, traffic: {}, events: [], forecast: {} },
      copilot: null,
      sos: null,
      date: '2026-11-17',
    };

    activeView = mountDashboardView(container, {
      state,
      getState: () => state,
      navigate() {},
      showToast() {},
      api: { async generateCopilot() { return {}; } },
    });

    const hourlyText = container.textContent;
    assert.equal(hourlyText.includes('--°C'), true, 'Missing weather temp_c must fall back to "--°C"');
    assert.equal(hourlyText.includes('-2°C'), false, 'Must NOT render hardcoded "-2°C" fallback');
    assert.equal(
      hourlyText.includes(t('dashboard.chartEmptyText', undefined, 'fr')),
      true,
      'Hourly mode must display dashboard.chartEmptyText when 0 products',
    );

    const fakeRevenues = ['$820', '$1480', '$1,480', '$1620', '$1,620', '$980', '$1120', '$1290', '$1540'];
    for (const fake of fakeRevenues) {
      assert.equal(hourlyText.includes(fake), false, `Hourly empty state must not contain fake revenue ${fake}`);
    }

    // Toggle to weekly mode
    const weeklyBtn =
      container.querySelector('[data-chart-mode="weekly"], [data-mode="weekly"], [data-period="weekly"], [data-i18n="dashboard.chartModeWeekly"]') ||
      container.querySelectorAll('button').find((b) => b.textContent.trim() === t('dashboard.chartModeWeekly', undefined, 'fr'));
    assert.ok(weeklyBtn, 'Expected weekly toggle button');
    weeklyBtn.click();

    const weeklyText = container.textContent;
    assert.equal(
      weeklyText.includes(t('dashboard.weeklyEmptyText', undefined, 'fr')),
      true,
      'Weekly mode must display dashboard.weeklyEmptyText when 0 products and 0 sales',
    );
    for (const fake of fakeRevenues) {
      assert.equal(weeklyText.includes(fake), false, `Weekly empty state must not contain fake revenue ${fake}`);
    }
  });

  test('clicking #refreshBriefBtn passes active getLocale() to api.generateCopilot(date, lang) and handles API errors', async () => {
    const { doc, storage } = setupMockGlobals();
    const container = doc.createElement('section');
    doc.body.appendChild(container);
    setLocale('en', { storage, document: doc });

    const generateCalls: Array<{ date: string; lang?: string }> = [];
    const toasts: Array<[string, string?, string?]> = [];
    let shouldFail = false;

    const { mountDashboardView } = await import('../public/js/views/dashboardView.js');
    const state = {
      merchant: { name: 'Boston Stand', owner_name: 'Alex', location: 'Boston' },
      products: buildSampleProducts(),
      sales: { daily: [], history: [] },
      context: buildSampleContext(),
      copilot: { headline: 'Initial', summary: 'Initial', actions: { stock: 'A', hours: 'B', promo: 'C' } },
      sos: null,
      date: '2026-11-17',
    };

    activeView = mountDashboardView(container, {
      state,
      getState: () => state,
      navigate() {},
      showToast(title: string, desc?: string, type?: string) {
        toasts.push([title, desc, type]);
      },
      api: {
        async generateCopilot(date: string, lang?: string) {
          generateCalls.push({ date, lang });
          if (shouldFail) throw new Error('Copilot offline');
          return {
            brief: {
              headline: `Refreshed (${lang})`,
              summary: 'Updated brief',
              actions: { stock: 'S', hours: 'H', promo: 'P' },
            },
          };
        },
      },
    });

    container.querySelector('#refreshBriefBtn')?.click();
    await flushAsync();

    assert.equal(generateCalls.length, 1);
    assert.deepEqual(generateCalls[0], { date: '2026-11-17', lang: 'en' });
    assert.equal(container.textContent.includes('Refreshed (en)'), true);

    setLocale('fr', { storage, document: doc });
    container.querySelector('#refreshBriefBtn')?.click();
    await flushAsync();

    assert.equal(generateCalls.length, 2);
    assert.deepEqual(generateCalls[1], { date: '2026-11-17', lang: 'fr' });

    // Failure mode: API rejects -> shows error toast without crashing
    shouldFail = true;
    container.querySelector('#refreshBriefBtn')?.click();
    await flushAsync();
    assert.equal(
      toasts.some(([, , type]) => type === 'error') || toasts.some(([title]) => title === t('dashboard.toastAiErrorTitle', undefined, 'fr')),
      true,
      'Failed generateCopilot must surface an error toast',
    );
  });
});

// ---------------------------------------------------------------------------
// 3. public/js/views/catalogView.js
// ---------------------------------------------------------------------------

describe('catalogView.js — empty Add Product modal defaults & perishable expiry toggle', () => {
  let activeView: any = null;

  afterEach(() => {
    globalThis.FormData = OriginalFormData;
    activeView?.destroy?.();
    activeView = null;
  });

  test('Add Product modal numeric inputs start empty, perishable unchecked, expiry empty & disabled until checked', async () => {
    const { doc, storage } = setupMockGlobals();
    const container = doc.createElement('section');
    doc.body.appendChild(container);
    setLocale('fr', { storage, document: doc });

    let createCalls = 0;
    const toasts: Array<[string, string?, string?]> = [];
    const { mountCatalogView } = await import('../public/js/views/catalogView.js');

    activeView = mountCatalogView(container, {
      api: {
        async getProducts() { return []; },
        async createProduct() { createCalls += 1; return {}; },
      },
      getState: () => ({ products: [], sales: [] }),
      refreshData: async () => {},
      showToast(title: string, desc?: string, type?: string) {
        toasts.push([title, desc, type]);
      },
    });
    await flushAsync();

    const stockInput = container.querySelector('#modalProdStock');
    const thresholdInput = container.querySelector('#modalProdThreshold');
    const priceInput = container.querySelector('#modalProdPrice');
    const costInput = container.querySelector('#modalProdCost');
    const perishableCheckbox = container.querySelector('#modalProdPerishable');
    const expiryInput = container.querySelector('#modalProdExpiry');

    assert.ok(stockInput && thresholdInput && priceInput && costInput, 'Modal numeric inputs must exist');
    assert.ok(perishableCheckbox && expiryInput, 'Modal perishable checkbox and expiry input must exist');

    assert.equal(stockInput.value, '', '#modalProdStock must start empty');
    assert.equal(thresholdInput.value, '', '#modalProdThreshold must start empty');
    assert.equal(priceInput.value, '', '#modalProdPrice must start empty');
    assert.equal(costInput.value, '', '#modalProdCost must start empty');
    assert.equal(perishableCheckbox.checked, false, '#modalProdPerishable must be unchecked by default');
    assert.equal(expiryInput.value, '', '#modalProdExpiry must start empty');
    assert.equal(expiryInput.disabled, true, '#modalProdExpiry must be disabled while perishable is unchecked');

    // Checking perishable enables expiry input
    perishableCheckbox.checked = true;
    perishableCheckbox.dispatchEvent({ type: 'change', bubbles: true });
    assert.equal(expiryInput.disabled, false, '#modalProdExpiry must become enabled when perishable is checked');

    // Unchecking perishable disables expiry input again
    perishableCheckbox.checked = false;
    perishableCheckbox.dispatchEvent({ type: 'change', bubbles: true });
    assert.equal(expiryInput.disabled, true, '#modalProdExpiry must be disabled again when perishable is unchecked');

    // Failure mode: submitting empty form does not call createProduct
    const form = container.querySelector('#addProductForm');
    assert.ok(form, '#addProductForm must exist');
    form.dispatchEvent({ type: 'submit', bubbles: true });
    await flushAsync();
    assert.equal(createCalls, 0, 'Submitting empty Add Product form must not call createProduct');
    assert.ok(toasts.length >= 1, 'Submitting empty Add Product form must notify user');
  });
});

// ---------------------------------------------------------------------------
// 4. public/js/views/salesView.js
// ---------------------------------------------------------------------------

describe('salesView.js — empty #saleDateInput & clean empty sales history', () => {
  let activeView: any = null;

  afterEach(() => {
    globalThis.FormData = OriginalFormData;
    activeView?.destroy?.();
    activeView = null;
  });

  test('#saleDateInput starts empty and 0 sales renders clean empty history state without pre-filled date', async () => {
    const { doc, storage } = setupMockGlobals();
    const container = doc.createElement('section');
    doc.body.appendChild(container);
    setLocale('fr', { storage, document: doc });

    let createDailyCalls = 0;
    const toasts: Array<[string, string?, string?]> = [];
    const { mountSalesView } = await import('../public/js/views/salesView.js');

    activeView = mountSalesView(container, {
      api: {
        async getSales() { return { daily: [], history: [] }; },
        async getProducts() { return []; },
        async createDailySale() { createDailyCalls += 1; return {}; },
      },
      getState: () => ({ products: [], sales: { daily: [], history: [] } }),
      refreshData: async () => {},
      showToast(title: string, desc?: string, type?: string) {
        toasts.push([title, desc, type]);
      },
    });
    await flushAsync();

    const dateInput = container.querySelector('#saleDateInput');
    assert.ok(dateInput, '#saleDateInput must exist');
    assert.equal(dateInput.value, '', '#saleDateInput must start empty with no pre-filled date');

    const text = container.textContent;
    assert.equal(text.includes(t('sales.historyEmpty', undefined, 'fr')), true, 'Must render empty sales history text');
    assert.equal(text.includes(t('sales.countZero', undefined, 'fr')), true, 'Must render 0 entries count');

    // Failure mode: submitting with empty date does not call createDailySale
    const dailyForm = dateInput.closest('form');
    assert.ok(dailyForm, 'Expected parent form for #saleDateInput');
    dailyForm.dispatchEvent({ type: 'submit', bubbles: true });
    await flushAsync();
    assert.equal(createDailyCalls, 0, 'Submitting daily sale without date must not call api.createDailySale');
    assert.ok(toasts.length >= 1, 'Submitting incomplete daily sale must display validation toast');
  });
});

// ---------------------------------------------------------------------------
// 5. public/js/views/socialView.js
// ---------------------------------------------------------------------------

describe('socialView.js — empty catalog state, no hardcoded fallback & locale contract', () => {
  let activeView: any = null;

  afterEach(() => {
    globalThis.FormData = OriginalFormData;
    activeView?.destroy?.();
    activeView = null;
  });

  test('displays social.emptyCatalogMessage when 0 products and never falls back to "Le Chalet Gourmand"', async () => {
    const { doc, storage } = setupMockGlobals();
    const container = doc.createElement('section');
    doc.body.appendChild(container);
    setLocale('fr', { storage, document: doc });

    let sosCalls = 0;
    const { mountSocialView } = await import('../public/js/views/socialView.js');
    const state = {
      merchant: { name: '', location: '', instagram_handle: '' },
      products: [],
      context: { date: '2026-11-17', weather: {}, events: [] },
      date: '2026-11-17',
    };

    activeView = mountSocialView(container, {
      state,
      getState: () => state,
      showToast() {},
      api: {
        async generateSocialPost() {
          sosCalls += 1;
          return { sos: { caption: 'Should not run' } };
        },
      },
    });
    await flushAsync();

    const text = container.textContent;
    assert.equal(text.includes('Le Chalet Gourmand'), false, 'Must NEVER render hardcoded "Le Chalet Gourmand" fallback');
    assert.equal(
      text.includes(t('social.emptyCatalogMessage', undefined, 'fr')),
      true,
      'Must display social.emptyCatalogMessage when products.length === 0',
    );
    assert.equal(sosCalls, 0, 'Must not call generateSocialPost when catalog is empty');
  });

  test('contract: passes getLocale() to api.generateSocialPost(tone, date, lang) and re-fetches on onLocaleChange', async () => {
    const { doc, storage } = setupMockGlobals();
    const container = doc.createElement('section');
    doc.body.appendChild(container);
    setLocale('fr', { storage, document: doc });

    const sosRequests: Array<{ tone: string; date: string; lang?: string }> = [];
    let failNext = false;

    const api = createApiClient('', async (url, options) => {
      if (String(url) === '/api/copilot/sos') {
        const body = JSON.parse(String(options?.body || '{}'));
        sosRequests.push(body);
        if (failNext) {
          return createJsonResponse({ error: 'SOS failed' }, 500);
        }
        return createJsonResponse({
          sos: {
            caption: body.lang === 'en' ? 'English warm post caption!' : 'Légende chaleureuse FR !',
            hashtags: ['#Boston'],
            optimal_time: '16:15',
            account: '@stand',
          },
        });
      }
      return createJsonResponse({});
    });

    const { mountSocialView } = await import('../public/js/views/socialView.js');
    const state = {
      merchant: { name: 'Mon Stand', location: 'Boston Common', instagram_handle: '@stand' },
      products: buildSampleProducts(),
      context: buildSampleContext(),
      date: '2026-11-17',
    };

    activeView = mountSocialView(container, {
      state,
      getState: () => state,
      showToast() {},
      api,
    });
    await flushAsync(40);

    assert.ok(sosRequests.length >= 1, 'Must call generateSocialPost on mount when products > 0');
    assert.equal(sosRequests[0].lang, 'fr', 'Initial generateSocialPost must pass active locale "fr"');
    assert.equal(sosRequests[0].date, '2026-11-17');
    assert.equal(container.textContent.includes('Légende chaleureuse FR !'), true);

    const beforeSwitch = sosRequests.length;
    setLocale('en', { storage, document: doc });
    await flushAsync(40);

    assert.ok(sosRequests.length > beforeSwitch, 'Must re-fetch generateSocialPost on onLocaleChange');
    assert.equal(sosRequests[sosRequests.length - 1].lang, 'en', 'Re-fetched generateSocialPost must pass "en"');
    assert.equal(container.textContent.includes('English warm post caption!'), true);

    // Failure mode: API failure on regenerate handles gracefully without hardcoded Chalet fallback
    failNext = true;
    const regenBtn = container.querySelector('[data-i18n="social.regenerateBtn"], #regenerateSocialBtn') ||
      container.querySelectorAll('button').find((b) => b.textContent.includes(t('social.regenerateBtn', undefined, 'en')));
    regenBtn?.click();
    await flushAsync(40);
    assert.equal(container.textContent.includes('Le Chalet Gourmand'), false);
  });
});

// ---------------------------------------------------------------------------
// 6. public/js/views/copilotView.js
// ---------------------------------------------------------------------------

describe('copilotView.js — passes lang: getLocale() to api.sendChatMessage', () => {
  let activeView: any = null;

  afterEach(() => {
    globalThis.FormData = OriginalFormData;
    activeView?.destroy?.();
    activeView = null;
  });

  test('contract: sendChatMessage receives { message, history, lang } matching active locale and handles error', async () => {
    const { doc, storage } = setupMockGlobals();
    const container = doc.createElement('section');
    doc.body.appendChild(container);
    setLocale('fr', { storage, document: doc });

    const chatRequests: Array<{ message: string; history: unknown[]; lang?: string }> = [];
    let shouldReject = false;

    const api = createApiClient('', async (url, options) => {
      if (String(url) === '/api/chat/status') {
        return createJsonResponse({ hasServerApiKey: true, provider: 'gemini', mcpToolsCount: 6 });
      }
      if (String(url) === '/api/chat') {
        const body = JSON.parse(String(options?.body || '{}'));
        chatRequests.push(body);
        if (shouldReject) {
          return createJsonResponse({ error: 'API key missing' }, 400);
        }
        return createJsonResponse({
          reply: body.lang === 'en' ? 'English copilot reply' : 'Réponse copilote FR',
        });
      }
      return createJsonResponse({});
    });

    const { mountCopilotView } = await import('../public/js/views/copilotView.js');
    const state = {
      merchant: { name: 'Atelier Boston', location: 'Boston Common' },
      products: buildSampleProducts(),
    };

    activeView = mountCopilotView(container, {
      state,
      getState: () => state,
      showToast() {},
      api,
    });
    await flushAsync();

    const chatForm =
      container.querySelector('#copilotChatForm, #chatForm') ||
      container.querySelectorAll('form').find((f) => f.querySelector('input[type="text"], textarea'));
    assert.ok(chatForm, 'Expected copilot chat form');
    const chatInput = chatForm.querySelector('input[type="text"], textarea, input:not([type="password"])');
    assert.ok(chatInput, 'Expected copilot message input');

    setFieldValue(chatInput, 'Quels stocks expirent demain ?');
    chatForm.dispatchEvent({ type: 'submit', bubbles: true });
    await flushAsync(40);

    assert.equal(chatRequests.length, 1);
    assert.equal(chatRequests[0].message, 'Quels stocks expirent demain ?');
    assert.equal(Array.isArray(chatRequests[0].history), true);
    assert.equal(chatRequests[0].lang, 'fr', 'sendChatMessage must include lang: "fr"');

    // Switch locale to EN and send another message
    setLocale('en', { storage, document: doc });
    await flushAsync();

    const chatFormEn =
      container.querySelector('#copilotChatForm, #chatForm') ||
      container.querySelectorAll('form').find((f) => f.querySelector('input[type="text"], textarea'));
    const chatInputEn = chatFormEn?.querySelector('input[type="text"], textarea, input:not([type="password"])');
    assert.ok(chatFormEn && chatInputEn);

    setFieldValue(chatInputEn, 'What expires tomorrow?');
    chatFormEn.dispatchEvent({ type: 'submit', bubbles: true });
    await flushAsync(40);

    assert.equal(chatRequests.length, 2);
    assert.equal(chatRequests[1].lang, 'en', 'sendChatMessage must include lang: "en" after locale switch');

    // Failure mode: API rejects -> renders error message cleanly
    shouldReject = true;
    setFieldValue(chatInputEn, 'Trigger error');
    chatFormEn.dispatchEvent({ type: 'submit', bubbles: true });
    await flushAsync(40);
    assert.equal(chatRequests.length, 3);
    assert.equal(
      container.textContent.includes('API key missing') ||
        container.textContent.includes(t('copilot.errorRequest', undefined, 'en')),
      true,
      'Failed sendChatMessage must render error feedback',
    );
  });
});

// ---------------------------------------------------------------------------
// 7. public/js/views/settingsView.js
// ---------------------------------------------------------------------------

describe('settingsView.js — zero AI usage default, user-scoped storage & auth hydration', () => {
  let activeView: any = null;

  afterEach(() => {
    globalThis.FormData = OriginalFormData;
    activeView?.destroy?.();
    activeView = null;
  });

  test('defaults AI quota usage to 0/0/0/0 (never 4/2/1/1) and never reads legacy unscoped keys when merchant/user unset', async () => {
    const { doc, storage } = setupMockGlobals();
    const container = doc.createElement('section');
    doc.body.appendChild(container);
    setLocale('fr', { storage, document: doc });

    // Seed legacy unscoped keys & fake usage
    storage.setItem('shopiq_owner_name', 'LegacyOwner');
    storage.setItem('shopiq_settings_prefs', JSON.stringify({ firstName: 'UnscopedName', dailyLimit: 100 }));
    storage.setItem('shopiq_ai_usage', JSON.stringify({ used: 4, chat: 2, sos: 1, brief: 1 }));

    const { mountSettingsView } = await import('../public/js/views/settingsView.js');
    const state = {
      user: { id: 77, name: '', email: 'u77@test.com' },
      merchant: { name: '', owner_name: '', location: '', activity_type: '', instagram_handle: '' },
    };

    activeView = mountSettingsView(container, {
      user: state.user,
      merchant: state.merchant,
      getState: () => state,
      showToast() {},
      api: { async updateMerchant() { return {}; } },
    });
    await flushAsync();

    // All identity inputs must be empty string '' when unset
    const identityForm = container.querySelector('form')!;
    assert.ok(identityForm, 'Expected merchant identity form in settingsView');
    const textInputs = identityForm.querySelectorAll('input');
    assert.ok(textInputs.length >= 3, 'Expected merchant identity input fields');
    for (const input of textInputs) {
      assert.equal(
        input.value,
        '',
        `Settings input "${input.id || input.name}" must be empty when merchant/user fields are unset, got "${input.value}"`,
      );
    }

    const fullText = container.textContent;
    assert.equal(fullText.includes('LegacyOwner'), false, 'Must not read legacy shopiq_owner_name');
    assert.equal(fullText.includes('UnscopedName'), false, 'Must not read unscoped shopiq_settings_prefs');
    assert.equal(fullText.includes('4 /'), false, 'Must not render fake "4 /" quota usage');

    // Quota display must reflect 0 used (and scoped storage if written starts at 0/0/0/0)
    const scopedUsage = storage.getItem('shopiq_ai_usage:77');
    if (scopedUsage) {
      assert.deepEqual(JSON.parse(scopedUsage), {
        ...JSON.parse(scopedUsage),
        used: 0,
        chat: 0,
        sos: 0,
        brief: 0,
      });
    }
    assert.equal(fullText.includes('0 /'), true, 'Quota display must start at 0 used');
  });

  test('contract: hydrates strictly from ctx.merchant/ctx.user, scopes writes to userId, and calls api.updateMerchant', async () => {
    const { doc, storage } = setupMockGlobals();
    const container = doc.createElement('section');
    doc.body.appendChild(container);
    setLocale('fr', { storage, document: doc });

    const putPayloads: any[] = [];
    let failSave = false;
    const toasts: Array<[string, string?, string?]> = [];

    const api = createApiClient('', async (url, options) => {
      if (String(url) === '/api/merchant' && (options?.method || 'GET').toUpperCase() === 'PUT') {
        const body = JSON.parse(String(options?.body || '{}'));
        putPayloads.push(body);
        if (failSave) return createJsonResponse({ error: 'Save failed' }, 500);
        return createJsonResponse({ merchant: { id: 88, ...body } });
      }
      return createJsonResponse({});
    });

    const { mountSettingsView } = await import('../public/js/views/settingsView.js');
    const user = { id: 88, name: 'Nadia', email: 'nadia@cafenord.test' };
    const merchant = {
      id: 88,
      name: 'Café Nord',
      owner_name: 'Nadia',
      location: 'Back Bay',
      activity_type: 'Café & Pâtisserie',
      instagram_handle: '@cafenord',
    };

    activeView = mountSettingsView(container, {
      user,
      merchant,
      getState: () => ({ user, merchant }),
      refreshData: async () => {},
      showToast(title: string, desc?: string, type?: string) {
        toasts.push([title, desc, type]);
      },
      api,
    });
    await flushAsync();

    const identityForm = container.querySelector('form')!;
    const inputValues = identityForm.querySelectorAll('input').map((el) => el.value);
    assert.equal(inputValues.includes('Nadia'), true, 'Must hydrate owner firstName from merchant/user');
    assert.equal(inputValues.includes('Café Nord'), true, 'Must hydrate shop name from ctx.merchant');
    assert.equal(inputValues.includes('Back Bay'), true, 'Must hydrate location from ctx.merchant');
    assert.equal(inputValues.includes('@cafenord'), true, 'Must hydrate instagram from ctx.merchant');

    // Changing daily quota preset writes to shopiq_settings_prefs:88 (not unscoped)
    const preset100Btn = container
      .querySelectorAll('button')
      .find((b) => b.textContent.includes('100'));
    preset100Btn?.click();
    const scopedPrefs = storage.getItem('shopiq_settings_prefs:88');
    assert.ok(scopedPrefs, 'Settings prefs must be stored under shopiq_settings_prefs:88');
    assert.equal(storage.getItem('shopiq_settings_prefs'), null, 'Must never write unscoped shopiq_settings_prefs');

    // Submit merchant form -> calls api.updateMerchant (PUT /api/merchant)
    identityForm.dispatchEvent({ type: 'submit', bubbles: true });
    await flushAsync(40);
    assert.equal(putPayloads.length, 1, 'Submitting settings form must call PUT /api/merchant via api.updateMerchant');
    assert.equal(putPayloads[0].name, 'Café Nord');

    // Failure mode: PUT /api/merchant rejects -> surfaces error without throwing
    failSave = true;
    identityForm.dispatchEvent({ type: 'submit', bubbles: true });
    await flushAsync(40);
    assert.equal(putPayloads.length, 2);
    assert.equal(
      toasts.some(([, , type]) => type === 'error') ||
        container.textContent.includes(t('settings.merchantSaveError', undefined, 'fr')),
      true,
      'Failed updateMerchant must display error feedback',
    );
  });
});
