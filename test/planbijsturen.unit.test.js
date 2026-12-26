'use strict';
// PLA3: bijsturen van het plan, puur (planAdjust.js, planWeek.js, planner.js).
// De opslag en de routes staan in goalplan.unit.test.js.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../planAdjust');
const planner = require('../planner');
const engine = require('../engine');
const { planWeek, planToGoal, trainingGap } = require('../planWeek');
const { addDaysISO } = require('../planOverview');
const { invoer, START } = require('./plan-scenarios');
const CANON = require('../canonConstants.generated');

const TARGETS = { ftp: 250, ftpIndoor: null, thresholdPace: 290 };
// Deze en de volgende week gepland, zoals een account ze heeft staan. weken: eerst zoveel
// weken alsof ze gehaald zijn.
function plan(naam, { over = {}, tot = 2 } = {}) {
  const s = invoer(naam, over);
  const r = planToGoal({ ...s.input, rows: s.rows.slice(0, tot), from: START, slotsFor: s.slotsFor, weekPlan: {} });
  return { ...s, weekPlan: r.weekPlan };
}
const alle = wp => Object.keys(wp).sort().flatMap(date => wp[date].map(s => ({ date, s })));
const hard = wp => alle(wp).filter(x => planner.isHardSession(x.s) && !x.s.recoveryHit);
const zet = (wp, date, s, over) => ({ ...wp, [date]: wp[date].map(x => (x === s ? { ...x, ...over } : x)) });
const stuur = (p, weekPlan, today, extra = {}) => A.adjustEvents({ weekPlan, today, activities: p.input.state.activities, settings: p.input.state.settings, targets: TARGETS,
  slotsFor: d => p.slotsFor(planner.getMondayOf(d)).filter(x => x.slot_date === d),
  ceilingsFor: wp => engine.cyclingCeilingsForPlan(wp, { nowMs: Date.parse(today + 'T06:00:00Z') }), schedule: p.rows, ...extra });
const kort = wp => alle(wp).map(({ date, s }) => [date, s.type, s.sessionType || s.split, s.duration, (s.workout || {}).id || null]);

describe('canon:PLA-04 gemist en extra', () => {
  test('een gemiste rustige training vervalt: er verandert niets', () => {
    const p = plan('fietser');
    const x = alle(p.weekPlan).find(y => y.s.type === 'cycling' && !planner.isHardSession(y.s));
    const wp = zet(p.weekPlan, x.date, x.s, { missed: true });
    const r = stuur(p, wp, addDaysISO(x.date, 1));
    assert.deepEqual(r.changes, []);
    assert.deepEqual(r.weekPlan, wp);
  });

  for (const naam of ['fietser', 'halveMarathon', 'gevorderdeFietser', 'marathon', 'weinigTijd', 'masters']) {
    test(`${naam}: een gemiste harde training schuift alleen met genoeg rust, anders komt de stap terug`, () => {
      const p = plan(naam);
      const x = hard(p.weekPlan).find(y => y.s.planStep);
      assert.ok(x, 'geen harde training met stap');
      const wp = zet(p.weekPlan, x.date, x.s, { missed: true });
      const today = addDaysISO(x.date, 1);
      const r = stuur(p, wp, today);
      const swap = r.changes.filter(c => c.kind === 'gemist');
      for (const c of r.changes) {
        assert.ok(Object.keys(c.days).length <= CANON.MISSED_SESSION_MAX_DAYS_CHANGED);
        assert.ok(c.reden.length > 20 && !c.reden.includes('undefined'), c.reden);
      }
      const zondag = addDaysISO(START, 6);
      if (swap.length) {
        const [dag] = Object.keys(swap[0].days);
        assert.ok(dag >= today && dag <= zondag);
        const verplaatst = r.weekPlan[dag].find(s => (s.workout || {}).id === x.s.workout.id);
        assert.ok(verplaatst && !verplaatst.missed);
        // Rust van canon:PER-23 tot elke andere harde training.
        for (const h of alle(r.weekPlan)) {
          if (h.date === dag || !planner.isHardSession(h.s)) continue;
          assert.ok(Math.abs(Date.parse(h.date) - Date.parse(dag)) >= CANON.MIN_HOURS_BETWEEN_HIT * 36e5, `${h.date} te dicht op ${dag}`);
        }
        // Het aantal trainingen groeit niet: nooit stapelen.
        assert.equal(alle(r.weekPlan).length, alle(wp).length);
      } else {
        const next = hard(r.weekPlan).find(y => y.date > zondag && y.s.sessionType === x.s.sessionType);
        if (next && next.s.planStep) assert.ok(next.s.workout.niveau <= x.s.workout.niveau, 'de stap gaat omhoog na een gemiste training');
      }
      // Twee keer achter elkaar verandert de tweede keer niets.
      const again = stuur(p, r.weekPlan, today, { handled: r.handled });
      assert.deepEqual(again.changes, []);
      assert.deepEqual(kort(again.weekPlan), kort(r.weekPlan));
    });
  }

  test('een loop schuift nooit binnen 2 dagen van de lange loop', () => {
    const p = plan('halveMarathon');
    const x = hard(p.weekPlan)[0];
    const r = stuur(p, zet(p.weekPlan, x.date, x.s, { missed: true }), addDaysISO(x.date, 1));
    const week = alle(r.weekPlan).filter(y => y.date <= addDaysISO(START, 6) && y.s.type === 'running' && !y.s.missed);
    const lang = week.reduce((a, b) => (b.s.duration > a.s.duration ? b : a));
    for (const h of week.filter(y => planner.isHardSession(y.s))) assert.ok(Math.abs(Date.parse(h.date) - Date.parse(lang.date)) >= 2 * 864e5);
  });

  test('een extra harde rit laat de volgende harde training opschuiven', () => {
    const p = plan('fietser');
    const x = hard(p.weekPlan).find(y => y.date > START && y.s.type === 'cycling');
    const dag = addDaysISO(x.date, -1);
    // NP 230 bij FTP 250 is IF 0,92.
    const rit = { id: 9001, type: 'Ride', start_date: dag + 'T17:00:00Z', moving_time: 3600, weighted_average_watts: 230, average_watts: 225, device_watts: true, powerSource: 'measured' };
    const r = stuur({ ...p, input: { ...p.input, state: { ...p.input.state, activities: [...p.input.state.activities, rit] } } }, p.weekPlan, dag);
    const c = r.changes.find(y => y.kind === 'extra');
    assert.ok(c, 'geen wijziging');
    assert.ok(Object.keys(c.days).length <= CANON.MISSED_SESSION_MAX_DAYS_CHANGED);
    assert.ok(!r.weekPlan[x.date].some(s => planner.isHardSession(s)), 'nog steeds hard binnen 48 uur');
    assert.equal(r.handled['extra:9001'], dag);
  });

  test('te zwaar of deels gehaald: dezelfde stap volgende week, niet hoger', () => {
    const p = plan('fietser');
    const [a, b] = [hard(p.weekPlan)[0], hard(p.weekPlan).find(y => y.date >= addDaysISO(START, 7))];
    assert.ok(b.s.workout.niveau > a.s.workout.niveau);
    const klaar = { completionScore: 9, matchedActivityId: 1 };
    const na = over => {
      const r = stuur(p, zet(p.weekPlan, a.date, a.s, { ...klaar, ...over }), addDaysISO(a.date, 1));
      return hard(r.weekPlan).find(y => y.date === b.date).s.workout.niveau;
    };
    assert.equal(na({ execution: { uitkomst: 'gehaald' } }), b.s.workout.niveau);
    assert.equal(na({ execution: { uitkomst: 'gehaald' }, rpe: 10 }), a.s.workout.niveau);
    assert.equal(na({ execution: { uitkomst: 'deels' } }), a.s.workout.niveau);
    assert.ok(na({ execution: { uitkomst: 'niet' } }) <= a.s.workout.niveau);
    // Gedaan maar nog niet beoordeeld: afwachten.
    assert.equal(na({}), b.s.workout.niveau);
  });

  test('door de coach ingekort telt als deels: de stap komt terug', () => {
    const p = plan('fietser');
    const [a, b] = [hard(p.weekPlan)[0], hard(p.weekPlan).find(y => y.date >= addDaysISO(START, 7))];
    const r = stuur(p, zet(p.weekPlan, a.date, a.s, { source: 'coach', planStep: { ...a.s.planStep, ingekort: true } }), START);
    assert.equal(hard(r.weekPlan).find(y => y.date === b.date).s.workout.niveau, a.s.workout.niveau);
  });
});

describe('canon:PLA-05 week weg', () => {
  const acts = (...dagen) => dagen.map((d, i) => ({ id: i, type: 'Ride', start_date: d + 'T09:00:00Z', moving_time: 3600 }));
  test('de grens ligt op 7 volle dagen zonder training', () => {
    assert.equal(trainingGap(acts('2026-12-20'), '2026-12-27'), null); // 6 dagen ertussen
    assert.deepEqual(trainingGap(acts('2026-12-20'), '2026-12-28'), { from: '2026-12-20', until: '2026-12-27', days: 7, open: true, long: false });
    assert.equal(trainingGap(acts('2026-12-01', '2026-12-10', '2026-12-26'), '2026-12-27').open, false);
    assert.equal(trainingGap(acts('2026-11-20'), '2026-12-28').long, true);
    assert.equal(trainingGap([], '2026-12-28'), null);
  });

  for (const naam of ['fietser', 'halveMarathon', 'gevorderdeFietser']) {
    test(`${naam}: harde training een stap lager, lange een kwart korter, daarna weer verder`, () => {
      const s = invoer(naam);
      const eerst = plan(naam);
      const h = hard(eerst.weekPlan)[0];
      // De eerste week gedaan tot en met de harde training, daarna 8 dagen niets.
      const sport = h.s.type, type = sport === 'running' ? 'Run' : 'Ride';
      const gedaan = zet(eerst.weekPlan, h.date, h.s, { completionScore: 9, matchedActivityId: 77, execution: { uitkomst: 'gehaald' } });
      const activities = [...s.input.state.activities, { id: 77, type, start_date: h.date + 'T17:00:00Z', moving_time: h.s.duration * 60, distance: h.s.duration * 60 * 3 }];
      const today = addDaysISO(START, 14);
      const nowMs = Date.parse(today + 'T06:00:00Z');
      const wp = Object.fromEntries(Object.entries(gedaan).filter(([d]) => d <= today).map(([d, l]) => [d, l.map(x => (x.completionScore === undefined ? { ...x, missed: true } : x))]));
      const row = s.rows.find(r => r.week_start === today);
      const maak = acts2 => planWeek({ ...s.input, nowMs, state: { ...s.input.state, activities: acts2 }, meso: row, slots: s.slotsFor(today), weekPlan: wp }).weekPlan;
      const week = maak(activities);
      const van = alle(week).filter(y => y.date >= today && y.s.type === sport);
      const nieuw = van.find(y => y.s.planStep);
      const voor = Math.max(...activities.filter(a => a.type === type && a.start_date.slice(0, 10) >= addDaysISO(h.date, -28)).map(a => a.moving_time / 60));
      const lang = Math.max(...van.map(y => y.s.duration));
      assert.ok(lang <= Math.max(Math.round(voor * CANON.MISSED_WEEK_LONG_FACTOR), nieuw ? nieuw.s.duration : 0) + 1, `lange sessie ${lang} na ${voor}`);
      if (nieuw) {
        assert.ok(nieuw.s.workout.niveau <= h.s.workout.niveau, 'niet hoger dan voor de pauze');
        assert.equal(nieuw.s.planStep.reden, 'week_weg');
      }
    });
  }
});

describe('canon:PLA-06 slecht herstel', () => {
  test('een slechte dag maakt alleen vandaag lichter', () => {
    const p = plan('fietser');
    const x = hard(p.weekPlan)[0];
    const r = stuur(p, p.weekPlan, x.date, { poor: { reden: 'readiness 38/100' } });
    const c = r.changes.find(y => y.regel === 'PLA-06');
    assert.deepEqual(Object.keys(c.days), [x.date]);
    assert.match(c.reden, /readiness 38/);
    const nu = r.weekPlan[x.date].find(s => s.type === x.s.type);
    assert.ok(!planner.isHardSession(nu) || nu.workout.niveau < x.s.workout.niveau);
    // Op een rustige dag verandert er niets.
    const rustig = alle(p.weekPlan).find(y => y.date < addDaysISO(START, 7) && y.s.type === 'cycling' && !planner.isHardSession(y.s) && !p.weekPlan[y.date].some(s => planner.isHardSession(s)));
    assert.deepEqual(stuur(p, p.weekPlan, rustig.date, { poor: { reden: 'x' } }).changes, []);
  });

  test('drie van zeven dagen: de herstelweek begint maandag, behalve als het al rustig is', () => {
    const rows = [0, 7, 14].map(d => ({ week_start: addDaysISO(START, d), phase: 'base', is_deload: false }));
    const today = addDaysISO(START, 3);
    const dagen = n => Array.from({ length: n }, (_, i) => addDaysISO(today, -2 * i));
    assert.equal(A.earlyRecovery({ poorDays: dagen(2), today, rows }), null);
    assert.deepEqual(A.earlyRecovery({ poorDays: dagen(3), today, rows }), { week: addDaysISO(START, 7) });
    assert.equal(A.earlyRecovery({ poorDays: [today, addDaysISO(today, -7), addDaysISO(today, -8)], today, rows }), null);
    assert.equal(A.earlyRecovery({ poorDays: dagen(3), since: addDaysISO(START, 7), today, rows }), null);
    assert.deepEqual(A.earlyRecovery({ poorDays: dagen(3), today, rows: [{ ...rows[0], is_deload: true }, rows[1]] }), { dropShort: true });
    assert.deepEqual(A.earlyRecovery({ poorDays: dagen(3), today, rows: [rows[0], { ...rows[1], phase: 'taper' }] }), { dropShort: true });
  });

  test('na een vervroegde herstelweek telt het blok opnieuw en blijft de doeldatum staan', () => {
    const events = engine.normalizeGoalEvents([{ id: 1, name: 'T', date: '2027-05-16', priority: 'A', sport: 'cycling', preset: 'time_trial' }]);
    const rijen = recoveryWeeks => engine.computeMacrocycle({ events, nowMs: Date.parse(START + 'T06:00:00Z'), ctl: 45, goalType: 'event', recoveryWeeks }).rows;
    const [gewoon, vroeg] = [rijen([]), rijen([addDaysISO(START, 7)])];
    assert.equal(gewoon.length, vroeg.length);
    assert.equal(vroeg[1].is_deload, true);
    const taper = r => r.filter(w => w.phase === 'taper' || w.phase === 'race_week').map(w => w.week_start);
    assert.deepEqual(taper(vroeg), taper(gewoon));
    const deloads = vroeg.map((w, i) => (w.is_deload ? i : -1)).filter(i => i >= 0);
    for (let i = 1; i < deloads.length; i++) assert.ok(deloads[i] - deloads[i - 1] > CANON.MIN_LOAD_WEEKS_BETWEEN_RECOVERY, `herstelweken ${deloads}`);
  });

  test('in een herstelweek vervalt alleen de korte prikkel', () => {
    const p = plan('fietser', { tot: 6 });
    const prikkel = alle(p.weekPlan).find(x => x.s.recoveryHit);
    assert.ok(prikkel, 'geen korte prikkel in zes weken');
    const today = planner.getMondayOf(prikkel.date);
    const r = stuur(p, p.weekPlan, today, { dropShort: true });
    assert.deepEqual(Object.keys(r.changes[0].days), [prikkel.date]);
    assert.ok(!r.weekPlan[prikkel.date].some(s => s.recoveryHit));
    assert.equal(r.weekPlan[prikkel.date].length, p.weekPlan[prikkel.date].length);
  });
});

describe('canon:PLA-08 nieuwe drempel', () => {
  test('andere FTP en ander tempo: alleen doelwaarden, geen dag, stap, duur of belasting', () => {
    const p = plan('fietser', { tot: 8 });
    const oud = { ftp: 250, ftpIndoor: null, thresholdPace: 300 }, nieuw = { ftp: 270, ftpIndoor: null, thresholdPace: 285 };
    const r = A.retargetPlan(p.weekPlan, oud, nieuw, START);
    const vast = wp => alle(wp).map(({ date, s }) => [date, s.type, s.sessionType, s.duration, s.targetTSS, s.planStep || null, (s.workout || {}).id]);
    assert.deepEqual(vast(r), vast(p.weekPlan));
    const wissel = s => (s.blokken || []).flatMap(b => [b, b.herstelBlok].filter(Boolean));
    let n = 0;
    for (const { date, s } of alle(p.weekPlan)) {
      const na = r[date][p.weekPlan[date].indexOf(s)];
      wissel(s).forEach((b, i) => { if (b.wattMax > 0) { n++; assert.ok(Math.abs(wissel(na)[i].wattMax / b.wattMax - 270 / 250) < 0.02, `${b.wattMax} → ${wissel(na)[i].wattMax}`); } });
    }
    assert.ok(n > 20);
    // Het plan dat de planner met de nieuwe FTP zou maken heeft dezelfde watts per blok.
    const terug = A.retargetPlan(r, nieuw, oud, START);
    assert.ok(alle(terug).every(({ date, s }) => wissel(s).every((b, i) => Math.abs((b.wattMax || 0) - (wissel(p.weekPlan[date][terug[date].indexOf(s)])[i].wattMax || 0)) <= 1)));
  });
  test('gedaan, zelf ingevuld en vast blijven staan', () => {
    const blok = { type: 'work', zone: 'Z4', duration: 10, wattMin: 260, wattMax: 265 };
    const wp = { [START]: [{ type: 'cycling', source: 'planner', completionScore: 9, blokken: [{ ...blok, wattMin: 228, wattMax: 263 }] },
      { type: 'cycling', source: 'planner', pinned: true, blokken: [blok] }, { type: 'cycling', blokken: [blok] }] };
    assert.deepEqual(A.retargetPlan(wp, { ftp: 250 }, { ftp: 300 }, START), wp);
  });
});

describe('canon:PLA-07 eigen keuzes', () => {
  const today = START;
  test('zelf bewerkt wordt vastgezet, weggehaald wordt onthouden, de rest blijft van het plan', () => {
    const { weekPlan } = plan('fietser');
    const [a, b] = alle(weekPlan).filter(x => x.s.type === 'cycling');
    const na = JSON.parse(JSON.stringify(weekPlan));
    na[a.date].find(s => s.type === 'cycling').duration = 33;
    na[b.date] = na[b.date].filter(s => s.type !== 'cycling');
    const r = A.ownChoices({ before: weekPlan, after: na, today });
    assert.equal(r.weekPlan[a.date].find(s => s.type === 'cycling').pinned, true);
    assert.deepEqual(r.removed, [{ date: b.date, sport: 'cycling' }]);
    assert.equal(alle(r.weekPlan).filter(x => x.s.pinned).length, 1);
    assert.equal(planner.isReplaceableSession(r.weekPlan[a.date].find(s => s.pinned), a.date, START, addDaysISO(START, 6), today), false);
  });
  test('andere sleutelvolgorde en afgeleide velden zijn geen wijziging', () => {
    const { weekPlan } = plan('fietser');
    const draai = v => (Array.isArray(v) ? v.map(draai) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).reverse().map(k => [k, draai(v[k])])) : v);
    const na = Object.fromEntries(Object.entries(draai(weekPlan)).map(([d, l]) => [d, l.map(s => ({ ...s, tss: 1, duur_min: 2 }))]));
    const r = A.ownChoices({ before: weekPlan, after: na, today });
    assert.ok(!alle(r.weekPlan).some(x => x.s.pinned));
    assert.deepEqual(r.removed, []);
  });
  test('een oude kopie van de pagina zet een automatische wijziging niet terug', () => {
    const { weekPlan } = plan('fietser');
    const x = hard(weekPlan)[0];
    const nieuw = { ...weekPlan, [x.date]: [A.easyVersion(x.s, x.date, TARGETS)] };
    const autoWrites = [{ at: 'x', days: A.diffDays(weekPlan, nieuw, today) }];
    const r = A.ownChoices({ before: nieuw, after: weekPlan, today, autoWrites });
    assert.ok(A.sameDay(r.weekPlan[x.date], nieuw[x.date]));
    assert.deepEqual(r.removed, []);
  });
  test('een training weghalen die het plan net zelf neerzette, blijft weg', () => {
    const { weekPlan } = plan('fietser');
    const autoWrites = [{ at: 'x', days: A.diffDays({}, weekPlan, today) }];
    const x = alle(weekPlan).find(y => y.s.type === 'cycling' && weekPlan[y.date].length === 1);
    const { [x.date]: weg, ...na } = weekPlan;
    const r = A.ownChoices({ before: weekPlan, after: na, today, autoWrites });
    assert.equal(r.weekPlan[x.date], undefined);
    assert.deepEqual(r.removed, [{ date: x.date, sport: 'cycling' }]);
    // Een pagina van voor de weekrun kent nog geen enkele van die dagen.
    assert.deepEqual(kort(A.ownChoices({ before: weekPlan, after: {}, today, autoWrites }).weekPlan), kort(weekPlan));
  });
  test('bijsturen raakt vaste, eigen, verplaatste en coachtrainingen niet', () => {
    const p = plan('fietser', { over: { vast: [{ day: 'friday', modality: 'running', zone: 'Z2', duration: 45 }] } });
    assert.ok(alle(p.weekPlan).some(y => y.s.source === 'fixed'));
    const x = hard(p.weekPlan).find(y => y.s.planStep);
    for (const eigen of [{}, { pinned: true }, { source: 'coach' }, { source: undefined, aiGenerated: undefined }]) {
      // Alles behalve de gemiste training is van de atleet zelf.
      const wp = Object.fromEntries(Object.entries(p.weekPlan).map(([d, l]) => [d, l.map(s => (s === x.s ? { ...s, missed: true } : s.source === 'fixed' ? s : { ...s, ...eigen }))]));
      const today2 = addDaysISO(x.date, 1);
      const activities = [...p.input.state.activities, { id: 9002, type: 'Ride', start_date: today2 + 'T06:00:00Z', moving_time: 5400, weighted_average_watts: 235, average_watts: 230, device_watts: true, powerSource: 'measured' }];
      const r = stuur({ ...p, input: { ...p.input, state: { ...p.input.state, activities } } }, wp, today2, { poor: { reden: 'x' }, dropShort: true });
      // Zonder eigen keuze stuurt dezelfde invoer wel bij.
      if (!Object.keys(eigen).length) { assert.ok(r.changes.length); continue; }
      assert.deepEqual(r.changes, []);
      assert.deepEqual(r.weekPlan, wp);
    }
  });
});

describe('terugzetten', () => {
  test('zet de dagen terug, vastgezet, en alleen zolang er niets anders is veranderd', () => {
    const p = plan('fietser');
    const x = hard(p.weekPlan)[0];
    const r = stuur(p, p.weekPlan, x.date, { poor: { reden: 'x' } });
    const doc = A.addChanges({ changes: [] }, r.changes, Date.parse(x.date));
    const [c] = doc.changes;
    const terug = A.undoChange(c, r.weekPlan, x.date).weekPlan;
    assert.deepEqual(kort(terug), kort(p.weekPlan));
    assert.ok(terug[x.date].find(s => s.planStep).pinned);
    // Daarna laat het plan deze training met rust.
    assert.deepEqual(stuur(p, terug, x.date, { poor: { reden: 'x' } }).changes, []);
    const anders = zet(r.weekPlan, x.date, r.weekPlan[x.date][0], { duration: 5 });
    assert.match(A.undoChange(c, anders, x.date).error, /nog veranderd/);
    assert.match(A.undoChange(c, r.weekPlan, addDaysISO(x.date, 1)).error, /voorbij/);
    assert.match(A.undoChange({ ...c, status: 'teruggezet' }, r.weekPlan, x.date).error, /al teruggezet/);
  });
});

describe('canon:PLA-09 voorstellen', () => {
  const doel = { id: 1, name: '10 km', date: '2027-03-21', priority: 'A', sport: 'running', preset: '10k' };
  const basis = (over = {}) => A.planBasis({ goalEvents: [doel], goals: {}, settings: { weekPattern: { from: START, slots: [{ day: 'monday', minutes: 60, modalities: ['running'], time_of_day: null }] } }, patterns: [], ...over });
  const wil = (current, extra = {}) => A.wantedProposals({ accepted: basis(), current, today: START, ...extra });
  test('andere datum, nieuw doel, weg doel en andere week geven een voorstel met reden', () => {
    assert.deepEqual(wil(basis()), []);
    assert.match(wil(basis({ goalEvents: [{ ...doel, date: '2027-04-04' }] }))[0].reden, /10 km gaat van 21 maart naar 4 april/);
    assert.match(wil(basis({ goalEvents: [doel, { ...doel, id: 2, name: 'Tocht', date: '2027-05-01' }] }))[0].reden, /Tocht op 1 mei is nieuw/);
    assert.match(wil(basis({ goalEvents: [] }))[0].reden, /is weg/);
    const w = wil(basis({ settings: { weekPattern: { from: START, slots: [{ day: 'tuesday', minutes: 60, modalities: ['running'], time_of_day: null }] } } }))[0];
    assert.equal(w.kind, 'vaste_week');
    assert.deepEqual(w.options.map(o => o.id), ['toepassen', 'houden']);
  });
  test('een andere naam of een verlopen doel vraagt niets', () => {
    assert.deepEqual(wil(basis({ goalEvents: [{ ...doel, name: 'Tien' }] })), []);
    assert.deepEqual(A.wantedProposals({ accepted: basis(), current: basis({ goalEvents: [] }), today: '2027-03-22' }), []);
  });
  test('een lange pauze en een doel in gevaar vragen een keuze', () => {
    assert.equal(wil(basis(), { gap: { from: '2026-11-20', days: 37, long: true } })[0].kind, 'herstart');
    const w = { kind: 'run_goal_tight', date: doel.date, name: doel.name, weeksNeeded: 15, weeksLeft: 12, options: [{ kind: 'later', date: '2027-04-11' }, { kind: 'shorter', preset: '5k', date: doel.date }, { kind: 'continue' }] };
    const [p] = wil(basis(), { warnings: [w] });
    assert.deepEqual(p.options.map(o => o.id), ['later', 'korter', 'doorgaan']);
    assert.equal(p.options[0].label, 'Kies 11 april');
    assert.deepEqual(wil(basis(), { warnings: [w], knownWarnings: [A.warningKey(w)] }), []);
  });
  test('een besloten voorstel komt niet terug, een vervallen voorstel wel', () => {
    const nu = Date.parse(START);
    const wanted = wil(basis({ goalEvents: [] }));
    const { proposals, fresh } = A.syncProposals([], wanted, nu);
    assert.equal(fresh.length, 1);
    assert.equal(A.syncProposals(proposals, wanted, nu + 1).fresh.length, 0);
    assert.equal(A.syncProposals(proposals.map(p => ({ ...p, status: 'afgewezen' })), wanted, nu + 1).fresh.length, 0);
    const weg = A.syncProposals(proposals, [], nu + 1).proposals;
    assert.equal(weg.filter(p => p.status === 'open').length, 0);
    assert.equal(A.syncProposals(weg, wanted, nu + 2).fresh.length, 1);
  });
});
