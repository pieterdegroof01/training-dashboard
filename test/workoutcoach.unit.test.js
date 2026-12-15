'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { workoutCoachContext } = require('../engine');

const tpl = {
  press: { title: 'Chest Press', primary: 'chest', secondary: ['triceps', 'shoulders'] },
  raise: { title: 'Lateral Raise', primary: 'shoulders', secondary: [] },
  row:   { title: 'Row', primary: 'upper_back', secondary: ['biceps'] },
};
const s = (w, r, rpe = 8, type = 'normal') => ({ type, weight_kg: w, reps: r, rpe });
const ex = (id, sets) => ({ title: tpl[id].title, exercise_template_id: id, sets });
const push = (start, pressSets, raiseSets, extra = {}) => ({
  title: 'Push', routine_id: 'r-push', start_time: start,
  exercises: [ex('press', pressSets), ex('raise', raiseSets)], ...extra,
});

const w1 = push('2026-11-24T09:00:00Z', [s(140, 5)], [s(12, 10)]);
const w2 = push('2026-12-01T09:00:00Z', [s(145, 5)], [s(12, 10)]);
const pull = { title: 'Pull', routine_id: 'r-pull', start_time: '2026-12-14T09:00:00Z', exercises: [ex('row', [s(80, 8), s(80, 8)])] };
const w3 = push('2026-12-15T09:00:00Z', [s(20, 10, null, 'warmup'), s(150, 5), s(140, 6)], [s(12, 10), s(12, 9)]);
const all = [w1, w2, pull, w3];
const NOW = Date.parse('2026-12-15T12:00:00Z');

test('vergelijkt met de vorige keer dezelfde routine, met PR, meetruis en stilstand', () => {
  const c = workoutCoachContext(w3, all, tpl, { nowMs: NOW });
  assert.equal(c.previous.date, '2026-12-01');
  const press = c.exercises.find(e => e.name === 'Chest Press');
  assert.equal(press.top.weight, 150);
  assert.equal(press.status, 'omhoog');
  assert.equal(press.e1rmDelta, 5.8);
  assert.equal(press.withinNoise, true); // 175 tegen 169,2: 3,4%
  assert.equal(press.pr, true);
  const raise = c.exercises.find(e => e.name === 'Lateral Raise');
  assert.equal(raise.status, 'gelijk');
  assert.equal(raise.sameTopSet, 3);
  assert.equal(raise.stalled, true);
});

test('weekvolume telt alle workouts van ma t/m deze workout tegen richtwaarde 10', () => {
  const c = workoutCoachContext(w3, all, tpl, { nowMs: NOW });
  const by = Object.fromEntries(c.week.regions.map(r => [r.key, r]));
  assert.equal(c.week.weekStart, '2026-12-14');
  assert.equal(c.week.sessions, 2);
  assert.equal(by.chest.sets, 2);       // warming-up telt niet
  assert.equal(by.chest.sessionSets, 2);
  assert.equal(by.shoulders.sets, 3);   // raise 2 primair, press 2 × 0,5
  assert.equal(by.back.sets, 2);
  assert.equal(by.back.sessionSets, 0);
  assert.equal(by.chest.remaining, 8);
});

test('advies: stilstand gaat voor, vanaf 12 herhalingen gewichtsstap, anders +1 herhaling', () => {
  const c = workoutCoachContext(w3, all, tpl, { nowMs: NOW });
  assert.deepEqual(
    { ex: c.advice.exercise, kind: c.advice.kind, reason: c.advice.reason, reps: c.advice.targetReps, w: c.advice.targetWeight },
    { ex: 'Lateral Raise', kind: 'reps', reason: 'stilstand', reps: 11, w: 12 });
  const high = push('2026-12-15T09:00:00Z', [s(100, 12)], []);
  const a = workoutCoachContext(high, [high], tpl, { nowMs: NOW }).advice;
  assert.equal(a.kind, 'load');
  assert.equal(a.targetWeight, 102.5);
  const light = push('2026-12-15T09:00:00Z', [s(15, 13)], []);
  assert.equal(workoutCoachContext(light, [light], tpl, { nowMs: NOW }).advice.targetWeight, 16);
});

test('volgende krachtsessie uit het weekplan, dezelfde routine gemarkeerd', () => {
  const weekPlan = {
    '2026-12-15': [{ type: 'strength', title: 'Push' }],
    '2026-12-16': [{ type: 'cycling', title: 'Z2' }, { type: 'strength', title: 'Push', timeOfDay: '07:00' }],
    '2026-12-17': [{ type: 'strength', title: 'Legs' }],
  };
  const c = workoutCoachContext(w3, all, tpl, { weekPlan, nowMs: NOW });
  assert.deepEqual(c.nextStrength, { date: '2026-12-16', title: 'Push', hoursAfter: 21, sameRoutine: true });
  // Oude workout: geen planningsblok
  assert.equal(workoutCoachContext(w1, all, tpl, { weekPlan, nowMs: NOW }).nextStrength, null);
});

test('RPE 10 op elke werkset wordt gemeld, eerste keer zonder vergelijking', () => {
  const w = push('2026-12-15T09:00:00Z', [s(150, 5, 10), s(150, 4, 10)], [s(12, 10, 10)], { routine_id: 'nieuw', title: 'Push B' });
  const c = workoutCoachContext(w, [...all, w], tpl, { nowMs: NOW });
  assert.equal(c.allRpe10, true);
  assert.equal(c.previous, null);
  assert.equal(c.exercises[0].status, 'nieuw');
  assert.equal(workoutCoachContext(w3, all, tpl, { nowMs: NOW }).allRpe10, false);
});
