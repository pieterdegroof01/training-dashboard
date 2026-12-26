'use strict';
// runPlan.js — Opbouw van de loopweek volgens de hardloopcanon (domein LOP,
// docs/canon/regels/LOP.json). Puur: geen I/O, geen klok, geen planner- of
// engine-import. engine.js exporteert deze functies; planner.solveWeek zet de
// uitkomst op dagen en bouwt de sessies. Alle getallen komen uit het register.

const {
  RUN_WEEK_GROWTH_CAP, RUN_GROWTH_REFERENCE_WEEKS, RUN_SPIKE_BAND, RUN_SPIKE_WINDOW_DAYS, RUN_SPIKE_MIN_RUNS,
  RUNNING_SESSION_MIN, RIEGEL_EXPONENT, RUN_RACE_MIN_KM, RUN_RACE_MAX_KM, RUN_RACE_MAX_AGE_DAYS,
  RUN_NOVICE_MAX_KM, RUN_NOVICE_WINDOW_DAYS,
  RUN_WALK_PROGRAM, RUN_WALK_DAYS, RUN_WALK_REST_DAYS, RUN_WALK_WARMUP_MIN, RUN_WALK_ADVANCE_SESSIONS, RUN_CONTINUOUS_MIN,
  RUN_EXTRA_DAY_FRACTION, RUN_EXTRA_DAY_MIN_MINUTES, RUN_EXTRA_DAY_HOLD_WEEKS, RUN_LOW_VOLUME_MINUTES,
  RUN_RESTART_GAP_DAYS, RUN_RESTART_FRACTION, RUN_RESTART_MAX_MINUTES, RUN_RESTART_HOLD_WEEKS,
  RUN_FIRST_INTERVAL_AFTER_WEEKS, RUN_FIRST_INTERVAL_MIN_DAYS, RUN_FIRST_INTERVAL,
  RUN_QUALITY_MIN_RUNS, RUN_QUALITY_MIN_WEEK_MINUTES, RUN_QUALITY_WINDOW_WEEKS, RUN_QUALITY_KEEP_WEEKS,
  RUN_GOAL_MIN_WEEKS, RUN_GOAL_LONG_RUN_KM, RUN_DEFAULT_EASY_PACE,
  RUN_INJURY_WEEK_GROWTH, RUN_INJURY_EASY_WEEKS, RUN_INJURY_WINDOW_DAYS,
  RUN_GROWTH_STOP_KM, RUN_OWN_DAYS_MAX, RUN_EASY_MAX_SHARE_OF_LONG,
  EXEC_COMPLETE_FRAC, CANON_REGELS,
} = require('./canonConstants.generated');

const DAY_MS = 86400000;
const RUN_ACTIVITY_TYPES = new Set(['Run', 'TrailRun']);
// Weken terug in het profiel: het kwaliteitsvenster plus een blok ervoor.
const PROFILE_WEEKS = RUN_QUALITY_WINDOW_WEEKS + RUN_GROWTH_REFERENCE_WEEKS;
// Belastingsweken per blok en taperweken voor de rekensom naar een doel.
const LOAD_WEEKS = CANON_REGELS['PER-02'].parameters.loadWeeksBeforeRecovery.waarde;
const GOAL_TAPER_WEEKS = 2; // canon:LOP-20, "plus 2 weken taper"

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const ms = iso => Date.parse(iso + 'T00:00:00Z');
const addDays = (iso, n) => new Date(ms(iso) + n * DAY_MS).toISOString().slice(0, 10);
const dayDiff = (a, b) => Math.round((ms(b) - ms(a)) / DAY_MS);
const mondayOf = iso => addDays(iso, -((new Date(ms(iso)).getUTCDay() + 6) % 7));
const sum = list => list.reduce((t, x) => t + x, 0);
const median = list => {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const isRunSession = s => !!s && (s.type === 'running' || s.type === 'Run' || s.type === 'TrailRun');

// ─── Beginnersschema (canon:LOP-12, canon:LOP-13) ────────────────────────────
const runWalkMinutes = stap => { const p = RUN_WALK_PROGRAM[stap - 1]; return p.herhalingen * p.lopen_min; };
// Hele minuten, naar boven: zo lang moet het tijdvak zijn.
const runWalkDuration = stap => {
  const p = RUN_WALK_PROGRAM[stap - 1];
  return Math.ceil(2 * RUN_WALK_WARMUP_MIN + runWalkMinutes(stap) + (p.herhalingen - 1) * p.wandelen_min);
};

// ─── Profiel uit de loophistorie ─────────────────────────────────────────────

// Wat de atleet zelf opgaf over zijn loopniveau (settings.runStart), of null.
// Alleen nodig zolang de activiteiten het niet laten zien.
// { date, runsPerWeek, minutesPerRun, ranLastYear }
function parseRunStart(v) {
  if (!v || typeof v !== 'object' || !ISO.test(String(v.date || ''))) return null;
  const runsPerWeek = Math.round(Number(v.runsPerWeek)), minutesPerRun = Math.round(Number(v.minutesPerRun));
  const n = runsPerWeek >= 0 && runsPerWeek <= 7 ? runsPerWeek : 0;
  const min = minutesPerRun > 0 && minutesPerRun <= 300 ? minutesPerRun : 0;
  if (n > 0 && !min) return null;
  return { date: v.date, runsPerWeek: n, minutesPerRun: min, ranLastYear: n > 0 || v.ranLastYear === true };
}

// Puur. Alles wat de loopregels over de atleet moeten weten, gezien vanaf de
// maandag van de te plannen week.
//   activities: Strava-vorm; weekPlan: { datum: [sessie] }; settings: thresholdPace
//   niet nodig, wel runStart en runInjuryDate.
// Open lopen in het weekplan tussen vandaag en de planweek tellen als gelopen
// (zelfde aanname als planWeek.withOpenRuns). Een stap van het beginnersschema
// telt pas als afgerond na een echte training; de prognose
// (assumeDone) neemt aan dat het plan is uitgevoerd.
function computeRunProfile(activities, weekPlan, settings, weekStartISO, todayISO, assumeDone = false) {
  const s = settings || {};
  const asOf = weekStartISO > todayISO ? weekStartISO : todayISO;

  // Schemasessies en kwaliteit uit het weekplan; loopminuten per activiteit.
  const schemeByActivity = new Map();
  const scheme = [], quality = [], open = [];
  for (const [date, list] of Object.entries(weekPlan || {})) {
    if (!ISO.test(date) || !Array.isArray(list)) continue;
    for (const x of list) {
      if (!isRunSession(x) || x.missed || x.unplanned) continue;
      const done = x.matchedActivityId != null;
      const isOpen = !done && x.completionScore === undefined && date >= todayISO;
      if (x.runWalk) {
        const ratio = done && x.duration > 0 ? (x.actualDuration || 0) / x.duration : 0;
        if (done) schemeByActivity.set(String(x.matchedActivityId), { ...x.runWalk, ratio: Math.min(1, ratio) });
        if (date < weekStartISO) scheme.push({ date, stap: x.runWalk.stap,
          af: done ? ratio >= EXEC_COMPLETE_FRAC : isOpen && assumeDone });
      }
      if (date < weekStartISO && (done || isOpen) && (x.runQuality || x.sessionType === 'strides')) {
        quality.push({ date, rang: x.sessionType === 'strides' ? 0 : (x.workout && x.workout.niveau) || 1 });
      }
      if (isOpen && date < weekStartISO) open.push({ date, min: x.runWalk ? x.runWalk.loopMin : x.duration || 0, m: 0, wandel: !!(x.runWalk && x.runWalk.wandelen) });
    }
  }

  const horizon = addDays(asOf, -RUN_NOVICE_WINDOW_DAYS);
  let runs = [];
  for (const a of activities || []) {
    if (!a || !RUN_ACTIVITY_TYPES.has(a.type) || !a.start_date) continue;
    const date = String(a.start_date).slice(0, 10);
    if (date < horizon || date > todayISO) continue;
    const plan = a.id != null ? schemeByActivity.get(String(a.id)) : null;
    const moving = (Number(a.moving_time) || 0) / 60;
    if (!(moving > 0)) continue;
    runs.push({ date, min: plan ? plan.loopMin * plan.ratio : moving, m: Number(a.distance) || 0, wandel: !!(plan && plan.wandelen), schema: !!plan });
  }

  // Zelf opgegeven niveau vult de vier weken vóór de opgave, als Strava daar
  // niets heeft, en de week van de opgave zelf als er pas daarna gepland wordt. canon:LOP-11 (vraagroute) en canon:LOP-20 (tempo onbekend).
  const start = parseRunStart(s.runStart);
  const startMonday = start ? mondayOf(start.date) : null;
  if (start && start.runsPerWeek && !runs.some(r => r.date < startMonday && r.date >= addDays(startMonday, -7 * RUN_GROWTH_REFERENCE_WEEKS))) {
    const zelfdeWeek = [...runs, ...open].some(r => mondayOf(r.date) === startMonday);
    for (let w = startMonday < weekStartISO && !zelfdeWeek ? 0 : 1; w <= RUN_GROWTH_REFERENCE_WEEKS; w++) for (let i = 0; i < start.runsPerWeek; i++) {
      runs.push({ date: addDays(startMonday, -7 * w + Math.floor(i * 7 / start.runsPerWeek)), min: start.minutesPerRun,
        m: start.minutesPerRun * 60 / RUN_DEFAULT_EASY_PACE * 1000, wandel: false, opgave: true });
    }
  }
  const km12m = sum(runs.map(r => r.m)) / 1000;
  runs = [...runs, ...open].sort((a, b) => a.date.localeCompare(b.date));

  // Volle weken vóór de planweek, nieuwste eerst.
  const weeks = Array.from({ length: PROFILE_WEEKS }, (_, i) => {
    const from = addDays(weekStartISO, -7 * (i + 1)), to = addDays(from, 6);
    const list = runs.filter(r => r.date >= from && r.date <= to);
    return { from, durations: list.map(r => r.min), days: new Set(list.map(r => r.date)).size, wandel: list.some(r => r.wandel) };
  });
  const inWeek = runs.filter(r => r.date >= weekStartISO);
  const before = runs.filter(r => r.date < asOf || r.date <= todayISO);
  const last = before[before.length - 1] || null;

  // canon:LOP-16. Laatste pauze van RUN_RESTART_GAP_DAYS of langer: loopt die
  // nog, of is de atleet korter dan RUN_RESTART_HOLD_WEEKS weken terug?
  let restart = null;
  // Vier volle weken zonder loop is op een of twee dagen na dezelfde pauze; er is
  // dan geen referentieweek om op te bouwen.
  const recent = weeks.slice(0, RUN_GROWTH_REFERENCE_WEEKS);
  if (last && (dayDiff(last.date, asOf) >= RUN_RESTART_GAP_DAYS || (last.date < weekStartISO && !recent.some(w => w.days)))) restart = { before: last.date, back: null };
  else for (let i = before.length - 1; i > 0; i--) {
    if (dayDiff(before[i - 1].date, before[i].date) < RUN_RESTART_GAP_DAYS) continue;
    if (dayDiff(mondayOf(before[i].date), weekStartISO) < 7 * RUN_RESTART_HOLD_WEEKS) restart = { before: before[i - 1].date, back: before[i].date };
    break;
  }
  if (!last && start && start.ranLastYear) restart = { before: null, back: null };
  if (restart) {
    const from = restart.before ? addDays(restart.before, -7 * RUN_GROWTH_REFERENCE_WEEKS) : null;
    const old = from ? before.filter(r => r.date > from && r.date <= restart.before) : [];
    restart.usualMin = median(old.map(r => r.min));
    restart.runsPerWeek = Math.max(1, Math.round(old.length / RUN_GROWTH_REFERENCE_WEEKS));
  }

  // canon:LOP-12. Lopend schema: door na RUN_WALK_ADVANCE_SESSIONS afgeronde
  // trainingen, anders dezelfde stap. Na een lange pauze begint het opnieuw.
  // Een opgave van na de laatste schematraining gaat voor.
  scheme.sort((a, b) => a.date.localeCompare(b.date));
  const lastScheme = scheme[scheme.length - 1] || null;
  let stap = null, schemaAf = false;
  if (lastScheme && !(start && start.runsPerWeek && start.date > lastScheme.date)) {
    stap = lastScheme.stap;
    if (scheme.filter(x => x.stap === stap && x.af).length >= RUN_WALK_ADVANCE_SESSIONS) {
      if (stap === RUN_WALK_PROGRAM.length) schemaAf = true; else stap += 1;
    }
    if (!schemaAf && dayDiff(lastScheme.date, asOf) >= RUN_RESTART_GAP_DAYS) stap = 1;
  }
  const beginner = !(start && start.ranLastYear) && km12m < RUN_NOVICE_MAX_KM; // canon:LOP-11
  const inSchema = !schemaAf && (stap != null || beginner);

  // Aaneengesloten loopweken zonder wandelpauzes (canon:LOP-18).
  let streak = 0;
  while (streak < weeks.length && weeks[streak].days > 0 && !weeks[streak].wandel) streak++;

  // Kwaliteit per week, nieuwste eerst (canon:LOP-17).
  const byWeek = new Map();
  for (const q of quality) byWeek.set(mondayOf(q.date), Math.max(byWeek.get(mondayOf(q.date)) ?? -1, q.rang));
  const ranks = [...byWeek.entries()].filter(([w]) => w >= weeks[weeks.length - 1].from).sort((a, b) => b[0].localeCompare(a[0]));
  const recentQuality = ranks.length && ranks[0][0] >= weeks[RUN_GROWTH_REFERENCE_WEEKS - 1].from ? ranks[0][1] : null;

  // canon:LOP-21. De datum geeft de atleet zelf op.
  const injury = ISO.test(String(s.runInjuryDate || '')) && s.runInjuryDate <= todayISO
    && dayDiff(s.runInjuryDate, asOf) <= RUN_INJURY_WINDOW_DAYS ? s.runInjuryDate : null;
  const firstAfter = injury ? before.find(r => r.date > injury) : null;

  // canon:LOP-22. Structureel: wat in minstens twee van de vier weken gehaald is
  // (plus de weekgroei), zodat één uitschieter het gewone niveau niet bepaalt.
  const tweede = list => [...list].sort((a, b) => b - a)[1] || 0;
  const minutes = recent.map(w => sum(w.durations));
  const metAfstand = runs.filter(r => r.m > 0 && !r.wandel);

  const window30 = runs.filter(r => r.date < asOf && dayDiff(r.date, asOf) <= RUN_SPIKE_WINDOW_DAYS);
  return {
    weekStart: weekStartISO,
    weeks,
    mode: inSchema ? 'beginner' : restart || !recent.some(w => w.days) ? 'herstart' : 'loper',
    stap: inSchema ? stap || 1 : null,
    restart: restart || (inSchema || recent.some(w => w.days) ? null : { usualMin: median(runs.map(r => r.min)), runsPerWeek: 1 }),
    referenceMinutes: Math.round(Math.max(0, ...recent.map(w => sum(w.durations)))), // canon:LOP-03
    referenceDays: Math.max(0, ...recent.map(w => w.days)),
    ownMinutes: Math.round(Math.min(Math.max(0, ...minutes), tweede(minutes) * RUN_WEEK_GROWTH_CAP)), // canon:LOP-22
    ownDays: tweede(recent.map(w => w.days)),
    paceSecPerKm: metAfstand.length ? sum(metAfstand.map(r => r.min)) * 60 / (sum(metAfstand.map(r => r.m)) / 1000) : RUN_DEFAULT_EASY_PACE,
    usualMin: median(recent.flatMap(w => w.durations)),
    longestMin: Math.max(0, ...window30.map(r => r.min)),
    runCount30: window30.length,
    streak,
    quality: { last: recentQuality, raised: recentQuality != null && (ranks.length < 2 || ranks[0][1] > ranks[1][1]) },
    injury: injury ? { date: injury, easyOnly: !firstAfter || dayDiff(firstAfter.date, asOf) < 7 * RUN_INJURY_EASY_WEEKS } : null,
    // Al gelopen in de planweek zelf.
    done: inWeek.map(r => ({ date: r.date, minutes: r.min, schema: !!r.schema })),
    lastRunDate: before.filter(r => r.date < weekStartISO).map(r => r.date).pop() || null,
    km12m: Math.round(km12m * 10) / 10,
  };
}

// canon:LOP-19: genoeg lopen en minuten over de laatste weken.
function runQualityReady(profile) {
  const w = profile.weeks.slice(0, RUN_QUALITY_WINDOW_WEEKS);
  const enough = (values, min, n) => sum([...values].sort((a, b) => b - a).slice(0, n)) / n >= min;
  const n = (profile.quality && profile.quality.last) ? RUN_QUALITY_KEEP_WEEKS : RUN_QUALITY_WINDOW_WEEKS;
  return enough(w.map(x => x.durations.length), RUN_QUALITY_MIN_RUNS, n)
    && enough(w.map(x => sum(x.durations)), RUN_QUALITY_MIN_WEEK_MINUTES, n);
}

// Puur. Bovengrens van de loopweek als lopen de hoofdsport is (canon:LOP-22):
// nooit minder dan de atleet structureel al loopt. Met een halve of hele
// marathon als doel mag de week doorgroeien tot RUN_GROWTH_STOP_KM.
//   sessions, minutes: wat de weekrij geeft; dayFactor: minder dagen in de taper
function runWeekLimits(profile, { sessions, minutes, longGoal = false, dayFactor = 1 }) {
  if (profile.mode !== 'loper' || !(sessions > 0)) return { sessions, minutes, high: false };
  const stop = Math.round(RUN_GROWTH_STOP_KM * profile.paceSecPerKm / 60);
  return {
    sessions: Math.max(sessions, Math.round(Math.min(profile.ownDays, RUN_OWN_DAYS_MAX) * dayFactor)),
    minutes: Math.max(minutes, profile.ownMinutes, longGoal ? stop : 0),
    high: profile.ownMinutes >= stop,
  };
}

// ─── Weekplan ────────────────────────────────────────────────────────────────

// Verdeelt minuten gelijk over tijdvakken; wat in een kort vak niet past gaat
// naar de andere, tot max per loop. Uitkomst in de volgorde van slots.
function splitRunMinutes(total, slots, max) {
  const out = slots.map(() => 0);
  let rest = total;
  const order = slots.map((_, i) => i).sort((a, b) => slots[a] - slots[b] || a - b);
  order.forEach((i, k) => {
    out[i] = Math.max(0, Math.min(slots[i], max, Math.floor(rest / (order.length - k))));
    rest -= out[i];
  });
  return out;
}

// Alle keuzes van n uit list (hoogstens 7 dagen, dus klein).
function combinations(list, n) {
  if (n === 0) return [[]];
  return list.flatMap((x, i) => combinations(list.slice(i + 1), n - 1).map(c => [x, ...c]));
}

// n dagen met zo weinig mogelijk aansluitende loopdagen, daarna de meeste
// ruimte, daarna de vroegste. must: minstens één dag moet hieraan voldoen.
function pickDays(days, n, fixedDates, must = null) {
  let best = null;
  for (const c of combinations(days, Math.min(n, days.length))) {
    if (must && !c.some(must)) continue;
    const all = [...c.map(d => d.date), ...fixedDates].sort();
    const dicht = all.filter((d, i) => i && dayDiff(all[i - 1], d) <= 1).length;
    const ruimte = sum(c.map(d => d.minutes));
    if (!best || dicht < best.dicht || (dicht === best.dicht && ruimte > best.ruimte)) best = { c, dicht, ruimte };
  }
  return best ? best.c : null;
}

// canon:LOP-16. Zonder bekende loopduur geldt de standaardsessie (LOP-06).
function restartMinutes(profile) {
  const usual = (profile.restart && profile.restart.usualMin) || RUNNING_SESSION_MIN;
  return Math.max(RUN_EXTRA_DAY_MIN_MINUTES, Math.min(RUN_RESTART_MAX_MINUTES, Math.round(usual * RUN_RESTART_FRACTION)));
}

// Puur. Loopweek volgens de canon.
//   profile: computeRunProfile
//   week: { running_sessions, running_minutes_cap, running_volume_factor, loading, is_deload }
//         loading false (taper) = geen groei, extra loopdag of eerste versnellingen
//   days: vrije loopdagen [{ date, minutes, long? }]; long false = geen lange of
//         kwaliteitsloop mogelijk op die dag
//   opts: { planned: [{ date, minutes }] al vaste lopen deze week,
//           longDate (dag die de lange loop moet krijgen), hasLong (de week heeft al een lange loop),
//           longWant(budget, slotMinuten) lengte volgens het eventprofiel, maxRunMin (sprongregel in afstand),
//           longGoalMin (minuten waar de lange loop naartoe groeit), maxTotal (plafond van een herstelweek),
//           hit (sessietype gewenst en tempo bekend), qualityMin (duur van de stap, canon:PLA-03),
//           recoveryHitMin (duur van de korte prikkel in een herstelweek, canon:PER-05), noQuality, qualityDay(date, longDate) -> bool, hold (LOP-17) }
// → { mode, stap, budget, runs: [{ date, minutes, kind }], notes: [{ kind, ... }] }
//   kind: runwalk | long | easy | quality | strides
function planRunWeek(profile, week, days, opts = {}) {
  const notes = [];
  const planned = opts.planned || [];
  const used = [...profile.done, ...planned];
  const usedMinutes = sum(used.map(r => r.minutes));
  const usedDates = [...new Set(used.map(r => r.date))];
  const sessions = Math.max(0, week.running_sessions || 0);
  const free = days.filter(d => !usedDates.includes(d.date)).sort((a, b) => a.date.localeCompare(b.date));
  const out = (budget, runs, extra = {}) => ({ mode: profile.mode, stap: profile.stap, budget: Math.max(0, Math.round(budget)), runs: runs.sort((a, b) => a.date.localeCompare(b.date)), notes, ...extra });
  if (!sessions) return out(0, []);

  if (profile.mode === 'beginner') {
    // canon:LOP-13: niet naast een loop van RUN_CONTINUOUS_MIN aaneen.
    const p = RUN_WALK_PROGRAM[profile.stap - 1];
    if (p.wandelen_min > 0 && used.some(r => !r.schema && r.minutes >= RUN_CONTINUOUS_MIN)) {
      notes.push({ kind: 'run_walk_skipped' });
      return out(0, []);
    }
    const duration = runWalkDuration(profile.stap);
    const chosen = [];
    const taken = [...usedDates, ...(profile.lastRunDate ? [profile.lastRunDate] : [])];
    const n = Math.min(RUN_WALK_DAYS, sessions) - usedDates.length;
    const fits = free.filter(d => d.minutes >= duration);
    if (free.length && !fits.length) notes.push({ kind: 'run_walk_no_slot', need: duration });
    for (const d of fits) {
      if (chosen.length >= n) break;
      if ([...taken, ...chosen.map(c => c.date)].some(x => Math.abs(dayDiff(x, d.date)) <= RUN_WALK_REST_DAYS)) continue;
      chosen.push({ date: d.date, minutes: duration, kind: 'runwalk' });
    }
    notes.push({ kind: 'run_walk', stap: profile.stap, stappen: RUN_WALK_PROGRAM.length });
    return out(chosen.length * runWalkMinutes(profile.stap), chosen);
  }

  if (profile.mode === 'herstart') {
    const per = restartMinutes(profile);
    const n = Math.min(sessions, (profile.restart && profile.restart.runsPerWeek) || 1) - usedDates.length;
    notes.push({ kind: 'run_restart' });
    const chosen = n > 0 ? pickDays(free.filter(d => d.minutes >= RUN_EXTRA_DAY_MIN_MINUTES), n, usedDates) || [] : [];
    return out(Math.max(0, n) * per, chosen.map(d => ({ date: d.date, minutes: Math.min(d.minutes, per), kind: 'easy' })));
  }

  // ── Loper ──
  const ref = profile.referenceMinutes, refDays = profile.referenceDays;
  const factor = week.running_volume_factor ?? 1;
  const loading = factor === 1 && !week.is_deload && week.loading !== false;
  const cap = week.running_minutes_cap ?? Infinity;
  const usual = Math.round(profile.usualMin || RUNNING_SESSION_MIN);
  const wanted = Math.min(sessions, usedDates.length + free.length);

  // canon:LOP-15: is er de afgelopen weken een loopdag bijgekomen, dan blijft
  // het weektotaal nog staan.
  const w = profile.weeks;
  let extraHold = false;
  for (let k = 1; k < RUN_EXTRA_DAY_HOLD_WEEKS; k++) {
    const older = Math.max(0, ...w.slice(k, k + RUN_GROWTH_REFERENCE_WEEKS - 1).map(x => x.days));
    if (older > 0 && w[k - 1].days > older) extraHold = true;
  }
  let extraDays = loading && !extraHold && !opts.hold && wanted > refDays
    ? (ref <= RUN_LOW_VOLUME_MINUTES ? wanted - refDays : 1) : 0;

  const growth = profile.injury ? RUN_INJURY_WEEK_GROWTH : RUN_WEEK_GROWTH_CAP; // canon:LOP-21, canon:LOP-02
  const perExtra = Math.max(RUN_EXTRA_DAY_MIN_MINUTES, Math.round(usual * RUN_EXTRA_DAY_FRACTION));
  if (extraDays && Math.min(cap, ref) + extraDays * perExtra > cap) extraDays = 0;

  // canon:LOP-19 en canon:LOP-18; canon:LOP-21 houdt nieuwe intensiteit tegen.
  const nTotal = Math.min(wanted, refDays + extraDays);
  const mayStart = profile.quality.last != null || !(profile.injury && profile.injury.easyOnly);
  const ready = runQualityReady(profile);
  let quality = null;
  if (!week.is_deload && !opts.hasQuality && !opts.noQuality && mayStart) {
    if (opts.hit && ready) quality = 'quality';
    else if (!ready && loading && profile.streak >= RUN_FIRST_INTERVAL_AFTER_WEEKS && nTotal >= RUN_FIRST_INTERVAL_MIN_DAYS) quality = 'strides';
    if (opts.hit && !ready) notes.push({ kind: 'run_quality_not_ready' });
  }
  const recoveryHit = !!(week.is_deload && opts.recoveryHitMin && ready && !opts.hasQuality && !opts.noQuality);
  if (recoveryHit) quality = 'quality';
  // canon:LOP-17: nieuwe intensiteit niet in een week met een extra loopdag, en
  // anders de loopminuten gelijk.
  // Is er geen dag voor de kwaliteitsloop, dan geldt de week zonder: de minuten
  // mogen dan gewoon groeien.
  const withoutQuality = () => {
    const r = planRunWeek(profile, week, days, { ...opts, noQuality: true });
    if (quality === 'quality' && !recoveryHit) r.notes.push({ kind: 'run_quality_no_slot' });
    return r;
  };
  const isNew = quality && (profile.quality.last == null || (quality === 'quality' && profile.quality.last === 0));
  if (isNew && (extraDays || extraHold)) quality = null;
  const hold = opts.hold || extraHold || !!(quality && isNew);

  let total;
  if (factor < 1) total = Math.round(Math.min(ref, cap) * factor);
  else if (extraDays) total = ref + extraDays * perExtra;
  else total = hold || !loading ? ref : Math.floor(ref * growth);
  total = Math.min(total, cap, opts.maxTotal ?? Infinity);
  const budget = Math.max(0, total - usedMinutes);
  let n = Math.min(nTotal - usedDates.length, Math.floor(budget / RUN_EXTRA_DAY_MIN_MINUTES));
  const usable = free.filter(d => d.minutes >= RUN_EXTRA_DAY_MIN_MINUTES);
  if (n <= 0 || !usable.length) return out(budget, [], { growing: false });

  // Langste loop: groeit en krimpt mee met de week, nooit boven de sprongregel
  // (canon:LOP-04). Zonder afstandsgrens van de planner telt de duur.
  const scaled = Math.round((profile.longestMin || usual) * (extraDays ? 1 : total / Math.max(1, ref)));
  const longest = Math.round(profile.longestMin);
  const spike = opts.maxRunMin != null ? opts.maxRunMin
    : profile.runCount30 >= RUN_SPIKE_MIN_RUNS ? Math.floor(longest * (1 + RUN_SPIKE_BAND.small)) : Infinity;
  // Vandaag of eerder deze week al zo lang gelopen: dan is de lange loop gedaan.
  const longDone = used.some(r => r.minutes >= scaled * EXEC_COMPLETE_FRAC);
  const longDays = opts.hasLong || longDone ? [] : usable.filter(d => d.long !== false);
  const longDay = longDays.find(d => d.date === opts.longDate)
    || longDays.reduce((b, d) => (!b || d.minutes > b.minutes ? d : b), null);

  const runs = [];
  let rest = budget, maxOther = Math.min(scaled, spike), maxEasy = maxOther;
  if (longDay) {
    // canon:LOP-09: zo lang dat de andere lopen er duidelijk onder blijven.
    const even = Math.ceil(budget / (1 + RUN_EASY_MAX_SHARE_OF_LONG * (n - 1)));
    // Naar het doel toe (canon:LOP-20), een stap van LOP-04 per belastingsweek.
    const toGoal = opts.longGoalMin && loading && !extraDays
      ? Math.min(opts.longGoalMin, Math.floor(longest * (1 + RUN_SPIKE_BAND.small))) : 0;
    // Het aandeel uit het eventprofiel mag hem langer maken, nooit korter dan wat
    // de atleet al loopt: de lange loop moet naar het doel groeien (canon:LOP-20).
    const want = Math.max(scaled, even, toGoal, opts.longWant ? opts.longWant(budget, longDay.minutes) : 0);
    const long = Math.min(longDay.minutes, budget - (n - 1) * RUN_EXTRA_DAY_MIN_MINUTES, spike, want);
    if (Math.min(longDay.minutes, budget, want) > spike) notes.push({ kind: 'run_spike_capped', date: longDay.date });
    runs.push({ date: longDay.date, minutes: long, kind: 'long' });
    rest -= long; n -= 1;
    maxOther = long; // geen loop is langer dan de lange loop
    // Een rustige loop is hoogstens 80 procent van de lange, of wat hij al was.
    maxEasy = Math.min(long, Math.max(Math.floor(long * RUN_EASY_MAX_SHARE_OF_LONG), loading ? usual : 0));
  }
  const longDate = longDay ? longDay.date : opts.longDate || null;
  const others = usable.filter(d => d !== longDay);
  if (n > 0 && others.length) {
    const okQuality = quality ? d => d.long !== false && (!opts.qualityDay || opts.qualityDay(d.date, longDate)) : null;
    const fixed = [...usedDates, ...(longDay ? [longDay.date] : [])];
    const chosen = (okQuality && pickDays(others, n, fixed, okQuality)) || pickDays(others, n, fixed);
    // Liefst een dag waar de hele stap in past.
    const qDays = okQuality ? chosen.filter(okQuality) : [];
    const qDay = qDays.find(d => d.minutes >= (opts.qualityMin || 0)) || qDays.reduce((b, d) => (!b || d.minutes > b.minutes ? d : b), null);
    if (quality && !qDay) return withoutQuality();
    // Een hard format heeft een minimumduur: die loop krijgt eerst zijn gewone
    // duur, de rustige lopen verdelen wat overblijft.
    if (quality === 'quality') {
      const min = Math.min(qDay.minutes, maxOther, recoveryHit ? opts.recoveryHitMin : Math.max(Math.round(usual * factor), Math.floor(rest / chosen.length), opts.qualityMin || 0), rest - (chosen.length - 1) * RUN_EXTRA_DAY_MIN_MINUTES);
      if (recoveryHit && min < opts.recoveryHitMin) return withoutQuality();
      runs.push({ date: qDay.date, minutes: min, kind: quality });
      rest -= min;
    }
    const easy = quality === 'quality' ? chosen.filter(d => d !== qDay) : chosen;
    const dur = splitRunMinutes(rest, easy.map(d => d.minutes), maxEasy);
    easy.forEach((d, i) => { if (dur[i] > 0) runs.push({ date: d.date, minutes: dur[i], kind: d === qDay ? quality : 'easy' }); });
  } else if (quality) return withoutQuality();
  if (extraDays) notes.push({ kind: 'run_extra_day', dagen: extraDays });
  return out(budget, runs, { growing: total > ref });
}

// canon:LOP-18: format van de eerste versnellingen bij een loopduur in minuten.
const firstIntervalFor = minutes => (minutes < RUN_FIRST_INTERVAL.kort.totMin ? RUN_FIRST_INTERVAL.kort : RUN_FIRST_INTERVAL.lang);

// ─── Drempeltempo uit een wedstrijd (canon:LOP-08) ───────────────────────────
// Riegel: afstand in 60 minuten = D x (60 / T) ^ (1 / k). Geeft { value } in
// hele seconden per km, of { value: null, reason }.
const RACE_KM_TOLERANCE = 0.98; // GPS meet een 5 km vaak als 4,95 km
function thresholdPaceFromRace({ distanceKm, timeSec, date = null }, todayISO = null) {
  const km = Number(distanceKm), sec = Number(timeSec);
  if (!(km > 0) || !(sec > 0)) return { value: null, reason: 'afstand of tijd ontbreekt' };
  if (km < RUN_RACE_MIN_KM * RACE_KM_TOLERANCE || km > RUN_RACE_MAX_KM / RACE_KM_TOLERANCE) return { value: null, reason: `alleen van ${RUN_RACE_MIN_KM} km tot en met de halve marathon` };
  if (date && todayISO && (date > todayISO || dayDiff(date, todayISO) > RUN_RACE_MAX_AGE_DAYS)) return { value: null, reason: `ouder dan ${RUN_RACE_MAX_AGE_DAYS / 7} weken` };
  return { value: Math.round(3600 / (km * (3600 / sec) ** (1 / RIEGEL_EXPONENT))) };
}

// ─── Weken tot een loopdoel (canon:LOP-20) ───────────────────────────────────
// goal: '5k' | '10k' | 'half_marathon' | 'marathon'. Zonder minimum: de weken
// die de atleet vanaf zijn huidige langste loop nodig heeft.
function weeksToBuildRunGoal(goal, profile, easyPaceSec = null) {
  const doelKm = RUN_GOAL_LONG_RUN_KM[goal];
  if (!doelKm) return null;
  const pace = easyPaceSec > 0 ? easyPaceSec : RUN_DEFAULT_EASY_PACE;
  const beginner = profile.mode === 'beginner', herstart = profile.mode === 'herstart';
  const longest = beginner ? runWalkMinutes(RUN_WALK_PROGRAM.length)
    : herstart ? restartMinutes(profile) : profile.longestMin || profile.usualMin;
  const n = Math.max(0, Math.ceil(Math.log(doelKm * pace / 60 / longest) / Math.log(1 + RUN_SPIKE_BAND.small)));
  const eerst = beginner ? RUN_WALK_PROGRAM.length - profile.stap + 1 : herstart ? RUN_RESTART_HOLD_WEEKS : 0;
  return eerst + n + Math.max(0, Math.floor((n - 1) / LOAD_WEEKS)) + GOAL_TAPER_WEEKS;
}
// Laat de atleet de datum aan de app, dan geldt ook het minimum per afstand.
function weeksToRunGoal(goal, profile, easyPaceSec = null) {
  const need = weeksToBuildRunGoal(goal, profile, easyPaceSec);
  return need == null ? null : Math.max(RUN_GOAL_MIN_WEEKS[goal], need);
}

// Melding per komend loopdoel dat krapper is dan LOP-20 vraagt.
function runGoalWarnings(events, profile, easyPaceSec = null) {
  return (events || []).flatMap(e => {
    if (e.sport !== 'running' || e.date < profile.weekStart) return [];
    const need = weeksToBuildRunGoal(e.preset, profile, easyPaceSec);
    const have = Math.floor(dayDiff(profile.weekStart, e.date) / 7) + 1;
    // In de laatste twee weken valt er niets meer op te bouwen.
    if (!need || have >= need || have <= GOAL_TAPER_WEEKS) return [];
    // De keuzes van canon:LOP-20: later, de langste kortere afstand die op deze
    // datum wel past, of toch doorgaan.
    const km = RUN_GOAL_LONG_RUN_KM;
    const shorter = Object.keys(km).filter(p => km[p] < km[e.preset] && weeksToBuildRunGoal(p, profile, easyPaceSec) <= have)
      .sort((a, b) => km[b] - km[a])[0];
    const options = [
      { kind: 'later', date: addDays(e.date, 7 * (need - have)) },
      ...(shorter ? [{ kind: 'shorter', preset: shorter, date: e.date }] : []),
      { kind: 'continue' },
    ];
    return [{ kind: 'run_goal_tight', date: e.date, name: e.name || null, weeksNeeded: need, weeksLeft: have, options, text: CANON_REGELS['LOP-20'].atleetmelding.tekst }];
  });
}

module.exports = {
  computeRunProfile, planRunWeek, runWeekLimits, parseRunStart, runQualityReady, splitRunMinutes, pickDays, firstIntervalFor,
  runWalkMinutes, runWalkDuration, thresholdPaceFromRace, weeksToRunGoal, runGoalWarnings,
};
