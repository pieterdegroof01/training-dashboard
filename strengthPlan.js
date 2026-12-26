'use strict';

// KR3: eigen krachtschema. settings.strengthPlan = { updatedAt, trainings: [...] },
// trainingen op volgorde (A, B, C). Per training:
//   { id, name, source: 'hevy'|'eigen', hevyRoutineId?, hevyUpdatedAt?, exercises }
//   exercises: [{ title, templateId?, muscle?, sets: [{ type, reps, repsMax, weightKg, seconds }] }]
// Een Hevy-training is een kopie van de routine: het schema blijft leesbaar als
// Hevy onbereikbaar is of de routine daar verdwijnt. PeakForm verandert nooit iets
// aan oefeningen, sets of gewichten. Puur: ophalen en opslaan doet server.js.

const { computeLegLoad, LEG_LOAD_CLASSES } = require('./engine');

const SET_TYPES = ['normal', 'warmup', 'dropset', 'failure'];
// Spiergroepen zoals Hevy ze kent (openapi MuscleGroup), dezelfde sleutels als exercise_templates.
const MUSCLES = ['abdominals', 'shoulders', 'biceps', 'triceps', 'forearms', 'quadriceps', 'hamstrings', 'calves',
  'glutes', 'abductors', 'adductors', 'lats', 'upper_back', 'traps', 'lower_back', 'chest', 'cardio', 'neck', 'full_body', 'other'];
const MAX_TRAININGS = 7;
const MAX_EXERCISES = 30;
const MAX_SETS = 20;
const MAX_TITLE = 100;

const text = v => (typeof v === 'string' ? v.trim() : '');
const finite = v => (Number.isFinite(v) ? v : null);

// Hevy-routine (GET /v1/routines) → training. Alleen wat PeakForm gebruikt.
function trainingFromRoutine(r) {
  return {
    id: 'hevy-' + r.id,
    name: text(r.title) || 'Routine',
    source: 'hevy',
    hevyRoutineId: String(r.id),
    hevyUpdatedAt: r.updated_at || null,
    exercises: (r.exercises || []).map(ex => ({
      title: text(ex.title) || 'Oefening',
      ...(ex.exercise_template_id ? { templateId: ex.exercise_template_id } : {}),
      sets: (ex.sets || []).map(s => ({
        type: SET_TYPES.includes(s.type) ? s.type : 'normal',
        reps: finite(s.rep_range?.start) ?? finite(s.reps),
        repsMax: finite(s.rep_range?.end),
        weightKg: finite(s.weight_kg),
        seconds: finite(s.duration_seconds),
      })),
    })),
  };
}

const inRange = (v, min, max, whole) => v == null || (Number.isFinite(v) && v >= min && v <= max && (!whole || Number.isInteger(v)));

function parseExercise(ex, where) {
  const title = text(ex?.title);
  if (!title || title.length > MAX_TITLE) return { error: `${where}: geef elke oefening een naam van maximaal ${MAX_TITLE} tekens` };
  const at = `${where}, ${title}`;
  if (ex.muscle != null && !MUSCLES.includes(ex.muscle)) return { error: `${at}: onbekende spiergroep` };
  if (!Array.isArray(ex.sets) || !ex.sets.length || ex.sets.length > MAX_SETS) return { error: `${at}: vul 1 tot ${MAX_SETS} sets in` };
  const sets = [];
  for (const s of ex.sets) {
    const type = s?.type ?? 'normal';
    if (!SET_TYPES.includes(type)) return { error: `${at}: onbekend settype` };
    if (!inRange(s?.reps, 1, 100, true) || !inRange(s?.repsMax, 1, 100, true)) return { error: `${at}: herhalingen moeten een geheel getal van 1 tot 100 zijn` };
    if (s?.repsMax != null && (s.reps == null || s.repsMax < s.reps)) return { error: `${at}: het hoogste aantal herhalingen ligt onder het laagste` };
    if (!inRange(s?.weightKg, 0, 1000)) return { error: `${at}: gewicht moet tussen 0 en 1000 kg liggen` };
    if (!inRange(s?.seconds, 1, 7200, true)) return { error: `${at}: duur moet tussen 1 en 7200 seconden liggen` };
    // Tot falen heeft geen vast aantal nodig; elke andere set wel (of een duur, zoals een plank).
    if (s?.reps == null && s?.seconds == null && type !== 'failure') return { error: `${at}: vul herhalingen of een duur in` };
    sets.push({ type, reps: s.reps ?? null, repsMax: s.repsMax ?? null, weightKg: s.weightKg ?? null, seconds: s.seconds ?? null });
  }
  return { exercise: { title, ...(ex.muscle ? { muscle: ex.muscle } : {}), sets } };
}

// parseStrengthPlan(trainings, { routines, current, nowIso }) → { plan } of
// { error, missingRoutine? }. Alles of niets; een lege lijst geeft plan null (uit).
// Invoer per training: { hevyRoutineId } of { id?, name, exercises }. Een routine
// komt uit routines (vers uit Hevy) en anders uit het bewaarde schema.
function parseStrengthPlan(trainings, { routines = [], current = null, nowIso } = {}) {
  if (!Array.isArray(trainings) || trainings.length > MAX_TRAININGS) return { error: `trainings moet een lijst van maximaal ${MAX_TRAININGS} trainingen zijn` };
  const routineById = new Map(routines.map(r => [String(r.id), r]));
  const saved = new Map((current?.trainings || []).filter(t => t.hevyRoutineId).map(t => [t.hevyRoutineId, t]));
  const ownNr = t => Number(/^eigen-(\d{1,6})$/.exec(t?.id || '')?.[1] || 0);
  let nextNr = Math.max(0, ...trainings.map(ownNr), ...(current?.trainings || []).map(ownNr));
  const out = [];
  for (const [i, t] of trainings.entries()) {
    const where = `Training ${letter(i)}`;
    let training;
    if (t?.hevyRoutineId != null) {
      const id = String(t.hevyRoutineId);
      training = routineById.has(id) ? trainingFromRoutine(routineById.get(id)) : saved.get(id);
      if (!training) return { error: `${where}: deze routine staat niet in Hevy`, missingRoutine: true };
      if (!training.exercises.some(ex => ex.sets.length)) return { error: `${where}: de routine ${training.name} heeft geen sets in Hevy` };
    } else {
      const name = text(t?.name);
      if (!name || name.length > MAX_TITLE) return { error: `${where}: geef de training een naam van maximaal ${MAX_TITLE} tekens` };
      if (!Array.isArray(t.exercises) || !t.exercises.length || t.exercises.length > MAX_EXERCISES) return { error: `${where}: vul 1 tot ${MAX_EXERCISES} oefeningen in` };
      const exercises = [];
      for (const ex of t.exercises) {
        const r = parseExercise(ex, where);
        if (r.error) return r;
        exercises.push(r.exercise);
      }
      training = { id: ownNr(t) ? t.id : `eigen-${++nextNr}`, name, source: 'eigen', exercises };
    }
    if (out.some(o => o.id === training.id)) return { error: `${where}: ${training.name} staat al in het schema` };
    out.push(training);
  }
  return { plan: out.length ? { updatedAt: nowIso, trainings: out } : null };
}

// Schema met de nieuwste versie van de gekoppelde routines, of null als er niets
// veranderde. Een routine die in Hevy weg of leeg is, houdt de bewaarde versie.
function refreshFromRoutines(plan, routines, nowIso) {
  const byId = new Map(routines.map(r => [String(r.id), r]));
  let changed = false;
  const trainings = (plan?.trainings || []).map(t => {
    const r = t.hevyRoutineId && byId.get(t.hevyRoutineId);
    if (!r) return t;
    const fresh = trainingFromRoutine(r);
    if (!fresh.exercises.some(ex => ex.sets.length) || sameTraining(fresh, t)) return t;
    changed = true;
    return fresh;
  });
  return changed ? { ...plan, updatedAt: nowIso, trainings } : null;
}

// jsonb bewaart de sleutelvolgorde niet, dus vergelijken op waarden in vaste volgorde.
function sameTraining(a, b) {
  const key = t => JSON.stringify([t.name, t.hevyUpdatedAt, t.exercises.map(ex => [ex.title, ex.templateId || null,
    ex.sets.map(s => [s.type, s.reps, s.repsMax, s.weightKg, s.seconds])])]);
  return key(a) === key(b);
}

const LEG_MUSCLES = new Set(['quadriceps', 'hamstrings', 'glutes', 'adductors', 'abductors', 'calves']);
const PROBE = [{ type: 'normal' }];

// Beenbelasting van een training uit het schema, met engine.computeLegLoad: nooit
// op de naam van de training. Sets in een schema hebben geen RPE, dus geldt daar
// RPE 8 (tot falen 10). Spiergroep per oefening: Hevy-template op id, dan de zelf
// gekozen spiergroep, dan een bekende template met dezelfde naam. Zonder spiergroep
// herkent de engine alleen beenoefeningen aan hun titel; wat dan overblijft staat
// in unknownExercises, zodat "licht" nooit stilzwijgend "onbekend" betekent.
function trainingLegLoad(training, templatesById = {}) {
  const byTitle = new Map(Object.values(templatesById).map(t => [text(t.title).toLowerCase(), t]));
  const templates = {};
  const exercises = [];
  const unknownExercises = [];
  (training?.exercises || []).forEach((ex, i) => {
    const id = 'x' + i;
    const asExercise = sets => ({ exercise_template_id: id, title: ex.title, sets });
    const titleIsLeg = () => computeLegLoad({ exercises: [asExercise(PROBE)] }, {}).countedSets > 0;
    let tpl = ex.templateId ? templatesById[ex.templateId] : null;
    // Een deadlift onder "onderrug" blijft beenwerk: dan beslist de titel.
    if (!tpl && ex.muscle && (LEG_MUSCLES.has(ex.muscle) || !titleIsLeg())) tpl = { title: ex.title, primary: ex.muscle, secondary: [] };
    if (!tpl) tpl = byTitle.get(ex.title.toLowerCase()) || null;
    if (tpl) templates[id] = tpl;
    else if (!titleIsLeg()) unknownExercises.push(ex.title);
    exercises.push(asExercise(ex.sets));
  });
  const { score, loadClass, countedSets } = computeLegLoad({ exercises }, templates);
  const cls = LEG_LOAD_CLASSES.find(c => c.key === loadClass);
  return { score, loadClass, label: cls.label, z2Hours: cls.z2Hours, freeHours: cls.freeHours, countedSets, unknownExercises };
}

const letter = i => String.fromCharCode(65 + i);

// Vorm voor de API: letter en beenbelasting worden bij het lezen berekend.
function strengthPlanView(plan, templatesById = {}) {
  if (!plan?.trainings?.length) return null;
  return { ...plan, trainings: plan.trainings.map((t, i) => ({ letter: letter(i), ...t, legLoad: trainingLegLoad(t, templatesById) })) };
}

// Opgeslagen training in de vorm die syncExerciseTemplates leest.
const templateSource = plan => (plan?.trainings || []).map(t => ({ exercises: t.exercises.map(ex => ({ exercise_template_id: ex.templateId })) }));

module.exports = { MUSCLES, trainingFromRoutine, parseStrengthPlan, refreshFromRoutines, trainingLegLoad, strengthPlanView, templateSource };
