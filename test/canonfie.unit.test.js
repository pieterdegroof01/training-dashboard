'use strict';
// Domein FIE van het regelregister (docs/canon/regels/FIE.json): eerst de
// onderlinge samenhang en de rekenvoorbeelden uit de toelichtingen, onderaan de
// hele fietsweek uit ridePlan.js, planner.solveWeek en planWeek (CAN13a).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const CANON = require('../canonConstants.generated');
const engine = require('../engine');
const planner = require('../planner');
const { rideQualityReady } = require('../ridePlan');
const { planWeek, forecastWeeks } = require('../planWeek');
const { mainEnduranceSport } = require('../athleteProfile');
const { slot, mesoRow, planParams, makeRide, makeRun, rideHistory, rideProfile } = require('./helpers');

const R = CANON.CANON_REGELS;
const par = (id, naam) => R[id].parameters[naam].waarde;
const som = a => a.reduce((x, y) => x + y, 0);

// FIE-06: de langste rit na één stap.
const volgendeRit = min => Math.min(min + par('FIE-06', 'rideLongMaxStepMinutes'), min * (1 + par('FIE-06', 'rideLongMaxStepFraction')));

test('FIE-01 en FIE-11: beginner en herstarter sluiten op elkaar aan', () => {
  assert.ok(par('FIE-11', 'rideRestartGapDays') < par('FIE-01', 'rideNoviceWindowDays'));
  assert.ok(par('FIE-11', 'rideRestartGapDays') < par('FIE-11', 'rideRestartLongGapDays'));
  assert.ok(par('FIE-11', 'rideRestartLongFraction') < par('FIE-11', 'rideRestartFraction'));
});

test('FIE-02: het beginschema groeit geleidelijk van 90 naar 180 minuten', () => {
  const p = par('FIE-02', 'rideNoviceProgram');
  assert.equal(p.length, 8);
  assert.equal(som(p[0]), 90);
  assert.equal(som(p.at(-1)), 180);
  p.forEach((week, i) => {
    assert.equal(week.length, par('FIE-09', 'rideDaysAdvised'));
    assert.equal(Math.max(...week), week.at(-1), `week ${i + 1}: lange rit als laatste`);
    assert.ok(week.at(-1) <= som(week) * par('FIE-09', 'rideFewDaysLongShare'), `week ${i + 1}: lange rit hoogstens de helft`);
    if (!i) return;
    assert.ok(som(week) > som(p[i - 1]), `week ${i + 1}: groeit`);
    assert.ok(som(week) - som(p[i - 1]) <= par('FIE-05', 'rideWeekGrowthMinMinutes'), `week ${i + 1}: weekstap`);
    assert.ok(week.at(-1) <= volgendeRit(p[i - 1].at(-1)), `week ${i + 1}: stap van de lange rit`);
  });
  assert.ok(par('FIE-02', 'rideNoviceFitStartWeek') <= p.length);
});

test('FIE-03: rustig op gevoel past bij de verwachte RPE van een duurrit (PER-28)', () => {
  assert.ok(par('FIE-03', 'rideEasyRpeMax') >= CANON.EXPECTED_RPE.duur);
  assert.ok(par('FIE-03', 'rideEasyRpeMax') < par('FIE-07', 'rideFirstIntervalRpe'));
});

test('FIE-04: 20-minutenfactor en venster zijn die van de engine', () => {
  const rit = dagen => ({
    id: 1, name: 'test', type: 'Ride', powerSource: 'measured', average_watts: 200, moving_time: 3600,
    start_date: new Date(Date.UTC(2026, 0, 31) - dagen * 86400000).toISOString(),
    mmp: { powerSource: 'measured', mmpArray: Array(1200).fill(200) },
  });
  const ftp = dagen => engine.rollingFtp([rit(dagen)], {}, '2026-01-31')?.ftp ?? null;
  assert.equal(ftp(par('FIE-04', 'rideFtpWindowDays') - 1), Math.round(200 * par('FIE-04', 'rideFtp20minFactor')));
  assert.equal(ftp(par('FIE-04', 'rideFtpWindowDays') + 2), null);
  assert.ok(par('FIE-04', 'rideFtpMaxAgeDays') >= par('FIE-04', 'rideFtpWindowDays'));
});

test('FIE-05: 60 minuten wordt 90, en het venster is een blok van belasting en herstel', () => {
  const plafond = ref => Math.max(ref * par('FIE-05', 'rideWeekGrowth'), ref + par('FIE-05', 'rideWeekGrowthMinMinutes'));
  assert.equal(plafond(60), 90);
  assert.equal(Math.round(plafond(300)), 345);
  assert.equal(par('FIE-05', 'rideGrowthReferenceWeeks'), par('PER-02', 'loadWeeksBeforeRecovery') + 1);
});

test('FIE-06: van 60 minuten naar 90, 120 en 150', () => {
  assert.deepEqual([60, 90, 120].map(volgendeRit), [90, 120, 150]);
  assert.equal(volgendeRit(30), 45);
});

test('FIE-07: het eerste blok past in een korte rit van de week waarin het mag', () => {
  const f = par('FIE-07', 'rideFirstInterval');
  const duur = n => f.warmupMin + n * f.werkMin + (n - 1) * f.herstelMin + f.cooldownMin;
  assert.equal(duur(f.herhalingen), 40);
  const week = par('FIE-02', 'rideNoviceProgram')[par('FIE-07', 'rideFirstIntervalAfterWeeks')];
  assert.ok(Math.min(...week) >= duur(f.herhalingen));
  assert.equal(duur(f.maxHerhalingen), 60);
});

test('FIE-08: wie het beginschema afmaakt haalt de drempel voor wattsessies', () => {
  const laatste = par('FIE-02', 'rideNoviceProgram').slice(-par('FIE-08', 'rideQualityWindowWeeks'));
  assert.ok(som(laatste.map(som)) / laatste.length >= par('FIE-08', 'rideQualityMinWeekMinutes'));
  assert.ok(par('FIE-09', 'rideDaysAdvised') >= par('FIE-08', 'rideQualityMinRides'));
});

test('FIE-09, FIE-13 en FIE-14: adviezen hebben een melding en blokkeren niets', () => {
  for (const id of ['FIE-09', 'FIE-13', 'FIE-14']) {
    assert.equal(R[id].sterkte, 'advies');
    assert.ok(R[id].atleetmelding.tekst);
  }
});

test('FIE-10: 1 keer 60 minuten met drie ritdagen wordt 60 + 30 + 30', () => {
  const extra = Math.max(par('FIE-10', 'rideExtraDayMinMinutes'), 60 * par('FIE-10', 'rideExtraDayFraction'));
  assert.equal(60 + par('FIE-10', 'rideExtraDaysLowVolume') * extra, 120);
  assert.ok(120 <= par('FIE-10', 'rideLowVolumeMinutes'));
});

test('FIE-12: weken tot het doel volgen uit de stap per rit, blokweek en minimum', () => {
  const blok = par('PER-02', 'loadWeeksBeforeRecovery');
  const weken = (km, langste) => {
    const doel = km / par('FIE-12', 'rideDefaultSpeedKmh') * 60 * par('FIE-12', 'rideGoalLongFraction');
    let n = 0;
    for (let m = langste; m < doel; m = volgendeRit(m)) n++;
    return n + Math.max(0, Math.floor((n - 1) / blok)) + 2;
  };
  const min = par('FIE-12', 'rideGoalMinWeeks'), schema = par('FIE-02', 'rideNoviceProgram');
  const eind = schema.at(-1).at(-1);
  const plan = km => Math.max(min[`gran_fondo_${km}`], weken(km, 60));
  const beginner = km => Math.max(min[`gran_fondo_${km}`], schema.length + weken(km, eind));
  assert.deepEqual([75, 100, 150].map(plan), [8, 10, 13]);
  assert.deepEqual([75, 100, 150].map(beginner), [13, 15, 20]);
});

test('FIE: de code volgt elke regel', () => {
  const ids = Object.keys(R).filter(id => id.startsWith('FIE-'));
  assert.equal(ids.length, 14);
  for (const id of ids) assert.equal(R[id].engine_volgt, undefined, id);
});

// ── De fietsweek die de planner maakt (CAN13a) ───────────────────────────────
const MA = '2026-07-13';
const dag = n => new Date(Date.parse(MA + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const NOW = Date.parse(MA + 'T00:00:00Z');
const DRIE = [[1, 90], [3, 90], [5, 180]];
const VERS = { ftp: 220, fresh: true, date: dag(-10) };
const GEEN = { ftp: null, fresh: false, date: null };
const leeg = settings => engine.computeRideProfile([], {}, settings || {}, MA, MA);
const profiel = (minuten, o) => rideProfile(MA, minuten, o);
// dagen: [[offset, minuten]]
const week = (rideProfiel, dagen = DRIE, { meso = {}, state = {}, bestaand = {}, ftp = GEEN } = {}) => {
  const r = planner.solveWeek(
    mesoRow({ strength_sessions: 0, dominant_type: 'base', cycling_level: 'novice', endurance_tss_target: 400, ...meso }),
    dagen.map(([d, minutes]) => slot({ date: dag(d), minutes })),
    { ftpStatus: ftp, rideProfile: rideProfiel, ...state }, bestaand, planParams(), NOW);
  const ritten = r.prescriptions.filter(p => p.modality === 'cycling').sort((a, b) => a.prescribed_date.localeCompare(b.prescribed_date));
  return { r, ritten, sessies: Object.values(r.sessions).flat(), min: ritten.map(p => p.target_duration_min),
           types: ritten.map(p => p.session_type), kinds: r.diagnostics.constraints.map(c => c.kind) };
};
const RUSTIG = ['endurance', 'recovery', 'first_interval'];

test('FIE-01: minder dan 12 ritten van 20 minuten in een jaar is een beginner, ook met eigen opgave', () => {
  const ritten = (n, min = 20) => Array.from({ length: n }, (_, i) => ({ ...makeRide({ date: dag(-3 * i - 1), durationSec: min * 60, watts: 100 }), id: i }));
  const mode = acts => engine.computeRideProfile(acts, {}, {}, MA, MA).mode;
  assert.equal(mode([]), 'beginner');
  assert.equal(mode(ritten(11)), 'beginner');
  assert.equal(mode(ritten(12)), 'rijder');
  assert.equal(mode(ritten(30, 19)), 'beginner', 'korte ritjes tellen niet');
  const zelf = v => leeg({ rideStart: { date: MA, ...v } });
  assert.equal(zelf({ ridesPerWeek: 0 }).mode, 'beginner');
  assert.equal(zelf({ ridesPerWeek: 0, rodeLastYear: true, weeksOff: 8, minutesPerRide: 60 }).mode, 'herstart');
  const rijder = zelf({ ridesPerWeek: 2, minutesPerRide: 60, longestRide: 90 });
  assert.deepEqual([rijder.mode, rijder.referenceMinutes, rijder.referenceDays], ['rijder', 150, 2]);
  assert.equal(engine.parseRideStart({ date: MA, ridesPerWeek: 2 }), null, 'keer per week zonder minuten');
});

test('FIE-02: een nieuwe fietser rijdt in week 1 drie keer 30 minuten, wat het weekdoel ook is', () => {
  for (const tss of [100, 180, 400]) {
    const w = week(leeg(), DRIE, { meso: { endurance_tss_target: tss } });
    assert.deepEqual(w.min, [30, 30, 30], String(tss));
    assert.ok(w.types.every(t => t === 'endurance'));
  }
  assert.deepEqual(week(leeg(), DRIE, { meso: { is_deload: true } }).min, [30, 30, 30], 'geen herstelweek in het schema');
  assert.deepEqual(week(leeg(), [[2, 60]]).min, [30], 'een rit per week mag');
});

test('FIE-02: pas een week verder als de lange rit en hoogstens een andere rit telt', () => {
  const na = klaar => {
    const plan = {}, acts = [];
    [[1, 35], [3, 35], [5, 45]].forEach(([d, min], i) => {
      const s = planner.buildSession(dag(d), 'endurance', 30, min, null);
      s.rideNovice = { week: 3, min, lang: i === 2 };
      if (klaar[i]) { s.matchedActivityId = i + 1; acts.push({ ...makeRide({ date: dag(d), durationSec: min * 60, watts: 100 }), id: i + 1 }); } else s.missed = true;
      plan[dag(d)] = [s];
    });
    return engine.computeRideProfile(acts, plan, {}, dag(7), dag(7)).week;
  };
  assert.equal(na([1, 1, 1]), 4);
  assert.equal(na([0, 1, 1]), 4);
  assert.equal(na([1, 1, 0]), 3, 'zonder lange rit herhalen');
  assert.equal(na([0, 0, 1]), 3);
});

test('FIE-02: wie al twee uur per week loopt begint in week 5', () => {
  const lopen = min => [1, 2, 3, 4].flatMap(w => [1, 3].map(d => makeRun({ date: dag(d - 7 * w), durationSec: min * 60 })));
  const p = min => engine.computeRideProfile(lopen(min), {}, {}, MA, MA).week;
  assert.equal(p(60), 5);
  assert.equal(p(50), 1);
  assert.deepEqual(week(engine.computeRideProfile(lopen(60), {}, {}, MA, MA)).min, [40, 40, 60]);
});

test('FIE-02: de prognose loopt het schema week voor week door', () => {
  const meso = [0, 1, 2, 3, 4, 5, 6, 7].map(w => mesoRow({ week_start: dag(7 * w), strength_sessions: 0, cycling_level: 'novice', endurance_tss_target: 180 }));
  const rijen = forecastWeeks({ rows: meso, from: dag(-7), weekPlan: {}, fixedSessions: [], derivedRoles: {},
    slotsFor: m => [1, 3, 5].map(d => ({ slot_date: new Date(Date.parse(m) + d * 864e5).toISOString().slice(0, 10), minutes: 120, modalities: ['cycling'], time_of_day: '18:00' })),
    state: { settings: {}, activities: [], runningDailyETL: {}, historyStartISO: null, hevyWorkouts: [], templatesById: {} }, params: planParams(), nowMs: NOW });
  assert.deepEqual(rijen.map(r => r.minutes.cycling), par('FIE-02', 'rideNoviceProgram').map(som));
});

test('FIE-03: zonder FTP geen watts, wel een omschrijving, en geen belasting uit een aangenomen FTP', () => {
  const w = week(profiel([60, 60, 90]));
  assert.ok(w.ritten.length === 3 && w.types.every(t => RUSTIG.includes(t)), String(w.types));
  for (const s of w.sessies) for (const b of s.blokken) {
    assert.ok(!(b.wattMin > 0) && !(b.wattMax > 0), JSON.stringify(b));
    assert.ok(b.opGevoel && b.structuur);
  }
  assert.ok(w.kinds.includes('ride_no_ftp'));
  assert.equal(engine.DEFAULT_FTP, undefined);
  assert.equal(engine.ftpForDate([], {}, MA), null);
  const rit = { ...makeRide({ date: MA, durationSec: 3600, watts: 120 }), suffer_score: 40 };
  assert.deepEqual(engine.computeETLForActivity(rit, {}), engine.computeETLForActivity({ ...rit, powerSource: 'estimated', average_watts: null, weighted_average_watts: null }, {}));
});

test('FIE-04: alleen de beste 20 minuten uit gemeten vermogen of een test telt', () => {
  const st = (acts, settings = {}, o) => engine.ftpStatus(acts, settings, MA, o);
  const rit = (dagen, best20, extra = {}) => ({ ...makeRide({ date: dag(-dagen), durationSec: 3600, watts: 300, best20 }), id: dagen, ...extra });
  assert.equal(st([rit(10, 200)]).ftp, 190);
  assert.equal(st([rit(10, null)]).ftp, null, 'ritvermogen zonder secondedata');
  assert.equal(st([rit(10, 200, { powerSource: 'estimated' })]).ftp, null);
  assert.equal(st([rit(10, 200, { powerSource: 'unknown' })]).ftp, null);
  const zelf = (dagen, ftp = 250) => ({ ftp, ftpDate: dag(-dagen) });
  assert.deepEqual([st([], zelf(84)).fresh, st([], zelf(85)).fresh, st([], { ftp: 250 }).fresh], [true, false, false]);
  assert.equal(st([rit(10, 200)], zelf(20)).ftp, 250, 'een rustige rit verlaagt een geldige test niet');
  assert.equal(st([rit(10, 200)], zelf(100)).ftp, 190, 'een gemeten rit gaat voor een verouderde waarde');
  assert.equal(st([rit(10, 200)], zelf(20), { beginner: true }).ftp, null);
  assert.equal(engine.parseFtpTest({ date: MA, kind: '20min', watts: 240 }).ftp, 228);
  assert.equal(engine.parseFtpTest({ date: MA, kind: 'ramp', watts: 320 }).ftp, 240);
  assert.equal(engine.parseFtpTest({ date: MA, kind: 'ramp', watts: 9000 }), null);
});

test('FIE-04: de server bepaalt de testdatum, en een ramptest wijkt voor een geldige 20-minutentest', () => {
  const zet = (voor, patch, o) => engine.resolveFtpSettings(voor, patch, MA, o);
  assert.deepEqual(zet({}, { ftp: 250, ftpDate: '2030-01-01' }).patch, { ftp: 250, ftpDate: MA, ftpTest: null });
  assert.deepEqual(zet({ ftp: 250, ftpDate: dag(-90) }, { ftp: 250, naam: 'x' }).patch, { naam: 'x' }, 'een formulier dat de FTP alleen meestuurt ververst niets');
  const oud = { ftp: 250, ftpDate: dag(-90) }, ja = { confirmed: true };
  const na = { ...oud, ...zet(oud, { ftp: 250, naam: 'x' }, ja).patch };
  assert.deepEqual(na, { ftp: 250, ftpDate: MA, naam: 'x' }, 'dezelfde FTP bevestigd');
  assert.deepEqual([engine.ftpStatus([], oud, MA).fresh, engine.ftpStatus([], na, MA).fresh], [false, true]);
  assert.deepEqual(zet(oud, { naam: 'x' }, ja).patch, { naam: 'x' }, 'zonder FTP valt er niets te bevestigen');
  assert.deepEqual(zet({}, { ftp: null }, ja).patch, {}, 'een lege FTP krijgt geen datum');
  const twintig = { date: dag(-20), kind: '20min', watts: 260 };
  assert.deepEqual(zet({}, { ftpTest: twintig }).patch, { ftp: 247, ftpDate: dag(-20), ftpTest: twintig });
  assert.deepEqual(zet({ ftp: 247, ftpTest: twintig }, { ftpTest: { date: dag(-2), kind: 'ramp', watts: 380 } }).patch, {});
  assert.ok(zet({}, { ftpTest: { date: dag(1), kind: 'ramp', watts: 300 } }).error);
  assert.equal(zet({ ftp: 250 }, { ftp: null }).patch.ftpDate, null);
});

test('FIE-04: op een verouderde FTP geen hard werk, op een verse wel', () => {
  const p = profiel([90, 60, 60]);
  const oud = week(p, DRIE, { ftp: { ...VERS, fresh: false } });
  assert.ok(oud.types.every(t => RUSTIG.includes(t)), String(oud.types));
  assert.ok(oud.kinds.includes('ride_ftp_stale'));
  const vers = week(p, DRIE, { ftp: VERS, meso: { dominant_type: 'ftp' } });
  assert.ok(vers.types.some(t => !RUSTIG.includes(t)), String(vers.types));
});

test('FIE-05 en FIE-06: weekminuten en langste rit van een novice', () => {
  for (const hist of [[60, 60], [60, 60, 90], [120, 90, 90]]) {
    const ref = som(hist), w = week(profiel(hist), DRIE.slice(0, hist.length), { meso: { endurance_tss_target: 900 } });
    assert.ok(som(w.min) <= Math.max(ref * 1.15, ref + 30), `${hist}: ${w.min}`);
    assert.ok(som(w.min) > ref, `${hist}: ${w.min}`);
    assert.ok(Math.max(...w.min) <= volgendeRit(Math.max(...hist)), `${hist}: ${w.min}`);
  }
  // Het laagste plafond wint: een klein weekdoel blijft klein.
  assert.ok(som(week(profiel([60, 60, 90]), DRIE, { meso: { endurance_tss_target: 80 } }).min) < 150);
  // Boven novice geldt het plafond in minuten niet.
  assert.ok(som(week(profiel([60, 60, 90]), DRIE, { meso: { endurance_tss_target: 900, cycling_level: 'trained' } }).min) > 241);
});

test('FIE-07: na vier weken een blok van 3 x 5 minuten, met dezelfde ritduur', () => {
  const heeft = (weken, o) => week(profiel([60, 60, 60], { weeks: weken }), DRIE, o);
  const vier = heeft(4);
  assert.equal(vier.types.filter(t => t === 'first_interval').length, 1);
  assert.ok(vier.kinds.includes('ride_first_interval'));
  const s = vier.sessies.find(x => x.sessionType === 'first_interval'), b = s.blokken.find(x => x.herhalingen);
  assert.deepEqual([b.herhalingen, b.duration, b.herstelBlok.duration, b.opGevoel], [3, 5, 5, true]);
  assert.equal(som(s.blokken.map(x => x.herhalingen ? x.herhalingen * (x.duration + x.herstelBlok.duration) : x.duration)), s.duration);
  assert.ok(!heeft(3).types.includes('first_interval'));
  assert.ok(!heeft(4, { meso: { is_deload: true } }).types.includes('first_interval'));
  // Zonder FTP elke twee weken een herhaling erbij, tot vijf.
  const reps = (blockWeeks, ftp = false) => engine.firstIntervalReps({ ...profiel([60]), blockWeeks }, ftp);
  assert.deepEqual([0, 1, 2, 4, 9].map(n => reps(n)), [3, 3, 4, 5, 5]);
  assert.equal(reps(9, true), 3);
});

test('FIE-08: wattsessies pas bij twee ritten en 120 minuten per week, dan ook meteen', () => {
  const hard = (hist, o) => week({ ...profiel(hist, { weeks: 12 }), ...o }, DRIE, { ftp: VERS, meso: { dominant_type: 'ftp' } }).types.some(t => !RUSTIG.includes(t));
  assert.equal(hard([60, 60]), true);
  assert.equal(hard([120]), false, 'een rit');
  assert.equal(hard([50, 50]), false, '100 minuten');
  assert.ok(week(profiel([50, 50]), DRIE.slice(0, 2), { ftp: VERS }).kinds.includes('ride_quality_not_ready'));
  // Wie al op watts trainde, houdt het bij 90 minuten in de 2 zwaarste weken.
  assert.equal(hard([50, 50], { recentHard: true }), true);
  assert.equal(hard([40, 40], { recentHard: true }), false);
  const naHerstel = profiel([60, 60], { weeks: 12 });
  naHerstel.weeks[0] = { ...naHerstel.weeks[0], durations: [30, 30] };
  assert.equal(rideQualityReady(naHerstel), false);
  assert.equal(rideQualityReady({ ...naHerstel, recentHard: true }), true, 'na de eigen herstelweek');
});

test('FIE-09: bij drie ritten wordt het weekdoel verdeeld en is de lange rit hoogstens de helft', () => {
  const w = week(profiel([120, 90, 90]), [[1, 120], [3, 120], [5, 240]], { meso: { endurance_tss_target: 250, cycling_level: 'trained' }, ftp: VERS });
  const tss = w.ritten.map(p => p.target_tss);
  assert.ok(som(tss) >= 0.95 * 250, `${tss}`);
  assert.ok(Math.max(...tss) <= 0.5 * 250 + 3, `${tss}`);
  const een = week(profiel([90], { weeks: 12 }), [[5, 180]]);
  assert.equal(een.ritten.length, 1);
  assert.ok(een.kinds.includes('ride_days_advice'));
  assert.ok(!w.kinds.includes('ride_days_advice'));
});

test('FIE-10: van 1 naar 3 ritdagen is 60 + 30 + 30, daarna een week gelijk', () => {
  const w = week(profiel([60], { weeks: 12 }), DRIE);
  // Het plan rekent in hele TSS; dat scheelt hoogstens twee minuten.
  const [gewoon, ...extra] = [...w.min].sort((a, b) => b - a);
  assert.ok(gewoon <= 60 && gewoon >= 58, String(w.min));
  assert.deepEqual(extra, [30, 30]);
  assert.ok(w.kinds.includes('ride_extra_day'));
  const vier = [[0, 90], [1, 90], [3, 90], [5, 180], [6, 90]];
  assert.equal(week(profiel([90, 60, 60]), vier).ritten.length, 4, 'boven 150 minuten een dag tegelijk');
  const acts = [...rideHistory(MA, [90, 60, 60]), makeRide({ date: dag(-7), durationSec: 1800, watts: 100 })];
  const na = week(engine.computeRideProfile(acts, {}, {}, MA, MA), vier, { meso: { endurance_tss_target: 900 } });
  assert.equal(na.ritten.length, 4);
  assert.ok(som(na.min) <= 240 && som(na.min) >= 225, String(na.min));
});

test('FIE-11: herstart op 70 of 50 procent, een gelijke week, twee rustige weken en 90 procent FTP', () => {
  const tot = (min, dagen) => rideHistory(dag(-dagen), min, 6);
  const p = (min, dagen) => engine.computeRideProfile(tot(min, dagen), {}, {}, MA, MA);
  assert.equal(p([80, 80], 28).mode, 'herstart');
  assert.deepEqual(week(p([80, 80], 28)).min, [56, 56]);
  assert.deepEqual(week(p([80, 80], 98)).min, [40, 40]);
  assert.ok(week(p([180, 180], 28)).min.every(m => m === 90));
  assert.ok(week(p([80, 80], 28), DRIE, { ftp: VERS }).types.every(t => t === 'endurance'));
  assert.equal(p([80, 80], 14).mode, 'rijder');
  const terug = n => {
    const nieuw = Array.from({ length: n }, (_, w) => [1, 3].map(d => makeRide({ date: dag(d - 7 * (w + 1)), durationSec: 56 * 60, watts: 100 }))).flat();
    const q = engine.computeRideProfile([...tot([80, 80], 35 + 7 * n), ...nieuw], {}, {}, MA, MA);
    return [q.mode, q.easyOnly];
  };
  assert.deepEqual([1, 2].map(terug), [['herstart', true], ['rijder', false]]);
  const st = datum => engine.ftpStatus([], { ftp: 250, ftpDate: datum }, MA, { pauseBefore: dag(-30) }).ftp;
  assert.deepEqual([st(dag(-40)), st(dag(-3))], [225, 250]);
});

test('FIE-12: weken tot het doel uit het echte profiel, en een melding bij een krappe datum', () => {
  const tocht = distance_km => ({ preset: 'gran_fondo', distance_km });
  const rijder = profiel([60, 60, 60]);
  assert.deepEqual([75, 100, 150].map(km => engine.weeksToRideGoal(tocht(km), rijder)), [8, 10, 13]);
  assert.deepEqual([75, 100, 150].map(km => engine.weeksToRideGoal(tocht(km), leeg())), [13, 15, 20]);
  assert.equal(engine.weeksToRideGoal({ preset: 'time_trial' }, rijder), 12);
  assert.equal(engine.weeksToRideGoal({ preset: 'criterium' }, leeg()), 20);
  assert.equal(engine.weeksToRideGoal({}, rijder), null);
  const krap = d => engine.rideGoalWarnings([{ ...tocht(150), sport: 'cycling', date: d }], rijder).map(w => w.kind);
  assert.deepEqual(krap(dag(7 * 6)), ['ride_goal_tight']);
  assert.deepEqual(krap(dag(7 * 20)), []);
});

test('FIE-13: binnen telt gelijk, en 5 procent minder als het binnen te zwaar voelde', () => {
  const binnen = rideHistory(MA, [60, 60], 8, { type: 'VirtualRide' });
  assert.equal(engine.computeRideProfile(binnen, {}, {}, MA, MA).referenceMinutes, profiel([60, 60]).referenceMinutes);
  const rit = rpe => ({ [dag(-3)]: [{ type: 'cycling', sessionType: 'sweetspot', duration: 60, omgeving: 'binnen', matchedActivityId: 1, rpe, workout: { energiesysteem: 'sweetspot' } }] });
  const na = rpe => profiel([60, 60], { weekPlan: rit(rpe) });
  const buiten = { ftp: 200, source: 'ride', indoor: false };
  assert.equal(engine.indoorFtp(buiten, na(10)), 190);
  assert.equal(engine.indoorFtp(buiten, na(CANON.EXPECTED_RPE.sweetspot)), null);
  assert.equal(engine.indoorFtp({ ...buiten, indoor: true }, na(10)), null, 'binnen gemeten');
});

test('FIE-14: bij klachten geen groei, geen nieuwe intensiteit en een melding', () => {
  const settings = { rideComplaintSince: dag(-2) };
  const w = week(profiel([90, 60, 60], { settings }), [[0, 90], [1, 90], [3, 90], [5, 180]], { meso: { endurance_tss_target: 900 }, ftp: VERS });
  assert.equal(w.ritten.length, 3);
  assert.ok(som(w.min) <= 210, String(w.min));
  assert.ok(w.types.every(t => ['endurance', 'recovery'].includes(t)), String(w.types));
  assert.ok(w.kinds.includes('ride_complaint'));
});

test('planWeek rekent profiel en FTP zelf uit; de FTP van een beginner telt niet mee', () => {
  const plan = (activities, settings) => planWeek({ meso: mesoRow({ strength_sessions: 0, cycling_level: 'novice', endurance_tss_target: 180 }),
    slots: DRIE.map(([d, minutes]) => slot({ date: dag(d), minutes })), weekPlan: {}, fixedSessions: [], derivedRoles: {},
    state: { settings, activities, runningDailyETL: {}, historyStartISO: null, hevyWorkouts: [], templatesById: {} }, params: planParams(), nowMs: NOW }).plan;
  const nieuw = Object.values(plan([], { ftp: 280, ftpDate: MA }).sessions).flat();
  assert.deepEqual(nieuw.map(s => s.duration), [30, 30, 30]);
  assert.ok(nieuw.every(s => s.blokken.every(b => !(b.wattMax > 0))));
  const ervaren = Object.values(plan(rideHistory(MA, [90, 60, 60]), { ftp: 220, ftpDate: dag(-5) }).sessions).flat();
  assert.ok(ervaren.some(s => s.blokken.some(b => b.wattMax > 0)));
});

test('twee fietsvakken op een dag geven een rit, in het langste vak', () => {
  const w = week(profiel([90, 60, 60]), [[1, 45], [1, 90], [3, 90], [5, 180]]);
  assert.equal(new Set(w.ritten.map(p => p.prescribed_date)).size, w.ritten.length);
});

test('hoofdsport: eigen opgave telt alleen zonder gesporte uren', () => {
  assert.equal(mainEnduranceSport([], MA, 8, 'running'), 'running');
  assert.equal(mainEnduranceSport([], MA, 8), 'cycling');
  assert.equal(mainEnduranceSport(rideHistory(MA, [60]), MA, 8, 'running'), 'cycling');
});
