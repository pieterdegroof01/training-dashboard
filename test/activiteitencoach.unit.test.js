'use strict';
// Activiteiten-coachkaart (AI3): patroon van de laatste vier volle weken
// tegenover de vier daarvoor, en het verschil met de streefverdeling.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../engine');
const ai = require('../aiBlock');

// Woensdag 2026-12-16: lopende week begint maandag 12-14 en telt niet mee.
const TODAY = '2026-12-16';
const ride = (date, min, watts, id) => ({ id, type: 'Ride', start_date: date + 'T08:00:00Z', moving_time: min * 60, average_watts: watts, weighted_average_watts: watts });
const settings = { ftp: 250, hrMax: 190 };

const acts = [
  // recent (2026-11-16 t/m 2026-12-13): veel laag plus een harde rit
  ride('2026-11-17', 120, 150, 1), ride('2026-11-24', 120, 150, 2), ride('2026-12-01', 60, 260, 3), ride('2026-12-08', 120, 150, 4),
  { id: 5, type: 'Run', start_date: '2026-12-10T07:00:00Z', moving_time: 1800 },
  // vorige periode (2026-10-19 t/m 2026-11-15): vooral tempo
  ride('2026-10-20', 90, 210, 6), ride('2026-10-27', 90, 210, 7),
  // lopende week: telt niet mee
  ride('2026-12-14', 60, 300, 8),
];
const hevy = [{ start_time: '2026-11-20T17:00:00Z' }, { start_time: '2026-12-03T17:00:00Z' }, { start_time: '2026-12-15T17:00:00Z' }];
const plan = {
  '2026-11-17': [{ type: 'cycling', targetTSS: 100, actualTSS: 98, completionScore: 9 }],
  '2026-11-19': [{ type: 'cycling', targetTSS: 80, missed: true }],
  '2026-11-20': [{ type: 'gym', split: 'legs', matchedWorkoutId: 'w1', completionScore: 8 }],
  '2026-12-01': [{ type: 'cycling', targetTSS: 60, actualTSS: 85, completionScore: 7 }],
  '2026-12-05': [{ type: 'cycling', unplanned: true, actualTSS: 40 }],
  '2026-12-06': [{ type: 'rest' }],
  '2026-12-15': [{ type: 'cycling', targetTSS: 70 }],
};

test('activityPattern: volle weken, lopende week telt niet mee', () => {
  const r = engine.activityPattern(acts, hevy, plan, settings, TODAY);
  assert.deepEqual(r.recent.sessies, { fietsen: 4, hardlopen: 1, kracht: 2 });
  assert.deepEqual(r.previous.sessies, { fietsen: 2, hardlopen: 0, kracht: 0 });
  assert.equal(r.recent.van, '2026-11-16');
  assert.equal(r.recent.tot, '2026-12-13');
  assert.equal(r.previous.van, '2026-10-19');
  const v = r.recent.verdeling;
  assert.equal(v.lowPct + v.midPct + v.highPct >= 99, true);
  assert.ok(v.lowPct > r.previous.verdeling.lowPct, 'recent meer laag dan daarvoor');
  assert.equal(typeof r.recent.model, 'string');
});

test('activityPattern: naleving via compliance.js, ongeplande en rust tellen niet', () => {
  const p = engine.activityPattern(acts, hevy, plan, settings, TODAY).recent.plan;
  assert.equal(p.gepland, 4);
  assert.equal(p.uitgevoerd, 3);
  assert.equal(p.gemist, 1);
  assert.equal(p.opPlan, 2); // 98/100 en kracht
  assert.equal(p.afwijkend, 1); // 85/60 = +42%
  assert.equal(p.sterkAfwijkend, 0);
  assert.equal(p.nalevingPct, 75);
});

test('activityPattern: verschil met streefverdeling in procentpunt', () => {
  const r = engine.activityPattern(acts, hevy, plan, settings, TODAY, { planDistribution: { low: 0.8, mid: 0.15, high: 0.05 } });
  assert.equal(r.vsPlan.streefLowPct, 80);
  assert.equal(r.vsPlan.verschilLowPp, r.recent.verdeling.lowPct - 80);
  assert.equal(r.vsPlan.verschilHighPp, r.recent.verdeling.highPct - 5);
  assert.equal(engine.activityPattern(acts, hevy, plan, settings, TODAY).vsPlan, null);
});

test('activityPattern: zonder data geen verdeling en geen model', () => {
  const r = engine.activityPattern([], [], {}, settings, TODAY);
  assert.equal(r.recent.verdeling, null);
  assert.equal(r.recent.model, null);
  assert.equal(r.recent.plan.nalevingPct, null);
});

test('AI-blok: getal uit de tegels of buiten de context valt weg', () => {
  const ctx = { laatsteVierVolleWeken: { plan: { nalevingProcent: 75 } } };
  const out = ai.processResponse(JSON.stringify({
    kop: 'Patroon schuift naar laag',
    vergelijking: 'Je naleving lag op [[75%]].',
    plaatsing: 'Je ACWR van [[1,4]] is hoog.',
    advies: 'Houd de harde dag vast.',
  }), { context: ctx });
  assert.equal(out.sections.find(s => s.key === 'vergelijking').text, 'Je naleving lag op [[75%]].');
  assert.equal(out.sections.find(s => s.key === 'plaatsing'), undefined);
});
