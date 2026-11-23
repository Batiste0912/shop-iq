/**
 * ShopIQ Dashboard View Controller
 * Connects #view-dashboard to POST /api/copilot/generate (Brief Matinal IA, 4 KPIs,
 * 10h-20h hourly forecast curve, SOS preview) and GET /api/products (Santé du stock max 5,
 * Priorités du jour), while keeping the Semaine chart mode as a mockup.
 */

const WEEKLY_MOCKUP = [
  { label: 'Lun', projected_revenue: 820, baseline: 790, note: 'Reprise semaine', is_peak: false },
  { label: 'Mar', projected_revenue: 1480, baseline: 1120, note: 'Match Celtics + froid', is_peak: true },
  { label: 'Mer', projected_revenue: 940, baseline: 880, note: 'Milieu de semaine', is_peak: false },
  { label: 'Jeu', projected_revenue: 1090, baseline: 960, note: 'Soirée étudiante', is_peak: false },
  { label: 'Ven', projected_revenue: 1360, baseline: 1240, note: 'Avant week-end', is_peak: false },
  { label: 'Sam', projected_revenue: 1620, baseline: 1490, note: 'Marché plein', is_peak: false },
  { label: 'Dim', projected_revenue: 1210, baseline: 1150, note: 'Promenade matin', is_peak: false },
];

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInt(value) {
  const num = Math.round(Number(value) || 0);
  return num.toLocaleString('en-US').replace(/,/g, ' ');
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

function getExpiryDate(product) {
  return product?.expiry_date ?? product?.expiryDate ?? null;
}

function isExpiringSoon(product) {
  const days = daysUntil(getExpiryDate(product));
  return isPerishable(product) && days !== null && days <= 3;
}

function isLowStock(product) {
  return Number(product?.stock ?? 0) <= Number(product?.threshold ?? 10);
}

function navigateToView(ctx, viewName) {
  if (typeof ctx?.navigateTo === 'function') {
    ctx.navigateTo(viewName);
  } else if (typeof ctx?.navigate === 'function') {
    ctx.navigate(viewName);
  } else if (typeof ctx?.setView === 'function') {
    ctx.setView(viewName);
  } else if (typeof ctx?.onNavigate === 'function') {
    ctx.onNavigate(viewName);
  }
}

function sortProductsByUrgency(products) {
  return [...products].sort((a, b) => {
    const score = (p) => (isExpiringSoon(p) ? 0 : isLowStock(p) ? 1 : 2);
    const diff = score(a) - score(b);
    if (diff !== 0) return diff;
    const ratioA = Number(a?.stock ?? 0) / Math.max(1, Number(a?.threshold ?? 10));
    const ratioB = Number(b?.stock ?? 0) / Math.max(1, Number(b?.threshold ?? 10));
    return ratioA - ratioB;
  });
}

/**
 * Mount the ShopIQ Dashboard view into `container`.
 *
 * @param {HTMLElement} container
 * @param {Record<string, any>} [ctx]
 * @returns {{ refresh: () => void }}
 */
export function mountDashboardView(container, ctx = {}) {
  let chartMode = 'hourly';
  let localCopilotOverride = null;

  function resolveSnapshot() {
    const rawState = typeof ctx?.getState === 'function' ? ctx.getState() || {} : {};
    const merchant = rawState.merchant || ctx?.merchant || {};
    const context = rawState.context || ctx?.context || {};
    const products = Array.isArray(rawState.products)
      ? rawState.products
      : Array.isArray(ctx?.products)
        ? ctx.products
        : [];
    const copilot = localCopilotOverride || rawState.copilot || ctx?.copilot || null;
    const date = rawState.date || ctx?.date || copilot?.forecast?.date || '2026-11-17';
    const prefs = typeof ctx?.getPrefs === 'function' ? ctx.getPrefs() || {} : {};

    return { merchant, context, products, copilot, date, prefs };
  }

  function renderChartSvg(snapshot) {
    const svg = container.querySelector('#demandBarSvg');
    const titleEl = container.querySelector('#tooltipTitle');
    const metaEl = container.querySelector('#tooltipMeta');
    if (!svg) return;

    let series = [];
    if (chartMode === 'weekly') {
      series = WEEKLY_MOCKUP.map((d) => ({
        label: d.label,
        value: d.projected_revenue,
        baseline: d.baseline,
        note: d.note,
        isPeak: d.is_peak,
        meta: `$${formatInt(d.projected_revenue)} prévus (${Math.round(((d.projected_revenue - d.baseline) / d.baseline) * 100) >= 0 ? '+' : ''}${Math.round(((d.projected_revenue - d.baseline) / d.baseline) * 100)}% vs standard)`,
      }));
    } else {
      const hourly = Array.isArray(snapshot.copilot?.forecast?.hourly_curve)
        ? snapshot.copilot.forecast.hourly_curve
        : [];
      series = hourly.map((item) => {
        const rev = Number(item.projected_revenue ?? 0);
        const baseline = Math.round(rev * 0.78);
        return {
          label: item.label || `${item.hour}h`,
          value: rev,
          baseline,
          note: item.weather_condition || (item.is_peak ? 'Pic de demande' : 'Prévision horaire'),
          isPeak: Boolean(item.is_peak),
          meta: `$${formatInt(rev)} prévus · ${formatInt(item.pedestrian_traffic ?? 0)} piétons`,
        };
      });
    }

    if (series.length === 0) {
      svg.innerHTML = `<text x="320" y="110" text-anchor="middle" fill="var(--text-muted)" font-size="13">Ajoutez un produit pour générer la courbe horaire 10h–20h</text>`;
      if (titleEl) titleEl.textContent = 'En attente de données';
      if (metaEl) metaEl.textContent = 'Catalogue vide';
      return;
    }

    const maxVal = Math.max(10, ...series.map((d) => d.value)) * 1.18;
    const width = 640;
    const height = 220;
    const padBottom = 30;
    const plotH = height - padBottom - 26;
    const colW = width / series.length;

    let markup = '';
    for (const ratio of [0.25, 0.5, 0.75]) {
      const y = 26 + plotH * (1 - ratio);
      markup += `<line x1="12" y1="${y}" x2="${width - 12}" y2="${y}" stroke="var(--border-hairline)" stroke-dasharray="4 4"/>`;
    }

    series.forEach((d, i) => {
      const cx = colW * i + colW / 2;
      const baseH = Math.max(4, (d.baseline / maxVal) * plotH);
      const foreH = Math.max(6, (d.value / maxVal) * plotH);
      const baseY = 26 + plotH - baseH;
      const foreY = 26 + plotH - foreH;
      const barColor = d.isPeak ? 'var(--color-brique)' : 'var(--color-patine-deep)';

      markup += `
        <g class="chart-bar-group" data-bar-idx="${i}">
          <rect x="${cx - 19}" y="${baseY}" width="14" height="${baseH}" rx="6" fill="var(--border-strong)"/>
          <rect class="chart-bar-rect" x="${cx - 1}" y="${foreY}" width="22" height="${foreH}" rx="7" fill="${barColor}"/>
          <text x="${cx + 10}" y="${foreY - 6}" text-anchor="middle" fill="var(--text-secondary)" font-size="10.5" font-weight="700">$${Math.round(d.value)}</text>
          <text x="${cx + 2}" y="${height - 8}" text-anchor="middle" fill="var(--text-muted)" font-size="11.5" font-weight="600">${escapeHtml(d.label)}</text>
        </g>
      `;
    });

    svg.innerHTML = markup;

    const applyTooltip = (item) => {
      if (!item) return;
      if (titleEl) titleEl.textContent = `${item.label} · ${item.note}`;
      if (metaEl) metaEl.textContent = item.meta;
    };

    const peakItem = series.find((d) => d.isPeak) || series[0];
    applyTooltip(peakItem);

    svg.querySelectorAll('.chart-bar-group').forEach((groupEl) => {
      const onSelect = () => {
        const idx = Number(groupEl.getAttribute('data-bar-idx'));
        if (series[idx]) applyTooltip(series[idx]);
      };
      groupEl.addEventListener('mouseenter', onSelect);
      groupEl.addEventListener('click', onSelect);
    });
  }

  function render() {
    const snapshot = resolveSnapshot();
    const { merchant, context, products, copilot, date, prefs } = snapshot;

    const shopName = merchant?.name || 'Mon Commerce';
    const firstName = prefs?.firstName?.trim() || '';
    const greeting = firstName ? `Bonjour ${firstName},` : `Bonjour ${shopName},`;

    const weatherArr = Array.isArray(context?.weather) ? context.weather : [];
    const currentWeather = weatherArr[0] || {};
    const tempVal = currentWeather.temp_c ?? currentWeather.temperature_c;
    const tempLabel = tempVal !== undefined && tempVal !== null
      ? `${Number(tempVal) > 0 ? `+${tempVal}` : tempVal}°C`
      : (copilot?.forecast?.dominant_weather?.split(' ')[0] || '-2°C');
    const weatherCondition = currentWeather.condition || currentWeather.description || copilot?.forecast?.dominant_weather || 'Météo Boston';

    const eventsArr = Array.isArray(context?.events) ? context.events : [];
    const primaryEvent = eventsArr[0];
    const eventDelta = primaryEvent
      ? `${primaryEvent.title || primaryEvent.name || 'Événement'} (${primaryEvent.time || ''})`.trim()
      : 'Flux piéton estimé';

    const forecast = copilot?.forecast || null;
    const brief = copilot?.brief || null;
    const sos = copilot?.sos || null;

    const alertProducts = products.filter((p) => isExpiringSoon(p) || isLowStock(p));
    const sortedStock = sortProductsByUrgency(products);
    const topFiveStock = sortedStock.slice(0, 5);
    const topPriorities = sortedStock.slice(0, 3);
    const totalUnits = products.reduce((sum, p) => sum + Number(p?.stock ?? 0), 0);

    const hasProducts = products.length > 0;
    const revDisplay = forecast ? `$${formatInt(forecast.projected_revenue)}` : '$0';
    const revDelta = forecast
      ? `+${Number(forecast.boost_percentage ?? 0)}% vs standard`
      : 'En attente de produits';
    const footfallDisplay = forecast ? formatInt(forecast.pedestrian_footfall) : '—';

    const briefHeadline = brief?.headline
      || (hasProducts
        ? `Synthèse prête pour ${shopName} — actualisez pour recalculer les prévisions du jour.`
        : 'Votre catalogue est encore vide.');
    const briefText = brief?.text
      || (hasProducts
        ? 'Consultez vos priorités DLUO et votre courbe horaire ci-dessous.'
        : 'Ajoutez au moins un produit dans Catalogue & Stocks pour activer le Brief Matinal IA et la prévision de demande.');
    const briefStockNote = brief?.actions?.stock
      || (topFiveStock[0] ? `Surveiller ${topFiveStock[0].name} (${topFiveStock[0].stock} u.).` : 'Ajoutez un produit pour suivre vos stocks.');
    const briefHoursNote = brief?.actions?.hours
      || 'Maintenir une présence continue aux heures de pointe.';
    const briefPromoNote = brief?.actions?.promotion
      || 'Mettre en avant votre spécialité chaude du jour.';

    const stockBarsHtml = topFiveStock.length > 0
      ? topFiveStock.map((p) => {
          const exp = isExpiringSoon(p);
          const low = isLowStock(p);
          const stock = Number(p?.stock ?? 0);
          const threshold = Number(p?.threshold ?? 10);
          const barColor = exp ? 'var(--color-brique)' : low ? 'var(--color-ocre)' : 'var(--color-patine-deep)';
          const fillPct = Math.min(100, Math.max(8, Math.round((stock / Math.max(1, threshold * 3)) * 100)));
          const badge = exp
            ? `<span class="pill-badge pill-brique">DLUO J-${Math.max(0, daysUntil(getExpiryDate(p)) ?? 0)}</span>`
            : low
              ? '<span class="pill-badge pill-ocre">Stock bas</span>'
              : '';
          return `
            <div class="stock-prod-row">
              <div class="stock-prod-head">
                <div class="stock-prod-name">
                  <button type="button" class="stock-prod-link" data-view="products" data-jump-view="products">
                    <strong>${escapeHtml(p.name)}</strong>
                  </button>
                  ${badge}
                </div>
                <span class="stock-prod-qty tabular"><strong>${stock} u.</strong> / seuil ${threshold}</span>
              </div>
              <div class="donut-bar-track">
                <div class="donut-bar-fill" style="width: ${fillPct}%; background-color: ${barColor};"></div>
              </div>
            </div>
          `;
        }).join('')
      : `
        <div class="popover-item" style="display: flex; align-items: center; justify-content: space-between; gap: 10px;">
          <span style="color: var(--text-muted);">Aucun produit configuré dans votre catalogue.</span>
          <button type="button" class="mini-action-btn" data-view="products" data-jump-view="products">Ajouter</button>
        </div>
      `;

    const priorityRowsHtml = topPriorities.length > 0
      ? topPriorities.map((p) => {
          const exp = isExpiringSoon(p);
          const low = isLowStock(p);
          const stock = Number(p?.stock ?? 0);
          const threshold = Number(p?.threshold ?? 10);
          const statusText = exp
            ? `Expire J-${Math.max(0, daysUntil(getExpiryDate(p)) ?? 0)} · ${stock} u.`
            : low
              ? `Sous seuil (${stock}/${threshold})`
              : `${stock} unités · Sain`;
          const targetView = exp ? 'sos' : 'products';
          const actionLabel = exp ? 'Promouvoir' : 'Voir stock';
          return `
            <div class="priority-row">
              <div class="priority-left">
                <div class="monogram-badge">${escapeHtml(String(p.name || '?').slice(0, 2).toUpperCase())}</div>
                <div>
                  <strong>${escapeHtml(p.name)}</strong>
                  <span style="${exp ? 'color: var(--color-brique); font-weight: 600;' : ''}">${escapeHtml(statusText)}</span>
                </div>
              </div>
              <button type="button" class="mini-action-btn" data-jump-view="${targetView}">${actionLabel}</button>
            </div>
          `;
        }).join('')
      : '<p class="panel-sub" style="margin: 0;">Aucune priorité urgente tant que le catalogue est vide.</p>';

    const sosCaption = sos?.caption
      || (hasProducts
        ? `Passez chez ${shopName} (${merchant?.location || 'Boston'}) découvrir ${topFiveStock[0]?.name || 'nos spécialités du jour'} !`
        : 'Ajoutez vos premiers produits pour générer automatiquement vos publications Instagram.');
    const sosOptimalTime = sos?.optimal_time || '16:15';

    container.innerHTML = `
      <div class="view-header">
        <div>
          <p class="view-kicker" id="dashGreeting">${escapeHtml(greeting)}</p>
          <h1 class="view-title" id="dashShopHeading">Votre journée · ${escapeHtml(shopName)}</h1>
        </div>

        <div class="view-actions">
          <span class="btn btn-secondary btn-sm" style="cursor: default;">Date · ${escapeHtml(date)}</span>
          <button type="button" class="btn btn-primary btn-sm" id="refreshBriefBtn">Actualiser le brief IA</button>
        </div>
      </div>

      <!-- Brief Matinal IA au premier plan -->
      <article class="card brief-hero-card">
        <div class="brief-hero-accent"></div>
        <div class="brief-hero-body">
          <div class="panel-head" style="margin-bottom: 10px;">
            <div>
              <h2>Brief Matinal IA</h2>
              <p class="panel-sub" id="briefTimestamp">Synthèse du jour · Mise à jour à ${escapeHtml(brief?.generated_at || '08h15')}</p>
            </div>
            <button type="button" class="link-inline" data-jump-view="chat">Ouvrir le Copilote IA</button>
          </div>
          <p class="brief-headline" id="dashBriefHeadline">${escapeHtml(briefHeadline)}</p>
          <p class="brief-summary-text" id="dashBriefSummary">${escapeHtml(briefText)}</p>
          <div class="brief-action-grid">
            <div class="brief-action-row">
              <span class="brief-dot" style="background: var(--color-brique);"></span>
              <div><strong>Stock :</strong> <span id="briefStockNote">${escapeHtml(briefStockNote)}</span></div>
            </div>
            <div class="brief-action-row">
              <span class="brief-dot" style="background: var(--color-patine-deep);"></span>
              <div><strong>Horaires :</strong> <span>${escapeHtml(briefHoursNote)}</span></div>
            </div>
            <div class="brief-action-row">
              <span class="brief-dot" style="background: var(--color-marine);"></span>
              <div><strong>Offre :</strong> <span>${escapeHtml(briefPromoNote)}</span></div>
            </div>
          </div>
        </div>
      </article>

      <!-- 4 KPI Cards -->
      <div class="kpi-grid">
        <article class="card kpi-card" data-kpi="revenue">
          <div class="kpi-card-top">
            <span class="kpi-label">CA prévisionnel</span>
            <div class="kpi-icon" style="background: var(--color-patine-tint); color: var(--color-patine-deep);">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M17 7h4v4"/></svg>
            </div>
          </div>
          <div class="kpi-card-bottom">
            <strong class="kpi-value tabular" id="kpiRevValue">${escapeHtml(revDisplay)}</strong>
            <span class="kpi-delta" style="color: var(--color-patine-deep);">${escapeHtml(revDelta)}</span>
          </div>
        </article>

        <article class="card kpi-card" data-kpi="footfall">
          <div class="kpi-card-top">
            <span class="kpi-label">Affluence estimée</span>
            <div class="kpi-icon" style="background: var(--color-marine-tint); color: var(--color-marine);">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="9" cy="7" r="4"/><path d="M3 21v-2a4 4 0 014-4h4a4 4 0 014 4v2"/><path d="M16 3.13a4 4 0 010 7.75"/><path d="M21 21v-2a4 4 0 00-3-3.85"/></svg>
            </div>
          </div>
          <div class="kpi-card-bottom">
            <strong class="kpi-value tabular" id="kpiFootfallValue">${escapeHtml(footfallDisplay)}</strong>
            <span class="kpi-delta" style="color: var(--text-secondary);">${escapeHtml(eventDelta)}</span>
          </div>
        </article>

        <article class="card kpi-card" id="kpiAlertCard" data-kpi="alerts" style="cursor: pointer;">
          <div class="kpi-card-top">
            <span class="kpi-label">Alertes DLUO &amp; Stock</span>
            <div class="kpi-icon" style="background: var(--color-brique-tint); color: var(--color-brique);">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><circle cx="12" cy="16.5" r="0.6" fill="currentColor"/></svg>
            </div>
          </div>
          <div class="kpi-card-bottom">
            <strong class="kpi-value tabular" id="kpiAlertCount">${alertProducts.length}</strong>
            <span class="kpi-delta" style="color: ${alertProducts.length > 0 ? 'var(--color-brique)' : 'var(--color-patine-deep)'};">
              ${alertProducts.length > 0 ? 'À traiter' : 'Tout est sain'}
            </span>
          </div>
        </article>

        <article class="card kpi-card" data-kpi="weather">
          <div class="kpi-card-top">
            <span class="kpi-label">Indice météo</span>
            <div class="kpi-icon" style="background: var(--color-ocre-tint); color: var(--color-ocre);">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M14 14.76V3.5a2.5 2.5 0 00-5 0v11.26a4.5 4.5 0 105 0z"/></svg>
            </div>
          </div>
          <div class="kpi-card-bottom">
            <strong class="kpi-value tabular" id="kpiWeatherValue">${escapeHtml(tempLabel)}</strong>
            <span class="kpi-delta" style="color: var(--color-patine-deep);">${escapeHtml(weatherCondition)}</span>
          </div>
        </article>
      </div>

      <!-- Split Central : Prévision + Santé du stock -->
      <div class="dash-split">
        <article class="card panel-card">
          <div class="panel-head">
            <div>
              <h2>Prévision de demande</h2>
              <p class="panel-sub">Croisement ventes historiques, météo horaire et événements</p>
            </div>
            <div class="segmented" role="group" aria-label="Période du graphique">
              <button type="button" class="segmented-btn ${chartMode === 'hourly' ? 'is-active' : ''}" data-chart-mode="hourly" aria-pressed="${chartMode === 'hourly'}">Heure par heure</button>
              <button type="button" class="segmented-btn ${chartMode === 'weekly' ? 'is-active' : ''}" data-chart-mode="weekly" aria-pressed="${chartMode === 'weekly'}">Semaine</button>
            </div>
          </div>

          <div class="chart-wrap">
            <div class="chart-tooltip tabular" id="chartTooltip">
              <strong id="tooltipTitle">Prévision</strong>
              <div id="tooltipMeta" style="color: var(--text-muted);">—</div>
            </div>
            <svg id="demandBarSvg" viewBox="0 0 640 220" width="100%" height="220" aria-label="Graphique de prévision"></svg>
            <div class="chart-legend">
              <span><i class="legend-dot" style="background: var(--color-patine-deep);"></i>Prévision ShopIQ</span>
              <span><i class="legend-dot" style="background: var(--color-brique);"></i>Pic de demande</span>
              <span><i class="legend-dot" style="background: var(--border-strong);"></i>Référence standard</span>
            </div>
          </div>
        </article>

        <article class="card panel-card stock-health-card">
          <div class="panel-head">
            <div>
              <h2>Santé du stock</h2>
              <p class="panel-sub" id="stockHealthSub">
                ${topFiveStock.length} sur ${products.length} produit${products.length > 1 ? 's' : ''} · ${totalUnits} unités en rayon
              </p>
            </div>
            <button type="button" class="link-inline" data-view="products" data-jump-view="products">Catalogue &amp; Stocks</button>
          </div>

          <div class="stock-product-bars" id="stockProductBars">${stockBarsHtml}</div>

          <div class="stock-health-footer">
            <button type="button" class="link-inline" data-view="products" data-jump-view="products">Voir tout le catalogue et les stocks</button>
          </div>
        </article>
      </div>

      <!-- 2 Cartes inférieures -->
      <div class="dash-bottom-grid">
        <article class="card panel-card">
          <div class="panel-head">
            <div>
              <h3>Priorités du jour</h3>
              <p class="panel-sub">Articles à surveiller ou réapprovisionner</p>
            </div>
            <button type="button" class="link-inline" data-view="products" data-jump-view="products">Tout voir</button>
          </div>
          <div class="priority-list" id="dashPriorityList">${priorityRowsHtml}</div>
        </article>

        <article class="card panel-card">
          <div class="panel-head">
            <div>
              <h3>Réseaux sociaux</h3>
              <p class="panel-sub">Publication prête · Heure optimale : ${escapeHtml(sosOptimalTime)}</p>
            </div>
            <button type="button" class="link-inline" data-jump-view="sos">Personnaliser</button>
          </div>
          <div class="sos-dash-box" id="dashSosPreview">${escapeHtml(sosCaption)}</div>
          <button type="button" class="btn btn-primary" id="dashCopySosBtn" style="width: 100%;">Copier le post Instagram</button>
        </article>
      </div>
    `;

    renderChartSvg(snapshot);

    container.querySelectorAll('[data-chart-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chartMode = btn.getAttribute('data-chart-mode') === 'weekly' ? 'weekly' : 'hourly';
        container.querySelectorAll('[data-chart-mode]').forEach((b) => {
          const active = b.getAttribute('data-chart-mode') === chartMode;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        renderChartSvg(resolveSnapshot());
      });
    });

    container.querySelectorAll('[data-jump-view]').forEach((el) => {
      el.addEventListener('click', () => {
        const target = el.getAttribute('data-jump-view');
        if (target) navigateToView(ctx, target);
      });
    });

    container.querySelector('#kpiAlertCard')?.addEventListener('click', () => {
      navigateToView(ctx, 'products');
    });

    container.querySelector('#dashCopySosBtn')?.addEventListener('click', () => {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(sosCaption).catch(() => {});
      }
      const btn = container.querySelector('#dashCopySosBtn');
      if (btn) btn.textContent = 'Copié dans le presse-papier';
      ctx?.showToast?.('Post copié', 'Prêt à être collé sur Instagram.');
      setTimeout(() => {
        const currentBtn = container.querySelector('#dashCopySosBtn');
        if (currentBtn) currentBtn.textContent = 'Copier le post Instagram';
      }, 1800);
    });

    container.querySelector('#refreshBriefBtn')?.addEventListener('click', async () => {
      const current = resolveSnapshot();
      if (current.products.length === 0) {
        ctx?.showToast?.('Catalogue vide', 'Ajoutez au moins un produit pour générer le brief IA.');
        return;
      }
      if (typeof ctx?.consumeAiQuota === 'function' && !ctx.consumeAiQuota('brief')) {
        return;
      }
      if (typeof ctx?.api?.generateCopilot !== 'function') return;

      const btn = container.querySelector('#refreshBriefBtn');
      if (btn) btn.disabled = true;

      try {
        const nextCopilot = await ctx.api.generateCopilot(current.date);
        localCopilotOverride = nextCopilot;
        if (typeof ctx?.setCopilot === 'function') {
          ctx.setCopilot(nextCopilot);
        }
        render();
        ctx?.showToast?.(
          'Brief matinal actualisé',
          `Synthèse recalculée sur ${current.products.length} produit${current.products.length > 1 ? 's' : ''}.`
        );
      } catch (err) {
        ctx?.showToast?.('Erreur IA', err?.message || 'Impossible de recalculer le brief matinal.');
      } finally {
        const currentBtn = container.querySelector('#refreshBriefBtn');
        if (currentBtn) currentBtn.disabled = false;
      }
    });
  }

  render();

  return {
    refresh() {
      localCopilotOverride = null;
      render();
    },
  };
}
