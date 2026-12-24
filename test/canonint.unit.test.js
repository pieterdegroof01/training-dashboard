'use strict';
// Domein INT van het regelregister (docs/canon/regels/INT.json): kracht naast
// duurtraining. Regels met engine_volgt worden getoetst op onderlinge samenhang
// en op de rekenvoorbeelden uit hun toelichting, tot KR2 en KR4 ze bouwen.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const CANON = require('../canonConstants.generated');
const engine = require('../engine');
const planner = require('../planner');
const { POPULATION_PRIORS } = require('../athleteParams');

const R = CANON.CANON_REGELS;
const par = (id, naam) => R[id].parameters[naam].waarde;

const loop = eimdFlag => ({ modality: 'running', isLegs: false, eimdFlag: !!eimdFlag });
const benen = { modality: 'strength', isLegs: true, eimdFlag: false };
const squat = (sets, rpe) => ({ exercises: [{ title: 'Squat (Barbell)', exercise_template_id: 'sq', sets: Array.from({ length: sets }, () => ({ type: 'normal', reps: 5, weight_kg: 100, rpe })) }] });
const templates = { sq: { title: 'Squat (Barbell)', primary: 'quadriceps', secondary: ['glutes'] } };
const score = (sets, rpe) => engine.computeLegLoad(squat(sets, rpe), templates).score;

test('geen enkele INT-regel is hard', () => {
  assert.ok(Object.entries(R).filter(([id]) => id.startsWith('INT-')).every(([, r]) => r.sterkte !== 'hard'));
});

test('INT-02: loopgewicht staat als prior en wordt op de band begrensd', () => {
  const [laag, hoog] = R['INT-02'].parameters.runInterferenceWeight.band;
  assert.equal(POPULATION_PRIORS.runInterferenceWeight, par('INT-02', 'runInterferenceWeight'));
  assert.equal(planner.modalityInterferenceWeight('cycling', {}), 1);
  assert.equal(planner.modalityInterferenceWeight('running', { runInterferenceWeight: 9 }), hoog);
  assert.equal(planner.modalityInterferenceWeight('running', {}), laag);
});

test('INT-03: lopen en benen, in beide volgordes, 6 uur ondergrens en 24 uur voorkeur', () => {
  const p = POPULATION_PRIORS;
  for (const [a, b] of [[loop(), benen], [benen, loop()]]) {
    assert.equal(planner.requiredSeparationHours(a, b, p).hours, par('INT-03', 'preferredHoursRunToLegs'));
  }
  assert.equal(planner.separationLevel(5.9, 24, p), 'conflict');
  assert.equal(planner.separationLevel(6, 24, p), 'suboptimaal');
  assert.equal(planner.separationLevel(24, 24, p), 'ok');
  assert.equal(planner.clampInterferenceParams({ ...p, minHoursRunToLegs: 1 }).minHoursRunToLegs, par('INT-03', 'minHoursRunToLegs'));
});

test('INT-04: rit binnen 6 uur voor de benen is hoogstens Z2, daarbuiten vrij', () => {
  const uur = 3600000;
  const event = { loadClass: 'heavy', startMs: 100 * uur };
  const grens = par('INT-04', 'legsPreSeparationHours');
  assert.equal(engine.cyclingCeilingFromEvent(event, (100 - grens + 0.5) * uur).maxZone, 2);
  assert.equal(engine.cyclingCeilingFromEvent(event, (100 - grens - 0.5) * uur).maxZone, 5);
});

test('INT-05: dezelfde dag vraagt dezelfde 6 uur als lopen en benen', () => {
  assert.equal(par('INT-05', 'sameDayMinHours'), par('INT-03', 'minHoursRunToLegs'));
  assert.equal(par('INT-05', 'sameDayMinHours'), par('INT-04', 'legsPreSeparationHours'));
});

test('INT-06: score per werkset volgt spiergewicht, oefening en RPE', () => {
  assert.equal(score(1, 8), par('INT-06', 'legExerciseFactor').A);
  for (const [rpe, f] of Object.entries(par('INT-06', 'legRpeFactor'))) {
    assert.ok(Math.abs(engine.legRpeFactor(Number(rpe)) - f) < 1e-9, `RPE ${rpe}`);
  }
  // Rekenvoorbeeld uit de toelichting: zes zware sets.
  assert.equal(score(6, 8), 9);
  assert.equal(score(6, 9), 10.8);
  assert.equal(engine.legLoadClass(9).key, 'moderate');
  assert.equal(engine.legLoadClass(10.8).key, 'heavy');
});

test('INT-07: klassen en uren van het fietsplafond komen uit het register', () => {
  const limits = par('INT-07', 'legLoadLimits');
  assert.deepEqual(engine.LEG_LOAD_CLASSES.map(c => c.key), ['light', 'moderate', 'heavy', 'very_heavy']);
  for (const c of engine.LEG_LOAD_CLASSES) {
    assert.deepEqual({ minScore: c.minScore, z2Hours: c.z2Hours, freeHours: c.freeHours }, limits[c.key]);
    assert.ok(c.freeHours >= c.z2Hours);
    assert.ok(c.label);
  }
});

test('INT-08: de lichtste beperking na benen is langer dan de ondergrens voor lopen', () => {
  assert.ok(par('INT-07', 'legLoadLimits').moderate.z2Hours >= par('INT-03', 'minHoursRunToLegs'));
  assert.equal(R['INT-08'].engine_volgt, 'KR2');
});

test('INT-09: 48 uur voor de lange sessie dekt de Z2-uren van elke klasse', () => {
  for (const c of Object.values(par('INT-07', 'legLoadLimits'))) assert.ok(par('INT-09', 'legsBeforeLongHours') >= c.z2Hours);
});

test('INT-10: afdalen of veel Z4 en Z5 geeft de vlag, en de vlag 48 uur', () => {
  const daling = m => [{ t: 0, alt: 1000 }, { t: 5, alt: 1000 - m }];
  const m = par('INT-10', 'eccentricDescentM');
  assert.equal(engine.computeEccentricLoad(daling(m), null).eccentricFlag, false);
  assert.equal(engine.computeEccentricLoad(daling(m + 1), null).eccentricFlag, true);
  const zones = hoog => ({ z1Min: 0, z2Min: 100 - hoog, z3Min: 0, z4Min: hoog, z5Min: 0 });
  const pct = par('INT-10', 'eccentricHighFraction') * 100;
  assert.equal(engine.computeEccentricLoad(null, zones(pct)).eccentricFlag, false);
  assert.equal(engine.computeEccentricLoad(null, zones(pct + 1)).eccentricFlag, true);
  assert.equal(planner.requiredSeparationHours(loop(true), benen, POPULATION_PRIORS).hours, par('INT-10', 'eimdRecoveryHours'));
});

test('INT-11: beensessies per fase zijn nooit meer dan de krachttrainingen van KRA-15', () => {
  const kracht = par('KRA-15', 'strengthSupportSessions');
  assert.ok(par('INT-11', 'legSessionsBuild') <= kracht.build);
  assert.ok(par('INT-11', 'legSessionsRace') <= kracht.peak);
});

test('INT-12: het maximum aan beensets blijft op RPE 8 onder de grens voor zwaar', () => {
  const s = score(par('INT-12', 'supportLegSetsMax'), CANON.STRENGTH_TARGET_RPE);
  assert.ok(s < par('INT-07', 'legLoadLimits').heavy.minScore, `score ${s}`);
});

test('INT-13: kracht wijkt bij een duurdoel tot de onderhoudsdosis, niet verder', () => {
  assert.equal(par('KRA-15', 'strengthSupportRange')[0], 1);
  assert.ok(R['INT-13'].atleetmelding.tekst);
});

test('INT-15: duur naast een krachtdoel blijft op behoud, met hoogstens één harde sessie', () => {
  assert.ok(par('INT-15', 'strengthGoalHardSessionsMax') < par('INT-15', 'strengthGoalEnduranceSessions'));
  assert.deepEqual(R['INT-15'].toepassing.doeltype, ['strength', 'hypertrophy']);
});
