import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const INDEX_HTML_PATH = path.join(ROOT_DIR, 'index.html');
const TOKENS_CSS_PATH = path.join(ROOT_DIR, 'public', 'styles', 'tokens.css');
const LANDING_CSS_PATH = path.join(ROOT_DIR, 'public', 'styles', 'landing.css');
const LANDING_JS_PATH = path.join(ROOT_DIR, 'public', 'js', 'landing.js');
const SAILORS_FONT_PATH = path.join(ROOT_DIR, 'public', 'fonts', 'sailors-slant.ttf');

// ---------------------------------------------------------------------------
// Lightweight Mock DOM (no jsdom)
// ---------------------------------------------------------------------------

type EventListenerFn = (event: MockEvent) => void;

interface MockEvent {
  type: string;
  target: MockElement;
  currentTarget: MockElement | MockDocument;
  defaultPrevented: boolean;
  propagationStopped: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

function camelToKebab(value: string): string {
  return value.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
}

function parseSimpleCompoundSelector(part: string): {
  tag?: string;
  id?: string;
  classes: string[];
  attrs: Array<{ name: string; value?: string }>;
} {
  let rest = part.trim();
  const classes: string[] = [];
  const attrs: Array<{ name: string; value?: string }> = [];
  let id: string | undefined;
  let tag: string | undefined;

  const tagMatch = /^[a-zA-Z0-9_-]+/.exec(rest);
  if (tagMatch) {
    tag = tagMatch[0].toUpperCase();
    rest = rest.slice(tagMatch[0].length);
  }

  while (rest.length > 0) {
    if (rest.startsWith('#')) {
      const m = /^#([a-zA-Z0-9_-]+)/.exec(rest);
      if (!m) break;
      id = m[1];
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('.')) {
      const m = /^\.([a-zA-Z0-9_-]+)/.exec(rest);
      if (!m) break;
      classes.push(m[1]);
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('[')) {
      const m = /^\[([a-zA-Z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(rest);
      if (!m) break;
      attrs.push({
        name: m[1],
        value: m[2] ?? m[3] ?? m[4],
      });
      rest = rest.slice(m[0].length);
    } else {
      break;
    }
  }

  return { tag, id, classes, attrs };
}

function matchesSingleCompound(el: MockElement, compound: string): boolean {
  const { tag, id, classes, attrs } = parseSimpleCompoundSelector(compound);
  if (tag && el.tagName !== tag) return false;
  if (id && el.id !== id) return false;
  for (const cls of classes) {
    if (!el.classList.contains(cls)) return false;
  }
  for (const attr of attrs) {
    if (!el.hasAttribute(attr.name)) return false;
    if (attr.value !== undefined && el.getAttribute(attr.name) !== attr.value) return false;
  }
  return true;
}

function matchesSelector(el: MockElement, selector: string): boolean {
  const alternatives = selector.split(',').map((s) => s.trim()).filter(Boolean);
  for (const alt of alternatives) {
    const parts = alt.split(/\s+/).filter(Boolean);
    if (parts.length === 0) continue;
    if (!matchesSingleCompound(el, parts[parts.length - 1])) continue;

    let current: MockElement | null = el.parentElement;
    let idx = parts.length - 2;
    while (idx >= 0 && current) {
      if (matchesSingleCompound(current, parts[idx])) {
        idx -= 1;
      }
      current = current.parentElement;
    }
    if (idx < 0) return true;
  }
  return false;
}

class MockClassList {
  private readonly tokens = new Set<string>();
  private readonly onChange: () => void;

  constructor(onChange: () => void) {
    this.onChange = onChange;
  }

  syncFromString(className: string): void {
    this.tokens.clear();
    for (const token of className.split(/\s+/).filter(Boolean)) {
      this.tokens.add(token);
    }
  }

  add(...names: string[]): void {
    for (const name of names) {
      if (name) this.tokens.add(name);
    }
    this.onChange();
  }

  remove(...names: string[]): void {
    for (const name of names) {
      this.tokens.delete(name);
    }
    this.onChange();
  }

  toggle(name: string, force?: boolean): boolean {
    if (force === true) {
      this.tokens.add(name);
      this.onChange();
      return true;
    }
    if (force === false) {
      this.tokens.delete(name);
      this.onChange();
      return false;
    }
    if (this.tokens.has(name)) {
      this.tokens.delete(name);
      this.onChange();
      return false;
    }
    this.tokens.add(name);
    this.onChange();
    return true;
  }

  contains(name: string): boolean {
    return this.tokens.has(name);
  }

  toString(): string {
    return Array.from(this.tokens).join(' ');
  }
}

class MockTextNode {
  readonly nodeType = 3;
  textContent: string;

  constructor(text: string) {
    this.textContent = text;
  }
}

class MockElement {
  readonly nodeType = 1;
  readonly tagName: string;
  readonly ownerDocument: MockDocument;
  readonly style: Record<string, string> = {};
  readonly classList: MockClassList;
  readonly dataset: Record<string, string | undefined>;
  parentElement: MockElement | null = null;
  children: Array<MockElement | MockTextNode> = [];
  disabled = false;

  private readonly attributes = new Map<string, string>();
  private readonly listeners = new Map<string, EventListenerFn[]>();
  private _innerHTML = '';
  private _textContent = '';

  constructor(tagName: string, ownerDocument: MockDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.classList = new MockClassList(() => {
      const value = this.classList.toString();
      if (value) {
        this.attributes.set('class', value);
      } else {
        this.attributes.delete('class');
      }
    });

    this.dataset = new Proxy<Record<string, string | undefined>>(
      {},
      {
        get: (_target, prop) => {
          if (typeof prop !== 'string') return undefined;
          return this.attributes.get(`data-${camelToKebab(prop)}`);
        },
        set: (_target, prop, value) => {
          if (typeof prop !== 'string') return false;
          this.setAttribute(`data-${camelToKebab(prop)}`, String(value));
          return true;
        },
        deleteProperty: (_target, prop) => {
          if (typeof prop !== 'string') return false;
          this.removeAttribute(`data-${camelToKebab(prop)}`);
          return true;
        },
      }
    );
  }

  get id(): string {
    return this.attributes.get('id') ?? '';
  }

  set id(value: string) {
    if (value) {
      this.attributes.set('id', String(value));
    } else {
      this.attributes.delete('id');
    }
  }

  get className(): string {
    return this.classList.toString();
  }

  set className(value: string) {
    this.classList.syncFromString(String(value));
    const synced = this.classList.toString();
    if (synced) {
      this.attributes.set('class', synced);
    } else {
      this.attributes.delete('class');
    }
  }

  get hidden(): boolean {
    return this.attributes.has('hidden');
  }

  set hidden(value: boolean) {
    if (value) {
      this.attributes.set('hidden', '');
    } else {
      this.attributes.delete('hidden');
    }
  }

  get innerHTML(): string {
    if (this.children.length > 0) {
      return this.children
        .map((child) => (child instanceof MockElement ? child.outerHTML : child.textContent))
        .join('');
    }
    return this._innerHTML;
  }

  set innerHTML(html: string) {
    this._innerHTML = String(html);
    this._textContent = '';
    this.children = [];
  }

  get outerHTML(): string {
    const tag = this.tagName.toLowerCase();
    const attrs = Array.from(this.attributes.entries())
      .map(([k, v]) => (v === '' ? k : `${k}="${v}"`))
      .join(' ');
    const open = attrs ? `<${tag} ${attrs}>` : `<${tag}>`;
    return `${open}${this.innerHTML || this._textContent}</${tag}>`;
  }

  get textContent(): string {
    if (this.children.length > 0) {
      return this.children.map((c) => c.textContent).join(' ').replace(/\s+/g, ' ').trim();
    }
    if (this._innerHTML) {
      return this._innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    }
    return this._textContent;
  }

  set textContent(value: string) {
    this._textContent = String(value);
    this._innerHTML = '';
    this.children = [];
  }

  get innerText(): string {
    return this.textContent;
  }

  set innerText(value: string) {
    this.textContent = value;
  }

  setAttribute(name: string, value: string): void {
    const strVal = String(value);
    this.attributes.set(name, strVal);
    if (name === 'class') {
      this.classList.syncFromString(strVal);
    }
  }

  getAttribute(name: string): string | null {
    return this.attributes.has(name) ? (this.attributes.get(name) ?? '') : null;
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
    if (name === 'class') {
      this.classList.syncFromString('');
    }
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }

  appendChild<T extends MockElement | MockTextNode>(child: T): T {
    if (child instanceof MockElement) {
      if (child.parentElement) {
        child.parentElement.children = child.parentElement.children.filter((c) => c !== child);
      }
      child.parentElement = this;
    }
    this.children.push(child);
    return child;
  }

  append(...nodes: Array<MockElement | MockTextNode | string>): void {
    for (const node of nodes) {
      if (typeof node === 'string') {
        this.children.push(new MockTextNode(node));
      } else {
        this.appendChild(node);
      }
    }
  }

  replaceChildren(...nodes: Array<MockElement | MockTextNode | string>): void {
    this.children = [];
    this._innerHTML = '';
    this._textContent = '';
    this.append(...nodes);
  }

  querySelectorAll(selector: string): MockElement[] {
    const results: MockElement[] = [];
    const visit = (node: MockElement) => {
      for (const child of node.children) {
        if (child instanceof MockElement) {
          if (matchesSelector(child, selector)) {
            results.push(child);
          }
          visit(child);
        }
      }
    };
    visit(this);
    return results;
  }

  querySelector(selector: string): MockElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  matches(selector: string): boolean {
    return matchesSelector(this, selector);
  }

  closest(selector: string): MockElement | null {
    let cur: MockElement | null = this;
    while (cur) {
      if (matchesSelector(cur, selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  addEventListener(type: string, listener: EventListenerFn): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: EventListenerFn): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(
      type,
      list.filter((fn) => fn !== listener)
    );
  }

  dispatchEvent(event: MockEvent): boolean {
    let current: MockElement | null = this;
    while (current && !event.propagationStopped) {
      event.currentTarget = current;
      const list = current.listeners.get(event.type) ?? [];
      for (const listener of list) {
        listener(event);
      }
      current = current.parentElement;
    }
    if (!event.propagationStopped) {
      event.currentTarget = this.ownerDocument;
      this.ownerDocument.dispatchEvent(event);
    }
    return !event.defaultPrevented;
  }

  click(): void {
    const event: MockEvent = {
      type: 'click',
      target: this,
      currentTarget: this,
      defaultPrevented: false,
      propagationStopped: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {
        this.propagationStopped = true;
      },
    };
    this.dispatchEvent(event);
  }
}

class MockDocument {
  readonly readyState = 'complete';
  readonly documentElement: MockElement;
  readonly body: MockElement;
  private readonly listeners = new Map<string, EventListenerFn[]>();

  constructor() {
    this.documentElement = new MockElement('html', this);
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.body);
  }

  createElement(tagName: string): MockElement {
    return new MockElement(tagName, this);
  }

  createTextNode(text: string): MockTextNode {
    return new MockTextNode(text);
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

  addEventListener(type: string, listener: EventListenerFn): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: EventListenerFn): void {
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(
      type,
      list.filter((fn) => fn !== listener)
    );
  }

  dispatchEvent(event: MockEvent): void {
    const list = this.listeners.get(event.type) ?? [];
    for (const listener of list) {
      listener(event);
    }
  }
}

// ---------------------------------------------------------------------------
// Helpers for inspecting index.html attributes & building the mock DOM
// ---------------------------------------------------------------------------

function extractDayTabsFromHtml(html: string): string[] {
  const matches = Array.from(html.matchAll(/data-day-tab\s*=\s*["']([^"']+)["']/g));
  return Array.from(new Set(matches.map((m) => m[1])));
}

function extractBillingOptionsFromHtml(html: string): Array<{ value: string; label: string }> {
  const results: Array<{ value: string; label: string }> = [];
  const seen = new Set<string>();

  const buttonRegex = /<button[^>]*data-billing\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/button>/gi;
  for (const match of html.matchAll(buttonRegex)) {
    const value = match[1];
    if (!seen.has(value)) {
      seen.add(value);
      const label = match[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      results.push({ value, label });
    }
  }

  if (results.length < 2) {
    for (const match of html.matchAll(/data-billing\s*=\s*["']([^"']+)["']/gi)) {
      const value = match[1];
      if (!seen.has(value)) {
        seen.add(value);
        results.push({ value, label: value });
      }
    }
  }

  return results;
}

function isTabActive(el: MockElement): boolean {
  return (
    el.getAttribute('aria-pressed') === 'true' ||
    el.getAttribute('aria-selected') === 'true' ||
    el.classList.contains('is-active') ||
    el.classList.contains('active')
  );
}

function isDrawerOpen(drawer: MockElement, btn: MockElement): boolean {
  if (btn.getAttribute('aria-expanded') === 'true') return true;
  if (drawer.getAttribute('aria-hidden') === 'false') return true;
  if (
    drawer.classList.contains('is-open') ||
    drawer.classList.contains('open') ||
    drawer.classList.contains('is-visible')
  ) {
    return true;
  }
  if (drawer.hidden === false && !drawer.classList.contains('hidden')) {
    return true;
  }
  return false;
}

function buildLandingMockDom(options?: {
  dayTabs?: string[];
  billingValues?: string[];
  sosText?: string;
}) {
  const doc = new MockDocument();
  const dayTabs = options?.dayTabs ?? ['morning', 'midday', 'evening'];
  const billingValues = options?.billingValues ?? ['monthly', 'annual'];

  const mobileMenuBtn = doc.createElement('button');
  mobileMenuBtn.id = 'mobileMenuBtn';
  mobileMenuBtn.setAttribute('aria-expanded', 'false');
  doc.body.appendChild(mobileMenuBtn);

  const mobileDrawer = doc.createElement('div');
  mobileDrawer.id = 'mobileDrawer';
  mobileDrawer.hidden = true;
  mobileDrawer.setAttribute('aria-hidden', 'true');
  doc.body.appendChild(mobileDrawer);

  const dayTabElements = dayTabs.map((tab, index) => {
    const btn = doc.createElement('button');
    btn.setAttribute('data-day-tab', tab);
    btn.setAttribute('aria-pressed', index === 0 ? 'true' : 'false');
    if (index === 0) btn.classList.add('is-active');
    doc.body.appendChild(btn);
    return btn;
  });

  const dayTitle = doc.createElement('h3');
  dayTitle.id = 'dayTitle';
  dayTitle.textContent = 'Initial title';
  doc.body.appendChild(dayTitle);

  const dayDesc = doc.createElement('p');
  dayDesc.id = 'dayDesc';
  dayDesc.textContent = 'Initial desc';
  doc.body.appendChild(dayDesc);

  const dayBullets = doc.createElement('ul');
  dayBullets.id = 'dayBullets';
  doc.body.appendChild(dayBullets);

  const dayCardHeading = doc.createElement('div');
  dayCardHeading.id = 'dayCardHeading';
  doc.body.appendChild(dayCardHeading);

  const dayCardBadge = doc.createElement('span');
  dayCardBadge.id = 'dayCardBadge';
  doc.body.appendChild(dayCardBadge);

  const dayCardRows = doc.createElement('div');
  dayCardRows.id = 'dayCardRows';
  doc.body.appendChild(dayCardRows);

  const billingElements = billingValues.map((val, index) => {
    const btn = doc.createElement('button');
    btn.setAttribute('data-billing', val);
    btn.setAttribute('aria-pressed', index === 0 ? 'true' : 'false');
    if (index === 0) btn.classList.add('is-active');
    doc.body.appendChild(btn);
    return btn;
  });

  const proPriceValue = doc.createElement('span');
  proPriceValue.id = 'proPriceValue';
  proPriceValue.textContent = '29 €';
  doc.body.appendChild(proPriceValue);

  const proPricePeriod = doc.createElement('span');
  proPricePeriod.id = 'proPricePeriod';
  proPricePeriod.textContent = '/ mois';
  doc.body.appendChild(proPricePeriod);

  const landingCopySosBtn = doc.createElement('button');
  landingCopySosBtn.id = 'landingCopySosBtn';
  doc.body.appendChild(landingCopySosBtn);

  const landingSosText = doc.createElement('p');
  landingSosText.id = 'landingSosText';
  landingSosText.textContent =
    options?.sosText ?? 'Aujourd’hui à la boutique : -20% sur les nouvelles créations.';
  doc.body.appendChild(landingSosText);

  return {
    doc,
    mobileMenuBtn,
    mobileDrawer,
    dayTabElements,
    dayTitle,
    dayDesc,
    dayBullets,
    dayCardHeading,
    dayCardBadge,
    dayCardRows,
    billingElements,
    proPriceValue,
    proPricePeriod,
    landingCopySosBtn,
    landingSosText,
  };
}

// ---------------------------------------------------------------------------
// Contract tests for consumed `reads` interfaces (#1)
// ---------------------------------------------------------------------------

test('contract(reads): public/styles/tokens.css defines Sailors font-face and ShopIQ CSS variables', () => {
  assert.equal(fs.existsSync(TOKENS_CSS_PATH), true, 'public/styles/tokens.css must exist');
  const css = fs.readFileSync(TOKENS_CSS_PATH, 'utf8');
  assert.ok(css.includes('@font-face'), 'tokens.css must declare @font-face');
  assert.ok(css.includes('Sailors'), 'tokens.css must reference Sailors font');
  assert.ok(css.includes('sailors-slant.ttf'), 'tokens.css must reference sailors-slant.ttf');
  assert.ok(css.includes('--bg-canvas'), 'tokens.css must define --bg-canvas');
  assert.ok(css.includes('--color-marine'), 'tokens.css must define --color-marine');
  assert.ok(css.includes('--color-patine'), 'tokens.css must define --color-patine');
  assert.ok(css.includes('--color-brique'), 'tokens.css must define --color-brique');
});

test('contract(reads): public/fonts/sailors-slant.ttf exists and is non-empty', () => {
  assert.equal(fs.existsSync(SAILORS_FONT_PATH), true, 'public/fonts/sailors-slant.ttf must exist');
  const stats = fs.statSync(SAILORS_FONT_PATH);
  assert.ok(stats.size > 0, 'sailors-slant.ttf must be non-empty');
});

// ---------------------------------------------------------------------------
// File & Markup Tests for index.html (#2) and public/styles/landing.css (#3)
// ---------------------------------------------------------------------------

test('index.html exists at root and links tokens.css, landing.css, and landing.js', () => {
  assert.equal(fs.existsSync(INDEX_HTML_PATH), true, 'index.html must exist at root');
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  assert.equal(
    /href=["']\/styles\/tokens\.css[^"']*["']/i.test(html),
    true,
    'index.html must link /styles/tokens.css'
  );
  assert.equal(
    /href=["']\/styles\/landing\.css[^"']*["']/i.test(html),
    true,
    'index.html must link /styles/landing.css'
  );
  assert.equal(
    /src=["']\/js\/landing\.js[^"']*["']/i.test(html),
    true,
    'index.html must load /js/landing.js'
  );
});

test('index.html preserves <main id="app-root">', () => {
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  assert.equal(
    /<main\b[^>]*\bid=["']app-root["']/i.test(html),
    true,
    'index.html must preserve id="app-root" on <main>'
  );
});

test('index.html contains CTA links to /auth.html?mode=signup, /auth.html?mode=login, and /app.html', () => {
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  assert.equal(
    /href=["']\/auth\.html\?mode=signup["']/i.test(html),
    true,
    'index.html must contain CTA pointing to /auth.html?mode=signup'
  );
  assert.equal(
    /href=["']\/auth\.html\?mode=login["']/i.test(html),
    true,
    'index.html must contain CTA pointing to /auth.html?mode=login'
  );
  assert.equal(
    /href=["']\/app\.html["']/i.test(html),
    true,
    'index.html must contain CTA pointing to /app.html'
  );
});

test('index.html contains zero legacy mock selectors or Cinzel/Inter/indigo- classes', () => {
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  assert.equal(html.includes('scenarioSelector'), false, 'index.html must not contain scenarioSelector');
  assert.equal(html.includes('applyScenario('), false, 'index.html must not contain applyScenario(');
  assert.equal(html.includes('indigo-'), false, 'index.html must not contain indigo- utility classes');
  assert.equal(/\bCinzel\b/i.test(html), false, 'index.html must not reference Cinzel');
  assert.equal(/\bInter\b/.test(html), false, 'index.html must not reference Inter font');
});

test('index.html includes all required interactive hook IDs and data attributes', () => {
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const requiredIds = [
    'mobileMenuBtn',
    'mobileDrawer',
    'dayTitle',
    'dayDesc',
    'dayBullets',
    'dayCardHeading',
    'dayCardBadge',
    'dayCardRows',
    'proPriceValue',
    'proPricePeriod',
    'landingCopySosBtn',
    'landingSosText',
  ];
  for (const id of requiredIds) {
    assert.equal(
      new RegExp(`\\bid=["']${id}["']`).test(html),
      true,
      `index.html must contain element with id="${id}"`
    );
  }
  const dayTabs = extractDayTabsFromHtml(html);
  assert.ok(dayTabs.length >= 2, 'index.html must contain at least 2 [data-day-tab] controls');
  const billingOpts = extractBillingOptionsFromHtml(html);
  assert.ok(billingOpts.length >= 2, 'index.html must contain at least 2 [data-billing] controls');
});

test('public/styles/landing.css exists, is non-empty, and uses ShopIQ CSS variables', () => {
  assert.equal(fs.existsSync(LANDING_CSS_PATH), true, 'public/styles/landing.css must exist');
  const css = fs.readFileSync(LANDING_CSS_PATH, 'utf8');
  assert.ok(css.trim().length > 0, 'public/styles/landing.css must be non-empty');
  assert.ok(css.includes('var(--'), 'public/styles/landing.css must use ShopIQ CSS variables var(--...)');
});

// ---------------------------------------------------------------------------
// Interactive Behavior Tests for public/js/landing.js (#4)
// ---------------------------------------------------------------------------

test('public/js/landing.js exports initLandingPage function', async () => {
  assert.equal(fs.existsSync(LANDING_JS_PATH), true, 'public/js/landing.js must exist');
  const mod = await import(pathToFileURL(LANDING_JS_PATH).href);
  assert.equal(typeof mod.initLandingPage, 'function', 'landing.js must export initLandingPage');
});

test('initLandingPage wires mobile menu toggle (#mobileMenuBtn, #mobileDrawer)', async () => {
  const { initLandingPage } = await import(pathToFileURL(LANDING_JS_PATH).href);
  const dom = buildLandingMockDom();

  initLandingPage({ document: dom.doc, clipboard: { writeText: async () => {} } });

  assert.equal(
    isDrawerOpen(dom.mobileDrawer, dom.mobileMenuBtn),
    false,
    'mobileDrawer should start closed'
  );

  dom.mobileMenuBtn.click();
  assert.equal(
    isDrawerOpen(dom.mobileDrawer, dom.mobileMenuBtn),
    true,
    'clicking #mobileMenuBtn once must open #mobileDrawer'
  );

  dom.mobileMenuBtn.click();
  assert.equal(
    isDrawerOpen(dom.mobileDrawer, dom.mobileMenuBtn),
    false,
    'clicking #mobileMenuBtn a second time must close #mobileDrawer'
  );
});

test('initLandingPage wires day-rhythm segmented switcher ([data-day-tab]) updating all day elements', async () => {
  const { initLandingPage } = await import(pathToFileURL(LANDING_JS_PATH).href);
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const dayTabs = extractDayTabsFromHtml(html);
  assert.ok(dayTabs.length >= 2, 'expected at least 2 [data-day-tab] values in index.html');

  const dom = buildLandingMockDom({ dayTabs });
  initLandingPage({ document: dom.doc, clipboard: { writeText: async () => {} } });

  const observedTitles: string[] = [];
  const observedHeadings: string[] = [];

  for (const tabEl of dom.dayTabElements) {
    tabEl.click();

    assert.equal(
      isTabActive(tabEl),
      true,
      `clicked [data-day-tab="${tabEl.getAttribute('data-day-tab')}"] must become active`
    );
    const otherActive = dom.dayTabElements.filter((el) => el !== tabEl && isTabActive(el));
    assert.equal(otherActive.length, 0, 'non-selected [data-day-tab] buttons must be deactivated');

    assert.ok(dom.dayTitle.textContent.trim().length > 0, '#dayTitle must be non-empty');
    assert.ok(dom.dayDesc.textContent.trim().length > 0, '#dayDesc must be non-empty');
    assert.ok(
      dom.dayBullets.textContent.trim().length > 0 || dom.dayBullets.innerHTML.trim().length > 0,
      '#dayBullets must be populated'
    );
    assert.ok(dom.dayCardHeading.textContent.trim().length > 0, '#dayCardHeading must be non-empty');
    assert.ok(dom.dayCardBadge.textContent.trim().length > 0, '#dayCardBadge must be non-empty');
    assert.ok(
      dom.dayCardRows.textContent.trim().length > 0 || dom.dayCardRows.innerHTML.trim().length > 0,
      '#dayCardRows must be populated'
    );

    observedTitles.push(dom.dayTitle.textContent.trim());
    observedHeadings.push(dom.dayCardHeading.textContent.trim());
  }

  assert.equal(
    new Set(observedTitles).size,
    dayTabs.length,
    'each [data-day-tab] click must display a distinct #dayTitle'
  );
  assert.equal(
    new Set(observedHeadings).size,
    dayTabs.length,
    'each [data-day-tab] click must display a distinct #dayCardHeading'
  );
});

test('initLandingPage wires billing segmented toggle ([data-billing]) between Mensuel 29 € and Annuel 23 €', async () => {
  const { initLandingPage } = await import(pathToFileURL(LANDING_JS_PATH).href);
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const billingOptions = extractBillingOptionsFromHtml(html);

  const mensuelOpt = billingOptions.find(
    (opt) => /mens|month/i.test(opt.value) || /mens/i.test(opt.label)
  );
  const annuelOpt = billingOptions.find(
    (opt) => /annu|year/i.test(opt.value) || /annu/i.test(opt.label)
  );

  assert.ok(mensuelOpt, 'index.html must expose a Mensuel [data-billing] option');
  assert.ok(annuelOpt, 'index.html must expose an Annuel [data-billing] option');

  const dom = buildLandingMockDom({
    billingValues: [mensuelOpt.value, annuelOpt.value],
  });
  initLandingPage({ document: dom.doc, clipboard: { writeText: async () => {} } });

  const mensuelBtn = dom.billingElements[0];
  const annuelBtn = dom.billingElements[1];

  annuelBtn.click();
  assert.equal(isTabActive(annuelBtn), true, 'Annuel billing button must become active');
  assert.equal(isTabActive(mensuelBtn), false, 'Mensuel billing button must be deactivated');
  assert.match(
    dom.proPriceValue.textContent,
    /23\s*€/,
    'Annuel billing must set #proPriceValue to 23 €'
  );
  const annuelPeriod = dom.proPricePeriod.textContent.trim();
  assert.ok(annuelPeriod.length > 0, 'Annuel billing must populate #proPricePeriod');

  mensuelBtn.click();
  assert.equal(isTabActive(mensuelBtn), true, 'Mensuel billing button must become active');
  assert.equal(isTabActive(annuelBtn), false, 'Annuel billing button must be deactivated');
  assert.match(
    dom.proPriceValue.textContent,
    /29\s*€/,
    'Mensuel billing must set #proPriceValue to 29 €'
  );
  const mensuelPeriod = dom.proPricePeriod.textContent.trim();
  assert.ok(mensuelPeriod.length > 0, 'Mensuel billing must populate #proPricePeriod');
  assert.notEqual(
    annuelPeriod,
    mensuelPeriod,
    '#proPricePeriod must update between Mensuel and Annuel'
  );
});

test('initLandingPage wires social preview copy (#landingCopySosBtn, #landingSosText)', async () => {
  const { initLandingPage } = await import(pathToFileURL(LANDING_JS_PATH).href);
  const expectedText = 'Post du soir : Retrouvez nos dernières pièces en boutique jusqu’à 19h.';
  const dom = buildLandingMockDom({ sosText: expectedText });

  const copiedTexts: string[] = [];
  initLandingPage({
    document: dom.doc,
    clipboard: {
      async writeText(text: string) {
        copiedTexts.push(text);
      },
    },
  });

  dom.landingCopySosBtn.click();
  await Promise.resolve();

  assert.equal(copiedTexts.length, 1, 'clicking #landingCopySosBtn must call clipboard.writeText once');
  assert.equal(
    copiedTexts[0].trim(),
    expectedText,
    'clipboard.writeText must receive the text from #landingSosText'
  );
});
