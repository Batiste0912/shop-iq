import { renderOnboardingViewHtml } from './onboardingView.ts';
import type { AppStateData } from './appState.ts';

export function getActiveViewHtml(state: AppStateData): string {
  if (!state.onboardingCompleted || !state.merchant) {
    return renderOnboardingViewHtml();
  }

  const merchant = state.merchant;
  const products = state.products || [];
  const weather = state.weather || [];
  const events = state.events || [];

  // Calculate real inventory metrics
  const totalStock = products.reduce((acc, p) => acc + (p.stock || 0), 0);
  const lowStockCount = products.filter(p => (p.stock || 0) <= (p.threshold || 10)).length;
  const perishableCount = products.filter(p => p.perishable === 1).length;

  // Find most critical perishable product
  const criticalPerishable = products
    .filter(p => p.perishable === 1 && p.expiry_date)
    .sort((a, b) => (a.expiry_date || '').localeCompare(b.expiry_date || ''))[0] || products[0];

  // Autonomous weather summary
  const currentWeather = weather[0] || { temp_c: -2, condition: 'Froid Sec', icon: 'thermometer-snowflake' };
  const weatherPills = weather.slice(0, 8).map(w => `
    <div class="flex flex-col items-center p-2 rounded-xl bg-white/60 dark:bg-slate-800/60 border border-slate-200/50 dark:border-slate-700/50 min-w-[64px]">
      <span class="text-[11px] font-medium text-slate-500">${w.hour}h00</span>
      <span class="text-xs font-bold text-slate-800 dark:text-slate-200 my-1">${w.temp_c > 0 ? `+${w.temp_c}` : w.temp_c}°C</span>
      <span class="text-[10px] text-slate-600 dark:text-slate-400 truncate max-w-[60px]">${w.condition.split(' ')[0]}</span>
    </div>
  `).join('');

  // Autonomous events summary
  const eventsList = events.slice(0, 3).map(e => `
    <div class="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70">
      <div class="flex items-center gap-2.5">
        <span class="w-2 h-2 rounded-full bg-indigo-500"></span>
        <div>
          <p class="text-xs font-semibold text-slate-900 dark:text-white">${e.name}</p>
          <p class="text-[11px] text-slate-500">${e.time} · ${e.location || 'Boston'}</p>
        </div>
      </div>
      <span class="px-2 py-0.5 rounded-full text-[10px] font-medium bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
        ${e.impact || 'Affluence accrue'}
      </span>
    </div>
  `).join('') || `<p class="text-xs text-slate-500 italic">Aucun grand événement majeur programmé aujourd'hui.</p>`;

  // Products table rows
  const productsRows = products.map(p => {
    const isLow = (p.stock || 0) <= (p.threshold || 10);
    const hasDluo = p.perishable === 1 && p.expiry_date;
    return `
      <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition">
        <td class="p-3 font-semibold text-slate-900 dark:text-white">
          <div class="flex items-center gap-2">
            <span>${p.name}</span>
            ${p.perishable === 1 ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-900/50">Périssable</span>` : ''}
          </div>
        </td>
        <td class="p-3 text-slate-600 dark:text-slate-400 font-mono text-xs">${p.category}</td>
        <td class="p-3 font-semibold text-slate-900 dark:text-white font-mono">$${Number(p.price).toFixed(2)}</td>
        <td class="p-3 text-slate-500 font-mono text-xs">$${Number(p.cost).toFixed(2)}</td>
        <td class="p-3">
          <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${isLow ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 ring-1 ring-rose-500/20' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'}">
            ${p.stock} unités
          </span>
        </td>
        <td class="p-3 text-xs">
          ${hasDluo 
            ? `<span class="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-300"><svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>${p.expiry_date}</span>`
            : `<span class="text-slate-400">Non applicable</span>`}
        </td>
      </tr>
    `;
  }).join('') || `<tr><td colspan="6" class="p-6 text-center text-xs text-slate-500">Aucun produit configuré.</td></tr>`;

  return `
    <div id="real-dashboard-view" class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      
      <!-- Merchant Identity Banner -->
      <div class="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
        <div class="flex items-center gap-4">
          <div class="flex items-center justify-center w-14 h-14 rounded-2xl bg-indigo-600 text-white font-bold text-xl shadow-md">
            ${merchant.name.charAt(0).toUpperCase()}
          </div>
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <h1 id="merchant-display-name" class="text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                ${merchant.name}
              </h1>
              <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                100% Réel & Autonome
              </span>
            </div>
            <p class="text-xs text-slate-500 mt-1 flex items-center gap-2 flex-wrap">
              <span class="inline-flex items-center gap-1">
                <svg class="w-3.5 h-3.5 text-indigo-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
                <b class="text-slate-700 dark:text-slate-300">${merchant.location}</b>
              </span>
              <span>•</span>
              <span>${merchant.activity_type}</span>
              ${merchant.instagram_handle ? `<span>•</span><span class="text-indigo-600 font-mono">${merchant.instagram_handle}</span>` : ''}
            </p>
          </div>
        </div>

        <div class="flex items-center gap-3">
          <button id="reconfigure-btn" class="px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer">
            Reconfigurer l'enseigne
          </button>
        </div>
      </div>

      <!-- Autonomous Boston Live Context Card -->
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <!-- Weather Card -->
        <div class="lg:col-span-2 p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between">
          <div>
            <div class="flex items-center justify-between mb-4">
              <div class="flex items-center gap-2">
                <div class="w-8 h-8 rounded-lg bg-sky-100 text-sky-600 dark:bg-sky-950 dark:text-sky-400 flex items-center justify-center">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 15a4 4 0 004 4h9a5 5 0 10-.1-9.999 5.002 5.002 0 00-9.78 2.096A4.001 4.001 0 003 15z"/></svg>
                </div>
                <h3 class="text-sm font-bold text-slate-900 dark:text-white">Météo Boston Hivernale (Autonome BDD)</h3>
              </div>
              <span class="text-xs text-slate-500 font-mono">14 jours simulés</span>
            </div>
            <div class="flex items-center gap-4 mb-5">
              <span class="text-4xl font-extrabold text-slate-900 dark:text-white">
                ${currentWeather.temp_c > 0 ? `+${currentWeather.temp_c}` : currentWeather.temp_c}°C
              </span>
              <div>
                <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">${currentWeather.condition}</p>
                <p class="text-xs text-slate-500">Conditions froides typiques de Boston Common en novembre.</p>
              </div>
            </div>
          </div>
          <div class="flex gap-2 overflow-x-auto pb-1">
            ${weatherPills}
          </div>
        </div>

        <!-- Events Card -->
        <div class="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div class="flex items-center justify-between mb-4">
            <div class="flex items-center gap-2">
              <div class="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400 flex items-center justify-center">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
              </div>
              <h3 class="text-sm font-bold text-slate-900 dark:text-white">Événements Boston</h3>
            </div>
          </div>
          <div class="space-y-3">
            ${eventsList}
          </div>
        </div>
      </div>

      <!-- Copilot Predictive Insights Grid -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
        <!-- Morning Brief Card -->
        <div class="p-6 rounded-2xl bg-gradient-to-br from-indigo-900 to-slate-900 text-white shadow-md relative overflow-hidden">
          <div class="flex items-center justify-between mb-4">
            <div class="flex items-center gap-2">
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-indigo-500/30 text-indigo-200 border border-indigo-400/30">
                Copilote IA Gemini
              </span>
              <h3 class="text-sm font-bold">Brief Matinal Personnalisé</h3>
            </div>
          </div>
          <div id="morning-brief-content" class="space-y-3 text-xs text-indigo-100 leading-relaxed">
            <p>
              Bonjour <b>${merchant.name}</b> ! Ce matin à <b>${merchant.location}</b>, la température avoisine les <b>${currentWeather.temp_c}°C</b> avec <b>${currentWeather.condition.toLowerCase()}</b>.
            </p>
            <p class="p-3 rounded-xl bg-white/10 border border-white/10">
              💡 <b>Focus DLUO & Stock :</b> Surveillez en priorité votre <b>${criticalPerishable ? criticalPerishable.name : 'stock périssable'}</b>
              ${criticalPerishable && criticalPerishable.expiry_date ? ` (date limite : <b>${criticalPerishable.expiry_date}</b>)` : ''}.
              Préparez un volume adapté à la météo hivernale.
            </p>
          </div>
        </div>

        <!-- SOS Marketing Card -->
        <div class="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between">
          <div>
            <div class="flex items-center justify-between mb-4">
              <div class="flex items-center gap-2">
                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300 border border-rose-200 dark:border-rose-900">
                  SOS Marketing
                </span>
                <h3 class="text-sm font-bold text-slate-900 dark:text-white">Post Flash Réseaux Sociaux</h3>
              </div>
              <button id="copy-post-btn" class="text-xs text-indigo-600 dark:text-indigo-400 font-semibold hover:underline">
                Copier le texte
              </button>
            </div>
            <div class="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60 text-xs text-slate-700 dark:text-slate-300 font-mono leading-relaxed">
              ❄️ Froid polaire à ${merchant.location} ! Réchauffez-vous chez ${merchant.name} avec notre ${criticalPerishable ? criticalPerishable.name : 'spécialité'} chaude préparée minute. Mentionnez ce post pour -10% jusqu'à 15h ! ☕🔥 #BostonWinter #${merchant.location.replace(/[^a-zA-Z]/g, '')}
            </div>
          </div>
          <p class="text-[11px] text-slate-400 mt-3">Généré sur mesure pour booster vos ventes d'heures creuses.</p>
        </div>
      </div>

      <!-- Real Products Inventory Management -->
      <div class="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h3 class="text-lg font-bold text-slate-900 dark:text-white">Inventaire Réel & Suivi DLUO</h3>
            <p class="text-xs text-slate-500">Données issues directement de votre base de données SQLite locale.</p>
          </div>
          <div class="flex items-center gap-3">
            <span class="text-xs text-slate-500">
              Total : <b class="text-slate-900 dark:text-white">${totalStock}</b> unités (${lowStockCount} alertes stock)
            </span>
          </div>
        </div>

        <div class="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table class="w-full text-left text-xs">
            <thead class="bg-slate-50 dark:bg-slate-800/50 uppercase font-semibold text-slate-500">
              <tr>
                <th class="p-3">Produit</th>
                <th class="p-3">Catégorie</th>
                <th class="p-3">Prix</th>
                <th class="p-3">Coût</th>
                <th class="p-3">Stock Actuel</th>
                <th class="p-3">DLUO / Expiration</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
              ${productsRows}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  `;
}
