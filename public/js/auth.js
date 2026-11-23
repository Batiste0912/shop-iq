import { getOnboardingStatus, submitOnboardingSetup } from './api.js';

const STORAGE_KEY = 'shopiq_prototype_state';

const DEFAULT_PRODUCTS = [
  {
    name: 'Chocolat Chaud Grand Cru',
    price: '5.50',
    cost: 1.45,
    stock: '12',
    threshold: 15,
    perishable: true,
    expiryDate: '2026-11-20',
    category: 'Boissons Chaudes',
  },
  {
    name: 'Gaufres Maison Liège',
    price: '6.00',
    cost: 1.60,
    stock: '14',
    threshold: 12,
    perishable: true,
    expiryDate: '2026-11-18',
    category: 'Pâtisserie',
  },
];

function defaultNavigate(doc, url) {
  if (typeof window !== 'undefined' && window.location) {
    window.location.href = url;
    return;
  }
  if (doc && doc.location) {
    doc.location.href = url;
  }
}

/**
 * Initialize the ShopIQ auth & 3-step onboarding page.
 * Step 1 (Inscription/Connexion & SSO) remains a local mockup, while
 * steps 2 & 3 validate against GET /api/onboarding/status and submit to POST /api/onboarding/setup.
 *
 * @param {object} [options]
 * @param {Document} [options.document]
 * @param {{ getOnboardingStatus: Function, submitOnboardingSetup: Function }} [options.api]
 * @param {Storage|null} [options.storage]
 * @param {(url: string) => void} [options.navigate]
 * @param {string} [options.search]
 */
export async function initAuthPage(options = {}) {
  const doc = options.document || (typeof document !== 'undefined' ? document : null);
  if (!doc) return;

  const api = options.api || { getOnboardingStatus, submitOnboardingSetup };
  const storage = options.storage !== undefined
    ? options.storage
    : (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
  const navigate = options.navigate || ((url) => defaultNavigate(doc, url));
  const search = options.search !== undefined
    ? options.search
    : (typeof window !== 'undefined' && window.location ? window.location.search : '');

  const params = new URLSearchParams(search);
  let authMode = params.get('mode') === 'login' ? 'login' : 'signup';
  let selectedActivity = 'Crêpes, Gaufres & Boissons Chaudes';
  let onboardingCompleted = false;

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

  function getActiveCategory() {
    const raw = shopCategoryInput ? shopCategoryInput.value.trim() : '';
    return raw || selectedActivity;
  }

  function syncCategorySelection(categoryValue) {
    selectedActivity = categoryValue || selectedActivity;
    doc.querySelectorAll('.activity-card').forEach((card) => {
      const cardActivity = card.getAttribute('data-activity') || '';
      card.classList.toggle('is-selected', cardActivity === selectedActivity);
    });
  }

  function setStep(stepNum) {
    if (stepAccount) stepAccount.classList.toggle('is-hidden', stepNum !== 1);
    if (stepShop) stepShop.classList.toggle('is-hidden', stepNum !== 2);
    if (stepProducts) stepProducts.classList.toggle('is-hidden', stepNum !== 3);

    [stepDot1, stepDot2, stepDot3].forEach((dot, idx) => {
      if (!dot) return;
      const current = idx + 1;
      dot.classList.toggle('is-active', current === stepNum);
      dot.classList.toggle('is-done', current < stepNum);
    });

    if (asideTitle && asideDesc) {
      if (stepNum === 1) {
        asideTitle.textContent = authMode === 'login'
          ? 'Retrouvez votre tableau de bord en un instant.'
          : 'Préparez votre espace commerçant en deux minutes.';
        asideDesc.textContent =
          'Vos stocks périssables, la météo de votre rue et vos prévisions horaires rassemblés au même endroit.';
      } else if (stepNum === 2) {
        asideTitle.textContent = 'Adaptons ShopIQ à votre point de vente.';
        asideDesc.textContent =
          'Votre emplacement permet de relier automatiquement les prévisions météo et les événements locaux.';
      } else {
        asideTitle.textContent = 'Vos premiers articles, prêts pour demain matin.';
        asideDesc.textContent =
          'Chaque date de péremption déclenche une alerte préventive et un brouillon de post Instagram ciblé.';
      }
    }
  }

  function applyAuthMode(mode) {
    authMode = mode === 'login' ? 'login' : 'signup';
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
      if (accountHeading) accountHeading.textContent = 'Se connecter';
      if (accountSubmitBtn) accountSubmitBtn.textContent = 'Accéder à mon tableau de bord';
    } else {
      if (nameGroup) nameGroup.classList.remove('is-hidden');
      if (accountHeading) accountHeading.textContent = 'Créer un compte';
      if (accountSubmitBtn) accountSubmitBtn.textContent = 'Continuer vers mon commerce';
    }

    setStep(1);
  }

  function syncPreview() {
    const name = ((shopNameInput && shopNameInput.value) || 'Mon Commerce').trim();
    const loc = ((shopLocationInput && shopLocationInput.value) || 'Boston').trim();
    const activity = getActiveCategory();

    if (previewAvatar) previewAvatar.textContent = name.charAt(0).toUpperCase() || 'S';
    if (previewShopName) previewShopName.textContent = name;
    if (previewShopMeta) previewShopMeta.textContent = `${loc} · ${activity}`;
    if (previewProdCount && listEl) {
      const count = listEl.querySelectorAll('.product-item-card').length;
      previewProdCount.textContent = `${count} article${count > 1 ? 's' : ''}`;
    }
  }

  function addProductRow(prod = {}) {
    if (!listEl) return;
    const card = doc.createElement('div');
    card.className = 'product-item-card';
    const isPerishable = prod.perishable !== false;

    const topRow = doc.createElement('div');
    topRow.className = 'product-item-top';

    const nameInput = doc.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'ob-name prod-name';
    nameInput.setAttribute('data-field', 'name');
    nameInput.name = 'productName';
    nameInput.placeholder = 'Nom du produit';
    nameInput.value = String(prod.name || '');
    nameInput.setAttribute('required', '');

    const priceInput = doc.createElement('input');
    priceInput.type = 'number';
    priceInput.setAttribute('step', '0.10');
    priceInput.className = 'ob-price prod-price';
    priceInput.setAttribute('data-field', 'price');
    priceInput.name = 'price';
    priceInput.placeholder = 'Prix ($)';
    priceInput.value = String(prod.price ?? '5.00');
    priceInput.setAttribute('required', '');

    const stockInput = doc.createElement('input');
    stockInput.type = 'number';
    stockInput.className = 'ob-stock prod-stock';
    stockInput.setAttribute('data-field', 'stock');
    stockInput.name = 'stock';
    stockInput.placeholder = 'Stock';
    stockInput.value = String(prod.stock ?? '20');
    stockInput.setAttribute('required', '');

    const trashBtn = doc.createElement('button');
    trashBtn.type = 'button';
    trashBtn.className = 'icon-trash-btn';
    trashBtn.setAttribute('aria-label', 'Retirer ce produit');
    trashBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>';

    topRow.appendChild(nameInput);
    topRow.appendChild(priceInput);
    topRow.appendChild(stockInput);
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
    perishText.textContent = 'Produit périssable (suivi DLUO)';

    perishLabel.appendChild(chk);
    perishLabel.appendChild(perishText);

    const expiryGroup = doc.createElement('div');
    expiryGroup.className = 'product-expiry-group';

    const expiryLabel = doc.createElement('span');
    expiryLabel.textContent = 'DLUO :';

    const exp = doc.createElement('input');
    exp.type = 'date';
    exp.className = 'ob-expiry product-expiry';
    exp.setAttribute('data-field', 'expiry_date');
    exp.name = 'expiry_date';
    exp.value = String(prod.expiryDate || '2026-11-19');
    exp.disabled = !isPerishable;

    expiryGroup.appendChild(expiryLabel);
    expiryGroup.appendChild(exp);

    bottomRow.appendChild(perishLabel);
    bottomRow.appendChild(expiryGroup);

    card.appendChild(topRow);
    card.appendChild(bottomRow);

    chk.addEventListener('change', () => {
      exp.disabled = !chk.checked;
    });

    trashBtn.addEventListener('click', () => {
      if (listEl.querySelectorAll('.product-item-card').length > 1) {
        card.remove();
        syncPreview();
      }
    });

    listEl.appendChild(card);
    syncPreview();
  }

  function handleAccountContinuation() {
    if (authMode === 'login' && onboardingCompleted) {
      navigate('/app.html');
    } else {
      setStep(2);
    }
  }

  // Bind mode segmented toggle
  modeBtns.forEach((btn) => {
    btn.addEventListener('click', () => applyAuthMode(btn.getAttribute('data-auth-mode')));
  });
  applyAuthMode(authMode);

  // Bind live preview & location/category selectors
  [shopNameInput, shopLocationInput].forEach((input) => {
    if (!input) return;
    input.addEventListener('input', syncPreview);
    input.addEventListener('change', syncPreview);
  });

  if (shopCategoryInput) {
    const onCategoryChange = () => {
      syncCategorySelection(shopCategoryInput.value.trim());
      syncPreview();
    };
    shopCategoryInput.addEventListener('input', onCategoryChange);
    shopCategoryInput.addEventListener('change', onCategoryChange);
  }

  doc.querySelectorAll('[data-loc]').forEach((chip) => {
    chip.addEventListener('click', () => {
      if (shopLocationInput) {
        shopLocationInput.value = chip.getAttribute('data-loc') || '';
        syncPreview();
      }
    });
  });

  doc.querySelectorAll('.activity-card').forEach((card) => {
    card.addEventListener('click', () => {
      const activity = card.getAttribute('data-activity') || '';
      if (shopCategoryInput) {
        shopCategoryInput.value = activity;
      }
      syncCategorySelection(activity);
      syncPreview();
    });
  });

  // Step 1: Local account mockup & SSO mockup
  if (accountForm) {
    accountForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const email = ownerEmailInput ? ownerEmailInput.value.trim() : '';
      const pass = ownerPassInput ? ownerPassInput.value : '';
      if (!email || !email.includes('@') || !pass) {
        if (accountError) {
          accountError.textContent = 'Merci de renseigner une adresse e-mail et un mot de passe valides.';
          accountError.classList.remove('is-hidden');
        }
        return;
      }
      if (accountError) accountError.classList.add('is-hidden');
      handleAccountContinuation();
    });
  }

  ['ssoAppleBtn', 'ssoGoogleBtn'].forEach((id) => {
    const btn = doc.getElementById(id);
    if (!btn) return;
    btn.addEventListener('click', () => {
      if (accountError) accountError.classList.add('is-hidden');
      handleAccountContinuation();
    });
  });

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
      const shopLocation = shopLocationInput ? shopLocationInput.value.trim() : '';
      if (!shopName || !shopLocation) {
        if (shopError) {
          shopError.textContent = 'Merci de renseigner le nom de votre enseigne et votre emplacement.';
          shopError.classList.remove('is-hidden');
        }
        return;
      }
      if (shopError) shopError.classList.add('is-hidden');
      setStep(3);
    });
  }

  // Step 3: Populate initial product rows if list is empty
  if (listEl && listEl.querySelectorAll('.product-item-card').length === 0) {
    DEFAULT_PRODUCTS.forEach(addProductRow);
  }

  if (addProductBtn) {
    addProductBtn.addEventListener('click', () => {
      addProductRow({
        name: '',
        price: '4.50',
        stock: '25',
        perishable: true,
        expiryDate: '2026-11-21',
      });
    });
  }

  // Submit steps 2 & 3 to POST /api/onboarding/setup
  if (productsForm) {
    productsForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (productsSetupError) productsSetupError.classList.add('is-hidden');

      const merchantName = (shopNameInput ? shopNameInput.value : '').trim();
      const merchantLocation = (shopLocationInput ? shopLocationInput.value : '').trim();
      const merchantCategory = getActiveCategory();
      const merchantInstagram = (shopIgInput ? shopIgInput.value : '').trim();

      const cards = listEl ? Array.from(listEl.querySelectorAll('.product-item-card')) : [];
      const parsedProducts = cards
        .map((card, idx) => {
          const nameEl = card.querySelector('.ob-name');
          const priceEl = card.querySelector('.ob-price');
          const stockEl = card.querySelector('.ob-stock');
          const perishEl = card.querySelector('.ob-perishable');
          const expiryEl = card.querySelector('.ob-expiry');

          const name = (nameEl ? nameEl.value : '').trim();
          const price = Number.parseFloat(priceEl ? priceEl.value : '');
          const stock = Number.parseInt(stockEl ? stockEl.value : '', 10);
          const perishable = Boolean(perishEl && perishEl.checked);
          const expiryDate = perishable && expiryEl && expiryEl.value ? expiryEl.value : null;

          return {
            name,
            category: merchantCategory || (idx === 0 ? 'Boissons Chaudes' : 'Spécialités Maison'),
            price: Number.isFinite(price) ? price : 5.0,
            cost: Number(((Number.isFinite(price) ? price : 5.0) * 0.28).toFixed(2)),
            stock: Number.isFinite(stock) ? stock : 15,
            threshold: 14,
            perishable,
            expiry_date: expiryDate,
          };
        })
        .filter((p) => p.name.length > 0);

      if (!merchantName || !merchantLocation || !merchantCategory || parsedProducts.length === 0) {
        if (productsSetupError) {
          productsSetupError.textContent =
            'Renseignez votre enseigne, votre emplacement et au moins un produit pour ouvrir votre tableau de bord.';
          productsSetupError.classList.remove('is-hidden');
        }
        return;
      }

      const payload = {
        name: merchantName,
        location: merchantLocation,
        category: merchantCategory,
        instagram: merchantInstagram,
        products: parsedProducts,
      };

      if (finishBtn) finishBtn.disabled = true;
      try {
        await api.submitOnboardingSetup(payload);

        const ownerFull = ((ownerNameInput && ownerNameInput.value) || 'Camille Laurent').trim();
        const firstName = ownerFull.split(' ')[0] || 'Camille';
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

        onboardingCompleted = true;
        navigate('/app.html');
      } catch (err) {
        if (productsSetupError) {
          productsSetupError.textContent =
            err && err.message ? err.message : 'Erreur lors de la configuration. Veuillez réessayer.';
          productsSetupError.classList.remove('is-hidden');
        }
      } finally {
        if (finishBtn) finishBtn.disabled = false;
      }
    });
  }

  // Verify GET /api/onboarding/status on init without throwing on failure
  try {
    const status = await api.getOnboardingStatus();
    onboardingCompleted = Boolean(status && status.completed);
    if (status && status.merchant) {
      const m = status.merchant;
      if (shopNameInput && m.name) shopNameInput.value = m.name;
      if (shopLocationInput && m.location) shopLocationInput.value = m.location;
      const cat = m.activity_type || m.category || '';
      if (cat) {
        if (shopCategoryInput) shopCategoryInput.value = cat;
        syncCategorySelection(cat);
      }
      const ig = m.instagram_handle || m.instagram || '';
      if (shopIgInput && ig) shopIgInput.value = ig;
      syncPreview();
    }
  } catch {
    // Keep page functional even if status check fails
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
