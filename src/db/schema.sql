-- Schéma BDD SQLite pour Boston Project (LocalPilot AI)

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  owner_name TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS merchants (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  name TEXT NOT NULL,
  owner_name TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL,
  activity_type TEXT NOT NULL,
  instagram_handle TEXT NOT NULL DEFAULT '',
  notification_sms INTEGER DEFAULT 1,
  notification_email INTEGER DEFAULT 1,
  onboarding_completed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  merchant_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  price REAL NOT NULL,
  cost REAL NOT NULL,
  stock INTEGER NOT NULL,
  threshold INTEGER NOT NULL,
  perishable INTEGER NOT NULL DEFAULT 0,
  expiry_date TEXT, -- YYYY-MM-DD
  sensitivity TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS daily_sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  merchant_id TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL, -- YYYY-MM-DD
  total_revenue REAL NOT NULL,
  transaction_count INTEGER NOT NULL,
  star_product TEXT,
  context_notes TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sales_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  merchant_id TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  day_of_week INTEGER NOT NULL DEFAULT 0, -- 0 = Dimanche, 6 = Samedi
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  revenue REAL NOT NULL,
  weather_condition TEXT,
  temperature_c REAL
);

CREATE TABLE IF NOT EXISTS boston_weather (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  hour INTEGER NOT NULL,
  temperature_c REAL NOT NULL,
  feels_like_c REAL NOT NULL,
  condition TEXT NOT NULL, -- snow, rain, clear, cold
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS boston_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  title TEXT NOT NULL,
  location TEXT NOT NULL,
  category TEXT NOT NULL, -- sports, market, holiday, concert
  expected_attendance INTEGER NOT NULL,
  impact_level TEXT NOT NULL -- high, medium, low
);
