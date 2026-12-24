'use strict';

// KR6: krachtschema van PeakForm als routines in Hevy, alleen na een klik van de
// gebruiker (POST /api/strength-plan/hevy). Zonder keuze in de aanroep (KR5) komen
// de routines uit het weekplan, dus met dezelfde oefeningen en sets als op het
// scherm, ook in een lichtere week. Per training één routine; de koppeling
// staat in settings.strengthHevy.routines[training-id]:
//   { routineId, title, fingerprint, syncedAt }, of { pending } zolang onbekend is
//   of een aanmaak bij Hevy is aangekomen.
// Alleen een routine die PeakForm zelf aanmaakte wordt bijgewerkt. Hevy kent geen
// verwijderen via de API, dus een dubbele routine kan alleen de gebruiker opruimen.
// Officiële beschrijving: https://developers.hevy.com/openapi.json.

const library = require('./strengthLibrary');
const { strengthChoice, strengthStand } = require('./strengthWeek');

const API = 'https://api.hevyapp.com/v1';
const TIMEOUT = 15000;
const PENDING_WINDOW_MS = 5 * 60000;

// PeakForm-oefening → Hevy-oefening. title is de naam in Hevy; variant betekent:
// Hevy kent deze uitvoering niet, dit is dezelfde beweging met ander materiaal (de
// waarde is de instructie voor de sporter, en er komt geen gewicht uit de historie).
// null: Hevy heeft niets passends. Id's en titels gecontroleerd op 2026-12-24 tegen
// twee openbare lijsten, niet tegen een echt account; bij het klaarzetten haalt
// PeakForm elke oefening op en meldt wat Hevy niet kent.
const HEVY_EXERCISES = {
  'K-SQUAT': { id: 'D04AC939', title: 'Squat (Barbell)' },
  'K-LEGPRESS': { id: 'C7973E0E', title: 'Leg Press (Machine)' },
  'K-GOBLET': { id: '3D0C7C75', title: 'Goblet Squat' },
  'K-BULG': { id: 'B5D3A742', title: 'Bulgarian Split Squat' },
  'K-SPLIT': { id: '20C1A3CB', title: 'Split Squat (Dumbbell)' },
  'K-LEGEXT': { id: '75A4F6C4', title: 'Leg Extension (Machine)' },
  'K-SPLITBW': { id: '20C1A3CB', title: 'Split Squat (Dumbbell)', variant: 'Doe deze zonder dumbbells.' },
  'K-STEPUP': { id: '128A2381', title: 'Step Up' },
  'K-STEPUPDB': { id: 'BF6ECE89', title: 'Dumbbell Step Up' },
  'K-SQUATBW': { id: '9694DA61', title: 'Squat (Bodyweight)' },
  'K-BULGBW': { id: 'B5D3A742', title: 'Bulgarian Split Squat', variant: 'Doe deze zonder gewicht.' },
  'K-RDL': { id: '2B4B7310', title: 'Romanian Deadlift (Barbell)' },
  'K-RDLDB': { id: '72CFFAD5', title: 'Romanian Deadlift (Dumbbell)' },
  'K-HIPT': { id: 'D57C2EC7', title: 'Hip Thrust (Barbell)' },
  'K-HIPTM': { id: '68CE0B9B', title: 'Hip Thrust (Machine)' },
  'K-HIPTDB': { id: 'D57C2EC7', title: 'Hip Thrust (Barbell)', variant: 'Doe deze met een dumbbell in plaats van een stang.' },
  'K-RDL1DB': { id: '937292AB', title: 'Single Leg Romanian Deadlift (Dumbbell)' },
  'K-LEGCURL': { id: '11A123F3', title: 'Seated Leg Curl (Machine)' },
  'K-BRIDGE1': { id: 'CBC0D834', title: 'Single Leg Glute Bridge' },
  'K-RDL1BW': { id: '937292AB', title: 'Single Leg Romanian Deadlift (Dumbbell)', variant: 'Doe deze zonder dumbbells.' },
  'K-BRIDGE': { id: 'CDA23948', title: 'Glute Bridge' },
  'K-SLIDE': null,
  'K-BENCH': { id: '79D0BB3A', title: 'Bench Press (Barbell)' },
  'K-BENCHDB': { id: '3601968B', title: 'Bench Press (Dumbbell)' },
  'K-INCLDB': { id: '07B38369', title: 'Incline Bench Press (Dumbbell)' },
  'K-CHESTM': { id: '7EB3F7C3', title: 'Chest Press (Machine)' },
  'K-OHP': { id: '7B8D84E8', title: 'Overhead Press (Barbell)' },
  'K-SHPDB': { id: '878CD1D0', title: 'Shoulder Press (Dumbbell)' },
  'K-LATR': { id: '422B08F1', title: 'Lateral Raise (Dumbbell)' },
  'K-FLOORDB': { id: '756EE329', title: 'Floor Press (Dumbbell)' },
  'K-PUSHUP': { id: '392887AA', title: 'Push Up' },
  'K-PIKE': { id: '0EFE8162', title: 'Pike Pushup' },
  'K-PUSHCL': { id: '6575F52D', title: 'Diamond Push Up' },
  'K-ROWBB': { id: '55E6546F', title: 'Bent Over Row (Barbell)' },
  'K-ROWCB': { id: '0393F233', title: 'Seated Cable Row - V Grip (Cable)' },
  'K-PULLD': { id: '6A6C31A5', title: 'Lat Pulldown (Cable)' },
  'K-ROWDB': { id: 'F1E57334', title: 'Dumbbell Row' },
  'K-ROW2DB': { id: '23E92538', title: 'Bent Over Row (Dumbbell)' },
  'K-PULLOV': { id: '67280085', title: 'Pullover (Dumbbell)' },
  'K-FACEP': { id: 'BE640BA0', title: 'Face Pull' },
  'K-REVFLY': { id: 'E5988A0A', title: 'Rear Delt Reverse Fly (Dumbbell)' },
  'K-INVROW': { id: '425805F4', title: 'Inverted Row' },
  'K-PACK': { id: '23E92538', title: 'Bent Over Row (Dumbbell)', variant: 'Doe deze met een gevulde rugzak.' },
  'K-ANGEL': null,
  'K-DEADB': { id: 'D8911FC4', title: 'Dead Bug' },
  'K-BIRDD': { id: 'BD0AD077', title: 'Bird Dog' },
  'K-LEGR': { id: '09C9F635', title: 'Lying Leg Raise' },
  'K-CRUNCH': { id: '23A48484', title: 'Cable Crunch' },
};

// ─── Puur: schema → routine ──────────────────────────────────────────────────

const text = v => (typeof v === 'string' ? v.trim() : '');
const nameOf = ex => library.libraryExercise(ex.exerciseId).naam;

// Schema van deze week voor één gebruiker, met de stand uit zijn Hevy-historie.
function planForUser(choice, workouts, today) {
  const { goal, equipment, level, sessions, minutes, withEndurance, phase, age, swaps } = choice;
  const state = library.strengthState((workouts || []).map(w => w.start_time).filter(Boolean), today, level || null);
  const input = Object.fromEntries(Object.entries({ goal, equipment, sessions, minutes, withEndurance, phase, age, swaps,
    level: state.level, weekIndex: state.weekIndex, gapDays: state.gapDays }).filter(([, v]) => v != null));
  const built = library.buildStrengthPlan(input);
  // Een routine staat vast, maar de zesde oefening kan per week wisselen (KRA-24).
  // De routine krijgt die van deze week; de opmerking noemt wat er daarna komt.
  const later = [1, 2, 3].map(i => library.buildStrengthPlan({ ...input, weekIndex: state.weekIndex + i }).plan.trainings);
  const trainings = built.plan.trainings.map(t => ({ ...t, exercises: t.exercises.map((ex, j) => {
    const next = later.map(week => week.find(o => o.id === t.id)?.exercises[j]).filter(Boolean).map(nameOf);
    return { ...ex, next: [...new Set(next)].filter(n => n !== nameOf(ex)) };
  }) }));
  return { trainings, stage: built.stage, state, lightLoad: built.lightLoad };
}

const ROTATES_FROM = 6; // vanaf zes oefeningen kan de laatste bijoefening per week wisselen (canon:KRA-24)
const mondayOf = iso => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d.toISOString().slice(0, 10); };

// De PeakForm-trainingen uit het weekplan: de eerste week met een training vanaf
// vandaag, elke training één keer. null als er niets gepland staat.
function planFromWeek({ settings, weekPlan, workouts, today }) {
  const planned = Object.entries(weekPlan || {}).sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([date, list]) => (Array.isArray(list) ? list : []).filter(s => s?.strengthSource === 'peakform' && s.exercises?.length).map(s => ({ date, s })));
  const next = planned.find(p => p.date >= today && !p.s.missed);
  if (!next) return null;
  const monday = mondayOf(next.date);
  const week = planned.filter(p => mondayOf(p.date) === monday);
  const { state } = strengthStand({ settings, weekPlan, hevyWorkouts: workouts, today, asOf: monday > today ? monday : today });
  const stage = library.strengthStage(state), { equipment } = strengthChoice(settings);
  const trainings = [...new Map(week.map(({ s }) => [s.strengthTrainingId, s])).values()].map(s => ({ id: s.strengthTrainingId,
    name: String(s.title || 'Kracht').replace(/^Kracht: /, ''), exercises: s.exercises, lighter: !!s.strengthLighter, rotates: s.exercises.length >= ROTATES_FROM }));
  return { trainings, stage, state, equipment, lightLoad: library.lightLoad(equipment, stage) };
}

// Eerdere trainingen van één Hevy-oefening, oudste eerst, voor nextStrengthTarget.
function exerciseHistory(workouts, templateId) {
  return (workouts || []).map(w => ({ date: w.start_time,
    sets: (w.exercises || []).filter(e => e.exercise_template_id === templateId).flatMap(e => e.sets || [])
      .map(s => ({ type: s.type, reps: s.reps, weightKg: s.weight_kg, rpe: s.rpe })) }))
    .filter(h => h.date && h.sets.length).sort((a, b) => (a.date < b.date ? -1 : 1));
}

// RPE 8 is twee herhalingen over, RPE 8,5 een of twee.
function repsLeft(rpe) {
  const left = 10 - rpe;
  if (!Number.isInteger(left)) return `${Math.floor(left)} of ${Math.ceil(left)} herhalingen`;
  return `${left} ${left === 1 ? 'herhaling' : 'herhalingen'}`;
}

function exerciseNote(ex, hevy) {
  return [
    hevy.variant && `${nameOf(ex)}. ${hevy.variant}`,
    library.libraryExercise(ex.exerciseId).uitvoering,
    `Stop als je nog ${repsLeft(ex.sets[0].rpe)} over hebt.`,
    ex.next?.length && `Deze oefening wisselt per week, hierna: ${ex.next.join(', ')}. Werk de routine bij vanuit PeakForm.`,
  ].filter(Boolean).join(' ');
}

// → { routine, missing, variants }. templatesById: wat Hevy over de oefeningen
// teruggaf; een oefening die daar niet in staat, bestaat niet in Hevy.
function routineFor(training, { templatesById, workouts = [], equipment, stage, state, lightLoad = null }) {
  const missing = [], variants = [];
  const exercises = [];
  for (const ex of training.exercises) {
    const hevy = HEVY_EXERCISES[ex.exerciseId];
    const tpl = hevy && templatesById[hevy.id];
    const item = { training: training.name, exerciseId: ex.exerciseId, name: nameOf(ex) };
    if (!tpl) { missing.push({ ...item, reason: 'Deze oefening bestaat niet in Hevy.' }); continue; }
    if (/duration|distance/.test(tpl.type || '')) { missing.push({ ...item, reason: 'Hevy telt deze oefening niet in herhalingen.' }); continue; }
    if (hevy.variant) variants.push({ ...item, hevyTitle: tpl.title || hevy.title });
    const target = hevy.variant || equipment === 'lichaamsgewicht' ? null
      : library.nextStrengthTarget(exerciseHistory(workouts, hevy.id), ex.sets[0],
        { level: state.level, stage, gapDays: state.gapDays, blockStart: state.blockStart });
    // Lichtere week: hetzelfde gewicht, dus nu geen stap erbij. canon:KRA-20, canon:KRA-21
    const weight = !target ? null : training.lighter && target.weightKg != null ? target.previous.weightKg : target.weightKg;
    exercises.push({
      exercise_template_id: hevy.id,
      superset_id: null,
      notes: exerciseNote(ex, hevy),
      // Hevy weigert rep_range: null; het veld gaat alleen mee als er een bereik is.
      sets: ex.sets.map(s => ({ type: s.type, weight_kg: weight,
        ...(s.repsMax > s.reps ? { reps: null, rep_range: { start: s.reps, end: s.repsMax } } : { reps: s.reps }) })),
    });
  }
  const notes = ['Schema van PeakForm.',
    training.lighter && `Lichtere week: minder sets${equipment === 'lichaamsgewicht' ? '' : ' op hetzelfde gewicht'}. Zet de routine volgende week opnieuw klaar vanuit PeakForm.`,
    training.rotates && !training.lighter && 'Eén oefening kan per week wisselen. Zet de routine opnieuw klaar als je nieuwe week er staat.',
    lightLoad && `Zijn je dumbbells te licht? Doe dan ${lightLoad.reps} tot ${lightLoad.repsMax} herhalingen, tot je nog ${repsLeft(lightLoad.rpe)} over hebt.`,
    missing.length && `Niet in Hevy, doe zelf: ${missing.map(m => m.name).join(', ')}.`].filter(Boolean).join(' ');
  return { routine: { title: `PeakForm: ${training.name}`, notes, exercises }, missing, variants };
}

// Kenmerk van een routine om te zien of de gebruiker hem in Hevy aanpaste. Gewicht
// en herhalingen tellen niet mee: die kan Hevy na een training zelf bijwerken.
function fingerprint(routine) {
  return JSON.stringify([text(routine.title), (routine.exercises || []).map(ex => [ex.exercise_template_id, ex.superset_id ?? null,
    text(ex.notes), (ex.sets || []).map(s => [s.type, s.rep_range?.start ?? null, s.rep_range?.end ?? null])])]);
}

const templateIds = routine => (routine.exercises || []).map(ex => ex.exercise_template_id).join();

// Is een eerdere aanmaak zonder antwoord toch aangekomen? Alleen een routine met
// dezelfde titel en oefeningen, gemaakt rond dat moment, telt als die van PeakForm.
function findPending(pending, routines, knownIds) {
  return routines.find(r => !knownIds.has(String(r.id)) && text(r.title) === pending.title && templateIds(r) === pending.templates
    && Math.abs(Date.parse(r.created_at) - Date.parse(pending.at)) <= PENDING_WINDOW_MS) || null;
}

// ─── Klaarzetten ─────────────────────────────────────────────────────────────

class HevyError extends Error {
  constructor(message, status = 502, uncertain = false) { super(message); this.status = status; this.uncertain = uncertain; }
}

function hevyError(e) {
  const status = e.response?.status;
  if (status === 403 && e.response.data?.error === 'routine-limit-exceeded') return new HevyError('Je hebt in Hevy het maximale aantal routines bereikt', 409);
  if (status === 401 || status === 403) return new HevyError('Hevy weigert de sleutel (Instellingen, Koppelingen)');
  if (status === 429) return new HevyError('Hevy is even te druk, probeer het over vijf minuten opnieuw', 429);
  if (status >= 400 && status < 500) return new HevyError('Hevy weigert de routine: ' + (text(e.response.data?.error) || `status ${status}`));
  return new HevyError('Hevy is niet bereikbaar: ' + e.message, 502, true); // kan toch aangekomen zijn
}

// http: axios. db: { getUserById, saveUserSetting, getHevyWorkouts, getExerciseTemplates, upsertExerciseTemplate }.
// getSecret(userId) → Hevy-sleutel of null. listRoutines(userId) → alle routines van de gebruiker.
function createHevyRoutines({ http, db, getSecret, listRoutines, now = () => new Date() }) {
  // Eén klik tegelijk per gebruiker: een dubbelklik wacht op de eerste en werkt dan bij.
  const busy = new Map();
  function send(userId, choice, opts) {
    const key = String(userId);
    const run = (busy.get(key) || Promise.resolve()).then(() => sendNow(userId, choice, opts));
    const tail = run.catch(() => {});
    busy.set(key, tail);
    tail.then(() => { if (busy.get(key) === tail) busy.delete(key); });
    return run;
  }

  async function loadTemplates(userId, ids, headers) {
    const templates = await db.getExerciseTemplates(userId);
    for (const id of ids.filter(i => !templates[i])) {
      try {
        const { data } = await http.get(`${API}/exercise_templates/${id}`, { headers, timeout: TIMEOUT });
        await db.upsertExerciseTemplate(userId, data);
        templates[id] = { title: data.title, type: data.type };
      } catch (e) {
        if (e.response?.status !== 404) throw e.response || e.request || e.code ? hevyError(e) : e;
      }
    }
    return templates;
  }

  async function sendNow(userId, choice, { overwrite = false } = {}) {
    const secret = await getSecret(userId);
    if (!secret) throw new HevyError('Hevy niet gekoppeld (Instellingen, Koppelingen)', 400);
    const headers = { 'api-key': secret };
    const workouts = await db.getHevyWorkouts(userId);
    const today = now().toISOString().slice(0, 10);
    let plan;
    try {
      if (choice && Object.keys(choice).length) plan = { ...planForUser(choice, workouts, today), equipment: choice.equipment };
      else {
        const user = await db.getUserById(userId);
        plan = planFromWeek({ settings: user.settings || {}, weekPlan: user.week_plan, workouts, today });
        if (!plan) throw new HevyError('Er staat nog geen krachttraining van PeakForm in je week', 400);
      }
    }
    catch (e) {
      if (/^strengthLibrary: /.test(e.message)) throw new HevyError(e.message.replace('strengthLibrary: ', 'Schema: '), 400);
      throw e;
    }
    const wanted = plan.trainings.flatMap(t => t.exercises).map(ex => HEVY_EXERCISES[ex.exerciseId]?.id).filter(Boolean);
    const templatesById = await loadTemplates(userId, [...new Set(wanted)], headers);
    const built = plan.trainings.map(t => ({ training: t, ...routineFor(t, { ...plan, templatesById, workouts }) }));
    if (built.some(b => !b.routine.exercises.length)) throw new HevyError('Hevy kent geen enkele oefening van een training uit dit schema');

    const links = { ...((await db.getUserById(userId)).settings?.strengthHevy?.routines || {}) };
    const save = async (id, link) => {
      if (link) links[id] = link; else delete links[id];
      await db.saveUserSetting(userId, 'strengthHevy', { routines: links });
    };
    const knownIds = () => new Set(Object.values(links).map(l => l.routineId).filter(Boolean));
    const done = [];
    const result = () => ({ routines: done, missing: built.flatMap(b => b.missing), variants: built.flatMap(b => b.variants),
      // Hoort niet meer bij het schema; de API van Hevy kan niet verwijderen.
      leftover: Object.entries(links).filter(([id, l]) => l.routineId && !built.some(b => b.training.id === id))
        .map(([trainingId, l]) => ({ trainingId, routineId: l.routineId, title: l.title })) });

    const call = async fn => {
      try { return [].concat((await fn()).data?.routine)[0] || null; } // Hevy antwoordde eerder ook met een lijst
      catch (e) { throw hevyError(e); }
    };
    // Bestaat de gekoppelde routine nog? null als hij in Hevy verwijderd is.
    const fetchLinked = id => call(() => http.get(`${API}/routines/${id}`, { headers, timeout: TIMEOUT }).catch(e => {
      if (e.response?.status === 404) return { data: { routine: null } };
      throw e;
    }));
    const recover = async pending => {
      let routines;
      try { routines = await listRoutines(userId); } catch (e) { throw new HevyError(e.message); }
      return findPending(pending, routines || [], knownIds());
    };

    try {
      for (const { training, routine } of built) {
        const link = links[training.id];
        const saveLink = (routineId, written) => save(training.id, { routineId: String(routineId), title: routine.title,
          fingerprint: fingerprint(written?.exercises ? written : routine), syncedAt: now().toISOString() });
        const report = (routineId, status) => done.push({ trainingId: training.id, routineId: String(routineId), title: routine.title, status });

        let current = null, expected = link?.fingerprint;
        if (link?.routineId) current = await fetchLinked(link.routineId);
        else if (link?.pending) {
          current = await recover(link.pending);
          expected = link.pending.fingerprint;
        }
        if (current) {
          // Gelijk aan het nieuwe schema kan ook: een eerdere bijwerking zonder antwoord.
          if (!overwrite && ![expected, fingerprint(routine)].includes(fingerprint(current))) {
            // Koppeling vasthouden, zodat een volgende klik geen tweede routine maakt.
            if (!link.routineId) await save(training.id, { routineId: String(current.id), title: routine.title, fingerprint: expected, syncedAt: link.pending.at });
            report(current.id, 'aangepast_in_hevy');
            continue;
          }
          // Zonder folder_id blijft de routine in de map waar de gebruiker hem zette.
          const written = await call(() => http.put(`${API}/routines/${current.id}`, { routine }, { headers, timeout: TIMEOUT }));
          await saveLink(current.id, written);
          report(current.id, 'bijgewerkt');
          continue;
        }

        const pending = { at: now().toISOString(), title: routine.title, templates: templateIds(routine), fingerprint: fingerprint(routine) };
        await save(training.id, { pending });
        let written;
        try {
          written = await call(() => http.post(`${API}/routines`, { routine: { ...routine, folder_id: null } }, { headers, timeout: TIMEOUT }));
        } catch (e) {
          if (!e.uncertain) await save(training.id, null);
          throw e;
        }
        // De documentatie staat een leeg antwoord toe: dan het id opzoeken.
        if (!written?.id) written = await recover(pending);
        if (!written) throw new HevyError('Hevy bevestigde de routine niet, klik nog een keer');
        await saveLink(written.id, written);
        report(written.id, 'aangemaakt');
      }
    } catch (e) {
      if (e instanceof HevyError) e.result = result(); // wat al wel klaarstaat
      throw e;
    }
    return result();
  }

  return { send };
}

module.exports = { HEVY_EXERCISES, HevyError, planForUser, planFromWeek, routineFor, fingerprint, createHevyRoutines };
