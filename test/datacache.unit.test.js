'use strict';
// Laadtijd maatregel 3 (LT3): geheugencache voor data en engine-uitkomsten.
const test = require('node:test');
const assert = require('node:assert');
const { createDataCache, isReadOnlySql, touchesInputTables } = require('../dataCache');

const TABLES = /\b(activities|sleep|goals)\b/i;

test('isReadOnlySql: lezen versus schrijven', () => {
  assert.strictEqual(isReadOnlySql('SELECT * FROM activities'), true);
  assert.strictEqual(isReadOnlySql('  -- uitleg\n  select 1'), true);
  assert.strictEqual(isReadOnlySql('WITH x AS (SELECT 1) SELECT * FROM x'), true);
  assert.strictEqual(isReadOnlySql('BEGIN'), true);
  assert.strictEqual(isReadOnlySql('SELECT updated_at, refresh_token FROM t'), true);
  assert.strictEqual(isReadOnlySql('INSERT INTO sleep VALUES (1)'), false);
  assert.strictEqual(isReadOnlySql('WITH d AS (DELETE FROM goals RETURNING *) SELECT * FROM d'), false);
  assert.strictEqual(isReadOnlySql('COMMIT'), false);
  assert.strictEqual(isReadOnlySql('ALTER TABLE x ADD COLUMN y int'), false);
  assert.strictEqual(isReadOnlySql(undefined), false);
});

test('touchesInputTables: alleen invoertabellen en DDL tellen', () => {
  assert.strictEqual(touchesInputTables('INSERT INTO source_events (a) VALUES (1)', TABLES), false);
  assert.strictEqual(touchesInputTables('UPDATE users SET ai_insights = $1', TABLES), false);
  assert.strictEqual(touchesInputTables('INSERT INTO activities (a) VALUES (1)', TABLES), true);
  assert.strictEqual(touchesInputTables('DELETE FROM sleep WHERE id = 1', TABLES), true);
  assert.strictEqual(touchesInputTables('CREATE TABLE foo (a int)', TABLES), true);
  assert.strictEqual(touchesInputTables('INSERT INTO source_events (a) VALUES (1)', null), true);
});

function setup(opts = {}) {
  let fp = 'A';
  let fpCalls = 0;
  let t = 1000;
  const cache = createDataCache({
    fingerprint: async () => { fpCalls++; return fp; },
    trustMs: 10000, now: () => t, ...opts,
  });
  return { cache, setFp: v => { fp = v; }, fpCalls: () => fpCalls, advance: ms => { t += ms; } };
}

test('cache: tweede lezing uit het geheugen, gelijktijdige lezingen gedeeld', async () => {
  const { cache } = setup();
  let reads = 0;
  const load = async () => { reads++; return [{ id: 1 }]; };
  const [a, b] = await Promise.all([cache.cached('acts', 1, load), cache.cached('acts', 1, load)]);
  await cache.cached('acts', 1, load);
  assert.strictEqual(reads, 1);
  assert.deepStrictEqual(a, b);
});

test('cache: aanroeper krijgt een kopie en kan de cache niet beschadigen', async () => {
  const { cache } = setup();
  const first = await cache.cached('acts', 1, async () => [{ id: 2 }, { id: 1 }]);
  first.sort((x, y) => x.id - y.id);
  first[0].extra = true;
  const second = await cache.cached('acts', 1, async () => assert.fail('mag niet opnieuw lezen'));
  assert.deepStrictEqual(second, [{ id: 2 }, { id: 1 }]);
});

test('cache: schrijfactie van de app (generatie) maakt ongeldig', async () => {
  const { cache } = setup();
  let reads = 0;
  const load = async () => ++reads;
  await cache.cached('x', 1, load);
  cache.bump();
  assert.strictEqual(await cache.cached('x', 1, load), 2);
});

test('cache: schrijfactie van buiten (andere stempel) valt op na het vertrouwensvenster', async () => {
  const { cache, setFp, advance, fpCalls } = setup();
  let reads = 0;
  const load = async () => ++reads;
  await cache.cached('x', 1, load);
  setFp('B');
  assert.strictEqual(await cache.cached('x', 1, load), 1, 'binnen het venster geen nieuwe stempel');
  assert.strictEqual(fpCalls(), 1);
  advance(10001);
  assert.strictEqual(await cache.cached('x', 1, load), 2);
  assert.strictEqual(fpCalls(), 2);
});

test('cache: ttl en extraKey', async () => {
  const { cache, advance } = setup();
  let reads = 0;
  const load = async () => ++reads;
  await cache.cached('e', 1, load, { ttlMs: 5000, extraKey: 'u1' });
  assert.strictEqual(await cache.cached('e', 1, load, { ttlMs: 5000, extraKey: 'u1' }), 1);
  assert.strictEqual(await cache.cached('e', 1, load, { ttlMs: 5000, extraKey: 'u2' }), 2, 'andere userrij = opnieuw');
  advance(6000);
  assert.strictEqual(await cache.cached('e', 1, load, { ttlMs: 5000, extraKey: 'u2' }), 3, 'te oud = opnieuw');
});

test('cache: stempel mislukt of cache uit = gewoon lezen', async () => {
  const failing = createDataCache({ fingerprint: async () => { throw new Error('weg'); } });
  const warn = console.warn; console.warn = () => {};
  let reads = 0;
  try {
    await failing.cached('x', 1, async () => ++reads);
    await failing.cached('x', 1, async () => ++reads);
  } finally { console.warn = warn; }
  assert.strictEqual(reads, 2);
  const off = createDataCache({ fingerprint: async () => 'A', enabled: false });
  await off.cached('x', 1, async () => ++reads);
  await off.cached('x', 1, async () => ++reads);
  assert.strictEqual(reads, 4);
});

test('cache: mislukte lezing wordt niet bewaard', async () => {
  const { cache } = setup();
  await assert.rejects(cache.cached('x', 1, async () => { throw new Error('db'); }));
  assert.strictEqual(await cache.cached('x', 1, async () => 'ok'), 'ok');
});

test('trackClient: schrijven naar invoertabel en COMMIT hogen op, synclog niet', async () => {
  const cache = createDataCache({ fingerprint: async () => 'A', inputTables: ['activities', 'sleep'] });
  const client = { query: async () => ({ rows: [] }) };
  cache.trackClient(client);
  const g0 = cache.generation;
  await client.query('SELECT * FROM activities');
  await client.query('INSERT INTO source_events (a) VALUES (1)');
  await client.query('COMMIT');
  assert.strictEqual(cache.generation, g0, 'lezen, synclog en een schone COMMIT laten de cache staan');
  await client.query('BEGIN');
  await client.query('INSERT INTO sleep (a) VALUES (1)');
  const gWrite = cache.generation;
  assert.ok(gWrite > g0);
  await client.query('COMMIT');
  assert.ok(cache.generation > gWrite, 'COMMIT na een schrijfactie telt ook');
});

test('trackClient: callbackvorm (pg-pool) hoogt op bij afronding', async () => {
  const cache = createDataCache({ fingerprint: async () => 'A', inputTables: ['sleep'] });
  const client = { query(text, values, cb) { setImmediate(() => cb(null, { rows: [] })); } };
  cache.trackClient(client);
  const g0 = cache.generation;
  await new Promise(r => client.query('DELETE FROM sleep', [], () => r()));
  assert.strictEqual(cache.generation, g0 + 2);
});

test('lezing die tijdens een schrijfactie liep, telt niet als vers', async () => {
  const { cache } = setup();
  let release;
  const slow = new Promise(r => { release = r; });
  const p = cache.cached('x', 1, async () => { await slow; return 'oud'; });
  await new Promise(r => setImmediate(r));
  cache.bump();          // schrijfactie tijdens de lezing
  release();
  assert.strictEqual(await p, 'oud');
  assert.strictEqual(await cache.cached('x', 1, async () => 'nieuw'), 'nieuw');
});
