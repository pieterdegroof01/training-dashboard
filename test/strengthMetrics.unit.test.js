'use strict';
// computeStrengthMetrics vergelijkt de lopende week met dezelfde weekdagen van
// de drie vorige weken, niet met volle weken, en telt warming-ups niet mee.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { computeStrengthMetrics } = require('../engine');

// Woensdag 2026-12-16 12:00 UTC; weken starten op maandag.
const NOW = Date.UTC(2026, 11, 16, 12);
const w = (date, kg, warm = 0) => ({
  start_time: date + 'T08:00:00Z',
  exercises: [{ title: 'Chest Press', sets: [
    ...(warm ? [{ type: 'warmup', reps: 10, weight_kg: warm }] : []),
    { type: 'normal', reps: 10, weight_kg: kg },
  ] }],
});

test('lopende week (ma-wo) tegen dezelfde dagen, niet tegen volle weken', () => {
  const workouts = [
    w('2026-12-15', 50),                       // deze week di: 500
    w('2026-12-08', 50), w('2026-12-11', 100), // vorige week di + vr
    w('2026-12-01', 50), w('2026-12-04', 100),
    w('2025-11-24', 50),                       // ver buiten venster
    w('2026-11-24', 50), w('2026-11-27', 100),
  ];
  const sm = computeStrengthMetrics(workouts, NOW);
  assert.equal(sm.weeklyLoad, 500);
  assert.equal(sm.avgSameDays3w, 500);         // alleen de dinsdagen
  assert.equal(sm.avgWeeklyLoad4w, 1500);      // volle weken, context
  assert.equal(sm.trend, 'stabiel');           // niet 'dalend'
  assert.equal(sm.muscleGroups.push.trend, 'stabiel');
  assert.deepEqual(sm.weekToDate, { through: 'woensdag', days: 3 });
});

test('warming-ups tellen niet mee in volume load', () => {
  const sm = computeStrengthMetrics([w('2026-12-15', 50, 30)], NOW);
  assert.equal(sm.weeklyLoad, 500);
});
