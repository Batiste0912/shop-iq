import fs from 'node:fs';
import path from 'node:path';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  databaseUrl: string;
  geminiApiKey: string;
}

function collectCandidateEnvPaths(dir: string): string[] {
  const candidates: string[] = [];
  if (!dir) return candidates;

  let current: string;
  try {
    current = path.resolve(dir);
  } catch {
    return candidates;
  }

  // Walk parent directories from closest to root
  while (true) {
    candidates.push(path.join(current, '.env'));
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  // Explicitly detect .graph/worktrees/<name> and inspect main repository root .env
  const worktreeMatch = path.resolve(dir).match(/^(.*?)[/\\]\.graph[/\\]worktrees[/\\][^/\\]+(?:[/\\].*)?$/);
  if (worktreeMatch && worktreeMatch[1]) {
    candidates.push(path.join(worktreeMatch[1], '.env'));
  }

  return candidates;
}

function parseAndApplyEnvFile(envPath: string): void {
  try {
    if (!fs.existsSync(envPath)) return;
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      let trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;

      if (trimmed.startsWith('export ')) {
        trimmed = trimmed.slice('export '.length).trim();
      }

      const idx = trimmed.indexOf('=');
      if (idx === -1) continue;

      const key = trimmed.slice(0, idx).trim();
      if (!key) continue;

      let val = trimmed.slice(idx + 1).trim();
      const isDoubleQuoted = val.startsWith('"') && val.endsWith('"') && val.length >= 2;
      const isSingleQuoted = val.startsWith("'") && val.endsWith("'") && val.length >= 2;

      if (isDoubleQuoted || isSingleQuoted) {
        val = val.slice(1, -1);
      } else {
        const inlineCommentIdx = val.search(/\s+#/);
        if (inlineCommentIdx !== -1) {
          val = val.slice(0, inlineCommentIdx).trim();
        }
      }

      if (val.length > 0) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore unreadable paths or files
  }
}

// Simple .env parser to avoid external dependencies
export function loadDotEnv(startDir?: string): void {
  let cwd = '';
  try {
    cwd = process.cwd();
  } catch {
    cwd = '';
  }

  const primaryDir = startDir || cwd;
  const moduleCandidates = import.meta.dirname ? collectCandidateEnvPaths(import.meta.dirname) : [];
  const primaryCandidates = primaryDir ? collectCandidateEnvPaths(primaryDir) : [];

  // Apply lowest-priority paths first so closer/primary .env files override farther ones
  const orderedPaths = [...moduleCandidates.reverse(), ...primaryCandidates.reverse()];
  for (const envPath of orderedPaths) {
    parseAndApplyEnvFile(envPath);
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
