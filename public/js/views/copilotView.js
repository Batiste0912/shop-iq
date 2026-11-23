import {
  getChatStatus as defaultGetChatStatus,
  saveChatConfig as defaultSaveChatConfig,
  sendChatMessage as defaultSendChatMessage,
} from '../api.js';

const PROVIDERS = [
  { id: 'gemini', label: 'Google Gemini (gemini-3-flash-preview)' },
  { id: 'openai', label: 'OpenAI (gpt-4o-mini)' },
  { id: 'groq', label: 'Groq (llama-3.3-70b-versatile)' },
];

const QUICK_PILLS = [
  {
    prompt: "Quels produits risquent d'expirer bientôt ?",
    label: 'DLUO urgentes',
    toneClass: 'is-brique',
    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  },
  {
    prompt: "Quel est l'impact de la météo et du match ce soir ?",
    label: 'Impact météo & match',
    toneClass: 'is-ocre',
    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 14.76V3.5a2.5 2.5 0 00-5 0v11.26a4.5 4.5 0 105 0z"/></svg>',
  },
  {
    prompt: 'Quelle est ma marge moyenne sur le catalogue ?',
    label: 'Analyse des marges',
    toneClass: 'is-patine',
    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M17 7h4v4"/></svg>',
  },
  {
    prompt: 'Rédige-moi une offre flash pour 17h.',
    label: "Idée d'offre flash",
    toneClass: 'is-marine',
    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z"/><circle cx="7" cy="7" r="1.2" fill="currentColor"/></svg>',
  },
];

/**
 * Escape HTML special characters for safe rendering.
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
 * Format assistant reply text with escaped HTML and line breaks.
 * @param {string} text
 * @returns {string}
 */
function formatMessageHtml(text) {
  return escapeHtml(text).replace(/\n/g, '<br>');
}

/**
 * Normalize toolCalls entries into displayable tool names.
 * @param {Array<string | { name?: string }>} toolCalls
 * @returns {string[]}
 */
function normalizeToolNames(toolCalls) {
  if (!Array.isArray(toolCalls)) return [];
  return toolCalls
    .map((tc) => (typeof tc === 'string' ? tc : tc?.name))
    .filter((name) => typeof name === 'string' && name.trim().length > 0);
}

/**
 * Mount the Copilote IA view into `container`.
 * Wired to GET /api/chat/status, POST /api/chat/config, and POST /api/chat
 * (Gemini / OpenAI / Groq + 6 MCP tools + quick-action pills).
 *
 * @param {HTMLElement} container
 * @param {Record<string, any>} [ctx]
 * @returns {{ refresh: () => Promise<void> }}
 */
export function mountCopilotView(container, ctx = {}) {
  const api = ctx?.api || {
    getChatStatus: defaultGetChatStatus,
    saveChatConfig: defaultSaveChatConfig,
    sendChatMessage: defaultSendChatMessage,
  };

  let history = [];
  let chatStatus = {
    hasServerApiKey: false,
    keySource: 'none',
    provider: 'gemini',
    defaultModel: 'gemini-3-flash-preview',
    mcpToolsCount: 6,
  };
  let localApiKey = '';
  let selectedProvider = 'gemini';
  let isSending = false;
  let isConfigOpen = false;

  const merchant = ctx?.merchant || ctx?.state?.merchant || {};
  const shopName = merchant.name || 'Mon Commerce';
  const shopLoc = String(merchant.location || 'Boston Common').split('-')[0].trim();

  container.innerHTML = `
    <div class="view-header">
      <div>
        <p class="view-kicker">Assistant branché sur vos données réelles</p>
        <h1 class="view-title">Copilote IA</h1>
      </div>
    </div>

    <article class="card chat-card">
      <div class="chat-topbar">
        <div style="display: flex; align-items: center; gap: 10px;">
          <div class="account-avatar" style="background: var(--color-marine);">IQ</div>
          <div>
            <strong style="display: block; font-size: 14px;">Copilote ShopIQ</strong>
            <span id="chatStatusSubtitle" style="font-size: 12px; color: var(--text-muted);">6 outils MCP · Vérification du statut IA...</span>
          </div>
        </div>
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
          <span class="pill-badge pill-marine" id="chatStatusBadge">6 outils MCP</span>
          <button type="button" class="btn btn-secondary btn-sm" id="toggleChatConfigBtn">Configurer clé API</button>
          <button type="button" class="btn btn-ghost btn-sm" id="clearChatBtn">Réinitialiser</button>
        </div>
      </div>

      <div id="chatConfigPanel" class="popover-item is-hidden" style="margin: 12px 16px 0; padding: 14px; border: 1px solid var(--border-hairline); border-radius: 12px;" hidden>
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
          <div>
            <strong style="display: block; font-size: 13.5px;">Configuration clé API IA (Gemini / OpenAI / Groq)</strong>
            <span style="font-size: 12px; color: var(--text-muted);" id="chatConfigSourceHint">Connecté à vos 6 outils MCP locaux</span>
          </div>
        </div>
        <form id="chatConfigForm" style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center;">
          <select class="field-select" id="copilotProviderSelect" name="provider" aria-label="Fournisseur IA" style="min-width: 190px;">
            ${PROVIDERS.map((p) => `<option value="${p.id}">${escapeHtml(p.label)}</option>`).join('')}
          </select>
          <input type="password" class="field-input" id="copilotApiKeyInput" name="apiKey" aria-label="Clé API IA" placeholder="Clé API (AIza..., sk-... ou gsk_...)" style="flex: 1; min-width: 200px;" hidden>
          <button type="submit" class="btn btn-primary btn-sm" data-action="save-config">Enregistrer</button>
        </form>
        <p id="chatConfigFeedback" class="is-hidden" style="margin: 8px 0 0; font-size: 12px;" hidden></p>
      </div>

      <div class="chat-messages" id="chatMessages"></div>

      <div class="chat-quick-row">
        <span class="chat-quick-label">Suggestions rapides</span>
        <div class="chat-quick-list">
          ${QUICK_PILLS.map((pill) => `
            <button type="button" class="chat-quick-btn" data-prompt="${escapeHtml(pill.prompt)}" data-quick-q="${escapeHtml(pill.prompt)}">
              <span class="chat-quick-icon ${pill.toneClass}" aria-hidden="true">${pill.icon}</span>
              <span>${escapeHtml(pill.label)}</span>
            </button>
          `).join('')}
        </div>
      </div>

      <form class="chat-input-bar" id="chatForm">
        <input type="text" class="field-input" id="chatInput" placeholder="Posez une question sur vos stocks, vos ventes ou le planning du jour..." autocomplete="off">
        <button type="submit" class="btn btn-primary" id="chatSendBtn" data-action="send">Envoyer</button>
      </form>
    </article>
  `;

  const statusSubtitle = container.querySelector('#chatStatusSubtitle');
  const statusBadge = container.querySelector('#chatStatusBadge');
  const toggleConfigBtn = container.querySelector('#toggleChatConfigBtn');
  const clearChatBtn = container.querySelector('#clearChatBtn');
  const configPanel = container.querySelector('#chatConfigPanel');
  const configForm = container.querySelector('#chatConfigForm');
  const configSourceHint = container.querySelector('#chatConfigSourceHint');
  const configFeedback = container.querySelector('#chatConfigFeedback');
  const providerSelect = container.querySelector('#copilotProviderSelect');
  const apiKeyInput = container.querySelector('#copilotApiKeyInput');
  const chatMessages = container.querySelector('#chatMessages');
  const chatForm = container.querySelector('#chatForm');
  const chatInput = container.querySelector('#chatInput');
  const chatSendBtn = container.querySelector('#chatSendBtn');
  const quickButtons = Array.from(container.querySelectorAll('.chat-quick-btn'));

  function setConfigPanelOpen(open) {
    isConfigOpen = Boolean(open);
    configPanel.classList.toggle('is-hidden', !isConfigOpen);
    configPanel.hidden = !isConfigOpen;
    apiKeyInput.hidden = !isConfigOpen;
  }

  function showConfigFeedback(message, isError = false) {
    configFeedback.textContent = message;
    configFeedback.style.color = isError ? 'var(--color-brique)' : 'var(--color-patine-deep)';
    configFeedback.classList.remove('is-hidden');
    configFeedback.hidden = false;
  }

  function renderStatusChrome() {
    const toolsCount = chatStatus?.mcpToolsCount ?? 6;
    const provider = selectedProvider || chatStatus?.provider || 'gemini';
    const hasKey = Boolean(chatStatus?.hasServerApiKey || localApiKey);

    if (providerSelect.value !== provider) {
      providerSelect.value = provider;
    }

    statusSubtitle.textContent = hasKey
      ? `Fournisseur ${provider.toUpperCase()} · ${toolsCount} outils MCP connectés`
      : `Clé API requise · ${toolsCount} outils MCP disponibles`;

    statusBadge.textContent = hasKey ? `${toolsCount} outils MCP · Prêt` : `${toolsCount} outils MCP · Clé API requise`;
    statusBadge.className = `pill-badge ${hasKey ? 'pill-patine' : 'pill-ocre'}`;

    if (chatStatus?.keySource === 'server_env') {
      configSourceHint.textContent = 'Clé détectée sur le serveur (.env). Vous pouvez la remplacer ci-dessous.';
    } else if (hasKey) {
      configSourceHint.textContent = `Clé active (${provider.toUpperCase()}).`;
    } else {
      configSourceHint.textContent = 'Aucune clé API configurée. Renseignez une clé Gemini, OpenAI ou Groq.';
    }
  }

  function appendMessageBubble(role, htmlContent, sources = []) {
    const div = document.createElement('div');
    div.className = `chat-bubble ${role === 'user' ? 'is-user' : 'is-assistant'}`;
    const sourceMarkup = sources.length > 0
      ? `<div class="chat-sources-row">${sources.map((s) => `<span class="pill-badge pill-patine">${escapeHtml(s)}</span>`).join('')}</div>`
      : '';
    div.innerHTML = `${htmlContent}${sourceMarkup}`;
    chatMessages.appendChild(div);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    return div;
  }

  function resetTranscript() {
    history = [];
    chatMessages.innerHTML = '';
    const toolsCount = chatStatus?.mcpToolsCount ?? 6;
    appendMessageBubble(
      'assistant',
      `Bonjour. Je suis le Copilote IA de <strong>${escapeHtml(shopName)}</strong> (${escapeHtml(shopLoc)}), branché sur <strong>${toolsCount} outils MCP</strong> (stocks, DLUO, météo Boston, événements, marges et ventes). Que souhaitez-vous vérifier ?`,
      [`${toolsCount} outils MCP`, 'Gemini / OpenAI / Groq'],
    );
  }

  async function loadChatStatus() {
    try {
      const status = await api.getChatStatus();
      if (status && typeof status === 'object') {
        chatStatus = status;
        if (status.provider) {
          selectedProvider = status.provider;
        }
      }
      renderStatusChrome();
      if (!chatStatus.hasServerApiKey && !localApiKey) {
        setConfigPanelOpen(true);
      }
    } catch {
      renderStatusChrome();
    }
  }

  async function submitPrompt(rawText) {
    const message = String(rawText ?? '').trim();
    if (!message || isSending) return;
    if (typeof ctx?.consumeAiQuota === 'function' && !ctx.consumeAiQuota('chat')) {
      return;
    }

    isSending = true;
    chatSendBtn.disabled = true;
    appendMessageBubble('user', formatMessageHtml(message));
    const loadingBubble = appendMessageBubble('assistant', 'Analyse en cours avec vos outils MCP...');

    const payload = {
      message,
      history: history.map((entry) => ({ role: entry.role, text: entry.text })),
    };
    if (selectedProvider) {
      payload.provider = selectedProvider;
    }
    if (localApiKey) {
      payload.apiKey = localApiKey;
    }

    try {
      const res = await api.sendChatMessage(payload);
      loadingBubble.remove();

      const replyText = res?.text || 'Réponse reçue.';
      const toolNames = normalizeToolNames(res?.toolCalls);
      const sources = toolNames.length > 0 ? toolNames : ['MCP local'];

      history.push({ role: 'user', text: message });
      history.push({ role: 'assistant', text: replyText });
      appendMessageBubble('assistant', formatMessageHtml(replyText), sources);
    } catch (err) {
      loadingBubble.remove();
      const requiresKey = err?.status === 401 || Boolean(err?.data?.requiresApiKey);
      if (requiresKey) {
        setConfigPanelOpen(true);
        const keyMsg = err?.data?.message || err?.message || 'Aucune clé API IA configurée. Veuillez renseigner votre clé API ci-dessus.';
        appendMessageBubble('assistant', formatMessageHtml(keyMsg), ['Clé API requise']);
      } else {
        appendMessageBubble('assistant', formatMessageHtml(err?.message || 'Erreur lors de la requête au Copilote IA.'));
      }
    } finally {
      isSending = false;
      chatSendBtn.disabled = false;
    }
  }

  toggleConfigBtn.addEventListener('click', () => {
    setConfigPanelOpen(!isConfigOpen);
  });

  providerSelect.addEventListener('change', () => {
    selectedProvider = providerSelect.value || 'gemini';
    renderStatusChrome();
  });

  configForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const apiKey = apiKeyInput.value.trim();
    const provider = providerSelect.value || selectedProvider || 'gemini';
    if (!apiKey) {
      showConfigFeedback('Veuillez saisir une clé API valide.', true);
      return;
    }

    try {
      const res = await api.saveChatConfig(apiKey, provider);
      localApiKey = apiKey;
      selectedProvider = res?.provider || provider;
      chatStatus = {
        ...chatStatus,
        hasServerApiKey: res?.hasServerApiKey !== false,
        keySource: 'ui_session',
        provider: selectedProvider,
      };
      renderStatusChrome();
      showConfigFeedback(res?.message || 'Clé API enregistrée avec succès.', false);
      ctx?.showToast?.('Clé API configurée', `Fournisseur ${selectedProvider.toUpperCase()} prêt.`);
    } catch (err) {
      showConfigFeedback(err?.message || "Impossible d'enregistrer la clé API.", true);
    }
  });

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = chatInput.value;
    chatInput.value = '';
    submitPrompt(text);
  });

  for (const btn of quickButtons) {
    btn.addEventListener('click', () => {
      const prompt = btn.getAttribute('data-prompt') || btn.getAttribute('data-quick-q') || btn.textContent;
      submitPrompt(prompt);
    });
  }

  clearChatBtn.addEventListener('click', resetTranscript);

  resetTranscript();
  loadChatStatus();

  return {
    async refresh() {
      await loadChatStatus();
    },
  };
}
