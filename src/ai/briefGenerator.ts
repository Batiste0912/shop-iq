import { MCPServer } from '../mcp/server.ts';
import { GeminiClient } from './geminiClient.ts';
import { getMerchant } from '../db/repositories.ts';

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

  public async generateMorningBrief(date: string = '2026-11-16'): Promise<MorningBrief> {
    const merchant = getMerchant(this.mcp.getDb()) || {
      name: 'Mon Commerce',
      location: 'Boston Common',
      activity_type: 'Commerce de bouche'
    };

    const weatherRes = await this.mcp.executeTool('get_boston_weather', { date });
    const eventsRes = await this.mcp.executeTool('get_boston_events', { date });
    const perishablesRes = await this.mcp.executeTool('get_critical_perishables', { threshold_days: 3 });

    const criticalItems = perishablesRes.data?.critical_perishables || [];
    const criticalProduct = criticalItems.length > 0 ? criticalItems[0] : null;

    const weatherForecast = weatherRes.data?.forecast || [];
    const tempStr = weatherForecast.length > 0
      ? `${weatherForecast[0].temp_c > 0 ? `+${weatherForecast[0].temp_c}` : weatherForecast[0].temp_c}°C (${weatherForecast[0].condition})`
      : '-2°C (Froid & Neige)';

    const eventNames = (eventsRes.data?.events || []).map((e: any) => e.title || e.name || 'Événement local');

    const criticalName = criticalProduct ? criticalProduct.name : 'votre stock frais';
    const criticalExpiry = criticalProduct?.expiry_date ? ` (DLUO : ${criticalProduct.expiry_date})` : '';
    const criticalStockNum = criticalProduct ? `${criticalProduct.stock} unités` : 'stock standard';

    const headline = `Affluence attendue à ${merchant.location} : Anticipez la demande et la météo hivernale.`;
    const text = `Bonjour à l'équipe de ${merchant.name}. Ce matin à ${merchant.location}, les conditions sont hivernales avec ${tempStr}. Vos clients chercheront des produits réconfortants. ${eventNames.length > 0 ? `Événement notable aujourd'hui : ${eventNames.join(', ')}.` : ''}`;

    return {
      generated_at: '08h15',
      headline,
      text,
      actions: {
        stock: `Priorité DLUO : surveiller ${criticalName}${criticalExpiry}. Ajustez les préparations du matin.`,
        hours: `Maintenir un service continu sur ${merchant.location} pour capter les flux d'heures de pointe.`,
        promotion: `Mettre en avant une offre combo incluant ${criticalName} pour dynamiser l'écoulement.`
      },
      context_summary: {
        temperature: tempStr,
        events: eventNames.length > 0 ? eventNames : ['Activité normale sur Boston'],
        critical_stock: `${criticalName} (${criticalStockNum}${criticalExpiry})`
      }
    };
  }
}
