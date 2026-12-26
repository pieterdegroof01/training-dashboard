'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const {
  READ_TOOLS, runReadTool, toolGewicht, toolKrachtvolume, toolE1rmTrend, toolHrvRusthartslag, strengthCore, sleepCore, sessionsCore, toolKrachtoefening, toolActiviteiten, toolSlaap, toolVoeding, runToolLoop, MAX_ROUNDS,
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
    // 10 dec: Hevy 08:00 lokaal vóór de rit van 09:00 lokaal (volgorde op kloktijd).
    assert.deepStrictEqual(r.activiteiten.map(a => a.sport), ['kracht', 'fiets', 'loop', 'kracht']);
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
    assert.equal(r.gemiddeld_per_volledig_gelogde_dag.avgKcal, 2100);
    assert.equal(r.gemiddeld_per_volledig_gelogde_dag.avgFat, 60);
  });
  test('haal_voeding: een half gelogde dag is gemarkeerd en telt niet mee in het gemiddelde', () => {
    const nutrition = { '2026-12-15': { kcal: 2000, protein: 180 }, '2026-12-16': { kcal: 140, protein: 10 } };
    const r = toolVoeding({ van: '2026-12-14', tot: '2026-12-18' }, { nutrition, weightKg: 80 });
    assert.equal(r.dagen_gelogd, 2);
    assert.equal(r.dagen_volledig_gelogd, 1);
    assert.equal(r.gemiddeld_per_volledig_gelogde_dag.avgKcal, 2000);
    assert.deepEqual(r.dagen.map(d => d.onvolledig), [undefined, true]);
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
    assert.deepStrictEqual(READ_TOOLS.map(t => t.name), ['haal_krachtoefening', 'haal_activiteiten', 'haal_slaap', 'haal_voeding', 'haal_literatuur', 'haal_sessie_inhoud', 'haal_progressie', 'haal_canon', 'haal_gewicht', 'haal_krachtvolume', 'haal_e1rm_trend', 'haal_hrv_rusthartslag']);
    assert.ok(READ_TOOLS.every(t => t.input_schema.type === 'object'));
  });
});

describe('sessionsCore: kloktijden en volgorde (zaterdag eerst rit, dan kracht)', () => {
  // Rit 09:00-11:10 lokaal (start_date_local is wandklok), Hevy 11:40-13:21 lokaal = 10:40Z-12:21Z in de winter.
  const activities = [
    { id: 10, type: 'Ride', name: 'Ochtendrit', start_date: '2026-12-19T08:00:00Z', start_date_local: '2026-12-19T09:00:00Z', moving_time: 124 * 60, elapsed_time: 130 * 60 },
    { id: 11, type: 'WeightTraining', start_date: '2026-12-19T10:40:00Z', start_date_local: '2026-12-19T11:40:00Z', moving_time: 6000 },
    { id: 12, type: 'Ride', start_date: '2026-11-01T08:00:00Z', start_date_local: '2026-11-01T09:00:00Z', moving_time: 3600 },
  ];
  const hevyW = [
    { title: 'Anterior', start_time: '2026-12-19T10:40:00Z', end_time: '2026-12-19T12:21:00Z', exercises: [] },
    { title: 'Posterior', start_time: '2026-12-20T09:00:00Z', end_time: '2026-12-20T10:15:00Z', exercises: [] },
  ];
  test('chronologisch, lokale tijd, tussentijd in uren, Strava-kracht niet dubbel', () => {
    const r = sessionsCore(activities, hevyW, '2026-12-20');
    assert.deepStrictEqual(r, [
      { datum: '2026-12-19', start: '09:00', eind: '11:10', sport: 'fiets', naam: 'Ochtendrit', duur_min: 124 },
      { datum: '2026-12-19', start: '11:40', eind: '13:21', sport: 'kracht', naam: 'Anterior', duur_min: 101, uur_na_vorige: 0.5 },
      { datum: '2026-12-20', start: '10:00', eind: '11:15', sport: 'kracht', naam: 'Posterior', duur_min: 75, uur_na_vorige: 20.7 },
    ]);
  });
  test('haal_activiteiten geeft start en eind en sorteert binnen een dag op tijd', () => {
    const data = { activities, hevyWorkouts: hevyW, activityFacts: a => ({ datum: a.start_date.slice(0, 10) }) };
    const r = toolActiviteiten({ van: '2026-12-19', tot: '2026-12-19' }, data);
    assert.deepStrictEqual(r.activiteiten.map(a => [a.sport, a.start, a.eind]), [['fiets', '09:00', '11:10'], ['kracht', '11:40', '13:21']]);
  });
});

// ── Fase en readiness-opbouw in de vaste kern (coach-gaten 2 en 5) ──────────
test('phaseCore: fase, herstelweek, A-doel, weekdoel en tot nu uit trainingPlan', () => {
  const { phaseCore } = require('../coachTools');
  const tp = { goalType: 'event', phase: 'build', mesocycleWeek: 4, cadence: 4, isRecoveryWeek: true, weeksToEvent: 9,
    weeklyTSSTarget: 300, distributionModel: 'pyramidal', distribution: { low: 0.75, mid: 0.2, high: 0.05 },
    eventDate: '2027-02-21', eventName: 'Omloop', goalWarnings: [{ kind: 'a_events_close', first: '2027-02-21', second: '2027-04-04', weeks: 6 }] };
  const p = phaseCore(tp, '2026-12-21', { doneTSS: 120, plannedTSS: 290 });
  assert.equal(p.fase, 'opbouw');
  assert.equal(p.blokweek, '4 van 4');
  assert.equal(p.herstelweek, true);
  assert.deepEqual(p.a_doel, { naam: 'Omloop', datum: '2027-02-21', dagen_tot: 62, weken_tot: 9 });
  assert.equal(p.weekdoel_duur_tss, 300);
  assert.equal(p.duur_tss_tot_nu, 120);
  assert.equal(p.resterend_tot_weekdoel_tss, 180);
  assert.deepEqual(p.streefverdeling_pct, { laag: 75, midden: 20, hoog: 5 });
  assert.match(p.waarschuwingen[0], /6 weken uit elkaar/);
  assert.equal(phaseCore(null, '2026-12-21'), null);
  assert.equal(phaseCore({ phase: 'base' }, '2026-12-21').a_doel, null);
});

test('readinessCore: onderdelen als score/max en grootste verlies', () => {
  const { readinessCore } = require('../coachTools');
  const r = readinessCore({ total: 70, interpretation: 'goed', breakdown: { tsb: 22, sleep: 18, acwr: 16, monotony: 12, loadSlope: 8, nutrition: 2, strengthFatigue: 6 } });
  assert.equal(r.totaal, 70);
  assert.equal(r.onderdelen['vorm (TSB)'], '22/28');
  assert.equal(r.onderdelen.voeding, '2/8');
  assert.equal(r.meeste_puntverlies, 'vorm (TSB) (22/28)');
  assert.equal(readinessCore(null), null);
  const full = readinessCore({ total: 100, breakdown: { tsb: 28, sleep: 20, acwr: 16, monotony: 12, loadSlope: 8, nutrition: 8, strengthFatigue: 8 } });
  assert.equal(full.meeste_puntverlies, null);
});

describe('trends gewicht, kracht en herstel', () => {
  test('haal_gewicht: metingen plus weekgemiddelde en verschil met vorige week met wegingen', () => {
    const weightMap = { '2026-11-30': 80, '2026-12-02': 79, '2026-12-14': 78.6, '2026-12-16': 78.2, '2026-11-01': 90 };
    const r = toolGewicht({ van: '2026-11-30', tot: '2026-12-18' }, { weightMap });
    assert.equal(r.aantal_metingen, 4);
    assert.deepStrictEqual(r.weken.map(w => [w.week_vanaf, w.wegingen, w.gem_kg, w.verschil_vorige_week_kg]), [
      ['2026-11-30', 2, 79.5, null], ['2026-12-07', 0, null, null], ['2026-12-14', 2, 78.4, -1.1],
    ]);
    assert.ok(toolGewicht({ van: '2025-01-01', tot: '2026-12-18' }, { weightMap }).fout);
  });

  test('haal_krachtvolume: werksets per spiergroep per week, lege week met 0', () => {
    const tpl = { bench: { primary: 'chest', secondary: ['triceps'] } };
    const s = type => ({ type, weight_kg: 50, reps: 8 });
    const w = [{ title: 'Push', start_time: '2026-12-15T17:00:00Z', exercises: [{ title: 'Bench Press', exercise_template_id: 'bench', sets: [s('warmup'), s('normal'), s('normal')] }] },
      { title: 'X', start_time: '2026-12-01T17:00:00Z', exercises: [{ title: 'Onbekend', exercise_template_id: 'zz', sets: [s('normal')] }] }];
    const r = toolKrachtvolume({ weken: 3 }, { hevyWorkouts: w, templatesById: tpl, todayISO: today });
    assert.equal(r.richtwaarde_sets_per_spiergroep_per_week, 10);
    assert.deepStrictEqual(r.weken.map(x => x.week_vanaf), ['2026-11-30', '2026-12-07', '2026-12-14']);
    const last = r.weken[2];
    assert.equal(last.krachtsessies, 1);
    assert.equal(last.sets.borst, 2);
    assert.equal(last.sets.armen, 1);
    assert.equal(r.weken[1].sets.borst, 0);
    assert.deepStrictEqual(r.niet_toegewezen_oefeningen, ['Onbekend']);
  });

  test('haal_e1rm_trend: van/naar met verschil en meetruis uit de engine', () => {
    const r = toolE1rmTrend({ oefening: 'incline', weken: 8 }, { hevyWorkouts: hevy, todayISO: today });
    const o = r.oefeningen[0];
    assert.equal(o.oefening, 'Incline Chest Press (Machine)');
    assert.equal(o.sessies, 8);
    assert.equal(o.van.datum, '2026-10-29');
    assert.equal(o.naar.e1rm_kg, Math.round(70 * (1 + 8 / 30) * 10) / 10);
    assert.equal(o.verschil_kg, Math.round((o.naar.e1rm_kg - o.van.e1rm_kg) * 10) / 10);
    assert.equal(o.binnen_meetruis, false);
    assert.equal(o.per_sessie.length, 8);
    const all = toolE1rmTrend({ weken: 8 }, { hevyWorkouts: hevy, todayISO: today });
    assert.deepStrictEqual(all.oefeningen.map(x => x.oefening).sort(), ['Incline Chest Press (Machine)', 'Lateral Raise']);
    assert.ok(!('per_sessie' in all.oefeningen[0]));
    const lr = all.oefeningen.find(x => x.oefening === 'Lateral Raise');
    assert.equal(lr.verschil_kg, 0);
    assert.equal(lr.binnen_meetruis, true);
    assert.ok(toolE1rmTrend({ oefening: 'deadlift' }, { hevyWorkouts: hevy, todayISO: today }).bekende_oefeningen.length);
  });

  test('haal_hrv_rusthartslag: alleen ruwe Garmin-waarden met label, geen oordeel', () => {
    const garminDaily = [
      { date: '2026-12-10', hrvLastNight: 52, hrvWeeklyAvg: 55.4, hrvStatus: 'BALANCED', restingHr: 48 },
      { date: '2026-12-11', hrvLastNight: null, hrvWeeklyAvg: null, hrvStatus: null, restingHr: null },
      { date: '2026-12-01', hrvLastNight: 60, hrvWeeklyAvg: 58, hrvStatus: 'BALANCED', restingHr: 46 },
    ];
    const r = runReadTool('haal_hrv_rusthartslag', { van: '2026-12-05', tot: '2026-12-18' }, { garminDaily });
    assert.equal(r.in_readiness, false);
    assert.equal(r.dagen_met_data, 1);
    assert.deepStrictEqual(r.dagen[0], { datum: '2026-12-10', hrv_nacht_ms: 52, hrv_weekgem_ms: 55.4, hrv_status_garmin: 'BALANCED', rusthartslag: 48 });
    assert.ok(toolHrvRusthartslag({ van: '2026-01-01', tot: '2026-12-18' }, { garminDaily }).fout);
  });
});
