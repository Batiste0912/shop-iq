/**
 * ShopIQ - Onboarding View
 * Multi-step merchant identity and product initialization wizard aligned with ShopIQ tokens.
 */

export function renderOnboardingViewHtml(): string {
  return `
    <div id="onboarding-container" style="max-width: 56rem; margin: 0 auto; padding: 32px 16px;">
      <!-- Onboarding Header -->
      <div style="text-align: center; margin-bottom: 32px;">
        <div
          style="
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 56px;
            height: 56px;
            border-radius: var(--radius-md);
            background-color: var(--color-patine-tint);
            color: var(--color-patine-deep);
            margin-bottom: 16px;
            box-shadow: var(--shadow-xs);
          "
        >
          <svg width="28" height="28" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"/>
          </svg>
        </div>
        <h1 style="font-family: var(--font-display); font-size: 30px; font-weight: 400; color: var(--text-primary); margin: 0;">
          Bienvenue sur ShopIQ
        </h1>
        <p style="margin: 8px auto 0; font-size: 15px; color: var(--text-secondary); max-width: 36rem;">
          Configurez votre commerce pour activer votre copilote prédictif Boston. Renseignez votre emplacement et vos produits réels pour démarrer.
        </p>
      </div>

      <!-- Main Onboarding Form -->
      <form
        id="onboarding-form"
        class="card"
        style="background-color: var(--bg-surface); border: 1px solid var(--border-hairline); border-radius: var(--radius-xl); box-shadow: var(--shadow-card); overflow: hidden;"
      >
        <div class="awning-stripe"></div>

        <div style="padding: 28px 32px; display: flex; flex-direction: column; gap: 32px;">
          <!-- Step 1: Merchant Identity -->
          <div style="border-bottom: 1px solid var(--border-hairline); padding-bottom: 28px;">
            <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 20px;">
              <span
                style="
                  display: inline-flex;
                  align-items: center;
                  justify-content: center;
                  width: 28px;
                  height: 28px;
                  border-radius: 9999px;
                  background-color: var(--color-patine-deep);
                  color: #FFFFFF;
                  font-size: 12px;
                  font-weight: 700;
                "
              >1</span>
              <h2 style="font-family: var(--font-display); font-size: 20px; font-weight: 400; color: var(--text-primary); margin: 0;">
                Votre Commerce à Boston
              </h2>
            </div>

            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 18px;">
              <div>
                <label for="merchant-name" class="field-label">
                  Nom de l'enseigne / stand *
                </label>
                <input
                  type="text"
                  id="merchant-name"
                  name="merchantName"
                  required
                  placeholder="ex: Le Chalet Gourmand"
                  class="field-input"
                />
              </div>

              <div>
                <label for="merchant-location" class="field-label">
                  Emplacement à Boston *
                </label>
                <select
                  id="merchant-location"
                  name="merchantLocation"
                  required
                  class="field-select"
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
                <label for="merchant-category" class="field-label">
                  Activité commerciale *
                </label>
                <select
                  id="merchant-category"
                  name="merchantCategory"
                  required
                  class="field-select"
                >
                  <option value="Crêpes, Gaufres & Boissons Chaudes">Crêpes, Gaufres & Boissons Chaudes</option>
                  <option value="Café Artisanal & Pâtisseries">Café Artisanal & Pâtisseries</option>
                  <option value="Food Truck Street Food">Food Truck Street Food</option>
                  <option value="Soupes Chaudes & Paninis">Soupes Chaudes & Paninis</option>
                  <option value="Boutique & Cadeaux d'Hiver">Boutique & Cadeaux d'Hiver</option>
                </select>
              </div>

              <div>
                <label for="merchant-instagram" class="field-label">
                  Compte Instagram
                </label>
                <div style="position: relative;">
                  <span style="position: absolute; top: 50%; left: 12px; transform: translateY(-50%); color: var(--text-muted); font-size: 14px;">@</span>
                  <input
                    type="text"
                    id="merchant-instagram"
                    name="merchantInstagram"
                    placeholder="chaletgourmand_boston"
                    class="field-input"
                    style="padding-left: 30px;"
                  />
                </div>
              </div>
            </div>
          </div>

          <!-- Step 2: Real Products & Inventory -->
          <div style="border-bottom: 1px solid var(--border-hairline); padding-bottom: 28px;">
            <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; margin-bottom: 16px;">
              <div style="display: flex; align-items: center; gap: 12px;">
                <span
                  style="
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    width: 28px;
                    height: 28px;
                    border-radius: 9999px;
                    background-color: var(--color-patine-deep);
                    color: #FFFFFF;
                    font-size: 12px;
                    font-weight: 700;
                  "
                >2</span>
                <div>
                  <h2 style="font-family: var(--font-display); font-size: 20px; font-weight: 400; color: var(--text-primary); margin: 0;">
                    Vos Produits Réels &amp; DLUO
                  </h2>
                  <p style="font-size: 12.5px; color: var(--text-muted); margin: 2px 0 0;">
                    Ajoutez au moins un produit pour initialiser les prévisions de stock et de vente.
                  </p>
                </div>
              </div>
              <button
                type="button"
                id="add-product-btn"
                class="btn btn-secondary btn-sm"
                style="background-color: var(--color-patine-tint); color: var(--color-patine-deep); border-color: transparent;"
              >
                <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/>
                </svg>
                <span>Ajouter un produit</span>
              </button>
            </div>

            <!-- Products Table -->
            <div style="overflow-x: auto; border-radius: var(--radius-md); border: 1px solid var(--border-hairline);">
              <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 13.5px;">
                <thead style="background-color: var(--bg-subtle); font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted);">
                  <tr>
                    <th style="padding: 12px;">Nom Produit *</th>
                    <th style="padding: 12px; width: 96px;">Prix ($) *</th>
                    <th style="padding: 12px; width: 96px;">Coût ($)</th>
                    <th style="padding: 12px; width: 96px;">Stock *</th>
                    <th style="padding: 12px; width: 132px;">Périssable ?</th>
                    <th style="padding: 12px; width: 148px;">DLUO / Expiration</th>
                    <th style="padding: 12px; width: 52px; text-align: center;">Action</th>
                  </tr>
                </thead>
                <tbody id="products-table-body" style="background-color: var(--bg-surface);">
                  <!-- Pre-populated default first row that the user can adapt -->
                  <tr class="product-row" data-row-id="0" style="border-top: 1px solid var(--border-hairline);">
                    <td style="padding: 8px;">
                      <input type="text" class="prod-name field-input" style="padding: 7px 10px; font-size: 12.5px;" required placeholder="ex: Chocolat Chaud Valrhona" value="Chocolat Chaud Grand Cru">
                    </td>
                    <td style="padding: 8px;">
                      <input type="number" step="0.10" class="prod-price field-input" style="padding: 7px 10px; font-size: 12.5px;" required placeholder="5.50" value="5.50">
                    </td>
                    <td style="padding: 8px;">
                      <input type="number" step="0.10" class="prod-cost field-input" style="padding: 7px 10px; font-size: 12.5px;" placeholder="1.50" value="1.50">
                    </td>
                    <td style="padding: 8px;">
                      <input type="number" class="prod-stock field-input" style="padding: 7px 10px; font-size: 12.5px;" required placeholder="50" value="50">
                    </td>
                    <td style="padding: 8px;">
                      <label style="display: inline-flex; align-items: center; gap: 6px; cursor: pointer; font-size: 12px; color: var(--text-secondary);">
                        <input type="checkbox" class="prod-perishable" style="accent-color: var(--color-patine-deep);" checked>
                        <span>Oui (Lait/Frais)</span>
                      </label>
                    </td>
                    <td style="padding: 8px;">
                      <input type="date" class="prod-expiry field-input" style="padding: 7px 10px; font-size: 12.5px;" value="2026-11-20">
                    </td>
                    <td style="padding: 8px; text-align: center;">
                      <button type="button" class="remove-row-btn" style="background: transparent; border: 0; color: var(--text-muted); padding: 4px;" title="Supprimer">
                        <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- Submit & Notification -->
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; padding-top: 4px;">
            <div id="onboarding-error-msg" class="hidden" style="font-size: 12.5px; color: var(--color-brique); font-weight: 600;"></div>
            <div style="margin-left: auto;">
              <button
                type="submit"
                id="finish-onboarding-btn"
                class="btn btn-primary btn-lg"
              >
                <span>Accéder à mon espace ShopIQ</span>
                <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14 5l7 7m0 0l-7 7m7-7H3"/>
                </svg>
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  `;
}
