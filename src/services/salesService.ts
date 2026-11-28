import { DatabaseSync } from 'node:sqlite';
import { parseSalesCSV, normalizeProductKey } from './csvParser.ts';
import {
  insertSalesHistoryBatch,
  addDailySale,
  getProducts,
  updateProductStock,
} from '../db/repositories.ts';
import type { DailySale, Product } from '../db/repositories.ts';

export interface StockUpdate {
  product_id: number;
  product_name: string;
  previous_stock: number;
  new_stock: number;
  quantity_deducted: number;
}

export interface ApplyImportedSalesResult {
  importedCount: number;
  appliedCount: number;
  stockUpdates: StockUpdate[];
  ignoredProducts: string[];
}

export interface ImportCSVDetailsResult {
  count: number;
  appliedCount: number;
  stockUpdates: StockUpdate[];
  ignoredProducts: string[];
}

/**
 * Matches imported sale records against the merchant's products and deducts
 * sold quantities (> 0) from real stock, flooring stock at 0.
 */
export function applyImportedSalesToStock(
  db: DatabaseSync,
  records: Array<{ product_name: string; quantity: number }>,
  merchantId?: string
): ApplyImportedSalesResult {
  const products = getProducts(db, merchantId);
  const productByKey = new Map<string, Product>();
  for (const product of products) {
    const key = normalizeProductKey(product.name);
    if (key && !productByKey.has(key)) {
      productByKey.set(key, product);
    }
  }

  const qtyByProductId = new Map<number, { product: Product; totalQty: number }>();
  const ignoredByKey = new Map<string, string>();

  for (const record of records) {
    const rawName = typeof record.product_name === 'string' ? record.product_name : '';
    const key = normalizeProductKey(rawName);
    const matched = key ? productByKey.get(key) : undefined;

    if (!matched || matched.id === undefined) {
      const trimmed = rawName.trim();
      if (trimmed && !ignoredByKey.has(key)) {
        ignoredByKey.set(key, trimmed);
      }
      continue;
    }

    const qty = Number(record.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      continue;
    }

    const existing = qtyByProductId.get(matched.id);
    if (existing) {
      existing.totalQty += qty;
    } else {
      qtyByProductId.set(matched.id, { product: matched, totalQty: qty });
    }
  }

  const stockUpdates: StockUpdate[] = [];
  for (const { product, totalQty } of qtyByProductId.values()) {
    const previousStock = product.stock;
    const updated = updateProductStock(
      db,
      product.id!,
      { delta: -totalQty },
      merchantId
    );
    const newStock = updated ? updated.stock : Math.max(0, Math.round(previousStock - totalQty));
    stockUpdates.push({
      product_id: product.id!,
      product_name: product.name,
      previous_stock: previousStock,
      new_stock: newStock,
      quantity_deducted: Math.max(0, previousStock - newStock),
    });
  }

  return {
    importedCount: records.length,
    appliedCount: stockUpdates.length,
    stockUpdates,
    ignoredProducts: Array.from(ignoredByKey.values()),
  };
}

export class SalesService {
  private db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  public importCSV(csvContent: string, merchantId?: string): number {
    return this.importCSVWithDetails(csvContent, merchantId).count;
  }

  public importCSVWithDetails(
    csvContent: string,
    merchantId?: string
  ): ImportCSVDetailsResult {
    const records = parseSalesCSV(csvContent);
    const count = insertSalesHistoryBatch(this.db, records, merchantId);
    const stockResult = applyImportedSalesToStock(this.db, records, merchantId);
    return {
      count,
      appliedCount: stockResult.appliedCount,
      stockUpdates: stockResult.stockUpdates,
      ignoredProducts: stockResult.ignoredProducts,
    };
  }

  public declareDailySale(saleData: Omit<DailySale, 'id'>): DailySale {
    return addDailySale(this.db, saleData);
  }
}
