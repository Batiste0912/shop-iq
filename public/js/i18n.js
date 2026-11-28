/**
 * ShopIQ Internationalization (i18n) Engine
 * Zero-dependency ESM module compatible with Browser and Node.js.
 */

export const SUPPORTED_LOCALES = ['fr', 'en'];
export const STORAGE_KEY = 'shopiq_lang';
const DEFAULT_LOCALE = 'fr';

export const TRANSLATIONS = {
  fr: {
    common: {
      brandTagline: 'Le copilote quotidien des commerçants de terrain',
      loading: 'Chargement...',
      save: 'Enregistrer',
      cancel: 'Annuler',
      close: 'Fermer',
      back: 'Retour',
      add: 'Ajouter',
      delete: 'Supprimer',
      remove: 'Retirer',
      change: 'Changer',
      reset: 'Réinitialiser',
      send: 'Envoyer',
      copy: 'Copier',
      copied: 'Copié',
      copiedToClipboard: 'Copié dans le presse-papier',
      viewAll: 'Tout voir',
      customize: 'Personnaliser',
      healthy: 'Sain',
      lowStock: 'Stock bas',
      nonPerishable: 'Non périssable',
      freshPrefix: 'Frais · {date}',
      expiryShort: 'DLUO J-{days}',
      unitsShort: '{count} u.',
      thresholdPrefix: 'seuil {threshold}',
      marginLine: 'Marge {pct}% (${amount}/u)',
      avgMargin: 'Marge moy. {pct}%',
      errorGeneric: 'Une erreur est survenue. Veuillez réessayer.',
      languageLabel: 'Langue',
      langFr: 'FR',
      langEn: 'EN',
      currencySymbol: '$',
    },

    landing: {
      pageTitle: 'ShopIQ — Le copilote quotidien des commerçants de terrain',
      brandAria: 'ShopIQ Accueil',
      navAria: 'Navigation principale',
      navProduct: 'Produit',
      navDay: 'Une journée type',
      navPricing: 'Tarifs',
      loginBtn: 'Se connecter',
      signupBtn: 'Créer un compte',
      mobileMenuAria: 'Ouvrir le menu',
      exploreDashboard: 'Explorer le tableau de bord',
      heroEyebrow: 'Pour stands, food trucks et boutiques indépendantes',
      heroTitle: "Anticipez votre journée avant même d'ouvrir le rideau.",
      heroLead:
        'ShopIQ croise la météo locale, les événements de votre quartier et vos dates de péremption pour estimer vos ventes heure par heure et vous aider à écouler vos stocks frais.',
      heroPrimaryCta: 'Créer mon espace gratuit',
      heroSecondaryCta: 'Explorer le tableau de bord',
      heroMeta: 'Configuration en 2 minutes · Aucun matériel de caisse requis · 14 jours complets',
      stageAria: 'Aperçu du tableau de bord ShopIQ',
      stageDate: 'Mardi 17 novembre',
      stageGreeting: 'Bonjour Camille',
      stageBadge: 'Brief à jour',
      stageKpiRevenueLabel: 'CA prévisionnel',
      stageKpiRevenueDelta: '+24% vs samedi',
      stageKpiFootfallLabel: 'Affluence estimée',
      stageKpiFootfallDelta: 'Match 19h30',
      stageKpiExpiryLabel: 'DLUO critique',
      stageKpiExpiryVal: '2 lots',
      stageKpiExpiryDelta: 'À écouler',
      stageChartTitle: 'Demande horaire prévue',
      stageChartPeak: 'Pic à 18h · +42%',
      floatWeatherTitle: 'Boston Common · -2°C',
      floatWeatherSub: 'Match Celtics à 19h30',
      floatExpiryTitle: 'Gaufres Maison · DLUO J-1',
      floatExpirySub: 'Offre flash & post Instagram prêts',
      productKicker: "Tout ce dont un commerçant a besoin le matin",
      productTitle: 'Quatre décisions claires, zéro tableau illisible.',
      productDesc:
        'Chaque matin, votre espace rassemble vos stocks périssables, la météo de votre rue et le calendrier local sur une interface nette.',
      bentoForecastTitle: 'Prévision horaire & affluence',
      bentoForecastDesc:
        "Visualisez les créneaux qui vont porter votre journée pour calibrer vos cuissons et vos équipes avant l'ouverture.",
      bentoForecastHead: 'Courbe horaire · 10h à 20h',
      bentoForecastPeak: 'Pic 17h–19h (+42%)',
      bentoFreshTitle: 'Suivi fraîcheur & DLUO',
      bentoFreshDesc:
        'Repérez immédiatement les lots qui expirent sous 48 heures et transformez-les en ventes avant fermeture.',
      bentoFreshRow1Name: 'Gaufres Maison',
      bentoFreshRow1Meta: '14 unités restantes',
      bentoFreshRow1Badge: 'DLUO J-1',
      bentoFreshRow2Name: 'Chocolat Chaud Grand Cru',
      bentoFreshRow2Meta: '12 portions · seuil 15',
      bentoFreshRow2Badge: 'Stock bas',
      bentoFreshRow3Name: 'Cidre Chaud Épicé',
      bentoFreshRow3Meta: '48 unités · 5 jours',
      bentoFreshRow3Badge: 'Sain',
      bentoSocialTitle: 'Réseaux sociaux en un clic',
      bentoSocialDesc:
        'Un texte Instagram adapté à la météo du moment et au produit à pousser en priorité, prêt à copier.',
      bentoSocialTime: 'Publier à 16h15',
      bentoSocialBody:
        "-2°C sur Boston Common : nos gaufres tièdes et notre chocolat chaud vous attendent devant l'allée centrale jusqu'à 20h.",
      bentoSocialCopyBtn: 'Copier le texte',
      bentoCopilotTitle: 'Un copilote qui connaît vos vrais chiffres',
      bentoCopilotDesc:
        "Posez une question en langage courant sur vos marges, vos stocks ou l'effet d'un match ce soir.",
      bentoCopilotQ: 'Que dois-je préparer en priorité avant 17h ?',
      bentoCopilotA:
        'Avec -2°C et le match des Celtics à 19h30, préparez <strong>+30% de chocolat chaud</strong> et proposez un combo gaufre + boisson pour écouler vos 14 gaufres (DLUO demain).',
      bentoCopilotSources: 'Sources : Stocks réels · Météo Boston · Calendrier TD Garden',
      dayKicker: 'Au rythme du comptoir',
      dayTitle: "Une journée avec ShopIQ, de l'ouverture à la caisse.",
      dayTabsAria: 'Moments de la journée',
      dayTabMorning: '07h30 · Préparation',
      dayTabNoon: '14h00 · En service',
      dayTabEvening: '20h15 · Clôture',
      dayMorningTitle: "Calibrer la mise en place avant d'ouvrir",
      dayMorningDesc:
        "En un coup d'œil, vous connaissez le chiffre d'affaires attendu, la météo horaire et les produits périssables à mettre en avant dès l'ouverture.",
      dayMorningBullet1: 'Alerte sur les 14 gaufres dont la DLUO arrive demain',
      dayMorningBullet2: 'Réassort recommandé de +18 portions de chocolat chaud',
      dayMorningBullet3: "Ouverture prolongée suggérée jusqu'à 20h30 (soir de match)",
      dayMorningHeading: 'Brief Matinal · 07h30',
      dayMorningBadge: '3 actions prêtes',
      dayMorningRow1: '<strong>Action Stock</strong> · Mettre en avant Gaufres Maison',
      dayMorningRow1Tag: 'Prioritaire',
      dayMorningRow2: "<strong>Horaires</strong> · Tenir jusqu'à 20h30",
      dayMorningRow2Tag: '+28% flux',
      dayMorningRow3: '<strong>Offre flash</strong> · Combo Gaufre + Chocolat à $8.50',
      dayMorningRow3Tag: 'Prêt',
      dayNoonTitle: 'Réagir pendant les heures creuses ou avant le pic',
      dayNoonDesc:
        "Avant le flux de fin d'après-midi, déclenchez un message ciblé sur vos réseaux sociaux pour écouler vos surplus frais sans brader vos marges.",
      dayNoonBullet1: 'Publication recommandée à 16h15 avant la sortie des bureaux',
      dayNoonBullet2: 'Légende déjà adaptée à la température (-2°C) et au quartier',
      dayNoonBullet3: "Suivi en direct des articles passés sous le seuil d'alerte",
      dayNoonHeading: 'Relance Terrain · 14h00',
      dayNoonBadge: 'Post optimal 16h15',
      dayNoonRow1: '<strong>Réseaux sociaux</strong> · Brouillon Instagram prêt',
      dayNoonRow1Tag: '1 clic',
      dayNoonRow2: '<strong>Météo 17h</strong> · Chute à -4°C avec vent léger',
      dayNoonRow2Tag: 'Boissons +35%',
      dayNoonRow3: '<strong>Stock</strong> · 12 chocolats chauds en réserve',
      dayNoonRow3Tag: 'À préparer',
      dayEveningTitle: 'Boucler votre journée en 30 secondes',
      dayEveningDesc:
        'Saisissez votre chiffre du jour ou importez votre relevé CSV. Chaque soir affine automatiquement la précision de vos prévisions de la semaine suivante.',
      dayEveningBullet1: "Saisie rapide : chiffre d'affaires, tickets et produit vedette",
      dayEveningBullet2: 'Comparaison instantanée avec la prévision du matin',
      dayEveningBullet3: 'Inventaire des invendus périssables mis à jour pour demain',
      dayEveningHeading: 'Clôture Caisse · 20h15',
      dayEveningBadge: '30 secondes',
      dayEveningRow1: '<strong>CA réalisé</strong> · $1 510 enregistrés (+2% vs prévu)',
      dayEveningRow1Tag: 'Validé',
      dayEveningRow2: '<strong>Produit vedette</strong> · Chocolat Chaud Grand Cru',
      dayEveningRow2Tag: '112 ventes',
      dayEveningRow3: '<strong>Reste DLUO J-1</strong> · Plus que 2 gaufres',
      dayEveningRow3Tag: 'Gaspillage évité',
      terrainsKicker: 'Conçu pour le terrain',
      terrainsTitle: 'Pensé pour les commerces où chaque heure compte.',
      terrain1Title: 'Marchés & chalets',
      terrain1Desc:
        "Anticipez l'effet immédiat d'une chute de température ou d'un marché du week-end sur vos boissons et pâtisseries.",
      terrain2Title: 'Food trucks itinérants',
      terrain2Desc:
        'Adaptez vos préparations à chaque emplacement de la semaine et gardez vos marges nettes sous contrôle.',
      terrain3Title: 'Cafés & boutiques locales',
      terrain3Desc:
        'Évitez le gaspillage de fin de journée grâce aux alertes DLUO et au déclencheur de post Instagram géolocalisé.',
      pricingKicker: 'Tarifs simples',
      pricingTitle: "Testez l'app gratuitement pendant 2 semaines.",
      pricingSubtitle:
        "Les deux premières semaines sont offertes pour vous permettre de tester l'app sur votre activité.",
      planMonthlyName: 'Mensuel',
      planMonthlyTag: 'Sans engagement',
      planMonthlyPrice: '49 $',
      planMonthlyPeriod: '/ mois · sans engagement',
      planMonthlyDesc:
        "Accès complet à ShopIQ, résiliable à tout moment. Les deux premières semaines sont offertes pour tester l'app.",
      planYearlyName: 'Annuel',
      planYearlyTag: 'Économisez 88 $',
      planYearlyPrice: '500 $',
      planYearlyPeriod: '/ an · paiement en une fois',
      planYearlyDesc:
        "Tout ShopIQ pendant un an en un seul règlement. Les deux premières semaines sont offertes pour tester l'app.",
      billingAria: 'Période de facturation',
      billingMonthly: 'Mensuel',
      billingYearly: 'Annuel (-15%)',
      planProPriceMonthly: '49 $',
      planProPeriodMonthly: '/ mois · sans engagement',
      planProPriceYearly: '500 $',
      planProPeriodYearly: '/ an · paiement en une fois',
      planProFeat1: 'Catalogue illimité, marges nettes & import CSV',
      planProFeat2: 'Prévision horaire croisant météo & événements',
      planProFeat3: 'Copilote IA & posts Réseaux sociaux personnalisés',
      planProCta: "Démarrer l'essai gratuit (2 semaines offertes)",
      ctaBannerTitle: 'Ouvrez votre espace commerçant en deux minutes.',
      ctaBannerDesc:
        "Renseignez votre enseigne et vos premiers produits pour découvrir vos prévisions personnalisées dès aujourd'hui.",
      ctaBannerPrimary: 'Créer mon compte',
      ctaBannerSecondary: 'Voir la démo interactive',
      footerDashboard: 'Tableau de bord',
      footerTagline: 'ShopIQ · Copilote quotidien pour commerçants indépendants',
      footerMeta: 'Boston · Météo locale, événements & stocks en direct',
      toastTitle: 'Copié',
      toastDesc: 'Texte prêt pour Instagram.',
    },

    auth: {
      pageTitle: 'ShopIQ — Créer votre espace commerçant',
      backHome: "Retour à l'accueil",
      asideTitleSignup: 'Préparez votre espace commerçant en deux minutes.',
      asideTitleLogin: 'Retrouvez votre tableau de bord en un instant.',
      asideDescStep1:
        "Renseignez votre enseigne, votre quartier et vos premiers produits frais pour générer vos prévisions dès aujourd'hui.",
      asideDescStep1Switch:
        'Vos stocks périssables, la météo de votre rue et vos prévisions horaires rassemblés au même endroit.',
      asideTitleStep2: 'Adaptons ShopIQ à votre point de vente.',
      asideDescStep2:
        'Votre emplacement permet de relier automatiquement les prévisions météo et les événements locaux.',
      asideTitleStep3: 'Vos premiers articles, prêts pour demain matin.',
      asideDescStep3:
        'Chaque date de péremption déclenche une alerte préventive et un brouillon de post Instagram ciblé.',
      previewEyebrow: 'Aperçu de votre futur tableau de bord',
      previewEmptyShop: 'Votre commerce',
      previewEmptyMeta: 'Emplacement et activité à définir',
      previewProductsLabel: 'Produits suivis',
      previewProductsZero: '0 article',
      previewProductsCount: '{count} article',
      previewProductsCountPlural: '{count} articles',
      previewWeatherLabel: 'Météo locale liée',
      previewWeatherActive: 'Activée',
      stepperAria: 'Progression',
      step1Label: 'Compte',
      step2Label: 'Commerce',
      step3Label: 'Produits & DLUO',
      signupHeading: 'Créer un compte',
      loginHeading: 'Se connecter',
      modeAria: "Mode d'accès",
      modeSignup: 'Inscription',
      modeLogin: 'Connexion',
      ssoApple: 'Continuer avec Apple',
      ssoGoogle: 'Continuer avec Google',
      orEmail: 'ou avec votre adresse e-mail',
      ownerNameLabel: 'Prénom et nom',
      ownerNamePlaceholder: 'Nom complet',
      ownerEmailLabel: 'E-mail professionnel',
      ownerEmailPlaceholder: 'vous@exemple.com',
      passwordLabel: 'Mot de passe',
      passwordPlaceholder: '8 caractères minimum',
      submitSignup: 'Continuer vers mon commerce',
      submitLogin: 'Accéder à mon tableau de bord',
      legalNote:
        'Accès complet sans carte bancaire. Vous pourrez exporter ou supprimer vos données à tout moment.',
      errorInvalidCredentials: 'Merci de renseigner une adresse e-mail et un mot de passe valides.',
      errorEmailExists: 'Un compte existe déjà avec cette adresse e-mail.',
      errorPasswordMin: 'Le mot de passe doit contenir au moins 8 caractères.',
      errorInvalidLogin: 'E-mail ou mot de passe incorrect.',
      errorNameRequired: 'Veuillez renseigner votre nom complet.',
      step2Heading: 'Votre commerce',
      step2Badge: 'Étape 1 sur 2',
      shopNameLabel: "Nom de l'enseigne *",
      shopNamePlaceholder: 'Nom de votre commerce',
      instagramLabel: 'Compte Instagram',
      instagramPlaceholder: '@mon_commerce',
      locationLabel: 'Ville ou emplacement *',
      locationPlaceholder: 'Ex : Boston Common, Faneuil Hall, Lyon...',
      locationChipsAria: "Suggestions d'emplacement",
      activityLabel: "Type d'activité *",
      activityMarketTitle: 'Marché & Chalet',
      activityMarketDesc: 'Crêpes, gaufres, boissons chaudes',
      activityTruckTitle: 'Food Truck',
      activityTruckDesc: 'Restauration mobile & événements',
      activityCafeTitle: 'Café & Pâtisserie',
      activityCafeDesc: 'Comptoir de quartier & viennoiseries',
      activityShopTitle: 'Boutique locale',
      activityShopDesc: 'Épicerie fine, cadeaux, artisanat',
      errorShopRequired: 'Merci de renseigner le nom de votre enseigne et votre emplacement.',
      continueProducts: 'Continuer vers les produits',
      step3Heading: 'Premiers produits',
      step3Badge: 'Étape 2 sur 2',
      step3Lead:
        "Ajoutez vos articles phares pour initialiser les alertes de fraîcheur et le calcul des marges. Vous pourrez en ajouter d'autres dans l'application.",
      step3OptionalHint:
        'Facultatif — vous pouvez ajouter vos produits plus tard depuis le tableau de bord.',
      productNamePlaceholder: 'Nom du produit',
      productPricePlaceholder: 'Prix ($)',
      productCostPlaceholder: "Prix d'achat ($)",
      productStockPlaceholder: 'Stock',
      productThresholdPlaceholder: "Seuil d'alerte",
      removeProductAria: 'Retirer ce produit',
      perishableLabel: 'Produit périssable (suivi DLUO)',
      expiryPrefix: 'DLUO :',
      addProductBtn: '+ Ajouter un produit',
      finishBtn: 'Lancer mon tableau de bord',
      errorSetupRequired:
        'Renseignez votre enseigne, votre emplacement et au moins un produit pour ouvrir votre tableau de bord.',
      errorSetupFailed: 'Erreur lors de la configuration. Veuillez réessayer.',
    },

    shell: {
      pageTitle: 'ShopIQ — Tableau de bord commerçant',
      sidebarAria: 'Navigation principale',
      closeMenuAria: 'Fermer le menu',
      openNavAria: 'Ouvrir la navigation',
      navDashboard: 'Tableau de bord',
      navProducts: 'Catalogue & Stocks',
      navSales: 'Ventes & Import',
      navSocial: 'Réseaux sociaux',
      navCopilot: 'Copilote IA',
      navSettings: 'Mon Commerce',
      homeLink: "Page d'accueil",
      appearanceAria: 'Apparence',
      themeLight: 'Clair',
      themeDark: 'Sombre',
      searchPlaceholder: 'Rechercher un produit...',
      searchAria: 'Recherche globale',
      notificationsAria: 'Notifications',
      accountAria: 'Compte commerçant',
      defaultOwner: 'Commerçant',
      defaultShop: 'Mon Commerce',
      defaultContextEvent: 'Météo & Événements',
      contextPopoverTitle: 'Contexte local {city}',
      liveBadge: 'En direct',
      contextLoading: 'Chargement du contexte météo et des événements...',
      contextWeatherTitle: 'Météo horaire · {location}',
      contextWeatherActive: 'Données météo locales actives',
      contextNoEvents: "Aucun événement majeur signalé aujourd'hui.",
      notifPopoverTitle: 'Alertes du jour',
      notifCountZero: '0 alerte',
      notifCount: '{count} alerte',
      notifCountPlural: '{count} alertes',
      notifEmpty: "Aucune alerte DLUO ou rupture aujourd'hui.",
      notifRemaining: '{reason} · {stock} restants',
      notifLowStockReason: 'Stock bas ({stock}/{threshold})',
      accountCreateOther: 'Créer un autre stand',
      accountBackHome: "Retour à l'accueil",
      logout: 'Déconnexion',
      toastDefaultTitle: 'Action effectuée',
      aiQuotaReachedTitle: 'Limite IA atteinte',
      aiQuotaReachedDesc: 'Plafond de {limit} requêtes atteint.',
    },

    dashboard: {
      greeting: 'Bonjour {name},',
      heading: 'Votre journée · {shop}',
      dateBadge: 'Date · {date}',
      refreshBriefBtn: 'Actualiser le brief IA',
      briefTitle: 'Brief Matinal IA',
      briefTimestamp: 'Synthèse du jour · Mise à jour à {time}',
      openCopilotLink: 'Ouvrir le Copilote IA',
      briefEmptyHeadline: 'Votre catalogue est encore vide.',
      briefReadyHeadline: 'Synthèse prête pour {shop} — actualisez pour recalculer les prévisions du jour.',
      briefEmptyText:
        'Ajoutez au moins un produit dans Catalogue & Stocks pour activer le Brief Matinal IA et la prévision de demande.',
      briefReadyText: 'Consultez vos priorités DLUO et votre courbe horaire ci-dessous.',
      briefActionStockLabel: 'Stock :',
      briefActionHoursLabel: 'Horaires :',
      briefActionPromoLabel: 'Offre :',
      briefFallbackStock: 'Surveiller {name} ({stock} u.).',
      briefEmptyStock: 'Ajoutez un produit pour suivre vos stocks.',
      briefFallbackHours: 'Maintenir une présence continue aux heures de pointe.',
      briefFallbackPromo: 'Mettre en avant votre spécialité chaude du jour.',
      kpiRevenueLabel: 'CA prévisionnel',
      kpiRevenueDelta: '+{pct}% vs standard',
      kpiRevenueWaiting: 'En attente de produits',
      kpiFootfallLabel: 'Affluence estimée',
      kpiFootfallFallback: 'Flux piéton estimé',
      kpiAlertsLabel: 'Alertes DLUO & Stock',
      kpiAlertsAction: 'À traiter',
      kpiAlertsOk: 'Tout est sain',
      kpiWeatherLabel: 'Indice météo',
      forecastTitle: 'Prévision de demande',
      forecastSubtitle: 'Croisement ventes historiques, météo horaire et événements',
      chartPeriodAria: 'Période du graphique',
      chartModeHourly: 'Heure par heure',
      chartModeWeekly: 'Semaine',
      chartAria: 'Graphique de prévision',
      chartEmptyText: 'Ajoutez un produit pour générer la courbe horaire 10h–20h',
      weeklyEmptyText: 'Ajoutez un produit pour générer la prévision hebdomadaire.',
      chartWaitingTitle: 'En attente de données',
      chartWaitingMeta: 'Catalogue vide',
      chartTooltipDefault: 'Prévision',
      chartLegendForecast: 'Prévision ShopIQ',
      chartLegendPeak: 'Pic de demande',
      chartLegendBaseline: 'Référence standard',
      chartHourNotePeak: 'Pic de demande',
      chartHourNoteNormal: 'Prévision horaire',
      chartHourMeta: '${revenue} prévus · {traffic} piétons',
      chartWeekMeta: '${revenue} prévus ({delta}% vs standard)',
      stockHealthTitle: 'Santé du stock',
      stockHealthSub: '{shown} sur {total} produit(s) · {units} unités en rayon',
      stockHealthEmpty: 'Aucun produit configuré dans votre catalogue.',
      stockHealthSeeAll: 'Voir tout le catalogue et les stocks',
      prioritiesTitle: 'Priorités du jour',
      prioritiesSub: 'Articles à surveiller ou réapprovisionner',
      prioritiesEmpty: 'Aucune priorité urgente tant que le catalogue est vide.',
      priorityExpire: 'Expire J-{days} · {stock} u.',
      priorityUnderThreshold: 'Sous seuil ({stock}/{threshold})',
      priorityHealthy: '{stock} unités · Sain',
      priorityPromote: 'Promouvoir',
      prioritySeeStock: 'Voir stock',
      socialCardTitle: 'Réseaux sociaux',
      socialCardSub: 'Publication prête · Heure optimale : {time}',
      socialFallbackWithProducts:
        'Passez chez {shop} ({location}) découvrir {product} !',
      socialFallbackEmpty:
        'Ajoutez vos premiers produits pour générer automatiquement vos publications Instagram.',
      socialCopyBtn: 'Copier le post Instagram',
      toastPostCopiedTitle: 'Post copié',
      toastPostCopiedDesc: 'Prêt à être collé sur Instagram.',
      toastEmptyCatalogTitle: 'Catalogue vide',
      toastEmptyCatalogDesc: 'Ajoutez au moins un produit pour générer le brief IA.',
      toastBriefUpdatedTitle: 'Brief matinal actualisé',
      toastBriefUpdatedDesc: 'Synthèse recalculée sur {count} produit(s).',
      toastAiErrorTitle: 'Erreur IA',
      toastAiErrorDesc: 'Impossible de recalculer le brief matinal.',
    },

    catalog: {
      kicker: "Gestion de l'inventaire réel",
      title: 'Catalogue & Stocks',
      addBtn: 'Ajouter un produit',
      kpiTotalLabel: 'Références actives',
      kpiExpiringLabel: 'DLUO ≤ 3 jours',
      kpiLowLabel: 'Sous le seuil',
      kpiValueLabel: 'Valeur du stock',
      filterAria: 'Filtrer les produits',
      filterAll: 'Tous',
      filterExpiring: 'DLUO courte',
      filterLow: 'Stock bas',
      searchPlaceholder: 'Filtrer par nom ou catégorie...',
      colProduct: 'Produit',
      colFreshness: 'Fraîcheur / DLUO',
      colStock: 'Stock disponible',
      colPriceMargin: 'Prix & Marge',
      colActions: 'Actions',
      emptyFilter: 'Aucun produit pour ce filtre.',
      modalTitle: 'Ajouter un produit',
      modalEditTitle: 'Modifier le produit',
      modalNameLabel: 'Nom du produit *',
      modalNamePlaceholder: 'Ex : Cidre Chaud aux Épices',
      modalCategoryLabel: 'Catégorie',
      modalSensitivityLabel: 'Sensibilité météo',
      modalStockLabel: 'Stock initial *',
      modalThresholdLabel: "Seuil d'alerte",
      modalPriceLabel: 'Prix de vente ($) *',
      modalCostLabel: "Prix d'achat ($)",
      suggestedCostHint: 'Estimation auto à ~50% du prix de vente',
      modalPerishableLabel: 'Produit périssable (suivi DLUO)',
      modalSubmitBtn: 'Ajouter au catalogue',
      modalEditSubmitBtn: 'Enregistrer les modifications',
      editBtn: 'Modifier',
      costLine: 'Achat ${cost}/u',
      catHotDrinks: 'Boissons Chaudes',
      catPastry: 'Pâtisserie',
      catSweetSnacks: 'Snacks Sucrés',
      catSavory: 'Salé',
      catGroceryGifts: 'Épicerie & Cadeaux',
      catMerch: 'Merchandise',
      sensNeutral: 'Neutre',
      sensCold: 'Froid',
      sensHot: 'Chaud',
      sensRain: 'Pluie',
      toastLoadError: 'Impossible de charger les produits.',
      toastRequiredError: 'Nom et prix requis.',
      toastAdded: '{name} ajouté au catalogue.',
      toastAddError: "Erreur lors de l'ajout du produit.",
      toastUpdated: '{name} mis à jour.',
      toastUpdateError: 'Erreur lors de la mise à jour du produit.',
      toastRestocked: '+10 unités sur {name} (aperçu local).',
      toastDeleted: '{name} supprimé du catalogue.',
      toastDeletedFallback: 'Produit supprimé.',
      toastDeleteError: 'Erreur lors de la suppression.',
    },

    sales: {
      kicker: 'Suivi du chiffre quotidien',
      title: 'Ventes & Import CSV',
      dailyTitle: 'Déclarer la journée',
      dailySub: 'Enregistrez votre caisse du soir en 30 secondes',
      dateLabel: 'Date *',
      revenueLabel: "Chiffre d'affaires ($) *",
      revenuePlaceholder: '850.00',
      txLabel: 'Nombre de tickets',
      txPlaceholder: '64',
      starLabel: 'Produit vedette',
      starPlaceholder: 'Choisir un produit...',
      noteLabel: 'Note terrain (facultatif)',
      notePlaceholder: 'Ex : Fort passage entre 17h et 19h avant le match...',
      saveDailyBtn: 'Enregistrer la journée',
      csvTitle: 'Importer un historique CSV',
      csvSub: 'Colonnes attendues : date, produit, quantite, total',
      csvDropzoneAria: 'Déposer ou choisir un fichier CSV',
      csvDropzoneTitle: 'Cliquez ou glissez un fichier .CSV',
      csvDropzoneSub: 'Vos ventes passées calibrent automatiquement la courbe horaire',
      csvPasteLabel: 'Ou coller un extrait CSV',
      csvPastePlaceholder: 'date,produit,quantite,total',
      csvSimulateBtn: 'Simuler un import CSV (3 jours)',
      csvDownloadTemplateBtn: 'Télécharger le modèle CSV',
      csvImportBtn: 'Importer CSV',
      historyTitle: 'Historique enregistré',
      historyEmpty: 'Aucune vente enregistrée pour le moment.',
      countZero: '0 entrée',
      countOne: '{count} entrée',
      countMany: '{count} entrées',
      sourceDeclared: 'Déclaré',
      sourceCsv: 'CSV',
      globalSalesLabel: 'Ventes globales',
      csvItemFallback: 'Article CSV',
      ticketsCount: '{count} tickets',
      toastLoadError: 'Impossible de charger les ventes.',
      toastTemplateDownloaded: 'Modèle CSV téléchargé ({count} produit(s)).',
      toastTemplateError: 'Impossible de télécharger le modèle CSV.',
      toastImported: '{count} ligne(s) importée(s) ({source}).',
      toastImportedWithStock: '{count} ligne(s) importée(s) · {applied} stock(s) mis à jour.',
      toastImportedWithIgnored:
        '{count} ligne(s) importée(s) · {applied} stock(s) mis à jour ({ignored} produit(s) non reconnu(s) ignoré(s)).',
      toastDailyRequired: "Date et chiffre d'affaires requis.",
      toastDailySaved: 'Journée du {date} enregistrée (${amount}).',
      toastDailyError: "Erreur lors de l'enregistrement de la journée.",
      toastFileError: 'Erreur lors de l’import du fichier CSV.',
      toastCsvError: 'Erreur lors de l’import CSV.',
      toastSampleError: 'Erreur lors de l’import exemple.',
      errCsvEmpty: 'Le contenu CSV est vide.',
      errCsvMinRows: 'Le CSV doit contenir une ligne d’en-tête et au moins une ligne de données.',
      errCsvHeaders: 'Colonnes CSV invalides. En-têtes attendus : date, produit, quantite, total.',
    },

    social: {
      kicker: 'Publication géolocalisée prête en 1 clic',
      title: 'Réseaux sociaux',
      panelTitle: 'Visuel & paramètres du message',
      panelSub: 'Importez une photo ou générez directement un texte à partir de vos données du jour',
      visualLabel: 'Visuel de la publication (facultatif)',
      dropzoneAria: "Importer une photo du stand ou d'un produit",
      dropzoneTitle: "Importer une photo du stand ou d'un produit",
      dropzoneSub: "PNG, JPG ou WEBP · L'IA rédige la légende à partir du visuel et de vos données",
      samplePhotoBtn: 'Essayer avec une photo exemple',
      uploadAlt: 'Aperçu du visuel importé',
      statusAnalyzed: 'Visuel analysé',
      statusAnalyzing: 'Analyse IA...',
      metaWeatherLabel: 'Météo injectée',
      metaWeatherFallback: '-2°C · Froid sec',
      metaEventLabel: 'Événement local',
      metaEventFallback: 'Celtics au TD Garden (19h30)',
      metaProductLabel: 'Produit mis en avant',
      metaProductFallback: 'Spécialité du jour',
      toneLabel: 'Tonalité du post',
      toneAria: 'Tonalité Instagram',
      toneWarm: 'Chaleureux & Artisanal',
      toneCeltics: 'Match & Celtics',
      optimalBox: 'Créneau optimal : {time}',
      optimalBoxDesc: 'Publiez 45 minutes avant le pic piéton de fin de journée.',
      regenerateBtn: 'Générer une autre variante',
      defaultVisualBadge: 'Édition Hiver',
      defaultVisualSub: "Offre fraîcheur jusqu'à 20h30",
      loadingDefault: 'Analyse visuelle de votre photo...',
      loadingStep1: 'Analyse visuelle de votre photo ({name})...',
      loadingStep2: 'Croisement météo, événement local et stocks DLUO...',
      loadingStep3: 'Rédaction de la description et des hashtags...',
      copyCaptionBtn: 'Copier la légende',
      sourceAnalyzed: 'Photo analysée',
      sourceToneCeltics: 'Celtics TD Garden',
      sourceToneWarm: 'Ambiance Hiver',
      fallbackCeltics:
        "Match des Celtics ce soir ! Faites halte chez {shop} ({location}) avant le coup d'envoi.",
      fallbackWarm:
        "Douceur d'hiver chez {shop} à {location} — venez vous réchauffer au comptoir !",
      toastGeneratedTitle: 'Description générée',
      toastGeneratedDesc: 'Légende prête avec votre visuel et vos données.',
      toastRemovedTitle: 'Photo retirée',
      toastRemovedDesc: 'Retour au visuel standard.',
      toastUnsupportedTitle: 'Format non supporté',
      toastUnsupportedDesc: 'Merci de sélectionner une image (PNG, JPG ou WEBP).',
      toastCopiedTitle: 'Post copié',
      toastCopiedDesc: 'Prêt à être collé sur Instagram.',
      emptyCatalogMessage:
        'Ajoutez au moins un produit à votre catalogue pour générer des publications ciblées.',
      errorGenerate: 'Impossible de générer le post pour le moment.',
    },

    copilot: {
      kicker: 'Assistant branché sur vos données réelles',
      title: 'Copilote IA',
      headerTitle: 'Copilote ShopIQ',
      checkingStatus: '{count} outils MCP · Vérification du statut IA...',
      badgeTools: '{count} outils MCP',
      badgeReady: '{count} outils MCP · Prêt',
      badgeKeyRequired: '{count} outils MCP · Clé API requise',
      statusConnected: 'Fournisseur {provider} · {count} outils MCP connectés',
      statusNeedsKey: 'Clé API requise · {count} outils MCP disponibles',
      configBtn: 'Configurer clé API',
      clearBtn: 'Réinitialiser',
      configTitle: 'Configuration clé API IA (Gemini / OpenAI / Groq)',
      configHintDefault: 'Connecté à vos 7 outils MCP locaux',
      configHintServer: 'Clé détectée sur le serveur (.env). Vous pouvez la remplacer ci-dessous.',
      configHintActive: 'Clé active ({provider}).',
      configHintMissing: 'Aucune clé API configurée. Renseignez une clé Gemini, OpenAI ou Groq.',
      providerAria: 'Fournisseur IA',
      apiKeyAria: 'Clé API IA',
      apiKeyPlaceholder: 'Clé API (AIza..., sk-... ou gsk_...)',
      quickLabel: 'Suggestions rapides',
      quickExpiryLabel: 'DLUO urgentes',
      quickExpiryPrompt: "Quels produits risquent d'expirer bientôt ?",
      quickWeatherLabel: 'Impact météo & match',
      quickWeatherPrompt: "Quel est l'impact de la météo et du match ce soir ?",
      quickMarginLabel: 'Analyse des marges',
      quickMarginPrompt: 'Quelle est ma marge moyenne sur le catalogue ?',
      quickFlashLabel: "Idée d'offre flash",
      quickFlashPrompt: 'Rédige-moi une offre flash pour 17h.',
      inputPlaceholder: 'Posez une question sur vos stocks, vos ventes ou le planning du jour...',
      welcomeMessage:
        'Bonjour. Je suis le Copilote IA de <strong>{shop}</strong> ({location}), branché sur <strong>{count} outils MCP</strong> (stocks, DLUO, météo Boston, événements, marges et ventes). Que souhaitez-vous vérifier ?',
      thinkingMessage: 'Analyse en cours avec vos outils MCP...',
      replyFallback: 'Réponse reçue.',
      localMcpSource: 'MCP local',
      keyRequiredTag: 'Clé API requise',
      errorKeyMissing: 'Aucune clé API IA configurée. Veuillez renseigner votre clé API ci-dessus.',
      errorRequest: 'Erreur lors de la requête au Copilote IA.',
      errorInvalidKeyInput: 'Veuillez saisir une clé API valide.',
      configSavedFeedback: 'Clé API enregistrée avec succès.',
      configSaveError: "Impossible d'enregistrer la clé API.",
      toastConfigSavedTitle: 'Clé API configurée',
      toastConfigSavedDesc: 'Fournisseur {provider} prêt.',
      toastInventoryUpdated: 'Stock mis à jour par le Copilote IA.',
    },

    settings: {
      kicker: "Compte, identité et préférences d'interface",
      title: 'Mon Commerce',
      identityTitle: 'Identité du commerce',
      identitySub: 'Ces informations personnalisent vos briefs et posts marketing',
      firstNameLabel: 'Votre prénom',
      firstNamePlaceholder: 'Votre prénom',
      shopNameLabel: "Nom de l'enseigne",
      shopNamePlaceholder: 'Nom du commerce',
      locationLabel: 'Emplacement / Quartier',
      locationPlaceholder: 'Quartier ou adresse',
      activityLabel: 'Activité',
      activityPlaceholder: "Catégorie d'activité",
      instagramLabel: 'Instagram',
      instagramPlaceholder: '@votrecompte',
      saveMerchantBtn: 'Enregistrer les modifications',
      merchantSavedFeedback: 'Modifications enregistrées.',
      merchantSaveError: "Impossible d'enregistrer les modifications.",
      toastMerchantSavedTitle: 'Profil enregistré',
      toastMerchantSavedDesc: 'Les paramètres de {name} sont à jour.',
      quotaTitle: 'Quota & utilisation IA',
      quotaSub: 'Suivi journalier des appels IA · Réinitialisation à minuit',
      quotaAvailable: 'Disponible',
      quotaNearLimit: 'Seuil proche',
      quotaReached: 'Limite atteinte',
      quotaMaxLabel: "/ {limit} requêtes aujourd'hui",
      quotaRemainingOne: '{count} restante',
      quotaRemainingMany: '{count} restantes',
      quotaRemainingZero: 'Quota atteint',
      quotaChatLabel: 'Copilote IA',
      quotaSosLabel: 'Réseaux sociaux',
      quotaBriefLabel: 'Brief Matinal',
      quotaDailyLimitTitle: 'Plafond journalier',
      quotaDailyLimitSub: "Limite maximale d'appels par jour",
      quotaDailyLimitAria: 'Plafond journalier IA',
      quotaPreset20: '20 / j',
      quotaPreset50: '50 / j',
      quotaPreset100: '100 / j',
      quotaHardLimitTitle: 'Blocage à 100% du quota (limite stricte)',
      quotaHardLimitSub: 'Bloque les requêtes une fois le quota atteint',
      quotaNextReset: 'Prochaine réinitialisation à 00h00',
      toastQuotaResetTitle: 'Compteur réinitialisé',
      toastQuotaResetDesc: "Utilisation IA remise à zéro pour aujourd'hui.",
      displayTitle: "Préférences d'affichage",
      displaySub: "Thème de l'application et comportement de la barre latérale",
      themeTitle: "Thème de l'application",
      themeSub: 'Clair (Pierre) ou Sombre (Marine)',
      themeAria: "Thème de l'application",
      themeLight: 'Clair',
      themeDark: 'Sombre',
      sidebarModeTitle: 'Barre latérale',
      sidebarModeSub: 'Mode étendu ou compact (réduit)',
      sidebarModeAria: 'Mode de la barre latérale',
      sidebarExpanded: 'Étendue',
      sidebarCollapsed: 'Compacte',
      sidebarStyleTitle: 'Couleur barre latérale',
      sidebarStyleSub: 'Patine Profond ou Marine Classique',
      sidebarStyleAria: 'Couleur de la barre latérale',
      sidebarPatine: 'Patine',
      sidebarMarine: 'Marine',
      languageTitle: 'Langue de l’interface',
      languageSub: 'Français ou English',
      alertsTitle: 'Alertes automatiques',
      alertsSub: 'Notifications terrain et seuils critiques',
      alertBriefTitle: 'Brief matinal à 08h00',
      alertBriefSub: 'Synthèse météo et stocks critiques',
      alertLowStockTitle: 'Alerte seuil de stock bas',
      alertLowStockSub: 'Prévenir avant la rupture',
      alertWeatherTitle: 'Changement météo soudain',
      alertWeatherSub: 'Pluie ou chute de température',
    },
  },

  en: {
    common: {
      brandTagline: 'The daily copilot for independent street & local merchants',
      loading: 'Loading...',
      save: 'Save',
      cancel: 'Cancel',
      close: 'Close',
      back: 'Back',
      add: 'Add',
      delete: 'Delete',
      remove: 'Remove',
      change: 'Change',
      reset: 'Reset',
      send: 'Send',
      copy: 'Copy',
      copied: 'Copied',
      copiedToClipboard: 'Copied to clipboard',
      viewAll: 'View all',
      customize: 'Customize',
      healthy: 'Healthy',
      lowStock: 'Low stock',
      nonPerishable: 'Non-perishable',
      freshPrefix: 'Fresh · {date}',
      expiryShort: 'Best-by D-{days}',
      unitsShort: '{count} u.',
      thresholdPrefix: 'min {threshold}',
      marginLine: 'Margin {pct}% (${amount}/u)',
      avgMargin: 'Avg. margin {pct}%',
      errorGeneric: 'Something went wrong. Please try again.',
      languageLabel: 'Language',
      langFr: 'FR',
      langEn: 'EN',
      currencySymbol: '$',
    },

    landing: {
      pageTitle: 'ShopIQ — The daily copilot for local merchants',
      brandAria: 'ShopIQ Home',
      navAria: 'Main navigation',
      navProduct: 'Product',
      navDay: 'A typical day',
      navPricing: 'Pricing',
      loginBtn: 'Sign in',
      signupBtn: 'Create account',
      mobileMenuAria: 'Open menu',
      exploreDashboard: 'Explore the dashboard',
      heroEyebrow: 'For market stalls, food trucks & independent shops',
      heroTitle: 'Anticipate your day before you even open the shutter.',
      heroLead:
        'ShopIQ combines local weather, neighborhood events, and expiry dates to forecast hourly sales and help you sell fresh stock before closing.',
      heroPrimaryCta: 'Create my free space',
      heroSecondaryCta: 'Explore the dashboard',
      heroMeta: '2-minute setup · No POS hardware required · Full 14-day trial',
      stageAria: 'ShopIQ dashboard preview',
      stageDate: 'Tuesday, November 17',
      stageGreeting: 'Good morning, Camille',
      stageBadge: 'Brief up to date',
      stageKpiRevenueLabel: 'Projected revenue',
      stageKpiRevenueDelta: '+24% vs Saturday',
      stageKpiFootfallLabel: 'Estimated footfall',
      stageKpiFootfallDelta: 'Game at 7:30 PM',
      stageKpiExpiryLabel: 'Critical expiry',
      stageKpiExpiryVal: '2 batches',
      stageKpiExpiryDelta: 'Sell today',
      stageChartTitle: 'Hourly demand forecast',
      stageChartPeak: 'Peak at 6 PM · +42%',
      floatWeatherTitle: 'Boston Common · -2°C',
      floatWeatherSub: 'Celtics game at 7:30 PM',
      floatExpiryTitle: 'Homemade Waffles · D-1',
      floatExpirySub: 'Flash deal & Instagram post ready',
      productKicker: 'Everything a merchant needs every morning',
      productTitle: 'Four clear decisions, zero messy spreadsheets.',
      productDesc:
        'Every morning, your workspace brings together perishable stock, street-level weather, and local events in one crisp interface.',
      bentoForecastTitle: 'Hourly demand & footfall forecast',
      bentoForecastDesc:
        'Spot the hours that will drive your day so you can calibrate prep batches and staffing before opening.',
      bentoForecastHead: 'Hourly curve · 10 AM to 8 PM',
      bentoForecastPeak: 'Peak 5–7 PM (+42%)',
      bentoFreshTitle: 'Freshness & expiry tracking',
      bentoFreshDesc:
        'Catch batches expiring within 48 hours right away and turn them into sales before closing time.',
      bentoFreshRow1Name: 'Homemade Waffles',
      bentoFreshRow1Meta: '14 units left',
      bentoFreshRow1Badge: 'Expiry D-1',
      bentoFreshRow2Name: 'Grand Cru Hot Chocolate',
      bentoFreshRow2Meta: '12 servings · min 15',
      bentoFreshRow2Badge: 'Low stock',
      bentoFreshRow3Name: 'Spiced Hot Cider',
      bentoFreshRow3Meta: '48 units · 5 days',
      bentoFreshRow3Badge: 'Healthy',
      bentoSocialTitle: 'One-click social media posts',
      bentoSocialDesc:
        'An Instagram caption tailored to current weather and the priority product to push, ready to copy.',
      bentoSocialTime: 'Post at 4:15 PM',
      bentoSocialBody:
        '-2°C on Boston Common: warm waffles and hot chocolate are waiting for you by the central path until 8 PM.',
      bentoSocialCopyBtn: 'Copy caption',
      bentoCopilotTitle: 'A copilot that knows your real numbers',
      bentoCopilotDesc:
        'Ask plain-language questions about your margins, inventory, or the impact of tonight’s game.',
      bentoCopilotQ: 'What should I prioritize prepping before 5 PM?',
      bentoCopilotA:
        'With -2°C and the Celtics game at 7:30 PM, prep <strong>+30% hot chocolate</strong> and offer a waffle + drink combo to clear your 14 waffles (expiring tomorrow).',
      bentoCopilotSources: 'Sources: Live stock · Boston weather · TD Garden schedule',
      dayKicker: 'Built around your counter rhythm',
      dayTitle: 'A day with ShopIQ, from morning prep to closing register.',
      dayTabsAria: 'Times of day',
      dayTabMorning: '7:30 AM · Prep',
      dayTabNoon: '2:00 PM · In service',
      dayTabEvening: '8:15 PM · Closing',
      dayMorningTitle: 'Dial in your prep before opening',
      dayMorningDesc:
        'At a glance, see expected revenue, hour-by-hour weather, and perishable items to spotlight right from opening.',
      dayMorningBullet1: 'Alert on 14 waffles reaching their best-by date tomorrow',
      dayMorningBullet2: 'Recommended restock of +18 hot chocolate servings',
      dayMorningBullet3: 'Suggested extended hours until 8:30 PM (game night)',
      dayMorningHeading: 'Morning Brief · 7:30 AM',
      dayMorningBadge: '3 actions ready',
      dayMorningRow1: '<strong>Stock Action</strong> · Spotlight Homemade Waffles',
      dayMorningRow1Tag: 'Priority',
      dayMorningRow2: '<strong>Hours</strong> · Stay open until 8:30 PM',
      dayMorningRow2Tag: '+28% traffic',
      dayMorningRow3: '<strong>Flash Offer</strong> · Waffle + Hot Chocolate combo at $8.50',
      dayMorningRow3Tag: 'Ready',
      dayNoonTitle: 'React during lulls or ahead of the rush',
      dayNoonDesc:
        'Before the late-afternoon wave, trigger a targeted social post to clear fresh surplus without slashing your margins.',
      dayNoonBullet1: 'Recommended post at 4:15 PM before office commuters head out',
      dayNoonBullet2: 'Caption already tuned to -2°C weather and your neighborhood',
      dayNoonBullet3: 'Live tracking of items dropping below alert threshold',
      dayNoonHeading: 'Midday Boost · 2:00 PM',
      dayNoonBadge: 'Best post 4:15 PM',
      dayNoonRow1: '<strong>Social Media</strong> · Instagram draft ready',
      dayNoonRow1Tag: '1 click',
      dayNoonRow2: '<strong>5 PM Weather</strong> · Drop to -4°C with light wind',
      dayNoonRow2Tag: 'Drinks +35%',
      dayNoonRow3: '<strong>Stock</strong> · 12 hot chocolates in reserve',
      dayNoonRow3Tag: 'Prep now',
      dayEveningTitle: 'Close out your day in 30 seconds',
      dayEveningDesc:
        'Log your daily total or upload your CSV export. Every evening automatically sharpens next week’s forecast accuracy.',
      dayEveningBullet1: 'Quick entry: daily revenue, ticket count, and top-selling item',
      dayEveningBullet2: 'Instant comparison against the morning forecast',
      dayEveningBullet3: 'Perishable leftover inventory updated for tomorrow',
      dayEveningHeading: 'Register Close · 8:15 PM',
      dayEveningBadge: '30 seconds',
      dayEveningRow1: '<strong>Actual Revenue</strong> · $1,510 logged (+2% vs forecast)',
      dayEveningRow1Tag: 'Verified',
      dayEveningRow2: '<strong>Star Product</strong> · Grand Cru Hot Chocolate',
      dayEveningRow2Tag: '112 sold',
      dayEveningRow3: '<strong>D-1 Leftover</strong> · Only 2 waffles remaining',
      dayEveningRow3Tag: 'Waste avoided',
      terrainsKicker: 'Built for the field',
      terrainsTitle: 'Designed for businesses where every hour matters.',
      terrain1Title: 'Markets & kiosks',
      terrain1Desc:
        'Anticipate the immediate impact of a sudden cold snap or weekend market on your drinks and pastries.',
      terrain2Title: 'Mobile food trucks',
      terrain2Desc:
        'Tailor prep quantities to each weekday pitch and keep your net margins firmly under control.',
      terrain3Title: 'Neighborhood cafés & shops',
      terrain3Desc:
        'Cut end-of-day waste with expiry alerts and hyperlocal Instagram post triggers.',
      pricingKicker: 'Simple pricing',
      pricingTitle: 'Test the app free for 2 weeks.',
      pricingSubtitle: 'Your first two weeks are free so you can test the app on your business.',
      planMonthlyName: 'Monthly',
      planMonthlyTag: 'No commitment',
      planMonthlyPrice: '$49',
      planMonthlyPeriod: '/ month · no commitment',
      planMonthlyDesc:
        'Full access to ShopIQ, cancel anytime. Your first two weeks are free to test the app.',
      planYearlyName: 'Annual',
      planYearlyTag: 'Save $88',
      planYearlyPrice: '$500',
      planYearlyPeriod: '/ year · one-time payment',
      planYearlyDesc:
        'All of ShopIQ for one full year in a single payment. Your first two weeks are free to test the app.',
      billingAria: 'Billing period',
      billingMonthly: 'Monthly',
      billingYearly: 'Annual (-15%)',
      planProPriceMonthly: '$49',
      planProPeriodMonthly: '/ month · no commitment',
      planProPriceYearly: '$500',
      planProPeriodYearly: '/ year · one-time payment',
      planProFeat1: 'Unlimited catalog, net margins & CSV import',
      planProFeat2: 'Hourly forecast blending weather & local events',
      planProFeat3: 'AI Copilot & tailored Social Media posts',
      planProCta: 'Start free trial (2 weeks free)',
      ctaBannerTitle: 'Open your merchant workspace in two minutes.',
      ctaBannerDesc:
        'Enter your shop details and first products to unlock personalized forecasts today.',
      ctaBannerPrimary: 'Create my account',
      ctaBannerSecondary: 'View interactive demo',
      footerDashboard: 'Dashboard',
      footerTagline: 'ShopIQ · Daily copilot for independent merchants',
      footerMeta: 'Boston · Live local weather, events & inventory',
      toastTitle: 'Copied',
      toastDesc: 'Ready to paste on Instagram.',
    },

    auth: {
      pageTitle: 'ShopIQ — Create your merchant workspace',
      backHome: 'Back to home',
      asideTitleSignup: 'Set up your merchant workspace in two minutes.',
      asideTitleLogin: 'Get back to your dashboard in an instant.',
      asideDescStep1:
        'Enter your shop name, neighborhood, and first fresh items to generate your forecasts today.',
      asideDescStep1Switch:
        'Your perishable stock, street-level weather, and hourly forecasts brought together in one place.',
      asideTitleStep2: 'Let’s tailor ShopIQ to your location.',
      asideDescStep2:
        'Your address automatically links hyperlocal weather forecasts and nearby city events.',
      asideTitleStep3: 'Your first items, ready for tomorrow morning.',
      asideDescStep3:
        'Every expiry date triggers a preventive alert and a targeted Instagram draft.',
      previewEyebrow: 'Preview of your future dashboard',
      previewEmptyShop: 'Your shop',
      previewEmptyMeta: 'Location & business type pending',
      previewProductsLabel: 'Tracked items',
      previewProductsZero: '0 items',
      previewProductsCount: '{count} item',
      previewProductsCountPlural: '{count} items',
      previewWeatherLabel: 'Local weather feed',
      previewWeatherActive: 'Enabled',
      stepperAria: 'Progress',
      step1Label: 'Account',
      step2Label: 'Business',
      step3Label: 'Products & Expiry',
      signupHeading: 'Create an account',
      loginHeading: 'Sign in',
      modeAria: 'Access mode',
      modeSignup: 'Sign up',
      modeLogin: 'Log in',
      ssoApple: 'Continue with Apple',
      ssoGoogle: 'Continue with Google',
      orEmail: 'or with your email address',
      ownerNameLabel: 'Full name',
      ownerNamePlaceholder: 'Full name',
      ownerEmailLabel: 'Work email',
      ownerEmailPlaceholder: 'you@example.com',
      passwordLabel: 'Password',
      passwordPlaceholder: 'At least 8 characters',
      submitSignup: 'Continue to my shop',
      submitLogin: 'Open my dashboard',
      legalNote:
        'Full access with no credit card required. Export or delete your data at any time.',
      errorInvalidCredentials: 'Please enter a valid email address and password.',
      errorEmailExists: 'An account already exists with this email address.',
      errorPasswordMin: 'Password must be at least 8 characters long.',
      errorInvalidLogin: 'Invalid email address or password.',
      errorNameRequired: 'Please enter your full name.',
      step2Heading: 'Your business',
      step2Badge: 'Step 1 of 2',
      shopNameLabel: 'Shop name *',
      shopNamePlaceholder: 'Your shop name',
      instagramLabel: 'Instagram handle',
      instagramPlaceholder: '@yourshop',
      locationLabel: 'City or neighborhood *',
      locationPlaceholder: 'e.g. Boston Common, Faneuil Hall, SoHo...',
      locationChipsAria: 'Location suggestions',
      activityLabel: 'Business type *',
      activityMarketTitle: 'Market & Kiosk',
      activityMarketDesc: 'Crepes, waffles, hot drinks',
      activityTruckTitle: 'Food Truck',
      activityTruckDesc: 'Street food & live events',
      activityCafeTitle: 'Café & Bakery',
      activityCafeDesc: 'Neighborhood counter & pastries',
      activityShopTitle: 'Local Boutique',
      activityShopDesc: 'Specialty foods, gifts, crafts',
      errorShopRequired: 'Please provide both your shop name and location.',
      continueProducts: 'Continue to products',
      step3Heading: 'First products',
      step3Badge: 'Step 2 of 2',
      step3Lead:
        'Add your flagship items to initialize freshness alerts and margin tracking. You can add more inside the app anytime.',
      step3OptionalHint:
        'Optional — you can add your products later from the dashboard.',
      productNamePlaceholder: 'Product name',
      productPricePlaceholder: 'Price ($)',
      productCostPlaceholder: 'Purchase price ($)',
      productStockPlaceholder: 'Stock',
      productThresholdPlaceholder: 'Alert threshold',
      removeProductAria: 'Remove this product',
      perishableLabel: 'Perishable item (expiry tracking)',
      expiryPrefix: 'Best-by:',
      addProductBtn: '+ Add a product',
      finishBtn: 'Launch my dashboard',
      errorSetupRequired:
        'Enter your shop name, location, and at least one product to open your dashboard.',
      errorSetupFailed: 'Setup failed. Please try again.',
    },

    shell: {
      pageTitle: 'ShopIQ — Merchant Dashboard',
      sidebarAria: 'Main navigation',
      closeMenuAria: 'Close menu',
      openNavAria: 'Open navigation',
      navDashboard: 'Dashboard',
      navProducts: 'Catalog & Stock',
      navSales: 'Sales & Import',
      navSocial: 'Social Media',
      navCopilot: 'AI Copilot',
      navSettings: 'My Shop',
      homeLink: 'Landing page',
      appearanceAria: 'Appearance',
      themeLight: 'Light',
      themeDark: 'Dark',
      searchPlaceholder: 'Search for a product...',
      searchAria: 'Global search',
      notificationsAria: 'Notifications',
      accountAria: 'Merchant account',
      defaultOwner: 'Merchant',
      defaultShop: 'My Shop',
      defaultContextEvent: 'Weather & Events',
      contextPopoverTitle: 'Local context · {city}',
      liveBadge: 'Live',
      contextLoading: 'Loading local weather and events...',
      contextWeatherTitle: 'Hourly weather · {location}',
      contextWeatherActive: 'Live local weather active',
      contextNoEvents: 'No major events reported today.',
      notifPopoverTitle: 'Today’s alerts',
      notifCountZero: '0 alerts',
      notifCount: '{count} alert',
      notifCountPlural: '{count} alerts',
      notifEmpty: 'No expiry or low-stock alerts today.',
      notifRemaining: '{reason} · {stock} left',
      notifLowStockReason: 'Low stock ({stock}/{threshold})',
      accountCreateOther: 'Create another stand',
      accountBackHome: 'Back to home',
      logout: 'Log out',
      toastDefaultTitle: 'Action completed',
      aiQuotaReachedTitle: 'AI limit reached',
      aiQuotaReachedDesc: 'Daily cap of {limit} requests reached.',
    },

    dashboard: {
      greeting: 'Good morning, {name},',
      heading: 'Your day · {shop}',
      dateBadge: 'Date · {date}',
      refreshBriefBtn: 'Refresh AI Brief',
      briefTitle: 'Morning AI Brief',
      briefTimestamp: 'Daily summary · Updated at {time}',
      openCopilotLink: 'Open AI Copilot',
      briefEmptyHeadline: 'Your catalog is still empty.',
      briefReadyHeadline: 'Summary ready for {shop} — refresh to recalculate today’s forecast.',
      briefEmptyText:
        'Add at least one product in Catalog & Stock to activate the Morning AI Brief and demand forecast.',
      briefReadyText: 'Review your expiry priorities and hourly demand curve below.',
      briefActionStockLabel: 'Stock:',
      briefActionHoursLabel: 'Hours:',
      briefActionPromoLabel: 'Offer:',
      briefFallbackStock: 'Monitor {name} ({stock} u.).',
      briefEmptyStock: 'Add a product to start tracking inventory.',
      briefFallbackHours: 'Keep continuous service during peak hours.',
      briefFallbackPromo: 'Spotlight today’s signature warm item.',
      kpiRevenueLabel: 'Projected revenue',
      kpiRevenueDelta: '+{pct}% vs baseline',
      kpiRevenueWaiting: 'Waiting for products',
      kpiFootfallLabel: 'Estimated footfall',
      kpiFootfallFallback: 'Estimated pedestrian flow',
      kpiAlertsLabel: 'Expiry & Stock alerts',
      kpiAlertsAction: 'Action needed',
      kpiAlertsOk: 'All clear',
      kpiWeatherLabel: 'Weather index',
      forecastTitle: 'Demand forecast',
      forecastSubtitle: 'Blending historical sales, hourly weather & local events',
      chartPeriodAria: 'Chart timeframe',
      chartModeHourly: 'Hour by hour',
      chartModeWeekly: 'Weekly',
      chartAria: 'Forecast chart',
      chartEmptyText: 'Add a product to generate the 10 AM–8 PM hourly curve',
      weeklyEmptyText: 'Add a product to generate the weekly forecast.',
      chartWaitingTitle: 'Waiting for data',
      chartWaitingMeta: 'Empty catalog',
      chartTooltipDefault: 'Forecast',
      chartLegendForecast: 'ShopIQ Forecast',
      chartLegendPeak: 'Demand peak',
      chartLegendBaseline: 'Standard baseline',
      chartHourNotePeak: 'Demand peak',
      chartHourNoteNormal: 'Hourly forecast',
      chartHourMeta: '${revenue} projected · {traffic} pedestrians',
      chartWeekMeta: '${revenue} projected ({delta}% vs baseline)',
      stockHealthTitle: 'Stock health',
      stockHealthSub: '{shown} of {total} product(s) · {units} units on shelf',
      stockHealthEmpty: 'No products configured in your catalog yet.',
      stockHealthSeeAll: 'View full catalog and inventory',
      prioritiesTitle: 'Today’s priorities',
      prioritiesSub: 'Items to watch or restock',
      prioritiesEmpty: 'No urgent priorities while the catalog is empty.',
      priorityExpire: 'Expires D-{days} · {stock} u.',
      priorityUnderThreshold: 'Below min ({stock}/{threshold})',
      priorityHealthy: '{stock} units · Healthy',
      priorityPromote: 'Promote',
      prioritySeeStock: 'View stock',
      socialCardTitle: 'Social Media',
      socialCardSub: 'Post ready · Optimal time: {time}',
      socialFallbackWithProducts:
        'Stop by {shop} ({location}) to grab {product}!',
      socialFallbackEmpty:
        'Add your first products to automatically generate tailored Instagram posts.',
      socialCopyBtn: 'Copy Instagram post',
      toastPostCopiedTitle: 'Post copied',
      toastPostCopiedDesc: 'Ready to paste on Instagram.',
      toastEmptyCatalogTitle: 'Empty catalog',
      toastEmptyCatalogDesc: 'Add at least one product to generate the AI brief.',
      toastBriefUpdatedTitle: 'Morning brief updated',
      toastBriefUpdatedDesc: 'Summary recalculated across {count} product(s).',
      toastAiErrorTitle: 'AI error',
      toastAiErrorDesc: 'Unable to recalculate the morning brief.',
    },

    catalog: {
      kicker: 'Live inventory management',
      title: 'Catalog & Stock',
      addBtn: 'Add product',
      kpiTotalLabel: 'Active SKUs',
      kpiExpiringLabel: 'Best-by ≤ 3 days',
      kpiLowLabel: 'Below threshold',
      kpiValueLabel: 'Stock value',
      filterAria: 'Filter products',
      filterAll: 'All',
      filterExpiring: 'Expiring soon',
      filterLow: 'Low stock',
      searchPlaceholder: 'Filter by name or category...',
      colProduct: 'Product',
      colFreshness: 'Freshness / Best-by',
      colStock: 'Available stock',
      colPriceMargin: 'Price & Margin',
      colActions: 'Actions',
      emptyFilter: 'No products match this filter.',
      modalTitle: 'Add a product',
      modalEditTitle: 'Edit product',
      modalNameLabel: 'Product name *',
      modalNamePlaceholder: 'e.g. Spiced Hot Cider',
      modalCategoryLabel: 'Category',
      modalSensitivityLabel: 'Weather sensitivity',
      modalStockLabel: 'Initial stock *',
      modalThresholdLabel: 'Alert threshold',
      modalPriceLabel: 'Selling price ($) *',
      modalCostLabel: 'Purchase price ($)',
      suggestedCostHint: 'Auto-estimated at ~50% of selling price',
      modalPerishableLabel: 'Perishable item (expiry tracking)',
      modalSubmitBtn: 'Add to catalog',
      modalEditSubmitBtn: 'Save changes',
      editBtn: 'Edit',
      costLine: 'Cost ${cost}/u',
      catHotDrinks: 'Hot Drinks',
      catPastry: 'Pastry',
      catSweetSnacks: 'Sweet Snacks',
      catSavory: 'Savory',
      catGroceryGifts: 'Grocery & Gifts',
      catMerch: 'Merchandise',
      sensNeutral: 'Neutral',
      sensCold: 'Cold',
      sensHot: 'Hot',
      sensRain: 'Rain',
      toastLoadError: 'Unable to load products.',
      toastRequiredError: 'Product name and price are required.',
      toastAdded: '{name} added to catalog.',
      toastAddError: 'Error while adding product.',
      toastUpdated: '{name} updated.',
      toastUpdateError: 'Error while updating product.',
      toastRestocked: '+10 units on {name} (local preview).',
      toastDeleted: '{name} removed from catalog.',
      toastDeletedFallback: 'Product deleted.',
      toastDeleteError: 'Error while deleting product.',
    },

    sales: {
      kicker: 'Daily revenue tracking',
      title: 'Sales & CSV Import',
      dailyTitle: 'Log today’s sales',
      dailySub: 'Record your evening register in 30 seconds',
      dateLabel: 'Date *',
      revenueLabel: 'Total revenue ($) *',
      revenuePlaceholder: '850.00',
      txLabel: 'Transaction count',
      txPlaceholder: '64',
      starLabel: 'Star product',
      starPlaceholder: 'Select a product...',
      noteLabel: 'Field note (optional)',
      notePlaceholder: 'e.g. Heavy rush between 5 PM and 7 PM before the game...',
      saveDailyBtn: 'Save daily close',
      csvTitle: 'Import CSV history',
      csvSub: 'Expected columns: date, product, quantity, total',
      csvDropzoneAria: 'Drop or select a CSV file',
      csvDropzoneTitle: 'Click or drag a .CSV file',
      csvDropzoneSub: 'Past sales automatically calibrate your hourly demand curve',
      csvPasteLabel: 'Or paste a CSV snippet',
      csvPastePlaceholder: 'date,product,quantity,total',
      csvSimulateBtn: 'Simulate CSV import (3 days)',
      csvDownloadTemplateBtn: 'Download CSV template',
      csvImportBtn: 'Import CSV',
      historyTitle: 'Recorded history',
      historyEmpty: 'No sales recorded yet.',
      countZero: '0 entries',
      countOne: '{count} entry',
      countMany: '{count} entries',
      sourceDeclared: 'Logged',
      sourceCsv: 'CSV',
      globalSalesLabel: 'Overall sales',
      csvItemFallback: 'CSV item',
      ticketsCount: '{count} tickets',
      toastLoadError: 'Unable to load sales.',
      toastTemplateDownloaded: 'CSV template downloaded ({count} product(s)).',
      toastTemplateError: 'Unable to download CSV template.',
      toastImported: '{count} row(s) imported ({source}).',
      toastImportedWithStock: '{count} row(s) imported · {applied} stock(s) updated.',
      toastImportedWithIgnored:
        '{count} row(s) imported · {applied} stock(s) updated ({ignored} unrecognized product(s) ignored).',
      toastDailyRequired: 'Date and total revenue are required.',
      toastDailySaved: 'Sales for {date} saved (${amount}).',
      toastDailyError: 'Error saving daily sales.',
      toastFileError: 'Error importing CSV file.',
      toastCsvError: 'Error importing CSV.',
      toastSampleError: 'Error importing sample data.',
      errCsvEmpty: 'CSV content is empty.',
      errCsvMinRows: 'CSV must include a header row and at least one data row.',
      errCsvHeaders: 'Invalid CSV columns. Expected headers: date, product, quantity, total.',
    },

    social: {
      kicker: 'Hyperlocal post ready in 1 click',
      title: 'Social Media',
      panelTitle: 'Visual & post settings',
      panelSub: 'Upload a photo or generate a caption directly from today’s store data',
      visualLabel: 'Post visual (optional)',
      dropzoneAria: 'Upload a photo of your stand or product',
      dropzoneTitle: 'Upload a photo of your stand or product',
      dropzoneSub: 'PNG, JPG or WEBP · AI writes the caption from your photo and live data',
      samplePhotoBtn: 'Try with a sample photo',
      uploadAlt: 'Uploaded visual preview',
      statusAnalyzed: 'Visual analyzed',
      statusAnalyzing: 'AI analyzing...',
      metaWeatherLabel: 'Injected weather',
      metaWeatherFallback: '-2°C · Crisp cold',
      metaEventLabel: 'Local event',
      metaEventFallback: 'Celtics at TD Garden (7:30 PM)',
      metaProductLabel: 'Featured product',
      metaProductFallback: 'Today’s special',
      toneLabel: 'Post tone',
      toneAria: 'Instagram tone',
      toneWarm: 'Warm & Artisanal',
      toneCeltics: 'Game & Celtics',
      optimalBox: 'Optimal slot: {time}',
      optimalBoxDesc: 'Publish 45 minutes before the late-afternoon pedestrian peak.',
      regenerateBtn: 'Generate another variation',
      defaultVisualBadge: 'Winter Edition',
      defaultVisualSub: 'Fresh offer until 8:30 PM',
      loadingDefault: 'Analyzing your photo...',
      loadingStep1: 'Analyzing your photo ({name})...',
      loadingStep2: 'Blending weather, local event & expiry stock...',
      loadingStep3: 'Drafting caption and hashtags...',
      copyCaptionBtn: 'Copy caption',
      sourceAnalyzed: 'Photo analyzed',
      sourceToneCeltics: 'Celtics TD Garden',
      sourceToneWarm: 'Winter Vibe',
      fallbackCeltics:
        'Celtics game tonight! Stop by {shop} ({location}) before tip-off.',
      fallbackWarm:
        'Winter warmth at {shop} on {location} — come warm up at the counter!',
      toastGeneratedTitle: 'Caption generated',
      toastGeneratedDesc: 'Post copy ready with your visual and store data.',
      toastRemovedTitle: 'Photo removed',
      toastRemovedDesc: 'Restored default visual.',
      toastUnsupportedTitle: 'Unsupported format',
      toastUnsupportedDesc: 'Please choose an image file (PNG, JPG or WEBP).',
      toastCopiedTitle: 'Post copied',
      toastCopiedDesc: 'Ready to paste on Instagram.',
      emptyCatalogMessage:
        'Add at least one product to your catalog to generate tailored posts.',
      errorGenerate: 'Unable to generate the post right now.',
    },

    copilot: {
      kicker: 'Assistant grounded in your live data',
      title: 'AI Copilot',
      headerTitle: 'ShopIQ Copilot',
      checkingStatus: '{count} MCP tools · Checking AI status...',
      badgeTools: '{count} MCP tools',
      badgeReady: '{count} MCP tools · Ready',
      badgeKeyRequired: '{count} MCP tools · API key required',
      statusConnected: 'Provider {provider} · {count} MCP tools connected',
      statusNeedsKey: 'API key required · {count} MCP tools available',
      configBtn: 'Configure API key',
      clearBtn: 'Reset',
      configTitle: 'AI API Key Setup (Gemini / OpenAI / Groq)',
      configHintDefault: 'Connected to your local 7 MCP tools',
      configHintServer: 'Server key detected (.env). You can override it below.',
      configHintActive: 'Active key ({provider}).',
      configHintMissing: 'No API key configured. Enter a Gemini, OpenAI or Groq key.',
      providerAria: 'AI provider',
      apiKeyAria: 'AI API key',
      apiKeyPlaceholder: 'API Key (AIza..., sk-... or gsk_...)',
      quickLabel: 'Quick suggestions',
      quickExpiryLabel: 'Urgent expiry',
      quickExpiryPrompt: 'Which products are at risk of expiring soon?',
      quickWeatherLabel: 'Weather & game impact',
      quickWeatherPrompt: 'What is the impact of tonight’s weather and game?',
      quickMarginLabel: 'Margin analysis',
      quickMarginPrompt: 'What is my average margin across the catalog?',
      quickFlashLabel: 'Flash deal idea',
      quickFlashPrompt: 'Write a flash offer for 5 PM.',
      inputPlaceholder: 'Ask about your inventory, sales, margins, or today’s schedule...',
      welcomeMessage:
        'Hello. I am the AI Copilot for <strong>{shop}</strong> ({location}), connected to <strong>{count} MCP tools</strong> (stock, expiry dates, Boston weather, events, margins, and sales). What would you like to check?',
      thinkingMessage: 'Analyzing with your MCP tools...',
      replyFallback: 'Response received.',
      localMcpSource: 'Local MCP',
      keyRequiredTag: 'API key required',
      errorKeyMissing: 'No AI API key configured. Please enter your API key above.',
      errorRequest: 'Error querying the AI Copilot.',
      errorInvalidKeyInput: 'Please enter a valid API key.',
      configSavedFeedback: 'API key saved successfully.',
      configSaveError: 'Unable to save API key.',
      toastConfigSavedTitle: 'API key configured',
      toastConfigSavedDesc: 'Provider {provider} ready.',
      toastInventoryUpdated: 'Inventory updated by AI Copilot.',
    },

    settings: {
      kicker: 'Account, identity & interface preferences',
      title: 'My Shop',
      identityTitle: 'Business identity',
      identitySub: 'These details personalize your daily briefs and marketing posts',
      firstNameLabel: 'Your first name',
      firstNamePlaceholder: 'Your first name',
      shopNameLabel: 'Shop name',
      shopNamePlaceholder: 'Business name',
      locationLabel: 'Location / Neighborhood',
      locationPlaceholder: 'Neighborhood or street address',
      activityLabel: 'Business category',
      activityPlaceholder: 'Activity type',
      instagramLabel: 'Instagram',
      instagramPlaceholder: '@yourhandle',
      saveMerchantBtn: 'Save changes',
      merchantSavedFeedback: 'Changes saved.',
      merchantSaveError: 'Unable to save changes.',
      toastMerchantSavedTitle: 'Profile saved',
      toastMerchantSavedDesc: 'Settings for {name} are up to date.',
      quotaTitle: 'AI Quota & Usage',
      quotaSub: 'Daily AI request tracking · Resets at midnight',
      quotaAvailable: 'Available',
      quotaNearLimit: 'Near limit',
      quotaReached: 'Limit reached',
      quotaMaxLabel: '/ {limit} requests today',
      quotaRemainingOne: '{count} remaining',
      quotaRemainingMany: '{count} remaining',
      quotaRemainingZero: 'Quota reached',
      quotaChatLabel: 'AI Copilot',
      quotaSosLabel: 'Social Media',
      quotaBriefLabel: 'Morning Brief',
      quotaDailyLimitTitle: 'Daily cap',
      quotaDailyLimitSub: 'Maximum AI calls per day',
      quotaDailyLimitAria: 'Daily AI cap',
      quotaPreset20: '20 / day',
      quotaPreset50: '50 / day',
      quotaPreset100: '100 / day',
      quotaHardLimitTitle: 'Hard stop at 100% quota',
      quotaHardLimitSub: 'Blocks AI requests once the daily limit is reached',
      quotaNextReset: 'Next reset at 00:00',
      toastQuotaResetTitle: 'Counter reset',
      toastQuotaResetDesc: 'AI usage cleared for today.',
      displayTitle: 'Display preferences',
      displaySub: 'Application theme and sidebar behavior',
      themeTitle: 'Application theme',
      themeSub: 'Light (Stone) or Dark (Navy)',
      themeAria: 'Application theme',
      themeLight: 'Light',
      themeDark: 'Dark',
      sidebarModeTitle: 'Sidebar layout',
      sidebarModeSub: 'Expanded or compact (collapsed)',
      sidebarModeAria: 'Sidebar layout mode',
      sidebarExpanded: 'Expanded',
      sidebarCollapsed: 'Compact',
      sidebarStyleTitle: 'Sidebar accent',
      sidebarStyleSub: 'Deep Patina or Classic Navy',
      sidebarStyleAria: 'Sidebar color',
      sidebarPatine: 'Patina',
      sidebarMarine: 'Navy',
      languageTitle: 'Interface language',
      languageSub: 'Français or English',
      alertsTitle: 'Automated alerts',
      alertsSub: 'Field notifications and critical thresholds',
      alertBriefTitle: 'Morning brief at 8:00 AM',
      alertBriefSub: 'Weather summary and critical stock',
      alertLowStockTitle: 'Low-stock threshold alert',
      alertLowStockSub: 'Warn before running out',
      alertWeatherTitle: 'Sudden weather shift',
      alertWeatherSub: 'Rain or sudden temperature drop',
    },
  },
};

const listeners = new Set();

function normalizeLocale(locale) {
  if (typeof locale === 'string') {
    const clean = locale.trim().toLowerCase();
    if (SUPPORTED_LOCALES.includes(clean)) {
      return clean;
    }
  }
  return DEFAULT_LOCALE;
}

function normalizeOptionalLocale(locale) {
  if (typeof locale !== 'string') return null;
  const clean = locale.trim().toLowerCase();
  return SUPPORTED_LOCALES.includes(clean) ? clean : null;
}

function getSafeGlobalStorage() {
  try {
    return typeof globalThis !== 'undefined' ? globalThis.localStorage ?? null : null;
  } catch {
    return null;
  }
}

function getSafeGlobalDocument() {
  try {
    return typeof globalThis !== 'undefined' ? globalThis.document ?? null : null;
  } catch {
    return null;
  }
}

function lookupTranslation(dict, key) {
  if (!dict || typeof dict !== 'object' || typeof key !== 'string' || !key) {
    return undefined;
  }
  if (
    Object.prototype.hasOwnProperty.call(dict, key) &&
    typeof dict[key] === 'string'
  ) {
    return dict[key];
  }
  const parts = key.split('.');
  let current = dict;
  for (const part of parts) {
    if (
      current === null ||
      typeof current !== 'object' ||
      !Object.prototype.hasOwnProperty.call(current, part)
    ) {
      return undefined;
    }
    current = current[part];
  }
  return typeof current === 'string' ? current : undefined;
}

function interpolate(template, params) {
  if (!params || typeof params !== 'object') {
    return template;
  }
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) => {
    if (!Object.prototype.hasOwnProperty.call(params, name)) {
      return match;
    }
    const val = params[name];
    return val === undefined || val === null ? match : String(val);
  });
}

function parseParamsAttribute(el) {
  const raw = el?.getAttribute?.('data-i18n-params');
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Read the active ShopIQ locale ('fr' | 'en') from storage, defaulting safely to 'fr'.
 * @param {Storage | { getItem?: (key: string) => string | null } | null} [storage]
 * @returns {'fr' | 'en'}
 */
export function getLocale(storage) {
  const targetStorage = storage !== undefined ? storage : getSafeGlobalStorage();
  if (!targetStorage || typeof targetStorage.getItem !== 'function') {
    return DEFAULT_LOCALE;
  }
  try {
    const saved = targetStorage.getItem(STORAGE_KEY);
    return normalizeLocale(saved);
  } catch {
    return DEFAULT_LOCALE;
  }
}

/**
 * Persist a locale ('fr' | 'en'), sync document lang & DOM translations, and notify subscribers.
 * @param {string} locale
 * @param {{ storage?: Storage | null, document?: Document | null, root?: Element | Document | null }} [opts]
 * @returns {'fr' | 'en'}
 */
export function setLocale(locale, opts = {}) {
  const normalized = normalizeLocale(locale);
  const options = opts && typeof opts === 'object' ? opts : {};
  const targetStorage =
    options.storage !== undefined ? options.storage : getSafeGlobalStorage();

  if (targetStorage && typeof targetStorage.setItem === 'function') {
    try {
      targetStorage.setItem(STORAGE_KEY, normalized);
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }

  const targetDoc =
    options.document !== undefined ? options.document : getSafeGlobalDocument();
  if (targetDoc && targetDoc.documentElement) {
    try {
      targetDoc.documentElement.lang = normalized;
    } catch {
      // Ignore read-only documentElement edge cases
    }
  }

  if (options.root) {
    applyTranslations(options.root, normalized);
  } else if (targetDoc) {
    applyTranslations(targetDoc, normalized);
  }

  for (const entry of [...listeners]) {
    entry.callback(normalized);
  }

  return normalized;
}

/**
 * Translate a dot-notation key with optional {param} interpolation and locale override.
 * @param {string} key
 * @param {Record<string, unknown>} [params]
 * @param {string} [locale]
 * @returns {string}
 */
export function t(key, params, locale) {
  const activeLocale =
    locale !== undefined && locale !== null
      ? normalizeLocale(locale)
      : getLocale();

  const dict = TRANSLATIONS[activeLocale] || TRANSLATIONS[DEFAULT_LOCALE];
  const rawTemplate =
    lookupTranslation(dict, key) ??
    lookupTranslation(TRANSLATIONS[DEFAULT_LOCALE], key) ??
    String(key ?? '');

  return interpolate(rawTemplate, params);
}

/**
 * Apply translations to all [data-i18n*] elements and .lang-switch-btn[data-lang] controls inside root.
 * @param {Element | Document | null} [root]
 * @param {string} [locale]
 */
export function applyTranslations(root, locale) {
  const activeLocale =
    locale !== undefined && locale !== null
      ? normalizeLocale(locale)
      : getLocale();
  const targetRoot = root || getSafeGlobalDocument();

  if (!targetRoot) return;

  if (targetRoot.documentElement) {
    try {
      targetRoot.documentElement.lang = activeLocale;
    } catch {
      // Ignore read-only documentElement edge cases
    }
  }

  if (typeof targetRoot.querySelectorAll !== 'function') return;

  for (const el of targetRoot.querySelectorAll('[data-i18n]')) {
    const key = el.getAttribute('data-i18n');
    if (key) {
      el.textContent = t(key, parseParamsAttribute(el), activeLocale);
    }
  }

  for (const el of targetRoot.querySelectorAll('[data-i18n-html]')) {
    const key = el.getAttribute('data-i18n-html');
    if (key) {
      el.innerHTML = t(key, parseParamsAttribute(el), activeLocale);
    }
  }

  for (const el of targetRoot.querySelectorAll('[data-i18n-placeholder]')) {
    const key = el.getAttribute('data-i18n-placeholder');
    if (key) {
      const value = t(key, parseParamsAttribute(el), activeLocale);
      el.setAttribute('placeholder', value);
      if ('placeholder' in el) {
        el.placeholder = value;
      }
    }
  }

  for (const el of targetRoot.querySelectorAll('[data-i18n-aria]')) {
    const key = el.getAttribute('data-i18n-aria');
    if (key) {
      el.setAttribute('aria-label', t(key, parseParamsAttribute(el), activeLocale));
    }
  }

  for (const el of targetRoot.querySelectorAll('[data-i18n-title]')) {
    const key = el.getAttribute('data-i18n-title');
    if (key) {
      const value = t(key, parseParamsAttribute(el), activeLocale);
      el.setAttribute('title', value);
      if ('title' in el) {
        el.title = value;
      }
    }
  }

  for (const btn of targetRoot.querySelectorAll('.lang-switch-btn[data-lang]')) {
    const btnLocale = normalizeOptionalLocale(btn.getAttribute('data-lang'));
    const isActive = btnLocale === activeLocale;
    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  }
}

/**
 * Register a listener invoked whenever setLocale() updates the locale.
 * @param {(locale: 'fr' | 'en') => void} callback
 * @returns {() => void} Unsubscribe function
 */
export function onLocaleChange(callback) {
  if (typeof callback !== 'function') {
    return () => {};
  }
  const entry = { callback };
  listeners.add(entry);
  return () => {
    listeners.delete(entry);
  };
}

const CATEGORY_TRANSLATIONS = {
  'Boissons Chaudes': { fr: 'Boissons Chaudes', en: 'Hot Drinks' },
  'Hot Drinks': { fr: 'Boissons Chaudes', en: 'Hot Drinks' },
  'Pâtisserie': { fr: 'Pâtisserie', en: 'Pastry' },
  'Pastry': { fr: 'Pâtisserie', en: 'Pastry' },
  'Snacks Sucrés': { fr: 'Snacks Sucrés', en: 'Sweet Snacks' },
  'Sweet Snacks': { fr: 'Snacks Sucrés', en: 'Sweet Snacks' },
  'Salé': { fr: 'Salé', en: 'Savory' },
  'Savory': { fr: 'Salé', en: 'Savory' },
  'Épicerie & Cadeaux': { fr: 'Épicerie & Cadeaux', en: 'Grocery & Gifts' },
  'Grocery & Gifts': { fr: 'Épicerie & Cadeaux', en: 'Grocery & Gifts' },
  'Merchandise': { fr: 'Merchandise', en: 'Merchandise' },
};

const SENSITIVITY_TRANSLATIONS = {
  'Neutre': { fr: 'Neutre', en: 'Neutral' },
  'Neutral': { fr: 'Neutre', en: 'Neutral' },
  'Froid': { fr: 'Froid', en: 'Cold' },
  'Cold': { fr: 'Froid', en: 'Cold' },
  'Chaud': { fr: 'Chaud', en: 'Hot' },
  'Hot': { fr: 'Chaud', en: 'Hot' },
  'Pluie': { fr: 'Pluie', en: 'Rain' },
  'Rain': { fr: 'Pluie', en: 'Rain' },
};

const ACTIVITY_TRANSLATIONS = {
  'Crêpes, Gaufres & Boissons Chaudes': {
    fr: 'Crêpes, Gaufres & Boissons Chaudes',
    en: 'Crepes, Waffles & Hot Drinks',
  },
  'Crepes, Waffles & Hot Drinks': {
    fr: 'Crêpes, Gaufres & Boissons Chaudes',
    en: 'Crepes, Waffles & Hot Drinks',
  },
  'Café Artisanal & Pâtisseries': {
    fr: 'Café Artisanal & Pâtisseries',
    en: 'Artisan Café & Pastries',
  },
  'Artisan Café & Pastries': {
    fr: 'Café Artisanal & Pâtisseries',
    en: 'Artisan Café & Pastries',
  },
  'Boutique & Cadeaux locaux': {
    fr: 'Boutique & Cadeaux locaux',
    en: 'Local Boutique & Gifts',
  },
  'Local Boutique & Gifts': {
    fr: 'Boutique & Cadeaux locaux',
    en: 'Local Boutique & Gifts',
  },
  "Boutique & Cadeaux d'Hiver": {
    fr: "Boutique & Cadeaux d'Hiver",
    en: 'Winter Boutique & Gifts',
  },
  'Winter Boutique & Gifts': {
    fr: "Boutique & Cadeaux d'Hiver",
    en: 'Winter Boutique & Gifts',
  },
  'Food Truck Street Food': {
    fr: 'Food Truck Street Food',
    en: 'Food Truck & Street Food',
  },
  'Food Truck & Street Food': {
    fr: 'Food Truck Street Food',
    en: 'Food Truck & Street Food',
  },
};

function translateMappedValue(map, val, locale) {
  if (typeof val !== 'string' || !val) {
    return val ?? '';
  }
  const activeLocale =
    locale !== undefined && locale !== null
      ? normalizeLocale(locale)
      : getLocale();
  const entry = map[val] ?? map[val.trim()];
  if (!entry) {
    return val;
  }
  return entry[activeLocale] || val;
}

/**
 * Translate a stored DB product category into the active or requested locale.
 * @param {string} val
 * @param {string} [locale]
 * @returns {string}
 */
export function translateCategory(val, locale) {
  return translateMappedValue(CATEGORY_TRANSLATIONS, val, locale);
}

/**
 * Translate a stored DB weather sensitivity into the active or requested locale.
 * @param {string} val
 * @param {string} [locale]
 * @returns {string}
 */
export function translateSensitivity(val, locale) {
  return translateMappedValue(SENSITIVITY_TRANSLATIONS, val, locale);
}

/**
 * Translate a stored DB merchant activity into the active or requested locale.
 * @param {string} val
 * @param {string} [locale]
 * @returns {string}
 */
export function translateActivity(val, locale) {
  return translateMappedValue(ACTIVITY_TRANSLATIONS, val, locale);
}
