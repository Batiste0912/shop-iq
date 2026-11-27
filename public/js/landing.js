/**
 * ShopIQ Landing Page Interactions
 * Handles mobile menu drawer, SOS social copy preview, interactive day-rhythm switcher,
 * monthly/annual pricing toggle, FR/EN i18n switching, and persistent session header state.
 */

import { getMe } from './api.js';
import {
  getLocale,
  setLocale,
  t,
  applyTranslations,
  onLocaleChange,
} from './i18n.js';

const DAY_STATES = {
  morning: {
    titleKey: 'landing.dayMorningTitle',
    descKey: 'landing.dayMorningDesc',
    bulletKeys: [
      'landing.dayMorningBullet1',
      'landing.dayMorningBullet2',
      'landing.dayMorningBullet3',
    ],
    headingKey: 'landing.dayMorningHeading',
    badgeKey: 'landing.dayMorningBadge',
    badgeClass: 'pill-patine',
    rows: [
      { labelKey: 'landing.dayMorningRow1', tagKey: 'landing.dayMorningRow1Tag', cls: 'pill-brique' },
      { labelKey: 'landing.dayMorningRow2', tagKey: 'landing.dayMorningRow2Tag', cls: 'pill-patine' },
      { labelKey: 'landing.dayMorningRow3', tagKey: 'landing.dayMorningRow3Tag', cls: 'pill-marine' },
    ],
  },
  noon: {
    titleKey: 'landing.dayNoonTitle',
    descKey: 'landing.dayNoonDesc',
    bulletKeys: [
      'landing.dayNoonBullet1',
      'landing.dayNoonBullet2',
      'landing.dayNoonBullet3',
    ],
    headingKey: 'landing.dayNoonHeading',
    badgeKey: 'landing.dayNoonBadge',
    badgeClass: 'pill-brique',
    rows: [
      { labelKey: 'landing.dayNoonRow1', tagKey: 'landing.dayNoonRow1Tag', cls: 'pill-brique' },
      { labelKey: 'landing.dayNoonRow2', tagKey: 'landing.dayNoonRow2Tag', cls: 'pill-patine' },
      { labelKey: 'landing.dayNoonRow3', tagKey: 'landing.dayNoonRow3Tag', cls: 'pill-ocre' },
    ],
  },
  evening: {
    titleKey: 'landing.dayEveningTitle',
    descKey: 'landing.dayEveningDesc',
    bulletKeys: [
      'landing.dayEveningBullet1',
      'landing.dayEveningBullet2',
      'landing.dayEveningBullet3',
    ],
    headingKey: 'landing.dayEveningHeading',
    badgeKey: 'landing.dayEveningBadge',
    badgeClass: 'pill-marine',
    rows: [
      { labelKey: 'landing.dayEveningRow1', tagKey: 'landing.dayEveningRow1Tag', cls: 'pill-patine' },
      { labelKey: 'landing.dayEveningRow2', tagKey: 'landing.dayEveningRow2Tag', cls: 'pill-marine' },
      { labelKey: 'landing.dayEveningRow3', tagKey: 'landing.dayEveningRow3Tag', cls: 'pill-patine' },
    ],
  },
};

DAY_STATES.midday = DAY_STATES.noon;

function setToggleGroupState(buttons, activeButton) {
  buttons.forEach((btn) => {
    const isActive = btn === activeButton;
    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  });
}

function getSafeStorage(explicitStorage) {
  if (explicitStorage !== undefined) return explicitStorage;
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function applySessionHeaderState(doc, isConnected) {
  const containers = [
    doc.querySelector('.header-actions'),
    doc.getElementById('mobileDrawer'),
  ].filter(Boolean);

  containers.forEach((container) => {
    container.querySelectorAll('[data-session-guest]').forEach((el) => {
      el.hidden = isConnected;
    });
    container
      .querySelectorAll('a[href*="/auth.html?mode=login"], a[href*="/auth.html?mode=signup"]')
      .forEach((el) => {
        el.hidden = isConnected;
      });
    container.querySelectorAll('[data-session-auth]').forEach((el) => {
      el.hidden = !isConnected;
    });
  });
}

function wireMobileMenu(doc) {
  const menuBtn = doc.getElementById('mobileMenuBtn');
  const drawer = doc.getElementById('mobileDrawer');
  if (!menuBtn || !drawer) return;

  const setOpen = (open) => {
    drawer.classList.toggle('is-open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
    drawer.setAttribute('aria-hidden', String(!open));
    drawer.hidden = !open;
  };

  menuBtn.addEventListener('click', () => {
    const nextOpen = !drawer.classList.contains('is-open');
    setOpen(nextOpen);
  });

  drawer.querySelectorAll('a[href^="#"]').forEach((link) => {
    link.addEventListener('click', () => setOpen(false));
  });
}

function wireCopySos(doc, clipboard, getActiveLocale) {
  const copyBtn = doc.getElementById('landingCopySosBtn');
  const sosText = doc.getElementById('landingSosText');
  const toast = doc.getElementById('landingToast');
  const toastTitle = doc.getElementById('landingToastTitle');
  const toastDesc = doc.getElementById('landingToastDesc');
  if (!copyBtn || !sosText) return { syncLocale: () => {} };

  let resetTimer = null;
  let isCopied = false;

  const syncLabels = (locale) => {
    if (toastTitle) toastTitle.textContent = t('landing.toastTitle', undefined, locale);
    if (toastDesc) toastDesc.textContent = t('landing.toastDesc', undefined, locale);
    copyBtn.textContent = isCopied
      ? t('common.copiedToClipboard', undefined, locale)
      : t('landing.bentoSocialCopyBtn', undefined, locale);
  };

  copyBtn.addEventListener('click', () => {
    const locale = getActiveLocale();
    const text = (sosText.textContent || '').trim();
    if (clipboard && typeof clipboard.writeText === 'function') {
      Promise.resolve(clipboard.writeText(text)).catch(() => {});
    }

    isCopied = true;
    syncLabels(locale);
    if (toast) {
      toast.classList.add('is-visible');
    }

    if (resetTimer) {
      clearTimeout(resetTimer);
    }
    resetTimer = setTimeout(() => {
      isCopied = false;
      syncLabels(getActiveLocale());
      if (toast) {
        toast.classList.remove('is-visible');
      }
    }, 2400);
    if (resetTimer && typeof resetTimer.unref === 'function') {
      resetTimer.unref();
    }
  });

  return { syncLocale: syncLabels };
}

function wireDaySwitcher(doc, getActiveLocale) {
  const dayButtons = Array.from(doc.querySelectorAll('[data-day-tab]'));
  if (dayButtons.length === 0) return { render: () => {} };

  const dayTitle = doc.getElementById('dayTitle');
  const dayDesc = doc.getElementById('dayDesc');
  const dayBullets = doc.getElementById('dayBullets');
  const dayCardHeading = doc.getElementById('dayCardHeading');
  const dayCardBadge = doc.getElementById('dayCardBadge');
  const dayCardRows = doc.getElementById('dayCardRows');

  let activeDayKey =
    dayButtons.find((b) => b.classList.contains('is-active'))?.getAttribute('data-day-tab') || 'morning';

  const render = (locale = getActiveLocale()) => {
    const data = DAY_STATES[activeDayKey] || DAY_STATES.morning;
    if (dayTitle) dayTitle.textContent = t(data.titleKey, undefined, locale);
    if (dayDesc) dayDesc.textContent = t(data.descKey, undefined, locale);
    if (dayBullets) {
      dayBullets.innerHTML = data.bulletKeys
        .map((key) => `<li><span class="day-summary-dot"></span><span>${t(key, undefined, locale)}</span></li>`)
        .join('');
    }
    if (dayCardHeading) dayCardHeading.textContent = t(data.headingKey, undefined, locale);
    if (dayCardBadge) {
      dayCardBadge.textContent = t(data.badgeKey, undefined, locale);
      dayCardBadge.className = `pill-badge ${data.badgeClass}`;
    }
    if (dayCardRows) {
      dayCardRows.innerHTML = data.rows
        .map(
          (row) =>
            `<div class="day-preview-item"><span>${t(row.labelKey, undefined, locale)}</span><span class="pill-badge ${row.cls}">${t(row.tagKey, undefined, locale)}</span></div>`
        )
        .join('');
    }
  };

  dayButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-day-tab');
      if (!key || !DAY_STATES[key]) return;
      activeDayKey = key;
      setToggleGroupState(dayButtons, btn);
      render(getActiveLocale());
    });
  });

  render(getActiveLocale());
  return { render };
}

function wireBillingToggle(doc, getActiveLocale) {
  const billingButtons = Array.from(doc.querySelectorAll('[data-billing]'));
  if (billingButtons.length === 0) return { render: () => {} };

  const proVal = doc.getElementById('proPriceValue');
  const proPeriod = doc.getElementById('proPricePeriod');

  let isAnnual = /^(yearly|annual|annuel)$/i.test(
    billingButtons.find((b) => b.classList.contains('is-active'))?.getAttribute('data-billing') || ''
  );

  const render = (locale = getActiveLocale()) => {
    if (isAnnual) {
      if (proVal) proVal.textContent = t('landing.planProPriceYearly', undefined, locale);
      if (proPeriod) proPeriod.textContent = t('landing.planProPeriodYearly', undefined, locale);
    } else {
      if (proVal) proVal.textContent = t('landing.planProPriceMonthly', undefined, locale);
      if (proPeriod) proPeriod.textContent = t('landing.planProPeriodMonthly', undefined, locale);
    }
  };

  billingButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-billing') || '';
      setToggleGroupState(billingButtons, btn);
      isAnnual = /^(yearly|annual|annuel)$/i.test(mode);
      render(getActiveLocale());
    });
  });

  render(getActiveLocale());
  return { render };
}

/**
 * Initialize interactive behavior for the ShopIQ landing page.
 * Accepts optional injected `{ document, clipboard, storage, api }` for unit testing.
 */
export async function initLandingPage(options = {}) {
  const doc = options.document ?? globalThis.document;
  const clipboard = options.clipboard ?? globalThis.navigator?.clipboard;
  const storage = getSafeStorage(options.storage);
  const api = { getMe, ...(options.api || {}) };
  if (!doc) return;

  let currentLocale = getLocale(storage);
  let sessionConnected = false;

  const getActiveLocale = () => currentLocale;

  const syncStageHours = (locale) => {
    doc.querySelectorAll('[data-stage-hour]').forEach((el) => {
      const hour = el.getAttribute('data-stage-hour');
      if (!hour) return;
      el.textContent = locale === 'en' ? `${hour}:00` : `${hour}h`;
    });
  };

  applyTranslations(doc, currentLocale);
  syncStageHours(currentLocale);
  doc.title = t('landing.pageTitle', undefined, currentLocale);

  wireMobileMenu(doc);
  const sosCtrl = wireCopySos(doc, clipboard, getActiveLocale);
  const dayCtrl = wireDaySwitcher(doc, getActiveLocale);
  const billingCtrl = wireBillingToggle(doc, getActiveLocale);

  const syncLocalizedSections = (locale) => {
    currentLocale = locale;
    doc.title = t('landing.pageTitle', undefined, locale);
    applyTranslations(doc, locale);
    syncStageHours(locale);
    dayCtrl.render(locale);
    billingCtrl.render(locale);
    sosCtrl.syncLocale(locale);
    applySessionHeaderState(doc, sessionConnected);
  };

  doc.querySelectorAll('.lang-switch-btn[data-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const lang = btn.getAttribute('data-lang');
      if (!lang) return;
      const next = setLocale(lang, { storage, document: doc });
      syncLocalizedSections(next);
    });
  });

  onLocaleChange((nextLocale) => {
    syncLocalizedSections(nextLocale);
  });

  // Check authenticated session strictly via GET /api/auth/me
  try {
    const me = await api.getMe();
    sessionConnected = Boolean(me && me.authenticated === true);
  } catch {
    sessionConnected = false;
  }
  applySessionHeaderState(doc, sessionConnected);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      initLandingPage();
    });
  } else {
    initLandingPage();
  }
}
