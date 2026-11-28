import { DatabaseSync } from 'node:sqlite';
import { getProducts, updateProductStock, type Product } from '../../db/repositories.ts';

export interface UpdateStandInventoryArgs {
  product_name?: string;
  product_id?: number | string;
  quantity_sold?: number;
  delta?: number;
  new_stock?: number;
}

export interface UpdateStandInventoryResult {
  product: Product;
  previous_stock: number;
  new_stock: number;
  delta_applied: number;
  quantity_sold: number;
  low_stock_alert: boolean;
  message: string;
}

function normalizeProductName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function formatAvailableProducts(products: Product[]): string {
  if (products.length === 0) {
    return 'aucun produit enregistré sur ce stand';
  }
  return products.map((p) => p.name).join(', ');
}

export function updateStandInventory(
  db: DatabaseSync,
  args: UpdateStandInventoryArgs = {},
  merchantId?: string
): UpdateStandInventoryResult {
  const products = getProducts(db, merchantId);
  const availableList = formatAvailableProducts(products);

  const hasProductId =
    args.product_id !== undefined &&
    args.product_id !== null &&
    String(args.product_id).trim() !== '';
  const hasProductName =
    typeof args.product_name === 'string' && args.product_name.trim().length > 0;

  if (!hasProductId && !hasProductName) {
    throw new Error(
      `Identifiant produit manquant (product_id ou product_name requis). Produits disponibles : ${availableList}`
    );
  }

  let product: Product | undefined;

  if (hasProductId) {
    const rawId = args.product_id!;
    const numericId = Number(rawId);
    product = products.find((p) =>
      Number.isFinite(numericId) ? p.id === numericId : String(p.id) === String(rawId).trim()
    );
  }

  if (!product && hasProductName) {
    const targetName = normalizeProductName(args.product_name!);
    product = products.find((p) => normalizeProductName(p.name) === targetName);
  }

  if (!product || product.id === undefined) {
    const queryLabel = hasProductName
      ? `"${args.product_name!.trim()}"`
      : `#${String(args.product_id)}`;
    throw new Error(
      `Produit ${queryLabel} introuvable dans le catalogue de ce stand. Produits disponibles : ${availableList}`
    );
  }

  let updatePayload: { delta?: number; stock?: number };

  if (args.quantity_sold !== undefined) {
    if (
      typeof args.quantity_sold !== 'number' ||
      !Number.isFinite(args.quantity_sold) ||
      args.quantity_sold <= 0
    ) {
      throw new Error(
        'Le paramètre quantity_sold doit être un nombre fini strictement positif (> 0).'
      );
    }
    updatePayload = { delta: -Math.round(args.quantity_sold) };
  } else if (args.delta !== undefined) {
    if (typeof args.delta !== 'number' || !Number.isFinite(args.delta)) {
      throw new Error('Le paramètre delta doit être un nombre fini.');
    }
    updatePayload = { delta: Math.round(args.delta) };
  } else if (args.new_stock !== undefined) {
    if (
      typeof args.new_stock !== 'number' ||
      !Number.isFinite(args.new_stock) ||
      args.new_stock < 0
    ) {
      throw new Error('Le paramètre new_stock doit être un nombre fini supérieur ou égal à 0.');
    }
    updatePayload = { stock: Math.round(args.new_stock) };
  } else {
    throw new Error(
      'Opération de mise à jour manquante : fournissez quantity_sold (> 0), delta ou new_stock (>= 0).'
    );
  }

  const previousStock = product.stock;
  const updated = updateProductStock(db, product.id, updatePayload, merchantId);
  if (!updated) {
    throw new Error(
      `Impossible de mettre à jour le produit "${product.name}" dans le périmètre du stand.`
    );
  }

  const deltaApplied = updated.stock - previousStock;
  const effectiveQuantitySold = deltaApplied < 0 ? -deltaApplied : 0;
  const lowStockAlert = updated.stock <= updated.threshold;
  const deltaFormatted = deltaApplied >= 0 ? `+${deltaApplied}` : `${deltaApplied}`;

  const message =
    `Stock de "${updated.name}" mis à jour : ${previousStock} → ${updated.stock} (${deltaFormatted}).` +
    (lowStockAlert
      ? ` Alerte stock bas déclenchée (seuil : ${updated.threshold}).`
      : '');

  return {
    product: updated,
    previous_stock: previousStock,
    new_stock: updated.stock,
    delta_applied: deltaApplied,
    quantity_sold: effectiveQuantitySold,
    low_stock_alert: lowStockAlert,
    message,
  };
}

export function getStandInventory(db: DatabaseSync, merchantId?: string) {
  const products = getProducts(db, merchantId);
  const totalValuation = products.reduce((acc, p) => acc + (p.stock * p.price), 0);
  const lowStock = products.filter(p => p.stock <= p.threshold);

  return {
    total_references: products.length,
    total_valuation_usd: Math.round(totalValuation * 100) / 100,
    low_stock_count: lowStock.length,
    products
  };
}

export function getCriticalPerishables(
  db: DatabaseSync,
  thresholdDays: number = 3,
  referenceDate?: string,
  merchantId?: string
) {
  const products = getProducts(db, merchantId);
  const now = referenceDate ? new Date(referenceDate + 'T12:00:00') : new Date();
  const todayAtNoon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);

  const critical = products
    .filter(p => p.perishable && p.expiry_date)
    .map(p => {
      const parts = p.expiry_date!.split('-').map(Number);
      const exp = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
      const diffTime = exp.getTime() - todayAtNoon.getTime();
      const daysLeft = Math.round(diffTime / (1000 * 60 * 60 * 24));
      return { ...p, days_left: daysLeft };
    })
    .filter(p => p.days_left <= thresholdDays)
    .sort((a, b) => a.days_left - b.days_left);

  return {
    threshold_days: thresholdDays,
    critical_count: critical.length,
    critical_perishables: critical
  };
}
