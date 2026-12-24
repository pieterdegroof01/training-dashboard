'use strict';
// Domein LOP van het regelregister (docs/canon/regels/LOP.json). Regels die de
// code al uitvoert worden tegen engine en planner getoetst; regels met
// engine_volgt alleen op onderlinge samenhang, tot CAN09a ze in de planner zet.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const CANON = require('../canonConstants.generated');
const engine = require('../engine');
const planner = require('../planner');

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
