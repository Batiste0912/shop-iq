import { renderOnboardingViewHtml } from './onboardingView.ts';
import type { AppStateData } from './appState.ts';

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getActiveViewHtml(state: AppStateData): string {
  if (!state.onboardingCompleted || !state.merchant) {
    return renderOnboardingViewHtml();
  }

  const merchant = state.merchant;
  const products = state.products || [];
  const weather = state.weather || [];
  const events = state.events || [];

  const totalStock = products.reduce((acc, p) => acc + Number(p.stock || 0), 0);
  const lowStockCount = products.filter((p) => Number(p.stock || 0) <= Number(p.threshold || 10)).length;
  const perishableCount = products.filter((p) => Number(p.perishable) === 1).length;

  const criticalPerishable =
    products
      .filter((p) => Number(p.perishable) === 1 && p.expiry_date)
      .sort((a, b) => String(a.expiry_date || '').localeCompare(String(b.expiry_date || '')))[0] ||
    products[0];

  const firstWeather = (weather[0] || {}) as {
    temp_c?: number;
    temperature_c?: number;
    condition?: string;
    description?: string;
  };
  const currentTemp = Number(firstWeather.temp_c ?? firstWeather.temperature_c ?? -2);
  const currentCondition = String(firstWeather.condition || firstWeather.description || 'Froid Sec');

  const weatherPills = weather
    .slice(0, 8)
    .map((raw) => {
      const w = raw as { hour: number; temp_c?: number; temperature_c?: number; condition?: string; description?: string };
      const t = Number(w.temp_c ?? w.temperature_c ?? 0);
      const cond = String(w.condition || w.description || 'Boston').split(' ')[0];
      return `
        <div style="display: flex; flex-direction: column; align-items: center; padding: 8px 10px; border-radius: var(--radius-sm); background-color: var(--bg-subtle); border: 1px solid var(--border-hairline); min-width: 66px;">
          <span style="font-size: 11px; font-weight: 600; color: var(--text-muted);">${escapeHtml(w.hour)}h00</span>
          <span class="tabular" style="font-size: 13px; font-weight: 700; color: var(--text-primary); margin: 3px 0;">${t > 0 ? `+${t}` : t}°C</span>
          <span style="font-size: 10.5px; color: var(--text-secondary); white-space: nowrap;">${escapeHtml(cond)}</span>
        </div>
      `;
    })
    .join('');

  const eventsList =
    events
      .slice(0, 3)
      .map((raw) => {
        const e = raw as { name?: string; title?: string; time?: string; location?: string; impact?: string; impact_level?: string };
        const title = e.name || e.title || 'Événement local';
        const impact = e.impact || e.impact_level || 'Affluence accrue';
        return `
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 11px 12px; border-radius: var(--radius-md); background-color: var(--bg-subtle); border: 1px solid var(--border-hairline);">
            <div style="display: flex; align-items: center; gap: 10px; min-width: 0;">
              <span style="width: 8px; height: 8px; border-radius: 50%; background-color: var(--color-brique); flex-shrink: 0;"></span>
              <div>
                <p style="margin: 0; font-size: 12.5px; font-weight: 600; color: var(--text-primary);">${escapeHtml(title)}</p>
                <p style="margin: 2px 0 0; font-size: 11.5px; color: var(--text-muted);">${escapeHtml(e.time || '')} · ${escapeHtml(e.location || 'Boston')}</p>
              </div>
            </div>
            <span class="pill-badge pill-patine">${escapeHtml(impact)}</span>
          </div>
        `;
      })
      .join('') ||
    `<p style="font-size: 12.5px; color: var(--text-muted); margin: 0;">Aucun grand événement majeur programmé aujourd'hui.</p>`;

  const productsRows =
    products
      .map((p) => {
        const isLow = Number(p.stock || 0) <= Number(p.threshold || 10);
        const hasDluo = Number(p.perishable) === 1 && p.expiry_date;
        return `
          <tr>
            <td>
              <strong style="display: block; color: var(--text-primary);">${escapeHtml(p.name)}</strong>
              ${Number(p.perishable) === 1 ? '<span class="pill-badge pill-ocre" style="margin-top: 4px;">Périssable</span>' : ''}
            </td>
            <td style="color: var(--text-secondary); font-size: 12.5px;">${escapeHtml(p.category)}</td>
            <td class="tabular" style="font-weight: 700; color: var(--text-primary);">$${Number(p.price).toFixed(2)}</td>
            <td class="tabular" style="color: var(--text-muted);">$${Number(p.cost).toFixed(2)}</td>
            <td>
              <span class="pill-badge ${isLow ? 'pill-brique' : 'pill-patine'} tabular">${Number(p.stock)} unités</span>
            </td>
            <td style="font-size: 12.5px;">
              ${
                hasDluo
                  ? `<span style="font-weight: 600; color: var(--color-brique);">${escapeHtml(p.expiry_date)}</span>`
                  : '<span style="color: var(--text-muted);">Non applicable</span>'
              }
            </td>
          </tr>
        `;
      })
      .join('') ||
    `<tr><td colspan="6" style="padding: 24px; text-align: center; color: var(--text-muted);">Aucun produit configuré.</td></tr>`;

  const locationTag = String(merchant.location || 'Boston').replace(/[^a-zA-Z0-9]/g, '');

  return `
    <div id="real-dashboard-view" class="container" style="padding-top: 28px; padding-bottom: 48px; display: flex; flex-direction: column; gap: 22px;">

      <!-- Merchant Identity Banner -->
      <header class="card panel-card" style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px;">
        <div style="display: flex; align-items: center; gap: 16px;">
          <div style="display: flex; align-items: center; justify-content: center; width: 52px; height: 52px; border-radius: var(--radius-md); background-color: var(--color-patine-deep); color: #FFFFFF; font-family: var(--font-display); font-size: 22px;">
            ${escapeHtml(String(merchant.name || 'S').charAt(0).toUpperCase())}
          </div>
          <div>
            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px;">
              <h1 id="merchant-display-name" style="margin: 0; font-family: var(--font-display); font-size: 24px; color: var(--text-primary);">
                ${escapeHtml(merchant.name)}
              </h1>
              <span class="pill-badge pill-patine">100% Réel &amp; Autonome</span>
            </div>
            <p style="margin: 4px 0 0; font-size: 13px; color: var(--text-secondary); display: flex; flex-wrap: wrap; align-items: center; gap: 8px;">
              <strong style="color: var(--text-primary);">${escapeHtml(merchant.location)}</strong>
              <span>•</span>
              <span>${escapeHtml(merchant.activity_type)}</span>
              ${merchant.instagram_handle ? `<span>•</span><span style="color: var(--color-patine-deep); font-weight: 600;">${escapeHtml(merchant.instagram_handle)}</span>` : ''}
            </p>
          </div>
        </div>

        <div style="display: flex; align-items: center; gap: 10px;">
          <a href="/app.html" class="btn btn-primary btn-sm">Ouvrir l'espace ShopIQ</a>
          <button id="reconfigure-btn" type="button" class="btn btn-secondary btn-sm">
            Reconfigurer l'enseigne
          </button>
        </div>
      </header>

      <!-- KPI Summary -->
      <div class="kpi-grid" style="margin-bottom: 0;">
        <article class="card kpi-card">
          <span class="kpi-label">Références actives</span>
          <strong class="kpi-value tabular">${products.length}</strong>
        </article>
        <article class="card kpi-card">
          <span class="kpi-label">Unités en stock</span>
          <strong class="kpi-value tabular">${totalStock}</strong>
        </article>
        <article class="card kpi-card">
          <span class="kpi-label">Alertes stock bas</span>
          <strong class="kpi-value tabular" style="color: ${lowStockCount > 0 ? 'var(--color-brique)' : 'var(--color-patine-deep)'};">${lowStockCount}</strong>
        </article>
        <article class="card kpi-card">
          <span class="kpi-label">Produits périssables</span>
          <strong class="kpi-value tabular" style="color: var(--color-ocre);">${perishableCount}</strong>
        </article>
      </div>

      <!-- Brief Matinal IA Spotlight -->
      <article class="card brief-hero-card" style="margin-bottom: 0;">
        <div class="brief-hero-accent"></div>
        <div class="brief-hero-body">
          <div class="panel-head" style="margin-bottom: 10px;">
            <div>
              <h2>Brief Matinal IA</h2>
              <p class="panel-sub">Copilote ShopIQ · Contexte Boston en direct</p>
            </div>
            <span class="pill-badge pill-marine">Copilote IA Gemini</span>
          </div>
          <div id="morning-brief-content" class="brief-summary-text" style="margin-bottom: 0;">
            <p style="margin: 0 0 10px;">
              Bonjour <strong>${escapeHtml(merchant.name)}</strong> ! Ce matin à <strong>${escapeHtml(merchant.location)}</strong>, la température avoisine les <strong>${currentTemp}°C</strong> (${escapeHtml(currentCondition.toLowerCase())}).
            </p>
            <div class="brief-action-row">
              <span class="brief-dot" style="background: var(--color-brique);"></span>
              <div>
                <strong>Focus DLUO &amp; Stock :</strong> Surveillez en priorité <strong>${escapeHtml(criticalPerishable ? criticalPerishable.name : 'votre stock périssable')}</strong>${criticalPerishable && criticalPerishable.expiry_date ? ` (date limite : <strong>${escapeHtml(criticalPerishable.expiry_date)}</strong>)` : ''}. Préparez un volume adapté à la météo hivernale.
              </div>
            </div>
          </div>
        </div>
      </article>

      <!-- Autonomous Boston Context: Weather + Events -->
      <div class="two-col-grid">
        <article class="card panel-card">
          <div class="panel-head">
            <div>
              <h3>Météo Boston Hivernale</h3>
              <p class="panel-sub">Données horaires locales</p>
            </div>
            <span class="pill-badge pill-patine tabular">${currentTemp > 0 ? `+${currentTemp}` : currentTemp}°C · ${escapeHtml(currentCondition)}</span>
          </div>
          <div style="display: flex; gap: 8px; overflow-x: auto; padding-bottom: 4px;">
            ${weatherPills}
          </div>
        </article>

        <article class="card panel-card">
          <div class="panel-head">
            <div>
              <h3>Événements Boston</h3>
              <p class="panel-sub">Flux piéton et attractivité du jour</p>
            </div>
          </div>
          <div style="display: flex; flex-direction: column; gap: 10px;">
            ${eventsList}
          </div>
        </article>
      </div>

      <!-- SOS Marketing Preview -->
      <article class="card panel-card">
        <div class="panel-head">
          <div>
            <h3>Réseaux sociaux · Post Flash</h3>
            <p class="panel-sub">Généré sur mesure pour booster vos heures creuses</p>
          </div>
          <button id="copy-post-btn" type="button" class="btn btn-secondary btn-sm">Copier le texte</button>
        </div>
        <div class="sos-dash-box" style="margin-bottom: 0;">
          Froid sur ${escapeHtml(merchant.location)} ! Réchauffez-vous chez ${escapeHtml(merchant.name)} avec notre ${escapeHtml(criticalPerishable ? criticalPerishable.name : 'spécialité')} préparée minute. Mentionnez ce post pour -10% jusqu'à 15h ! #BostonWinter #${escapeHtml(locationTag)}
        </div>
      </article>

      <!-- Real Products Inventory Management -->
      <article class="card panel-card">
        <div class="panel-head">
          <div>
            <h3>Inventaire Réel &amp; Suivi DLUO</h3>
            <p class="panel-sub">Données issues directement de votre base de données SQLite locale.</p>
          </div>
          <span class="pill-badge pill-marine tabular">Total : ${totalStock} unités (${lowStockCount} alertes)</span>
        </div>

        <div class="table-scroll">
          <table class="shop-table">
            <thead>
              <tr>
                <th>Produit</th>
                <th>Catégorie</th>
                <th>Prix</th>
                <th>Coût</th>
                <th>Stock Actuel</th>
                <th>DLUO / Expiration</th>
              </tr>
            </thead>
            <tbody>
              ${productsRows}
            </tbody>
          </table>
        </div>
      </article>

    </div>
  `;
}
