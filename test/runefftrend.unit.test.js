'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert');
const engine = require('../engine');

const NOW = Date.parse('2026-12-20T12:00:00Z');
// Weglopen van 40 min, 10 km/u-ish; hr en snelheid per loop instelbaar.
function run(date, { hr = 140, v = 3.0, min = 40, type = 'Run', sport_type = 'Run', trainer = false, climb = 20, id } = {}) {
  return { id: id ?? date, type, sport_type, trainer, start_date: date + 'T08:00:00Z', moving_time: min * 60,
    average_heartrate: hr, average_speed: v, distance: v * min * 60, total_elevation_gain: climb, name: 'Loop ' + date };
}
const S = { lthrRun: 170, hrMax: 195 };

describe('computeRunningEfficiencyTrend', () => {
  test('EF = m/min per slag, alleen vergelijkbare duurlopen tellen', () => {
    const acts = [
      run('2026-12-01'), run('2026-12-05'), run('2026-12-10'),
      run('2026-12-11', { hr: 160 }),                    // boven 90% LTHR (153): geen duurloop
      run('2026-12-12', { min: 15 }),                    // korter dan 20 min
      run('2026-12-13', { sport_type: 'TrailRun' }),     // trail
      run('2026-12-14', { trainer: true }),              // loopband
      run('2026-12-15', { climb: 200 }),                 // > 15 m/km zonder hellingcorrectie
      { type: 'Ride', start_date: '2026-12-16T08:00:00Z', moving_time: 3600, average_heartrate: 130, average_speed: 8 },
    ];
    const r = engine.computeRunningEfficiencyTrend(acts, S, NOW);
    assert.strictEqual(r.n, 3);
    assert.strictEqual(r.hrBasis, 'lthr');
    assert.strictEqual(r.hrCap, 153);
    assert.strictEqual(r.series[0].ef, Math.round(3.0 * 60 / 140 * 100) / 100);
    assert.strictEqual(r.series[0].paceSecKm, 333);
  });

  test('zonder loop-LTHR: 83% HRmax als bovengrens, geen terugval op fiets-LTHR', () => {
    const r = engine.computeRunningEfficiencyTrend([run('2026-12-01', { hr: 150 })], { lthr: 200, hrMax: 190 }, NOW);
    assert.strictEqual(r.hrBasis, 'hrmax');
    assert.strictEqual(r.hrCap, 158);
    assert.strictEqual(r.n, 1);
  });

  test('minder dan drie duurlopen: geen reeks, wel het aantal', () => {
    const r = engine.computeRunningEfficiencyTrend([run('2026-12-01'), run('2026-12-08')], S, NOW);
    assert.deepStrictEqual(r.series, []);
    assert.strictEqual(r.n, 2);
  });

  test('geen lopen: null', () => {
    assert.strictEqual(engine.computeRunningEfficiencyTrend([], S, NOW), null);
  });

  test('ouder dan 180 dagen telt niet mee', () => {
    const r = engine.computeRunningEfficiencyTrend([run('2026-05-01'), run('2026-12-01'), run('2026-12-05'), run('2026-12-09')], S, NOW);
    assert.strictEqual(r.n, 3);
  });

  test('28-daags gemiddelde en stijgende richting bij sneller tempo op gelijke hartslag', () => {
    const dates = ['2026-10-30', '2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27', '2026-12-04', '2026-12-11', '2026-12-18'];
    const acts = dates.map((d, i) => run(d, { v: 2.8 + i * 0.05 }));
    const r = engine.computeRunningEfficiencyTrend(acts, S, NOW);
    assert.strictEqual(r.trend.trendDirection, 'improving');
    const last = r.series[r.series.length - 1];
    // 28 dagen terug vanaf 18-12 omvat 27-11, 04-12, 11-12 en 18-12.
    const exp = Math.round([4, 5, 6, 7].map(i => Math.round((2.8 + i * 0.05) * 60 / 140 * 100) / 100).reduce((s, v) => s + v, 0) / 4 * 100) / 100;
    assert.strictEqual(last.rollingEF, exp);
  });

  test('minder dan vijf lopen in 56 dagen: geen richting', () => {
    const r = engine.computeRunningEfficiencyTrend([run('2026-12-01'), run('2026-12-05'), run('2026-12-09')], S, NOW);
    assert.strictEqual(r.trend.trendDirection, 'insufficient_data');
  });

  test('zit in computeFullState', () => {
    const acts = [run('2026-12-01'), run('2026-12-05'), run('2026-12-09')];
    const fs = engine.computeFullState(acts, [], [], [], [], S, null, NOW);
    assert.strictEqual(fs.runningEfficiencyTrend.n, 3);
  });
});
