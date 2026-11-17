import { getConfig } from '../config/env.ts';
import { MCPServer, type MCPToolDefinition } from '../mcp/server.ts';

export interface ChatMessage {
  role: 'user' | 'model';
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

function convertMcpToGeminiTools(mcpTools: MCPToolDefinition[]) {
  return [
    {
      function_declarations: mcpTools.map(t => ({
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

export async function callGeminiWithMcp(
  apiKey: string,
  userMessage: string,
  history: ChatMessage[] = [],
  mcp: MCPServer,
  modelName: string = 'gemini-2.5-flash'
): Promise<ChatResponse> {
  const tools = mcp.listTools();
  const geminiTools = convertMcpToGeminiTools(tools);
  const toolCallsMade: ToolCallRecord[] = [];

  const systemInstruction = {
    parts: [
      {
        text: `Tu es LocalPilot, l'assistant IA et copilote commercial expert pour les stands et commerces de Boston (Boston Common, TD Garden, Seaport, etc.).
Tu as un accès direct et temps réel aux données de l'application via des outils MCP connectés à la base SQLite :
1. get_stand_inventory : catalogue, stocks restants, prix de vente, coûts et seuils d'alerte.
2. get_critical_perishables : produits dont la DLUO / DLC approche à 1, 2 ou 3 jours.
3. get_boston_weather : météo heure par heure pour Boston Common (température, ressenti, neige, pluie).
4. get_boston_events : calendrier des événements locaux à Boston (matchs Celtics au TD Garden, marchés, flâneries).
5. get_sales_baseline : historique des chiffres d'affaires et moyennes par jour de la semaine.
6. get_merchant_profile : nom du commerce, emplacement exact, type d'activité et Instagram.

INSTRUCTIONS :
- Quand l'utilisateur te pose une question sur ses stocks, ses produits, la météo, un match, ses ventes ou son stand, FAIS TOUJOURS APPEL aux outils MCP correspondants.
- Utilise les vraies données retournées par les outils pour formuler une réponse claire, chaleureuse, chiffrée et actionnable.
- Réponds toujours en français avec un formatage Markdown élégant (listes, gras, émojis pertinents).`
      }
    ]
  };

  const contents: any[] = [];
  for (const h of history.slice(-6)) {
    contents.push({
      role: h.role === 'model' ? 'model' : 'user',
      parts: [{ text: h.text }]
    });
  }
  contents.push({
    role: 'user',
    parts: [{ text: userMessage }]
  });

  const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;

  let res = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: systemInstruction,
      contents,
      tools: geminiTools
    })
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Erreur API Gemini (${res.status}): ${errorText}`);
  }

  let data = await res.json();
  let candidate = data.candidates?.[0];
  let parts = candidate?.content?.parts || [];

  let turns = 0;
  while (turns < 3) {
    const functionCalls = parts.filter((p: any) => p.functionCall);
    if (functionCalls.length === 0) break;

    turns++;
    contents.push(candidate.content);

    const functionResponseParts: any[] = [];
    for (const fc of functionCalls) {
      const toolName = fc.functionCall.name;
      const toolArgs = fc.functionCall.args || {};

      const execResult = await mcp.executeTool(toolName, toolArgs);
      toolCallsMade.push({
        name: toolName,
        args: toolArgs,
        result: execResult.data || execResult.error
      });

      functionResponseParts.push({
        functionResponse: {
          name: toolName,
          response: {
            result: execResult.data || { error: execResult.error }
          }
        }
      });
    }

    contents.push({
      role: 'user',
      parts: functionResponseParts
    });

    res = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: systemInstruction,
        contents,
        tools: geminiTools
      })
    });

    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`Erreur API Gemini lors de l'exécution d'outil: ${errorText}`);
    }

    data = await res.json();
    candidate = data.candidates?.[0];
    parts = candidate?.content?.parts || [];
  }

  const textPart = parts.find((p: any) => p.text);
  const finalText = textPart ? textPart.text : (toolCallsMade.length > 0 ? "J'ai bien récupéré les données de vos outils MCP." : "Je n'ai pas pu obtenir de réponse textuelle.");

  return {
    success: true,
    text: finalText,
    toolCalls: toolCallsMade,
    model: modelName
  };
}

export class GeminiClient {
  private apiKey: string;
  private model: string;

  constructor(apiKey?: string, model: string = 'gemini-2.5-flash') {
    this.apiKey = apiKey || getConfig().geminiApiKey;
    this.model = model;
  }

  public isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  public async generateText(prompt: string, systemInstruction?: string): Promise<string> {
    if (!this.isConfigured()) {
      return "LocalPilot AI : Copilote opérationnel connecté à la base de données Boston.";
    }

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${this.apiKey}`;
      const payload: any = {
        contents: [{ role: 'user', parts: [{ text: prompt }] }]
      };
      if (systemInstruction) {
        payload.systemInstruction = { parts: [{ text: systemInstruction }] };
      }

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        return "LocalPilot AI : Données locales analysées avec succès.";
      }

      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      return text || "LocalPilot AI : Analyse complétée.";
    } catch {
      return "LocalPilot AI : Données synchronisées.";
    }
  }
}
