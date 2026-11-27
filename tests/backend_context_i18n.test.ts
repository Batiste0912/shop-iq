import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';

import { initSchema } from '../src/db/connection.ts';
import { seedDatabase } from '../src/db/seed.ts';
import * as autonomousBostonData from '../src/db/autonomousBostonData.ts';
import { createServer } from '../src/api/server.ts';
import { MCPServer } from '../src/mcp/server.ts';
import { BriefGenerator } from '../src/ai/briefGenerator.ts';
import { SosMarketingGenerator } from '../src/ai/sosMarketing.ts';

const TEST_DATE = '2026-11-17';

const FORBIDDEN_FRENCH_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'Chute', regex: /\bchute\b/i },
  { label: 'Neige', regex: /\bneige\b/i },
  { label: 'Froid', regex: /\bfroid\b/i },
  { label: 'Pluie', regex: /\bpluie\b/i },
  { label: 'Match', regex: /\bmatch\b/i },
  { label: 'Marché', regex: /marché/i },
  { label: 'Soirée', regex: /soirée/i },
  { label: 'Cérémonie', regex: /cérémonie/i },
  { label: 'Fête', regex: /fête/i },
  { label: 'Illuminations', regex: /\billuminations\b/i },
  { label: 'À', regex: /[àÀ]/ },
  { label: 'Érable', regex: /érable/i },
  { label: 'Noël', regex: /noël/i },
  { label: 'Hiver', regex: /\bhiver\b/i },
  { label: 'French accent', regex: /[àâäéèêëîïôöùûüçÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ]/ },
];

function findForbiddenFrench(text: string): string | null {
  for (const { label, regex } of FORBIDDEN_FRENCH_PATTERNS) {
    if (regex.test(text)) {
      return label;
    }
  }
  return null;
}

function assertCleanEnglish(text: string, contextLabel: string): void {
  const violation = findForbiddenFrench(text);
  assert.equal(
    violation,
    null,
    `${contextLabel} must not contain French word/accent (${violation}), got: ${text}`
  );
}

function setupSeededDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  seedDatabase(db);
  return db;
}

async function invokeServer(
  server: http.Server,
  opts: { method: string; path: string; headers?: Record<string, string>; body?: unknown }
): Promise<{ status: number; headers: Record<string, string | string[]>; text: string; json: () => any }> {
  const payload = opts.body !== undefined ? Buffer.from(JSON.stringify(opts.body), 'utf8') : null;
  const req = Readable.from(payload ? [payload] : []) as unknown as http.IncomingMessage;
  req.method = opts.method;
  req.url = opts.path;
  req.headers = {
    host: 'localhost:3000',
    ...(payload ? { 'content-type': 'application/json' } : {}),
    ...Object.fromEntries(Object.entries(opts.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])),
  };

  return await new Promise((resolve, reject) => {
    const responseHeaders: Record<string, string | string[]> = {};
    const chunks: Buffer[] = [];
    let statusCode = 200;

    const res = {
      setHeader(name: string, value: string | string[]) {
        responseHeaders[name.toLowerCase()] = value;
      },
      getHeader(name: string) {
        return responseHeaders[name.toLowerCase()];
      },
      writeHead(code: number, hdrs?: Record<string, string | string[]>) {
        statusCode = code;
        if (hdrs) {
          for (const [k, v] of Object.entries(hdrs)) {
            responseHeaders[k.toLowerCase()] = v;
          }
        }
        return res;
      },
      write(chunk: string | Buffer) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
        return true;
      },
      end(chunk?: string | Buffer) {
        if (chunk) {
          chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
        }
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: statusCode,
          headers: responseHeaders,
          text,
          json: () => JSON.parse(text),
        });
        return res;
      },
    } as unknown as http.ServerResponse;

    try {
      server.emit('request', req, res);
    } catch (err) {
      reject(err);
    }
  });
}

// ============================================================================
// 1. localizeWeatherData (`src/db/autonomousBostonData.ts`)
// ============================================================================

test('localizeWeatherData(entry, "en") translates all 21 French weather descriptions cleanly to English', () => {
  const localizeWeatherData = (autonomousBostonData as Record<string, any>).localizeWeatherData;
  assert.equal(typeof localizeWeatherData, 'function', 'localizeWeatherData must be exported');

  const weatherEntries = autonomousBostonData.generateBostonWinterWeather();
  const distinctByDescription = new Map<string, (typeof weatherEntries)[number]>();
  for (const entry of weatherEntries) {
    if (!distinctByDescription.has(entry.description)) {
      distinctByDescription.set(entry.description, entry);
    }
  }

  assert.equal(distinctByDescription.size, 21, 'Expected 21 distinct Boston winter weather patterns');

  for (const [frenchDescription, entry] of distinctByDescription.entries()) {
    const localized = localizeWeatherData(entry, 'en');
    assert.equal(typeof localized?.description, 'string', 'Localized weather must include string description');
    assert.ok(localized.description.trim().length > 0, 'Localized weather description must be non-empty');
    assert.notEqual(
      localized.description,
      frenchDescription,
      `Weather description must be translated from French: "${frenchDescription}"`
    );
    assertCleanEnglish(localized.description, `Weather EN ("${frenchDescription}")`);
    if (typeof localized.condition_label === 'string') {
      assert.ok(localized.condition_label.trim().length > 0);
      assertCleanEnglish(localized.condition_label, `Weather condition_label EN ("${frenchDescription}")`);
    }
  }
});

test('localizeWeatherData(entry, "fr") preserves all 21 French weather descriptions unchanged', () => {
  const localizeWeatherData = (autonomousBostonData as Record<string, any>).localizeWeatherData;
  assert.equal(typeof localizeWeatherData, 'function', 'localizeWeatherData must be exported');

  const weatherEntries = autonomousBostonData.generateBostonWinterWeather();
  const seen = new Set<string>();
  for (const entry of weatherEntries) {
    if (seen.has(entry.description)) continue;
    seen.add(entry.description);
    const localized = localizeWeatherData(entry, 'fr');
    assert.equal(localized?.description, entry.description);
  }
  assert.equal(seen.size, 21);
});

test('localizeWeatherData translates existing SQLite boston_weather rows to English without DB reset', () => {
  const localizeWeatherData = (autonomousBostonData as Record<string, any>).localizeWeatherData;
  assert.equal(typeof localizeWeatherData, 'function', 'localizeWeatherData must be exported');

  const db = setupSeededDb();
  try {
    const rows = db
      .prepare('SELECT * FROM boston_weather WHERE date = ? ORDER BY hour ASC')
      .all(TEST_DATE) as Array<Record<string, any>>;
    assert.ok(rows.length > 0, 'Seeded boston_weather rows must exist');

    for (const row of rows) {
      const originalDesc = row.description;
      const localized = localizeWeatherData(row, 'en');
      assert.equal(localized.hour, row.hour);
      assert.equal(localized.temperature_c, row.temperature_c);
      assert.notEqual(localized.description, originalDesc);
      assertCleanEnglish(localized.description, `SQLite weather row hour=${row.hour}`);
    }
  } finally {
    db.close();
  }
});

// ============================================================================
// 2. localizeBostonEvent (`src/db/autonomousBostonData.ts`)
// ============================================================================

test('localizeBostonEvent(event, "en") translates all 24 Boston events cleanly to English', () => {
  const localizeBostonEvent = (autonomousBostonData as Record<string, any>).localizeBostonEvent;
  assert.equal(typeof localizeBostonEvent, 'function', 'localizeBostonEvent must be exported');

  const events = autonomousBostonData.getBostonEventsCalendar();
  assert.equal(events.length, 24, 'Expected 24 Boston calendar events');

  for (const event of events) {
    const localized = localizeBostonEvent(event, 'en');
    assert.equal(typeof localized?.title, 'string', 'Localized event must include string title');
    assert.ok(localized.title.trim().length > 0, 'Localized event title must be non-empty');
    assert.notEqual(
      localized.title,
      event.title,
      `Event title must be translated from French: "${event.title}"`
    );
    assertCleanEnglish(localized.title, `Event EN ("${event.title}")`);
  }
});

test('localizeBostonEvent(event, "fr") preserves all 24 French Boston event titles unchanged', () => {
  const localizeBostonEvent = (autonomousBostonData as Record<string, any>).localizeBostonEvent;
  assert.equal(typeof localizeBostonEvent, 'function', 'localizeBostonEvent must be exported');

  const events = autonomousBostonData.getBostonEventsCalendar();
  assert.equal(events.length, 24);
  for (const event of events) {
    const localized = localizeBostonEvent(event, 'fr');
    assert.equal(localized?.title, event.title);
  }
});

test('localizeBostonEvent translates existing SQLite boston_events rows to English without DB reset', () => {
  const localizeBostonEvent = (autonomousBostonData as Record<string, any>).localizeBostonEvent;
  assert.equal(typeof localizeBostonEvent, 'function', 'localizeBostonEvent must be exported');

  const db = setupSeededDb();
  try {
    const rows = db
      .prepare('SELECT * FROM boston_events ORDER BY date ASC, time ASC')
      .all() as Array<Record<string, any>>;
    assert.equal(rows.length, 24, 'Seeded boston_events must contain 24 rows');

    for (const row of rows) {
      const localized = localizeBostonEvent(row, 'en');
      assert.equal(localized.date, row.date);
      assert.equal(localized.time, row.time);
      assert.notEqual(localized.title, row.title);
      assertCleanEnglish(localized.title, `SQLite event row (${row.date})`);
    }
  } finally {
    db.close();
  }
});

// ============================================================================
// 3. GET /api/context (`src/api/routes/context.ts`)
// ============================================================================

test('GET /api/context?date=2026-11-17&lang=en returns English weather descriptions, condition labels, and event titles', async () => {
  const db = setupSeededDb();
  try {
    const server = createServer(db);
    const res = await invokeServer(server, {
      method: 'GET',
      path: `/api/context?date=${TEST_DATE}&lang=en`,
    });

    assert.equal(res.status, 200);
    const data = res.json();
    assert.ok(Array.isArray(data.weather) && data.weather.length > 0, 'weather array must be populated');
    assert.equal(Array.isArray(data.events) && data.events.length, 3, '2026-11-17 must return 3 events');

    for (const w of data.weather) {
      assert.equal(typeof w.description, 'string');
      assert.ok(w.description.trim().length > 0);
      assertCleanEnglish(w.description, 'GET /api/context lang=en weather description');
      if (typeof w.condition_label === 'string') {
        assert.ok(w.condition_label.trim().length > 0);
        assertCleanEnglish(w.condition_label, 'GET /api/context lang=en weather condition_label');
      }
    }

    for (const ev of data.events) {
      assert.equal(typeof ev.title, 'string');
      assert.ok(ev.title.trim().length > 0);
      assertCleanEnglish(ev.title, 'GET /api/context lang=en event title');
    }
  } finally {
    db.close();
  }
});

test('GET /api/context?date=2026-11-17&lang=fr returns French weather descriptions and French event titles', async () => {
  const db = setupSeededDb();
  try {
    const server = createServer(db);
    const res = await invokeServer(server, {
      method: 'GET',
      path: `/api/context?date=${TEST_DATE}&lang=fr`,
    });

    assert.equal(res.status, 200);
    const data = res.json();
    assert.ok(Array.isArray(data.weather) && data.weather.length > 0);
    assert.equal(Array.isArray(data.events) && data.events.length, 3);

    const titles = data.events.map((e: { title: string }) => e.title);
    assert.equal(titles.includes('Marché Artisanal des Créateurs de Tremont'), true);
    assert.equal(titles.includes("Flânerie d'Hiver & Vitrines Illuminées"), true);
    assert.equal(titles.includes('Soirée Match Celtics vs Raptors & Fan Zone'), true);
    assert.equal(
      data.weather.some((w: { description: string }) => w.description === "Tempête de neige côtière (Nor'easter)"),
      true
    );
  } finally {
    db.close();
  }
});

test('GET /api/context?date=2026-11-17 honors Accept-Language: en-US when ?lang is omitted', async () => {
  const db = setupSeededDb();
  try {
    const server = createServer(db);
    const res = await invokeServer(server, {
      method: 'GET',
      path: `/api/context?date=${TEST_DATE}`,
      headers: {
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    assert.equal(res.status, 200);
    const data = res.json();
    assert.ok(Array.isArray(data.weather) && data.weather.length > 0);
    assert.equal(Array.isArray(data.events) && data.events.length, 3);

    for (const w of data.weather) {
      assertCleanEnglish(w.description, 'Accept-Language: en-US weather description');
      if (typeof w.condition_label === 'string') {
        assertCleanEnglish(w.condition_label, 'Accept-Language: en-US weather condition_label');
      }
    }
    for (const ev of data.events) {
      assertCleanEnglish(ev.title, 'Accept-Language: en-US event title');
    }
  } finally {
    db.close();
  }
});

test('GET /api/context?date=2026-11-17&lang=fr overrides Accept-Language: en-US header', async () => {
  const db = setupSeededDb();
  try {
    const server = createServer(db);
    const res = await invokeServer(server, {
      method: 'GET',
      path: `/api/context?date=${TEST_DATE}&lang=fr`,
      headers: {
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    assert.equal(res.status, 200);
    const data = res.json();
    const titles = data.events.map((e: { title: string }) => e.title);
    assert.equal(titles.includes('Soirée Match Celtics vs Raptors & Fan Zone'), true);
  } finally {
    db.close();
  }
});

// ============================================================================
// 4. BriefGenerator & SosMarketingGenerator (`src/ai/briefGenerator.ts`, `src/ai/sosMarketing.ts`)
// ============================================================================

test('BriefGenerator in "en" on 2026-11-17 localizes all event titles and leaks zero French event names', async () => {
  const db = setupSeededDb();
  try {
    const generator = new BriefGenerator(new MCPServer(db));
    const brief = await generator.generateMorningBrief(TEST_DATE, 'en');

    assert.equal(brief.language, 'en');
    assert.ok(Array.isArray(brief.context_summary?.events) && brief.context_summary.events.length === 3);

    const serialized = JSON.stringify(brief);
    const allFrenchTitles = autonomousBostonData.getBostonEventsCalendar().map((e) => e.title);
    for (const frenchTitle of allFrenchTitles) {
      assert.equal(
        serialized.includes(frenchTitle),
        false,
        `English brief must not contain French event title "${frenchTitle}"`
      );
    }

    assertCleanEnglish(serialized, 'BriefGenerator EN output');
  } finally {
    db.close();
  }
});

test('BriefGenerator in "fr" on 2026-11-17 preserves French event titles', async () => {
  const db = setupSeededDb();
  try {
    const generator = new BriefGenerator(new MCPServer(db));
    const brief = await generator.generateMorningBrief(TEST_DATE, 'fr');

    assert.equal(brief.language, 'fr');
    const serialized = JSON.stringify(brief);
    assert.equal(serialized.includes('Marché Artisanal des Créateurs de Tremont'), true);
    assert.equal(serialized.includes('Soirée Match Celtics vs Raptors & Fan Zone'), true);
  } finally {
    db.close();
  }
});

test('SosMarketingGenerator in "en" on 2026-11-17 contains zero French event titles across warm and celtics tones', async () => {
  const db = setupSeededDb();
  try {
    const sosGen = new SosMarketingGenerator(new MCPServer(db));
    const allFrenchTitles = autonomousBostonData.getBostonEventsCalendar().map((e) => e.title);

    for (const tone of ['warm', 'celtics'] as const) {
      const post = await sosGen.generatePost(tone, TEST_DATE, 'en');
      assert.equal(post.language, 'en');
      const serialized = JSON.stringify(post);

      for (const frenchTitle of allFrenchTitles) {
        assert.equal(
          serialized.includes(frenchTitle),
          false,
          `English SOS (${tone}) post must not contain French event title "${frenchTitle}"`
        );
      }

      assertCleanEnglish(serialized, `SosMarketingGenerator EN (${tone}) on ${TEST_DATE}`);
    }
  } finally {
    db.close();
  }
});

test('SosMarketingGenerator in "en" translates event titles on additional Boston event dates without French leakage', async () => {
  const db = setupSeededDb();
  try {
    const sosGen = new SosMarketingGenerator(new MCPServer(db));
    const allFrenchTitles = autonomousBostonData.getBostonEventsCalendar().map((e) => e.title);

    for (const date of ['2026-11-26', '2026-12-03']) {
      for (const tone of ['warm', 'celtics'] as const) {
        const post = await sosGen.generatePost(tone, date, 'en');
        assert.equal(post.language, 'en');
        const serialized = JSON.stringify(post);

        for (const frenchTitle of allFrenchTitles) {
          assert.equal(
            serialized.includes(frenchTitle),
            false,
            `English SOS (${tone}) on ${date} must not contain French event title "${frenchTitle}"`
          );
        }

        assertCleanEnglish(serialized, `SosMarketingGenerator EN (${tone}) on ${date}`);
      }
    }
  } finally {
    db.close();
  }
});
