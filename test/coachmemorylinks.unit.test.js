'use strict';
// M6k: koppelingen van geheugenpunten naar bestaande PeakForm-objecten en
// vervaldatum. Pure validatie (coachMemory.linkTargets/validateLinks/
// validateExpiry), prompt zonder verlopen punten, en opslag tegen pg-mem met
// hetzelfde schema-fragment als initSchema (twee keer gedraaid: idempotent).
const test = require('node:test');
const assert = require('node:assert');
const { newDb } = require('pg-mem');
const coachMemory = require('../coachMemory');
const planner = require('../planner');
const db = require('../db');

const TODAY = '2026-12-18';

const templatesById = {
  'D04AC939': { title: 'Squat (Barbell)', primary: 'quadriceps', secondary: ['glutes', 'hamstrings'] },
  'C6272009': { title: 'Bench Press (Barbell)', primary: 'chest', secondary: ['triceps', 'shoulders'] },
  'X1': { title: 'Iets nieuws', primary: 'nieuwe_groep', secondary: [] },
};
const goalEvents = [{ id: 7, name: 'Amstel Gold toertocht', date: '2027-04-18' }];
const conversations = [{ id: 3, title: 'Knie na squats' }];
const memories = [{ id: 1, fact: 'Linkerknie zeurt bij diepe squats' }, { id: 2, fact: 'Zaterdagrit blijft altijd staan' }];
const targets = () => coachMemory.linkTargets({ templatesById, goalEvents, conversations, memories });

test('linkTargets: oefeningen en spiergroepen uit Hevy, vaste lijsten, doelen, gesprekken en punten', () => {
  const t = targets();
  assert.deepStrictEqual(Object.keys(t).sort(), [...coachMemory.LINK_KINDS].sort());
  assert.strictEqual(t.oefening.get('D04AC939'), 'Squat (Barbell)');
  assert.strictEqual(t.spiergroep.get('quadriceps'), 'Quadriceps');
  assert.ok(t.spiergroep.has('nieuwe_groep'), 'groep uit exercise_templates telt ook');
  assert.strictEqual(t.sessietype.get('strength:legs'), 'Kracht benen');
  assert.strictEqual(t.sport.get('cycling'), 'Fietsen');
  assert.strictEqual(t.weekdag.get('za'), 'Zaterdag');
  assert.strictEqual(t.doel.get('7'), 'Amstel Gold toertocht');
  assert.strictEqual(t.gesprek.get('3'), 'Knie na squats');
  assert.strictEqual(t.punt.get('2'), 'Zaterdagrit blijft altijd staan');
});

test('validateLinks: geldige koppelingen krijgen een label en worden ontdubbeld', () => {
  const v = coachMemory.validateLinks([
    { kind: 'oefening', target: 'D04AC939' }, { kind: 'spiergroep', target: 'quadriceps' },
    { kind: 'sessietype', target: 'strength:legs' }, { kind: 'doel', target: 7 },
    { kind: 'punt', target: '2' }, { kind: 'oefening', target: 'D04AC939' },
  ], targets(), 1);
  assert.ok(!v.error, v.error);
  assert.strictEqual(v.links.length, 5);
  assert.deepStrictEqual(v.links[3], { kind: 'doel', target: '7', label: 'Amstel Gold toertocht' });
});

test('validateLinks: geen vrije trefwoorden, onbekende doelen of soorten, geen zelfverwijzing, max per punt', () => {
  const t = targets();
  assert.match(coachMemory.validateLinks([{ kind: 'trefwoord', target: 'knie' }], t, 1).error, /Onbekende koppelsoort/);
  assert.match(coachMemory.validateLinks([{ kind: 'oefening', target: 'Squat' }], t, 1).error, /Onbekend oefening/);
  assert.match(coachMemory.validateLinks([{ kind: 'spiergroep', target: 'knie' }], t, 1).error, /Onbekend spiergroep/);
  assert.match(coachMemory.validateLinks([{ kind: 'sessietype', target: 'threshold' }], t, 1).error, /Onbekend sessietype/);
  assert.match(coachMemory.validateLinks([{ kind: 'doel', target: 99 }], t, 1).error, /Onbekend doel/);
  assert.match(coachMemory.validateLinks([{ kind: 'gesprek', target: 4 }], t, 1).error, /Onbekend gesprek/);
  assert.match(coachMemory.validateLinks([{ kind: 'weekdag', target: 'maandag' }], t, 1).error, /Onbekend weekdag/);
  assert.match(coachMemory.validateLinks([{ kind: 'punt', target: 1 }], t, 1).error, /zichzelf/);
  assert.match(coachMemory.validateLinks([{ kind: 'sport' }], t, 1).error, /zonder doel/);
  assert.match(coachMemory.validateLinks('oefening', t, 1).error, /lijst/);
  const many = Object.keys(coachMemory.SESSION_TYPES).slice(0, coachMemory.MAX_LINKS + 1).map(k => ({ kind: 'sessietype', target: k }));
  assert.match(coachMemory.validateLinks(many, t, 1).error, /Hoogstens/);
  assert.deepStrictEqual(coachMemory.validateLinks([], t, 1), { links: [] });
});

test('sessietypen bestaan echt in de planner', () => {
  for (const key of Object.keys(coachMemory.SESSION_TYPES)) {
    const [mod, type] = key.split(':');
    assert.ok(['cycling', 'running', 'strength'].includes(mod), key);
    assert.ok(Object.prototype.hasOwnProperty.call(coachMemory.SPORTS, mod), key);
    if (key === 'cycling:first_interval') {
      assert.ok(planner.applyFirstIntervals(planner.buildSession('2026-12-21', 'endurance', 30, 60, null), 3, null), key);
    } else if (mod === 'cycling') {
      const s = planner.buildSession('2026-12-21', type, 60, 90, 250);
      assert.doesNotMatch(s.title, /^Training /, `${key}: planner valt terug op de standaardsessie`);
    } else if (mod === 'running' && type !== 'endurance') {
      const s = type === 'run_walk' ? planner.buildRunWalkSession('2026-12-21', 1)
        : type === 'strides' ? planner.buildStridesSession('2026-12-21', 40)
        : planner.buildRunSession('2026-12-21', type, 60, 90, 270);
      assert.doesNotMatch(s.title, /^Duur Z2/, `${key}: planner valt terug op de duurloop`);
    } else if (mod === 'strength') {
      // Titel valt bij een onbekende split terug op "Kracht <split>", dus toets de bron.
      const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'planner.js'), 'utf8');
      const line = src.split('\n').find(l => l.startsWith('const STRENGTH_SPLIT_TITLES'));
      assert.match(line, new RegExp(`\\b${type}:`), `${key}: onbekende split`);
    }
  }
});

test('validateExpiry: leeg wist, formaat en bereik getoetst', () => {
  assert.deepStrictEqual(coachMemory.validateExpiry(null, TODAY), { expires_at: null });
  assert.deepStrictEqual(coachMemory.validateExpiry('', TODAY), { expires_at: null });
  assert.deepStrictEqual(coachMemory.validateExpiry('2027-01-31', TODAY), { expires_at: '2027-01-31' });
  assert.deepStrictEqual(coachMemory.validateExpiry(TODAY, TODAY), { expires_at: TODAY });
  assert.match(coachMemory.validateExpiry('31-01-2027', TODAY).error, /JJJJ-MM-DD/);
  assert.match(coachMemory.validateExpiry('2027-02-30', TODAY).error, /Ongeldige/);
  assert.match(coachMemory.validateExpiry('2026-12-17', TODAY).error, /verleden/);
  assert.match(coachMemory.validateExpiry('2029-01-01', TODAY).error, /twee jaar/);
});

test('verlopen punten gaan niet meer mee in de prompt; op de vervaldag zelf nog wel', () => {
  const mems = [
    { id: 1, fact: 'Drukke werkperiode tot eind januari', category: 'gevoel', expires_at: '2026-12-17' },
    { id: 2, fact: 'Linkerknie zeurt bij squats', category: 'blessure', expires_at: TODAY },
    { id: 3, fact: 'Traint liever s ochtends', category: 'voorkeur', expires_at: null },
  ];
  assert.strictEqual(coachMemory.isExpired(mems[0], TODAY), true);
  assert.strictEqual(coachMemory.isExpired(mems[1], TODAY), false);
  assert.strictEqual(coachMemory.isExpired(mems[2], TODAY), false);
  assert.deepStrictEqual(coachMemory.activeMemories(mems, TODAY).map(m => m.id), [2, 3]);
  const block = coachMemory.memoryForPrompt(mems, TODAY);
  assert.ok(!block.includes('Drukke werkperiode'));
  assert.ok(block.includes('Linkerknie zeurt bij squats (geldt t/m 2026-12-18)'));
  assert.ok(block.includes('Traint liever s ochtends'));
  assert.strictEqual(coachMemory.memoryForPrompt([mems[0]], TODAY), '', 'alleen verlopen = geen blok');
});

async function freshDb() {
  const mem = newDb();
  // to_char(date, 'YYYY-MM-DD') zoals listCoachMemory en getGoalEvents; pg-mem kent hem niet.
  const { DataType } = require('pg-mem');
  mem.public.registerFunction({ name: 'to_char', args: [DataType.date, DataType.text], returns: DataType.text,
    implementation: d => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10) });
  mem.public.none(`
    CREATE TABLE users (id BIGSERIAL PRIMARY KEY, username TEXT);
    CREATE TABLE coach_messages (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL, content TEXT NOT NULL,
      activity_id BIGINT, activity_label TEXT, proposal JSONB, quote JSONB, tool_trace JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ${db.GOALS_SQL}
    ${db.COACH_CONVERSATIONS_SQL}
    ${db.COACH_DATA_SQL}
    ${db.COACH_MEMORY_SQL}
  `);
  // Tweede keer: de migratie moet idempotent zijn (initSchema draait bij elke
  // start). pg-mem kan een tweede CREATE TABLE IF NOT EXISTS niet aan (Postgres
  // wel), dus hier de ALTER- en INDEX-regels nogmaals.
  const again = db.COACH_MEMORY_SQL.split('\n').filter(l => /^\s*(ALTER TABLE \w+ ADD COLUMN IF NOT EXISTS|CREATE INDEX IF NOT EXISTS)/.test(l));
  assert.ok(again.length >= 4);
  mem.public.none(again.join('\n'));
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  db._setPoolForTest(pool);
  await pool.query("INSERT INTO users (username) VALUES ('pieter'), ('ander')");
  return pool;
}

test('migratie: elke opdracht in COACH_MEMORY_SQL is herhaalbaar', () => {
  const stmts = db.COACH_MEMORY_SQL.split(';').map(x => x.replace(/--.*$/gm, '').trim()).filter(Boolean);
  for (const st of stmts) assert.match(st, /IF NOT EXISTS/, st.slice(0, 60));
  assert.match(db.COACH_MEMORY_SQL, /ADD COLUMN IF NOT EXISTS expires_at DATE/);
  assert.match(db.COACH_MEMORY_SQL, /CREATE TABLE IF NOT EXISTS coach_memory_links/);
});

test('opslag: koppelingen en vervaldatum heen en terug, vervangen, en weg met hun doel', async () => {
  const pool = await freshDb();
  const goal = { id: await db.insertGoalEvent(1, { name: 'Amstel Gold toertocht', date: '2027-04-18', priority: 'A', sport: 'cycling' }) };
  const conv = await db.createCoachConversation(1, 'Knie na squats');
  const a = await db.addCoachMemory(1, { fact: 'Linkerknie zeurt bij diepe squats', category: 'blessure' });
  const b = await db.addCoachMemory(1, { fact: 'Zaterdagrit blijft altijd staan', category: 'afspraak' });

  const links = await db.setCoachMemoryLinks(1, a.id, [
    { kind: 'oefening', target: 'D04AC939' }, { kind: 'sessietype', target: 'strength:legs' },
    { kind: 'doel', target: String(goal.id) }, { kind: 'gesprek', target: String(conv.id) }, { kind: 'punt', target: String(b.id) },
  ]);
  assert.deepStrictEqual(links.map(l => l.kind), ['oefening', 'sessietype', 'doel', 'gesprek', 'punt']);
  assert.strictEqual(links[2].target, String(goal.id));

  const exp = await db.setCoachMemoryExpiry(1, a.id, '2027-01-31');
  assert.strictEqual(exp.expires_at, '2027-01-31');
  let list = await db.listCoachMemory(1);
  assert.strictEqual(list.find(m => m.id === a.id).links.length, 5);
  assert.strictEqual(list.find(m => m.id === a.id).expires_at, '2027-01-31');
  assert.deepStrictEqual(list.find(m => m.id === b.id).links, []);
  assert.strictEqual((await db.setCoachMemoryExpiry(1, a.id, null)).expires_at, null);

  // Vervangen, niet aanvullen.
  await db.setCoachMemoryLinks(1, a.id, [{ kind: 'weekdag', target: 'za' }, { kind: 'doel', target: String(goal.id) }, { kind: 'punt', target: String(b.id) }]);
  list = await db.listCoachMemory(1);
  assert.deepStrictEqual(list.find(m => m.id === a.id).links.map(l => l.kind), ['weekdag', 'doel', 'punt']);

  // Doel en ander punt weg: hun koppeling verdwijnt mee.
  await db.deleteGoalEvent(1, goal.id);
  await db.deleteCoachMemory(1, b.id);
  list = await db.listCoachMemory(1);
  assert.deepStrictEqual(list.find(m => m.id === a.id).links, [{ kind: 'weekdag', target: 'za' }]);

  // Andere gebruiker: geen toegang.
  assert.strictEqual(await db.setCoachMemoryLinks(2, a.id, []), null);
  assert.strictEqual(await db.setCoachMemoryExpiry(2, a.id, '2027-01-31'), null);
  // Punt zelf weg: koppelingen weg.
  await db.deleteCoachMemory(1, a.id);
  const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM coach_memory_links');
  assert.strictEqual(rows[0].n, 0);
});

// server.js wordt niet gerequired (start een poort); broncontroles.
const fs = require('fs');
const path = require('path');
const SERVER_JS = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('server: koppelingen alleen na validateLinks, extractie ziet geen verlopen punten', () => {
  const put = SERVER_JS.slice(SERVER_JS.indexOf("app.put('/api/coach/memory/:id/links'"));
  assert.ok(put.length > 0);
  const body = put.slice(0, put.indexOf('\n});'));
  assert.ok(body.indexOf('coachMemory.validateLinks(') >= 0 && body.indexOf('coachMemory.validateLinks(') < body.indexOf('setCoachMemoryLinks('));
  const extract = SERVER_JS.slice(SERVER_JS.indexOf("app.post('/api/coach/chat/:id/memory'"));
  assert.match(extract.slice(0, extract.indexOf('\n});')), /coachMemory\.activeMemories\(/);
  const patch = SERVER_JS.slice(SERVER_JS.indexOf("app.patch('/api/coach/memory/:id'"));
  assert.match(patch.slice(0, patch.indexOf('\n});')), /coachMemory\.validateExpiry\(/);
});
