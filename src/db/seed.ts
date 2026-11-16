import { DatabaseSync } from 'node:sqlite';
import { getDatabase, initSchema } from './connection.ts';

export function seedDatabase(db: DatabaseSync): void {
  // 1. Merchant Profile
  db.exec(`DELETE FROM merchants;`);
  const insertMerchant = db.prepare(`
    INSERT INTO merchants (id, name, location, activity_type, instagram_handle, notification_sms, notification_email)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertMerchant.run(
    'merchant_chalet_14',
    'New England Maple & Cocoa Co.',
    'Boston Common Holiday Market (Chalet #14)',
    'Boissons chaudes & Biscuiterie artisanale',
    '@boston_maple_coco',
    1,
    1
  );

  // 2. Products Catalog with Perishables (DLUO / DLC)
  db.exec(`DELETE FROM products;`);
  const insertProduct = db.prepare(`
    INSERT INTO products (name, category, price, cost, stock, threshold, perishable, expiry_date, sensitivity)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertProduct.run(
    'Chocolat Chaud Épicé au Sirop d\'Érable',
    'Boissons Chaudes',
    6.50,
    1.80,
    35,
    40,
    1,
    '2026-11-18', // J-2
    'Boost Grand Froid (+80%)'
  );

  insertProduct.run(
    'Lait d\'Avoine Artisanal Spécial Barista',
    'Ingrédients Frais',
    4.00,
    1.20,
    12,
    15,
    1,
    '2026-11-17', // J-1 (DLUO très courte)
    'Périssable rapide'
  );

  insertProduct.run(
    'Sablés Pur Beurre & Noix de Pécan',
    'Biscuiterie',
    7.00,
    2.10,
    68,
    20,
    1,
    '2026-11-28', // J-12
    'Impulsion après-midi'
  );

  insertProduct.run(
    'Caramels Fondants au Sel de Cape Cod',
    'Chocolaterie',
    5.50,
    1.50,
    45,
    15,
    1,
    '2026-12-15',
    'Cadeau d\'impulsion'
  );

  insertProduct.run(
    'Tablette Chocolat Noir 72% Érable Croustillant',
    'Chocolaterie',
    8.50,
    2.80,
    52,
    20,
    0,
    null,
    'Vente régulière'
  );

  insertProduct.run(
    'Bougie Cire Végétale \'Feu de Bois & Pain d\'Épices\'',
    'Artisanat & Décoration',
    18.00,
    5.50,
    24,
    10,
    0,
    null,
    'Cadeau de Noël'
  );

  // 3. Boston Weather (Simulation station Boston Common)
  db.exec(`DELETE FROM boston_weather;`);
  const insertWeather = db.prepare(`
    INSERT INTO boston_weather (date, hour, temperature_c, feels_like_c, condition, description)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const today = '2026-11-16';
  const hours = [
    { hour: 10, temp: -3, feels: -7, cond: 'snow', desc: 'Neige légère et vent marin' },
    { hour: 12, temp: -2, feels: -6, cond: 'snow', desc: 'Chute de neige continue' },
    { hour: 14, temp: -1, feels: -5, cond: 'cold', desc: 'Ciel couvert et grand froid' },
    { hour: 16, temp: -2, feels: -6, cond: 'snow', desc: 'Flocons denses en fin d\'après-midi' },
    { hour: 18, temp: -3, feels: -8, cond: 'cold', desc: 'Nuit glaciale, vent renforcé' },
    { hour: 20, temp: -4, feels: -9, cond: 'cold', desc: 'Gelée nocturne sur le Common' }
  ];

  for (const h of hours) {
    insertWeather.run(today, h.hour, h.temp, h.feels, h.cond, h.desc);
  }

  // 4. Boston Events Calendar
  db.exec(`DELETE FROM boston_events;`);
  const insertEvent = db.prepare(`
    INSERT INTO boston_events (date, time, title, location, category, expected_attendance, impact_level)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  insertEvent.run(
    today,
    '19:30',
    'Match NBA Celtics vs Knicks',
    'TD Garden',
    'sports',
    19500,
    'high'
  );

  insertEvent.run(
    today,
    '16:00',
    'Illumination du Sapin & Chorale de Noël',
    'Boston Common Frog Pond',
    'market',
    4200,
    'high'
  );

  insertEvent.run(
    '2026-11-17',
    '14:00',
    'Patinoire Ouverte aux Familles',
    'Frog Pond',
    'leisure',
    2500,
    'medium'
  );

  // 5. Historical Sales (Past Saturdays for baseline calculations)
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
  seedDatabase(db);
  console.log('Base de données initialisée et jeu de fausses données Boston injecté avec succès !');
}
