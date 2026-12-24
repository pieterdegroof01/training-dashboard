'use strict';
// PM4: gekozen intensiteit (canon:PER-31) en de start van een nieuw plan
// (canon:PER-32), via planWeek zoals het echte weekplan.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../engine');
const CANON = require('../canonConstants.generated');
const { buildMacrocycle, goalsToGoalSet } = require('../planner');
const { mergeAvailabilityView, parseWeekPattern } = require('../availability');
const { addDaysISO } = require('../planOverview');
const { planWeek } = require('../planWeek');
const { POPULATION_PRIORS } = require('../athleteParams');
const { planStartFor } = require('../planStart');

const MA = '2026-07-13', VOLGENDE = '2026-07-20', NU = Date.parse('2026-07-15T10:00:00Z');
const HARD = new Set(['threshold', 'vo2max', 'tempo_blocks', 'critical_speed', 'race_sim', 'tt_pace', 'sweetspot', 'tempo', 'over_under', 'anaerobic', 'long_tempo', 'strides', 'first_interval']);

function plan({ sport = 'cycling', dagen, minuten = 75, intensity, mode = null, activities, thresholdPace = null }) {
  const { pattern } = parseWeekPattern(dagen.map(day => ({ day, minutes: minuten, modalities: [sport] })), MA);
  const goalEvents = mode ? [] : engine.normalizeGoalEvents([{ name: 'Doel', date: addDaysISO(VOLGENDE, 7 * 7 + 6), priority: 'A', sport, preset: sport === 'running' ? '10k' : 'time_trial' }]);
  const goals = engine.effectiveGoals(mode ? { mode } : {}, goalEvents, NU);
  const settings = { ...(intensity ? { intensity } : {}), ftp: 250, ftpDate: '2026-07-10' };
  const tp = engine.computeTrainingPlan({ goals: mode ? { mode } : {}, goalEvents, planWeeklyHours: dagen.length * minuten / 60 }, { settings, nowMs: NU, metrics: { ctl: 45 } });
  const rows = buildMacrocycle(goalsToGoalSet(goals, null, NU, goalEvents), tp, NU);
  const meso = rows.find(r => r.week_start === VOLGENDE);
  assert.equal(meso.is_deload, false, 'de proefweek is een belastingsweek');
  return planWeek({ fixedSessions: [], derivedRoles: {}, params: { ...POPULATION_PRIORS }, nowMs: NU, meso, weekPlan: {},
    slots: mergeAvailabilityView([], {}, VOLGENDE, addDaysISO(VOLGENDE, 6), pattern),
    state: { ftp: 250, thresholdPace, settings, activities, runningDailyETL: {}, hevyWorkouts: [], templatesById: {} } }).plan;
}
const historie = (type, dagen, min) => [0, 1, 2, 3, 4, 5].flatMap(w => dagen.map(d => ({
  type, start_date: addDaysISO(MA, d - 7 * w) + 'T08:00:00Z', moving_time: min * 60, distance: min * (type === 'Run' ? 180 : 450) }))).filter(a => a.start_date < '2026-07-15');
const ritten = historie('Ride', [0, 1, 3, 5, 6], 75), lopen = historie('Run', [0, 1, 3, 5, 6], 40);
const VIJF = ['monday', 'tuesday', 'thursday', 'saturday', 'sunday'];
const harde = p => p.prescriptions.filter(x => (x.target_if || 0) >= 0.8 || ['threshold', 'vo2max', 'race_sim', 'tempo_blocks', 'critical_speed'].includes(x.session_type));

describe('gekozen intensiteit (canon:PER-31)', () => {
  const fiets = o => plan({ dagen: VIJF, activities: ritten, ...o });
  const hit = p => p.prescriptions.filter(x => HARD.has(x.session_type) && !['sweetspot', 'tempo'].includes(x.session_type));
  for (const mode of [null, 'ftp']) {
    test(`fietsen, doel ${mode || 'tijdrit'}: rustig geen, gewoon één, stevig twee met 48 uur ertussen`, () => {
      const rustig = fiets({ mode, intensity: 'easy' });
      assert.ok(rustig.prescriptions.length >= 3);
      assert.deepEqual(rustig.prescriptions.filter(x => HARD.has(x.session_type)).map(x => x.session_type), []);
      assert.equal(hit(fiets({ mode, intensity: 'normal' })).length, CANON.INTENSITY_NORMAL_HIT_SESSIONS);
      const twee = hit(fiets({ mode, intensity: 'hard' })).map(x => Date.parse(x.prescribed_date)).sort();
      assert.equal(twee.length, CANON.INTENSITY_HARD_HIT_SESSIONS);
      assert.ok(twee[1] - twee[0] >= CANON.MIN_HOURS_BETWEEN_HIT * 36e5);
    });
  }
  test('stevig met te weinig ritten wordt gewoon, met uitleg', () => {
    const p = fiets({ intensity: 'hard', dagen: VIJF.slice(0, CANON.INTENSITY_HARD_MIN_RIDES - 1) });
    assert.equal(hit(p).length, 1);
    assert.ok(p.diagnostics.constraints.some(c => c.kind === 'intensity_few_rides'));
  });
  test('lopen: rustig zonder kwaliteitsloop, gewoon met één (canon:LOP-09)', () => {
    const loop = intensity => plan({ sport: 'running', dagen: VIJF, minuten: 60, activities: lopen, thresholdPace: 300, intensity });
    assert.equal(harde(loop('easy')).length, 0);
    assert.equal(harde(loop('normal')).length, 1);
    assert.deepEqual(loop('normal').prescriptions, loop(undefined).prescriptions);
  });
});

describe('start van een nieuw plan (canon:PER-32)', () => {
  const rijen = (planStart, extra = {}) => engine.computeMacrocycle({ nowMs: NU, ctl: 0, weeklyHours: 3, planStart, ...extra }).rows;
  test('zonder A-doel is elke startweek blokweek 1, daarna 3 op 1', () => {
    for (let w = 0; w < 4; w++) {
      const start = addDaysISO(MA, 7 * w), r = rijen(start).filter(x => x.week_start >= start);
      assert.deepEqual(r.slice(0, 5).map(x => x.is_deload), [false, false, false, true, false], start);
    }
  });
  test('zonder startdatum, of met een oudere, verandert er niets aan het ritme na een A-doel', () => {
    assert.deepEqual(rijen(null), rijen(undefined));
    const extra = { events: [{ name: 'A', date: '2026-07-05', priority: 'A', sport: 'cycling' }] };
    assert.deepEqual(rijen('2026-03-02', extra), rijen(null, extra));
  });
  test('met een A-doel is de startweek nooit herstel en blijft de rest staan', () => {
    for (let n = 6; n < 10; n++) {
      const extra = { events: [{ name: 'A', date: addDaysISO(MA, 7 * n + 6), priority: 'A', sport: 'running' }] };
      const zonder = rijen(null, extra), met = rijen(MA, extra);
      assert.equal(met[0].is_deload, false);
      assert.deepEqual(met.slice(1).map(x => x.is_deload), zonder.slice(1).map(x => x.is_deload));
    }
  });
  test('de week na een A-doel blijft herstel, ook als startweek', () => {
    assert.equal(rijen(MA, { events: [{ name: 'A', date: '2026-07-12', priority: 'A', sport: 'cycling' }] })[0].is_deload, true);
  });
  test('wie al een lopend plan heeft, houdt zijn blokritme', () => {
    const sessie = [{ type: 'cycling', source: 'planner' }];
    assert.equal(planStartFor({}, {}, VOLGENDE), VOLGENDE);
    assert.equal(planStartFor({ planStart: '2026-06-01' }, { '2026-07-14': sessie }, VOLGENDE), '2026-06-01');
    assert.equal(planStartFor({}, { '2026-07-14': sessie }, VOLGENDE), null);
    assert.equal(planStartFor({ planStart: VOLGENDE }, { '2026-07-21': sessie }, VOLGENDE), VOLGENDE);
    assert.equal(planStartFor({ planStart: '2026-01-05' }, { '2026-03-14': sessie }, VOLGENDE), VOLGENDE);
  });
});
