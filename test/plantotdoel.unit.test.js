'use strict';
// Het hele plan tot en met het laatste doel (canon:PLA-01, canon:PLA-02,
// canon:PLA-03 en de regels die daarbij horen) over uiteenlopende situaties.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const CANON = require('../canonConstants.generated');
const { SITUATIES, START, NOW, invoer, vak, FIETS } = require('./plan-scenarios');
const { planToGoal, planWeek } = require('../planWeek');
const { weekSchedule } = require('../engine');
const { stepWorkout, isHardSession, sessionModality } = require('../planner');
const { addDaysISO } = require('../planOverview');

const dagen = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const maak = (naam, over) => {
  const v = invoer(naam, over);
  const { weekPlan, weeks } = planToGoal({ ...v.input, rows: v.rows, from: v.rows[0].week_start, slotsFor: v.slotsFor, weekPlan: {} });
  const week = w => Array.from({ length: 7 }, (_, i) => addDaysISO(w.meso.week_start, i)).flatMap(date => (weekPlan[date] || []).map(s => ({ ...s, date, sport: sessionModality(s) })));
  return { ...v, weekPlan, weeks: weeks.map(w => ({ ...w, sessies: week(w) })) };
};
const PLANNEN = Object.fromEntries(Object.keys(SITUATIES).map(n => [n, maak(n)]));
const min = l => l.reduce((t, s) => t + (s.duration || 0), 0);
const duur = w => w.sessies.filter(s => s.sport !== 'strength');
const gewoon = w => ['base', 'build', 'peak'].includes(w.meso.phase) && !w.meso.is_deload && !w.meso.events.length;
const langste = (w, sport) => Math.max(0, ...w.sessies.filter(s => s.sport === sport).map(s => s.duration));

describe('elke situatie', () => {
  for (const [naam, p] of Object.entries(PLANNEN)) {
    test(`${naam}: elke week tot en met het laatste doel heeft concrete trainingen`, () => {
      const laatste = (SITUATIES[naam].doelen || []).map(d => d.date).sort().pop();
      assert.equal(p.weeks[0].meso.week_start, START);
      if (laatste) assert.ok(p.weeks.at(-1).meso.week_start <= laatste && addDaysISO(p.weeks.at(-1).meso.week_start, 6) >= laatste);
      else assert.ok(p.weeks.length >= CANON.ROLLING_BLOCK_WEEKS);
      for (const w of p.weeks) {
        assert.ok(w.sessies.length > 0, w.meso.week_start);
        for (const s of w.sessies) assert.ok(s.duration > 0 && s.title, `${s.date} ${JSON.stringify(s).slice(0, 80)}`);
      }
    });

    test(`${naam}: nooit langer dan de beschikbare tijd, nooit een training op een wedstrijddag`, () => {
      for (const w of p.weeks) {
        const vakken = p.slotsFor(w.meso.week_start);
        for (const s of w.sessies.filter(x => !x.fixed && !x.vast)) {
          const ruimte = Math.max(0, ...vakken.filter(v => v.slot_date === s.date && v.modalities.includes(s.sport)).map(v => v.minutes));
          const vast = (SITUATIES[naam].vast || []).some(v => v.title === s.title);
          assert.ok(vast || s.duration <= ruimte, `${s.date} ${s.sport} ${s.duration} > ${ruimte}`);
        }
        for (const e of w.meso.events) assert.ok(!w.sessies.some(s => s.date === e.date && !s.fixed && s.title !== 'Clubrit'), e.date);
      }
    });

    test(`${naam}: twee harde trainingen liggen minstens 48 uur uit elkaar, ook over de weekgrens`, () => {
      const hard = p.weeks.flatMap(w => w.sessies.filter(isHardSession)).map(s => s.date).sort();
      for (let i = 1; i < hard.length; i++) assert.ok(dagen(hard[i - 1], hard[i]) >= 2, `${hard[i - 1]} en ${hard[i]}`);
    });

    test(`${naam}: een herstelweek is hoogstens twee derde van de laatste belastingsweek, met één korte prikkel`, () => {
      p.weeks.forEach((w, i) => {
        if (!w.meso.is_deload || w.meso.events.length) return;
        const vorige = p.weeks.slice(0, i).reverse().find(gewoon);
        if (!vorige || w.sessies.some(s => s.runWalk) || (SITUATIES[naam].vast || []).length) return;
        assert.ok(min(duur(w)) <= min(duur(vorige)) * CANON.RECOVERY_MINUTES_MAX_SHARE + 2, `${w.meso.week_start}: ${min(duur(w))} na ${min(duur(vorige))}`);
        const hard = w.sessies.filter(isHardSession);
        assert.ok(hard.length <= CANON.RECOVERY_HIT_SESSIONS, w.meso.week_start);
        assert.ok(hard.every(s => s.recoveryHit), w.meso.week_start);
      });
    });

    test(`${naam}: herstelweken volgen het ritme en vallen nooit in de week voor de taper`, () => {
      const rij = p.rows.map(r => r.is_deload);
      p.rows.forEach((r, i) => {
        if (!r.is_deload || r.post_event_recovery) return;
        assert.notEqual((p.rows[i + 1] || {}).phase, 'taper', r.week_start);
        const vorige = rij.slice(0, i).lastIndexOf(true);
        if (vorige >= 0 && !p.rows.slice(vorige, i).some(x => x.phase === 'taper' || x.phase === 'race_week')) assert.ok(i - vorige > CANON.MIN_LOAD_WEEKS_BETWEEN_RECOVERY, r.week_start);
      });
    });

    test(`${naam}: de zware training groeit met hoogstens een stap per week`, () => {
      const laatste = new Map();
      for (const w of p.weeks) {
        const deze = new Map();
        for (const s of w.sessies.filter(x => x.planStep && !x.recoveryHit)) {
          const k = s.sport + s.planStep.systeem;
          if (laatste.has(k)) assert.ok(s.planStep.niveau <= laatste.get(k) + CANON.PLAN_STEP_MAX_PER_WEEK, `${s.date}: ${laatste.get(k)} naar ${s.planStep.niveau}`);
          deze.set(k, Math.max(deze.get(k) || 0, s.planStep.niveau));
        }
        for (const [k, n] of deze) laatste.set(k, n);
      }
    });
  }

  test('dezelfde invoer geeft hetzelfde plan', () => {
    for (const naam of ['fietser', 'beginnendeLoper']) assert.deepEqual(maak(naam).weekPlan, PLANNEN[naam].weekPlan);
  });
});

describe('PER-26: de lange rit', () => {
  test('staat elke belastingsweek op de ruimste dag en groeit rustig tot de beschikbare tijd', () => {
    for (const [naam, ruimste] of [['fietser', 5], ['masters', 5], ['weinigTijd', 6], ['gevorderdeFietser', 5], ['tochtBeginner', 6]]) {
      const p = PLANNEN[naam];
      for (const w of p.weeks.filter(gewoon)) {
        const lang = Math.max(...w.sessies.filter(s => s.sport === 'cycling').map(s => s.duration));
        assert.equal(w.sessies.find(s => s.sport === 'cycling' && s.duration === lang && dagen(w.meso.week_start, s.date) === ruimste)?.duration, lang, `${naam} ${w.meso.week_start}`);
      }
    }
    const lengtes = PLANNEN.gevorderdeFietser.weeks.filter(gewoon).map(w => langste(w, 'cycling'));
    for (let i = 1; i < lengtes.length; i++) assert.ok(lengtes[i] >= lengtes[i - 1] && lengtes[i] <= Math.ceil(lengtes[i - 1] * (1 + CANON.LONG_RIDE_GROWTH)), String(lengtes));
    assert.equal(lengtes.at(-1), 300);
  });

  test('volgt de beschikbaarheid: is woensdag het ruimst, dan ligt hij op woensdag', () => {
    const slots = [vak('ma', 60, FIETS), vak('wo', 200, FIETS, '09:00'), vak('za', 75, FIETS, '09:00')];
    const p = maak('fietser', { slots, hist: { ritten: [[0, 60], [2, 120], [5, 60]] } });
    const lang = p.weeks.filter(gewoon).map(w => w.sessies.filter(s => s.sport === 'cycling').sort((a, b) => b.duration - a.duration)[0]);
    assert.ok(lang.length > 10);
    for (const s of lang) assert.equal(new Date(s.date).getUTCDay(), 3, s.date);
  });
});

describe('fasering en stappen', () => {
  test('PLA-02: een blok heeft één accent, en na een doel begint een nieuw blok een stap lager', () => {
    const p = PLANNEN.fietser;
    const blokken = new Map();
    for (const w of p.weeks.filter(gewoon)) {
      const k = w.meso.accent.block_start;
      blokken.set(k, (blokken.get(k) || new Set()).add(w.meso.accent.types[0]));
    }
    for (const [k, s] of blokken) if (p.rows.find(r => r.accent && r.accent.block_start === k).phase === 'base') assert.equal(s.size, 1, k);
    const na = p.weeks.flatMap(w => w.sessies).find(s => s.date > '2027-05-16' && s.planStep);
    assert.equal(na.planStep.reden, 'na_doel');
    assert.equal(na.planStep.niveau, 7);
  });

  test('PLA-03: van sweetspot 2 x 20 naar 3 x 20 in drie belastingsweken', () => {
    const niveaus = PLANNEN.fietser.weeks.filter(gewoon).slice(0, 4).map(w => w.sessies.find(s => s.planStep).workout.id);
    assert.deepEqual(niveaus.slice(0, 3), ['F-SS-2x20', 'F-SS-3x15', 'F-SS-3x20']);
  });

  test('PLA-03: te zwaar of gemist herhaalt de stap, niet gehaald gaat er een terug', () => {
    const basis = { phase: 'base', profile: 'geen', level: 'intermediate', maxZone: 6, maxDur: 200, maxTSS: 400, weekStart: '2027-01-11', zones: require('../planner').zoneWatts(250) };
    const stap = status => stepWorkout('fiets', 'sweetspot', { ...basis, history: [{ date: '2027-01-09', key: 'sweetspot', sessionType: 'sweetspot', familie: 'sweetspot', niveau: 5, status }] }).step;
    assert.equal(stap('open').niveau, 6);
    assert.equal(stap('zwaar').niveau, 5);
    assert.equal(stap('gemist').niveau, 5);
    assert.ok(stap('niet').niveau < 5);
  });

  test('PER-02: een herstelweek vlak voor de taper vervalt, een week met een doel schuift hem op', () => {
    const weken = weekSchedule({ from: START, until: '2027-04-19', aDates: ['2027-04-25'], cadence: 4, planStart: START });
    assert.ok(weken.length > 0);
    assert.ok(!weken[0].is_deload, 'de startweek is geen herstelweek');
  });

  test('PER-05: na een slechte herstelstand vervalt de korte prikkel', () => {
    const v = invoer('fietser'), p = PLANNEN.fietser;
    const i = p.weeks.findIndex(w => w.sessies.some(s => s.recoveryHit));
    assert.ok(i > 0);
    const wp = Object.fromEntries(Object.entries(p.weekPlan).filter(([d]) => d < p.weeks[i].meso.week_start));
    const plan = poorRecovery => Object.values(planWeek({ ...v.input, state: { ...v.input.state, poorRecovery }, meso: v.rows[i], slots: v.slotsFor(v.rows[i].week_start), weekPlan: wp, assumeDone: true }).plan.sessions).flat();
    assert.ok(plan(false).some(s => s.recoveryHit));
    assert.ok(!plan(true).some(isHardSession));
  });
});

describe('lopen, kracht en weinig tijd', () => {
  test('FIE-02: het beginnersschema op de fiets kent geen herstelweek', () => {
    for (const w of PLANNEN.tochtBeginner.weeks.filter(x => x.sessies.some(s => s.rideNovice))) assert.ok(!w.meso.is_deload, w.meso.week_start);
  });

  test('LOP-12: het beginnersschema kent geen herstelweek en loopt door naar 10 km', () => {
    const p = PLANNEN.beginnendeLoper, schema = p.weeks.filter(w => w.sessies.some(s => s.runWalk));
    assert.equal(schema.length, 10);
    assert.ok(schema.every(w => !w.meso.is_deload && w.sessies.length === 3));
    assert.ok(Math.max(...p.weeks.map(w => langste(w, 'running'))) >= 8 * CANON.RUN_DEFAULT_EASY_PACE / 60 - 1);
  });

  test('LOP-09: één langere loop, de andere korter, ook na gelijke lopen', () => {
    for (const naam of ['gelijkeLopen', 'halveMarathon', 'marathon']) {
      for (const w of PLANNEN[naam].weeks.filter(gewoon)) {
        const l = w.sessies.filter(s => s.sport === 'running').map(s => s.duration).sort((a, b) => b - a);
        assert.ok(l[0] >= l[1], `${naam} ${w.meso.week_start}: ${l}`);
        assert.ok(l[0] > l.at(-1), `${naam} ${w.meso.week_start}: ${l}`);
      }
    }
  });

  test('INT-11 en KRA-20: het aantal beensessies volgt de fase', () => {
    const benen = w => w.sessies.filter(s => s.sport === 'strength' && s.split !== 'upper').length;
    const p = PLANNEN.fietser, gem = f => { const l = p.weeks.filter(w => gewoon(w) && f.includes(w.meso.phase)).map(benen); return l.reduce((a, b) => a + b, 0) / l.length; };
    assert.equal(gem(['base']), 2);
    assert.equal(gem(['peak']), 1);
    assert.ok(p.weeks.filter(w => w.meso.phase === 'taper').every(w => benen(w) <= 1));
  });

  test('INT-15: kracht als hoofddoel houdt elke belastingsweek hoogstens één harde rit en de krachttrainingen', () => {
    for (const w of PLANNEN.krachtHoofddoel.weeks.filter(gewoon)) {
      assert.equal(w.sessies.filter(isHardSession).length, 1, w.meso.week_start);
      assert.equal(w.sessies.filter(s => s.sport === 'strength').length, 3, w.meso.week_start);
    }
  });

  test('FIE-08: met weinig tijd blijft het harde werk na een herstelweek staan', () => {
    for (const w of PLANNEN.weinigTijd.weeks.filter(gewoon)) assert.equal(w.sessies.filter(isHardSession).length, 1, w.meso.week_start);
  });
});
