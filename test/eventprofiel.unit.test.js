'use strict';
// Eventprofiel stap 2: optionele velden op een doel (duur, hoogtemeters,
// inspanningspatroon, aantal dagen, ondergrond, snelkeuze). Canon:
// docs/PeakForm_Trainingstheorie.md, sectie "Specificiteit per eventtype".
// Validatie is puur (engine); opslag draait tegen pg-mem met GOALS_SQL, exact
// het fragment dat initSchema draait.
const test = require('node:test');
const assert = require('node:assert');
const { newDb } = require('pg-mem');
const engine = require('../engine');
const db = require('../db');

async function freshDb() {
  const mem = newDb();
  // to_char(date, 'YYYY-MM-DD') zoals getGoalEvents het gebruikt; pg-mem kent hem niet.
  const { DataType } = require('pg-mem');
  mem.public.registerFunction({ name: 'to_char', args: [DataType.date, DataType.text], returns: DataType.text,
    implementation: d => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10) });
  mem.public.none(`CREATE TABLE users (id BIGSERIAL PRIMARY KEY, username TEXT);`);
  mem.public.none(db.GOALS_SQL);
  // Migratie is idempotent: de ALTER ... IF NOT EXISTS-regels nogmaals. (pg-mem
  // kan een tweede CREATE TABLE IF NOT EXISTS met CHECK niet aan; Postgres wel.)
  const alters = db.GOALS_SQL.split('\n').filter(l => /^\s*ALTER TABLE goals ADD COLUMN IF NOT EXISTS/.test(l));
  assert.ok(alters.length >= 8);
  mem.public.none(alters.join('\n'));
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  db._setPoolForTest(pool);
  await pool.query("INSERT INTO users (username) VALUES ('pieter')");
  return pool;
}

test('validateEventProfile: leeg is null, geldige waarden genormaliseerd', () => {
  const { profile, errors } = engine.validateEventProfile({}, 'cycling');
  assert.deepStrictEqual(errors, []);
  assert.deepStrictEqual(profile, { duration_min: null, elevation_m: null, days: null, effort_pattern: null, surface: null, preset: null });

  const ok = engine.validateEventProfile({ duration_min: '65', elevation_m: 0, days: 1, effort_pattern: 'Variable', surface: 'road', preset: 'criterium' }, 'cycling');
  assert.deepStrictEqual(ok.errors, []);
  assert.deepStrictEqual(ok.profile, { duration_min: 65, elevation_m: 0, days: 1, effort_pattern: 'variable', surface: 'road', preset: 'criterium' });
});

test('validateEventProfile: ongeldige waarden en sportvreemde snelkeuze of ondergrond geven fouten', () => {
  const bad = engine.validateEventProfile({ duration_min: 0, elevation_m: -5, days: 1.5, effort_pattern: 'random' }, 'cycling');
  assert.strictEqual(bad.errors.length, 4);
  assert.ok(Object.values(bad.profile).every(v => v === null));
  const run = engine.validateEventProfile({ preset: 'criterium', surface: 'gravel' }, 'running');
  assert.strictEqual(run.errors.length, 2);
  assert.deepStrictEqual(engine.validateEventProfile({ preset: 'marathon', surface: 'trail' }, 'running').errors, []);
});

test('normalizeGoalEvents: doel zonder profiel blijft hetzelfde object; profiel gaat mee als het gevuld is', () => {
  const [plain] = engine.normalizeGoalEvents([{ name: 'TT', date: '2027-06-27', priority: 'A' }]);
  assert.deepStrictEqual(Object.keys(plain), ['id', 'name', 'date', 'priority', 'sport']);
  const [withNulls] = engine.normalizeGoalEvents([{ name: 'TT', date: '2027-06-27', priority: 'A', duration_min: null, preset: null }]);
  assert.deepStrictEqual(withNulls, plain);
  const [crit] = engine.normalizeGoalEvents([{ name: 'Crit', date: '2027-05-01', priority: 'C', duration_min: 60, effort_pattern: 'variable', preset: 'criterium', surface: 'bogus' }]);
  assert.strictEqual(crit.duration_min, 60);
  assert.strictEqual(crit.effort_pattern, 'variable');
  assert.strictEqual(crit.preset, 'criterium');
  assert.ok(!('surface' in crit), 'ongeldige waarde gaat niet mee');
});

test('goals-tabel: bestaand doel ongemoeid, profiel opslaan, PUT laat ontbrekende velden staan', async () => {
  const pool = await freshDb();
  // Bestaand doel van vóór de migratie: alleen de C8-kolommen gevuld.
  await pool.query(`INSERT INTO goals (user_id, goal_type, weight, target_date, name, sport, status)
                    VALUES (1, 'event', 3, '2027-06-27', 'Tijdrit', 'cycling', 'active')`);
  let goals = await db.getGoalEvents(1);
  assert.strictEqual(goals.length, 1);
  assert.deepStrictEqual(
    { duration_min: goals[0].duration_min, elevation_m: goals[0].elevation_m, effort_pattern: goals[0].effort_pattern, days: goals[0].days, surface: goals[0].surface, preset: goals[0].preset },
    { duration_min: null, elevation_m: null, effort_pattern: null, days: null, surface: null, preset: null });

  const [crit] = engine.normalizeGoalEvents([{ name: 'Crit', date: '2027-05-01', priority: 'C', duration_min: 60, effort_pattern: 'variable', days: 1, surface: 'road', preset: 'criterium' }]);
  const id = await db.insertGoalEvent(1, crit);
  goals = await db.getGoalEvents(1);
  const saved = goals.find(g => g.id === id);
  assert.strictEqual(saved.duration_min, 60);
  assert.strictEqual(saved.effort_pattern, 'variable');
  assert.strictEqual(saved.days, 1);
  assert.strictEqual(saved.preset, 'criterium');

  // Oudere client: alleen naam/datum/prioriteit/sport -> profiel blijft staan.
  const [renamed] = engine.normalizeGoalEvents([{ name: 'Crit Ahoy', date: '2027-05-01', priority: 'B' }]);
  assert.ok(await db.updateGoalEvent(1, id, renamed, []));
  let after = (await db.getGoalEvents(1)).find(g => g.id === id);
  assert.strictEqual(after.name, 'Crit Ahoy');
  assert.strictEqual(after.priority, 'B');
  assert.strictEqual(after.duration_min, 60);
  assert.strictEqual(after.preset, 'criterium');

  // Expliciet null wist alleen dat veld.
  assert.ok(await db.updateGoalEvent(1, id, { ...renamed, duration_min: null, elevation_m: 120 }, ['duration_min', 'elevation_m']));
  after = (await db.getGoalEvents(1)).find(g => g.id === id);
  assert.strictEqual(after.duration_min, null);
  assert.strictEqual(after.elevation_m, 120);
  assert.strictEqual(after.preset, 'criterium');

  // Het oude doel is niet geraakt.
  const tt = (await db.getGoalEvents(1)).find(g => g.name === 'Tijdrit');
  assert.strictEqual(tt.priority, 'A');
  assert.strictEqual(tt.preset, null);
});
