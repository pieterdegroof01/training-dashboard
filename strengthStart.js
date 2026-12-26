'use strict';

// strengthStart.js — KR5: kracht in de route "Maak je plan" en daarna. Van de
// antwoorden naar settings.strengthChoice en settings.strengthPlan, krachtdagen in
// de week, en alles wat een scherm bij een krachttraining laat zien. Puur: geen
// I/O en geen eigen klok. Oefeningen en regels komen uit strengthLibrary.js,
// strengthWeek.js en het canonregister; hier staan alleen vertaling en plaatsing.

const CANON = require('./canonConstants.generated');
const LIBRARY = require('./docs/canon/workouts/kracht.json');
const library = require('./strengthLibrary');
const { strengthChoice, strengthStand, isStrengthGoal } = require('./strengthWeek');
const { parseStrengthPlan, trainingLegLoad } = require('./strengthPlan');

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const MORNING = '08:00', MIDDAY = '14:00', EVENING = '20:00'; // dagdelen van week-editor.js, zes uur uit elkaar (canon:INT-05)
// Ervaring met de grenzen van canon:KRA-12; elite is geen keuze.
const EXPERIENCE = { new: 'novice', mid: 'intermediate', long: 'advanced' };
// Pauze met de grenzen van canon:KRA-19. reset: zo lang weg dat iedereen weer beginner is (canon:KRA-12).
const PAUSE = { short: CANON.STRENGTH_RESTART_GAP_DAYS, long: CANON.STRENGTH_RESTART_LONG_GAP_DAYS };
// Krachtdagen zonder andere trainingen; bij vier wisselen boven en onder om en om (canon:KRA-14).
const GOAL_DAYS = { 2: ['monday', 'thursday'], 3: ['monday', 'wednesday', 'friday'], 4: ['monday', 'tuesday', 'thursday', 'friday'] };
const GOAL_ENDURANCE_DAYS = { 2: ['wednesday', 'saturday'], 3: ['tuesday', 'sunday'], 4: ['wednesday', 'sunday'] };

// Grenzen die de schermen in tekst laten zien.
const LIMITS = Object.freeze({
  sessionMin: Math.min(...Object.keys(CANON.STRENGTH_SESSION_CONTENT).map(Number)),
  supportRange: CANON.STRENGTH_SUPPORT_RANGE, goalRange: CANON.STRENGTH_GOAL_RANGE, supportAdvised: CANON.STRENGTH_SUPPORT_SESSIONS.base,
  enduranceSessions: CANON.STRENGTH_GOAL_ENDURANCE_SESSIONS, levelMonths: CANON.STRENGTH_LEVEL_MONTHS,
  pauseWeeks: { short: PAUSE.short / 7, long: PAUSE.long / 7 }, resetMonths: CANON.STRENGTH_NOVICE_RESET_MONTHS,
});

// ─── Antwoorden ──────────────────────────────────────────────────────────────

// strength uit de route → { settings: { strengthChoice, strengthPlan? } } of { error, missingRoutine? }.
//   source 'peakform': equipment, experience new|mid|long, pause, swaps
//   source 'eigen':    trainings zoals PUT /api/strength-plan, pause
//   pause: null | short | long | reset
// history: staan er krachttrainingen in Hevy? Dan volgen niveau en pauze daaruit.
// withEndurance false = alleen kracht, dus geen duursessies in de week.
function parseStrengthAnswer(answer, { todayISO, nowIso, history = false, withEndurance = true, routines = [], current = null }) {
  const a = answer || {};
  if (!['eigen', 'peakform'].includes(a.source)) return { error: 'Kies een krachtschema' };
  if (a.pause != null && a.pause !== 'reset' && !PAUSE[a.pause]) return { error: 'Kies hoe lang je stil lag' };
  const reset = a.pause === 'reset';
  const choice = { source: a.source, equipment: null, level: null, sessions: null, enduranceSessions: withEndurance ? null : 0, swaps: {},
    pause: !history && PAUSE[a.pause] ? { date: todayISO, gapDays: PAUSE[a.pause] } : null };
  if (a.source === 'eigen') {
    if (!history && reset) choice.level = 'novice';
    const { plan, error, missingRoutine } = parseStrengthPlan(withKnownMuscles(a.trainings), { routines, current, nowIso });
    if (error) return { error, missingRoutine };
    if (!plan) return { error: 'Kies of vul minstens één krachttraining in' };
    return { settings: { strengthChoice: choice, strengthPlan: plan } };
  }
  if (!library.EQUIPMENT.includes(a.equipment)) return { error: 'Kies waar je traint' };
  if (!history) {
    if (!reset && !EXPERIENCE[a.experience]) return { error: 'Kies hoeveel ervaring je hebt met krachttraining' };
    choice.level = reset ? 'novice' : EXPERIENCE[a.experience];
  }
  choice.equipment = a.equipment;
  for (const [from, to] of Object.entries(a.swaps || {})) {
    if (library.alternativeExercises(from, { equipment: a.equipment, level: 'elite' }).some(o => o.id === to)) choice.swaps[from] = to;
  }
  return { settings: { strengthChoice: choice } };
}

// Spiergroep van een oefening met een Nederlandse naam uit de bibliotheek
// ("Bankdrukken"), of null als de naam niet of op meer spiergroepen past.
function knownMuscle(title) {
  const t = title.toLowerCase();
  const muscles = new Set(LIBRARY.oefeningen.filter(o => { const n = o.naam.toLowerCase(); return n === t || n.startsWith(t + ' '); }).map(o => o.spier));
  return muscles.size === 1 ? [...muscles][0] : null;
}
const withKnownMuscles = trainings => (Array.isArray(trainings) ? trainings.map(t => (!Array.isArray(t?.exercises) ? t
  : { ...t, exercises: t.exercises.map(e => { const m = e && !e.muscle && typeof e.title === 'string' && e.title.trim() ? knownMuscle(e.title.trim()) : null; return m ? { ...e, muscle: m } : e; }) })) : trainings);

// Zelf ingevulde oefeningen waarvan de spiergroep onbekend is (KR3). Een oefening
// uit Hevy heeft haar spiergroep daar; die kan de gebruiker hier niet zetten.
function unknownExercises(plan, templatesById) {
  return [...new Set((plan?.trainings || []).filter(t => t.source === 'eigen').flatMap(t => trainingLegLoad(t, templatesById).unknownExercises))];
}

// ─── Krachtdagen ─────────────────────────────────────────────────────────────

const isStrengthSlot = s => s.modalities.includes('strength');
function combinations(list, n) {
  if (n === 0) return [[]];
  return list.flatMap((x, i) => combinations(list.slice(i + 1), n - 1).map(c => [x, ...c]));
}

// Zet krachtdagen in een week die er nog geen heeft; anders blijft de week zoals
// hij is. Liever een dag zonder andere training, niet binnen 48 uur voor de langste
// duurtraining (canon:INT-09) en niet twee dagen achter elkaar. Moet het op één dag,
// dan het hoofddoel eerst en minstens 6 uur ertussen (canon:INT-05).
function addStrengthDays(slots, { count, goalFirst }) {
  if (slots.some(isStrengthSlot)) return slots;
  const at = i => slots.filter(s => s.day === DAYS[i]);
  const longest = goalFirst || slots.length < 2 ? null : slots.reduce((a, b) => (b.minutes >= a.minutes ? b : a));
  const L = longest ? DAYS.indexOf(longest.day) : -1;
  const dayCost = i => {
    const before = L < 0 ? 7 : (L - i + 7) % 7;
    return [0, 2, 50, 100][Math.min(3, at(i).length)] + (before === 0 ? 6 : before * 24 < CANON.LEGS_BEFORE_LONG_HOURS ? 5 : before * 24 === CANON.LEGS_BEFORE_LONG_HOURS ? 3 : 0);
  };
  const cost = days => {
    const gaps = days.map((d, k) => (days[(k + 1) % days.length] - d + 7) % 7 || 7);
    return days.reduce((t, d) => t + dayCost(d), 0) + gaps.filter(g => g === 1).length * 5 - Math.min(...gaps) * 0.1;
  };
  const days = combinations([0, 1, 2, 3, 4, 5, 6], count).reduce((best, c) => (!best || cost(c) < cost(best) - 1e-9 ? c : best), null);
  const out = slots.map(s => ({ ...s }));
  for (const i of days) {
    const same = out.filter(s => s.day === DAYS[i]);
    if (same.length === 1 && !same[0].time_of_day) same[0].time_of_day = goalFirst ? EVENING : MORNING;
    const taken = same.map(s => Number(String(s.time_of_day).slice(0, 2)));
    const free = (goalFirst ? [MORNING, MIDDAY, EVENING] : [EVENING, MIDDAY, MORNING]).filter(t => taken.every(h => Math.abs(h - Number(t.slice(0, 2))) >= CANON.SAME_DAY_MIN_HOURS));
    out.push({ day: DAYS[i], minutes: CANON.STRENGTH_SESSION_MIN, modalities: ['strength'], time_of_day: same.length ? free[0] || null : null });
  }
  return out;
}

// Eerste invulling met kracht als hoofddoel. minutesFor(sport): tijd voor een gewone
// loop of rit; duur blijft hoogstens INT-15 en houdt zo ruimte voor kracht.
function goalWeek(sports, count, minutesFor) {
  return [...GOAL_DAYS[count].map(day => ({ day, minutes: CANON.STRENGTH_SESSION_MIN, modalities: ['strength'], time_of_day: null })),
    ...(sports.length ? GOAL_ENDURANCE_DAYS[count].slice(0, CANON.STRENGTH_GOAL_ENDURANCE_SESSIONS)
      .map((day, i) => ({ day, minutes: minutesFor(sports[i % sports.length]), modalities: [sports[i % sports.length]], time_of_day: null })) : [])];
}

// Voorgesteld aantal krachtdagen. canon:KRA-15, canon:KRA-17
const strengthDays = (goal, level) => library.strengthSessions({ goal, level: level || 'intermediate', phase: 'base' });

// ─── Wat een scherm bij een krachttraining laat zien ─────────────────────────

const originalOf = (swaps, id) => Object.keys(swaps).find(k => swaps[k] === id) || id;
const isPeakform = s => !!s && s.strengthSource === 'peakform' && Array.isArray(s.exercises);
const canonNotice = rule => ({ rule, text: CANON.CANON_REGELS[rule].atleetmelding.tekst });
const isEndurance = s => ['cycling', 'running'].includes(s.type);
const repsLeft = rpe => 10 - rpe;
const weeks = (a, b) => (a === b ? `Week ${a}` : b === a + 1 ? `Week ${a} en ${b}` : `Week ${a} tot en met ${b}`);

// Hoe het na de eerste week verder gaat: { steps: [{ label, text }], progress }.
// De stappen gelden vanaf week 1, dus alleen voor wie nu begint of herstart.
// canon:KRA-18, canon:KRA-19, canon:KRA-20, canon:KRA-21, canon:KRA-10, canon:KRA-11
function strengthCourse({ own, state, restart, novice, goal, equipment, withEndurance }) {
  const goalFirst = isStrengthGoal(goal), steps = [];
  const main = library.repScheme({ goal, equipment, stage: 'normal', role: 'hoofd' });
  const usual = own ? 'Je gewone schema' : `${main.reps} tot ${main.repsMax} herhalingen`;
  if (state.weekIndex === 0) {
    let from = 1;
    if (novice) {
      const a = CANON.STRENGTH_NOVICE_START_WEEKS, b = a + CANON.STRENGTH_NOVICE_BUILD_WEEKS;
      steps.push({ label: weeks(1, a), text: `Licht, nog ${repsLeft(CANON.STRENGTH_NOVICE_START_RPE)} herhalingen over` },
        { label: weeks(a + 1, b), text: `Nog ${repsLeft(CANON.STRENGTH_NOVICE_BUILD_RPE)} herhalingen over` });
      from = b + 1;
    } else if (restart) {
      steps.push({ label: weeks(1, restart.weeks), text: equipment === 'lichaamsgewicht' ? 'Halve sets, met een lichtere variant' : `Halve sets, ${Math.round(restart.loadFraction * 100)}% van je gewicht` });
      from = restart.weeks + 1;
    }
    if (steps.length) steps.push({ label: `Vanaf week ${from}`, text: usual });
  }
  const bodyweight = equipment === 'lichaamsgewicht', sameLoad = bodyweight ? 'van dezelfde oefeningen' : 'op hetzelfde gewicht';
  const n = CANON.PROGRESSION_CONFIRM_SESSIONS[state.level];
  const progress = [
    !own && `Eerst komt er een herhaling bij. Haal je er ${main.repsMax}${n > 1 ? `, ${n} trainingen op rij` : ''}, dan ${bodyweight ? 'kies je een zwaardere variant' : 'gaat het gewicht een klein stapje omhoog'} en begin je weer bij ${main.reps}.`,
    goalFirst && state.level === 'novice' ? `De eerste ${CANON.STRENGTH_NOVICE_NO_DELOAD_WEEKS} weken heb je nog geen lichtere week nodig.`
      : goalFirst && !withEndurance ? `Na ${CANON.STRENGTH_LOAD_WEEKS} zware weken volgt een lichtere, met de helft van de sets ${sameLoad}.`
      : `In een rustweek doe je de helft van de sets ${sameLoad}.`,
  ].filter(Boolean);
  return { steps, progress };
}

// Uitleg bij de krachttrainingen van een week. days: { datum: sessies }.
//   exercises: per oefening de Nederlandse naam, de uitvoering, de oefening uit het
//              schema waar hij voor in de plaats kwam en waartegen hij te wisselen is
//   trainings: oefeningen van het eigen schema, op trainings-id
//   start:     rustig begin of herstart (canon:KRA-18, canon:KRA-19), of null
//   notices:   canonmeldingen; main = zegt wat je nu anders doet, dus meteen tonen
function strengthDetails({ days, settings, weekPlan, hevyWorkouts, today, asOf, goal, phase = 'build' }) {
  const choice = strengthChoice(settings);
  const sessions = Object.values(days).flat().filter(s => s && s.type === 'strength' && s.strengthSource);
  if (!sessions.length || !choice.source) return null;
  const { state } = strengthStand({ settings, weekPlan, hevyWorkouts, today, asOf });
  const stage = library.strengthStage(state);
  const novice = stage === 'novice_start' || stage === 'novice_build';
  const restart = stage.startsWith('restart') ? CANON.STRENGTH_RESTART[stage.slice(8)] : null;
  const withEndurance = Object.values(days).flat().some(isEndurance);
  const peakform = sessions.filter(isPeakform);

  const exercises = {};
  for (const id of new Set(peakform.flatMap(s => s.exercises.map(e => e.exerciseId)))) {
    const o = library.libraryExercise(id);
    if (!o) continue;
    exercises[id] = { naam: o.naam, uitvoering: o.uitvoering, origineel: originalOf(choice.swaps, id),
      opties: library.alternativeExercises(id, { equipment: choice.equipment, level: state.level }).map(x => ({ id: x.id, naam: x.naam })) };
  }

  let notices = [];
  if (peakform.length) {
    const minutes = Math.min(...peakform.map(s => s.duration || CANON.STRENGTH_SESSION_MIN));
    notices = library.buildStrengthPlan({ goal, equipment: choice.equipment, level: state.level, sessions: sessions.length, minutes, withEndurance, phase,
      weekIndex: state.weekIndex, gapDays: state.gapDays, age: Number(settings.age) || null, swaps: choice.swaps,
      lighter: peakform.some(s => s.strengthLighter) }).notices;
  } else {
    notices = [novice && 'KRA-18', restart && 'KRA-19'].filter(Boolean).map(canonNotice);
  }
  if (isStrengthGoal(goal)) notices.push(canonNotice('KRA-17'));
  if (Object.values(days).some(l => l.some(isEndurance) && l.some(s => s.type === 'strength'))) notices.push(canonNotice('INT-01'));
  if (Object.values(days).flat().some(s => s.type === 'running') && !isStrengthGoal(goal)) notices.push(canonNotice('INT-14'));
  if (withEndurance && (hevyWorkouts || []).length) notices.push(canonNotice('KRA-22'));
  // Zonder materiaal valt er geen gewicht te kiezen; de rest van de melding blijft canon:KRA-18.
  if (peakform.length && choice.equipment === 'lichaamsgewicht') notices = notices.map(x => (x.rule === 'KRA-18' ? { ...x, text: x.text.replace(/^Kies een gewicht[^.]*\.\s*/, '') } : x));
  const MAIN = ['KRA-18', 'KRA-19', 'KRA-23', 'KRA-27', 'KRA-28'];

  return {
    source: choice.source, equipment: choice.equipment, level: state.level, stage, exercises,
    trainings: Object.fromEntries((choice.trainings || []).map(t => [t.id, { naam: t.name, exercises: t.exercises }])),
    start: restart ? { kind: 'restart', weeks: restart.weeks, setFraction: restart.setFraction, loadFraction: restart.loadFraction }
      : novice ? { kind: 'novice', sets: CANON.STRENGTH_NOVICE_START_SETS, reps: CANON.STRENGTH_NOVICE_START_REPS,
        left: repsLeft(stage === 'novice_start' ? CANON.STRENGTH_NOVICE_START_RPE : CANON.STRENGTH_NOVICE_BUILD_RPE) } : null,
    lightLoad: peakform.length ? library.lightLoad(choice.equipment, stage) : null,
    course: strengthCourse({ own: choice.source === 'eigen', state, restart, novice, goal, equipment: choice.equipment, withEndurance }),
    notices: notices.map(n => ({ ...n, main: MAIN.includes(n.rule) })),
  };
}

// ─── Andere oefening, na het plannen ─────────────────────────────────────────

// Wisselt een oefening in de keuze en in elke open PeakForm-training vanaf vandaag.
// Sets en herhalingen blijven; de rest van de week verschuift niet.
// → { strengthChoice, weekPlan, changed } of { error }
function swapExercise({ settings, weekPlan, from, to, today, level }) {
  const raw = settings?.strengthChoice, choice = strengthChoice(settings);
  if (choice.source !== 'peakform') return { error: 'Alleen in een schema van PeakForm kun je een oefening wisselen' };
  const target = library.alternativeExercises(from, { equipment: choice.equipment, level }).find(o => o.id === to);
  if (!target) return { error: 'Deze oefening past hier niet voor in de plaats' };
  const swaps = { ...choice.swaps }, original = originalOf(swaps, from);
  if (original === to) delete swaps[original]; else swaps[original] = to;
  let changed = 0;
  const next = Object.fromEntries(Object.entries(weekPlan || {}).map(([date, list]) => [date, date < today || !Array.isArray(list) ? list : list.map(s => {
    if (!isPeakform(s) || s.missed || s.matchedWorkoutId || s.completionScore !== undefined) return s;
    if (!s.exercises.some(e => e.exerciseId === from) || s.exercises.some(e => e.exerciseId === to)) return s;
    changed++;
    const exercises = s.exercises.map(e => (e.exerciseId === from ? { ...e, title: target.titel, muscle: target.spier, exerciseId: target.id } : e));
    return { ...s, exercises, legScore: trainingLegLoad({ exercises }).score };
  })]));
  return { strengthChoice: { ...raw, swaps }, weekPlan: next, changed };
}

module.exports = { LIMITS, EXPERIENCE, PAUSE, parseStrengthAnswer, unknownExercises, addStrengthDays, goalWeek, strengthDays, strengthDetails, swapExercise };
