/**
 * LocalPilot AI - Onboarding View
 * Multi-step merchant identity and product initialization wizard.
 */

export function renderOnboardingViewHtml(): string {
  return `
    <div id="onboarding-container" class="max-w-4xl mx-auto px-4 py-8">
      <!-- Onboarding Header -->
      <div class="text-center mb-8">
        <div class="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-indigo-600/10 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-400 mb-4 ring-8 ring-indigo-500/5">
          <svg class="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"/>
          </svg>
        </div>
        <h1 class="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
          Bienvenue sur LocalPilot AI
        </h1>
        <p class="mt-2 text-base text-slate-600 dark:text-slate-400 max-w-xl mx-auto">
          Configurez votre commerce pour activer votre copilote prédictif Boston. Renseignez votre emplacement et vos produits réels pour démarrer.
        </p>
      </div>

      <!-- Main Onboarding Form -->
      <form id="onboarding-form" class="space-y-8 bg-white dark:bg-slate-900 rounded-2xl p-6 sm:p-8 shadow-sm border border-slate-200 dark:border-slate-800">
        <!-- Step 1: Merchant Identity -->
        <div class="border-b border-slate-200 dark:border-slate-800 pb-8">
          <div class="flex items-center gap-3 mb-5">
            <span class="flex items-center justify-center w-7 h-7 rounded-full bg-indigo-600 text-white text-xs font-bold">1</span>
            <h2 class="text-lg font-bold text-slate-900 dark:text-white">Votre Commerce à Boston</h2>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label for="merchant-name" class="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-2">
                Nom de l'enseigne / stand *
              </label>
              <input
                type="text"
                id="merchant-name"
                name="merchantName"
                required
                placeholder="ex: Le Chalet Gourmand"
                class="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label for="merchant-location" class="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-2">
                Emplacement à Boston *
              </label>
              <select
                id="merchant-location"
                name="merchantLocation"
                required
                class="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              >
                <option value="Boston Common - Tremont St">Boston Common - Tremont St</option>
                <option value="Faneuil Hall Marketplace">Faneuil Hall Marketplace</option>
                <option value="Newbury Street - Back Bay">Newbury Street - Back Bay</option>
                <option value="Seaport Boulevard">Seaport Boulevard</option>
                <option value="Beacon Hill - Charles St">Beacon Hill - Charles St</option>
                <option value="Harvard Square (Cambridge)">Harvard Square (Cambridge)</option>
                <option value="TD Garden - Causeway St">TD Garden - Causeway St</option>
              </select>
            </div>

            <div>
              <label for="merchant-category" class="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-2">
                Activité commerciale *
              </label>
              <select
                id="merchant-category"
                name="merchantCategory"
                required
                class="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              >
                <option value="Crêpes, Gaufres & Boissons Chaudes">Crêpes, Gaufres & Boissons Chaudes</option>
                <option value="Café Artisanal & Pâtisseries">Café Artisanal & Pâtisseries</option>
                <option value="Food Truck Street Food">Food Truck Street Food</option>
                <option value="Soupes Chaudes & Paninis">Soupes Chaudes & Paninis</option>
                <option value="Boutique & Cadeaux d'Hiver">Boutique & Cadeaux d'Hiver</option>
              </select>
            </div>

            <div>
              <label for="merchant-instagram" class="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-2">
                Compte Instagram
              </label>
              <div class="relative">
                <span class="absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-400 text-sm">@</span>
                <input
                  type="text"
                  id="merchant-instagram"
                  name="merchantInstagram"
                  placeholder="chaletgourmand_boston"
                  class="w-full pl-8 pr-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- Step 2: Real Products & Inventory -->
        <div class="border-b border-slate-200 dark:border-slate-800 pb-8">
          <div class="flex items-center justify-between mb-4">
            <div class="flex items-center gap-3">
              <span class="flex items-center justify-center w-7 h-7 rounded-full bg-indigo-600 text-white text-xs font-bold">2</span>
              <div>
                <h2 class="text-lg font-bold text-slate-900 dark:text-white">Vos Produits Réels & DLUO</h2>
                <p class="text-xs text-slate-500">Ajoutez au moins un produit pour initialiser les prévisions de stock et de vente.</p>
              </div>
            </div>
            <button
              type="button"
              id="add-product-btn"
              class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-900/30 dark:text-indigo-300 dark:hover:bg-indigo-900/50 transition"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/>
              </svg>
              Ajouter un produit
            </button>
          </div>

          <!-- Products Table -->
          <div class="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table class="w-full text-left text-sm">
              <thead class="bg-slate-50 dark:bg-slate-800/50 text-xs uppercase font-semibold text-slate-500">
                <tr>
                  <th class="p-3">Nom Produit *</th>
                  <th class="p-3 w-24">Prix ($) *</th>
                  <th class="p-3 w-24">Coût ($)</th>
                  <th class="p-3 w-24">Stock *</th>
                  <th class="p-3 w-32">Périssable ?</th>
                  <th class="p-3 w-36">DLUO / Expiration</th>
                  <th class="p-3 w-12 text-center">Action</th>
                </tr>
              </thead>
              <tbody id="products-table-body" class="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                <!-- Pre-populated default first row that the user can adapt -->
                <tr class="product-row" data-row-id="0">
                  <td class="p-2">
                    <input type="text" class="prod-name w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" required placeholder="ex: Chocolat Chaud Valrhona" value="Chocolat Chaud Grand Cru">
                  </td>
                  <td class="p-2">
                    <input type="number" step="0.10" class="prod-price w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" required placeholder="5.50" value="5.50">
                  </td>
                  <td class="p-2">
                    <input type="number" step="0.10" class="prod-cost w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" placeholder="1.50" value="1.50">
                  </td>
                  <td class="p-2">
                    <input type="number" class="prod-stock w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" required placeholder="50" value="50">
                  </td>
                  <td class="p-2">
                    <label class="inline-flex items-center gap-1.5 cursor-pointer text-xs">
                      <input type="checkbox" class="prod-perishable rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" checked>
                      <span>Oui (Lait/Frais)</span>
                    </label>
                  </td>
                  <td class="p-2">
                    <input type="date" class="prod-expiry w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" value="2026-11-20">
                  </td>
                  <td class="p-2 text-center">
                    <button type="button" class="remove-row-btn text-slate-400 hover:text-rose-500 transition" title="Supprimer">
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- Submit & Notification -->
        <div class="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2">
          <div id="onboarding-error-msg" class="text-xs text-rose-500 font-medium hidden"></div>
          <div class="w-full sm:w-auto ml-auto">
            <button
              type="submit"
              id="finish-onboarding-btn"
              class="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm shadow-sm transition hover:shadow-md cursor-pointer"
            >
              <span>Accéder à mon LocalPilot AI</span>
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14 5l7 7m0 0l-7 7m7-7H3"/>
              </svg>
            </button>
          </div>
        </div>
      </form>
    </div>
  `;
}
