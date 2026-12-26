'use strict';
// KR5: kracht in "Maak je plan" en daarna. Antwoorden naar settings, krachtdagen,
// uitleg, een andere oefening, en Hevy vanuit de geplande week.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const CANON = require('../canonConstants.generated');
const START = require('../strengthStart');
const WEEK = require('../strengthWeek');
const HEVY = require('../hevyRoutines');
const planStart = require('../planStart');
const library = require('../strengthLibrary');
const { parseWeekPattern } = require('../availability');
const K = require('../public/js/strength-plan');

const NU = '2026-07-15', MA = '2026-07-13';
const lees = (a, o = {}) => START.parseStrengthAnswer(a, { todayISO: NU, nowIso: NU + 'T10:00:00Z', ...o });
const pf = extra => ({ source: 'peakform', equipment: 'sportschool', experience: 'mid', ...extra });
const keuze = (a, o) => { const r = lees(a, o); assert.equal(r.error, undefined); return r.settings.strengthChoice; };
const plus = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

// Eén week zoals de planner hem opslaat.
function week(settings, { goal = 'base', lighter = false, level = 'intermediate', minutes = 60, today = NU, start = MA } = {}) {
  const c = WEEK.strengthChoice(settings);
  const { trainings } = library.buildStrengthPlan({ goal, equipment: c.equipment, level, sessions: 2, minutes, withEndurance: true, swaps: c.swaps, lighter }).plan;
  return Object.fromEntries(trainings.map((t, i) => [plus(start, 2 + i * 2), [{ type: 'strength', source: 'planner', strengthSource: 'peakform', strengthTrainingId: t.id,
    title: 'Kracht: ' + t.name, duration: minutes, exercises: t.exercises, ...(lighter ? { strengthLighter: { setFraction: CANON.STRENGTH_DELOAD_SET_FRACTION, rpeDrop: 1, rule: 'KRA-20' } } : {}) }]]));
}

describe('krachtvragen naar settings', () => {
  test('ervaring volgt de grenzen van canon:KRA-12, en telt niet met historie in Hevy', () => {
    assert.deepEqual(['new', 'mid', 'long'].map(experience => keuze(pf({ experience })).level), ['novice', 'intermediate', 'advanced']);
    assert.equal(keuze(pf({ pause: 'long' }), { history: true }).level, null);
    assert.equal(keuze(pf({ pause: 'long' }), { history: true }).pause, null);
    assert.equal(keuze(pf(), { withEndurance: false }).enduranceSessions, 0);
  });
  test('ontbrekende of onbekende antwoorden geven een fout', () => {
    for (const a of [null, {}, pf({ equipment: 'garage' }), pf({ experience: null }), pf({ pause: 'ooit' }), { source: 'eigen', trainings: [] }, { source: 'eigen' }]) assert.ok(lees(a).error, JSON.stringify(a));
  });
  test('een pauze geeft de herstart uit canon:KRA-19, zeer lang weg is weer beginner', () => {
    const stage = pause => { const { state } = WEEK.strengthStand({ settings: { strengthChoice: keuze(pf({ pause })) }, weekPlan: {}, hevyWorkouts: [], today: NU, asOf: NU }); return library.strengthStage(state); };
    assert.deepEqual([null, 'short', 'long', 'reset'].map(stage), ['normal', 'restart_short', 'restart_long', 'novice_start']);
  });
  test('een vervanger moet dezelfde beweging zijn', () => {
    const alt = library.alternativeExercises('K-SQUAT', { equipment: 'sportschool', level: 'intermediate' })[0].id;
    assert.deepEqual(keuze(pf({ swaps: { 'K-SQUAT': alt, 'K-BENCH': 'K-SQUAT', 'K-ONZIN': alt } })).swaps, { 'K-SQUAT': alt });
  });
  test('eigen schema: bekende Nederlandse namen krijgen hun spiergroep, de rest wordt gevraagd', () => {
    const { exercises } = K.leesOefeningen('Bankdrukken 4 x 8\nZercher ding 3 x 8');
    const { settings } = lees({ source: 'eigen', trainings: [{ name: 'A', exercises }] });
    assert.equal(settings.strengthPlan.trainings[0].exercises[0].muscle, 'chest');
    assert.deepEqual(START.unknownExercises(settings.strengthPlan, {}), ['Zercher ding']);
    exercises[1].muscle = 'quadriceps';
    assert.deepEqual(START.unknownExercises(lees({ source: 'eigen', trainings: [{ name: 'A', exercises }] }).settings.strengthPlan, {}), []);
  });
  test('kracht als hoofddoel zet het doel en bewaart de duursport ernaast', () => {
    const r = planStart.parsePlanAnswers({ mainSport: 'strength', goalType: 'hypertrophy', endurance: ['cycling'] }, NU);
    assert.deepEqual(r, { settings: { mainSport: 'cycling', intensity: null }, goals: { mode: 'hypertrophy' } });
    assert.ok(!('mainSport' in planStart.parsePlanAnswers({ mainSport: 'strength', goalType: 'strength' }, NU).settings));
    for (const a of [{ mainSport: 'strength', goalType: 'fit' }, { mainSport: 'running', goalType: 'strength' }, { mainSport: 'strength', goalType: 'strength', endurance: ['zwemmen'] }]) assert.ok(planStart.parsePlanAnswers(a, NU).error);
  });
});

describe('opgegeven pauze in strengthStand', () => {
  const stand = (pause, hevyWorkouts = [], weekPlan = {}, asOf = NU) => WEEK.strengthStand({ settings: { strengthChoice: { source: 'peakform', equipment: 'sportschool', level: 'intermediate', pause } }, weekPlan, hevyWorkouts, today: NU, asOf }).state;
  const kort = { date: NU, gapDays: CANON.STRENGTH_RESTART_GAP_DAYS };
  test('telt alleen zonder krachttrainingen in Hevy', () => {
    assert.equal(stand(kort).gapDays, CANON.STRENGTH_RESTART_GAP_DAYS);
    const hevy = [1, 4, 8].map(n => ({ start_time: plus(NU, -n) + 'T18:00:00Z' }));
    assert.deepEqual(stand(kort, hevy), stand(null, hevy));
  });
  test('onder de grens of ongeldig: geen pauze', () => {
    for (const p of [{ date: NU, gapDays: CANON.STRENGTH_RESTART_GAP_DAYS - 1 }, { date: 'x', gapDays: 60 }, 'lang']) assert.deepEqual(stand(p), stand(null));
  });
  test('na de korte herstart is de week weer gewoon', () => {
    const plan = { [plus(NU, 1)]: [{ type: 'strength' }], [plus(NU, 4)]: [{ type: 'strength' }] };
    assert.equal(library.strengthStage(stand(kort, [], plan, plus(NU, 7 * CANON.STRENGTH_RESTART.short.weeks + 1))), 'normal');
  });
});

describe('krachtdagen in de week', () => {
  const vak = (day, minutes = 60, m = 'running') => ({ day, minutes, modalities: [m], time_of_day: null });
  const kracht = l => l.filter(s => s.modalities[0] === 'strength');
  const geldig = l => assert.equal(parseWeekPattern(l, MA).error, undefined);
  test('naast duur op vrije dagen, weg van de lange training', () => {
    const w = START.addStrengthDays([vak('tuesday'), vak('thursday'), vak('sunday', 120)], { count: 2, goalFirst: false });
    geldig(w);
    assert.deepEqual(kracht(w).map(s => s.day), ['monday', 'wednesday']);
    assert.ok(kracht(w).every(s => s.minutes === CANON.STRENGTH_SESSION_MIN));
  });
  test('elke dag bezet: op dezelfde dag met zes uur ertussen, het hoofddoel eerst (canon:INT-05)', () => {
    const vol = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(d => vak(d));
    for (const goalFirst of [false, true]) {
      const w = START.addStrengthDays(vol, { count: 2, goalFirst });
      geldig(w);
      assert.equal(kracht(w).length, 2);
      for (const k of kracht(w)) {
        const ander = w.find(s => s.day === k.day && s !== k), uur = s => Number(s.time_of_day.slice(0, 2));
        assert.ok(Math.abs(uur(k) - uur(ander)) >= CANON.SAME_DAY_MIN_HOURS);
        assert.equal(uur(k) < uur(ander), goalFirst);
      }
    }
  });
  test('een week met krachtdagen blijft zoals hij is', () => {
    const w = [vak('monday', 45, 'strength'), vak('tuesday')];
    assert.equal(START.addStrengthDays(w, { count: 2 }), w);
  });
  test('als hoofddoel het aantal van het niveau, met hoogstens de duur uit canon:INT-15', () => {
    for (const level of ['novice', 'intermediate', 'advanced']) for (const sports of [[], ['running'], ['cycling', 'running']]) {
      const n = START.strengthDays('strength', level), w = START.goalWeek(sports, n, () => 45);
      geldig(w);
      assert.equal(kracht(w).length, CANON.STRENGTH_GOAL_SESSIONS[level]);
      assert.equal(w.length - n, sports.length ? CANON.STRENGTH_GOAL_ENDURANCE_SESSIONS : 0);
      assert.equal(new Set(w.map(s => s.day)).size, w.length);
    }
  });
});

describe('uitleg en een andere oefening', () => {
  const settings = extra => ({ strengthChoice: { ...keuze(pf(extra)), date: undefined } });
  const details = (s, days, extra = {}) => START.strengthDetails({ days, settings: s, weekPlan: days, hevyWorkouts: [], today: NU, asOf: NU, goal: 'base', ...extra });
  test('elke oefening heeft een naam en uitvoering; de herstart staat erbij met zijn canonmelding', () => {
    const s = settings({ pause: 'long' }), days = week(s), d = details(s, days);
    for (const e of Object.values(days).flat().flatMap(x => x.exercises)) assert.ok(d.exercises[e.exerciseId].naam && d.exercises[e.exerciseId].uitvoering);
    assert.equal(d.start.loadFraction, CANON.STRENGTH_RESTART.long.loadFraction);
    assert.equal(d.notices.find(n => n.rule === 'KRA-19').text, CANON.CANON_REGELS['KRA-19'].atleetmelding.tekst);
    assert.ok(d.notices.find(n => n.rule === 'KRA-19').main);
  });
  test('zonder materiaal hoort de melding van canon:KRA-23 erbij', () => {
    const s = settings({ equipment: 'lichaamsgewicht' });
    assert.ok(details(s, week(s)).notices.some(n => n.rule === 'KRA-23' && n.main));
  });
  test('zonder materiaal vraagt geen enkele uitleg om een gewicht te kiezen', () => {
    for (const extra of [{ experience: 'new' }, { pause: 'short' }, { pause: 'long' }]) {
      const s = settings({ equipment: 'lichaamsgewicht', ...extra }), d = details(s, week(s, { level: s.strengthChoice.level }));
      const tekst = JSON.stringify([d.notices.filter(n => n.rule !== 'KRA-23'), d.course]);
      assert.doesNotMatch(tekst, /Kies een gewicht|hetzelfde gewicht|van je gewicht/);
      if (extra.experience) assert.match(d.notices.find(n => n.rule === 'KRA-18').text, /^De eerste weken voelen bewust licht/);
    }
    const s = settings({ experience: 'new' });
    assert.equal(details(s, week(s, { level: 'novice' })).notices.find(n => n.rule === 'KRA-18').text, CANON.CANON_REGELS['KRA-18'].atleetmelding.tekst);
  });
  test('wisselen geldt voor open trainingen, houdt de sets en is terug te draaien', () => {
    const s = settings(), days = week(s), van = Object.values(days)[0][0].exercises[0].exerciseId;
    const gedaan = { ...days, [plus(MA, 0)]: [{ ...Object.values(days)[0][0] }] };
    const naar = details(s, days).exercises[van].opties.find(o => !Object.values(days)[0][0].exercises.some(e => e.exerciseId === o.id)).id;
    const r = START.swapExercise({ settings: s, weekPlan: gedaan, from: van, to: naar, today: NU, level: 'intermediate' });
    assert.equal(r.strengthChoice.swaps[van], naar);
    assert.equal(r.weekPlan[plus(MA, 0)], gedaan[plus(MA, 0)]);
    const nieuw = r.weekPlan[plus(MA, 2)][0];
    assert.equal(nieuw.exercises[0].exerciseId, naar);
    assert.deepEqual(nieuw.exercises[0].sets, days[plus(MA, 2)][0].exercises[0].sets);
    assert.ok(Number.isFinite(nieuw.legScore));
    const terug = START.swapExercise({ settings: { strengthChoice: r.strengthChoice }, weekPlan: r.weekPlan, from: naar, to: van, today: NU, level: 'intermediate' });
    assert.deepEqual(terug.strengthChoice.swaps, {});
    assert.ok(START.swapExercise({ settings: s, weekPlan: days, from: van, to: 'K-BENCH', today: NU, level: 'intermediate' }).error);
  });
});

describe('Hevy vanuit de geplande week', () => {
  const s = { strengthChoice: keuze(pf()) };
  const templates = Object.fromEntries(Object.values(HEVY.HEVY_EXERCISES).filter(Boolean).map(e => [e.id, { title: e.title, type: 'weight_reps' }]));
  // Vorige keer de bovenkant van het bereik, twee keer op rij: normaal komt er gewicht bij.
  const squat = [10, 7, 3].map(n => ({ start_time: plus(NU, -n) + 'T18:00:00Z', exercises: [{ exercise_template_id: HEVY.HEVY_EXERCISES['K-SQUAT'].id, sets: [{ type: 'normal', reps: CANON.STRENGTH_REP_RANGE[1], weight_kg: 100, rpe: 7 }] }] }));
  const routines = lighter => { const p = HEVY.planFromWeek({ settings: s, weekPlan: week(s, { lighter }), workouts: squat, today: NU }); return p.trainings.map(t => HEVY.routineFor(t, { ...p, templatesById: templates, workouts: squat }).routine); };
  test('dezelfde oefeningen en sets als op het scherm', () => {
    const w = Object.values(week(s)).flat();
    assert.deepEqual(routines(false).map(r => r.exercises.map(e => e.sets.length)), w.map(x => x.exercises.map(e => e.sets.length)));
    assert.ok(routines(false).every(r => !/Lichtere week/.test(r.notes)));
  });
  test('lichtere week: minder sets op hetzelfde gewicht (canon:KRA-20)', () => {
    const gewoon = routines(false)[0], licht = routines(true)[0];
    const kg = r => r.exercises.find(e => e.exercise_template_id === HEVY.HEVY_EXERCISES['K-SQUAT'].id).sets[0].weight_kg;
    const sets = r => r.exercises.reduce((n, e) => n + e.sets.length, 0);
    assert.ok(kg(gewoon) > 100); assert.equal(kg(licht), 100);
    assert.ok(sets(licht) <= sets(gewoon) * 0.67);
    assert.match(licht.notes, /Lichtere week/);
  });
  test('zonder geplande PeakForm-training is er niets te sturen', () => {
    assert.equal(HEVY.planFromWeek({ settings: s, weekPlan: { [NU]: [{ type: 'strength', strengthSource: 'eigen' }] }, workouts: [], today: NU }), null);
  });
});

describe('vragen op het scherm', () => {
  const ctx = { known: false, hevy: false, limits: { levelMonths: { intermediate: 6, advanced: 24 }, pauseWeeks: { short: 3, long: 8 }, resetMonths: 8 } };
  const tik = (k, kr, waarde) => K.klik(k, { dataset: { kr, waarde } }), open = k => (K.html(k, ctx).match(/class="pm-opts/g) || []).length;
  test('steeds hoogstens één open vraag; een beantwoorde vraag klapt weer open met een tik', () => {
    const k = K.leeg();
    for (const [v, w] of [['bron', 'peakform'], ['mat', 'dumbbells'], ['erv', 'mid']]) { assert.equal(open(k), 1); assert.equal(K.klaar(k, ctx), false); tik(k, v, w); }
    assert.equal(open(k), 0); assert.equal(K.klaar(k, ctx), true); assert.equal(K.antwoord(k, ctx).answer.pause, null);
    tik(k, 'open', 'uit'); assert.equal(open(k), 1);
    tik(k, 'uit', 'long'); assert.equal(open(k), 0); assert.equal(K.antwoord(k, ctx).answer.pause, 'long');
    tik(k, 'open', 'uit'); tik(k, 'uit', ''); assert.equal(K.antwoord(k, ctx).answer.pause, null);
  });
});

describe('zelf invullen', () => {
  test('regels worden oefeningen; niets wordt geraden', () => {
    const een = t => K.leesOefeningen(t).exercises[0];
    assert.deepEqual(een('Squat 3 x 6-8 72,5 kg'), { title: 'Squat', sets: Array(3).fill({ type: 'normal', reps: 6, repsMax: 8, weightKg: 72.5, seconds: null }) });
    assert.equal(een('Plank 3 x 45 s').sets[0].seconds, 45);
    assert.equal(een('Squat 1 x 5 100 kg + 3 x 8 80 kg').sets.length, 4);
    for (const t of ['', 'Squat', '3 x 8', 'Squat veel']) assert.ok(K.leesOefeningen(t).error, t);
  });
  test('tekst en oefeningen gaan zonder verlies heen en weer', () => {
    const t = 'Squat 1 x 5 100 kg + 3 x 8 80 kg\nPlank 3 x 45 s\nRow 3 x 8-12';
    const { exercises } = K.leesOefeningen(t);
    assert.equal(K.naarTekst(exercises), t);
    assert.deepEqual(K.leesOefeningen(K.naarTekst(exercises)).exercises, exercises);
  });
});
