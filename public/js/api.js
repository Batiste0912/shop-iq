/**
 * Browser & Node ESM API client encapsulating all LocalPilot backend endpoints
 * with normalized HTTP error handling.
 */

export class ApiError extends Error {
  /**
   * @param {string} message
   * @param {number} status
   * @param {unknown} data
   */
  constructor(message, status, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

/**
 * Safely parse a Response body into JSON, plain text, or null when empty.
 * @param {Response} response
 * @returns {Promise<unknown>}
 */
async function parseResponseBody(response) {
  if (response.status === 204 || response.status === 205) {
    return null;
  }
  const text = await response.text();
  if (!text || !text.trim()) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * Extract a human-readable error message from a failed HTTP response.
 * @param {Response} response
 * @param {unknown} data
 * @returns {string}
 */
function resolveErrorMessage(response, data) {
  if (data && typeof data === 'object') {
    if (typeof data.message === 'string' && data.message.trim()) {
      return data.message.trim();
    }
    if (typeof data.error === 'string' && data.error.trim()) {
      return data.error.trim();
    }
  }
  if (typeof data === 'string' && data.trim()) {
    return data.trim();
  }
  return response.statusText || `HTTP Error ${response.status}`;
}

/**
 * Create a configured API client bound to a baseUrl and fetch implementation.
 * @param {string} [baseUrl='']
 * @param {typeof globalThis.fetch} [fetchImpl]
 */
export function createApiClient(baseUrl = '', fetchImpl) {
  const normalizedBase = String(baseUrl ?? '').replace(/\/+$/, '');
  const doFetch = fetchImpl || ((url, options) => globalThis.fetch(url, options));

  /**
   * @param {string} method
   * @param {string} path
   * @param {unknown} [body]
   * @returns {Promise<Response>}
   */
  async function sendRequest(method, path, body) {
    const url = `${normalizedBase}${path}`;
    const options = { method, credentials: 'same-origin' };

    if (body !== undefined) {
      options.headers = { 'Content-Type': 'application/json' };
      options.body = JSON.stringify(body);
    }

    return doFetch(url, options);
  }

  /**
   * @param {string} method
   * @param {string} path
   * @param {unknown} [body]
   * @returns {Promise<any>}
   */
  async function request(method, path, body) {
    const response = await sendRequest(method, path, body);
    const data = await parseResponseBody(response);

    if (!response.ok) {
      throw new ApiError(resolveErrorMessage(response, data), response.status, data);
    }

    return data;
  }

  /**
   * @param {string} method
   * @param {string} path
   * @returns {Promise<string>}
   */
  async function requestText(method, path) {
    const response = await sendRequest(method, path);

    if (!response.ok) {
      const data = await parseResponseBody(response);
      throw new ApiError(resolveErrorMessage(response, data), response.status, data);
    }

    return response.text();
  }

  return {
    register(payload) {
      return request('POST', '/api/auth/register', payload);
    },

    login(payload) {
      return request('POST', '/api/auth/login', payload);
    },

    logout() {
      return request('POST', '/api/auth/logout');
    },

    getMe() {
      return request('GET', '/api/auth/me');
    },

    getOnboardingStatus() {
      return request('GET', '/api/onboarding/status');
    },

    submitOnboardingSetup(payload) {
      return request('POST', '/api/onboarding/setup', payload);
    },

    updateMerchant(payload) {
      return request('PUT', '/api/merchant', payload);
    },

    getContext(date, lang) {
      const params = new URLSearchParams();
      if (date) {
        params.set('date', date);
      }
      if (lang) {
        params.set('lang', lang);
      }
      const query = params.toString();
      return request('GET', `/api/context${query ? `?${query}` : ''}`);
    },

    getProducts() {
      return request('GET', '/api/products');
    },

    createProduct(payload) {
      return request('POST', '/api/products', payload);
    },

    patchProduct(id, payload) {
      return request('PATCH', `/api/products/${encodeURIComponent(id)}`, payload);
    },

    deleteProduct(id) {
      return request('DELETE', `/api/products/${encodeURIComponent(id)}`);
    },

    getSales() {
      return request('GET', '/api/sales');
    },

    createDailySale(payload) {
      return request('POST', '/api/sales/daily', payload);
    },

    importSalesBatch(records) {
      return request('POST', '/api/sales/import-batch', { records });
    },

    getSalesCsvTemplate(lang, date) {
      const params = new URLSearchParams();
      const normalizedLang = typeof lang === 'string' ? lang.trim() : lang;
      const normalizedDate = typeof date === 'string' ? date.trim() : date;
      if (normalizedLang) {
        params.set('lang', normalizedLang);
      }
      if (normalizedDate) {
        params.set('date', normalizedDate);
      }
      const query = params.toString();
      return requestText('GET', `/api/sales/template${query ? `?${query}` : ''}`);
    },

    generateCopilot(date, lang) {
      return request('POST', '/api/copilot/generate', {
        date,
        ...(lang ? { lang } : {}),
      });
    },

    generateSocialPost(tone, date, lang) {
      return request('POST', '/api/copilot/sos', {
        tone,
        date,
        ...(lang ? { lang } : {}),
      });
    },

    getChatStatus() {
      return request('GET', '/api/chat/status');
    },

    saveChatConfig(apiKey, provider) {
      return request('POST', '/api/chat/config', { apiKey, provider });
    },

    sendChatMessage(payload) {
      return request('POST', '/api/chat', payload);
    },
  };
}

const defaultClient = createApiClient();

export const register = (payload) => defaultClient.register(payload);
export const login = (payload) => defaultClient.login(payload);
export const logout = () => defaultClient.logout();
export const getMe = () => defaultClient.getMe();
export const getOnboardingStatus = () => defaultClient.getOnboardingStatus();
export const submitOnboardingSetup = (payload) => defaultClient.submitOnboardingSetup(payload);
export const updateMerchant = (payload) => defaultClient.updateMerchant(payload);
export const getContext = (date, lang) => defaultClient.getContext(date, lang);
export const getProducts = () => defaultClient.getProducts();
export const createProduct = (payload) => defaultClient.createProduct(payload);
export const patchProduct = (id, payload) => defaultClient.patchProduct(id, payload);
export const deleteProduct = (id) => defaultClient.deleteProduct(id);
export const getSales = () => defaultClient.getSales();
export const createDailySale = (payload) => defaultClient.createDailySale(payload);
export const importSalesBatch = (records) => defaultClient.importSalesBatch(records);
export const getSalesCsvTemplate = (lang, date) => defaultClient.getSalesCsvTemplate(lang, date);
export const generateCopilot = (date, lang) => defaultClient.generateCopilot(date, lang);
export const generateSocialPost = (tone, date, lang) => defaultClient.generateSocialPost(tone, date, lang);
export const getChatStatus = () => defaultClient.getChatStatus();
export const saveChatConfig = (apiKey, provider) => defaultClient.saveChatConfig(apiKey, provider);
export const sendChatMessage = (payload) => defaultClient.sendChatMessage(payload);
