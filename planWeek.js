'use strict';
// planWeek.js — Eén week plannen, vooruit plannen en de weekprognose (PM2).
// Puur: geen I/O en geen eigen klok. De beslissingen vallen in planner.solveWeek;
// dit bestand levert per week de invoer en voegt de uitkomst in het weekplan.
// Prognose, voorbeeldplan en opgeslagen plan lopen door dezelfde planWeek, zodat
// ze nooit andere regels volgen.

const engine = require('./engine');
const { RUN_GROWTH_REFERENCE_WEEKS } = require('./canonConstants.generated');
const { addDaysISO } = require('./planOverview');
const {
  applyFixedSessions, fixedSkipNotes, isReplaceableSession, plannedRunDistanceM,
  sessionModality, solveWeek, summarizeWeek,
} = require('./planner');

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
// Anders ziet de 10%-grens een halve week en de spike-grens een te korte
// langste loop.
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

// Loopminuten van de week vóór de planweek, voor de 10%-grens in solveWeek.
// Loopt die week nog en staat er geen loop in het plan, dan zegt een halve week
// niets (op maandag 0, en 0 betekent in solveWeek: geen grens). Dan geldt de
// hoogste van de laatste volle weken (canon:LOP-03) als die hoger is.
function previousRunMinutes(activities, weekPlan, monday, today) {
  const prev = addDaysISO(monday, -7);
  const minutes = engine.runMinutesInWeek(activities, prev);
  if (today < prev || today >= monday) return minutes;
  const planned = Object.entries(weekPlan || {}).some(([d, list]) => d >= prev && d < monday &&
    (list || []).some(s => s && !s.unplanned && sessionModality(s) === 'running'));
  if (planned) return minutes;
  const full = Array.from({ length: RUN_GROWTH_REFERENCE_WEEKS }, (_, i) => engine.runMinutesInWeek(activities, addDaysISO(prev, -7 * (i + 1))));
  return Math.max(minutes, ...full);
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

// input: { meso, slots, weekPlan, fixedSessions, derivedRoles, state, params, nowMs }
//   meso:  weekrij uit planner.buildMacrocycle, van deze of een latere week
//   state: { ftp, thresholdPace, activities, runningDailyETL, historyStartISO,
//            hevyWorkouts, templatesById, progression, lighterToday, workoutEnvironment }
// → { plan, weekPlan, skeleton, fixedCtx }
function planWeek({ meso, slots, weekPlan, fixedSessions, derivedRoles, state, params, nowMs }) {
  const monday = meso.week_start;
  const today = isoDay(nowMs);
  const asOf = monday > today ? monday : today;
  const runs = withOpenRuns(state, weekPlan, today, asOf);
  const solverState = {
    ftp: state.ftp,
    thresholdPace: state.thresholdPace,
    runBaseline: engine.longestRunDistance(runs.activities, asOf),
    runAcwr: engine.computeRunAcwr(runs.runningDailyETL, asOf, { historyStartISO: state.historyStartISO || null }),
    lastWeekRunMinutes: previousRunMinutes(runs.activities, weekPlan, monday, today),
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
  const plan = solveWeek(meso, slots, solverState, existing, params, nowMs);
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
  return { plan, skeleton, fixedCtx, weekPlan: mergeWeek(weekPlan, fixedSessions, plan.sessions, monday, today, fixedCtx) };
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

// Weekminuten van week `from` tot en met de week van het laatste doel (zonder
// A-doel minstens ROLLING_BLOCK_WEEKS, zie engine.computeMacrocycle). Elke week
// wordt echt gepland op de tijdvakken van slotsFor(maandag), met de vorige
// weken als gedaan. Geeft slotsFor null (geen tijdvakken bekend), dan is minutes
// null in plaats van een te lage schatting. weekPlan bevat week `from` al. Een wedstrijd telt niet mee
// in de minuten: de planner plant op die dag niets.
function forecastWeeks({ rows, from, slotsFor, weekPlan, ...input }) {
  let wp = weekPlan;
  return rows.filter(r => r.week_start >= from).map(meso => {
    const slots = meso.week_start === from ? [] : slotsFor(meso.week_start);
    if (slots && meso.week_start !== from) wp = planWeek({ ...input, meso, slots, weekPlan: wp }).weekPlan;
    return {
      week_start: meso.week_start,
      phase: meso.phase,
      is_deload: !!meso.is_deload,
      weeks_to_event: meso.weeks_to_event ?? null,
      events: (meso.events || []).map(e => ({ name: e.name || '', date: e.date, priority: e.priority, sport: e.sport })),
      endurance_tss_target: meso.endurance_tss_target,
      minutes: slots ? weekMinutes(wp, meso.week_start) : null,
    };
  });
}

module.exports = { skeletonForWeek, storeSkeleton, withOpenRuns, mergeWeek, planWeek, weekMinutes, forecastWeeks };
