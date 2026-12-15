'use strict';
const test = require('node:test');
const assert = require('node:assert');
const engine = require('../engine');
const { activityLoads } = require('../activityFeed');
const { makeRide, makeRun } = require('./helpers');

// De feed moet per activiteit precies het getal tonen dat de PMC per dag optelt.
test('activityLoads telt per dag op tot buildDailyETLSeries', () => {
  const acts = [
    { ...makeRide({ date: '2026-11-02', durationSec: 3600, watts: 200, npWatts: 220 }), id: 1 },
    { ...makeRide({ date: '2026-11-02', durationSec: 1800, watts: 150 }), id: 2 },
    { ...makeRun({ date: '2026-11-03', durationSec: 2400, avgHr: 150, avgSpeed: 3.2, distanceM: 7700 }), id: 3 },
    { type: 'Ride', start_date: '2026-11-04T08:00:00Z', moving_time: 3600, suffer_score: 60, id: 4 },
  ];
  const settings = { ftp: 260, thresholdPace: 280, lthr: 165, lthrRun: 172 };
  const loads = activityLoads(acts, settings);
  const { enduranceDailyETL } = engine.buildDailyETLSeries(acts.map(a => ({ ...a })), [], settings);
  const perDay = {};
  for (const a of acts) { const d = a.start_date.slice(0, 10); perDay[d] = (perDay[d] || 0) + loads.get(a.id).etl; }
  assert.deepStrictEqual(perDay, enduranceDailyETL);
  assert.strictEqual(loads.get(1).tssSource, 'power');
  assert.strictEqual(loads.get(4).tssSource, 'fallback');
});

test('activityLoads slaat activiteiten zonder datum over', () => {
  const loads = activityLoads([{ id: 9, type: 'Ride', moving_time: 600 }], {});
  assert.strictEqual(loads.size, 0);
});
