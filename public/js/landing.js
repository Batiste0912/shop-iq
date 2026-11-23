/**
 * ShopIQ Landing Page Interactions
 * Handles mobile menu drawer, SOS social copy preview, interactive day-rhythm switcher,
 * and monthly/annual pricing toggle.
 */

const DAY_STATES = {
  morning: {
    title: "Calibrer la mise en place avant d'ouvrir",
    desc: "En un coup d'œil, vous connaissez le chiffre d'affaires attendu, la météo horaire et les produits périssables à mettre en avant dès l'ouverture.",
    bullets: [
      'Alerte sur les 14 gaufres dont la DLUO arrive demain',
      'Réassort recommandé de +18 portions de chocolat chaud',
      "Ouverture prolongée suggérée jusqu'à 20h30 (soir de match)",
    ],
    heading: 'Brief Matinal · 07h30',
    badge: '3 actions prêtes',
    badgeClass: 'pill-patine',
    rows: [
      { label: '<strong>Action Stock</strong> · Mettre en avant Gaufres Maison', tag: 'Prioritaire', cls: 'pill-brique' },
      { label: "<strong>Horaires</strong> · Tenir jusqu'à 20h30", tag: '+28% flux', cls: 'pill-patine' },
      { label: '<strong>Offre flash</strong> · Combo Gaufre + Chocolat à $8.50', tag: 'Prêt', cls: 'pill-marine' },
    ],
  },
  noon: {
    title: 'Réagir pendant les heures creuses ou avant le pic',
    desc: "Avant le flux de fin d'après-midi, déclenchez un message ciblé sur vos réseaux sociaux pour écouler vos surplus frais sans brader vos marges.",
    bullets: [
      'Publication recommandée à 16h15 avant la sortie des bureaux',
      'Légende déjà adaptée à la température (-2°C) et au quartier',
      "Suivi en direct des articles passés sous le seuil d'alerte",
    ],
    heading: 'Relance Terrain · 14h00',
    badge: 'Post optimal 16h15',
    badgeClass: 'pill-brique',
    rows: [
      { label: '<strong>Réseaux sociaux</strong> · Brouillon Instagram prêt', tag: '1 clic', cls: 'pill-brique' },
      { label: '<strong>Météo 17h</strong> · Chute à -4°C avec vent léger', tag: 'Boissons +35%', cls: 'pill-patine' },
      { label: '<strong>Stock</strong> · 12 chocolats chauds en réserve', tag: 'À préparer', cls: 'pill-ocre' },
    ],
  },
  evening: {
    title: 'Boucler votre journée en 30 secondes',
    desc: 'Saisissez votre chiffre du jour ou importez votre relevé CSV. Chaque soir affine automatiquement la précision de vos prévisions de la semaine suivante.',
    bullets: [
      "Saisie rapide : chiffre d'affaires, tickets et produit vedette",
      'Comparaison instantanée avec la prévision du matin',
      'Inventaire des invendus périssables mis à jour pour demain',
    ],
    heading: 'Clôture Caisse · 20h15',
    badge: '30 secondes',
    badgeClass: 'pill-marine',
    rows: [
      { label: '<strong>CA réalisé</strong> · $1 510 enregistrés (+2% vs prévu)', tag: 'Validé', cls: 'pill-patine' },
      { label: '<strong>Produit vedette</strong> · Chocolat Chaud Grand Cru', tag: '112 ventes', cls: 'pill-marine' },
      { label: '<strong>Reste DLUO J-1</strong> · Plus que 2 gaufres', tag: 'Gaspillage évité', cls: 'pill-patine' },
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

function wireCopySos(doc, clipboard) {
  const copyBtn = doc.getElementById('landingCopySosBtn');
  const sosText = doc.getElementById('landingSosText');
  const toast = doc.getElementById('landingToast');
  if (!copyBtn || !sosText) return;

  let resetTimer = null;

  copyBtn.addEventListener('click', () => {
    const text = (sosText.textContent || '').trim();
    if (clipboard && typeof clipboard.writeText === 'function') {
      Promise.resolve(clipboard.writeText(text)).catch(() => {});
    }

    copyBtn.textContent = 'Copié dans le presse-papier';
    if (toast) {
      toast.classList.add('is-visible');
    }

    if (resetTimer) {
      clearTimeout(resetTimer);
    }
    resetTimer = setTimeout(() => {
      copyBtn.textContent = 'Copier le texte';
      if (toast) {
        toast.classList.remove('is-visible');
      }
    }, 2400);
    if (resetTimer && typeof resetTimer.unref === 'function') {
      resetTimer.unref();
    }
  });
}

function wireDaySwitcher(doc) {
  const dayButtons = Array.from(doc.querySelectorAll('[data-day-tab]'));
  if (dayButtons.length === 0) return;

  const dayTitle = doc.getElementById('dayTitle');
  const dayDesc = doc.getElementById('dayDesc');
  const dayBullets = doc.getElementById('dayBullets');
  const dayCardHeading = doc.getElementById('dayCardHeading');
  const dayCardBadge = doc.getElementById('dayCardBadge');
  const dayCardRows = doc.getElementById('dayCardRows');

  dayButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-day-tab');
      const data = key ? DAY_STATES[key] : null;
      if (!data) return;

      setToggleGroupState(dayButtons, btn);

      if (dayTitle) dayTitle.textContent = data.title;
      if (dayDesc) dayDesc.textContent = data.desc;
      if (dayBullets) {
        dayBullets.innerHTML = data.bullets
          .map((item) => `<li><span class="day-summary-dot"></span><span>${item}</span></li>`)
          .join('');
      }
      if (dayCardHeading) dayCardHeading.textContent = data.heading;
      if (dayCardBadge) {
        dayCardBadge.textContent = data.badge;
        dayCardBadge.className = `pill-badge ${data.badgeClass}`;
      }
      if (dayCardRows) {
        dayCardRows.innerHTML = data.rows
          .map(
            (row) =>
              `<div class="day-preview-item"><span>${row.label}</span><span class="pill-badge ${row.cls}">${row.tag}</span></div>`
          )
          .join('');
      }
    });
  });
}

function wireBillingToggle(doc) {
  const billingButtons = Array.from(doc.querySelectorAll('[data-billing]'));
  if (billingButtons.length === 0) return;

  const proVal = doc.getElementById('proPriceValue');
  const proPeriod = doc.getElementById('proPricePeriod');

  billingButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-billing') || '';
      setToggleGroupState(billingButtons, btn);

      const isAnnual = /^(yearly|annual|annuel)$/i.test(mode);
      if (isAnnual) {
        if (proVal) proVal.textContent = '23 €';
        if (proPeriod) proPeriod.textContent = '/ mois · facturé 276 € par an';
      } else {
        if (proVal) proVal.textContent = '29 €';
        if (proPeriod) proPeriod.textContent = '/ mois · sans engagement';
      }
    });
  });
}

/**
 * Initialize interactive behavior for the ShopIQ landing page.
 * Accepts optional injected `{ document, clipboard }` for unit testing.
 */
export function initLandingPage(options = {}) {
  const doc = options.document ?? globalThis.document;
  const clipboard = options.clipboard ?? globalThis.navigator?.clipboard;
  if (!doc) return;

  wireMobileMenu(doc);
  wireCopySos(doc, clipboard);
  wireDaySwitcher(doc);
  wireBillingToggle(doc);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initLandingPage());
  } else {
    initLandingPage();
  }
}
