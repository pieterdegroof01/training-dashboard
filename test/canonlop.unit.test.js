'use strict';
// Domein LOP van het regelregister (docs/canon/regels/LOP.json). Regels die de
// code uitvoert worden tegen engine en planner getoetst (onderaan de hele
// loopweek uit runPlan.js en solveWeek); een regel met engine_volgt zou alleen
// op onderlinge samenhang getoetst worden.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const CANON = require('../canonConstants.generated');
const engine = require('../engine');
const planner = require('../planner');
const { slot, mesoRow, planParams, makeRun, runHistory, runProfile } = require('./helpers');

const R = CANON.CANON_REGELS;
const par = (id, naam) => R[id].parameters[naam].waarde;

test('LOP-01: belasting uit rTSS, daarna hartslag, TRIMP en een vaste uurwaarde', () => {
  assert.equal(engine.computeRunningLoad(3600, 1000 / 300, {}, { thresholdPace: 300 }).load, 100);
  const vast = engine.computeRunningLoad(3600, 0, {}, {});
  assert.equal(vast.load, Math.round(par('LOP-01', 'runFallbackLoadPerHour') * par('LOP-01', 'runTrimpFactor')));
  assert.equal(vast.source, 'fallback');
});

test('LOP-02 en LOP-06: weekgroei en sessieduur in de planner komen uit het register', () => {
  assert.equal(planner.RUN_WEEK_GROWTH_CAP, par('LOP-02', 'runWeekGrowthCap'));
  const rij = planner.buildMacrocycle([{ status: 'active', type: 'base', sport: 'running', weight: 1 }], { macrocycle: [{ week_start: '2026-01-05', phase: 'base' }] }, Date.UTC(2026, 0, 5))[0];
  assert.equal(rij.running_minutes_cap, 4 * par('LOP-06', 'runSessionMin'));
});

test('LOP-03: het groeivenster is precies een blok van belasting en herstel', () => {
  assert.equal(par('LOP-03', 'runGrowthReferenceWeeks'), par('PER-02', 'loadWeeksBeforeRecovery') + 1);
});

test('LOP-04: sprongklassen tegen de langste loop van 30 dagen', () => {
  const b = par('LOP-04', 'runSpikeBand');
  const basis = { runCount: par('LOP-04', 'runSpikeMinRuns'), longestM: 10000 };
  const klasse = f => engine.classifyRunSpike(Math.round(10000 * (1 + f)), basis).severity;
  assert.equal(klasse(b.small - 0.01), 'none');
  assert.equal(klasse(b.small + 0.01), 'small');
  assert.equal(klasse(b.moderate + 0.01), 'moderate');
  assert.equal(klasse(b.large + 0.01), 'large');
  assert.equal(engine.classifyRunSpike(20000, { ...basis, runCount: basis.runCount - 1 }).reliability, 'insufficient');
  assert.equal(engine.longestRunDistance([], '2026-01-31').windowDays, par('LOP-04', 'runSpikeWindowDays'));
});

test('LOP-05: de ACWR-band is een advies met een melding', () => {
  assert.deepEqual(engine.RUN_ACWR_BAND, par('LOP-05', 'runAcwrBand'));
  assert.equal(R['LOP-05'].sterkte, 'advies');
  assert.ok(R['LOP-05'].atleetmelding.tekst);
});

test('LOP-07: rustig op gevoel past bij de verwachte RPE van een duursessie (PER-28)', () => {
  assert.ok(par('LOP-07', 'runEasyRpeMax') >= CANON.EXPECTED_RPE.duur);
  assert.ok(par('LOP-07', 'runEasyRpeMax') < CANON.EXPECTED_RPE.tempo);
});

test('LOP-08: rekenvoorbeeld 5 km in 25 minuten geeft 5:18 per km', () => {
  const d60 = 5 * (60 / 25) ** (1 / par('LOP-08', 'riegelExponent'));
  assert.equal(Math.round(3600 / d60), 318);
  assert.ok(par('LOP-08', 'runRaceMaxKm') < 42);
});

test('LOP-09: afstand tussen kwaliteitsloop en lange loop is gelijk aan die tussen harde sessies', () => {
  assert.equal(CANON.RUN_QUALITY_LONG_GAP_DAYS * 24, par('PER-23', 'minHoursBetweenHit'));
});

test('LOP-09: de rustige lopen blijven duidelijk korter dan de lange loop', () => {
  const deel = par('LOP-09', 'runEasyMaxShareOfLong');
  assert.ok(deel * (1 + par('LOP-04', 'runSpikeBand').small) < 1, 'ook na een groeistap van de rustige loop blijft de lange de langste');
});

test('LOP-10: ontkoppeling vanaf de minimale duur en met de registergrens', () => {
  const min = par('LOP-10', 'runDecouplingMinS'), grens = par('LOP-10', 'runDecouplingGood');
  const loop = (sec, verlies) => {
    const samples = Array.from({ length: sec + 1 }, (_, t) => ({ t, v: t < sec / 2 ? 3 : 3 * (1 - verlies), g: 0 }));
    return engine.computeRunningDecoupling(samples, samples.map(() => 150));
  };
  assert.equal(loop(min - 1, 0), null);
  assert.equal(loop(min, grens - 0.01).status, 'goed');
  assert.equal(loop(min, grens + 0.01).status, 'drift');
  assert.deepEqual(engine.RUN_EF_TREND, par('LOP-10', 'runEfTrend'));
});

test('LOP-11 en LOP-16: beginner en herstarter sluiten op elkaar aan', () => {
  assert.ok(par('LOP-16', 'runRestartGapDays') < par('LOP-11', 'runNoviceWindowDays'));
  assert.equal(par('LOP-16', 'runRestartGapDays'), par('LOP-04', 'runSpikeWindowDays'));
});

test('LOP-12: het beginnersschema loopt geleidelijk op van 8 naar 30 minuten', () => {
  const p = par('LOP-12', 'runWalkProgram');
  const minuten = p.map(s => s.herhalingen * s.lopen_min);
  assert.equal(p.length, 10);
  assert.equal(minuten[0], 8);
  assert.equal(minuten.at(-1), 30);
  for (let i = 1; i < p.length; i++) {
    assert.ok(minuten[i] >= minuten[i - 1], `stap ${i + 1}: loopminuten dalen niet`);
    assert.ok(minuten[i] - minuten[i - 1] <= 5, `stap ${i + 1}: hoogstens 5 loopminuten erbij per training`);
    assert.ok(p[i].lopen_min > p[i - 1].lopen_min, `stap ${i + 1}: langer aaneen`);
  }
  // De eindwaarde ligt binnen de onderzochte schema's van Buist (90 tot 95 min per week).
  assert.ok(minuten.at(-1) * par('LOP-12', 'runWalkDays') <= 95);
});

test('LOP-13: geen wandelpauzes in een stap met een loop van 20 minuten of langer', () => {
  for (const s of par('LOP-12', 'runWalkProgram')) {
    const aaneen = s.lopen_min >= par('LOP-13', 'runContinuousMin');
    assert.equal(s.wandelen_min === 0, aaneen);
    if (aaneen) assert.equal(s.herhalingen, 1);
  }
});

test('LOP-14 en LOP-21: adviezen hebben een melding en blokkeren niets', () => {
  for (const id of ['LOP-14', 'LOP-21']) {
    assert.equal(R[id].sterkte, 'advies');
    assert.ok(R[id].atleetmelding.tekst);
  }
  assert.ok(par('LOP-21', 'runInjuryWeekGrowth') <= par('LOP-02', 'runWeekGrowthCap'));
});

test('LOP-15: 1 keer 20 minuten met drie loopdagen wordt 20 + 10 + 10', () => {
  const extra = Math.max(par('LOP-15', 'runExtraDayMinMinutes'), 20 * par('LOP-15', 'runExtraDayFraction'));
  assert.equal(20 + 2 * extra, 40);
  assert.ok(40 <= par('LOP-15', 'runLowVolumeMinutes'));
});

test('LOP-17 en LOP-18: eerste versnellingen na een heel blok, met kort werk', () => {
  assert.equal(par('LOP-17', 'runIntensityHoldWeeks'), 1);
  assert.equal(par('LOP-18', 'runFirstIntervalAfterWeeks'), par('PER-02', 'loadWeeksBeforeRecovery') + 1);
  const { kort, lang } = par('LOP-18', 'runFirstInterval');
  assert.ok(kort.herhalingen * kort.werkS < lang.herhalingen * lang.werkS);
});

test('LOP-19: de drempel voor tempowerk is waar het beginnersschema eindigt', () => {
  const eind = par('LOP-12', 'runWalkProgram').at(-1).lopen_min * par('LOP-12', 'runWalkDays');
  assert.equal(par('LOP-19', 'runQualityMinWeekMinutes'), eind);
  assert.equal(par('LOP-19', 'runQualityMinRuns'), par('LOP-12', 'runWalkDays'));
});

test('LOP-20: weken tot het doel volgen uit sprongregel, blokweek en minimum', () => {
  const groei = 1 + par('LOP-04', 'runSpikeBand').small, blok = par('PER-02', 'loadWeeksBeforeRecovery');
  const weken = (doel, langsteMin) => {
    const doelMin = par('LOP-20', 'runGoalLongRunKm')[doel] * par('LOP-20', 'runDefaultEasyPace') / 60;
    const n = Math.max(0, Math.ceil(Math.log(doelMin / langsteMin) / Math.log(groei)));
    return n + Math.max(0, Math.floor((n - 1) / blok)) + 2;
  };
  const min = par('LOP-20', 'runGoalMinWeeks'), schema = par('LOP-12', 'runWalkProgram').length;
  assert.equal(Math.max(min['10k'], weken('10k', 20)), 17);
  assert.equal(Math.max(min['5k'], schema + weken('5k', 30)), 15);
  assert.equal(Math.max(min['10k'], schema + weken('10k', 30)), 22);
  assert.equal(Math.max(min.marathon, weken('marathon', 60)), 17);
});

test('LOP: regels die de code nog niet volgt wijzen naar een bestaand PROGRESS-item', () => {
  const progress = fs.readFileSync(path.join(__dirname, '..', 'PROGRESS.md'), 'utf8');
  for (const [id, r] of Object.entries(R)) {
    if (r.engine_volgt) assert.match(progress, new RegExp(`^- \\[[ ~!]\\] ${r.engine_volgt} `, 'm'), `${id}: ${r.engine_volgt} staat niet open in PROGRESS.md`);
  }
});

// ── De loopweek die de planner maakt (CAN09a) ────────────────────────────────
const MA = '2026-07-13';
const dag = n => new Date(Date.parse(MA + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const NOW = Date.parse(MA + 'T00:00:00Z');
const profiel = (minuten, o) => runProfile(MA, minuten, o);
// dagen: [[offset, minuten]]
const week = (runProfiel, dagen, { sessies = dagen.length, meso = {}, state = {}, bestaand = {} } = {}) => {
  const r = planner.solveWeek(
    mesoRow({ strength_sessions: 0, dominant_modality: 'running', dominant_type: 'base', running_sessions: sessies, running_minutes_cap: sessies * 45, endurance_tss_target: 300, ...meso }),
    dagen.map(([d, minutes]) => slot({ date: dag(d), modalities: ['running'], minutes, hour: '08:00' })),
    { ftp: null, thresholdPace: 300, runBaseline: null, runAcwr: null, runProfile: runProfiel, ...state }, bestaand, planParams(), NOW);
  const lopen = r.prescriptions.filter(p => p.modality === 'running').sort((a, b) => a.prescribed_date.localeCompare(b.prescribed_date));
  return { r, lopen, min: lopen.map(p => p.target_duration_min), types: lopen.map(p => p.session_type), kinds: r.diagnostics.constraints.map(c => c.kind) };
};
const som = l => l.reduce((t, x) => t + x, 0);
const DRIE = [[0, 90], [2, 90], [5, 90]];
const doel = { preset: '10k', duration_min: 48 };
const metDoel = (fase = 'peak') => ({ phase: fase, dominant_type: 'event',
  event_profile: engine.eventProfileForWeek(engine.deriveEventProfile({ sport: 'running', ...doel }), fase, false, 'moderate') });

test('LOP-02 en LOP-03: 10% boven de beste van vier weken, herstelweek lager en geen nieuw startpunt', () => {
  const gewoon = week(profiel([45, 30, 30]), DRIE, { meso: { running_minutes_cap: 300 } });
  assert.ok(som(gewoon.min) <= 115 && som(gewoon.min) > 105, String(gewoon.min));
  const herstel = week(profiel([45, 30, 30]), DRIE, { meso: { is_deload: true } });
  assert.equal(som(herstel.min), Math.round(105 * CANON.RECOVERY_LOAD_FACTOR));
  // De week na een herstelweek van 63 min rekent nog met 105.
  const acts = runHistory(MA, [45, 30, 30]).map(a => a.start_date >= dag(-7) ? { ...a, moving_time: a.moving_time * 0.6 } : a);
  const p = engine.computeRunProfile(acts, {}, {}, MA, MA);
  assert.equal(p.referenceMinutes, 105);
});

test('LOP-04: de lange loop is de langste van de week en springt nooit meer dan 10%', () => {
  for (const hist of [[45], [40, 20], [60, 30, 30], [90, 45, 45, 35]]) {
    const w = week(profiel(hist), [[0, 120], [2, 120], [4, 120], [6, 120]], { sessies: hist.length, meso: { running_minutes_cap: 400 } });
    assert.ok(Math.max(...w.min) <= Math.floor(hist[0] * 1.1), `${hist}: ${w.min}`);
    const lang = w.lopen.find(l => l.rationale.startsWith('lange duurloop'));
    if (lang) assert.equal(lang.target_duration_min, Math.max(...w.min), `${hist}: ${w.min}`);
  }
});

test('LOP-05: een hoge ACWR verandert niets aan de lopen', () => {
  const p = profiel([45, 30, 30]);
  const hoog = week(p, DRIE, { state: { runAcwr: { status: 'high', acwr: 1.8 } } });
  assert.deepEqual(hoog.min, week(p, DRIE).min);
  assert.ok(hoog.kinds.includes('acwr_warn'));
});

test('LOP-07: zonder drempeltempo alleen rustig op gevoel, zonder tempodoel', () => {
  const { r, lopen } = week(profiel([60, 45, 45]), DRIE, { meso: metDoel(), state: { thresholdPace: null } });
  assert.equal(lopen.length, 3);
  for (const s of Object.values(r.sessions).flat()) {
    assert.ok(['recovery', 'endurance'].includes(s.sessionType));
    for (const b of s.blokken) assert.ok(b.opGevoel && b.paceMinSec === undefined && b.paceMaxSec === undefined);
  }
  assert.equal(planner.buildRunSession(MA, 'threshold', 9999, 60, null), null);
});

test('LOP-08: drempeltempo uit een wedstrijd, met de grenzen op afstand en ouderdom', () => {
  const t = (distanceKm, timeSec, date = null) => engine.thresholdPaceFromRace({ distanceKm, timeSec, date }, MA).value;
  assert.equal(t(5, 1500), 318);
  assert.equal(t(3, 800), null);
  assert.equal(t(42.2, 12600), null);
  assert.equal(t(10, 3000, dag(-84)), t(10, 3000));
  assert.equal(t(10, 3000, dag(-85)), null);
  const race = { ...makeRun({ date: dag(-10), durationSec: 1500, distanceM: 5000 }), id: 1, workout_type: 1 };
  const sug = engine.suggestThresholds([race], {}, NOW).thresholdPace;
  assert.deepEqual([sug.value, sug.basis], [318, 'race']);
  assert.equal(engine.suggestThresholds([{ ...race, workout_type: 0 }], {}, NOW).thresholdPace, null);
});

test('LOP-09: één kwaliteitsloop, minstens twee dagen van de lange loop', () => {
  const { lopen } = week(profiel([75, 45, 45, 45]), [[0, 60], [2, 60], [4, 60], [6, 120]], { meso: { ...metDoel(), running_minutes_cap: 300 } });
  const hard = lopen.filter(l => l.session_type === 'critical_speed'), lang = lopen.find(l => l.rationale.startsWith('lange duurloop'));
  assert.equal(hard.length, 1);
  assert.ok(Math.abs(Date.parse(hard[0].prescribed_date) - Date.parse(lang.prescribed_date)) >= 2 * 864e5);
});

test('LOP-11: onder de 10 km in een jaar beginner, ook met veel tijd; daarboven niet', () => {
  assert.equal(engine.computeRunProfile([], {}, {}, MA, MA).mode, 'beginner');
  const run = km => makeRun({ date: dag(-100), durationSec: km * 360, distanceM: km * 1000 });
  assert.equal(engine.computeRunProfile([run(9)], {}, {}, MA, MA).mode, 'beginner');
  assert.equal(engine.computeRunProfile([run(11)], {}, {}, MA, MA).mode, 'herstart');
  assert.equal(profiel([45], { weeks: 4 }).mode, 'loper');
  // Eigen opgave als Strava leeg is.
  const zelf = v => engine.computeRunProfile([], {}, { runStart: { date: MA, ...v } }, MA, MA);
  assert.equal(zelf({ runsPerWeek: 0 }).mode, 'beginner');
  assert.equal(zelf({ runsPerWeek: 0, ranLastYear: true }).mode, 'herstart');
  const loper = zelf({ runsPerWeek: 3, minutesPerRun: 60 });
  assert.deepEqual([loper.mode, loper.referenceMinutes, loper.referenceDays], ['loper', 180, 3]);
  // Donderdag opgegeven, volgende week plannen: de week van de opgave is geen gat.
  const later = engine.computeRunProfile([], {}, { runStart: { date: dag(-4), runsPerWeek: 3, minutesPerRun: 60 } }, MA, dag(-4));
  assert.deepEqual([later.weeks[0].days, engine.runQualityReady(later)], [3, true]);
  assert.equal(engine.parseRunStart({ date: MA, runsPerWeek: 2 }), null, 'keer per week zonder minuten');
});

test('LOP-12: schema met rustdagen, en pas door na twee afgeronde trainingen', () => {
  const p = engine.computeRunProfile([], {}, {}, MA, MA);
  const { r, lopen, types } = week(p, [0, 1, 2, 3, 4, 5, 6].map(d => [d, 60]), { sessies: 4, state: { thresholdPace: null } });
  assert.deepEqual(types, ['run_walk', 'run_walk', 'run_walk']);
  assert.deepEqual(lopen.map(l => l.prescribed_date), [dag(0), dag(2), dag(4)]);
  const s = Object.values(r.sessions).flat()[0];
  assert.deepEqual(s.runWalk, { stap: 1, loopMin: 8, wandelen: true });
  assert.equal(s.duration, Math.ceil(5 + 8 * 1 + 7 * 1.5 + 5));
  assert.ok(s.blokken[0].wandelen && s.blokken.at(-1).wandelen);

  // Voortgang: 2 van de 3 afgerond = volgende stap, 1 = herhalen.
  const stapNa = af => {
    const plan = {}, acts = [];
    [0, 2, 4].forEach((d, i) => {
      const done = i < af;
      plan[dag(d)] = [{ ...planner.buildRunWalkSession(dag(d), 3), ...(done ? { matchedActivityId: d + 1, actualDuration: 27, completionScore: 90 } : { missed: true }) }];
      if (done) acts.push({ ...makeRun({ date: dag(d), durationSec: 27 * 60, distanceM: 2500 }), id: d + 1 });
    });
    return engine.computeRunProfile(acts, plan, {}, dag(7), dag(7)).stap;
  };
  assert.deepEqual([1, 2, 3].map(stapNa), [3, 4, 4]);
});

test('LOP-12: binnen het schema verandert een herstelweek de training niet', () => {
  const p = engine.computeRunProfile([], {}, {}, MA, MA);
  const dagen = [0, 2, 5].map(i => ({ date: dag(i), minutes: 60 }));
  const plan = o => engine.planRunWeek(p, { running_sessions: 3, running_minutes_cap: 180, ...o }, dagen).runs;
  assert.equal(plan({}).length, 3);
  assert.deepEqual(plan({ is_deload: true, running_volume_factor: par('PER-04', 'recoveryLoadFactor') }), plan({}));
});

test('LOP-12: is geen tijdvak lang genoeg, dan een melding en geen ingekorte training', () => {
  const { lopen, kinds } = week(engine.computeRunProfile([], {}, {}, MA, MA), [[0, 25], [2, 25]]);
  assert.equal(lopen.length, 0);
  assert.ok(kinds.includes('run_walk_no_slot'));
});

test('LOP-13: geen wandeltraining in een week met een loop van 20 minuten aaneen; een loper wandelt nooit', () => {
  const p = engine.computeRunProfile([], {}, {}, MA, MA);
  const vast = { [dag(6)]: [{ type: 'running', source: 'fixed', duration: 30, targetTSS: 25, blokken: [], title: 'Vaste loop' }] };
  const w = week(p, DRIE, { sessies: 3, bestaand: vast });
  assert.equal(w.lopen.length, 0);
  assert.ok(w.kinds.includes('run_walk_skipped'));
  for (const hist of [[20], [45, 30], [60, 60, 60, 60]]) {
    const { r } = week(profiel(hist), DRIE);
    assert.ok(Object.values(r.sessions).flat().every(s => !s.runWalk && s.blokken.every(b => !b.wandelen)));
  }
});

test('LOP-14: één loop per week mag en geeft alleen een advies', () => {
  const w = week(profiel([45]), [[2, 60]]);
  assert.equal(w.lopen.length, 1);
  assert.ok(w.kinds.includes('run_days_advice'));
  assert.ok(!week(profiel([45]), [[2, 60]], { meso: { dominant_modality: 'cycling' } }).kinds.includes('run_days_advice'));
});

test('LOP-15: van 1 keer 20 minuten naar drie dagen is 20 + 10 + 10; boven 60 minuten één dag per keer', () => {
  const w = week(profiel([20]), DRIE);
  assert.deepEqual([...w.min].sort((a, b) => b - a), [20, 10, 10]);
  assert.ok(w.kinds.includes('run_extra_day'));
  const veel = week(profiel([45, 45]), [[0, 90], [2, 90], [4, 90], [6, 90]], { meso: { running_minutes_cap: 300 } });
  assert.equal(veel.lopen.length, 3);
  // Ook bij een loopdoel blijft de bestaande loop 20 minuten.
  assert.equal(Math.max(...week(profiel([20]), DRIE, { meso: metDoel('build') }).min), 20);
  // De week erna blijft het totaal staan.
  const acts = [...runHistory(MA, [45, 45]), makeRun({ date: dag(-4), durationSec: 23 * 60, distanceM: 4000 })];
  const na = week(engine.computeRunProfile(acts, {}, {}, MA, MA), [[0, 90], [2, 90], [4, 90], [6, 90]], { meso: { running_minutes_cap: 300 } });
  assert.deepEqual([na.lopen.length, som(na.min)], [3, 113]);
});

test('LOP-16: na 30 dagen halve duur, hoogstens 30 minuten, twee weken gelijk en daarna gewoon', () => {
  const lopenTot = (min, dagen) => runHistory(dag(-dagen), min, 4);
  const p = engine.computeRunProfile(lopenTot([45, 45, 45], 28), {}, {}, MA, MA);
  assert.equal(p.mode, 'herstart');
  const w = week(p, DRIE, { meso: metDoel() });
  assert.deepEqual(w.min, [23, 23, 23]);
  assert.ok(w.types.every(t => t === 'recovery'));
  assert.ok(week(engine.computeRunProfile(lopenTot([90, 90], 28), {}, {}, MA, MA), DRIE).min.every(m => m <= 30));
  assert.equal(engine.computeRunProfile(lopenTot([45], 21), {}, {}, MA, MA).mode, 'loper', 'pauze van 22 dagen');
  const terug = n => engine.computeRunProfile([...lopenTot([45, 45, 45], 30 + 7 * n),
    ...Array.from({ length: n }, (_, i) => makeRun({ date: dag(-7 * (i + 1)), durationSec: 23 * 60, distanceM: 4000 }))], {}, {}, MA, MA).mode;
  assert.deepEqual([1, 2].map(terug), ['herstart', 'loper']);
});

test('LOP-17: nieuwe intensiteit houdt de loopminuten gelijk', () => {
  const p = profiel([60, 45, 45]);
  const met = week(p, DRIE, { meso: { ...metDoel(), running_minutes_cap: 300 } });
  assert.ok(met.types.includes('critical_speed'));
  assert.ok(som(met.min) <= 150, String(met.min));
  assert.ok(som(week(p, DRIE, { meso: { running_minutes_cap: 300 } }).min) > 150);
});

test('LOP-18: eerste versnellingen na vier loopweken en op minstens twee loopdagen', () => {
  const dagen = [[0, 60], [3, 60]];
  const heeft = (p, d = dagen) => week(p, d).types.includes('strides');
  assert.equal(heeft(profiel([30, 30], { weeks: 4 })), true);
  assert.equal(heeft(profiel([30, 30], { weeks: 3 })), false);
  assert.equal(heeft(profiel([45]), [[0, 60]]), false);
  for (const [min, aantal, werk] of [[25, 4, 0.5], [30, 6, 1]]) {
    const s = planner.buildStridesSession(MA, min), b = s.blokken.find(x => x.herhalingen);
    assert.deepEqual([s.duration, b.herhalingen, b.duration, b.herstelBlok.duration], [min, aantal, werk, 1]);
    assert.ok(s.blokken.every(x => x.opGevoel && x.paceMinSec === undefined));
  }
});

test('LOP-19: tempowerk pas bij drie lopen en 90 minuten per week, dan ook in week 1', () => {
  const hard = p => week(p, DRIE, { meso: { ...metDoel(), running_minutes_cap: 300 } });
  assert.ok(hard(profiel([60, 45, 45], { weeks: 4 })).types.includes('critical_speed'));
  for (const hist of [[60, 60], [25, 25, 25]]) {
    const w = hard(profiel(hist));
    assert.ok(!w.types.includes('critical_speed'), String(hist));
    assert.ok(w.kinds.includes('run_quality_not_ready'), String(hist));
  }
});

test('LOP-20: weken tot het doel uit het profiel, en een melding bij een krappe datum', () => {
  const begin = engine.computeRunProfile([], {}, {}, MA, MA);
  assert.equal(engine.weeksToRunGoal('5k', begin), 15);
  assert.equal(engine.weeksToRunGoal('10k', begin), 22);
  assert.equal(engine.weeksToRunGoal('10k', profiel([20])), 17);
  assert.equal(engine.weeksToRunGoal('marathon', profiel([60])), 17);
  assert.equal(engine.weeksToRunGoal('5k', profiel([60, 60, 60])), 8);
  const ev = weken => [{ name: 'Tien', sport: 'running', preset: '10k', priority: 'A', date: dag(7 * weken - 1) }];
  assert.deepEqual(engine.runGoalWarnings(ev(10), begin).map(w => [w.kind, w.weeksNeeded, w.weeksLeft]), [['run_goal_tight', 22, 10]]);
  // De keuzes: 12 weken later, een kortere afstand alleen als die wel past, of doorgaan.
  assert.deepEqual(engine.runGoalWarnings(ev(10), begin)[0].options, [{ kind: 'later', date: dag(7 * 22 - 1) }, { kind: 'continue' }]);
  assert.deepEqual(engine.runGoalWarnings(ev(16), begin)[0].options, [{ kind: 'later', date: dag(7 * 22 - 1) }, { kind: 'shorter', preset: '5k', date: dag(7 * 16 - 1) }, { kind: 'continue' }]);
  assert.deepEqual(engine.runGoalWarnings(ev(22), begin), []);
  assert.deepEqual(engine.runGoalWarnings([{ ...ev(10)[0], sport: 'cycling' }], begin), []);
});

test('LOP-21: na een blessure 5% per week, geen nieuwe intensiteit, met melding', () => {
  const p = profiel([60, 45, 45], { settings: { runInjuryDate: dag(-14) } });
  const w = week(p, DRIE, { meso: { ...metDoel(), running_minutes_cap: 300 } });
  assert.ok(som(w.min) <= Math.floor(150 * 1.05));
  assert.ok(!w.types.includes('critical_speed'));
  assert.ok(w.kinds.includes('run_injury'));
  assert.equal(profiel([60], { settings: { runInjuryDate: dag(-400) } }).injury, null);
});

// ── LOP-22: bovengrens van de loopweek ───────────────────────────────────────
const ELKE_DAG = [0, 1, 2, 3, 4, 5, 6].map(d => [d, 180]);
// Weekrij zoals buildMacrocycle hem voor een loper maakt: 4 sessies, 180 minuten.
const STANDAARD = { sessies: 4 };
// Zonder drempeltempo geen kwaliteitsloop, dus geen week die daarom gelijk blijft (LOP-17).
const RUSTIG = { thresholdPace: null };
const lang = fase => ({ phase: fase, dominant_type: 'event',
  event_profile: engine.eventProfileForWeek(engine.deriveEventProfile({ sport: 'running', preset: 'marathon', duration_min: 240 }), fase, false, 'moderate') });

test('LOP-22: wie structureel meer dan 180 minuten loopt houdt zijn minuten en dagen', () => {
  const zes = week(profiel([80, 45, 45, 45, 45, 40]), ELKE_DAG, STANDAARD);
  assert.equal(zes.lopen.length, 6);
  assert.ok(som(zes.min) > 290 && som(zes.min) <= 300, String(zes.min));
  // Herstelweek en taper rekenen vanaf het eigen niveau.
  const herstel = week(profiel([80, 45, 45, 45, 45, 40]), ELKE_DAG, { ...STANDAARD, meso: { is_deload: true } });
  assert.ok(Math.abs(som(herstel.min) - 300 * CANON.RECOVERY_LOAD_FACTOR) <= 10, String(herstel.min));
  // Zeven dagen worden er hoogstens zes.
  assert.equal(week(profiel([45, 45, 45, 45, 45, 45, 45]), ELKE_DAG, STANDAARD).lopen.length, par('LOP-22', 'runOwnDaysMax'));
});

test('LOP-22: tot 180 minuten verandert er niets en één uitschieter telt niet', () => {
  const vier = week(profiel([60, 40, 40, 38]), ELKE_DAG, STANDAARD);
  assert.ok(som(vier.min) <= 180 && vier.lopen.length <= 4, String(vier.min));
  const acts = [...runHistory(MA, [45, 45, 45], 8), ...[0, 2, 4].map(d => makeRun({ date: dag(d - 7), durationSec: 5400, distanceM: 16000 }))];
  const p = engine.computeRunProfile(acts, {}, {}, MA, MA);
  assert.ok(p.referenceMinutes > 300 && p.ownMinutes < 180, `${p.referenceMinutes} ${p.ownMinutes}`);
  assert.ok(som(week(p, ELKE_DAG, STANDAARD).min) <= 180);
});

test('LOP-22: alleen een lang doel laat boven 180 minuten groeien, tot 64 km per week', () => {
  const p = profiel([80, 45, 45, 45]); // 215 min, 39 km
  assert.ok(som(week(p, ELKE_DAG, STANDAARD).min) <= 215);
  assert.ok(som(week(p, ELKE_DAG, { ...STANDAARD, meso: metDoel('base') }).min) <= 215);
  const groei = week(p, ELKE_DAG, { ...STANDAARD, meso: lang('base'), state: RUSTIG });
  assert.ok(som(groei.min) > 215 && som(groei.min) <= 236, String(groei.min));
  assert.ok(!groei.kinds.includes('run_volume_high'));
  // 400 min op 5:30 is 73 km: vasthouden, niet verlagen, met uitleg.
  const veel = week(profiel([120, 60, 60, 60, 50, 50]), ELKE_DAG, { ...STANDAARD, meso: lang('base'), state: RUSTIG });
  assert.ok(som(veel.min) > 385 && som(veel.min) <= 400, String(veel.min));
  assert.ok(veel.kinds.includes('run_volume_high'));
  // Net onder de grens groeit de week er niet overheen.
  const net = week(profiel([100, 60, 60, 60, 60]), ELKE_DAG, { ...STANDAARD, meso: lang('base'), state: RUSTIG });
  assert.ok(som(net.min) <= Math.round(par('LOP-22', 'runGrowthStopKm') * 5.5), String(net.min));
});

test('LOP-22: tijdvakken blijven het maximum en lopen als tweede sport verandert niet', () => {
  const p = profiel([80, 45, 45, 45, 45, 40]);
  assert.ok(week(p, [[0, 45], [2, 45], [4, 60]], STANDAARD).min.every((m, i) => m <= [45, 45, 60][i]));
  const tweede = week(p, ELKE_DAG, { sessies: 1, meso: { dominant_modality: 'cycling' } });
  assert.deepEqual([tweede.lopen.length, som(tweede.min) <= 45], [1, true]);
});
