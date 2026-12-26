'use strict';
// Domein KRA van het regelregister (docs/canon/regels/KRA.json). Regels met
// engine_volgt worden getoetst op samenhang en op de rekenvoorbeelden uit hun
// toelichting, tot CAN08a ze bouwt; de planner zelf staat in strengthweek.unit.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const CANON = require('../canonConstants.generated');
const engine = require('../engine');
const planner = require('../planner');

const R = CANON.CANON_REGELS;
const par = (id, naam) => R[id].parameters[naam].waarde;
const assen = require('../docs/canon/assen.json').assen;

const epley = (w, r) => w * (1 + r / 30);
const brzycki = (w, r) => w / (1.0278 - 0.0278 * r);
const factorA = CANON.LEG_EXERCISE_FACTOR.A;
const benen = split => split.filter(s => s === 'full' || s === 'lower').length;

test('geen enkele KRA-regel is hard', () => {
  assert.ok(Object.entries(R).filter(([id]) => id.startsWith('KRA-')).every(([, r]) => r.sterkte !== 'hard'));
});

test('KRA-01: Epley en Brzycki zijn gelijk bij 10 herhalingen en Brzycki ligt daarboven hoger', () => {
  const max = par('KRA-01', 'e1rmMaxReps');
  assert.ok(Math.abs(epley(100, max) - brzycki(100, max)) < 0.2);
  for (const r of [11, 12, 15, 20]) assert.ok(brzycki(100, r) > epley(100, r), `${r} herhalingen`);
});

test('KRA-02: verschil onder de meetruis telt als gelijk', () => {
  assert.equal(engine.e1rmChange(100, 104).withinNoise, true);
  assert.equal(engine.e1rmChange(100, 105).withinNoise, false);
  // 95 procent zekerheid over twee losse metingen: 1,96 maal wortel 2 maal de variatie.
  assert.ok(Math.abs(1.96 * Math.SQRT2 * par('KRA-02', 'e1rmNoiseFraction') - 0.12) < 0.005);
});

test('KRA-03: plateau over 3 maanden met dezelfde ruisgrens', () => {
  assert.equal(engine.STRENGTH_PLATEAU_REL, par('KRA-02', 'e1rmNoiseFraction'));
  const lift = eind => ({ liftTrends: [{ exercise: 'Squat', months: [
    { month: '2026-10', e1rm: 100 }, { month: '2026-11', e1rm: 101 }, { month: '2026-12', e1rm: eind }] }] });
  assert.equal(lift(100).liftTrends[0].months.length, par('KRA-03', 'strengthPlateauMonths'));
  assert.equal(engine.detectPlateau(lift(104), false, '2026-12-24').length, 1);
  assert.equal(engine.detectPlateau(lift(105), false, '2026-12-24').length, 0);
});

test('KRA-04: primair telt 1, secundair een half', () => {
  assert.equal(engine.PRIMARY_WEIGHT, par('KRA-04', 'primaryWeight'));
  assert.equal(engine.SECONDARY_WEIGHT, par('KRA-04', 'secondaryWeight'));
});

test('KRA-05, KRA-06, KRA-07, KRA-26: elk doel en niveau heeft precies één setdoel', () => {
  const regels = ['KRA-05', 'KRA-06', 'KRA-07', 'KRA-26'];
  const geldt = (id, d, n) => R[id].toepassing.doeltype.includes(d) && (R[id].toepassing.niveau || assen.niveau).includes(n);
  for (const d of assen.doeltype) for (const n of assen.niveau) assert.equal(regels.filter(id => geldt(id, d, n)).length, 1, `${d} ${n}`);
  const [steun, kracht, massa] = regels.map(id => par(id, 'muscleSetsWeek'));
  assert.ok(steun < kracht && kracht < massa);
  assert.equal(engine.MUSCLE_SETS_WEEK_TARGET, massa);
});

// Gemiddeld aantal directe sets per hoofdbeweging per week bij trainingen voor
// het hele lichaam: zonder de rompoefening, die in 30 minuten vervalt (KRA-24).
const setsPerWeek = (keer, min) => {
  const c = par('KRA-24', 'strengthSessionContent')[min];
  return keer * (c.exercises - (min > 30 ? 1 : 0)) * c.sets / 4;
};

test('KRA-26: het setdoel van een beginner past in 2 trainingen en groeit naar KRA-07', () => {
  const eerst = par('KRA-26', 'muscleSetsWeekNoviceFirst'), later = par('KRA-26', 'muscleSetsWeek');
  const keer = par('KRA-17', 'strengthGoalSessions');
  assert.ok(eerst < later && later < par('KRA-07', 'muscleSetsWeek'));
  assert.ok(setsPerWeek(keer.novice, 45) >= eerst);
  assert.ok(setsPerWeek(keer.novice, 60) >= later);
  assert.ok(setsPerWeek(3, 45) >= later);
  assert.ok(setsPerWeek(keer.intermediate, 60) >= par('KRA-07', 'muscleSetsWeek'));
  assert.ok(par('KRA-26', 'noviceGrowthWeek') > par('KRA-18', 'noviceStartWeeks') + par('KRA-18', 'noviceBuildWeeks'));
});

test('KRA-27: de ondergrens past in elke tijd bij het minimale aantal trainingen', () => {
  const grens = par('KRA-27', 'muscleSetsWeekFloor');
  for (const min of [30, 45, 60]) assert.ok(setsPerWeek(par('KRA-17', 'strengthGoalRange')[0], min) >= grens, `${min} minuten`);
  assert.equal(grens, par('KRA-26', 'muscleSetsWeekNoviceFirst'));
});

test('KRA-28: één training naast een duurdoel haalt de ondergrens, niet het setdoel van KRA-05', () => {
  const grens = par('KRA-28', 'muscleSetsWeekFloor');
  assert.ok(grens < par('KRA-05', 'muscleSetsWeek'));
  assert.deepEqual(R['KRA-28'].toepassing.doeltype, R['KRA-05'].toepassing.doeltype);
  for (const min of [30, 45, 60]) {
    assert.ok(setsPerWeek(1, min) >= grens && setsPerWeek(1, min) < par('KRA-05', 'muscleSetsWeek'), `${min} minuten`);
  }
});

test('KRA-08 en KRA-09: elk doel heeft precies één herhalingsbereik, kracht zwaarder dan massa', () => {
  for (const d of assen.doeltype) assert.equal(['KRA-08', 'KRA-09'].filter(id => R[id].toepassing.doeltype.includes(d)).length, 1, d);
  assert.ok(par('KRA-08', 'repRange')[1] <= par('KRA-09', 'repRange')[0]);
  assert.ok(par('KRA-08', 'repRange')[1] <= par('KRA-01', 'e1rmMaxReps'), 'hoofdsets tellen voor de e1RM');
  assert.ok(par('KRA-08', 'targetRpe') < 10 && par('KRA-09', 'targetRpe') < 10);
});

test('KRA-10: gewichtsstap en stilstand', () => {
  const stap = par('KRA-10', 'loadStepKg');
  assert.ok(stap.light < stap.heavy);
  assert.equal(par('KRA-10', 'repCeilingForLoadStep'), par('KRA-09', 'repRange')[1]);
  assert.equal(par('KRA-10', 'stallSessions'), 3);
});

test('KRA-11, KRA-12, KRA-17: elk niveau heeft een progressietempo en een frequentie', () => {
  const freq = par('KRA-17', 'strengthGoalSessions');
  const [min, max] = par('KRA-17', 'strengthGoalRange');
  let vorige = 0;
  for (const n of assen.niveau) {
    assert.ok(par('KRA-11', 'progressionConfirmSessions')[n] >= 1, n);
    assert.ok(freq[n] >= min && freq[n] <= max && freq[n] >= vorige, n);
    vorige = freq[n];
  }
  const grens = par('KRA-12', 'strengthLevelMonths');
  assert.ok(grens.intermediate < grens.advanced);
});

test('KRA-13 en KRA-14: elke indeling past bij de frequentie en raakt elke spiergroep', () => {
  const steun = par('KRA-13', 'strengthSplitPlan');
  const doel = par('KRA-14', 'strengthSplitPlan');
  const [sMin, sMax] = par('KRA-15', 'strengthSupportRange');
  const [dMin, dMax] = par('KRA-17', 'strengthGoalRange');
  for (let n = sMin; n <= sMax; n++) assert.equal(steun[n].length, n);
  for (let n = dMin; n <= dMax; n++) assert.equal(doel[n].length, n);
  for (const plan of [...Object.values(steun), ...Object.values(doel)]) {
    assert.ok(plan.includes('full') || (plan.includes('upper') && plan.includes('lower')));
  }
  // INT-11: naast een duurdoel nooit meer dan 2 beensessies.
  for (const plan of Object.values(steun)) assert.ok(benen(plan) <= par('INT-11', 'legSessionsBuild'));
});

test('KRA-15: aantallen per fase zijn die van de planner', () => {
  const regel = par('KRA-15', 'strengthSupportSessions');
  for (const sport of ['cycling', 'running']) {
    for (const fase of ['base', 'build', 'peak', 'taper', 'race_week']) assert.equal(planner.SESSION_TABLE[sport](fase).strength, regel[fase], `${sport} ${fase}`);
  }
});

test('KRA-16: vasthouden kost minder sets dan een lichtere week', () => {
  assert.ok(par('KRA-16', 'maintenanceSetFraction') < par('KRA-20', 'strengthDeloadSetFraction'));
  assert.ok(par('KRA-16', 'maintenanceMinSetsPerExercise') >= 1);
});

test('KRA-18: de beginnersstart geeft een lichte beenbelasting', () => {
  const sets = par('KRA-18', 'noviceStartLegExercises') * par('KRA-18', 'noviceStartSets');
  const score = sets * factorA * engine.legRpeFactor(par('KRA-18', 'noviceStartRpe'));
  assert.equal(score, 3);
  assert.equal(engine.legLoadClass(score).key, 'light');
  assert.ok(par('KRA-18', 'noviceStartRpe') < par('KRA-08', 'targetRpe'));
});

test('KRA-19: herstart sluit aan op de beginnersgrens en begint lichter na een langere pauze', () => {
  const kort = par('KRA-19', 'strengthRestartGapDays'), lang = par('KRA-19', 'strengthRestartLongGapDays');
  assert.ok(kort < lang && lang < par('KRA-12', 'strengthNoviceResetMonths') * 30);
  const h = par('KRA-19', 'strengthRestart');
  assert.ok(h.long.loadFraction < h.short.loadFraction && h.long.weeks > h.short.weeks);
});

test('KRA-20 en KRA-21: lichtere week is overal gelijk en houdt de training', () => {
  for (const naam of ['strengthDeloadSetFraction', 'strengthDeloadRpeDrop']) assert.equal(par('KRA-20', naam), par('KRA-21', naam));
  assert.ok(par('KRA-20', 'strengthDeloadSetFraction') > 0);
  assert.ok(par('KRA-21', 'strengthLoadWeeks') < par('KRA-21', 'noviceNoDeloadWeeks'));
});

test('KRA-22: zonder RPE geldt 8 voor de benen, met melding onder de helft', () => {
  const tpl = { sq: { title: 'Squat (Barbell)', primary: 'quadriceps', secondary: [] } };
  const w = rpes => ({ exercises: [{ title: 'Squat (Barbell)', exercise_template_id: 'sq', sets: rpes.map(rpe => ({ type: 'normal', reps: 5, weight_kg: 100, rpe })) }] });
  const zonder = engine.computeLegLoad(w([null, null, null]), tpl);
  assert.equal(zonder.lowRpeCoverage, true);
  const met = engine.computeLegLoad(w(Array(3).fill(par('KRA-22', 'legDefaultRpe'))), tpl);
  assert.equal(met.lowRpeCoverage, false);
  assert.equal(zonder.score, met.score);
  assert.equal(engine.computeLegLoad(w([8, null]), tpl).rpeCoverage, par('KRA-22', 'legRpeCoverageMin'));
  assert.equal(engine.computeLegLoad(w([8, null]), tpl).lowRpeCoverage, false);
  assert.ok(par('KRA-22', 'strengthDefaultRpe') < par('KRA-22', 'legDefaultRpe'));
});

test('KRA-23: zonder zware gewichten meer herhalingen en dichter bij falen', () => {
  assert.ok(par('KRA-23', 'lightLoadRepRange')[0] >= par('KRA-09', 'repRange')[1]);
  assert.ok(par('KRA-23', 'lightLoadRpe') > par('KRA-08', 'targetRpe'));
});

test('KRA-24: de inhoud past in de tijd en 60 minuten is de lengte van de planner', () => {
  assert.equal(planner.STRENGTH_SESSION_MIN, par('KRA-24', 'strengthSessionMin'));
  for (const [min, c] of Object.entries(par('KRA-24', 'strengthSessionContent'))) {
    assert.ok(c.exercises * c.sets * 3 <= Number(min), `${min} minuten`);
  }
});
