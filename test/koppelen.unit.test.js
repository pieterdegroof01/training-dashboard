'use strict';
// M4f: gedane trainingen koppelen aan geplande sessies, los van de volgorde van
// plannen en trainen.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { linkSessionsToActual } = require('../planner');

const D = '2026-12-22';
const NOON = Date.parse(D + 'T12:00:00Z'), LATER = Date.parse('2026-12-23T12:00:00Z');
const wo = (id, title, min = 73) => ({ id, title, routine_id: 'r' + title, start_time: D + 'T06:00:00Z', end_time: new Date(Date.parse(D + 'T06:00:00Z') + min * 6e4).toISOString() });
const ride = (id, min) => ({ id, type: 'Ride', start_date: D + 'T08:00:00Z', moving_time: min * 60, average_watts: 180, weighted_average_watts: 190, device_watts: true });
const gym = (x = {}) => ({ type: 'strength', duration: 90, title: 'Kracht', ...x });
const link = (day, o = {}) => linkSessionsToActual({ [D]: day }, { settings: { ftp: 250 }, nowMs: NOON, ...o });

test('vaste Kracht Push koppelt aan de Push die al gedaan was; tweede keer verandert niets', () => {
  const plan = [gym({ split: 'push', source: 'fixed', fixedId: 'f' })];
  const r = link(plan, { hevyWorkouts: [wo('w1', 'Push')] });
  assert.equal(r.changed, true);
  assert.deepEqual([r.weekPlan[D][0].matchedWorkoutId, r.weekPlan[D][0].actualDuration], ['w1', 73]);
  assert.equal(plan[0].matchedWorkoutId, undefined, 'invoer blijft gelijk');
  assert.equal(link(r.weekPlan[D], { hevyWorkouts: [wo('w1', 'Push')] }).changed, false);
});

test('gekozen Hevy-workout gaat voor de langste, en elke workout hoort bij één sessie', () => {
  const r = link([gym(), gym({ hevyTitle: 'Push', hevyRoutineId: 'rPush' })], { hevyWorkouts: [wo('lang', 'Posterior', 90), wo('push', 'Push', 50)] });
  assert.deepEqual(r.weekPlan[D].map(s => s.matchedWorkoutId), ['lang', 'push']);
});

test('andere workout dan gekozen telt pas als vervanging als de dag voorbij is', () => {
  const o = { hevyWorkouts: [wo('w1', 'Push')] };
  assert.equal(link([gym({ hevyTitle: 'Posterior' })], o).changed, false);
  assert.equal(link([gym({ hevyTitle: 'Posterior' })], { ...o, nowMs: LATER }).weekPlan[D][0].matchedWorkoutId, 'w1');
});

test('rit: ongeplande regel gaat op in de geplande sessie, RPE en zones gaan mee', () => {
  const planned = { type: 'cycling', duration: 60, targetTSS: 50, blokken: [{ type: 'work', zone: 'Z2', duration: 60 }] };
  const un = { type: 'cycling', unplanned: true, stravaId: 7, duration: 60, rpe: 4, actualZoneFetched: true, actualZoneBreakdown: { lowPct: 1 } };
  const day = link([un, planned], { activities: [ride(7, 60)] }).weekPlan[D];
  assert.equal(day.length, 1);
  assert.deepEqual([day[0].matchedActivityId, day[0].rpe, day[0].actualZoneBreakdown.lowPct, !!day[0].unplanned], [7, 4, 1, false]);
  assert.ok(day[0].actualTSS > 0 && day[0].completionScore > 0);
});

test('tweede geplande rit krijgt niet dezelfde activiteit', () => {
  const s = () => ({ type: 'cycling', duration: 60, targetTSS: 50, blokken: [{ type: 'work', zone: 'Z2', duration: 60 }] });
  const day = link([s(), s()], { activities: [ride(7, 60)] }).weekPlan[D];
  assert.deepEqual(day.map(x => x.matchedActivityId), [7, undefined]);
});

test('gemist alleen na een sync en als de dag voorbij is; ongepland wordt nooit gemist', () => {
  const un = { type: 'cycling', unplanned: true, stravaId: 7 };
  assert.equal(link([gym()], { nowMs: LATER }).changed, false);
  assert.equal(link([gym()], { markMissed: true }).changed, false);
  assert.deepEqual(link([gym(), un], { nowMs: LATER, markMissed: true }).weekPlan[D].map(s => !!s.missed), [true, false]);
});
