import { updateMerchant as defaultUpdateMerchant } from '../api.js';

const PREFS_STORAGE_KEY = 'shopiq_settings_prefs';
const AI_USAGE_STORAGE_KEY = 'shopiq_ai_usage';

/**
 * Escape HTML special characters for safe template rendering.
 * @param {unknown} value
 * @returns {string}
 */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Safely read and parse a JSON object from localStorage.
 * @param {string} key
 * @param {Record<string, any>} fallback
 * @returns {Record<string, any>}
 */
function readStoredJson(key, fallback) {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return { ...fallback };
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? { ...fallback, ...parsed } : { ...fallback };
  } catch {
    return { ...fallback };
  }
}

/**
 * Safely write a JSON object to localStorage.
 * @param {string} key
 * @param {Record<string, any>} value
 */
function writeStoredJson(key, value) {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

/**
 * Mount the Mon Commerce & Préférences view into `container`.
 * Connected to PUT /api/merchant while persisting first name (prénom),
 * theme/sidebar preferences, 3 granular toggles, and AI quota/rate-limit in localStorage/ctx.
 *
 * @param {HTMLElement} container
 * @param {Record<string, any>} [ctx]
 * @returns {{ refresh: () => void }}
 */
export function mountSettingsView(container, ctx = {}) {
  const api = ctx?.api || { updateMerchant: defaultUpdateMerchant };

  const defaultPrefs = {
    firstName: '',
    toggles: {
      morningBrief: true,
      lowStockAlert: true,
      weatherAlert: true,
    },
    sidebarStyle: 'patine',
  };

  function loadPrefs() {
    const stored = readStoredJson(PREFS_STORAGE_KEY, defaultPrefs);
    return {
      firstName: typeof stored.firstName === 'string' ? stored.firstName : '',
      toggles: {
        morningBrief: stored.toggles?.morningBrief !== undefined ? Boolean(stored.toggles.morningBrief) : true,
        lowStockAlert: stored.toggles?.lowStockAlert !== undefined ? Boolean(stored.toggles.lowStockAlert) : true,
        weatherAlert: stored.toggles?.weatherAlert !== undefined ? Boolean(stored.toggles.weatherAlert) : true,
      },
      sidebarStyle: stored.sidebarStyle === 'marine' ? 'marine' : 'patine',
    };
  }

  let prefs = loadPrefs();

  function savePrefs() {
    writeStoredJson(PREFS_STORAGE_KEY, prefs);
  }

  function getMerchantData() {
    const m = ctx?.merchant || ctx?.state?.merchant || {};
    return {
      name: m.name || '',
      location: m.location || '',
      category: m.category || m.activity_type || '',
      instagram: m.instagram || m.instagram_handle || '',
    };
  }

  function getUsageSnapshot() {
    if (typeof ctx?.getAiUsage === 'function') {
      const raw = ctx.getAiUsage() || {};
      const used = Number(raw.used ?? raw.count ?? raw.calls ?? 0);
      const limit = Math.max(1, Number(raw.limit ?? 20));
      return {
        used,
        limit,
        hardLimit: Boolean(raw.hardLimit),
        chat: Number(raw.chat ?? used),
        sos: Number(raw.sos ?? 0),
        brief: Number(raw.brief ?? 0),
      };
    }
    const stored = readStoredJson(AI_USAGE_STORAGE_KEY, {
      used: 4,
      limit: 50,
      hardLimit: false,
      chat: 2,
      sos: 1,
      brief: 1,
    });
    const used = Number(stored.used ?? ((stored.chat || 0) + (stored.sos || 0) + (stored.brief || 0)));
    return {
      used,
      limit: Math.max(1, Number(stored.limit ?? 50)),
      hardLimit: Boolean(stored.hardLimit),
      chat: Number(stored.chat ?? 0),
      sos: Number(stored.sos ?? 0),
      brief: Number(stored.brief ?? 0),
    };
  }

  function getCurrentTheme() {
    return ctx?.theme || ctx?.state?.theme || globalThis.document?.documentElement?.getAttribute?.('data-theme') || 'light';
  }

  function getCurrentSidebar() {
    return ctx?.sidebar || ctx?.state?.sidebar || 'expanded';
  }

  const initialMerchant = getMerchantData();
  const initialTheme = getCurrentTheme();
  const initialSidebar = getCurrentSidebar();

  container.innerHTML = `
    <div class="view-header">
      <div>
        <p class="view-kicker">Compte, identité et préférences d'interface</p>
        <h1 class="view-title">Mon Commerce</h1>
      </div>
    </div>

    <div class="two-col-grid">
      <div style="display: flex; flex-direction: column; gap: 20px;">
        <article class="card panel-card">
          <div class="panel-head">
            <div>
              <h2>Identité du commerce</h2>
              <p class="panel-sub">Ces informations personnalisent vos briefs et posts marketing</p>
            </div>
          </div>

          <form id="settingsMerchantForm" style="display: flex; flex-direction: column; gap: 14px;">
            <div class="two-col-grid" style="gap: 12px;">
              <div>
                <label class="field-label" for="setFirstNameInput">Votre prénom</label>
                <input class="field-input" type="text" id="setFirstNameInput" name="firstName" placeholder="Votre prénom" value="${escapeHtml(prefs.firstName)}">
              </div>
              <div>
                <label class="field-label" for="setShopInput">Nom de l'enseigne</label>
                <input class="field-input" type="text" id="setShopInput" name="name" placeholder="Nom du commerce" value="${escapeHtml(initialMerchant.name)}" required>
              </div>
            </div>

            <div>
              <label class="field-label" for="setLocationInput">Emplacement / Quartier</label>
              <input class="field-input" type="text" id="setLocationInput" name="location" placeholder="Quartier ou adresse" value="${escapeHtml(initialMerchant.location)}" required>
            </div>

            <div class="two-col-grid" style="gap: 12px;">
              <div>
                <label class="field-label" for="setCategoryInput">Activité</label>
                <input class="field-input" type="text" id="setCategoryInput" name="category" placeholder="Catégorie d'activité" value="${escapeHtml(initialMerchant.category)}">
              </div>
              <div>
                <label class="field-label" for="setIgInput">Instagram</label>
                <input class="field-input" type="text" id="setIgInput" name="instagram" placeholder="@votrecompte" value="${escapeHtml(initialMerchant.instagram)}">
              </div>
            </div>

            <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
              <button type="submit" class="btn btn-primary" data-action="save-merchant">Enregistrer les modifications</button>
              <span id="merchantSaveFeedback" class="is-hidden" style="font-size: 12.5px;" hidden></span>
            </div>
          </form>
        </article>

        <article class="card panel-card ai-quota-card">
          <div class="panel-head">
            <div>
              <h2>Quota &amp; utilisation IA</h2>
              <p class="panel-sub">Suivi journalier des appels IA · Réinitialisation à minuit</p>
            </div>
            <span class="pill-badge pill-patine" id="aiQuotaStatusBadge">Disponible</span>
          </div>

          <div class="ai-quota-meter">
            <div class="ai-quota-head">
              <div class="ai-quota-count">
                <strong class="ai-quota-big tabular" id="aiQuotaUsed">0</strong>
                <span class="tabular" id="aiQuotaMaxLabel">/ 20 requêtes aujourd'hui</span>
              </div>
              <strong class="ai-quota-remaining tabular" id="aiQuotaRemaining">20 restantes</strong>
            </div>
            <div class="ai-quota-track">
              <div class="ai-quota-fill" id="aiQuotaFill" style="width: 0%;"></div>
            </div>
          </div>

          <div class="ai-breakdown-grid">
            <div class="ai-breakdown-tile">
              <span>Copilote IA</span>
              <strong class="tabular" id="aiCountChat">0</strong>
            </div>
            <div class="ai-breakdown-tile">
              <span>Réseaux sociaux</span>
              <strong class="tabular" id="aiCountSos">0</strong>
            </div>
            <div class="ai-breakdown-tile">
              <span>Brief Matinal</span>
              <strong class="tabular" id="aiCountBrief">0</strong>
            </div>
          </div>

          <div class="pref-row">
            <div>
              <strong style="display: block; font-size: 13.5px;">Plafond journalier</strong>
              <span style="font-size: 12px; color: var(--text-muted);">Limite maximale d'appels par jour</span>
            </div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
              <input class="field-input tabular" type="number" id="aiQuotaLimitInput" name="aiLimit" aria-label="Plafond journalier IA" min="1" max="1000" style="width: 84px; padding: 6px 10px;">
              <div class="segmented" role="group" aria-label="Plafond journalier IA">
                <button type="button" class="segmented-btn" data-ai-limit="20">20 / j</button>
                <button type="button" class="segmented-btn" data-ai-limit="50">50 / j</button>
                <button type="button" class="segmented-btn" data-ai-limit="100">100 / j</button>
              </div>
            </div>
          </div>

          <div class="pref-row">
            <div>
              <strong style="display: block; font-size: 13px;">Blocage à 100% du quota (limite stricte)</strong>
              <span style="font-size: 12px; color: var(--text-muted);">Bloque les requêtes une fois le quota atteint</span>
            </div>
            <label class="ios-switch">
              <input type="checkbox" id="aiHardLimitToggle" name="aiHardLimit" data-action="toggle-hard-limit">
              <span class="ios-slider"></span>
            </label>
          </div>

          <div class="ai-quota-footer">
            <span>Prochaine réinitialisation à 00h00</span>
            <button type="button" class="mini-action-btn" id="aiResetUsageBtn" data-action="reset-ai-usage">Réinitialiser</button>
          </div>
        </article>
      </div>

      <div style="display: flex; flex-direction: column; gap: 20px;">
        <article class="card panel-card" style="display: flex; flex-direction: column; gap: 14px;">
          <div class="panel-head" style="margin-bottom: 4px;">
            <div>
              <h2>Préférences d'affichage</h2>
              <p class="panel-sub">Thème de l'application et comportement de la barre latérale</p>
            </div>
          </div>

          <div class="pref-row">
            <div>
              <strong style="display: block; font-size: 13.5px;">Thème de l'application</strong>
              <span style="font-size: 12px; color: var(--text-muted);">Clair (Pierre) ou Sombre (Marine)</span>
            </div>
            <div class="segmented" role="group" aria-label="Thème de l'application">
              <button type="button" class="segmented-btn ${initialTheme === 'light' ? 'is-active' : ''}" data-theme="light" aria-pressed="${initialTheme === 'light'}">Clair</button>
              <button type="button" class="segmented-btn ${initialTheme === 'dark' ? 'is-active' : ''}" data-theme="dark" aria-pressed="${initialTheme === 'dark'}">Sombre</button>
            </div>
          </div>

          <div class="pref-row">
            <div>
              <strong style="display: block; font-size: 13.5px;">Barre latérale</strong>
              <span style="font-size: 12px; color: var(--text-muted);">Mode étendu ou compact (réduit)</span>
            </div>
            <div class="segmented" role="group" aria-label="Mode de la barre latérale">
              <button type="button" class="segmented-btn ${initialSidebar === 'expanded' ? 'is-active' : ''}" data-sidebar="expanded" aria-pressed="${initialSidebar === 'expanded'}">Étendue</button>
              <button type="button" class="segmented-btn ${initialSidebar === 'collapsed' ? 'is-active' : ''}" data-sidebar="collapsed" aria-pressed="${initialSidebar === 'collapsed'}">Compacte</button>
            </div>
          </div>

          <div class="pref-row">
            <div>
              <strong style="display: block; font-size: 13.5px;">Couleur barre latérale</strong>
              <span style="font-size: 12px; color: var(--text-muted);">Patine Profond ou Marine Classique</span>
            </div>
            <div class="segmented" role="group" aria-label="Couleur de la barre latérale">
              <button type="button" class="segmented-btn ${prefs.sidebarStyle === 'patine' ? 'is-active' : ''}" data-sidebar-style="patine" aria-pressed="${prefs.sidebarStyle === 'patine'}">Patine</button>
              <button type="button" class="segmented-btn ${prefs.sidebarStyle === 'marine' ? 'is-active' : ''}" data-sidebar-style="marine" aria-pressed="${prefs.sidebarStyle === 'marine'}">Marine</button>
            </div>
          </div>
        </article>

        <article class="card panel-card" style="display: flex; flex-direction: column; gap: 10px;">
          <div class="panel-head" style="margin-bottom: 4px;">
            <div>
              <h3>Alertes automatiques</h3>
              <p class="panel-sub">Notifications terrain et seuils critiques</p>
            </div>
          </div>

          <div class="pref-row">
            <div>
              <strong style="display: block; font-size: 13px;">Brief matinal à 08h00</strong>
              <span style="font-size: 12px; color: var(--text-muted);">Synthèse météo et stocks critiques</span>
            </div>
            <label class="ios-switch">
              <input type="checkbox" id="toggleMorningBrief" name="morningBrief" ${prefs.toggles.morningBrief ? 'checked' : ''}>
              <span class="ios-slider"></span>
            </label>
          </div>

          <div class="pref-row">
            <div>
              <strong style="display: block; font-size: 13px;">Alerte seuil de stock bas</strong>
              <span style="font-size: 12px; color: var(--text-muted);">Prévenir avant la rupture</span>
            </div>
            <label class="ios-switch">
              <input type="checkbox" id="toggleLowStock" name="lowStockAlert" ${prefs.toggles.lowStockAlert ? 'checked' : ''}>
              <span class="ios-slider"></span>
            </label>
          </div>

          <div class="pref-row">
            <div>
              <strong style="display: block; font-size: 13px;">Changement météo soudain</strong>
              <span style="font-size: 12px; color: var(--text-muted);">Pluie ou chute de température</span>
            </div>
            <label class="ios-switch">
              <input type="checkbox" id="toggleWeatherShift" name="weatherAlert" ${prefs.toggles.weatherAlert ? 'checked' : ''}>
              <span class="ios-slider"></span>
            </label>
          </div>
        </article>
      </div>
    </div>
  `;

  const merchantForm = container.querySelector('#settingsMerchantForm');
  const firstNameInput = container.querySelector('#setFirstNameInput');
  const shopInput = container.querySelector('#setShopInput');
  const locationInput = container.querySelector('#setLocationInput');
  const categoryInput = container.querySelector('#setCategoryInput');
  const igInput = container.querySelector('#setIgInput');
  const merchantFeedback = container.querySelector('#merchantSaveFeedback');

  const quotaStatusBadge = container.querySelector('#aiQuotaStatusBadge');
  const quotaUsedEl = container.querySelector('#aiQuotaUsed');
  const quotaMaxLabelEl = container.querySelector('#aiQuotaMaxLabel');
  const quotaRemainingEl = container.querySelector('#aiQuotaRemaining');
  const quotaFillEl = container.querySelector('#aiQuotaFill');
  const countChatEl = container.querySelector('#aiCountChat');
  const countSosEl = container.querySelector('#aiCountSos');
  const countBriefEl = container.querySelector('#aiCountBrief');
  const quotaLimitInput = container.querySelector('#aiQuotaLimitInput');
  const quotaPresetButtons = Array.from(container.querySelectorAll('[data-ai-limit]'));
  const hardLimitToggle = container.querySelector('#aiHardLimitToggle');
  const resetUsageBtn = container.querySelector('#aiResetUsageBtn');

  const themeButtons = Array.from(container.querySelectorAll('[data-theme]'));
  const sidebarButtons = Array.from(container.querySelectorAll('[data-sidebar]'));
  const sidebarStyleButtons = Array.from(container.querySelectorAll('[data-sidebar-style]'));

  const toggleMorningBrief = container.querySelector('#toggleMorningBrief');
  const toggleLowStock = container.querySelector('#toggleLowStock');
  const toggleWeatherShift = container.querySelector('#toggleWeatherShift');

  function renderQuotaCard() {
    const usage = getUsageSnapshot();
    const total = usage.used;
    const limit = Math.max(1, usage.limit);
    const remaining = Math.max(0, limit - total);
    const pct = Math.min(100, Math.round((total / limit) * 100));

    quotaUsedEl.textContent = String(total);
    quotaMaxLabelEl.textContent = `/ ${limit} requêtes aujourd'hui`;
    quotaRemainingEl.textContent = remaining > 0
      ? `${remaining} restante${remaining > 1 ? 's' : ''}`
      : 'Quota atteint';

    countChatEl.textContent = String(usage.chat);
    countSosEl.textContent = String(usage.sos);
    countBriefEl.textContent = String(usage.brief);
    quotaLimitInput.value = String(limit);
    hardLimitToggle.checked = Boolean(usage.hardLimit);

    quotaFillEl.style.width = `${pct}%`;
    if (total >= limit) {
      quotaFillEl.style.backgroundColor = 'var(--color-brique)';
      quotaStatusBadge.textContent = 'Limite atteinte';
      quotaStatusBadge.className = 'pill-badge pill-brique';
    } else if (pct >= 80) {
      quotaFillEl.style.backgroundColor = 'var(--color-ocre)';
      quotaStatusBadge.textContent = 'Seuil proche';
      quotaStatusBadge.className = 'pill-badge pill-ocre';
    } else {
      quotaFillEl.style.backgroundColor = 'var(--color-patine-deep)';
      quotaStatusBadge.textContent = 'Disponible';
      quotaStatusBadge.className = 'pill-badge pill-patine';
    }

    for (const btn of quotaPresetButtons) {
      const val = Number(btn.getAttribute('data-ai-limit'));
      btn.classList.toggle('is-active', val === limit);
    }
  }

  function renderAppearanceButtons() {
    const theme = getCurrentTheme();
    for (const btn of themeButtons) {
      const active = btn.getAttribute('data-theme') === theme;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    const sidebar = getCurrentSidebar();
    for (const btn of sidebarButtons) {
      const active = btn.getAttribute('data-sidebar') === sidebar;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    for (const btn of sidebarStyleButtons) {
      const active = btn.getAttribute('data-sidebar-style') === prefs.sidebarStyle;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  function syncMerchantInputs() {
    const m = getMerchantData();
    shopInput.value = m.name;
    locationInput.value = m.location;
    categoryInput.value = m.category;
    igInput.value = m.instagram;
  }

  function persistFirstName() {
    prefs.firstName = firstNameInput.value;
    savePrefs();
  }

  firstNameInput.addEventListener('input', persistFirstName);
  firstNameInput.addEventListener('change', persistFirstName);

  function persistToggles() {
    prefs.toggles = {
      morningBrief: Boolean(toggleMorningBrief.checked),
      lowStockAlert: Boolean(toggleLowStock.checked),
      weatherAlert: Boolean(toggleWeatherShift.checked),
    };
    savePrefs();
  }

  toggleMorningBrief.addEventListener('change', persistToggles);
  toggleLowStock.addEventListener('change', persistToggles);
  toggleWeatherShift.addEventListener('change', persistToggles);

  merchantForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    persistFirstName();

    const payload = {
      name: shopInput.value.trim(),
      location: locationInput.value.trim(),
      category: categoryInput.value.trim(),
      instagram: igInput.value.trim(),
    };

    merchantFeedback.classList.add('is-hidden');
    merchantFeedback.hidden = true;

    try {
      const res = await api.updateMerchant(payload);
      if (res?.merchant) {
        if (ctx && typeof ctx === 'object') {
          ctx.merchant = res.merchant;
          if (ctx.state && typeof ctx.state === 'object') {
            ctx.state.merchant = res.merchant;
          }
        }
        ctx?.onMerchantUpdated?.(res.merchant);
      }
      merchantFeedback.textContent = 'Modifications enregistrées.';
      merchantFeedback.style.color = 'var(--color-patine-deep)';
      merchantFeedback.classList.remove('is-hidden');
      merchantFeedback.hidden = false;
      ctx?.showToast?.('Profil enregistré', `Les paramètres de ${payload.name} sont à jour.`);
    } catch (err) {
      merchantFeedback.textContent = err?.message || "Impossible d'enregistrer les modifications.";
      merchantFeedback.style.color = 'var(--color-brique)';
      merchantFeedback.classList.remove('is-hidden');
      merchantFeedback.hidden = false;
    }
  });

  for (const btn of themeButtons) {
    btn.addEventListener('click', () => {
      const theme = btn.getAttribute('data-theme') || 'light';
      if (typeof ctx?.setTheme === 'function') {
        ctx.setTheme(theme);
      } else {
        globalThis.document?.documentElement?.setAttribute?.('data-theme', theme);
      }
      renderAppearanceButtons();
    });
  }

  for (const btn of sidebarButtons) {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-sidebar') || 'expanded';
      if (typeof ctx?.setSidebar === 'function') {
        ctx.setSidebar(mode);
      }
      renderAppearanceButtons();
    });
  }

  for (const btn of sidebarStyleButtons) {
    btn.addEventListener('click', () => {
      const style = btn.getAttribute('data-sidebar-style') === 'marine' ? 'marine' : 'patine';
      prefs.sidebarStyle = style;
      savePrefs();
      globalThis.document?.documentElement?.setAttribute?.('data-sidebar', style);
      renderAppearanceButtons();
    });
  }

  function applyLimitValue(rawValue) {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const limit = Math.round(parsed);
    if (typeof ctx?.setAiLimit === 'function') {
      ctx.setAiLimit(limit);
    } else {
      const current = getUsageSnapshot();
      writeStoredJson(AI_USAGE_STORAGE_KEY, { ...current, limit });
    }
    renderQuotaCard();
  }

  quotaLimitInput.addEventListener('change', () => applyLimitValue(quotaLimitInput.value));
  quotaLimitInput.addEventListener('input', () => applyLimitValue(quotaLimitInput.value));

  for (const btn of quotaPresetButtons) {
    btn.addEventListener('click', () => {
      applyLimitValue(btn.getAttribute('data-ai-limit'));
    });
  }

  hardLimitToggle.addEventListener('change', () => {
    const enabled = Boolean(hardLimitToggle.checked);
    if (typeof ctx?.setAiHardLimit === 'function') {
      ctx.setAiHardLimit(enabled);
    } else {
      const current = getUsageSnapshot();
      writeStoredJson(AI_USAGE_STORAGE_KEY, { ...current, hardLimit: enabled });
    }
    renderQuotaCard();
  });

  resetUsageBtn.addEventListener('click', () => {
    if (typeof ctx?.resetAiUsage === 'function') {
      ctx.resetAiUsage();
    } else {
      const current = getUsageSnapshot();
      writeStoredJson(AI_USAGE_STORAGE_KEY, {
        ...current,
        used: 0,
        chat: 0,
        sos: 0,
        brief: 0,
      });
    }
    renderQuotaCard();
    ctx?.showToast?.('Compteur réinitialisé', "Utilisation IA remise à zéro pour aujourd'hui.");
  });

  renderQuotaCard();
  renderAppearanceButtons();

  return {
    refresh() {
      prefs = loadPrefs();
      firstNameInput.value = prefs.firstName;
      toggleMorningBrief.checked = prefs.toggles.morningBrief;
      toggleLowStock.checked = prefs.toggles.lowStockAlert;
      toggleWeatherShift.checked = prefs.toggles.weatherAlert;
      syncMerchantInputs();
      renderQuotaCard();
      renderAppearanceButtons();
    },
  };
}
