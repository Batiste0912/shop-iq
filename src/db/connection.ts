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

export function initSchema(db: DatabaseSync): void {
  const schemaPath = path.resolve(import.meta.dirname, 'schema.sql');
  const schemaSQL = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schemaSQL);

  // Migration safeguard for existing tables created before onboarding_completed column
  try {
    db.exec(`ALTER TABLE merchants ADD COLUMN onboarding_completed INTEGER NOT NULL DEFAULT 0;`);
  } catch {
    // Column already exists, ignore
  }

  // Migration safeguard for existing tables created before owner_name column
  try {
    db.exec(`ALTER TABLE merchants ADD COLUMN owner_name TEXT NOT NULL DEFAULT '';`);
  } catch {
    // Column already exists, ignore
  }
}
