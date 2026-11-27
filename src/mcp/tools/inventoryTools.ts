import { DatabaseSync } from 'node:sqlite';
import { getProducts } from '../../db/repositories.ts';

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
