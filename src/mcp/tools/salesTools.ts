import { DatabaseSync } from 'node:sqlite';
import { getSalesHistory } from '../../db/repositories.ts';

export function getSalesBaselineTool(db: DatabaseSync, dayOfWeek: number = 6) {
  const history = getSalesHistory(db);
  const matched = history.filter(h => h.day_of_week === dayOfWeek);

  const totalRevenue = matched.reduce((acc, h) => acc + h.revenue, 0);
  const avgRev = matched.length > 0 ? Math.round((totalRevenue / matched.length) * 100) / 100 : 1080;

  return {
    day_of_week: dayOfWeek,
    records_analyzed: matched.length,
    average_revenue: avgRev,
    baseline_sales: matched
  };
}
