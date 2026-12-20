'use strict';
// WB2a progressie op uitvoering (canon:PER-28): scoreWorkoutExecution beoordeelt
// een uitgevoerde workout per herhaling op de stream, computeProgressionLevels
// zet de uitkomsten om in een niveau per energiesysteem, selectWorkout kiest
// daarop het format (lichter bij lage readiness, één familie per blok).
const { test, describe } = require('node:test');
const assert = require('node:assert');
const {
  scoreWorkoutExecution, computeProgressionLevels, mergeProgressionLog, progressionEntry,
  selectWorkout, buildSession, zoneWatts, solveWeek,
} = require('../planner');
const { loadRegister } = require('../canonRegister');
const { EXPECTED_RPE } = require('../canonConstants.generated');
const { slot, mesoRow, planParams } = require('./helpers');

const FTP = 250;
const zones = zoneWatts(FTP);
const fiets = loadRegister().workouts.filter(w => w._sport === 'fiets' && w.status === 'actief');
const byId = id => fiets.find(w => w.id === id);

// Bouwt een 1 Hz-stream uit stukken [seconden, watt].
function stream(parts) {
  const out = [];
  let t = 0;
  for (const [sec, v] of parts) for (let i = 0; i < sec; i++) out.push({ t: t++, v });
  return out;
}

// Drempelsessie 4 x 12 min Z4 (228-263 W bij FTP 250) met 5 min rust.
const drempel = buildSession('2026-12-21', 'threshold', 110, 90, FTP, byId('F-DRE-12'), 4);
const work = drempel.blokken.find(b => b.type === 'work');
const reps = work.herhalingen;
const ride = (repWatts, extraEnd = 600) => stream([
  [720, 150],
  ...repWatts.flatMap((w, i) => (i < repWatts.length - 1 ? [[720, w], [300, 120]] : [[720, w]])),
  [extraEnd, 120],
]);

describe('PER-28 scoreWorkoutExecution', () => {
  test('alle herhalingen op doel: gehaald, per herhaling het gemiddelde', () => {
    assert.ok(reps >= 2, `te weinig herhalingen: ${reps}`);
    const ex = scoreWorkoutExecution(drempel, ride(Array(reps).fill(245)), { zones, movingMin: 90 });
    assert.strictEqual(ex.uitkomst, 'gehaald');
    assert.strictEqual(ex.bron, 'stream');
    assert.strictEqual(ex.totaal, reps);
    assert.strictEqual(ex.gehaald, reps);
    for (const r of ex.herhalingen) { assert.strictEqual(r.status, 'binnen'); assert.strictEqual(r.gemiddeld, 245); }
  });

  test('3% meettolerantie onder de ondergrens telt nog, daaronder niet', () => {
    const lo = work.wattMin;
    assert.strictEqual(scoreWorkoutExecution(drempel, ride(Array(reps).fill(Math.ceil(lo * 0.97))), { zones }).uitkomst, 'gehaald');
    assert.strictEqual(scoreWorkoutExecution(drempel, ride(Array(reps).fill(Math.floor(lo * 0.96))), { zones }).uitkomst, 'niet');
  });

  test('boven het bereik telt als gehaald, met status boven', () => {
    const ex = scoreWorkoutExecution(drempel, ride(Array(reps).fill(300)), { zones });
    assert.strictEqual(ex.uitkomst, 'gehaald');
    assert.ok(ex.herhalingen.every(r => r.status === 'boven'));
  });

  test('de helft op doel is deels, minder is niet gehaald', () => {
    const half = Array(reps).fill(245).map((w, i) => (i < Math.ceil(reps / 2) ? w : 190));
    assert.strictEqual(scoreWorkoutExecution(drempel, ride(half), { zones }).uitkomst, 'deels');
    const one = Array(reps).fill(190).map((w, i) => (i === 0 ? 245 : w));
    assert.strictEqual(scoreWorkoutExecution(drempel, ride(one), { zones }).uitkomst, reps >= 3 ? 'niet' : 'deels');
  });

  test('te korte rit: niet gestarte herhalingen, nooit gehaald', () => {
    const short = stream([[600, 150], [720, 245], [60, 120]]);
    const ex = scoreWorkoutExecution(drempel, short, { zones });
    assert.ok(ex.herhalingen.some(r => r.status === 'niet_gestart'));
    assert.notStrictEqual(ex.uitkomst, 'gehaald');
  });

  test('zonder stream hooguit deels (buitenrit zonder vermogensmeter drijft niets op)', () => {
    assert.deepStrictEqual(scoreWorkoutExecution(drempel, null, { zones, fallbackScore: 9.5 }).uitkomst, 'deels');
    assert.deepStrictEqual(scoreWorkoutExecution(drempel, [], { zones, fallbackScore: 2 }).uitkomst, 'niet');
    assert.strictEqual(scoreWorkoutExecution(drempel, null, { zones, fallbackScore: 9.5 }).bron, 'score');
  });

  test('zonder FTP geen wattdoel: oordeel op de score', () => {
    const noFtp = buildSession('2026-12-21', 'threshold', 110, 90, null, byId('F-DRE-12'));
    assert.strictEqual(scoreWorkoutExecution(noFtp, ride(Array(reps).fill(245)), { zones: zoneWatts(null), fallbackScore: 8 }).bron, 'score');
  });

  test('duurrit: op duur, met of zonder stream', () => {
    const duur = buildSession('2026-12-21', 'endurance', 80, 120, FTP, byId('F-DUU-Z2'));
    assert.strictEqual(scoreWorkoutExecution(duur, null, { movingMin: duur.duration }).uitkomst, 'gehaald');
    assert.strictEqual(scoreWorkoutExecution(duur, null, { movingMin: duur.duration * 0.7 }).uitkomst, 'deels');
    assert.strictEqual(scoreWorkoutExecution(duur, null, { movingMin: duur.duration * 0.3 }).uitkomst, 'niet');
    assert.strictEqual(scoreWorkoutExecution(duur, null, { movingMin: duur.duration }).bron, 'duur');
  });

  test('samengesteld blok (30/15): ondergrens van de belastingszone, geen bovengrens', () => {
    const s = buildSession('2026-12-21', 'vo2max_30_15', 90, 90, FTP, byId('F-VO2-3015'));
    const blk = s.blokken.find(b => b.type === 'work');
    const n = blk.herhalingen;
    // 30 s op 330 W, 15 s op 120 W: blokgemiddelde 260 W, ruim onder Z5 maar boven Z4-ondergrens (228).
    const serie = Array.from({ length: Math.round(blk.duration * 60 / 45) }, () => [[30, 330], [15, 120]]).flat();
    const parts = [[900, 150]];
    for (let i = 0; i < n; i++) { parts.push(...serie); parts.push([blk.herstelBlok.duration * 60, 110]); }
    parts.push([600, 110]);
    const ex = scoreWorkoutExecution(s, stream(parts), { zones });
    assert.strictEqual(ex.uitkomst, 'gehaald');
    assert.ok(ex.herhalingen.every(r => r.doel[0] === zones.Z4[0] && r.doel[1] === null));
  });

  test('lopen: tempo per herhaling via snelheid (m/s)', () => {
    const s = { duration: 50, blokken: [
      { type: 'warmup', zone: 'Z1', duration: 10, paceMinSec: 330, paceMaxSec: null },
      { type: 'work', zone: 'Z4', duration: 6, paceMinSec: 240, paceMaxSec: 260, herhalingen: 3, herstelBlok: { duration: 2, zone: 'Z1' } },
    ] };
    const fast = 1000 / 250, slow = 1000 / 300;
    const run = v => stream([[600, 2.8], [360, v], [120, 2.5], [360, v], [120, 2.5], [360, v], [300, 2.5]]);
    assert.strictEqual(scoreWorkoutExecution(s, run(fast), {}).uitkomst, 'gehaald');
    assert.strictEqual(scoreWorkoutExecution(s, run(slow), {}).uitkomst, 'niet');
  });

  test('bemonsterde stream (elke 2 s) geeft hetzelfde oordeel', () => {
    const full = ride(Array(reps).fill(245));
    const sampled = full.filter((_, i) => i % 2 === 0);
    assert.strictEqual(scoreWorkoutExecution(drempel, sampled, { zones }).uitkomst, 'gehaald');
  });
});

describe('PER-28 computeProgressionLevels', () => {
  const e = (datum, uitkomst, o = {}) => ({ datum, workoutId: 'F-DRE-12', familie: 'drempel_lang', systeem: 'drempel', niveau: 5, basis: 5, uitkomst, ...o });

  test('gehaald op niveau +1, boven niveau naar dat niveau, onder niveau gelijk', () => {
    assert.strictEqual(computeProgressionLevels([e('2026-12-01', 'gehaald')], '2026-12-02').drempel.niveau, 6);
    assert.strictEqual(computeProgressionLevels([e('2026-12-01', 'gehaald', { niveau: 8 })], '2026-12-02').drempel.niveau, 8);
    assert.strictEqual(computeProgressionLevels([e('2026-12-01', 'gehaald', { niveau: 3 })], '2026-12-02').drempel.niveau, 5);
  });

  test('RPE boven de verwachting houdt het niveau gelijk', () => {
    const exp = EXPECTED_RPE.drempel;
    assert.strictEqual(computeProgressionLevels([e('2026-12-01', 'gehaald', { rpe: exp + 1 })], '2026-12-02').drempel.niveau, 6);
    assert.strictEqual(computeProgressionLevels([e('2026-12-01', 'gehaald', { rpe: exp + 2 })], '2026-12-02').drempel.niveau, 5);
    assert.strictEqual(computeProgressionLevels([e('2026-12-01', 'gehaald', { niveau: 8, rpe: 10 })], '2026-12-02').drempel.niveau, 5);
  });

  test('deels gelijk en herhaal, niet gehaald -1, grenzen 1 en 10', () => {
    const d = computeProgressionLevels([e('2026-12-01', 'deels')], '2026-12-02').drempel;
    assert.strictEqual(d.niveau, 5);
    assert.strictEqual(d.herhaal, 'F-DRE-12');
    assert.strictEqual(computeProgressionLevels([e('2026-12-01', 'niet')], '2026-12-02').drempel.niveau, 4);
    assert.strictEqual(computeProgressionLevels([e('2026-12-01', 'niet', { basis: 1 })], '2026-12-02').drempel.niveau, 1);
    assert.strictEqual(computeProgressionLevels([e('2026-12-01', 'gehaald', { basis: 10, niveau: 10 })], '2026-12-02').drempel.niveau, 10);
  });

  test('twee keer op rij niet gehaald in dezelfde familie: mijdFamilie', () => {
    const p = computeProgressionLevels([e('2026-12-01', 'niet'), e('2026-12-04', 'niet')], '2026-12-05').drempel;
    assert.strictEqual(p.niveau, 3);
    assert.strictEqual(p.mijdFamilie, 'drempel_lang');
    assert.strictEqual(computeProgressionLevels([e('2026-12-01', 'niet'), e('2026-12-04', 'deels')], '2026-12-05').drempel.mijdFamilie, null);
  });

  test('detraining: na 14 dagen 1 omlaag per volgende 14 dagen', () => {
    const log = [e('2026-12-01', 'gehaald')]; // niveau 6
    assert.strictEqual(computeProgressionLevels(log, '2026-12-15').drempel.niveau, 6);
    assert.strictEqual(computeProgressionLevels(log, '2026-12-16').drempel.niveau, 5);
    assert.strictEqual(computeProgressionLevels(log, '2026-12-29').drempel.niveau, 5);
    assert.strictEqual(computeProgressionLevels(log, '2026-12-30').drempel.niveau, 4);
  });

  test('systemen zijn onafhankelijk; volgorde in de log maakt niet uit', () => {
    const log = [e('2026-12-03', 'gehaald', { niveau: 6 }), e('2026-12-01', 'gehaald'),
      e('2026-12-02', 'niet', { systeem: 'vo2max', familie: 'vo2max_lang', workoutId: 'F-VO2-4', niveau: 4, basis: 4 })];
    const p = computeProgressionLevels(log, '2026-12-04');
    assert.strictEqual(p.drempel.niveau, 7);
    assert.strictEqual(p.vo2max.niveau, 3);
    assert.deepStrictEqual(p, computeProgressionLevels(log.slice().reverse(), '2026-12-04'));
  });

  test('progressionEntry en mergeProgressionLog: weekplan wint (latere RPE), verwijderde sessies blijven', () => {
    const s = { ...drempel, completionScore: 9, matchedActivityId: 42, execution: { uitkomst: 'gehaald' }, rpe: 6 };
    const entry = progressionEntry('2026-12-21', s);
    assert.deepStrictEqual(entry, { datum: '2026-12-21', workoutId: 'F-DRE-12', familie: 'drempel_lang', systeem: 'drempel',
      niveau: byId('F-DRE-12').niveau, basis: 4, uitkomst: 'gehaald', rpe: 6, activiteit: '42' });
    assert.strictEqual(progressionEntry('2026-12-21', { ...s, missed: true }), null);
    assert.strictEqual(progressionEntry('2026-12-21', { ...s, execution: undefined }), null);
    assert.strictEqual(progressionEntry('2026-12-21', { ...s, rpe: undefined, stravaRpe: 8 }).rpe, 8);
    const old = { ...entry, datum: '2026-12-01' };
    const merged = mergeProgressionLog([old, { ...entry, rpe: null }], { '2026-12-21': [s] });
    assert.strictEqual(merged.length, 2);
    assert.strictEqual(merged[1].rpe, 6);
  });
});

describe('PER-28 selectWorkout op progressieniveau', () => {
  // WB3: F-DRE-12 staat alleen in taper en raceweek; de synthetische
  // familie geldt in alle fasen.
  const fam = (id, niveau, familie = 'drempel_lang') => ({ ...JSON.parse(JSON.stringify(byId('F-DRE-12'))), id, niveau, familie, fasen: 'alle' });
  const lib = [fam('A3', 3), fam('A5', 5), fam('A7', 7), fam('B4', 4, 'drempel_kort'), fam('B6', 6, 'drempel_kort')];
  const ctx = o => ({ phase: 'build', profile: 'geen', level: 'intermediate', maxZone: 5, maxDur: 120, targetTSS: 80, zones, library: lib, ...o });
  const prog = o => ({ drempel: { niveau: 7, laatst: '2026-12-01', bron: 'uitvoering', familie: 'drempel_lang', herhaal: null, mijdFamilie: null, ...o } });

  test('niveau uit de uitvoering wint van het engine-niveau; doelniveau komt mee', () => {
    const r = selectWorkout('fiets', 'threshold', ctx({ progression: prog() }));
    assert.strictEqual(r.workout.id, 'A7');
    assert.strictEqual(r.doelniveau, 7);
    assert.strictEqual(selectWorkout('fiets', 'threshold', ctx()).doelniveau, 5);
  });

  test('lage readiness: één niveau lager', () => {
    const r = selectWorkout('fiets', 'threshold', ctx({ progression: prog(), lighter: true }));
    assert.strictEqual(r.doelniveau, 6);
    assert.strictEqual(r.workout.id, 'A5');
  });

  test('één familie per blok: de familie van de laatste sessie blijft', () => {
    const r = selectWorkout('fiets', 'threshold', ctx({ progression: prog({ niveau: 6, familie: 'drempel_kort' }) }));
    assert.strictEqual(r.workout.id, 'B6');
  });

  test('twee keer niet gehaald: andere familie', () => {
    const r = selectWorkout('fiets', 'threshold', ctx({ progression: prog({ niveau: 6, familie: 'drempel_kort', mijdFamilie: 'drempel_kort' }) }));
    assert.strictEqual(r.workout.familie, 'drempel_lang');
  });

  test('deels: hetzelfde format nog een keer, behalve op een lichte dag', () => {
    assert.strictEqual(selectWorkout('fiets', 'threshold', ctx({ progression: prog({ herhaal: 'A3' }) })).workout.id, 'A3');
    assert.strictEqual(selectWorkout('fiets', 'threshold', ctx({ progression: prog({ herhaal: 'A3' }), lighter: true })).workout.id, 'A5');
  });

  test('buildSession draagt energiesysteem en doelniveau', () => {
    assert.deepStrictEqual(drempel.workout, { id: 'F-DRE-12', naam: byId('F-DRE-12').naam, familie: 'drempel_lang',
      niveau: byId('F-DRE-12').niveau, energiesysteem: 'drempel', doelniveau: 4 });
  });

  test('solveWeek: lighterToday geeft vandaag een lager doelniveau en meldt lighter_format', () => {
    const meso = mesoRow({ dominant_type: 'event', dominant_modality: 'cycling', strength_sessions: 0, running_minutes_cap: 0,
      endurance_tss_target: 500, level: 'intermediate' });
    const now = Date.UTC(2026, 6, 14, 6);
    const slots = ['2026-07-14', '2026-07-16', '2026-07-18'].map(date => slot({ date, minutes: 90 }));
    const base = { ftp: 250, thresholdPace: 300, runBaseline: null, runAcwr: null, lastWeekRunMinutes: 0 };
    const plain = solveWeek(meso, slots, base, [], planParams(), now);
    const light = solveWeek(meso, slots, { ...base, lighterToday: { reden: 'readiness 42/100' } }, [], planParams(), now);
    const todayBike = r => (r.sessions['2026-07-14'] || []).find(s => s.type === 'cycling');
    assert.ok(todayBike(plain) && todayBike(plain).workout, 'geen fietssessie met workout vandaag');
    assert.strictEqual(todayBike(light).workout.doelniveau, todayBike(plain).workout.doelniveau - 1);
    assert.ok(light.diagnostics.constraints.some(c => c.kind === 'lighter_format' && c.date === '2026-07-14' && /readiness 42/.test(c.detail)));
    assert.ok(!plain.diagnostics.constraints.some(c => c.kind === 'lighter_format'));
    // Andere dagen ongemoeid.
    for (const d of ['2026-07-16', '2026-07-18']) {
      assert.deepStrictEqual(light.sessions[d], plain.sessions[d]);
    }
  });
});
