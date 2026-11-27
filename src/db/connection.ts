import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function getDatabase(dbPath?: string): DatabaseSync {
  const targetPath = dbPath || process.env.DATABASE_URL || './data/boston.db';

  if (targetPath !== ':memory:') {
    const dir = path.dirname(path.resolve(targetPath));
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA foreign_keys = ON;');
  return db;
}

function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!columns.some((col) => col.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

export function initSchema(db: DatabaseSync): void {
  db.exec('PRAGMA foreign_keys = ON;');
  const schemaPath = path.resolve(import.meta.dirname, 'schema.sql');
  const schemaSQL = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schemaSQL);

  // Idempotent migrations for pre-existing tables
  ensureColumn(db, 'merchants', 'onboarding_completed', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'merchants', 'owner_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'merchants', 'user_id', 'TEXT');

  ensureColumn(db, 'products', 'merchant_id', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'daily_sales', 'merchant_id', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'sales_history', 'merchant_id', "TEXT NOT NULL DEFAULT ''");

  // Create indexes after column migrations
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_merchants_user_id ON merchants(user_id) WHERE user_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_products_merchant_id ON products(merchant_id);
    CREATE INDEX IF NOT EXISTS idx_daily_sales_merchant_id ON daily_sales(merchant_id);
    CREATE INDEX IF NOT EXISTS idx_sales_history_merchant_id ON sales_history(merchant_id);
  `);
}
