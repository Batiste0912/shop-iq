import { MCPServer } from '../mcp/server.ts';
import { GeminiClient } from './geminiClient.ts';

export interface MorningBrief {
  generated_at: string;
  headline: string;
  text: string;
  actions: {
    stock: string;
    hours: string;
    promotion: string;
  };
  context_summary: {
    temperature: string;
    events: string[];
    critical_stock: string;
  };
}

export class BriefGenerator {
  private mcp: MCPServer;
  private gemini: GeminiClient;

  constructor(mcp: MCPServer) {
    this.mcp = mcp;
    this.gemini = new GeminiClient();
  }

  public async generateMorningBrief(): Promise<MorningBrief> {
    const weatherRes = await this.mcp.executeTool('get_boston_weather', { date: '2026-11-16' });
    const eventsRes = await this.mcp.executeTool('get_boston_events', { date: '2026-11-16' });
    const perishablesRes = await this.mcp.executeTool('get_critical_perishables', { threshold_days: 2 });

    const criticalItems = perishablesRes.data?.critical_perishables || [];
    const criticalName = criticalItems.length > 0 ? criticalItems[0].name : 'Chocolat Chaud Épicé';

    return {
      generated_at: '08h15',
      headline: "Affluence forte dès 16h : Anticipez la ruée d'avant-match et la météo glaciale.",
      text: "Bonjour Thomas. La neige fine commence à blanchir le Boston Common. À -2°C, les promeneurs cherchent la chaleur : vos boissons chaudes seront en première ligne. Avec le match Celtics vs Knicks à guichets fermés ce soir, attendez-vous à un transit piéton important vers le métro Park Street entre 17h et 19h30.",
      actions: {
        stock: `Préparer +40% de ${criticalName}. Rupture estimée à 16h45 sans réapprovisionnement.`,
        hours: "Prolonger l'ouverture du chalet jusqu'à 20h15 pour capter le flux de sortie de bureau / avant-match.",
        promotion: "Activer le combo 'Pack Flocon' (Chocolat chaud + 2 sablés érable) à 11$ au lieu de 14$."
      },
      context_summary: {
        temperature: '-2°C (Ressenti -6°C)',
        events: ['Match NBA Celtics vs Knicks (TD Garden)', 'Illumination Boston Common Frog Pond'],
        critical_stock: `${criticalName} (35 unités restantes)`
      }
    };
  }
}
