/**
 * ShopIQ Sales & CSV Import View Controller
 * Connects #view-sales to GET /api/sales, POST /api/sales/daily, and POST /api/sales/import-batch.
 */

import { applyTranslations, getLocale, onLocaleChange, t } from '../i18n.js';

function getSampleCsv3Days(locale = getLocale()) {
  if (locale === 'en') {
    return `date,product,quantity,total
2026-11-12,Spiced Hot Chocolate,38,247.00
2026-11-13,Liege Waffle,45,225.00
2026-11-14,Spiced Hot Cider,32,166.40`;
  }
  return `date,produit,quantite,total
2026-11-12,Chocolat Chaud Épicé,38,247.00
2026-11-13,Gaufre de Liège,45,225.00
2026-11-14,Cidre Chaud aux Épices,32,166.40`;
}

function getTodayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Escape a single CSV cell per RFC-4180.
 * @param {unknown} value
 * @returns {string}
 */
function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Build a local CSV template from catalog products when the API endpoint is unavailable.
 * @param {Array<{ name?: string }>} products
 * @param {string} locale
 * @param {string} dateStr
 * @returns {string}
 */
function buildLocalSalesCsvTemplate(products, locale, dateStr) {
  const header = locale === 'en' ? 'date,product,quantity,total' : 'date,produit,quantite,total';
  const list = Array.isArray(products) ? products : [];
  const rows = list.map((p) => `${dateStr},${escapeCsvCell(p?.name ?? '')},0,0.00`);
  return rows.length > 0 ? `${header}\n${rows.join('\n')}\n` : `${header}\n`;
}

function countCsvDataRows(csvText) {
  const lines = String(csvText ?? '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return Math.max(0, lines.length - 1);
}

/**
 * Trigger a browser file download for CSV text, safely skipping DOM download if Blob/URL APIs are unavailable.
 * @param {string} csvText
 * @param {string} filename
 * @returns {boolean}
 */
function triggerCsvDownload(csvText, filename) {
  const BlobCtor = typeof Blob !== 'undefined' ? Blob : globalThis.window?.Blob;
  const UrlApi = typeof URL !== 'undefined' ? URL : globalThis.window?.URL;
  if (
    typeof BlobCtor !== 'function' ||
    typeof UrlApi?.createObjectURL !== 'function' ||
    typeof document?.createElement !== 'function'
  ) {
    return false;
  }

  const blob = new BlobCtor([csvText], { type: 'text/csv;charset=utf-8' });
  const objectUrl = UrlApi.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    if (anchor.style) {
      anchor.style.display = 'none';
    }
    document.body?.appendChild?.(anchor);
    anchor.click?.();
    anchor.remove?.();
  } finally {
    if (typeof UrlApi.revokeObjectURL === 'function') {
      UrlApi.revokeObjectURL(objectUrl);
    }
  }
  return true;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Replace element HTML cleanly in both browser DOM and MockDOM.
 * Clearing textContent first ensures MockDOM drops previous childNodes before re-parsing.
 * @param {Element | null} el
 * @param {string} html
 */
function setHtml(el, html) {
  if (!el) return;
  el.textContent = '';
  el.innerHTML = html;
}

function normalizeHeader(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]/g, '');
}

function splitCsvLine(line, delimiter) {
  const cells = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function detectDelimiter(headerLine) {
  const semiCount = (headerLine.match(/;/g) || []).length;
  const commaCount = (headerLine.match(/,/g) || []).length;
  return semiCount > commaCount ? ';' : ',';
}

function computeDayOfWeek(dateStr) {
  const parsed = new Date(`${String(dateStr).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? 0 : parsed.getUTCDay();
}

/**
 * Parse comma- or semicolon-delimited CSV sales text into API batch records.
 * Expected columns: date, produit, quantite, total (with English aliases supported).
 * @param {string} csvText
 * @returns {Array<{ date: string, day_of_week: number, product_name: string, quantity: number, revenue: number }>}
 */
export function parseCsvSalesText(csvText) {
  const raw = String(csvText ?? '').replace(/^\uFEFF/, '').trim();
  if (!raw) {
    throw new Error(t('sales.errCsvEmpty'));
  }

  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) {
    throw new Error(t('sales.errCsvMinRows'));
  }

  const delimiter = detectDelimiter(lines[0]);
  const headers = splitCsvLine(lines[0], delimiter).map(normalizeHeader);

  const findCol = (aliases) => headers.findIndex((h) => aliases.includes(h));
  const dateIdx = findCol(['date', 'jour']);
  const productIdx = findCol(['produit', 'product', 'product_name', 'productname', 'article', 'nom']);
  const quantityIdx = findCol(['quantite', 'qty', 'quantity', 'qte']);
  const revenueIdx = findCol(['total', 'revenue', 'ca', 'montant', 'amount', 'total_revenue']);

  if (dateIdx === -1 || productIdx === -1 || quantityIdx === -1 || revenueIdx === -1) {
    throw new Error(t('sales.errCsvHeaders'));
  }

  const records = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cells = splitCsvLine(lines[i], delimiter);
    const date = String(cells[dateIdx] ?? '').trim();
    const productName = String(cells[productIdx] ?? '').trim();
    const quantityRaw = String(cells[quantityIdx] ?? '').replace(',', '.').trim();
    const revenueRaw = String(cells[revenueIdx] ?? '').replace(',', '.').trim();

    if (!date || !productName) {
      throw new Error(
        getLocale() === 'en'
          ? `Invalid CSV row ${i + 1}: date and product are required.`
          : `Ligne CSV ${i + 1} invalide : date et produit requis.`
      );
    }

    const quantity = Number.parseInt(quantityRaw, 10);
    const revenue = Number.parseFloat(revenueRaw);
    if (!Number.isFinite(quantity) || !Number.isFinite(revenue)) {
      throw new Error(
        getLocale() === 'en'
          ? `Invalid CSV row ${i + 1}: numeric quantity and total expected.`
          : `Ligne CSV ${i + 1} invalide : quantité ou total numérique attendu.`
      );
    }

    records.push({
      date,
      day_of_week: computeDayOfWeek(date),
      product_name: productName,
      quantity,
      revenue,
    });
  }

  return records;
}

function resolveEntrySource(rawSource, isDeclaredFallback) {
  if (!rawSource) {
    return isDeclaredFallback ? t('sales.sourceDeclared') : t('sales.sourceCsv');
  }
  const normalized = String(rawSource).trim().toLowerCase();
  if (normalized === 'déclaré' || normalized === 'declare' || normalized === 'logged' || normalized === 'daily') {
    return t('sales.sourceDeclared');
  }
  if (normalized === 'csv') {
    return t('sales.sourceCsv');
  }
  return String(rawSource);
}

function normalizeSalesEntries(rawSales) {
  if (Array.isArray(rawSales)) {
    return rawSales.map((entry) => {
      const note = entry.context_notes || entry.note || '';
      const hasTx = entry.transaction_count !== undefined;
      const subtitle = hasTx
        ? `${t('sales.ticketsCount', { count: entry.transaction_count })}${note ? ` · ${note}` : ''}`
        : entry.quantity !== undefined
          ? `${t('common.unitsShort', { count: entry.quantity })}${note ? ` · ${note}` : ''}`
          : note;

      return {
        date: entry.date || '',
        title: entry.star_product || entry.star || entry.product_name || t('sales.globalSalesLabel'),
        amount: Number(entry.total_revenue ?? entry.revenue ?? entry.amount ?? 0),
        subtitle,
        source: resolveEntrySource(entry.source, hasTx),
      };
    });
  }

  if (rawSales && typeof rawSales === 'object') {
    const daily = Array.isArray(rawSales.daily)
      ? rawSales.daily.map((d) => ({
          date: d.date || '',
          title: d.star_product || t('sales.globalSalesLabel'),
          amount: Number(d.total_revenue ?? 0),
          subtitle: `${t('sales.ticketsCount', { count: d.transaction_count ?? 0 })}${d.context_notes ? ` · ${d.context_notes}` : ''}`,
          source: t('sales.sourceDeclared'),
        }))
      : [];

    const history = Array.isArray(rawSales.history)
      ? rawSales.history.map((h) => ({
          date: h.date || '',
          title: h.product_name || t('sales.csvItemFallback'),
          amount: Number(h.revenue ?? 0),
          subtitle: t('common.unitsShort', { count: h.quantity ?? 0 }),
          source: t('sales.sourceCsv'),
        }))
      : [];

    return [...daily, ...history].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }

  return [];
}

function buildSalesTemplate() {
  return `
    <div class="view-header">
      <div>
        <p class="view-kicker" data-i18n="sales.kicker">${escapeHtml(t('sales.kicker'))}</p>
        <h1 class="view-title" data-i18n="sales.title">${escapeHtml(t('sales.title'))}</h1>
      </div>
    </div>

    <div class="two-col-grid">
      <article class="card panel-card">
        <div class="panel-head">
          <div>
            <h2 data-i18n="sales.dailyTitle">${escapeHtml(t('sales.dailyTitle'))}</h2>
            <p class="panel-sub" data-i18n="sales.dailySub">${escapeHtml(t('sales.dailySub'))}</p>
          </div>
        </div>

        <form id="dailySaleForm" style="display: flex; flex-direction: column; gap: 14px;">
          <div class="two-col-grid" style="gap: 12px;">
            <div>
              <label class="field-label" for="saleDateInput" data-i18n="sales.dateLabel">${escapeHtml(t('sales.dateLabel'))}</label>
              <input class="field-input" type="date" id="saleDateInput" name="date" value="" required>
            </div>
            <div>
              <label class="field-label" for="saleAmountInput" data-i18n="sales.revenueLabel">${escapeHtml(t('sales.revenueLabel'))}</label>
              <input class="field-input tabular" type="number" step="0.01" id="saleAmountInput" name="total_revenue" data-i18n-placeholder="sales.revenuePlaceholder" placeholder="${escapeHtml(t('sales.revenuePlaceholder'))}" required>
            </div>
          </div>

          <div class="two-col-grid" style="gap: 12px;">
            <div>
              <label class="field-label" for="saleTxInput" data-i18n="sales.txLabel">${escapeHtml(t('sales.txLabel'))}</label>
              <input class="field-input tabular" type="number" id="saleTxInput" name="transaction_count" data-i18n-placeholder="sales.txPlaceholder" placeholder="${escapeHtml(t('sales.txPlaceholder'))}">
            </div>
            <div>
              <label class="field-label" for="saleStarSelect" data-i18n="sales.starLabel">${escapeHtml(t('sales.starLabel'))}</label>
              <select class="field-select" id="saleStarSelect" name="star_product"></select>
            </div>
          </div>

          <div>
            <label class="field-label" for="saleNoteInput" data-i18n="sales.noteLabel">${escapeHtml(t('sales.noteLabel'))}</label>
            <textarea class="field-textarea" id="saleNoteInput" name="context_notes" rows="2" data-i18n-placeholder="sales.notePlaceholder" placeholder="${escapeHtml(t('sales.notePlaceholder'))}"></textarea>
          </div>

          <button type="submit" class="btn btn-primary" data-i18n="sales.saveDailyBtn">${escapeHtml(t('sales.saveDailyBtn'))}</button>
        </form>
      </article>

      <div style="display: flex; flex-direction: column; gap: 20px;">
        <article class="card panel-card">
          <div class="panel-head">
            <div>
              <h2 data-i18n="sales.csvTitle">${escapeHtml(t('sales.csvTitle'))}</h2>
              <p class="panel-sub" data-i18n="sales.csvSub">${escapeHtml(t('sales.csvSub'))}</p>
            </div>
          </div>

          <form id="csvImportForm" style="display: flex; flex-direction: column; gap: 12px;">
            <input type="file" id="csvFileInput" name="csvFile" accept=".csv,text/csv" class="is-hidden">
            <div class="csv-dropzone" id="csvDropzone" tabindex="0" role="button" data-i18n-aria="sales.csvDropzoneAria" aria-label="${escapeHtml(t('sales.csvDropzoneAria'))}">
              <strong style="display: block; margin-bottom: 4px;" data-i18n="sales.csvDropzoneTitle">${escapeHtml(t('sales.csvDropzoneTitle'))}</strong>
              <span style="font-size: 12.5px; color: var(--text-muted);" data-i18n="sales.csvDropzoneSub">${escapeHtml(t('sales.csvDropzoneSub'))}</span>
            </div>

            <div>
              <label class="field-label" for="csvPasteInput" data-i18n="sales.csvPasteLabel">${escapeHtml(t('sales.csvPasteLabel'))}</label>
              <textarea class="field-textarea" id="csvPasteInput" name="csv" rows="3" data-i18n-placeholder="sales.csvPastePlaceholder" placeholder="${escapeHtml(t('sales.csvPastePlaceholder'))}"></textarea>
            </div>

            <div style="display: flex; justify-content: flex-end; gap: 10px; flex-wrap: wrap;">
              <button type="button" class="btn btn-secondary btn-sm" id="downloadCsvTemplateBtn" data-action="download-csv-template" data-i18n="sales.csvDownloadTemplateBtn">${escapeHtml(t('sales.csvDownloadTemplateBtn'))}</button>
              <button type="button" class="btn btn-secondary btn-sm" id="loadSampleCsvBtn" data-i18n="sales.csvSimulateBtn">${escapeHtml(t('sales.csvSimulateBtn'))}</button>
              <button type="submit" class="btn btn-primary btn-sm" id="importCsvBtn" data-action="import-csv" data-i18n="sales.csvImportBtn">${escapeHtml(t('sales.csvImportBtn'))}</button>
            </div>
          </form>
        </article>

        <article class="card panel-card">
          <div class="panel-head">
            <h3 data-i18n="sales.historyTitle">${escapeHtml(t('sales.historyTitle'))}</h3>
            <span class="pill-badge pill-marine tabular" id="salesCountBadge">${escapeHtml(t('sales.countZero'))}</span>
          </div>
          <div class="sales-history-list" id="salesHistoryList"></div>
        </article>
      </div>
    </div>
  `;
}

/**
 * Mount the Sales & CSV Import view inside `container`.
 * @param {HTMLElement} container
 * @param {{ api: any, getState?: () => any, refreshData?: () => Promise<void>, showToast?: (msg: string, type?: string) => void }} ctx
 * @returns {{ refresh: () => Promise<void>, destroy: () => void }}
 */
export function mountSalesView(container, ctx) {
  if (typeof container.__shopiqSalesCleanup === 'function') {
    container.__shopiqSalesCleanup();
  }

  const initialState = ctx?.getState?.() || {};
  const state = {
    products: Array.isArray(initialState.products) ? [...initialState.products] : [],
    sales: initialState.sales ?? [],
  };

  setHtml(container, buildSalesTemplate());

  const dailyForm = container.querySelector('#dailySaleForm');
  const starSelect = container.querySelector('#saleStarSelect');
  const countBadge = container.querySelector('#salesCountBadge');
  const historyList = container.querySelector('#salesHistoryList');

  const csvForm = container.querySelector('#csvImportForm');
  const csvDropzone = container.querySelector('#csvDropzone');
  const csvFileInput = container.querySelector('#csvFileInput');
  const csvTextarea = container.querySelector('#csvPasteInput');
  const downloadCsvTemplateBtn = container.querySelector('#downloadCsvTemplateBtn');
  const loadSampleCsvBtn = container.querySelector('#loadSampleCsvBtn');
  const importCsvBtn = container.querySelector('#importCsvBtn');

  function renderStarProductOptions() {
    if (!starSelect) return;
    const latestProducts = ctx?.getState?.()?.products;
    if (Array.isArray(latestProducts)) {
      state.products = latestProducts;
    }

    const currentValue = starSelect.value;
    setHtml(
      starSelect,
      `<option value="">${escapeHtml(t('sales.starPlaceholder'))}</option>` +
        state.products
          .map((p) => `<option value="${escapeHtml(p.name)}">${escapeHtml(p.name)}</option>`)
          .join('')
    );
    if (currentValue) {
      starSelect.value = currentValue;
    }
  }

  function renderSalesHistory() {
    const entries = normalizeSalesEntries(state.sales);

    if (countBadge) {
      countBadge.textContent =
        entries.length === 0
          ? t('sales.countZero')
          : entries.length === 1
            ? t('sales.countOne', { count: 1 })
            : t('sales.countMany', { count: entries.length });
    }

    if (!historyList) return;
    if (entries.length === 0) {
      setHtml(
        historyList,
        `<p style="color: var(--text-muted); font-size: 13px; margin: 0;">${escapeHtml(t('sales.historyEmpty'))}</p>`
      );
      return;
    }

    setHtml(
      historyList,
      entries
        .map(
          (entry) => `
            <div class="sale-item-row">
              <div>
                <strong>${escapeHtml(entry.date)}</strong> · <span>${escapeHtml(entry.title)}</span>
                <div style="font-size: 12px; color: var(--text-muted);">${escapeHtml(entry.subtitle)}</div>
              </div>
              <div style="text-align: right;">
                <strong class="tabular">$${entry.amount.toFixed(2)}</strong>
                <div style="font-size: 11px; color: var(--color-patine-deep);">${escapeHtml(entry.source)}</div>
              </div>
            </div>
          `
        )
        .join('')
    );
  }

  async function refresh() {
    if (ctx?.api?.getSales) {
      try {
        const fetched = await ctx.api.getSales();
        if (fetched !== null && fetched !== undefined) {
          state.sales = fetched;
        }
      } catch (err) {
        ctx?.showToast?.(err?.message || t('sales.toastLoadError'), 'error');
      }
    } else if (ctx?.getState?.()?.sales !== undefined) {
      state.sales = ctx.getState().sales;
    }
    renderStarProductOptions();
    renderSalesHistory();
  }

  async function importCsvText(csvText, sourceLabel = 'CSV') {
    const records = parseCsvSalesText(csvText);
    const result = await ctx.api.importSalesBatch(records);
    const importedCount = Number(result?.count ?? result?.imported ?? records.length);

    if (csvTextarea) csvTextarea.value = '';
    if (csvFileInput) csvFileInput.value = '';

    await refresh();
    await ctx?.refreshData?.();

    let toastMessage;
    if (typeof result?.applied_count !== 'number') {
      toastMessage = t('sales.toastImported', { count: importedCount, source: sourceLabel });
    } else if (Array.isArray(result.ignored_products) && result.ignored_products.length > 0) {
      toastMessage = t('sales.toastImportedWithIgnored', {
        count: importedCount,
        applied: result.applied_count,
        ignored: result.ignored_products.length,
      });
    } else {
      toastMessage = t('sales.toastImportedWithStock', {
        count: importedCount,
        applied: result.applied_count,
      });
    }

    ctx?.showToast?.(toastMessage, 'success');
  }

  async function handleCsvSubmit() {
    try {
      let text = String(csvTextarea?.value ?? '').trim();
      if (!text && csvFileInput?.files?.[0] && typeof csvFileInput.files[0].text === 'function') {
        text = await csvFileInput.files[0].text();
      }
      await importCsvText(text, 'CSV');
    } catch (err) {
      ctx?.showToast?.(err?.message || t('sales.toastCsvError'), 'error');
    }
  }

  dailyForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const dateInput = dailyForm.querySelector('[name="date"]');
    const revenueInput = dailyForm.querySelector('[name="total_revenue"]');
    const txInput = dailyForm.querySelector('[name="transaction_count"]');
    const noteInput = dailyForm.querySelector('[name="context_notes"]');

    const date = String(dateInput?.value ?? '').trim();
    const revenueRaw = String(revenueInput?.value ?? '').trim();
    const totalRevenue = revenueRaw === '' ? NaN : parseFloat(revenueRaw);
    if (!date || !Number.isFinite(totalRevenue) || totalRevenue < 0) {
      ctx?.showToast?.(t('sales.toastDailyRequired'), 'error');
      return;
    }

    const parsedTx = parseInt(String(txInput?.value ?? '0'), 10);
    const payload = {
      date,
      total_revenue: totalRevenue,
      transaction_count: Number.isFinite(parsedTx) && parsedTx >= 0 ? parsedTx : 0,
      star_product: String(starSelect?.value || ''),
      context_notes: String(noteInput?.value || '').trim(),
    };

    try {
      await ctx.api.createDailySale(payload);
      if (revenueInput) revenueInput.value = '';
      if (txInput) txInput.value = '';
      if (noteInput) noteInput.value = '';
      await refresh();
      await ctx?.refreshData?.();
      ctx?.showToast?.(
        t('sales.toastDailySaved', { date, amount: totalRevenue.toFixed(2) }),
        'success'
      );
    } catch (err) {
      ctx?.showToast?.(err?.message || t('sales.toastDailyError'), 'error');
    }
  });

  csvDropzone?.addEventListener('click', () => {
    csvFileInput?.click?.();
  });
  csvDropzone?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      csvFileInput?.click?.();
    }
  });

  csvFileInput?.addEventListener('change', async (event) => {
    const file = event.target?.files?.[0];
    if (!file) return;
    try {
      const text = typeof file.text === 'function' ? await file.text() : '';
      await importCsvText(text, file.name || 'CSV');
    } catch (err) {
      ctx?.showToast?.(err?.message || t('sales.toastFileError'), 'error');
    }
  });

  importCsvBtn?.addEventListener('click', (event) => {
    event.preventDefault();
    void handleCsvSubmit();
  });

  csvForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    void handleCsvSubmit();
  });

  downloadCsvTemplateBtn?.addEventListener('click', async () => {
    const locale = getLocale();
    const today = getTodayIsoDate();
    try {
      let csvText;
      if (typeof ctx?.api?.getSalesCsvTemplate === 'function') {
        csvText = await ctx.api.getSalesCsvTemplate(locale);
      } else {
        const latestProducts = ctx?.getState?.()?.products;
        const products = Array.isArray(latestProducts) ? latestProducts : state.products;
        csvText = buildLocalSalesCsvTemplate(products, locale, today);
      }

      if (typeof csvText !== 'string' || csvText.trim().length === 0) {
        throw new Error('Empty CSV template');
      }

      const filename =
        locale === 'en' ? `sales-template-${today}.csv` : `ventes-template-${today}.csv`;
      triggerCsvDownload(csvText, filename);

      const productCount = countCsvDataRows(csvText);
      ctx?.showToast?.(
        t('sales.toastTemplateDownloaded', { count: productCount }, locale),
        'success'
      );
    } catch (_err) {
      ctx?.showToast?.(t('sales.toastTemplateError', undefined, locale), 'error');
    }
  });

  loadSampleCsvBtn?.addEventListener('click', async () => {
    try {
      await importCsvText(getSampleCsv3Days(getLocale()), 'CSV');
    } catch (err) {
      ctx?.showToast?.(err?.message || t('sales.toastSampleError'), 'error');
    }
  });

  const unsubscribeLocale = onLocaleChange((nextLocale) => {
    applyTranslations(container, nextLocale);
    renderStarProductOptions();
    renderSalesHistory();
  });

  container.__shopiqSalesCleanup = unsubscribeLocale;

  renderStarProductOptions();
  renderSalesHistory();
  void refresh();

  return {
    refresh,
    destroy() {
      unsubscribeLocale();
    },
  };
}
