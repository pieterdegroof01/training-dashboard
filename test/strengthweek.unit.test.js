'use strict';
// KR2: kracht in de week volgens de krachtcanon (domeinen INT en KRA), van het
// gekozen aantal tot de plaatsing in planner.solveWeek.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const CANON = require('../canonConstants.generated');
const engine = require('../engine');
const { solveWeek, buildMacrocycle, goalsToGoalSet, applyFixedSessions, normalizeFixedSessions } = require('../planner');
const { planWeek } = require('../planWeek');
const { planDiagnostics } = require('../planOverview');
const W = require('../strengthWeek');
const { slot, mesoRow, planParams, runProfile } = require('./helpers');

const MONDAY = '2026-07-13';
const NOW = Date.UTC(2026, 6, 13);
const HOUR = 3600000;
const d = n => new Date(Date.parse(MONDAY + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const vak = (n, hour, minutes, ...modalities) => slot({ date: d(n), hour, minutes, modalities });
const OCHTEND = '08:00', MIDDAG = '14:00', AVOND = '20:00';
const PF = { strengthChoice: { source: 'peakform', equipment: 'sportschool', level: 'intermediate' } };

const state = (settings = {}, extra = {}) => ({ ftp: 250, thresholdPace: 300, runBaseline: null, runAcwr: null,
  runProfile: runProfile(MONDAY, [60, 45, 45]), settings, ...extra });
const duur = o => mesoRow({ dominant_type: 'ftp', running_sessions: 2, running_minutes_cap: 120, ...o });
const krachtdoel = o => mesoRow({ dominant_type: 'strength', dominant_modality: 'strength', strength_sessions: 3, endurance_sessions: 2,
  running_sessions: 2, running_minutes_cap: 120, ...o });
const plan = (row, slots, settings, { existing = {}, extra = {}, nowMs = NOW } = {}) => solveWeek(row, slots, state(settings, extra), existing, planParams(), nowMs);
const sessies = (r, type) => Object.entries(r.sessions).flatMap(([date, l]) => l.map(s => ({ date, ...s,
  ms: Date.parse(`${date}T${s.timeOfDay || AVOND}:00Z`) }))).filter(s => !type || s.type === type).sort((a, b) => a.ms - b.ms);
const kracht = r => sessies(r, 'strength');
const heeft = (r, kind) => r.diagnostics.constraints.some(c => c.kind === kind);
const isZwaar = s => engine.isPlannedLegsSession(s, []) || (s.legScore == null && s.split !== 'upper');

const eigen = (...names) => ({ updatedAt: null, trainings: names.map((name, i) => ({ id: `eigen-${i + 1}`, name, source: 'eigen',
  exercises: [{ title: 'Oefening', muscle: name === 'Armen' ? 'biceps' : 'quadriceps', sets: Array(4).fill({ type: 'normal', reps: 8 }) },
    { title: 'Roeien', muscle: 'lats', sets: Array(4).fill({ type: 'normal', reps: 8 }) }] })) });

describe('INT-05: kracht en duur op één dag', () => {
  for (const [naam, sport] of [['fietsen', 'cycling'], ['lopen', 'running']]) {
    test(`ochtend kracht en middag ${naam}: beide staan in de week, 6 uur uit elkaar`, () => {
      const r = plan(duur({ strength_sessions: 1 }), [vak(1, OCHTEND, 60, 'strength'), vak(1, MIDDAG, 60, sport), vak(5, OCHTEND, 120, sport)]);
      assert.deepEqual(r.sessions[d(1)].map(s => s.type).sort(), [sport, 'strength'].sort());
    });
  }

  test('minder dan 6 uur ertussen: de duurtraining blijft rustig, ook na bovenlichaam', () => {
    const vakken = u => [vak(1, OCHTEND, 60, 'strength'), vak(1, u, 60, 'cycling'), vak(5, OCHTEND, 120, 'cycling')];
    const bestaand = { [d(1)]: [{ type: 'strength', split: 'upper', timeOfDay: OCHTEND, duration: 60 }] };
    const row = duur({ strength_sessions: 1 });
    assert.equal(plan(row, vakken('12:00'), {}, { existing: bestaand }).diagnostics.zoneCeilings[d(1)], 2);
    assert.equal(plan(row, vakken(MIDDAG), {}, { existing: bestaand }).diagnostics.zoneCeilings[d(1)], 5);
    assert.equal(CANON.SAME_DAY_MIN_HOURS, 6);
  });

  test('het hoofddoel gaat voor: bij een duurdoel kracht na de rit, bij een krachtdoel ervoor', () => {
    const dag = [vak(1, OCHTEND, 60, 'strength'), vak(1, MIDDAG, 60, 'cycling'), vak(1, AVOND, 60, 'strength'), vak(5, OCHTEND, 120, 'cycling')];
    const bestaand = { [d(3)]: [{ type: 'strength', split: 'upper', timeOfDay: OCHTEND }] };
    assert.equal(kracht(plan(duur({ strength_sessions: 1 }), dag))[0].timeOfDay, AVOND);
    assert.equal(kracht(plan(krachtdoel({ strength_sessions: 2 }), dag, {}, { existing: bestaand }))[0].timeOfDay, OCHTEND);
  });
});

test('INT-08: na benen zelfde plafond voor lopen: geen kwaliteitsloop in de Z2- en Z3-uren, wel rustig', () => {
  const ep = { sport: 'running', key: 'run_threshold', hit_types: ['threshold'], long_session: { share_of_week: 0.3, grows_to_event: false }, strength: null, flags: {}, event_work: null };
  const row = duur({ dominant_type: 'event', dominant_modality: 'running', event_profile: ep, strength_sessions: 0, running_sessions: 4, running_minutes_cap: 300 });
  const lopen = [1, 2, 3, 6].map(n => vak(n, OCHTEND, 75, 'running'));
  const extra = { runProfile: runProfile(MONDAY, [75, 60, 60, 60]) };
  // Matige beensessie maandagavond: dinsdagochtend Z2, woensdagochtend Z3, donderdagochtend vrij.
  const r = plan(row, lopen, {}, { extra, existing: { [d(0)]: [{ type: 'strength', split: 'full', timeOfDay: AVOND }] } });
  const hard = sessies(r, 'running').filter(s => s.runQuality);
  assert.ok(hard.length >= 1 && hard.every(s => s.date >= d(3)), JSON.stringify(hard.map(s => s.date)));
  assert.equal(r.diagnostics.zoneCeilings[d(1)] ?? 2, 2);
  assert.ok(sessies(r, 'running').some(s => s.date === d(1) && !s.runQuality), 'rustig lopen mag binnen de Z2-uren');
});

describe('INT-09: geen zware benen binnen 48 uur voor de lange sessie', () => {
  test('ook zonder lang wedstrijddoel: vrijdag krijgt een training zonder benen, donderdagochtend mag', () => {
    const week = [vak(1, AVOND, 60, 'cycling'), vak(4, OCHTEND, 60, 'strength'), vak(5, OCHTEND, 180, 'cycling')];
    assert.deepEqual(kracht(plan(duur({ strength_sessions: 1 }), week)).map(s => s.split), ['upper']);
    const eerder = [vak(1, AVOND, 60, 'cycling'), vak(3, OCHTEND, 60, 'strength'), vak(5, OCHTEND, 180, 'cycling')];
    assert.deepEqual(kracht(plan(duur({ strength_sessions: 1 }), eerder)).map(s => s.split), ['full']);
  });

  test('staan er al zware benen vast, dan gaat de lange rit naar een dag met frisse benen', () => {
    const r = plan(duur({ strength_sessions: 1 }), [vak(2, AVOND, 150, 'cycling'), vak(4, AVOND, 90, 'cycling'), vak(6, OCHTEND, 120, 'cycling')], {},
      { existing: { [d(1)]: [{ type: 'strength', split: 'legs', timeOfDay: AVOND }] } });
    const ritten = sessies(r, 'cycling');
    const zondag = ritten.find(s => s.date === d(6));
    assert.equal(zondag.sessionType, 'endurance');
    assert.ok(ritten.every(s => s.duration <= zondag.duration), 'woensdag heeft een langer vak maar geen langere rit');
  });

  test('een wedstrijd telt als lange sessie', () => {
    const event_days = { [d(6)]: { blocked: true, reason: 'c_event', maxZone: 5, race_tss: 100 } };
    const r = plan(duur({ strength_sessions: 1, event_days }), [vak(1, AVOND, 60, 'cycling'), vak(5, OCHTEND, 60, 'strength')]);
    assert.deepEqual(kracht(r).map(s => s.split), ['upper']);
  });
});

test('INT-11: naast duur 2 beensessies in de opbouw en 1 vanaf de piek', () => {
  const week = [vak(0, OCHTEND, 60, 'strength'), vak(2, OCHTEND, 60, 'strength'), vak(1, AVOND, 60, 'cycling'), vak(4, AVOND, 60, 'cycling'), vak(6, OCHTEND, 180, 'cycling')];
  const benen = phase => kracht(plan(duur({ phase, strength_sessions: 2 }), week)).filter(isZwaar).length;
  assert.equal(benen('build'), CANON.LEG_SESSIONS_BUILD);
  assert.equal(benen('peak'), CANON.LEG_SESSIONS_RACE);
  assert.equal(kracht(plan(duur({ phase: 'peak', strength_sessions: 2 }), week)).length, 2, 'het gekozen aantal blijft staan');
});

describe('INT-13: past niet alles', () => {
  test('duurdoel: kracht gaat terug naar 1, de lange en de harde rit blijven, met de melding van de canon', () => {
    // Twee krachtvakken delen een tijdvak met de enige harde rit en de lange rit.
    const week = [vak(1, AVOND, 75, 'cycling', 'strength'), vak(3, AVOND, 60, 'strength'), vak(6, OCHTEND, 180, 'cycling', 'strength')];
    const r = plan(duur({ strength_sessions: 2 }), week);
    assert.equal(kracht(r).length, 1);
    assert.equal(sessies(r, 'cycling').length, 2);
    const melding = planDiagnostics({ weekStart: MONDAY, diagnostics: r.diagnostics }, MONDAY).find(n => n.kind === 'strength_reduced');
    assert.equal(melding.text, CANON.CANON_REGELS['INT-13'].atleetmelding.tekst);
  });

  test('duurdoel: 0 krachttrainingen is de laatste stap en komt met een melding', () => {
    const r = plan(duur({ strength_sessions: 2 }), [vak(6, OCHTEND, 180, 'cycling', 'strength')]);
    assert.equal(kracht(r).length, 0);
    assert.deepEqual(r.diagnostics.constraints.find(c => c.kind === 'strength_reduced'), { kind: 'strength_reduced', date: null, placed: 0, wanted: 2 });
  });

  test('een vaste harde rit is de harde sessie van de week: kracht hoeft daar geen dag voor vrij te houden', () => {
    const vast = hard => applyFixedSessions({}, normalizeFixedSessions([{ day: 'saturday', modality: 'cycling', zone: 'Z3', duration: 150, time: '09:00', long: true, hard }]), MONDAY, MONDAY);
    const week = [vak(0, OCHTEND, 60, 'strength'), vak(2, OCHTEND, 60, 'strength'), vak(2, AVOND, 60, 'cycling')];
    const splits = hard => kracht(plan(duur({ strength_sessions: 2 }), week, {}, { existing: vast(hard) })).map(s => s.split);
    assert.deepEqual(splits(false), ['full', 'upper']);
    assert.deepEqual(splits(true), ['full', 'full']);
  });

  test('krachtdoel: kracht blijft staan en duur krijgt wat overblijft', () => {
    const r = plan(krachtdoel(), [0, 2, 4].map(n => vak(n, AVOND, 60, 'cycling', 'strength')));
    assert.equal(kracht(r).length, 3);
    assert.equal(sessies(r, 'cycling').length, 0);
  });
});

describe('INT-15: duur naast kracht als hoofddoel', () => {
  const week = [0, 1, 2, 3, 4, 5, 6].flatMap(n => [vak(n, OCHTEND, 60, 'strength'), vak(n, MIDDAG, 90, 'cycling', 'running')]);
  const hard = r => sessies(r).filter(s => s.runQuality || ['sweetspot', 'tempo', 'threshold', 'vo2max'].includes(s.sessionType)).length;
  for (const type of ['strength', 'hypertrophy']) {
    test(`${type}: 2 duursessies samen, hoogstens 1 hard`, () => {
      const r = plan(krachtdoel({ dominant_type: type }), week);
      assert.equal(sessies(r).filter(s => s.type !== 'strength').length, CANON.STRENGTH_GOAL_ENDURANCE_SESSIONS);
      assert.ok(hard(r) <= CANON.STRENGTH_GOAL_HARD_SESSIONS_MAX);
    });
  }

  test('de weekbelasting groeit niet', () => {
    const { rows } = engine.computeMacrocycle({ nowMs: NOW, ctl: 50, historyDays: 400, weeklyHours: 12, goalType: 'strength', params: { ...planParams() } });
    const week1 = rows.filter(r => !r.is_deload).map(r => r.endurance_tss_target);
    assert.ok(week1.length > 1 && week1.every(t => t <= week1[0]), week1.join());
  });

  test('meer rustige duur kan als de gebruiker dat kiest, en 0 is geen duur', () => {
    const settings = n => ({ strengthChoice: { source: 'eigen', enduranceSessions: n } });
    const row = n => W.sessionsForWeek({ dominant_type: 'strength', week_start: MONDAY, phase: 'build' }, { settings: settings(n) }).enduranceSessions;
    const vier = plan(krachtdoel({ endurance_sessions: row(4) }), week, settings(4));
    assert.equal(sessies(vier).filter(s => s.type !== 'strength').length, 4);
    assert.ok(hard(vier) <= 1);
    assert.equal(sessies(plan(krachtdoel({ endurance_sessions: row(0) }), week)).filter(s => s.type !== 'strength').length, 0);
  });

  test('wat er al staat telt mee', () => {
    const r = plan(krachtdoel(), week, {}, { existing: { [d(1)]: [{ type: 'cycling', timeOfDay: MIDDAG, duration: 60, targetTSS: 40 }] } });
    assert.equal(sessies(r).filter(s => s.type !== 'strength').length, 1);
  });
});

describe('KRA-13 en KRA-14: indeling, trekken valt niet meer weg', () => {
  const ruim = [0, 1, 2, 3, 4, 5, 6].map(n => vak(n, OCHTEND, 60, 'strength'));
  const splits = (row, settings) => kracht(plan(row, ruim, settings)).map(s => s.split).sort();
  test('KRA-13: naast duur 1 of 2 keer het hele lichaam, de derde bovenlichaam', () => {
    for (const [n, verwacht] of Object.entries(CANON.STRENGTH_SPLIT_SUPPORT)) {
      assert.deepEqual(splits(duur({ strength_sessions: Number(n) })), [...verwacht].sort(), n);
    }
  });
  test('KRA-14: krachtdoel zonder duur, 4 keer is boven en onder om en om', () => {
    for (const [n, verwacht] of Object.entries(CANON.STRENGTH_SPLIT_GOAL)) {
      assert.deepEqual(splits(krachtdoel({ strength_sessions: Number(n), endurance_sessions: 0 })), [...verwacht].sort(), n);
    }
    assert.deepEqual(kracht(plan(krachtdoel({ strength_sessions: 4, endurance_sessions: 0 }), ruim)).map(s => s.split), CANON.STRENGTH_SPLIT_GOAL[4]);
  });
  test('KRA-14: met duur ernaast is de derde training alleen bovenlichaam', () => {
    const r = plan(krachtdoel(), [...ruim, vak(1, MIDDAG, 60, 'cycling'), vak(5, MIDDAG, 60, 'cycling')]);
    assert.deepEqual(kracht(r).map(s => s.split).sort(), ['full', 'full', 'upper']);
  });
  test('elke week met 2 PeakForm-trainingen bevat duwen, trekken, knie en heup', () => {
    const r = plan(duur({ strength_sessions: 2 }), ruim, PF);
    for (const beweging of ['duwen', 'trekken', 'knie', 'heup']) {
      assert.equal(kracht(r).filter(s => s.exercises.some(e => e.movement === beweging)).length, 2, beweging);
    }
  });
});

describe('KRA-15 en KRA-17: het aantal krachttrainingen', () => {
  const week = (row, settings, hevyWorkouts = []) => W.sessionsForWeek({ dominant_type: 'ftp', week_start: MONDAY, phase: 'build', ...row }, { settings, hevyWorkouts }).sessions;
  const patroon = (...slots) => ({ weekPattern: { from: '2026-01-05', slots } });
  const p = (day, ...modalities) => ({ day, minutes: 60, modalities, time_of_day: OCHTEND });

  test('KRA-15: zonder keuze de canon per fase', () => {
    for (const [phase, n] of Object.entries(CANON.STRENGTH_SUPPORT_SESSIONS)) assert.equal(week({ phase }, {}), n, phase);
    assert.equal(week({ phase: 'peak' }, { age: 62 }), 2, 'KRA-16: vanaf 60 jaar ook in de piek 2');
  });
  test('KRA-15: de eigen keuze geldt, tussen 1 en 3, in elke fase', () => {
    for (const [keuze, n] of [[1, 1], [2, 2], [3, 3], [5, 3]]) {
      assert.equal(week({}, { strengthChoice: { sessions: keuze } }), n);
      assert.equal(week({ phase: 'peak' }, { weekCapacity: { strengthSessions: keuze } }), n);
    }
    assert.equal(week({}, { weekCapacity: { strengthSessions: 0 } }), 0, 'bewust geen kracht');
    assert.equal(week({}, { weekCapacity: { strengthSessions: '' } }), 2, 'leeg is geen keuze');
  });
  test('KRA-15: het vaste weekpatroon telt de dagen met een krachtvak', () => {
    const drie = patroon(p('monday', 'strength'), p('wednesday', 'strength'), p('friday', 'strength'));
    assert.equal(week({}, drie), 3);
    assert.equal(week({ phase: 'peak' }, drie), 1, 'vanaf de piek is ruimte geen keuze');
    assert.equal(week({}, patroon(p('monday', 'strength'))), 1);
    assert.equal(week({}, patroon(p('monday', 'strength'), p('wednesday', 'strength', 'cycling'))), 2, 'een gemengd vak is geen keuze');
  });
  test('KRA-17: met kracht als hoofddoel het aantal van het niveau, eigen keuze 2 tot 4', () => {
    for (const [level, n] of Object.entries(CANON.STRENGTH_GOAL_SESSIONS)) {
      assert.equal(week({ dominant_type: 'strength' }, { strengthChoice: { level } }), n, level);
    }
    assert.equal(week({ dominant_type: 'hypertrophy' }, { strengthChoice: { sessions: 1 } }), 2);
    assert.equal(week({ dominant_type: 'hypertrophy' }, { strengthChoice: { sessions: 6 } }), 4);
  });
  test('KRA-15 en KRA-17: buildMacrocycle geeft het gekozen aantal door', () => {
    const tp = { macrocycle: engine.computeMacrocycle({ nowMs: NOW, ctl: 50, historyDays: 400, weeklyHours: 8, goalType: 'strength' }).rows };
    const rows = buildMacrocycle(goalsToGoalSet({ mode: 'strength' }, 80, NOW), tp, NOW, { settings: { strengthChoice: { sessions: 4 } } });
    assert.ok(rows.length && rows.every(r => r.strength_sessions === 4 && r.strength_chosen && r.endurance_sessions === 2 && r.dominant_modality === 'strength'));
    const duurRows = buildMacrocycle(goalsToGoalSet({ mode: 'ftp' }, 80, NOW), tp, NOW);
    assert.ok(duurRows.every(r => r.strength_sessions === 2 && r.endurance_sessions === null));
  });
  test('KRA-28: bij 1 keer per week in de opbouw de melding, niet in een lichtere week of vanaf de piek', () => {
    const vakken = [vak(1, OCHTEND, 60, 'strength'), vak(5, OCHTEND, 120, 'cycling')];
    const bij = o => heeft(plan(duur({ strength_sessions: 1, ...o }), vakken), 'strength_once');
    assert.equal(bij({}), true);
    assert.equal(bij({ is_deload: true }), false);
    assert.equal(bij({ phase: 'peak' }), false);
  });
});

describe('KRA-20 en KRA-21: lichtere krachtweek', () => {
  const vakken = [vak(0, OCHTEND, 60, 'strength'), vak(3, OCHTEND, 60, 'strength')];
  const sets = r => kracht(r).flatMap(s => s.exercises).reduce((n, e) => n + e.sets.length, 0);

  test('KRA-20: herstelweek van het duurplan: helft van de sets, 1 RPE lager, zelfde aantal trainingen', () => {
    const gewoon = plan(duur(), vakken, PF, { extra: { hevyWorkouts: hevy(10) } });
    const licht = plan(duur({ is_deload: true }), vakken, PF, { extra: { hevyWorkouts: hevy(10) } });
    assert.equal(kracht(licht).length, 2);
    assert.ok(sets(licht) < sets(gewoon) * 0.65, `${sets(licht)} van ${sets(gewoon)}`);
    const rpe = r => kracht(r)[0].exercises[0].sets[0].rpe;
    assert.equal(rpe(gewoon) - rpe(licht), CANON.STRENGTH_DELOAD_RPE_DROP);
    assert.ok(kracht(licht).every(s => s.strengthLighter.rule === 'KRA-20' && / lichte week$/.test(s.title)));
    assert.ok(kracht(licht)[0].legScore < kracht(gewoon)[0].legScore);
  });

  test('KRA-20: ook een eigen schema en een week zonder schema worden lichter, zonder de oefeningen te wijzigen', () => {
    for (const settings of [{}, { strengthPlan: eigen('A', 'B') }]) {
      const r = plan(duur({ is_deload: true }), vakken, settings);
      assert.equal(kracht(r).length, 2);
      assert.ok(kracht(r).every(s => s.strengthLighter.setFraction === 0.5 && s.exercises === undefined));
    }
  });

  // Hevy-historie: n weken lang op maandag en donderdag, elke keer een kilo erbij.
  function hevy(n, stil = false) {
    const out = [];
    for (let w = n; w >= 1; w--) for (const dag of [0, 3]) {
      out.push({ id: `${w}-${dag}`, title: 'Kracht', routine_id: null, start_time: d(dag - 7 * w) + 'T08:00:00Z',
        exercises: ['Squat', 'Bench Press'].map((title, i) => ({ title, exercise_template_id: 'x' + i,
          sets: [{ type: 'normal', reps: 6, weight_kg: stil ? 80 : 100 - w, rpe: 8 }] })) });
    }
    return out;
  }
  const lichter = (o = {}) => W.lighterWeek({ row: { dominant_type: 'strength', week_start: MONDAY, is_deload: false, ...o.row }, settings: o.settings || {}, weekPlan: o.weekPlan || {},
    hevyWorkouts: o.hevy || [], today: MONDAY, withEndurance: !!o.met, state: { level: 'intermediate', weekIndex: 30, gapDays: null, blockStart: d(-7 * (o.weken ?? 5)), ...o.state } });

  test('KRA-21: na 5 zware weken 1 lichtere, en daarna telt het opnieuw', () => {
    assert.equal(lichter({ weken: 4 }), null);
    assert.equal(lichter({ weken: 5 }).rule, 'KRA-21');
    const vorige = w => ({ [d(-7 * w)]: [{ type: 'strength', strengthLighter: { rule: 'KRA-21' } }] });
    assert.equal(lichter({ weken: 11, weekPlan: vorige(5) }), null, '4 zware weken sinds de vorige');
    assert.ok(lichter({ weken: 11, weekPlan: vorige(6) }), '5 zware weken sinds de vorige');
  });
  test('KRA-21: eerder als twee hoofdoefeningen stilstaan', () => {
    assert.equal(lichter({ weken: 4, hevy: hevy(4) }), null);
    assert.ok(lichter({ weken: 4, hevy: hevy(4, true) }));
    assert.equal(lichter({ weken: 2, hevy: hevy(2, true) }), null);
  });
  test('KRA-21: een beginner niet in de eerste 12 weken, en met duur ernaast volgt kracht het duurplan', () => {
    assert.equal(lichter({ state: { level: 'novice', weekIndex: 11 } }), null);
    assert.ok(lichter({ state: { level: 'novice', weekIndex: 12 } }));
    assert.equal(lichter({ met: true }), null);
    assert.equal(lichter({ met: true, weken: 2, row: { is_deload: true } }).rule, 'KRA-21');
  });
  test('KRA-21: over 13 weken vooruit gepland komt de lichtere week elke zesde week terug', () => {
    let weekPlan = {};
    const reeks = [];
    const settings = { ...PF, planStart: MONDAY };
    for (let w = 0; w < 13; w++) {
      const week_start = d(7 * w);
      const slots = [0, 2, 4].map(n => vak(7 * w + n, OCHTEND, 60, 'strength'));
      const r = planWeek({ meso: krachtdoel({ week_start, endurance_sessions: 0 }), slots, weekPlan, fixedSessions: [], derivedRoles: {}, params: planParams(), nowMs: NOW, assumeDone: true,
        state: { thresholdPace: 300, settings, activities: [], runningDailyETL: {}, hevyWorkouts: hevy(30), templatesById: {} } });
      weekPlan = r.weekPlan;
      reeks.push(Object.values(r.plan.sessions).flat().some(s => s.strengthLighter));
    }
    assert.deepEqual(reeks.map((x, i) => (x ? i + 1 : 0)).filter(Boolean), [6, 12]);
  });
});

describe('KRA-24: de lengte volgt het tijdvak', () => {
  test('30, 45 en 60 minuten; ertussen de kleinere, langer dan 60 blijft 60', () => {
    for (const [minuten, duurMin] of [[30, 30], [40, 30], [45, 45], [59, 45], [60, 60], [120, 60]]) {
      for (const settings of [{}, PF]) {
        const [s] = kracht(plan(duur({ strength_sessions: 1 }), [vak(1, OCHTEND, minuten, 'strength')], settings));
        assert.equal(s.duration, duurMin, `${minuten}`);
        if (s.exercises) assert.equal(s.exercises.length, CANON.STRENGTH_SESSION_CONTENT[duurMin].exercises);
      }
    }
  });
  test('korter dan 30 minuten: geen training, wel een melding', () => {
    const r = plan(duur({ strength_sessions: 1 }), [vak(1, OCHTEND, 20, 'strength')]);
    assert.equal(kracht(r).length, 0);
    assert.ok(heeft(r, 'strength_slot_too_short'));
  });
});

describe('eigen schema', () => {
  const vakken = w => [0, 2].map(n => vak(7 * w + n, OCHTEND, 60, 'strength'));
  const settings = { strengthPlan: eigen('A', 'B', 'C') };
  const namen = r => kracht(r).map(s => s.title);

  test('A, B, C loopt door over de weken en verandert niets aan de oefeningen', () => {
    const voor = JSON.stringify(settings);
    const w1 = plan(duur(), vakken(0), settings);
    assert.deepEqual(namen(w1), ['Kracht A', 'Kracht B']);
    const w2 = plan(duur({ week_start: d(7) }), vakken(1), settings, { existing: w1.sessions });
    assert.deepEqual(namen(w2), ['Kracht C', 'Kracht A']);
    assert.equal(JSON.stringify(settings), voor);
  });
  test('een gemiste training is als eerste weer aan de beurt', () => {
    const w1 = plan(duur(), vakken(0), settings).sessions;
    w1[d(2)] = w1[d(2)].map(s => ({ ...s, missed: true }));
    assert.deepEqual(namen(plan(duur({ week_start: d(7) }), vakken(1), settings, { existing: w1 })), ['Kracht B', 'Kracht C']);
  });
  test('een Hevy-routine blijft gekoppeld en telt op zijn echte trainingen', () => {
    const trainings = [{ ...eigen('Posterior').trainings[0], id: 'hevy-r1', source: 'hevy', hevyRoutineId: 'r1' }];
    const [s] = kracht(plan(duur({ strength_sessions: 1 }), vakken(0), { strengthPlan: { trainings } }));
    assert.deepEqual([s.hevyRoutineId, s.hevyTitle, s.strengthTrainingId], ['r1', 'Posterior', 'hevy-r1']);
    assert.ok(s.legScore > 0);
  });
  test('zonder benen in de training is er geen plafond voor de rit van de volgende dag', () => {
    const r = plan(duur({ strength_sessions: 1 }), [vak(1, AVOND, 60, 'strength'), vak(2, AVOND, 60, 'cycling')], { strengthPlan: eigen('Armen') });
    assert.equal(kracht(r)[0].split, 'upper');
    assert.equal(r.diagnostics.zoneCeilings[d(2)], 5);
  });
});

test('een ongeldige keuze geeft de indeling van de canon in plaats van een fout', () => {
  for (const strengthChoice of [null, 'x', {}, { source: 'peakform' }, { source: 'peakform', equipment: 'maan', level: 9, sessions: 'veel', swaps: 3 }]) {
    const r = plan(duur(), [vak(0, OCHTEND, 60, 'strength'), vak(2, OCHTEND, 60, 'strength')], { strengthChoice });
    assert.deepEqual(kracht(r).map(s => s.split), ['full', 'full']);
  }
});

test('elke krachtmelding heeft een titel en tekst zonder lege velden', () => {
  const list = [{ kind: 'strength_lighter', rule: 'KRA-20' }, { kind: 'strength_lighter', date: d(1), rule: 'KRA-21' }, { kind: 'strength_reduced', placed: 1, wanted: 2 },
    { kind: 'strength_reduced', date: d(1), placed: 0, wanted: 2 }, { kind: 'strength_reduced', date: d(2), placed: 2, wanted: 3 }, { kind: 'strength_no_slot', placed: 1, wanted: 3 },
    { kind: 'strength_slot_too_short', minutes: 20, need: 30 }, { kind: 'strength_plan_long', title: 'Kracht A', minutes: 45 }, { kind: 'strength_once' },
    { kind: 'strength_kept_from_long', detail: '2 krachtslot(s) zonder zware benen: binnen 48 u' }];
  const r = planDiagnostics({ weekStart: MONDAY, diagnostics: { constraints: list } }, MONDAY);
  assert.equal(r.length, list.length);
  for (const n of r) assert.ok(n.title && n.text && !/undefined|null|NaN/.test(n.title + n.text), n.kind);
  // Een melding van voor KR2 heeft geen aantallen en verschijnt niet.
  assert.deepEqual(planDiagnostics({ weekStart: MONDAY, diagnostics: { constraints: [{ kind: 'strength_no_slot', detail: 'x' }] } }, MONDAY), []);
});

test('1500 willekeurige weken houden zich aan INT-05, INT-08, INT-09, INT-11, INT-15 en KRA-24', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = a => a[Math.floor(rnd() * a.length)];
  const plannen = [{}, PF, { strengthPlan: eigen('A', 'Armen', 'C') }];
  for (let i = 0; i < 1500; i++) {
    const slots = [];
    for (let n = 0; n < 7; n++) for (const hour of [OCHTEND, MIDDAG, AVOND]) {
      if (rnd() < 0.45) slots.push(vak(n, hour, pick([20, 30, 45, 60, 90, 120]), ...pick([['strength'], ['cycling'], ['running'], ['cycling', 'strength'], ['cycling', 'running', 'strength']])));
    }
    const doel = rnd() < 0.3;
    const settings = pick(plannen);
    const phase = pick(['base', 'build', 'peak']);
    const row = doel ? krachtdoel({ strength_sessions: pick([2, 3, 4]) })
      : duur({ dominant_modality: pick(['cycling', 'running']), phase, strength_sessions: pick([1, 2, 3]), is_deload: rnd() < 0.2 });
    const r = plan(row, slots, settings);
    const alle = sessies(r), str = kracht(r);
    const waar = `week ${i} ${JSON.stringify(alle.map(s => [s.date, s.timeOfDay, s.type, s.split || s.sessionType, s.duration]))}`;
    assert.ok(str.length <= row.strength_sessions, waar);
    assert.equal(new Set(str.map(s => s.date)).size, str.length, waar);
    const zwaar = str.filter(isZwaar);
    if (!doel && settings !== plannen[2]) assert.ok(zwaar.length <= (phase === 'peak' ? 1 : 2), waar);
    for (const s of str) {
      const v = slots.find(x => x.slot_date === s.date && x.time_of_day === s.timeOfDay);
      assert.ok(s.duration <= v.minutes, waar);
    }
    // Het vak van een rit of loop: de sessie zelf kent geen tijd, dus elk vak van die dag dat de kracht niet gebruikt.
    for (const s of alle.filter(x => x.type !== 'strength')) {
      const vakken = slots.filter(x => x.slot_date === s.date && x.modalities.includes(s.type) && !str.some(k => k.date === s.date && k.timeOfDay === x.time_of_day));
      assert.ok(vakken.some(x => x.minutes >= s.duration), waar);
      if (['threshold', 'vo2max', 'sweetspot'].includes(s.sessionType)) {
        const ms = x => Date.parse(`${s.date}T${x.time_of_day}:00Z`);
        assert.ok(vakken.some(x => !zwaar.some(k => k.ms <= ms(x) && ms(x) - k.ms < 24 * HOUR)), waar);
      }
    }
    if (doel) assert.ok(alle.length - str.length <= 2, waar);
  }
});
