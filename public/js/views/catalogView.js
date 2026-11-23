/**
 * ShopIQ Catalog & Inventory View Controller
 * Connects #view-products & #productModal to GET/POST/DELETE /api/products.
 */

const DEFAULT_EXPIRY_DATE = () => new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
    const matchesSearch =
      !query ||
      String(product?.name ?? '').toLowerCase().includes(query) ||
      String(product?.category ?? '').toLowerCase().includes(query);

    if (!matchesSearch) return false;
    if (filter === 'expiring') return isExpiringSoon(product);
    if (filter === 'low') return isLowStock(product);
    return true;
  });
}

function buildFreshnessBadge(product) {
  if (!isPerishable(product)) {
    return '<span class="pill-badge pill-marine">Non périssable</span>';
  }
  const expiry = product?.expiry_date ?? product?.expiryDate ?? null;
  const days = daysUntil(expiry);

  if (days !== null && days <= 1) {
    return `<span class="pill-badge pill-brique">DLUO J-${Math.max(0, days)}</span>`;
  }
  if (days !== null && days <= 3) {
    return `<span class="pill-badge pill-ocre">DLUO J-${days}</span>`;
  }
  return `<span class="pill-badge pill-patine">Frais · ${escapeHtml(expiry || 'OK')}</span>`;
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

  return `
    <tr data-product-id="${id}">
      <td>
        <strong style="display: block;">${escapeHtml(product.name)}</strong>
        <span style="font-size: 12px; color: var(--text-muted);">${escapeHtml(product.category || 'Général')}</span>
      </td>
      <td>${buildFreshnessBadge(product)}</td>
      <td>
        <span class="tabular" style="font-weight: 700; color: ${low ? 'var(--color-brique)' : 'var(--text-primary)'};">${stock}</span>
        <span style="font-size: 12px; color: var(--text-muted);"> / seuil ${threshold}</span>
        <div class="stock-meter">
          <div class="stock-meter-fill" style="width: ${pctBar}%; background: ${low ? 'var(--color-brique)' : 'var(--color-patine-deep)'};"></div>
        </div>
      </td>
      <td>
        <strong class="tabular">$${price.toFixed(2)}</strong>
        <div style="font-size: 12px; color: var(--color-patine-deep);">Marge ${marginPct}% ($${unitMargin.toFixed(2)}/u)</div>
      </td>
      <td style="text-align: right;">
        <div class="row-actions">
          <button type="button" class="mini-action-btn" data-action="restock" data-id="${id}" data-restock-id="${id}">+10</button>
          <button type="button" class="mini-action-btn" data-action="delete" data-id="${id}" data-delete-id="${id}" style="color: var(--color-brique);">Supprimer</button>
        </div>
      </td>
    </tr>
  `;
}

function buildCatalogTemplate(defaultExpiry) {
  return `
    <div class="view-header">
      <div>
        <p class="view-kicker">Gestion de l'inventaire réel</p>
        <h1 class="view-title">Catalogue &amp; Stocks</h1>
      </div>
      <div class="view-actions">
        <button type="button" class="btn btn-primary" id="openProductModalBtn" data-action="open-add-modal">Ajouter un produit</button>
      </div>
    </div>

    <div class="kpi-grid">
      <article class="card kpi-card">
        <span class="kpi-label">Références actives</span>
        <strong class="kpi-value tabular" id="catTotalCount">0</strong>
      </article>
      <article class="card kpi-card">
        <span class="kpi-label">DLUO &le; 3 jours</span>
        <strong class="kpi-value tabular" style="color: var(--color-brique);" id="catExpiringCount">0</strong>
      </article>
      <article class="card kpi-card">
        <span class="kpi-label">Sous le seuil</span>
        <strong class="kpi-value tabular" style="color: var(--color-ocre);" id="catLowCount">0</strong>
      </article>
      <article class="card kpi-card">
        <span class="kpi-label">Valeur du stock</span>
        <div class="kpi-card-bottom">
          <strong class="kpi-value tabular" id="catStockValue">$0</strong>
          <span class="kpi-delta" style="color: var(--color-patine-deep);" id="catAvgMargin">Marge —</span>
        </div>
      </article>
    </div>

    <article class="card panel-card">
      <div class="table-toolbar">
        <div class="segmented" role="group" aria-label="Filtrer les produits">
          <button type="button" class="segmented-btn is-active" data-filter="all" data-prod-filter="all" aria-pressed="true">Tous</button>
          <button type="button" class="segmented-btn" data-filter="expiring" data-prod-filter="expiring" aria-pressed="false">DLUO courte</button>
          <button type="button" class="segmented-btn" data-filter="low" data-prod-filter="low" aria-pressed="false">Stock bas</button>
        </div>

        <input type="search" id="catalogSearchInput" name="search" class="field-input" style="max-width: 260px;" placeholder="Filtrer par nom ou catégorie...">
      </div>

      <div class="table-scroll">
        <table class="shop-table">
          <thead>
            <tr>
              <th>Produit</th>
              <th>Fraîcheur / DLUO</th>
              <th>Stock disponible</th>
              <th>Prix &amp; Marge</th>
              <th style="text-align: right;">Actions</th>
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
          <h3 id="modalTitle">Ajouter un produit</h3>
          <button type="button" class="icon-square-btn" id="closeProductModalBtn" aria-label="Fermer">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>
        <form id="addProductForm" class="modal-body">
          <div>
            <label class="field-label" for="modalProdName">Nom du produit *</label>
            <input class="field-input" type="text" id="modalProdName" name="name" placeholder="Ex : Cidre Chaud aux Épices" required>
          </div>

          <div class="two-col-grid" style="gap: 12px;">
            <div>
              <label class="field-label" for="modalProdCategory">Catégorie</label>
              <select class="field-select" id="modalProdCategory" name="category">
                <option value="Boissons Chaudes">Boissons Chaudes</option>
                <option value="Pâtisserie">Pâtisserie</option>
                <option value="Snacks Sucrés">Snacks Sucrés</option>
                <option value="Salé">Salé</option>
                <option value="Épicerie & Cadeaux">Épicerie &amp; Cadeaux</option>
                <option value="Merchandise">Merchandise</option>
              </select>
            </div>
            <div>
              <label class="field-label" for="modalProdSensitivity">Sensibilité météo</label>
              <select class="field-select" id="modalProdSensitivity" name="sensitivity">
                <option value="Neutre">Neutre</option>
                <option value="Froid">Froid</option>
                <option value="Chaud">Chaud</option>
                <option value="Pluie">Pluie</option>
              </select>
            </div>
          </div>

          <div class="two-col-grid" style="gap: 12px;">
            <div>
              <label class="field-label" for="modalProdStock">Stock initial *</label>
              <input class="field-input tabular" type="number" id="modalProdStock" name="stock" value="30" required>
            </div>
            <div>
              <label class="field-label" for="modalProdThreshold">Seuil d'alerte</label>
              <input class="field-input tabular" type="number" id="modalProdThreshold" name="threshold" value="10">
            </div>
          </div>

          <div class="two-col-grid" style="gap: 12px;">
            <div>
              <label class="field-label" for="modalProdPrice">Prix de vente ($) *</label>
              <input class="field-input tabular" type="number" step="0.10" id="modalProdPrice" name="price" value="5.50" required>
            </div>
            <div>
              <label class="field-label" for="modalProdCost">Coût matière ($)</label>
              <input class="field-input tabular" type="number" step="0.10" id="modalProdCost" name="cost" value="1.50">
            </div>
          </div>

          <div class="pref-row">
            <label style="display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer;">
              <input type="checkbox" id="modalProdPerishable" name="perishable" checked>
              <span>Produit périssable (suivi DLUO)</span>
            </label>
            <input class="field-input" type="date" id="modalProdExpiry" name="expiry_date" value="${escapeHtml(defaultExpiry)}" style="width: 154px; padding: 6px 10px;">
          </div>

          <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 6px;">
            <button type="button" class="btn btn-secondary" id="cancelProductModalBtn">Annuler</button>
            <button type="submit" class="btn btn-primary">Ajouter au catalogue</button>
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
 * @returns {{ refresh: () => Promise<void>, setFilter: (filter: string) => void }}
 */
export function mountCatalogView(container, ctx) {
  const state = {
    products: Array.isArray(ctx?.getState?.()?.products) ? [...ctx.getState().products] : [],
    filter: 'all',
    search: '',
  };

  container.innerHTML = buildCatalogTemplate(DEFAULT_EXPIRY_DATE());

  const totalEl = container.querySelector('#catTotalCount');
  const expiringEl = container.querySelector('#catExpiringCount');
  const lowEl = container.querySelector('#catLowCount');
  const valueEl = container.querySelector('#catStockValue');
  const marginEl = container.querySelector('#catAvgMargin');
  const tbody = container.querySelector('#catalogTableBody');
  const searchInput = container.querySelector('#catalogSearchInput');
  const filterBtns = Array.from(container.querySelectorAll('[data-filter]'));

  const modal = container.querySelector('#productModal');
  const openModalBtn = container.querySelector('#openProductModalBtn');
  const closeModalBtn = container.querySelector('#closeProductModalBtn');
  const cancelModalBtn = container.querySelector('#cancelProductModalBtn');
  const addForm = container.querySelector('#addProductForm');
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
    if (marginEl) marginEl.textContent = `Marge moy. ${avgMargin}%`;

    const filtered = filterCatalogProducts(products, {
      filter: state.filter,
      search: state.search,
    });

    if (!tbody) return;
    if (filtered.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="5" style="text-align:center; padding: 32px; color: var(--text-muted);">Aucun produit pour ce filtre.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map(buildProductRowHtml).join('');
  }

  function toggleModal(open) {
    if (!modal) return;
    modal.classList.toggle('is-hidden', !open);
  }

  async function refresh() {
    if (ctx?.api?.getProducts) {
      try {
        const fetched = await ctx.api.getProducts();
        if (Array.isArray(fetched)) {
          state.products = fetched;
        }
      } catch (err) {
        ctx?.showToast?.(err?.message || 'Impossible de charger les produits.', 'error');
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

  openModalBtn?.addEventListener('click', () => toggleModal(true));
  closeModalBtn?.addEventListener('click', () => toggleModal(false));
  cancelModalBtn?.addEventListener('click', () => toggleModal(false));
  modal?.addEventListener('click', (event) => {
    if (event.target === modal) toggleModal(false);
  });

  perishableCheckbox?.addEventListener('change', () => {
    if (expiryInput) {
      expiryInput.disabled = !perishableCheckbox.checked;
    }
  });

  addForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const nameInput = addForm.querySelector('[name="name"]');
    const categoryInput = addForm.querySelector('[name="category"]');
    const sensitivityInput = addForm.querySelector('[name="sensitivity"]');
    const stockInput = addForm.querySelector('[name="stock"]');
    const thresholdInput = addForm.querySelector('[name="threshold"]');
    const priceInput = addForm.querySelector('[name="price"]');
    const costInput = addForm.querySelector('[name="cost"]');

    const name = String(nameInput?.value ?? '').trim();
    const price = parseFloat(String(priceInput?.value ?? ''));
    if (!name || Number.isNaN(price)) {
      ctx?.showToast?.('Nom et prix requis.', 'error');
      return;
    }

    const perishable = Boolean(perishableCheckbox?.checked);
    const payload = {
      name,
      category: String(categoryInput?.value || 'Boissons Chaudes'),
      price,
      cost: parseFloat(String(costInput?.value || '0')) || 0,
      stock: parseInt(String(stockInput?.value || '0'), 10) || 0,
      threshold: parseInt(String(thresholdInput?.value || '10'), 10) || 10,
      perishable: perishable ? 1 : 0,
      expiry_date: perishable ? String(expiryInput?.value || '').trim() || null : null,
      sensitivity: String(sensitivityInput?.value || 'Neutre'),
    };

    try {
      const created = await ctx.api.createProduct(payload);
      if (created && typeof created === 'object') {
        state.products = [...state.products, created];
      }
      addForm.reset();
      if (perishableCheckbox) perishableCheckbox.checked = true;
      if (expiryInput) expiryInput.disabled = false;
      toggleModal(false);
      await refresh();
      await ctx?.refreshData?.();
      ctx?.showToast?.(`${name} ajouté au catalogue.`, 'success');
    } catch (err) {
      ctx?.showToast?.(err?.message || "Erreur lors de l'ajout du produit.", 'error');
    }
  });

  // Delegated row actions: local +10 mockup and real DELETE /api/products/:id
  tbody?.addEventListener('click', async (event) => {
    const restockBtn = event.target?.closest?.('[data-action="restock"]');
    if (restockBtn) {
      const targetId = restockBtn.getAttribute('data-id');
      const product = state.products.find((p) => String(p.id) === String(targetId));
      if (!product) return;
      product.stock = Number(product.stock ?? 0) + 10;
      renderCatalog();
      ctx?.showToast?.(`+10 unités sur ${product.name} (aperçu local).`, 'info');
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
          removed ? `${removed.name} supprimé du catalogue.` : 'Produit supprimé.',
          'success'
        );
      } catch (err) {
        ctx?.showToast?.(err?.message || 'Erreur lors de la suppression.', 'error');
      }
    }
  });

  renderCatalog();
  void refresh();

  return {
    refresh,
    setFilter(nextFilter) {
      state.filter = nextFilter || 'all';
      syncFilterButtons();
      renderCatalog();
    },
  };
}
