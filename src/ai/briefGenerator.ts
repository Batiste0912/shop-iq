import { MCPServer } from '../mcp/server.ts';
import { GeminiClient } from './geminiClient.ts';
import { localizeBostonEvent } from '../db/autonomousBostonData.ts';

export type BriefLocale = 'fr' | 'en';

export interface MorningBrief {
  language: BriefLocale;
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

const WEATHER_LABELS: Record<string, { fr: string; en: string }> = {
  snow: { fr: 'Neige', en: 'Snow' },
  cold: { fr: 'Froid sec', en: 'Cold' },
  clear: { fr: 'Dégagé', en: 'Clear' },
  rain: { fr: 'Pluie froide', en: 'Cold Rain' },
};

const CROSS_LANG_GUARD: Record<BriefLocale, string[]> = {
  en: [
    'affluence attendue',
    "bonjour à l'équipe",
    'priorité dluo',
    'maintenir un service',
    'mettre en avant une offre',
    'activité normale',
    "pas d'événement",
    'aucun produit',
  ],
  fr: [
    'good morning',
    'expected footfall',
    'expiry priority',
    'maintain service',
    'promote an offer',
    'normal activity',
    'no critical stock',
  ],
};

function localizeCondition(rawCondition: string | undefined, locale: BriefLocale): string {
  const key = (rawCondition || '').trim().toLowerCase();
  if (key && WEATHER_LABELS[key]) {
    return WEATHER_LABELS[key][locale];
  }
  if (rawCondition && rawCondition.trim().length > 0) {
    return rawCondition.trim();
  }
  return locale === 'en' ? 'Cold & Snow' : 'Froid & Neige';
}

function parseGeminiBriefJson(
  rawText: string,
  locale: BriefLocale,
  requiredRefs: string[]
): { headline: string; text: string; actions: { stock: string; hours: string; promotion: string } } | null {
  if (!rawText || !rawText.trim()) return null;

  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed: any;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return null;
  }

  if (
    !parsed ||
    typeof parsed.headline !== 'string' ||
    typeof parsed.text !== 'string' ||
    !parsed.actions ||
    typeof parsed.actions.stock !== 'string' ||
    typeof parsed.actions.hours !== 'string' ||
    typeof parsed.actions.promotion !== 'string'
  ) {
    return null;
  }

  const fields = [
    parsed.headline.trim(),
    parsed.text.trim(),
    parsed.actions.stock.trim(),
    parsed.actions.hours.trim(),
    parsed.actions.promotion.trim(),
  ];
  if (fields.some(f => f.length === 0)) {
    return null;
  }

  const combined = fields.join(' ').toLowerCase();
  for (const forbidden of CROSS_LANG_GUARD[locale]) {
    if (combined.includes(forbidden)) {
      return null;
    }
  }

  if (requiredRefs.length > 0 && !requiredRefs.some(ref => combined.includes(ref.toLowerCase()))) {
    return null;
  }

  return {
    headline: parsed.headline.trim(),
    text: parsed.text.trim(),
    actions: {
      stock: parsed.actions.stock.trim(),
      hours: parsed.actions.hours.trim(),
      promotion: parsed.actions.promotion.trim(),
    },
  };
}

export class BriefGenerator {
  private mcp: MCPServer;
  private gemini: GeminiClient;

  constructor(mcp: MCPServer) {
    this.mcp = mcp;
    this.gemini = new GeminiClient();
  }

  public async generateMorningBrief(
    date: string = '2026-11-17',
    locale: BriefLocale = 'fr'
  ): Promise<MorningBrief> {
    const lang: BriefLocale = locale === 'en' ? 'en' : 'fr';

    const [merchantRes, weatherRes, eventsRes, perishablesRes, inventoryRes] = await Promise.all([
      this.mcp.executeTool('get_merchant_profile', {}),
      this.mcp.executeTool('get_boston_weather', { date }),
      this.mcp.executeTool('get_boston_events', { date }),
      this.mcp.executeTool('get_critical_perishables', { threshold_days: 3 }),
      this.mcp.executeTool('get_stand_inventory', {}),
    ]);

    const rawMerchant =
      merchantRes.success && merchantRes.data && merchantRes.data.name ? merchantRes.data : null;
    const merchant =
      rawMerchant ||
      (lang === 'en'
        ? {
            name: 'My Local Stand',
            location: 'Boston Common',
            activity_type: 'Local Food & Retail',
          }
        : {
            name: 'Mon Commerce',
            location: 'Boston Common',
            activity_type: 'Commerce de bouche',
          });

    const criticalItems = perishablesRes.data?.critical_perishables || [];
    const inventoryItems = inventoryRes.data?.products || inventoryRes.data?.items || [];
    const featuredProduct =
      criticalItems.length > 0
        ? criticalItems[0]
        : inventoryItems.length > 0
          ? inventoryItems[0]
          : null;

    const weatherEntries = weatherRes.data?.weather || weatherRes.data?.forecast || [];
    const firstWeather = weatherEntries[0];
    const tempVal =
      firstWeather?.temperature_c ??
      firstWeather?.temp_c ??
      weatherRes.data?.average_temp_c ??
      -2;
    const condLabel = localizeCondition(firstWeather?.condition, lang);
    const tempStr = `${tempVal > 0 ? `+${tempVal}` : tempVal}°C (${condLabel})`;

    const eventNames: string[] = (eventsRes.data?.events || []).map((e: any) => {
      const rawTitle = e.title || e.name || (lang === 'en' ? 'Local event' : 'Événement local');
      return localizeBostonEvent({ ...e, title: rawTitle }, lang).title;
    });

    const deterministicBrief = this.buildDeterministicBrief({
      lang,
      merchant,
      featuredProduct,
      tempStr,
      eventNames,
    });

    if (this.gemini.isConfigured()) {
      const requiredRefs = [merchant.name, merchant.location, featuredProduct?.name].filter(
        (v): v is string => typeof v === 'string' && v.trim().length > 0
      );
      const sysInstruction =
        lang === 'en'
          ? 'You are LocalPilot AI. Reply strictly in English. Return ONLY valid JSON with keys: headline, text, actions { stock, hours, promotion }. Never use French words.'
          : 'Tu es LocalPilot AI. Réponds strictement en français. Retourne UNIQUEMENT du JSON valide avec les clés : headline, text, actions { stock, hours, promotion }. N’utilise aucun mot anglais.';

      const prompt =
        lang === 'en'
          ? `Generate a concise morning brief in English for merchant "${merchant.name}" at "${merchant.location}" (${merchant.activity_type || 'Stand'}). Date: ${date}. Weather: ${tempStr}. Events: ${eventNames.join(', ') || 'None'}. Priority product: ${featuredProduct ? `${featuredProduct.name} (${featuredProduct.stock} units${featuredProduct.expiry_date ? `, best before ${featuredProduct.expiry_date}` : ''})` : 'None'}.`
          : `Génère un brief matinal concis en français pour le commerce "${merchant.name}" à "${merchant.location}" (${merchant.activity_type || 'Stand'}). Date : ${date}. Météo : ${tempStr}. Événements : ${eventNames.join(', ') || 'Aucun'}. Produit prioritaire : ${featuredProduct ? `${featuredProduct.name} (${featuredProduct.stock} unités${featuredProduct.expiry_date ? `, DLUO ${featuredProduct.expiry_date}` : ''})` : 'Aucun'}.`;

      const aiText = await this.gemini.generateText(prompt, sysInstruction);
      const parsedAi = parseGeminiBriefJson(aiText, lang, requiredRefs);
      if (parsedAi) {
        return {
          ...deterministicBrief,
          headline: parsedAi.headline,
          text: parsedAi.text,
          actions: parsedAi.actions,
        };
      }
    }

    return deterministicBrief;
  }

  private buildDeterministicBrief(params: {
    lang: BriefLocale;
    merchant: { name: string; location: string };
    featuredProduct: any | null;
    tempStr: string;
    eventNames: string[];
  }): MorningBrief {
    const { lang, merchant, featuredProduct, tempStr, eventNames } = params;

    if (lang === 'en') {
      const criticalName = featuredProduct ? featuredProduct.name : 'your fresh stock';
      const criticalExpiry = featuredProduct?.expiry_date
        ? ` (Best before: ${featuredProduct.expiry_date})`
        : '';
      const criticalStockNum = featuredProduct ? `${featuredProduct.stock} units` : 'standard stock';

      const headline = `Expected footfall at ${merchant.location}: Prepare for winter weather and local demand.`;
      const eventsSentence =
        eventNames.length > 0 ? ` Notable local events today: ${eventNames.join(', ')}.` : '';
      const text = `Good morning ${merchant.name} team. This morning in ${merchant.location}, expect winter conditions around ${tempStr}. Customers will be looking for comforting items.${eventsSentence}`;

      return {
        language: 'en',
        generated_at: '08:15 AM',
        headline,
        text,
        actions: {
          stock: `Expiry priority: monitor ${criticalName}${criticalExpiry}. Adjust morning prep quantities accordingly.`,
          hours: `Maintain service continuity at ${merchant.location} to capture peak foot-traffic windows.`,
          promotion: `Promote an offer featuring ${criticalName} to accelerate daily sell-through.`,
        },
        context_summary: {
          temperature: tempStr,
          events: eventNames.length > 0 ? eventNames : ['Normal activity in Boston'],
          critical_stock: featuredProduct
            ? `${criticalName} (${criticalStockNum}${criticalExpiry})`
            : 'No critical stock',
        },
      };
    }

    const criticalName = featuredProduct ? featuredProduct.name : 'votre stock frais';
    const criticalExpiry = featuredProduct?.expiry_date
      ? ` (DLUO : ${featuredProduct.expiry_date})`
      : '';
    const criticalStockNum = featuredProduct ? `${featuredProduct.stock} unités` : 'stock standard';

    const headline = `Affluence attendue à ${merchant.location} : Anticipez la demande et la météo hivernale.`;
    const eventsSentence =
      eventNames.length > 0 ? ` Événement notable aujourd'hui : ${eventNames.join(', ')}.` : '';
    const text = `Bonjour à l'équipe de ${merchant.name}. Ce matin à ${merchant.location}, les conditions sont hivernales avec ${tempStr}. Vos clients chercheront des produits réconfortants.${eventsSentence}`;

    return {
      language: 'fr',
      generated_at: '08h15',
      headline,
      text,
      actions: {
        stock: `Priorité DLUO : surveiller ${criticalName}${criticalExpiry}. Ajustez les préparations du matin.`,
        hours: `Maintenir un service continu sur ${merchant.location} pour capter les flux d'heures de pointe.`,
        promotion: `Mettre en avant une offre combo incluant ${criticalName} pour dynamiser l'écoulement.`,
      },
      context_summary: {
        temperature: tempStr,
        events: eventNames.length > 0 ? eventNames : ['Activité normale sur Boston'],
        critical_stock: featuredProduct
          ? `${criticalName} (${criticalStockNum}${criticalExpiry})`
          : 'Aucun produit critique',
      },
    };
  }
}
