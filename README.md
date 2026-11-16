# Boston Project (LocalPilot AI) — Maquette Visuelle MVP

Maquette interactive haute-fidélité conçue sans dépendances serveur complexes pour valider l'UX/UI et le périmètre fonctionnel strict du **Sprint MVP (14 jours)**.

---

## 🎨 Charte Graphique & Identité Visuelle Respectée

| Élément | Couleur | Hex | Usage dans la maquette |
| :--- | :--- | :--- | :--- |
| **Fond & Ambiance** | Pierre | `#EFE9DF` | Chaleureux, lisible, texture toile de tente / marché |
| **Textes & Navigation** | Marine | `#14213D` | Contraste professionnel, en-têtes, cartes |
| **CTA & Alertes IA** | Brique | `#B5412F` | Boutons d'action, alertes de rupture, onglet actif |
| **Secondaire & Badges**| Patine | `#5B8E7D` | Indicateurs de succès, validations, badges IA |
| **Typographie** | Sailors / Serif & Inter | `Cinzel` / `Playfair Display` + `Inter` | Identité historique Bostonienne et lisibilité maximale |

---

## 🧭 Périmètre Fonctionnel du MVP (Strictement Inclus)

1. **Le "Brief Matinal" (Dashboard IA) :**
   - Synthèse croisant météo de Boston en direct (-2°C, neige) et événements (matchs Celtics au TD Garden).
   - 3 recommandations concrètes et actionnables : stocks chauds, horaires d'ouverture adaptés, offre flash combo.
2. **Simulation de Scénarios (Menu interactif Démo Wahou) :**
   - Menu déroulant instantané permettant de basculer entre :
     - ❄️ *Grand Froid & Neige Légère*
     - 🌧️ *Pluie Verglaçante & Rafales*
     - 🏀 *Soirée Match Celtics au TD Garden*
     - ☀️ *Éclaircie Hivernale Douce*
   - Mise à jour en temps réel des KPIs prévisionnels (CA estimé, passage piéton, alertes de stock).
3. **Catalogue & Gestion des Stocks (Périssables & DLUO) :**
   - Vue globale du catalogue avec calcul en temps réel de la valeur marchande du stock et des marges.
   - Suivi strict des produits périssables avec indicateur visuel de DLUO / DLC (alertes automatiques J-1 / J-2).
   - Filtrage rapide par produits à consommer d'urgence ou stocks sous le seuil d'alerte.
   - Modal interactive pour créer un produit (nom, catégorie, prix, coût matière, stock, seuil et date de péremption).
   - Possibilité d'ajouter et de supprimer des références en direct avec mise à jour instantanée des indicateurs.
4. **Prévision des Ventes & Courbe Contextuelle :**
   - Visualisation graphique heure par heure montrant l'effet de pic (17h-19h).
5. **Saisie Quotidienne & Import CSV :**
   - Formulaire rapide en 30 secondes pour déclarer le CA de la journée.
   - Zone de glisser-déposer de fichiers CSV pour ingérer l'historique de ventes.
6. **Générateur "SOS Marketing" :**
   - Visualisation d'un smartphone avec le post Instagram rédigé par l'IA selon la météo et le surplus de stock.
   - Bouton de copie en 1 clic et sélecteur de ton (Chaleureux vs Fan des Celtics).
7. **Profil Exposant :**
   - Fiche stand du marchand (nom, marché de Boston, alertes et connexions de données locales).

---

## ❌ Fonctionnalités Rejetées (Volontairement Oubliées)

Conformément à la section 3 du fichier de cadrage :
- ❌ Pas de connexion directe Square ou Shopify
- ❌ Pas de module d'achat / commandes fournisseurs
- ❌ Pas de comparateur inter-saisons ou bilan annuel
- ❌ Pas de vue organisateur / gestion de rôles complexes
- ❌ Pas de sélecteur multilingue
- ❌ Pas de système de caisse physique / paiement en direct

---

## 🚀 Comment visualiser la maquette ?

Ouvrez simplement le fichier `index.html` dans votre navigateur :
- Directement avec votre navigateur préféré (Chrome, Safari, Firefox, Edge) ou via WebStorm (clic droit sur `index.html` > *Open in Browser*).
- Ou lancez un mini-serveur local :
  ```bash
  npx serve .
  # ou
  python3 -m http.server 3000
  ```
