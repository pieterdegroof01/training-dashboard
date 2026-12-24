'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../engine');
const {
  computeETLForActivity, computeLoadMetrics,
  classifyTrainingModel, classifySession,
  readinessScore, detectOverreaching,
  computeMMP, computeMMPFull,
  powerProfileLevel, classifyRiderType,
  buildDailyETLSeries,
} = engine;
const { makeRide, makeRun, constantDailyETL, makePowerTimeline } = require('./helpers');

// ── computeETLForActivity — pad-selectie ────────────────────────────────────

describe('computeETLForActivity pad-selectie', () => {
  test('measured power → tssSource power', () => {
    const a = makeRide({ date: '2026-01-15', durationSec: 3600, watts: 280 });
    const r = computeETLForActivity(a, { ftp: 280 });
    assert.strictEqual(r.tssSource, 'power');
    assert.strictEqual(r.etl, 100);
  });

  test('unknown power → tssSource power_unverified', () => {
    const a = { ...makeRide({ date: '2026-01-15', durationSec: 3600, watts: 280 }), powerSource: 'unknown' };
    const r = computeETLForActivity(a, { ftp: 280 });
    assert.strictEqual(r.tssSource, 'power_unverified');
  });

  test('geen power maar lthr+HR → tssSource hr', () => {
    const a = {
      type: 'Ride',
      start_date: '2026-01-15T12:00:00Z',
      moving_time: 3600,
      average_heartrate: 150,
    };
    const r = computeETLForActivity(a, { ftp: 280, lthr: 155 });
    assert.strictEqual(r.tssSource, 'hr');
  });

  test('niets bruikbaar → tssSource fallback', () => {
    const a = { type: 'Ride', start_date: '2026-01-15T12:00:00Z', moving_time: 3600 };
    const r = computeETLForActivity(a, { ftp: 280 });
    assert.strictEqual(r.tssSource, 'fallback');
  });
});

describe('computeETLForActivity cap en unreliable venster', () => {
  test('reken-TSS > 400 → etl exact 400', () => {
    // IF = 300/100 = 3.0, 1h → TSS = 900 → capped at 400
    const a = makeRide({ date: '2026-01-15', durationSec: 3600, watts: 300, npWatts: 300 });
    const r = computeETLForActivity(a, { ftp: 100 });
    assert.strictEqual(r.etl, 400);
  });

  test('unreliable-power-venster → tssSource fallback', () => {
    const a = {
      ...makeRide({ date: '2025-06-15', durationSec: 3600, watts: 280 }),
      suffer_score: 80,
    };
    const r = computeETLForActivity(a, {
      ftp: 280,
      unreliablePowerStart: '2025-01-01',
      unreliablePowerEnd:   '2025-12-31',
    });
    assert.strictEqual(r.tssSource, 'fallback');
    assert.strictEqual(r.etl, 80); // suffer_score * sufferFactor(1.0)
  });
});

// ── buildDailyETLSeries — looprTSS deelt de endurance-PMC-as (R9) ───────────

describe('buildDailyETLSeries met een loop op drempeltempo', () => {
  test('week met één loop op drempeltempo → runningDailyETL en enduranceDailyETL beide 100 op die dag', () => {
    const thresholdPace = 300;
    const run = makeRun({ date: '2026-07-08', durationSec: 3600, avgSpeed: 1000 / thresholdPace });
    const { runningDailyETL, enduranceDailyETL } = buildDailyETLSeries([run], [], { thresholdPace });
    assert.strictEqual(runningDailyETL['2026-07-08'], 100);
    assert.strictEqual(enduranceDailyETL['2026-07-08'], 100);
  });
});

// ── computeLoadMetrics ──────────────────────────────────────────────────────

describe('computeLoadMetrics', () => {
  test('lege input → alles nul', () => {
    const m = computeLoadMetrics({}, '2026-01-15');
    assert.strictEqual(m.atl, 0);
    assert.strictEqual(m.ctl, 0);
    assert.strictEqual(m.tsb, 0);
    assert.strictEqual(m.acwr, 0);
  });

  test('sd <= 0.5 en load > 0 → monotony 5', () => {
    // Constante load → sd = 0, monotony = 5
    const etl = constantDailyETL('2026-01-01', 7, 100);
    const m = computeLoadMetrics(etl, '2026-01-07');
    assert.strictEqual(m.monotony, 5);
  });

  test('sd <= 0.5 en load = 0 → monotony 0', () => {
    const etl = constantDailyETL('2026-01-01', 7, 0);
    const m = computeLoadMetrics(etl, '2026-01-07');
    assert.strictEqual(m.monotony, 0);
  });

  test('history bevat één entry per dag van eerste ETL-dag t/m asOfDate', () => {
    const etl = { '2026-01-05': 100 };
    const m = computeLoadMetrics(etl, '2026-01-07');
    const days = Object.keys(m.history).sort();
    assert.deepStrictEqual(days, ['2026-01-05', '2026-01-06', '2026-01-07']);
  });
});

// ── classifyTrainingModel — exacte drempels ─────────────────────────────────

describe('classifyTrainingModel', () => {
  test('(0.80,0.05,0.15) → polarized', () => {
    assert.strictEqual(classifyTrainingModel(0.80, 0.05, 0.15), 'polarized');
  });

  test('(0.55,0.30,0.15) → threshold-heavy', () => {
    assert.strictEqual(classifyTrainingModel(0.55, 0.30, 0.15), 'threshold-heavy');
  });

  test('(0.78,0.14,0.08) → pyramidal', () => {
    assert.strictEqual(classifyTrainingModel(0.78, 0.14, 0.08), 'pyramidal');
  });

  test('(0.90,0.05,0.04) → volume-only', () => {
    assert.strictEqual(classifyTrainingModel(0.90, 0.05, 0.04), 'volume-only');
  });

  test('lowFrac < 0.5 → mixed/onbekend', () => {
    assert.strictEqual(classifyTrainingModel(0.40, 0.40, 0.20), 'mixed/onbekend');
  });
});

// ── classifySession ─────────────────────────────────────────────────────────

describe('classifySession', () => {
  test('< 60 samples → sessionType onbekend', () => {
    const tl = makePowerTimeline([{ dur: 59, watts: 200 }]);
    const r = classifySession(tl, 280);
    assert.strictEqual(r.sessionType, 'onbekend');
  });

  test('ftp ontbreekt → sessionType onbekend', () => {
    const tl = makePowerTimeline([{ dur: 200, watts: 200 }]);
    const r = classifySession(tl, null);
    assert.strictEqual(r.sessionType, 'onbekend');
  });

  test('4 gelijke hoge-intensiteitsblokken → gestructureerde intervals, boutCount>=3, CV<0.40', () => {
    const ftp = 300;
    const high = Math.round(ftp * 0.95); // 285 — ruim boven 0.88*ftp (264)
    const low  = Math.round(ftp * 0.50); // 150 — ruim onder drempel
    // 4 × 200s werk met 60s rust, omsloten door warmup/cooldown van 60s
    const tl = makePowerTimeline([
      { dur: 60, watts: low },
      { dur: 200, watts: high }, { dur: 60, watts: low },
      { dur: 200, watts: high }, { dur: 60, watts: low },
      { dur: 200, watts: high }, { dur: 60, watts: low },
      { dur: 200, watts: high },
      { dur: 60, watts: low },
    ]);
    const r = classifySession(tl, ftp);
    assert.strictEqual(r.sessionType, 'gestructureerde intervals');
    assert.ok(r.boutCount >= 3, `boutCount ${r.boutCount} < 3`);
    assert.ok(r.boutDurationCV < 0.40, `boutDurationCV ${r.boutDurationCV} >= 0.40`);
  });

  test('vlakke rit rond 60% FTP → steady endurance, boutCount <= 1', () => {
    const ftp = 300;
    const tl = makePowerTimeline([{ dur: 1200, watts: Math.round(ftp * 0.60) }]);
    const r = classifySession(tl, ftp);
    assert.strictEqual(r.sessionType, 'steady endurance');
    assert.ok(r.boutCount <= 1, `boutCount ${r.boutCount} > 1`);
  });
});

// ── readinessScore ──────────────────────────────────────────────────────────

describe('readinessScore', () => {
  const emGood = { tsb: 0, acwr: 1.0, monotony: 1.0, ctl: 50, atl: 50 };

  test('total altijd 0..100', () => {
    const r = readinessScore(emGood, null, null, 75, null, {});
    assert.ok(r.total >= 0 && r.total <= 100, `total ${r.total} buiten [0,100]`);
  });

  test('acwr 1.0 geeft hogere acwr-bijdrage dan acwr 1.6', () => {
    const r0 = readinessScore({ ...emGood, acwr: 1.0 }, null, null, 75, null, {});
    const r1 = readinessScore({ ...emGood, acwr: 1.6 }, null, null, 75, null, {});
    assert.ok(r0.breakdown.acwr > r1.breakdown.acwr,
      `acwr-bijdrage bij 1.0 (${r0.breakdown.acwr}) <= bij 1.6 (${r1.breakdown.acwr})`);
    // acwr > 1.5 nult de component
    assert.strictEqual(r1.breakdown.acwr, 0);
  });

  test('worst-case inputs leveren total >= 0', () => {
    const emBad = { tsb: -60, acwr: 2.0, monotony: 5.0, ctl: 10, atl: 60 };
    const r = readinessScore(emBad, null, null, 75, null, {});
    assert.ok(r.total >= 0);
  });
});

// ── nutritionSummary ────────────────────────────────────────────────────────

describe('nutritionSummary', () => {
  const NOW = Date.parse('2026-12-15T10:00:00Z');

  test('venster is 7 kalenderdagen t/m vandaag, niet de laatste 7 invoeren', () => {
    const nutrition = {
      '2026-11-01': { kcal: 900, protein: 50 },   // oud: valt buiten het venster
      '2026-12-08': { kcal: 9999, protein: 999 }, // 8 dagen terug: buiten
      '2026-12-09': { kcal: 2000, protein: 180 },
      '2026-12-12': { kcal: 2400, protein: 200 },
      '2026-12-15': { kcal: 2200, protein: 190, carbs: 250, fat: 70 },
      '2026-12-16': { kcal: 5000, protein: 500 }, // toekomst: buiten
    };
    const ns = engine.nutritionSummary(nutrition, { '2026-12-10': '95' }, NOW);
    assert.equal(ns.windowStart, '2026-12-09');
    assert.equal(ns.windowEnd, '2026-12-15');
    assert.equal(ns.daysLogged, 3);
    assert.equal(ns.avgKcal, 2200);
    assert.equal(ns.avgProtein, 190);
    assert.equal(ns.avgCarbs, 250); // alleen over dagen met carbs
    assert.equal(ns.avgFat, 70);
    assert.equal(ns.weightUsed, 95);
    assert.equal(ns.weightDate, '2026-12-10');
    assert.equal(ns.proteinPerKg, 2);
  });

  test('zonder gewicht geen g/kg en geen 100 kg-aanname', () => {
    const ns = engine.nutritionSummary({ '2026-12-15': { kcal: 2000, protein: 150 } }, {}, NOW);
    assert.equal(ns.weightUsed, null);
    assert.equal(ns.weightDate, null);
    assert.equal(ns.proteinPerKg, null);
    assert.equal(ns.avgProtein, 150);
  });

  test('leeg venster levert nulls en daysLogged 0', () => {
    const ns = engine.nutritionSummary({}, null, NOW);
    assert.equal(ns.daysLogged, 0);
    assert.equal(ns.avgKcal, null);
    assert.equal(ns.avgCarbs, null);
  });

  test('macroTargets: 2,0 g/kg eiwit, 25% vet, kh rest; 4/4/9 telt op tot het kcal-doel', () => {
    const t = engine.macroTargets(2600, 95);
    assert.equal(t.kcal, 2600);
    assert.equal(t.proteinG, 190);
    assert.equal(t.fatG, 72);       // 650 kcal / 9
    assert.equal(t.carbsG, 298);    // (2600 - 760 - 648) / 4
    assert.equal(t.feasible, true);
    const sum = t.proteinG * 4 + t.carbsG * 4 + t.fatG * 9;
    assert.ok(Math.abs(sum - 2600) <= 4, 'som ' + sum);
  });

  test('macroTargets: zonder kcal-doel null, zonder gewicht geen eiwit/kh (geen 100 kg)', () => {
    assert.equal(engine.macroTargets(null, 95), null);
    assert.equal(engine.macroTargets('', 95), null);
    const t = engine.macroTargets(2400, null);
    assert.equal(t.kcal, 2400);
    assert.equal(t.fatG, 67);
    assert.equal(t.proteinG, null);
    assert.equal(t.carbsG, null);
    assert.equal(t.feasible, null);
  });

  test('macroTargets: eiwit + vet boven kcal-doel geeft kh 0 en feasible false', () => {
    const t = engine.macroTargets(1000, 120); // 240 g eiwit = 960 kcal + 250 kcal vet
    assert.equal(t.carbsG, 0);
    assert.equal(t.feasible, false);
  });

  test('computeFullState: macroTargets uit settings.targetKcalPerDay en laatste weging', () => {
    const st = engine.computeFullState([], [], { '2026-12-14': '94' }, {}, {}, { targetKcalPerDay: 2500 }, null, NOW);
    assert.equal(st.nutritionSummary.macroTargets.proteinG, 188);
    assert.equal(st.nutritionSummary.macroTargets.kcal, 2500);
    const st2 = engine.computeFullState([], [], {}, {}, {}, {}, null, NOW);
    assert.equal(st2.nutritionSummary.macroTargets, null);
  });

  test('computeFullState: currentWeight null zonder gewicht, nutritionSummary aanwezig', () => {
    const st = engine.computeFullState([], [], {}, { '2026-12-14': { kcal: 2100, protein: 170 } }, {}, {}, null, NOW);
    assert.equal(st.currentWeight, null);
    assert.equal(st.nutritionSummary.daysLogged, 1);
    assert.equal(st.nutritionSummary.proteinPerKg, null);
  });

  test('readiness-voeding: <3 gelogde dagen in het venster blijft neutraal ondanks oude invoer', () => {
    const nutrition = {
      '2026-11-01': { kcal: 800, protein: 40 }, '2026-11-02': { kcal: 800, protein: 40 },
      '2026-11-03': { kcal: 800, protein: 40 }, '2026-12-15': { kcal: 800, protein: 40 },
    };
    const st = engine.computeFullState([], [], { '2026-12-10': 95 }, nutrition, {}, {}, null, NOW);
    assert.equal(st.readiness.breakdown.nutrition, 4); // round(5 × 0.8)
  });

  test('readiness-voeding: zonder gewicht is de eiwitdeelscore neutraal, niet nul', () => {
    const days = { '2026-12-13': { kcal: 2500, protein: 100 }, '2026-12-14': { kcal: 2500, protein: 100 }, '2026-12-15': { kcal: 2500, protein: 100 } };
    const st = engine.computeFullState([], [], {}, days, {}, {}, null, NOW);
    assert.equal(st.readiness.breakdown.nutrition, 6); // round((2.5 + 5) × 0.8)
  });
});

// ── computeMMP / computeMMPFull ─────────────────────────────────────────────

describe('computeMMP', () => {
  test('geeft de bekende max terug voor de gevraagde duur (±1W)', () => {
    // 120s at 100W, 60s at 300W, 120s at 100W → MMP[60] = 300
    const tl = [
      ...Array(120).fill(null).map(() => ({ w: 100 })),
      ...Array(60).fill(null).map(() => ({ w: 300 })),
      ...Array(120).fill(null).map(() => ({ w: 100 })),
    ];
    const mmp = computeMMP(tl, [60]);
    assert.ok(mmp !== null);
    assert.ok(Math.abs(mmp[60] - 300) <= 1, `MMP[60] = ${mmp[60]}, verwacht 300`);
  });

  test('< 60 samples → null', () => {
    const tl = Array(59).fill(null).map(() => ({ w: 200 }));
    assert.strictEqual(computeMMP(tl, [10]), null);
  });
});

describe('computeMMPFull', () => {
  test('1-sec max correct, duur-max correct (±1W)', () => {
    // 60s at 100W, 10s at 400W, 60s at 100W
    const tl = [
      ...Array(60).fill(null).map(() => ({ w: 100 })),
      ...Array(10).fill(null).map(() => ({ w: 400 })),
      ...Array(60).fill(null).map(() => ({ w: 100 })),
    ];
    const full = computeMMPFull(tl);
    assert.ok(full !== null);
    assert.ok(Math.abs(full[0] - 400) <= 1,  `MMP[1s] = ${full[0]}, verwacht 400`);
    assert.ok(Math.abs(full[9] - 400) <= 1,  `MMP[10s] = ${full[9]}, verwacht 400`);
  });

  test('< 10 samples → null', () => {
    assert.strictEqual(computeMMPFull(Array(9).fill({ w: 200 })), null);
  });
});

// ── powerProfileLevel — Coggan niveau-interpolatie ──────────────────────────

describe('powerProfileLevel', () => {
  test('onder de ondergrens clamped naar niveau 0', () => {
    const r = engine.powerProfileLevel(1.0, '20min');
    assert.strictEqual(r.level, 0);
    assert.strictEqual(r.category, 'Untrained');
  });

  test('boven de bovengrens clamped naar niveau 8', () => {
    const r = engine.powerProfileLevel(7.0, '20min');
    assert.strictEqual(r.level, 8);
    assert.strictEqual(r.category, 'World Class');
  });

  test('FTP ondergrens Very Good (4.09) → niveau 4, Very Good', () => {
    const r = engine.powerProfileLevel(4.09, '20min');
    assert.strictEqual(r.level, 4);
    assert.strictEqual(r.category, 'Very Good');
  });

  test('FTP exact op Excellent-ondergrens (4.62) → niveau 5, Excellent', () => {
    const r = engine.powerProfileLevel(4.62, '20min');
    assert.strictEqual(r.level, 5);
    assert.strictEqual(r.category, 'Excellent');
  });

  test('interpolatie midden tussen twee breekpunten', () => {
    // 20min: Good-low 3.47, Very Good-low 4.09. Midden = 3.78 → niveau ~3.5.
    const r = engine.powerProfileLevel(3.78, '20min');
    assert.ok(Math.abs(r.level - 3.5) < 0.02, `verwacht ~3.5, kreeg ${r.level}`);
    assert.strictEqual(r.category, 'Good');
  });

  test('5s-as gebruikt eigen schaal (18.60 → niveau 5)', () => {
    const r = engine.powerProfileLevel(18.60, '5s');
    assert.strictEqual(r.level, 5);
    assert.strictEqual(r.category, 'Excellent');
  });

  test('onbekende duur geeft null', () => {
    const r = engine.powerProfileLevel(5.0, '10min');
    assert.strictEqual(r.level, null);
  });

  test('nul of negatief vermogen geeft null', () => {
    assert.strictEqual(engine.powerProfileLevel(0, '20min').level, null);
  });
});

// ── classifyRiderType — rennerstype uit niveaus ─────────────────────────────

describe('classifyRiderType', () => {
  test('duur-dominant met FTP sterkste → Tijdritrenner', () => {
    const r = engine.classifyRiderType({ '5s': 2.0, '1min': 2.5, '5min': 4.0, '20min': 4.3 });
    assert.strictEqual(r.type, 'Tijdritrenner');
  });

  test('duur-dominant met 5min sterkste → Klimmer / VO₂-type', () => {
    const r = engine.classifyRiderType({ '5s': 2.0, '1min': 2.5, '5min': 4.5, '20min': 3.8 });
    assert.strictEqual(r.type, 'Klimmer / VO₂-type');
  });

  test('sprint-dominant met 5s sterkste → Sprinter', () => {
    const r = engine.classifyRiderType({ '5s': 5.0, '1min': 4.2, '5min': 2.5, '20min': 2.3 });
    assert.strictEqual(r.type, 'Sprinter');
  });

  test('sprint-dominant met 1min sterkste → Puncheur', () => {
    const r = engine.classifyRiderType({ '5s': 4.0, '1min': 4.3, '5min': 2.8, '20min': 2.6 });
    assert.strictEqual(r.type, 'Puncheur');
  });

  test('gebalanceerd → Allrounder', () => {
    const r = engine.classifyRiderType({ '5s': 3.5, '1min': 3.6, '5min': 3.7, '20min': 3.5 });
    assert.strictEqual(r.type, 'Allrounder');
  });

  test('ontbrekende as → type null met uitleg', () => {
    const r = engine.classifyRiderType({ '5s': 3.0, '1min': null, '5min': 3.5, '20min': 3.6 });
    assert.strictEqual(r.type, null);
    assert.ok(r.description.length > 0);
  });
});

// ── rollingFtp — hoogste measured waarde, geschat vermogen genegeerd ────────

describe('rollingFtp — hoogste measured waarde ipv mediaan', () => {
  test('kiest hoogste NP, niet de mediaan, bij drie measured ritten', () => {
    const activities = [
      makeRide({ date: '2026-06-01', durationSec: 1200, watts: 250, npWatts: 250 }),
      makeRide({ date: '2026-06-05', durationSec: 1200, watts: 300, npWatts: 300 }),
      makeRide({ date: '2026-06-10', durationSec: 1200, watts: 270, npWatts: 270 }),
    ];
    const r = engine.rollingFtp(activities, { ftp: 280 }, '2026-06-15');
    assert.strictEqual(r.ftp, Math.round(300 * 0.95));
  });

  test('bij twee measured ritten wordt de hoogste gepakt, niet de laagste', () => {
    const activities = [
      makeRide({ date: '2026-06-01', durationSec: 1200, watts: 240, npWatts: 240 }),
      makeRide({ date: '2026-06-10', durationSec: 1200, watts: 310, npWatts: 310 }),
    ];
    const r = engine.rollingFtp(activities, { ftp: 280 }, '2026-06-15');
    assert.strictEqual(r.ftp, Math.round(310 * 0.95));
  });

  test('Strava-geschat vermogen wordt volledig genegeerd, ook als het hoger is', () => {
    const activities = [
      makeRide({ date: '2026-06-01', durationSec: 1200, watts: 260, npWatts: 260 }),
      { ...makeRide({ date: '2026-06-10', durationSec: 1200, watts: 400, npWatts: 400 }), powerSource: 'estimated', device_watts: false },
    ];
    const r = engine.rollingFtp(activities, { ftp: 280 }, '2026-06-15');
    assert.strictEqual(r.ftp, Math.round(260 * 0.95));
  });

  test('geen measured/unknown ritten in venster → null, bestaande fallback blijft intact', () => {
    const activities = [
      { ...makeRide({ date: '2026-06-10', durationSec: 1200, watts: 400, npWatts: 400 }), powerSource: 'estimated', device_watts: false },
    ];
    const r = engine.rollingFtp(activities, { ftp: 280 }, '2026-06-15');
    assert.strictEqual(r, null);
  });
});

// ── runMinutesInWeek — weekgrens UTC, alleen loopactiviteiten ────────────────

describe('runMinutesInWeek', () => {
  test('run op de zondag telt mee, run op de maandag erna niet (weekgrens)', () => {
    const activities = [
      makeRun({ date: '2026-07-19', durationSec: 1800 }), // zondag, laatste dag van het venster
      makeRun({ date: '2026-07-20', durationSec: 3600 }), // maandag erna, buiten het venster
    ];
    assert.strictEqual(engine.runMinutesInWeek(activities, '2026-07-13'), 30);
  });

  test('niet-loopactiviteit telt niet mee', () => {
    const activities = [
      makeRide({ date: '2026-07-14', durationSec: 3600, watts: 200 }),
    ];
    assert.strictEqual(engine.runMinutesInWeek(activities, '2026-07-13'), 0);
  });

  test('geen treffers geeft 0', () => {
    assert.strictEqual(engine.runMinutesInWeek([], '2026-07-13'), 0);
  });
});

describe('strengthContextForActivity', () => {
  const { strengthContextForActivity } = engine;
  const ride = '2026-12-12T08:00:00Z';
  const squats = n => [{ title: 'Squat (Barbell)', sets: Array.from({ length: n }, () => ({ type: 'normal', reps: 6, weight_kg: 100, rpe: 9 })) }];
  test('geen workouts geeft null', () => {
    assert.strictEqual(strengthContextForActivity([], ride), null);
    assert.strictEqual(strengthContextForActivity(null, ride), null);
  });
  test('workout na de rit telt niet mee', () => {
    assert.strictEqual(strengthContextForActivity([{ start_time: '2026-12-12T18:00:00Z', title: 'Legs' }], ride), null);
  });
  test('Legs 20 uur ervoor', () => {
    const r = strengthContextForActivity([
      { start_time: '2026-12-10T08:00:00Z', title: 'Push' },
      { start_time: '2026-12-11T12:00:00Z', title: 'Legs', exercises: squats(8) },
    ], ride);
    assert.strictEqual(r.hoursSinceStrength, 20);
    assert.strictEqual(r.lastStrengthWasLegs, true);
    assert.strictEqual(r.lastStrengthTitle, 'Legs');
  });
  test('benen volgen de oefeningen (C5m), niet de titel', () => {
    const at = start_time => ({ start_time });
    const full = strengthContextForActivity([{ ...at('2026-12-11T12:00:00Z'), title: 'Full body', exercises: squats(8) }], ride);
    assert.strictEqual(full.lastStrengthWasLegs, true);
    const naam = strengthContextForActivity([{ ...at('2026-12-11T12:00:00Z'), title: 'Legendary push', exercises: [] }], ride);
    assert.strictEqual(naam.lastStrengthWasLegs, false);
  });
  test('ouder dan 7 dagen geeft null', () => {
    assert.strictEqual(strengthContextForActivity([{ start_time: '2026-12-01T08:00:00Z', title: 'Pull' }], ride), null);
  });
});

// ── nutritionReadiness (M7): één bron voor readiness en de Voeding-uitleg ──
describe('nutritionReadiness', () => {
  const { nutritionReadiness, NUTRITION_READINESS } = require('../engine');
  const day = (kcal, protein) => ({ kcal, protein });
  test('<3 dagen: neutraal 5 → 4 punten', () => {
    const r = nutritionReadiness([day(2500, 180), day(2500, 180)], 90);
    assert.equal(r.score, 4); assert.equal(r.neutral, 'days'); assert.equal(r.proteinPoints, null);
  });
  test('drempels: 2,0 g/kg en 1800 kcal → 5 + 5 = 10, keer 0,8 = 8', () => {
    const r = nutritionReadiness([day(2000, 180), day(2000, 180), day(2000, 180)], 90);
    assert.deepEqual([r.proteinPoints, r.kcalPoints, r.score], [5, 5, 8]);
  });
  test('1,6 g/kg en 1500 kcal → 3 + 3 = 6, keer 0,8 = 5', () => {
    const r = nutritionReadiness([day(1600, 150), day(1600, 150), day(1600, 150)], 90);
    assert.deepEqual([r.proteinPoints, r.kcalPoints, r.score], [3, 3, 5]);
  });
  test('zonder gewicht telt eiwit neutraal (2,5)', () => {
    const r = nutritionReadiness([day(1600, 150), day(1600, 150), day(1600, 150)], null);
    assert.equal(r.proteinPoints, NUTRITION_READINESS.neutralPart); assert.equal(r.neutral, 'weight');
  });
  test('half gelogde dagen tellen niet als ondervoeding: computeFullState blijft neutraal', () => {
    const NOW = Date.parse('2026-12-15T10:00:00Z');
    const half = Object.fromEntries(['09', '10', '11', '12', '13', '14'].map(d => ['2026-12-' + d, day(140, 10)]));
    const run = n => engine.computeFullState([], [], { '2026-12-14': '90' }, n, {}, {}, null, NOW);
    const st = run(half);
    assert.equal(st.readiness.breakdown.nutrition, 4);
    assert.equal(st.readiness.total, run({}).readiness.total);
    assert.equal(st.nutritionSummary.daysLogged, 0);
    assert.equal(st.nutritionSummary.daysPartial, 6);
    assert.equal(st.nutritionSummary.avgKcal, null);
  });
  test('half gelogde dagen verlagen het gemiddelde van volledige dagen niet', () => {
    const NOW = Date.parse('2026-12-15T10:00:00Z');
    const w = engine.nutritionWindow({ '2026-12-10': day(2400, 180), '2026-12-11': day(2400, 180), '2026-12-12': day(2400, 180), '2026-12-13': day(140, 10) }, NOW);
    assert.equal(w.partialDays, 1);
    assert.equal(nutritionReadiness(w.entries, 90).score, 8);
  });
  test('grens volledige dag: 1500 wel, 1499 niet; alleen eiwit telt mee, leeg niet', () => {
    assert.deepEqual([day(1500, 100), day(1499, 100), day(null, 150), day(0, 0), {}, null].map(engine.nutritionDayComplete), [true, false, true, false, false, false]);
  });
  test('readinessScore gebruikt dezelfde uitkomst', () => {
    const em = { tsb: 0, acwr: 1.0, monotony: 1.2 };
    const recent = [day(1600, 150), day(1600, 150), day(1600, 150)];
    assert.equal(readinessScore(em, null, recent, 90, null, {}).breakdown.nutrition, nutritionReadiness(recent, 90).score);
  });
});

describe('detectPlateau: relatieve krachtdrempel (M5)', () => {
  const { detectPlateau } = require('../engine');
  const lift = (exercise, vals) => ({ exercise, months: vals.map((e1rm, i) => ({ month: '2026-0' + (i + 1), e1rm })) });
  test('2 kg op een lichte isolatieoefening is progressie, geen plateau', () => {
    const r = detectPlateau({ liftTrends: [lift('Lateral Raise', [20, 21, 22])] }, true);
    assert.strictEqual(r.filter(p => p.domain === 'strength').length, 0);
  });
  test('2,5 kg op een zware squat is binnen de meetruis, dus plateau', () => {
    const r = detectPlateau({ liftTrends: [lift('Squat', [120, 121, 122.5])] }, true);
    assert.strictEqual(r.filter(p => p.domain === 'strength').length, 1);
  });
  test('een oefening die maanden geleden stopte is geen plateau meer', () => {
    const t = { liftTrends: [lift('Squat', [120, 121, 122.5])] }; // jan t/m mrt
    assert.strictEqual(detectPlateau(t, true, '2026-04-10').length, 1);
    assert.strictEqual(detectPlateau(t, true, '2026-09-10').length, 0);
    const gaten = { liftTrends: [{ exercise: 'Squat', months: ['2025-03', '2025-10', '2026-04'].map(month => ({ month, e1rm: 120 })) }] };
    assert.strictEqual(detectPlateau(gaten, true, '2026-04-10').length, 0);
  });
});
