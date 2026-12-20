'use strict';
// WB5: binnen of buiten per geplande fietssessie (besluit Pieter 2026-12-20:
// harde sessies standaard buiten, per training "ik doe het binnen").
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { deriveEventProfile, eventProfileForWeek } = require('../engine');
const { solveWeek, selectWorkout, zoneWatts, rebuildForEnvironment, workoutEnvironmentApplies, environmentFor } = require('../planner');
const { validateProposal, planForPrompt } = require('../coachChat');
const { applyProposal, undoApplication } = require('../coachApply');
const { slot, mesoRow, planParams } = require('./helpers');

const NOW_MS = Date.UTC(2026, 6, 13); // maandag 2026-07-13
const WEEK = [
  slot({ date: '2026-07-14', modalities: ['cycling'], minutes: 75, hour: '18:00' }),
  slot({ date: '2026-07-15', modalities: ['cycling'], minutes: 60, hour: '18:00' }),
  slot({ date: '2026-07-16', modalities: ['cycling'], minutes: 90, hour: '18:00' }),
  slot({ date: '2026-07-18', modalities: ['cycling'], minutes: 240, hour: '09:00' }),
  slot({ date: '2026-07-19', modalities: ['cycling'], minutes: 90, hour: '10:00' }),
];
const ep = eventProfileForWeek(deriveEventProfile({ sport: 'cycling', preset: 'criterium', duration_min: 60 }), 'build', false, 'moderate');
const meso = mesoRow({ phase: 'build', dominant_type: 'event', dominant_modality: 'cycling', strength_sessions: 0,
  running_minutes_cap: 0, endurance_tss_target: 900, event_profile: ep });
const state = (o = {}) => ({ ftp: 250, thresholdPace: 300, runBaseline: null, runAcwr: null, lastWeekRunMinutes: 0, ...o });
const ouOf = res => Object.values(res.sessions).flat().find(s => s.sessionType === 'over_under');

describe('planner', () => {
  test('alleen sessietypes met een binnenformat krijgen de keuze', () => {
    assert.equal(workoutEnvironmentApplies('fiets', 'over_under'), true);
    assert.equal(workoutEnvironmentApplies('fiets', 'vo2max_30_15'), true);
    assert.equal(workoutEnvironmentApplies('fiets', 'threshold'), false);
    assert.equal(workoutEnvironmentApplies('fiets', 'endurance'), false);
  });

  test('environmentFor: niets opgeslagen of onzin is buiten', () => {
    assert.equal(environmentFor({}, '2026-07-14', 'cycling'), 'buiten');
    assert.equal(environmentFor({ '2026-07-14': { cycling: 'binnen' } }, '2026-07-14', 'cycling'), 'binnen');
    assert.equal(environmentFor({ '2026-07-14': { cycling: 'zolder' } }, '2026-07-14', 'cycling'), 'buiten');
  });

  test('solveWeek: standaard buiten (lange over-unders), binnen op die dag de korte', () => {
    const buiten = ouOf(solveWeek(meso, WEEK, state(), {}, planParams(), NOW_MS));
    assert.equal(buiten.omgeving, 'buiten');
    assert.equal(buiten.workout.familie, 'over_under_lang');
    assert.ok(buiten.selectie && buiten.selectie.phase === 'build');
    const env = { [buiten.date]: { cycling: 'binnen' } };
    const binnen = ouOf(solveWeek(meso, WEEK, state({ workoutEnvironment: env }), {}, planParams(), NOW_MS));
    assert.equal(binnen.date, buiten.date);
    assert.equal(binnen.omgeving, 'binnen');
    assert.equal(binnen.workout.familie, 'over_under_kort');
  });

  test('duur- en drempelsessies dragen geen omgeving', () => {
    const res = solveWeek(meso, WEEK, state(), {}, planParams(), NOW_MS);
    for (const s of Object.values(res.sessions).flat()) {
      if (!workoutEnvironmentApplies('fiets', s.sessionType)) assert.equal(s.omgeving, undefined, s.sessionType);
    }
  });

  test('binnen gaat voor de familie uit de progressie', () => {
    const ctx = { phase: 'build', profile: 'geen', level: 'intermediate', maxZone: 5, maxDur: 120, targetTSS: 120,
      zones: zoneWatts(250), environment: 'binnen', progression: { vo2max: { niveau: 5, familie: 'over_under_lang' } } };
    const ou = selectWorkout('fiets', 'over_under', ctx).workout;
    assert.equal(ou.familie, 'over_under_kort');
  });

  test('rebuildForEnvironment: zelfde dag, slot en herkomst, ander format; heen en terug gelijk', () => {
    const s = { ...ouOf(solveWeek(meso, WEEK, state(), {}, planParams(), NOW_MS)), timeOfDay: '18:00' };
    const binnen = rebuildForEnvironment(s, 'binnen', { ftp: 250 });
    assert.equal(binnen.omgeving, 'binnen');
    assert.equal(binnen.workout.familie, 'over_under_kort');
    assert.equal(binnen.timeOfDay, '18:00');
    assert.equal(binnen.source, 'planner');
    assert.ok(binnen.duration <= s.selectie.maxDur);
    const terug = rebuildForEnvironment(binnen, 'buiten', { ftp: 250 });
    assert.deepStrictEqual(terug.workout, s.workout);
    assert.deepStrictEqual(terug.blokken, s.blokken);
  });

  test('rebuildForEnvironment: zonder selectie (sessie van vóór WB5) null', () => {
    const s = ouOf(solveWeek(meso, WEEK, state(), {}, planParams(), NOW_MS));
    const old = { ...s }; delete old.selectie;
    assert.equal(rebuildForEnvironment(old, 'binnen', { ftp: 250 }), null);
  });
});

describe('coach', () => {
  const today = '2026-07-13';
  const planWith = () => {
    const s = ouOf(solveWeek(meso, WEEK, state(), {}, planParams(), NOW_MS));
    return { s, wp: { [s.date]: [s] } };
  };

  test('weekplan in de prompt toont (buiten) en de actie omgeving is geldig', () => {
    const { s, wp } = planWith();
    assert.match(planForPrompt(wp, today), /\(buiten\)/);
    const { proposal, rejected } = validateProposal({ samenvatting: 'regen', wijzigingen: [
      { actie: 'omgeving', datum: s.date, sessie: 0, omgeving: 'binnen', reden: 'regen' }] }, { weekPlan: wp, todayISO: today });
    assert.deepStrictEqual(rejected, []);
    assert.equal(proposal.wijzigingen[0].naar, 'binnen op de trainer');
  });

  test('omgeving weigert sessies zonder keuze en dezelfde omgeving', () => {
    const { s, wp } = planWith();
    wp['2026-07-19'] = [{ type: 'cycling', title: 'Duur Z2 90min', duration: 90, source: 'planner', aiGenerated: true }];
    const { rejected } = validateProposal({ samenvatting: 'x', wijzigingen: [
      { actie: 'omgeving', datum: s.date, sessie: 0, omgeving: 'buiten', reden: 'r' },
      { actie: 'omgeving', datum: '2026-07-19', sessie: 0, omgeving: 'binnen', reden: 'r' }] }, { weekPlan: wp, todayISO: today });
    assert.equal(rejected.length, 2);
  });

  test('toepassen kiest het binnenformat, geeft de keuze per dag terug en is ongedaan te maken', () => {
    const { s, wp } = planWith();
    const { proposal } = validateProposal({ samenvatting: 'regen', wijzigingen: [
      { actie: 'omgeving', datum: s.date, sessie: 0, omgeving: 'binnen', reden: 'regen' }] }, { weekPlan: wp, todayISO: today });
    const r = applyProposal(wp, proposal, { todayISO: today, nowMs: NOW_MS, ftp: 250, messageId: 3, slotsByDate: {} });
    assert.ok(!r.conflicts);
    const neu = r.weekPlan[s.date][0];
    assert.equal(neu.omgeving, 'binnen');
    assert.equal(neu.workout.familie, 'over_under_kort');
    assert.equal(neu.source, 'coach');
    assert.deepStrictEqual(neu.coach, { messageId: 3, actie: 'omgeving' });
    assert.deepStrictEqual(r.environment, { [s.date]: 'binnen' });
    const undo = undoApplication(r.weekPlan, { voor: r.before, na: r.after }, { todayISO: today });
    assert.deepStrictEqual(undo.weekPlan[s.date][0], s);
  });
});
