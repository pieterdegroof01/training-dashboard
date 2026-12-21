'use strict';
// Fueling rond sessies (F1): domein VOE van het regelregister
// (docs/canon/regels/VOE.json). engine.sessionFueling en engine.dayFueling
// rekenen met de registerwaarden; elke test noemt het regel-ID dat hij bewaakt.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const CANON = require('../canonConstants.generated');
const engine = require('../engine');

const R = CANON.CANON_REGELS;
const par = (id, naam) => R[id].parameters[naam].waarde;
const W = 75;
const MEALS = {
  weekday: { breakfast: '07:30', snack: '10:00', lunch: '12:30', dinner: '18:30', bedtime: '22:00' },
  weekend: { breakfast: '09:00', snack: '11:00', lunch: '13:00', dinner: '19:00', bedtime: '22:00' },
};
const DAY = '2026-12-22'; // dinsdag
const blok = (zone, extra = {}) => ({ type: 'work', zone, duration: 20, ...extra });
const ride = (o = {}) => ({ type: 'cycling', duration: 120, targetTSS: 100, timeOfDay: '18:00', blokken: [blok('Z3', { _tssZone: 'SS' })], ...o });
const run = (o = {}) => ({ type: 'running', duration: 60, targetTSS: 60, timeOfDay: '07:00', blokken: [blok('Z2')], ...o });
const gym = (o = {}) => ({ type: 'gym', split: 'Legs', duration: 60, timeOfDay: '19:00', ...o });
const ctx = (o = {}) => ({ weightKg: W, ftp: 280, thresholdPace: 270, mealTimings: MEALS, targetKcal: 2500, ...o });
const day = (sessions, o = {}, extraPlan = {}) => engine.dayFueling(DAY, { [DAY]: sessions, ...extraPlan }, ctx(o));

test('VOE-01: koolhydraatband per dagklasse uit het register', () => {
  const b = par('VOE-01', 'dayCarbGPerKg');
  assert.deepEqual(b.zwaar, [6, 10]);
  const f = day([ride()]);
  assert.equal(f.dagklasse, 'zwaar');
  assert.deepEqual(f.koolhydraatBand.gPerKg, b.zwaar);
  assert.deepEqual(f.koolhydraatBand.g, b.zwaar.map(v => v * W));
  assert.equal(engine.dayFueling(DAY, {}, ctx()).dagklasse, 'licht');
});

test('VOE-02: dagklasse op minuten fietsen en lopen, kracht telt als licht', () => {
  const mod = par('VOE-02', 'dayModerateMin'), heavy = par('VOE-02', 'dayHeavyMin');
  assert.equal(day([run({ duration: mod - 1 })]).dagklasse, 'licht');
  assert.equal(day([run({ duration: mod })]).dagklasse, 'matig');
  assert.equal(day([run({ duration: heavy - 30 }), ride({ duration: 30, targetTSS: 20 })]).dagklasse, 'zwaar');
  assert.equal(day([gym({ duration: 120 })]).dagklasse, 'licht');
});

test('VOE-03: verbruik fietsen uit kJ, lopen uit km, zonder anker geen schatting', () => {
  const e = engine.sessionEnergyKcal(ride(), { weightKg: W, ftp: 280 });
  const IF = Math.sqrt(100 / (2 * 100));
  assert.equal(e.method, 'kj');
  assert.equal(e.kcal, Math.round(IF * 280 * 7200 / 1000 * par('VOE-03', 'cyclingKcalPerKj')));
  const r = engine.sessionEnergyKcal(run(), { weightKg: W, thresholdPace: 270 });
  const km = Math.sqrt(0.6) * (1000 / 270) * 3600 / 1000;
  assert.equal(r.method, 'km');
  assert.equal(r.kcal, Math.round(km * W * par('VOE-03', 'runKcalPerKgKm')));
  assert.equal(engine.sessionEnergyKcal(ride(), { weightKg: W, ftp: null }), null);
  assert.equal(engine.sessionEnergyKcal(run(), { weightKg: W, thresholdPace: null }), null);
  assert.equal(engine.sessionEnergyKcal(gym(), { weightKg: W }), null);
  assert.equal(day([run()], { thresholdPace: null }).verbruikOnvolledig, true);
});

test('VOE-04: overbrugging = eigen kcal-doel plus fractie van het verbruik, extra naar koolhydraten', () => {
  const frac = par('VOE-04', 'trainingDayExtraKcalFraction');
  const f = day([ride()]);
  const base = engine.macroTargets(2500, W);
  const extra = Math.round(f.verbruikKcal * frac);
  assert.equal(f.dagdoel.methode, 'overbrugging');
  assert.equal(f.dagdoel.extraKcal, extra);
  assert.equal(f.dagdoel.kcal, base.kcal + extra);
  assert.equal(f.dagdoel.carbsG, base.carbsG + Math.round(extra / 4));
  assert.equal(f.dagdoel.proteinG, base.proteinG);
  assert.equal(f.dagdoel.fatG, base.fatG);
  // Rustdag: geen extra; zonder eigen doel geen dagdoel.
  assert.equal(engine.dayFueling(DAY, {}, ctx()).dagdoel.kcal, base.kcal);
  assert.equal(day([ride()], { targetKcal: null }).dagdoel, null);
});

test('VOE-05: fuelingklasse lang, kwaliteit, licht, matig', () => {
  assert.equal(engine.fuelClass(ride({ duration: par('VOE-05', 'longMinMin'), blokken: [blok('Z2')] })), 'lang');
  assert.equal(engine.fuelClass(ride()), 'kwaliteit');
  assert.equal(engine.fuelClass(ride({ duration: 60, blokken: [blok('Z2')] })), 'licht');
  assert.equal(engine.fuelClass(ride({ duration: par('VOE-05', 'lightMaxMin'), blokken: [blok('Z2')] })), 'matig');
  assert.equal(engine.fuelClass(ride({ duration: 60, blokken: [blok('Z3')] })), 'matig');
  assert.equal(engine.fuelClass(gym()), null);
});

test('VOE-06: voor op het laatste moment 1 tot 4 uur voor de start, anders een snack', () => {
  // 14:00: lunch 12:30 ligt 1,5 uur ervoor.
  const a = engine.sessionFueling(ride({ timeOfDay: '14:00', duration: 90 }), { weightKg: W, mealTimes: MEALS.weekday });
  assert.equal(a.voor.moment, 'lunch');
  assert.equal(a.voor.carbsGPerKg, 1.5 * par('VOE-06', 'preGPerKgPerH'));
  assert.equal(a.voor.carbsG, Math.round(W * 1.5));
  // 18:00: geen moment tussen 14:00 en 17:00, dus een snack om 17:00.
  const b = engine.sessionFueling(ride(), { weightKg: W, mealTimes: MEALS.weekday });
  assert.equal(b.voor.moment, null);
  assert.equal(b.voor.tijd, '17:00');
  assert.equal(b.voor.carbsG, Math.round(W * par('VOE-06', 'preSnackGPerKg')));
  // Licht of korter dan 60 minuten: geen voor-advies.
  assert.equal(engine.sessionFueling(run(), { weightKg: W, mealTimes: MEALS.weekday }).voor, null);
  assert.equal(engine.sessionFueling(ride({ duration: 45 }), { weightKg: W, mealTimes: MEALS.weekday }).voor, null);
});

test('VOE-07: glijdende schaal tijdens de sessie', () => {
  const t = s => engine.sessionFueling(s, { weightKg: W, mealTimes: MEALS.weekday }).tijdens;
  const start = par('VOE-07', 'duringStartMin');
  assert.equal(t(ride({ duration: 40 })).totalG, 0);
  assert.equal(t(ride({ duration: 60 })).advies, 'mondspoelen');
  assert.equal(t(ride({ duration: 60, blokken: [blok('Z2')] })).advies, 'water');
  const q = t(ride());                       // 120 min kwaliteit: bovenkant 60 g/u
  assert.equal(q.gPerH, 60);
  assert.equal(q.totalG, Math.round(60 * (120 - start) / 60));
  assert.equal(t(ride({ duration: 120, blokken: [blok('Z2')] })).gPerH, 45);
  const lang = t(ride({ duration: 180, blokken: [blok('Z2')] }));
  assert.equal(lang.advies, 'glucose_fructose');
  assert.equal(lang.gPerH, 75);
  assert.equal(t(ride({ duration: 180, sessionType: 'race_sim' })).gPerH, 90);
  assert.ok(par('VOE-07', 'duringBands').every(b => b.gPerH[1] <= 90));
});

test('VOE-08: vocht vanaf 45 minuten', () => {
  const t = s => engine.sessionFueling(s, { mealTimes: MEALS.weekday }).tijdens;
  assert.equal(t(ride({ duration: 40 })).vocht, null);
  assert.deepEqual(t(ride({ duration: 45 })).vocht.mlPerH, par('VOE-08', 'fluidMlPerH'));
});

test('VOE-09: eiwit na op het eerste moment binnen 2 uur, kracht meer', () => {
  const a = engine.sessionFueling(ride({ timeOfDay: '16:00', duration: 90 }), { weightKg: W, mealTimes: MEALS.weekday });
  assert.equal(a.na.moment, 'dinner');
  assert.equal(a.na.proteinG, Math.round(W * par('VOE-09', 'postProteinGPerKg')));
  const k = engine.sessionFueling(gym(), { weightKg: W, mealTimes: MEALS.weekday });
  assert.equal(k.na.moment, 'bedtime');
  assert.equal(k.na.proteinG, Math.round(W * par('VOE-09', 'postProteinStrengthGPerKg')));
  // 13:00 tot 14:00: diner 18:30 is meer dan 2 uur later, dus direct een snack.
  const r = engine.sessionFueling(run({ timeOfDay: '13:00' }), { weightKg: W, mealTimes: MEALS.weekday });
  assert.equal(r.na.moment, null);
  assert.equal(r.na.tijd, '14:00');
});

test('VOE-10: snel bijvullen alleen als een kwaliteitssessie binnen 8 uur volgt', () => {
  const ochtend = ride({ timeOfDay: '07:00', duration: 90 });
  const f = day([ochtend, ride({ timeOfDay: '16:00', duration: 90 })]);
  assert.equal(f.sessies[0].na.herstel.carbsG, Math.round(W * par('VOE-10', 'refuelGPerKgPerH') * par('VOE-10', 'refuelHours')));
  assert.equal(day([ochtend, ride({ timeOfDay: '17:00', duration: 90 })]).sessies[0].na.herstel, null);
  assert.equal(day([ochtend, ride({ timeOfDay: '16:00', duration: 60, blokken: [blok('Z2')] })]).sessies[0].na.herstel, null);
  // Ook over middernacht: avondrit en een kwaliteitsrit de volgende ochtend binnen 8 uur.
  const avond = ride({ timeOfDay: '21:00', duration: 90 });
  const g = day([avond], {}, { '2026-12-23': [ride({ timeOfDay: '06:00', duration: 90 })] });
  assert.ok(g.sessies[0].na.herstel);
});

test('VOE-11: caseine voor het slapen op kracht- en kwaliteitsdagen', () => {
  const slapen = f => (f.momenten.bedtime || []).find(m => m.rol === 'slapen');
  assert.equal(slapen(day([ride()])).proteinG, par('VOE-11', 'bedtimeCaseinG'));
  assert.ok(slapen(day([gym()])));
  assert.equal(slapen(day([run()])), undefined);
});

test('VOE-12: moment tijdens training open vanaf 75 minuten duur', () => {
  const min = par('VOE-12', 'duringMomentMinMin');
  assert.equal(day([ride({ duration: min - 1 })]).tijdensMoment.open, false);
  const f = day([ride({ duration: min })]);
  assert.equal(f.tijdensMoment.open, true);
  assert.equal(f.tijdensMoment.tijd, '18:00');
  assert.equal(day([gym({ duration: 120 })]).tijdensMoment.open, false);
});

test('dayFueling: gemiste, ongeplande en rustsessies tellen niet; zonder weging geen grammen', () => {
  const f = day([ride({ missed: true }), ride({ unplanned: true }), { type: 'rest' }]);
  assert.equal(f.sessies.length, 0);
  assert.equal(f.verbruikKcal, 0);
  const g = day([ride()], { weightKg: null });
  assert.equal(g.koolhydraatBand.g, null);
  assert.equal(g.sessies[0].voor.carbsG, null);
  assert.equal(g.dagdoel.carbsG, null);
  // Diner 18:30 valt in een rit van 18:00 tot 20:00: dat wordt gemarkeerd.
  assert.deepEqual(day([ride()]).momenten.dinner, [{ rol: 'valt_in_sessie', sessie: 0 }]);
  // Zonder tijd valt de start op 18:00 en dat staat erbij.
  assert.equal(day([ride({ timeOfDay: undefined })]).sessies[0].startAssumed, true);
});
