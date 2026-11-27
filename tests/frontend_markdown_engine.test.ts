import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WORKTREE_ROOT = path.resolve(import.meta.dirname, '..');
const MARKDOWN_PATH = path.join(WORKTREE_ROOT, 'public', 'js', 'markdown.js');
const APP_CSS_PATH = path.join(WORKTREE_ROOT, 'public', 'styles', 'app.css');

type RenderMarkdownFn = (text: string) => string;

async function loadRenderMarkdown(): Promise<RenderMarkdownFn> {
  assert.equal(fs.existsSync(MARKDOWN_PATH), true, 'public/js/markdown.js must exist');
  const mod = (await import(pathToFileURL(MARKDOWN_PATH).href)) as {
    renderMarkdown?: RenderMarkdownFn;
  };
  assert.equal(typeof mod.renderMarkdown, 'function', 'renderMarkdown must be exported as a function');
  return mod.renderMarkdown;
}

function readAppCss(): string {
  assert.equal(fs.existsSync(APP_CSS_PATH), true, 'public/styles/app.css must exist');
  return fs.readFileSync(APP_CSS_PATH, 'utf8');
}

function extractChatMarkdownCssSection(css: string): string {
  const matches = css.match(/(?:\[data-theme="dark"\]\s+)?\.chat-markdown[^}]*\{[^}]*\}/g) ?? [];
  return matches.join('\n');
}

/* ==========================================================================
   1. Module structure & empty inputs
   ========================================================================== */

test('markdown.js: file exists in public/js/markdown.js', () => {
  assert.equal(fs.existsSync(MARKDOWN_PATH), true);
});

test('markdown.js: has zero external ESM package imports', () => {
  assert.equal(fs.existsSync(MARKDOWN_PATH), true);
  const src = fs.readFileSync(MARKDOWN_PATH, 'utf8');
  const hasExternalImport = /\bfrom\s+['"](?!\.{1,2}\/)[^'"]+['"]/.test(src);
  assert.equal(hasExternalImport, false);
});

test('markdown.js: does not use CommonJS require()', () => {
  assert.equal(fs.existsSync(MARKDOWN_PATH), true);
  const src = fs.readFileSync(MARKDOWN_PATH, 'utf8');
  const hasRequire = /\brequire\s*\(/.test(src);
  assert.equal(hasRequire, false);
});

test('markdown.js: exports ESM named function renderMarkdown', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  assert.equal(typeof renderMarkdown === 'function', true);
});

test('markdown.js: returns empty string for empty input', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  assert.equal(renderMarkdown('') === '', true);
});

test('markdown.js: returns empty string for whitespace-only input', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  assert.equal(renderMarkdown('   \n\t  ') === '', true);
});

/* ==========================================================================
   2. XSS protection & raw HTML escaping
   ========================================================================== */

test('markdown.js: escapes raw <script> tags to prevent XSS', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('<script>alert(1)</script>');
  assert.equal(!html.includes('<script') && html.includes('&lt;script&gt;'), true);
});

test('markdown.js: escapes raw HTML tags with inline event handlers', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('<img src="x" onerror="alert(1)">');
  assert.equal(!html.includes('<img') && html.includes('&lt;img'), true);
});

test('markdown.js: escapes raw <svg> onload payloads', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('<svg onload="alert(1)">');
  assert.equal(!html.includes('<svg') && html.includes('&lt;svg'), true);
});

test('markdown.js: escapes raw HTML inside inline code spans', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('Use `<script>x</script>` safely');
  assert.equal(!html.includes('<script') && /<code>[^<]*&lt;script&gt;[^<]*<\/code>/.test(html), true);
});

test('markdown.js: escapes raw HTML inside fenced code blocks', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('```html\n<div onclick="x">Hi</div>\n```');
  assert.equal(
    !html.includes('<div') && /<pre>[\s\S]*<code>[\s\S]*&lt;div[\s\S]*<\/code>[\s\S]*<\/pre>/.test(html),
    true
  );
});

test('markdown.js: escapes raw ampersands in plain text', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('Salt & Pepper');
  assert.equal(html.includes('Salt &amp; Pepper'), true);
});

/* ==========================================================================
   3. Headings (# to #### -> <h1> to <h4>)
   ========================================================================== */

test('markdown.js: renders # heading as <h1>', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('# Daily Brief');
  assert.equal(/<h1>\s*Daily Brief\s*<\/h1>/.test(html), true);
});

test('markdown.js: renders ## heading as <h2>', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('## Inventory Alerts');
  assert.equal(/<h2>\s*Inventory Alerts\s*<\/h2>/.test(html), true);
});

test('markdown.js: renders ### heading as <h3>', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('### Weather Impact');
  assert.equal(/<h3>\s*Weather Impact\s*<\/h3>/.test(html), true);
});

test('markdown.js: renders #### heading as <h4>', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('#### Action Items');
  assert.equal(/<h4>\s*Action Items\s*<\/h4>/.test(html), true);
});

test('markdown.js: renders inline formatting inside headings', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('## **Urgent** Restock');
  assert.equal(/<h2>[\s\S]*<strong>Urgent<\/strong>[\s\S]*Restock[\s\S]*<\/h2>/.test(html), true);
});

/* ==========================================================================
   4. Bold & Italic (***, **, *)
   ========================================================================== */

test('markdown.js: renders **bold** as <strong>', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('Order **20 croissants** now');
  assert.equal(html.includes('<strong>20 croissants</strong>'), true);
});

test('markdown.js: renders *italic* as <em>', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('Expect *light rain* today');
  assert.equal(html.includes('<em>light rain</em>'), true);
});

test('markdown.js: renders ***bold italic*** with both <strong> and <em>', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('Status: ***critical***');
  const hasBoth =
    html.includes('<strong><em>critical</em></strong>') ||
    html.includes('<em><strong>critical</strong></em>');
  assert.equal(hasBoth, true);
});

test('markdown.js: does not treat spaced arithmetic asterisks as italic', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('2 * 3 * 4');
  assert.equal(html.includes('<em>'), false);
});

/* ==========================================================================
   5. Inline Code & Fenced Code Blocks
   ========================================================================== */

test('markdown.js: renders inline code with `...` as <code>', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('Run `npm test` locally');
  assert.equal(html.includes('<code>npm test</code>'), true);
});

test('markdown.js: preserves markdown characters inside inline code without formatting', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('Literal `**not bold**` text');
  assert.equal(html.includes('<code>**not bold**</code>') && !html.includes('<strong>'), true);
});

test('markdown.js: renders multi-line fenced code blocks as <pre><code>', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('```\nline one\nline two\n```');
  assert.equal(/<pre>[\s\S]*<code[^>]*>[\s\S]*line one\nline two[\s\S]*<\/code>[\s\S]*<\/pre>/.test(html), true);
});

test('markdown.js: renders fenced code blocks with language tag without leaking backticks', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('```js\nconst total = 42;\n```');
  assert.equal(
    /<pre>[\s\S]*<code[^>]*>[\s\S]*const total = 42;[\s\S]*<\/code>[\s\S]*<\/pre>/.test(html) && !html.includes('```'),
    true
  );
});

test('markdown.js: does not parse markdown headings inside fenced code blocks', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('```\n# Not Heading\n```');
  assert.equal(html.includes('<h1>'), false);
});

test('markdown.js: does not parse bold markers inside fenced code blocks', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('```\n**Not Bold**\n```');
  assert.equal(html.includes('<strong>'), false);
});

/* ==========================================================================
   6. Unordered & Ordered Lists
   ========================================================================== */

test('markdown.js: renders dash unordered list items inside <ul><li>', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('- Matcha\n- Espresso');
  assert.equal(/<ul>[\s\S]*<li>\s*Matcha\s*<\/li>[\s\S]*<li>\s*Espresso\s*<\/li>[\s\S]*<\/ul>/.test(html), true);
});

test('markdown.js: renders asterisk unordered list items inside <ul><li>', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('* Croissant\n* Brioche');
  assert.equal(/<ul>[\s\S]*<li>\s*Croissant\s*<\/li>[\s\S]*<li>\s*Brioche\s*<\/li>[\s\S]*<\/ul>/.test(html), true);
});

test('markdown.js: renders ordered list items inside <ol><li>', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('1. Check fridge\n2. Prep dough');
  assert.equal(/<ol>[\s\S]*<li>\s*Check fridge\s*<\/li>[\s\S]*<li>\s*Prep dough\s*<\/li>[\s\S]*<\/ol>/.test(html), true);
});

test('markdown.js: renders inline formatting inside list items', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('- **Milk**: 3 cartons left');
  assert.equal(/<ul>[\s\S]*<li>[\s\S]*<strong>Milk<\/strong>[\s\S]*3 cartons left[\s\S]*<\/li>[\s\S]*<\/ul>/.test(html), true);
});

/* ==========================================================================
   7. Blockquotes & Horizontal Rules
   ========================================================================== */

test('markdown.js: renders > lines as <blockquote>', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('> Expect high foot traffic near Copley.');
  assert.equal(/<blockquote>[\s\S]*Expect high foot traffic near Copley\.[\s\S]*<\/blockquote>/.test(html), true);
});

test('markdown.js: merges consecutive > lines into a single <blockquote>', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('> First insight\n> Second insight');
  const blockquoteCount = (html.match(/<blockquote>/g) ?? []).length;
  assert.equal(blockquoteCount === 1 && html.includes('First insight') && html.includes('Second insight'), true);
});

test('markdown.js: renders --- as <hr>', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('Top\n\n---\n\nBottom');
  assert.equal(/<hr\s*\/?>/.test(html), true);
});

/* ==========================================================================
   8. GFM Tables
   ========================================================================== */

test('markdown.js: renders GFM tables with <table>, <thead>, <tbody>, <th>, and <td>', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown(
    '| Product | Stock |\n| --- | --- |\n| Baguette | 14 |\n| Latte | 22 |'
  );
  assert.equal(
    /<table>[\s\S]*<thead>[\s\S]*<th[^>]*>\s*Product\s*<\/th>[\s\S]*<th[^>]*>\s*Stock\s*<\/th>[\s\S]*<\/thead>[\s\S]*<tbody>[\s\S]*<td[^>]*>\s*Baguette\s*<\/td>[\s\S]*<td[^>]*>\s*14\s*<\/td>[\s\S]*<td[^>]*>\s*Latte\s*<\/td>[\s\S]*<td[^>]*>\s*22\s*<\/td>[\s\S]*<\/tbody>[\s\S]*<\/table>/.test(
      html
    ),
    true
  );
});

test('markdown.js: renders inline formatting inside GFM table cells', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('| Item | Code |\n| --- | --- |\n| **Scone** | `SK-02` |');
  assert.equal(
    /<td[^>]*>[\s\S]*<strong>Scone<\/strong>[\s\S]*<\/td>/.test(html) &&
      /<td[^>]*>[\s\S]*<code>SK-02<\/code>[\s\S]*<\/td>/.test(html),
    true
  );
});

/* ==========================================================================
   9. Links & URL Sanitization
   ========================================================================== */

test('markdown.js: renders safe https:// links as <a> tags', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('Visit [ShopIQ](https://example.com/guide)');
  assert.equal(/<a\b[^>]*href="https:\/\/example\.com\/guide"[^>]*>ShopIQ<\/a>/.test(html), true);
});

test('markdown.js: renders safe http:// links as <a> tags', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('Open [Local](http://localhost:3000/app)');
  assert.equal(/<a\b[^>]*href="http:\/\/localhost:3000\/app"[^>]*>Local<\/a>/.test(html), true);
});

test('markdown.js: blocks javascript: URLs in markdown links', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('[Click](javascript:alert(1))');
  assert.equal(/href\s*=\s*["']\s*javascript:/i.test(html), false);
});

test('markdown.js: blocks mixed-case JaVaScRiPt: URLs in markdown links', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('[Click](JaVaScRiPt:alert(1))');
  assert.equal(/href\s*=\s*["']\s*javascript:/i.test(html), false);
});

test('markdown.js: blocks data: URLs in markdown links', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('[Payload](data:text/html,hello)');
  assert.equal(/href\s*=\s*["']\s*data:/i.test(html), false);
});

/* ==========================================================================
   10. Paragraphs & Line Breaks
   ========================================================================== */

test('markdown.js: wraps plain text in <p> element', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('Morning sales look strong.');
  assert.equal(/<p>\s*Morning sales look strong\.\s*<\/p>/.test(html), true);
});

test('markdown.js: splits blank-line-separated blocks into separate <p> elements', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('First paragraph.\n\nSecond paragraph.');
  const pCount = (html.match(/<p>/g) ?? []).length;
  assert.equal(pCount === 2 && html.includes('First paragraph.') && html.includes('Second paragraph.'), true);
});

test('markdown.js: converts single newline within a paragraph into <br>', async () => {
  const renderMarkdown = await loadRenderMarkdown();
  const html = renderMarkdown('Line one\nLine two');
  assert.equal(/<p>[\s\S]*Line one\s*<br\s*\/?>\s*Line two[\s\S]*<\/p>/.test(html), true);
});

/* ==========================================================================
   11. CSS Styles: .chat-markdown in public/styles/app.css
   ========================================================================== */

test('app.css: defines base .chat-markdown selector', () => {
  const css = readAppCss();
  assert.equal(/(?:^|[\s,}])\.chat-markdown\s*\{/.test(css), true);
});

for (const tag of ['h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'p', 'blockquote', 'code', 'pre', 'table', 'hr', 'strong', 'em']) {
  test(`app.css: defines .chat-markdown ${tag} selector`, () => {
    const css = readAppCss();
    assert.equal(new RegExp(`\\.chat-markdown\\s+${tag}\\b`).test(css), true);
  });
}

test('app.css: .chat-markdown rules use ShopIQ CSS tokens', () => {
  const css = readAppCss();
  const section = extractChatMarkdownCssSection(css);
  assert.equal(section.length > 0 && /var\(--(?:text|bg|border|color|font|radius)-/.test(section), true);
});

test('app.css: defines [data-theme="dark"] overrides for .chat-markdown', () => {
  const css = readAppCss();
  assert.equal(/\[data-theme="dark"\]\s+(?:[^{]*\s)?\.chat-markdown\b/.test(css), true);
});
