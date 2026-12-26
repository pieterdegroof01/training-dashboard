'use strict';
// strengthWeek.js — Kracht in de week volgens de krachtcanon (KR2; domeinen INT
// en KRA, docs/canon/regels). Bepaalt hoeveel krachttrainingen er komen, welke
// training het is (eigen schema, PeakForm-schema of alleen de indeling), of het
// een lichtere week is en op welke tijdvakken ze vallen. Puur: geen I/O en geen
// klok. planner.solveWeek zet de uitkomst in de week en plant de duur eromheen.
//
// settings.strengthChoice (KR5 schrijft hem):
//   { source: 'eigen' | 'peakform', equipment, level, sessions, enduranceSessions, swaps, pause }
//   pause { date, gapDays }: opgegeven pauze op die datum, telt alleen zonder krachttrainingen in Hevy.
//   sessions en enduranceSessions leeg = voorstel van de canon. Zonder keuze maar
//   mét settings.strengthPlan geldt het eigen schema; zonder beide alleen de indeling.

const CANON = require('./canonConstants.generated');
const engine = require('./engine');
const library = require('./strengthLibrary');
const { trainingLegLoad } = require('./strengthPlan');
const { hasWeekPattern, patternSlotsForDate } = require('./availability');

const HOUR_MS = 3600000;
const DAY_MS = 86400000;
const STRENGTH_GOALS = CANON.CANON_REGELS['KRA-17'].toepassing.doeltype;
const SUPPORT_GOALS = CANON.CANON_REGELS['KRA-15'].toepassing.doeltype;
const MAINTENANCE_PHASES = ['peak', 'taper', 'race_week'];
const SESSION_SIZES = Object.keys(CANON.STRENGTH_SESSION_CONTENT).map(Number).sort((a, b) => a - b);
const MIN_PER_SET = 3;              // canon:KRA-24, toelichting: ongeveer 3 minuten per set met rust
const HARD_RIDE_ZONE = 4;           // laagste dagplafond voor een harde duursessie
const LEGS_APART_HOURS = 48;        // keuze: voorkeur tussen twee niet-lichte beensessies
const STALL_LOOKBACK_DAYS = 14;     // keuze: hoofdoefeningen van de laatste twee weken
const STALL_MIN_WEEKS = 3;          // keuze: stilstand vraagt drie trainingen, dus niet eerder dan drie weken
const LEG_SPLITS = ['full', 'lower', 'legs'];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const isStrengthGoal = type => STRENGTH_GOALS.includes(type);
const dateMs = iso => Date.parse(iso + 'T00:00:00Z');
const addDays = (iso, n) => new Date(dateMs(iso) + n * DAY_MS).toISOString().slice(0, 10);
const mondayOf = iso => addDays(iso, -((new Date(dateMs(iso)).getUTCDay() + 6) % 7));
const weeksBetween = (a, b) => Math.round((dateMs(b) - dateMs(a)) / (7 * DAY_MS));
const clamp = (v, [min, max]) => Math.max(min, Math.min(max, v));
const wholeOrNull = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);
const isStrength = s => !!s && !['cycling', 'running', 'Run', 'TrailRun', 'other', 'custom'].includes(s.type);

// ─── Keuze van de gebruiker ──────────────────────────────────────────────────

function strengthChoice(settings) {
  const s = settings || {};
  const c = s.strengthChoice && typeof s.strengthChoice === 'object' ? s.strengthChoice : null;
  const own = (s.strengthPlan && Array.isArray(s.strengthPlan.trainings) && s.strengthPlan.trainings.length) ? s.strengthPlan.trainings : null;
  const peakform = c && c.source === 'peakform';
  return {
    source: peakform ? (library.EQUIPMENT.includes(c.equipment) ? 'peakform' : null) : own ? 'eigen' : null,
    equipment: peakform ? c.equipment : null,
    trainings: own,
    level: c && library.LEVELS.includes(c.level) ? c.level : null,
    sessions: c ? wholeOrNull(c.sessions, 7) : null,
    enduranceSessions: c ? wholeOrNull(c.enduranceSessions, 7) : null,
    swaps: c && c.swaps && typeof c.swaps === 'object' ? c.swaps : {},
    pause: c && c.pause && ISO_DATE.test(c.pause.date) && Number.isInteger(c.pause.gapDays) && c.pause.gapDays >= CANON.STRENGTH_RESTART_GAP_DAYS ? c.pause : null,
  };
}

// Het aantal dat de gebruiker koos, of null. chosen: uitdrukkelijk gekozen; anders
// afgeleid uit het vaste weekpatroon (dagen met een vak voor alleen kracht).
function requestedSessions(settings, weekStart) {
  const choice = strengthChoice(settings);
  if (choice.sessions != null) return { n: choice.sessions, chosen: true };
  const s = settings || {};
  if (hasWeekPattern(s.weekPattern)) {
    const only = new Set(), mixed = new Set();
    for (let i = 0; i < 7; i++) {
      const date = addDays(weekStart, i);
      for (const v of patternSlotsForDate(s.weekPattern, date)) {
        if (v.modalities.includes('strength')) (v.modalities.length === 1 ? only : mixed).add(date);
      }
    }
    // Een gemengd vak is ruimte, geen keuze voor nog een krachttraining.
    return only.size && !mixed.size || only.size > 1 ? { n: only.size, chosen: false } : null;
  }
  const w = s.weekCapacity && s.weekCapacity.strengthSessions;
  const n = w == null || w === '' ? null : wholeOrNull(Number(w), 14);
  return n == null ? null : { n, chosen: true };
}

// Doeltype van de canon bij een weekrij.
function canonGoal(row) {
  const type = row.dominant_type === 'composition' ? 'fatloss' : row.dominant_type;
  const key = type === 'event' ? (row.event_profile && row.event_profile.key) || (row.dominant_modality === 'running' ? 'run_threshold' : 'threshold_steady') : type;
  return STRENGTH_GOALS.includes(key) || SUPPORT_GOALS.includes(key) ? key : 'base';
}

const hevyDates = workouts => (workouts || []).map(w => w.start_time).filter(Boolean).map(t => String(t).slice(0, 10));

// Aantal krachttrainingen in een week. row: { dominant_type, dominant_modality,
// phase, week_start, event_profile }. canon:KRA-15, canon:KRA-16, canon:KRA-17, canon:INT-15
// → { sessions, chosen, enduranceSessions } (enduranceSessions null naast een duurdoel)
function sessionsForWeek(row, { settings = {}, hevyWorkouts = [] } = {}) {
  const goal = canonGoal(row);
  const choice = strengthChoice(settings);
  const asked = requestedSessions(settings, row.week_start);
  if (isStrengthGoal(goal)) {
    const { level } = library.strengthState(hevyDates(hevyWorkouts), row.week_start, choice.level);
    return {
      sessions: clamp(asked ? asked.n : library.strengthSessions({ goal, level }), CANON.STRENGTH_GOAL_RANGE),
      chosen: !!(asked && asked.chosen),
      enduranceSessions: choice.enduranceSessions ?? CANON.STRENGTH_GOAL_ENDURANCE_SESSIONS,
    };
  }
  const usual = library.strengthSessions({ goal, phase: row.phase, age: Number(settings.age) || null });
  if (!asked) return { sessions: usual, chosen: false, enduranceSessions: null };
  if (asked.n === 0) return { sessions: 0, chosen: asked.chosen, enduranceSessions: null };
  const n = clamp(asked.n, CANON.STRENGTH_SUPPORT_RANGE);
  // Een vast patroon zegt wanneer er ruimte is; vanaf de piek geldt dan het lagere aantal.
  const sessions = !asked.chosen && MAINTENANCE_PHASES.includes(row.phase) ? Math.min(n, usual) : n;
  return { sessions, chosen: asked.chosen, enduranceSessions: null };
}

// ─── Stand en lichtere week ──────────────────────────────────────────────────

// Datums van krachttrainingen tot asOf: Hevy, plus wat er tussen vandaag en een
// latere planweek nog open staat. Zonder Hevy telt het weekplan zelf.
function trainingDates(weekPlan, hevyWorkouts, today, asOf) {
  const done = hevyDates(hevyWorkouts);
  const planned = Object.entries(weekPlan || {})
    .filter(([date, list]) => date < asOf && (date >= today || !done.length) && Array.isArray(list) && list.some(s => isStrength(s) && !s.missed))
    .map(([date]) => date);
  return [...done, ...planned];
}

// Krachtniveau en plek in het schema op asOf → { state, known }. Zonder schema en
// zonder historie weet PeakForm niet of iemand begint: dan geen beginnersregels.
// Een opgegeven pauze (canon:KRA-19) telt als een laatste training voor die pauze.
function strengthStand({ settings, weekPlan, hevyWorkouts, today, asOf }) {
  const choice = strengthChoice(settings);
  const dates = trainingDates(weekPlan, hevyWorkouts, today, asOf);
  const paused = !!choice.pause && !hevyDates(hevyWorkouts).length;
  if (paused) {
    const from = dates.filter(date => date >= choice.pause.date);
    dates.splice(0, dates.length, addDays(choice.pause.date, -choice.pause.gapDays), ...from);
  }
  const state = library.strengthState(dates, asOf, choice.level || (paused ? 'intermediate' : null));
  const known = !!(choice.source === 'peakform' || choice.level || state.blockStart);
  return { state: known ? state : { ...state, level: 'intermediate' }, known };
}

// Hoofdoefeningen die stilstaan op dezelfde topset (canon:KRA-10), laatste twee weken.
function stalledLifts(hevyWorkouts, today) {
  const from = addDays(today, -STALL_LOOKBACK_DAYS);
  const names = new Map();
  const recent = (hevyWorkouts || []).filter(w => w.start_time && String(w.start_time).slice(0, 10) >= from && String(w.start_time).slice(0, 10) <= today)
    .sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time));
  for (const w of recent) {
    const ctx = engine.workoutCoachContext(w, hevyWorkouts, {}, { nowMs: dateMs(today) });
    for (const ex of (ctx && ctx.exercises) || []) if (engine.isMultiJointLift(ex.name)) names.set(ex.name, ex.stalled);
  }
  return [...names.values()].filter(Boolean).length;
}

// Is dit een lichtere krachtweek, en volgens welke regel? null = gewone week.
// canon:KRA-20 naast een duurdoel, canon:KRA-21 bij kracht als hoofddoel.
function lighterWeek({ row, settings, weekPlan, hevyWorkouts, today, state, withEndurance }) {
  // De beginnersstart en de herstart zijn al licht (canon:KRA-18, canon:KRA-19).
  if (library.strengthStage(state) !== 'normal') return null;
  const goalWeek = isStrengthGoal(canonGoal(row));
  const rule = goalWeek ? 'KRA-21' : 'KRA-20';
  const out = goalWeek
    ? { setFraction: CANON.STRENGTH_GOAL_DELOAD_SET_FRACTION, rpeDrop: CANON.STRENGTH_GOAL_DELOAD_RPE_DROP, rule }
    : { setFraction: CANON.STRENGTH_DELOAD_SET_FRACTION, rpeDrop: CANON.STRENGTH_DELOAD_RPE_DROP, rule };
  const novice = goalWeek && state.level === 'novice' && state.weekIndex < CANON.STRENGTH_NOVICE_NO_DELOAD_WEEKS;
  if (novice) return null;
  // Met duur ernaast volgt kracht het ritme van het duurplan: één herstelweek.
  if (!goalWeek || withEndurance || row.anchor_date) return row.is_deload ? out : null;

  const monday = row.week_start;
  const last = Object.entries(weekPlan || {})
    .filter(([date, list]) => date < monday && Array.isArray(list) && list.some(s => s && s.strengthLighter))
    .map(([date]) => mondayOf(date)).sort().pop() || null;
  const starts = [state.blockStart, settings.planStart].filter(d => typeof d === 'string' && d <= monday).map(mondayOf).sort();
  const start = starts.pop() || null;
  const loadWeeks = CANON.STRENGTH_LOAD_WEEKS;
  let since;               // zware weken sinds de laatste lichtere week
  if (last && (!start || last >= start)) since = weeksBetween(last, monday) - 1;
  else if (start) since = weeksBetween(start, monday) % (loadWeeks + 1);
  else return null;
  if (since >= loadWeeks) return out;
  const stalled = monday <= today && since >= STALL_MIN_WEEKS && stalledLifts(hevyWorkouts, today) >= 2;
  return stalled ? out : null;
}

// Halve sets op 1 RPE lager, als deel van de beenbelasting op RPE 8.
const lighterLegFactor = l => (l ? l.setFraction * engine.legRpeFactor(CANON.LEG_DEFAULT_RPE - l.rpeDrop) / engine.legRpeFactor(CANON.LEG_DEFAULT_RPE) : 1);

// ─── De trainingen van de week ───────────────────────────────────────────────

// Lengte binnen het tijdvak: de grootste training die past. canon:KRA-24
const sessionSize = minutes => SESSION_SIZES.filter(m => m <= minutes).pop() || SESSION_SIZES[0];
const workSets = t => t.exercises.reduce((n, e) => n + e.sets.filter(s => s.type !== 'warmup').length, 0);

function ownSplit(training, templatesById) {
  const legs = training.exercises.map(ex => trainingLegLoad({ exercises: [ex] }, templatesById).score > 0);
  return !legs.includes(true) ? 'upper' : legs.includes(false) ? 'full' : 'lower';
}

// Volgorde A, B, C loopt over de weken door: na de laatst gedane of geplande
// training komt de volgende; een gemiste training is dus als eerste weer aan de beurt.
function nextOwnIndex(trainings, weekPlan, hevyWorkouts, until) {
  let last = null;
  const seen = (date, i) => { if (i >= 0 && date <= until && (!last || date >= last.date)) last = { date, i }; };
  for (const [date, list] of Object.entries(weekPlan || {}).sort((a, b) => a[0].localeCompare(b[0]))) {
    for (const s of Array.isArray(list) ? list : []) {
      if (isStrength(s) && !s.missed) seen(date, trainings.findIndex(t => t.id === s.strengthTrainingId || (t.hevyRoutineId && t.hevyRoutineId === s.hevyRoutineId)));
    }
  }
  for (const w of hevyWorkouts || []) {
    if (w.start_time && w.routine_id) seen(String(w.start_time).slice(0, 10), trainings.findIndex(t => t.hevyRoutineId === String(w.routine_id)));
  }
  return last ? (last.i + 1) % trainings.length : 0;
}

// Bouwt de trainingen van deze week. Elke training is { split, build(slot) };
// build → { split, minutes, load: { score, loadClass }, fields } bij dat tijdvak.
// → { lighter, stage, count, lists(m) }: lists geeft voor m nog te plannen
//   trainingen de mogelijke reeksen, de beste eerst.
function weekTrainings({ row, settings, weekPlan, hevyWorkouts, templatesById, today, sessions, withEndurance, existing, legHistory, weekEnd }) {
  const choice = strengthChoice(settings);
  const asOf = row.week_start > today ? row.week_start : today;
  const goal = canonGoal(row);
  const { state: stand } = strengthStand({ settings, weekPlan, hevyWorkouts, today, asOf });
  const lighter = lighterWeek({ row, settings, weekPlan, hevyWorkouts, today, state: stand, withEndurance });
  const stage = library.strengthStage(stand);
  const legFactor = lighterLegFactor(lighter);
  const scaled = load => { const score = Math.round(load.score * legFactor * 10) / 10; return { score, loadClass: engine.legLoadClass(score).key }; };
  const estimate = (session, ms) => { const e = engine.estimatePlannedLegLoad(session, legHistory, ms); return { score: e.score, loadClass: e.loadClass }; };
  const light = lighter ? { strengthLighter: lighter } : {};

  if (choice.source === 'eigen') {
    const trainings = choice.trainings;
    const start = nextOwnIndex(trainings, weekPlan, hevyWorkouts, weekEnd);
    const item = i => {
      const t = trainings[i % trainings.length];
      const need = workSets(t) * (lighter ? lighter.setFraction : 1) * MIN_PER_SET;
      const split = ownSplit(t, templatesById);
      const ref = t.hevyRoutineId ? { hevyRoutineId: t.hevyRoutineId, hevyTitle: t.name } : {};
      return { split, build: slot => {
        // De echte trainingen uit Hevy gaan voor de schatting uit het schema.
        const real = t.hevyRoutineId ? engine.estimatePlannedLegLoad({ type: 'strength', ...ref }, legHistory, slot.ms) : null;
        const own = !!(real && real.samples > 0 && real.source === 'plan_estimate');
        const load = scaled(own ? real : trainingLegLoad(t, templatesById));
        return { split, minutes: Math.min(slot.minutes, Math.max(SESSION_SIZES[0], Math.ceil(need / 5) * 5)), short: need > slot.minutes, load,
          fields: { ...ref, ...light, strengthTrainingId: t.id, strengthSource: 'eigen', title: /^kracht/i.test(t.name) ? t.name : 'Kracht ' + t.name,
            ...(own && !lighter ? {} : { legScore: load.score }) } };
      } };
    };
    // Past de training die aan de beurt is niet, dan liever een andere dan geen.
    const lists = m => [Array.from({ length: m }, (_, k) => item(start + k)),
      ...(m === 1 ? trainings.slice(1).map((_, k) => [item(start + k + 1)]) : [])];
    return { lighter, stage, count: sessions, own: true, lists };
  }

  const peakform = choice.source === 'peakform';
  const cache = new Map();
  const plan = (splits, minutes) => {
    const key = splits.join() + minutes;
    if (!cache.has(key)) cache.set(key, library.buildStrengthPlan({ goal, equipment: choice.equipment, level: stand.level, splits, minutes, withEndurance,
      phase: row.phase, weekIndex: stand.weekIndex, gapDays: stand.gapDays, age: Number(settings.age) || null, swaps: choice.swaps, lighter: !!lighter }).plan.trainings);
    return cache.get(key);
  };
  const early = stage === 'novice_start' || stage === 'novice_build';
  const count = peakform && early ? Math.min(sessions, CANON.STRENGTH_NOVICE_SESSIONS) : sessions; // canon:KRA-18
  // Indeling per aantal; één training over bij een krachtdoel is het hele lichaam. canon:KRA-13, canon:KRA-14
  const maxSessions = (isStrengthGoal(goal) ? CANON.STRENGTH_GOAL_RANGE : CANON.STRENGTH_SUPPORT_RANGE)[1];
  const table = n => library.splitPlan(goal, Math.min(n, maxSessions), withEndurance) || CANON.STRENGTH_SPLIT_SUPPORT[n];
  const list = splits => {
    // Wat er al staat vervangt de training met hetzelfde soort werk.
    const open = splits.map((split, i) => ({ split, i }));
    for (const e of existing) {
      let k = e.id && peakform ? open.findIndex(o => plan(splits, SESSION_SIZES[SESSION_SIZES.length - 1])[o.i].id === e.id) : -1;
      if (k < 0) k = open.findIndex(o => LEG_SPLITS.includes(o.split) === e.legs);
      open.splice(k < 0 ? open.length - 1 : k, 1);
    }
    return open.map(({ split, i }) => ({ split, build: slot => {
      const minutes = sessionSize(slot.minutes);
      if (peakform) {
        const t = plan(splits, minutes)[i];
        const { score, loadClass } = trainingLegLoad(t);
        return { split, minutes, load: { score, loadClass }, fields: { ...light, strengthTrainingId: t.id, strengthSource: 'peakform', title: 'Kracht: ' + t.name,
          legScore: score, exercises: t.exercises } };
      }
      const load = scaled(estimate({ split }, slot.ms));
      return { split, minutes, load, fields: { ...light, ...(lighter ? { legScore: load.score } : {}) } };
    } }));
  };
  const lists = m => {
    const splits = table(m + existing.length) || [];
    const out = [splits];
    // Een training zonder benen in plaats van de laatste met benen. canon:INT-09, canon:INT-11
    const i = splits.map(s => LEG_SPLITS.includes(s)).lastIndexOf(true);
    if (i >= 0) out.push([...splits.slice(0, i), 'upper', ...splits.slice(i + 1)]);
    return out.map(list).map(l => l.slice(0, m));
  };
  return { lighter, stage, count, own: false, lists };
}

// ─── Plaatsing ───────────────────────────────────────────────────────────────

function combinations(slots, n) {
  if (n === 0) return [[]];
  return slots.flatMap((s, i) => combinations(slots.slice(i + 1).filter(x => x.slot_date !== s.slot_date), n - 1).map(c => [s, ...c]));
}
// Volgordes van de trainingen over de week. Trainingen met dezelfde split houden
// hun onderlinge volgorde (A voor B).
function orders(items) {
  if (!items.length) return [[]];
  const splits = [...new Set(items.map(x => x.split))];
  return splits.flatMap(split => {
    const i = items.findIndex(x => x.split === split);
    return orders([...items.slice(0, i), ...items.slice(i + 1)]).map(rest => [items[i], ...rest]);
  });
}

// Plafond voor een rit of loop op ms door kracht: de beenbelasting (canon:INT-07,
// canon:INT-08), en binnen 6 uur van elke krachttraining alleen rustig (canon:INT-05).
function enduranceCeiling(ms, legsEvents, strengthStarts) {
  const zone = engine.cyclingCeilingAt(ms, legsEvents).maxZone;
  return strengthStarts.some(t => Math.abs(t - ms) < CANON.SAME_DAY_MIN_HOURS * HOUR_MS) ? Math.min(zone, 2) : zone;
}
// Valt ms binnen 48 uur na een niet-lichte beensessie? canon:INT-09
const legsBeforeLong = (ms, legsEvents) => legsEvents.some(e => ms >= e.startMs && ms - e.startMs < CANON.LEGS_BEFORE_LONG_HOURS * HOUR_MS);

// Kiest tijdvakken en trainingen. Naast een duurdoel blijven de lange en de harde
// duursessie staan en wijkt kracht (canon:INT-13); bij een krachtdoel gaat kracht voor.
//   candidates, endurance: tijdvakken met ms; endurance: wat er voor duur vrij is
//   long: groepen van gelijkwaardige tijdvakken voor een lange sessie of wedstrijd
//   maxLegs: hoeveel niet-lichte beensessies er nog bij mogen (canon:INT-11)
//   blocked(slot, training): tijdvak dat voor deze training niet mag
//   → { chosen: [{ slot, training }], room } (room: dagen met een krachtvak, tot het gewenste aantal)
function placeTrainings({ trainings, candidates, endurance, long, legsEvents, strengthStarts, goalFirst, wantHard, maxLegs, blocked = () => false }) {
  const usable = candidates.filter(s => s.minutes >= SESSION_SIZES[0]);
  const dates = new Set(usable.map(s => s.slot_date)).size;
  const onlyLong = new Set(long.filter(g => g.length === 1).map(g => g[0].slot).filter(Boolean));
  const hardDays = (events, starts, used) => {
    const days = [];
    for (const s of endurance) {
      if (onlyLong.has(s.slot) || used.has(s.slot) || enduranceCeiling(s.ms, events, starts) < HARD_RIDE_ZONE) continue;
      const day = dateMs(s.slot_date);
      if (!days.length || day - days[days.length - 1] >= CANON.MIN_HOURS_BETWEEN_HIT * HOUR_MS) days.push(day);
    }
    return days.length;
  };
  const free = hardDays(legsEvents, strengthStarts, new Set());
  // Zolang na een beensessie alleen Z2 mag (canon:INT-07) komt er geen nieuwe
  // zware beensessie; tot 48 uur is het een voorkeur (keuze).
  const legGaps = events => {
    const sorted = [...events].sort((x, y) => x.startMs - y.startMs);
    const gaps = sorted.slice(1).map((e, i) => ({ hours: (e.startMs - sorted[i].startMs) / HOUR_MS, z2: engine.LEG_LOAD_CLASSES.find(c => c.key === sorted[i].loadClass).z2Hours }));
    return { clash: gaps.filter(g => g.hours < g.z2).length, close: gaps.filter(g => g.hours < LEGS_APART_HOURS).length };
  };
  const gapsBefore = legGaps(legsEvents);
  const score = combo => {
    const used = new Set(combo.map(c => c.slot.slot));
    const legs = combo.filter(c => c.training.load.loadClass !== 'light').map(c => ({ startMs: c.slot.ms, loadClass: c.training.load.loadClass }));
    const events = [...legsEvents, ...legs];
    const starts = [...strengthStarts, ...combo.map(c => c.slot.ms)];
    const longOk = long.filter(g => g.some(a => !used.has(a.slot) && !legsBeforeLong(a.ms, legs))).length === long.length;
    const hard = hardDays(events, starts, used);
    if (!goalFirst && (!longOk || hard < Math.min(wantHard, free) || legs.length > maxLegs)) return null;
    // Bij een krachtdoel is een vrije harde dag nooit een reden om kracht te verzetten (canon:INT-13).
    let cost = (longOk ? 0 : 400) + (goalFirst ? 0 : (free - hard) * 120);
    for (const s of endurance) {
      if (used.has(s.slot)) { cost += 2 * s.minutes; continue; }
      const zone = enduranceCeiling(s.ms, events, starts);
      const before = enduranceCeiling(s.ms, legsEvents, strengthStarts);
      if (zone < before) cost += s.minutes * (zone <= 2 ? 1 : 0.5);
      for (const c of combo) {
        if (c.slot.slot_date !== s.slot_date) continue;
        const gap = (s.ms - c.slot.ms) / HOUR_MS;
        // canon:INT-05: het hoofddoel eerst, met 6 uur ertussen.
        if (Math.abs(gap) < CANON.SAME_DAY_MIN_HOURS) cost += 120;
        else if (goalFirst ? gap < 0 : gap > 0) cost += goalFirst ? 60 + s.minutes : 60;
      }
    }
    const gaps = legGaps(events);
    if (gaps.clash > gapsBefore.clash && !goalFirst && !trainings.own) return null;
    cost += gaps.close * 1000;
    const all = [...starts].sort((a, b) => a - b);
    const gap = Math.min(72 * HOUR_MS, ...all.slice(1).map((t, i) => t - all[i])) / HOUR_MS;
    return cost - gap * 0.2 + combo.reduce((t, c) => t + (c.slot.ms - usable[0].ms) / DAY_MS, 0) * 0.01;
  };
  const cached = new Map();
  const built = (item, slot) => {
    if (!cached.has(item)) cached.set(item, new Map());
    const m = cached.get(item);
    if (!m.has(slot)) m.set(slot, item.build(slot));
    return m.get(slot);
  };
  const max = Math.min(trainings.count, dates);
  for (let n = max; n >= 1; n--) {
    for (const list of trainings.lists(n)) {
      if (list.length !== n) continue;
      let best = null;
      // Een eigen schema houdt zijn volgorde, boven en onder wisselen om en om (canon:KRA-14).
      const sequences = trainings.own || list.some(x => x.split === 'lower') ? [list] : orders(list);
      for (const slots of combinations(usable, n)) {
        for (const order of sequences) {
          const combo = slots.map((slot, i) => ({ slot, training: built(order[i], slot) }));
          if (combo.some(c => blocked(c.slot, c.training))) continue;
          const cost = score(combo);
          if (cost != null && (!best || cost < best.cost - 1e-9)) best = { cost, combo };
        }
      }
      if (best) return { chosen: best.combo, room: max };
    }
  }
  return { chosen: [], room: max };
}

module.exports = { isStrengthGoal, strengthChoice, requestedSessions, sessionsForWeek, strengthStand, lighterWeek, weekTrainings, placeTrainings,
  enduranceCeiling, legsBeforeLong, canonGoal, isStrength, sessionSize };
