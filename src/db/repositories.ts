import { DatabaseSync } from 'node:sqlite';

export interface Merchant {
  id: string;
  name: string;
  owner_name: string;
  location: string;
  activity_type: string;
  instagram_handle: string;
  notification_sms: number;
  notification_email: number;
  onboarding_completed: number;
}

export interface Product {
  id?: number;
  name: string;
  category: string;
  price: number;
  cost: number;
  stock: number;
  threshold: number;
  perishable: number;
  expiry_date: string | null;
  sensitivity: string;
}

export interface DailySale {
  id?: number;
  date: string;
  total_revenue: number;
  transaction_count: number;
  star_product: string;
  context_notes: string;
}

export interface SalesRecord {
  id?: number;
  date: string;
  day_of_week: number;
  product_name: string;
  quantity: number;
  revenue: number;
  weather_condition?: string;
  temperature_c?: number;
}

export interface WeatherData {
  id?: number;
  date: string;
  hour: number;
  temperature_c: number;
  feels_like_c: number;
  condition: string;
  description: string;
}

export interface LocalEvent {
  id?: number;
  date: string;
  time: string;
  title: string;
  location: string;
  category: string;
  expected_attendance: number;
  impact_level: string;
}

export function getMerchant(db: DatabaseSync): Merchant | null {
  const stmt = db.prepare('SELECT * FROM merchants LIMIT 1');
  return (stmt.get() as Merchant) || null;
}

export function setOnboardingStatus(db: DatabaseSync, merchantId: string, status: number): void {
  const stmt = db.prepare('UPDATE merchants SET onboarding_completed = ? WHERE id = ?');
  stmt.run(status, merchantId);
}

export function upsertMerchant(
  db: DatabaseSync,
  m: {
    id?: string;
    name: string;
    owner_name?: string;
    location: string;
    activity_type: string;
    instagram_handle: string;
    notification_sms?: number;
    notification_email?: number;
    onboarding_completed?: number;
  }
): Merchant {
  const existing = getMerchant(db);
  const sms = m.notification_sms ?? 1;
  const email = m.notification_email ?? 1;
  const onboarding = m.onboarding_completed ?? 0;

  if (existing) {
    const ownerName = m.owner_name !== undefined ? m.owner_name : (existing.owner_name ?? '');
    const stmt = db.prepare(`
      UPDATE merchants SET 
        name = ?, owner_name = ?, location = ?, activity_type = ?, instagram_handle = ?, 
        notification_sms = ?, notification_email = ?, onboarding_completed = ?
      WHERE id = ?
    `);
    stmt.run(m.name, ownerName, m.location, m.activity_type, m.instagram_handle, sms, email, onboarding, existing.id);
    return getMerchant(db)!;
  } else {
    const id = m.id || 'merchant_main';
    const ownerName = m.owner_name ?? '';
    const stmt = db.prepare(`
      INSERT INTO merchants (id, name, owner_name, location, activity_type, instagram_handle, notification_sms, notification_email, onboarding_completed)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(id, m.name, ownerName, m.location, m.activity_type, m.instagram_handle, sms, email, onboarding);
    return getMerchant(db)!;
  }
}

export function getProducts(db: DatabaseSync): Product[] {
  const stmt = db.prepare('SELECT * FROM products ORDER BY id ASC');
  return stmt.all() as unknown as Product[];
}

export function addProduct(db: DatabaseSync, p: Omit<Product, 'id'>): Product {
  const stmt = db.prepare(`
    INSERT INTO products (name, category, price, cost, stock, threshold, perishable, expiry_date, sensitivity)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(p.name, p.category, p.price, p.cost, p.stock, p.threshold, p.perishable, p.expiry_date || null, p.sensitivity);
  
  const last = db.prepare('SELECT * FROM products WHERE rowid = last_insert_rowid()').get() as unknown as Product;
  return last;
}

export function updateProductStock(
  db: DatabaseSync,
  id: number | string,
  update: { delta?: number; stock?: number }
): Product | null {
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as unknown as Product | undefined;
  if (!existing) {
    return null;
  }

  let nextStock = existing.stock;
  if (update.stock !== undefined) {
    nextStock = Math.max(0, Math.round(update.stock));
  } else if (update.delta !== undefined) {
    nextStock = Math.max(0, Math.round(existing.stock + update.delta));
  }

  db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(nextStock, id);
  return db.prepare('SELECT * FROM products WHERE id = ?').get(id) as unknown as Product;
}

export function deleteProduct(db: DatabaseSync, id: number | string): boolean {
  const stmt = db.prepare('DELETE FROM products WHERE id = ?');
  const result = stmt.run(id);
  return Number(result.changes) > 0;
}

export function getDailySales(db: DatabaseSync): DailySale[] {
  const stmt = db.prepare('SELECT * FROM daily_sales ORDER BY date DESC');
  return stmt.all() as unknown as DailySale[];
}

export function addDailySale(db: DatabaseSync, s: Omit<DailySale, 'id'>): DailySale {
  const stmt = db.prepare(`
    INSERT INTO daily_sales (date, total_revenue, transaction_count, star_product, context_notes)
    VALUES (?, ?, ?, ?, ?)
  `);
  stmt.run(s.date, s.total_revenue, s.transaction_count, s.star_product, s.context_notes);
  return db.prepare('SELECT * FROM daily_sales WHERE rowid = last_insert_rowid()').get() as unknown as DailySale;
}

export function getSalesHistory(db: DatabaseSync): SalesRecord[] {
  const stmt = db.prepare('SELECT * FROM sales_history ORDER BY date DESC');
  return stmt.all() as unknown as SalesRecord[];
}

export function insertSalesHistoryBatch(db: DatabaseSync, records: Omit<SalesRecord, 'id'>[]): number {
  const stmt = db.prepare(`
    INSERT INTO sales_history (date, day_of_week, product_name, quantity, revenue, weather_condition, temperature_c)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  for (const r of records) {
    stmt.run(r.date, r.day_of_week, r.product_name, r.quantity, r.revenue, r.weather_condition || null, r.temperature_c ?? null);
  }
  return records.length;
}

export function getBostonWeather(db: DatabaseSync, date?: string): WeatherData[] {
  if (date) {
    const stmt = db.prepare('SELECT * FROM boston_weather WHERE date = ? ORDER BY hour ASC');
    return stmt.all(date) as unknown as WeatherData[];
  }
  const stmt = db.prepare('SELECT * FROM boston_weather ORDER BY date DESC, hour ASC');
  return stmt.all() as unknown as WeatherData[];
}

export function getBostonEvents(db: DatabaseSync, date?: string): LocalEvent[] {
  if (date) {
    const stmt = db.prepare('SELECT * FROM boston_events WHERE date = ? ORDER BY time ASC');
    return stmt.all(date) as unknown as LocalEvent[];
  }
  const stmt = db.prepare('SELECT * FROM boston_events ORDER BY date ASC, time ASC');
  return stmt.all() as unknown as LocalEvent[];
}
