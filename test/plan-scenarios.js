'use strict';
// Situaties voor het plan tot het doel (PLA2): historie, vaste week, doelen en
// instellingen. invoer(naam) geeft de weekrijen en de invoer van planToGoal, langs
// dezelfde weg als server.computeWeekPlan.
const engine = require('../engine');
const { POPULATION_PRIORS } = require('../athleteParams');
const { buildMacrocycle, goalsToGoalSet, normalizeFixedSessions } = require('../planner');
const { mergeAvailabilityView, parseWeekPattern } = require('../availability');
const { addDaysISO } = require('../planOverview');

const START = '2026-12-28'; // maandag
const NOW = Date.parse(START + 'T06:00:00Z');
const DAYS = { ma: 'monday', di: 'tuesday', wo: 'wednesday', do: 'thursday', vr: 'friday', za: 'saturday', zo: 'sunday' };
const FIETS = ['cycling'], LOOP = ['running'], KRACHT = ['strength'];
const vak = (dag, minutes, modalities, time_of_day = '18:00') => ({ day: DAYS[dag], minutes, modalities, time_of_day });

// Historie: per week dezelfde ritten en lopen, `weken` lang tot aan START.
function historie({ ritten = [], lopen = [], weken = 10, tempo = 360 } = {}) {
  const out = [];
  let id = 1;
  for (let w = 1; w <= weken; w++) {
    ritten.forEach(([d, min]) => out.push({ id: id++, type: 'Ride', start_date: addDaysISO(START, d - 7 * w) + 'T09:00:00Z', moving_time: min * 60, distance: min * 450 }));
    lopen.forEach(([d, min]) => out.push({ id: id++, type: 'Run', start_date: addDaysISO(START, d - 7 * w) + 'T09:00:00Z', moving_time: min * 60, distance: min * 60 / tempo * 1000 }));
  }
  return out;
}

const FTP = { ftp: 250, ftpDate: '2026-12-20', ftpTest: true };
const fietsWeek = [vak('di', 75, FIETS), vak('do', 75, FIETS), vak('za', 180, FIETS, '09:00'), vak('zo', 90, FIETS, '10:00'), vak('ma', 60, KRACHT), vak('wo', 60, KRACHT), vak('vr', 45, LOOP)];
const loopWeek = [vak('di', 60, LOOP), vak('do', 60, LOOP), vak('zo', 130, LOOP, '09:00'), vak('vr', 45, LOOP)];
const ritten4 = [[1, 60], [3, 60], [5, 150], [6, 75]];

const SITUATIES = {
  // Fietser met kracht en één loop, vier doelen (A, B, C, A).
  fietser: { ctl: 48, slots: fietsWeek, hist: { ritten: ritten4, lopen: [[4, 40]] }, settings: { ...FTP, thresholdPace: 300, strengthPlan: undefined },
    doelen: [{ name: 'Tijdrit', date: '2027-05-16', priority: 'A', sport: 'cycling', preset: 'time_trial', duration_min: 40 },
             { name: '10 km', date: '2027-03-21', priority: 'B', sport: 'running', preset: '10k' },
             { name: 'Criterium', date: '2027-04-17', priority: 'C', sport: 'cycling', preset: 'criterium' },
             { name: 'Tocht', date: '2027-09-12', priority: 'A', sport: 'cycling', preset: 'gran_fondo', duration_min: 300 }] },
  beginnendeLoper: { ctl: 0, runningCtl: 0, slots: [vak('di', 60, LOOP), vak('do', 60, LOOP), vak('za', 90, LOOP, '09:00')], settings: { runStart: { date: START, runsPerWeek: 0, minutesPerRun: 0, ranLastYear: false } },
    doelen: [{ name: '10 km', date: '2027-05-30', priority: 'A', sport: 'running', preset: '10k' }] },
  halveMarathon: { ctl: 40, runningCtl: 40, slots: loopWeek, hist: { lopen: [[1, 50], [3, 50], [4, 40], [6, 75]] }, settings: { thresholdPace: 290 },
    doelen: [{ name: 'Halve', date: '2027-04-18', priority: 'A', sport: 'running', preset: 'half_marathon' }, { name: '10 km', date: '2027-03-14', priority: 'B', sport: 'running', preset: '10k' }] },
  gelijkeLopen: { ctl: 30, runningCtl: 30, slots: loopWeek, hist: { lopen: [[1, 45], [3, 45], [6, 45]] }, settings: { thresholdPace: 320 },
    doelen: [{ name: '10 km', date: '2027-04-18', priority: 'A', sport: 'running', preset: '10k' }] },
  krachtHoofddoel: { ctl: 25, goals: { mode: 'strength' }, slots: [vak('ma', 60, KRACHT), vak('wo', 60, KRACHT), vak('vr', 60, KRACHT), vak('di', 60, FIETS), vak('za', 120, FIETS, '09:00')],
    hist: { ritten: [[1, 50], [5, 90]] }, settings: { ...FTP }, doelen: [] },
  zonderDatum: { ctl: 45, goals: { mode: 'ftp' }, slots: fietsWeek, hist: { ritten: ritten4, lopen: [[4, 40]] }, settings: { ...FTP, thresholdPace: 300, planStart: START }, doelen: [] },
  weinigTijd: { ctl: 22, slots: [vak('wo', 45, FIETS), vak('zo', 75, FIETS, '09:00')], hist: { ritten: [[2, 45], [6, 75]] }, settings: { ...FTP },
    doelen: [{ name: 'Tijdrit', date: '2027-04-25', priority: 'A', sport: 'cycling', preset: 'time_trial' }] },
  tochtBeginner: { ctl: 0, slots: [vak('di', 60, FIETS), vak('do', 60, FIETS), vak('zo', 240, FIETS, '09:00')], settings: { rideStart: { date: START, ridesPerWeek: 0, minutesPerRide: 0 } },
    doelen: [{ name: 'Tocht 75', date: '2027-06-13', priority: 'A', sport: 'cycling', preset: 'gran_fondo', duration_min: 200 }] },
  gevorderdeFietser: { ctl: 85, slots: [vak('di', 120, FIETS), vak('wo', 90, FIETS), vak('do', 120, FIETS), vak('za', 300, FIETS, '09:00'), vak('zo', 180, FIETS, '09:00'), vak('ma', 60, KRACHT)],
    hist: { ritten: [[1, 90], [2, 75], [3, 90], [5, 210], [6, 150]] }, settings: { ...FTP, ftp: 320, intensity: 'hard' },
    doelen: [{ name: 'Koers', date: '2027-05-09', priority: 'A', sport: 'cycling', preset: 'road_race', duration_min: 170 }] },
  masters: { ctl: 45, params: { masters: true }, slots: fietsWeek, hist: { ritten: ritten4 }, settings: { ...FTP, age: 56 },
    doelen: [{ name: 'Tijdrit', date: '2027-04-25', priority: 'A', sport: 'cycling', preset: 'time_trial' }, { name: 'Tijdrit 2', date: '2027-06-20', priority: 'A', sport: 'cycling', preset: 'time_trial' }] },
  marathon: { ctl: 55, runningCtl: 50, slots: [vak('di', 75, LOOP), vak('wo', 60, LOOP), vak('do', 75, LOOP), vak('zo', 210, LOOP, '09:00'), vak('ma', 60, KRACHT), vak('vr', 60, KRACHT)],
    hist: { lopen: [[1, 55], [2, 50], [3, 55], [6, 100]] }, settings: { thresholdPace: 280 },
    doelen: [{ name: 'Marathon', date: '2027-04-25', priority: 'A', sport: 'running', preset: 'marathon' }] },
  clubrit: { ctl: 48, slots: fietsWeek, hist: { ritten: ritten4 }, settings: { ...FTP }, vast: [{ day: 'saturday', modality: 'cycling', zone: 'Z4', duration: 150, title: 'Clubrit' }],
    doelen: [{ name: 'Tijdrit', date: '2027-04-25', priority: 'A', sport: 'cycling', preset: 'time_trial' }] },
};

function invoer(naam, over = {}) {
  const s = { ...SITUATIES[naam], ...over };
  const settings = { ...s.settings };
  const { pattern } = parseWeekPattern(s.slots, START);
  settings.weekPattern = pattern;
  const activities = historie(s.hist);
  const goalEvents = engine.normalizeGoalEvents(s.doelen);
  const params = { ...POPULATION_PRIORS, ...(s.params || {}) };
  const uren = s.slots.filter(v => !v.modalities.every(m => m === 'strength')).reduce((t, v) => t + v.minutes, 0) / 60;
  const goals = engine.effectiveGoals(s.goals || {}, goalEvents, NOW);
  const tp = engine.computeTrainingPlan({ goals: s.goals || {}, goalEvents, planWeeklyHours: uren, athleteParams: params },
    { settings, nowMs: NOW, metrics: { ctl: s.ctl }, runningCtl: s.runningCtl, mainSport: s.mainSport });
  const rows = buildMacrocycle(goalsToGoalSet(goals, null, NOW, goalEvents), tp, NOW, { settings, hevyWorkouts: s.hevy || [] });
  const slotsFor = s.slotsFor || (m => mergeAvailabilityView([], {}, m, addDaysISO(m, 6), pattern));
  return { rows, tp, slotsFor, slots: s.slots, input: { fixedSessions: normalizeFixedSessions(s.vast || []), derivedRoles: {}, params, nowMs: NOW,
    state: { thresholdPace: settings.thresholdPace, settings, activities, runningDailyETL: {}, historyStartISO: null, hevyWorkouts: s.hevy || [], templatesById: {}, progression: s.progression || {} } } };
}

module.exports = { SITUATIES, START, NOW, invoer, historie, vak, FIETS, LOOP, KRACHT };
