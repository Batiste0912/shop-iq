import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export interface User {
  id: string;
  email: string;
  owner_name: string;
  created_at?: string;
}

export interface UserWithAuth extends User {
  password_hash: string;
  password_salt: string;
}

export interface Session {
  token: string;
  user_id: string;
  created_at?: string;
  expires_at: string;
}

export interface Merchant {
  id: string;
  user_id?: string | null;
  name: string;
  owner_name: string;
  location: string;
  activity_type: string;
  instagram_handle: string;
  notification_sms: number;
  notification_email: number;
  onboarding_completed: number;
  created_at?: string;
}

export interface Product {
  id?: number;
  merchant_id?: string;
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
  merchant_id?: string;
  date: string;
  total_revenue: number;
  transaction_count: number;
  star_product: string;
  context_notes: string;
}

export interface SalesRecord {
  id?: number;
  merchant_id?: string;
  date: string;
  day_of_week?: number;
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

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function createUser(
  db: DatabaseSync,
  input: {
    id?: string;
    email: string;
    password_hash: string;
    password_salt: string;
    owner_name?: string;
  }
): User {
  const id = input.id || `usr_${crypto.randomUUID()}`;
  const email = normalizeEmail(input.email);
  const ownerName = input.owner_name ?? '';

  db.prepare(`
    INSERT INTO users (id, email, password_hash, password_salt, owner_name)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, email, input.password_hash, input.password_salt, ownerName);

  return getUserById(db, id)!;
}

export function getUserByEmail(db: DatabaseSync, email: string): UserWithAuth | null {
  const normalized = normalizeEmail(email);
  const row = db
    .prepare(`
      SELECT id, email, password_hash, password_salt, owner_name, created_at
      FROM users
      WHERE lower(email) = ?
    `)
    .get(normalized) as UserWithAuth | undefined;
  return row || null;
}

export function getUserById(db: DatabaseSync, userId: string): User | null {
  const row = db
    .prepare(`
      SELECT id, email, owner_name, created_at
      FROM users
      WHERE id = ?
    `)
    .get(userId) as User | undefined;
  return row || null;
}

export function updateUserOwnerName(db: DatabaseSync, userId: string, ownerName: string): User | null {
  db.prepare('UPDATE users SET owner_name = ? WHERE id = ?').run(ownerName, userId);
  return getUserById(db, userId);
}

export function createSession(
  db: DatabaseSync,
  input: { token: string; user_id: string; expires_at: string }
): Session {
  db.prepare(`
    INSERT INTO sessions (token, user_id, expires_at)
    VALUES (?, ?, ?)
  `).run(input.token, input.user_id, input.expires_at);

  return getSessionByToken(db, input.token)!;
}

export function getSessionByToken(db: DatabaseSync, token: string): Session | null {
  const row = db
    .prepare('SELECT token, user_id, created_at, expires_at FROM sessions WHERE token = ?')
    .get(token) as Session | undefined;
  return row || null;
}

export function deleteSession(db: DatabaseSync, token: string): boolean {
  const result = db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  return Number(result.changes) > 0;
}

export function deleteUserSessions(db: DatabaseSync, userId: string): number {
  const result = db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  return Number(result.changes);
}

export function getMerchant(db: DatabaseSync): Merchant | null {
  const stmt = db.prepare('SELECT * FROM merchants LIMIT 1');
  return (stmt.get() as unknown as Merchant) || null;
}

export function getMerchantByUserId(db: DatabaseSync, userId: string): Merchant | null {
  const stmt = db.prepare('SELECT * FROM merchants WHERE user_id = ?');
  return (stmt.get(userId) as unknown as Merchant) || null;
}

export function getMerchantById(db: DatabaseSync, merchantId: string): Merchant | null {
  const stmt = db.prepare('SELECT * FROM merchants WHERE id = ?');
  return (stmt.get(merchantId) as unknown as Merchant) || null;
}

export function setOnboardingStatus(db: DatabaseSync, merchantId: string, status: number): void {
  const stmt = db.prepare('UPDATE merchants SET onboarding_completed = ? WHERE id = ?');
  stmt.run(status, merchantId);
}

export function upsertMerchantForUser(
  db: DatabaseSync,
  userId: string,
  data: {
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
  const existing = getMerchantByUserId(db, userId);

  if (existing) {
    const ownerName = data.owner_name !== undefined ? data.owner_name : (existing.owner_name ?? '');
    const sms = data.notification_sms ?? existing.notification_sms ?? 1;
    const email = data.notification_email ?? existing.notification_email ?? 1;
    const onboarding = data.onboarding_completed ?? existing.onboarding_completed ?? 0;

    db.prepare(`
      UPDATE merchants SET
        name = ?, owner_name = ?, location = ?, activity_type = ?, instagram_handle = ?,
        notification_sms = ?, notification_email = ?, onboarding_completed = ?
      WHERE id = ? AND user_id = ?
    `).run(
      data.name,
      ownerName,
      data.location,
      data.activity_type,
      data.instagram_handle,
      sms,
      email,
      onboarding,
      existing.id,
      userId
    );
    return getMerchantByUserId(db, userId)!;
  }

  const id = data.id || `merchant_${crypto.randomUUID()}`;
  const ownerName = data.owner_name ?? '';
  const sms = data.notification_sms ?? 1;
  const email = data.notification_email ?? 1;
  const onboarding = data.onboarding_completed ?? 0;

  db.prepare(`
    INSERT INTO merchants (id, user_id, name, owner_name, location, activity_type, instagram_handle, notification_sms, notification_email, onboarding_completed)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, userId, data.name, ownerName, data.location, data.activity_type, data.instagram_handle, sms, email, onboarding);

  return getMerchantByUserId(db, userId)!;
}

export function upsertMerchant(
  db: DatabaseSync,
  m: {
    id?: string;
    user_id?: string | null;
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
  if (m.user_id) {
    return upsertMerchantForUser(db, m.user_id, m);
  }

  const existing = m.id ? getMerchantById(db, m.id) : getMerchant(db);
  const sms = m.notification_sms ?? existing?.notification_sms ?? 1;
  const email = m.notification_email ?? existing?.notification_email ?? 1;
  const onboarding = m.onboarding_completed ?? existing?.onboarding_completed ?? 0;

  if (existing) {
    const ownerName = m.owner_name !== undefined ? m.owner_name : (existing.owner_name ?? '');
    const stmt = db.prepare(`
      UPDATE merchants SET
        name = ?, owner_name = ?, location = ?, activity_type = ?, instagram_handle = ?,
        notification_sms = ?, notification_email = ?, onboarding_completed = ?
      WHERE id = ?
    `);
    stmt.run(m.name, ownerName, m.location, m.activity_type, m.instagram_handle, sms, email, onboarding, existing.id);
    return getMerchantById(db, existing.id)!;
  }

  const id = m.id || 'merchant_main';
  const ownerName = m.owner_name ?? '';
  const stmt = db.prepare(`
    INSERT INTO merchants (id, name, owner_name, location, activity_type, instagram_handle, notification_sms, notification_email, onboarding_completed)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(id, m.name, ownerName, m.location, m.activity_type, m.instagram_handle, sms, email, onboarding);
  return getMerchantById(db, id)!;
}

export function getProducts(db: DatabaseSync, merchantId?: string): Product[] {
  if (merchantId !== undefined) {
    const stmt = db.prepare('SELECT * FROM products WHERE merchant_id = ? ORDER BY id ASC');
    return stmt.all(merchantId) as unknown as Product[];
  }
  const stmt = db.prepare('SELECT * FROM products ORDER BY id ASC');
  return stmt.all() as unknown as Product[];
}

export function addProduct(db: DatabaseSync, p: Omit<Product, 'id'>, merchantId?: string): Product {
  const effectiveMerchantId = merchantId ?? p.merchant_id ?? '';
  const stmt = db.prepare(`
    INSERT INTO products (merchant_id, name, category, price, cost, stock, threshold, perishable, expiry_date, sensitivity)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    effectiveMerchantId,
    p.name,
    p.category,
    p.price,
    p.cost,
    p.stock,
    p.threshold,
    p.perishable,
    p.expiry_date || null,
    p.sensitivity
  );

  return db.prepare('SELECT * FROM products WHERE rowid = last_insert_rowid()').get() as unknown as Product;
}

export interface ProductUpdateInput {
  name?: string;
  category?: string;
  price?: number;
  cost?: number;
  stock?: number;
  delta?: number;
  threshold?: number;
  perishable?: number | boolean;
  expiry_date?: string | null;
  sensitivity?: string;
}

export function updateProduct(
  db: DatabaseSync,
  id: number | string,
  updates: ProductUpdateInput,
  merchantId?: string
): Product | null {
  const existing = (
    merchantId !== undefined
      ? db.prepare('SELECT * FROM products WHERE id = ? AND merchant_id = ?').get(id, merchantId)
      : db.prepare('SELECT * FROM products WHERE id = ?').get(id)
  ) as unknown as Product | undefined;

  if (!existing) {
    return null;
  }

  let nextStock = existing.stock;
  if (updates.stock !== undefined) {
    nextStock = Math.max(0, Math.round(updates.stock));
  } else if (updates.delta !== undefined) {
    nextStock = Math.max(0, Math.round(existing.stock + updates.delta));
  }

  const nextName = updates.name !== undefined ? updates.name : existing.name;
  const nextCategory = updates.category !== undefined ? updates.category : existing.category;
  const nextPrice = updates.price !== undefined ? updates.price : existing.price;
  const nextCost = updates.cost !== undefined ? updates.cost : existing.cost;
  const nextThreshold = updates.threshold !== undefined ? Math.max(0, Math.round(updates.threshold)) : existing.threshold;
  const nextPerishable = updates.perishable !== undefined ? (updates.perishable ? 1 : 0) : existing.perishable;
  const nextExpiryDate = updates.expiry_date !== undefined ? updates.expiry_date : existing.expiry_date;
  const nextSensitivity = updates.sensitivity !== undefined ? updates.sensitivity : existing.sensitivity;

  if (merchantId !== undefined) {
    db.prepare(`
      UPDATE products
      SET name = ?, category = ?, price = ?, cost = ?, stock = ?, threshold = ?, perishable = ?, expiry_date = ?, sensitivity = ?
      WHERE id = ? AND merchant_id = ?
    `).run(
      nextName,
      nextCategory,
      nextPrice,
      nextCost,
      nextStock,
      nextThreshold,
      nextPerishable,
      nextExpiryDate,
      nextSensitivity,
      id,
      merchantId
    );
    return db.prepare('SELECT * FROM products WHERE id = ? AND merchant_id = ?').get(id, merchantId) as unknown as Product;
  }

  db.prepare(`
    UPDATE products
    SET name = ?, category = ?, price = ?, cost = ?, stock = ?, threshold = ?, perishable = ?, expiry_date = ?, sensitivity = ?
    WHERE id = ?
  `).run(
    nextName,
    nextCategory,
    nextPrice,
    nextCost,
    nextStock,
    nextThreshold,
    nextPerishable,
    nextExpiryDate,
    nextSensitivity,
    id
  );
  return db.prepare('SELECT * FROM products WHERE id = ?').get(id) as unknown as Product;
}

export function updateProductStock(
  db: DatabaseSync,
  id: number | string,
  update: { delta?: number; stock?: number },
  merchantId?: string
): Product | null {
  return updateProduct(db, id, update, merchantId);
}

export function deleteProduct(db: DatabaseSync, id: number | string, merchantId?: string): boolean {
  const result =
    merchantId !== undefined
      ? db.prepare('DELETE FROM products WHERE id = ? AND merchant_id = ?').run(id, merchantId)
      : db.prepare('DELETE FROM products WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}

export function getDailySales(db: DatabaseSync, merchantId?: string): DailySale[] {
  if (merchantId !== undefined) {
    const stmt = db.prepare('SELECT * FROM daily_sales WHERE merchant_id = ? ORDER BY date DESC');
    return stmt.all(merchantId) as unknown as DailySale[];
  }
  const stmt = db.prepare('SELECT * FROM daily_sales ORDER BY date DESC');
  return stmt.all() as unknown as DailySale[];
}

export function addDailySale(db: DatabaseSync, s: Omit<DailySale, 'id'>, merchantId?: string): DailySale {
  const effectiveMerchantId = merchantId ?? s.merchant_id ?? '';
  const stmt = db.prepare(`
    INSERT INTO daily_sales (merchant_id, date, total_revenue, transaction_count, star_product, context_notes)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  stmt.run(effectiveMerchantId, s.date, s.total_revenue, s.transaction_count, s.star_product, s.context_notes);
  return db.prepare('SELECT * FROM daily_sales WHERE rowid = last_insert_rowid()').get() as unknown as DailySale;
}

export function getSalesHistory(db: DatabaseSync, merchantId?: string): SalesRecord[] {
  if (merchantId !== undefined) {
    const stmt = db.prepare('SELECT * FROM sales_history WHERE merchant_id = ? ORDER BY date DESC');
    return stmt.all(merchantId) as unknown as SalesRecord[];
  }
  const stmt = db.prepare('SELECT * FROM sales_history ORDER BY date DESC');
  return stmt.all() as unknown as SalesRecord[];
}

export function insertSalesHistoryBatch(
  db: DatabaseSync,
  records: Omit<SalesRecord, 'id'>[],
  merchantId?: string
): number {
  const stmt = db.prepare(`
    INSERT INTO sales_history (merchant_id, date, day_of_week, product_name, quantity, revenue, weather_condition, temperature_c)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const r of records) {
    const effectiveMerchantId = merchantId ?? r.merchant_id ?? '';
    const parsedTime = Date.parse(`${r.date}T12:00:00Z`);
    const dayOfWeek = r.day_of_week ?? (Number.isNaN(parsedTime) ? 0 : new Date(parsedTime).getUTCDay());
    stmt.run(
      effectiveMerchantId,
      r.date,
      dayOfWeek,
      r.product_name,
      r.quantity,
      r.revenue,
      r.weather_condition || null,
      r.temperature_c ?? null
    );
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
