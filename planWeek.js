'use strict';
// planWeek.js — Eén week plannen, vooruit plannen en de weekprognose (PM2).
// Puur: geen I/O en geen eigen klok. De beslissingen vallen in planner.solveWeek;
// dit bestand levert per week de invoer en voegt de uitkomst in het weekplan.
// Prognose, voorbeeldplan en opgeslagen plan lopen door dezelfde planWeek, zodat
// ze nooit andere regels volgen.

const engine = require('./engine');
const { addDaysISO } = require('./planOverview');
const { isStrengthGoal } = require('./strengthWeek');
const { slotsWithStart, withStartTimes } = require('./startTimes');
const {
  applyFixedSessions, fixedSkipNotes, isHardSession, isReplaceableSession, plannedRunDistanceM,
  sessionModality, solveWeek, stravaModality, summarizeWeek,
} = require('./planner');

const {
  MISSED_WEEK_LONG_FACTOR, MISSED_WEEK_MIN_DAYS, RECOVERY_MINUTES_MAX_SHARE, RIDE_RESTART_GAP_DAYS,
} = require('./canonConstants.generated');

const isoDay = nowMs => new Date(nowMs).toISOString().slice(0, 10);

// ── plan_skeleton: de lopende week, met in `next` de week erna ───────────────
// Zonder die plek zou vooruit plannen de meldingen en de herstel- of
// tapercontext van de lopende week overschrijven.
function skeletonForWeek(stored, monday) {
  const hit = [stored, stored && stored.next].find(s => s && s.weekStart === monday);
  if (!hit) return null;
  const { next, ...own } = hit;
  return own;
}

function storeSkeleton(stored, skeleton, thisMonday) {
  if (skeleton.weekStart !== thisMonday) return { ...(skeletonForWeek(stored, thisMonday) || {}), next: skeleton };
  const next = skeletonForWeek(stored, addDaysISO(thisMonday, 7));
  return next ? { ...skeleton, next } : skeleton;
}

// Loopjes die tussen vandaag en de planweek nog open staan, tellen als gedaan.
// Anders ziet de sprongregel een te korte langste loop.
function withOpenRuns({ activities, runningDailyETL, thresholdPace }, weekPlan, fromISO, untilISO) {
  const acts = [...(activities || [])];
  const etl = { ...(runningDailyETL || {}) };
  for (const [date, list] of Object.entries(weekPlan || {})) {
    if (date < fromISO || date >= untilISO) continue;
    for (const s of list || []) {
      if (!s || sessionModality(s) !== 'running') continue;
      if (s.missed || s.unplanned || s.matchedActivityId || s.completionScore !== undefined) continue;
      acts.push({ type: 'Run', start_date: date, moving_time: (s.duration || 0) * 60,
                  distance: plannedRunDistanceM(s.blokken || [], thresholdPace) || 0 });
      etl[date] = (etl[date] || 0) + (s.targetTSS || 0);
    }
  }
  return { activities: acts, runningDailyETL: etl };
}

// Vaste sessies en nieuwe plannersessies in het weekplan van één week; alles wat
// isReplaceableSession niet vervangbaar noemt, blijft staan.
function mergeWeek(weekPlan, fixedSessions, planSessions, monday, todayISO, fixedCtx) {
  const sunday = addDaysISO(monday, 6);
  const out = applyFixedSessions(weekPlan || {}, fixedSessions, monday, todayISO, fixedCtx);
  for (const [date, list] of Object.entries(out)) {
    out[date] = (list || []).filter(s => !isReplaceableSession(s, date, monday, sunday, todayISO));
  }
  for (const [date, list] of Object.entries(planSessions || {})) out[date] = [...(out[date] || []), ...list];
  return out;
}

// canon:LOP-12 en canon:FIE-02: het beginnersschema kent geen herstelweken; wie erin zit gaat door of
// herhaalt zijn stap. Alleen als dat de enige duursport is, en niet in de week
// na een doel (canon:PER-30).
function withoutSchemeRecovery(row, runProfile, rideProfile) {
  if (!row.is_deload || row.post_event_recovery) return row;
  const inScheme = row.dominant_modality === 'running' ? runProfile.mode === 'beginner' && !(rideProfile.referenceMinutes > 0)
    : row.dominant_modality === 'cycling' && rideProfile.mode === 'beginner' && !(runProfile.referenceMinutes > 0);
  if (!inScheme) return row;
  return { ...row, is_deload: false };
}

// canon:PER-04: hoeveel minuten fietsen en lopen een herstelweek hoogstens heeft,
// uit de laatste belastingsweek waarin echt getraind is. Null zonder zo'n week.
function recoveryMinutes(row, runProfile, rideProfile, today) {
  if (!row.is_deload || !row.last_load_week) return null;
  const minutes = profile => new Map(profile.weeks.map(w => [w.from, w.durations.reduce((t, m) => t + m, 0)]));
  const run = minutes(runProfile), ride = minutes(rideProfile);
  const trained = runProfile.weeks.map((_, i) => addDaysISO(row.last_load_week, -7 * i))
    .map(week => ({ week, running: run.get(week) || 0, total: (run.get(week) || 0) + (ride.get(week) || 0) })).filter(w => w.total > 0);
  let [last, before] = trained;
  if (!last) return null;
  // Een lopende week is nog niet af: dan telt de week ervoor als die groter was.
  if (before && addDaysISO(last.week, 6) >= today && before.total > last.total) last = before;
  return { total: Math.floor(last.total * RECOVERY_MINUTES_MAX_SHARE), running: Math.floor(last.running * RECOVERY_MINUTES_MAX_SHARE) };
}

// canon:PLA-05: de laatste onderbreking van MISSED_WEEK_MIN_DAYS dagen of langer
// zonder fietsen en lopen, nog bezig of kort geleden voorbij.
// → { from: laatste trainingsdag ervoor, until: laatste dag zonder training, days, open } of
// null. Vanaf RIDE_RESTART_GAP_DAYS geldt de opbouw na een lange pauze (canon:FIE-11,
// canon:LOP-16), die planner en profielen zelf al volgen; dan staat long op true.
const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const actDate = a => String(a.start_date || '').slice(0, 10);
const isEndurance = a => ['cycling', 'running'].includes(stravaModality(a.type));
function trainingGap(activities, today) {
  const since = addDaysISO(today, -120);
  const dates = [...new Set((activities || []).filter(isEndurance).map(actDate).filter(d => d >= since && d <= today))].sort();
  if (!dates.length) return null;
  const make = (from, next, open) => {
    const days = dayDiff(from, next) - 1;
    return days >= MISSED_WEEK_MIN_DAYS ? { from, until: addDaysISO(next, -1), days, open, long: days >= RIDE_RESTART_GAP_DAYS } : null;
  };
  const running = make(dates[dates.length - 1], today, true);
  if (running) return running;
  for (let i = dates.length - 1; i > 0 && dates[i] > addDaysISO(today, -RIDE_RESTART_GAP_DAYS); i--) {
    const g = make(dates[i - 1], dates[i], false);
    if (g) return g;
  }
  return null;
}

// canon:PLA-05: invoer voor de planner. Per sport de lange sessie om van uit te gaan:
// een kwart korter dan voor de onderbreking (grow false), en zodra die er een keer is
// weer de gewone groei vanaf wat sindsdien het langst was.
function gapInput(activities, weekPlan, monday, today) {
  const gap = trainingGap(activities, today);
  if (!gap || gap.long) return null;
  const longest = (sport, from, until) => Math.max(0, ...(activities || [])
    .filter(a => stravaModality(a.type) === sport && actDate(a) >= from && actDate(a) <= until).map(a => (a.moving_time || 0) / 60));
  const planned = sport => Math.max(0, ...Object.entries(weekPlan || {}).filter(([d]) => d >= today && d < monday)
    .flatMap(([, list]) => (list || []).filter(s => s && !s.missed && sessionModality(s) === sport).map(s => Number(s.duration) || 0)));
  const long = sport => {
    const before = longest(sport, addDaysISO(gap.from, -28), gap.from);
    if (!before) return null;
    const back = Math.round(before * MISSED_WEEK_LONG_FACTOR);
    const since = Math.round(Math.max(longest(sport, addDaysISO(gap.from, 1), today), planned(sport)));
    if (since >= before) return null;
    return since >= back * 0.9 ? { longest: since, grow: true } : { longest: back, grow: false };
  };
  return { from: gap.from, until: gap.until, cycling: long('cycling'), running: long('running') };
}

// input: { meso, slots, weekPlan, fixedSessions, derivedRoles, state, params, nowMs }
//   meso:  weekrij uit planner.buildMacrocycle, van deze of een latere week
//   state: { thresholdPace, settings (runStart, runInjuryDate, rideStart, ftp, ftpDate, rideComplaintSince), activities, runningDailyETL, historyStartISO,
//            hevyWorkouts, templatesById, progression, lighterToday, workoutEnvironment,
//            poorRecovery (canon:PLA-06) }
//   dayTimes: settings.dayTimes of de tijden uit de historie (startTimes.js)
//   assumeDone: prognose; het plan van eerdere weken geldt als uitgevoerd
// → { plan, weekPlan, skeleton, fixedCtx, meso (de weekrij zoals gepland) }
function planWeek({ meso: row, slots, weekPlan, fixedSessions, derivedRoles, state, params, nowMs, dayTimes = null, assumeDone = false }) {
  const monday = row.week_start;
  const today = isoDay(nowMs);
  const asOf = monday > today ? monday : today;
  const rideProfile = engine.computeRideProfile(state.activities, weekPlan, state.settings, monday, today, assumeDone);
  // canon:FIE-04 en canon:FIE-11: welke FTP geldt voor deze week, en of er hard
  // werk op mag rusten.
  const ftpStatus = engine.ftpStatus(state.activities, state.settings, today,
    { beginner: rideProfile.mode === 'beginner', pauseBefore: rideProfile.pauseBefore });
  const runs = withOpenRuns(state, weekPlan, today, asOf);
  const runProfile = engine.computeRunProfile(state.activities, weekPlan, state.settings, monday, today, assumeDone);
  const meso = withoutSchemeRecovery(row, runProfile, rideProfile);
  const solverState = {
    ftp: ftpStatus.ftp,
    ftpStatus,
    ftpIndoor: engine.indoorFtp(ftpStatus, rideProfile),
    rideProfile,
    intensity: (state.settings || {}).intensity || null, // canon:PER-31
    // Keuze, schema en begin van kracht (strengthWeek.js).
    settings: state.settings || {},
    thresholdPace: state.thresholdPace,
    runBaseline: engine.longestRunDistance(runs.activities, asOf),
    runAcwr: engine.computeRunAcwr(runs.runningDailyETL, asOf, { historyStartISO: state.historyStartISO || null }),
    // Loophistorie voor de canonregels LOP. Leest open lopen zelf uit weekPlan,
    // dus de oorspronkelijke activiteiten meegeven.
    runProfile,
    recoveryMinutes: recoveryMinutes(meso, runProfile, rideProfile, today),
    // canon:PLA-06: bij slecht herstel vervalt de korte prikkel van canon:PER-05.
    poorRecovery: !!state.poorRecovery,
    // canon:PLA-05: een week of langer zonder training.
    gap: gapInput(state.activities, weekPlan, monday, today),
    // C5m: beenbelasting uit Hevy voor het fietsplafond.
    hevyWorkouts: state.hevyWorkouts,
    templatesById: state.templatesById,
    // WB2a (canon:PER-28): workoutniveau per energiesysteem uit de uitvoering,
    // en vandaag een lichter format bij lage readiness of diepe TSB.
    progression: state.progression,
    lighterToday: state.lighterToday,
    // WB5: binnen of buiten per dag (standaard buiten).
    workoutEnvironment: state.workoutEnvironment || {},
  };

  // M4b: vaste sessies eerst in het weekplan, zodat solveWeek ze als bestaande
  // sessies krijgt en eromheen plant. v2 (canon:PER-27): de weekrij van de
  // engine stuurt ze bij (herstel, taper, wedstrijddag, B/C).
  const fixedCtx = {
    eventDays: meso.event_days || {},
    weeks: { [monday]: { recovery: !!meso.is_deload, taper: meso.phase === 'taper' || meso.phase === 'race_week' } },
    derivedRoles: derivedRoles || {},
  };
  const existing = {};
  for (const [date, list] of Object.entries(mergeWeek(weekPlan, fixedSessions, null, monday, today, fixedCtx))) {
    if (list.length) existing[date] = list;
  }
  // Eerst de tijden en de zes uur tussen kracht en duur (canon:INT-05), dan pas plannen.
  const strengthFirst = isStrengthGoal(meso.dominant_type);
  const timing = { slotsOn: date => (slots || []).filter(s => s.slot_date === date), times: dayTimes || solverState.settings.dayTimes, own: solverState.settings.ownTimes,
                   from: asOf, until: addDaysISO(monday, 6), strengthFirst: () => strengthFirst };
  const timed = withStartTimes(existing, timing);
  const plan = solveWeek(meso, slotsWithStart(slots, timed, timing.times, strengthFirst, timing.own), solverState, timed, params, nowMs);
  plan.diagnostics.constraints.push(...fixedSkipNotes(fixedSessions, monday, today, fixedCtx));

  // Alleen wat de planner deze week werkelijk neerzette; fase, blokweek,
  // weekdoel en verdeling leest iedereen uit engine trainingPlan (C5j).
  const summary = summarizeWeek(plan.prescriptions);
  const skeleton = {
    weekStart: monday,
    plannedTSS: summary.weeklyTSSTarget,
    realizedDistribution: summary.realizedDistribution,
    tidMinutes: summary.tidMinutes,
    diagnostics: plan.diagnostics,
    weekContext: { weeks: fixedCtx.weeks },
  };
  return { plan, skeleton, fixedCtx, meso, weekPlan: withStartTimes(mergeWeek(weekPlan, fixedSessions, plan.sessions, monday, today, fixedCtx), timing) };
}

function weekMinutes(weekPlan, monday) {
  const out = { cycling: 0, running: 0, strength: 0 };
  for (let i = 0; i < 7; i++) {
    for (const s of weekPlan[addDaysISO(monday, i)] || []) {
      const m = sessionModality(s);
      if (m in out && !s.missed) out[m] += Number(s.duration) || 0;
    }
  }
  return { ...out, total: out.cycling + out.running + out.strength };
}

// canon:PLA-01 en canon:PLA-02: het hele plan, van week `from` tot en met de week van
// het laatste doel (zonder A-doel minstens ROLLING_BLOCK_WEEKS, zie
// engine.computeMacrocycle). Elke week wordt echt gepland op de tijdvakken van
// slotsFor(maandag), met de vorige weken als gedaan, zodat de lange sessie en de
// harde sessie van week tot week groeien.
//   weekPlan: het weekplan zoals het nu is
//   planned: week `from` staat al in weekPlan en wordt niet opnieuw gepland
// → { weekPlan, weeks: [{ meso, skeleton, minutes }] }. Geeft slotsFor null (geen
// tijdvakken bekend), dan zijn skeleton en minutes null.
function planToGoal({ rows, from, slotsFor, weekPlan, planned = false, ...input }) {
  let wp = weekPlan || {};
  const weeks = rows.filter(r => r.week_start >= from).map(row => {
    if (planned && row.week_start === from) {
      const { state } = input, today = isoDay(input.nowMs);
      const profiles = [engine.computeRunProfile, engine.computeRideProfile].map(f => f(state.activities, wp, state.settings, from, today, true));
      return { meso: withoutSchemeRecovery(row, ...profiles), skeleton: null, minutes: weekMinutes(wp, from) };
    }
    const slots = slotsFor(row.week_start);
    if (!slots) return { meso: row, skeleton: null, minutes: null };
    const out = planWeek({ ...input, meso: row, slots, weekPlan: wp, assumeDone: true });
    wp = out.weekPlan;
    return { meso: out.meso, skeleton: out.skeleton, minutes: weekMinutes(wp, row.week_start) };
  });
  return { weekPlan: wp, weeks };
}

// Korte vorm van de trainingen van een week voor het voorbeeldplan.
function weekSessions(weekPlan, monday) {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const date = addDaysISO(monday, i);
    for (const s of weekPlan[date] || []) {
      if (s.missed) continue;
      out.push({ date, type: sessionModality(s), title: s.title || '', duration: Number(s.duration) || 0, session_type: s.sessionType || s.split || null,
        hard: isHardSession(s), ...(s.planStep ? { step: s.planStep } : {}), ...(s.recoveryHit ? { short: true } : {}), ...(s.startTime ? { start: s.startTime } : {}) });
    }
  }
  return out;
}

// Prognose bij een net geplande week `from`: per week de fase, de doelen, de minuten
// en de trainingen per dag. minutes en sessions zijn null zonder tijdvakken, in
// plaats van een te lage schatting. Een wedstrijd telt niet mee in de minuten: de
// planner plant op die dag niets.
function forecastWeeks(input) {
  const { weekPlan, weeks } = planToGoal({ ...input, planned: true });
  return weeks.map(({ meso, minutes }) => ({
    week_start: meso.week_start,
    phase: meso.phase,
    is_deload: !!meso.is_deload,
    weeks_to_event: meso.weeks_to_event ?? null,
    events: (meso.events || []).map(e => ({ name: e.name || '', date: e.date, priority: e.priority, sport: e.sport })),
    endurance_tss_target: meso.endurance_tss_target,
    accent: (meso.accent || {}).types || [],
    minutes,
    sessions: minutes ? weekSessions(weekPlan, meso.week_start) : null,
  }));
}

module.exports = { skeletonForWeek, storeSkeleton, withOpenRuns, mergeWeek, planWeek, weekMinutes, weekSessions, planToGoal, forecastWeeks, recoveryMinutes, trainingGap };
