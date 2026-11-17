import { DatabaseSync } from 'node:sqlite';
import { getDatabase, initSchema } from './connection.ts';
import { seedAutonomousContext } from './autonomousBostonData.ts';

export function seedDatabase(db: DatabaseSync, withDefaultMerchant: boolean = false): void {
  // 1. Seed autonomous multi-day Boston weather and events
  seedAutonomousContext(db);

  // 2. Clear products and merchants for a clean real setup
  db.exec(`DELETE FROM merchants;`);
  db.exec(`DELETE FROM products;`);
  db.exec(`DELETE FROM daily_sales;`);

  if (withDefaultMerchant) {
    const insertMerchant = db.prepare(`
      INSERT INTO merchants (id, name, location, activity_type, instagram_handle, notification_sms, notification_email, onboarding_completed)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertMerchant.run(
      'merchant_chalet_14',
      'New England Maple & Cocoa Co.',
      'Boston Common Holiday Market (Chalet #14)',
      'Boissons chaudes & Biscuiterie artisanale',
      '@boston_maple_coco',
      1,
      1,
      1 // Onboarding completed
    );
  }

  // 3. Historical Sales (baseline for Saturdays)
  db.exec(`DELETE FROM sales_history;`);
  const insertSales = db.prepare(`
    INSERT INTO sales_history (date, day_of_week, product_name, quantity, revenue, weather_condition, temperature_c)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const pastSales = [
    { date: '2026-11-02', day: 6, prod: 'Chocolat Chaud Épicé', qty: 75, rev: 487.50, cond: 'cold', temp: 2 },
    { date: '2026-11-02', day: 6, prod: 'Sablés Pur Beurre', qty: 45, rev: 315.00, cond: 'cold', temp: 2 },
    { date: '2026-11-09', day: 6, prod: 'Chocolat Chaud Épicé', qty: 60, rev: 390.00, cond: 'rain', temp: 5 },
    { date: '2026-11-09', day: 6, prod: 'Bougie Pain d\'Épices', qty: 15, rev: 270.00, cond: 'rain', temp: 5 },
    { date: '2026-11-16', day: 6, prod: 'Chocolat Chaud Épicé', qty: 90, rev: 585.00, cond: 'snow', temp: -2 },
    { date: '2026-11-16', day: 6, prod: 'Caramels Cape Cod', qty: 35, rev: 192.50, cond: 'snow', temp: -2 },
    { date: '2026-11-23', day: 6, prod: 'Chocolat Chaud Épicé', qty: 110, rev: 715.00, cond: 'snow', temp: -3 },
    { date: '2026-11-23', day: 6, prod: 'Tablette 72% Érable', qty: 40, rev: 340.00, cond: 'snow', temp: -3 },
    { date: '2026-11-30', day: 6, prod: 'Chocolat Chaud Épicé', qty: 85, rev: 552.50, cond: 'clear', temp: 1 },
    { date: '2026-11-30', day: 6, prod: 'Sablés Pur Beurre', qty: 50, rev: 350.00, cond: 'clear', temp: 1 }
  ];

  for (const s of pastSales) {
    insertSales.run(s.date, s.day, s.prod, s.qty, s.rev, s.cond, s.temp);
  }
}

// Standalone execution if run directly
if (import.meta.filename === process.argv[1]) {
  const db = getDatabase();
  initSchema(db);
  seedDatabase(db, true);
  console.log('Base de données initialisée avec météo/matchs autonomes de Boston !');
}
