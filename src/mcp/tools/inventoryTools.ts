import { DatabaseSync } from 'node:sqlite';
import { getProducts } from '../../db/repositories.ts';

export function getStandInventory(db: DatabaseSync) {
  const products = getProducts(db);
  const totalValuation = products.reduce((acc, p) => acc + (p.stock * p.price), 0);
  const lowStock = products.filter(p => p.stock <= p.threshold);

  return {
    total_references: products.length,
    total_valuation_usd: Math.round(totalValuation * 100) / 100,
    low_stock_count: lowStock.length,
    products
  };
}

export function getCriticalPerishables(db: DatabaseSync, thresholdDays: number = 3) {
  const products = getProducts(db);
  const today = new Date('2026-11-16');

  const critical = products
    .filter(p => p.perishable && p.expiry_date)
    .map(p => {
      const exp = new Date(p.expiry_date!);
      const diffTime = exp.getTime() - today.getTime();
      const daysLeft = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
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
