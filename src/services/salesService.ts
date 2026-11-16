import { DatabaseSync } from 'node:sqlite';
import { parseSalesCSV } from './csvParser.ts';
import { insertSalesHistoryBatch, addDailySale } from '../db/repositories.ts';
import type { DailySale } from '../db/repositories.ts';

export class SalesService {
  private db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  public importCSV(csvContent: string): number {
    const records = parseSalesCSV(csvContent);
    return insertSalesHistoryBatch(this.db, records);
  }

  public declareDailySale(saleData: Omit<DailySale, 'id'>): DailySale {
    return addDailySale(this.db, saleData);
  }
}
