import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKTREE_ROOT = path.resolve(__dirname, '..');
const APP_HTML_PATH = path.join(WORKTREE_ROOT, 'app.html');

// ---------------------------------------------------------------------------
// Self-contained MockDOM with comma-separated selectors & CSS4 [... i] support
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
      if (ch === quote && input[i - 1] !== '\\') {
        quote = null;
      }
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

  // Handle :not(...) pseudo-classes
  const notRegex = /:not\(([^()]+)\)/g;
  const notSelectors: string[] = [];
  rest = rest.replace(notRegex, (_, inner) => {
    notSelectors.push(inner);
    return '';
  });

  // Extract attribute selectors [...]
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

  // Extract tag, #id, .class tokens from stripped
  const tagMatch = stripped.match(/^(\*|[a-zA-Z][a-zA-Z0-9-]*)/);
  if (tagMatch) {
    const tag = tagMatch[1].toUpperCase();
    if (tag !== '*' && el.tagName !== tag) return false;
    stripped = stripped.slice(tagMatch[0].length);
  }

  const tokenRegex = /([#.])([a-zA-Z0-9_-]+)/g;
  let tokenMatch: RegExpExecArray | null;
  let matchedLen = 0;
  while ((tokenMatch = tokenRegex.exec(stripped)) !== null) {
    matchedLen += tokenMatch[0].length;
    const prefix = tokenMatch[1];
    const name = tokenMatch[2];
    if (prefix === '#' && el.id !== name) return false;
    if (prefix === '.' && !el.classList.contains(name)) return false;
  }

  // Strip simple pseudo-classes like :first-child / :last-child if present
  const leftover = stripped.replace(tokenRegex, '');
  if (leftover && leftover !== ':first-child' && leftover !== ':last-child') {
    return false;
  }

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
  }
  get value(): string {
    if (this.tagName === 'SELECT') {
      if (this._value !== undefined) return this._value;
      const selected = this.querySelector('option[selected]') || this.querySelector('option');
      return selected ? selected.value : '';
    }
    if (this.tagName === 'OPTION') {
      return this.getAttribute('value') ?? this.textContent;
    }
    if (this._value !== undefined) return this._value;
    return this.getAttribute('value') ?? '';
  }
  set value(v: string) {
    this._value = String(v ?? '');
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
  }
  removeAttribute(name: string) {
    const key = name.toLowerCase();
    this.attrs.delete(key);
    if (key === 'hidden') this._hidden = false;
    if (key === 'disabled') this._disabled = false;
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
      // Bubble to document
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

    // Comment
    if (html.startsWith('<!--', lt)) {
      const endComment = html.indexOf('-->', lt + 4);
      idx = endComment === -1 ? html.length : endComment + 3;
      continue;
    }

    // Doctype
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

    // Closing tag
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

// ---------------------------------------------------------------------------
// Test Environment Harness
// ---------------------------------------------------------------------------

function createJsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function buildSampleProducts() {
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const inTwoDays = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  const inSixDays = new Date(Date.now() + 6 * 86_400_000).toISOString().slice(0, 10);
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
      expiry_date: inTwoDays,
      sensitivity: 'Froid',
    },
    {
      id: 3,
      name: 'Cidre Chaud aux Épices',
      category: 'Boissons Chaudes',
      price: 5.2,
      cost: 1.4,
      stock: 40,
      threshold: 10,
      perishable: 1,
      expiry_date: inSixDays,
      sensitivity: 'Froid',
    },
  ];
}

function buildSampleContext() {
  return {
    date: '2026-11-17',
    weather: {
      temp_c: -2,
      condition: 'Clear',
      summary: '-2°C · Froid sec',
      description: 'Temps froid et sec',
      impact_score: 1.24,
      hourly: [
        { hour: 10, temp_c: -3, condition: 'Clear' },
        { hour: 14, temp_c: -1, condition: 'Clear' },
        { hour: 18, temp_c: -2, condition: 'Clear' },
      ],
    },
    traffic: {
      estimated_visitors: 480,
      peak_hour: '18h',
      note: 'Match Celtics 19h30',
    },
    events: [
      { title: 'Celtics vs Heat', venue: 'TD Garden', time: '19:30', impact: 'high' },
    ],
    forecast: {
      projected_revenue: 1480,
      baseline_delta_pct: 24,
      hourly: Array.from({ length: 11 }, (_, idx) => ({
        hour: `${10 + idx}h`,
        revenue: 90 + idx * 14,
        traffic: 30 + idx * 5,
        isPeak: 10 + idx === 18,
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
    requestAnimationFrame(cb: Function) {
      return setTimeout(cb, 0);
    },
    cancelAnimationFrame(id: any) {
      clearTimeout(id);
    },
  };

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

function readAppHtml(): string {
  return fs.readFileSync(APP_HTML_PATH, 'utf8');
}

// ---------------------------------------------------------------------------
// 1. app.html Tests
// ---------------------------------------------------------------------------

describe('app.html — i18n markup, language switch & logout button', () => {
  test('includes FR and EN .lang-switch buttons in the topbar', () => {
    const doc = new MockDocument(readAppHtml());
    const topbar = doc.querySelector('.topbar, header');
    assert.ok(topbar, 'Expected .topbar or header element in app.html');

    const langSwitch = topbar.querySelector('.lang-switch');
    assert.ok(langSwitch, 'Expected .lang-switch inside topbar');

    const frBtn = langSwitch.querySelector('.lang-switch-btn[data-lang="fr" i]');
    const enBtn = langSwitch.querySelector('.lang-switch-btn[data-lang="en" i]');
    assert.ok(frBtn, 'Expected .lang-switch-btn[data-lang="fr"] inside .lang-switch');
    assert.ok(enBtn, 'Expected .lang-switch-btn[data-lang="en"] inside .lang-switch');
  });

  test('includes data-i18n* attributes on sidebar nav links, topbar search, and theme buttons', () => {
    const doc = new MockDocument(readAppHtml());

    const views = ['dashboard', 'products', 'sales', 'social', 'copilot', 'settings'];
    for (const viewName of views) {
      const navEl = doc.querySelector(`[data-view="${viewName}"]`);
      assert.ok(navEl, `Expected sidebar nav element for view "${viewName}"`);
      const hasI18n =
        navEl.hasAttribute('data-i18n') || navEl.querySelector('[data-i18n]') !== null;
      assert.equal(
        hasI18n,
        true,
        `Sidebar nav link "${viewName}" must carry a data-i18n attribute`,
      );
    }

    const searchInput = doc.querySelector('[data-i18n-placeholder="shell.searchPlaceholder"]');
    assert.ok(
      searchInput,
      'Expected topbar search input with data-i18n-placeholder="shell.searchPlaceholder"',
    );

    const lightBtn = doc.querySelector('[data-i18n="shell.themeLight"]');
    const darkBtn = doc.querySelector('[data-i18n="shell.themeDark"]');
    assert.ok(lightBtn, 'Expected theme light button with data-i18n="shell.themeLight"');
    assert.ok(darkBtn, 'Expected theme dark button with data-i18n="shell.themeDark"');
  });

  test('includes data-i18n* attributes on popovers and toast defaults', () => {
    const doc = new MockDocument(readAppHtml());

    for (const popoverId of ['contextPopover', 'notifPopover', 'accountPopover']) {
      const popover = doc.getElementById(popoverId);
      assert.ok(popover, `Expected #${popoverId} in app.html`);
      const i18nChildren = popover.querySelectorAll('[data-i18n], [data-i18n-aria], [data-i18n-title]');
      assert.ok(
        i18nChildren.length > 0,
        `#${popoverId} must contain data-i18n* attributes`,
      );
    }

    const toastTitle = doc.querySelector('[data-i18n="shell.toastDefaultTitle"]');
    assert.ok(
      toastTitle,
      'Expected toast default title element with data-i18n="shell.toastDefaultTitle"',
    );
  });

  test('includes #logoutBtn inside #accountPopover with data-i18n attribute', () => {
    const doc = new MockDocument(readAppHtml());
    const accountPopover = doc.getElementById('accountPopover');
    assert.ok(accountPopover, 'Expected #accountPopover in app.html');

    const logoutBtn = accountPopover.querySelector('#logoutBtn');
    assert.ok(logoutBtn, 'Expected #logoutBtn inside #accountPopover');
    const i18nKey = logoutBtn.getAttribute('data-i18n');
    assert.ok(i18nKey && i18nKey.trim().length > 0, '#logoutBtn must have a data-i18n attribute');
  });

  test('translates shell chrome cleanly to EN and back to FR via i18n applyTranslations', async () => {
    const { doc, storage } = setupMockGlobals(readAppHtml());
    const { applyTranslations } = await import('../public/js/i18n.js');

    applyTranslations(doc, 'en');
    assert.equal(doc.documentElement.lang, 'en');
    assert.equal(doc.querySelector('[data-i18n="shell.themeLight"]')?.textContent.trim(), 'Light');
    assert.equal(doc.querySelector('[data-i18n="shell.themeDark"]')?.textContent.trim(), 'Dark');
    assert.equal(
      doc.querySelector('[data-i18n-placeholder="shell.searchPlaceholder"]')?.getAttribute('placeholder'),
      'Search for a product...',
    );
    assert.equal(
      doc.querySelector('.lang-switch-btn[data-lang="en"]')?.classList.contains('is-active'),
      true,
    );

    applyTranslations(doc, 'fr');
    assert.equal(doc.documentElement.lang, 'fr');
    assert.equal(doc.querySelector('[data-i18n="shell.themeLight"]')?.textContent.trim(), 'Clair');
    assert.equal(doc.querySelector('[data-i18n="shell.themeDark"]')?.textContent.trim(), 'Sombre');
    assert.equal(
      doc.querySelector('[data-i18n-placeholder="shell.searchPlaceholder"]')?.getAttribute('placeholder'),
      'Rechercher un produit...',
    );
    storage.clear();
  });
});

// ---------------------------------------------------------------------------
// 2. public/js/appShell.js Tests & Contract Tests
// ---------------------------------------------------------------------------

describe('public/js/appShell.js — owner identity, logout, refreshData & i18n contract', () => {
  let activeShell: any = null;
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    if (typeof activeShell?.destroy === 'function') {
      activeShell.destroy();
    }
    activeShell = null;
  });

  function installFetchMock(overrides: {
    merchant?: Record<string, any>;
    products?: any[];
    sales?: any;
    context?: any;
    sos?: any;
    copilot?: any;
    onRequest?: (method: string, pathname: string) => void;
  } = {}) {
    const merchant = overrides.merchant ?? {
      id: 'default',
      name: 'Le Chalet Gourmand',
      owner_name: 'Camille Laurent',
      location: 'Boston Common',
      activity_type: 'Marché & Chalet',
      instagram_handle: '@chaletgourmand',
      onboarding_completed: 1,
    };
    const products = overrides.products ?? buildSampleProducts();
    const sales = overrides.sales ?? { daily: [], history: [] };
    const context = overrides.context ?? buildSampleContext();
    const sos = overrides.sos ?? {
      sos: {
        caption: 'Venez goûter nos gaufres chaudes !',
        hashtags: ['#Boston', '#ChaletGourmand'],
        optimal_time: '16:15',
        account: merchant.instagram_handle || '@chaletgourmand',
      },
      merchant,
    };
    const copilot = overrides.copilot ?? {
      brief: {
        headline: 'Belle soirée en perspective',
        summary: 'Pic attendu à 18h avant le match.',
        actions: {
          stock: 'Pousser Gaufre de Liège',
          hours: 'Rester ouvert jusqu’à 20h30',
          promo: 'Combo Gaufre + Chocolat',
        },
      },
    };

    const counts = new Map<string, number>();

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      const parsed = new URL(urlStr, 'http://localhost:3000');
      const method = (init?.method || 'GET').toUpperCase();
      const key = `${method} ${parsed.pathname}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      overrides.onRequest?.(method, parsed.pathname);

      if (parsed.pathname === '/api/onboarding/status') {
        return createJsonResponse({ completed: true, merchant });
      }
      if (parsed.pathname === '/api/context') {
        return createJsonResponse(context);
      }
      if (parsed.pathname === '/api/products' && method === 'GET') {
        return createJsonResponse(products);
      }
      if (parsed.pathname.startsWith('/api/products/') && method === 'PATCH') {
        const id = parsed.pathname.split('/').pop();
        const found = products.find((p) => String(p.id) === String(id)) || products[0];
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        const updated = { ...found, stock: Number(found?.stock ?? 0) + Number(body.delta ?? 0) };
        return createJsonResponse(updated);
      }
      if (parsed.pathname === '/api/sales') {
        return createJsonResponse(sales);
      }
      if (parsed.pathname === '/api/copilot/sos') {
        return createJsonResponse(sos);
      }
      if (parsed.pathname === '/api/copilot/generate') {
        return createJsonResponse(copilot);
      }
      if (parsed.pathname === '/api/chat/status') {
        return createJsonResponse({
          hasServerApiKey: true,
          provider: 'gemini',
          mcpToolsCount: 6,
        });
      }
      return createJsonResponse({}, 200);
    }) as typeof globalThis.fetch;

    return counts;
  }

  test('contract: prioritizes merchant.owner_name from getOnboardingStatus for #topbarOwnerName and #topbarAvatar', async () => {
    const { doc, storage } = setupMockGlobals(readAppHtml());
    storage.setItem('shopiq_owner_name', 'OldLocalName');
    storage.setItem('shopiq_settings_prefs', JSON.stringify({ firstName: 'OldPrefName' }));

    installFetchMock({
      merchant: {
        id: 'default',
        name: 'Le Chalet Gourmand',
        owner_name: 'Camille Laurent',
        location: 'Boston Common',
        activity_type: 'Marché & Chalet',
        onboarding_completed: 1,
      },
    });

    const { setLocale } = await import('../public/js/i18n.js');
    setLocale('fr', { storage, document: doc });

    const { initAppShell } = await import('../public/js/appShell.js');
    activeShell = await initAppShell();

    const ownerEl = doc.getElementById('topbarOwnerName');
    const avatarEl = doc.getElementById('topbarAvatar');
    assert.ok(ownerEl, 'Expected #topbarOwnerName element');
    assert.ok(avatarEl, 'Expected #topbarAvatar element');

    assert.equal(
      ownerEl.textContent.trim(),
      'Camille Laurent',
      '#topbarOwnerName must prioritize merchant.owner_name over localStorage firstName',
    );
    assert.equal(
      avatarEl.textContent.trim().toUpperCase(),
      'C',
      '#topbarAvatar must display initial of merchant.owner_name',
    );
  });

  test('falls back to localStorage firstName when merchant.owner_name is empty, then to shop name', async () => {
    const { doc, storage } = setupMockGlobals(readAppHtml());
    storage.setItem('shopiq_settings_prefs', JSON.stringify({ firstName: 'Marc' }));

    installFetchMock({
      merchant: {
        id: 'default',
        name: 'Boulangerie Soleil',
        owner_name: '',
        location: 'Boston',
        onboarding_completed: 1,
      },
    });

    const { setLocale } = await import('../public/js/i18n.js');
    setLocale('fr', { storage, document: doc });
    const { initAppShell } = await import('../public/js/appShell.js');

    activeShell = await initAppShell();
    assert.equal(doc.getElementById('topbarOwnerName')?.textContent.trim(), 'Marc');
    assert.equal(doc.getElementById('topbarAvatar')?.textContent.trim().toUpperCase(), 'M');

    activeShell?.destroy?.();

    // Now clear localStorage firstName and verify fallback to shop name
    const secondEnv = setupMockGlobals(readAppHtml());
    installFetchMock({
      merchant: {
        id: 'default',
        name: 'Boulangerie Soleil',
        owner_name: '',
        location: 'Boston',
        onboarding_completed: 1,
      },
    });
    setLocale('fr', { storage: secondEnv.storage, document: secondEnv.doc });

    activeShell = await initAppShell();
    assert.equal(
      secondEnv.doc.getElementById('topbarOwnerName')?.textContent.trim(),
      'Boulangerie Soleil',
    );
    assert.equal(
      secondEnv.doc.getElementById('topbarAvatar')?.textContent.trim().toUpperCase(),
      'B',
    );
  });

  test('clears shopiq_logged_out from localStorage when initAppShell loads an authenticated session', async () => {
    const { doc, storage } = setupMockGlobals(readAppHtml());
    storage.setItem('shopiq_logged_out', '1');

    installFetchMock();
    const { initAppShell } = await import('../public/js/appShell.js');
    activeShell = await initAppShell();

    assert.equal(
      storage.getItem('shopiq_logged_out'),
      null,
      'initAppShell must remove shopiq_logged_out on authenticated session (completed: true)',
    );
  });

  test('clicking #logoutBtn sets shopiq_logged_out to "1" and navigates to /index.html', async () => {
    const { doc, storage, locationObj } = setupMockGlobals(readAppHtml());
    installFetchMock();

    const { initAppShell } = await import('../public/js/appShell.js');
    activeShell = await initAppShell();

    const logoutBtn = doc.getElementById('logoutBtn');
    assert.ok(logoutBtn, 'Expected #logoutBtn in DOM');
    logoutBtn.click();

    assert.equal(
      storage.getItem('shopiq_logged_out'),
      '1',
      '#logoutBtn click must set localStorage.shopiq_logged_out to "1"',
    );
    assert.equal(
      locationObj.href.endsWith('/index.html'),
      true,
      `Expected navigation to /index.html, got "${locationObj.href}"`,
    );
  });

  test('refreshData() updates dashboard, catalog, sales, and social views without throwing or looping', async () => {
    const { doc, storage } = setupMockGlobals(readAppHtml());
    let dynamicProducts = buildSampleProducts();
    let dynamicSales = {
      daily: [{ date: '2026-11-16', total_revenue: 420, transaction_count: 35, star_product: 'Gaufre de Liège' }],
      history: [],
    };
    let dynamicContext = buildSampleContext();

    const fetchCounts = new Map<string, number>();
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      const parsed = new URL(urlStr, 'http://localhost:3000');
      const method = (init?.method || 'GET').toUpperCase();
      fetchCounts.set(parsed.pathname, (fetchCounts.get(parsed.pathname) ?? 0) + 1);

      if (parsed.pathname === '/api/onboarding/status') {
        return createJsonResponse({
          completed: true,
          merchant: { id: 'default', name: 'Le Chalet Gourmand', owner_name: 'Camille', location: 'Boston' },
        });
      }
      if (parsed.pathname === '/api/context') return createJsonResponse(dynamicContext);
      if (parsed.pathname === '/api/products' && method === 'GET') return createJsonResponse(dynamicProducts);
      if (parsed.pathname === '/api/sales') return createJsonResponse(dynamicSales);
      if (parsed.pathname === '/api/copilot/sos') {
        return createJsonResponse({
          sos: {
            caption: `Offre du jour: ${dynamicProducts[0]?.name}`,
            weather_summary: dynamicContext.weather.summary,
            optimal_time: '16:15',
          },
        });
      }
      if (parsed.pathname === '/api/chat/status') {
        return createJsonResponse({ hasServerApiKey: true, provider: 'gemini', mcpToolsCount: 6 });
      }
      return createJsonResponse({});
    }) as typeof globalThis.fetch;

    const { setLocale } = await import('../public/js/i18n.js');
    setLocale('fr', { storage, document: doc });

    const { initAppShell } = await import('../public/js/appShell.js');
    activeShell = await initAppShell();
    assert.equal(typeof activeShell?.refreshData, 'function', 'initAppShell must expose refreshData()');

    // Mutate backend data
    dynamicProducts = [
      ...dynamicProducts,
      {
        id: 99,
        name: 'Brioche Dorée',
        category: 'Pâtisserie',
        price: 6.0,
        cost: 2.0,
        stock: 20,
        threshold: 5,
        perishable: 1,
        expiry_date: '2026-11-20',
      },
    ];
    dynamicSales = {
      daily: [{ date: '2026-11-17', total_revenue: 999, transaction_count: 80, star_product: 'Brioche Dorée' }],
      history: [],
    };
    dynamicContext = {
      ...dynamicContext,
      weather: { ...dynamicContext.weather, summary: '12°C · Grand soleil' },
    };

    fetchCounts.clear();
    await activeShell.refreshData();
    // Allow microtasks from view refreshes to settle
    await new Promise((r) => setTimeout(r, 20));

    // Must not loop infinitely with catalogView.refresh()
    assert.ok(
      (fetchCounts.get('/api/products') ?? 0) <= 3,
      `Expected bounded /api/products fetches during refreshData(), got ${fetchCounts.get('/api/products')}`,
    );

    const catalogText = doc.getElementById('view-products')?.textContent || '';
    const salesText = doc.getElementById('view-sales')?.textContent || '';
    const socialText = doc.getElementById('view-social')?.textContent || '';
    const dashboardText = doc.getElementById('view-dashboard')?.textContent || '';

    assert.equal(
      catalogText.includes('Brioche Dorée'),
      true,
      'refreshData() must refresh catalog view (#view-products) with updated products',
    );
    assert.equal(
      salesText.includes('999.00'),
      true,
      'refreshData() must refresh sales view (#view-sales) with updated sales',
    );
    assert.equal(
      socialText.includes('12°C · Grand soleil'),
      true,
      'refreshData() must refresh social view (#view-social) with updated context',
    );
    assert.equal(
      dashboardText.includes('Brioche Dorée') || dashboardText.includes('4 produit'),
      true,
      'refreshData() must refresh dashboard view (#view-dashboard) with updated products',
    );
  });

  test('contract: topbar .lang-switch-btn clicks switch locale and re-render shell chrome in FR and EN immediately', async () => {
    const { doc, storage } = setupMockGlobals(readAppHtml());
    installFetchMock();

    const { getLocale, setLocale, t } = await import('../public/js/i18n.js');
    setLocale('fr', { storage, document: doc });

    const { initAppShell } = await import('../public/js/appShell.js');
    activeShell = await initAppShell();

    const enBtn = doc.querySelector('.topbar .lang-switch-btn[data-lang="en" i], header .lang-switch-btn[data-lang="en" i]');
    const frBtn = doc.querySelector('.topbar .lang-switch-btn[data-lang="fr" i], header .lang-switch-btn[data-lang="fr" i]');
    assert.ok(enBtn && frBtn, 'Expected FR/EN .lang-switch-btn controls in topbar');

    // Click EN switch button in topbar
    enBtn.click();
    assert.equal(getLocale(storage), 'en');
    assert.equal(doc.documentElement.lang, 'en');
    assert.equal(doc.title, t('shell.pageTitle', undefined, 'en'));
    assert.equal(enBtn.classList.contains('is-active'), true);
    assert.equal(frBtn.classList.contains('is-active'), false);

    // Check nav, popovers, and alert pill count updated to EN
    assert.equal(
      doc.querySelector('[data-view="products"]')?.textContent.includes(t('shell.navProducts', undefined, 'en')),
      true,
      'Navigation links must re-render in EN immediately',
    );
    const notifPopoverTextEn = doc.getElementById('notifPopover')?.textContent || '';
    assert.equal(
      notifPopoverTextEn.includes('alert') || notifPopoverTextEn.includes('Today’s alerts'),
      true,
      `Notification popover and alert count must translate to EN, got: ${notifPopoverTextEn}`,
    );

    // Click FR switch button in topbar
    frBtn.click();
    assert.equal(getLocale(storage), 'fr');
    assert.equal(doc.documentElement.lang, 'fr');
    assert.equal(doc.title, t('shell.pageTitle', undefined, 'fr'));
    assert.equal(frBtn.classList.contains('is-active'), true);
    assert.equal(
      doc.querySelector('[data-view="products"]')?.textContent.includes(t('shell.navProducts', undefined, 'fr')),
      true,
      'Navigation links must re-render in FR immediately',
    );
  });

  test('contract: programmatic setLocale() updates appShell chrome via onLocaleChange', async () => {
    const { doc, storage } = setupMockGlobals(readAppHtml());
    installFetchMock();

    const { setLocale, t } = await import('../public/js/i18n.js');
    setLocale('fr', { storage, document: doc });

    const { initAppShell } = await import('../public/js/appShell.js');
    activeShell = await initAppShell();

    setLocale('en', { storage, document: doc });
    assert.equal(doc.title, t('shell.pageTitle', undefined, 'en'));
    assert.equal(
      doc.querySelector('[data-view="dashboard"]')?.textContent.includes(t('shell.navDashboard', undefined, 'en')),
      true,
      'Shell sidebar nav must update via onLocaleChange when setLocale("en") is called',
    );

    setLocale('fr', { storage, document: doc });
    assert.equal(doc.title, t('shell.pageTitle', undefined, 'fr'));
  });
});

// ---------------------------------------------------------------------------
// 3. public/js/views/dashboardView.js Tests
// ---------------------------------------------------------------------------

describe('public/js/views/dashboardView.js — structure, interactions, empty state & i18n', () => {
  let activeView: any = null;

  afterEach(() => {
    if (typeof activeView?.destroy === 'function') {
      activeView.destroy();
    }
    activeView = null;
  });

  function buildSevenProducts() {
    const base = buildSampleProducts();
    return [
      ...base,
      { id: 4, name: 'Crêpe Sucre', category: 'Pâtisserie', price: 4.0, cost: 1.0, stock: 25, threshold: 10, perishable: 1, expiry_date: '2026-11-25' },
      { id: 5, name: 'Thé Chaï', category: 'Boissons Chaudes', price: 4.2, cost: 0.9, stock: 30, threshold: 10, perishable: 0, expiry_date: null },
      { id: 6, name: 'Cookie Pécan', category: 'Snacks Sucrés', price: 3.5, cost: 1.0, stock: 45, threshold: 10, perishable: 0, expiry_date: null },
      { id: 7, name: 'Mug Chalet', category: 'Merchandise', price: 14.0, cost: 5.0, stock: 22, threshold: 5, perishable: 0, expiry_date: null },
    ];
  }

  function createDashboardCtx(overrides: Record<string, any> = {}) {
    const products = overrides.products ?? buildSevenProducts();
    const context = overrides.context ?? buildSampleContext();
    const merchant = overrides.merchant ?? {
      name: 'Le Chalet Gourmand',
      owner_name: 'Camille',
      location: 'Boston Common',
    };
    const state = {
      merchant,
      products,
      sales: { daily: [], history: [] },
      context,
      copilot: overrides.copilot ?? {
        headline: 'Journée dynamique attendue',
        summary: 'Poussez les gaufres avant le match.',
        actions: {
          stock: 'Mettre en avant Gaufre de Liège',
          hours: 'Prolonger jusqu’à 20h30',
          promo: 'Combo Gaufre + Chocolat',
        },
      },
      sos: overrides.sos ?? {
        caption: 'Chocolat chaud & gaufres sur Boston Common !',
        optimal_time: '16:15',
      },
      date: '2026-11-17',
    };

    const calls = {
      navigated: [] as string[],
      toasts: [] as Array<[string, string?]>,
      generateCopilotCalls: 0,
    };

    const ctx = {
      state,
      merchant,
      products,
      context,
      date: state.date,
      getState: () => state,
      navigate(view: string) {
        calls.navigated.push(view);
      },
      showToast(title: string, desc?: string) {
        calls.toasts.push([title, desc]);
      },
      api: {
        async generateCopilot(date: string) {
          calls.generateCopilotCalls += 1;
          return {
            brief: {
              headline: `Brief recalculé (${date})`,
              summary: 'Prévisions mises à jour avec la météo actuelle.',
              actions: {
                stock: 'Écouler Gaufre de Liège',
                hours: 'Ouvert 10h–20h30',
                promo: 'Offre 17h',
              },
            },
          };
        },
        async generateSocialPost() {
          return { sos: state.sos };
        },
      },
      ...overrides,
    };

    return { ctx, state, calls };
  }

  test('renders Brief Matinal IA spotlight, 4 KPIs, #refreshBriefBtn, and 10h-20h hourly chart', async () => {
    const { doc, storage } = setupMockGlobals();
    const container = doc.createElement('section');
    doc.body.appendChild(container);

    const { setLocale, t } = await import('../public/js/i18n.js');
    setLocale('fr', { storage, document: doc });

    const { mountDashboardView } = await import('../public/js/views/dashboardView.js');
    const { ctx } = createDashboardCtx();
    activeView = mountDashboardView(container, ctx);

    const text = container.textContent;
    assert.equal(
      text.includes(t('dashboard.briefTitle', undefined, 'fr')),
      true,
      'Must render Brief Matinal IA spotlight card',
    );
    assert.ok(container.querySelector('#refreshBriefBtn'), 'Must render #refreshBriefBtn');

    const kpiCards = container.querySelectorAll('.kpi-card');
    assert.equal(kpiCards.length, 4, `Expected 4 KPI cards, got ${kpiCards.length}`);

    assert.equal(text.includes('10h') && text.includes('20h'), true, 'Must render 10h-20h hourly forecast chart');
  });

  test('toggles between hourly and Semaine (weekly) chart modes', async () => {
    const { doc, storage } = setupMockGlobals();
    const container = doc.createElement('section');
    doc.body.appendChild(container);

    const { setLocale, t } = await import('../public/js/i18n.js');
    setLocale('fr', { storage, document: doc });

    const { mountDashboardView } = await import('../public/js/views/dashboardView.js');
    const { ctx } = createDashboardCtx();
    activeView = mountDashboardView(container, ctx);

    const weeklyBtn =
      container.querySelector('[data-chart-mode="weekly"], [data-mode="weekly"], [data-period="weekly"], [data-i18n="dashboard.chartModeWeekly"]') ||
      Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent.trim() === t('dashboard.chartModeWeekly', undefined, 'fr'),
      );
    assert.ok(weeklyBtn, 'Expected Semaine/Weekly toggle button');

    weeklyBtn.click();

    const isWeeklyActive =
      weeklyBtn.classList.contains('is-active') ||
      weeklyBtn.getAttribute('aria-pressed') === 'true';
    assert.equal(isWeeklyActive, true, 'Weekly toggle button must become active when clicked');
    assert.equal(
      container.textContent.includes('10h') && container.textContent.includes('14h'),
      false,
      'Switching to weekly mode must replace hourly 10h-20h labels with weekly days',
    );
  });

  test('caps Santé du stock at max 5 products and links to products view', async () => {
    const { doc, storage } = setupMockGlobals();
    const container = doc.createElement('section');
    doc.body.appendChild(container);

    const { setLocale, t } = await import('../public/js/i18n.js');
    setLocale('fr', { storage, document: doc });

    const { mountDashboardView } = await import('../public/js/views/dashboardView.js');
    const products = buildSevenProducts();
    const { ctx, calls } = createDashboardCtx({ products });
    activeView = mountDashboardView(container, ctx);

    const stockCard = Array.from(container.querySelectorAll('article, .card, .panel-card')).find((card) =>
      card.textContent.includes(t('dashboard.stockHealthTitle', undefined, 'fr')),
    );
    assert.ok(stockCard, 'Expected Santé du stock card');

    const shownNamesCount = products.filter((p) => stockCard.textContent.includes(p.name)).length;
    assert.ok(
      shownNamesCount > 0 && shownNamesCount <= 5,
      `Santé du stock must display at most 5 products, found ${shownNamesCount}`,
    );

    const seeAllEl =
      stockCard.querySelector('[data-nav="products"], [data-view="products"], [data-i18n="dashboard.stockHealthSeeAll"]') ||
      Array.from(stockCard.querySelectorAll('a, button')).find((el) =>
        el.textContent.includes(t('dashboard.stockHealthSeeAll', undefined, 'fr')),
      );
    assert.ok(seeAllEl, 'Expected link/button in Santé du stock to products view');

    seeAllEl.click();
    assert.equal(
      calls.navigated.includes('products'),
      true,
      'Clicking stock health link must navigate to "products"',
    );
  });

  test('renders Priorités du jour, Réseaux sociaux preview, and #refreshBriefBtn invokes generateCopilot', async () => {
    const { doc, storage } = setupMockGlobals();
    const container = doc.createElement('section');
    doc.body.appendChild(container);

    const { setLocale, t } = await import('../public/js/i18n.js');
    setLocale('fr', { storage, document: doc });

    const { mountDashboardView } = await import('../public/js/views/dashboardView.js');
    const { ctx, calls } = createDashboardCtx();
    activeView = mountDashboardView(container, ctx);

    assert.equal(
      container.textContent.includes(t('dashboard.prioritiesTitle', undefined, 'fr')),
      true,
      'Must render Priorités du jour section',
    );
    assert.equal(
      container.textContent.includes(t('dashboard.socialCardTitle', undefined, 'fr')),
      true,
      'Must render Réseaux sociaux preview card',
    );

    const refreshBtn = container.querySelector('#refreshBriefBtn');
    assert.ok(refreshBtn, 'Expected #refreshBriefBtn');
    refreshBtn.click();
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(calls.generateCopilotCalls, 1, 'Clicking #refreshBriefBtn must call api.generateCopilot');
    assert.equal(
      container.textContent.includes('Brief recalculé'),
      true,
      'Brief Matinal IA card must render refreshed brief headline',
    );
  });

  test('renders graceful empty state when catalog has 0 products', async () => {
    const { doc, storage } = setupMockGlobals();
    const container = doc.createElement('section');
    doc.body.appendChild(container);

    const { setLocale, t } = await import('../public/js/i18n.js');
    setLocale('fr', { storage, document: doc });

    const { mountDashboardView } = await import('../public/js/views/dashboardView.js');
    const { ctx, calls } = createDashboardCtx({ products: [] });
    activeView = mountDashboardView(container, ctx);

    const text = container.textContent;
    assert.equal(text.includes(t('dashboard.briefEmptyHeadline', undefined, 'fr')), true);
    assert.equal(text.includes(t('dashboard.chartEmptyText', undefined, 'fr')), true);
    assert.equal(text.includes(t('dashboard.stockHealthEmpty', undefined, 'fr')), true);
    assert.equal(text.includes(t('dashboard.prioritiesEmpty', undefined, 'fr')), true);

    const refreshBtn = container.querySelector('#refreshBriefBtn');
    refreshBtn?.click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(
      calls.generateCopilotCalls,
      0,
      'Clicking #refreshBriefBtn on empty catalog should not call generateCopilot',
    );
    assert.ok(calls.toasts.length >= 1, 'Clicking #refreshBriefBtn on empty catalog should notify user via toast');
  });

  test('translates all dashboard cards, KPIs, badges & priorities on setLocale without losing chartMode or data', async () => {
    const { doc, storage } = setupMockGlobals();
    const container = doc.createElement('section');
    doc.body.appendChild(container);

    const { setLocale, t } = await import('../public/js/i18n.js');
    setLocale('fr', { storage, document: doc });

    const { mountDashboardView } = await import('../public/js/views/dashboardView.js');
    const products = buildSevenProducts();
    const { ctx } = createDashboardCtx({ products });
    activeView = mountDashboardView(container, ctx);

    // Switch chart to weekly mode before changing locale
    const weeklyBtnFr =
      container.querySelector('[data-chart-mode="weekly"], [data-mode="weekly"], [data-period="weekly"], [data-i18n="dashboard.chartModeWeekly"]') ||
      Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent.trim() === t('dashboard.chartModeWeekly', undefined, 'fr'),
      );
    assert.ok(weeklyBtnFr, 'Expected weekly toggle button');
    weeklyBtnFr.click();

    // Switch locale to EN
    setLocale('en', { storage, document: doc });

    const enText = container.textContent;
    assert.equal(enText.includes(t('dashboard.briefTitle', undefined, 'en')), true);
    assert.equal(enText.includes(t('dashboard.refreshBriefBtn', undefined, 'en')), true);
    assert.equal(enText.includes(t('dashboard.kpiRevenueLabel', undefined, 'en')), true);
    assert.equal(enText.includes(t('dashboard.kpiFootfallLabel', undefined, 'en')), true);
    assert.equal(enText.includes(t('dashboard.kpiAlertsLabel', undefined, 'en')), true);
    assert.equal(enText.includes(t('dashboard.kpiWeatherLabel', undefined, 'en')), true);
    assert.equal(enText.includes(t('dashboard.forecastTitle', undefined, 'en')), true);
    assert.equal(enText.includes(t('dashboard.stockHealthTitle', undefined, 'en')), true);
    assert.equal(enText.includes(t('dashboard.prioritiesTitle', undefined, 'en')), true);
    assert.equal(enText.includes(t('dashboard.socialCardTitle', undefined, 'en')), true);
    assert.equal(enText.includes(t('dashboard.socialCopyBtn', undefined, 'en')), true);
    assert.equal(
      enText.includes(t('common.lowStock', undefined, 'en')) || enText.includes(t('common.healthy', undefined, 'en')),
      true,
      'Stock status badges must translate to EN',
    );

    // Loaded product data & chartMode ('weekly') must be preserved!
    assert.equal(enText.includes('Gaufre de Liège'), true, 'Loaded product data must be preserved after locale switch');
    const weeklyBtnEn =
      container.querySelector('[data-chart-mode="weekly"], [data-mode="weekly"], [data-period="weekly"], [data-i18n="dashboard.chartModeWeekly"]') ||
      Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent.trim() === t('dashboard.chartModeWeekly', undefined, 'en'),
      );
    assert.ok(weeklyBtnEn, 'Weekly button must still exist in EN');
    assert.equal(
      weeklyBtnEn.classList.contains('is-active') || weeklyBtnEn.getAttribute('aria-pressed') === 'true',
      true,
      'chartMode ("weekly") must be preserved across locale switch',
    );
    assert.equal(
      enText.includes('10h') && enText.includes('14h'),
      false,
      'Weekly chart view must stay in weekly mode after locale switch',
    );

    // Switch back to FR
    setLocale('fr', { storage, document: doc });
    const frText = container.textContent;
    assert.equal(frText.includes(t('dashboard.briefTitle', undefined, 'fr')), true);
    assert.equal(frText.includes(t('dashboard.kpiRevenueLabel', undefined, 'fr')), true);
    assert.equal(frText.includes(t('dashboard.stockHealthTitle', undefined, 'fr')), true);
  });
});
