import { MCPServer } from '../mcp/server.ts';
import type { ToolCallRecord } from './geminiClient.ts';

export async function runAutonomousMcpChat(
  userMessage: string,
  mcp: MCPServer
): Promise<{ text: string; toolCalls: ToolCallRecord[]; model: string }> {
  const q = userMessage.toLowerCase();
  const toolCalls: ToolCallRecord[] = [];

  // Determine which tools to invoke based on user intent
  const needsWeather = /m[ée]t[ée]o|temp[ée]rature|froid|neige|pluie|degr[ée]|climat|temps|hiver|vent|ressenti/.test(q);
  const needsEvents = /celtics|td garden|match|basket|[ée]v[ée]nement|event|affluence|foule|monde|soir|tremont|public|samedi/.test(q);
  const needsPerishables = /p[ée]rissable|dluo|dlc|expir|p[ée]remption|gaspill|jeter|perte|fra[iî]cheur|urgence/.test(q);
  const needsInventory = /stock|inventaire|catalogue|produit|marge|prix|co[uû]t|combien|quantit[ée]|rupture|seuil/.test(q);
  const needsBaseline = /vente|chiffre|ca|historique|r[ée]f[ée]rence|base|moyenne/.test(q);
  const needsProfile = /stand|profil|qui suis-je|enseigne|adresse|emplacement|instagram|boutique/.test(q);

  let weatherData: any = null;
  let eventsData: any = null;
  let perishablesData: any = null;
  let inventoryData: any = null;
  let baselineData: any = null;
  let profileData: any = null;

  // If general greeting or question without specific trigger, load a comprehensive snapshot
  const isGeneral = !needsWeather && !needsEvents && !needsPerishables && !needsInventory && !needsBaseline && !needsProfile;

  if (needsProfile || isGeneral) {
    const res = await mcp.executeTool('get_merchant_profile', {});
    profileData = res.data;
    toolCalls.push({ name: 'get_merchant_profile', args: {}, result: res.data });
  }

  if (needsInventory || isGeneral) {
    const res = await mcp.executeTool('get_stand_inventory', {});
    inventoryData = res.data;
    toolCalls.push({ name: 'get_stand_inventory', args: {}, result: res.data });
  }

  if (needsPerishables || isGeneral) {
    const res = await mcp.executeTool('get_critical_perishables', { threshold_days: 3, date: '2026-11-17' });
    perishablesData = res.data;
    toolCalls.push({ name: 'get_critical_perishables', args: { threshold_days: 3 }, result: res.data });
  }

  if (needsWeather || isGeneral) {
    const res = await mcp.executeTool('get_boston_weather', { date: '2026-11-17' });
    weatherData = res.data;
    toolCalls.push({ name: 'get_boston_weather', args: { date: '2026-11-17' }, result: res.data });
  }

  if (needsEvents || isGeneral) {
    const res = await mcp.executeTool('get_boston_events', { date: '2026-11-17' });
    eventsData = res.data;
    toolCalls.push({ name: 'get_boston_events', args: { date: '2026-11-17' }, result: res.data });
  }

  if (needsBaseline) {
    const res = await mcp.executeTool('get_sales_baseline', { day_of_week: 6 });
    baselineData = res.data;
    toolCalls.push({ name: 'get_sales_baseline', args: { day_of_week: 6 }, result: res.data });
  }

  // Synthesize answer based on executed tools
  const sections: string[] = [];

  const merchantName = profileData?.name || "votre stand";
  const merchantLoc = profileData?.location || "Boston";

  if (isGeneral) {
    sections.push(`👋 **Bonjour ! Voici un point de situation complet pour ${merchantName} (${merchantLoc}) :**\n`);
  }

  if (weatherData && weatherData.weather?.length > 0) {
    const w = weatherData.weather[0];
    const peakCold = weatherData.weather.reduce((prev: any, curr: any) => curr.temperature_c < prev.temperature_c ? curr : prev, w);
    sections.push(
      `❄️ **Météo Boston Common (17 nov.) :**\n` +
      `- Température actuelle : **${w.temperature_c > 0 ? `+${w.temperature_c}` : w.temperature_c}°C** (ressenti **${w.feels_like_c}°C**, ${w.condition}).\n` +
      `- Conditions : ${w.description || 'Froid hivernal'}. Le pic de froid est attendu en soirée (${peakCold.temperature_c}°C à ${peakCold.hour}h).\n` +
      `- *Impact commercial* : Forte demande à prévoir sur toutes les spécialités chaudes et réconfortantes.`
    );
  }

  if (eventsData && eventsData.events?.length > 0) {
    const evList = eventsData.events.map((e: any) => `• **${e.title}** (${e.time}) à *${e.location}* — Affluence attendue : **${e.expected_attendance?.toLocaleString() || 'Élevée'}** personnes`).join('\n');
    sections.push(
      `🏀 **Événements & Affluence locale :**\n` +
      `${evList}\n` +
      `- *Conseil Copilote* : Une vague importante de supporters passera vers 17h-19h avant le coup d'envoi. Préparez vos produits vedettes en accès rapide.`
    );
  }

  if (perishablesData) {
    const crit = perishablesData.critical_perishables || [];
    if (crit.length > 0) {
      const itemsList = crit.map((p: any) => `• **${p.name}** : stock restant de **${p.stock} unités** (DLUO: ${p.expiry_date || 'proche'}). Seuil critique : ${p.threshold}.`).join('\n');
      sections.push(
        `⚠️ **Alerte Fraîcheur & DLUO Courte (<= 3 jours) :**\n` +
        `${itemsList}\n` +
        `- *Action recommandée* : Activez une offre SOS Marketing ou un combo promotionnel dès cet après-midi pour écouler ce stock avant péremption.`
      );
    } else {
      sections.push(`✅ **Contrôle Périssables :** Aucun produit n'a de DLUO critique sur les 3 prochains jours. Votre stock est frais.`);
    }
  }

  if (inventoryData) {
    const totalRef = inventoryData.total_references || 0;
    const totalVal = inventoryData.total_value_inventory || 0;
    const prods = inventoryData.products || [];
    const lowStock = prods.filter((p: any) => p.stock <= p.threshold);

    let lowStockText = '';
    if (lowStock.length > 0) {
      lowStockText = `\n- 📉 **Stocks sous le seuil d'alerte** : ` + lowStock.map((p: any) => `${p.name} (${p.stock}/${p.threshold})`).join(', ');
    } else if (totalRef > 0) {
      lowStockText = `\n- 📦 **Niveau de stock** : Tous les produits sont actuellement au-dessus de leur seuil d'alerte.`;
    }

    if (totalRef > 0) {
      sections.push(
        `📦 **Inventaire & Valeur Marchande :**\n` +
        `- **${totalRef} référence(s) active(s)** pour une valeur marchande totale de **$${totalVal.toLocaleString()}** en rayon.${lowStockText}`
      );
    } else {
      sections.push(`📦 **Inventaire :** Votre catalogue est actuellement vide. Ajoutez vos produits dans l'onglet *Catalogue & Stocks* pour calibrer mes analyses.`);
    }
  }

  if (baselineData) {
    sections.push(
      `📊 **Référence Historique des Ventes (Samedi) :**\n` +
      `- Chiffre d'affaires moyen de référence : **$${Number(baselineData.baseline_revenue || 0).toLocaleString()}**.\n` +
      `- Nombre de transactions moyen : **${baselineData.baseline_transactions || 0}**.`
    );
  }

  if (profileData && (needsProfile || !isGeneral)) {
    sections.push(
      `🏪 **Fiche Exposant :**\n` +
      `- Enseigne : **${profileData.name || 'Non configuré'}**\n` +
      `- Emplacement : **${profileData.location || 'Boston'}**\n` +
      `- Activité : **${profileData.activity_type || 'Commerce'}**\n` +
      `- Instagram : **${profileData.instagram_handle || 'Non renseigné'}**`
    );
  }

  if (sections.length === 0) {
    sections.push("Je suis connecté à votre base de données via MCP. N'hésitez pas à me poser une question précise sur vos stocks, vos dates de péremption, la météo ou les événements de Boston !");
  }

  return {
    text: sections.join('\n\n'),
    toolCalls,
    model: 'copilot-mcp-autonomous'
  };
}
