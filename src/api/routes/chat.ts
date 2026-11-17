import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { MCPServer } from '../../mcp/server.ts';
import { callGeminiWithMcp, type ChatMessage } from '../../ai/geminiClient.ts';
import { runAutonomousMcpChat } from '../../ai/autonomousChatAgent.ts';

export function handleChatRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  db: DatabaseSync,
  url: URL,
  body?: any
): boolean {
  // GET /api/chat/status
  if (url.pathname === '/api/chat/status' && req.method === 'GET') {
    const hasServerApiKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      hasServerApiKey,
      model: 'gemini-2.5-flash',
      mcpToolsCount: 6
    }));
    return true;
  }

  // POST /api/chat
  if (url.pathname === '/api/chat' && req.method === 'POST') {
    if (!body || !body.message || typeof body.message !== 'string') {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Le champ message est obligatoire.' }));
      return true;
    }

    const message = body.message.trim();
    const history: ChatMessage[] = Array.isArray(body.history) ? body.history : [];
    const clientKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    const headerKey = typeof req.headers['x-gemini-api-key'] === 'string' ? req.headers['x-gemini-api-key'].trim() : '';
    const envKey = (process.env.GEMINI_API_KEY || '').trim();

    const effectiveApiKey = clientKey || headerKey || envKey;
    const mcp = new MCPServer(db);

    if (effectiveApiKey) {
      callGeminiWithMcp(effectiveApiKey, message, history, mcp)
        .then(geminiRes => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            success: true,
            text: geminiRes.text,
            toolCalls: geminiRes.toolCalls,
            model: geminiRes.model,
            liveGemini: true
          }));
        })
        .catch(async (err) => {
          console.warn('Erreur appel direct Gemini, bascule sur Copilot MCP autonome:', err.message);
          // Graceful fallback to autonomous MCP reasoning
          const fallbackRes = await runAutonomousMcpChat(message, mcp);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            success: true,
            text: fallbackRes.text,
            toolCalls: fallbackRes.toolCalls,
            model: fallbackRes.model,
            liveGemini: false,
            geminiError: err.message
          }));
        });
      return true;
    }

    // No API key provided: use autonomous Copilot MCP agent
    runAutonomousMcpChat(message, mcp)
      .then(autonomousRes => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          text: autonomousRes.text,
          toolCalls: autonomousRes.toolCalls,
          model: autonomousRes.model,
          liveGemini: false,
          keyNotice: 'Clé API Gemini non renseignée. Réponse générée par le moteur MCP autonome.'
        }));
      })
      .catch(err => {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message }));
      });

    return true;
  }

  return false;
}
