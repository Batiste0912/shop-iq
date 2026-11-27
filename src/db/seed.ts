import { DatabaseSync } from 'node:sqlite';
import { getDatabase, initSchema } from './connection.ts';
import { seedAutonomousContext } from './autonomousBostonData.ts';

export function seedDatabase(db: DatabaseSync): void {
  // 1. Wipe all user and tenant tables so the database starts completely clean
  db.exec(`DELETE FROM sessions;`);
  db.exec(`DELETE FROM users;`);
  db.exec(`DELETE FROM merchants;`);
  db.exec(`DELETE FROM products;`);
  db.exec(`DELETE FROM daily_sales;`);
  db.exec(`DELETE FROM sales_history;`);

  // 2. Seed autonomous multi-day Boston weather and events only
  seedAutonomousContext(db);
}

// Standalone execution if run directly
if (import.meta.filename === process.argv[1]) {
  const db = getDatabase();
  initSchema(db);
  seedDatabase(db);
  console.log('Base de données initialisée avec météo/événements autonomes de Boston (sans données marchandes factices).');
}
