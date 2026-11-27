import { DatabaseSync } from 'node:sqlite';
import { getDatabase, initSchema } from '../db/connection.ts';
import { seedDatabase } from '../db/seed.ts';
import { getStandInventory, getCriticalPerishables, updateStandInventory } from './tools/inventoryTools.ts';
import { getBostonWeatherTool, getBostonEventsTool } from './tools/contextTools.ts';
import { getSalesBaselineTool } from './tools/salesTools.ts';
import { getMerchant, getMerchantById } from '../db/repositories.ts';

export interface MCPToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: string;
    properties: Record<string, any>;
    required?: string[];
  };
}

export class MCPServer {
  private db: DatabaseSync;
  private merchantId?: string;

  constructor(dbOrPath?: string | DatabaseSync, merchantId?: string) {
    if (dbOrPath && typeof dbOrPath === 'object' && 'exec' in dbOrPath) {
      this.db = dbOrPath as DatabaseSync;
    } else {
      this.db = getDatabase(dbOrPath as string | undefined);
      initSchema(this.db);
      if (dbOrPath === ':memory:') {
        seedDatabase(this.db);
      }
    }
    this.merchantId = merchantId;
  }

  public getDb(): DatabaseSync {
    return this.db;
  }

  public getMerchantId(): string | undefined {
    return this.merchantId;
  }

  public listTools(): MCPToolDefinition[] {
    return [
      {
        name: 'get_stand_inventory',
        description: 'Récupère le catalogue complet des produits du stand, niveaux de stock et valorisation marchande.',
        inputSchema: {
          type: 'object',
          properties: {
            stand_id: { type: 'string', description: 'Identifiant du stand (optionnel)' }
          }
        }
      },
      {
        name: 'get_critical_perishables',
        description: 'Détecte les produits périssables dont la DLUO/DLC arrive à échéance imminente.',
        inputSchema: {
          type: 'object',
          properties: {
            threshold_days: { type: 'number', description: 'Seuil en jours (ex: 2 ou 3 jours)', default: 3 }
          }
        }
      },
      {
        name: 'get_boston_weather',
        description: 'Consulte les prévisions météo heure par heure pour Boston Common (température, froid, précipitations).',
        inputSchema: {
          type: 'object',
          properties: {
            date: { type: 'string', description: 'Date au format YYYY-MM-DD' }
          }
        }
      },
      {
        name: 'get_boston_events',
        description: 'Consulte le calendrier des événements de Boston (matchs Celtics au TD Garden, affluence marché).',
        inputSchema: {
          type: 'object',
          properties: {
            date: { type: 'string', description: 'Date au format YYYY-MM-DD' }
          }
        }
      },
      {
        name: 'get_sales_baseline',
        description: 'Calcule le chiffre d\'affaires de référence historique pour un jour de la semaine donné.',
        inputSchema: {
          type: 'object',
          properties: {
            day_of_week: { type: 'number', description: 'Jour de la semaine (0 = Dimanche, 6 = Samedi)', default: 6 }
          }
        }
      },
      {
        name: 'get_merchant_profile',
        description: 'Consulte l\'identité et la configuration du stand exposant (nom, adresse Boston, catégorie d\'activité, compte Instagram).',
        inputSchema: {
          type: 'object',
          properties: {}
        }
      },
      {
        name: 'update_stand_inventory',
        description: 'Met à jour le stock d\'un produit du stand (vente d\'unités via quantity_sold, variation relative via delta, ou stock absolu via new_stock) et persiste en base de données.',
        inputSchema: {
          type: 'object',
          properties: {
            product_name: { type: 'string', description: 'Nom du produit à mettre à jour (insensible à la casse et aux accents)' },
            product_id: { type: 'number', description: 'Identifiant numérique du produit (optionnel si product_name est fourni)' },
            quantity_sold: { type: 'number', description: 'Quantité vendue à déduire du stock (nombre strictement positif)' },
            delta: { type: 'number', description: 'Ajustement relatif du stock (positif pour réapprovisionnement, négatif pour retrait)' },
            new_stock: { type: 'number', description: 'Nouveau niveau de stock absolu (>= 0)' }
          }
        }
      }
    ];
  }

  public async executeTool(name: string, args: Record<string, any> = {}): Promise<{ success: boolean; data?: any; error?: string }> {
    try {
      switch (name) {
        case 'get_merchant_profile': {
          const merchant = this.merchantId !== undefined
            ? getMerchantById(this.db, this.merchantId)
            : getMerchant(this.db);
          return { success: true, data: merchant || { message: 'Aucun profil de stand configuré pour le moment' } };
        }

        case 'get_stand_inventory':
          return { success: true, data: getStandInventory(this.db, this.merchantId) };

        case 'update_stand_inventory':
          return { success: true, data: updateStandInventory(this.db, args, this.merchantId) };

        case 'get_critical_perishables':
          return { success: true, data: getCriticalPerishables(this.db, args.threshold_days ?? 3, args.reference_date || args.date, this.merchantId) };

        case 'get_boston_weather':
          return { success: true, data: getBostonWeatherTool(this.db, args.date) };

        case 'get_boston_events':
          return { success: true, data: getBostonEventsTool(this.db, args.date) };

        case 'get_sales_baseline':
          return { success: true, data: getSalesBaselineTool(this.db, args.day_of_week ?? 6, this.merchantId) };

        default:
          return { success: false, error: `Outil inconnu : ${name}` };
      }
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }
}
