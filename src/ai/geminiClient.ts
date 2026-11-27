import { getConfig } from '../config/env.ts';
import { MCPServer, type MCPToolDefinition } from '../mcp/server.ts';

export type ChatLocale = 'fr' | 'en';

export interface ChatMessage {
  role: 'user' | 'model' | 'assistant' | 'system';
  text: string;
}

export interface ToolCallRecord {
  name: string;
  args: Record<string, any>;
  result: any;
}

export interface ChatResponse {
  success: boolean;
  text: string;
  toolCalls: ToolCallRecord[];
  model: string;
  error?: string;
}

/**
 * Checks whether an API key looks like a real, non-test key.
 */
export function isRealApiKey(key?: string): boolean {
  const trimmed = (key || '').trim();
  if (!trimmed || trimmed.length < 10) {
    return false;
  }
  if (/test-fake-key|test-gemini-key|placeholder|changeme|your[_-]?api[_-]?key/i.test(trimmed)) {
    return false;
  }
  return true;
}

/**
 * Builds the localized system prompt for LocalPilot AI with MCP tool guidance.
 */
export function buildSystemPrompt(locale: ChatLocale = 'fr'): string {
  if (locale === 'en') {
    return `You are LocalPilot AI, a knowledgeable, eloquent, and highly capable general-purpose conversational assistant for Boston street-market and local merchants.

CAPABILITIES & RESPONSE RULES:
1. You can answer ANY user question: general knowledge, science, history, software engineering, creative writing, strategic retail advice, math, open conversation, etc. Always be natural, courteous, accurate, and helpful.
2. You also have real-time access to the merchant stand's database and Boston city context via 7 MCP tools:
   - get_stand_inventory: full stand product catalog, real-time stock levels, selling prices, unit costs, and low-stock thresholds.
   - update_stand_inventory: updates stand product stock in the database (sales deduction via quantity_sold, relative adjustment via delta, or absolute level via new_stock).
   - get_critical_perishables: perishable items whose expiration / best-before date is imminent (1 to 3 days).
   - get_boston_weather: hour-by-hour Boston weather conditions and forecasts (Boston Common, etc.).
   - get_boston_events: Boston local events calendar (Celtics games at TD Garden, markets, festivals, etc.).
   - get_sales_baseline: historical baseline sales and average revenue by day of the week.
   - get_merchant_profile: merchant stand profile (store name, Boston location, activity category, Instagram handle).

MCP TOOL USAGE:
- Whenever the user asks about their stock, products, margins, Boston weather, local events, or stand performance, ALWAYS invoke the relevant MCP tools so your answer is grounded in their actual database records.
- Whenever the merchant mentions they sold X units or changed/restocked inventory (e.g. "I sold 5 waffles", "adjust stock by +10", "set stock to 12"), ALWAYS invoke update_stand_inventory right away, then clearly confirm the previous stock, the new stock, and whether a low-stock alert was triggered.
- If the question is general (e.g. "Who painted the Mona Lisa?", "Write a Python script", "How do I make crepes?"), answer directly without calling unnecessary MCP tools.
- Always respond strictly in English, using clear, well-structured Markdown (headings, bullet lists, bold key takeaways, and appropriate emojis).`;
  }

  return `Tu es LocalPilot AI, un assistant conversationnel généraliste, intelligent, éloquent et hautement capable, exactement comme Antigravity ou Google Gemini.

CAPACITÉS & RÈGLES DE RÉPONSE :
1. Tu es capable de répondre à TOUTE question de l'utilisateur : culture générale, sciences, histoire, programmation informatique, rédaction créative, conseils stratégiques, calculs, conversation libre, etc. Sois toujours naturel, courtois, précis et pertinent.
2. Tu as en plus un accès exclusif en temps réel aux données du stand et de la ville de Boston via 7 outils MCP :
   - get_stand_inventory : catalogue complet des produits, stocks restants en temps réel, prix de vente, coûts d'achat et seuils d'alerte.
   - update_stand_inventory : met à jour le stock d'un produit du stand en base de données (déduction d'une vente via quantity_sold, ajustement relatif via delta, ou stock absolu via new_stock).
   - get_critical_perishables : lots de produits dont la date limite (DLUO / péremption) est proche (1 à 3 jours).
   - get_boston_weather : conditions météorologiques et prévisions heure par heure à Boston (Boston Common, etc.).
   - get_boston_events : calendrier des événements locaux à Boston (matchs des Celtics au TD Garden, festivals, etc.).
   - get_sales_baseline : ventes de référence et chiffre d'affaires moyen selon le jour de la semaine.
   - get_merchant_profile : fiche du commerçant (nom de l'enseigne, adresse, emplacement exact, type d'activité).

UTILISATION DES OUTILS MCP :
- Si la question de l'utilisateur concerne ses stocks, ses produits, sa rentabilité, la météo à Boston, les événements locaux ou les performances de son stand, INVOQUE SYSTÉMATIQUEMENT les outils MCP appropriés pour baser ta réponse sur la réalité de sa base de données.
- Dès que le commerçant indique qu'il a vendu X unités ou modifié/réapprovisionné son stock (ex: « J'ai vendu 5 gaufres », « ajoute 10 au stock », « passe le stock à 12 »), INVOQUE SYSTÉMATIQUEMENT update_stand_inventory, puis confirme clairement le stock précédent, le nouveau stock et si une alerte de stock bas est déclenchée.
- Si la question est générale (ex: "Qui a peint La Joconde ?", "Écris un script Python", "Comment faire des crêpes ?", "Explique-moi la théorie de la relativité"), réponds directement et avec brio SANS appeler d'outils MCP inutiles.
- Réponds toujours en français, avec une mise en page Markdown claire et soignée (titres, listes à puces, mise en gras des points clés, émojis adaptés).`;
}

/**
 * Convertit les outils MCP en déclarations de fonctions compatibles Google Gemini REST API v1beta
 */
function convertMcpToGeminiTools(mcpTools: MCPToolDefinition[]) {
  return [
    {
      functionDeclarations: mcpTools.map(t => ({
        name: t.name,
        description: t.description,
        parameters: {
          type: 'OBJECT',
          properties: Object.fromEntries(
            Object.entries(t.inputSchema.properties || {}).map(([key, prop]: [string, any]) => [
              key,
              {
                type: (prop.type || 'string').toUpperCase(),
                description: prop.description || key
              }
            ])
          ),
          required: t.inputSchema.required || []
        }
      }))
    }
  ];
}

/**
 * Appel à l'API officielle Google Gemini avec Function Calling MCP
 */
export async function callGeminiWithMcp(
  apiKey: string,
  userMessage: string,
  history: ChatMessage[] = [],
  mcp: MCPServer,
  preferredModel: string = 'gemini-3-flash-preview',
  locale: ChatLocale = 'fr'
): Promise<ChatResponse> {
  const systemPrompt = buildSystemPrompt(locale);
  const tools = mcp.listTools();
  const geminiTools = convertMcpToGeminiTools(tools);
  const toolCallsMade: ToolCallRecord[] = [];

  // Modèles Gemini actifs et supportés par ordre de robustesse
  const candidateModels = [
    preferredModel,
    'gemini-3-flash-preview',
    'gemini-3.1-flash-lite',
    'gemini-3.1-flash-lite-preview',
    'gemini-flash-lite-latest',
    'gemini-3.8-flash',
    'gemini-flash-latest'
  ].filter((v, i, a) => a.indexOf(v) === i);

  // Construction de l'historique de conversation
  const contents: any[] = [];
  for (const h of history.slice(-8)) {
    contents.push({
      role: h.role === 'model' || h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: h.text }]
    });
  }
  contents.push({
    role: 'user',
    parts: [{ text: userMessage }]
  });

  let lastError: Error | null = null;

  for (const modelName of candidateModels) {
    try {
      const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;

      const requestBody: any = {
        systemInstruction: {
          parts: [{ text: systemPrompt }]
        },
        contents,
        tools: geminiTools
      };

      let res = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody)
      });

      if (!res.ok) {
        const errorText = await res.text();
        if (res.status === 404 || res.status === 503) {
          lastError = new Error(`Modèle ${modelName} indisponible [${res.status}]`);
          continue;
        }
        throw new Error(`Erreur API Gemini [${res.status}] : ${errorText}`);
      }

      let data = await res.json();
      let candidate = data.candidates?.[0];
      let parts = candidate?.content?.parts || [];

      // Boucle de Function Calling (jusqu'à 4 tours pour permettre les chaînes d'outils)
      let turns = 0;
      while (turns < 4) {
        const functionCalls = parts.filter((p: any) => p.functionCall);
        if (functionCalls.length === 0) break;

        turns++;
        contents.push(candidate.content);

        const functionResponseParts: any[] = [];
        for (const fc of functionCalls) {
          const toolName = fc.functionCall.name;
          const toolArgs = fc.functionCall.args || {};

          let execResult: any;
          try {
            execResult = await mcp.executeTool(toolName, toolArgs);
          } catch (e: any) {
            execResult = { error: e.message };
          }

          toolCallsMade.push({
            name: toolName,
            args: toolArgs,
            result: execResult.data || execResult.error
          });

          functionResponseParts.push({
            functionResponse: {
              name: toolName,
              response: {
                output: execResult.data || { error: execResult.error }
              }
            }
          });
        }

        contents.push({
          role: 'function',
          parts: functionResponseParts
        });

        res = await fetch(apiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: systemPrompt }]
            },
            contents,
            tools: geminiTools
          })
        });

        if (!res.ok) {
          const errorText = await res.text();
          throw new Error(`Erreur Gemini lors du retour d'outil [${res.status}] : ${errorText}`);
        }

        data = await res.json();
        candidate = data.candidates?.[0];
        parts = candidate?.content?.parts || [];
      }

      const textParts = parts.filter((p: any) => p.text).map((p: any) => p.text).join('\n\n');
      const fallbackWithTools = locale === 'en'
        ? 'I have retrieved and analyzed the data from your MCP tools.'
        : "J'ai bien récupéré et analysé les données de vos outils MCP.";
      const fallbackEmpty = locale === 'en'
        ? 'I was unable to generate a text response.'
        : "Je n'ai pas pu formuler de réponse textuelle.";

      const finalText = textParts.trim() || (toolCallsMade.length > 0 ? fallbackWithTools : fallbackEmpty);

      return {
        success: true,
        text: finalText,
        toolCalls: toolCallsMade,
        model: modelName
      };
    } catch (err: any) {
      lastError = err;
      if (err.message && err.message.includes('404')) {
        continue;
      }
      throw err;
    }
  }

  throw lastError || new Error(locale === 'en' ? 'Unable to get a response from Gemini API.' : "Impossible d'obtenir une réponse de l'API Gemini.");
}

/**
 * Support optionnel OpenAI / Groq (format compatible Chat Completions)
 */
export async function callOpenAiCompatibleWithMcp(
  apiKey: string,
  userMessage: string,
  history: ChatMessage[] = [],
  mcp: MCPServer,
  endpointUrl: string = 'https://api.openai.com/v1/chat/completions',
  modelName: string = 'gpt-4o-mini',
  locale: ChatLocale = 'fr'
): Promise<ChatResponse> {
  const systemPrompt = buildSystemPrompt(locale);
  const tools = mcp.listTools();
  const openAiTools = tools.map(t => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.inputSchema
    }
  }));

  const messages: any[] = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-8).map(h => ({
      role: h.role === 'model' ? 'assistant' : 'user',
      content: h.text
    })),
    { role: 'user', content: userMessage }
  ];

  const toolCallsMade: ToolCallRecord[] = [];

  let turns = 0;
  while (turns < 4) {
    turns++;
    const res = await fetch(endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: modelName,
        messages,
        tools: openAiTools,
        temperature: 0.7
      })
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Erreur API (${res.status}) : ${errText}`);
    }

    const data = await res.json();
    const choice = data.choices?.[0];
    const msg = choice?.message;

    if (!msg) throw new Error(locale === 'en' ? 'Empty API response.' : "Réponse vide de l'API.");

    messages.push(msg);

    if (!msg.tool_calls || msg.tool_calls.length === 0) {
      return {
        success: true,
        text: msg.content || (locale === 'en' ? 'Operation completed.' : 'Opération terminée.'),
        toolCalls: toolCallsMade,
        model: modelName
      };
    }

    for (const tc of msg.tool_calls) {
      const toolName = tc.function.name;
      let toolArgs: any = {};
      try {
        toolArgs = JSON.parse(tc.function.arguments || '{}');
      } catch {
        toolArgs = {};
      }

      let execResult: any;
      try {
        execResult = await mcp.executeTool(toolName, toolArgs);
      } catch (e: any) {
        execResult = { error: e.message };
      }

      toolCallsMade.push({
        name: toolName,
        args: toolArgs,
        result: execResult.data || execResult.error
      });

      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify(execResult.data || { error: execResult.error })
      });
    }
  }

  return {
    success: true,
    text: locale === 'en' ? 'Operation completed after running MCP tools.' : 'Opération terminée après exécution des outils MCP.',
    toolCalls: toolCallsMade,
    model: modelName
  };
}

export class GeminiClient {
  private apiKey: string;
  private model: string;

  constructor(apiKey?: string, model: string = 'gemini-2.0-flash') {
    this.apiKey = apiKey || getConfig().geminiApiKey;
    this.model = model;
  }

  public isConfigured(): boolean {
    const key = this.apiKey || getConfig().geminiApiKey;
    return isRealApiKey(key);
  }

  public async generateText(prompt: string, systemInstruction?: string): Promise<string> {
    const key = this.apiKey || getConfig().geminiApiKey;
    if (!isRealApiKey(key)) {
      return '';
    }

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${key}`;
      const payload: any = {
        contents: [{ role: 'user', parts: [{ text: prompt }] }]
      };
      if (systemInstruction) {
        payload.systemInstruction = { parts: [{ text: systemInstruction }] };
      }

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(4000)
      });

      if (!res.ok) {
        return '';
      }

      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      return typeof text === 'string' ? text : '';
    } catch {
      return '';
    }
  }
}
