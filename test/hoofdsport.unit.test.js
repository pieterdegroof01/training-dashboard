'use strict';
// PER-24: zonder wedstrijddoel volgt de hoofdsport uit de gesporte uren.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../engine');
const { goalsToGoalSet, buildMacrocycle, solveWeek } = require('../planner');
const { mainEnduranceSport } = require('../athleteProfile');
const { planParams, slot, runProfile } = require('./helpers');

const NOW = Date.parse('2026-12-21T06:00:00Z'); // maandag
const day = n => new Date(NOW + n * 864e5).toISOString().slice(0, 10);
const act = (type, ago, hours) => ({ id: type + ago, type, start_date: day(-ago) + 'T08:00:00Z', moving_time: hours * 3600, average_heartrate: 140 });
// Vier loopjes van een uur en één rit van twee uur per week.
const runner = Array.from({ length: 12 }, (_, w) => [1, 3, 5, 6].map(d => act('Run', w * 7 + d, 1)).concat(act('Ride', w * 7 + 2, 2))).flat();
const cyclist = runner.map(a => ({ ...a, type: a.type === 'Run' ? 'Ride' : 'Run' }));

const rows = (activities, goals = {}, goalEvents = []) => {
  const settings = { hrMax: 190, thresholdPace: 330 };
  const state = engine.computeFullState(activities, [], {}, {}, {}, settings, { goals, settings, goalEvents, planWeeklyHours: 7 }, NOW);
  const goalSet = goalsToGoalSet(engine.effectiveGoals(goals, goalEvents, NOW), null, NOW, goalEvents);
  return buildMacrocycle(goalSet, state.trainingPlan, NOW);
};

describe('hoofdsport uit gesporte uren', () => {
  test('meeste uren wint; gelijk, leeg of buiten 12 weken is fietsen', () => {
    const t = day(0);
    assert.equal(mainEnduranceSport(runner, t, 12), 'running');
    assert.equal(mainEnduranceSport(cyclist, t, 12), 'cycling');
    assert.equal(mainEnduranceSport([], t, 12), 'cycling');
    assert.equal(mainEnduranceSport([act('Run', 2, 2), act('Ride', 3, 2)], t, 12), 'cycling');
    assert.equal(mainEnduranceSport([act('Run', 100, 5)], t, 12), 'cycling');
  });

  test('zonder wedstrijd: loper krijgt een loopweek, fietser houdt de fietsweek', () => {
    for (const r of rows(runner)) assert.deepEqual([r.discipline, r.dominant_modality, r.running_minutes_cap], ['running', 'running', 180]);
    for (const r of rows(cyclist)) assert.deepEqual([r.discipline, r.dominant_modality, r.running_minutes_cap], ['cycling', 'cycling', 45]);
    assert.equal(rows(runner, { mode: 'maintenance' })[0].dominant_modality, 'running');
  });

  test('een A-doel en een FTP-doel gaan voor de uren', () => {
    const ev = sport => [{ name: 'A', date: day(70), priority: 'A', sport }];
    assert.equal(rows(runner, {}, ev('cycling'))[0].dominant_modality, 'cycling');
    assert.equal(rows(cyclist, {}, ev('running'))[0].dominant_modality, 'running');
    assert.equal(rows(runner, { mode: 'ftp' })[0].dominant_modality, 'cycling');
  });

  test('weekplan van een loper bevat meerdere loopjes, met de weekgroei begrensd', () => {
    const meso = rows(runner)[0];
    const slots = [0, 2, 3, 5, 6].map(d => slot({ date: day(d), minutes: 60, modalities: ['running', 'cycling'] }));
    const runs = m => Object.values(solveWeek(m, slots, { ftp: null, thresholdPace: 330, runProfile: runProfile(day(0), [45, 40, 38]) }, {}, planParams(), NOW).sessions)
      .flat().filter(s => /run/i.test(s.type));
    const minutes = runs(meso).reduce((t, s) => t + s.duration, 0);
    assert.ok(runs(meso).length >= 2, `${runs(meso).length} loopjes`);
    assert.ok(minutes > 45 && minutes <= 135, `${minutes} min`);
    assert.ok(runs(meso).every(s => Number.isInteger(s.duration)), 'hele minuten');
    assert.equal(runs({ ...meso, dominant_modality: 'cycling', running_sessions: 1, running_minutes_cap: 45 }).length, 1);
  });
});
