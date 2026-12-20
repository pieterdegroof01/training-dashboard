'use strict';
// M5 stap 3: CTL/ATL/TSB-prognose tot het A-doel volgens plan (engine.projectCtl).
// Canon: docs/PeakForm_Trainingstheorie.md, secties "Het Fitness-Vermoeidheidsmodel"
// en "Tapering: de kunst van het aftapereren".
const { test, describe } = require('node:test');
const assert = require('node:assert');
const { projectCtl, computeTrainingPlan, computeLoadMetrics, RACE_DAY_TSB_BAND } = require('../engine');

const at = iso => Date.parse(iso + 'T10:00:00Z');
const NOW = at('2026-12-16'); // woensdag
const PARAMS = { rampCapCtlPerWeek: 6, loadWeeksBeforeRecovery: 3, timeBudgetHighMinHours: 12, timeBudgetModerateMinHours: 6 };

function history(days, perDay, untilISO) {
  const out = {};
  const end = Date.parse(untilISO + 'T00:00:00Z');
  for (let i = days; i >= 1; i--) out[new Date(end - i * 86400000).toISOString().slice(0, 10)] = perDay;
  return out;
}
function plan(events, ctl = 60) {
  return computeTrainingPlan({ goalEvents: events, goals: { mode: 'event' }, athleteParams: PARAMS },
    { metrics: { ctl, history: {} }, nowMs: NOW, settings: {} });
}

describe('projectCtl', () => {
  const etl = history(120, 60, '2026-12-16');
  const tp = plan([{ name: 'Tijdrit', date: '2027-04-18', priority: 'A' }]);

  test('loopt tot het A-doel en start op de echte stand van gisteren', () => {
    const p = projectCtl({ enduranceDailyETL: etl, trainingPlan: tp, nowMs: NOW });
    assert.strictEqual(p.eventDate, '2027-04-18');
    assert.strictEqual(p.endDate, '2027-04-18');
    assert.strictEqual(p.daily[0].date, '2026-12-16');
    assert.strictEqual(p.daily[p.daily.length - 1].date, '2027-04-18');
    const real = computeLoadMetrics(etl, '2026-12-15');
    assert.strictEqual(p.start.ctl, real.history['2026-12-15'].ctl);
    assert.strictEqual(p.start.atl, real.history['2026-12-15'].atl);
  });

  test('weken zonder weekschema volgen het weekdoel van de macrocyclus', () => {
    const p = projectCtl({ enduranceDailyETL: etl, trainingPlan: tp, nowMs: NOW });
    const row = tp.macrocycle[2];
    const days = p.daily.filter(d => d.date >= row.week_start).slice(0, 7);
    const sum = days.reduce((t, d) => t + d.load, 0);
    assert.ok(Math.abs(sum - row.endurance_tss_target) <= 4, `week ${sum} vs doel ${row.endurance_tss_target}`);
    assert.ok(days.every(d => d.source === 'macro'));
  });

  test('huidige week: al gedaan telt af van het weekdoel', () => {
    const done = { ...etl, '2026-12-14': 200, '2026-12-15': 100 };
    const p = projectCtl({ enduranceDailyETL: done, trainingPlan: tp, nowMs: NOW });
    const left = p.daily.filter(d => d.date <= '2026-12-20').reduce((t, d) => t + d.load, 0);
    const target = tp.macrocycle[0].endurance_tss_target;
    assert.ok(Math.abs(left - Math.max(0, target - 300)) <= 3, `rest ${left} vs ${target - 300}`);
  });

  test('week met weekschema gebruikt de geplande fiets- en loopsessies, niet het weekdoel', () => {
    const weekPlan = {
      '2026-12-15': [{ type: 'cycling', targetTSS: 80, matchedActivityId: 1 }],
      '2026-12-17': [{ type: 'cycling', targetTSS: 90 }, { type: 'strength', targetTSS: 50 }],
      '2026-12-19': [{ type: 'running', targetTSS: 40 }, { type: 'cycling', targetTSS: 60, missed: true }],
    };
    const p = projectCtl({ enduranceDailyETL: etl, trainingPlan: tp, weekPlan, nowMs: NOW });
    const byDate = Object.fromEntries(p.daily.map(d => [d.date, d]));
    assert.strictEqual(byDate['2026-12-17'].load, 90);
    assert.strictEqual(byDate['2026-12-18'].load, 0);
    assert.strictEqual(byDate['2026-12-19'].load, 40);
    assert.strictEqual(byDate['2026-12-17'].source, 'plan');
    assert.strictEqual(byDate['2026-12-21'].source, 'macro');
  });

  test('vorm op de wedstrijddag is de stand aan het eind van de dag ervoor, met canonband', () => {
    const p = projectCtl({ enduranceDailyETL: etl, trainingPlan: tp, nowMs: NOW });
    const prev = p.daily.find(d => d.date === '2027-04-17');
    assert.strictEqual(p.atEvent.tsb, prev.tsb);
    assert.strictEqual(p.atEvent.ctl, prev.ctl);
    assert.deepStrictEqual(p.raceTsbBand, RACE_DAY_TSB_BAND);
    // Taper en raceweek laten de vorm oplopen ten opzichte van vier weken eerder.
    const before = p.daily.find(d => d.date === '2027-03-20');
    assert.ok(p.atEvent.tsb > before.tsb);
    assert.ok(['below', 'in_band', 'above'].includes(p.atEvent.tsbVerdict));
  });

  test('zonder A-doel loopt de prognose tot het eind van de macrocyclus', () => {
    const tp0 = plan([]);
    const p = projectCtl({ enduranceDailyETL: etl, trainingPlan: tp0, nowMs: NOW });
    assert.strictEqual(p.eventDate, null);
    assert.strictEqual(p.atEvent, null);
    const last = tp0.macrocycle[tp0.macrocycle.length - 1].week_start;
    assert.ok(p.endDate > last);
  });

  test('deterministisch en zonder plan null', () => {
    const a = projectCtl({ enduranceDailyETL: etl, trainingPlan: tp, nowMs: NOW });
    const b = projectCtl({ enduranceDailyETL: etl, trainingPlan: tp, nowMs: NOW });
    assert.deepStrictEqual(a, b);
    assert.strictEqual(projectCtl({ enduranceDailyETL: etl, trainingPlan: null, nowMs: NOW }), null);
  });
});
