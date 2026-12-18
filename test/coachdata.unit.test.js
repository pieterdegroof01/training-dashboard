'use strict';
// M6j: coach legt gegevens uit het gesprek vast. Validatie (coachData, puur),
// vastleggen en Ongedaan maken tegen pg-mem met de echte db-functies
// (coachDataStore), de gegevenskaart (toepassen/afwijzen/ongedaan), de tool-loop
// met een gemockt model en de cijfercontrole op getallen van de atleet zelf.
const test = require('node:test');
const assert = require('node:assert');
const { newDb } = require('pg-mem');
const coachData = require('../coachData');
const coachDataStore = require('../coachDataStore');
const coachTools = require('../coachTools');
const coachChat = require('../coachChat');
const db = require('../db');

const TODAY = '2026-12-18';

async function freshDb({ settings = {}, goals = {} } = {}) {
  const mem = newDb();
  mem.public.none(`
    CREATE TABLE users (id BIGSERIAL PRIMARY KEY, username TEXT,
      goals JSONB NOT NULL DEFAULT '{}'::jsonb, settings JSONB NOT NULL DEFAULT '{}'::jsonb);
    CREATE TABLE weights (user_id BIGINT NOT NULL, date DATE NOT NULL, weight_kg NUMERIC(5,1), source TEXT, PRIMARY KEY (user_id, date));
    CREATE TABLE sleep (user_id BIGINT NOT NULL, date DATE NOT NULL, hours NUMERIC(4,2), quality SMALLINT, source TEXT, PRIMARY KEY (user_id, date));
    -- date als TEXT: pg-mem kan date::text (FOOD_LOG_COLS) niet casten.
    CREATE TABLE food_log (
      id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL, date TEXT NOT NULL, meal TEXT NOT NULL, status TEXT NOT NULL,
      source TEXT NOT NULL, external_id TEXT, product_key TEXT NOT NULL, product_name TEXT NOT NULL, product_brand TEXT,
      basis TEXT NOT NULL, kcal NUMERIC(7,1) NOT NULL, protein_g NUMERIC(7,2) NOT NULL, carbs_g NUMERIC(7,2) NOT NULL,
      fat_g NUMERIC(7,2) NOT NULL, portion_g NUMERIC(7,1), portion_label TEXT, quantity NUMERIC(7,2) NOT NULL,
      unit TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE TABLE coach_messages (
      id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL, content TEXT NOT NULL, activity_id BIGINT, activity_label TEXT,
      proposal JSONB, quote JSONB, tool_trace JSONB, memory_notes JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    ${db.COACH_CONVERSATIONS_SQL}
    ${db.COACH_DATA_SQL}
  `);
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  db._setPoolForTest(pool);
  await pool.query('INSERT INTO users (username, settings, goals) VALUES ($1, $2, $3)', ['pieter', JSON.stringify(settings), JSON.stringify(goals)]);
  return pool;
}

const KWARK = { key: 'naam:magere kwark', name: 'Magere kwark', brand: null, basis: '100g', kcal: 57, protein: 9, carbs: 4, fat: 0.1, portionG: null, portionLabel: null };
// searchFoods gebruikt DISTINCT ON (niet in pg-mem); de zoekfunctie zelf is niet wat hier getest wordt.
const withFoods = list => ({ ...db, searchFoods: async (uid, q) => list.filter(r => r.product.name.toLowerCase().includes(String(q).toLowerCase())) });

async function storeAssistant(recorder, content = 'Genoteerd.') {
  return db.insertCoachMessage(1, { role: 'assistant', content, data_log: recorder.entries, settings_proposal: recorder.settingsProposal });
}

// ── Validatie ───────────────────────────────────────────────────────────────

test('validateMeasurement: realistisch bereik, geen toekomst, vandaag als standaard', () => {
  assert.deepStrictEqual(coachData.validateMeasurement({ soort: 'gewicht', gewicht_kg: 90 }, { todayISO: TODAY }).meting, { soort: 'gewicht', datum: TODAY, kg: 90 });
  assert.strictEqual(coachData.validateMeasurement({ soort: 'gewicht', gewicht_kg: 90.44 }, { todayISO: TODAY }).meting.kg, 90.4);
  assert.match(coachData.validateMeasurement({ soort: 'gewicht', gewicht_kg: 9 }, { todayISO: TODAY }).fout, /tussen 30 en 250/);
  assert.match(coachData.validateMeasurement({ soort: 'gewicht', gewicht_kg: 900 }, { todayISO: TODAY }).fout, /tussen/);
  assert.match(coachData.validateMeasurement({ soort: 'gewicht', gewicht_kg: 90, datum: '2026-12-19' }, { todayISO: TODAY }).fout, /toekomst/);
  assert.match(coachData.validateMeasurement({ soort: 'gewicht', gewicht_kg: 90, datum: '2026-09-01' }, { todayISO: TODAY }).fout, /60 dagen/);
  assert.match(coachData.validateMeasurement({ soort: 'gewicht', gewicht_kg: 90, datum: '18-12-2026' }, { todayISO: TODAY }).fout, /YYYY-MM-DD/);
  assert.match(coachData.validateMeasurement({ soort: 'slaap', slaap_uren: 20 }, { todayISO: TODAY }).fout, /slaap/);
  assert.match(coachData.validateMeasurement({ soort: 'slaap', slaap_uren: 7, slaap_kwaliteit: 6 }, { todayISO: TODAY }).fout, /1 tot 5/);
  assert.deepStrictEqual(coachData.validateMeasurement({ soort: 'slaap', slaap_uren: 7.5, datum: '2026-12-17' }, { todayISO: TODAY }).meting,
    { soort: 'slaap', datum: '2026-12-17', uren: 7.5, kwaliteit: null });
  assert.match(coachData.validateMeasurement({ soort: 'voeding', product: 'kwark', hoeveelheid: 250, eenheid: 'g' }, { todayISO: TODAY }).fout, /maaltijd/);
  assert.match(coachData.validateMeasurement({ soort: 'voeding', product: 'kwark', hoeveelheid: 5000, eenheid: 'g', maaltijd: 'snack' }, { todayISO: TODAY }).fout, /3000/);
  assert.match(coachData.validateMeasurement({ soort: 'bloeddruk' }, { todayISO: TODAY }).fout, /soort/);
});

test('pickFood: exacte naam wint, anders alleen een eenduidige treffer; onbekend = vraag om toevoegen', () => {
  const a = { product: { ...KWARK } }, b = { product: { ...KWARK, key: 'x', name: 'Magere kwark vanille' } };
  assert.strictEqual(coachData.pickFood([b, a], 'magere kwark').product.name, 'Magere kwark');
  assert.strictEqual(coachData.pickFood([b], 'kwark').product.name, 'Magere kwark vanille');
  assert.match(coachData.pickFood([a, b], 'kwark').fout, /Meerdere producten/);
  assert.match(coachData.pickFood([], 'skyr').fout, /toe te voegen in Voeding/);
});

test('validateSettingsProposal: bereik, al ingesteld, oud/nieuw voor de kaart', () => {
  const { proposal, rejected } = coachData.validateSettingsProposal({
    samenvatting: 'Nieuwe FTP na de test',
    wijzigingen: [
      { veld: 'ftp', waarde: '290', reden: 'rampentest' },
      { veld: 'thresholdPace', waarde: '4:35' },
      { veld: 'lthr', waarde: '400' },
      { veld: 'hrMax', waarde: '192' },
      { veld: 'weightTarget', waarde: '85,5' },
    ],
  }, { settings: { ftp: 280, hrMax: 192 }, goals: {}, todayISO: TODAY });
  assert.deepStrictEqual(proposal.wijzigingen.map(w => [w.veld, w.oud, w.nieuw, w.van, w.naar]), [
    ['ftp', 280, 290, '280 W', '290 W'],
    ['thresholdPace', null, 275, 'niet ingesteld', '4:35 /km'],
  ]);
  assert.deepStrictEqual(rejected.map(r => r.veld), ['lthr', 'hrMax', 'weightTarget']);
  assert.match(rejected[1].reden, /al zo/);
  assert.match(rejected[2].reden, /meer dan 4/);
  assert.strictEqual(coachData.validateSettingsProposal({ wijzigingen: [{ veld: 'weightTargetDate', waarde: '2026-01-01' }] }, { settings: {}, goals: {}, todayISO: TODAY }).proposal, null);
  assert.strictEqual(coachData.validateSettingsProposal({ wijzigingen: [{ veld: 'zones', waarde: '1' }] }, { settings: {}, goals: {}, todayISO: TODAY }).proposal, null);
});

// ── Vastleggen en Ongedaan maken (pg-mem) ─────────────────────────────────

test('gewicht: direct opgeslagen met oude waarde op de bon; Ongedaan maken zet die terug', async () => {
  await freshDb();
  await db.upsertWeight(1, TODAY, 91.2, 'garmin');
  const rec = coachDataStore.createRecorder({ db, userId: 1, todayISO: TODAY });
  const r = await rec.run('leg_meting_vast', { soort: 'gewicht', gewicht_kg: 90 });
  assert.strictEqual(r.vastgelegd, 'gewicht 90 kg op 18 dec');
  assert.strictEqual(r.vorige_waarde, '91,2 kg');
  assert.deepStrictEqual(await db.getWeightOn(1, TODAY), { kg: 90, source: 'coach' });

  const msg = await storeAssistant(rec);
  assert.strictEqual(msg.data_log[0].tekst, 'gewicht 90 kg op 18 dec');
  assert.strictEqual(msg.data_log[0].was, '91,2 kg');

  const undone = await coachDataStore.undoEntry({ db, userId: 1, message: msg, entryId: 'd1' });
  assert.strictEqual(undone.data_log[0].status, 'ongedaan');
  assert.deepStrictEqual(await db.getWeightOn(1, TODAY), { kg: 91.2, source: 'garmin' });
  await assert.rejects(coachDataStore.undoEntry({ db, userId: 1, message: undone, entryId: 'd1' }), e => e.status === 409);
});

test('gewicht zonder eerdere waarde: Ongedaan maken verwijdert; intussen aangepast = 409 en niets verandert', async () => {
  await freshDb();
  const rec = coachDataStore.createRecorder({ db, userId: 1, todayISO: TODAY });
  const r = await rec.run('leg_meting_vast', { soort: 'gewicht', gewicht_kg: 90 });
  assert.strictEqual(r.vorige_waarde, 'geen');
  const msg = await storeAssistant(rec);
  await db.upsertWeight(1, TODAY, 89.8, 'manual');
  await assert.rejects(coachDataStore.undoEntry({ db, userId: 1, message: msg, entryId: 'd1' }), e => e.status === 409 && /intussen/.test(e.message));
  assert.strictEqual((await db.getWeightOn(1, TODAY)).kg, 89.8);
  await db.upsertWeight(1, TODAY, 90, 'coach');
  await coachDataStore.undoEntry({ db, userId: 1, message: msg, entryId: 'd1' });
  assert.strictEqual(await db.getWeightOn(1, TODAY), null);
});

test('ongeldige meting schrijft niets en geeft de fout aan het model', async () => {
  await freshDb();
  const rec = coachDataStore.createRecorder({ db, userId: 1, todayISO: TODAY });
  const r = await rec.run('leg_meting_vast', { soort: 'gewicht', gewicht_kg: 90, datum: '2026-12-25' });
  assert.match(r.fout, /toekomst/);
  assert.strictEqual(rec.entries.length, 0);
  assert.strictEqual(await db.getWeightOn(1, '2026-12-25'), null);
});

test('slaap: tweede vastlegging in dezelfde beurt houdt de oorspronkelijke oude waarde', async () => {
  await freshDb();
  await db.upsertSleep(1, TODAY, { hours: 6, quality: 3, source: 'manual' });
  const rec = coachDataStore.createRecorder({ db, userId: 1, todayISO: TODAY });
  await rec.run('leg_meting_vast', { soort: 'slaap', slaap_uren: 7 });
  const r = await rec.run('leg_meting_vast', { soort: 'slaap', slaap_uren: 7.5, slaap_kwaliteit: 4 });
  assert.strictEqual(rec.entries.length, 1);
  assert.strictEqual(r.vastgelegd, 'slaap 7,5 uur, kwaliteit 4/5 op 18 dec');
  assert.strictEqual(r.vorige_waarde, '6 uur, kwaliteit 3/5');
  const msg = await storeAssistant(rec);
  await coachDataStore.undoEntry({ db, userId: 1, message: msg, entryId: 'd1' });
  assert.deepStrictEqual(await db.getSleepOn(1, TODAY), { hours: 6, quality: 3, source: 'manual' });
});

test('voeding: regel uit een bekend product, waarden uit het product; Ongedaan maken verwijdert de regel', async () => {
  await freshDb();
  const store = withFoods([{ product: KWARK }]);
  const rec = coachDataStore.createRecorder({ db: store, userId: 1, todayISO: TODAY });
  const onbekend = await rec.run('leg_meting_vast', { soort: 'voeding', product: 'skyr', hoeveelheid: 150, eenheid: 'g', maaltijd: 'snack' });
  assert.match(onbekend.fout, /toe te voegen/);
  const r = await rec.run('leg_meting_vast', { soort: 'voeding', product: 'Magere kwark', hoeveelheid: 250, eenheid: 'g', maaltijd: 'bedtime' });
  assert.strictEqual(r.vastgelegd, '250 g Magere kwark bij voor het slapen op 18 dec');
  const rows = await db.getFoodLogEntries(1, { date: TODAY });
  assert.strictEqual(rows.length, 1);
  assert.deepStrictEqual([rows[0].product.kcal, rows[0].product.protein, rows[0].quantity, rows[0].status, rows[0].source], [57, 9, 250, 'gegeten', 'peakform']);
  // Dezelfde regel nog eens in dezelfde beurt: niet dubbel.
  await rec.run('leg_meting_vast', { soort: 'voeding', product: 'Magere kwark', hoeveelheid: 250, eenheid: 'g', maaltijd: 'bedtime' });
  assert.strictEqual((await db.getFoodLogEntries(1, { date: TODAY })).length, 1);

  const msg = await storeAssistant(rec);
  await coachDataStore.undoEntry({ db, userId: 1, message: msg, entryId: 'd1' });
  assert.strictEqual((await db.getFoodLogEntries(1, { date: TODAY })).length, 0);
});

// ── Gegevenskaart (pg-mem) ─────────────────────────────────────────────────

const userRow = async pool => (await pool.query('SELECT settings, goals FROM users WHERE id = 1')).rows[0];

test('kaart: niets verandert tot Toepassen; daarna ongedaan maken zet terug', async () => {
  const pool = await freshDb({ settings: { ftp: 280, lthr: 168 }, goals: { primary: 'Gran fondo' } });
  const rec = coachDataStore.createRecorder({ db, userId: 1, todayISO: TODAY });
  const r = await rec.run('stel_gegevenswijziging_voor', { wijzigingen: [{ veld: 'ftp', waarde: '290' }, { veld: 'weightTarget', waarde: '85' }] });
  assert.deepStrictEqual(r.kaart_klaar, ['FTP: 280 W → 290 W', 'Streefgewicht: niet ingesteld → 85 kg']);
  assert.strictEqual((await userRow(pool)).settings.ftp, 280, 'voorstel alleen, nog niets geschreven');

  const msg = await storeAssistant(rec, 'Zal ik je FTP bijwerken?');
  assert.strictEqual(msg.settings_proposal.status, 'open');
  const applied = await coachDataStore.decideSettings({ db, userId: 1, message: msg, besluit: 'toepassen' });
  assert.strictEqual(applied.settings_proposal.status, 'toegepast');
  let u = await userRow(pool);
  assert.deepStrictEqual([u.settings.ftp, u.settings.lthr, u.goals.weightTarget, u.goals.primary], [290, 168, 85, 'Gran fondo']);

  await assert.rejects(coachDataStore.decideSettings({ db, userId: 1, message: applied, besluit: 'toepassen' }), e => e.status === 409);
  const undone = await coachDataStore.decideSettings({ db, userId: 1, message: applied, besluit: 'ongedaan' });
  assert.strictEqual(undone.settings_proposal.status, 'teruggedraaid');
  u = await userRow(pool);
  assert.deepStrictEqual([u.settings.ftp, u.goals.weightTarget ?? null], [280, null]);
});

test('kaart: waarde intussen veranderd = 409 en niets geschreven; afwijzen sluit de kaart', async () => {
  const pool = await freshDb({ settings: { ftp: 280 } });
  const rec = coachDataStore.createRecorder({ db, userId: 1, todayISO: TODAY });
  await rec.run('stel_gegevenswijziging_voor', { wijzigingen: [{ veld: 'ftp', waarde: '290' }, { veld: 'hrMax', waarde: '195' }] });
  const msg = await storeAssistant(rec);
  await db.saveUserFields(1, { settings: { ftp: 285 } });
  await assert.rejects(coachDataStore.decideSettings({ db, userId: 1, message: msg, besluit: 'toepassen' }), e => e.status === 409 && /intussen veranderd naar 285 W/.test(e.message));
  assert.deepStrictEqual((await userRow(pool)).settings, { ftp: 285 }, 'ook hrMax niet geschreven: alles of niets');
  const rej = await coachDataStore.decideSettings({ db, userId: 1, message: msg, besluit: 'afwijzen' });
  assert.strictEqual(rej.settings_proposal.status, 'afgewezen');
  await assert.rejects(coachDataStore.decideSettings({ db, userId: 1, message: rej, besluit: 'ongedaan' }), e => e.status === 409);
});

test('kaart: ongeldig voorstel geeft het model een fout en geen kaart', async () => {
  await freshDb({ settings: { ftp: 280 } });
  const rec = coachDataStore.createRecorder({ db, userId: 1, todayISO: TODAY });
  const r = await rec.run('stel_gegevenswijziging_voor', { wijzigingen: [{ veld: 'ftp', waarde: '2900' }] });
  assert.match(r.fout, /bereik/);
  assert.strictEqual(rec.settingsProposal, null);
});

// ── Tool-loop, cijfercontrole en historie ─────────────────────────────────

test('tool-loop: vastleggen loopt door naar een tekstantwoord; cijfercontrole accepteert eigen en oude getallen', async () => {
  await freshDb();
  await db.upsertWeight(1, TODAY, 91.2, 'garmin');
  const rec = coachDataStore.createRecorder({ db, userId: 1, todayISO: TODAY });
  const replies = [
    { content: [{ type: 'tool_use', id: 't1', name: 'leg_meting_vast', input: { soort: 'gewicht', gewicht_kg: 90 } }] },
    { content: [{ type: 'text', text: 'Genoteerd, [[90 kg]] tegen [[91,2 kg]] eerder vandaag. Mooi, het tempo van de cut klopt. Dat is [[1,5 kg]] in een week.' }] },
  ];
  const messages = [{ role: 'user', content: 'Ik weeg nu 90 kg' }];
  const out = await coachTools.runToolLoop({ messages, callModel: async () => replies.shift(), data: {}, proposalToolName: 'stel_schemawijziging_voor', actions: rec });
  assert.strictEqual(rec.entries.length, 1);
  assert.strictEqual(out.calls[0].name, 'leg_meting_vast');
  const checked = coachChat.verifyChatReply(out.text, ['', messages, out.trace]);
  assert.strictEqual(checked.text, 'Genoteerd, [[90 kg]] tegen [[91,2 kg]] eerder vandaag. Mooi, het tempo van de cut klopt.');
  assert.deepStrictEqual(checked.dropped, ['Dat is [[1,5 kg]] in een week.'], 'zelf uitgerekend verschil valt weg');
  assert.ok(coachChat.traceForStorage(out.trace), 'tool-ronde wordt bewaard en later teruggespeeld');
});

test('cijfercontrole: getallen die de atleet zelf noemde, ook uit een eerdere beurt, blijven staan', () => {
  const messages = coachChat.historyToMessages([
    { role: 'user', content: 'Ik sliep 6,5u en mijn FTP-test gaf 291W' },
    { role: 'assistant', content: 'Top.' },
    { role: 'user', content: 'Wat vind je ervan?' },
  ]);
  const v = coachChat.verifyChatReply('Met [[6,5 uur]] slaap is [[291 W]] sterk. Je zit nu op [[3,4 W/kg]].', ['', messages]);
  assert.deepStrictEqual(v.dropped, ['Je zit nu op [[3,4 W/kg]].']);
});

test('historie: bon en kaart gaan als korte notitie mee, met wat de atleet ermee deed', () => {
  const msgs = coachChat.historyToMessages([
    { role: 'user', content: 'Ik weeg 90 kg, zet mijn FTP op 290' },
    { role: 'assistant', content: 'Genoteerd.',
      data_log: [{ id: 'd1', tekst: 'gewicht 90 kg op 18 dec', status: 'ongedaan' }],
      settings_proposal: { status: 'open', wijzigingen: [{ label: 'FTP', van: '280 W', naar: '290 W' }] } },
    { role: 'user', content: 'ok' },
  ]);
  const a = msgs.find(m => m.role === 'assistant').content;
  assert.match(a, /\[Vastgelegd: gewicht 90 kg op 18 dec \(door de atleet ongedaan gemaakt\)\]/);
  assert.match(a, /\[Voorstel gegevens \(nog niet beslist\): FTP 280 W → 290 W\]/);
});

test('prompt en tools: de coach kent beide gegevenstools', () => {
  const g = coachChat.chatGuide('Pieter');
  assert.match(g, /leg_meting_vast/);
  assert.match(g, /stel_gegevenswijziging_voor/);
  assert.deepStrictEqual(coachData.DATA_TOOL.input_schema.properties.soort.enum, ['gewicht', 'slaap', 'voeding']);
  assert.ok(!('kcal' in coachData.DATA_TOOL.input_schema.properties), 'de AI geeft nooit voedingswaarden op');
});
