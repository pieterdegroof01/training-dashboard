'use strict';
// Shared fixture-builders for deterministic test data. No clock calls here.

// best20: beste 20 minuten uit de secondedata (mmp); alleen die telt voor de FTP.
function makeRide({ date, durationSec, watts, npWatts, type = 'Ride', best20 = null }) {
  return {
    ...(best20 ? { mmp: { powerSource: 'measured', mmpArray: Array(1200).fill(best20) } } : {}),
    type,
    start_date: date + 'T12:00:00Z',
    moving_time: durationSec,
    average_watts: watts,
    weighted_average_watts: npWatts ?? watts,
    powerSource: 'measured',
    device_watts: true,
  };
}

function makeRun({ date, durationSec, avgHr, avgSpeed, watts, type = 'Run', distanceM }) {
  const a = {
    type,
    start_date: date + 'T12:00:00Z',
    moving_time: durationSec,
    average_heartrate: avgHr,
  };
  if (avgSpeed != null) a.average_speed = avgSpeed;                          // m/s
  if (watts != null) { a.average_watts = watts; a.weighted_average_watts = watts; }  // Strava-schatting
  if (distanceM != null) a.distance = distanceM;                             // m
  return a;
}

// Returns { 'YYYY-MM-DD': loadPerDay, ... } for `days` consecutive days.
function constantDailyETL(startDate, days, loadPerDay) {
  const out = {};
  const d = new Date(startDate + 'T12:00:00');
  for (let i = 0; i < days; i++) {
    out[d.toISOString().split('T')[0]] = loadPerDay;
    d.setDate(d.getDate() + 1);
  }
  return out;
}

// spikeDay is 0-indexed. That single day gets spikeLoad; all others get baseLoad.
function impulseDailyETL(startDate, days, spikeDay, baseLoad, spikeLoad) {
  const out = {};
  const d = new Date(startDate + 'T12:00:00');
  for (let i = 0; i < days; i++) {
    out[d.toISOString().split('T')[0]] = i === spikeDay ? spikeLoad : baseLoad;
    d.setDate(d.getDate() + 1);
  }
  return out;
}

// pattern: [{dur, watts}, ...] → [{t, w}, ...] with t incrementing per sample.
function makePowerTimeline(pattern) {
  const out = [];
  let t = 0;
  for (const seg of pattern) {
    for (let i = 0; i < seg.dur; i++) out.push({ t: t++, w: seg.watts });
  }
  return out;
}

function availDay(date, maxDuration, maxZone) {
  return { date, maxDuration, maxZone };
}

// Mirrors POPULATION_PRIORS from athleteParams.js (hardcoded to avoid DB import).
function planParams() {
  return {
    rampCapCtlPerWeek:            6,
    loadWeeksBeforeRecovery:      3,
    ctlTimeConstantDays:         42,
    atlTimeConstantDays:          7,
    minTsbForQuality:           -25,
    runInterferenceWeight:      1.75,
    minHoursRunToLegs:             6,
    preferredHoursRunToLegs:       24,
    eimdRecoveryHours:             48,
    maxHitSessionsPerWeek:         3,
    minHoursBetweenHit:           48,
    timeBudgetHighMinHours:       12,
    timeBudgetModerateMinHours:    6,
  };
}

function slot({ date, minutes = 60, modalities = ['cycling'], hour = '18:00' }) {
  return { slot_date: date, minutes, modalities, time_of_day: hour };
}

// Volledige buildMacrocycle-rij met sensible defaults, voor solveWeek-tests
// die geen echte buildMacrocycle-aanroep willen doen.
function mesoRow(overrides) {
  return Object.assign({
    week_start: '2026-07-13',
    phase: 'build',
    week_index: 1,
    is_deload: false,
    endurance_tss_target: 300,
    strength_sessions: 2,
    running_minutes_cap: 90,
    distribution_model: 'polarized',
    dominant_modality: 'cycling',
    dominant_type: 'base',
  }, overrides);
}

// Loophistorie zoals engine.computeRunProfile hem ziet: `weeks` weken lang elke
// week dezelfde lopen (minuten) vóór de maandag weekStart, op 5:30 per km.
const RUN_DAY_OFFSETS = [6, 1, 3, 5, 0, 2, 4];
function runHistory(weekStart, minutes, weeks = 8, secPerKm = 330) {
  const out = [];
  for (let w = 1; w <= weeks; w++) minutes.forEach((min, i) => {
    const date = new Date(Date.parse(weekStart + 'T00:00:00Z') + (RUN_DAY_OFFSETS[i] - 7 * w) * 86400000).toISOString().slice(0, 10);
    out.push(makeRun({ date, durationSec: min * 60, distanceM: Math.round(min * 60 / secPerKm * 1000) }));
  });
  return out;
}
function runProfile(weekStart, minutes, { weeks = 8, settings = {}, weekPlan = {}, today = weekStart } = {}) {
  return require('../engine').computeRunProfile(runHistory(weekStart, minutes, weeks), weekPlan, settings, weekStart, today);
}

// Rithistorie en fietsprofiel, zelfde opzet als runHistory en runProfile. extra
// gaat op elke rit (bijvoorbeeld { best20: 250 } voor gemeten vermogen).
function rideHistory(weekStart, minutes, weeks = 8, extra = {}) {
  const out = [];
  for (let w = 1; w <= weeks; w++) minutes.forEach((min, i) => {
    const date = new Date(Date.parse(weekStart + 'T00:00:00Z') + (RUN_DAY_OFFSETS[i] - 7 * w) * 86400000).toISOString().slice(0, 10);
    out.push({ ...makeRide({ date, durationSec: min * 60, watts: 150, ...extra }), id: w * 10 + i });
  });
  return out;
}
function rideProfile(weekStart, minutes, { weeks = 8, settings = {}, weekPlan = {}, today = weekStart } = {}) {
  return require('../engine').computeRideProfile(rideHistory(weekStart, minutes, weeks), weekPlan, settings, weekStart, today);
}

module.exports = {
  rideHistory, rideProfile,
  runHistory, runProfile,
  makeRide, makeRun,
  constantDailyETL, impulseDailyETL,
  makePowerTimeline,
  availDay, planParams,
  slot, mesoRow,
};
