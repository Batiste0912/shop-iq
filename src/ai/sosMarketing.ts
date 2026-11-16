import { MCPServer } from '../mcp/server.ts';

export interface SocialPost {
  account: string;
  location: string;
  caption: string;
  hashtags: string[];
  optimal_time: string;
  tone: string;
}

export class SosMarketingGenerator {
  private mcp: MCPServer;

  constructor(mcp: MCPServer) {
    this.mcp = mcp;
  }

  public async generatePost(tone: string = 'warm'): Promise<SocialPost> {
    const perishablesRes = await this.mcp.executeTool('get_critical_perishables', { threshold_days: 2 });
    const weatherRes = await this.mcp.executeTool('get_boston_weather', { date: '2026-11-16' });

    const criticalItems = perishablesRes.data?.critical_perishables || [];
    const starItem = criticalItems.length > 0 ? criticalItems[0].name : 'Chocolat Chaud Épicé au Sirop d\'Érable';

    if (tone === 'celtics') {
      return {
        account: 'boston_maple_coco',
        location: 'Boston Common Holiday Market',
        tone: 'celtics',
        optimal_time: '16:15',
        caption: `🏀 Match Night à Boston ! Qui est prêt à voir briller les @celtics ce soir ? ☘️\n\nSur le chemin du TD Garden, faites le plein d'énergie au Chalet #14 du Boston Common Holiday Market. Pour tout combo Chaud + Sablé commandé avant 19h, un biscuit Trèfle porte-bonheur est offert ! 💚\n\n#BleedGreen #CelticsGame #BostonFoodies #BostonCommon #HolidayMarket #LocalPilot`,
        hashtags: ['#BleedGreen', '#CelticsGame', '#BostonFoodies', '#BostonCommon', '#HolidayMarket']
      };
    }

    return {
      account: 'boston_maple_coco',
      location: 'Boston Common Holiday Market',
      tone: 'warm',
      optimal_time: '16:15',
      caption: `❄️ Les premiers flocons tombent sur le Boston Common ! Avant de vous geler en route pour encourager les @celtics au TD Garden ce soir, venez vous réchauffer au Chalet #14 ☕🔥\n\nNotre fameux ${starItem} coule à flots. Montrez ce post à Thomas au comptoir pour recevoir un mini-sablé cannelle offert avec votre tasse ! 🍪\n\n#BostonCommon #BostonHolidayMarket #BostonEats #CelticsNation #TDGarden #BostonWinter #LocalPilot`,
      hashtags: ['#BostonCommon', '#BostonHolidayMarket', '#BostonEats', '#CelticsNation', '#TDGarden', '#BostonWinter']
    };
  }
}
