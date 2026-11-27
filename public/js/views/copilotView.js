import {
  getChatStatus as defaultGetChatStatus,
  sendChatMessage as defaultSendChatMessage,
} from '../api.js';
import { applyTranslations, getLocale, onLocaleChange, t } from '../i18n.js';
import { renderMarkdown } from '../markdown.js';

const DEFAULT_MCP_TOOLS_COUNT = 7;

const QUICK_PILLS = [
  {
    promptKey: 'copilot.quickExpiryPrompt',
    labelKey: 'copilot.quickExpiryLabel',
    toneClass: 'is-brique',
    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  },
  {
    promptKey: 'copilot.quickWeatherPrompt',
    labelKey: 'copilot.quickWeatherLabel',
    toneClass: 'is-ocre',
    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 14.76V3.5a2.5 2.5 0 00-5 0v11.26a4.5 4.5 0 105 0z"/></svg>',
  },
  {
    promptKey: 'copilot.quickMarginPrompt',
    labelKey: 'copilot.quickMarginLabel',
    toneClass: 'is-patine',
    icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M17 7h4v4"/></svg>',
  },
  {
    promptKey: 'copilot.quickFlashPrompt',
    labelKey: 'copilot.quickFlashLabel',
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
 * Format plain text (user messages, notices, errors) with escaped HTML and line breaks.
 * @param {string} text
 * @returns {string}
 */
function formatMessageHtml(text) {
  return escapeHtml(text).replace(/\n/g, '<br>');
}

/**
 * Render assistant reply Markdown into XSS-safe HTML wrapped in `.chat-markdown`.
 * @param {string} text
 * @returns {string}
 */
function formatAssistantMarkdownHtml(text) {
  return `<div class="chat-markdown">${renderMarkdown(String(text ?? ''))}</div>`;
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
 * Localized non-blocking .env server configuration notice text.
 * @param {'fr' | 'en'} locale
 * @returns {{ badge: string, subtitle: string, notice: string, tag: string }}
 */
function getServerEnvNoticeCopy(locale, toolsCount) {
  if (locale === 'en') {
    return {
      badge: `${toolsCount} MCP tools · .env missing`,
      subtitle: `Server .env config (GEMINI_API_KEY) missing · ${toolsCount} MCP tools`,
      notice:
        'Server configuration missing: set GEMINI_API_KEY in the server .env file and restart the server to enable AI replies.',
      tag: '.env · GEMINI_API_KEY',
    };
  }
  return {
    badge: `${toolsCount} outils MCP · .env manquant`,
    subtitle: `Configuration serveur (.env · GEMINI_API_KEY) manquante · ${toolsCount} outils MCP`,
    notice:
      'Configuration serveur absente : définissez GEMINI_API_KEY dans le fichier .env du serveur puis redémarrez le serveur pour activer les réponses IA.',
    tag: '.env · GEMINI_API_KEY',
  };
}

/**
 * Mount the Copilote IA view into `container`.
 * Wired to GET /api/chat/status and POST /api/chat
 * (server-managed .env GEMINI_API_KEY + MCP tools + quick-action pills).
 *
 * @param {HTMLElement} container
 * @param {Record<string, any>} [ctx]
 * @returns {{ refresh: () => Promise<void>, destroy: () => void }}
 */
export function mountCopilotView(container, ctx = {}) {
  const api = {
    getChatStatus: ctx?.api?.getChatStatus || defaultGetChatStatus,
    sendChatMessage: ctx?.api?.sendChatMessage || defaultSendChatMessage,
  };

  let history = [];
  let renderedEntries = [];
  let chatStatus = {
    hasServerApiKey: true,
    keySource: 'server_env',
    provider: 'gemini',
    defaultModel: 'gemini-3-flash-preview',
    mcpToolsCount: DEFAULT_MCP_TOOLS_COUNT,
  };
  let statusLoaded = false;
  let serverKeyMissing = false;
  let isSending = false;

  function resolveMerchantDisplay() {
    const merchant = ctx?.merchant || ctx?.state?.merchant || {};
    const shopName = merchant.name || t('shell.defaultShop');
    const shopLoc = String(merchant.location || 'Boston Common').split('-')[0].trim();
    return { shopName, shopLoc };
  }

  container.innerHTML = `
    <div class="view-header">
      <div>
        <p class="view-kicker" data-i18n="copilot.kicker">${escapeHtml(t('copilot.kicker'))}</p>
        <h1 class="view-title" data-i18n="copilot.title">${escapeHtml(t('copilot.title'))}</h1>
      </div>
    </div>

    <article class="card chat-card">
      <div class="chat-topbar">
        <div style="display: flex; align-items: center; gap: 10px;">
          <div class="account-avatar" style="background: var(--color-marine);">IQ</div>
          <div>
            <strong style="display: block; font-size: 14px;" data-i18n="copilot.headerTitle">${escapeHtml(t('copilot.headerTitle'))}</strong>
            <span id="chatStatusSubtitle" style="font-size: 12px; color: var(--text-muted);">${escapeHtml(t('copilot.checkingStatus', { count: DEFAULT_MCP_TOOLS_COUNT }))}</span>
          </div>
        </div>
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
          <span class="pill-badge pill-marine" id="chatStatusBadge">${escapeHtml(t('copilot.badgeTools', { count: DEFAULT_MCP_TOOLS_COUNT }))}</span>
          <button type="button" class="btn btn-ghost btn-sm" id="clearChatBtn" data-i18n="copilot.clearBtn">${escapeHtml(t('copilot.clearBtn'))}</button>
        </div>
      </div>

      <div id="copilotEnvNotice" class="popover-item is-hidden" role="status" aria-live="polite" style="margin: 12px 16px 0; padding: 12px 14px; border: 1px solid var(--border-hairline); border-radius: 12px; background: var(--color-ocre-tint, rgba(181, 106, 36, 0.08)); color: var(--text-primary); font-size: 13px;" hidden></div>

      <div class="chat-messages" id="chatMessages"></div>

      <div class="chat-quick-row">
        <span class="chat-quick-label" data-i18n="copilot.quickLabel">${escapeHtml(t('copilot.quickLabel'))}</span>
        <div class="chat-quick-list">
          ${QUICK_PILLS.map((pill, idx) => {
            const prompt = t(pill.promptKey);
            const label = t(pill.labelKey);
            return `
            <button type="button" class="chat-quick-btn" data-pill-index="${idx}" data-prompt="${escapeHtml(prompt)}" data-quick-q="${escapeHtml(prompt)}">
              <span class="chat-quick-icon ${pill.toneClass}" aria-hidden="true">${pill.icon}</span>
              <span data-i18n="${pill.labelKey}">${escapeHtml(label)}</span>
            </button>
          `;
          }).join('')}
        </div>
      </div>

      <form class="chat-input-bar" id="chatForm">
        <input type="text" class="field-input" id="chatInput" data-i18n-placeholder="copilot.inputPlaceholder" placeholder="${escapeHtml(t('copilot.inputPlaceholder'))}" autocomplete="off">
        <button type="submit" class="btn btn-primary" id="chatSendBtn" data-action="send" data-i18n="common.send">${escapeHtml(t('common.send'))}</button>
      </form>
    </article>
  `;

  const statusSubtitle = container.querySelector('#chatStatusSubtitle');
  const statusBadge = container.querySelector('#chatStatusBadge');
  const clearChatBtn = container.querySelector('#clearChatBtn');
  const envNoticeEl = container.querySelector('#copilotEnvNotice');
  const chatMessages = container.querySelector('#chatMessages');
  const chatForm = container.querySelector('#chatForm');
  const chatInput = container.querySelector('#chatInput');
  const chatSendBtn = container.querySelector('#chatSendBtn');
  const quickButtons = Array.from(container.querySelectorAll('.chat-quick-btn'));

  function renderStatusChrome() {
    const locale = getLocale();
    const toolsCount = chatStatus?.mcpToolsCount ?? DEFAULT_MCP_TOOLS_COUNT;
    const provider = String(chatStatus?.provider || 'gemini').toUpperCase();
    const hasKey = !serverKeyMissing && Boolean(chatStatus?.hasServerApiKey);

    if (!statusLoaded && !serverKeyMissing) {
      statusSubtitle.textContent = t('copilot.checkingStatus', { count: toolsCount }, locale);
      statusBadge.textContent = t('copilot.badgeTools', { count: toolsCount }, locale);
      statusBadge.className = 'pill-badge pill-marine';
      envNoticeEl.textContent = '';
      envNoticeEl.classList.add('is-hidden');
      envNoticeEl.hidden = true;
      return;
    }

    if (hasKey) {
      statusSubtitle.textContent = t('copilot.statusConnected', { provider, count: toolsCount }, locale);
      statusBadge.textContent = t('copilot.badgeReady', { count: toolsCount }, locale);
      statusBadge.className = 'pill-badge pill-patine';
      envNoticeEl.textContent = '';
      envNoticeEl.classList.add('is-hidden');
      envNoticeEl.hidden = true;
    } else {
      const envCopy = getServerEnvNoticeCopy(locale, toolsCount);
      statusSubtitle.textContent = envCopy.subtitle;
      statusBadge.textContent = envCopy.badge;
      statusBadge.className = 'pill-badge pill-ocre';
      envNoticeEl.textContent = envCopy.notice;
      envNoticeEl.classList.remove('is-hidden');
      envNoticeEl.hidden = false;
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

  function renderMessages() {
    const locale = getLocale();
    const toolsCount = chatStatus?.mcpToolsCount ?? DEFAULT_MCP_TOOLS_COUNT;
    const { shopName, shopLoc } = resolveMerchantDisplay();
    const providerLabel = String(chatStatus?.provider || 'Gemini').toUpperCase();

    chatMessages.innerHTML = '';
    for (const entry of renderedEntries) {
      if (entry.kind === 'welcome') {
        const welcomeHtml = t(
          'copilot.welcomeMessage',
          { shop: escapeHtml(shopName), location: escapeHtml(shopLoc), count: toolsCount },
          locale,
        );
        appendMessageBubble('assistant', welcomeHtml, [
          t('copilot.badgeTools', { count: toolsCount }, locale),
          providerLabel,
        ]);
      } else if (entry.kind === 'envNotice') {
        const envCopy = getServerEnvNoticeCopy(locale, toolsCount);
        appendMessageBubble('assistant', formatMessageHtml(envCopy.notice), [envCopy.tag]);
      } else if (entry.kind === 'error') {
        const msg = entry.message || t('copilot.errorRequest', undefined, locale);
        appendMessageBubble('assistant', formatMessageHtml(msg));
      } else if (entry.kind === 'user') {
        appendMessageBubble('user', formatMessageHtml(entry.text));
      } else if (entry.kind === 'assistant') {
        const sources = entry.toolNames && entry.toolNames.length > 0
          ? entry.toolNames
          : [t('copilot.localMcpSource', undefined, locale)];
        appendMessageBubble('assistant', formatAssistantMarkdownHtml(entry.text), sources);
      }
    }
  }

  function resetTranscript() {
    history = [];
    renderedEntries = [{ kind: 'welcome' }];
    renderMessages();
  }

  async function loadChatStatus() {
    try {
      const status = await api.getChatStatus();
      statusLoaded = true;
      if (status && typeof status === 'object') {
        chatStatus = status;
        serverKeyMissing = status.hasServerApiKey === false;
      }
      renderStatusChrome();
      renderMessages();
    } catch {
      statusLoaded = true;
      renderStatusChrome();
    }
  }

  async function submitPrompt(rawText) {
    const message = String(rawText ?? '').trim();
    if (!message || isSending) return;
    if (typeof ctx?.consumeAiQuota === 'function' && !ctx.consumeAiQuota('chat')) {
      return;
    }

    const locale = getLocale();
    isSending = true;
    chatSendBtn.disabled = true;

    renderedEntries.push({ kind: 'user', text: message });
    appendMessageBubble('user', formatMessageHtml(message));
    const loadingBubble = appendMessageBubble(
      'assistant',
      escapeHtml(t('copilot.thinkingMessage', undefined, locale)),
    );

    const payload = {
      message,
      history: history.map((entry) => ({ role: entry.role, text: entry.text })),
      lang: locale,
    };

    try {
      const res = await api.sendChatMessage(payload);
      loadingBubble.remove();

      const replyText = res?.text || res?.reply || t('copilot.replyFallback', undefined, getLocale());
      const toolNames = normalizeToolNames(res?.toolCalls);
      const sources = toolNames.length > 0
        ? toolNames
        : [t('copilot.localMcpSource', undefined, getLocale())];

      history.push({ role: 'user', text: message });
      history.push({ role: 'assistant', text: replyText });
      renderedEntries.push({ kind: 'assistant', text: replyText, toolNames });
      appendMessageBubble('assistant', formatAssistantMarkdownHtml(replyText), sources);

      if (toolNames.includes('update_stand_inventory')) {
        await ctx?.refreshData?.();
        ctx?.showToast?.(t('copilot.toastInventoryUpdated', undefined, getLocale()), 'success');
      }
    } catch (err) {
      loadingBubble.remove();
      const activeLocale = getLocale();
      const requiresKey = err?.status === 401 || Boolean(err?.data?.requiresApiKey);
      if (requiresKey) {
        serverKeyMissing = true;
        chatStatus = { ...chatStatus, hasServerApiKey: false };
        renderStatusChrome();
        const envCopy = getServerEnvNoticeCopy(activeLocale, chatStatus?.mcpToolsCount ?? DEFAULT_MCP_TOOLS_COUNT);
        renderedEntries.push({ kind: 'envNotice' });
        appendMessageBubble('assistant', formatMessageHtml(envCopy.notice), [envCopy.tag]);
      } else {
        const errMsg = err?.message || t('copilot.errorRequest', undefined, activeLocale);
        renderedEntries.push({ kind: 'error', message: errMsg });
        appendMessageBubble('assistant', formatMessageHtml(errMsg));
      }
    } finally {
      isSending = false;
      chatSendBtn.disabled = false;
    }
  }

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = chatInput.value;
    chatInput.value = '';
    submitPrompt(text);
  });

  for (const btn of quickButtons) {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-pill-index'));
      const pill = Number.isInteger(idx) ? QUICK_PILLS[idx] : null;
      const prompt = pill ? t(pill.promptKey) : (btn.getAttribute('data-prompt') || btn.textContent);
      submitPrompt(prompt);
    });
  }

  clearChatBtn.addEventListener('click', resetTranscript);

  const unsubLocale = onLocaleChange((locale) => {
    applyTranslations(container, locale);
    for (const btn of quickButtons) {
      const idx = Number(btn.getAttribute('data-pill-index'));
      const pill = Number.isInteger(idx) ? QUICK_PILLS[idx] : null;
      if (pill) {
        const prompt = t(pill.promptKey, undefined, locale);
        btn.setAttribute('data-prompt', prompt);
        btn.setAttribute('data-quick-q', prompt);
      }
    }
    renderStatusChrome();
    renderMessages();
  });

  resetTranscript();
  renderStatusChrome();
  loadChatStatus();

  return {
    async refresh() {
      await loadChatStatus();
    },
    destroy() {
      unsubLocale();
    },
  };
}
