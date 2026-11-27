import { createApiClient } from './api.js';
import { applyTranslations, getLocale, onLocaleChange, setLocale, t } from './i18n.js';
import { mountDashboardView } from './views/dashboardView.js';
import { mountCatalogView } from './views/catalogView.js';
import { mountSalesView } from './views/salesView.js';
import { mountSocialView } from './views/socialView.js';
import { mountCopilotView } from './views/copilotView.js';
import { mountSettingsView } from './views/settingsView.js';

const APP_PREFS_KEY = 'shopiq_app_prefs';
const SETTINGS_PREFS_KEY = 'shopiq_settings_prefs';
const AI_USAGE_KEY = 'shopiq_ai_usage';
const LOGGED_OUT_KEY = 'shopiq_logged_out';
const VIEW_IDS = ['dashboard', 'products', 'sales', 'sos', 'chat', 'settings'];
const DEFAULT_DATE = '2026-11-17';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function readJsonFromStorage(storage, key, fallback) {
  try {
    const raw = storage?.getItem?.(key);
    if (!raw) return { ...fallback };
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? { ...fallback, ...parsed } : { ...fallback };
  } catch {
    return { ...fallback };
  }
}

function writeJsonToStorage(storage, key, value) {
  try {
    storage?.setItem?.(key, JSON.stringify(value));
  } catch {
    // Ignore private mode / quota errors
  }
}

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const target = new Date(`${String(dateStr).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(target.getTime())) return null;
  const todayIso = new Date().toISOString().slice(0, 10);
  const today = new Date(`${todayIso}T00:00:00Z`);
  return Math.ceil((target.getTime() - today.getTime()) / 86_400_000);
}

function isExpiringSoon(product) {
  const perishable = Boolean(Number(product?.perishable));
  const expiry = product?.expiry_date ?? product?.expiryDate ?? null;
  const days = daysUntil(expiry);
  return perishable && days !== null && days <= 3;
}

function isLowStock(product) {
  return Number(product?.stock ?? 0) <= Number(product?.threshold ?? 10);
}

/**
 * Normalize weather data whether API returns an array of hourly entries or an object with .hourly.
 * @param {unknown} rawWeather
 * @returns {{ list: Array<Record<string, any>>, current: Record<string, any> | undefined }}
 */
function normalizeWeatherContext(rawWeather) {
  if (Array.isArray(rawWeather)) {
    return { list: rawWeather, current: rawWeather[0] };
  }
  if (rawWeather && typeof rawWeather === 'object') {
    const list = Array.isArray(rawWeather.hourly) ? rawWeather.hourly : [rawWeather];
    const current = rawWeather.temp_c !== undefined || rawWeather.temperature_c !== undefined
      ? rawWeather
      : list[0];
    return { list, current };
  }
  return { list: [], current: undefined };
}

function formatWeatherHour(hourVal, locale) {
  const raw = String(hourVal ?? '').trim();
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
 * Initialize the ShopIQ unified application shell.
 *
 * @param {object} [options]
 * @param {Document} [options.document]
 * @param {Window} [options.window]
 * @param {ReturnType<typeof createApiClient>} [options.api]
 * @param {Storage|null} [options.storage]
 * @param {(url: string) => void} [options.navigate]
 */
export async function initAppShell(options = {}) {
  const doc = options.document || (typeof document !== 'undefined' ? document : null);
  const win = options.window || (typeof window !== 'undefined' ? window : null);
  if (!doc) return null;

  const api = options.api || createApiClient();
  const storage = options.storage !== undefined
    ? options.storage
    : (win?.localStorage ?? (typeof localStorage !== 'undefined' ? localStorage : null));

  const urlNavigate = options.navigate || ((url) => {
    if (win?.location) {
      if (typeof win.location.assign === 'function') {
        win.location.assign(url);
      } else {
        win.location.href = url;
      }
    }
  });

  // Load persisted app-level appearance preferences
  const storedAppPrefs = readJsonFromStorage(storage, APP_PREFS_KEY, {
    theme: 'light',
    sidebar: 'expanded',
    sidebarStyle: 'patine',
  });

  const prefs = {
    theme: storedAppPrefs.theme === 'dark' ? 'dark' : 'light',
    sidebar: storedAppPrefs.sidebar === 'collapsed' ? 'collapsed' : 'expanded',
    sidebarStyle: storedAppPrefs.sidebarStyle === 'marine' ? 'marine' : 'patine',
  };

  const state = {
    user: null,
    merchant: null,
    context: null,
    products: [],
    sales: [],
    copilot: null,
    date: DEFAULT_DATE,
    theme: prefs.theme,
    sidebar: prefs.sidebar,
    sidebarStyle: prefs.sidebarStyle,
  };

  let currentView = 'dashboard';
  let toastTimer = null;
  let refreshInFlight = null;
  let localeBriefSeq = 0;
  let localeContextSeq = 0;
  const views = {};

  function getUserScopedKey(baseKey) {
    const uid = state.user?.id;
    return uid !== undefined && uid !== null && uid !== '' ? `${baseKey}:${uid}` : null;
  }

  function applyTheme(nextTheme, persist = true) {
    const normalized = nextTheme === 'dark' ? 'dark' : 'light';
    prefs.theme = normalized;
    state.theme = normalized;
    doc.documentElement?.setAttribute?.('data-theme', normalized);

    doc.querySelectorAll('.theme-pill-btn').forEach((btn) => {
      const btnTheme = btn.getAttribute('data-theme') || btn.getAttribute('data-theme-set');
      const active = btnTheme === normalized;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    if (persist) {
      writeJsonToStorage(storage, APP_PREFS_KEY, prefs);
      const settingsKey = getUserScopedKey(SETTINGS_PREFS_KEY);
      if (settingsKey) {
        const existingSettings = readJsonFromStorage(storage, settingsKey, {});
        writeJsonToStorage(storage, settingsKey, { ...existingSettings, theme: normalized });
      }
    }
  }

  function applySidebarStyle(nextStyle, persist = true) {
    const normalized = nextStyle === 'marine' ? 'marine' : 'patine';
    prefs.sidebarStyle = normalized;
    state.sidebarStyle = normalized;
    doc.documentElement?.setAttribute?.('data-sidebar', normalized);

    if (persist) {
      writeJsonToStorage(storage, APP_PREFS_KEY, prefs);
      const settingsKey = getUserScopedKey(SETTINGS_PREFS_KEY);
      if (settingsKey) {
        const existingSettings = readJsonFromStorage(storage, settingsKey, {});
        writeJsonToStorage(storage, settingsKey, { ...existingSettings, sidebarStyle: normalized });
      }
    }
  }

  function applySidebarMode(nextMode, persist = true) {
    if (nextMode === 'marine' || nextMode === 'patine') {
      applySidebarStyle(nextMode, persist);
      return;
    }
    const normalized = nextMode === 'collapsed' ? 'collapsed' : 'expanded';
    prefs.sidebar = normalized;
    state.sidebar = normalized;
    doc.documentElement?.setAttribute?.('data-sidebar-mode', normalized);

    if (persist) {
      writeJsonToStorage(storage, APP_PREFS_KEY, prefs);
    }
  }

  // Apply persisted theme & sidebar immediately
  applyTheme(prefs.theme, false);
  applySidebarStyle(prefs.sidebarStyle, false);
  applySidebarMode(prefs.sidebar, false);

  // 1. Auth & onboarding gate via GET /api/auth/me
  let me = null;
  try {
    me = typeof api.getMe === 'function' ? await api.getMe() : null;
  } catch {
    urlNavigate('/auth.html?mode=login');
    return { redirected: true };
  }

  if (!me || me.authenticated === false || (!me.authenticated && !me.user)) {
    urlNavigate('/auth.html?mode=login');
    return { redirected: true };
  }

  if (!me.onboardingCompleted) {
    urlNavigate('/auth.html');
    return { redirected: true };
  }

  // Authenticated session clears any prior logout flag
  try {
    storage?.removeItem?.(LOGGED_OUT_KEY);
  } catch {
    // Ignore storage errors
  }

  state.user = me.user || null;
  state.merchant = me.merchant || null;

  const settingsKey = getUserScopedKey(SETTINGS_PREFS_KEY);
  const storedSettingsPrefs = settingsKey ? readJsonFromStorage(storage, settingsKey, {}) : {};
  if (storedSettingsPrefs.sidebarStyle === 'marine' || storedSettingsPrefs.sidebarStyle === 'patine') {
    applySidebarStyle(storedSettingsPrefs.sidebarStyle, false);
  }
  if (storedSettingsPrefs.theme === 'dark' || storedSettingsPrefs.theme === 'light') {
    applyTheme(storedSettingsPrefs.theme, false);
  }

  const defaultAiUsage = {
    used: 0,
    limit: 50,
    hardLimit: false,
    chat: 0,
    sos: 0,
    brief: 0,
  };
  const aiUsageKey = getUserScopedKey(AI_USAGE_KEY);
  let aiUsage = aiUsageKey ? readJsonFromStorage(storage, aiUsageKey, defaultAiUsage) : { ...defaultAiUsage };

  function showToast(titleOrMsg, descOrType = '') {
    const toast = doc.getElementById('appToast');
    const titleEl = doc.getElementById('appToastTitle');
    const descEl = doc.getElementById('appToastDesc');
    if (!toast || !titleEl || !descEl) return;

    const statusTypes = new Set(['success', 'error', 'info', 'warning']);
    const isStatusType = statusTypes.has(descOrType);
    titleEl.textContent = String(titleOrMsg ?? '');
    descEl.textContent = isStatusType ? '' : String(descOrType ?? '');

    const dot = toast.querySelector('.toast-dot');
    if (dot) {
      dot.style.backgroundColor = descOrType === 'error'
        ? 'var(--color-brique)'
        : 'var(--color-patine)';
    }

    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove('is-visible');
    }, 2800);
  }

  function getAiUsage() {
    const key = getUserScopedKey(AI_USAGE_KEY);
    const stored = key ? readJsonFromStorage(storage, key, aiUsage) : aiUsage;
    aiUsage = {
      used: Number(stored.used ?? ((stored.chat || 0) + (stored.sos || 0) + (stored.brief || 0))),
      limit: Math.max(1, Number(stored.limit ?? 50)),
      hardLimit: Boolean(stored.hardLimit),
      chat: Number(stored.chat ?? 0),
      sos: Number(stored.sos ?? 0),
      brief: Number(stored.brief ?? 0),
    };
    return { ...aiUsage };
  }

  function saveAiUsage(nextUsage) {
    aiUsage = { ...nextUsage };
    const key = getUserScopedKey(AI_USAGE_KEY);
    if (key) {
      writeJsonToStorage(storage, key, aiUsage);
    }
  }

  function consumeAiQuota(bucket = 'chat') {
    const usage = getAiUsage();
    const activeLocale = getLocale(storage);
    if (usage.hardLimit && usage.used >= usage.limit) {
      showToast(
        t('shell.aiQuotaReachedTitle', undefined, activeLocale),
        t('shell.aiQuotaReachedDesc', { limit: usage.limit }, activeLocale),
      );
      return false;
    }
    const key = ['chat', 'sos', 'brief'].includes(bucket) ? bucket : 'chat';
    usage[key] = Number(usage[key] || 0) + 1;
    usage.used = Number(usage.used || 0) + 1;
    saveAiUsage(usage);
    views.settings?.refresh?.();
    return true;
  }

  function setAiLimit(limit) {
    const parsed = Math.max(1, Math.round(Number(limit) || 50));
    const usage = getAiUsage();
    usage.limit = parsed;
    saveAiUsage(usage);
  }

  function setAiHardLimit(enabled) {
    const usage = getAiUsage();
    usage.hardLimit = Boolean(enabled);
    saveAiUsage(usage);
  }

  function resetAiUsage() {
    const usage = getAiUsage();
    saveAiUsage({ ...usage, used: 0, chat: 0, sos: 0, brief: 0 });
  }

  function getPrefs() {
    const key = getUserScopedKey(SETTINGS_PREFS_KEY);
    const settings = key ? readJsonFromStorage(storage, key, {}) : {};
    const ownerName = typeof state.merchant?.owner_name === 'string' && state.merchant.owner_name.trim()
      ? state.merchant.owner_name.trim()
      : (typeof state.user?.name === 'string' && state.user.name.trim()
          ? state.user.name.trim()
          : (typeof settings.firstName === 'string' ? settings.firstName : ''));
    return {
      ...prefs,
      firstName: ownerName,
      toggles: settings.toggles || {},
    };
  }

  function closeMobileSidebar() {
    doc.getElementById('appSidebar')?.classList.remove('is-open');
    doc.getElementById('sidebarScrim')?.classList.remove('is-open');
  }

  function closeAllPopovers() {
    const map = [
      { btn: 'contextTriggerBtn', panel: 'contextPopover' },
      { btn: 'notifPopoverBtn', panel: 'notifPopover' },
      { btn: 'accountPopoverBtn', panel: 'accountPopover' },
    ];
    for (const item of map) {
      const panel = doc.getElementById(item.panel);
      const btn = doc.getElementById(item.btn);
      if (panel) {
        panel.classList.add('is-hidden');
        panel.hidden = true;
      }
      btn?.setAttribute('aria-expanded', 'false');
    }
  }

  function switchView(viewName) {
    if (!VIEW_IDS.includes(viewName)) return;
    currentView = viewName;

    for (const id of VIEW_IDS) {
      const el = doc.getElementById(`view-${id}`);
      if (!el) continue;
      const isTarget = id === viewName;
      el.classList.toggle('is-hidden', !isTarget);
      el.hidden = !isTarget;
    }

    doc.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
      const active = btn.getAttribute('data-view') === viewName;
      btn.classList.toggle('is-active', active);
      if (active) {
        btn.setAttribute('aria-current', 'page');
      } else {
        btn.removeAttribute('aria-current');
      }
    });

    closeMobileSidebar();
    closeAllPopovers();
    win?.scrollTo?.({ top: 0, behavior: 'smooth' });
  }

  function renderShellChrome(localeOverride) {
    const activeLocale = localeOverride || getLocale(storage);
    const merchant = state.merchant || state.context?.merchant || {};
    const { list: weather, current: firstWeather } = normalizeWeatherContext(state.context?.weather);
    const events = Array.isArray(state.context?.events) ? state.context.events : [];
    const products = Array.isArray(state.products) ? state.products : [];
    const settingsKeyScoped = getUserScopedKey(SETTINGS_PREFS_KEY);
    const settingsPrefs = settingsKeyScoped ? readJsonFromStorage(storage, settingsKeyScoped, {}) : {};

    const shopName = merchant.name || t('shell.defaultShop', undefined, activeLocale);
    const fullLocation = merchant.location || state.context?.live_location || 'Boston Common';
    const shortLocation = String(fullLocation).split('-')[0].trim() || fullLocation;

    const merchantOwner = typeof merchant.owner_name === 'string' ? merchant.owner_name.trim() : '';
    const userOwner = typeof state.user?.name === 'string' ? state.user.name.trim() : '';
    const prefFirstName = typeof settingsPrefs.firstName === 'string' ? settingsPrefs.firstName.trim() : '';
    const ownerDisplay = merchantOwner || userOwner || prefFirstName || shopName;

    const ownerEl = doc.getElementById('topbarOwnerName');
    const shopEl = doc.getElementById('topbarShopName');
    const avatarEl = doc.getElementById('topbarAvatar');
    const locEl = doc.getElementById('topbarLocationText');
    const tempEl = doc.getElementById('topbarTempText');
    const eventEl = doc.getElementById('topbarEventText');
    const contextTitleEl = doc.getElementById('contextPopoverTitle');
    const contextListEl = doc.getElementById('contextPopoverList');

    if (ownerEl) ownerEl.textContent = ownerDisplay;
    if (shopEl) shopEl.textContent = shopName;
    if (avatarEl) avatarEl.textContent = ownerDisplay.charAt(0).toUpperCase() || 'S';
    if (locEl) locEl.textContent = shortLocation;

    if (contextTitleEl) {
      contextTitleEl.setAttribute('data-i18n-params', JSON.stringify({ city: shortLocation }));
      contextTitleEl.textContent = t('shell.contextPopoverTitle', { city: shortLocation }, activeLocale);
    }

    const tempVal = firstWeather?.temp_c ?? firstWeather?.temperature_c;
    const tempText = tempVal !== undefined && tempVal !== null
      ? `${Number(tempVal) > 0 ? `+${tempVal}` : tempVal}°C`
      : '--°C';
    if (tempEl) tempEl.textContent = tempText;

    const firstEvent = events[0];
    if (eventEl) {
      if (firstEvent) {
        const title = firstEvent.title || firstEvent.name || t('shell.defaultContextEvent', undefined, activeLocale);
        const time = firstEvent.time ? ` · ${firstEvent.time}` : '';
        eventEl.textContent = `${title}${time}`;
      } else {
        eventEl.textContent = firstWeather?.condition || firstWeather?.description || firstWeather?.summary || t('shell.defaultContextEvent', undefined, activeLocale);
      }
    }

    if (contextListEl) {
      const weatherLine = weather.length > 0
        ? weather.slice(0, 4).map((w) => {
            const temp = w.temp_c ?? w.temperature_c ?? 0;
            const cond = w.condition || w.description || '';
            const hourLabel = formatWeatherHour(w.hour, activeLocale);
            return `${hourLabel}: ${temp > 0 ? `+${temp}` : temp}°C${cond ? ` (${cond})` : ''}`;
          }).join(' · ')
        : t('shell.contextWeatherActive', undefined, activeLocale);

      const eventsHtml = events.length > 0
        ? events.slice(0, 3).map((e) => `
            <div class="popover-item">
              <strong>${escapeHtml(e.title || e.name || t('shell.defaultContextEvent', undefined, activeLocale))} ${e.time ? `· ${escapeHtml(e.time)}` : ''}</strong>
              <div style="color: var(--text-secondary); margin-top: 3px;">
                ${escapeHtml(e.location || e.venue || 'Boston')}${e.impact ? ` · ${escapeHtml(e.impact)}` : ''}
              </div>
            </div>
          `).join('')
        : `<div class="popover-item">${escapeHtml(t('shell.contextNoEvents', undefined, activeLocale))}</div>`;

      contextListEl.innerHTML = `
        <div class="popover-item">
          <strong>${escapeHtml(t('shell.contextWeatherTitle', { location: shortLocation }, activeLocale))}</strong>
          <div style="color: var(--text-secondary); margin-top: 3px;">${escapeHtml(weatherLine)}</div>
        </div>
        ${eventsHtml}
      `;
    }

    // Alerts across sidebar badge, bell dot, and notifications popover
    const alertItems = [];
    for (const p of products) {
      if (isExpiringSoon(p)) {
        const days = Math.max(0, daysUntil(p.expiry_date ?? p.expiryDate) ?? 0);
        alertItems.push({ prod: p, reason: t('common.expiryShort', { days }, activeLocale) });
      } else if (isLowStock(p)) {
        alertItems.push({
          prod: p,
          reason: t('shell.notifLowStockReason', {
            stock: p.stock ?? 0,
            threshold: p.threshold ?? 10,
          }, activeLocale),
        });
      }
    }

    const alertCount = alertItems.length;
    const sidebarBadge = doc.getElementById('sidebarAlertBadge');
    if (sidebarBadge) {
      sidebarBadge.textContent = String(alertCount);
      sidebarBadge.classList.toggle('is-hidden', alertCount === 0);
    }

    const notifDot = doc.getElementById('notifDot');
    if (notifDot) {
      notifDot.classList.toggle('is-hidden', alertCount === 0);
    }

    const notifPill = doc.getElementById('notifCountPill');
    if (notifPill) {
      notifPill.textContent = alertCount === 0
        ? t('shell.notifCountZero', undefined, activeLocale)
        : alertCount === 1
          ? t('shell.notifCount', { count: 1 }, activeLocale)
          : t('shell.notifCountPlural', { count: alertCount }, activeLocale);
    }

    const notifListEl = doc.getElementById('notifPopoverList');
    if (notifListEl) {
      notifListEl.innerHTML = alertItems.length > 0
        ? alertItems.map((a) => `
            <div class="popover-item">
              <strong>${escapeHtml(a.prod.name)}</strong>
              <div style="color: var(--color-brique); font-weight: 600; margin-top: 2px;">
                ${escapeHtml(t('shell.notifRemaining', { reason: a.reason, stock: Number(a.prod.stock ?? 0) }, activeLocale))}
              </div>
            </div>
          `).join('')
        : `<div class="popover-item" data-i18n="shell.notifEmpty">${escapeHtml(t('shell.notifEmpty', undefined, activeLocale))}</div>`;
    }
  }

  function syncLogoutButtonText(locale) {
    const logoutBtn = doc.getElementById('logoutBtn');
    if (logoutBtn) {
      logoutBtn.textContent = t('shell.logout', undefined, locale);
    }
  }

  function syncShellLocale(locale) {
    const activeLocale = locale || getLocale(storage);
    if (doc.documentElement) {
      doc.documentElement.lang = activeLocale;
    }
    doc.title = t('shell.pageTitle', undefined, activeLocale);
    applyTranslations(doc, activeLocale);
    syncLogoutButtonText(activeLocale);
    renderShellChrome(activeLocale);
  }

  async function loadAllData() {
    const activeLocale = getLocale(storage);
    const [contextRes, productsRes, salesRes] = await Promise.all([
      api.getContext ? api.getContext(state.date, activeLocale).catch(() => null) : Promise.resolve(null),
      api.getProducts ? api.getProducts().catch(() => []) : Promise.resolve([]),
      api.getSales ? api.getSales().catch(() => []) : Promise.resolve([]),
    ]);

    if (contextRes && typeof contextRes === 'object') {
      state.context = contextRes;
      if (contextRes.merchant) {
        state.merchant = contextRes.merchant;
      }
    }
    state.products = Array.isArray(productsRes) ? productsRes : [];
    state.sales = salesRes ?? [];

    if (state.products.length > 0 && typeof api.generateCopilot === 'function') {
      try {
        state.copilot = await api.generateCopilot(state.date, activeLocale);
      } catch {
        state.copilot = null;
      }
    } else {
      state.copilot = null;
    }

    renderShellChrome(activeLocale);
  }

  async function refreshData() {
    if (refreshInFlight) {
      return refreshInFlight;
    }
    refreshInFlight = (async () => {
      await loadAllData();
      await Promise.all([
        Promise.resolve(views.dashboard?.refresh?.()),
        Promise.resolve(views.products?.refresh?.()),
        Promise.resolve(views.sales?.refresh?.()),
        Promise.resolve(views.sos?.refresh?.()),
        Promise.resolve(views.settings?.refresh?.()),
      ]);
    })();

    try {
      await refreshInFlight;
    } finally {
      refreshInFlight = null;
    }
  }

  await loadAllData();

  const ctx = {
    api,
    get user() {
      return state.user;
    },
    set user(val) {
      state.user = val;
    },
    get merchant() {
      return state.merchant;
    },
    set merchant(val) {
      state.merchant = val;
    },
    get state() {
      return state;
    },
    get theme() {
      return prefs.theme;
    },
    get sidebar() {
      return prefs.sidebar;
    },
    get date() {
      return state.date;
    },
    get products() {
      return state.products;
    },
    get context() {
      return state.context;
    },
    get copilot() {
      return state.copilot;
    },
    getState: () => ({
      ...state,
      theme: prefs.theme,
      sidebar: prefs.sidebar,
      sidebarStyle: prefs.sidebarStyle,
    }),
    refreshData,
    navigate: switchView,
    navigateTo: switchView,
    setView: switchView,
    onNavigate: switchView,
    showToast,
    consumeAiQuota,
    getAiUsage,
    setAiLimit,
    setAiHardLimit,
    resetAiUsage,
    getPrefs,
    setTheme(nextTheme) {
      applyTheme(nextTheme, true);
    },
    setSidebar(nextSidebar) {
      applySidebarMode(nextSidebar, true);
    },
    setSidebarStyle(nextStyle) {
      applySidebarStyle(nextStyle, true);
    },
    setCopilot(nextCopilot) {
      state.copilot = nextCopilot;
    },
    onMerchantUpdated(updatedMerchant) {
      state.merchant = updatedMerchant;
      renderShellChrome();
      views.dashboard?.refresh?.();
    },
  };

  // Mount all 6 views into their containers
  const dashEl = doc.getElementById('view-dashboard');
  const prodEl = doc.getElementById('view-products');
  const salesEl = doc.getElementById('view-sales');
  const sosContainer = doc.getElementById('view-sos');
  let sosEl = doc.getElementById('view-social');
  if (!sosEl && sosContainer) {
    sosEl = doc.createElement('div');
    sosEl.id = 'view-social';
    sosContainer.appendChild(sosEl);
  }
  const chatEl = doc.getElementById('view-chat');
  const settingsEl = doc.getElementById('view-settings');

  if (dashEl) views.dashboard = mountDashboardView(dashEl, ctx);
  if (prodEl) views.products = mountCatalogView(prodEl, ctx);
  if (salesEl) views.sales = mountSalesView(salesEl, ctx);
  if (sosEl || sosContainer) views.sos = mountSocialView(sosEl || sosContainer, ctx);
  if (chatEl) views.chat = mountCopilotView(chatEl, ctx);
  if (settingsEl) views.settings = mountSettingsView(settingsEl, ctx);

  // Sync shell chrome and document metadata to initial persisted locale
  syncShellLocale(getLocale(storage));

  // Wire sidebar navigation
  doc.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-view');
      if (target) switchView(target);
    });
  });

  doc.querySelectorAll('.topbar-popover [data-jump-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-jump-view');
      if (target) switchView(target);
    });
  });

  // Wire logout button inside account popover
  doc.getElementById('logoutBtn')?.addEventListener('click', async () => {
    try {
      if (typeof api.logout === 'function') {
        await api.logout();
      }
    } catch {
      // Proceed with local session cleanup even if network fails
    }
    state.user = null;
    state.merchant = null;
    state.products = [];
    state.sales = [];
    state.copilot = null;
    state.context = null;
    try {
      storage?.setItem?.(LOGGED_OUT_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    closeAllPopovers();
    urlNavigate('/index.html');
  });

  // Wire topbar FR/EN language switch buttons
  doc.querySelectorAll('.app-topbar .lang-switch-btn[data-lang], header .lang-switch-btn[data-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextLang = btn.getAttribute('data-lang')?.toLowerCase() === 'en' ? 'en' : 'fr';
      setLocale(nextLang, { storage, document: doc });
    });
  });

  // Subscribe to locale changes (both from topbar and programmatic setLocale / settingsView)
  const unsubscribeLocale = onLocaleChange((nextLocale) => {
    syncShellLocale(nextLocale);
    if (typeof api.getContext === 'function') {
      const ctxSeq = ++localeContextSeq;
      void api.getContext(state.date, nextLocale)
        .then((contextRes) => {
          if (ctxSeq !== localeContextSeq) return;
          if (contextRes && typeof contextRes === 'object') {
            state.context = contextRes;
            if (contextRes.merchant) {
              state.merchant = contextRes.merchant;
            }
          }
          renderShellChrome(nextLocale);
          views.dashboard?.refresh?.();
          views.sos?.refresh?.();
        })
        .catch(() => {
          // Keep existing context if re-fetch fails
        });
    }
    if (state.products.length > 0 && typeof api.generateCopilot === 'function') {
      const seq = ++localeBriefSeq;
      void api.generateCopilot(state.date, nextLocale)
        .then((res) => {
          if (seq !== localeBriefSeq) return;
          state.copilot = res;
          views.dashboard?.refresh?.();
        })
        .catch(() => {
          // Keep existing brief if re-fetch fails
        });
    }
  });

  // Wire shell theme toggle buttons (Clair / Sombre)
  doc.querySelectorAll('.theme-pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetTheme = btn.getAttribute('data-theme') || btn.getAttribute('data-theme-set') || 'light';
      applyTheme(targetTheme, true);
      views.settings?.refresh?.();
    });
  });

  // Wire mobile sidebar drawer
  doc.getElementById('openSidebarBtn')?.addEventListener('click', () => {
    doc.getElementById('appSidebar')?.classList.add('is-open');
    doc.getElementById('sidebarScrim')?.classList.add('is-open');
  });
  doc.getElementById('closeSidebarBtn')?.addEventListener('click', closeMobileSidebar);
  doc.getElementById('sidebarScrim')?.addEventListener('click', closeMobileSidebar);

  // Wire topbar popovers
  const popoverConfigs = [
    { btn: 'contextTriggerBtn', panel: 'contextPopover' },
    { btn: 'notifPopoverBtn', panel: 'notifPopover' },
    { btn: 'accountPopoverBtn', panel: 'accountPopover' },
  ];

  for (const cfg of popoverConfigs) {
    const btnEl = doc.getElementById(cfg.btn);
    const panelEl = doc.getElementById(cfg.panel);
    btnEl?.addEventListener('click', (event) => {
      event.stopPropagation();
      const wasHidden = panelEl?.classList.contains('is-hidden') || panelEl?.hidden;
      closeAllPopovers();
      if (wasHidden && panelEl) {
        panelEl.classList.remove('is-hidden');
        panelEl.hidden = false;
        btnEl.setAttribute('aria-expanded', 'true');
      }
    });
  }

  const onDocumentClick = (event) => {
    if (!event.target?.closest?.('.topbar-right')) {
      closeAllPopovers();
    }
  };
  doc.addEventListener('click', onDocumentClick);

  // Wire topbar global search -> forward to catalog search input
  const globalSearchInput = doc.getElementById('globalSearchInput');
  globalSearchInput?.addEventListener('input', (event) => {
    const query = String(event.target?.value ?? '').trim();
    const catSearch = doc.getElementById('catalogSearchInput');
    if (catSearch) {
      catSearch.value = query;
      const inputEvt = typeof win?.Event === 'function'
        ? new win.Event('input', { bubbles: true })
        : {
            type: 'input',
            bubbles: true,
            cancelable: true,
            defaultPrevented: false,
            propagationStopped: false,
            target: catSearch,
            currentTarget: catSearch,
            preventDefault() { this.defaultPrevented = true; },
            stopPropagation() { this.propagationStopped = true; },
          };
      catSearch.dispatchEvent(inputEvt);
    }
    if (query.length >= 2 && currentView !== 'products') {
      switchView('products');
    }
  });

  switchView('dashboard');

  return {
    getState: ctx.getState,
    switchView,
    refreshData,
    views,
    destroy() {
      clearTimeout(toastTimer);
      unsubscribeLocale();
      doc.removeEventListener('click', onDocumentClick);
      for (const view of Object.values(views)) {
        view?.destroy?.();
      }
    },
  };
}

// Auto-initialize in real browser environment
if (
  typeof window !== 'undefined' &&
  typeof document !== 'undefined' &&
  typeof document.readyState === 'string' &&
  document.getElementById('view-dashboard')
) {
  const start = () => {
    void initAppShell();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
}
