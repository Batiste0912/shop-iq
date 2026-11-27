import {
  register,
  login,
  getMe,
  getOnboardingStatus,
  submitOnboardingSetup,
} from './api.js';
import {
  getLocale,
  setLocale,
  t,
  applyTranslations,
  onLocaleChange,
  translateActivity,
} from './i18n.js';

const STORAGE_KEY = 'shopiq_prototype_state';
const SETTINGS_PREFS_KEY = 'shopiq_settings_prefs';
const LOGGED_OUT_KEY = 'shopiq_logged_out';

function defaultNavigate(doc, url) {
  if (typeof window !== 'undefined' && window.location) {
    window.location.href = url;
    return;
  }
  if (doc && doc.location) {
    doc.location.href = url;
  }
}

function clearLoggedOutFlag(storage) {
  if (!storage || typeof storage.removeItem !== 'function') return;
  try {
    storage.removeItem(LOGGED_OUT_KEY);
  } catch {
    // Ignore storage availability errors
  }
}

function syncSettingsFirstName(storage, firstName) {
  if (!storage || typeof storage.setItem !== 'function' || !firstName) return;
  try {
    let existing = {};
    if (typeof storage.getItem === 'function') {
      const raw = storage.getItem(SETTINGS_PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          existing = parsed;
        }
      }
    }
    storage.setItem(SETTINGS_PREFS_KEY, JSON.stringify({ ...existing, firstName }));
  } catch {
    // Ignore storage quota/availability errors
  }
}

/**
 * Initialize the ShopIQ auth & 3-step onboarding page.
 * Step 1 authenticates via POST /api/auth/register or POST /api/auth/login.
 * Steps 2 & 3 collect shop identity and optional initial products and submit to POST /api/onboarding/setup.
 *
 * @param {object} [options]
 * @param {Document} [options.document]
 * @param {{ register?: Function, login?: Function, getMe?: Function, getOnboardingStatus?: Function, submitOnboardingSetup?: Function }} [options.api]
 * @param {Storage|null} [options.storage]
 * @param {(url: string) => void} [options.navigate]
 * @param {string} [options.search]
 */
export async function initAuthPage(options = {}) {
  const doc = options.document || (typeof document !== 'undefined' ? document : null);
  if (!doc) return;

  const api = {
    register,
    login,
    getMe,
    getOnboardingStatus,
    submitOnboardingSetup,
    ...(options.api || {}),
  };
  const storage = options.storage !== undefined
    ? options.storage
    : (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
  const navigate = options.navigate || ((url) => defaultNavigate(doc, url));
  const search = options.search !== undefined
    ? options.search
    : (typeof window !== 'undefined' && window.location ? window.location.search : '');

  const params = new URLSearchParams(search);
  let authMode = params.get('mode') === 'login' ? 'login' : 'signup';
  let currentStep = 1;
  let currentLocale = getLocale(storage);
  let selectedActivity = '';
  let onboardingCompleted = false;
  const dirtyFields = new Set();

  const stepAccount = doc.getElementById('stepViewAccount');
  const stepShop = doc.getElementById('stepViewShop');
  const stepProducts = doc.getElementById('stepViewProducts');

  const stepDot1 = doc.getElementById('stepDot1');
  const stepDot2 = doc.getElementById('stepDot2');
  const stepDot3 = doc.getElementById('stepDot3');

  const asideTitle = doc.getElementById('asideTitle');
  const asideDesc = doc.getElementById('asideDesc');

  const modeBtns = Array.from(doc.querySelectorAll('[data-auth-mode]'));
  const accountForm = doc.getElementById('accountForm');
  const nameGroup = doc.getElementById('signupNameField');
  const accountHeading = doc.getElementById('accountHeading');
  const accountSubmitBtn = doc.getElementById('accountSubmitBtn');
  const accountError = doc.getElementById('accountError');

  const ownerNameInput = doc.getElementById('ownerNameInput');
  const ownerEmailInput = doc.getElementById('ownerEmailInput');
  const ownerPassInput = doc.getElementById('ownerPassInput');

  const shopForm = doc.getElementById('shopForm');
  const shopNameInput = doc.getElementById('merchant-name');
  const shopLocationInput = doc.getElementById('merchant-location');
  const shopCategoryInput = doc.getElementById('merchant-category');
  const shopIgInput = doc.getElementById('merchant-instagram');
  const shopError = doc.getElementById('shopError');

  const previewAvatar = doc.getElementById('previewAvatar');
  const previewShopName = doc.getElementById('previewShopName');
  const previewShopMeta = doc.getElementById('previewShopMeta');
  const previewProdCount = doc.getElementById('previewProdCount');

  const productsForm = doc.getElementById('onboarding-form');
  const listEl = doc.getElementById('onboardingProductsList');
  const addProductBtn = doc.getElementById('add-product-btn');
  const finishBtn = doc.getElementById('finish-onboarding-btn');
  const productsSetupError = doc.getElementById('productsSetupError');

  function showError(el, key, rawMessage) {
    if (!el) return;
    if (key) {
      el.setAttribute('data-i18n', key);
      el.textContent = t(key, undefined, currentLocale);
    } else {
      el.removeAttribute('data-i18n');
      el.textContent = rawMessage || '';
    }
    el.classList.remove('is-hidden');
  }

  function hideError(el) {
    if (!el) return;
    el.removeAttribute('data-i18n');
    el.textContent = '';
    el.classList.add('is-hidden');
  }

  function getActiveCategory() {
    const raw = shopCategoryInput ? shopCategoryInput.value.trim() : '';
    return raw || selectedActivity;
  }

  function syncCategorySelection(categoryValue) {
    selectedActivity = categoryValue || '';
    doc.querySelectorAll('.activity-card').forEach((card) => {
      const cardActivity = card.getAttribute('data-activity') || '';
      card.classList.toggle('is-selected', Boolean(selectedActivity) && cardActivity === selectedActivity);
    });
  }

  function updateAsideTexts(stepNum, locale = currentLocale) {
    if (!asideTitle || !asideDesc) return;
    if (stepNum === 1) {
      const titleKey = authMode === 'login' ? 'auth.asideTitleLogin' : 'auth.asideTitleSignup';
      const descKey = authMode === 'login' ? 'auth.asideDescStep1Switch' : 'auth.asideDescStep1';
      asideTitle.setAttribute('data-i18n', titleKey);
      asideDesc.setAttribute('data-i18n', descKey);
      asideTitle.textContent = t(titleKey, undefined, locale);
      asideDesc.textContent = t(descKey, undefined, locale);
    } else if (stepNum === 2) {
      asideTitle.setAttribute('data-i18n', 'auth.asideTitleStep2');
      asideDesc.setAttribute('data-i18n', 'auth.asideDescStep2');
      asideTitle.textContent = t('auth.asideTitleStep2', undefined, locale);
      asideDesc.textContent = t('auth.asideDescStep2', undefined, locale);
    } else {
      asideTitle.setAttribute('data-i18n', 'auth.asideTitleStep3');
      asideDesc.setAttribute('data-i18n', 'auth.asideDescStep3');
      asideTitle.textContent = t('auth.asideTitleStep3', undefined, locale);
      asideDesc.textContent = t('auth.asideDescStep3', undefined, locale);
    }
  }

  function syncAuthModeUI(locale = currentLocale) {
    modeBtns.forEach((btn) => {
      const active = btn.getAttribute('data-auth-mode') === authMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.setAttribute('aria-selected', String(active));
      btn.setAttribute('data-active', String(active));
    });

    if (accountForm) {
      accountForm.setAttribute('data-mode', authMode);
      accountForm.setAttribute('data-auth-mode', authMode);
    }

    if (authMode === 'login') {
      if (nameGroup) nameGroup.classList.add('is-hidden');
      if (accountHeading) {
        accountHeading.setAttribute('data-i18n', 'auth.loginHeading');
        accountHeading.textContent = t('auth.loginHeading', undefined, locale);
      }
      if (accountSubmitBtn) {
        accountSubmitBtn.setAttribute('data-i18n', 'auth.submitLogin');
        accountSubmitBtn.textContent = t('auth.submitLogin', undefined, locale);
      }
    } else {
      if (nameGroup) nameGroup.classList.remove('is-hidden');
      if (accountHeading) {
        accountHeading.setAttribute('data-i18n', 'auth.signupHeading');
        accountHeading.textContent = t('auth.signupHeading', undefined, locale);
      }
      if (accountSubmitBtn) {
        accountSubmitBtn.setAttribute('data-i18n', 'auth.submitSignup');
        accountSubmitBtn.textContent = t('auth.submitSignup', undefined, locale);
      }
    }
  }

  function setStep(stepNum) {
    currentStep = stepNum;
    if (stepAccount) stepAccount.classList.toggle('is-hidden', stepNum !== 1);
    if (stepShop) stepShop.classList.toggle('is-hidden', stepNum !== 2);
    if (stepProducts) stepProducts.classList.toggle('is-hidden', stepNum !== 3);

    [stepDot1, stepDot2, stepDot3].forEach((dot, idx) => {
      if (!dot) return;
      const current = idx + 1;
      dot.classList.toggle('is-active', current === stepNum);
      dot.classList.toggle('is-done', current < stepNum);
    });

    updateAsideTexts(stepNum, currentLocale);
  }

  function applyAuthMode(mode) {
    authMode = mode === 'login' ? 'login' : 'signup';
    hideError(accountError);
    syncAuthModeUI(currentLocale);
    setStep(1);
  }

  function syncPreview(locale = currentLocale) {
    const rawName = (shopNameInput && shopNameInput.value ? shopNameInput.value : '').trim();
    const rawLoc = (shopLocationInput && shopLocationInput.value ? shopLocationInput.value : '').trim();
    const rawActivity = getActiveCategory();
    const translatedActivity = rawActivity ? translateActivity(rawActivity, locale) : '';

    if (previewAvatar) {
      previewAvatar.textContent = rawName ? rawName.charAt(0).toUpperCase() : 'S';
    }
    if (previewShopName) {
      previewShopName.textContent = rawName || t('auth.previewEmptyShop', undefined, locale);
    }
    if (previewShopMeta) {
      const metaParts = [rawLoc, translatedActivity].filter(Boolean);
      previewShopMeta.textContent = metaParts.length > 0
        ? metaParts.join(' · ')
        : t('auth.previewEmptyMeta', undefined, locale);
    }
    if (previewProdCount && listEl) {
      const count = listEl.querySelectorAll('.product-item-card').length;
      if (count === 0) {
        previewProdCount.textContent = t('auth.previewProductsZero', undefined, locale);
      } else {
        const key = count > 1 ? 'auth.previewProductsCountPlural' : 'auth.previewProductsCount';
        previewProdCount.textContent = t(key, { count }, locale);
      }
    }
  }

  function bindProductRowEvents(card) {
    const priceEl = card.querySelector('.ob-price');
    const costEl = card.querySelector('.ob-cost');
    const chk = card.querySelector('.ob-perishable');
    const exp = card.querySelector('.ob-expiry');
    const trashBtn = card.querySelector('.icon-trash-btn');

    if (costEl && priceEl) {
      let costManuallyEdited = costEl.value.trim() !== '';

      const onCostEdit = () => {
        costManuallyEdited = costEl.value.trim() !== '';
      };

      const onPriceEdit = () => {
        if (costManuallyEdited) return;
        const raw = priceEl.value.trim();
        if (!raw) {
          costEl.value = '';
          return;
        }
        const parsed = Number.parseFloat(raw);
        if (Number.isFinite(parsed) && parsed >= 0) {
          costEl.value = (parsed * 0.28).toFixed(2);
        }
      };

      costEl.addEventListener('input', onCostEdit);
      costEl.addEventListener('change', onCostEdit);
      priceEl.addEventListener('input', onPriceEdit);
      priceEl.addEventListener('change', onPriceEdit);
    }

    if (chk && exp) {
      exp.disabled = !chk.checked;
      chk.addEventListener('change', () => {
        exp.disabled = !chk.checked;
        if (!chk.checked) {
          exp.value = '';
        }
      });
    }

    if (trashBtn) {
      trashBtn.addEventListener('click', () => {
        card.remove();
        syncPreview(currentLocale);
      });
    }
  }

  function addProductRow(prod = {}) {
    if (!listEl) return;
    const card = doc.createElement('div');
    card.className = 'product-item-card';
    const isPerishable = Boolean(prod.perishable);

    const topRow = doc.createElement('div');
    topRow.className = 'product-item-top';

    const nameInput = doc.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'ob-name prod-name';
    nameInput.setAttribute('data-field', 'name');
    nameInput.setAttribute('data-i18n-placeholder', 'auth.productNamePlaceholder');
    nameInput.name = 'productName';
    nameInput.placeholder = t('auth.productNamePlaceholder', undefined, currentLocale);
    nameInput.value = String(prod.name ?? '');
    nameInput.setAttribute('required', '');

    const priceInput = doc.createElement('input');
    priceInput.type = 'number';
    priceInput.setAttribute('step', '0.01');
    priceInput.setAttribute('min', '0');
    priceInput.className = 'ob-price prod-price';
    priceInput.setAttribute('data-field', 'price');
    priceInput.setAttribute('data-i18n-placeholder', 'auth.productPricePlaceholder');
    priceInput.name = 'price';
    priceInput.placeholder = t('auth.productPricePlaceholder', undefined, currentLocale);
    priceInput.value = String(prod.price ?? '');
    priceInput.setAttribute('required', '');

    const costInput = doc.createElement('input');
    costInput.type = 'number';
    costInput.setAttribute('step', '0.01');
    costInput.setAttribute('min', '0');
    costInput.className = 'ob-cost prod-cost';
    costInput.setAttribute('data-field', 'cost');
    costInput.setAttribute('data-i18n-placeholder', 'auth.productCostPlaceholder');
    costInput.setAttribute('data-i18n-aria', 'auth.productCostPlaceholder');
    costInput.setAttribute('data-i18n-title', 'auth.productCostPlaceholder');
    costInput.name = 'cost';
    costInput.placeholder = t('auth.productCostPlaceholder', undefined, currentLocale);
    costInput.setAttribute('aria-label', t('auth.productCostPlaceholder', undefined, currentLocale));
    costInput.title = t('auth.productCostPlaceholder', undefined, currentLocale);
    costInput.value = prod.cost !== undefined && prod.cost !== null ? String(prod.cost) : '';

    const stockInput = doc.createElement('input');
    stockInput.type = 'number';
    stockInput.setAttribute('min', '0');
    stockInput.className = 'ob-stock prod-stock';
    stockInput.setAttribute('data-field', 'stock');
    stockInput.setAttribute('data-i18n-placeholder', 'auth.productStockPlaceholder');
    stockInput.name = 'stock';
    stockInput.placeholder = t('auth.productStockPlaceholder', undefined, currentLocale);
    stockInput.value = String(prod.stock ?? '');
    stockInput.setAttribute('required', '');

    const thresholdInput = doc.createElement('input');
    thresholdInput.type = 'number';
    thresholdInput.setAttribute('min', '0');
    thresholdInput.className = 'ob-threshold prod-threshold';
    thresholdInput.setAttribute('data-field', 'threshold');
    thresholdInput.setAttribute('data-i18n-aria', 'auth.productThresholdPlaceholder');
    thresholdInput.setAttribute('data-i18n-title', 'auth.productThresholdPlaceholder');
    thresholdInput.name = 'threshold';
    thresholdInput.placeholder = '14';
    thresholdInput.setAttribute('aria-label', t('auth.productThresholdPlaceholder', undefined, currentLocale));
    thresholdInput.title = t('auth.productThresholdPlaceholder', undefined, currentLocale);
    thresholdInput.value = prod.threshold !== undefined && prod.threshold !== null ? String(prod.threshold) : '';

    const trashBtn = doc.createElement('button');
    trashBtn.type = 'button';
    trashBtn.className = 'icon-trash-btn';
    trashBtn.setAttribute('data-i18n-aria', 'auth.removeProductAria');
    trashBtn.setAttribute('aria-label', t('auth.removeProductAria', undefined, currentLocale));
    trashBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>';

    topRow.appendChild(nameInput);
    topRow.appendChild(priceInput);
    topRow.appendChild(costInput);
    topRow.appendChild(stockInput);
    topRow.appendChild(thresholdInput);
    topRow.appendChild(trashBtn);

    const bottomRow = doc.createElement('div');
    bottomRow.className = 'product-item-bottom';

    const perishLabel = doc.createElement('label');
    perishLabel.className = 'product-perishable-toggle';

    const chk = doc.createElement('input');
    chk.type = 'checkbox';
    chk.className = 'ob-perishable product-perishable';
    chk.setAttribute('data-field', 'perishable');
    chk.name = 'perishable';
    chk.checked = isPerishable;

    const perishText = doc.createElement('span');
    perishText.setAttribute('data-i18n', 'auth.perishableLabel');
    perishText.textContent = t('auth.perishableLabel', undefined, currentLocale);

    perishLabel.appendChild(chk);
    perishLabel.appendChild(perishText);

    const expiryGroup = doc.createElement('div');
    expiryGroup.className = 'product-expiry-group';

    const expiryLabel = doc.createElement('span');
    expiryLabel.setAttribute('data-i18n', 'auth.expiryPrefix');
    expiryLabel.textContent = t('auth.expiryPrefix', undefined, currentLocale);

    const exp = doc.createElement('input');
    exp.type = 'date';
    exp.className = 'ob-expiry product-expiry';
    exp.setAttribute('data-field', 'expiry_date');
    exp.name = 'expiry_date';
    exp.value = String(prod.expiryDate ?? '');
    exp.disabled = !isPerishable;

    expiryGroup.appendChild(expiryLabel);
    expiryGroup.appendChild(exp);

    bottomRow.appendChild(perishLabel);
    bottomRow.appendChild(expiryGroup);

    card.appendChild(topRow);
    card.appendChild(bottomRow);

    bindProductRowEvents(card);
    listEl.appendChild(card);
    syncPreview(currentLocale);
  }

  function syncLocaleUI(locale) {
    currentLocale = locale;
    doc.title = t('auth.pageTitle', undefined, locale);
    applyTranslations(doc, locale);
    syncAuthModeUI(locale);
    updateAsideTexts(currentStep, locale);
    syncPreview(locale);
  }

  // Initial i18n hydration & language switcher wiring
  applyTranslations(doc, currentLocale);
  doc.title = t('auth.pageTitle', undefined, currentLocale);

  doc.querySelectorAll('.lang-switch-btn[data-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const lang = btn.getAttribute('data-lang');
      if (!lang) return;
      const next = setLocale(lang, { storage, document: doc });
      syncLocaleUI(next);
    });
  });

  onLocaleChange((nextLocale) => {
    syncLocaleUI(nextLocale);
  });

  // Bind dirty field guards BEFORE any async status fetch
  [
    ['ownerName', ownerNameInput],
    ['email', ownerEmailInput],
    ['name', shopNameInput],
    ['location', shopLocationInput],
    ['instagram', shopIgInput],
    ['category', shopCategoryInput],
  ].forEach(([key, input]) => {
    if (!input) return;
    const markDirty = () => dirtyFields.add(key);
    input.addEventListener('input', markDirty);
    input.addEventListener('change', markDirty);
  });

  // Bind mode segmented toggle
  modeBtns.forEach((btn) => {
    btn.addEventListener('click', () => applyAuthMode(btn.getAttribute('data-auth-mode')));
  });
  applyAuthMode(authMode);

  // Bind live preview & location/category selectors
  [shopNameInput, shopLocationInput].forEach((input) => {
    if (!input) return;
    input.addEventListener('input', () => syncPreview(currentLocale));
    input.addEventListener('change', () => syncPreview(currentLocale));
  });

  if (shopCategoryInput) {
    const onCategoryChange = () => {
      syncCategorySelection(shopCategoryInput.value.trim());
      syncPreview(currentLocale);
    };
    shopCategoryInput.addEventListener('input', onCategoryChange);
    shopCategoryInput.addEventListener('change', onCategoryChange);
  }

  doc.querySelectorAll('[data-loc]').forEach((chip) => {
    chip.addEventListener('click', () => {
      if (shopLocationInput) {
        dirtyFields.add('location');
        shopLocationInput.value = chip.getAttribute('data-loc') || '';
        syncPreview(currentLocale);
      }
    });
  });

  doc.querySelectorAll('.activity-card').forEach((card) => {
    card.addEventListener('click', () => {
      const activity = card.getAttribute('data-activity') || '';
      dirtyFields.add('category');
      if (shopCategoryInput) {
        shopCategoryInput.value = activity;
      }
      syncCategorySelection(activity);
      syncPreview(currentLocale);
    });
  });

  // Step 1: Real authentication via POST /api/auth/register and POST /api/auth/login
  if (accountForm) {
    accountForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideError(accountError);

      const email = ownerEmailInput ? ownerEmailInput.value.trim() : '';
      const pass = ownerPassInput ? ownerPassInput.value : '';
      const isEmailValid = Boolean(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));

      if (authMode === 'signup') {
        const ownerName = ownerNameInput ? ownerNameInput.value.trim() : '';
        if (!ownerName) {
          showError(accountError, 'auth.errorNameRequired');
          return;
        }
        if (!isEmailValid) {
          showError(accountError, 'auth.errorInvalidCredentials');
          return;
        }
        if (!pass || pass.length < 8) {
          showError(accountError, 'auth.errorPasswordMin');
          return;
        }

        if (accountSubmitBtn) accountSubmitBtn.disabled = true;
        try {
          const res = await api.register({
            owner_name: ownerName,
            email,
            password: pass,
          });
          onboardingCompleted = Boolean(res && res.onboardingCompleted);
          hideError(accountError);
          setStep(2);
        } catch (err) {
          if (err && err.status === 409) {
            showError(accountError, 'auth.errorEmailExists');
          } else if (err && err.message) {
            showError(accountError, null, err.message);
          } else {
            showError(accountError, 'common.errorGeneric');
          }
        } finally {
          if (accountSubmitBtn) accountSubmitBtn.disabled = false;
        }
        return;
      }

      if (!isEmailValid || !pass) {
        showError(accountError, 'auth.errorInvalidCredentials');
        return;
      }

      if (accountSubmitBtn) accountSubmitBtn.disabled = true;
      try {
        const res = await api.login({ email, password: pass });
        onboardingCompleted = Boolean(res && res.onboardingCompleted);
        const loggedOwner = (res && res.user && (res.user.owner_name || res.user.ownerName)) || '';
        if (loggedOwner && ownerNameInput && !ownerNameInput.value.trim()) {
          ownerNameInput.value = loggedOwner;
        }
        hideError(accountError);
        if (onboardingCompleted) {
          clearLoggedOutFlag(storage);
          const ownerFull = (loggedOwner || (ownerNameInput && ownerNameInput.value) || '').trim();
          const firstName = ownerFull ? ownerFull.split(/\s+/)[0] : '';
          if (firstName) {
            syncSettingsFirstName(storage, firstName);
          }
          navigate('/app.html');
        } else {
          setStep(2);
        }
      } catch (err) {
        if (err && err.status === 401) {
          showError(accountError, 'auth.errorInvalidLogin');
        } else if (err && err.message) {
          showError(accountError, null, err.message);
        } else {
          showError(accountError, 'auth.errorInvalidLogin');
        }
      } finally {
        if (accountSubmitBtn) accountSubmitBtn.disabled = false;
      }
    });
  }

  const backToAccountBtn = doc.getElementById('backToAccountBtn');
  if (backToAccountBtn) {
    backToAccountBtn.addEventListener('click', () => setStep(1));
  }

  const backToShopBtn = doc.getElementById('backToShopBtn');
  if (backToShopBtn) {
    backToShopBtn.addEventListener('click', () => setStep(2));
  }

  if (shopForm) {
    shopForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const shopName = shopNameInput ? shopNameInput.value.trim() : '';
      if (!shopName) {
        showError(shopError, 'auth.errorShopRequired');
        return;
      }
      hideError(shopError);
      setStep(3);
    });
  }

  // Step 3: Bind existing product rows without auto-populating any defaults
  const existingCards = listEl ? Array.from(listEl.querySelectorAll('.product-item-card')) : [];
  existingCards.forEach(bindProductRowEvents);
  syncPreview(currentLocale);

  if (addProductBtn) {
    addProductBtn.addEventListener('click', () => {
      addProductRow();
    });
  }

  // Submit steps 2 & 3 to POST /api/onboarding/setup (0 products allowed)
  if (productsForm) {
    productsForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideError(productsSetupError);

      const merchantName = (shopNameInput ? shopNameInput.value : '').trim();
      const merchantLocation = (shopLocationInput ? shopLocationInput.value : '').trim();
      const merchantCategory = getActiveCategory();
      const merchantInstagram = (shopIgInput ? shopIgInput.value : '').trim();
      const ownerFull = (ownerNameInput ? ownerNameInput.value : '').trim();

      const cards = listEl ? Array.from(listEl.querySelectorAll('.product-item-card')) : [];
      const parsedProducts = cards
        .map((card) => {
          const nameEl = card.querySelector('.ob-name');
          const priceEl = card.querySelector('.ob-price');
          const costEl = card.querySelector('.ob-cost');
          const stockEl = card.querySelector('.ob-stock');
          const thresholdEl = card.querySelector('.ob-threshold');
          const perishEl = card.querySelector('.ob-perishable');
          const expiryEl = card.querySelector('.ob-expiry');

          const name = (nameEl ? nameEl.value : '').trim();
          const rawPrice = Number.parseFloat(priceEl ? priceEl.value : '');
          const rawCostStr = (costEl ? costEl.value : '').trim();
          const rawCost = rawCostStr !== '' ? Number.parseFloat(rawCostStr) : NaN;
          const rawStock = Number.parseInt(stockEl ? stockEl.value : '', 10);
          const rawThresholdStr = (thresholdEl ? thresholdEl.value : '').trim();
          const rawThreshold = rawThresholdStr !== '' ? Number.parseInt(rawThresholdStr, 10) : NaN;
          const perishable = Boolean(perishEl && perishEl.checked);
          const expiryDate = perishable && expiryEl && expiryEl.value ? expiryEl.value : null;
          const price = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : 0;
          const cost = Number.isFinite(rawCost) && rawCost >= 0
            ? rawCost
            : Number((price * 0.28).toFixed(2));
          const stock = Number.isFinite(rawStock) && rawStock >= 0 ? rawStock : 0;
          const threshold = Number.isFinite(rawThreshold) && rawThreshold >= 0
            ? rawThreshold
            : 14;

          return {
            name,
            category: merchantCategory || '',
            price,
            cost,
            stock,
            threshold,
            perishable,
            expiry_date: expiryDate,
          };
        })
        .filter((p) => p.name.length > 0);

      if (!merchantName) {
        showError(productsSetupError, 'auth.errorSetupRequired');
        return;
      }

      const payload = {
        name: merchantName,
        owner_name: ownerFull,
        location: merchantLocation,
        category: merchantCategory,
        instagram: merchantInstagram,
        products: parsedProducts,
      };

      if (finishBtn) finishBtn.disabled = true;
      try {
        await api.submitOnboardingSetup(payload);

        const firstName = ownerFull ? ownerFull.split(/\s+/)[0] : '';
        const stateSnapshot = {
          merchant: {
            ownerName: ownerFull,
            firstName,
            email: (ownerEmailInput ? ownerEmailInput.value : '').trim(),
            name: merchantName,
            location: merchantLocation,
            category: merchantCategory,
            instagram: merchantInstagram,
          },
          products: parsedProducts.map((p, idx) => ({
            id: idx + 1,
            ...p,
            expiryDate: p.expiry_date,
          })),
        };

        if (storage && typeof storage.setItem === 'function') {
          try {
            storage.setItem(STORAGE_KEY, JSON.stringify(stateSnapshot));
          } catch {
            // Ignore storage quota/availability errors
          }
        }

        if (firstName) {
          syncSettingsFirstName(storage, firstName);
        }
        clearLoggedOutFlag(storage);
        onboardingCompleted = true;
        navigate('/app.html');
      } catch (err) {
        if (err && err.message) {
          showError(productsSetupError, null, err.message);
        } else {
          showError(productsSetupError, 'auth.errorSetupFailed');
        }
      } finally {
        if (finishBtn) finishBtn.disabled = false;
      }
    });
  }

  // Only check session via GET /api/auth/me; never hydrate signup inputs with another account's merchant
  try {
    const me = await api.getMe();
    if (me && me.authenticated === true) {
      onboardingCompleted = Boolean(me.onboardingCompleted);
      const userOwner = (me.user && (me.user.owner_name || me.user.ownerName)) || '';
      if (ownerNameInput && userOwner && !dirtyFields.has('ownerName')) {
        ownerNameInput.value = userOwner;
      }
      if (ownerEmailInput && me.user && me.user.email && !dirtyFields.has('email')) {
        ownerEmailInput.value = me.user.email;
      }

      if (authMode !== 'signup') {
        const status = await api.getOnboardingStatus();
        onboardingCompleted = Boolean(status && status.completed) || onboardingCompleted;
        if (status && status.merchant) {
          const m = status.merchant;
          const ownerName = m.owner_name || m.ownerName || '';
          if (ownerNameInput && ownerName && !dirtyFields.has('ownerName')) {
            ownerNameInput.value = ownerName;
          }
          if (shopNameInput && m.name && !dirtyFields.has('name')) {
            shopNameInput.value = m.name;
          }
          if (shopLocationInput && m.location && !dirtyFields.has('location')) {
            shopLocationInput.value = m.location;
          }
          const cat = m.activity_type || m.category || '';
          if (cat && !dirtyFields.has('category')) {
            if (shopCategoryInput) shopCategoryInput.value = cat;
            syncCategorySelection(cat);
          }
          const ig = m.instagram_handle || m.instagram || '';
          if (shopIgInput && ig && !dirtyFields.has('instagram')) {
            shopIgInput.value = ig;
          }
          syncPreview(currentLocale);
        }
      }
    }
  } catch {
    // Keep page unauthenticated and empty when getMe fails
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const boot = () => {
    initAuthPage();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}
