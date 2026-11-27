import { updateMerchant as defaultUpdateMerchant } from '../api.js';
import { applyTranslations, getLocale, onLocaleChange, setLocale, t } from '../i18n.js';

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
 * @param {string | null} key
 * @param {Record<string, any>} fallback
 * @returns {Record<string, any>}
 */
function readStoredJson(key, fallback) {
  if (!key) return { ...fallback };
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
 * @param {string | null} key
 * @param {Record<string, any>} value
 */
function writeStoredJson(key, value) {
  if (!key) return;
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

/**
 * Mount the Mon Commerce & Préférences view into `container`.
 * Connected to PUT /api/merchant (including owner_name), FR/EN language switching,
 * theme/sidebar preferences, 3 granular toggles, and AI quota/rate-limit controls.
 *
 * @param {HTMLElement} container
 * @param {Record<string, any>} [ctx]
 * @returns {{ refresh: () => void, destroy: () => void }}
 */
export function mountSettingsView(container, ctx = {}) {
  const api = {
    updateMerchant: ctx?.api?.updateMerchant || defaultUpdateMerchant,
  };

  function resolveUserId() {
    const stateUser = typeof ctx?.getState === 'function' ? ctx.getState()?.user : null;
    const uid = ctx?.user?.id ?? ctx?.state?.user?.id ?? stateUser?.id ?? null;
    return uid !== undefined && uid !== null && uid !== '' ? String(uid) : null;
  }

  function getPrefsStorageKey() {
    const uid = resolveUserId();
    return uid ? `${PREFS_STORAGE_KEY}:${uid}` : null;
  }

  function getUsageStorageKey() {
    const uid = resolveUserId();
    return uid ? `${AI_USAGE_STORAGE_KEY}:${uid}` : null;
  }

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
    const stored = readStoredJson(getPrefsStorageKey(), defaultPrefs);
    return {
      ...stored,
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
  let merchantFeedbackState = null;

  function savePrefs() {
    writeStoredJson(getPrefsStorageKey(), prefs);
  }

  function getAuthContext() {
    const stateObj = typeof ctx?.getState === 'function' ? ctx.getState() || {} : {};
    const user = ctx?.user || ctx?.state?.user || stateObj.user || {};
    const merchant = ctx?.merchant || ctx?.state?.merchant || stateObj.merchant || {};
    return { user, merchant };
  }

  function resolveInitialFirstName() {
    const { user, merchant } = getAuthContext();
    if (typeof merchant.owner_name === 'string' && merchant.owner_name.trim()) {
      return merchant.owner_name.trim();
    }
    if (typeof user.name === 'string' && user.name.trim()) {
      return user.name.trim();
    }
    return '';
  }

  function getMerchantData() {
    const { merchant } = getAuthContext();
    return {
      ownerName: resolveInitialFirstName(),
      name: typeof merchant.name === 'string' ? merchant.name : '',
      location: typeof merchant.location === 'string' ? merchant.location : '',
      category: typeof (merchant.category ?? merchant.activity_type) === 'string'
        ? (merchant.category ?? merchant.activity_type)
        : '',
      instagram: typeof (merchant.instagram ?? merchant.instagram_handle) === 'string'
        ? (merchant.instagram ?? merchant.instagram_handle)
        : '',
    };
  }

  function getUsageSnapshot() {
    if (typeof ctx?.getAiUsage === 'function') {
      const raw = ctx.getAiUsage() || {};
      const used = Number(raw.used ?? raw.count ?? raw.calls ?? 0);
      const limit = Math.max(1, Number(raw.limit ?? prefs.dailyLimit ?? 50));
      const breakdown = raw.breakdown && typeof raw.breakdown === 'object' ? raw.breakdown : {};
      return {
        used,
        limit,
        hardLimit: Boolean(raw.hardLimit),
        chat: Number(breakdown.chat ?? raw.chat ?? 0),
        sos: Number(breakdown.sos ?? raw.sos ?? 0),
        brief: Number(breakdown.brief ?? raw.brief ?? 0),
      };
    }
    const stored = readStoredJson(getUsageStorageKey(), {
      used: 0,
      limit: Number(prefs.dailyLimit ?? 50),
      hardLimit: false,
      chat: 0,
      sos: 0,
      brief: 0,
    });
    const used = Number(stored.used ?? ((stored.chat || 0) + (stored.sos || 0) + (stored.brief || 0)));
    return {
      used,
      limit: Math.max(1, Number(stored.limit ?? prefs.dailyLimit ?? 50)),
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

  const initialLocale = getLocale();
  const initialMerchant = getMerchantData();
  const initialTheme = getCurrentTheme();
  const initialSidebar = getCurrentSidebar();

  container.innerHTML = `
    <div class="view-header">
      <div>
        <p class="view-kicker" data-i18n="settings.kicker">${escapeHtml(t('settings.kicker', undefined, initialLocale))}</p>
        <h1 class="view-title" data-i18n="settings.title">${escapeHtml(t('settings.title', undefined, initialLocale))}</h1>
      </div>
    </div>

    <div class="two-col-grid">
      <div style="display: flex; flex-direction: column; gap: 20px;">
        <article class="card panel-card">
          <div class="panel-head">
            <div>
              <h2 data-i18n="settings.identityTitle">${escapeHtml(t('settings.identityTitle', undefined, initialLocale))}</h2>
              <p class="panel-sub" data-i18n="settings.identitySub">${escapeHtml(t('settings.identitySub', undefined, initialLocale))}</p>
            </div>
          </div>

          <form id="settingsMerchantForm" style="display: flex; flex-direction: column; gap: 14px;">
            <div class="two-col-grid" style="gap: 12px;">
              <div>
                <label class="field-label" for="setFirstNameInput" data-i18n="settings.firstNameLabel">${escapeHtml(t('settings.firstNameLabel', undefined, initialLocale))}</label>
                <input class="field-input" type="text" id="setFirstNameInput" name="firstName" data-i18n-placeholder="settings.firstNamePlaceholder" placeholder="${escapeHtml(t('settings.firstNamePlaceholder', undefined, initialLocale))}" value="${escapeHtml(initialMerchant.ownerName)}">
              </div>
              <div>
                <label class="field-label" for="setShopInput" data-i18n="settings.shopNameLabel">${escapeHtml(t('settings.shopNameLabel', undefined, initialLocale))}</label>
                <input class="field-input" type="text" id="setShopInput" name="name" data-i18n-placeholder="settings.shopNamePlaceholder" placeholder="${escapeHtml(t('settings.shopNamePlaceholder', undefined, initialLocale))}" value="${escapeHtml(initialMerchant.name)}" required>
              </div>
            </div>

            <div>
              <label class="field-label" for="setLocationInput" data-i18n="settings.locationLabel">${escapeHtml(t('settings.locationLabel', undefined, initialLocale))}</label>
              <input class="field-input" type="text" id="setLocationInput" name="location" data-i18n-placeholder="settings.locationPlaceholder" placeholder="${escapeHtml(t('settings.locationPlaceholder', undefined, initialLocale))}" value="${escapeHtml(initialMerchant.location)}" required>
            </div>

            <div class="two-col-grid" style="gap: 12px;">
              <div>
                <label class="field-label" for="setCategoryInput" data-i18n="settings.activityLabel">${escapeHtml(t('settings.activityLabel', undefined, initialLocale))}</label>
                <input class="field-input" type="text" id="setCategoryInput" name="category" data-i18n-placeholder="settings.activityPlaceholder" placeholder="${escapeHtml(t('settings.activityPlaceholder', undefined, initialLocale))}" value="${escapeHtml(initialMerchant.category)}">
              </div>
              <div>
                <label class="field-label" for="setIgInput" data-i18n="settings.instagramLabel">${escapeHtml(t('settings.instagramLabel', undefined, initialLocale))}</label>
                <input class="field-input" type="text" id="setIgInput" name="instagram" data-i18n-placeholder="settings.instagramPlaceholder" placeholder="${escapeHtml(t('settings.instagramPlaceholder', undefined, initialLocale))}" value="${escapeHtml(initialMerchant.instagram)}">
              </div>
            </div>

            <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
              <button type="submit" class="btn btn-primary" data-action="save-merchant" data-i18n="settings.saveMerchantBtn">${escapeHtml(t('settings.saveMerchantBtn', undefined, initialLocale))}</button>
              <span id="merchantSaveFeedback" class="is-hidden" style="font-size: 12.5px;" hidden></span>
            </div>
          </form>
        </article>

        <article class="card panel-card ai-quota-card">
          <div class="panel-head">
            <div>
              <h2 data-i18n="settings.quotaTitle">${escapeHtml(t('settings.quotaTitle', undefined, initialLocale))}</h2>
              <p class="panel-sub" data-i18n="settings.quotaSub">${escapeHtml(t('settings.quotaSub', undefined, initialLocale))}</p>
            </div>
            <span class="pill-badge pill-patine" id="aiQuotaStatusBadge">${escapeHtml(t('settings.quotaAvailable', undefined, initialLocale))}</span>
          </div>

          <div class="ai-quota-meter">
            <div class="ai-quota-head">
              <div class="ai-quota-count">
                <strong class="ai-quota-big tabular" id="aiQuotaUsed">0</strong>
                <span class="tabular" id="aiQuotaMaxLabel">${escapeHtml(t('settings.quotaMaxLabel', { limit: 20 }, initialLocale))}</span>
              </div>
              <strong class="ai-quota-remaining tabular" id="aiQuotaRemaining">${escapeHtml(t('settings.quotaRemainingMany', { count: 20 }, initialLocale))}</strong>
            </div>
            <div class="ai-quota-track">
              <div class="ai-quota-fill" id="aiQuotaFill" style="width: 0%;"></div>
            </div>
          </div>

          <div class="ai-breakdown-grid">
            <div class="ai-breakdown-tile">
              <span data-i18n="settings.quotaChatLabel">${escapeHtml(t('settings.quotaChatLabel', undefined, initialLocale))}</span>
              <strong class="tabular" id="aiCountChat">0</strong>
            </div>
            <div class="ai-breakdown-tile">
              <span data-i18n="settings.quotaSosLabel">${escapeHtml(t('settings.quotaSosLabel', undefined, initialLocale))}</span>
              <strong class="tabular" id="aiCountSos">0</strong>
            </div>
            <div class="ai-breakdown-tile">
              <span data-i18n="settings.quotaBriefLabel">${escapeHtml(t('settings.quotaBriefLabel', undefined, initialLocale))}</span>
              <strong class="tabular" id="aiCountBrief">0</strong>
            </div>
          </div>

          <div class="pref-row">
            <div>
              <strong style="display: block; font-size: 13.5px;" data-i18n="settings.quotaDailyLimitTitle">${escapeHtml(t('settings.quotaDailyLimitTitle', undefined, initialLocale))}</strong>
              <span style="font-size: 12px; color: var(--text-muted);" data-i18n="settings.quotaDailyLimitSub">${escapeHtml(t('settings.quotaDailyLimitSub', undefined, initialLocale))}</span>
            </div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
              <input class="field-input tabular" type="number" id="aiQuotaLimitInput" name="aiLimit" data-i18n-aria="settings.quotaDailyLimitAria" aria-label="${escapeHtml(t('settings.quotaDailyLimitAria', undefined, initialLocale))}" min="1" max="1000" style="width: 84px; padding: 6px 10px;">
              <div class="segmented" role="group" data-i18n-aria="settings.quotaDailyLimitAria" aria-label="${escapeHtml(t('settings.quotaDailyLimitAria', undefined, initialLocale))}">
                <button type="button" class="segmented-btn" data-ai-limit="20" data-i18n="settings.quotaPreset20">${escapeHtml(t('settings.quotaPreset20', undefined, initialLocale))}</button>
                <button type="button" class="segmented-btn" data-ai-limit="50" data-i18n="settings.quotaPreset50">${escapeHtml(t('settings.quotaPreset50', undefined, initialLocale))}</button>
                <button type="button" class="segmented-btn" data-ai-limit="100" data-i18n="settings.quotaPreset100">${escapeHtml(t('settings.quotaPreset100', undefined, initialLocale))}</button>
              </div>
            </div>
          </div>

          <div class="pref-row">
            <div>
              <strong style="display: block; font-size: 13px;" data-i18n="settings.quotaHardLimitTitle">${escapeHtml(t('settings.quotaHardLimitTitle', undefined, initialLocale))}</strong>
              <span style="font-size: 12px; color: var(--text-muted);" data-i18n="settings.quotaHardLimitSub">${escapeHtml(t('settings.quotaHardLimitSub', undefined, initialLocale))}</span>
            </div>
            <label class="ios-switch">
              <input type="checkbox" id="aiHardLimitToggle" name="aiHardLimit" data-action="toggle-hard-limit">
              <span class="ios-slider"></span>
            </label>
          </div>

          <div class="ai-quota-footer">
            <span data-i18n="settings.quotaNextReset">${escapeHtml(t('settings.quotaNextReset', undefined, initialLocale))}</span>
            <button type="button" class="mini-action-btn" id="aiResetUsageBtn" data-action="reset-ai-usage" data-i18n="common.reset">${escapeHtml(t('common.reset', undefined, initialLocale))}</button>
          </div>
        </article>
      </div>

      <div style="display: flex; flex-direction: column; gap: 20px;">
        <article class="card panel-card" id="settingsDisplayCard" style="display: flex; flex-direction: column; gap: 14px;">
          <div class="panel-head" style="margin-bottom: 4px;">
            <div>
              <h2 data-i18n="settings.displayTitle">${escapeHtml(t('settings.displayTitle', undefined, initialLocale))}</h2>
              <p class="panel-sub" data-i18n="settings.displaySub">${escapeHtml(t('settings.displaySub', undefined, initialLocale))}</p>
            </div>
          </div>

          <div class="pref-row">
            <div>
              <strong style="display: block; font-size: 13.5px;" data-i18n="settings.themeTitle">${escapeHtml(t('settings.themeTitle', undefined, initialLocale))}</strong>
              <span style="font-size: 12px; color: var(--text-muted);" data-i18n="settings.themeSub">${escapeHtml(t('settings.themeSub', undefined, initialLocale))}</span>
            </div>
            <div class="segmented" role="group" data-i18n-aria="settings.themeAria" aria-label="${escapeHtml(t('settings.themeAria', undefined, initialLocale))}">
              <button type="button" class="segmented-btn ${initialTheme === 'light' ? 'is-active' : ''}" data-theme="light" data-theme-choice="light" aria-pressed="${initialTheme === 'light'}" data-i18n="settings.themeLight">${escapeHtml(t('settings.themeLight', undefined, initialLocale))}</button>
              <button type="button" class="segmented-btn ${initialTheme === 'dark' ? 'is-active' : ''}" data-theme="dark" data-theme-choice="dark" aria-pressed="${initialTheme === 'dark'}" data-i18n="settings.themeDark">${escapeHtml(t('settings.themeDark', undefined, initialLocale))}</button>
            </div>
          </div>

          <div class="pref-row">
            <div>
              <strong style="display: block; font-size: 13.5px;" data-i18n="settings.sidebarModeTitle">${escapeHtml(t('settings.sidebarModeTitle', undefined, initialLocale))}</strong>
              <span style="font-size: 12px; color: var(--text-muted);" data-i18n="settings.sidebarModeSub">${escapeHtml(t('settings.sidebarModeSub', undefined, initialLocale))}</span>
            </div>
            <div class="segmented" role="group" data-i18n-aria="settings.sidebarModeAria" aria-label="${escapeHtml(t('settings.sidebarModeAria', undefined, initialLocale))}">
              <button type="button" class="segmented-btn ${initialSidebar === 'expanded' ? 'is-active' : ''}" data-sidebar="expanded" aria-pressed="${initialSidebar === 'expanded'}" data-i18n="settings.sidebarExpanded">${escapeHtml(t('settings.sidebarExpanded', undefined, initialLocale))}</button>
              <button type="button" class="segmented-btn ${initialSidebar === 'collapsed' ? 'is-active' : ''}" data-sidebar="collapsed" aria-pressed="${initialSidebar === 'collapsed'}" data-i18n="settings.sidebarCollapsed">${escapeHtml(t('settings.sidebarCollapsed', undefined, initialLocale))}</button>
            </div>
          </div>

          <div class="pref-row">
            <div>
              <strong style="display: block; font-size: 13.5px;" data-i18n="settings.sidebarStyleTitle">${escapeHtml(t('settings.sidebarStyleTitle', undefined, initialLocale))}</strong>
              <span style="font-size: 12px; color: var(--text-muted);" data-i18n="settings.sidebarStyleSub">${escapeHtml(t('settings.sidebarStyleSub', undefined, initialLocale))}</span>
            </div>
            <div class="segmented" role="group" data-i18n-aria="settings.sidebarStyleAria" aria-label="${escapeHtml(t('settings.sidebarStyleAria', undefined, initialLocale))}">
              <button type="button" class="segmented-btn ${prefs.sidebarStyle === 'patine' ? 'is-active' : ''}" data-sidebar-style="patine" aria-pressed="${prefs.sidebarStyle === 'patine'}" data-i18n="settings.sidebarPatine">${escapeHtml(t('settings.sidebarPatine', undefined, initialLocale))}</button>
              <button type="button" class="segmented-btn ${prefs.sidebarStyle === 'marine' ? 'is-active' : ''}" data-sidebar-style="marine" aria-pressed="${prefs.sidebarStyle === 'marine'}" data-i18n="settings.sidebarMarine">${escapeHtml(t('settings.sidebarMarine', undefined, initialLocale))}</button>
            </div>
          </div>

          <div class="pref-row">
            <div>
              <strong style="display: block; font-size: 13.5px;" data-i18n="settings.languageTitle">${escapeHtml(t('settings.languageTitle', undefined, initialLocale))}</strong>
              <span style="font-size: 12px; color: var(--text-muted);" data-i18n="settings.languageSub">${escapeHtml(t('settings.languageSub', undefined, initialLocale))}</span>
            </div>
            <div class="lang-switch" role="group" data-i18n-aria="common.languageLabel" aria-label="${escapeHtml(t('common.languageLabel', undefined, initialLocale))}">
              <button type="button" class="lang-switch-btn ${initialLocale === 'fr' ? 'is-active' : ''}" data-lang="fr" aria-pressed="${initialLocale === 'fr'}" data-i18n="common.langFr">${escapeHtml(t('common.langFr', undefined, initialLocale))}</button>
              <button type="button" class="lang-switch-btn ${initialLocale === 'en' ? 'is-active' : ''}" data-lang="en" aria-pressed="${initialLocale === 'en'}" data-i18n="common.langEn">${escapeHtml(t('common.langEn', undefined, initialLocale))}</button>
            </div>
          </div>
        </article>

        <article class="card panel-card" style="display: flex; flex-direction: column; gap: 10px;">
          <div class="panel-head" style="margin-bottom: 4px;">
            <div>
              <h3 data-i18n="settings.alertsTitle">${escapeHtml(t('settings.alertsTitle', undefined, initialLocale))}</h3>
              <p class="panel-sub" data-i18n="settings.alertsSub">${escapeHtml(t('settings.alertsSub', undefined, initialLocale))}</p>
            </div>
          </div>

          <div class="pref-row">
            <div>
              <strong style="display: block; font-size: 13px;" data-i18n="settings.alertBriefTitle">${escapeHtml(t('settings.alertBriefTitle', undefined, initialLocale))}</strong>
              <span style="font-size: 12px; color: var(--text-muted);" data-i18n="settings.alertBriefSub">${escapeHtml(t('settings.alertBriefSub', undefined, initialLocale))}</span>
            </div>
            <label class="ios-switch">
              <input type="checkbox" id="toggleMorningBrief" name="morningBrief" ${prefs.toggles.morningBrief ? 'checked' : ''}>
              <span class="ios-slider"></span>
            </label>
          </div>

          <div class="pref-row">
            <div>
              <strong style="display: block; font-size: 13px;" data-i18n="settings.alertLowStockTitle">${escapeHtml(t('settings.alertLowStockTitle', undefined, initialLocale))}</strong>
              <span style="font-size: 12px; color: var(--text-muted);" data-i18n="settings.alertLowStockSub">${escapeHtml(t('settings.alertLowStockSub', undefined, initialLocale))}</span>
            </div>
            <label class="ios-switch">
              <input type="checkbox" id="toggleLowStock" name="lowStockAlert" ${prefs.toggles.lowStockAlert ? 'checked' : ''}>
              <span class="ios-slider"></span>
            </label>
          </div>

          <div class="pref-row">
            <div>
              <strong style="display: block; font-size: 13px;" data-i18n="settings.alertWeatherTitle">${escapeHtml(t('settings.alertWeatherTitle', undefined, initialLocale))}</strong>
              <span style="font-size: 12px; color: var(--text-muted);" data-i18n="settings.alertWeatherSub">${escapeHtml(t('settings.alertWeatherSub', undefined, initialLocale))}</span>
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
  const langButtons = Array.from(container.querySelectorAll('.lang-switch-btn[data-lang]'));

  const toggleMorningBrief = container.querySelector('#toggleMorningBrief');
  const toggleLowStock = container.querySelector('#toggleLowStock');
  const toggleWeatherShift = container.querySelector('#toggleWeatherShift');

  function renderQuotaCard(locale = getLocale()) {
    const usage = getUsageSnapshot();
    const total = usage.used;
    const limit = Math.max(1, usage.limit);
    const remaining = Math.max(0, limit - total);
    const pct = Math.min(100, Math.round((total / limit) * 100));

    quotaUsedEl.textContent = String(total);
    quotaMaxLabelEl.textContent = t('settings.quotaMaxLabel', { limit }, locale);
    if (remaining === 0) {
      quotaRemainingEl.textContent = t('settings.quotaRemainingZero', undefined, locale);
    } else if (remaining === 1) {
      quotaRemainingEl.textContent = t('settings.quotaRemainingOne', { count: remaining }, locale);
    } else {
      quotaRemainingEl.textContent = t('settings.quotaRemainingMany', { count: remaining }, locale);
    }

    countChatEl.textContent = String(usage.chat);
    countSosEl.textContent = String(usage.sos);
    countBriefEl.textContent = String(usage.brief);
    quotaLimitInput.value = String(limit);
    hardLimitToggle.checked = Boolean(usage.hardLimit);

    quotaFillEl.style.width = `${pct}%`;
    if (total >= limit) {
      quotaFillEl.style.backgroundColor = 'var(--color-brique)';
      quotaStatusBadge.textContent = t('settings.quotaReached', undefined, locale);
      quotaStatusBadge.className = 'pill-badge pill-brique';
    } else if (pct >= 80) {
      quotaFillEl.style.backgroundColor = 'var(--color-ocre)';
      quotaStatusBadge.textContent = t('settings.quotaNearLimit', undefined, locale);
      quotaStatusBadge.className = 'pill-badge pill-ocre';
    } else {
      quotaFillEl.style.backgroundColor = 'var(--color-patine-deep)';
      quotaStatusBadge.textContent = t('settings.quotaAvailable', undefined, locale);
      quotaStatusBadge.className = 'pill-badge pill-patine';
    }

    for (const btn of quotaPresetButtons) {
      const val = Number(btn.getAttribute('data-ai-limit'));
      btn.classList.toggle('is-active', val === limit);
    }
  }

  function renderAppearanceButtons(locale = getLocale()) {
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

    for (const btn of langButtons) {
      const active = btn.getAttribute('data-lang') === locale;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  function renderMerchantFeedback(locale = getLocale()) {
    if (!merchantFeedbackState) return;
    if (merchantFeedbackState.type === 'success') {
      merchantFeedback.textContent = t('settings.merchantSavedFeedback', undefined, locale);
      merchantFeedback.style.color = 'var(--color-patine-deep)';
    } else {
      merchantFeedback.textContent = merchantFeedbackState.message || t('settings.merchantSaveError', undefined, locale);
      merchantFeedback.style.color = 'var(--color-brique)';
    }
    merchantFeedback.classList.remove('is-hidden');
    merchantFeedback.hidden = false;
  }

  function syncMerchantInputs() {
    const m = getMerchantData();
    firstNameInput.value = m.ownerName;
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

    const ownerName = firstNameInput.value.trim();
    const payload = {
      owner_name: ownerName,
      name: shopInput.value.trim(),
      location: locationInput.value.trim(),
      category: categoryInput.value.trim(),
      instagram: igInput.value.trim(),
    };

    merchantFeedbackState = null;
    merchantFeedback.classList.add('is-hidden');
    merchantFeedback.hidden = true;

    const locale = getLocale();

    try {
      const res = await api.updateMerchant(payload);
      if (res?.merchant) {
        if (ctx && typeof ctx === 'object') {
          ctx.merchant = res.merchant;
          if (ctx.state && typeof ctx.state === 'object') {
            ctx.state.merchant = res.merchant;
          }
        }
        if (typeof res.merchant.owner_name === 'string') {
          prefs.firstName = res.merchant.owner_name;
          savePrefs();
        }
        ctx?.onMerchantUpdated?.(res.merchant);
      }
      merchantFeedbackState = { type: 'success' };
      renderMerchantFeedback(locale);
      ctx?.showToast?.(
        t('settings.toastMerchantSavedTitle', undefined, locale),
        t('settings.toastMerchantSavedDesc', { name: payload.name || t('shell.defaultShop', undefined, locale) }, locale),
      );
    } catch (err) {
      merchantFeedbackState = { type: 'error', message: err?.message || '' };
      renderMerchantFeedback(locale);
      ctx?.showToast?.(
        t('settings.merchantSaveError', undefined, locale),
        err?.message || '',
        'error',
      );
    }
  });

  for (const btn of themeButtons) {
    btn.addEventListener('click', () => {
      const theme = btn.getAttribute('data-theme') || 'light';
      prefs.theme = theme;
      savePrefs();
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

  for (const btn of langButtons) {
    btn.addEventListener('click', () => {
      const nextLang = btn.getAttribute('data-lang') === 'en' ? 'en' : 'fr';
      setLocale(nextLang);
    });
  }

  function applyLimitValue(rawValue) {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const limit = Math.round(parsed);
    prefs.dailyLimit = limit;
    savePrefs();
    if (typeof ctx?.setAiLimit === 'function') {
      ctx.setAiLimit(limit);
    } else {
      const current = getUsageSnapshot();
      writeStoredJson(getUsageStorageKey(), { ...current, limit });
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
      writeStoredJson(getUsageStorageKey(), { ...current, hardLimit: enabled });
    }
    renderQuotaCard();
  });

  resetUsageBtn.addEventListener('click', () => {
    const locale = getLocale();
    if (typeof ctx?.resetAiUsage === 'function') {
      ctx.resetAiUsage();
    } else {
      const current = getUsageSnapshot();
      writeStoredJson(getUsageStorageKey(), {
        ...current,
        used: 0,
        chat: 0,
        sos: 0,
        brief: 0,
      });
    }
    renderQuotaCard(locale);
    ctx?.showToast?.(
      t('settings.toastQuotaResetTitle', undefined, locale),
      t('settings.toastQuotaResetDesc', undefined, locale),
    );
  });

  const unsubLocale = onLocaleChange((locale) => {
    applyTranslations(container, locale);
    renderQuotaCard(locale);
    renderAppearanceButtons(locale);
    renderMerchantFeedback(locale);
  });

  renderQuotaCard(initialLocale);
  renderAppearanceButtons(initialLocale);

  return {
    refresh() {
      prefs = loadPrefs();
      toggleMorningBrief.checked = prefs.toggles.morningBrief;
      toggleLowStock.checked = prefs.toggles.lowStockAlert;
      toggleWeatherShift.checked = prefs.toggles.weatherAlert;
      syncMerchantInputs();
      renderQuotaCard();
      renderAppearanceButtons();
    },
    destroy() {
      unsubLocale();
    },
  };
}
