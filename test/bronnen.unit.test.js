'use strict';
// B1: synclog source_events, Strava-tokenrotatie in de database en de
// laadvolgorde Hevy ophalen -> engine-staat rekenen.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { newDb } = require('pg-mem');
const db = require('../db');
const { createStravaTokenManager } = require('../stravaToken');
const { loadSources } = require('../public/js/load-order.js');

async function freshDb() {
  const mem = newDb();
  mem.public.none(`
    CREATE TABLE users (id BIGSERIAL PRIMARY KEY, username TEXT);
    ${db.SOURCE_EVENTS_SQL}
  `);
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  db._setPoolForTest(pool);
  await pool.query("INSERT INTO users (username) VALUES ('pieter')");
  return pool;
}

// ── Synclog ────────────────────────────────────────────────────────────────

test('migratie is idempotent en initSchema draait hem', async () => {
  await freshDb();
  const src = fs.readFileSync(path.join(__dirname, '..', 'db.js'), 'utf8');
  assert.match(src, /\$\{SOURCE_EVENTS_SQL\}/);
  assert.match(db.SOURCE_EVENTS_SQL, /CREATE TABLE IF NOT EXISTS source_events/);
  assert.match(db.SOURCE_EVENTS_SQL, /CREATE TABLE IF NOT EXISTS integration_tokens/);
  // Idempotent: elke CREATE draagt IF NOT EXISTS (initSchema draait bij elke start).
  // pg-mem kan een tweede CREATE ... IF NOT EXISTS met constraints niet parsen.
  const creates = db.SOURCE_EVENTS_SQL.match(/CREATE (TABLE|INDEX)[^\n]*/g);
  assert.strictEqual(creates.length, 3);
  for (const c of creates) assert.match(c, /IF NOT EXISTS/, c);
});

test('recordSourceEvent: gelukte en mislukte poging, nieuwste eerst', async () => {
  await freshDb();
  await db.recordSourceEvent(1, { source: 'hevy', kind: 'ophalen', ok: true, count: 2 }, new Date('2026-12-18T08:00:00Z'));
  await db.recordSourceEvent(1, { source: 'strava', kind: 'sync', ok: false, error: 'Request failed with status code 401' }, new Date('2026-12-18T09:00:00Z'));
  const rows = await db.listSourceEvents(1);
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows[0].source, 'strava');
  assert.strictEqual(rows[0].ok, false);
  assert.strictEqual(rows[0].error, 'Request failed with status code 401');
  assert.strictEqual(rows[1].item_count, 2);
  assert.strictEqual(rows[1].error, null);
});

test('recordSourceEvent: onbekende bron of soort wordt geweigerd, foutreden ingekort', async () => {
  await freshDb();
  await assert.rejects(db.recordSourceEvent(1, { source: 'fitbit', kind: 'sync', ok: true }), /onbekende bron/);
  await assert.rejects(db.recordSourceEvent(1, { source: 'hevy', kind: 'cron', ok: true }), /onbekende soort/);
  const row = await db.recordSourceEvent(1, { source: 'gewicht', kind: 'import', ok: false, error: 'x'.repeat(1000) });
  assert.strictEqual(row.error.length, 300);
});

test('recordSourceEvent: regels ouder dan 180 dagen verdwijnen', async () => {
  await freshDb();
  await db.recordSourceEvent(1, { source: 'slaap', kind: 'handmatig', ok: true, count: 1 }, new Date('2026-01-01T00:00:00Z'));
  await db.recordSourceEvent(1, { source: 'slaap', kind: 'handmatig', ok: true, count: 1 }, new Date('2026-12-18T00:00:00Z'));
  const rows = await db.listSourceEvents(1);
  assert.strictEqual(rows.length, 1);
});

test('server.js logt elke bron: Strava (webhook, sync, ophalen), Hevy, gewicht, slaap, voeding', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  for (const [source, kind] of [
    ['strava', 'webhook'], ['strava', 'sync'], ['strava', 'ophalen'], ['hevy', 'ophalen'],
    ['gewicht', 'import'], ['gewicht', 'handmatig'], ['slaap', 'handmatig'], ['voeding', 'handmatig'],
  ]) {
    assert.ok(src.includes(`source: '${source}', kind: '${kind}'`), `${source}/${kind} ontbreekt`);
  }
});

test('Hevy pageSize blijft 10', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const sizes = [...src.matchAll(/pageSize:\s*(\d+)/g)].map(m => Number(m[1]));
  assert.ok(sizes.length > 0);
  for (const n of sizes) assert.ok(n <= 10, `pageSize ${n} > 10`);
});

// ── Strava-tokenrotatie ────────────────────────────────────────────────────

function fakeStrava({ accept, rotateTo }) {
  const calls = [];
  const post = async (url, body) => {
    calls.push(body.refresh_token);
    if (!accept.includes(body.refresh_token)) {
      const e = new Error('Request failed with status code 400'); e.response = { status: 400 }; throw e;
    }
    return { data: { access_token: 'acc-' + calls.length, expires_at: 10_000, refresh_token: rotateTo ?? body.refresh_token } };
  };
  return { post, calls };
}

function manager({ strava, store, env, now = () => 1_000 }) {
  return createStravaTokenManager({
    post: strava.post,
    loadToken: async () => store.token,
    saveToken: async (t) => { store.token = t; store.saves++; },
    envToken: () => env,
    clientId: () => 'id', clientSecret: () => 'secret',
    nowSec: now, warn: () => {},
  });
}

test('tokenrotatie: lege database -> env als eerste terugval, nieuw token bewaard', async () => {
  const strava = fakeStrava({ accept: ['env-1'], rotateTo: 'rot-2' });
  const store = { token: null, saves: 0 };
  const m = manager({ strava, store, env: 'env-1' });
  assert.strictEqual(await m.getToken(), 'acc-1');
  assert.deepStrictEqual(strava.calls, ['env-1']);
  assert.strictEqual(store.token, 'rot-2');
});

test('tokenrotatie: na een redeploy wint het databasetoken van env', async () => {
  const strava = fakeStrava({ accept: ['rot-2'], rotateTo: 'rot-3' });
  const store = { token: 'rot-2', saves: 0 };
  const m = manager({ strava, store, env: 'env-1' });   // nieuw proces, lege cache
  await m.getToken();
  assert.deepStrictEqual(strava.calls, ['rot-2'], 'oude env-token niet gebruikt');
  assert.strictEqual(store.token, 'rot-3');
});

test('tokenrotatie: zelfde token terug -> geen onnodige schrijfactie', async () => {
  const strava = fakeStrava({ accept: ['rot-2'] });
  const store = { token: 'rot-2', saves: 0 };
  await manager({ strava, store, env: 'env-1' }).getToken();
  assert.strictEqual(store.saves, 0);
});

test('tokenrotatie: geldig access token in cache -> geen refresh', async () => {
  const strava = fakeStrava({ accept: ['rot-2'] });
  const store = { token: 'rot-2', saves: 0 };
  const m = manager({ strava, store, env: null });
  await m.getToken();
  await m.getToken();
  assert.strictEqual(strava.calls.length, 1);
});

test('tokenrotatie: databasetoken afgewezen -> één poging met een nieuw env-token', async () => {
  const strava = fakeStrava({ accept: ['env-nieuw'], rotateTo: 'rot-9' });
  const store = { token: 'ingetrokken', saves: 0 };
  const m = manager({ strava, store, env: 'env-nieuw' });
  assert.strictEqual(await m.getToken(), 'acc-2');
  assert.deepStrictEqual(strava.calls, ['ingetrokken', 'env-nieuw']);
  assert.strictEqual(store.token, 'rot-9');
});

test('tokenrotatie: afgewezen en env gelijk -> fout, geen lus', async () => {
  const strava = fakeStrava({ accept: [] });
  const store = { token: 'x', saves: 0 };
  await assert.rejects(manager({ strava, store, env: 'x' }).getToken(), /status code 400/);
  assert.strictEqual(strava.calls.length, 1);
});

test('tokenrotatie: database onbereikbaar -> geroteerd token blijft in het geheugen', async () => {
  let n = 0;
  const strava = fakeStrava({ accept: ['env-1', 'rot-a'], rotateTo: undefined });
  strava.post = async (url, body) => { n++; return { data: { access_token: 'a' + n, expires_at: n === 1 ? 0 : 10_000, refresh_token: 'rot-a' } }; };
  const sent = [];
  const wrapped = { post: async (u, b) => { sent.push(b.refresh_token); return strava.post(u, b); } };
  const m = createStravaTokenManager({
    post: wrapped.post,
    loadToken: async () => { throw new Error('db weg'); },
    saveToken: async () => { throw new Error('db weg'); },
    envToken: () => 'env-1', clientId: () => 'id', clientSecret: () => 's',
    nowSec: () => 1_000, warn: () => {},
  });
  await m.getToken();           // verloopt meteen (expires_at 0)
  await m.getToken();
  assert.deepStrictEqual(sent, ['env-1', 'rot-a']);
});

// ── Laadvolgorde ───────────────────────────────────────────────────────────

const tick = () => new Promise(r => setTimeout(r, 5));

test('laadvolgorde: state start pas als Hevy klaar is, overige laders parallel', async () => {
  const log = [];
  await loadSources({
    others: [async () => { log.push('strava:start'); await tick(); log.push('strava:eind'); }],
    hevy: async () => { log.push('hevy:start'); await tick(); log.push('hevy:eind'); },
    state: async () => { log.push('state:start'); },
  });
  assert.ok(log.indexOf('state:start') > log.indexOf('hevy:eind'), log.join(','));
  assert.ok(log.indexOf('strava:start') < log.indexOf('hevy:eind'), 'overige laders wachten niet op Hevy');
});

test('laadvolgorde: Hevy faalt -> staat wordt toch gerekend', async () => {
  let state = false;
  const results = await loadSources({ others: [], hevy: async () => { throw new Error('Hevy weg'); }, state: async () => { state = true; } });
  assert.strictEqual(state, true);
  assert.strictEqual(results.length, 1);
});

test('app.js gebruikt de laadvolgorde en roept loadFullState niet parallel met loadHevy aan', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
  const sync = src.match(/async function syncAll\(\) \{[\s\S]*?\n\}/)[0];
  assert.match(sync, /PFLoadOrder\.loadSources\(/);
  assert.doesNotMatch(sync, /Promise\.allSettled\(\[[^\]]*loadHevy\(\)/);
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.ok(html.indexOf('/js/load-order.js') < html.indexOf('/js/app.js'));
});
