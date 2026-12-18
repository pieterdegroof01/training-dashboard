'use strict';
// M6h: gesprekken los van weken. Migratie van bestaande berichten naar één
// gesprek per week, en gespreksisolatie: getCoachMessages met conversationId
// geeft alleen dat gesprek terug (POST /api/coach/chat stuurt alleen dat mee).
// SQL draait tegen pg-mem, met hetzelfde schema-fragment als initSchema.
const test = require('node:test');
const assert = require('node:assert');
const { newDb } = require('pg-mem');
const coachChat = require('../coachChat');
const db = require('../db');

async function freshDb() {
  const mem = newDb();
  mem.public.none(`
    CREATE TABLE users (id BIGSERIAL PRIMARY KEY, username TEXT);
    CREATE TABLE coach_messages (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL, content TEXT NOT NULL,
      activity_id BIGINT, activity_label TEXT, proposal JSONB, quote JSONB, tool_trace JSONB, memory_notes JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ${db.COACH_CONVERSATIONS_SQL}
    ${db.COACH_DATA_SQL}
  `);
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  db._setPoolForTest(pool);
  await pool.query("INSERT INTO users (username) VALUES ('pieter'), ('ander')");
  return pool;
}

async function legacy(pool, userId, role, content, at) {
  await pool.query('INSERT INTO coach_messages (user_id, role, content, created_at) VALUES ($1, $2, $3, $4)', [userId, role, content, at]);
}

test('conversationTitle: eerste bericht, ingekort op een woordgrens', () => {
  assert.strictEqual(coachChat.conversationTitle('  Hoe  gaat\nhet? '), 'Hoe gaat het?');
  assert.strictEqual(coachChat.conversationTitle(''), null);
  const long = 'Ik wil weten waarom mijn benen zo zwaar voelden tijdens de tempoloop van gisteren avond';
  const t = coachChat.conversationTitle(long);
  assert.ok(t.length <= 60, t);
  assert.ok(t.endsWith('…'));
  assert.ok(long.startsWith(t.slice(0, -1)), 'knipt op een woordgrens zonder iets te verzinnen');
});

test('groupLegacyByWeek: één groep per gebruiker per week, titel uit eerste atletenbericht', () => {
  const groups = coachChat.groupLegacyByWeek([
    { id: 3, user_id: 1, role: 'assistant', content: 'antwoord', created_at: '2026-12-15T12:05:00Z' },
    { id: 2, user_id: 1, role: 'user', content: 'Vraag deze week', created_at: '2026-12-15T12:00:00Z' },
    { id: 4, user_id: 1, role: 'user', content: 'Later deze week', created_at: '2026-12-17T12:00:00Z' },
    { id: 1, user_id: 1, role: 'user', content: 'Vorige week', created_at: '2026-12-09T12:00:00Z' },
    { id: 5, user_id: 2, role: 'user', content: 'Andere atleet', created_at: '2026-12-15T12:00:00Z' },
  ]);
  assert.strictEqual(groups.length, 3);
  const deze = groups.find(g => g.user_id === 1 && g.count === 3);
  assert.strictEqual(deze.title, 'Vraag deze week');
  assert.strictEqual(deze.from.getDay(), 1, 'week begint op maandag');
  assert.strictEqual(deze.last_active_at.toISOString(), '2026-12-17T12:00:00.000Z');
});

test('migrateCoachConversations: bestaande berichten per week in een gesprek, idempotent', async () => {
  const pool = await freshDb();
  await legacy(pool, 1, 'user', 'Vorige week vraag', '2026-12-09T12:00:00Z');
  await legacy(pool, 1, 'assistant', 'Vorige week antwoord', '2026-12-09T12:01:00Z');
  await legacy(pool, 1, 'user', 'Deze week vraag', '2026-12-15T12:00:00Z');
  await legacy(pool, 1, 'assistant', 'Deze week antwoord', '2026-12-17T12:00:00Z');
  await legacy(pool, 2, 'user', 'Andere atleet', '2026-12-15T12:00:00Z');

  assert.strictEqual(await db.migrateCoachConversations(coachChat.groupLegacyByWeek), 3);
  const { rows: zonder } = await pool.query('SELECT id FROM coach_messages WHERE conversation_id IS NULL');
  assert.strictEqual(zonder.length, 0, 'elk bericht heeft een gesprek');

  const list = await db.listCoachConversations(1);
  assert.deepStrictEqual(list.map(c => c.title), ['Deze week vraag', 'Vorige week vraag'], 'laatst actief eerst');
  assert.deepStrictEqual(list.map(c => c.message_count), [2, 2]);
  assert.strictEqual(new Date(list[0].last_active_at).toISOString(), '2026-12-17T12:00:00.000Z');
  assert.strictEqual((await db.listCoachConversations(2)).length, 1);

  assert.strictEqual(await db.migrateCoachConversations(coachChat.groupLegacyByWeek), 0, 'tweede start doet niets');
});

test('gespreksisolatie: berichten van een ander gesprek gaan niet mee', async () => {
  await freshDb();
  const oud = await db.createCoachConversation(1, 'Oud gesprek');
  await db.insertCoachMessage(1, { conversation_id: oud.id, role: 'user', content: 'oude vraag' });
  await db.insertCoachMessage(1, { conversation_id: oud.id, role: 'assistant', content: 'oud antwoord' });
  const nieuw = await db.createCoachConversation(1, coachChat.conversationTitle('nieuwe vraag'));
  await db.insertCoachMessage(1, { conversation_id: nieuw.id, role: 'user', content: 'nieuwe vraag' });

  const hist = await db.getCoachMessages(1, { conversationId: nieuw.id, limit: 20, withTrace: true });
  assert.deepStrictEqual(hist.map(m => m.content), ['nieuwe vraag']);
  assert.ok(hist.every(m => m.conversation_id === nieuw.id));
  const prompt = coachChat.historyToMessages(hist, 21);
  assert.ok(!JSON.stringify(prompt).includes('oud'), 'oude gesprek zit niet in de modelaanroep');

  const terug = await db.getCoachMessages(1, { conversationId: oud.id });
  assert.deepStrictEqual(terug.map(m => m.content), ['oude vraag', 'oud antwoord'], 'oud gesprek blijft voort te zetten');

  assert.strictEqual(await db.getCoachConversation(2, oud.id), null, 'een ander kan het gesprek niet openen');
  const leeg = await db.createCoachConversation(1, null);
  assert.ok(!(await db.listCoachConversations(1)).some(c => c.id === leeg.id), 'leeg gesprek staat niet in het archief');
});
