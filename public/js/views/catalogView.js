/**
 * ShopIQ Catalog & Inventory View Controller
 * Connects #view-products & #productModal to GET/POST/PATCH/DELETE /api/products.
 */

import { applyTranslations, onLocaleChange, t, translateCategory } from '../i18n.js';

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

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const target = new Date(`${String(dateStr).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(target.getTime())) return null;
  const todayIso = new Date().toISOString().slice(0, 10);
  const today = new Date(`${todayIso}T00:00:00Z`);
  return Math.ceil((target.getTime() - today.getTime()) / 86_400_000);
}

function isPerishable(product) {
  return Boolean(Number(product?.perishable));
}

function isExpiringSoon(product) {
  const expiry = product?.expiry_date ?? product?.expiryDate ?? null;
  const days = daysUntil(expiry);
  return isPerishable(product) && days !== null && days <= 3;
}

function isLowStock(product) {
  return Number(product?.stock ?? 0) <= Number(product?.threshold ?? 10);
}

/**
 * Filter catalog products by status filter ('all' | 'expiring' | 'low') and search query.
 * @param {Array<Record<string, any>>} products
 * @param {{ filter?: string, search?: string }} [options]
 * @returns {Array<Record<string, any>>}
 */
export function filterCatalogProducts(products, { filter = 'all', search = '' } = {}) {
  const list = Array.isArray(products) ? products : [];
  const query = String(search ?? '').trim().toLowerCase();

  return list.filter((product) => {
    const rawCategory = String(product?.category ?? '').toLowerCase();
    const localizedCategory = String(translateCategory(product?.category ?? '') ?? '').toLowerCase();
    const matchesSearch =
      !query ||
      String(product?.name ?? '').toLowerCase().includes(query) ||
      rawCategory.includes(query) ||
      localizedCategory.includes(query);

    if (!matchesSearch) return false;
    if (filter === 'expiring') return isExpiringSoon(product);
    if (filter === 'low') return isLowStock(product);
    return true;
  });
}

function buildFreshnessBadge(product) {
  if (!isPerishable(product)) {
    return `<span class="pill-badge pill-marine">${escapeHtml(t('common.nonPerishable'))}</span>`;
  }
  const expiry = product?.expiry_date ?? product?.expiryDate ?? null;
  const days = daysUntil(expiry);

  if (days !== null && days <= 1) {
    return `<span class="pill-badge pill-brique">${escapeHtml(t('common.expiryShort', { days: Math.max(0, days) }))}</span>`;
  }
  if (days !== null && days <= 3) {
    return `<span class="pill-badge pill-ocre">${escapeHtml(t('common.expiryShort', { days }))}</span>`;
  }
  return `<span class="pill-badge pill-patine">${escapeHtml(t('common.freshPrefix', { date: expiry || 'OK' }))}</span>`;
}

function buildProductRowHtml(product) {
  const id = escapeHtml(product.id);
  const price = Number(product.price ?? 0);
  const cost = Number(product.cost ?? 0);
  const stock = Number(product.stock ?? 0);
  const threshold = Number(product.threshold ?? 10);
  const unitMargin = price - cost;
  const marginPct = price > 0 ? Math.round((unitMargin / price) * 100) : 0;
  const low = isLowStock(product);
  const pctBar = Math.min(100, Math.round((stock / Math.max(1, threshold * 2.2)) * 100));
  const stockStatusLabel = low ? t('common.lowStock') : t('common.healthy');
  const stockStatusClass = low ? 'pill-brique' : 'pill-patine';

  return `
    <tr data-product-id="${id}">
      <td>
        <strong style="display: block;">${escapeHtml(product.name)}</strong>
        <span style="font-size: 12px; color: var(--text-muted);">${escapeHtml(translateCategory(product.category || ''))}</span>
      </td>
      <td>${buildFreshnessBadge(product)}</td>
      <td>
        <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
          <span class="tabular" style="font-weight: 700; color: ${low ? 'var(--color-brique)' : 'var(--text-primary)'};">${stock}</span>
          <span style="font-size: 12px; color: var(--text-muted);">/ ${escapeHtml(t('common.thresholdPrefix', { threshold }))}</span>
          <span class="pill-badge ${stockStatusClass}">${escapeHtml(stockStatusLabel)}</span>
        </div>
        <div class="stock-meter">
          <div class="stock-meter-fill" style="width: ${pctBar}%; background: ${low ? 'var(--color-brique)' : 'var(--color-patine-deep)'};"></div>
        </div>
      </td>
      <td>
        <strong class="tabular">$${price.toFixed(2)}</strong>
        <div style="font-size: 12px; color: var(--text-muted);">${escapeHtml(t('catalog.costLine', { cost: cost.toFixed(2) }))}</div>
        <div style="font-size: 12px; color: var(--color-patine-deep);">${escapeHtml(t('common.marginLine', { pct: marginPct, amount: unitMargin.toFixed(2) }))}</div>
      </td>
      <td style="text-align: right;">
        <div class="row-actions">
          <button type="button" class="mini-action-btn" data-action="edit" data-id="${id}">${escapeHtml(t('catalog.editBtn'))}</button>
          <button type="button" class="mini-action-btn" data-action="restock-one" data-delta="1" data-id="${id}">+1</button>
          <button type="button" class="mini-action-btn" data-action="restock" data-delta="10" data-id="${id}" data-restock-id="${id}">+10</button>
          <button type="button" class="mini-action-btn" data-action="delete" data-id="${id}" data-delete-id="${id}" style="color: var(--color-brique);">${escapeHtml(t('common.delete'))}</button>
        </div>
      </td>
    </tr>
  `;
}

function buildCatalogTemplate() {
  return `
    <div class="view-header">
      <div>
        <p class="view-kicker" data-i18n="catalog.kicker">${escapeHtml(t('catalog.kicker'))}</p>
        <h1 class="view-title" data-i18n="catalog.title">${escapeHtml(t('catalog.title'))}</h1>
      </div>
      <div class="view-actions">
        <button type="button" class="btn btn-primary" id="openProductModalBtn" data-action="open-add-modal" data-i18n="catalog.addBtn">${escapeHtml(t('catalog.addBtn'))}</button>
      </div>
    </div>

    <div class="kpi-grid">
      <article class="card kpi-card">
        <span class="kpi-label" data-i18n="catalog.kpiTotalLabel">${escapeHtml(t('catalog.kpiTotalLabel'))}</span>
        <strong class="kpi-value tabular" id="catTotalCount">0</strong>
      </article>
      <article class="card kpi-card">
        <span class="kpi-label" data-i18n="catalog.kpiExpiringLabel">${escapeHtml(t('catalog.kpiExpiringLabel'))}</span>
        <strong class="kpi-value tabular" style="color: var(--color-brique);" id="catExpiringCount">0</strong>
      </article>
      <article class="card kpi-card">
        <span class="kpi-label" data-i18n="catalog.kpiLowLabel">${escapeHtml(t('catalog.kpiLowLabel'))}</span>
        <strong class="kpi-value tabular" style="color: var(--color-ocre);" id="catLowCount">0</strong>
      </article>
      <article class="card kpi-card">
        <span class="kpi-label" data-i18n="catalog.kpiValueLabel">${escapeHtml(t('catalog.kpiValueLabel'))}</span>
        <div class="kpi-card-bottom">
          <strong class="kpi-value tabular" id="catStockValue">$0</strong>
          <span class="kpi-delta" style="color: var(--color-patine-deep);" id="catAvgMargin">${escapeHtml(t('common.avgMargin', { pct: 0 }))}</span>
        </div>
      </article>
    </div>

    <article class="card panel-card">
      <div class="table-toolbar">
        <div class="segmented" role="group" data-i18n-aria="catalog.filterAria" aria-label="${escapeHtml(t('catalog.filterAria'))}">
          <button type="button" class="segmented-btn is-active" data-filter="all" data-prod-filter="all" aria-pressed="true" data-i18n="catalog.filterAll">${escapeHtml(t('catalog.filterAll'))}</button>
          <button type="button" class="segmented-btn" data-filter="expiring" data-prod-filter="expiring" aria-pressed="false" data-i18n="catalog.filterExpiring">${escapeHtml(t('catalog.filterExpiring'))}</button>
          <button type="button" class="segmented-btn" data-filter="low" data-prod-filter="low" aria-pressed="false" data-i18n="catalog.filterLow">${escapeHtml(t('catalog.filterLow'))}</button>
        </div>

        <input type="search" id="catalogSearchInput" name="search" class="field-input" style="max-width: 260px;" data-i18n-placeholder="catalog.searchPlaceholder" placeholder="${escapeHtml(t('catalog.searchPlaceholder'))}">
      </div>

      <div class="table-scroll">
        <table class="shop-table">
          <thead>
            <tr>
              <th data-i18n="catalog.colProduct">${escapeHtml(t('catalog.colProduct'))}</th>
              <th data-i18n="catalog.colFreshness">${escapeHtml(t('catalog.colFreshness'))}</th>
              <th data-i18n="catalog.colStock">${escapeHtml(t('catalog.colStock'))}</th>
              <th data-i18n="catalog.colPriceMargin">${escapeHtml(t('catalog.colPriceMargin'))}</th>
              <th style="text-align: right;" data-i18n="catalog.colActions">${escapeHtml(t('catalog.colActions'))}</th>
            </tr>
          </thead>
          <tbody id="catalogTableBody"></tbody>
        </table>
      </div>
    </article>

    <div class="modal-backdrop is-hidden" id="productModal" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
      <div class="modal-sheet">
        <div class="awning-stripe"></div>
        <div class="modal-head">
          <h3 id="modalTitle" data-i18n="catalog.modalTitle">${escapeHtml(t('catalog.modalTitle'))}</h3>
          <button type="button" class="icon-square-btn" id="closeProductModalBtn" data-i18n-aria="common.close" aria-label="${escapeHtml(t('common.close'))}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>
        <form id="addProductForm" class="modal-body">
          <div>
            <label class="field-label" for="modalProdName" data-i18n="catalog.modalNameLabel">${escapeHtml(t('catalog.modalNameLabel'))}</label>
            <input class="field-input" type="text" id="modalProdName" name="name" data-i18n-placeholder="catalog.modalNamePlaceholder" placeholder="${escapeHtml(t('catalog.modalNamePlaceholder'))}" required>
          </div>

          <div class="two-col-grid" style="gap: 12px;">
            <div>
              <label class="field-label" for="modalProdCategory" data-i18n="catalog.modalCategoryLabel">${escapeHtml(t('catalog.modalCategoryLabel'))}</label>
              <select class="field-select" id="modalProdCategory" name="category">
                <option value="Boissons Chaudes" data-i18n="catalog.catHotDrinks">${escapeHtml(t('catalog.catHotDrinks'))}</option>
                <option value="Pâtisserie" data-i18n="catalog.catPastry">${escapeHtml(t('catalog.catPastry'))}</option>
                <option value="Snacks Sucrés" data-i18n="catalog.catSweetSnacks">${escapeHtml(t('catalog.catSweetSnacks'))}</option>
                <option value="Salé" data-i18n="catalog.catSavory">${escapeHtml(t('catalog.catSavory'))}</option>
                <option value="Épicerie & Cadeaux" data-i18n="catalog.catGroceryGifts">${escapeHtml(t('catalog.catGroceryGifts'))}</option>
                <option value="Merchandise" data-i18n="catalog.catMerch">${escapeHtml(t('catalog.catMerch'))}</option>
              </select>
            </div>
            <div>
              <label class="field-label" for="modalProdSensitivity" data-i18n="catalog.modalSensitivityLabel">${escapeHtml(t('catalog.modalSensitivityLabel'))}</label>
              <select class="field-select" id="modalProdSensitivity" name="sensitivity">
                <option value="Neutre" data-i18n="catalog.sensNeutral">${escapeHtml(t('catalog.sensNeutral'))}</option>
                <option value="Froid" data-i18n="catalog.sensCold">${escapeHtml(t('catalog.sensCold'))}</option>
                <option value="Chaud" data-i18n="catalog.sensHot">${escapeHtml(t('catalog.sensHot'))}</option>
                <option value="Pluie" data-i18n="catalog.sensRain">${escapeHtml(t('catalog.sensRain'))}</option>
              </select>
            </div>
          </div>

          <div class="two-col-grid" style="gap: 12px;">
            <div>
              <label class="field-label" for="modalProdStock" data-i18n="catalog.modalStockLabel">${escapeHtml(t('catalog.modalStockLabel'))}</label>
              <input class="field-input tabular" type="number" id="modalProdStock" name="stock" value="" placeholder="0" required>
            </div>
            <div>
              <label class="field-label" for="modalProdThreshold" data-i18n="catalog.modalThresholdLabel">${escapeHtml(t('catalog.modalThresholdLabel'))}</label>
              <input class="field-input tabular" type="number" id="modalProdThreshold" name="threshold" value="" placeholder="14" min="0">
            </div>
          </div>

          <div class="two-col-grid" style="gap: 12px;">
            <div>
              <label class="field-label" for="modalProdPrice" data-i18n="catalog.modalPriceLabel">${escapeHtml(t('catalog.modalPriceLabel'))}</label>
              <input class="field-input tabular" type="number" step="0.01" min="0" id="modalProdPrice" name="price" value="" placeholder="0.00" required>
            </div>
            <div>
              <label class="field-label" for="modalProdCost" data-i18n="catalog.modalCostLabel">${escapeHtml(t('catalog.modalCostLabel'))}</label>
              <input class="field-input tabular" type="number" step="0.01" min="0" id="modalProdCost" name="cost" value="" placeholder="0.00">
              <span id="modalSuggestedCostHint" class="is-hidden" data-i18n="catalog.suggestedCostHint" style="display: block; font-size: 11.5px; color: var(--text-muted); margin-top: 4px;" hidden>${escapeHtml(t('catalog.suggestedCostHint'))}</span>
            </div>
          </div>

          <div id="modalMarginPreview" class="is-hidden" style="font-size: 12.5px; color: var(--color-patine-deep); font-weight: 500;" hidden></div>

          <div class="pref-row">
            <label style="display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer;">
              <input type="checkbox" id="modalProdPerishable" name="perishable">
              <span data-i18n="catalog.modalPerishableLabel">${escapeHtml(t('catalog.modalPerishableLabel'))}</span>
            </label>
            <input class="field-input" type="date" id="modalProdExpiry" name="expiry_date" value="" disabled style="width: 154px; padding: 6px 10px;">
          </div>

          <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 6px;">
            <button type="button" class="btn btn-secondary" id="cancelProductModalBtn" data-i18n="common.cancel">${escapeHtml(t('common.cancel'))}</button>
            <button type="submit" class="btn btn-primary" id="modalSubmitBtn" data-i18n="catalog.modalSubmitBtn">${escapeHtml(t('catalog.modalSubmitBtn'))}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

/**
 * Mount the Catalog & Stock view inside `container`.
 * @param {HTMLElement} container
 * @param {{ api: any, getState?: () => any, refreshData?: () => Promise<void>, showToast?: (msg: string, type?: string) => void }} ctx
 * @returns {{ refresh: () => Promise<void>, setFilter: (filter: string) => void, destroy: () => void }}
 */
export function mountCatalogView(container, ctx) {
  if (typeof container.__shopiqCatalogCleanup === 'function') {
    container.__shopiqCatalogCleanup();
  }

  const state = {
    products: Array.isArray(ctx?.getState?.()?.products) ? [...ctx.getState().products] : [],
    filter: 'all',
    search: '',
    editingId: null,
    costManuallyEdited: false,
    isCostSuggested: false,
  };

  setHtml(container, buildCatalogTemplate());

  const totalEl = container.querySelector('#catTotalCount');
  const expiringEl = container.querySelector('#catExpiringCount');
  const lowEl = container.querySelector('#catLowCount');
  const valueEl = container.querySelector('#catStockValue');
  const marginEl = container.querySelector('#catAvgMargin');
  const tbody = container.querySelector('#catalogTableBody');
  const searchInput = container.querySelector('#catalogSearchInput');
  const filterBtns = Array.from(container.querySelectorAll('[data-filter]'));

  const modal = container.querySelector('#productModal');
  const modalTitleEl = container.querySelector('#modalTitle');
  const modalSubmitBtn = container.querySelector('#modalSubmitBtn');
  const openModalBtn = container.querySelector('#openProductModalBtn');
  const closeModalBtn = container.querySelector('#closeProductModalBtn');
  const cancelModalBtn = container.querySelector('#cancelProductModalBtn');
  const addForm = container.querySelector('#addProductForm');
  const nameInput = container.querySelector('#modalProdName');
  const categoryInput = container.querySelector('#modalProdCategory');
  const sensitivityInput = container.querySelector('#modalProdSensitivity');
  const stockInput = container.querySelector('#modalProdStock');
  const thresholdInput = container.querySelector('#modalProdThreshold');
  const priceInput = container.querySelector('#modalProdPrice');
  const costInput = container.querySelector('#modalProdCost');
  const suggestedCostHintEl = container.querySelector('#modalSuggestedCostHint');
  const marginPreviewEl = container.querySelector('#modalMarginPreview');
  const perishableCheckbox = container.querySelector('#modalProdPerishable');
  const expiryInput = container.querySelector('#modalProdExpiry');

  function syncFilterButtons() {
    for (const btn of filterBtns) {
      const active = btn.getAttribute('data-filter') === state.filter;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  function renderCatalog() {
    const products = state.products;
    const totalCount = products.length;
    const expiringCount = products.filter(isExpiringSoon).length;
    const lowCount = products.filter(isLowStock).length;
    const totalValue = products.reduce(
      (sum, p) => sum + Number(p.stock ?? 0) * Number(p.price ?? 0),
      0
    );
    const totalCost = products.reduce(
      (sum, p) => sum + Number(p.stock ?? 0) * Number(p.cost ?? 0),
      0
    );
    const avgMargin = totalValue > 0 ? Math.round(((totalValue - totalCost) / totalValue) * 100) : 0;

    if (totalEl) totalEl.textContent = String(totalCount);
    if (expiringEl) expiringEl.textContent = String(expiringCount);
    if (lowEl) lowEl.textContent = String(lowCount);
    if (valueEl) valueEl.textContent = `$${Math.round(totalValue).toLocaleString('en-US')}`;
    if (marginEl) marginEl.textContent = t('common.avgMargin', { pct: avgMargin });

    const filtered = filterCatalogProducts(products, {
      filter: state.filter,
      search: state.search,
    });

    if (!tbody) return;
    if (filtered.length === 0) {
      setHtml(
        tbody,
        `<tr><td colspan="5" style="text-align:center; padding: 32px; color: var(--text-muted);">${escapeHtml(t('catalog.emptyFilter'))}</td></tr>`
      );
      return;
    }

    setHtml(tbody, filtered.map(buildProductRowHtml).join(''));
  }

  function toggleModal(open) {
    if (!modal) return;
    modal.classList.toggle('is-hidden', !open);
  }

  function setHintVisible(visible) {
    if (!suggestedCostHintEl) return;
    suggestedCostHintEl.hidden = !visible;
    suggestedCostHintEl.classList.toggle('is-hidden', !visible);
  }

  function updateMarginPreview() {
    if (!marginPreviewEl) return;
    const priceRaw = String(priceInput?.value ?? '').trim();
    const price = priceRaw === '' ? NaN : parseFloat(priceRaw);
    if (!Number.isFinite(price) || price < 0) {
      marginPreviewEl.textContent = '';
      marginPreviewEl.hidden = true;
      marginPreviewEl.classList.add('is-hidden');
      return;
    }
    const costRaw = String(costInput?.value ?? '').trim();
    const parsedCost = costRaw === '' ? 0 : parseFloat(costRaw);
    const cost = Number.isFinite(parsedCost) && parsedCost >= 0 ? parsedCost : 0;
    const unitMargin = price - cost;
    const marginPct = price > 0 ? Math.round((unitMargin / price) * 100) : 0;
    marginPreviewEl.textContent = t('common.marginLine', {
      pct: marginPct,
      amount: unitMargin.toFixed(2),
    });
    marginPreviewEl.hidden = false;
    marginPreviewEl.classList.remove('is-hidden');
  }

  function syncModalModeLabels(isEdit) {
    const titleKey = isEdit ? 'catalog.modalEditTitle' : 'catalog.modalTitle';
    const submitKey = isEdit ? 'catalog.modalEditSubmitBtn' : 'catalog.modalSubmitBtn';
    if (modalTitleEl) {
      modalTitleEl.setAttribute('data-i18n', titleKey);
      modalTitleEl.textContent = t(titleKey);
    }
    if (modalSubmitBtn) {
      modalSubmitBtn.setAttribute('data-i18n', submitKey);
      modalSubmitBtn.textContent = t(submitKey);
    }
  }

  function resetModalForm() {
    state.editingId = null;
    state.costManuallyEdited = false;
    state.isCostSuggested = false;
    addForm?.reset?.();
    if (nameInput) nameInput.value = '';
    if (categoryInput) categoryInput.value = 'Boissons Chaudes';
    if (sensitivityInput) sensitivityInput.value = 'Neutre';
    if (stockInput) stockInput.value = '';
    if (thresholdInput) thresholdInput.value = '';
    if (priceInput) priceInput.value = '';
    if (costInput) costInput.value = '';
    if (perishableCheckbox) perishableCheckbox.checked = false;
    if (expiryInput) {
      expiryInput.value = '';
      expiryInput.disabled = true;
    }
    syncModalModeLabels(false);
    setHintVisible(false);
    updateMarginPreview();
  }

  function openEditModal(product) {
    state.editingId = product.id;
    state.isCostSuggested = false;
    const hasCost = product.cost !== undefined && product.cost !== null && String(product.cost) !== '';
    state.costManuallyEdited = hasCost;

    if (nameInput) nameInput.value = String(product.name ?? '');
    if (categoryInput) categoryInput.value = String(product.category || 'Boissons Chaudes');
    if (sensitivityInput) sensitivityInput.value = String(product.sensitivity || 'Neutre');
    if (stockInput) {
      stockInput.value =
        product.stock !== undefined && product.stock !== null ? String(product.stock) : '';
    }
    if (thresholdInput) {
      thresholdInput.value =
        product.threshold !== undefined && product.threshold !== null ? String(product.threshold) : '';
    }
    if (priceInput) {
      priceInput.value =
        product.price !== undefined && product.price !== null ? String(product.price) : '';
    }
    if (costInput) {
      costInput.value = hasCost ? String(product.cost) : '';
    }

    const perishable = isPerishable(product);
    if (perishableCheckbox) perishableCheckbox.checked = perishable;
    if (expiryInput) {
      expiryInput.disabled = !perishable;
      const expiry = product.expiry_date ?? product.expiryDate ?? '';
      expiryInput.value = perishable && expiry ? String(expiry).slice(0, 10) : '';
    }

    syncModalModeLabels(true);
    setHintVisible(false);
    updateMarginPreview();
    toggleModal(true);
  }

  function closeModal() {
    toggleModal(false);
    resetModalForm();
  }

  async function refresh() {
    if (ctx?.api?.getProducts) {
      try {
        const fetched = await ctx.api.getProducts();
        if (Array.isArray(fetched)) {
          state.products = fetched;
        }
      } catch (err) {
        ctx?.showToast?.(err?.message || t('catalog.toastLoadError'), 'error');
      }
    } else {
      const fromState = ctx?.getState?.()?.products;
      if (Array.isArray(fromState)) {
        state.products = [...fromState];
      }
    }
    renderCatalog();
  }

  for (const btn of filterBtns) {
    btn.addEventListener('click', () => {
      state.filter = btn.getAttribute('data-filter') || 'all';
      syncFilterButtons();
      renderCatalog();
    });
  }

  searchInput?.addEventListener('input', (event) => {
    state.search = String(event.target?.value ?? '').trim();
    renderCatalog();
  });

  openModalBtn?.addEventListener('click', () => {
    resetModalForm();
    toggleModal(true);
  });
  closeModalBtn?.addEventListener('click', closeModal);
  cancelModalBtn?.addEventListener('click', closeModal);
  modal?.addEventListener('click', (event) => {
    if (event.target === modal) closeModal();
  });

  priceInput?.addEventListener('input', () => {
    const priceRaw = String(priceInput.value ?? '').trim();
    const price = priceRaw === '' ? NaN : parseFloat(priceRaw);
    if (!state.costManuallyEdited) {
      if (Number.isFinite(price) && price >= 0) {
        if (costInput) costInput.value = (price * 0.28).toFixed(2);
        state.isCostSuggested = true;
        setHintVisible(true);
      } else {
        if (costInput) costInput.value = '';
        state.isCostSuggested = false;
        setHintVisible(false);
      }
    }
    updateMarginPreview();
  });

  costInput?.addEventListener('input', () => {
    const costRaw = String(costInput.value ?? '').trim();
    if (costRaw === '') {
      state.costManuallyEdited = false;
      state.isCostSuggested = false;
      setHintVisible(false);
    } else {
      state.costManuallyEdited = true;
      state.isCostSuggested = false;
      setHintVisible(false);
    }
    updateMarginPreview();
  });

  perishableCheckbox?.addEventListener('change', () => {
    if (expiryInput) {
      expiryInput.disabled = !perishableCheckbox.checked;
      if (!perishableCheckbox.checked) {
        expiryInput.value = '';
      }
    }
  });

  addForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formNameInput = addForm.querySelector('[name="name"]') ?? nameInput;
    const formCategoryInput = addForm.querySelector('[name="category"]') ?? categoryInput;
    const formSensitivityInput = addForm.querySelector('[name="sensitivity"]') ?? sensitivityInput;
    const formStockInput = addForm.querySelector('[name="stock"]') ?? stockInput;
    const formThresholdInput = addForm.querySelector('[name="threshold"]') ?? thresholdInput;
    const formPriceInput = addForm.querySelector('[name="price"]') ?? priceInput;
    const formCostInput = addForm.querySelector('[name="cost"]') ?? costInput;

    const name = String(formNameInput?.value ?? '').trim();
    const priceRaw = String(formPriceInput?.value ?? '').trim();
    const price = priceRaw === '' ? NaN : parseFloat(priceRaw);
    if (!name || !Number.isFinite(price) || price < 0) {
      ctx?.showToast?.(t('catalog.toastRequiredError'), 'error');
      return;
    }

    const costRaw = String(formCostInput?.value ?? '').trim();
    const parsedCost = costRaw === '' ? 0 : parseFloat(costRaw);
    const cost = Number.isFinite(parsedCost) && parsedCost >= 0 ? parsedCost : 0;

    const stockRaw = String(formStockInput?.value ?? '').trim();
    const parsedStock = stockRaw === '' ? 0 : parseInt(stockRaw, 10);
    const stock = Number.isFinite(parsedStock) && parsedStock >= 0 ? parsedStock : 0;

    const thresholdRaw = String(formThresholdInput?.value ?? '').trim();
    const parsedThreshold = thresholdRaw === '' ? NaN : parseInt(thresholdRaw, 10);
    const threshold = thresholdRaw === ''
      ? 14
      : (Number.isFinite(parsedThreshold) && parsedThreshold >= 0 ? parsedThreshold : 14);

    const perishable = Boolean(perishableCheckbox?.checked);
    const payload = {
      name,
      category: String(formCategoryInput?.value || 'Boissons Chaudes'),
      price,
      cost,
      stock,
      threshold,
      perishable: perishable ? 1 : 0,
      expiry_date: perishable ? String(expiryInput?.value || '').trim() || null : null,
      sensitivity: String(formSensitivityInput?.value || 'Neutre'),
    };

    const editingId = state.editingId;
    if (editingId !== null && editingId !== undefined) {
      try {
        const updated = await ctx.api.patchProduct(editingId, payload);
        if (updated && typeof updated === 'object') {
          state.products = state.products.map((p) =>
            String(p.id) === String(editingId) ? { ...p, ...updated } : p
          );
        }
        closeModal();
        await refresh();
        await ctx?.refreshData?.();
        ctx?.showToast?.(t('catalog.toastUpdated', { name }), 'success');
      } catch (err) {
        ctx?.showToast?.(err?.message || t('catalog.toastUpdateError'), 'error');
      }
      return;
    }

    try {
      const created = await ctx.api.createProduct(payload);
      if (created && typeof created === 'object') {
        state.products = [...state.products, created];
      }
      closeModal();
      await refresh();
      await ctx?.refreshData?.();
      ctx?.showToast?.(t('catalog.toastAdded', { name }), 'success');
    } catch (err) {
      ctx?.showToast?.(err?.message || t('catalog.toastAddError'), 'error');
    }
  });

  // Delegated row actions: Edit modal, PATCH /api/products/:id (+1 / +10), and DELETE /api/products/:id
  tbody?.addEventListener('click', async (event) => {
    const editBtn = event.target?.closest?.('[data-action="edit"]');
    if (editBtn) {
      const targetId = editBtn.getAttribute('data-id');
      if (!targetId) return;
      const existing = state.products.find((p) => String(p.id) === String(targetId));
      if (!existing) return;
      openEditModal(existing);
      return;
    }
    const restockBtn = event.target?.closest?.('[data-action="restock-one"], [data-action="restock"]');
    if (restockBtn) {
      const targetId = restockBtn.getAttribute('data-id');
      if (!targetId) return;
      const deltaAttr = Number(restockBtn.getAttribute('data-delta'));
      const delta =
        Number.isFinite(deltaAttr) && deltaAttr !== 0
          ? deltaAttr
          : restockBtn.getAttribute('data-action') === 'restock-one'
            ? 1
            : 10;
      const existing = state.products.find((p) => String(p.id) === String(targetId));
      if (!existing) return;

      try {
        const updated = await ctx.api.patchProduct(targetId, { delta });
        if (updated && typeof updated === 'object') {
          state.products = state.products.map((p) =>
            String(p.id) === String(targetId) ? { ...p, ...updated } : p
          );
        }
        renderCatalog();
        await ctx?.refreshData?.();
        ctx?.showToast?.(`${updated?.name ?? existing.name} (+${delta})`, 'success');
      } catch (err) {
        ctx?.showToast?.(err?.message || t('common.errorGeneric'), 'error');
      }
      return;
    }

    const deleteBtn = event.target?.closest?.('[data-action="delete"]');
    if (deleteBtn) {
      const targetId = deleteBtn.getAttribute('data-id');
      if (!targetId) return;
      const removed = state.products.find((p) => String(p.id) === String(targetId));
      try {
        await ctx.api.deleteProduct(targetId);
        state.products = state.products.filter((p) => String(p.id) !== String(targetId));
        renderCatalog();
        await ctx?.refreshData?.();
        ctx?.showToast?.(
          removed
            ? t('catalog.toastDeleted', { name: removed.name })
            : t('catalog.toastDeletedFallback'),
          'success'
        );
      } catch (err) {
        ctx?.showToast?.(err?.message || t('catalog.toastDeleteError'), 'error');
      }
    }
  });

  const unsubscribeLocale = onLocaleChange((nextLocale) => {
    applyTranslations(container, nextLocale);
    updateMarginPreview();
    renderCatalog();
  });

  container.__shopiqCatalogCleanup = unsubscribeLocale;

  renderCatalog();
  void refresh();

  return {
    refresh,
    setFilter(nextFilter) {
      state.filter = nextFilter || 'all';
      syncFilterButtons();
      renderCatalog();
    },
    destroy() {
      unsubscribeLocale();
    },
  };
}
