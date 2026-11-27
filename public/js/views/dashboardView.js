/**
 * ShopIQ Dashboard View Controller
 * Connects #view-dashboard to POST /api/copilot/generate (Brief Matinal IA, 4 KPIs,
 * 10h-20h hourly forecast curve, SOS preview) and GET /api/products (Santé du stock max 5,
 * Priorités du jour), while keeping the Semaine/Weekly chart mode as a mockup.
 */

import { applyTranslations, getLocale, onLocaleChange, t } from '../i18n.js';

const WEEKLY_MOCKUP_BY_LOCALE = {
  fr: [
    { label: 'Lun', projected_revenue: 820, baseline: 790, note: 'Reprise semaine', is_peak: false },
    { label: 'Mar', projected_revenue: 1480, baseline: 1120, note: 'Match Celtics + froid', is_peak: true },
    { label: 'Mer', projected_revenue: 940, baseline: 880, note: 'Milieu de semaine', is_peak: false },
    { label: 'Jeu', projected_revenue: 1090, baseline: 960, note: 'Soirée étudiante', is_peak: false },
    { label: 'Ven', projected_revenue: 1360, baseline: 1240, note: 'Avant week-end', is_peak: false },
    { label: 'Sam', projected_revenue: 1620, baseline: 1490, note: 'Marché plein', is_peak: false },
    { label: 'Dim', projected_revenue: 1210, baseline: 1150, note: 'Promenade matin', is_peak: false },
  ],
  en: [
    { label: 'Mon', projected_revenue: 820, baseline: 790, note: 'Week start', is_peak: false },
    { label: 'Tue', projected_revenue: 1480, baseline: 1120, note: 'Celtics game + cold', is_peak: true },
    { label: 'Wed', projected_revenue: 940, baseline: 880, note: 'Midweek', is_peak: false },
    { label: 'Thu', projected_revenue: 1090, baseline: 960, note: 'Student night', is_peak: false },
    { label: 'Fri', projected_revenue: 1360, baseline: 1240, note: 'Pre-weekend', is_peak: false },
    { label: 'Sat', projected_revenue: 1620, baseline: 1490, note: 'Full market', is_peak: false },
    { label: 'Sun', projected_revenue: 1210, baseline: 1150, note: 'Morning stroll', is_peak: false },
  ],
};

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

function extractCurrentWeather(context) {
  const raw = context?.weather;
  if (Array.isArray(raw)) {
    return raw[0] || {};
  }
  if (raw && typeof raw === 'object') {
    return raw;
  }
  return {};
}

function formatHourlyChartLabel(item, locale) {
  if (typeof item?.hour === 'number' && Number.isFinite(item.hour)) {
    const h = Math.trunc(item.hour);
    return locale === 'en' ? `${h}:00` : `${h}h`;
  }
  const raw = String(item?.label ?? item?.hour ?? '').trim();
  const match = raw.match(/^(\d{1,2})(?:[:h](\d{2}))?$/i);
  if (match) {
    const h = String(Number(match[1]));
    const mins = match[2] || '00';
    if (locale === 'en') {
      return `${h}:${mins}`;
    }
    return mins === '00' ? `${h}h` : `${h}h${mins}`;
  }
  return raw;
}

/**
 * Mount the ShopIQ Dashboard view into `container`.
 *
 * @param {HTMLElement} container
 * @param {Record<string, any>} [ctx]
 * @returns {{ refresh: () => void, destroy: () => void }}
 */
export function mountDashboardView(container, ctx = {}) {
  if (typeof container.__shopiqDashboardCleanup === 'function') {
    container.__shopiqDashboardCleanup();
  }

  let chartMode = 'hourly';
  let localCopilotOverride = null;
  let copyResetTimer = null;

  function resolveSnapshot() {
    const rawState = typeof ctx?.getState === 'function' ? ctx.getState() || {} : {};
    const merchant = rawState.merchant || ctx?.merchant || {};
    const context = rawState.context || ctx?.context || {};
    const products = Array.isArray(rawState.products)
      ? rawState.products
      : Array.isArray(ctx?.products)
        ? ctx.products
        : [];
    const rawSales = rawState.sales ?? ctx?.sales ?? [];
    const salesCount = Array.isArray(rawSales)
      ? rawSales.length
      : (Array.isArray(rawSales?.daily) ? rawSales.daily.length : 0) +
        (Array.isArray(rawSales?.history) ? rawSales.history.length : 0);
    const copilot = localCopilotOverride || rawState.copilot || ctx?.copilot || null;
    const sosFallback = rawState.sos || ctx?.sos || null;
    const date = rawState.date || ctx?.date || copilot?.forecast?.date || context?.date || '2026-11-17';
    const prefs = typeof ctx?.getPrefs === 'function' ? ctx.getPrefs() || {} : {};

    return { merchant, context, products, salesCount, copilot, sosFallback, date, prefs };
  }

  function renderChartSvg(snapshot, locale = getLocale()) {
    const svg = container.querySelector('#demandBarSvg');
    const titleEl = container.querySelector('#tooltipTitle');
    const metaEl = container.querySelector('#tooltipMeta');
    if (!svg) return;

    const hasProducts = snapshot.products.length > 0;
    const hasSales = snapshot.salesCount > 0;
    const forecast = hasProducts ? (snapshot.copilot?.forecast || snapshot.context?.forecast || null) : null;

    let series = [];
    if (chartMode === 'weekly') {
      if (hasProducts || hasSales) {
        const weeklySource = Array.isArray(forecast?.weekly) && forecast.weekly.length > 0
          ? forecast.weekly
          : WEEKLY_MOCKUP_BY_LOCALE[locale === 'en' ? 'en' : 'fr'];
        series = weeklySource.map((d) => {
          const rev = Number(d.projected_revenue ?? d.revenue ?? 0);
          const base = Math.max(1, Number(d.baseline ?? Math.round(rev * 0.85)));
          const deltaPct = Math.round(((rev - base) / base) * 100);
          const signedDelta = `${deltaPct >= 0 ? '+' : ''}${deltaPct}`;
          return {
            label: d.label,
            value: rev,
            baseline: base,
            note: d.note || '',
            isPeak: Boolean(d.is_peak ?? d.isPeak),
            meta: t('dashboard.chartWeekMeta', {
              revenue: formatInt(rev),
              delta: signedDelta,
            }, locale),
          };
        });
      }
    } else if (hasProducts) {
      const hourlyRaw = Array.isArray(forecast?.hourly_curve)
        ? forecast.hourly_curve
        : Array.isArray(forecast?.hourly)
          ? forecast.hourly
          : [];
      series = hourlyRaw.map((item) => {
        const rev = Number(item.projected_revenue ?? item.revenue ?? 0);
        const traffic = Number(item.pedestrian_traffic ?? item.traffic ?? 0);
        const isPeak = Boolean(item.is_peak ?? item.isPeak);
        const label = formatHourlyChartLabel(item, locale);
        const baseline = Math.round(rev * 0.78);
        return {
          label,
          value: rev,
          baseline,
          note: item.weather_condition || (
            isPeak
              ? t('dashboard.chartHourNotePeak', undefined, locale)
              : t('dashboard.chartHourNoteNormal', undefined, locale)
          ),
          isPeak,
          meta: t('dashboard.chartHourMeta', {
            revenue: formatInt(rev),
            traffic: formatInt(traffic),
          }, locale),
        };
      });
    }

    if (series.length === 0) {
      const emptyKey = chartMode === 'weekly' ? 'dashboard.weeklyEmptyText' : 'dashboard.chartEmptyText';
      svg.innerHTML = `<text x="320" y="110" text-anchor="middle" fill="var(--text-muted)" font-size="13">${escapeHtml(t(emptyKey, undefined, locale))}</text>`;
      if (titleEl) titleEl.textContent = t('dashboard.chartWaitingTitle', undefined, locale);
      if (metaEl) metaEl.textContent = t('dashboard.chartWaitingMeta', undefined, locale);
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

  function render(localeOverride) {
    const locale = localeOverride || getLocale();
    const snapshot = resolveSnapshot();
    const { merchant, context, products, copilot, sosFallback, date, prefs } = snapshot;

    const shopName = merchant?.name || t('shell.defaultShop', undefined, locale);
    const firstName = (typeof merchant?.owner_name === 'string' && merchant.owner_name.trim())
      ? merchant.owner_name.trim()
      : (prefs?.firstName?.trim() || '');
    const greeting = t('dashboard.greeting', { name: firstName || shopName }, locale);

    const currentWeather = extractCurrentWeather(context);
    const tempVal = currentWeather.temp_c ?? currentWeather.temperature_c;
    const tempLabel = tempVal !== undefined && tempVal !== null
      ? `${Number(tempVal) > 0 ? `+${tempVal}` : tempVal}°C`
      : (copilot?.forecast?.dominant_weather?.split(' ')[0] || '--°C');
    const weatherCondition = currentWeather.condition
      || currentWeather.description
      || currentWeather.summary
      || copilot?.forecast?.dominant_weather
      || (locale === 'en' ? 'Boston Weather' : 'Météo Boston');

    const eventsArr = Array.isArray(context?.events) ? context.events : [];
    const primaryEvent = eventsArr[0];
    const eventDelta = primaryEvent
      ? `${primaryEvent.title || primaryEvent.name || ''}${primaryEvent.time ? ` (${primaryEvent.time})` : ''}`.trim()
      : (context?.traffic?.note || t('dashboard.kpiFootfallFallback', undefined, locale));

    const hasProducts = products.length > 0;
    const forecast = hasProducts ? (copilot?.forecast || context?.forecast || null) : null;
    const brief = hasProducts
      ? (copilot?.brief || (copilot && (copilot.headline || copilot.summary || copilot.actions) ? copilot : null))
      : null;
    const sos = copilot?.sos || sosFallback || null;

    const alertProducts = products.filter((p) => isExpiringSoon(p) || isLowStock(p));
    const sortedStock = sortProductsByUrgency(products);
    const topFiveStock = sortedStock.slice(0, 5);
    const topPriorities = sortedStock.slice(0, 3);
    const totalUnits = products.reduce((sum, p) => sum + Number(p?.stock ?? 0), 0);

    const revDisplay = forecast ? `$${formatInt(forecast.projected_revenue)}` : '$0';
    const boostPct = Number(forecast?.boost_percentage ?? forecast?.baseline_delta_pct ?? 0);
    const revDelta = forecast
      ? t('dashboard.kpiRevenueDelta', { pct: boostPct }, locale)
      : t('dashboard.kpiRevenueWaiting', undefined, locale);
    const footfallVal = forecast ? (forecast.pedestrian_footfall ?? context?.traffic?.estimated_visitors) : null;
    const footfallDisplay = footfallVal !== null && footfallVal !== undefined ? formatInt(footfallVal) : '—';

    const briefHeadline = brief?.headline
      || (hasProducts
        ? t('dashboard.briefReadyHeadline', { shop: shopName }, locale)
        : t('dashboard.briefEmptyHeadline', undefined, locale));
    const briefText = brief?.text
      || brief?.summary
      || (hasProducts
        ? t('dashboard.briefReadyText', undefined, locale)
        : t('dashboard.briefEmptyText', undefined, locale));
    const briefStockNote = brief?.actions?.stock
      || (topFiveStock[0]
        ? t('dashboard.briefFallbackStock', { name: topFiveStock[0].name, stock: topFiveStock[0].stock ?? 0 }, locale)
        : t('dashboard.briefEmptyStock', undefined, locale));
    const briefHoursNote = brief?.actions?.hours
      || t('dashboard.briefFallbackHours', undefined, locale);
    const briefPromoNote = brief?.actions?.promotion
      || brief?.actions?.promo
      || t('dashboard.briefFallbackPromo', undefined, locale);

    const stockBarsHtml = topFiveStock.length > 0
      ? topFiveStock.map((p) => {
          const exp = isExpiringSoon(p);
          const low = isLowStock(p);
          const stock = Number(p?.stock ?? 0);
          const threshold = Number(p?.threshold ?? 10);
          const barColor = exp ? 'var(--color-brique)' : low ? 'var(--color-ocre)' : 'var(--color-patine-deep)';
          const fillPct = Math.min(100, Math.max(8, Math.round((stock / Math.max(1, threshold * 3)) * 100)));
          const days = Math.max(0, daysUntil(getExpiryDate(p)) ?? 0);
          const badge = exp
            ? `<span class="pill-badge pill-brique">${escapeHtml(t('common.expiryShort', { days }, locale))}</span>`
            : low
              ? `<span class="pill-badge pill-ocre">${escapeHtml(t('common.lowStock', undefined, locale))}</span>`
              : `<span class="pill-badge pill-patine">${escapeHtml(t('common.healthy', undefined, locale))}</span>`;
          return `
            <div class="stock-prod-row">
              <div class="stock-prod-head">
                <div class="stock-prod-name">
                  <button type="button" class="stock-prod-link" data-view="products" data-jump-view="products">
                    <strong>${escapeHtml(p.name)}</strong>
                  </button>
                  ${badge}
                </div>
                <span class="stock-prod-qty tabular"><strong>${escapeHtml(t('common.unitsShort', { count: stock }, locale))}</strong> / ${escapeHtml(t('common.thresholdPrefix', { threshold }, locale))}</span>
              </div>
              <div class="donut-bar-track">
                <div class="donut-bar-fill" style="width: ${fillPct}%; background-color: ${barColor};"></div>
              </div>
            </div>
          `;
        }).join('')
      : `
        <div class="popover-item" style="display: flex; align-items: center; justify-content: space-between; gap: 10px;">
          <span style="color: var(--text-muted);" data-i18n="dashboard.stockHealthEmpty">${escapeHtml(t('dashboard.stockHealthEmpty', undefined, locale))}</span>
          <button type="button" class="mini-action-btn" data-view="products" data-jump-view="products" data-i18n="common.add">${escapeHtml(t('common.add', undefined, locale))}</button>
        </div>
      `;

    const priorityRowsHtml = topPriorities.length > 0
      ? topPriorities.map((p) => {
          const exp = isExpiringSoon(p);
          const low = isLowStock(p);
          const stock = Number(p?.stock ?? 0);
          const threshold = Number(p?.threshold ?? 10);
          const days = Math.max(0, daysUntil(getExpiryDate(p)) ?? 0);
          const statusText = exp
            ? t('dashboard.priorityExpire', { days, stock }, locale)
            : low
              ? t('dashboard.priorityUnderThreshold', { stock, threshold }, locale)
              : t('dashboard.priorityHealthy', { stock }, locale);
          const targetView = exp ? 'sos' : 'products';
          const actionLabel = exp
            ? t('dashboard.priorityPromote', undefined, locale)
            : t('dashboard.prioritySeeStock', undefined, locale);
          return `
            <div class="priority-row">
              <div class="priority-left">
                <div class="monogram-badge">${escapeHtml(String(p.name || '?').slice(0, 2).toUpperCase())}</div>
                <div>
                  <strong>${escapeHtml(p.name)}</strong>
                  <span style="${exp ? 'color: var(--color-brique); font-weight: 600;' : ''}">${escapeHtml(statusText)}</span>
                </div>
              </div>
              <button type="button" class="mini-action-btn" data-jump-view="${targetView}">${escapeHtml(actionLabel)}</button>
            </div>
          `;
        }).join('')
      : `<p class="panel-sub" style="margin: 0;" data-i18n="dashboard.prioritiesEmpty">${escapeHtml(t('dashboard.prioritiesEmpty', undefined, locale))}</p>`;

    const sosCaption = sos?.caption
      || (hasProducts
        ? t('dashboard.socialFallbackWithProducts', {
            shop: shopName,
            location: merchant?.location || 'Boston',
            product: topFiveStock[0]?.name || (locale === 'en' ? 'today’s specials' : 'nos spécialités du jour'),
          }, locale)
        : t('dashboard.socialFallbackEmpty', undefined, locale));
    const sosOptimalTime = sos?.optimal_time || '16:15';
    const briefTime = brief?.generated_at || (locale === 'en' ? '8:15 AM' : '08h15');

    container.innerHTML = `
      <div class="view-header">
        <div>
          <p class="view-kicker" id="dashGreeting">${escapeHtml(greeting)}</p>
          <h1 class="view-title" id="dashShopHeading">${escapeHtml(t('dashboard.heading', { shop: shopName }, locale))}</h1>
        </div>

        <div class="view-actions">
          <span class="btn btn-secondary btn-sm" style="cursor: default;">${escapeHtml(t('dashboard.dateBadge', { date }, locale))}</span>
          <button type="button" class="btn btn-primary btn-sm" id="refreshBriefBtn" data-i18n="dashboard.refreshBriefBtn">${escapeHtml(t('dashboard.refreshBriefBtn', undefined, locale))}</button>
        </div>
      </div>

      <!-- Brief Matinal IA au premier plan -->
      <article class="card brief-hero-card">
        <div class="brief-hero-accent"></div>
        <div class="brief-hero-body">
          <div class="panel-head" style="margin-bottom: 10px;">
            <div>
              <h2 data-i18n="dashboard.briefTitle">${escapeHtml(t('dashboard.briefTitle', undefined, locale))}</h2>
              <p class="panel-sub" id="briefTimestamp">${escapeHtml(t('dashboard.briefTimestamp', { time: briefTime }, locale))}</p>
            </div>
            <button type="button" class="link-inline" data-jump-view="chat" data-i18n="dashboard.openCopilotLink">${escapeHtml(t('dashboard.openCopilotLink', undefined, locale))}</button>
          </div>
          <p class="brief-headline" id="dashBriefHeadline">${escapeHtml(briefHeadline)}</p>
          <p class="brief-summary-text" id="dashBriefSummary">${escapeHtml(briefText)}</p>
          <div class="brief-action-grid">
            <div class="brief-action-row">
              <span class="brief-dot" style="background: var(--color-brique);"></span>
              <div><strong data-i18n="dashboard.briefActionStockLabel">${escapeHtml(t('dashboard.briefActionStockLabel', undefined, locale))}</strong> <span id="briefStockNote">${escapeHtml(briefStockNote)}</span></div>
            </div>
            <div class="brief-action-row">
              <span class="brief-dot" style="background: var(--color-patine-deep);"></span>
              <div><strong data-i18n="dashboard.briefActionHoursLabel">${escapeHtml(t('dashboard.briefActionHoursLabel', undefined, locale))}</strong> <span>${escapeHtml(briefHoursNote)}</span></div>
            </div>
            <div class="brief-action-row">
              <span class="brief-dot" style="background: var(--color-marine);"></span>
              <div><strong data-i18n="dashboard.briefActionPromoLabel">${escapeHtml(t('dashboard.briefActionPromoLabel', undefined, locale))}</strong> <span>${escapeHtml(briefPromoNote)}</span></div>
            </div>
          </div>
        </div>
      </article>

      <!-- 4 KPI Cards -->
      <div class="kpi-grid">
        <article class="card kpi-card" data-kpi="revenue">
          <div class="kpi-card-top">
            <span class="kpi-label" data-i18n="dashboard.kpiRevenueLabel">${escapeHtml(t('dashboard.kpiRevenueLabel', undefined, locale))}</span>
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
            <span class="kpi-label" data-i18n="dashboard.kpiFootfallLabel">${escapeHtml(t('dashboard.kpiFootfallLabel', undefined, locale))}</span>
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
            <span class="kpi-label" data-i18n="dashboard.kpiAlertsLabel">${escapeHtml(t('dashboard.kpiAlertsLabel', undefined, locale))}</span>
            <div class="kpi-icon" style="background: var(--color-brique-tint); color: var(--color-brique);">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><circle cx="12" cy="16.5" r="0.6" fill="currentColor"/></svg>
            </div>
          </div>
          <div class="kpi-card-bottom">
            <strong class="kpi-value tabular" id="kpiAlertCount">${alertProducts.length}</strong>
            <span class="kpi-delta" style="color: ${alertProducts.length > 0 ? 'var(--color-brique)' : 'var(--color-patine-deep)'};">
              ${escapeHtml(alertProducts.length > 0 ? t('dashboard.kpiAlertsAction', undefined, locale) : t('dashboard.kpiAlertsOk', undefined, locale))}
            </span>
          </div>
        </article>

        <article class="card kpi-card" data-kpi="weather">
          <div class="kpi-card-top">
            <span class="kpi-label" data-i18n="dashboard.kpiWeatherLabel">${escapeHtml(t('dashboard.kpiWeatherLabel', undefined, locale))}</span>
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
              <h2 data-i18n="dashboard.forecastTitle">${escapeHtml(t('dashboard.forecastTitle', undefined, locale))}</h2>
              <p class="panel-sub" data-i18n="dashboard.forecastSubtitle">${escapeHtml(t('dashboard.forecastSubtitle', undefined, locale))}</p>
            </div>
            <div class="segmented" role="group" data-i18n-aria="dashboard.chartPeriodAria" aria-label="${escapeHtml(t('dashboard.chartPeriodAria', undefined, locale))}">
              <button type="button" class="segmented-btn ${chartMode === 'hourly' ? 'is-active' : ''}" data-chart-mode="hourly" aria-pressed="${chartMode === 'hourly'}" data-i18n="dashboard.chartModeHourly">${escapeHtml(t('dashboard.chartModeHourly', undefined, locale))}</button>
              <button type="button" class="segmented-btn ${chartMode === 'weekly' ? 'is-active' : ''}" data-chart-mode="weekly" aria-pressed="${chartMode === 'weekly'}" data-i18n="dashboard.chartModeWeekly">${escapeHtml(t('dashboard.chartModeWeekly', undefined, locale))}</button>
            </div>
          </div>

          <div class="chart-wrap">
            <div class="chart-tooltip tabular" id="chartTooltip">
              <strong id="tooltipTitle">${escapeHtml(t('dashboard.chartTooltipDefault', undefined, locale))}</strong>
              <div id="tooltipMeta" style="color: var(--text-muted);">—</div>
            </div>
            <svg id="demandBarSvg" viewBox="0 0 640 220" width="100%" height="220" data-i18n-aria="dashboard.chartAria" aria-label="${escapeHtml(t('dashboard.chartAria', undefined, locale))}"></svg>
            <div class="chart-legend">
              <span><i class="legend-dot" style="background: var(--color-patine-deep);"></i><span data-i18n="dashboard.chartLegendForecast">${escapeHtml(t('dashboard.chartLegendForecast', undefined, locale))}</span></span>
              <span><i class="legend-dot" style="background: var(--color-brique);"></i><span data-i18n="dashboard.chartLegendPeak">${escapeHtml(t('dashboard.chartLegendPeak', undefined, locale))}</span></span>
              <span><i class="legend-dot" style="background: var(--border-strong);"></i><span data-i18n="dashboard.chartLegendBaseline">${escapeHtml(t('dashboard.chartLegendBaseline', undefined, locale))}</span></span>
            </div>
          </div>
        </article>

        <article class="card panel-card stock-health-card">
          <div class="panel-head">
            <div>
              <h2 data-i18n="dashboard.stockHealthTitle">${escapeHtml(t('dashboard.stockHealthTitle', undefined, locale))}</h2>
              <p class="panel-sub" id="stockHealthSub">
                ${escapeHtml(t('dashboard.stockHealthSub', {
                  shown: topFiveStock.length,
                  total: products.length,
                  units: totalUnits,
                }, locale))}
              </p>
            </div>
            <button type="button" class="link-inline" data-view="products" data-jump-view="products" data-i18n="shell.navProducts">${escapeHtml(t('shell.navProducts', undefined, locale))}</button>
          </div>

          <div class="stock-product-bars" id="stockProductBars">${stockBarsHtml}</div>

          <div class="stock-health-footer">
            <button type="button" class="link-inline" data-view="products" data-jump-view="products" data-i18n="dashboard.stockHealthSeeAll">${escapeHtml(t('dashboard.stockHealthSeeAll', undefined, locale))}</button>
          </div>
        </article>
      </div>

      <!-- 2 Cartes inférieures -->
      <div class="dash-bottom-grid">
        <article class="card panel-card">
          <div class="panel-head">
            <div>
              <h3 data-i18n="dashboard.prioritiesTitle">${escapeHtml(t('dashboard.prioritiesTitle', undefined, locale))}</h3>
              <p class="panel-sub" data-i18n="dashboard.prioritiesSub">${escapeHtml(t('dashboard.prioritiesSub', undefined, locale))}</p>
            </div>
            <button type="button" class="link-inline" data-view="products" data-jump-view="products" data-i18n="common.viewAll">${escapeHtml(t('common.viewAll', undefined, locale))}</button>
          </div>
          <div class="priority-list" id="dashPriorityList">${priorityRowsHtml}</div>
        </article>

        <article class="card panel-card">
          <div class="panel-head">
            <div>
              <h3 data-i18n="dashboard.socialCardTitle">${escapeHtml(t('dashboard.socialCardTitle', undefined, locale))}</h3>
              <p class="panel-sub">${escapeHtml(t('dashboard.socialCardSub', { time: sosOptimalTime }, locale))}</p>
            </div>
            <button type="button" class="link-inline" data-jump-view="sos" data-i18n="common.customize">${escapeHtml(t('common.customize', undefined, locale))}</button>
          </div>
          <div class="sos-dash-box" id="dashSosPreview">${escapeHtml(sosCaption)}</div>
          <button type="button" class="btn btn-primary" id="dashCopySosBtn" data-i18n="dashboard.socialCopyBtn" style="width: 100%;">${escapeHtml(t('dashboard.socialCopyBtn', undefined, locale))}</button>
        </article>
      </div>
    `;

    renderChartSvg(snapshot, locale);

    container.querySelectorAll('[data-chart-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chartMode = btn.getAttribute('data-chart-mode') === 'weekly' ? 'weekly' : 'hourly';
        container.querySelectorAll('[data-chart-mode]').forEach((b) => {
          const active = b.getAttribute('data-chart-mode') === chartMode;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        renderChartSvg(resolveSnapshot(), getLocale());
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
      const activeLocale = getLocale();
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(sosCaption).catch(() => {});
      }
      const btn = container.querySelector('#dashCopySosBtn');
      if (btn) btn.textContent = t('common.copiedToClipboard', undefined, activeLocale);
      ctx?.showToast?.(
        t('dashboard.toastPostCopiedTitle', undefined, activeLocale),
        t('dashboard.toastPostCopiedDesc', undefined, activeLocale),
      );
      clearTimeout(copyResetTimer);
      copyResetTimer = setTimeout(() => {
        const currentBtn = container.querySelector('#dashCopySosBtn');
        if (currentBtn) {
          currentBtn.textContent = t('dashboard.socialCopyBtn', undefined, getLocale());
        }
      }, 1800);
    });

    container.querySelector('#refreshBriefBtn')?.addEventListener('click', async () => {
      const current = resolveSnapshot();
      const activeLocale = getLocale();
      if (current.products.length === 0) {
        ctx?.showToast?.(
          t('dashboard.toastEmptyCatalogTitle', undefined, activeLocale),
          t('dashboard.toastEmptyCatalogDesc', undefined, activeLocale),
        );
        return;
      }
      if (typeof ctx?.consumeAiQuota === 'function' && !ctx.consumeAiQuota('brief')) {
        return;
      }
      if (typeof ctx?.api?.generateCopilot !== 'function') return;

      const btn = container.querySelector('#refreshBriefBtn');
      if (btn) btn.disabled = true;

      try {
        const nextCopilot = await ctx.api.generateCopilot(current.date, activeLocale);
        localCopilotOverride = nextCopilot;
        if (typeof ctx?.setCopilot === 'function') {
          ctx.setCopilot(nextCopilot);
        }
        const postLocale = getLocale();
        render(postLocale);
        ctx?.showToast?.(
          t('dashboard.toastBriefUpdatedTitle', undefined, postLocale),
          t('dashboard.toastBriefUpdatedDesc', { count: current.products.length }, postLocale),
        );
      } catch (err) {
        const errLocale = getLocale();
        ctx?.showToast?.(
          t('dashboard.toastAiErrorTitle', undefined, errLocale),
          err?.message || t('dashboard.toastAiErrorDesc', undefined, errLocale),
          'error',
        );
      } finally {
        const currentBtn = container.querySelector('#refreshBriefBtn');
        if (currentBtn) currentBtn.disabled = false;
      }
    });
  }

  const unsubscribeLocale = onLocaleChange((nextLocale) => {
    render(nextLocale);
    applyTranslations(container, nextLocale);
  });

  const cleanup = () => {
    clearTimeout(copyResetTimer);
    unsubscribeLocale();
  };
  container.__shopiqDashboardCleanup = cleanup;

  render(getLocale());

  return {
    refresh() {
      localCopilotOverride = null;
      render(getLocale());
    },
    destroy: cleanup,
  };
}
