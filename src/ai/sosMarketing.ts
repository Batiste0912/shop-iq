import { MCPServer } from '../mcp/server.ts';
import { localizeBostonEvent } from '../db/autonomousBostonData.ts';

export type SosLocale = 'fr' | 'en';

export interface SocialPost {
  language: SosLocale;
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

  public async generatePost(
    tone: string = 'warm',
    date: string = '2026-11-17',
    locale: SosLocale = 'fr'
  ): Promise<SocialPost> {
    const lang: SosLocale = locale === 'en' ? 'en' : 'fr';

    const [merchantRes, perishablesRes, inventoryRes, , eventsRes] = await Promise.all([
      this.mcp.executeTool('get_merchant_profile', {}),
      this.mcp.executeTool('get_critical_perishables', { threshold_days: 3 }),
      this.mcp.executeTool('get_stand_inventory', {}),
      this.mcp.executeTool('get_boston_weather', { date }),
      this.mcp.executeTool('get_boston_events', { date }),
    ]);

    const rawMerchant =
      merchantRes.success && merchantRes.data && merchantRes.data.name ? merchantRes.data : null;
    const merchant =
      rawMerchant ||
      (lang === 'en'
        ? {
            name: 'My Local Stand',
            location: 'Boston Common',
            instagram_handle: '@localpilot_merchant',
          }
        : {
            name: 'Mon Commerce Local',
            location: 'Boston Common',
            instagram_handle: '@localpilot_merchant',
          });

    const criticalItems = perishablesRes.data?.critical_perishables || [];
    const inventoryItems = inventoryRes.data?.products || inventoryRes.data?.items || [];
    const starItem =
      criticalItems.length > 0
        ? criticalItems[0].name
        : inventoryItems.length > 0
          ? inventoryItems[0].name
          : lang === 'en'
            ? 'our daily specials'
            : 'nos spécialités du jour';

    const account =
      merchant.instagram_handle ||
      `@${merchant.name.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    const locationTag = merchant.location.replace(/[^a-zA-Z0-9]/g, '') || 'Boston';
    const brandTag = merchant.name.replace(/[^a-zA-Z0-9]/g, '') || 'LocalStand';

    const localizedEvents = (eventsRes.data?.events || []).map((e: any) => {
      const rawTitle = e.title || e.name || '';
      return localizeBostonEvent({ ...e, title: rawTitle }, lang);
    });
    const featuredEventTitle =
      localizedEvents.find((e: any) => typeof e.title === 'string' && e.title.trim().length > 0)?.title ?? null;

    if (tone === 'celtics' || tone === 'event') {
      const hashtags = ['#BostonEats', '#CelticsNation', `#${locationTag}`, '#BostonWinter', '#LocalPilot'];
      const eventLineEn = featuredEventTitle
        ? `Heading out for ${featuredEventTitle}?`
        : 'Heading out for the festivities?';
      const eventLineFr = featuredEventTitle
        ? `En route pour ${featuredEventTitle},`
        : 'En route pour les festivités,';
      const caption =
        lang === 'en'
          ? `🏀 Game day in Boston! ${eventLineEn} Make a delicious stop at ${merchant.name} (${merchant.location})! ☘️\n\nCome enjoy our ${starItem}, freshly made to fuel your night. Show this post at the counter for an exclusive perk! 💚\n\n${hashtags.join(' ')}`
          : `🏀 Match & Sortie à Boston ! ${eventLineFr} faites un arrêt gourmand chez ${merchant.name} (${merchant.location}) ! ☘️\n\nVenez déguster notre ${starItem} préparé avec passion pour vous donner de l'énergie. Montrez ce post au comptoir pour un avantage exclusif ! 💚\n\n${hashtags.join(' ')}`;

      return {
        language: lang,
        account,
        location: merchant.location,
        tone: 'celtics',
        optimal_time: '16:15',
        caption,
        hashtags,
      };
    }

    const hashtags = ['#BostonFoodies', '#BostonWinter', `#${locationTag}`, `#${brandTag}`, '#LocalPilot'];
    const warmEventNoteEn = featuredEventTitle ? ` Stopping by around ${featuredEventTitle}?` : '';
    const warmEventNoteFr = featuredEventTitle ? ` De passage pour ${featuredEventTitle} ?` : '';
    const caption =
      lang === 'en'
        ? `❄️ Winter chill in Boston! Warm up at ${merchant.name} in ${merchant.location} ☕🔥\n\nOur fresh ${starItem} is ready to brighten your afternoon.${warmEventNoteEn} Stop by during your break and treat yourself!\n\n${hashtags.join(' ')}`
        : `❄️ Froid d'hiver sur Boston ! Réchauffez-vous chez ${merchant.name} à ${merchant.location} ☕🔥\n\nNotre savoureux ${starItem} est prêt pour vous réconforter.${warmEventNoteFr} Profitez de votre pause pour nous rendre visite !\n\n${hashtags.join(' ')}`;

    return {
      language: lang,
      account,
      location: merchant.location,
      tone: 'warm',
      optimal_time: '14:30',
      caption,
      hashtags: ['#BostonFoodies', '#BostonWinter', `#${locationTag}`, '#LocalPilot'],
    };
  }
}
