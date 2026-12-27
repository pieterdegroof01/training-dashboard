'use strict';
// Begintijden (startTimes.js): de tijdregel, de planner op echte tijden en het hele plan
// tot het doel in alle situaties van plan-scenarios.js plus vijf moeilijke.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const S = require('./plan-scenarios');
const { FIETS, LOOP, KRACHT, vak, START } = S;
const engine = require('../engine');
const planner = require('../planner');
const { enduranceCeiling } = require('../strengthWeek');
const { planToGoal } = require('../planWeek');
const { DEFAULT_DAY_TIMES, deriveDayTimes, parseDayTimes, withStartTimes, slotsWithStart } = require('../startTimes');

const min = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const kracht = s => planner.sessionModality(s) === 'strength';

// Van strak tot ruim: halve uren en een middag die dicht op de ochtend zit.
const TIJDEN = {
  standaard: DEFAULT_DAY_TIMES,
  krap: { week: ['06:30', '12:00', '17:30'], weekend: ['10:00', '13:00', '16:00'], usual: { week: 0, weekend: 1 } },
  laat: { week: ['09:15', '14:45', '20:30'], weekend: ['11:00', '14:30', '19:15'], usual: { week: 2, weekend: 2 } },
};
const EXTRA = {
  tweePerDag: ['fietser', { slots: [vak('ma', 60, KRACHT, '08:00'), vak('ma', 60, LOOP, '20:00'), vak('wo', 60, KRACHT, '08:00'), vak('wo', 75, FIETS, '14:00'), vak('za', 180, FIETS, '08:00'), vak('do', 75, FIETS, null)] }],
  geenTijd: ['fietser', { slots: [vak('di', 75, FIETS, null), vak('do', 75, FIETS, null), vak('za', 180, FIETS, null), vak('ma', 60, KRACHT, null), vak('vr', 45, LOOP, null)] }],
  clubMetTijd: ['clubrit', { vast: [{ day: 'saturday', modality: 'cycling', zone: 'Z3', duration: 150, timeOfDay: '09:00' }] }],
  clubZonderTijdPlusKracht: ['clubrit', { slots: [vak('za', 60, KRACHT, null), vak('di', 75, FIETS, null)] }],
  laatAvond: ['fietser', { slots: [vak('di', 300, FIETS, '20:00'), vak('do', 120, FIETS, '20:00')] }],
};
const LIJST = [...Object.keys(S.SITUATIES).map(k => [k, k, {}]), ...Object.entries(EXTRA).map(([k, [n, o]]) => [k, n, o])];
const maak = (naam, over, dayTimes) => {
  const v = S.invoer(naam, over);
  return planToGoal({ ...v.input, dayTimes, rows: v.rows, from: v.rows[0].week_start, slotsFor: v.slotsFor, weekPlan: {} }).weekPlan;
};

describe('elke training in het plan tot het doel heeft een begintijd', () => {
  for (const [soort, tijden] of Object.entries(TIJDEN)) for (const [naam, situatie, over] of LIJST) {
    it(`${naam}, ${soort}`, () => {
      const wp = maak(situatie, over, tijden);
      const krachtMs = [], benen = engine.legLoadEvents({ weekPlan: wp, nowMs: S.NOW });
      for (const [d, l] of Object.entries(wp)) for (const s of l) if (kracht(s)) krachtMs.push(planner.slotStartMs(d, s.startTime));
      let n = 0;
      for (const [d, l] of Object.entries(wp)) {
        const dag = [...l].sort((a, b) => a.startTime.localeCompare(b.startTime));
        dag.forEach((s, i) => {
          n++;
          assert.match(s.startTime, /^\d\d:\d\d$/, `${d} ${s.title}`);
          assert.ok(s.startReason);
          assert.ok(min(s.startTime) + s.duration <= 22 * 60 + 30, `${d} ${s.title} ${s.startTime} is te laat klaar`);
          for (const eerder of dag.slice(0, i)) {
            assert.ok(min(s.startTime) >= min(eerder.startTime) + eerder.duration, `${d} overlapt`);
            if (kracht(s) !== kracht(eerder)) assert.ok(min(s.startTime) - min(eerder.startTime) >= 360, `${d} minder dan zes uur (INT-05)`);
          }
          // De planner rekende met dezelfde tijden: een harde sessie past onder het plafond van haar echte tijd.
          if (!kracht(s) && s.source === 'planner' && planner.isHardSession(s)) {
            assert.ok(enduranceCeiling(planner.slotStartMs(d, s.startTime), benen, krachtMs) >= (planner.HIT_MIN_ZONE[s.sessionType] || 4), `${d} ${s.startTime} ${s.title} te dicht op kracht`);
          }
        });
      }
      assert.ok(n > 10);
    });
  }
  it('andere dagdeeltijden veranderen de trainingen niet', () => {
    const vorm = wp => Object.entries(wp).flatMap(([d, l]) => l.map(s => [d, s.type, s.title, s.duration].join())).sort();
    const v = S.invoer(...EXTRA.tweePerDag);
    const a = vorm(maak(...EXTRA.tweePerDag, { ...DEFAULT_DAY_TIMES, week: ['08:00', '14:00', '20:00'] }));
    assert.deepEqual(vorm(maak(...EXTRA.tweePerDag, DEFAULT_DAY_TIMES)), a);
    assert.ok(v.rows.length > 20 && a.length > 100);
  });
});

describe('tijdregel per dag', () => {
  const DI = '2027-01-05', ZA = '2027-01-02';
  const s = (type, duration, x = {}) => ({ type, duration, ...x });
  const v = (modalities, minutes, time_of_day = null) => ({ modalities, minutes, time_of_day });
  const op = (datum, sessies, vakken = [], extra = {}) => withStartTimes({ [datum]: sessies }, { slotsOn: () => vakken, times: DEFAULT_DAY_TIMES, from: '2026-12-28', ...extra })[datum]
    .map(x => [x.startTime, x.startReason]);

  it('dagdeel wordt de eigen tijd en de middag wijkt voor zes uur na kracht', () => {
    assert.deepEqual(op(DI, [s('strength', 60, { timeOfDay: '08:00' }), s('running', 45)], [v(KRACHT, 60, '08:00'), v(LOOP, 60, '14:00')]), [['07:00', 'dagdeel'], ['13:00', 'zes_uur']]);
  });
  it('een eigen kloktijd en een vaste sessie met tijd schuiven nooit, ook niet om 08:00', () => {
    assert.deepEqual(op(DI, [s('cycling', 60)], [v(FIETS, 60, '17:45')]), [['17:45', 'eigen']]);
    assert.deepEqual(op(DI, [s('cycling', 60, { source: 'fixed', timeOfDay: '08:00' })]), [['08:00', 'vast']]);
    assert.deepEqual(op(DI, [s('running', 45, { source: 'fixed', timeOfDay: '18:30' }), s('strength', 60, { source: 'fixed', timeOfDay: '19:00' })]), [['18:30', 'vast'], ['19:00', 'vast']]);
  });
  it('kracht zonder tijd wijkt voor de clubrit', () => {
    assert.deepEqual(op(ZA, [s('cycling', 150, { source: 'fixed', timeOfDay: '09:00' }), s('strength', 60)], [v(KRACHT, 60)]), [['09:00', 'vast'], ['15:00', 'zes_uur']]);
  });
  it('zonder dagdeel staat het hoofddoel eerst op de dag (INT-05)', () => {
    const dag = [s('strength', 60), s('cycling', 60)], vakken = [v(KRACHT, 60), v(FIETS, 60)];
    for (const d of [DI, ZA]) {
      const [k, f] = op(d, dag, vakken), [k2, f2] = op(d, dag, vakken, { strengthFirst: () => true });
      assert.ok(f[0] < k[0], `duur eerst op ${d}`);
      assert.ok(k2[0] < f2[0], `kracht eerst op ${d}`);
    }
  });
  it('loop en rit uit één tijdvak staan na elkaar', () => {
    const [l, r] = op(DI, [s('running', 40), s('cycling', 60)], [v(['cycling', 'running'], 120, '20:00')]).map(x => min(x[0]));
    assert.ok(r >= l + 40 || l >= r + 60);
  });
  it('een lange avondtraining begint eerder', () => {
    assert.deepEqual(op(DI, [s('cycling', 300)], [v(FIETS, 300, '20:00')]), [['17:30', 'ruimte']]);
  });
  it('yoga telt niet als kracht, een ongeplande training krijgt geen tijd', () => {
    assert.deepEqual(op(DI, [s('custom', 30, { timeOfDay: '14:00' }), s('cycling', 60), s('running', 30, { unplanned: true })], [v(FIETS, 60, '20:00')]),
      [['12:30', 'dagdeel'], ['18:30', 'dagdeel'], [undefined, undefined]]);
  });
  it('een overvolle dag loopt uit maar overlapt niet', () => {
    const t = op(ZA, [s('cycling', 360), s('cycling', 360), s('cycling', 360), s('strength', 60)]).map(x => min(x[0]));
    assert.equal(new Set(t).size, 4);
  });
  it('nog een keer rekenen verandert niets, verleden en gedane trainingen blijven staan', () => {
    const args = { slotsOn: () => [], times: DEFAULT_DAY_TIMES, from: DI };
    const eerst = withStartTimes({ [ZA]: [s('cycling', 60)], [DI]: [s('cycling', 60), s('strength', 60)] }, args);
    assert.equal(eerst[ZA][0].startTime, undefined);
    assert.equal(withStartTimes(eerst, args), eerst);
    const gedaan = { [DI]: [s('cycling', 60, { matchedActivityId: 5, startTime: '10:10', startReason: 'gewoon' })] };
    assert.equal(withStartTimes(gedaan, args), gedaan);
  });
});

describe('de planner rekent met echte tijden', () => {
  it('minuten tellen mee', () => {
    assert.equal(planner.slotStartMs('2027-01-05', '18:30') - planner.slotStartMs('2027-01-05', '12:45'), 5.75 * 36e5);
    assert.equal(planner.slotStartMs('2027-01-05', '25:99'), planner.slotStartMs('2027-01-05', '18:00'));
  });
  it('tijdvakken staan zes uur uit elkaar voordat er gepland wordt', () => {
    const vakken = [{ slot_date: '2027-01-05', modalities: KRACHT, minutes: 60, time_of_day: '08:00' }, { slot_date: '2027-01-05', modalities: FIETS, minutes: 75, time_of_day: '14:00' }];
    assert.deepEqual(slotsWithStart(vakken, {}, DEFAULT_DAY_TIMES).map(x => x.start_time), ['07:00', '13:00']);
    assert.equal(vakken[0].start_time, undefined);
  });
  it('de engine leest de begintijd', () => {
    assert.equal(engine.sessionTime({ startTime: '07:00', timeOfDay: '08:00' }), '07:00');
    assert.equal(engine.sessionFueling({ type: 'cycling', duration: 60, startTime: '07:15' }).start, '07:15');
  });
});

describe('dagdeeltijden uit eerdere trainingen', () => {
  const rit = (dag, tijd) => ({ type: 'Ride', start_date_local: `${dag}T${tijd}:00Z`, moving_time: 3600 });
  it('neemt per dagdeel de middelste tijd en het gewone dagdeel over', () => {
    const activities = [rit('2026-12-01', '06:50'), rit('2026-12-08', '07:10'), rit('2026-12-15', '07:05'), rit('2026-12-17', '19:00'),
      rit('2026-12-05', '10:20'), rit('2026-12-12', '10:40'), rit('2026-12-19', '10:35')];
    const { dayTimes, keep } = deriveDayTimes({ activities, today: '2026-12-28' });
    assert.deepEqual(dayTimes, { week: ['07:00', '12:30', '18:30'], weekend: ['10:30', '13:00', '17:00'], usual: { week: 0, weekend: 0 }, auto: true });
    assert.equal(keep, false); // nog geen vier weken
  });
  it('bewaart pas met vier weken historie; zonder historie de standaard', () => {
    const activities = ['2026-11-10', '2026-11-17', '2026-12-01'].map(d => rit(d, '20:00'));
    assert.equal(deriveDayTimes({ activities, today: '2026-12-28' }).keep, true);
    const { auto, ...leeg } = deriveDayTimes({ activities: [], today: '2026-12-28' }).dayTimes;
    assert.deepEqual(leeg, DEFAULT_DAY_TIMES);
  });
  it('controleert de invoer', () => {
    assert.deepEqual(parseDayTimes({ ...DEFAULT_DAY_TIMES, x: 1 }), { dayTimes: DEFAULT_DAY_TIMES });
    for (const fout of [{}, { ...DEFAULT_DAY_TIMES, week: ['07:00', '06:00', '18:00'] }, { ...DEFAULT_DAY_TIMES, week: ['07:00', '12:00', '24:00'] }, { ...DEFAULT_DAY_TIMES, weekend: ['04:00', '12:00', '18:00'] },
      { ...DEFAULT_DAY_TIMES, usual: { week: 3, weekend: 0 } }]) assert.ok(parseDayTimes(fout).error);
  });
});
