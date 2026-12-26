'use strict';

// KR4: krachtschema's van PeakForm. docs/canon/workouts/kracht.json bevat de
// oefeningen en de opbouw van trainingen; elk aantal, elke set, herhaling en RPE
// komt uit canonConstants (domeinen KRA en INT). De uitkomst heeft de vorm van
// settings.strengthPlan (strengthPlan.js, KR3) met source 'peakform' en een RPE
// per set, zodat strengthPlanView en trainingLegLoad er ongewijzigd op werken.
// Puur: plaatsing in de week is KR2, vragen en opslag KR5, Hevy in hevyRoutines.js.

const CANON = require('./canonConstants.generated');
const LIBRARY = require('./docs/canon/workouts/kracht.json');
const { trainingLegLoad } = require('./strengthPlan');

const EQUIPMENT = ['sportschool', 'dumbbells', 'lichaamsgewicht'];
const LEVELS = ['novice', 'intermediate', 'advanced', 'elite'];
const MAIN_MOVEMENTS = ['knie', 'heup', 'duwen', 'trekken'];
const LEG_MOVEMENTS = ['knie', 'heup'];
const MAINTENANCE_PHASES = ['peak', 'taper', 'race_week'];
const GOALS = CANON.CANON_REGELS['KRA-17'].toepassing.doeltype;
const SUPPORT_GOALS = CANON.CANON_REGELS['KRA-15'].toepassing.doeltype;
const DAY_MS = 86400000;

const exerciseById = new Map(LIBRARY.oefeningen.filter(o => o.status === 'actief').map(o => [o.id, o]));
const libraryExercise = id => exerciseById.get(id) || null;
const suits = (o, equipment, level) => !!o && o.materiaal.includes(equipment) && LEVELS.indexOf(level) >= LEVELS.indexOf(o.vanaf_niveau);
const clamp = (v, [min, max]) => Math.max(min, Math.min(max, v));
const isNoviceStart = stage => stage === 'novice_start' || stage === 'novice_build';
const isGoal = goal => GOALS.includes(goal);

function need(ok, what) { if (!ok) throw new Error(`strengthLibrary: ${what}`); }

// ─── Niveau en stand uit de historie ─────────────────────────────────────────

const dayMs = iso => Date.parse(String(iso).slice(0, 10) + 'T12:00:00Z');
// Zelfde dag, n maanden eerder; 31 oktober min 8 maanden is de laatste dag van februari.
function monthsBefore(iso, n) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const last = new Date(Date.UTC(y, m - n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 - n, Math.min(d, last))).toISOString().slice(0, 10);
}
const longPause = (from, to) => from <= monthsBefore(to, CANON.STRENGTH_NOVICE_RESET_MONTHS);

// Krachtniveau uit de datums van krachttrainingen (canon:KRA-12). Zonder datums
// null: dan vraagt de route naar de ervaring. Elite wordt nooit afgeleid.
function strengthLevel(dates, todayISO) {
  const days = [...new Set((dates || []).map(d => String(d).slice(0, 10)))].filter(d => d <= todayISO).sort();
  if (!days.length) return null;
  if (longPause(days[days.length - 1], todayISO)) return 'novice';
  let from = 0;
  for (let i = 1; i < days.length; i++) if (longPause(days[i - 1], days[i])) from = i;
  const perMonth = {};
  for (const d of days.slice(from)) perMonth[d.slice(0, 7)] = (perMonth[d.slice(0, 7)] || 0) + 1;
  const months = Object.values(perMonth).filter(n => n >= CANON.STRENGTH_MONTH_MIN_SESSIONS).length;
  const min = CANON.STRENGTH_LEVEL_MONTHS;
  return months >= min.advanced ? 'advanced' : months >= min.intermediate ? 'intermediate' : 'novice';
}

// Waar staat iemand vandaag: { level, weekIndex, gapDays, blockStart }. weekIndex
// telt vanaf 0 sinds het begin of sinds de laatste pauze die een herstart vraagt;
// gapDays is die pauze, of null. Een opgegeven niveau wint van het afgeleide,
// behalve na de pauze waarna iedereen weer beginner is. Wie tijdens de
// beginnersstart wegvalt, begint die opnieuw. canon:KRA-12, canon:KRA-18, canon:KRA-19
function strengthState(dates, todayISO, level = null) {
  const days = [...new Set((dates || []).map(d => String(d).slice(0, 10)))].filter(d => d <= todayISO).sort();
  if (!days.length) return { level: level || 'novice', weekIndex: 0, gapDays: null, blockStart: null };
  const points = days[days.length - 1] === todayISO ? days : [...days, todayISO];
  let start = 0, previousStart = 0, reset = false, everReset = false, gapDays = null;
  for (let i = 1; i < points.length; i++) {
    const gap = Math.round((dayMs(points[i]) - dayMs(points[i - 1])) / DAY_MS);
    if (gap < CANON.STRENGTH_RESTART_GAP_DAYS) continue;
    previousStart = start;
    start = i;
    gapDays = gap;
    reset = longPause(points[i - 1], points[i]);
    everReset = everReset || reset;
  }
  const lvl = (!everReset && level) || strengthLevel(days, todayISO);
  const startWeeks = CANON.STRENGTH_NOVICE_START_WEEKS + CANON.STRENGTH_NOVICE_BUILD_WEEKS;
  const trainedWeeks = start ? (dayMs(points[start - 1]) - dayMs(points[previousStart])) / DAY_MS / 7 : 0;
  if (reset || (lvl === 'novice' && trainedWeeks < startWeeks)) gapDays = null;
  return { level: lvl, gapDays, blockStart: points[start],
    weekIndex: Math.floor((dayMs(todayISO) - dayMs(points[start])) / DAY_MS / 7) };
}

// Fase van het schema in week weekIndex: 'novice_start' en 'novice_build' (beginner, canon:KRA-18),
// 'restart_short' en 'restart_long' (na een pauze, canon:KRA-19) of 'normal'.
function strengthStage({ level, weekIndex = 0, gapDays = null }) {
  if (gapDays != null && gapDays >= CANON.STRENGTH_RESTART_GAP_DAYS) {
    const kind = gapDays >= CANON.STRENGTH_RESTART_LONG_GAP_DAYS ? 'long' : 'short';
    return weekIndex < CANON.STRENGTH_RESTART[kind].weeks ? `restart_${kind}` : 'normal';
  }
  if (level !== 'novice') return 'normal';
  if (weekIndex < CANON.STRENGTH_NOVICE_START_WEEKS) return 'novice_start';
  return weekIndex < CANON.STRENGTH_NOVICE_START_WEEKS + CANON.STRENGTH_NOVICE_BUILD_WEEKS ? 'novice_build' : 'normal';
}

// ─── Voorschrift ─────────────────────────────────────────────────────────────

// Voorgesteld aantal trainingen per week als de gebruiker niets kiest.
// canon:KRA-15, canon:KRA-17, canon:KRA-16 (vasthouden vanaf 60 jaar)
function strengthSessions({ goal, level, phase = 'build', age = null }) {
  if (isGoal(goal)) return CANON.STRENGTH_GOAL_SESSIONS[level];
  const n = CANON.STRENGTH_SUPPORT_SESSIONS[phase];
  return MAINTENANCE_PHASES.includes(phase) && age >= CANON.STRENGTH_MAINTENANCE_AGE ? Math.max(n, CANON.STRENGTH_MAINTENANCE_SESSIONS_60) : n;
}

// Herhalingen en RPE voor een hoofd- of bijoefening.
// canon:KRA-08, canon:KRA-09, canon:KRA-18, canon:KRA-23
function repScheme({ goal, equipment, stage, role }) {
  if (isNoviceStart(stage)) {
    const reps = CANON.STRENGTH_NOVICE_START_REPS;
    const rpe = stage === 'novice_start' ? CANON.STRENGTH_NOVICE_START_RPE : CANON.STRENGTH_NOVICE_BUILD_RPE;
    return { reps, repsMax: reps, rpe };
  }
  let range, rpe;
  if (equipment === 'lichaamsgewicht') { range = CANON.LIGHT_LOAD_REP_RANGE; rpe = CANON.LIGHT_LOAD_RPE; }
  else if (goal === 'hypertrophy') { range = CANON.HYPERTROPHY_REP_RANGE; rpe = CANON.HYPERTROPHY_TARGET_RPE; }
  else { range = role === 'hoofd' ? CANON.STRENGTH_REP_RANGE : CANON.STRENGTH_ACCESSORY_REP_RANGE; rpe = CANON.STRENGTH_TARGET_RPE; }
  return { reps: range[0], repsMax: range[1], rpe };
}

// Omvang bij het aantal minuten: de grootste training die past. canon:KRA-24
function sessionContent(minutes) {
  const sizes = Object.keys(CANON.STRENGTH_SESSION_CONTENT).map(Number).sort((a, b) => a - b);
  const size = sizes.filter(m => m <= minutes).pop() || sizes[0];
  return { ...CANON.STRENGTH_SESSION_CONTENT[size], tooShort: minutes < sizes[0] };
}

// Sets per oefening bij een deel van de gewone sets, zo verdeeld dat het totaal
// klopt (de helft van 6 x 3 is 9: 2, 1, 2, 1, 2, 1), minstens min per oefening.
function spreadSets(count, sets, fraction, min) {
  return Array.from({ length: count }, (_, i) =>
    Math.max(min, Math.round(fraction * sets * (i + 1)) - Math.round(fraction * sets * i)));
}

// Setdoel per hoofdbeweging per week. canon:KRA-05, canon:KRA-06, canon:KRA-07, canon:KRA-26
function weeklySetTarget({ goal, level, weekIndex = 0 }) {
  if (goal === 'strength') return CANON.MUSCLE_SETS_WEEK_STRENGTH;
  if (goal !== 'hypertrophy') return CANON.MUSCLE_SETS_WEEK_SUPPORT;
  if (level !== 'novice') return CANON.MUSCLE_SETS_WEEK_TARGET;
  return inNoviceFirst(level, weekIndex) ? CANON.MUSCLE_SETS_WEEK_NOVICE_FIRST : CANON.MUSCLE_SETS_WEEK_NOVICE;
}
const inNoviceFirst = (level, weekIndex) => level === 'novice' && weekIndex + 1 < CANON.MUSCLE_SETS_NOVICE_GROWTH_WEEK;

// ─── Schema samenstellen ─────────────────────────────────────────────────────

// Zonder trainingen in de tabel (krachtdoel met één training) undefined.
function splitPlan(goal, sessions, withEndurance) {
  // Kracht als hoofddoel met duur ernaast: de derde training is bovenlichaam. canon:KRA-14
  if (!isGoal(goal) || (withEndurance && CANON.STRENGTH_SPLIT_SUPPORT[sessions])) return CANON.STRENGTH_SPLIT_SUPPORT[sessions]; // canon:KRA-13
  return CANON.STRENGTH_SPLIT_GOAL[sessions];
}

// De bewegingen waartussen de zesde oefening wisselt: wat bij de indeling past,
// en geen extra beenoefening naast een duurdoel of in de beginnersstart.
// canon:KRA-24, canon:INT-12, canon:KRA-18
function rotation(split, noExtraLegs) {
  if (split === 'lower') return LEG_MOVEMENTS;
  return MAIN_MOVEMENTS.filter(m => !LEG_MOVEMENTS.includes(m) || (split === 'full' && !noExtraLegs));
}

// Lichtere week: minder sets en 1 RPE lager op hetzelfde gewicht. canon:KRA-20, canon:KRA-21
const lighterRule = goal => (isGoal(goal)
  ? { setFraction: CANON.STRENGTH_GOAL_DELOAD_SET_FRACTION, rpeDrop: CANON.STRENGTH_GOAL_DELOAD_RPE_DROP }
  : { setFraction: CANON.STRENGTH_DELOAD_SET_FRACTION, rpeDrop: CANON.STRENGTH_DELOAD_RPE_DROP });

function chooseExercise(ids, { equipment, level, swaps, used }) {
  const fits = ids.map(libraryExercise).filter(o => suits(o, equipment, level));
  // Door een vervanger kan de hele lijst al in de training zitten: dan een andere oefening van die beweging.
  const pick = fits.find(o => !used.has(o.id)) || alternativeExercises(fits[0].id, { equipment, level }).find(o => !used.has(o.id)) || fits[0];
  const swap = libraryExercise(swaps[pick.id]);
  return swap && swap.beweging === pick.beweging && suits(swap, equipment, level) && !used.has(swap.id) ? swap : pick;
}

function buildTrainings({ goal, equipment, level, sessions, minutes, withEndurance, stage, maintain, weekIndex, swaps, splits: chosenSplits, lighter }) {
  const early = isNoviceStart(stage);
  const support = !isGoal(goal);
  const content = sessionContent(minutes);
  const seen = {}, turns = {};
  return (chosenSplits || splitPlan(goal, sessions, withEndurance)).map((split, i, splits) => {
    const nr = seen[split] = (seen[split] ?? -1) + 1;
    const template = LIBRARY.trainingen.filter(t => t.split === split)[nr];
    const slots = template.plekken.slice(0, content.exercises).map(p => ({ ...p, ids: p.keuze[equipment] }));
    if (content.exercises > template.plekken.length) {
      const moves = rotation(split, support || early);
      // Doortellen over de weken, zodat elke beweging even vaak aan de beurt komt.
      const turn = weekIndex * splits.filter(s => s === split).length + (turns[split] = (turns[split] ?? -1) + 1);
      const beweging = moves[turn % moves.length];
      slots.push({ beweging, rol: 'bij', ids: LIBRARY.wissel[beweging][equipment] });
    }
    // De romp komt als laatste: meergewrichtsoefeningen eerst. canon:KRA-24
    slots.sort((a, b) => (a.beweging === 'romp') - (b.beweging === 'romp'));

    const sets = early ? CANON.STRENGTH_NOVICE_START_SETS : content.sets;
    const restart = stage === 'restart_short' ? CANON.STRENGTH_RESTART.short : stage === 'restart_long' ? CANON.STRENGTH_RESTART.long : null;
    const fraction = Math.min(restart ? restart.setFraction : 1, maintain ? CANON.STRENGTH_MAINTENANCE_SET_FRACTION : 1,
      lighter ? lighterRule(goal).setFraction : 1); // canon:KRA-19, canon:KRA-16, canon:KRA-20, canon:KRA-21
    const perExercise = spreadSets(slots.length, sets, early ? 1 : fraction, CANON.STRENGTH_MAINTENANCE_MIN_SETS);

    const used = new Set();
    const exercises = slots.map((slot, j) => {
      const o = chooseExercise(slot.ids, { equipment, level, swaps, used });
      used.add(o.id);
      const { reps, repsMax, rpe: usualRpe } = repScheme({ goal, equipment, stage, role: slot.rol });
      const rpe = lighter ? usualRpe - lighterRule(goal).rpeDrop : usualRpe;
      return { title: o.titel, muscle: o.spier, exerciseId: o.id, movement: o.beweging, role: slot.rol,
        sets: Array.from({ length: perExercise[j] }, () => ({ type: 'normal', reps, repsMax, weightKg: null, seconds: null, rpe })) };
    });
    const training = { id: 'peakform-' + template.id, name: template.naam, source: 'peakform', split, minutes, exercises };
    if (support) limitLegSets(training);
    return training;
  });
}

// Naast een duurdoel hoogstens SUPPORT_LEG_SETS_MAX beensets, en minder zolang de
// beenbelasting anders zwaar wordt (sets op RPE 9 zonder gewicht). canon:INT-12
function limitLegSets(training) {
  const legs = training.exercises.filter(e => LEG_MOVEMENTS.includes(e.movement));
  const tooMuch = () => legs.reduce((n, e) => n + e.sets.length, 0) > CANON.SUPPORT_LEG_SETS_MAX
    || trainingLegLoad(training).score >= CANON.LEG_LOAD_LIMITS.heavy.minScore;
  while (legs.some(e => e.sets.length > 1) && tooMuch()) {
    legs.reduce((a, b) => (b.sets.length >= a.sets.length ? b : a)).sets.pop();
  }
}

const setsPerMovement = trainings => Object.fromEntries(MAIN_MOVEMENTS.map(m => [m,
  trainings.flatMap(t => t.exercises).filter(e => e.movement === m).reduce((n, e) => n + e.sets.length, 0)]));

// Dumbbells thuis: zijn ze te licht voor dit bereik, dan geldt dit. canon:KRA-23
const lightLoad = (equipment, stage) => (equipment === 'dumbbells' && !isNoviceStart(stage)
  ? { reps: CANON.LIGHT_LOAD_REP_RANGE[0], repsMax: CANON.LIGHT_LOAD_REP_RANGE[1], rpe: CANON.LIGHT_LOAD_RPE } : null);

// buildStrengthPlan(keuze) → { plan, stage, sessions, loadFraction, weekSets, setTarget, shortfall, notices }
//   goal          doeltype uit de canon (assen.json)
//   equipment     'sportschool' | 'dumbbells' | 'lichaamsgewicht'
//   level         krachtniveau, uit strengthState of de vraag naar ervaring
//   sessions      trainingen per week; leeg = voorstel van de canon
//   minutes       kortste tijdvak van de krachtdagen
//   withEndurance loopt of fietst iemand ernaast (alleen van belang bij kracht als hoofddoel)
//   phase         fase van het duurplan; vanaf de piek houdt het schema kracht vast
//   weekIndex, gapDays  uit strengthState; voor een voorbeeld loopt weekIndex door
//   swaps         { oefening-id: vervanger } uit de knop "Andere oefening"
//   splits        indeling van de planner, in plaats van de tabel bij sessions (KR2)
//   lighter       lichtere week (canon:KRA-20, canon:KRA-21); niet in de beginnersstart of een herstart
// plan.trainings is het schema van die ene week. weekSets is het gemiddelde aantal
// sets per hoofdbeweging per week, want de zesde oefening wisselt.
function buildStrengthPlan({ goal, equipment, level, sessions = null, minutes = CANON.STRENGTH_SESSION_MIN,
  withEndurance = false, phase = 'build', weekIndex = 0, gapDays = null, age = null, swaps = {}, nowIso = null, splits = null, lighter: askLighter = false }) {
  need(isGoal(goal) || SUPPORT_GOALS.includes(goal), `onbekend doel ${goal}`);
  need(EQUIPMENT.includes(equipment), `onbekend materiaal ${equipment}`);
  need(LEVELS.includes(level), `onbekend niveau ${level}`);
  need(CANON.STRENGTH_SUPPORT_SESSIONS[phase] !== undefined, `onbekende fase ${phase}`);
  need(sessions == null || Number.isInteger(sessions), 'sessions moet een geheel getal zijn');
  need(Number.isFinite(minutes) && minutes > 0, 'minutes moet positief zijn');
  need(Number.isInteger(weekIndex) && weekIndex >= 0, 'weekIndex moet 0 of hoger zijn');

  const support = !isGoal(goal);
  const stage = strengthStage({ level, weekIndex, gapDays });
  const early = isNoviceStart(stage);
  const restarting = stage.startsWith('restart');
  const maintain = support && !early && MAINTENANCE_PHASES.includes(phase);
  const wanted = sessions ?? strengthSessions({ goal, level, phase, age });
  const lighter = askLighter && stage === 'normal';
  const range = support ? CANON.STRENGTH_SUPPORT_RANGE : CANON.STRENGTH_GOAL_RANGE; // canon:KRA-15, canon:KRA-17
  const planned = clamp(wanted, range);
  const count = splits ? splits.length : early ? Math.min(planned, CANON.STRENGTH_NOVICE_SESSIONS) : planned;

  const input = { goal, equipment, level, sessions: count, minutes, withEndurance, stage, maintain, swaps: swaps || {}, splits, lighter };
  const trainings = buildTrainings({ ...input, weekIndex });
  const cycle = MAIN_MOVEMENTS.map((_, i) => setsPerMovement(buildTrainings({ ...input, weekIndex: weekIndex + i })));
  const weekSets = Object.fromEntries(MAIN_MOVEMENTS.map(m => [m, cycle.reduce((n, w) => n + w[m], 0) / cycle.length]));

  // Een setdoel geldt niet in de beginnersstart, bij een herstart, bij vasthouden of in een lichtere week.
  const setTarget = early || restarting || maintain || lighter ? null : weeklySetTarget({ goal, level, weekIndex });
  const shortfall = setTarget == null ? [] : MAIN_MOVEMENTS.filter(m => weekSets[m] < setTarget);

  const rules = [
    support && 'KRA-05', early && 'KRA-18', restarting && 'KRA-19',
    equipment === 'lichaamsgewicht' && 'KRA-23',
    goal === 'hypertrophy' && level === 'novice' && 'KRA-26',
    !support && shortfall.length && !inNoviceFirst(level, weekIndex) && 'KRA-27',
    support && count === 1 && shortfall.length && 'KRA-28',
    !support && !withEndurance && 'KRA-25',
  ].filter(Boolean);
  return {
    plan: { updatedAt: nowIso, trainings },
    stage, maintain, lighter, sessions: count, sessionsWanted: wanted, sessionsPlanned: planned,
    tooShort: sessionContent(minutes).tooShort,
    loadFraction: restarting ? CANON.STRENGTH_RESTART[stage.slice(8)].loadFraction : 1,
    lightLoad: lightLoad(equipment, stage),
    weekSets, setTarget, shortfall,
    notices: rules.map(rule => ({ rule, text: CANON.CANON_REGELS[rule].atleetmelding.tekst })),
  };
}

// Vervangers voor de knop "Andere oefening": zelfde beweging, zelfde materiaal.
function alternativeExercises(exerciseId, { equipment, level }) {
  const from = libraryExercise(exerciseId);
  return from ? [...exerciseById.values()].filter(o => o.id !== from.id && o.beweging === from.beweging && suits(o, equipment, level)) : [];
}

// ─── Gewicht en progressie ───────────────────────────────────────────────────

const topSet = sets => (sets || []).filter(s => s.type !== 'warmup' && s.weightKg > 0 && s.reps > 0)
  .reduce((best, s) => (!best || s.weightKg > best.weightKg || (s.weightKg === best.weightKg && s.reps > best.reps) ? s : best), null);
const loadStep = kg => (kg >= CANON.LOAD_STEP_KG.heavyFromKg ? CANON.LOAD_STEP_KG.heavy : CANON.LOAD_STEP_KG.light);
const roundDown = kg => { const step = loadStep(kg); return Math.floor(kg / step + 1e-9) * step; };

// Doel voor de volgende keer van één oefening. history: eerdere trainingen van die
// oefening, oudste eerst: [{ date, sets: [{ type, reps, weightKg, rpe }] }].
// target: een set uit het schema. Dubbele progressie op de topset: eerst een
// herhaling erbij, en aan de bovenkant de kleinste gewichtsstap, bij een beginner
// na één keer en anders na twee keer op rij (canon:KRA-10, canon:KRA-11). Valt de
// vorige topset buiten het bereik, dan zegt dat gewicht niets en kiest de atleet
// op RPE. In een herstart telt het gewicht van voor de pauze (canon:KRA-19).
// → { weightKg, reps, reason, previous, stalled }
function nextStrengthTarget(history, target, { level, stage = 'normal', gapDays = null, blockStart = null }) {
  // Zonder pauze die een herstart vraagt telt alleen dit blok: na de beginnersstart
  // opnieuw is het gewicht van maanden terug geen maat meer.
  const done = (history || []).map(h => ({ date: String(h.date).slice(0, 10), top: topSet(h.sets) }))
    .filter(h => h.top && (gapDays != null || !blockStart || h.date >= blockStart));
  const before = gapDays != null && blockStart ? done.filter(h => h.date < blockStart) : [];
  const result = (weightKg, reps, reason, top, stalled = false) =>
    ({ weightKg, reps, reason, previous: top ? { weightKg: top.weightKg, reps: top.reps } : null, stalled });
  const oldTop = before.length ? before[before.length - 1].top : null;
  if (stage.startsWith('restart')) {
    if (!oldTop) return result(null, target.reps, 'op_gevoel', null);
    return result(roundDown(oldTop.weightKg * CANON.STRENGTH_RESTART[stage.slice(8)].loadFraction), target.reps, 'herstart', oldTop);
  }
  // Na de korte herstart direct terug naar het oude gewicht; na de lange in stappen vanaf het lichtere.
  if (oldTop && gapDays < CANON.STRENGTH_RESTART_LONG_GAP_DAYS) {
    const restartEnd = new Date(dayMs(blockStart) + CANON.STRENGTH_RESTART.short.weeks * 7 * DAY_MS).toISOString().slice(0, 10);
    if (!done.some(h => h.date >= restartEnd)) return result(oldTop.weightKg, target.reps, 'terug_op_gewicht', oldTop);
  }
  const last = done[done.length - 1]?.top;
  if (!last) return result(null, target.reps, 'op_gevoel', null);
  if (last.reps > target.repsMax) return result(null, target.reps, 'zwaarder_op_gevoel', last);
  if (last.reps < target.reps) return result(null, target.reps, 'lichter_op_gevoel', last);

  let same = 0;
  for (let i = done.length - 1; i >= 0 && done[i].top.weightKg === last.weightKg && done[i].top.reps === last.reps; i--) same++;
  const stalled = same >= CANON.STALL_SESSIONS;
  const onTarget = t => t.rpe == null || t.rpe <= target.rpe;
  const hit = h => h.top.weightKg === last.weightKg && h.top.reps >= target.repsMax && onTarget(h.top);
  const confirm = CANON.PROGRESSION_CONFIRM_SESSIONS[level];
  if (done.length >= confirm && done.slice(-confirm).every(hit)) {
    return result(last.weightKg + loadStep(last.weightKg), target.reps, 'gewicht_erbij', last, stalled);
  }
  if (last.reps >= target.repsMax || !onTarget(last)) return result(last.weightKg, last.reps, 'herhalen', last, stalled);
  return result(last.weightKg, last.reps + 1, 'herhaling_erbij', last, stalled);
}

module.exports = { EQUIPMENT, LEVELS, MAIN_MOVEMENTS, libraryExercise, alternativeExercises, strengthLevel, strengthState,
  strengthStage, strengthSessions, splitPlan, repScheme, sessionContent, weeklySetTarget, lightLoad, buildStrengthPlan, nextStrengthTarget };
