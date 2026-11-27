import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { MCPServer } from '../../mcp/server.ts';
import { callGeminiWithMcp, callOpenAiCompatibleWithMcp, type ChatMessage } from '../../ai/geminiClient.ts';
import { loadDotEnv } from '../../config/env.ts';
import { getAuthenticatedSession } from '../../auth/authService.ts';

// Cache mémoire pour la clé configurée à chaud via l'interface
let inMemoryApiKey = '';
let inMemoryProvider = 'gemini'; // 'gemini' | 'openai' | 'groq'

function resolveLocale(req: http.IncomingMessage, body?: any): 'fr' | 'en' {
  const headerLang = Array.isArray(req.headers['accept-language'])
    ? req.headers['accept-language'][0]
    : req.headers['accept-language'];
  const raw = body?.lang ?? body?.locale ?? headerLang;
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (normalized.startsWith('en')) {
      return 'en';
    }
  }
  return 'fr';
}

export function handleChatRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  db: DatabaseSync,
  url: URL,
  body?: any
): boolean {
  // GET /api/chat/status
  if (url.pathname === '/api/chat/status' && req.method === 'GET') {
    loadDotEnv();
    const envKey = (process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY || '').trim();
    const effectiveKey = inMemoryApiKey || envKey;
    const hasKey = Boolean(effectiveKey && effectiveKey.length > 0 && !effectiveKey.includes('test-fake-key'));

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      hasServerApiKey: hasKey,
      keySource: inMemoryApiKey ? 'ui_session' : (envKey ? 'server_env' : 'none'),
      provider: inMemoryProvider,
      defaultModel: 'gemini-3-flash-preview',
      mcpToolsCount: new MCPServer(db).listTools().length,
    }));
    return true;
  }

  // POST /api/chat/config (Enregistrement de la clé API côté serveur / .env)
  if (url.pathname === '/api/chat/config' && req.method === 'POST') {
    if (!body || typeof body.apiKey !== 'string') {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Une clé apiKey valide est requise.' }));
      return true;
    }

    const newKey = body.apiKey.trim();
    const provider = body.provider || (newKey.startsWith('sk-') ? 'openai' : (newKey.startsWith('gsk_') ? 'groq' : 'gemini'));

    inMemoryApiKey = newKey;
    inMemoryProvider = provider;

    if (provider === 'gemini') {
      process.env.GEMINI_API_KEY = newKey;
    } else {
      process.env.OPENAI_API_KEY = newKey;
    }

    // Persister dans .env si demandé (hors mode test)
    if (body.persist !== false && !newKey.includes('test-fake-key')) {
      try {
        const envPath = path.resolve(process.cwd(), '.env');
        let envContent = '';
        if (fs.existsSync(envPath)) {
          envContent = fs.readFileSync(envPath, 'utf8');
        }

        const keyVarName = provider === 'gemini' ? 'GEMINI_API_KEY' : 'OPENAI_API_KEY';
        const keyLineRegex = new RegExp(`^${keyVarName}=.*$`, 'm');

        if (keyLineRegex.test(envContent)) {
          envContent = envContent.replace(keyLineRegex, `${keyVarName}=${newKey}`);
        } else {
          envContent += `\n${keyVarName}=${newKey}\n`;
        }

        fs.writeFileSync(envPath, envContent.trim() + '\n', 'utf8');
      } catch (e: any) {
        console.warn('Impossible de persister dans .env:', e.message);
      }
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      success: true,
      message: 'Clé API configurée avec succès.',
      provider,
      hasServerApiKey: Boolean(newKey.length > 0),
    }));
    return true;
  }

  // POST /api/chat
  if (url.pathname === '/api/chat' && req.method === 'POST') {
    loadDotEnv();
    const lang = resolveLocale(req, body);
    const session = getAuthenticatedSession(req, db);
    if (!session) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: false,
        error: 'unauthorized',
        message: lang === 'en' ? 'Authentication required.' : 'Authentification requise.',
      }));
      return true;
    }

    if (!body || !body.message || typeof body.message !== 'string' || !body.message.trim()) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        error: lang === 'en' ? 'The message field is required.' : 'Le champ message est obligatoire.',
      }));
      return true;
    }

    const message = body.message.trim();
    const history: ChatMessage[] = Array.isArray(body.history) ? body.history : [];
    const clientKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    const headerKey = typeof req.headers['x-gemini-api-key'] === 'string' ? req.headers['x-gemini-api-key'].trim() : '';
    const envKey = (process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY || '').trim();

    const rawKey = body.ignoreEnvKey
      ? (clientKey || headerKey)
      : (clientKey || headerKey || inMemoryApiKey || envKey);
    const effectiveApiKey = rawKey.includes('test-fake-key') ? '' : rawKey;

    const scopedMerchantId = session.merchant?.id || '__none__';
    const mcp = new MCPServer(db, scopedMerchantId);

    // Si aucune clé valide n'est fournie, refuser avec instruction claire (zéro réponse préfabriquée)
    if (!effectiveApiKey) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: false,
        requiresApiKey: true,
        error: lang === 'en' ? 'No AI API key configured.' : "Aucune clé API IA n'est configurée.",
        message: lang === 'en'
          ? 'To chat with a real AI connected to your MCP tools, please provide your Google Gemini (or OpenAI / Groq) API key in settings.'
          : "Pour discuter avec une véritable IA connectée à vos outils MCP (comme dans Antigravity), veuillez renseigner votre clé API Google Gemini (ou OpenAI / Groq) dans le panneau de configuration.",
      }));
      return true;
    }

    // Détection du fournisseur selon la clé ou le paramètre
    const provider = body.provider || (effectiveApiKey.startsWith('sk-') ? 'openai' : (effectiveApiKey.startsWith('gsk_') ? 'groq' : 'gemini'));
    const model = body.model || (provider === 'gemini' ? 'gemini-3-flash-preview' : (provider === 'groq' ? 'llama-3.3-70b-versatile' : 'gpt-4o-mini'));

    const chatPromise = provider === 'gemini'
      ? callGeminiWithMcp(effectiveApiKey, message, history, mcp, model, lang)
      : callOpenAiCompatibleWithMcp(
          effectiveApiKey,
          message,
          history,
          mcp,
          provider === 'groq' ? 'https://api.groq.com/openai/v1/chat/completions' : 'https://api.openai.com/v1/chat/completions',
          model,
          lang
        );

    chatPromise
      .then(aiRes => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          text: aiRes.text,
          toolCalls: aiRes.toolCalls,
          model: aiRes.model,
          provider,
        }));
      })
      .catch(err => {
        console.error('Erreur appel IA en direct:', err.message);
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: false,
          error: lang === 'en'
            ? `AI model error (${provider}): ${err.message}`
            : `Erreur du modèle IA (${provider}) : ${err.message}`,
          details: lang === 'en'
            ? 'Verify that your API key is valid and has sufficient quota on Google AI Studio or OpenAI.'
            : "Vérifiez que votre clé API est valide et possède les quotas nécessaires sur Google AI Studio ou OpenAI.",
        }));
      });

    return true;
  }

  return false;
}
