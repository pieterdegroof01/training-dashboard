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

// Hevy levert het settype als `type`; warming-ups tellen niet als werkset.
test('strengthRows: werksets zonder warming-up, beenbelasting alleen bij beenwerk', () => {
  const { strengthRows } = require('../activityFeed');
  const set = (type, kg, reps, rpe) => ({ type, weight_kg: kg, reps, rpe });
  const push = { id: 'a', title: 'Push anterior', start_time: '2026-12-01T18:00:00Z', end_time: '2026-12-01T19:00:00Z',
    exercises: [{ title: 'Bench Press (Barbell)', sets: [set('warmup', 40, 10), set('normal', 100, 5, 8), set('normal', 100, 5, 9)] }] };
  const legs = { id: 'b', title: 'Legs', start_time: '2026-12-02T18:00:00Z',
    exercises: [{ title: 'Squat (Barbell)', sets: [set('warmup', 60, 8), set('normal', 140, 5, 8), set('normal', 140, 5, 8), set('failure', 140, 4)] }] };
  const rows = strengthRows([push, legs], {});
  assert.strictEqual(rows.get('a').workingSets, 2);
  assert.strictEqual(rows.get('a').tonnage, 1000);
  assert.strictEqual(rows.get('a').avgRPE, 8.5);
  assert.strictEqual(rows.get('a').legLoadClass, null);
  assert.strictEqual(rows.get('b').workingSets, 3);
  assert.ok(rows.get('b').legLoadClass);
  assert.strictEqual(rows.get('b').legLoadClass, engine.computeLegLoad(legs, {}).loadClass);
});
