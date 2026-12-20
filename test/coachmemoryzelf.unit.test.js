'use strict';
// P3 coachprofiel: de atleet voegt zelf punten toe in Coach › Geheugen.
// Pure toetsing (coachMemory.validateNewFact), opslag met added_by tegen
// pg-mem, het label [zelf] in de prompt en broncontroles op de route en de
// frontend.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { newDb, DataType } = require('pg-mem');
const coachMemory = require('../coachMemory');
const coachProfile = require('../coachProfile');
const db = require('../db');

const TODAY = '2026-12-20';
const memories = [{ id: 1, fact: 'Linkerknie zeurt bij diepe squats', category: 'blessure' }];
const targets = () => coachMemory.linkTargets({ templatesById: {}, goalEvents: [{ id: 7, name: 'Amstel Gold', date: '2027-04-18' }], conversations: [], memories });

test('validateNewFact: geldig punt met vervaldatum en koppelingen', () => {
  const v = coachMemory.validateNewFact(
    { fact: '  Ik ben   1,84 m lang ', category: 'lichaam', expires_at: '2027-03-01', links: [{ kind: 'weekdag', target: 'za' }, { kind: 'doel', target: '7' }] },
    { memories, targets: targets(), todayISO: TODAY });
  assert.strictEqual(v.error, undefined);
  assert.strictEqual(v.fact, 'Ik ben 1,84 m lang');
  assert.strictEqual(v.category, 'lichaam');
  assert.strictEqual(v.expires_at, '2027-03-01');
  assert.deepStrictEqual(v.links.map(l => l.kind + '|' + l.target), ['weekdag|za', 'doel|7']);
});

test('validateNewFact: zonder links of datum is dat leeg, niet ongeldig', () => {
  const v = coachMemory.validateNewFact({ fact: 'Op dinsdag werk ik tot 19:00', category: 'beschikbaarheid' }, { memories, todayISO: TODAY });
  assert.deepStrictEqual(v, { fact: 'Op dinsdag werk ik tot 19:00', category: 'beschikbaarheid', links: [], expires_at: null });
});

test('validateNewFact: ongeldige invoer geeft 400 met reden', () => {
  const t = targets();
  const bad = [
    [null, /Geen punt/],
    [[], /Geen punt/],
    [{ fact: 'ok', category: 'lichaam' }, /te kort/],
    [{ fact: 'x'.repeat(201), category: 'lichaam' }, /langer dan 200/],
    [{ fact: 'Iets geldigs', category: 'wens' }, /Onbekende categorie/],
    [{ fact: 'Mijn FTP is 280 watt', category: 'lichaam' }, /engine/],
    [{ fact: 'Iets geldigs', category: 'afspraak', expires_at: '2026-12-01' }, /verleden/],
    [{ fact: 'Iets geldigs', category: 'afspraak', expires_at: '1-1-2027' }, /JJJJ-MM-DD/],
    [{ fact: 'Iets geldigs', category: 'afspraak', links: [{ kind: 'trefwoord', target: 'knie' }] }, /koppelsoort/],
    [{ fact: 'Iets geldigs', category: 'afspraak', links: [{ kind: 'doel', target: '99' }] }, /Onbekend doel/],
    [{ fact: 'Iets geldigs', category: 'afspraak', links: 'za' }, /lijst/],
  ];
  for (const [body, re] of bad) {
    const v = coachMemory.validateNewFact(body, { memories, targets: t, todayISO: TODAY });
    assert.strictEqual(v.status, 400, JSON.stringify(body));
    assert.match(v.error, re);
  }
});

test('validateNewFact: dubbel of vol geeft 409', () => {
  const dup = coachMemory.validateNewFact({ fact: 'linkerknie zeurt bij  diepe squats', category: 'blessure' }, { memories, todayISO: TODAY });
  assert.strictEqual(dup.status, 409);
  const full = Array.from({ length: coachMemory.MAX_FACTS }, (_, i) => ({ id: i + 1, fact: 'Punt ' + i, category: 'gevoel' }));
  const v = coachMemory.validateNewFact({ fact: 'Nog eentje erbij', category: 'gevoel' }, { memories: full, todayISO: TODAY });
  assert.strictEqual(v.status, 409);
  assert.match(v.error, /vol/);
});

async function freshDb() {
  const mem = newDb();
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
  // Bestaande database: de kolom komt er via ADD COLUMN IF NOT EXISTS bij, ook bij een tweede start.
  const again = db.COACH_MEMORY_SQL.split('\n').filter(l => /^\s*ALTER TABLE coach_memory ADD COLUMN IF NOT EXISTS added_by/.test(l));
  assert.strictEqual(again.length, 1);
  mem.public.none(again.join('\n'));
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  db._setPoolForTest(pool);
  await pool.query("INSERT INTO users (username) VALUES ('pieter')");
  return pool;
}

test('opslag: added_by atleet bij zelf toevoegen, coach als standaard (extractie en bestaande rijen)', async () => {
  await freshDb();
  const zelf = await db.addCoachMemory(1, { fact: 'Ik ben 1,84 m lang', category: 'lichaam', addedBy: 'atleet' });
  const coach = await db.addCoachMemory(1, { fact: 'Zaterdagrit blijft staan', category: 'afspraak' });
  const raar = await db.addCoachMemory(1, { fact: 'Onbekende bron', category: 'gevoel', addedBy: 'iemand' });
  assert.strictEqual(zelf.added_by, 'atleet');
  assert.strictEqual(coach.added_by, 'coach');
  assert.strictEqual(raar.added_by, 'coach', 'alleen atleet of coach');
  const list = await db.listCoachMemory(1);
  assert.deepStrictEqual(list.map(m => m.added_by), ['atleet', 'coach', 'coach']);
  // Bijwerken (ook door de coach) laat de herkomst staan.
  const upd = await db.updateCoachMemory(1, zelf.id, { fact: 'Ik ben 1,85 m lang', category: 'lichaam', conversationId: null });
  assert.strictEqual(upd.added_by, 'atleet');
});

test('prompt: zelf toegevoegd heet [zelf], uit een gesprek [gesprek]', () => {
  const p = coachProfile.buildProfile({ user: {}, settings: {}, goalEvents: [], weight: {}, today: TODAY, memories: [
    { id: 1, fact: 'Ik ben 1,84 m lang', category: 'lichaam', added_by: 'atleet' },
    { id: 2, fact: 'Linkerknie zeurt bij diepe squats', category: 'blessure', added_by: 'coach' },
    { id: 3, fact: 'Oude regel zonder herkomst', category: 'gevoel' },
  ] });
  const txt = coachProfile.profileForPrompt(p);
  assert.match(txt, /- \[zelf\] Ik ben 1,84 m lang/);
  assert.match(txt, /- \[gesprek\] Linkerknie zeurt/);
  assert.match(txt, /- \[gesprek\] Oude regel zonder herkomst/);
  assert.match(txt, /\[zelf\] = door de atleet zelf ingevoerd/);
});

const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');

test('server: POST /api/coach/memory toetst eerst en slaat op als atleet', () => {
  const src = read('server.js');
  const i = src.indexOf("app.post('/api/coach/memory'");
  assert.ok(i > -1, 'route ontbreekt');
  const body = src.slice(i, src.indexOf('\n});', i));
  const v = body.indexOf('coachMemory.validateNewFact(');
  assert.ok(v > -1 && v < body.indexOf('addCoachMemory('), 'validatie vóór opslag');
  assert.match(body, /addedBy: 'atleet'/);
  assert.match(body, /res\.status\(v\.status \|\| 400\)/);
  assert.match(body, /status\(201\)/);
});

test('frontend: knop per knoop, formulier met 16px-velden op telefoon en herkomst in de lijst', () => {
  const app = read('public', 'js', 'app.js');
  const css = read('public', 'css', 'style.css');
  assert.match(app, /class="gh-grp-add" onclick="ghStartAdd\(/);
  assert.match(app, /api\('\/api\/coach\/memory', \{ method: 'POST'/);
  assert.match(app, /'Zelf toegevoegd'/);
  assert.match(app, /<form class="gh-edit gh-new"/);
  assert.match(app, /id="ghNewFact"[^>]*maxlength="200"/);
  // Het formulier staat in .gh-b-detail: textarea via .gh-edit, select en datum via .gh-b-detail.
  assert.match(css, /@media \(max-width: 768px\) \{\s*input:not\(\[type="checkbox"\]\)[^}]*\}\s*\.co-composer textarea, \.gh-edit textarea, \.gh-b-detail input, \.gh-b-detail select/);
  assert.match(css, /\.gh-grp-add \{[^}]*min-height: 32px/);
});
