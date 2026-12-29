'use strict';
// B4: Garmin Personal API. Token, omzetting van antwoorden, ophaalvenster en
// het wegschrijven met voorrang voor eigen invoer.
const test = require('node:test');
const assert = require('node:assert');
const { newDb } = require('pg-mem');
const db = require('../db');
const g = require('../garmin');
const { evaluateBronnen } = require('../bronnen');

function jwt(exp) {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'none' })}.${b64({ exp })}.sig`;
}

// ── Token ──────────────────────────────────────────────────────────────────

test('token: ruilt de key met ApiKey-header, cachet tot een uur voor exp', async () => {
  let now = 1_000_000;
  const posts = [];
  const client = g.createGarminClient({
    apiKey: () => ' sleutel ',
    nowSec: () => now,
    post: async (url, body, opts) => { posts.push({ url, opts }); return { data: jwt(now + 24 * 3600) + '\n' }; },
    get: async () => ({ status: 200, data: [] }),
  });
  const t1 = await client.getToken();
  assert.strictEqual(posts.length, 1);
  assert.strictEqual(posts[0].url, g.BASE_URL + g.TOKEN_PATH);
  assert.strictEqual(posts[0].opts.headers.Authorization, 'ApiKey sleutel');
  assert.strictEqual(await client.getToken(), t1);
  now += 23 * 3600 + 1; // binnen het verversvenster
  await client.getToken();
  assert.strictEqual(posts.length, 2);
});

test('token: ontbrekende key en geweigerde key geven een leesbare fout zonder key', async () => {
  const leeg = g.createGarminClient({ apiKey: () => '', post: async () => ({}), get: async () => ({}) });
  await assert.rejects(leeg.getToken(), /GARMIN_API_KEY ontbreekt/);
  const fout = g.createGarminClient({
    apiKey: () => 'geheim123',
    post: async () => { const e = new Error('x'); e.response = { status: 401 }; throw e; },
    get: async () => ({}),
  });
  await assert.rejects(fout.getToken(), err => /HTTP 401/.test(err.message) && !/geheim123/.test(err.message));
});

test('client: juiste paden, bearer-header, 204 is geen data, 401 wist het token', async () => {
  const gets = [];
  let status = 200;
  const client = g.createGarminClient({
    apiKey: () => 'k',
    post: async () => ({ data: jwt(Math.floor(Date.now() / 1000) + 86400) }),
    get: async (url, opts) => {
      gets.push({ url, opts });
      if (status === 401) { const e = new Error('x'); e.response = { status: 401 }; throw e; }
      return status === 204 ? { status: 204, data: '' } : { status: 200, data: { ok: 1 } };
    },
  });
  await client.sleepSummaries('2026-12-07', '2026-12-20');
  await client.weightRange('2026-12-07', '2026-12-20');
  await client.hrvSummaries('2026-12-07', '2026-12-20');
  await client.dailySummaries('2026-12-07', '2026-12-20');
  assert.deepStrictEqual(gets.map(x => x.url.replace(g.BASE_URL, '')), [
    '/sleep-service/sleep/dailySleepSummariesByDate',
    '/weight-service/weight/range/2026-12-07/2026-12-20',
    '/hrv-service/hrv/daily/2026-12-07/2026-12-20',
    '/usersummary-service/v2/dailysummaries',
  ]);
  assert.deepStrictEqual(gets[0].opts.params, { startDate: '2026-12-07', endDate: '2026-12-20' });
  assert.match(gets[0].opts.headers.Authorization, /^Bearer /);
  status = 204;
  assert.strictEqual(await client.sleepSummaries('2026-12-20', '2026-12-20'), null);
  status = 401;
  await assert.rejects(client.hrvSummaries('2026-12-20', '2026-12-20'), /HTTP 401/);
  assert.strictEqual(client.cache.token, null);
});

// ── Omzetting ──────────────────────────────────────────────────────────────

test('parseSleep: uren uit sleepTimeSeconds, score uit sleepScores.overall, lege nachten weg', () => {
  const out = g.parseSleep([
    { calendarDate: '2026-12-19', sleepTimeSeconds: 27000, sleepScores: { overall: { value: 81, qualifierKey: 'GOOD' } } },
    { calendarDate: '2026-12-20', sleepTimeSeconds: 25200 },
    { calendarDate: '2026-12-18', sleepTimeSeconds: null },
    { calendarDate: 'gisteren', sleepTimeSeconds: 1000 },
  ]);
  assert.deepStrictEqual(out, [
    { date: '2026-12-19', hours: 7.5, score: 81 },
    { date: '2026-12-20', hours: 7, score: null },
  ]);
  assert.deepStrictEqual(g.parseSleep(null), []);
});

test('parseWeights: latestWeight per dag, gram wordt kg, onzin valt weg', () => {
  const out = g.parseWeights({ dailyWeightSummaries: [
    { summaryDate: '2026-12-19', latestWeight: { weight: 78.46 } },
    { summaryDate: '2026-12-20', latestWeight: { weight: 78300 } },
    { summaryDate: '2026-12-18', latestWeight: { weight: 5 } },
    { summaryDate: '2026-12-17', latestWeight: null },
  ] });
  assert.deepStrictEqual(out, [{ date: '2026-12-19', kg: 78.5 }, { date: '2026-12-20', kg: 78.3 }]);
});

test('parseHrv, parseRestingHr en mergeDaily', () => {
  const hrv = g.parseHrv({ hrvSummaries: [
    { calendarDate: '2026-12-20', lastNightAvg: 62, weeklyAvg: 58, status: 'BALANCED' },
    { calendarDate: '2026-12-19', lastNightAvg: null, weeklyAvg: null },
  ] });
  const rhr = g.parseRestingHr({ data: [
    { calendarDate: '2026-12-20', heartRate: { restingValue: 47 } },
    { calendarDate: '2026-12-18', heartRate: { restingValue: 49 } },
  ] });
  assert.deepStrictEqual(g.mergeDaily(hrv, rhr), [
    { date: '2026-12-18', hrvLastNight: null, hrvWeeklyAvg: null, hrvStatus: null, restingHr: 49 },
    { date: '2026-12-20', hrvLastNight: 62, hrvWeeklyAvg: 58, hrvStatus: 'BALANCED', restingHr: 47 },
  ]);
});

test('fetchGarminWindow: 14 dagen tot en met vandaag, deelfout laat de rest door', async () => {
  const calls = [];
  const fail = () => { throw new Error('weight-service: HTTP 500'); };
  const client = {
    sleepSummaries: async (s, e) => { calls.push([s, e]); return [{ calendarDate: e, sleepTimeSeconds: 28800 }]; },
    weightRange: async () => fail(),
    hrvSummaries: async () => null,
    dailySummaries: async () => ({ data: [] }),
  };
  const win = await g.fetchGarminWindow(client, '2026-12-20');
  assert.deepStrictEqual(calls[0], ['2026-12-07', '2026-12-20']);
  assert.strictEqual(win.sleep.length, 1);
  assert.deepStrictEqual(win.weights, []);
  assert.deepStrictEqual(win.errors, ['weight-service: HTTP 500']);
  const allesFout = { sleepSummaries: fail, weightRange: fail, hrvSummaries: fail, dailySummaries: fail };
  await assert.rejects(g.fetchGarminWindow(allesFout, '2026-12-20'), /HTTP 500/);
});

test('garminDue: hooguit elke 3 uur', () => {
  const now = Date.parse('2026-12-20T12:00:00Z');
  assert.strictEqual(g.garminDue(null, now), true);
  assert.strictEqual(g.garminDue('2026-12-20T10:00:00Z', now), false);
  assert.strictEqual(g.garminDue('2026-12-20T09:00:00Z', now), true);
});

// ── Opslag ─────────────────────────────────────────────────────────────────

async function freshDb() {
  const mem = newDb();
  mem.public.none(`
    CREATE TABLE users (id BIGSERIAL PRIMARY KEY, username TEXT);
    CREATE TABLE weights (user_id BIGINT NOT NULL, date DATE NOT NULL, weight_kg NUMERIC(5,1), source TEXT, PRIMARY KEY (user_id, date));
    CREATE TABLE sleep (user_id BIGINT NOT NULL, date DATE NOT NULL, hours NUMERIC(4,2), quality SMALLINT, source TEXT, PRIMARY KEY (user_id, date));
    ${db.GARMIN_SQL}
  `);
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  db._setPoolForTest(pool);
  await pool.query("INSERT INTO users (username) VALUES ('pieter')");
  return pool;
}

test('applyGarminSync: schrijft nieuw, laat eigen invoer staan, tweede ronde schrijft niets', async () => {
  const pool = await freshDb();
  await pool.query("INSERT INTO sleep (user_id, date, hours, quality, source) VALUES (1, '2026-12-19', 6.5, 4, 'manual')");
  await pool.query("INSERT INTO sleep (user_id, date, hours, quality, source) VALUES (1, '2026-12-18', 7.0, 3, 'garmin')");
  await pool.query("INSERT INTO weights (user_id, date, weight_kg, source) VALUES (1, '2026-12-19', 79.0, 'manual')");
  const win = {
    start: '2026-12-07', end: '2026-12-20',
    sleep: [
      { date: '2026-12-18', hours: 7.25, score: 70 },
      { date: '2026-12-19', hours: 7.5, score: 81 },
      { date: '2026-12-20', hours: 8, score: 88 },
    ],
    weights: [{ date: '2026-12-19', kg: 78.4 }, { date: '2026-12-20', kg: 78.2 }],
    daily: [{ date: '2026-12-20', hrvLastNight: 62, hrvWeeklyAvg: 58, hrvStatus: 'BALANCED', restingHr: 47 }],
  };
  const r1 = await db.applyGarminSync(1, win);
  assert.deepStrictEqual(r1, { sleep: 3, weights: 1, daily: 1 });

  const sleep = await db.getSleep(1);
  assert.deepStrictEqual(sleep['2026-12-19'], { hours: 6.5, quality: 4, score: 81, source: 'manual' });
  assert.deepStrictEqual(sleep['2026-12-18'], { hours: 7.25, quality: 3, score: 70, source: 'garmin' });
  assert.deepStrictEqual(sleep['2026-12-20'], { hours: 8, quality: null, score: 88, source: 'garmin' });
  const w = await db.getWeights(1);
  assert.deepStrictEqual(w.map(x => [x.weight_kg, x.source]), [[79, 'manual'], [78.2, 'garmin']]);
  const daily = await db.getGarminDaily(1);
  assert.deepStrictEqual(daily, [{ date: '2026-12-20', hrvLastNight: 62, hrvWeeklyAvg: 58, hrvStatus: 'BALANCED', restingHr: 47 }]);

  const r2 = await db.applyGarminSync(1, win);
  assert.deepStrictEqual(r2, { sleep: 0, weights: 0, daily: 1 });
});

test('recordSourceEvent kent bron garmin', async () => {
  const mem = newDb();
  mem.public.none(`CREATE TABLE users (id BIGSERIAL PRIMARY KEY, username TEXT); ${db.SOURCE_EVENTS_SQL}`);
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  db._setPoolForTest(pool);
  await pool.query("INSERT INTO users (username) VALUES ('pieter')");
  const row = await db.recordSourceEvent(1, { source: 'garmin', kind: 'ophalen', ok: true, count: 2 });
  assert.strictEqual(row.source, 'garmin');
});

// ── Bronnenoverzicht ───────────────────────────────────────────────────────

test('bronnen: Garmin is synchroniseerbaar, verouderd alleen na mislukte poging', () => {
  const nowMs = Date.parse('2026-12-20T12:00:00Z');
  const leeg = evaluateBronnen({ nowMs }).find(b => b.id === 'garmin');
  assert.strictEqual(leeg.status, 'geen_data');
  assert.strictEqual(leeg.synchroniseerbaar, true);
  const events = [
    { source: 'garmin', kind: 'ophalen', ok: true, item_count: 2, occurred_at: '2026-12-20T08:00:00Z' },
    { source: 'garmin', kind: 'ophalen', ok: false, error: 'Token ophalen: HTTP 401', occurred_at: '2026-12-20T11:00:00Z' },
  ];
  const fout = evaluateBronnen({ nowMs, events }).find(b => b.id === 'garmin');
  assert.strictEqual(fout.status, 'verouderd');
  assert.match(fout.reden, /HTTP 401/);
  const ok = evaluateBronnen({ nowMs, events: events.slice(0, 1) }).find(b => b.id === 'garmin');
  assert.strictEqual(ok.status, 'ok');
  assert.strictEqual(ok.laatstBinnen, '2026-12-20T08:00:00.000Z');
});

// ── Readiness: lege kwaliteit is geen 0 ────────────────────────────────────

test('computeSleepMetrics: nacht zonder kwaliteit telt alleen op uren', () => {
  const { computeSleepMetrics } = require('../engine');
  const zonder = computeSleepMetrics([{ date: '2026-12-20', hours: 8, quality: null }]);
  assert.strictEqual(zonder.sleepScore, 100);
  const met = computeSleepMetrics([{ date: '2026-12-20', hours: 8, quality: 3 }]);
  assert.strictEqual(met.sleepScore, Math.round((1 * 0.6 + 0.6 * 0.4) * 100));
});

const backfillOpts = (applied = []) => ({
  apply: async w => { applied.push(w); return { weights: w.weights.length, daily: w.daily.length }; },
  sleepFn: async () => {},
});
const backfillClient = weightRange => ({ weightRange, hrvSummaries: async () => null, dailySummaries: async () => ({ data: [] }) });

test('backfillGarmin: loopt door een leeg jaar heen, ook zonder previousDateWeight', async () => {
  const ranges = [];
  const metingen = ['2025-02-14', '2024-03-20', '2016-09-07'];
  const client = backfillClient(async (s, e) => {
    ranges.push([s, e]);
    return {
      dailyWeightSummaries: metingen.filter(d => d >= s && d <= e).map(d => ({ summaryDate: d, latestWeight: { weight: 80 } })),
      previousDateWeight: null,
    };
  });
  const t = await g.backfillGarmin(client, '2026-12-20', backfillOpts());
  assert.strictEqual(t.vensters, 15);
  assert.strictEqual(t.gewicht, 3);
  assert.strictEqual(t.oudsteGewicht, '2016-09-07');
  assert.strictEqual(t.gewichtFouten, 0);
  assert.strictEqual(ranges[0][0], '2025-12-21');
  // Vensters sluiten op elkaar aan: geen dag dubbel, geen dag gemist.
  for (let i = 1; i < ranges.length; i++) assert.strictEqual(ranges[i][1], g.shiftDate(ranges[i - 1][0], -1));
});

test('backfillGarmin: een mislukt venster telt als fout en houdt oudere jaren niet tegen', async () => {
  let n = 0;
  const client = backfillClient(async (s, e) => {
    if (++n === 2) throw new Error('HTTP 429');
    return { dailyWeightSummaries: [{ summaryDate: e, latestWeight: { weight: 80 } }] };
  });
  const t = await g.backfillGarmin(client, '2026-12-20', { ...backfillOpts(), maxWindows: 4 });
  assert.strictEqual(t.vensters, 4);
  assert.strictEqual(t.gewicht, 3);
  assert.strictEqual(t.gewichtFouten, 1);
  assert.match(t.fouten[0], /HTTP 429/);
});

test('backfillGarmin: stopt na twee mislukte vensters op rij', async () => {
  const client = backfillClient(async () => { throw new Error('HTTP 401'); });
  const t = await g.backfillGarmin(client, '2026-12-20', backfillOpts());
  assert.strictEqual(t.vensters, 2);
  assert.strictEqual(t.gewichtFouten, 2);
});
