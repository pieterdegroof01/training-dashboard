'use strict';
// C5l/C5m: engine.js is de enige bron voor het fietsplafond rond beendagen,
// op beenbelasting uit Hevy-oefeningen, volume en RPE.
// Canon "Beenbelasting uit krachttraining en het fietsplafond".
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../engine');

const T = {
  squat:  { title: 'Squat (Barbell)', primary: 'quadriceps', secondary: ['glutes'] },
  rdl:    { title: 'Romanian Deadlift (Barbell)', primary: 'hamstrings', secondary: ['glutes'] },
  bulg:   { title: 'Bulgarian Split Squat', primary: 'quadriceps', secondary: ['glutes'] },
  ext:    { title: 'Leg Extension (Machine)', primary: 'quadriceps', secondary: [] },
  press:  { title: 'Leg Press (Machine)', primary: 'quadriceps', secondary: ['glutes'] },
  hack:   { title: 'Hack Squat (Machine)', primary: 'quadriceps', secondary: [] },
  calf:   { title: 'Standing Calf Raise', primary: 'calves', secondary: [] },
  bench:  { title: 'Bench Press (Barbell)', primary: 'chest', secondary: ['triceps'] },
  nordic: { title: 'Nordic Hamstrings Curl', primary: 'hamstrings', secondary: [] },
};
const sets = (n, rpe, type = 'normal') => Array.from({ length: n }, () => ({ type, reps: 8, weight_kg: 100, rpe }));
const ex = (id, s) => ({ exercise_template_id: id, title: T[id].title, sets: s });
const workout = (start, exercises, extra = {}) => ({ start_time: start, title: 'Legs', exercises, ...extra });

// Typische beendag uit het voorstel: 4 squat, 3 RDL, 3 Bulgarian, 3 extension op RPE 8.
const legDay = (start, rpe = 8, type) => workout(start, [
  ex('squat', sets(4, rpe, type)), ex('rdl', sets(3, rpe, type)),
  ex('bulg', sets(3, rpe, type)), ex('ext', sets(3, rpe, type)),
]);

describe('beenbelastingsscore — C5m', () => {
  test('oefeningsklassen', () => {
    assert.equal(engine.legExerciseClass('Squat (Barbell)').factor, 1.5);
    assert.equal(engine.legExerciseClass('Hack Squat (Machine)').factor, 1.0);
    assert.equal(engine.legExerciseClass('Leg Press (Machine)').factor, 1.0);
    assert.equal(engine.legExerciseClass('Nordic Hamstrings Curl').factor, 1.5);
    assert.equal(engine.legExerciseClass('Lying Leg Curl (Machine)').factor, 0.6);
    assert.equal(engine.legExerciseClass('Seated Calf Raise').factor, 0.4);
  });

  test('RPE-factor op de ankers en ertussen', () => {
    assert.deepEqual([6, 7, 8, 9, 10].map(r => +engine.legRpeFactor(r).toFixed(2)), [0.5, 0.8, 1, 1.2, 1.4]);
    assert.equal(+engine.legRpeFactor(8.5).toFixed(2), 1.1);
    assert.equal(engine.legRpeFactor(5), 0.5);
  });

  test('typische beendag scoort 16,8 (zwaar), tot falen 23,5 (zeer zwaar)', () => {
    const a = engine.computeLegLoad(legDay('2026-07-13T17:00:00Z'), T);
    assert.equal(a.score, 16.8);
    assert.equal(a.loadClass, 'heavy');
    assert.equal(a.hardLegSets, 13);
    const b = engine.computeLegLoad(legDay('2026-07-13T17:00:00Z', null, 'failure'), T);
    assert.equal(b.score, 23.5);
    assert.equal(b.loadClass, 'very_heavy');
  });

  test('drie sets kuiten of bovenlichaam is geen beensessie', () => {
    const w = workout('2026-07-13T17:00:00Z', [ex('calf', sets(3, 8)), ex('bench', sets(5, 9))]);
    const r = engine.computeLegLoad(w, T);
    assert.equal(r.score, 0.6);
    assert.equal(r.loadClass, 'light');
  });

  test('warming-ups tellen niet: settype warmup en sets zonder RPE bij goede dekking', () => {
    const w = workout('2026-07-13T17:00:00Z', [ex('squat', [
      ...sets(2, null, 'warmup'), ...sets(2, null), ...sets(4, 8),
    ])]);
    const r = engine.computeLegLoad(w, T);
    assert.equal(r.score, 6);
    assert.equal(r.countedSets, 4);
    assert.equal(r.lowRpeCoverage, false);
  });

  test('zonder RPE geldt RPE 8 en wordt lage dekking gemeld', () => {
    const r = engine.computeLegLoad(workout('2026-07-13T17:00:00Z', [ex('squat', sets(4, null))]), T);
    assert.equal(r.score, 6);
    assert.equal(r.lowRpeCoverage, true);
  });

  test('template nog niet gesynct: terugval op oefeningstitel, onbekende oefening telt niet', () => {
    assert.equal(engine.computeLegLoad(legDay('2026-07-13T17:00:00Z'), {}).score, 16.8);
    const w = workout('2026-07-13T17:00:00Z', [{ exercise_template_id: 'x', title: 'Bench Press (Barbell)', sets: sets(5, 9) }]);
    assert.equal(engine.computeLegLoad(w, {}).score, 0);
  });
});

describe('fietsplafond in uren — C5m', () => {
  // Maandag 13 juli 2026 19:00 Amsterdam = 17:00 UTC.
  const now = Date.parse('2026-07-14T08:00:00Z');
  const ceilings = (hevy, plan, extra = {}) => engine.cyclingCeilingsForPlan(plan, { hevyWorkouts: hevy, templatesById: T, nowMs: now, ...extra });

  test('zware avondsessie: 36 uur later nog Z2, 48 uur later Z3, 72 uur later vrij', () => {
    const plan = {
      '2026-07-15': [{ type: 'cycling', timeOfDay: '07:00' }],
      '2026-07-16': [{ type: 'cycling', timeOfDay: '07:00' }],
    };
    const c = ceilings([legDay('2026-07-13T17:00:00Z')], plan, { dates: ['2026-07-14', '2026-07-15', '2026-07-16'] });
    assert.equal(c['2026-07-15'].maxZone, 2, 'wo 07:00 is 36 uur na ma 19:00');
    assert.equal(c['2026-07-15'].loadClass, 'heavy');
    assert.equal(c['2026-07-15'].z3From, '2026-07-15T19:00');
    assert.equal(c['2026-07-16'].maxZone, 3, 'do 07:00 is 60 uur');
    assert.equal(c['2026-07-16'].freeFrom, '2026-07-16T19:00');
    const ev = engine.legLoadEvents({ hevyWorkouts: [legDay('2026-07-13T17:00:00Z')], templatesById: T, nowMs: now });
    assert.equal(engine.cyclingCeilingForDate('2026-07-16', ev, '19:00').maxZone, 5, '72 uur: vrij');
  });

  test('matige sessie: 24 uur Z2, tot 48 uur Z3', () => {
    const w = workout('2026-07-13T17:00:00Z', [ex('press', sets(4, 8)), ex('ext', sets(3, 8))]);
    const ev = engine.legLoadEvents({ hevyWorkouts: [w], templatesById: T, nowMs: now });
    assert.equal(ev[0].loadClass, 'moderate');
    assert.equal(engine.cyclingCeilingForDate('2026-07-14', ev, '18:00').maxZone, 2);
    assert.equal(engine.cyclingCeilingForDate('2026-07-14', ev, '20:00').maxZone, 3);
    assert.equal(engine.cyclingCeilingForDate('2026-07-15', ev, '20:00').maxZone, 5);
  });

  test('lichte sessie geeft geen plafond; rit binnen 6 uur vóór een beensessie Z2', () => {
    const light = workout('2026-07-13T17:00:00Z', [ex('calf', sets(3, 8))]);
    assert.equal(ceilings([light], {}, { dates: ['2026-07-14'] })['2026-07-14'].maxZone, 5);
    const ev = engine.legLoadEvents({ hevyWorkouts: [legDay('2026-07-13T17:00:00Z')], templatesById: T, nowMs: now });
    assert.equal(engine.cyclingCeilingForDate('2026-07-13', ev, '15:00').reason, 'legs_within_6h_before');
    assert.equal(engine.cyclingCeilingForDate('2026-07-13', ev, '07:00').maxZone, 5);
  });

  test('geplande sessie: geschat uit eigen historie per split, anders legs zwaar', () => {
    const hist = [
      legDay('2026-06-29T17:00:00Z', 7), legDay('2026-07-06T17:00:00Z', 7),
      workout('2026-07-08T17:00:00Z', [ex('bench', sets(5, 9))], { title: 'Push' }),
    ];
    const plan = { '2026-07-16': [{ type: 'strength', split: 'Legs', timeOfDay: '19:00' }] };
    const ev = engine.legLoadEvents({ weekPlan: plan, hevyWorkouts: hist, templatesById: T, nowMs: now });
    assert.equal(ev.length, 1);
    assert.equal(ev[0].source, 'plan_estimate');
    assert.equal(ev[0].loadClass, 'heavy');
    const none = engine.legLoadEvents({ weekPlan: plan, hevyWorkouts: [], templatesById: T, nowMs: now });
    assert.equal(none[0].source, 'plan_default');
    assert.equal(none[0].loadClass, 'heavy');
    const push = engine.legLoadEvents({ weekPlan: { '2026-07-16': [{ type: 'strength', split: 'Push' }] }, hevyWorkouts: [], templatesById: T, nowMs: now });
    assert.equal(push.length, 0);
  });

  test('uitgevoerde workout vervangt de geplande sessie op die datum; gemiste verleden sessie telt niet', () => {
    const light = workout('2026-07-13T17:00:00Z', [ex('calf', sets(3, 8))]);
    const plan = {
      '2026-07-13': [{ type: 'strength', split: 'Legs' }],
      '2026-07-12': [{ type: 'strength', split: 'Legs' }],
    };
    const ev = engine.legLoadEvents({ weekPlan: plan, hevyWorkouts: [light], templatesById: T, nowMs: now });
    assert.equal(ev.length, 0);
  });

  test('fiets en loop zijn nooit een krachtsessie', () => {
    const plan = { '2026-07-15': [{ type: 'cycling', title: 'Leg openers' }, { type: 'running', title: 'lower body' }] };
    assert.equal(engine.legLoadEvents({ weekPlan: plan, nowMs: now }).length, 0);
  });
});
