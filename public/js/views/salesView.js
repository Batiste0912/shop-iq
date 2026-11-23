/**
 * ShopIQ Sales & CSV Import View Controller
 * Connects #view-sales to GET /api/sales, POST /api/sales/daily, and POST /api/sales/import-batch.
 */

const SAMPLE_CSV_3_DAYS = `date,produit,quantite,total
2026-11-12,Chocolat Chaud Épicé,38,247.00
2026-11-13,Gaufre de Liège,45,225.00
2026-11-14,Cidre Chaud aux Épices,32,166.40`;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
    throw new Error('Le contenu CSV est vide.');
  }

  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) {
    throw new Error('Le CSV doit contenir une ligne d’en-tête et au moins une ligne de données.');
  }

  const delimiter = detectDelimiter(lines[0]);
  const headers = splitCsvLine(lines[0], delimiter).map(normalizeHeader);

  const findCol = (aliases) => headers.findIndex((h) => aliases.includes(h));
  const dateIdx = findCol(['date', 'jour']);
  const productIdx = findCol(['produit', 'product', 'product_name', 'productname', 'article', 'nom']);
  const quantityIdx = findCol(['quantite', 'qty', 'quantity', 'qte']);
  const revenueIdx = findCol(['total', 'revenue', 'ca', 'montant', 'amount', 'total_revenue']);

  if (dateIdx === -1 || productIdx === -1 || quantityIdx === -1 || revenueIdx === -1) {
    throw new Error('Colonnes CSV invalides. En-têtes attendus : date, produit, quantite, total.');
  }

  const records = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cells = splitCsvLine(lines[i], delimiter);
    const date = String(cells[dateIdx] ?? '').trim();
    const productName = String(cells[productIdx] ?? '').trim();
    const quantityRaw = String(cells[quantityIdx] ?? '').replace(',', '.').trim();
    const revenueRaw = String(cells[revenueIdx] ?? '').replace(',', '.').trim();

    if (!date || !productName) {
      throw new Error(`Ligne CSV ${i + 1} invalide : date et produit requis.`);
    }

    const quantity = Number.parseInt(quantityRaw, 10);
    const revenue = Number.parseFloat(revenueRaw);
    if (!Number.isFinite(quantity) || !Number.isFinite(revenue)) {
      throw new Error(`Ligne CSV ${i + 1} invalide : quantité ou total numérique attendu.`);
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

function normalizeSalesEntries(rawSales) {
  if (Array.isArray(rawSales)) {
    return rawSales.map((entry) => ({
      date: entry.date || '',
      title: entry.star_product || entry.star || entry.product_name || 'Ventes globales',
      amount: Number(entry.total_revenue ?? entry.revenue ?? entry.amount ?? 0),
      subtitle:
        entry.transaction_count !== undefined
          ? `${entry.transaction_count} tickets${entry.context_notes ? ` · ${entry.context_notes}` : ''}`
          : entry.quantity !== undefined
            ? `${entry.quantity} u.${entry.context_notes ? ` · ${entry.context_notes}` : ''}`
            : entry.context_notes || entry.note || '',
      source: entry.source || (entry.transaction_count !== undefined ? 'Déclaré' : 'CSV'),
    }));
  }

  if (rawSales && typeof rawSales === 'object') {
    const daily = Array.isArray(rawSales.daily)
      ? rawSales.daily.map((d) => ({
          date: d.date || '',
          title: d.star_product || 'Ventes globales',
          amount: Number(d.total_revenue ?? 0),
          subtitle: `${d.transaction_count ?? 0} tickets${d.context_notes ? ` · ${d.context_notes}` : ''}`,
          source: 'Déclaré',
        }))
      : [];

    const history = Array.isArray(rawSales.history)
      ? rawSales.history.map((h) => ({
          date: h.date || '',
          title: h.product_name || 'Article CSV',
          amount: Number(h.revenue ?? 0),
          subtitle: `${h.quantity ?? 0} u.`,
          source: 'CSV',
        }))
      : [];

    return [...daily, ...history].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }

  return [];
}

function buildSalesTemplate(defaultDate) {
  return `
    <div class="view-header">
      <div>
        <p class="view-kicker">Suivi du chiffre quotidien</p>
        <h1 class="view-title">Ventes &amp; Import CSV</h1>
      </div>
    </div>

    <div class="two-col-grid">
      <article class="card panel-card">
        <div class="panel-head">
          <div>
            <h2>Déclarer la journée</h2>
            <p class="panel-sub">Enregistrez votre caisse du soir en 30 secondes</p>
          </div>
        </div>

        <form id="dailySaleForm" style="display: flex; flex-direction: column; gap: 14px;">
          <div class="two-col-grid" style="gap: 12px;">
            <div>
              <label class="field-label" for="saleDateInput">Date *</label>
              <input class="field-input" type="date" id="saleDateInput" name="date" value="${escapeHtml(defaultDate)}" required>
            </div>
            <div>
              <label class="field-label" for="saleAmountInput">Chiffre d'affaires ($) *</label>
              <input class="field-input tabular" type="number" step="0.01" id="saleAmountInput" name="total_revenue" placeholder="850.00" required>
            </div>
          </div>

          <div class="two-col-grid" style="gap: 12px;">
            <div>
              <label class="field-label" for="saleTxInput">Nombre de tickets</label>
              <input class="field-input tabular" type="number" id="saleTxInput" name="transaction_count" placeholder="64">
            </div>
            <div>
              <label class="field-label" for="saleStarSelect">Produit vedette</label>
              <select class="field-select" id="saleStarSelect" name="star_product"></select>
            </div>
          </div>

          <div>
            <label class="field-label" for="saleNoteInput">Note terrain (facultatif)</label>
            <textarea class="field-textarea" id="saleNoteInput" name="context_notes" rows="2" placeholder="Ex : Fort passage entre 17h et 19h avant le match..."></textarea>
          </div>

          <button type="submit" class="btn btn-primary">Enregistrer la journée</button>
        </form>
      </article>

      <div style="display: flex; flex-direction: column; gap: 20px;">
        <article class="card panel-card">
          <div class="panel-head">
            <div>
              <h2>Importer un historique CSV</h2>
              <p class="panel-sub">Colonnes attendues : date, produit, quantite, total</p>
            </div>
          </div>

          <form id="csvImportForm" style="display: flex; flex-direction: column; gap: 12px;">
            <input type="file" id="csvFileInput" name="csvFile" accept=".csv,text/csv" class="is-hidden">
            <div class="csv-dropzone" id="csvDropzone" tabindex="0" role="button" aria-label="Déposer ou choisir un fichier CSV">
              <strong style="display: block; margin-bottom: 4px;">Cliquez ou glissez un fichier .CSV</strong>
              <span style="font-size: 12.5px; color: var(--text-muted);">Vos ventes passées calibrent automatiquement la courbe horaire</span>
            </div>

            <div>
              <label class="field-label" for="csvPasteInput">Ou coller un extrait CSV</label>
              <textarea class="field-textarea" id="csvPasteInput" name="csv" rows="3" placeholder="date,produit,quantite,total"></textarea>
            </div>

            <div style="display: flex; justify-content: flex-end; gap: 10px; flex-wrap: wrap;">
              <button type="button" class="btn btn-secondary btn-sm" id="loadSampleCsvBtn">Simuler un import CSV (3 jours)</button>
              <button type="submit" class="btn btn-primary btn-sm" id="importCsvBtn" data-action="import-csv">Importer CSV</button>
            </div>
          </form>
        </article>

        <article class="card panel-card">
          <div class="panel-head">
            <h3>Historique enregistré</h3>
            <span class="pill-badge pill-marine tabular" id="salesCountBadge">0 entrée</span>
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
 * @returns {{ refresh: () => Promise<void> }}
 */
export function mountSalesView(container, ctx) {
  const initialState = ctx?.getState?.() || {};
  const state = {
    products: Array.isArray(initialState.products) ? [...initialState.products] : [],
    sales: initialState.sales ?? [],
  };

  const todayIso = new Date().toISOString().slice(0, 10);
  container.innerHTML = buildSalesTemplate(todayIso);

  const dailyForm = container.querySelector('#dailySaleForm');
  const starSelect = container.querySelector('#saleStarSelect');
  const countBadge = container.querySelector('#salesCountBadge');
  const historyList = container.querySelector('#salesHistoryList');

  const csvForm = container.querySelector('#csvImportForm');
  const csvDropzone = container.querySelector('#csvDropzone');
  const csvFileInput = container.querySelector('#csvFileInput');
  const csvTextarea = container.querySelector('#csvPasteInput');
  const loadSampleCsvBtn = container.querySelector('#loadSampleCsvBtn');

  function renderStarProductOptions() {
    if (!starSelect) return;
    const latestProducts = ctx?.getState?.()?.products;
    if (Array.isArray(latestProducts) && latestProducts.length > 0) {
      state.products = latestProducts;
    }

    const currentValue = starSelect.value;
    starSelect.innerHTML =
      '<option value="">Choisir un produit...</option>' +
      state.products
        .map((p) => `<option value="${escapeHtml(p.name)}">${escapeHtml(p.name)}</option>`)
        .join('');
    if (currentValue) {
      starSelect.value = currentValue;
    }
  }

  function renderSalesHistory() {
    const entries = normalizeSalesEntries(state.sales);

    if (countBadge) {
      countBadge.textContent = `${entries.length} entrée${entries.length > 1 ? 's' : ''}`;
    }

    if (!historyList) return;
    if (entries.length === 0) {
      historyList.innerHTML =
        '<p style="color: var(--text-muted); font-size: 13px; margin: 0;">Aucune vente enregistrée pour le moment.</p>';
      return;
    }

    historyList.innerHTML = entries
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
      .join('');
  }

  async function refresh() {
    if (ctx?.api?.getSales) {
      try {
        const fetched = await ctx.api.getSales();
        if (fetched !== null && fetched !== undefined) {
          state.sales = fetched;
        }
      } catch (err) {
        ctx?.showToast?.(err?.message || 'Impossible de charger les ventes.', 'error');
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
    ctx?.showToast?.(`${importedCount} ligne(s) importée(s) (${sourceLabel}).`, 'success');
  }

  dailyForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const dateInput = dailyForm.querySelector('[name="date"]');
    const revenueInput = dailyForm.querySelector('[name="total_revenue"]');
    const txInput = dailyForm.querySelector('[name="transaction_count"]');
    const noteInput = dailyForm.querySelector('[name="context_notes"]');

    const date = String(dateInput?.value ?? '').trim();
    const totalRevenue = parseFloat(String(revenueInput?.value ?? ''));
    if (!date || Number.isNaN(totalRevenue)) {
      ctx?.showToast?.('Date et chiffre d’affaires requis.', 'error');
      return;
    }

    const payload = {
      date,
      total_revenue: totalRevenue,
      transaction_count: parseInt(String(txInput?.value || '0'), 10) || 0,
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
      ctx?.showToast?.(`Journée du ${date} enregistrée ($${totalRevenue.toFixed(2)}).`, 'success');
    } catch (err) {
      ctx?.showToast?.(err?.message || "Erreur lors de l'enregistrement de la journée.", 'error');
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
      await importCsvText(text, file.name || 'fichier CSV');
    } catch (err) {
      ctx?.showToast?.(err?.message || 'Erreur lors de l’import du fichier CSV.', 'error');
    }
  });

  csvForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      let text = String(csvTextarea?.value ?? '').trim();
      if (!text && csvFileInput?.files?.[0] && typeof csvFileInput.files[0].text === 'function') {
        text = await csvFileInput.files[0].text();
      }
      await importCsvText(text, 'saisie CSV');
    } catch (err) {
      ctx?.showToast?.(err?.message || 'Erreur lors de l’import CSV.', 'error');
    }
  });

  loadSampleCsvBtn?.addEventListener('click', async () => {
    try {
      await importCsvText(SAMPLE_CSV_3_DAYS, 'exemple 3 jours');
    } catch (err) {
      ctx?.showToast?.(err?.message || 'Erreur lors de l’import exemple.', 'error');
    }
  });

  renderStarProductOptions();
  renderSalesHistory();
  void refresh();

  return { refresh };
}
