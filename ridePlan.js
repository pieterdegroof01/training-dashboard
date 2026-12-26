'use strict';
// ridePlan.js — Opbouw van de fietsweek volgens de fietscanon (domein FIE,
// docs/canon/regels/FIE.json). Puur: geen I/O, geen klok, geen planner- of
// engine-import. engine.js exporteert deze functies; planner.solveWeek bouwt de
// sessies. Tegenhanger van runPlan.js. Alle getallen komen uit het register.

const {
  RIDE_NOVICE_MAX_RIDES, RIDE_NOVICE_MIN_RIDE_MINUTES, RIDE_NOVICE_WINDOW_DAYS,
  RIDE_NOVICE_PROGRAM, RIDE_NOVICE_FIT_MINUTES, RIDE_NOVICE_FIT_START_WEEK, RIDE_NOVICE_MAX_MISSED,
  RIDE_FTP_MAX_AGE_DAYS,
  RIDE_GROWTH_REFERENCE_WEEKS, RIDE_WEEK_GROWTH, RIDE_WEEK_GROWTH_MIN_MINUTES,
  RIDE_LONG_MAX_STEP_FRACTION, RIDE_LONG_MAX_STEP_MINUTES, RIDE_LONG_WINDOW_DAYS,
  RIDE_FIRST_INTERVAL, RIDE_FIRST_INTERVAL_AFTER_WEEKS, RIDE_FIRST_INTERVAL_STEP_WEEKS,
  RIDE_QUALITY_MIN_RIDES, RIDE_QUALITY_MIN_WEEK_MINUTES, RIDE_QUALITY_WINDOW_WEEKS, RIDE_QUALITY_KEEP_WEEKS, RIDE_QUALITY_KEEP_WEEK_MINUTES,
  RIDE_DAYS_ADVISED,
  RIDE_EXTRA_DAY_FRACTION, RIDE_EXTRA_DAY_MIN_MINUTES, RIDE_EXTRA_DAY_HOLD_WEEKS, RIDE_LOW_VOLUME_MINUTES, RIDE_EXTRA_DAYS_LOW_VOLUME,
  RIDE_RESTART_GAP_DAYS, RIDE_RESTART_LONG_GAP_DAYS, RIDE_RESTART_FRACTION, RIDE_RESTART_LONG_FRACTION,
  RIDE_RESTART_MAX_MINUTES, RIDE_RESTART_HOLD_WEEKS, RIDE_RESTART_EASY_WEEKS,
  RIDE_GOAL_MIN_WEEKS, RIDE_GOAL_LONG_FRACTION, RIDE_DEFAULT_SPEED_KMH,
  RECOVERY_LOAD_FACTOR, EXEC_COMPLETE_FRAC, EXPECTED_RPE, RPE_HIGH_MARGIN, CANON_REGELS,
} = require('./canonConstants.generated');
const { pickDays, parseRunStart } = require('./runPlan');

const DAY_MS = 86400000;
const RIDE_TYPES = new Set(['Ride', 'VirtualRide']);
// Andere duursport voor de instap in week 5 van het beginschema (canon:FIE-02).
// Wandelen telt niet mee.
const OTHER_ENDURANCE_TYPES = new Set(['Run', 'TrailRun', 'VirtualRun', 'Swim', 'Rowing', 'VirtualRow',
  'NordicSki', 'BackcountrySki', 'RollerSki', 'InlineSkate', 'IceSkate', 'Elliptical']);
const PROFILE_WEEKS = 8;
const EASY_TYPES = new Set(['endurance', 'recovery', 'opener', 'first_interval']);
const LOAD_WEEKS = CANON_REGELS['PER-02'].parameters.loadWeeksBeforeRecovery.waarde;
const GOAL_TAPER_WEEKS = 2; // canon:FIE-12, "plus 2 weken taper"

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

// ─── Profiel uit de rithistorie ──────────────────────────────────────────────

// Wat de atleet zelf opgaf over zijn fietsniveau (settings.rideStart), of null.
// ridesPerWeek is nu; bij 0 met rodeLastYear is minutesPerRide de gewone
// ritduur van voor de pauze en weeksOff hoe lang die al duurt.
function parseRideStart(v) {
  if (!v || typeof v !== 'object' || !ISO.test(String(v.date || '')) || isNaN(ms(v.date))) return null;
  const whole = (x, max) => { const n = Math.round(Number(x)); return n >= 0 && n <= max ? n : 0; };
  const ridesPerWeek = whole(v.ridesPerWeek, 7), minutesPerRide = whole(v.minutesPerRide, 600);
  if (ridesPerWeek > 0 && !minutesPerRide) return null;
  const weeksOff = whole(v.weeksOff, 520);
  return { date: v.date, ridesPerWeek, minutesPerRide, longestRide: Math.max(whole(v.longestRide, 900), minutesPerRide),
    rodeLastYear: ridesPerWeek > 0 || (v.rodeLastYear === true && weeksOff * 7 < RIDE_NOVICE_WINDOW_DAYS), weeksOff };
}

// Ritten die de opgave beschrijft, in de vier weken voor de opgave of voor de
// pauze. Alleen als Strava daar niets heeft.
function ridesFromStart(start, rides, weekStartISO) {
  if (!start || !start.rodeLastYear) return [];
  const monday = mondayOf(start.date);
  const now = start.ridesPerWeek > 0;
  const gap = now ? 0 : 7 * (start.weeksOff || RIDE_RESTART_GAP_DAYS / 7);
  const end = now ? monday : addDays(start.date, -gap + 1); // eerste dag zonder opgegeven rit
  const from = addDays(end, -7 * RIDE_GROWTH_REFERENCE_WEEKS);
  if (rides.some(r => r.date >= from && r.date < (now ? monday : start.date))) return [];
  const n = start.ridesPerWeek || RIDE_DAYS_ADVISED;
  const minutes = start.minutesPerRide || RIDE_NOVICE_PROGRAM[0][0];
  const out = [];
  const week = first => { for (let i = 0; i < n; i++) out.push({ date: addDays(first, 6 - Math.floor(i * 7 / n)), min: i ? minutes : Math.max(minutes, start.longestRide), opgave: true }); };
  for (let w = 1; w <= RIDE_GROWTH_REFERENCE_WEEKS; w++) week(addDays(end, -7 * w));
  // De week van de opgave zelf, als er pas daarna gepland wordt.
  if (now && monday < weekStartISO && !rides.some(r => mondayOf(r.date) === monday)) week(monday);
  return out;
}

// Puur. Alles wat de fietsregels over de atleet moeten weten, gezien vanaf de
// maandag van de te plannen week. Zelfde argumenten als computeRunProfile;
// binnen en buiten tellen minuut voor minuut gelijk (canon:FIE-13). Open ritten
// in het weekplan tot de planweek tellen als gereden. Een week van het
// beginschema telt pas als af na echte ritten; de prognose (assumeDone) neemt
// aan dat het plan is uitgevoerd.
function computeRideProfile(activities, weekPlan, settings, weekStartISO, todayISO, assumeDone = false) {
  const s = settings || {};
  const asOf = weekStartISO > todayISO ? weekStartISO : todayISO;
  const horizon = addDays(asOf, -RIDE_NOVICE_WINDOW_DAYS);

  const ridden = [], otherMin = [];
  let km = 0, hours = 0;
  for (const a of activities || []) {
    const date = String((a && a.start_date) || '').slice(0, 10);
    const min = (Number(a && a.moving_time) || 0) / 60;
    if (!ISO.test(date) || date < horizon || date > todayISO || !(min > 0)) continue;
    if (OTHER_ENDURANCE_TYPES.has(a.type) && dayDiff(date, asOf) <= 7 * RIDE_GROWTH_REFERENCE_WEEKS) otherMin.push(min);
    if (!RIDE_TYPES.has(a.type)) continue;
    ridden.push({ date, min });
    if (a.type === 'Ride' && a.trainer !== true && a.distance > 0) { km += a.distance / 1000; hours += min / 60; }
  }

  // Geplande ritten: schemaweken, eerste intervallen, zwaar werk en open ritten.
  const scheme = new Map(), blockWeeks = new Set(), open = [];
  let lastHard = null, lastIndoor = null;
  for (const [date, list] of Object.entries(weekPlan || {})) {
    if (!ISO.test(date) || !Array.isArray(list)) continue;
    for (const x of list) {
      if (!x || x.type !== 'cycling' || x.unplanned || date >= weekStartISO) continue;
      const done = x.matchedActivityId != null;
      const isOpen = !done && !x.missed && x.completionScore === undefined && date >= todayISO;
      if (x.rideNovice) {
        const m = mondayOf(date), w = scheme.get(m) || { monday: m, week: x.rideNovice.week, planned: [], ahead: [] };
        w.planned.push(x.rideNovice);
        if (isOpen && assumeDone) w.ahead.push(x.duration || 0);
        scheme.set(m, w);
      }
      if (done || isOpen) {
        if (x.sessionType === 'first_interval') blockWeeks.add(mondayOf(date));
        else if (x.sessionType && !EASY_TYPES.has(x.sessionType) && (!lastHard || date > lastHard)) lastHard = date;
      }
      const rpe = Number.isFinite(x.rpe) ? x.rpe : x.stravaRpe;
      const expected = x.workout && EXPECTED_RPE[x.workout.energiesysteem];
      if (done && x.omgeving === 'binnen' && Number.isFinite(rpe) && expected && (!lastIndoor || date > lastIndoor.date)) {
        lastIndoor = { date, heavy: rpe > expected + RPE_HIGH_MARGIN };
      }
      if (isOpen) open.push({ date, min: x.duration || 0 });
    }
  }

  const start = parseRideStart(s.rideStart);
  const own = start && dayDiff(start.date, asOf) <= RIDE_NOVICE_WINDOW_DAYS ? start : null;
  const rides = [...ridden, ...ridesFromStart(own, [...ridden, ...open], weekStartISO), ...open].sort((a, b) => a.date.localeCompare(b.date));

  const weeks = Array.from({ length: PROFILE_WEEKS }, (_, i) => {
    const from = addDays(weekStartISO, -7 * (i + 1)), to = addDays(from, 6);
    const list = rides.filter(r => r.date >= from && r.date <= to);
    return { from, durations: list.map(r => r.min), days: new Set(list.map(r => r.date)).size };
  });
  const recent = weeks.slice(0, RIDE_GROWTH_REFERENCE_WEEKS);
  const last = rides[rides.length - 1] || null;

  // canon:FIE-01. Minder dan 12 ritten van 20 minuten of langer in een jaar.
  const countable = ridden.filter(r => r.min >= RIDE_NOVICE_MIN_RIDE_MINUTES).length;
  const novice = !(own && own.rodeLastYear) && countable < RIDE_NOVICE_MAX_RIDES;

  // canon:FIE-02. Lopend schema: een week verder als de lange rit gereden is en
  // hoogstens één andere geplande rit ontbreekt. Een rit op een andere dag telt.
  const lastScheme = [...scheme.values()].sort((a, b) => b.monday.localeCompare(a.monday))[0] || null;
  const complaintDate = ISO.test(String(s.rideComplaintSince || '')) && s.rideComplaintSince <= todayISO ? s.rideComplaintSince : null;
  let week = null, schemeDone = false;
  if (lastScheme && !(own && own.ridesPerWeek && own.date > addDays(lastScheme.monday, 6))) {
    week = lastScheme.week;
    const to = addDays(lastScheme.monday, 6);
    const left = [...ridden.filter(r => r.date >= lastScheme.monday && r.date <= to).map(r => r.min), ...lastScheme.ahead].sort((a, b) => a - b);
    const take = min => { const i = left.findIndex(x => x >= min * EXEC_COMPLETE_FRAC); return i >= 0 && !!left.splice(i, 1); };
    const long = lastScheme.planned.find(p => p.lang);
    const longDone = !long || take(long.min);
    const missed = lastScheme.planned.filter(p => !p.lang).filter(p => !take(p.min)).length;
    if (longDone && missed <= RIDE_NOVICE_MAX_MISSED && !complaintDate) {
      if (week === RIDE_NOVICE_PROGRAM.length) schemeDone = true; else week += 1;
    }
    if (!schemeDone && last && dayDiff(last.date, asOf) >= RIDE_RESTART_GAP_DAYS) week = 1;
  }
  const inScheme = !schemeDone && (week != null || novice);
  if (inScheme && week == null) {
    const run = parseRunStart(s.runStart);
    const claimed = run && !otherMin.length && dayDiff(run.date, asOf) <= 7 * RIDE_GROWTH_REFERENCE_WEEKS ? run.runsPerWeek * run.minutesPerRun : 0;
    const fit = Math.max(sum(otherMin) / RIDE_GROWTH_REFERENCE_WEEKS, claimed) >= RIDE_NOVICE_FIT_MINUTES;
    week = fit ? RIDE_NOVICE_FIT_START_WEEK : 1;
  }

  // canon:FIE-11. Laatste pauze van 28 dagen of langer: loopt nog (back null) of
  // is voorbij. Na een schema of een nieuwe start telt die alleen voor de FTP.
  let pause = null;
  if (last && dayDiff(last.date, asOf) >= RIDE_RESTART_GAP_DAYS) pause = { before: last.date, back: null };
  else for (let i = rides.length - 1; i > 0; i--) {
    if (dayDiff(rides[i - 1].date, rides[i].date) < RIDE_RESTART_GAP_DAYS) continue;
    pause = { before: rides[i - 1].date, back: rides[i].date };
    break;
  }
  const weeksBack = !pause ? null : pause.back ? Math.max(0, dayDiff(mondayOf(pause.back), weekStartISO) / 7) : 0;
  let restart = null;
  if (!inScheme && pause && weeksBack <= RIDE_RESTART_HOLD_WEEKS) {
    const old = rides.filter(r => r.date <= pause.before && dayDiff(r.date, pause.before) < 7 * RIDE_GROWTH_REFERENCE_WEEKS);
    restart = { gapDays: dayDiff(pause.before, pause.back || asOf), usualMin: median(old.map(r => r.min)),
                ridesPerWeek: Math.max(1, Math.round(old.length / RIDE_GROWTH_REFERENCE_WEEKS)) };
  }

  const window = rides.filter(r => r.date < asOf && dayDiff(r.date, asOf) <= RIDE_LONG_WINDOW_DAYS);
  return {
    weekStart: weekStartISO,
    weeks,
    mode: inScheme ? 'beginner' : restart ? 'herstart' : 'rijder',
    week: inScheme ? week : null,
    restart,
    // Alleen voor de FTP van voor de pauze, zolang die nog kan meetellen.
    pauseBefore: pause && (!pause.back || dayDiff(pause.back, asOf) <= RIDE_FTP_MAX_AGE_DAYS) ? pause.before : null,
    easyOnly: weeksBack != null && weeksBack < RIDE_RESTART_EASY_WEEKS,
    referenceMinutes: Math.round(Math.max(0, ...recent.map(w => sum(w.durations)))),
    referenceDays: Math.max(0, ...recent.map(w => w.days)),
    usualMin: median(recent.flatMap(w => w.durations)),
    longestMin: Math.round(Math.max(0, ...window.map(r => r.min))),
    riddenWeeks: weeks.filter(w => w.days).length,
    returned: !!(pause && pause.back) && countable >= RIDE_NOVICE_MAX_RIDES,
    blockWeeks: blockWeeks.size,
    recentHard: !!lastHard && lastHard >= weeks[RIDE_GROWTH_REFERENCE_WEEKS - 1].from,
    complaint: complaintDate,
    indoorHeavy: !!(lastIndoor && lastIndoor.heavy),
    speedKmh: hours > 0 ? km / hours : null,
    // Al gereden in de planweek zelf.
    done: rides.filter(r => r.date >= weekStartISO).map(r => ({ date: r.date, minutes: r.min })),
  };
}

// canon:FIE-08: genoeg ritten en minuten over de laatste weken.
function rideQualityReady(profile) {
  const w = profile.weeks.slice(0, RIDE_QUALITY_WINDOW_WEEKS);
  const enough = (values, min, n) => sum([...values].sort((a, b) => b - a).slice(0, n)) / n >= min;
  const n = profile.recentHard ? RIDE_QUALITY_KEEP_WEEKS : RIDE_QUALITY_WINDOW_WEEKS;
  return enough(w.map(x => x.durations.length), RIDE_QUALITY_MIN_RIDES, n)
    && enough(w.map(x => sum(x.durations)), profile.recentHard ? RIDE_QUALITY_KEEP_WEEK_MINUTES : RIDE_QUALITY_MIN_WEEK_MINUTES, n);
}

// canon:FIE-07: herhalingen van het eerste blok, of 0 als het nog niet mag.
// Zonder FTP komt er elke twee weken een bij. Een herstarter reed al en wacht
// alleen zijn rustige weken af (canon:FIE-11).
function firstIntervalReps(profile, hasFtp) {
  if (profile.easyOnly || (profile.complaint && !profile.blockWeeks)) return 0;
  if (profile.riddenWeeks < RIDE_FIRST_INTERVAL_AFTER_WEEKS && !(profile.returned && profile.mode === 'rijder')) return 0;
  const f = RIDE_FIRST_INTERVAL;
  return hasFtp ? f.herhalingen : Math.min(f.maxHerhalingen, f.herhalingen + Math.floor(profile.blockWeeks / RIDE_FIRST_INTERVAL_STEP_WEEKS));
}
// Kortste rit waar het blok in past: de laatste rustige minuten zijn het uitrijden.
const FIRST_INTERVAL_MIN_RIDE = RIDE_FIRST_INTERVAL.warmupMin + RIDE_FIRST_INTERVAL.herhalingen * (RIDE_FIRST_INTERVAL.werkMin + RIDE_FIRST_INTERVAL.herstelMin);

// canon:FIE-11. Zonder bekende ritduur geldt de kortste rit uit het beginschema.
function restartRideMinutes(restart) {
  const usual = restart.usualMin || RIDE_NOVICE_PROGRAM[0][0];
  const f = restart.gapDays > RIDE_RESTART_LONG_GAP_DAYS ? RIDE_RESTART_LONG_FRACTION : RIDE_RESTART_FRACTION;
  return Math.max(RIDE_NOVICE_MIN_RIDE_MINUTES, Math.min(RIDE_RESTART_MAX_MINUTES, Math.round(usual * f)));
}

// canon:FIE-06. Langste rit die een novice mag plannen.
const maxLongRide = longest => Math.floor(longest + Math.min(RIDE_LONG_MAX_STEP_MINUTES, longest * RIDE_LONG_MAX_STEP_FRACTION));

// ─── Weekplan ────────────────────────────────────────────────────────────────

// Beste n datums: vaste keuzes (keep) altijd, daarna een dag voor hard werk,
// zo min mogelijk aansluitende ritdagen en de meeste ruimte.
function pickRideDates(byDate, n, usedDates, keep, hardOk) {
  const all = [...byDate.keys()];
  const must = keep.filter(d => byDate.has(d)).slice(0, n);
  let best = null;
  const walk = (i, chosen) => {
    if (chosen.length === n) {
      const days = [...chosen, ...usedDates].sort();
      const score = [chosen.some(d => hardOk(d) && d !== must[0]) ? 0 : 1,
        days.filter((d, k) => k && dayDiff(days[k - 1], d) <= 1).length, -sum(chosen.map(d => byDate.get(d)))];
      const k = best ? score.findIndex((x, j) => x !== best.score[j]) : 0;
      if (!best || (k >= 0 && score[k] < best.score[k])) best = { chosen, score };
      return;
    }
    for (let j = i; j < all.length; j++) if (!must.includes(all[j])) walk(j + 1, [...chosen, all[j]]);
  };
  walk(0, must);
  return best ? best.chosen : must;
}

// Puur. Fietsweek volgens de canon.
//   profile: computeRideProfile
//   week: { novice (CTL-niveau), is_deload, taperFactor (1 buiten taper en raceweek), race (wedstrijd deze week) }
//   days: vrije fietsdagen [{ date, minutes }], hoogstens één per datum
//   opts: { planned: [{ date, minutes }] vaste of nog open ritten deze week,
//           keep: [datum] die een plek moeten houden, belangrijkste eerst,
//           hardOk(date) -> bool, ftp: { ftp, fresh } }
// → { mode, week, exact: [{ date, minutes, lang }] | null, days: Map(datum -> max minuten) | null,
//     budget (minuten over, null = geen grens), hard, reps, rides, notes }
//   exact: beginschema of herstart, de minuten liggen vast. Anders verdeelt de
//   planner het weekdoel over days, binnen budget en maximum per dag.
function planRideWeek(profile, week, days, opts = {}) {
  const notes = [];
  const ftp = opts.ftp || { ftp: null, fresh: false };
  // Eerder deze week gereden plus wat er nog vast staat.
  const used = [...profile.done, ...(opts.planned || [])];
  const usedDates = [...new Set(used.map(r => r.date))];
  const usedMinutes = Math.round(sum(used.map(r => r.minutes)));
  const free = days.filter(d => !usedDates.includes(d.date)).sort((a, b) => a.date.localeCompare(b.date));
  const byDate = new Map(free.map(d => [d.date, d.minutes]));
  const loading = !week.is_deload && (week.taperFactor ?? 1) === 1;
  const base = { mode: profile.mode, week: profile.week, exact: null, days: null, budget: null, hard: false, reps: 0, notes };
  if (profile.complaint) notes.push({ kind: 'ride_complaint' });

  if (profile.mode === 'beginner') {
    const prog = RIDE_NOVICE_PROGRAM[profile.week - 1];
    const long = prog[prog.length - 1];
    notes.push({ kind: 'ride_novice', week: profile.week, weken: RIDE_NOVICE_PROGRAM.length });
    // Wat deze week al gereden is of vast staat, vult eerst de lange rit. Een
    // wedstrijd of tocht deze week is zelf de lange rit.
    const longDone = !!week.race || used.some(r => r.minutes >= long * EXEC_COMPLETE_FRAC);
    const n = Math.min(prog.length - (week.race ? 1 : 0) - usedDates.length, free.length);
    if (n <= 0) return { ...base, exact: [], rides: usedDates.length };
    const exact = [];
    let rest = free;
    if (!longDone) {
      const fits = free.filter(d => d.minutes >= long);
      const day = fits[fits.length - 1] || free.reduce((b, d) => (d.minutes >= b.minutes ? d : b));
      if (!fits.length) notes.push({ kind: 'ride_novice_no_slot', need: long });
      exact.push({ date: day.date, minutes: Math.min(long, day.minutes), schema: long, lang: true });
      rest = free.filter(d => d !== day);
    }
    const m = n - exact.length;
    const short = prog.slice(0, m);
    const chosen = m > 0 ? pickDays(rest.filter(d => d.minutes >= RIDE_NOVICE_MIN_RIDE_MINUTES), m, [...usedDates, ...exact.map(r => r.date)]) || [] : [];
    chosen.forEach((d, i) => exact.push({ date: d.date, minutes: Math.min(short[i] ?? prog[0], d.minutes), schema: short[i] ?? prog[0], lang: false }));
    return { ...base, exact: exact.sort((a, b) => a.date.localeCompare(b.date)), rides: usedDates.length + exact.length,
             reps: (week.taperFactor ?? 1) === 1 && !week.race ? firstIntervalReps(profile, false) : 0 };
  }

  if (profile.mode === 'herstart') {
    notes.push({ kind: 'ride_restart' });
    const per = restartRideMinutes(profile.restart);
    const n = profile.restart.ridesPerWeek - usedDates.length;
    const chosen = n > 0 ? pickDays(free.filter(d => d.minutes >= RIDE_NOVICE_MIN_RIDE_MINUTES), n, usedDates) || [] : [];
    const longest = chosen.reduce((b, d) => (!b || d.minutes > b.minutes ? d : b), null);
    return { ...base, exact: chosen.map(d => ({ date: d.date, minutes: Math.min(per, d.minutes), lang: d === longest })),
             rides: usedDates.length + chosen.length };
  }

  // ── Rijder ──
  const ref = profile.referenceMinutes, refDays = profile.referenceDays;
  const usual = Math.round(profile.usualMin || RIDE_NOVICE_PROGRAM[0][0]);
  const wanted = usedDates.length + free.length;

  // canon:FIE-10. Na een week met een extra ritdag staat het weektotaal nog stil.
  let hold = !!profile.complaint;
  for (let k = 1; k <= RIDE_EXTRA_DAY_HOLD_WEEKS; k++) {
    const older = Math.max(0, ...profile.weeks.slice(k, k + RIDE_GROWTH_REFERENCE_WEEKS).map(x => x.days));
    if (older > 0 && profile.weeks[k - 1].days > older) hold = true;
  }
  const extra = loading && !hold && !week.race && wanted > refDays
    ? Math.min(wanted - refDays, ref < RIDE_LOW_VOLUME_MINUTES ? RIDE_EXTRA_DAYS_LOW_VOLUME : 1) : 0;
  const perExtra = Math.max(RIDE_EXTRA_DAY_MIN_MINUTES, Math.round(usual * RIDE_EXTRA_DAY_FRACTION));
  const n = Math.max(0, Math.min(wanted, refDays + extra) - usedDates.length);
  const dates = pickRideDates(byDate, Math.min(n, byDate.size), usedDates, opts.keep || [], opts.hardOk || (() => false));

  // Weekminuten: PER-07 geldt voor iedereen; dit plafond alleen voor een novice
  // (canon:FIE-05), bij een extra ritdag, de week erna en bij klachten.
  let total = null;
  if (extra) total = ref + extra * perExtra;
  else if (hold) total = ref;
  else if (week.novice && loading) total = Math.max(Math.floor(ref * RIDE_WEEK_GROWTH), ref + RIDE_WEEK_GROWTH_MIN_MINUTES);
  if (!loading && (week.novice || total != null)) total = Math.round(ref * (week.is_deload ? RECOVERY_LOAD_FACTOR : week.taperFactor));
  // canon:FIE-06; bij een extra dag, stilstand of klachten blijft de langste rit gelijk.
  const longest = profile.longestMin || usual;
  const maxRide = extra || hold ? Math.max(longest, usual) : week.novice ? maxLongRide(longest) : Infinity;

  const limits = new Map(dates.map(d => [d, Math.min(byDate.get(d), maxRide)]));
  // De extra dagen krijgen de kortste vakken, nooit de dag van de lange rit.
  const extraDates = dates.filter(d => d !== (opts.keep || [])[0]).sort((a, b) => byDate.get(a) - byDate.get(b)).slice(0, extra);
  for (const d of extraDates) limits.set(d, Math.min(limits.get(d), perExtra));
  if (extraDates.length) notes.push({ kind: 'ride_extra_day', dagen: extraDates.length });

  // canon:FIE-04, canon:FIE-08, canon:FIE-11 en canon:FIE-14.
  const ready = rideQualityReady(profile);
  const hard = !!ftp.ftp && ftp.fresh && ready && !profile.easyOnly && !(profile.complaint && !profile.recentHard);
  return { ...base, days: limits, extraDates, budget: total == null ? null : Math.max(0, total - usedMinutes), total,
           referenceMinutes: ref, hard, qualityReady: ready, reps: hard || !loading || week.race ? 0 : firstIntervalReps(profile, !!ftp.ftp),
           rides: usedDates.length + dates.length };
}

// ─── Weken tot een fietsdoel (canon:FIE-12) ──────────────────────────────────
// goal: { preset, duration_min, distance_km }. Alleen een tocht (gran_fondo)
// vraagt een lange rit die naar het doel groeit; de andere kennen een minimum.
function rideGoalDuration(goal, profile) {
  if (goal.duration_min > 0) return Number(goal.duration_min);
  return goal.distance_km > 0 ? goal.distance_km / ((profile && profile.speedKmh) || RIDE_DEFAULT_SPEED_KMH) * 60 : null;
}
function rideGoalMinWeeks(goal, profile) {
  if (goal.preset !== 'gran_fondo') return RIDE_GOAL_MIN_WEEKS[goal.preset === 'criterium' || goal.preset === 'road_race' ? goal.preset : 'time_trial'];
  const duration = rideGoalDuration(goal, profile);
  if (!duration) return null;
  const km = goal.distance_km > 0 ? Number(goal.distance_km) : duration / 60 * ((profile && profile.speedKmh) || RIDE_DEFAULT_SPEED_KMH);
  return km <= 75 ? RIDE_GOAL_MIN_WEEKS.gran_fondo_75 : km <= 100 ? RIDE_GOAL_MIN_WEEKS.gran_fondo_100 : RIDE_GOAL_MIN_WEEKS.gran_fondo_150;
}
// Weken die de lange rit nodig heeft vanaf wat de atleet nu rijdt.
function weeksToBuildRideGoal(goal, profile) {
  const duration = goal.preset === 'gran_fondo' ? rideGoalDuration(goal, profile) : null;
  if (!duration) return null;
  const target = duration * RIDE_GOAL_LONG_FRACTION;
  const beginner = profile.mode === 'beginner', herstart = profile.mode === 'herstart';
  let longest = beginner ? RIDE_NOVICE_PROGRAM[RIDE_NOVICE_PROGRAM.length - 1].slice(-1)[0]
    : herstart ? restartRideMinutes(profile.restart) : profile.longestMin || profile.usualMin || RIDE_NOVICE_PROGRAM[0][0];
  let n = 0;
  while (longest < target) { longest = Math.max(longest + 1, maxLongRide(longest)); n += 1; }
  const first = beginner ? RIDE_NOVICE_PROGRAM.length - profile.week + 1 : herstart ? 1 + RIDE_RESTART_HOLD_WEEKS : 0;
  return first + n + Math.max(0, Math.floor((n - 1) / LOAD_WEEKS)) + GOAL_TAPER_WEEKS;
}
// Laat de atleet de datum aan de app, dan geldt ook het minimum per soort doel.
function weeksToRideGoal(goal, profile) {
  const min = goal && goal.preset ? rideGoalMinWeeks(goal, profile) : null;
  return min == null ? null : Math.max(min, weeksToBuildRideGoal(goal, profile) || 0,
    profile.mode === 'beginner' && goal.preset !== 'gran_fondo' ? RIDE_NOVICE_PROGRAM.length - profile.week + 1 + min : 0);
}

// Melding per komende tocht die krapper is dan FIE-12 vraagt.
function rideGoalWarnings(events, profile) {
  return (events || []).flatMap(e => {
    if (e.sport === 'running' || e.date < profile.weekStart) return [];
    const need = weeksToBuildRideGoal(e, profile);
    const have = Math.floor(dayDiff(profile.weekStart, e.date) / 7) + 1;
    // In de laatste twee weken valt er niets meer op te bouwen.
    if (!need || have >= need || have <= GOAL_TAPER_WEEKS) return [];
    return [{ kind: 'ride_goal_tight', date: e.date, name: e.name || null, weeksNeeded: need, weeksLeft: have, text: CANON_REGELS['FIE-12'].atleetmelding.tekst }];
  });
}

module.exports = {
  computeRideProfile, planRideWeek, parseRideStart, rideQualityReady, firstIntervalReps, restartRideMinutes, maxLongRide,
  weeksToRideGoal, rideGoalWarnings, FIRST_INTERVAL_MIN_RIDE,
};
