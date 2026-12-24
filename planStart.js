'use strict';
// planStart.js — De route "Maak je plan" (PM4): antwoorden naar instellingen,
// wat de activiteiten al laten zien, en een eerste invulling van de week.
// Puur: geen I/O en geen eigen klok. Regels en getallen komen uit engine en
// canonregister; de schermen (public/js/plan-maken.js) rekenen zelf niets.

const engine = require('./engine');
const { runPaceZones } = require('./planner');
const { addDaysISO } = require('./planOverview');
const {
  RUN_RESTART_GAP_DAYS, RUN_WALK_PROGRAM, RUN_WALK_DAYS, RUN_NOVICE_MAX_KM, RUN_GOAL_LONG_RUN_KM, RUN_DEFAULT_EASY_PACE,
  RUN_WEEK_GROWTH_CAP, RUNNING_SESSION_MIN, RUN_RACE_MAX_AGE_DAYS,
  RIDE_NOVICE_PROGRAM, RIDE_NOVICE_MAX_RIDES, RIDE_DAYS_ADVISED, RIDE_GOAL_LONG_FRACTION, RIDE_WEEK_GROWTH,
  RIDE_RESTART_GAP_DAYS, RIDE_RESTART_LONG_GAP_DAYS, RIDE_DEFAULT_SPEED_KMH, RIEGEL_EXPONENT,
  INTENSITY_HARD_MIN_RIDES, RIDE_QUALITY_MIN_WEEK_MINUTES,
} = require('./canonConstants.generated');

const SPORTS = ['running', 'cycling'];
const GOAL_TYPES = ['event', 'ftp', 'fit'];
const STRENGTH_GOAL_TYPES = ['strength', 'hypertrophy']; // doeltypen van canon:KRA-17
const INTENSITIES = ['easy', 'normal', 'hard']; // canon:PER-31
const LEVELS = ['new', 'back', 'active'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isDate = v => ISO.test(String(v || '')) && !Number.isNaN(Date.parse(v)) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
const wholeIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

// Antwoorden uit de route → { settings, goals } om te bewaren of mee te geven aan
// het voorbeeld, of { error }. Alles is optioneel behalve mainSport en goalType;
// wat de activiteiten al laten zien, stuurt het scherm niet mee.
//   run:  { level, runsPerWeek, minutesPerRun }
//   ride: { level, ridesPerWeek, minutesPerRide, longestRide, weeksOff }
//   race: { distanceKm, timeSec }   thresholdPace: seconden per km (voorstel uit Strava)
//   mainSport 'strength': kracht als hoofddoel; endurance = de duursporten ernaast
//   (lijst, mag leeg). De krachtvragen zelf leest strengthStart.parseStrengthAnswer.
//   intensity: easy | normal | hard (hard alleen met fietsen als hoofdsport)
//   ftpTest: { kind, watts }        runInjuryDate: datum of null
function parsePlanAnswers(answers, todayISO) {
  const a = answers || {}, strengthMain = a.mainSport === 'strength';
  if (!strengthMain && !SPORTS.includes(a.mainSport)) return { error: 'Kies hardlopen, fietsen of kracht als hoofdsport' };
  if (!(strengthMain ? STRENGTH_GOAL_TYPES : GOAL_TYPES).includes(a.goalType)) return { error: 'Kies een doel' };
  if (a.goalType === 'ftp' && a.mainSport !== 'cycling') return { error: 'Een hogere FTP is een fietsdoel' };
  if (strengthMain && !enduranceBeside(a)) return { error: 'Kies hardlopen of fietsen naast je kracht' };
  // settings.mainSport is de duursport; alleen kracht laat hem zoals hij was.
  const settings = strengthMain ? { ...(a.endurance?.length ? { mainSport: a.endurance[0] } : {}), intensity: null } : { mainSport: a.mainSport };
  if (a.intensity != null && !strengthMain) {
    if (!INTENSITIES.includes(a.intensity) || (a.intensity === 'hard' && a.mainSport !== 'cycling')) return { error: 'Kies hoe intensief je wilt trainen' };
    settings.intensity = a.intensity;
  }

  if (a.run) {
    const { level, runsPerWeek: n, minutesPerRun: min } = a.run;
    if (!LEVELS.includes(level)) return { error: 'Kies hoeveel je nu loopt' };
    if (level === 'new') settings.runStart = { date: todayISO, runsPerWeek: 0, minutesPerRun: 0, ranLastYear: false };
    else {
      if (!wholeIn(n, 1, 7) || !wholeIn(min, 5, 300)) return { error: 'Vul in hoe vaak en hoe lang je loopt' };
      // Herstart (canon:LOP-16): het niveau gold vóór de pauze, dus de opgave krijgt
      // een datum een week meer dan RUN_RESTART_GAP_DAYS terug.
      const date = level === 'back' ? addDaysISO(todayISO, -(RUN_RESTART_GAP_DAYS + 7)) : todayISO;
      settings.runStart = { date, runsPerWeek: n, minutesPerRun: min, ranLastYear: true };
    }
  }

  if (a.race) {
    const { value, reason } = engine.thresholdPaceFromRace({ distanceKm: a.race.distanceKm, timeSec: a.race.timeSec });
    if (!value) return { error: 'Met deze tijd is geen tempo te bepalen: ' + reason };
    if (value < 150 || value > 600) return { error: 'Controleer je tijd: dit tempo klopt waarschijnlijk niet' };
    settings.thresholdPace = value;
  } else if (a.thresholdPace != null) {
    if (!wholeIn(a.thresholdPace, 150, 600)) return { error: 'Tempo moet tussen 2:30 en 10:00 per km liggen' };
    settings.thresholdPace = a.thresholdPace;
  }

  if (a.runInjuryDate !== undefined) {
    if (a.runInjuryDate !== null && (!isDate(a.runInjuryDate) || a.runInjuryDate > todayISO)) return { error: 'Kies een datum in het verleden voor je blessure' };
    settings.runInjuryDate = a.runInjuryDate;
  }

  if (a.ride) {
    const { level, ridesPerWeek: n, minutesPerRide: min, longestRide, weeksOff } = a.ride;
    if (!LEVELS.includes(level)) return { error: 'Kies hoeveel je nu fietst' };
    if (level === 'new') settings.rideStart = { date: todayISO, ridesPerWeek: 0, minutesPerRide: 0, longestRide: 0, rodeLastYear: false, weeksOff: 0 };
    else {
      if (!wholeIn(min, 10, 600) || (level === 'active' && !wholeIn(n, 1, 7))) return { error: 'Vul in hoe vaak en hoe lang je fietst' };
      settings.rideStart = { date: todayISO, ridesPerWeek: level === 'active' ? n : 0, minutesPerRide: min,
        longestRide: wholeIn(longestRide, 10, 900) ? longestRide : min, rodeLastYear: true,
        weeksOff: level === 'back' ? (wholeIn(weeksOff, 1, 520) ? weeksOff : Math.ceil(RIDE_RESTART_GAP_DAYS / 7)) : 0 };
    }
    settings.rideStart = engine.parseRideStart(settings.rideStart);
    if (!settings.rideStart) return { error: 'Vul in hoe vaak en hoe lang je fietst' };
  }

  if (a.ftpTest) {
    const test = engine.parseFtpTest({ date: todayISO, kind: a.ftpTest.kind, watts: a.ftpTest.watts });
    if (!test) return { error: 'Vul een vermogen in dat past bij je test' };
    const { ftp, ...stored } = test;
    Object.assign(settings, { ftpTest: stored, ftp, ftpDate: test.date });
  }

  return { settings, goals: { mode: a.goalType === 'ftp' || strengthMain ? a.goalType : 'auto' } };
}

// Duursporten naast kracht als hoofddoel, of null bij een ongeldige lijst.
function enduranceBeside(a) {
  const list = a.endurance ?? [];
  return Array.isArray(list) && list.length <= SPORTS.length && list.every(s => SPORTS.includes(s)) ? [...new Set(list)] : null;
}

// Maandag waarop dit plan begint (canon:PER-32). Wie al een lopend plan heeft,
// houdt zijn blokritme; de route opnieuw doorlopen mag de herstelweek niet
// wegschuiven.
function planStartFor(settings, weekPlan, monday) {
  const running = Object.entries(weekPlan || {}).some(([d, list]) => d < monday && d >= addDaysISO(monday, -14)
    && (list || []).some(s => s.source === 'planner'));
  return running ? (settings || {}).planStart || null : monday;
}

// Tempo en vermogen bij de antwoorden, voor de regel onder stap 2.
function thresholdNotes(settings) {
  const s = settings || {};
  return {
    thresholdPace: s.thresholdPace || null,
    easyPace: s.thresholdPace > 0 ? runPaceZones(s.thresholdPace).Z2 : null,
    ftp: s.ftp || null,
  };
}

// Doeltijd die bij het tempo van nu past (canon:LOP-08, zelfde Riegel als
// thresholdPaceFromRace, andersom), alleen binnen het bereik van die regel.
function predictedRaceTime(km, thresholdPace) {
  if (!(thresholdPace > 0) || !engine.thresholdPaceFromRace({ distanceKm: km, timeSec: 3600 }).value) return null;
  return Math.round(3600 * (km * thresholdPace / 3600) ** RIEGEL_EXPONENT);
}

// Weken die een doel vraagt vanaf het niveau van nu, en de eerste zondag die daarbij
// past als de week van startMonday week 1 is (canon:LOP-20, canon:FIE-12).
//   target: { sport, preset, distanceKm, durationMin }
function goalTiming(target, profiles, { thresholdPace = null, startMonday }) {
  const t = target || {}, run = t.sport === 'running';
  const weeks = run ? engine.weeksToRunGoal(t.preset, profiles.running, thresholdPace > 0 ? thresholdPace / engine.RUN_ZONE_IF.Z2 : null)
    : engine.weeksToRideGoal({ preset: t.preset, duration_min: t.durationMin || null, distance_km: t.distanceKm || null }, profiles.cycling);
  return { weeks: weeks || null, date: weeks ? addDaysISO(startMonday, weeks * 7 - 1) : null,
    predictedSec: run ? predictedRaceTime(t.distanceKm, thresholdPace) : null };
}

// Tijd per keer waar het vak voor open moet staan: wat iemand al doet met een week
// groei erbij, en voor de lange dag wat het doel vraagt. Een maximum, geen duur.
const roundUp = min => Math.min(360, Math.max(30, Math.ceil(min / 15) * 15));
const runWalkMax = Math.max(...RUN_WALK_PROGRAM.map((_, i) => engine.runWalkDuration(i + 1)));

function goalLongMinutes(sport, goal, easyPace) {
  if (!goal) return 0;
  if (sport === 'cycling') return (goal.duration_min || 0) * (goal.preset === 'gran_fondo' ? RIDE_GOAL_LONG_FRACTION : 0);
  const km = RUN_GOAL_LONG_RUN_KM[goal.preset];
  return km ? km * (easyPace ? easyPace[1] : RUN_DEFAULT_EASY_PACE) / 60 : 0;
}

// Tijd voor een gewone loop of rit op het niveau van nu.
function usualMinutes(sport, level) {
  const l = level || {}, run = sport === 'running';
  return roundUp(l.mode === 'beginner' ? (run ? runWalkMax : Math.max(...RIDE_NOVICE_PROGRAM.flatMap(w => w.slice(0, -1))))
    : (l.usualMin || RUNNING_SESSION_MIN) * (run ? RUN_WEEK_GROWTH_CAP : RIDE_WEEK_GROWTH));
}

// Eerste invulling van stap 4 voor wie geen vaste dagen in zijn historie heeft.
// sports: hoofdsport eerst. levels: { running, cycling } = { mode, usualMin, longestMin, perWeek }.
function defaultWeek(sports, levels, goal, easyPace) {
  const DAGEN = [['tuesday', 'thursday', 'sunday', 'saturday', 'monday', 'wednesday', 'friday'], ['wednesday', 'saturday']];
  const slots = [];
  sports.forEach((sport, k) => {
    const l = levels[sport] || {}, run = sport === 'running', beginner = l.mode === 'beginner';
    const usual = usualMinutes(sport, l);
    const long = beginner ? (run ? runWalkMax : Math.max(...RIDE_NOVICE_PROGRAM.map(w => w.at(-1)))) : (l.longestMin || l.usualMin || RUNNING_SESSION_MIN) * (run ? RUN_WEEK_GROWTH_CAP : RIDE_WEEK_GROWTH);
    const advised = run ? RUN_WALK_DAYS : RIDE_DAYS_ADVISED;
    const n = k ? 1 : beginner ? advised : Math.min(6, Math.max(advised, l.perWeek || 0));
    DAGEN[k].slice(0, n).forEach(day => slots.push({ day, modalities: [sport], time_of_day: null,
      minutes: roundUp(!k && day === 'sunday' ? Math.max(long, goalLongMinutes(sport, goal, easyPace)) : usual) }));
  });
  return slots;
}

// Alles wat de schermen aan grenzen in tekst laten zien.
const LIMITS = Object.freeze({
  runNoviceMaxKm: RUN_NOVICE_MAX_KM, runRestartDays: RUN_RESTART_GAP_DAYS, runDaysAdvised: RUN_WALK_DAYS, raceMaxAgeWeeks: RUN_RACE_MAX_AGE_DAYS / 7,
  rideNoviceMaxRides: RIDE_NOVICE_MAX_RIDES, rideRestartWeeks: RIDE_RESTART_GAP_DAYS / 7, rideRestartLongWeeks: RIDE_RESTART_LONG_GAP_DAYS / 7, rideDaysAdvised: RIDE_DAYS_ADVISED,
  rideSpeedKmh: RIDE_DEFAULT_SPEED_KMH, longRideMin: engine.EVENT_PROFILE_BOUNDS.longMinMin, longRideElevation: engine.EVENT_PROFILE_BOUNDS.longMinElevationM,
  hardMinRides: INTENSITY_HARD_MIN_RIDES, qualityWeekMin: RIDE_QUALITY_MIN_WEEK_MINUTES,
});

module.exports = { INTENSITIES, parsePlanAnswers, planStartFor, thresholdNotes, enduranceBeside, usualMinutes, defaultWeek, goalLongMinutes, predictedRaceTime, goalTiming, LIMITS };
