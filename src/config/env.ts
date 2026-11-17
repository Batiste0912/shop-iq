import fs from 'node:fs';
import path from 'node:path';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  databaseUrl: string;
  geminiApiKey: string;
}

// Simple .env parser to avoid external dependencies
export function loadDotEnv(): void {
  const envPath = path.resolve(process.cwd(), '.env');
  if (fs.existsSync(envPath)) {
    try {
      const lines = fs.readFileSync(envPath, 'utf8').split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const idx = trimmed.indexOf('=');
        if (idx !== -1) {
          const key = trimmed.slice(0, idx).trim();
          const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
          if (val && val.length > 0) {
            process.env[key] = val;
          }
        }
      }
    } catch {
      // Ignorer si lecture impossible
    }
  }
}

// Chargement initial
loadDotEnv();

export function getConfig(): AppConfig {
  loadDotEnv(); // Recharge pour tenir compte des modifications à chaud du fichier .env
  return {
    port: parseInt(process.env.PORT || '3000', 10),
    nodeEnv: process.env.NODE_ENV || 'development',
    databaseUrl: process.env.DATABASE_URL || './data/boston.db',
    geminiApiKey: process.env.GEMINI_API_KEY || ''
  };
}
