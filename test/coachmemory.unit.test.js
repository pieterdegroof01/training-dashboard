'use strict';
// M6i: geheugen van de coach. Extractie-verwerking met gemockte AI-uitvoer
// (parseExtraction + validateOps + applyCoachMemoryOps tegen pg-mem) en het
// meegeven van de feiten in de systeemprompt van het gesprek.
const test = require('node:test');
const assert = require('node:assert');
const { newDb } = require('pg-mem');
const coachMemory = require('../coachMemory');
const db = require('../db');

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
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  db._setPoolForTest(pool);
  await pool.query("INSERT INTO users (username) VALUES ('pieter'), ('ander')");
  return pool;
}

// Zoals het model antwoordt (structured output), soms met codeblok eromheen.
const modelReply = ops => '```json\n' + JSON.stringify({ operaties: ops }) + '\n```';

test('parseExtraction: leest operaties, ook in een codeblok; onleesbaar = niets', () => {
  assert.deepStrictEqual(coachMemory.parseExtraction(modelReply([{ op: 'toevoegen', feit: 'x', categorie: 'doel' }])),
    [{ op: 'toevoegen', feit: 'x', categorie: 'doel' }]);
  assert.deepStrictEqual(coachMemory.parseExtraction('{"operaties":[]}'), []);
  assert.deepStrictEqual(coachMemory.parseExtraction('geen json'), []);
  assert.deepStrictEqual(coachMemory.parseExtraction('{"operaties": [kapot'), []);
  assert.deepStrictEqual(coachMemory.parseExtraction(''), []);
});

test('validateOps: toevoegen, bijwerken en schrappen tegen het huidige geheugen', () => {
  const memories = [
    { id: 1, fact: 'Linkerknie gevoelig bij diepe squats', category: 'blessure' },
    { id: 2, fact: 'Traint liever in de ochtend', category: 'voorkeur' },
  ];
  const { ops, rejected } = coachMemory.validateOps([
    { op: 'toevoegen', feit: '  Wil in juni de  toertocht rijden ', categorie: 'doel' },
    { op: 'bijwerken', id: 2, feit: 'Traint liever in de ochtend voor het werk', categorie: 'voorkeur' },
    { op: 'schrappen', id: 1 },
  ], memories);
  assert.strictEqual(rejected.length, 0);
  assert.deepStrictEqual(ops, [
    { op: 'toevoegen', fact: 'Wil in juni de toertocht rijden', category: 'doel' },
    { op: 'bijwerken', id: 2, fact: 'Traint liever in de ochtend voor het werk', category: 'voorkeur', before: 'Traint liever in de ochtend' },
    { op: 'schrappen', id: 1, before: 'Linkerknie gevoelig bij diepe squats' },
  ]);
});

test('validateOps: weigert engine-getallen, onbekende ids, dubbelen, foute categorie en te veel operaties', () => {
  const memories = [{ id: 5, fact: 'Drukke werkperiode tot eind januari', category: 'gevoel' }];
  const { ops, rejected } = coachMemory.validateOps([
    { op: 'toevoegen', feit: 'CTL staat op 62', categorie: 'gevoel' },
    { op: 'toevoegen', feit: 'drukke werkperiode tot eind januari', categorie: 'gevoel' },
    { op: 'schrappen', id: 99 },
    { op: 'toevoegen', feit: 'Houdt van intervallen', categorie: 'smaak' },
  ], memories);
  assert.strictEqual(ops.length, 0);
  assert.deepStrictEqual(rejected.map(r => r.reden), [
    'Berekende waarden van de engine worden niet onthouden', 'staat al in het geheugen', 'onbekend id',
  ], 'na MAX_OPS (3) wordt de rest niet eens bekeken');
  assert.ok(coachMemory.validateFact('Zijn FTP is 280 W', 'doel').error);
  assert.ok(coachMemory.validateFact('Readiness was laag', 'gevoel').error);
  assert.ok(!coachMemory.validateFact('Wil onder de 90 kg komen voor de zomer', 'doel').error, 'eigen getallen mogen');
});

test('validateOps: hetzelfde id niet twee keer per beurt, en bijwerken zonder verschil telt niet', () => {
  const memories = [{ id: 3, fact: 'Zaterdagrit blijft altijd staan', category: 'afspraak' }];
  const { ops, rejected } = coachMemory.validateOps([
    { op: 'bijwerken', id: 3, feit: 'Zaterdagrit blijft altijd staan', categorie: 'afspraak' },
    { op: 'schrappen', id: 3 },
    { op: 'schrappen', id: 3 },
  ], memories);
  assert.deepStrictEqual(ops.map(o => o.op), ['schrappen']);
  assert.deepStrictEqual(rejected.map(r => r.reden), ['niets veranderd', 'id al geraakt in deze beurt']);
});

test('extractie end-to-end (gemockte AI): operaties komen in coach_memory en de melding op het bericht', async () => {
  const pool = await freshDb();
  const conv = await db.createCoachConversation(1, 'Knie');
  const msg = await db.insertCoachMessage(1, { conversation_id: conv.id, role: 'assistant', content: 'Goed dat je het zegt.' });
  const old = await db.addCoachMemory(1, { fact: 'Rechterkuit stijf na lange duurlopen', category: 'blessure' });
  await db.addCoachMemory(2, { fact: 'Feit van iemand anders', category: 'doel' });

  const memories = await db.listCoachMemory(1);
  assert.strictEqual(memories.length, 1, 'alleen eigen feiten');
  const input = coachMemory.extractionInput(memories, 'Mijn kuit is weer goed, maar mijn linkerknie zeurt bij squats', 'Goed dat je het zegt.');
  assert.ok(input.includes(`[${old.id}] (blessure) Rechterkuit stijf`), 'model ziet bestaande feiten met id');

  const fake = modelReply([
    { op: 'schrappen', id: old.id },
    { op: 'toevoegen', feit: 'Linkerknie zeurt bij squats', categorie: 'blessure' },
    { op: 'toevoegen', feit: 'TSB was negatief', categorie: 'gevoel' },
  ]);
  const { ops } = coachMemory.validateOps(coachMemory.parseExtraction(fake), memories);
  const notes = await db.applyCoachMemoryOps(1, ops, { conversationId: conv.id, messageId: msg.id, notesFrom: coachMemory.notesFromOps });

  assert.deepStrictEqual(notes, [
    { op: 'schrappen', fact: 'Rechterkuit stijf na lange duurlopen' },
    { op: 'toevoegen', fact: 'Linkerknie zeurt bij squats', category: 'blessure' },
  ]);
  const after = await db.listCoachMemory(1);
  assert.deepStrictEqual(after.map(m => [m.fact, m.category, m.source_conversation_id]), [['Linkerknie zeurt bij squats', 'blessure', conv.id]]);
  const stored = await db.getCoachMessage(1, msg.id);
  assert.deepStrictEqual(stored.memory_notes, notes, 'melding blijft bij het bericht (ook na herladen)');
  assert.strictEqual((await db.listCoachMemory(2)).length, 1, 'andere gebruiker ongemoeid');
  await pool.end?.();
});

test('niets te onthouden: lege melding wordt toch bewaard, zodat er geen tweede aanroep komt', async () => {
  await freshDb();
  const conv = await db.createCoachConversation(1, 'Vraag');
  const msg = await db.insertCoachMessage(1, { conversation_id: conv.id, role: 'assistant', content: 'Prima.' });
  const before = await db.getCoachMessage(1, msg.id);
  assert.strictEqual(before.memory_notes, null, 'nog niet verwerkt');
  const { ops } = coachMemory.validateOps(coachMemory.parseExtraction('{"operaties":[]}'), []);
  const notes = await db.applyCoachMemoryOps(1, ops, { conversationId: conv.id, messageId: msg.id, notesFrom: coachMemory.notesFromOps });
  assert.deepStrictEqual(notes, []);
  assert.deepStrictEqual((await db.getCoachMessage(1, msg.id)).memory_notes, []);
});

test('handmatig aanpassen en verwijderen raakt alleen eigen feiten', async () => {
  await freshDb();
  const f = await db.addCoachMemory(1, { fact: 'Traint liever alleen', category: 'voorkeur' });
  assert.strictEqual(await db.updateCoachMemory(2, f.id, { fact: 'x x x', category: 'doel' }), null);
  const upd = await db.updateCoachMemory(1, f.id, { fact: 'Traint liever met een groep', category: 'voorkeur' });
  assert.strictEqual(upd.fact, 'Traint liever met een groep');
  assert.strictEqual(await db.deleteCoachMemory(2, f.id), false);
  assert.strictEqual(await db.deleteCoachMemory(1, f.id), true);
  assert.strictEqual((await db.listCoachMemory(1)).length, 0);
});

test('memoryForPrompt: feiten als eigen woorden in de systeemprompt, leeg = geen blok', () => {
  assert.strictEqual(coachMemory.memoryForPrompt([]), '');
  const block = coachMemory.memoryForPrompt([
    { id: 1, fact: 'Linkerknie zeurt bij squats', category: 'blessure', updated_at: '2026-12-18T10:00:00Z' },
    { id: 2, fact: 'Zaterdagrit blijft altijd staan', category: 'afspraak', updated_at: '2026-12-17T10:00:00Z' },
  ]);
  assert.ok(block.startsWith('WAT JE ONTHOUDT UIT EERDERE GESPREKKEN'));
  assert.ok(block.includes('- Blessure: Linkerknie zeurt bij squats (2026-12-18)'));
  assert.ok(block.includes('- Afspraak: Zaterdagrit blijft altijd staan (2026-12-17)'));
  assert.ok(/geen berekende waarden/i.test(block));
});

// server.js wordt niet gerequired (start een poort); broncontroles zoals in
// geenaibijsturing.unit.test.js.
const fs = require('fs');
const path = require('path');
const SERVER_JS = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const between = (a, b) => { const i = SERVER_JS.indexOf(a); const j = SERVER_JS.indexOf(b, i + a.length); assert.ok(i >= 0 && j > i, a); return SERVER_JS.slice(i, j); };

test('server: elk gesprek krijgt het geheugen mee in de systeemprompt, via het coachprofiel (P1)', () => {
  const post = between("app.post('/api/coach/chat', async", "app.post('/api/coach/proposal/");
  assert.match(post, /const memories = await listCoachMemory\(ctx\.user\.id\);/);
  assert.match(post, /loadCoachProfile\(ctx, memories, memoryKeys\)/);
  assert.match(post, /buildCoachChatSystem\(ctx, topic, facts, req\.body\?\.athlete, coachProfile\.profileForPrompt\(profile\), coachIntake\.intakeForPrompt\(intake\)\)/);
  const sys = between('function buildCoachChatSystem(', '// Data voor de alleen-lezen coachtools');
  assert.match(sys, /profileText/);
  assert.doesNotMatch(sys, /memoryForPrompt/);
});

test('server: extractie gebruikt ANTHROPIC_MODEL en toetst via validateOps', () => {
  const fn = between('async function extractCoachMemory(', "app.get('/api/coach/memory'");
  // MU4: model en budget via de centrale anthropicMessages (model: ANTHROPIC_MODEL daar).
  assert.match(fn, /anthropicMessages\(userId, 'coachgeheugen'/);
  assert.doesNotMatch(fn, /model: 'claude-/);
  assert.match(fn, /coachMemory\.validateOps\(raw, memories, \{ targets, todayISO: today \}\)/);
  assert.match(fn, /applyCoachMemoryOps\(/);
});
