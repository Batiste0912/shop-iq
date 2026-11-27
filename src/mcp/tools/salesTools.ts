import { DatabaseSync } from 'node:sqlite';
import { getSalesHistory } from '../../db/repositories.ts';

export function getSalesBaselineTool(db: DatabaseSync, dayOfWeek: number = 6, merchantId?: string) {
  const history = getSalesHistory(db, merchantId);
  const matched = history.filter(h => h.day_of_week === dayOfWeek);

  // Group by date to get daily total revenue
  const dailyTotals = new Map<string, number>();
  for (const h of matched) {
    dailyTotals.set(h.date, (dailyTotals.get(h.date) || 0) + h.revenue);
  }

  const totals = Array.from(dailyTotals.values());
  const avgRev = totals.length > 0
    ? Math.round((totals.reduce((a, b) => a + b, 0) / totals.length) * 100) / 100
    : 0;

  return {
    day_of_week: dayOfWeek,
    dates_count: totals.length,
    records_analyzed: matched.length,
    average_revenue: avgRev,
    baseline_sales: matched
  };
}
