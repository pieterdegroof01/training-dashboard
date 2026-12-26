'use strict';
// KR4: krachtschema's van PeakForm (strengthLibrary.js, docs/canon/workouts/kracht.json)
// tegen de canonregels KRA en INT, voor elke combinatie van doel, materiaal,
// ervaring en aantal trainingen per week.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const CANON = require('../canonConstants.generated');
const { loadRegister, validateRegister } = require('../canonRegister');
const { legLoadClass } = require('../engine');
const K = require('../strengthPlan');
const L = require('../strengthLibrary');

const R = CANON.CANON_REGELS;
const par = (id, naam) => R[id].parameters[naam].waarde;
const DOELEN = require('../docs/canon/assen.json').assen.doeltype;
const KRACHT = R['KRA-17'].toepassing.doeltype;
const STEUN = DOELEN.filter(d => !KRACHT.includes(d));
const NA_START = 4; // weekIndex van week 5: de gewone zwaarte van een beginner
const alle = trainings => trainings.flatMap(t => t.exercises);
const beenSets = t => t.exercises.filter(e => ['knie', 'heup'].includes(e.movement)).reduce((n, e) => n + e.sets.length, 0);

// Elke combinatie uit het voorstel; extra overschrijft of breidt de invoer uit.
function* combinaties(doelen = DOELEN, extra = {}) {
  for (const goal of doelen) for (const equipment of L.EQUIPMENT) for (const level of L.LEVELS) {
    const [min, max] = KRACHT.includes(goal) ? CANON.STRENGTH_GOAL_RANGE : CANON.STRENGTH_SUPPORT_RANGE;
    for (let sessions = min; sessions <= max; sessions++) for (const minutes of [30, 45, 60]) {
      for (const withEndurance of KRACHT.includes(goal) ? [false, true] : [true]) {
        const keuze = { goal, equipment, level, sessions, minutes, withEndurance, weekIndex: NA_START, ...extra };
        yield [L.buildStrengthPlan(keuze), keuze, JSON.stringify(keuze)];
      }
    }
  }
}

describe('KR4: elke combinatie', () => {
  test('geeft een schema met oefeningen die bij materiaal en niveau passen, zonder dubbele', () => {
    let n = 0;
    for (const weekIndex of [0, NA_START, NA_START + 1]) for (const [r, k, naam] of combinaties(DOELEN, { weekIndex })) {
      n++;
      assert.equal(r.plan.trainings.length, r.sessions, naam);
      assert.equal(new Set(r.plan.trainings.map(t => t.id)).size, r.sessions, naam);
      for (const t of r.plan.trainings) {
        assert.equal(new Set(t.exercises.map(e => e.exerciseId)).size, t.exercises.length, `${naam} ${t.name}`);
        for (const e of t.exercises) {
          const o = L.libraryExercise(e.exerciseId);
          assert.ok(o.materiaal.includes(k.equipment) && L.LEVELS.indexOf(k.level) >= L.LEVELS.indexOf(o.vanaf_niveau), `${naam} ${e.title}`);
          assert.ok(e.sets.length >= 1, naam);
        }
      }
    }
    assert.ok(n > 1000, `${n} combinaties`);
  });

  test('heeft de vorm van het eigen krachtschema en een bekende beenbelasting', () => {
    for (const [r, , naam] of combinaties()) {
      for (const t of K.strengthPlanView(r.plan).trainings) {
        assert.deepEqual(t.legLoad.unknownExercises, [], naam);
        for (const e of t.exercises) assert.ok(K.MUSCLES.includes(e.muscle), e.title);
      }
      // De controle van KR3 keurt dezelfde oefeningen goed.
      assert.ok(K.parseStrengthPlan(r.plan.trainings.map(({ name, exercises }) => ({ name, exercises }))).plan, naam);
    }
  });

  test('onbekende invoer is een fout, geen stil ander schema', () => {
    const goed = { goal: 'ftp', equipment: 'dumbbells', level: 'novice' };
    for (const fout of [{ goal: 'x' }, { equipment: 'kettlebell' }, { level: null }, { phase: 'x' }, { sessions: '2' }, { minutes: 0 }, { weekIndex: -1 }]) {
      assert.throws(() => L.buildStrengthPlan({ ...goed, ...fout }), /strengthLibrary/, JSON.stringify(fout));
    }
  });
});

describe('KR4: indeling en omvang', () => {
  const splits = r => r.plan.trainings.map(t => t.split);
  test('KRA-13, KRA-14: indeling per aantal, met bovenlichaam als derde naast duur', () => {
    for (const [r, k, naam] of combinaties()) {
      const verwacht = !KRACHT.includes(k.goal) || (k.withEndurance && k.sessions === 3) ? CANON.STRENGTH_SPLIT_SUPPORT : CANON.STRENGTH_SPLIT_GOAL;
      assert.deepEqual(splits(r), verwacht[k.sessions], naam);
      if (k.withEndurance) assert.ok(splits(r).filter(s => s !== 'upper').length <= 2, naam);
    }
  });

  test('KRA-15, KRA-17: zonder keuze het aantal uit de canon, daarbuiten begrensd en gemeld', () => {
    assert.equal(L.strengthSessions({ goal: 'ftp', level: 'advanced', phase: 'base' }), CANON.STRENGTH_SUPPORT_SESSIONS.base);
    for (const level of L.LEVELS) assert.equal(L.strengthSessions({ goal: 'strength', level }), CANON.STRENGTH_GOAL_SESSIONS[level]);
    const vier = L.buildStrengthPlan({ goal: 'ftp', equipment: 'sportschool', level: 'advanced', sessions: 4 });
    assert.deepEqual([vier.sessionsWanted, vier.sessions], [4, CANON.STRENGTH_SUPPORT_RANGE[1]]);
    const een = L.buildStrengthPlan({ goal: 'strength', equipment: 'sportschool', level: 'advanced', sessions: 1 });
    assert.deepEqual([een.sessionsWanted, een.sessions], [1, CANON.STRENGTH_GOAL_RANGE[0]]);
  });

  test('KRA-24: oefeningen en sets volgen de minuten, met de vier hoofdbewegingen en de romp achteraan', () => {
    for (const [r, k, naam] of combinaties(KRACHT)) {
      const c = CANON.STRENGTH_SESSION_CONTENT[k.minutes];
      for (const t of r.plan.trainings) {
        assert.equal(t.exercises.length, c.exercises, naam);
        assert.ok(t.exercises.every(e => e.sets.length === c.sets), naam);
        const m = t.exercises.map(e => e.movement);
        assert.equal(m.includes('romp'), k.minutes > 30, naam);
        if (m.includes('romp')) assert.equal(m[m.length - 1], 'romp', naam);
        if (t.split === 'full') for (const b of L.MAIN_MOVEMENTS) assert.ok(m.includes(b), `${naam} ${b}`);
      }
    }
    // Tussen twee waarden geldt de kleinere; onder de kleinste is het tijdvak te kort.
    assert.deepEqual(L.sessionContent(59), { ...CANON.STRENGTH_SESSION_CONTENT[45], tooShort: false });
    assert.deepEqual(L.sessionContent(20), { ...CANON.STRENGTH_SESSION_CONTENT[30], tooShort: true });
  });

  test('KRA-24: de zesde oefening wisselt, zodat elke hoofdbeweging evenveel sets krijgt', () => {
    const r = L.buildStrengthPlan({ goal: 'hypertrophy', equipment: 'sportschool', level: 'intermediate' });
    assert.deepEqual(r.weekSets, { knie: 11.25, heup: 11.25, duwen: 11.25, trekken: 11.25 });
    assert.deepEqual(r.shortfall, []);
  });

  test('KRA-05, KRA-06, KRA-07, KRA-26: setdoel per doel en niveau', () => {
    const doel = (goal, level, weekIndex = NA_START) => L.weeklySetTarget({ goal, level, weekIndex });
    for (const g of STEUN) assert.equal(doel(g, 'advanced'), par('KRA-05', 'muscleSetsWeek'));
    assert.equal(doel('strength', 'novice'), par('KRA-06', 'muscleSetsWeek'));
    assert.equal(doel('hypertrophy', 'intermediate'), par('KRA-07', 'muscleSetsWeek'));
    const groei = par('KRA-26', 'noviceGrowthWeek');
    assert.equal(doel('hypertrophy', 'novice', groei - 2), par('KRA-26', 'muscleSetsWeekNoviceFirst'));
    assert.equal(doel('hypertrophy', 'novice', groei - 1), par('KRA-26', 'muscleSetsWeek'));
  });

  test('KRA-27: past het setdoel niet, dan ondergrens 4 en een melding, niet in de eerste 12 weken van een beginner', () => {
    let tekort = 0;
    for (const weekIndex of [NA_START, 12]) for (const [r, k, naam] of combinaties(KRACHT, { weekIndex })) {
      for (const m of L.MAIN_MOVEMENTS) assert.ok(r.weekSets[m] >= CANON.MUSCLE_SETS_WEEK_FLOOR, `${naam} ${m} ${r.weekSets[m]}`);
      const eerste = k.level === 'novice' && weekIndex < 12;
      assert.equal(r.notices.some(n => n.rule === 'KRA-27'), r.shortfall.length > 0 && !eerste, naam);
      if (r.shortfall.length) tekort++;
    }
    assert.ok(tekort > 0);
    // Gewone frequentie op 60 minuten haalt elk setdoel.
    for (const goal of KRACHT) for (const level of L.LEVELS) for (const weekIndex of [NA_START, 12]) {
      assert.deepEqual(L.buildStrengthPlan({ goal, equipment: 'sportschool', level, weekIndex }).shortfall, [], `${goal} ${level}`);
    }
  });

  test('KRA-05: naast een duurdoel haalt 2 keer per week het setdoel in elk tijdvak', () => {
    for (const [r, k, naam] of combinaties(STEUN)) if (k.sessions >= 2) assert.deepEqual(r.shortfall, [], naam);
  });

  test('KRA-28: één keer per week naast een duurdoel geeft minstens 2 sets en een melding, behalve waar minder het plan is', () => {
    const melding = r => r.notices.some(n => n.rule === 'KRA-28');
    for (const [r, k, naam] of combinaties(STEUN)) {
      assert.equal(melding(r), k.sessions === 1, naam);
      if (k.sessions === 1) for (const m of L.MAIN_MOVEMENTS) assert.ok(r.weekSets[m] >= CANON.MUSCLE_SETS_WEEK_SUPPORT_FLOOR, `${naam} ${m}`);
    }
    const een = extra => L.buildStrengthPlan({ goal: 'ftp', equipment: 'sportschool', level: 'novice', sessions: 1, weekIndex: NA_START, ...extra });
    assert.ok(melding(een()));
    assert.ok(!melding(een({ weekIndex: 0 })), 'beginnersstart');
    assert.ok(!melding(een({ phase: 'peak' })), 'vanaf de piek');
    assert.ok(!melding(een({ level: 'advanced', weekIndex: 0, gapDays: 30 })), 'herstart');
  });

  test('INT-12: naast een duurdoel hoogstens 6 beensets en nooit een zware beenbelasting', () => {
    for (const phase of ['build', 'peak']) for (const [r, , naam] of combinaties(STEUN, { phase })) for (const t of r.plan.trainings) {
      assert.ok(beenSets(t) <= par('INT-12', 'supportLegSetsMax'), naam);
      assert.ok(['light', 'moderate'].includes(legLoadClass(K.trainingLegLoad(t).score).key), `${naam} ${t.name}`);
    }
  });

  test('INT-12: ook na het wisselen van beenoefeningen op RPE 9 blijft de belasting matig', () => {
    const r = L.buildStrengthPlan({ goal: 'ftp', equipment: 'lichaamsgewicht', level: 'intermediate', sessions: 1, swaps: { 'K-BRIDGE1': 'K-RDL1BW' } });
    assert.ok(r.plan.trainings[0].exercises.some(e => e.exerciseId === 'K-RDL1BW'));
    assert.equal(beenSets(r.plan.trainings[0]), 5);
    assert.equal(K.trainingLegLoad(r.plan.trainings[0]).loadClass, 'moderate');
  });
});

describe('KR4: zwaarte', () => {
  const bereik = e => [[e.sets[0].reps, e.sets[0].repsMax], e.sets[0].rpe];
  test('KRA-08: naast duur en voor kracht zware hoofdoefeningen en lichtere bijoefeningen', () => {
    for (const [r, k, naam] of combinaties([...STEUN, 'strength'])) {
      if (k.equipment === 'lichaamsgewicht') continue;
      for (const e of alle(r.plan.trainings)) {
        assert.deepEqual(bereik(e), [par('KRA-08', e.role === 'hoofd' ? 'repRange' : 'accessoryRepRange'), par('KRA-08', 'targetRpe')], `${naam} ${e.title}`);
      }
    }
  });
  test('KRA-09: voor spiermassa', () => {
    for (const [r, k, naam] of combinaties(['hypertrophy'])) {
      if (k.equipment !== 'lichaamsgewicht') for (const e of alle(r.plan.trainings)) assert.deepEqual(bereik(e), [par('KRA-09', 'repRange'), par('KRA-09', 'targetRpe')], naam);
    }
  });
  test('KRA-23: zonder gewichten meer herhalingen, met melding; dumbbells krijgen dat als alternatief', () => {
    for (const [r, k, naam] of combinaties()) {
      const licht = k.equipment === 'lichaamsgewicht';
      if (licht) for (const e of alle(r.plan.trainings)) assert.deepEqual(bereik(e), [par('KRA-23', 'lightLoadRepRange'), par('KRA-23', 'lightLoadRpe')], naam);
      assert.equal(r.notices.some(n => n.rule === 'KRA-23'), licht, naam);
      assert.equal(!!r.lightLoad, k.equipment === 'dumbbells', naam);
    }
  });
});

describe('KR4: beginnen, hervatten en vasthouden', () => {
  test('KRA-18: 2 weken RPE 6, 2 weken RPE 7, daarna gewoon; hoogstens 2 keer en 2 beenoefeningen', () => {
    for (const weekIndex of [0, 1, 2, 3]) for (const [r, k, naam] of combinaties(DOELEN, { weekIndex })) {
      if (k.level !== 'novice') { assert.equal(r.stage, 'normal'); continue; }
      const rpe = par('KRA-18', weekIndex < par('KRA-18', 'noviceStartWeeks') ? 'noviceStartRpe' : 'noviceBuildRpe');
      assert.equal(r.sessions, Math.min(k.sessions, par('KRA-18', 'noviceSessions')), naam);
      for (const t of r.plan.trainings) {
        assert.equal(t.split, 'full');
        assert.ok(t.exercises.filter(e => ['knie', 'heup'].includes(e.movement)).length <= par('KRA-18', 'noviceStartLegExercises'), naam);
        if (rpe === 6) assert.equal(K.trainingLegLoad(t).loadClass, 'light', naam);
        for (const e of t.exercises) {
          assert.equal(e.sets.length, par('KRA-18', 'noviceStartSets'), naam);
          for (const s of e.sets) assert.deepEqual([s.reps, s.repsMax, s.rpe], [10, 10, rpe], naam);
        }
      }
      assert.ok(r.notices.some(n => n.rule === 'KRA-18'));
    }
    assert.equal(L.strengthStage({ level: 'novice', weekIndex: NA_START }), 'normal');
  });

  test('KRA-19: korte en lange pauze geven halve sets op 90 en 80 procent, daarna gewoon', () => {
    const plan = (gapDays, weekIndex) => L.buildStrengthPlan({ goal: 'strength', equipment: 'sportschool', level: 'advanced', sessions: 3, gapDays, weekIndex });
    const sets = r => alle(r.plan.trainings).reduce((n, e) => n + e.sets.length, 0);
    const gewoon = sets(plan(null, 0));
    assert.deepEqual([plan(20, 0).stage, sets(plan(20, 0))], ['normal', gewoon]);
    for (const [gap, h, stage] of [[21, 'short', 'restart_short'], [55, 'short', 'restart_short'], [56, 'long', 'restart_long']]) {
      const p = par('KRA-19', 'strengthRestart')[h];
      for (let w = 0; w < p.weeks; w++) {
        const r = plan(gap, w);
        assert.deepEqual([r.stage, r.loadFraction, sets(r)], [stage, p.loadFraction, gewoon * p.setFraction]);
        assert.ok(r.notices.some(n => n.rule === 'KRA-19') && !r.notices.some(n => n.rule === 'KRA-27'));
      }
      assert.equal(plan(gap, p.weeks).stage, 'normal');
    }
  });

  test('KRA-16: vanaf de piek een derde van de sets op dezelfde zwaarte, minstens 1; niet bij kracht als doel', () => {
    for (const phase of ['peak', 'taper', 'race_week']) for (const [r, k, naam] of combinaties(DOELEN, { phase })) {
      assert.equal(r.maintain, !KRACHT.includes(k.goal), naam);
      if (!r.maintain) continue;
      for (const e of alle(r.plan.trainings)) assert.equal(e.sets.length, 1, naam);
      if (k.equipment !== 'lichaamsgewicht') assert.equal(alle(r.plan.trainings)[0].sets[0].rpe, par('KRA-08', 'targetRpe'));
      assert.equal(r.loadFraction, 1);
    }
    const keer = age => L.strengthSessions({ goal: 'ftp', level: 'advanced', phase: 'peak', age });
    assert.deepEqual([keer(null), keer(59), keer(60)], [1, 1, par('KRA-16', 'maintenanceSessionsFrom60')]);
  });
});

describe('KR4: niveau en stand uit de historie', () => {
  const NU = '2026-12-24';
  const dag = n => new Date(Date.parse(NU + 'T12:00:00Z') - n * 86400000).toISOString().slice(0, 10);
  // Om de 3 dagen kracht, van `van` tot `tot` dagen geleden.
  const reeks = (van, tot) => Array.from({ length: Math.floor((van - tot) / 3) + 1 }, (_, i) => dag(van - i * 3));

  test('KRA-12: niveau uit maanden met minstens 4 trainingen, na 8 maanden stilstand weer beginner', () => {
    assert.equal(L.strengthLevel([], NU), null);
    assert.equal(L.strengthLevel(reeks(100, 1), NU), 'novice');
    assert.equal(L.strengthLevel(reeks(300, 1), NU), 'intermediate');
    assert.equal(L.strengthLevel(reeks(900, 1), NU), 'advanced');
    assert.equal(L.strengthLevel(Array.from({ length: 30 }, (_, i) => dag(i * 14)), NU), 'novice', 'hooguit 3 per maand telt niet');
    assert.equal(L.strengthLevel(reeks(1200, 250), NU), 'novice', 'nu 8 maanden gestopt');
    assert.equal(L.strengthLevel([...reeks(1500, 400), ...reeks(100, 1)], NU), 'novice', 'net herbegonnen');
    assert.equal(L.strengthLevel(['2026-04-24'], NU), 'novice');
  });

  test('stand: week en pauze volgen uit de trainingen', () => {
    assert.deepEqual(L.strengthState([], NU), { level: 'novice', weekIndex: 0, gapDays: null, blockStart: null });
    assert.deepEqual(L.strengthState([], NU, 'advanced').level, 'advanced');
    const stand = (dates, level) => { const s = L.strengthState(dates, NU, level); return [s.level, s.weekIndex, s.gapDays, L.strengthStage(s)]; };
    assert.deepEqual(stand(reeks(10, 1)), ['novice', 1, null, 'novice_start']);
    assert.deepEqual(stand(reeks(22, 1)), ['novice', 3, null, 'novice_build']);
    assert.deepEqual(stand(reeks(900, 30)), ['advanced', 0, 30, 'restart_short'], 'nog niet hervat');
    assert.deepEqual(stand([...reeks(900, 69), ...reeks(9, 0)]), ['advanced', 1, 60, 'restart_long']);
    assert.deepEqual(stand([...reeks(900, 75), ...reeks(15, 0)]), ['advanced', 2, 60, 'normal']);
    assert.deepEqual(stand(reeks(1200, 250), 'advanced'), ['novice', 0, null, 'novice_start'], 'na 8 maanden telt het opgegeven niveau niet');
    assert.deepEqual(stand([...reeks(50, 41), ...reeks(5, 1)]), ['novice', 0, null, 'novice_start'], 'weggevallen in de beginnersstart');
    assert.deepEqual(stand([...reeks(100, 41), ...reeks(5, 1)]), ['novice', 0, 38, 'restart_short']);
  });
});

describe('KR4: gewicht en progressie', () => {
  const doel = { reps: 3, repsMax: 6, rpe: 8 };
  const keer = (weightKg, reps, rpe = 8, date = '2026-12-01') => ({ date, sets: [{ type: 'warmup', reps: 5, weightKg: 200, rpe: null }, { type: 'normal', reps, weightKg, rpe }] });
  const volgende = (h, o = {}) => { const r = L.nextStrengthTarget(h, doel, { level: 'advanced', ...o }); return [r.weightKg, r.reps, r.reason]; };

  test('KRA-10: eerst een herhaling erbij, drie keer hetzelfde is stilstand', () => {
    assert.deepEqual(volgende([]), [null, 3, 'op_gevoel']);
    assert.deepEqual(volgende([keer(100, 4)]), [100, 5, 'herhaling_erbij']);
    assert.deepEqual(volgende([keer(100, 4, 9.5)]), [100, 4, 'herhalen'], 'zwaarder dan gevraagd');
    assert.equal(L.nextStrengthTarget([keer(100, 4), keer(100, 4), keer(100, 4)], doel, { level: 'advanced' }).stalled, true);
  });
  test('KRA-11: beginner verhoogt na één keer, anderen na twee keer op rij', () => {
    assert.deepEqual(volgende([keer(100, 6)], { level: 'novice' }), [102.5, 3, 'gewicht_erbij']);
    assert.deepEqual(volgende([keer(10, 6)], { level: 'novice' }), [11, 3, 'gewicht_erbij']);
    for (const level of ['intermediate', 'advanced', 'elite']) {
      assert.deepEqual(volgende([keer(100, 6)], { level }), [100, 6, 'herhalen'], level);
      assert.deepEqual(volgende([keer(97.5, 6), keer(100, 6)], { level }), [100, 6, 'herhalen'], level);
      assert.deepEqual(volgende([keer(100, 6), keer(100, 6)], { level }), [102.5, 3, 'gewicht_erbij'], level);
      assert.deepEqual(volgende([keer(100, 6), keer(100, 6, 9)], { level }), [100, 6, 'herhalen'], level);
    }
  });
  test('gewicht uit een ander bereik telt niet als startgewicht', () => {
    assert.deepEqual(volgende([keer(60, 12)]), [null, 3, 'zwaarder_op_gevoel']);
    assert.deepEqual(volgende([keer(120, 2)]), [null, 3, 'lichter_op_gevoel']);
  });
  test('KRA-19: herstart op 90 of 80 procent van voor de pauze, daarna direct of in stappen terug', () => {
    const oud = keer(100, 5, 8, '2026-10-01');
    const kort = { gapDays: 40, blockStart: '2026-11-10' }, lang = { gapDays: 70, blockStart: '2026-12-10' };
    assert.deepEqual(volgende([oud], { ...kort, stage: 'restart_short' }), [90, 3, 'herstart']);
    assert.deepEqual(volgende([oud, keer(90, 3, 6, '2026-11-10')], { ...kort, stage: 'restart_short' }), [90, 3, 'herstart'], 'rekent niet door op het lichtere gewicht');
    assert.deepEqual(volgende([oud, keer(90, 3, 6, '2026-11-10')], kort), [100, 3, 'terug_op_gewicht']);
    assert.deepEqual(volgende([oud, keer(90, 3, 6, '2026-11-10'), keer(100, 4, 8, '2026-11-18')], kort), [100, 5, 'herhaling_erbij']);
    assert.deepEqual(volgende([oud], { ...lang, stage: 'restart_long' }), [80, 3, 'herstart']);
    assert.deepEqual(volgende([oud, keer(80, 3, 6, '2026-12-10')], lang), [80, 4, 'herhaling_erbij']);
    assert.deepEqual(volgende([keer(62.5, 5, 8, '2026-10-01')], { ...kort, stage: 'restart_short' }), [55, 3, 'herstart'], 'naar beneden afgerond op 2,5 kg');
    // Beginnersstart opnieuw: het gewicht van voor de pauze telt niet meer.
    assert.deepEqual(volgende([oud], { level: 'novice', blockStart: '2026-12-20' }), [null, 3, 'op_gevoel']);
  });
});

describe('KR4: bibliotheek', () => {
  const reg = loadRegister();
  const fouten = wijzig => {
    const kracht = structuredClone(reg.kracht);
    wijzig(kracht);
    return validateRegister({ ...reg, kracht }, { codeFiles: [] }).errors.filter(e => e.includes('kracht.json'));
  };
  test('klopt en elke oefening heeft een vervanger voor "Andere oefening"', () => {
    assert.deepEqual(fouten(() => {}), []);
    for (const o of reg.kracht.oefeningen) for (const equipment of o.materiaal) {
      for (const a of L.alternativeExercises(o.id, { equipment, level: 'novice' })) assert.equal(a.beweging, o.beweging);
      assert.ok(L.alternativeExercises(o.id, { equipment, level: 'novice' }).length, `${o.id} ${equipment}`);
    }
  });
  test('een vervanger van een andere beweging of ander materiaal wordt genegeerd', () => {
    const ids = swaps => alle(L.buildStrengthPlan({ goal: 'ftp', equipment: 'dumbbells', level: 'novice', weekIndex: NA_START, sessions: 1, swaps }).plan.trainings).map(e => e.exerciseId);
    const gewoon = ids({});
    assert.deepEqual(ids({ 'K-GOBLET': 'K-RDLDB' }), gewoon);
    assert.deepEqual(ids({ 'K-GOBLET': 'K-LEGPRESS' }), gewoon);
    assert.equal(ids({ 'K-GOBLET': 'K-SPLIT' })[0], 'K-SPLIT');
  });
  test('de toetsing vindt fouten', () => {
    assert.match(fouten(k => { k.oefeningen[0].sets = 3; })[0], /onbekend veld sets/);
    assert.match(fouten(k => { k.oefeningen.push(k.oefeningen[0]); })[0], /dubbel/);
    assert.match(fouten(k => { k.trainingen[0].plekken[0].keuze.dumbbells = ['K-LEGPRESS']; })[0], /past niet/);
    assert.match(fouten(k => { k.trainingen[0].plekken[0].keuze.sportschool = ['K-SQUAT']; })[0], /beginner/);
    assert.match(fouten(k => { k.regels.push('KRA-99'); })[0], /KRA-99/);
  });
});
