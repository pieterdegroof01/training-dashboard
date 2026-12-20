'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const {
  READ_TOOLS, strengthCore, sleepCore, toolKrachtoefening, toolActiviteiten, toolSlaap, toolVoeding, runToolLoop, MAX_ROUNDS,
} = require('../coachTools');

const today = '2026-12-18';
const wk = (date, title, exercises) => ({ title, start_time: date + 'T07:00:00Z', end_time: date + 'T08:00:00Z', exercises });
const icp = sets => ({ title: 'Incline Chest Press (Machine)', sets });
const set = (kg, reps, rpe, type = 'normal') => ({ weight_kg: kg, reps, rpe, type });

const hevy = [];
// Wekelijks push vanaf 20 weken terug: gewicht loopt op.
for (let i = 20; i >= 0; i--) {
  const d = new Date(Date.UTC(2026, 11, 17 - i * 7)).toISOString().slice(0, 10);
  hevy.push(wk(d, 'Push', [icp([set(20, 10, null, 'warmup'), set(50 + (20 - i), 8, 8), set(50 + (20 - i), 7, 9)]),
    { title: 'Lateral Raise', sets: [set(10, 12, 8)] }]));
}
hevy.push(wk('2026-10-01', 'Benen', [{ title: 'Squat (Barbell)', sets: [set(100, 5, 8)] }]));

describe('strengthCore', () => {
  test('laatste 2 sessies per oefening uit de laatste 4 weken, met RPE en zonder warming-up', () => {
    const core = strengthCore(hevy, today);
    const names = core.map(c => c.oefening);
    assert.ok(names.includes('Incline Chest Press (Machine)'));
    assert.ok(!names.includes('Squat (Barbell)'), 'oefening ouder dan 4 weken valt weg');
    const ic = core.find(c => c.oefening.startsWith('Incline'));
    assert.equal(ic.sessies.length, 2);
    assert.equal(ic.sessies[1].datum, '2026-12-17');
    assert.deepStrictEqual(ic.sessies[1].sets, [{ kg: 70, reps: 8, rpe: 8, type: 'normal' }, { kg: 70, reps: 7, rpe: 9, type: 'normal' }]);
    // e1RM komt uit engine.computeWorkoutStrengthSummary (Epley, beste werkset)
    assert.equal(ic.sessies[1].e1rm, Math.round(70 * (1 + 8 / 30) * 10) / 10);
  });
});

describe('toolKrachtoefening', () => {
  test('12 weken van een oefening, ook op deel van de naam', () => {
    const r = toolKrachtoefening({ oefening: 'incline chest press', weken: 12 }, { hevyWorkouts: hevy, todayISO: today });
    assert.equal(r.weken, 12);
    assert.equal(r.sessies.length, 12);
    assert.ok(r.sessies.every(s => s.datum >= r.van && s.sets.every(x => x.type !== 'warmup')));
  });
  test('weken begrensd op 26 en onbekende oefening geeft bekende namen', () => {
    assert.equal(toolKrachtoefening({ oefening: 'Incline', weken: 80 }, { hevyWorkouts: hevy, todayISO: today }).weken, 26);
    const r = toolKrachtoefening({ oefening: 'Deadlift' }, { hevyWorkouts: hevy, todayISO: today });
    assert.equal(r.sessies.length, 0);
    assert.ok(r.bekende_oefeningen.includes('Squat (Barbell)'));
  });
});

describe('toolActiviteiten', () => {
  const activities = [
    { id: 1, type: 'Ride', start_date: '2026-12-10T08:00:00Z' },
    { id: 2, type: 'Run', start_date: '2026-12-12T08:00:00Z' },
    { id: 3, type: 'WeightTraining', start_date: '2026-12-17T07:00:00Z' },
  ];
  const data = { activities, hevyWorkouts: hevy, activityFacts: a => ({ datum: a.start_date.slice(0, 10), type: a.type }) };
  test('filter op sport en kracht uit Hevy, niet dubbel uit Strava', () => {
    const r = toolActiviteiten({ van: '2026-12-08', tot: '2026-12-18' }, data);
    assert.deepStrictEqual(r.activiteiten.map(a => a.sport), ['fiets', 'kracht', 'loop', 'kracht']);
    assert.equal(toolActiviteiten({ van: '2026-12-08', tot: '2026-12-18', sport: 'fiets' }, data).aantal, 1);
  });
  test('periode langer dan 92 dagen of ongeldige datum geeft fout', () => {
    assert.ok(toolActiviteiten({ van: '2026-01-01', tot: '2026-12-18' }, data).fout);
    assert.ok(toolActiviteiten({ van: 'gisteren', tot: '2026-12-18' }, data).fout);
  });
});

describe('slaap en voeding', () => {
  const sleepMap = { '2026-12-16': { hours: 7.25, quality: 4 }, '2026-12-17': { hours: 6.5, quality: 3 }, '2026-11-01': { hours: 8, quality: 5 } };
  test('sleepCore geeft alleen de laatste 7 dagen', () => {
    const r = sleepCore(sleepMap, null, today);
    assert.deepStrictEqual(r.nachten.map(n => n.datum), ['2026-12-16', '2026-12-17']);
    assert.equal(r.engine, null);
  });
  test('haal_slaap: nachten in periode plus engine-samenvatting', () => {
    const r = toolSlaap({ van: '2026-12-10', tot: '2026-12-17' }, { sleepMap });
    assert.equal(r.nachten_gelogd, 2);
    assert.ok(r.engine_op_tot && Number.isFinite(r.engine_op_tot.slaapschuld_u));
  });
  test('haal_voeding: dagen en gemiddelde uit engine.summarizeNutrition', () => {
    const nutrition = { '2026-12-15': { kcal: 2000, protein: 180 }, '2026-12-16': { kcal: 2200, protein: 200, fat: 60 }, '2026-12-01': { kcal: 3000 } };
    const r = toolVoeding({ van: '2026-12-14', tot: '2026-12-18' }, { nutrition, weightKg: 80 });
    assert.equal(r.dagen_gelogd, 2);
    assert.equal(r.gemiddeld_per_gelogde_dag.avgKcal, 2100);
    assert.equal(r.gemiddeld_per_gelogde_dag.avgFat, 60);
  });
});

describe('runToolLoop', () => {
  const data = { hevyWorkouts: hevy, todayISO: today, activities: [], sleepMap: {}, nutrition: {} };
  test('voert alleen-lezen tool uit en geeft resultaat terug aan het model', async () => {
    const seen = [];
    const replies = [
      { content: [{ type: 'tool_use', id: 't1', name: 'haal_krachtoefening', input: { oefening: 'Incline', weken: 12 } }] },
      { content: [{ type: 'text', text: 'Je zit op [[70 kg × 8 @ RPE 8]].' }] },
    ];
    const r = await runToolLoop({ messages: [{ role: 'user', content: 'hoe gaat incline?' }], data, proposalToolName: 'stel_schemawijziging_voor',
      callModel: async (convo, opts) => { seen.push({ convo, opts }); return replies.shift(); } });
    assert.equal(r.text, 'Je zit op [[70 kg × 8 @ RPE 8]].');
    assert.equal(r.toolInput, null);
    const result = seen[1].convo[2].content[0];
    assert.equal(result.tool_use_id, 't1');
    assert.equal(JSON.parse(result.content).sessies.length, 12);
    // trace: de tool-ronde van deze beurt om te bewaren en terug te spelen
    assert.deepStrictEqual(r.trace.map(m => m.role), ['assistant', 'user']);
    assert.equal(r.trace[1].content[0].tool_use_id, 't1');
  });
  test('voorstel-tool sluit de loop af', async () => {
    const r = await runToolLoop({ messages: [], data, proposalToolName: 'stel_schemawijziging_voor',
      callModel: async () => ({ content: [{ type: 'text', text: 'Zo:' }, { type: 'tool_use', id: 'p', name: 'stel_schemawijziging_voor', input: { samenvatting: 'x' } }] }) });
    assert.deepStrictEqual(r.toolInput, { samenvatting: 'x' });
  });
  test('maximaal 4 rondes, daarna een laatste aanroep zonder tools', async () => {
    const opts = [];
    const r = await runToolLoop({ messages: [], data, proposalToolName: 'stel_schemawijziging_voor',
      callModel: async (c, o) => { opts.push(o.final); return o.final ? { content: [{ type: 'text', text: 'klaar' }] }
        : { content: [{ type: 'tool_use', id: 'x' + opts.length, name: 'haal_slaap', input: { van: '2026-12-01', tot: '2026-12-07' } }] }; } });
    assert.equal(opts.length, MAX_ROUNDS + 1);
    assert.equal(opts[MAX_ROUNDS], true);
    assert.equal(r.text, 'klaar');
  });
  test('tooldefinities zijn alleen-lezen en hebben een schema', () => {
    assert.deepStrictEqual(READ_TOOLS.map(t => t.name), ['haal_krachtoefening', 'haal_activiteiten', 'haal_slaap', 'haal_voeding', 'haal_literatuur']);
    assert.ok(READ_TOOLS.every(t => t.input_schema.type === 'object'));
  });
});
