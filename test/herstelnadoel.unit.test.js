'use strict';
// canon:PER-30: herstel na een wedstrijd schaalt met sport en duur, voor A-,
// B- en C-doelen. Canon: docs/PeakForm_Trainingstheorie.md, sectie "Meerdere
// doelen: A-, B- en C-prioriteit" (alinea Herstel na een wedstrijd).
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const CANON = require('../canonConstants.generated');
const { normalizeGoalEvents, eventDayConstraintForDate, postEventRecovery, computeMacrocycle } = require('../engine');
const planner = require('../planner');
const { solveWeek, normalizeFixedSessions, applyFixedSessions, fixedSkipNotes } = planner;
const { slot, mesoRow, planParams, runProfile } = require('./helpers');

const run = (extra) => ({ sport: 'running', priority: 'B', ...extra });
const ride = (extra) => ({ sport: 'cycling', priority: 'B', ...extra });

describe('PER-30: postEventRecovery', () => {
  test('banden komen uit het register', () => {
    assert.deepEqual(CANON.RECOVERY_BANDS, CANON.CANON_REGELS['PER-30'].parameters.recoveryBands.waarde);
  });
  test('lopen per duur', () => {
    assert.deepEqual(postEventRecovery(run({ duration_min: 22 })), { easyDays: 2, noRunDays: 0, minutes: 22 });
    assert.deepEqual(postEventRecovery(run({ duration_min: 45 })), { easyDays: 3, noRunDays: 1, minutes: 45 });
    assert.deepEqual(postEventRecovery(run({ duration_min: 105 })), { easyDays: 4, noRunDays: 2, minutes: 105 });
    assert.deepEqual(postEventRecovery(run({ duration_min: 215 })), { easyDays: 7, noRunDays: 3, minutes: 215 });
  });
  test('grenzen vallen in de kortere band', () => {
    assert.equal(postEventRecovery(run({ duration_min: 30 })).easyDays, 2);
    assert.equal(postEventRecovery(run({ duration_min: 150 })).easyDays, 4);
    assert.equal(postEventRecovery(ride({ duration_min: 150 })).easyDays, 1);
  });
  test('fietsen: nooit een dag zonder lopen', () => {
    assert.deepEqual(postEventRecovery(ride({ duration_min: 60 })), { easyDays: 1, noRunDays: 0, minutes: 60 });
    assert.deepEqual(postEventRecovery(ride({ duration_min: 300 })), { easyDays: 2, noRunDays: 0, minutes: 300 });
  });
  test('trail +1 op beide, meerdaags +1 Z2-dag', () => {
    assert.deepEqual(postEventRecovery(run({ duration_min: 105, surface: 'trail' })), { easyDays: 5, noRunDays: 3, minutes: 105 });
    assert.deepEqual(postEventRecovery(ride({ duration_min: 180, days: 3 })), { easyDays: 3, noRunDays: 0, minutes: 180 });
  });
  test('zonder duur: typische duur van de loopsnelkeuze, anders één Z2-dag', () => {
    assert.equal(postEventRecovery(run({ preset: 'half_marathon' })).minutes, 110);
    assert.equal(postEventRecovery(run({ preset: 'marathon' })).easyDays, 7);
    assert.deepEqual(postEventRecovery(run({ preset: 'trail' })), { easyDays: 8, noRunDays: 4, minutes: 180 });
    assert.deepEqual(postEventRecovery(run({})), { easyDays: 1, noRunDays: 0, minutes: null });
    assert.deepEqual(postEventRecovery(ride({ preset: 'criterium' })), { easyDays: 1, noRunDays: 0, minutes: null });
  });
});

describe('PER-30: dagbeperking na het doel, ook voor A en C', () => {
  for (const p of ['A', 'B', 'C']) {
    test(p + '-doel: halve marathon geeft 2 dagen zonder lopen en 4 dagen Z2', () => {
      const ev = normalizeGoalEvents([{ name: 'Halve', date: '2027-03-14', priority: p, sport: 'running', preset: 'half_marathon' }]);
      const c = d => eventDayConstraintForDate(d, ev);
      assert.equal(c('2027-03-15').reason, 'after_event');
      assert.equal(c('2027-03-15').noRun, true);
      assert.equal(c('2027-03-15').label, `herstel na ${p}-doel (dag 1 van 4)`);
      assert.equal(c('2027-03-16').noRun, true);
      assert.equal(c('2027-03-17').noRun, undefined);
      assert.equal(c('2027-03-18').maxZone, 2);
      assert.equal(c('2027-03-19').reason, 'no_restriction');
    });
  }
  test('dag zonder lopen van het ene doel blijft staan als een ander doel het plafond zet', () => {
    const ev = normalizeGoalEvents([
      { name: 'Marathon', date: '2027-03-14', priority: 'B', sport: 'running', duration_min: 220 },
      { name: 'Rit', date: '2027-03-18', priority: 'B', sport: 'cycling' },
    ]);
    const c = eventDayConstraintForDate('2027-03-16', ev);
    assert.equal(c.maxZone, 2);
    assert.equal(c.noRun, true);
  });
  test('waarschuwing bij een marathon als B-doel, niet bij een halve of een A-doel', () => {
    const m = computeMacrocycle({ events: [
      { name: 'Marathon', date: '2027-04-11', priority: 'B', sport: 'running', preset: 'marathon' },
      { name: 'Halve', date: '2027-03-07', priority: 'C', sport: 'running', preset: 'half_marathon' },
      { name: 'TT', date: '2027-06-13', priority: 'A' },
    ], nowMs: Date.parse('2026-12-15T10:00:00Z'), ctl: 55, weeklyHours: 9,
      params: { rampCapCtlPerWeek: 6, loadWeeksBeforeRecovery: 3, timeBudgetHighMinHours: 12, timeBudgetModerateMinHours: 6 } });
    const w = m.warnings.filter(x => x.kind === 'event_recovery_breaks_block');
    assert.deepEqual(w.map(x => [x.name, x.easyDays, x.noRunDays]), [['Marathon', 7, 3]]);
  });
});

describe('PER-30: planner', () => {
  const days = ['2026-07-13', '2026-07-14', '2026-07-15', '2026-07-16', '2026-07-17', '2026-07-18', '2026-07-19'];
  const NOW = Date.UTC(2026, 6, 13);
  const eventDaysFor = list => {
    const ev = normalizeGoalEvents(list);
    const out = {};
    for (const d of days) { const c = eventDayConstraintForDate(d, ev); if (c.reason !== 'no_restriction') out[d] = c; }
    return out;
  };
  // Halve marathon zondag 12 juli: ma 13 en di 14 zonder lopen, wo 15 en do 16 Z2.
  const half = [{ name: 'Halve', date: '2026-07-12', priority: 'B', sport: 'running', preset: 'half_marathon' }];
  const state = { ftp: 250, thresholdPace: 300, runBaseline: null, runAcwr: null, runProfile: runProfile('2026-07-13', [60, 60, 60, 60]) };
  const meso = ed => mesoRow({ phase: 'build', dominant_type: 'ftp', dominant_modality: 'cycling',
    strength_sessions: 0, running_minutes_cap: 240, endurance_tss_target: 400, event_days: ed });

  test('geen loop op dagen zonder lopen; in het Z2-venster alleen een herstelloop; fietsen tot Z2 mag', () => {
    const slots = days.map(date => slot({ date, modalities: ['cycling', 'running'], minutes: 60, hour: '18:00' }));
    const r = solveWeek(meso(eventDaysFor(half)), slots, state, {}, planParams(), NOW);
    const runs = r.prescriptions.filter(p => p.modality === 'running');
    assert.ok(!runs.some(p => p.prescribed_date === '2026-07-13' || p.prescribed_date === '2026-07-14'));
    for (const p of runs.filter(p => p.prescribed_date === '2026-07-15' || p.prescribed_date === '2026-07-16')) {
      assert.equal(p.session_type, 'recovery');
    }
    assert.ok(runs.some(p => p.session_type === 'endurance' && p.prescribed_date >= '2026-07-17'));
    for (const d of ['2026-07-13', '2026-07-14', '2026-07-15', '2026-07-16']) {
      assert.ok(r.diagnostics.zoneCeilings[d] == null || r.diagnostics.zoneCeilings[d] <= 2, d);
    }
  });

  test('vaste loop vervalt op een dag zonder lopen, met melding; in het Z2-venster gaat hij naar Z2', () => {
    const fixed = normalizeFixedSessions([
      { id: 'fx-di', day: 'tuesday', modality: 'running', zone: 'Z4', duration: 45, timeOfDay: '07:00' },
      { id: 'fx-do', day: 'thursday', modality: 'running', zone: 'Z4', duration: 45, timeOfDay: '07:00' },
    ]);
    const ctx = { eventDays: eventDaysFor(half) };
    const plan = applyFixedSessions({}, fixed, '2026-07-13', '2026-07-13', ctx);
    assert.equal(plan['2026-07-14'], undefined);
    assert.equal(plan['2026-07-16'][0].fixedAdjust.toZone, 'Z2');
    assert.equal(plan['2026-07-16'][0].fixedAdjust.reason, 'event_ceiling');
    const notes = fixedSkipNotes(fixed, '2026-07-13', '2026-07-13', ctx);
    assert.deepEqual(notes.map(n => [n.kind, n.date]), [['run_blocked_after_event', '2026-07-14']]);
  });

  test('vaste rit op een dag zonder lopen blijft staan, op Z2', () => {
    const fixed = normalizeFixedSessions([{ id: 'fx-ma', day: 'monday', modality: 'cycling', zone: 'Z3', duration: 60, timeOfDay: '18:00' }]);
    const plan = applyFixedSessions({}, fixed, '2026-07-13', '2026-07-13', { eventDays: eventDaysFor(half) });
    assert.equal(plan['2026-07-13'][0].fixedAdjust.toZone, 'Z2');
  });
});
