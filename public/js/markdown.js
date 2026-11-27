/**
 * Zero-dependency XSS-safe Markdown renderer for ShopIQ Copilot responses.
 */

const NULL_BYTE_RE = /\u0000/g;

/**
 * Escapes raw HTML special characters to prevent XSS injection.
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Validates that a link URL uses an explicit http:// or https:// scheme.
 * Input is already HTML-escaped.
 * @param {string} url
 * @returns {boolean}
 */
function isSafeUrl(url) {
  const trimmed = url.trim();
  if (!trimmed || /[\s<>"']/.test(trimmed)) {
    return false;
  }
  return /^https?:\/\//i.test(trimmed);
}

/**
 * Applies bold and italic formatting on HTML-escaped text (without code/links).
 * Avoids treating spaced arithmetic asterisks like `2 * 3 * 4` as emphasis.
 * @param {string} text
 * @returns {string}
 */
function formatEmphasis(text) {
  let out = text;
  // Bold + italic: ***text***
  out = out.replace(/\*\*\*(?=\S)([^\n]*?\S)\*\*\*/g, '<strong><em>$1</em></strong>');
  // Bold: **text**
  out = out.replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, '<strong>$1</strong>');
  // Italic: *text* (must not cross newlines or consume adjacent *)
  out = out.replace(/(^|[^*])\*(?=\S)([^\n*]*?\S)\*(?!\*)/g, '$1<em>$2</em>');
  return out;
}

/**
 * Formats inline Markdown (code spans, safe links, bold, italic) on HTML-escaped text.
 * @param {string} escapedText
 * @returns {string}
 */
function formatInline(escapedText) {
  const codePlaceholders = [];
  const linkPlaceholders = [];

  // 1. Extract inline code spans first so markdown inside `...` is preserved literally
  let out = escapedText.replace(/`([^`\n]+)`/g, (_match, code) => {
    const idx = codePlaceholders.length;
    codePlaceholders.push(`<code>${code}</code>`);
    return `\u0000IC${idx}\u0000`;
  });

  // 2. Extract markdown links [label](url) and sanitize URLs
  out = out.replace(/\[([^\]\n]+)\]\(([^)\n]+)\)/g, (_match, label, rawUrl) => {
    const url = rawUrl.trim();
    const formattedLabel = formatEmphasis(label);
    const idx = linkPlaceholders.length;
    if (isSafeUrl(url)) {
      linkPlaceholders.push(
        `<a href="${url}" target="_blank" rel="noopener noreferrer">${formattedLabel}</a>`
      );
    } else {
      linkPlaceholders.push(formattedLabel);
    }
    return `\u0000LNK${idx}\u0000`;
  });

  // 3. Apply bold/italic formatting outside code spans and link URLs
  out = formatEmphasis(out);

  // 4. Restore links and inline code spans
  out = out.replace(/\u0000LNK(\d+)\u0000/g, (_m, idx) => linkPlaceholders[Number(idx)]);
  out = out.replace(/\u0000IC(\d+)\u0000/g, (_m, idx) => codePlaceholders[Number(idx)]);

  return out;
}

/**
 * Splits an HTML-escaped table row into trimmed cell strings.
 * @param {string} line
 * @returns {string[]}
 */
function splitTableCells(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) {
    trimmed = trimmed.slice(1);
  }
  if (trimmed.endsWith('|')) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed.split('|').map((cell) => cell.trim());
}

/**
 * Checks whether a line is a valid GFM table separator row (e.g. `| --- | :---: |`).
 * @param {string} line
 * @returns {boolean}
 */
function isTableSeparator(line) {
  if (!line.includes('|') && !/^\s*:?-+:?\s*$/.test(line)) {
    return false;
  }
  const cells = splitTableCells(line);
  return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell));
}

/**
 * Parses column alignment from a GFM separator cell.
 * @param {string} cell
 * @returns {'left' | 'center' | 'right' | null}
 */
function parseAlignment(cell) {
  const startsColon = cell.startsWith(':');
  const endsColon = cell.endsWith(':');
  if (startsColon && endsColon) return 'center';
  if (endsColon) return 'right';
  if (startsColon) return 'left';
  return null;
}

const FENCE_OPEN_RE = /^\s{0,3}```([a-zA-Z0-9_-]*)\s*$/;
const FENCE_CLOSE_RE = /^\s{0,3}```\s*$/;
const HEADING_RE = /^\s{0,3}(#{1,4})\s+(.+?)(?:\s+#+)?\s*$/;
const HR_RE = /^\s{0,3}(?:(-|\*|_)(?:\s*\1){2,})\s*$/;
const BLOCKQUOTE_RE = /^\s{0,3}&gt; ?(.*)$/;
const UL_RE = /^\s{0,3}[-*+]\s+(.+)$/;
const OL_RE = /^\s{0,3}\d+\.\s+(.+)$/;

/**
 * Checks whether a line starts a block-level Markdown structure (used to break paragraphs).
 * @param {string[]} lines
 * @param {number} index
 * @returns {boolean}
 */
function startsBlock(lines, index) {
  const line = lines[index];
  if (!line.trim()) return true;
  if (FENCE_OPEN_RE.test(line)) return true;
  if (HEADING_RE.test(line)) return true;
  if (HR_RE.test(line)) return true;
  if (BLOCKQUOTE_RE.test(line)) return true;
  if (UL_RE.test(line)) return true;
  if (OL_RE.test(line)) return true;
  if (
    line.includes('|') &&
    index + 1 < lines.length &&
    isTableSeparator(lines[index + 1])
  ) {
    return true;
  }
  return false;
}

/**
 * Renders an array of HTML-escaped lines into block-level HTML elements.
 * @param {string[]} lines
 * @returns {string}
 */
function renderBlocks(lines) {
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip blank lines
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // 1. Fenced code block (``` ... ```)
    if (FENCE_OPEN_RE.test(line)) {
      const codeLines = [];
      i += 1;
      while (i < lines.length && !FENCE_CLOSE_RE.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && FENCE_CLOSE_RE.test(lines[i])) {
        i += 1;
      }
      blocks.push(`<pre><code>${codeLines.join('\n')}</code></pre>`);
      continue;
    }

    // 2. Headings (# to ####)
    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      const level = headingMatch[1].length;
      blocks.push(`<h${level}>${formatInline(headingMatch[2])}</h${level}>`);
      i += 1;
      continue;
    }

    // 3. Horizontal rule (---, ***, ___)
    if (HR_RE.test(line)) {
      blocks.push('<hr>');
      i += 1;
      continue;
    }

    // 4. Blockquote (> ...)
    if (BLOCKQUOTE_RE.test(line)) {
      const quoteLines = [];
      while (i < lines.length) {
        const qMatch = lines[i].match(BLOCKQUOTE_RE);
        if (!qMatch) break;
        quoteLines.push(qMatch[1]);
        i += 1;
      }
      const innerHtml = renderBlocks(quoteLines);
      blocks.push(`<blockquote>${innerHtml}</blockquote>`);
      continue;
    }

    // 5. GFM Table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableCells(line);
      const alignments = splitTableCells(lines[i + 1]).map(parseAlignment);
      i += 2;

      const bodyRows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        bodyRows.push(splitTableCells(lines[i]));
        i += 1;
      }

      const ths = headers
        .map((cell, idx) => {
          const align = alignments[idx];
          const alignAttr = align ? ` style="text-align:${align}"` : '';
          return `<th${alignAttr}>${formatInline(cell)}</th>`;
        })
        .join('');

      const trs = bodyRows
        .map((row) => {
          const tds = headers
            .map((_h, idx) => {
              const align = alignments[idx];
              const alignAttr = align ? ` style="text-align:${align}"` : '';
              return `<td${alignAttr}>${formatInline(row[idx] ?? '')}</td>`;
            })
            .join('');
          return `<tr>${tds}</tr>`;
        })
        .join('');

      blocks.push(
        `<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`
      );
      continue;
    }

    // 6. Unordered list (- item or * item)
    if (UL_RE.test(line)) {
      const items = [];
      while (i < lines.length) {
        const ulMatch = lines[i].match(UL_RE);
        if (!ulMatch || HR_RE.test(lines[i])) break;
        items.push(`<li>${formatInline(ulMatch[1])}</li>`);
        i += 1;
      }
      blocks.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // 7. Ordered list (1. item)
    if (OL_RE.test(line)) {
      const items = [];
      while (i < lines.length) {
        const olMatch = lines[i].match(OL_RE);
        if (!olMatch) break;
        items.push(`<li>${formatInline(olMatch[1])}</li>`);
        i += 1;
      }
      blocks.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // 8. Paragraph (single newlines inside a paragraph become <br>)
    const paraLines = [];
    while (i < lines.length && !startsBlock(lines, i)) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    if (paraLines.length > 0) {
      const formatted = formatInline(paraLines.join('\n')).replace(/\n/g, '<br>');
      blocks.push(`<p>${formatted}</p>`);
    }
  }

  return blocks.join('\n');
}

/**
 * Renders a Markdown string into XSS-safe HTML.
 * Escapes all raw HTML first before parsing Markdown blocks and inline tokens.
 * @param {string} text
 * @returns {string}
 */
export function renderMarkdown(text) {
  if (typeof text !== 'string' || !text.trim()) {
    return '';
  }

  const normalized = text
    .replace(NULL_BYTE_RE, '')
    .replace(/\r\n?/g, '\n');

  const escaped = escapeHtml(normalized);
  const lines = escaped.split('\n');

  return renderBlocks(lines);
}
