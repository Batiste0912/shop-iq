import { MCPServer } from '../mcp/server.ts';
import { getMerchant } from '../db/repositories.ts';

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

  public async generatePost(tone: string = 'warm', date: string = '2026-11-16'): Promise<SocialPost> {
    const merchant = getMerchant(this.mcp.getDb()) || {
      name: 'Mon Commerce Local',
      location: 'Boston Common',
      instagram_handle: '@localpilot_merchant'
    };

    const perishablesRes = await this.mcp.executeTool('get_critical_perishables', { threshold_days: 3 });
    const weatherRes = await this.mcp.executeTool('get_boston_weather', { date });
    const eventsRes = await this.mcp.executeTool('get_boston_events', { date });

    const criticalItems = perishablesRes.data?.critical_perishables || [];
    const starItem = criticalItems.length > 0 ? criticalItems[0].name : 'nos spécialités du jour';

    const account = merchant.instagram_handle || `@${merchant.name.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    const locationTag = merchant.location.replace(/[^a-zA-Z0-9]/g, '');

    if (tone === 'celtics' || tone === 'event') {
      return {
        account,
        location: merchant.location,
        tone: 'celtics',
        optimal_time: '16:15',
        caption: `🏀 Match & Sortie à Boston ! En route pour les festivités, faites un arrêt gourmand chez ${merchant.name} (${merchant.location}) ! ☘️\n\nVenez déguster notre ${starItem} préparé avec passion pour vous donner de l'énergie. Montrez ce post au comptoir pour un avantage exclusif ! 💚\n\n#BostonEats #CelticsNation #${locationTag} #BostonWinter #LocalPilot`,
        hashtags: ['#BostonEats', '#CelticsNation', `#${locationTag}`, '#BostonWinter', '#LocalPilot']
      };
    }

    return {
      account,
      location: merchant.location,
      tone: 'warm',
      optimal_time: '14:30',
      caption: `❄️ Froid d'hiver sur Boston ! Réchauffez-vous chez ${merchant.name} à ${merchant.location} ☕🔥\n\nNotre savoureux ${starItem} est prêt pour vous réconforter. Profitez de votre pause pour nous rendre visite !\n\n#BostonFoodies #BostonWinter #${locationTag} #${merchant.name.replace(/[^a-zA-Z0-9]/g, '')} #LocalPilot`,
      hashtags: ['#BostonFoodies', '#BostonWinter', `#${locationTag}`, '#LocalPilot']
    };
  }
}
