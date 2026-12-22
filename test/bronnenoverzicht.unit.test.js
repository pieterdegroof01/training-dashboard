'use strict';
// B2: bronnenoverzicht (GET /api/bronnen) met de versheidsregels van Pieter,
// Nu synchroniseren, coachinvoer in de synclog en de laadvolgorde
// Strava/Hevy ophalen -> engine-staat rekenen. server.js wordt niet
// gerequired (start een poort); die kant wordt op de bron getoetst.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { newDb } = require('pg-mem');
const db = require('../db');
const bronnen = require('../bronnen');
const coachDataStore = require('../coachDataStore');
const { loadSources } = require('../public/js/load-order.js');

const SERVER_JS = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

// 18 december = wintertijd, Amsterdam = UTC+1.
const at = (localDateTime) => Date.parse(localDateTime + '+01:00');
const byId = (list, id) => list.find(b => b.id === id);
const ev = (source, kind, ok, occurred_at, extra = {}) => ({ source, kind, ok, occurred_at, item_count: ok ? 1 : null, error: ok ? null : 'Request failed with status code 401', ...extra });

// ── Algemeen ───────────────────────────────────────────────────────────────

test('overzicht bevat de acht bronnen met levert, voedt en manier', () => {
  const out = bronnen.evaluateBronnen({ nowMs: at('2026-12-18T10:00:00') });
  assert.deepStrictEqual(out.map(b => b.id), ['strava', 'hevy', 'garmin', 'gewicht', 'slaap', 'voeding', 'handmatig', 'coach']);
  for (const b of out) {
    assert.ok(b.levert && b.manier && b.voedt.length, b.id);
    assert.ok(['ok', 'verouderd', 'geen_data'].includes(b.status), b.id);
  }
  assert.deepStrictEqual(out.filter(b => b.synchroniseerbaar).map(b => b.id), ['strava', 'hevy', 'garmin']);
});

test('lokale tijd is Europe/Amsterdam, ook rond middernacht UTC', () => {
  assert.deepStrictEqual(bronnen.localParts(Date.parse('2026-12-18T23:30:00Z')), { date: '2026-12-19', hour: 0 });
  assert.deepStrictEqual(bronnen.localParts(Date.parse('2026-07-01T12:00:00Z')), { date: '2026-07-01', hour: 14 });
});

// ── Versheidsregel slaap: ouder dan 1 dag ──────────────────────────────────

test('slaap: nacht van vandaag of gisteren is vers, eergisteren verouderd', () => {
  const now = at('2026-12-18T09:00:00');
  for (const [datum, status] of [['2026-12-18', 'ok'], ['2026-12-17', 'ok'], ['2026-12-16', 'verouderd']]) {
    const s = byId(bronnen.evaluateBronnen({ nowMs: now, latest: { slaap: datum } }), 'slaap');
    assert.strictEqual(s.status, status, datum);
    assert.strictEqual(s.nieuwsteData, datum);
  }
  const oud = byId(bronnen.evaluateBronnen({ nowMs: now, latest: { slaap: '2026-12-16' } }), 'slaap');
  assert.match(oud.reden, /2 dagen oud/);
  assert.deepStrictEqual(oud.minderBetrouwbaar, ['Vandaag', 'Coach']);
  assert.ok(oud.gevolg);
});

test('slaap: geen enkele nacht = geen_data, geen tabs minder betrouwbaar', () => {
  const s = byId(bronnen.evaluateBronnen({ nowMs: at('2026-12-18T09:00:00') }), 'slaap');
  assert.strictEqual(s.status, 'geen_data');
  assert.deepStrictEqual(s.minderBetrouwbaar, []);
});

// ── Versheidsregel gewicht: ouder dan 7 dagen ──────────────────────────────

test('gewicht: 7 dagen oud is vers, 8 dagen oud verouderd en raakt Voeding en Voortgang', () => {
  const now = at('2026-12-18T09:00:00');
  assert.strictEqual(byId(bronnen.evaluateBronnen({ nowMs: now, latest: { gewicht: '2026-12-11' } }), 'gewicht').status, 'ok');
  const g = byId(bronnen.evaluateBronnen({ nowMs: now, latest: { gewicht: new Date('2026-12-10T00:00:00Z') } }), 'gewicht');
  assert.strictEqual(g.status, 'verouderd');
  assert.match(g.reden, /8 dagen oud/);
  assert.ok(g.minderBetrouwbaar.includes('Voeding') && g.minderBetrouwbaar.includes('Voortgang'));
});

// ── Versheidsregel voeding: vandaag leeg na 14:00 ──────────────────────────

test('voeding: vandaag leeg om 13:59 is nog vers, om 14:00 verouderd', () => {
  const latest = { voedingVandaag: 0, voedingLaatst: '2026-12-17T19:00:00Z' };
  assert.strictEqual(byId(bronnen.evaluateBronnen({ nowMs: at('2026-12-18T13:59:00'), latest }), 'voeding').status, 'ok');
  const v = byId(bronnen.evaluateBronnen({ nowMs: at('2026-12-18T14:00:00'), latest }), 'voeding');
  assert.strictEqual(v.status, 'verouderd');
  assert.match(v.reden, /14:00/);
  assert.deepStrictEqual(v.minderBetrouwbaar, ['Voeding', 'Coach']);
});

test('voeding: één gegeten regel vandaag houdt hem vers, ook \'s avonds', () => {
  const v = byId(bronnen.evaluateBronnen({ nowMs: at('2026-12-18T21:00:00'), latest: { voedingVandaag: 1, voedingLaatst: '2026-12-18T07:30:00Z' } }), 'voeding');
  assert.strictEqual(v.status, 'ok');
});

test('voeding: 14:00 geldt in lokale tijd (13:30 UTC is 14:30 in Amsterdam)', () => {
  const v = byId(bronnen.evaluateBronnen({ nowMs: Date.parse('2026-12-18T13:30:00Z'), latest: { voedingVandaag: 0 } }), 'voeding');
  assert.strictEqual(v.status, 'verouderd');
});

// ── Strava en Hevy: alleen verouderd bij een mislukte poging ──────────────

test('strava/hevy: oude data maar laatste poging gelukt = ok (geen tijdsgrens)', () => {
  const out = bronnen.evaluateBronnen({
    nowMs: at('2026-12-18T09:00:00'),
    events: [ev('strava', 'ophalen', true, '2026-12-18T07:00:00Z'), ev('hevy', 'ophalen', true, '2026-12-18T07:00:00Z')],
    latest: { strava: '2026-10-01T08:00:00Z', hevy: '2026-09-01T08:00:00Z' },
  });
  for (const id of ['strava', 'hevy']) {
    const b = byId(out, id);
    assert.strictEqual(b.status, 'ok', id);
    assert.strictEqual(b.laatstBinnen, '2026-12-18T07:00:00.000Z');
    assert.strictEqual(b.laatsteFout, null);
  }
});

test('strava: laatste poging mislukt = verouderd met actuele fout; daarna weer gelukt = ok, fout blijft zichtbaar', () => {
  const now = at('2026-12-18T09:00:00');
  const mislukt = [ev('strava', 'webhook', true, '2026-12-17T18:00:00Z'), ev('strava', 'ophalen', false, '2026-12-18T07:00:00Z')];
  const s = byId(bronnen.evaluateBronnen({ nowMs: now, events: mislukt, latest: { strava: '2026-12-17T17:00:00Z' } }), 'strava');
  assert.strictEqual(s.status, 'verouderd');
  assert.match(s.reden, /401/);
  assert.strictEqual(s.laatsteFout.actueel, true);
  assert.strictEqual(s.laatstBinnen, '2026-12-17T18:00:00.000Z');
  assert.ok(s.minderBetrouwbaar.includes('Week'));

  const hersteld = [...mislukt, ev('strava', 'sync', true, '2026-12-18T08:00:00Z')];
  const s2 = byId(bronnen.evaluateBronnen({ nowMs: now, events: hersteld }), 'strava');
  assert.strictEqual(s2.status, 'ok');
  assert.strictEqual(s2.laatsteFout.actueel, false);
  assert.deepStrictEqual(s2.minderBetrouwbaar, []);
});

test('hevy: mislukte poging maakt alleen Hevy verouderd, niet Strava', () => {
  const out = bronnen.evaluateBronnen({ nowMs: at('2026-12-18T09:00:00'), events: [ev('hevy', 'ophalen', false, '2026-12-18T08:00:00Z'), ev('strava', 'ophalen', true, '2026-12-18T08:00:00Z')] });
  assert.strictEqual(byId(out, 'hevy').status, 'verouderd');
  assert.strictEqual(byId(out, 'strava').status, 'ok');
});

test('strava: settings.lastSync van vóór de synclog telt als laatst binnen', () => {
  const s = byId(bronnen.evaluateBronnen({ nowMs: at('2026-12-18T09:00:00'), lastSync: '2026-12-01T10:00:00Z' }), 'strava');
  assert.strictEqual(s.laatstBinnen, '2026-12-01T10:00:00.000Z');
  assert.strictEqual(s.status, 'ok');
});

// ── Kanalen handmatig en coach ─────────────────────────────────────────────

test('handmatig en coach volgen de soort in de synclog, coachinvoer telt ook bij de bron zelf', () => {
  const out = bronnen.evaluateBronnen({
    nowMs: at('2026-12-18T09:00:00'),
    events: [ev('slaap', 'coach', true, '2026-12-18T07:00:00Z'), ev('voeding', 'handmatig', true, '2026-12-17T12:00:00Z')],
    latest: { slaap: '2026-12-18', voedingVandaag: 0 },
  });
  assert.strictEqual(byId(out, 'coach').laatstBinnen, '2026-12-18T07:00:00.000Z');
  assert.strictEqual(byId(out, 'coach').laatstePoging.soort, 'coach');
  assert.strictEqual(byId(out, 'handmatig').laatstBinnen, '2026-12-17T12:00:00.000Z');
  assert.strictEqual(byId(out, 'slaap').laatstBinnen, '2026-12-18T07:00:00.000Z');
  assert.strictEqual(byId(out, 'handmatig').status, 'ok');
  const leeg = bronnen.evaluateBronnen({ nowMs: at('2026-12-18T09:00:00') });
  assert.strictEqual(byId(leeg, 'coach').status, 'geen_data');
});

// ── Database: nieuwste data per bron en coachinvoer in de synclog ─────────

async function freshDb() {
  const mem = newDb();
  mem.public.none(`
    CREATE TABLE users (id BIGSERIAL PRIMARY KEY, username TEXT,
      goals JSONB NOT NULL DEFAULT '{}'::jsonb, settings JSONB NOT NULL DEFAULT '{}'::jsonb);
    CREATE TABLE activities (id BIGINT, user_id BIGINT NOT NULL, start_date TIMESTAMPTZ);
    CREATE TABLE hevy_workouts (user_id BIGINT NOT NULL, hevy_id TEXT NOT NULL, start_date TIMESTAMPTZ);
    CREATE TABLE weights (user_id BIGINT NOT NULL, date DATE NOT NULL, weight_kg NUMERIC(5,1), source TEXT, PRIMARY KEY (user_id, date));
    CREATE TABLE sleep (user_id BIGINT NOT NULL, date DATE NOT NULL, hours NUMERIC(4,2), quality SMALLINT, source TEXT, PRIMARY KEY (user_id, date));
    CREATE TABLE food_log (id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    ${db.SOURCE_EVENTS_SQL}
  `);
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  db._setPoolForTest(pool);
  await pool.query("INSERT INTO users (username) VALUES ('pieter')");
  return pool;
}

test('getSourceLatest: nieuwste activiteit, workout, gewicht, nacht; alleen gegeten regels van vandaag tellen', async () => {
  const pool = await freshDb();
  await pool.query(`INSERT INTO activities VALUES (1, 1, '2026-12-10T08:00:00Z'), (2, 1, '2026-12-17T08:00:00Z')`);
  await pool.query(`INSERT INTO hevy_workouts VALUES (1, 'a', '2026-12-16T18:00:00Z')`);
  await db.upsertWeight(1, '2026-12-01', 90.1, 'garmin');
  await db.upsertWeight(1, '2026-12-12', 89.8, 'garmin');
  await db.upsertSleep(1, '2026-12-17', { hours: 7, quality: 4, source: 'manual' });
  await pool.query(`INSERT INTO food_log (user_id, date, status) VALUES (1, '2026-12-18', 'gepland'), (1, '2026-12-17', 'gegeten')`);
  let l = await db.getSourceLatest(1, '2026-12-18');
  assert.strictEqual(new Date(l.strava).toISOString(), '2026-12-17T08:00:00.000Z');
  assert.strictEqual(new Date(l.hevy).toISOString(), '2026-12-16T18:00:00.000Z');
  assert.strictEqual(new Date(l.gewicht).toISOString().slice(0, 10), '2026-12-12');
  assert.strictEqual(new Date(l.slaap).toISOString().slice(0, 10), '2026-12-17');
  assert.strictEqual(l.voedingVandaag, 0, 'gepland telt niet');
  await pool.query(`INSERT INTO food_log (user_id, date, status) VALUES (1, '2026-12-18', 'gegeten')`);
  l = await db.getSourceLatest(1, '2026-12-18');
  assert.strictEqual(l.voedingVandaag, 1);
});

test('coachinvoer: gewicht en slaap via de coach komen als soort coach in de synclog', async () => {
  await freshDb();
  const rec = coachDataStore.createRecorder({
    db, userId: 1, todayISO: '2026-12-18',
    onRecorded: soort => db.recordSourceEvent(1, { source: soort, kind: 'coach', ok: true, count: 1 }),
  });
  await rec.run('leg_meting_vast', { soort: 'gewicht', gewicht_kg: 90 });
  await rec.run('leg_meting_vast', { soort: 'slaap', slaap_uren: 7 });
  const rows = await db.listSourceEvents(1);
  assert.deepStrictEqual(rows.map(r => [r.source, r.kind, r.ok]).sort(), [['gewicht', 'coach', true], ['slaap', 'coach', true]]);
});

test('coachinvoer: ongeldige meting logt niets; fout in de log laat de vastlegging niet falen', async () => {
  await freshDb();
  let calls = 0;
  const rec = coachDataStore.createRecorder({ db, userId: 1, todayISO: '2026-12-18', onRecorded: async () => { calls++; throw new Error('db weg'); } });
  const fout = await rec.run('leg_meting_vast', { soort: 'gewicht', gewicht_kg: 900 });
  assert.ok(fout.fout);
  assert.strictEqual(calls, 0);
  const ok = await rec.run('leg_meting_vast', { soort: 'gewicht', gewicht_kg: 90 });
  assert.ok(ok.vastgelegd);
  assert.strictEqual(calls, 1);
  assert.deepStrictEqual(await db.getWeightOn(1, '2026-12-18'), { kg: 90, source: 'coach' });
});

test('soort coach: CHECK op nieuwe tabel en migratie voor de bestaande tabel van B1', () => {
  assert.ok(db.SOURCE_EVENT_KINDS.includes('coach'));
  assert.match(db.SOURCE_EVENTS_SQL, /'handmatig','coach'\)/);
  assert.match(db.SOURCE_EVENTS_MIGRATE_SQL, /NOT LIKE '%coach%'/);
  const src = fs.readFileSync(path.join(__dirname, '..', 'db.js'), 'utf8');
  assert.match(src, /\$\{SOURCE_EVENTS_SQL\}\n\$\{SOURCE_EVENTS_MIGRATE_SQL\}/);
});

test('server.js: coachgesprek logt vastleggingen als soort coach', () => {
  assert.match(SERVER_JS, /onRecorded: \(soort\) => logSourceEvent\(ctx\.user\.id, \{ source: soort, kind: 'coach'/);
});

// ── Endpoints (op de bron getoetst) ────────────────────────────────────────

test('server.js: GET /api/bronnen en POST /api/bronnen/sync bestaan en gebruiken bronnen.js', () => {
  assert.match(SERVER_JS, /app\.get\('\/api\/bronnen'/);
  assert.match(SERVER_JS, /app\.post\('\/api\/bronnen\/sync'/);
  assert.match(SERVER_JS, /bronnen\.evaluateBronnen\(/);
  const post = SERVER_JS.slice(SERVER_JS.indexOf("app.post('/api/bronnen/sync'"), SERVER_JS.indexOf("app.get('/api/admin/integraties'"));
  assert.match(post, /syncStravaIncremental\(user\.id\)/);
  assert.match(post, /syncHevy\(user\.id\)/);
  assert.match(post, /status\(400\)/);
});

test('server.js: Strava- en Hevy-ophaling gedeeld door paginalading en Nu synchroniseren, Hevy pageSize 10', () => {
  assert.match(SERVER_JS, /app\.get\('\/api\/strava\/activities'[\s\S]{0,400}await syncStravaIncremental\(userId\)/);
  assert.match(SERVER_JS, /app\.get\('\/api\/hevy\/workouts'[\s\S]{0,900}await syncHevy\(userId\)/);
  const hevy = SERVER_JS.slice(SERVER_JS.indexOf('async function syncHevy'), SERVER_JS.indexOf("app.get('/api/hevy/workout/:hevyId/muscles'"));
  assert.match(hevy, /pageSize: 10/);
  assert.doesNotMatch(hevy, /pageSize: (?!10\b)\d+/);
});

// ── Laadvolgorde: Strava en Hevy ophalen -> rekenen ───────────────────────

const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));

test('laadvolgorde: state start pas als Strava én Hevy klaar zijn; die twee parallel, overige laders wachten niet', async () => {
  const log = [];
  await loadSources({
    others: [async () => { log.push('ander:start'); await tick(); log.push('ander:eind'); }],
    first: [
      async () => { log.push('hevy:start'); await tick(5); log.push('hevy:eind'); },
      async () => { log.push('strava:start'); await tick(15); log.push('strava:eind'); },
    ],
    state: async () => { log.push('state:start'); },
  });
  assert.ok(log.indexOf('state:start') > log.indexOf('strava:eind'), log.join(','));
  assert.ok(log.indexOf('state:start') > log.indexOf('hevy:eind'), log.join(','));
  assert.ok(log.indexOf('strava:start') < log.indexOf('hevy:eind'), 'Strava en Hevy lopen parallel');
  assert.ok(log.indexOf('ander:start') < log.indexOf('hevy:eind'), 'overige laders wachten niet');
});

test('laadvolgorde: Strava faalt -> staat wordt toch gerekend', async () => {
  let state = false;
  await loadSources({ first: [async () => { throw new Error('Strava weg'); }, async () => {}], state: async () => { state = true; } });
  assert.strictEqual(state, true);
});

test('app.js: loadRecentActs (Strava-sync) en loadHevy lopen vóór loadFullState', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
  const sync = src.match(/async function syncAll\(\) \{[\s\S]*?\n\}/)[0];
  const call = sync.match(/PFLoadOrder\.loadSources\(\{[\s\S]*?\}\);/)[0];
  assert.match(call, /first: \[[^\]]*loadHevy[^\]]*\]/);
  assert.match(call, /first: \[[^\]]*loadRecentActs[^\]]*\]/);
  assert.doesNotMatch(call.match(/others: \[[^\]]*\]/)[0], /loadRecentActs|loadHevy/);
  assert.match(call, /state: [\s\S]*weekplan\/koppelen[\s\S]*return loadFullState\(\)/, 'eerst koppelen, dan de staat rekenen');
});

// ── Paginalading LT4: eerst uit de database, sync op de achtergrond ────────

const { loadThenSync } = require('../public/js/load-order.js');

test('loadThenSync: pagina staat er zonder op de sync te wachten; sync start daarna', async () => {
  const log = [];
  let syncKlaar;
  const { loaded, synced } = loadThenSync({
    loaders: [async () => { await tick(5); log.push('db:a'); }, async () => { await tick(10); log.push('db:staat'); }],
    sync: () => { log.push('sync:start'); return new Promise(r => { syncKlaar = r; }); },
    onNew: async () => { log.push('ververs'); },
  });
  let syncDone = false;
  synced.then(() => { syncDone = true; });
  await loaded; // lost op terwijl de sync nog loopt
  await tick(1);
  assert.deepStrictEqual(log, ['db:a', 'db:staat', 'sync:start'], 'sync start pas na de database-laders');
  assert.strictEqual(syncDone, false, 'lading wachtte niet op de sync');
  syncKlaar(2);
  assert.strictEqual(await synced, 2);
  assert.deepStrictEqual(log.slice(3), ['ververs']);
});

test('loadThenSync: niets nieuw -> geen verversing; sync faalt -> pagina blijft staan', async () => {
  let ververst = 0;
  const a = loadThenSync({ loaders: [async () => {}], sync: async () => 0, onNew: () => { ververst++; } });
  assert.strictEqual(await a.synced, 0);
  const b = loadThenSync({ loaders: [async () => { throw new Error('db weg'); }], sync: async () => { throw new Error('Strava weg'); }, onNew: () => { ververst++; } });
  assert.strictEqual(await b.synced, 0);
  assert.strictEqual(ververst, 0);
});

test('app.js: paginalading leest bronnen met ?sync=0 parallel aan de staat en synct op de achtergrond', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
  const page = src.match(/async function loadPage\(\) \{[\s\S]*?\n\}/)[0];
  assert.match(page, /loadThenSync\(/);
  assert.match(page, /loadHevy\(\{ sync: false \}\)/);
  assert.match(page, /loadRecentActs\(\{ sync: false \}\)/);
  assert.match(page, /loadFullState/);
  assert.match(page, /sync: syncSourcesInBackground/);
  assert.match(src, /pfRunSplash\(loadPage\(\)\)/);
  const bg = src.match(/async function syncSourcesInBackground\(\) \{[\s\S]*?\n\}/)[0];
  assert.match(bg, /\/api\/bronnen\/sync/);
});

test('server: GET Strava-activiteiten en Hevy-workouts slaan de externe sync over bij ?sync=0', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const strava = src.match(/app\.get\('\/api\/strava\/activities'[\s\S]*?\n\}\);/)[0];
  assert.match(strava, /if \(req\.query\.sync !== '0'\) \{\s*try \{ await syncStravaIncremental/);
  const hevy = src.match(/app\.get\('\/api\/hevy\/workouts'[\s\S]*?\n\}\);/)[0];
  assert.ok(hevy.indexOf("req.query.sync === '0'") < hevy.indexOf('await syncHevy('));
});
