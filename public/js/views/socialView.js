import { generateSocialPost as defaultGenerateSocialPost } from '../api.js';
import { applyTranslations, getLocale, onLocaleChange, t } from '../i18n.js';

function buildSampleSvg(locale = getLocale()) {
  const artworkLabel = locale === 'en' ? 'Waffles &amp; Hot Chocolate' : 'Gaufres &amp; Chocolat Chaud';
  return `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#14213D"/>
        <stop offset="65%" stop-color="#253659"/>
        <stop offset="100%" stop-color="#3E6E5E"/>
      </linearGradient>
    </defs>
    <rect width="640" height="420" fill="url(#bg)"/>
    <circle cx="110" cy="80" r="90" fill="#B5412F" fill-opacity="0.22"/>
    <circle cx="540" cy="340" r="120" fill="#5B8E7D" fill-opacity="0.24"/>
    <rect x="64" y="64" width="512" height="292" rx="28" fill="#F5F2EC" fill-opacity="0.10" stroke="#F5F2EC" stroke-opacity="0.22"/>
    <rect x="132" y="138" width="160" height="144" rx="22" fill="#E6A957"/>
    <path d="M152 168h120M152 204h120M152 240h120M184 152v116M240 152v116" stroke="#B56A24" stroke-width="5" stroke-linecap="round"/>
    <rect x="348" y="156" width="136" height="126" rx="24" fill="#F5F2EC"/>
    <path d="M484 182h20c14 0 24 10 24 24s-10 24-24 24h-20" fill="none" stroke="#F5F2EC" stroke-width="14" stroke-linecap="round"/>
    <ellipse cx="416" cy="166" rx="52" ry="12" fill="#5A2A1A"/>
    <path d="M392 126c-6-16 8-24 2-38M424 126c-6-16 8-24 2-38" stroke="#F5F2EC" stroke-width="5" stroke-linecap="round" opacity="0.7"/>
    <text x="320" y="328" text-anchor="middle" fill="#F5F2EC" font-family="Georgia, serif" font-size="24" font-weight="700">${artworkLabel}</text>
  </svg>
`.trim();
}

/**
 * Escape HTML special characters for safe template interpolation.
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
 * Infer a localized visual cue from an uploaded photo file name.
 * @param {string} name
 * @param {'fr' | 'en'} [locale='fr']
 * @returns {string}
 */
function inferSubjectFromFileName(name, locale = 'fr') {
  const clean = String(name || '').toLowerCase();
  const isEn = locale === 'en';
  if (clean.includes('gaufre') || clean.includes('waffle')) {
    return isEn ? 'golden waffles' : 'nos gaufres dorées';
  }
  if (clean.includes('chocolat') || clean.includes('cocoa')) {
    return isEn ? 'steaming hot chocolate' : 'notre chocolat chaud fumant';
  }
  if (clean.includes('crepe') || clean.includes('crêpe')) {
    return isEn ? 'homemade crepes' : 'nos crêpes maison';
  }
  if (clean.includes('cidre') || clean.includes('cider')) {
    return isEn ? 'spiced hot cider' : 'notre cidre chaud aux épices';
  }
  if (clean.includes('cafe') || clean.includes('café') || clean.includes('coffee')) {
    return isEn ? 'artisan coffee' : 'notre café artisanal';
  }
  if (clean.includes('chalet') || clean.includes('stand')) {
    return isEn ? 'illuminated counter' : 'notre comptoir illuminé';
  }
  return isEn ? 'house specialty' : 'notre spécialité maison';
}

function formatWeatherSummary(rawWeather, locale = getLocale()) {
  if (typeof rawWeather === 'string' && rawWeather.trim()) {
    return rawWeather.trim();
  }

  let entry = null;
  if (Array.isArray(rawWeather)) {
    entry = rawWeather[0] || null;
  } else if (rawWeather && typeof rawWeather === 'object') {
    if (typeof rawWeather.summary === 'string' && rawWeather.summary.trim()) {
      return rawWeather.summary.trim();
    }
    if (rawWeather.summary && typeof rawWeather.summary === 'object') {
      entry = rawWeather.summary;
    } else if (Array.isArray(rawWeather.hourly)) {
      entry = rawWeather.hourly[0] || null;
    } else {
      entry = rawWeather;
    }
  }

  if (entry && typeof entry === 'object') {
    const rawTemp = entry.temperature_c ?? entry.temp_c ?? entry.temp;
    const hasTemp = rawTemp !== undefined && rawTemp !== null && rawTemp !== '' && Number.isFinite(Number(rawTemp));
    const tempPart = hasTemp ? `${Number(rawTemp)}°C` : '';
    const labelPart = [
      entry.description,
      entry.condition_label,
      entry.condition,
      typeof entry.summary === 'string' ? entry.summary : '',
    ]
      .map((val) => (typeof val === 'string' ? val.trim() : ''))
      .find(Boolean) || '';

    if (tempPart && labelPart) return `${tempPart} · ${labelPart}`;
    if (labelPart) return labelPart;
    if (tempPart) return tempPart;
  }

  return t('social.metaWeatherFallback', undefined, locale);
}

/**
 * Resolve merchant display metadata from context and optional API response.
 * @param {Record<string, any>} ctx
 * @param {Record<string, any> | null} responseMerchant
 * @param {'fr' | 'en'} [locale]
 */
function resolveMerchantInfo(ctx, responseMerchant = null, locale = getLocale()) {
  const stateMerchant = typeof ctx?.getState === 'function' ? ctx.getState()?.merchant : null;
  const base = responseMerchant || ctx?.merchant || ctx?.state?.merchant || stateMerchant || {};
  const rawName = typeof base.name === 'string' ? base.name.trim() : '';
  const name = rawName || t('shell.defaultShop', undefined, locale);
  const rawLoc = typeof base.location === 'string' ? base.location.trim() : '';
  const location = rawLoc || 'Boston';
  const shortLoc = String(location).split('-')[0].trim() || location;
  const rawHandle = (typeof base.instagram_handle === 'string' && base.instagram_handle.trim())
    || (typeof base.instagram === 'string' && base.instagram.trim())
    || (rawName ? `@${rawName.toLowerCase().replace(/[^a-z0-9]/g, '')}` : '@shopiq');
  const handle = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
  return { name, location, shortLoc, handle };
}

/**
 * Mount the Réseaux sociaux (SOS Marketing) view into `container`.
 * Connected to POST /api/copilot/sos (`warm` / `celtics` tones) while
 * keeping local photo upload + AI visual analysis mockup client-side and supporting FR/EN i18n.
 *
 * @param {HTMLElement} container
 * @param {Record<string, any>} [ctx]
 * @returns {{ refresh: () => Promise<void>, destroy: () => void }}
 */
export function mountSocialView(container, ctx = {}) {
  const api = {
    generateSocialPost: ctx?.api?.generateSocialPost || defaultGenerateSocialPost,
  };

  let currentTone = 'warm';
  let currentSos = null;
  let uploadedImage = null;
  let isAnalyzingPhoto = false;
  let hasError = false;
  let loadingStepKey = 'social.loadingDefault';
  let timers = [];
  let requestSeq = 0;

  const initialLocale = getLocale();
  const merchantInfo = resolveMerchantInfo(ctx);

  container.innerHTML = `
    <div class="view-header">
      <div>
        <p class="view-kicker" data-i18n="social.kicker">${escapeHtml(t('social.kicker', undefined, initialLocale))}</p>
        <h1 class="view-title" data-i18n="social.title">${escapeHtml(t('social.title', undefined, initialLocale))}</h1>
      </div>
    </div>

    <div class="sos-layout">
      <article class="card panel-card" style="display: flex; flex-direction: column; gap: 18px;">
        <div>
          <h2 style="margin: 0 0 4px; font-size: 17px;" data-i18n="social.panelTitle">${escapeHtml(t('social.panelTitle', undefined, initialLocale))}</h2>
          <p class="panel-sub" data-i18n="social.panelSub">${escapeHtml(t('social.panelSub', undefined, initialLocale))}</p>
        </div>

        <div>
          <span class="field-label" data-i18n="social.visualLabel">${escapeHtml(t('social.visualLabel', undefined, initialLocale))}</span>
          <input type="file" id="sosImageInput" accept="image/*" class="is-hidden">

          <div class="sos-upload-zone" id="sosUploadDropzone" tabindex="0" role="button" data-i18n-aria="social.dropzoneAria" aria-label="${escapeHtml(t('social.dropzoneAria', undefined, initialLocale))}">
            <div class="sos-upload-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="8.5" cy="10.5" r="1.5"/><path d="M21 15l-5-5L5 19"/></svg>
            </div>
            <div class="sos-upload-copy">
              <strong data-i18n="social.dropzoneTitle">${escapeHtml(t('social.dropzoneTitle', undefined, initialLocale))}</strong>
              <span data-i18n="social.dropzoneSub">${escapeHtml(t('social.dropzoneSub', undefined, initialLocale))}</span>
            </div>
            <div class="sos-upload-actions">
              <button type="button" class="btn btn-secondary btn-sm" id="sosSamplePhotoBtn" data-i18n="social.samplePhotoBtn">${escapeHtml(t('social.samplePhotoBtn', undefined, initialLocale))}</button>
            </div>
          </div>

          <div class="sos-upload-preview is-hidden" id="sosUploadPreview" hidden>
            <div class="sos-upload-meta">
              <img id="sosUploadThumb" class="sos-upload-thumb is-hidden" alt="${escapeHtml(t('social.uploadAlt', undefined, initialLocale))}" hidden>
              <div class="sos-upload-text">
                <strong id="sosUploadName">photo.jpg</strong>
                <span class="pill-badge pill-patine" id="sosUploadStatus">${escapeHtml(t('social.statusAnalyzed', undefined, initialLocale))}</span>
              </div>
            </div>
            <div class="row-actions">
              <button type="button" class="mini-action-btn" id="sosChangeImgBtn" data-i18n="common.change">${escapeHtml(t('common.change', undefined, initialLocale))}</button>
              <button type="button" class="mini-action-btn" id="sosRemoveImgBtn" data-action="reset-photo" data-i18n="common.remove" style="color: var(--color-brique);">${escapeHtml(t('common.remove', undefined, initialLocale))}</button>
            </div>
          </div>
        </div>

        <div class="popover-list">
          <div class="popover-item" style="display: flex; justify-content: space-between;">
            <span data-i18n="social.metaWeatherLabel">${escapeHtml(t('social.metaWeatherLabel', undefined, initialLocale))}</span>
            <strong id="sosWeatherMeta">${escapeHtml(t('social.metaWeatherFallback', undefined, initialLocale))}</strong>
          </div>
          <div class="popover-item" style="display: flex; justify-content: space-between;">
            <span data-i18n="social.metaEventLabel">${escapeHtml(t('social.metaEventLabel', undefined, initialLocale))}</span>
            <strong id="sosEventMeta">${escapeHtml(t('social.metaEventFallback', undefined, initialLocale))}</strong>
          </div>
          <div class="popover-item" style="display: flex; justify-content: space-between;">
            <span data-i18n="social.metaProductLabel">${escapeHtml(t('social.metaProductLabel', undefined, initialLocale))}</span>
            <strong id="sosTargetProduct" style="color: var(--color-brique);">${escapeHtml(t('social.metaProductFallback', undefined, initialLocale))}</strong>
          </div>
        </div>

        <div>
          <span class="field-label" data-i18n="social.toneLabel">${escapeHtml(t('social.toneLabel', undefined, initialLocale))}</span>
          <div class="segmented" role="group" data-i18n-aria="social.toneAria" aria-label="${escapeHtml(t('social.toneAria', undefined, initialLocale))}">
            <button type="button" class="segmented-btn is-active" data-tone="warm" data-sos-tone="warm" aria-pressed="true" data-i18n="social.toneWarm">${escapeHtml(t('social.toneWarm', undefined, initialLocale))}</button>
            <button type="button" class="segmented-btn" data-tone="celtics" data-sos-tone="celtics" aria-pressed="false" data-i18n="social.toneCeltics">${escapeHtml(t('social.toneCeltics', undefined, initialLocale))}</button>
          </div>
        </div>

        <div class="popover-item" id="sosOptimalTimeBox" style="background: var(--color-patine-tint); color: var(--color-patine-deep);">
          <strong id="sosOptimalTimeLabel">${escapeHtml(t('social.optimalBox', { time: '14:30' }, initialLocale))}</strong> — <span data-i18n="social.optimalBoxDesc">${escapeHtml(t('social.optimalBoxDesc', undefined, initialLocale))}</span>
        </div>

        <button type="button" class="btn btn-secondary" id="regenerateSosBtn" data-action="regenerate" data-i18n="social.regenerateBtn">${escapeHtml(t('social.regenerateBtn', undefined, initialLocale))}</button>
        <p class="panel-sub is-hidden" id="sosErrorNotice" style="color: var(--color-brique); margin: 0;" hidden></p>
      </article>

      <div>
        <div class="phone-frame">
          <div class="phone-head">
            <div style="display: flex; align-items: center; gap: 9px;">
              <div class="phone-avatar" id="phoneAvatar">${escapeHtml(merchantInfo.name.charAt(0).toUpperCase())}</div>
              <div>
                <strong style="display: block; font-size: 12.5px;" id="phoneHandle">${escapeHtml(merchantInfo.handle)}</strong>
                <span style="font-size: 11px; color: var(--text-muted);" id="phoneLocation">${escapeHtml(merchantInfo.shortLoc)}</span>
              </div>
            </div>
            <span style="font-size: 12px; color: var(--text-muted);">•••</span>
          </div>

          <div class="phone-visual" id="phoneVisualBox">
            <img id="phoneUploadedImg" class="phone-uploaded-img is-hidden" alt="${escapeHtml(t('social.uploadAlt', undefined, initialLocale))}" hidden>
            <div id="phoneDefaultVisual" class="phone-default-visual">
              <span class="pill-badge" style="background: rgba(255,255,255,0.16); color: #FFFFFF; align-self: flex-start;" data-i18n="social.defaultVisualBadge">${escapeHtml(t('social.defaultVisualBadge', undefined, initialLocale))}</span>
              <div>
                <div style="font-family: var(--font-display); font-size: 20px; font-weight: 700; line-height: 1.2;" id="phoneVisualTitle">${escapeHtml(merchantInfo.name)}</div>
                <div style="font-size: 12px; opacity: 0.85; margin-top: 4px;" id="phoneVisualSub" data-i18n="social.defaultVisualSub">${escapeHtml(t('social.defaultVisualSub', undefined, initialLocale))}</div>
              </div>
            </div>
          </div>

          <div class="phone-body">
            <div class="phone-ai-loading is-hidden" id="phoneLoadingState" role="status" aria-live="polite" hidden>
              <div class="phone-ai-loading-head">
                <span class="ai-spinner" aria-hidden="true"></span>
                <span id="phoneLoadingStep">${escapeHtml(t('social.loadingDefault', undefined, initialLocale))}</span>
              </div>
              <div class="skeleton-line" style="width: 96%;"></div>
              <div class="skeleton-line" style="width: 84%;"></div>
              <div class="skeleton-line" style="width: 68%;"></div>
            </div>

            <p class="phone-caption" id="phoneCaptionText"></p>
            <p class="phone-caption is-hidden" id="phoneHashtagsText" style="color: var(--color-patine-deep); font-size: 12.5px; margin-top: -4px;" hidden></p>
            <div class="phone-ai-sources is-hidden" id="phoneCaptionSources" hidden></div>
            <button type="button" class="btn btn-primary" id="phoneCopyBtn" data-i18n="social.copyCaptionBtn" style="width: 100%;">${escapeHtml(t('social.copyCaptionBtn', undefined, initialLocale))}</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const fileInput = container.querySelector('#sosImageInput');
  const dropzone = container.querySelector('#sosUploadDropzone');
  const uploadPreview = container.querySelector('#sosUploadPreview');
  const uploadThumb = container.querySelector('#sosUploadThumb');
  const uploadName = container.querySelector('#sosUploadName');
  const uploadStatus = container.querySelector('#sosUploadStatus');
  const samplePhotoBtn = container.querySelector('#sosSamplePhotoBtn');
  const changeImgBtn = container.querySelector('#sosChangeImgBtn');
  const removeImgBtn = container.querySelector('#sosRemoveImgBtn');
  const regenerateBtn = container.querySelector('#regenerateSosBtn');
  const copyBtn = container.querySelector('#phoneCopyBtn');
  const toneButtons = Array.from(container.querySelectorAll('[data-tone]'));

  const weatherMetaEl = container.querySelector('#sosWeatherMeta');
  const eventMetaEl = container.querySelector('#sosEventMeta');
  const targetProductEl = container.querySelector('#sosTargetProduct');

  const phoneAvatar = container.querySelector('#phoneAvatar');
  const phoneHandle = container.querySelector('#phoneHandle');
  const phoneLocation = container.querySelector('#phoneLocation');
  const phoneVisualTitle = container.querySelector('#phoneVisualTitle');
  const phoneVisualBox = container.querySelector('#phoneVisualBox');
  const phoneUploadedImg = container.querySelector('#phoneUploadedImg');
  const phoneDefaultVisual = container.querySelector('#phoneDefaultVisual');
  const phoneLoadingState = container.querySelector('#phoneLoadingState');
  const phoneLoadingStep = container.querySelector('#phoneLoadingStep');
  const phoneCaptionText = container.querySelector('#phoneCaptionText');
  const phoneHashtagsText = container.querySelector('#phoneHashtagsText');
  const phoneCaptionSources = container.querySelector('#phoneCaptionSources');
  const optimalTimeLabel = container.querySelector('#sosOptimalTimeLabel');
  const errorNotice = container.querySelector('#sosErrorNotice');

  function getSelectedDate() {
    return ctx?.date || ctx?.selectedDate || ctx?.state?.date || '2026-11-17';
  }

  function getProducts() {
    const fromState = typeof ctx?.getState === 'function' ? ctx.getState()?.products : null;
    if (Array.isArray(fromState)) return fromState;
    if (Array.isArray(ctx?.products)) return ctx.products;
    if (Array.isArray(ctx?.state?.products)) return ctx.state.products;
    return [];
  }

  function clearTimers() {
    for (const id of timers) clearTimeout(id);
    timers = [];
  }

  function renderLoadingStep(locale = getLocale()) {
    if (loadingStepKey === 'social.loadingStep1' && uploadedImage) {
      phoneLoadingStep.textContent = t('social.loadingStep1', { name: uploadedImage.name }, locale);
    } else {
      phoneLoadingStep.textContent = t(loadingStepKey, undefined, locale);
    }
  }

  function renderUploadStatus(locale = getLocale()) {
    if (!uploadStatus || !uploadedImage) return;
    uploadStatus.textContent = isAnalyzingPhoto
      ? t('social.statusAnalyzing', undefined, locale)
      : t('social.statusAnalyzed', undefined, locale);
    uploadStatus.className = `pill-badge ${isAnalyzingPhoto ? 'pill-ocre' : 'pill-patine'}`;
  }

  function renderMetaSummary(locale = getLocale()) {
    const rawState = (typeof ctx?.getState === 'function' ? ctx.getState() : null) || {};
    const context = rawState.context || ctx?.context || ctx?.state?.context || {};
    const rawWeather = context?.weather ?? rawState.weather ?? ctx?.weather ?? ctx?.state?.weather;
    const rawEvents = context?.events ?? rawState.events ?? ctx?.events ?? ctx?.state?.events;
    const products = getProducts();
    const weatherText =
      currentSos?.weather_summary ||
      formatWeatherSummary(rawWeather, locale);
    const firstEvent = Array.isArray(rawEvents) ? rawEvents[0] : null;
    const eventTitle = firstEvent?.title || firstEvent?.name || '';
    const eventTime = firstEvent?.time || firstEvent?.start_time || '';
    const eventText =
      currentSos?.event_summary ||
      (eventTitle
        ? (eventTime ? `${eventTitle} (${eventTime})` : eventTitle)
        : t('social.metaEventFallback', undefined, locale));
    const firstProduct = products[0] || null;
    const productText =
      currentSos?.target_product ||
      firstProduct?.name ||
      t('social.metaProductFallback', undefined, locale);

    weatherMetaEl.textContent = weatherText;
    eventMetaEl.textContent = eventText;
    targetProductEl.textContent = productText;
  }

  function setBusyState(busy) {
    isAnalyzingPhoto = busy;
    phoneLoadingState.classList.toggle('is-hidden', !busy);
    phoneLoadingState.hidden = !busy;
    phoneCaptionText.classList.toggle('is-hidden', busy);
    phoneCaptionText.hidden = busy;
    if (busy) {
      phoneCaptionSources.classList.add('is-hidden');
      phoneCaptionSources.hidden = true;
    }
    regenerateBtn.disabled = busy;
    copyBtn.disabled = busy;
    renderUploadStatus();
  }

  function renderMerchantChrome(responseMerchant = null, locale = getLocale()) {
    const info = resolveMerchantInfo(ctx, responseMerchant, locale);
    const account = currentSos?.account || info.handle;
    const loc = currentSos?.location || info.shortLoc;

    phoneAvatar.textContent = info.name.charAt(0).toUpperCase();
    phoneHandle.textContent = account;
    phoneLocation.textContent = String(loc).split('-')[0].trim() || loc;
    phoneVisualTitle.textContent = info.name;
  }

  function renderSosSources(locale = getLocale()) {
    if (!uploadedImage || isAnalyzingPhoto) {
      phoneCaptionSources.classList.add('is-hidden');
      phoneCaptionSources.hidden = true;
      phoneCaptionSources.innerHTML = '';
      return;
    }
    const toneTag = currentTone === 'celtics'
      ? t('social.sourceToneCeltics', undefined, locale)
      : t('social.sourceToneWarm', undefined, locale);
    const subjectHint = inferSubjectFromFileName(uploadedImage.name, locale);
    phoneCaptionSources.innerHTML = `
      <span class="pill-badge pill-patine">${escapeHtml(t('social.sourceAnalyzed', undefined, locale))}</span>
      <span class="pill-badge pill-marine">${escapeHtml(subjectHint)}</span>
      <span class="pill-badge pill-ocre">${escapeHtml(toneTag)}</span>
    `;
    phoneCaptionSources.classList.remove('is-hidden');
    phoneCaptionSources.hidden = false;
  }

  function renderCaptionAndMeta(locale = getLocale()) {
    const products = getProducts();
    if (products.length === 0) {
      if (!isAnalyzingPhoto) {
        phoneCaptionText.textContent = t('social.emptyCatalogMessage', undefined, locale);
        phoneHashtagsText.textContent = '';
        phoneHashtagsText.classList.add('is-hidden');
        phoneHashtagsText.hidden = true;
        phoneCaptionSources.classList.add('is-hidden');
        phoneCaptionSources.hidden = true;
        phoneCaptionSources.innerHTML = '';
      }
      const optTime = currentTone === 'celtics' ? '16:15' : '14:30';
      optimalTimeLabel.textContent = t('social.optimalBox', { time: optTime }, locale);
      return;
    }

    const sos = currentSos || {};
    const info = resolveMerchantInfo(ctx, null, locale);
    const caption = sos.caption
      || (currentTone === 'celtics'
        ? t('social.fallbackCeltics', { shop: info.name, location: info.shortLoc }, locale)
        : t('social.fallbackWarm', { shop: info.name, location: info.shortLoc }, locale));

    if (!isAnalyzingPhoto) {
      phoneCaptionText.textContent = caption;
      const tags = Array.isArray(sos.hashtags) ? sos.hashtags.filter(Boolean) : [];
      const missingTags = tags.filter((tag) => !caption.includes(tag));
      if (missingTags.length > 0) {
        phoneHashtagsText.textContent = missingTags.join(' ');
        phoneHashtagsText.classList.remove('is-hidden');
        phoneHashtagsText.hidden = false;
      } else {
        phoneHashtagsText.textContent = '';
        phoneHashtagsText.classList.add('is-hidden');
        phoneHashtagsText.hidden = true;
      }
      renderSosSources(locale);
    }

    const optTime = sos.optimal_time || (currentTone === 'celtics' ? '16:15' : '14:30');
    optimalTimeLabel.textContent = t('social.optimalBox', { time: optTime }, locale);
  }

  function triggerLocalVisualAnalysis(durationMs = 450) {
    if (!uploadedImage) {
      renderCaptionAndMeta();
      return;
    }
    clearTimers();
    setBusyState(true);
    loadingStepKey = 'social.loadingStep1';
    renderLoadingStep();

    const t1 = setTimeout(() => {
      loadingStepKey = 'social.loadingStep2';
      renderLoadingStep();
    }, Math.round(durationMs * 0.35));

    const t2 = setTimeout(() => {
      loadingStepKey = 'social.loadingStep3';
      renderLoadingStep();
    }, Math.round(durationMs * 0.72));

    const t3 = setTimeout(() => {
      const locale = getLocale();
      setBusyState(false);
      renderCaptionAndMeta(locale);
      ctx?.showToast?.(
        t('social.toastGeneratedTitle', undefined, locale),
        t('social.toastGeneratedDesc', undefined, locale),
      );
    }, durationMs);

    timers.push(t1, t2, t3);
  }

  function applyUploadedPhoto(dataUrl, fileName) {
    uploadedImage = {
      dataUrl,
      name: fileName || 'photo.png',
    };

    dropzone.classList.add('is-hidden');
    dropzone.hidden = true;
    uploadPreview.classList.remove('is-hidden');
    uploadPreview.hidden = false;

    uploadThumb.src = dataUrl;
    uploadThumb.classList.remove('is-hidden');
    uploadThumb.hidden = false;
    uploadName.textContent = uploadedImage.name;

    phoneVisualBox.classList.add('has-photo');
    phoneUploadedImg.src = dataUrl;
    phoneUploadedImg.classList.remove('is-hidden');
    phoneUploadedImg.hidden = false;
    phoneDefaultVisual.classList.add('is-hidden');
    phoneDefaultVisual.hidden = true;

    triggerLocalVisualAnalysis(450);
  }

  function clearUploadedPhoto() {
    const locale = getLocale();
    clearTimers();
    uploadedImage = null;
    setBusyState(false);

    fileInput.value = '';
    dropzone.classList.remove('is-hidden');
    dropzone.hidden = false;
    uploadPreview.classList.add('is-hidden');
    uploadPreview.hidden = true;

    uploadThumb.removeAttribute('src');
    uploadThumb.src = '';
    uploadThumb.classList.add('is-hidden');
    uploadThumb.hidden = true;

    phoneVisualBox.classList.remove('has-photo');
    phoneUploadedImg.removeAttribute('src');
    phoneUploadedImg.src = '';
    phoneUploadedImg.classList.add('is-hidden');
    phoneUploadedImg.hidden = true;

    phoneDefaultVisual.classList.remove('is-hidden');
    phoneDefaultVisual.hidden = false;

    renderCaptionAndMeta(locale);
    ctx?.showToast?.(
      t('social.toastRemovedTitle', undefined, locale),
      t('social.toastRemovedDesc', undefined, locale),
    );
  }

  function handleImageFile(file) {
    const locale = getLocale();
    if (!file || (file.type && !file.type.startsWith('image/'))) {
      ctx?.showToast?.(
        t('social.toastUnsupportedTitle', undefined, locale),
        t('social.toastUnsupportedDesc', undefined, locale),
      );
      return;
    }
    if (typeof FileReader !== 'undefined') {
      const reader = new FileReader();
      reader.onload = (ev) => {
        if (typeof ev?.target?.result === 'string') {
          applyUploadedPhoto(ev.target.result, file.name);
        }
      };
      reader.readAsDataURL(file);
    } else if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      applyUploadedPhoto(URL.createObjectURL(file), file.name);
    }
  }

  async function fetchAndRenderSocialPost(localeOverride) {
    const seq = ++requestSeq;
    const activeLocale = localeOverride || getLocale();
    hasError = false;
    errorNotice.classList.add('is-hidden');
    errorNotice.hidden = true;
    errorNotice.textContent = '';

    if (getProducts().length === 0) {
      currentSos = null;
      renderMerchantChrome(null, activeLocale);
      renderMetaSummary(activeLocale);
      renderCaptionAndMeta(activeLocale);
      return;
    }

    try {
      const res = await api.generateSocialPost(currentTone, getSelectedDate(), activeLocale);
      if (seq !== requestSeq) return;
      currentSos = res?.sos || res || null;
      renderMerchantChrome(res?.merchant || null, activeLocale);
      renderMetaSummary(activeLocale);
      renderCaptionAndMeta(activeLocale);
    } catch {
      if (seq !== requestSeq) return;
      hasError = true;
      errorNotice.textContent = t('social.errorGenerate', undefined, getLocale());
      errorNotice.classList.remove('is-hidden');
      errorNotice.hidden = false;
    }
  }

  function syncToneButtons() {
    for (const btn of toneButtons) {
      const active = btn.getAttribute('data-tone') === currentTone;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  for (const btn of toneButtons) {
    btn.addEventListener('click', () => {
      const nextTone = btn.getAttribute('data-tone') || 'warm';
      currentTone = nextTone;
      syncToneButtons();
      fetchAndRenderSocialPost();
    });
  }

  regenerateBtn.addEventListener('click', () => {
    if (typeof ctx?.consumeAiQuota === 'function' && !ctx.consumeAiQuota('sos')) {
      return;
    }
    fetchAndRenderSocialPost();
  });

  dropzone.addEventListener('click', (e) => {
    if (e.target?.closest?.('#sosSamplePhotoBtn')) return;
    fileInput.click();
  });

  dropzone.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !e.target?.closest?.('#sosSamplePhotoBtn')) {
      e.preventDefault();
      fileInput.click();
    }
  });

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('is-dragover');
  });

  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('is-dragover');
  });

  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) handleImageFile(file);
  });

  fileInput.addEventListener('change', (e) => {
    const file = e.target?.files?.[0] || fileInput.files?.[0];
    if (file) handleImageFile(file);
  });

  changeImgBtn.addEventListener('click', () => fileInput.click());
  removeImgBtn.addEventListener('click', clearUploadedPhoto);

  samplePhotoBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const locale = getLocale();
    const svg = buildSampleSvg(locale);
    const fileName = locale === 'en' ? 'stand-waffles-chocolate.svg' : 'chalet-gaufres-chocolat.svg';
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    applyUploadedPhoto(dataUrl, fileName);
  });

  copyBtn.addEventListener('click', () => {
    const locale = getLocale();
    const fullText = [phoneCaptionText.textContent, phoneHashtagsText.textContent]
      .filter(Boolean)
      .join('\n');
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(fullText).catch(() => {});
    }
    copyBtn.textContent = t('common.copiedToClipboard', undefined, locale);
    ctx?.showToast?.(
      t('social.toastCopiedTitle', undefined, locale),
      t('social.toastCopiedDesc', undefined, locale),
    );
    const tId = setTimeout(() => {
      copyBtn.textContent = t('social.copyCaptionBtn', undefined, getLocale());
    }, 1800);
    timers.push(tId);
  });

  const unsubLocale = onLocaleChange((locale) => {
    applyTranslations(container, locale);
    const altText = t('social.uploadAlt', undefined, locale);
    uploadThumb.setAttribute('alt', altText);
    phoneUploadedImg.setAttribute('alt', altText);
    renderMerchantChrome(null, locale);
    renderMetaSummary(locale);
    renderCaptionAndMeta(locale);
    renderUploadStatus(locale);
    if (isAnalyzingPhoto) {
      renderLoadingStep(locale);
    }
    if (hasError) {
      errorNotice.textContent = t('social.errorGenerate', undefined, locale);
    }
    if (getProducts().length > 0) {
      void fetchAndRenderSocialPost(locale);
    }
  });

  renderMerchantChrome();
  renderMetaSummary(initialLocale);
  renderCaptionAndMeta(initialLocale);
  fetchAndRenderSocialPost();

  return {
    async refresh() {
      renderMerchantChrome();
      renderMetaSummary();
      await fetchAndRenderSocialPost();
    },
    destroy() {
      clearTimers();
      unsubLocale();
    },
  };
}
