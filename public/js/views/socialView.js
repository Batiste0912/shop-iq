import { generateSocialPost as defaultGenerateSocialPost } from '../api.js';

const SAMPLE_SVG = `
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
    <text x="320" y="328" text-anchor="middle" fill="#F5F2EC" font-family="Georgia, serif" font-size="24" font-weight="700">Gaufres &amp; Chocolat Chaud</text>
  </svg>
`.trim();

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
 * Infer a French visual cue from an uploaded photo file name.
 * @param {string} name
 * @returns {string}
 */
function inferSubjectFromFileName(name) {
  const clean = String(name || '').toLowerCase();
  if (clean.includes('gaufre') || clean.includes('waffle')) return 'nos gaufres dorées';
  if (clean.includes('chocolat') || clean.includes('cocoa')) return 'notre chocolat chaud fumant';
  if (clean.includes('crepe') || clean.includes('crêpe')) return 'nos crêpes maison';
  if (clean.includes('cidre') || clean.includes('cider')) return 'notre cidre chaud aux épices';
  if (clean.includes('cafe') || clean.includes('café') || clean.includes('coffee')) return 'notre café artisanal';
  if (clean.includes('chalet') || clean.includes('stand')) return 'notre comptoir illuminé';
  return 'notre spécialité maison';
}

/**
 * Resolve merchant display metadata from context and optional API response.
 * @param {Record<string, any>} ctx
 * @param {Record<string, any> | null} responseMerchant
 */
function resolveMerchantInfo(ctx, responseMerchant = null) {
  const base = responseMerchant || ctx?.merchant || ctx?.state?.merchant || {};
  const name = base.name || 'Le Chalet Gourmand';
  const location = base.location || 'Boston Common';
  const shortLoc = String(location).split('-')[0].trim() || location;
  const rawHandle = base.instagram_handle || base.instagram || `@${name.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
  const handle = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
  return { name, location, shortLoc, handle };
}

/**
 * Mount the Réseaux sociaux (SOS Marketing) view into `container`.
 * Connected to POST /api/copilot/sos (`warm` / `celtics` tones) while
 * keeping local photo upload + AI visual analysis mockup client-side.
 *
 * @param {HTMLElement} container
 * @param {Record<string, any>} [ctx]
 * @returns {{ refresh: () => Promise<void> }}
 */
export function mountSocialView(container, ctx = {}) {
  const api = ctx?.api || { generateSocialPost: defaultGenerateSocialPost };

  let currentTone = 'warm';
  let currentSos = null;
  let uploadedImage = null;
  let isAnalyzingPhoto = false;
  let timers = [];
  let requestSeq = 0;

  const merchantInfo = resolveMerchantInfo(ctx);

  container.innerHTML = `
    <div class="view-header">
      <div>
        <p class="view-kicker">Publication géolocalisée prête en 1 clic</p>
        <h1 class="view-title">Réseaux sociaux</h1>
      </div>
    </div>

    <div class="sos-layout">
      <article class="card panel-card" style="display: flex; flex-direction: column; gap: 18px;">
        <div>
          <h2 style="margin: 0 0 4px; font-size: 17px;">Visuel &amp; paramètres du message</h2>
          <p class="panel-sub">Importez une photo ou générez directement un texte à partir de vos données du jour</p>
        </div>

        <div>
          <span class="field-label">Visuel de la publication (facultatif)</span>
          <input type="file" id="sosImageInput" accept="image/*" class="is-hidden">

          <div class="sos-upload-zone" id="sosUploadDropzone" tabindex="0" role="button" aria-label="Importer une photo du stand ou d'un produit">
            <div class="sos-upload-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="8.5" cy="10.5" r="1.5"/><path d="M21 15l-5-5L5 19"/></svg>
            </div>
            <div class="sos-upload-copy">
              <strong>Importer une photo du stand ou d'un produit</strong>
              <span>PNG, JPG ou WEBP · L'IA rédige la légende à partir du visuel et de vos données</span>
            </div>
            <div class="sos-upload-actions">
              <button type="button" class="btn btn-secondary btn-sm" id="sosSamplePhotoBtn">Essayer avec une photo exemple</button>
            </div>
          </div>

          <div class="sos-upload-preview is-hidden" id="sosUploadPreview" hidden>
            <div class="sos-upload-meta">
              <img id="sosUploadThumb" class="sos-upload-thumb is-hidden" alt="Aperçu du visuel importé" hidden>
              <div class="sos-upload-text">
                <strong id="sosUploadName">photo.jpg</strong>
                <span class="pill-badge pill-patine" id="sosUploadStatus">Visuel analysé</span>
              </div>
            </div>
            <div class="row-actions">
              <button type="button" class="mini-action-btn" id="sosChangeImgBtn">Changer</button>
              <button type="button" class="mini-action-btn" id="sosRemoveImgBtn" data-action="reset-photo" style="color: var(--color-brique);">Retirer</button>
            </div>
          </div>
        </div>

        <div class="popover-list">
          <div class="popover-item" style="display: flex; justify-content: space-between;">
            <span>Météo injectée</span>
            <strong id="sosWeatherMeta">-2°C · Froid sec</strong>
          </div>
          <div class="popover-item" style="display: flex; justify-content: space-between;">
            <span>Événement local</span>
            <strong id="sosEventMeta">Celtics au TD Garden (19h30)</strong>
          </div>
          <div class="popover-item" style="display: flex; justify-content: space-between;">
            <span>Produit mis en avant</span>
            <strong id="sosTargetProduct" style="color: var(--color-brique);">Spécialité du jour</strong>
          </div>
        </div>

        <div>
          <span class="field-label">Tonalité du post</span>
          <div class="segmented" role="group" aria-label="Tonalité Instagram">
            <button type="button" class="segmented-btn is-active" data-tone="warm" data-sos-tone="warm" aria-pressed="true">Chaleureux &amp; Artisanal</button>
            <button type="button" class="segmented-btn" data-tone="celtics" data-sos-tone="celtics" aria-pressed="false">Match &amp; Celtics</button>
          </div>
        </div>

        <div class="popover-item" id="sosOptimalTimeBox" style="background: var(--color-patine-tint); color: var(--color-patine-deep);">
          <strong id="sosOptimalTimeLabel">Créneau optimal : 14:30</strong> — Publiez 45 minutes avant le pic piéton de fin de journée.
        </div>

        <button type="button" class="btn btn-secondary" id="regenerateSosBtn" data-action="regenerate">Générer une autre variante</button>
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
            <img id="phoneUploadedImg" class="phone-uploaded-img is-hidden" alt="Aperçu de la photo importée" hidden>
            <div id="phoneDefaultVisual" class="phone-default-visual">
              <span class="pill-badge" style="background: rgba(255,255,255,0.16); color: #FFFFFF; align-self: flex-start;">Édition Hiver</span>
              <div>
                <div style="font-family: var(--font-display); font-size: 20px; font-weight: 700; line-height: 1.2;" id="phoneVisualTitle">${escapeHtml(merchantInfo.name)}</div>
                <div style="font-size: 12px; opacity: 0.85; margin-top: 4px;" id="phoneVisualSub">Offre fraîcheur jusqu'à 20h30</div>
              </div>
            </div>
          </div>

          <div class="phone-body">
            <div class="phone-ai-loading is-hidden" id="phoneLoadingState" role="status" aria-live="polite" hidden>
              <div class="phone-ai-loading-head">
                <span class="ai-spinner" aria-hidden="true"></span>
                <span id="phoneLoadingStep">Analyse visuelle de votre photo...</span>
              </div>
              <div class="skeleton-line" style="width: 96%;"></div>
              <div class="skeleton-line" style="width: 84%;"></div>
              <div class="skeleton-line" style="width: 68%;"></div>
            </div>

            <p class="phone-caption" id="phoneCaptionText"></p>
            <p class="phone-caption is-hidden" id="phoneHashtagsText" style="color: var(--color-patine-deep); font-size: 12.5px; margin-top: -4px;" hidden></p>
            <div class="phone-ai-sources is-hidden" id="phoneCaptionSources" hidden></div>
            <button type="button" class="btn btn-primary" id="phoneCopyBtn" style="width: 100%;">Copier la légende</button>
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

  function clearTimers() {
    for (const id of timers) clearTimeout(id);
    timers = [];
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

    if (uploadStatus && uploadedImage) {
      uploadStatus.textContent = busy ? 'Analyse IA...' : 'Visuel analysé';
      uploadStatus.className = `pill-badge ${busy ? 'pill-ocre' : 'pill-patine'}`;
    }
  }

  function renderMerchantChrome(responseMerchant = null) {
    const info = resolveMerchantInfo(ctx, responseMerchant);
    const account = currentSos?.account || info.handle;
    const loc = currentSos?.location || info.shortLoc;

    phoneAvatar.textContent = info.name.charAt(0).toUpperCase();
    phoneHandle.textContent = account;
    phoneLocation.textContent = String(loc).split('-')[0].trim() || loc;
    phoneVisualTitle.textContent = info.name;
  }

  function renderSosSources() {
    if (!uploadedImage || isAnalyzingPhoto) {
      phoneCaptionSources.classList.add('is-hidden');
      phoneCaptionSources.hidden = true;
      phoneCaptionSources.innerHTML = '';
      return;
    }
    const toneTag = currentTone === 'celtics' ? 'Celtics TD Garden' : 'Ambiance Hiver';
    phoneCaptionSources.innerHTML = `
      <span class="pill-badge pill-patine">Photo analysée</span>
      <span class="pill-badge pill-marine">${escapeHtml(uploadedImage.subjectHint)}</span>
      <span class="pill-badge pill-ocre">${escapeHtml(toneTag)}</span>
    `;
    phoneCaptionSources.classList.remove('is-hidden');
    phoneCaptionSources.hidden = false;
  }

  function renderCaptionAndMeta() {
    const sos = currentSos || {};
    const info = resolveMerchantInfo(ctx);
    const caption = sos.caption
      || (currentTone === 'celtics'
        ? `Match des Celtics ce soir ! Faites halte chez ${info.name} (${info.shortLoc}) avant le coup d'envoi.`
        : `Douceur d'hiver chez ${info.name} à ${info.shortLoc} — venez vous réchauffer au comptoir !`);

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
      renderSosSources();
    }

    const optTime = sos.optimal_time || (currentTone === 'celtics' ? '16:15' : '14:30');
    optimalTimeLabel.textContent = `Créneau optimal : ${optTime}`;
  }

  function triggerLocalVisualAnalysis(durationMs = 450) {
    if (!uploadedImage) {
      renderCaptionAndMeta();
      return;
    }
    clearTimers();
    setBusyState(true);
    phoneLoadingStep.textContent = `Analyse visuelle de votre photo (${uploadedImage.name})...`;

    const t1 = setTimeout(() => {
      phoneLoadingStep.textContent = 'Croisement météo, événement local et stocks DLUO...';
    }, Math.round(durationMs * 0.35));

    const t2 = setTimeout(() => {
      phoneLoadingStep.textContent = 'Rédaction de la description et des hashtags...';
    }, Math.round(durationMs * 0.72));

    const t3 = setTimeout(() => {
      setBusyState(false);
      renderCaptionAndMeta();
      ctx?.showToast?.('Description générée', 'Légende prête avec votre visuel et vos données.');
    }, durationMs);

    timers.push(t1, t2, t3);
  }

  function applyUploadedPhoto(dataUrl, fileName) {
    uploadedImage = {
      dataUrl,
      name: fileName || 'photo.png',
      subjectHint: inferSubjectFromFileName(fileName),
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

    renderCaptionAndMeta();
    ctx?.showToast?.('Photo retirée', 'Retour au visuel standard.');
  }

  function handleImageFile(file) {
    if (!file || (file.type && !file.type.startsWith('image/'))) {
      ctx?.showToast?.('Format non supporté', 'Merci de sélectionner une image (PNG, JPG ou WEBP).');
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

  async function fetchAndRenderSocialPost() {
    const seq = ++requestSeq;
    errorNotice.classList.add('is-hidden');
    errorNotice.hidden = true;
    errorNotice.textContent = '';

    try {
      const res = await api.generateSocialPost(currentTone, getSelectedDate());
      if (seq !== requestSeq) return;
      currentSos = res?.sos || res || null;
      renderMerchantChrome(res?.merchant || null);
      renderCaptionAndMeta();
    } catch (err) {
      if (seq !== requestSeq) return;
      errorNotice.textContent = err?.message || 'Impossible de générer le post pour le moment.';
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
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SAMPLE_SVG)}`;
    applyUploadedPhoto(dataUrl, 'chalet-gaufres-chocolat.svg');
  });

  copyBtn.addEventListener('click', () => {
    const fullText = [phoneCaptionText.textContent, phoneHashtagsText.textContent]
      .filter(Boolean)
      .join('\n');
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(fullText).catch(() => {});
    }
    const original = 'Copier la légende';
    copyBtn.textContent = 'Copié dans le presse-papier';
    ctx?.showToast?.('Post copié', 'Prêt à être collé sur Instagram.');
    const t = setTimeout(() => {
      copyBtn.textContent = original;
    }, 1800);
    timers.push(t);
  });

  renderMerchantChrome();
  renderCaptionAndMeta();
  fetchAndRenderSocialPost();

  return {
    async refresh() {
      renderMerchantChrome();
      await fetchAndRenderSocialPost();
    },
  };
}
