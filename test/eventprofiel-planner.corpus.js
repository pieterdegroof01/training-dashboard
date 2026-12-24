'use strict';
// Vast scenariocorpus voor de EP4-regressietest: echte engine-macrocycli
// (fiets-A-doel, loop-A-doel, doorlopend blok) door buildMacrocycle en
// solveWeek, over drie slotsjablonen en twee toestanden. profileFields wordt
// op het A-doel gezet; zonder velden moet de uitvoer bit-gelijk blijven aan
// de planner vóór EP4.
const { computeMacrocycle } = require('../engine');
const { buildMacrocycle, goalsToGoalSet, solveWeek } = require('../planner');
const { planParams, runProfile } = require('./helpers');

const NOW = Date.parse('2026-12-21T06:00:00Z'); // maandag
const PARAMS = { rampCapCtlPerWeek: 6, loadWeeksBeforeRecovery: 3, timeBudgetHighMinHours: 12, timeBudgetModerateMinHours: 6 };

function addDays(iso, n) {
  return new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
}

// [dagoffset, minuten, modaliteiten, uur]
const TEMPLATES = {
  mixed: [
    [0, 60, ['strength'], '07:00'], [1, 90, ['cycling'], '18:00'], [2, 60, ['cycling', 'strength'], '18:00'],
    [3, 90, ['cycling', 'running'], '18:00'], [4, 45, ['running', 'strength'], '07:00'],
    [5, 240, ['cycling'], '09:00'], [6, 120, ['cycling', 'running'], '09:00'],
  ],
  short: [
    [1, 60, ['cycling'], '18:00'], [2, 45, ['strength'], '18:00'], [3, 60, ['cycling'], '18:00'],
    [4, 60, ['strength', 'running'], '18:00'], [5, 120, ['cycling'], '08:00'],
  ],
  runner: [
    [0, 50, ['running'], '07:00'], [1, 60, ['strength', 'cycling'], '18:00'], [2, 60, ['running'], '07:00'],
    [3, 75, ['cycling', 'strength'], '18:00'], [4, 40, ['running'], '07:00'], [5, 150, ['running', 'cycling'], '08:00'],
    [6, 90, ['cycling'], '10:00'],
  ],
};

function slotsFor(weekStart, tpl) {
  return TEMPLATES[tpl].map(([d, minutes, modalities, h]) =>
    ({ slot_date: addDays(weekStart, d), minutes, modalities, time_of_day: h }));
}

// Loophistorie per toestand (canon:LOP-03): een geoefende loper en iemand met
// één loop per week.
const RUN_WEEKS = [[90, 45, 45, 35], [45]];
const STATES = [
  { ftp: 260, thresholdPace: 290, runBaseline: { longestM: 14000, reliability: 'ok', runsInWindow: 6 }, runAcwr: null },
  { ftp: null, thresholdPace: 300, runBaseline: null, runAcwr: { status: 'warn', acwr: 1.4 } },
];

function corpus(profileFields = null, sports = ['cycling', 'running', null]) {
  const out = [];
  for (const sport of sports) {
    const events = sport ? [
      { name: 'A', date: '2027-05-16', priority: 'A', sport, ...(profileFields || {}) },
      { name: 'B', date: '2027-03-14', priority: 'B', sport: 'cycling' },
    ] : [];
    for (const hours of [6, 11]) {
      const macro = computeMacrocycle({ events, nowMs: NOW, ctl: 50, weeklyHours: hours,
        goalType: sport ? 'event' : 'base', params: PARAMS });
      const goals = sport ? { mode: 'event', eventDate: '2027-05-16', eventSport: sport } : { mode: 'base' };
      const goalSet = goalsToGoalSet(goals, 80, NOW, events);
      const rows = buildMacrocycle(goalSet, { macrocycle: macro.rows }, NOW);
      for (const row of rows) {
        const nowMs = Date.parse(row.week_start + 'T05:00:00Z');
        for (const tpl of Object.keys(TEMPLATES)) {
          for (let si = 0; si < STATES.length; si++) {
            const existing = tpl === 'mixed' && si === 0
              ? { [addDays(row.week_start, 2)]: [{ type: 'strength', split: 'legs', title: 'Kracht benen', timeOfDay: '18:00', source: 'fixed' }] }
              : {};
            const res = solveWeek(row, slotsFor(row.week_start, tpl), { ...STATES[si], runProfile: runProfile(row.week_start, RUN_WEEKS[si]) }, existing, planParams(), nowMs);
            out.push({ sport, hours, week: row.week_start, tpl, si, row, res });
          }
        }
      }
    }
  }
  return out;
}

module.exports = { corpus, NOW, PARAMS, slotsFor, STATES, addDays };
