'use strict';
// M6l: de extractie stelt koppelingen en vervaldatum voor (elk los getoetst
// door validateLinks/validateExpiry), en de coachprompt zet punten die aan het
// onderwerp van het gesprek gekoppeld zijn vooraan. Opslag via
// applyCoachMemoryOps tegen pg-mem.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { newDb, DataType } = require('pg-mem');
const coachMemory = require('../coachMemory');
const db = require('../db');

const TODAY = '2026-12-18';
const templatesById = {
  'D04AC939': { title: 'Squat (Barbell)', primary: 'quadriceps', secondary: ['glutes', 'hamstrings'] },
  'C6272009': { title: 'Bench Press (Barbell)', primary: 'chest', secondary: ['triceps'] },
};
const memories = [
  { id: 1, fact: 'Linkerknie zeurt bij diepe squats', category: 'blessure', links: [{ kind: 'oefening', target: 'D04AC939' }], expires_at: null },
  { id: 2, fact: 'Zaterdagrit blijft altijd staan', category: 'afspraak', links: [], expires_at: null },
];
const targets = () => coachMemory.linkTargets({
  templatesById, goalEvents: [{ id: 7, name: 'Amstel Gold toertocht' }],
  conversations: [{ id: 3, title: 'Knie' }, { id: 4, title: 'Ander gesprek' }], memories,
});

test('extractieschema en prompt: koppelingen uit vaste soorten, vervaldatum optioneel', () => {
  const item = coachMemory.EXTRACTION_SCHEMA.properties.operaties.items;
  assert.deepStrictEqual(item.properties.koppelingen.items.properties.soort.enum, coachMemory.LINK_KINDS);
  assert.strictEqual(item.properties.koppelingen.items.additionalProperties, false);
  assert.ok(item.properties.verloopt);
  assert.deepStrictEqual(item.required, ['op']);
  assert.match(coachMemory.EXTRACTION_SYSTEM, /GELDIGE KOPPELINGEN/);
});

test('extractionInput: geldige doelen, alleen het huidige gesprek, onderwerp als hint', () => {
  const s = coachMemory.extractionInput(memories, 'Knie zeurt weer', 'Dan squatten we minder diep', {
    targets: targets(), conversationId: 3, topicKeys: new Set(['sport|strength', 'oefening|D04AC939']), todayISO: TODAY,
  });
  assert.match(s, /oefening: D04AC939=Squat \(Barbell\)/);
  assert.match(s, /sessietype: .*strength:legs=Kracht benen/);
  assert.match(s, /gesprek: 3=Knie\n/);
  assert.ok(!s.includes('4=Ander gesprek'));
  assert.match(s, /Onderwerp van dit gesprek: sport:strength, oefening:D04AC939/);
  assert.match(s, /\[1\] \(blessure\) Linkerknie zeurt bij diepe squats \{koppelingen: oefening:D04AC939\}/);
  // Zonder links-argument blijft de invoer zoals in M6i.
  assert.ok(!coachMemory.extractionInput(memories, 'a', 'b').includes('GELDIGE KOPPELINGEN'));
});

test('validateOps: geldige koppelingen blijven, verzonnen vallen los weg, feit blijft', () => {
  const raw = [{
    op: 'toevoegen', feit: 'Drukke werkperiode tot eind januari', categorie: 'gevoel', verloopt: '2027-01-31',
    koppelingen: [
      { soort: 'sport', doel: 'cycling' }, { soort: 'oefening', doel: 'VERZONNEN' }, { soort: 'gesprek', doel: '3' },
      { soort: 'sport', doel: 'cycling' }, { soort: 'tag', doel: 'drukte' },
    ],
  }];
  const { ops, rejected } = coachMemory.validateOps(raw, memories, { targets: targets(), todayISO: TODAY });
  assert.strictEqual(ops.length, 1);
  assert.deepStrictEqual(ops[0].links.map(l => l.kind + ':' + l.target), ['sport:cycling', 'gesprek:3']);
  assert.strictEqual(ops[0].links[0].label, 'Fietsen');
  assert.strictEqual(ops[0].expires_at, '2027-01-31');
  assert.strictEqual(rejected.length, 2);
  const notes = coachMemory.notesFromOps(ops);
  assert.deepStrictEqual(notes[0].links, ['Fietsen', 'Knie']);
});

test('validateOps: vervaldatum in het verleden valt weg, punt kan niet naar zichzelf', () => {
  const { ops, rejected } = coachMemory.validateOps([
    { op: 'bijwerken', id: 1, feit: 'Linkerknie zeurt bij diepe squats en lunges', categorie: 'blessure', verloopt: '2026-01-01',
      koppelingen: [{ soort: 'punt', doel: '1' }, { soort: 'punt', doel: '2' }] },
  ], memories, { targets: targets(), todayISO: TODAY });
  assert.strictEqual(ops.length, 1);
  assert.strictEqual(ops[0].expires_at, undefined);
  assert.deepStrictEqual(ops[0].links.map(l => l.target), ['2']);
  assert.strictEqual(rejected.length, 2);
});

test('validateOps: bijwerken met alleen nieuwe koppelingen telt, zonder wijziging niet', () => {
  const t = targets();
  const only = coachMemory.validateOps([{ op: 'bijwerken', id: 1, feit: memories[0].fact, categorie: 'blessure',
    koppelingen: [{ soort: 'oefening', doel: 'D04AC939' }, { soort: 'spiergroep', doel: 'quadriceps' }] }], memories, { targets: t, todayISO: TODAY });
  assert.strictEqual(only.ops.length, 1);
  assert.strictEqual(only.ops[0].links.length, 2);
  const same = coachMemory.validateOps([{ op: 'bijwerken', id: 1, feit: memories[0].fact, categorie: 'blessure',
    koppelingen: [{ soort: 'oefening', doel: 'D04AC939' }] }], memories, { targets: t, todayISO: TODAY });
  assert.strictEqual(same.ops.length, 0);
  assert.strictEqual(same.rejected[0].reden, 'niets veranderd');
  // Zonder koppelingen-veld: koppelingen ongewijzigd (geen links op de op).
  const text = coachMemory.validateOps([{ op: 'bijwerken', id: 2, feit: 'Zaterdagrit blijft altijd staan, ook in de winter', categorie: 'afspraak' }], memories, { targets: t, todayISO: TODAY });
  assert.strictEqual('links' in text.ops[0], false);
  // Zonder opts (M6i-gedrag) worden koppelingen genegeerd.
  const legacy = coachMemory.validateOps([{ op: 'toevoegen', feit: 'Traint liever s ochtends', categorie: 'voorkeur', koppelingen: [{ soort: 'sport', doel: 'cycling' }] }], memories);
  assert.strictEqual('links' in legacy.ops[0], false);
});

test('validateOps: engine-getallen blijven geweigerd, ook met koppelingen', () => {
  const { ops, rejected } = coachMemory.validateOps([{ op: 'toevoegen', feit: 'FTP is 280 W', categorie: 'doel',
    koppelingen: [{ soort: 'sport', doel: 'cycling' }] }], memories, { targets: targets(), todayISO: TODAY });
  assert.strictEqual(ops.length, 0);
  assert.match(rejected[0].reden, /engine/);
});

test('topicKeys: krachtsessie geeft sport, weekdag, oefeningen, spiergroepen, split en gesprek', () => {
  const keys = coachMemory.topicKeys({
    activity: { id: 9, type: 'WeightTraining', start_date_local: '2026-12-14T18:00:00Z' },
    hevyWorkouts: [
      { start_time: '2026-12-14T17:05:00Z', exercises: [{ exercise_template_id: 'D04AC939' }] },
      { start_time: '2026-12-12T17:05:00Z', exercises: [{ exercise_template_id: 'C6272009' }] },
    ],
    templatesById, weekPlan: { '2026-12-14': [{ type: 'strength', split: 'legs' }, { type: 'cycling', title: 'Duur' }] },
    conversationId: 3,
  });
  assert.deepStrictEqual([...keys].sort(), [
    'gesprek|3', 'oefening|D04AC939', 'sessietype|strength:legs', 'spiergroep|glutes', 'spiergroep|hamstrings',
    'spiergroep|quadriceps', 'sport|strength', 'weekdag|ma',
  ]);
  const ride = coachMemory.topicKeys({ activity: { type: 'VirtualRide', start_date: '2026-12-19T08:00:00Z' } });
  assert.deepStrictEqual([...ride].sort(), ['sport|cycling', 'weekdag|za']);
  // M6l-vervolgfix: een geplande fiets- of loopsessie van dezelfde sport geeft haar
  // plannertype; andere sporten die dag en weekplannen zonder sessionType niet.
  const plan = { '2026-12-19': [
    { type: 'cycling', sessionType: 'threshold' }, { type: 'running', sessionType: 'tempo' },
    { type: 'cycling', title: 'Oud plan zonder type' }, { type: 'cycling', sessionType: 'onbekend' },
  ] };
  const rideTyped = coachMemory.topicKeys({ activity: { type: 'Ride', start_date_local: '2026-12-19T08:00:00Z' }, weekPlan: plan });
  assert.deepStrictEqual([...rideTyped].sort(), ['sessietype|cycling:threshold', 'sport|cycling', 'weekdag|za']);
  const run = coachMemory.topicKeys({ activity: { type: 'Run', start_date_local: '2026-12-19T08:00:00Z' }, weekPlan: plan });
  assert.deepStrictEqual([...run].sort(), ['sessietype|running:tempo', 'sport|running', 'weekdag|za']);
  assert.deepStrictEqual([...coachMemory.topicKeys({})], []);
});

test('memoryForPrompt: gekoppelde, niet-verlopen punten eerst', () => {
  const mems = [
    { id: 1, fact: 'Traint liever s ochtends', category: 'voorkeur', links: [] },
    { id: 2, fact: 'Linkerknie zeurt bij diepe squats', category: 'blessure', links: [{ kind: 'spiergroep', target: 'quadriceps' }] },
    { id: 3, fact: 'Oude knieklacht', category: 'blessure', links: [{ kind: 'spiergroep', target: 'quadriceps' }], expires_at: '2026-12-01' },
  ];
  const block = coachMemory.memoryForPrompt(mems, TODAY, new Set(['spiergroep|quadriceps', 'sport|strength']));
  const iTopic = block.indexOf('Hoort bij het onderwerp'), iKnee = block.indexOf('Linkerknie'), iRest = block.indexOf('Overig:'), iPref = block.indexOf('Traint liever');
  assert.ok(iTopic > 0 && iTopic < iKnee && iKnee < iRest && iRest < iPref, block);
  assert.ok(!block.includes('Oude knieklacht'));
  // Niets gekoppeld of geen onderwerp: platte lijst zoals voorheen.
  assert.strictEqual(coachMemory.memoryForPrompt(mems, TODAY, new Set(['sport|cycling'])), coachMemory.memoryForPrompt(mems, TODAY));
  assert.ok(!coachMemory.memoryForPrompt(mems, TODAY).includes('Hoort bij'));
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
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  db._setPoolForTest(pool);
  await pool.query("INSERT INTO users (username) VALUES ('pieter')");
  return pool;
}

test('applyCoachMemoryOps: koppelingen en vervaldatum worden bewaard; weggelaten = ongewijzigd', async () => {
  await freshDb();
  const conv = await db.createCoachConversation(1, 'Knie');
  const t = coachMemory.linkTargets({ templatesById, conversations: [conv] });
  let { ops } = coachMemory.validateOps([{ op: 'toevoegen', feit: 'Linkerknie zeurt bij diepe squats', categorie: 'blessure', verloopt: '2027-02-01',
    koppelingen: [{ soort: 'oefening', doel: 'D04AC939' }, { soort: 'gesprek', doel: String(conv.id) }] }], [], { targets: t, todayISO: TODAY });
  const notes = await db.applyCoachMemoryOps(1, ops, { conversationId: conv.id, messageId: null, notesFrom: coachMemory.notesFromOps });
  assert.deepStrictEqual(notes[0].links, ['Squat (Barbell)', 'Knie']);
  let list = await db.listCoachMemory(1);
  assert.deepStrictEqual(list[0].links, [{ kind: 'oefening', target: 'D04AC939' }, { kind: 'gesprek', target: String(conv.id) }]);
  assert.strictEqual(list[0].expires_at, '2027-02-01');

  ({ ops } = coachMemory.validateOps([{ op: 'bijwerken', id: list[0].id, feit: 'Linkerknie zeurt bij diepe squats en lunges', categorie: 'blessure' }], list, { targets: t, todayISO: TODAY }));
  await db.applyCoachMemoryOps(1, ops, { conversationId: conv.id, messageId: null, notesFrom: coachMemory.notesFromOps });
  list = await db.listCoachMemory(1);
  assert.strictEqual(list[0].fact, 'Linkerknie zeurt bij diepe squats en lunges');
  assert.strictEqual(list[0].links.length, 2);
  assert.strictEqual(list[0].expires_at, '2027-02-01');
});

const SERVER_JS = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const body = start => { const s = SERVER_JS.slice(SERVER_JS.indexOf(start)); return s.slice(0, s.indexOf('\n});')); };

test('server: extractie toetst koppelingen, chat geeft onderwerpsleutels aan de prompt', () => {
  const extract = body("app.post('/api/coach/chat/:id/memory'");
  assert.match(extract, /coachMemory\.validateOps\(raw, memories, \{ targets/);
  assert.ok(extract.indexOf('coachMemoryLinkTargets(') < extract.indexOf('extractCoachMemory('));
  const chat = body("app.post('/api/coach/chat'");
  assert.match(chat, /coachMemoryTopicKeys\(ctx, topicActivityId, conversation\.id\)/);
  // P1: de onderwerpsleutels gaan via het coachprofiel naar de prompt.
  assert.match(chat, /loadCoachProfile\(ctx, memories, memoryKeys\)/);
  assert.match(SERVER_JS, /coachProfile\.buildProfile\(\{[\s\S]*?keys,\s*\}\)/);
});
