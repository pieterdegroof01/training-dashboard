'use strict';
// PM2: wekelijkse automatische plannerrun. Wie, wanneer, en de twee sloten.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { isOwnerStrict, runRulesReady, autoPlanTarget, weeksToAutoPlan, createAutoPlan } = require('../autoPlan');
const { solveWeek } = require('../planner');
const { POPULATION_PRIORS, computeRunProfile } = require('../engine');

const MA = '2026-07-13', VOLGENDE = '2026-07-20';
const ZO_AVOND = Date.parse('2026-07-19T17:05:00Z'), ZO_OCHTEND = Date.parse('2026-07-19T08:00:00Z');
const MAANDAG = Date.parse('2026-07-20T06:00:00Z'), WOENSDAG = Date.parse('2026-07-15T18:00:00Z');
const patroon = { from: MA, slots: [{ day: 'monday', minutes: 60, modalities: ['running'], time_of_day: null }] };
const user = (extra = {}) => ({ settings: { weekPattern: patroon }, plan_skeleton: {}, ...extra });

describe('wanneer en voor wie', () => {
  test('zondagavond de volgende week, maandag als vangnet, verder niets', () => {
    assert.equal(autoPlanTarget(ZO_AVOND), VOLGENDE);
    assert.equal(autoPlanTarget(MAANDAG), VOLGENDE);
    assert.equal(autoPlanTarget(ZO_OCHTEND), null);
    assert.equal(autoPlanTarget(WOENSDAG), null);
  });
  test('alleen accounts met een weekpatroon, de eigenaar alleen als hij is toegelaten', () => {
    assert.deepEqual(weeksToAutoPlan(user(), false, ZO_AVOND), [VOLGENDE]);
    assert.deepEqual(weeksToAutoPlan(user(), true, ZO_AVOND), []);
    assert.deepEqual(weeksToAutoPlan(user({ settings: {} }), false, ZO_AVOND), []);
    assert.deepEqual(weeksToAutoPlan(user({ settings: { weekPattern: { ...patroon, from: '2026-07-27' } } }), false, ZO_AVOND), []);
  });
  test('een week die al gepland is blijft staan', () => {
    assert.deepEqual(weeksToAutoPlan(user({ plan_skeleton: { weekStart: MA, next: { weekStart: VOLGENDE } } }), false, ZO_AVOND), []);
    assert.deepEqual(weeksToAutoPlan(user({ plan_skeleton: { weekStart: MA } }), false, ZO_AVOND), [VOLGENDE]);
    // Begint bewust pas volgende maandag: de lopende week blijft leeg.
    assert.deepEqual(weeksToAutoPlan(user({ plan_skeleton: { next: { weekStart: '2026-07-27' } } }), false, MAANDAG), []);
  });
});

// canon:PLA-07: de lopende en de volgende week staan vast.
test('op maandag komen er twee vaste weken, of alleen de week die ontbreekt', () => {
  const daarna = '2026-07-27';
  assert.deepEqual(weeksToAutoPlan(user(), false, MAANDAG), [VOLGENDE, daarna]);
  assert.deepEqual(weeksToAutoPlan(user({ plan_skeleton: { weekStart: VOLGENDE } }), false, MAANDAG), [daarna]);
  assert.deepEqual(weeksToAutoPlan(user({ settings: { weekPattern: { ...patroon, from: daarna } } }), false, MAANDAG), [daarna]);
});

describe('tick en de twee sloten', () => {
  const stil = { info() {}, warn() {} };
  const maak = (extra = {}) => {
    const calls = [];
    const auto = createAutoPlan({ enabled: true, runRulesReady: true, log: stil, listUserIds: async () => ['1', '2', '3'],
      getUser: async () => user(), isOwnerId: async id => id === '1',
      generate: async (id, week) => { calls.push([id, week]); if (id === '2') throw new Error('stuk'); return { sessions: [], skeleton: {} }; }, ...extra });
    return { auto, calls };
  };
  test('plant iedereen behalve de eigenaar; een fout houdt de rest niet tegen', async () => {
    const { auto, calls } = maak();
    assert.deepEqual(await auto.tick(ZO_AVOND), [{ id: '3', monday: VOLGENDE }]);
    assert.deepEqual(calls, [['2', VOLGENDE], ['3', VOLGENDE]]);
  });
  test('de eigenaar doet alleen mee met zijn eigen schakelaar', async () => {
    const [dicht, open] = [maak(), maak({ ownerEnabled: true })];
    assert.equal(await dicht.auto.allowed('1'), false);
    assert.equal(await dicht.auto.allowed('3'), true);
    assert.equal(await open.auto.allowed('1'), true);
    await open.auto.tick(ZO_AVOND);
    assert.deepEqual(open.calls.map(c => c[0]), ['1', '2', '3']);
    // De hoofdschakelaar gaat voor.
    assert.equal(await maak({ ownerEnabled: true, enabled: false }).auto.allowed('1'), false);
  });
  test('zonder zekere eigenaar wordt niemand gepland', async () => {
    const eigenaar = async () => ({ id: 1, username: 'pieter' });
    assert.equal(await isOwnerStrict('1', eigenaar, 'pieter'), true);
    assert.equal(await isOwnerStrict('2', eigenaar, 'pieter'), false);
    for (const getDefaultUser of [async () => { throw new Error('db weg'); }, async () => ({ id: 1, username: 'ander' })]) {
      const { auto, calls } = maak({ isOwnerId: id => isOwnerStrict(id, getDefaultUser, 'pieter') });
      assert.deepEqual(await auto.tick(ZO_AVOND), []);
      assert.deepEqual(calls, []);
      assert.match(await auto.describe(), /gebruiker 1 overgeslagen/);
    }
  });
  test('doet niets zonder schakelaar of zonder loopregels', async () => {
    for (const dicht of [{ enabled: false }, { runRulesReady: false }]) {
      const { auto, calls } = maak(dicht);
      assert.ok(auto.blockedBy);
      assert.deepEqual(await auto.tick(ZO_AVOND), []);
      assert.deepEqual(calls, []);
    }
  });
});

test('het slot volgt het canonregister', () => {
  assert.equal(runRulesReady({ 'LOP-01': {}, 'LOP-12': { engine_volgt: 'CAN09a' }, 'FIE-01': {} }), false);
  assert.equal(runRulesReady({ 'LOP-01': {}, 'FIE-02': { engine_volgt: 'CAN13a' } }), false);
  assert.equal(runRulesReady({ 'LOP-01': {}, 'FIE-01': {}, 'PER-01': { engine_volgt: 'CAN02a' } }), true);
  assert.equal(runRulesReady({}), false);
});

// Verdwijnt engine_volgt uit alle LOP-regels, dan moet solveWeek een beginner
// zonder loophistorie ook echt begrenzen (canon:LOP-11, canon:LOP-12).
test('de loopregels zijn pas klaar als een beginner geen volle week met intervallen krijgt', () => {
  const slots = ['2026-07-20', '2026-07-22', '2026-07-25'].map(slot_date => ({ slot_date, minutes: 60, modalities: ['running'], time_of_day: null }));
  const meso = { week_start: VOLGENDE, phase: 'build', week_index: 1, is_deload: false, endurance_tss_target: 150, running_minutes_cap: 180,
    strength_sessions: 0, dominant_modality: 'running', dominant_type: 'event', distribution_model: 'pyramidal', level: 'novice', discipline: 'running',
    event_profile: { key: 'threshold_steady', sport: 'running', hit_types: ['threshold'], long_session: { share_of_week: 0.4 } } };
  const { prescriptions } = solveWeek(meso, slots, { thresholdPace: 330, runBaseline: { longestM: 0, runCount: 0 }, runAcwr: { status: 'insufficient' }, runProfile: computeRunProfile([], {}, {}, VOLGENDE, '2026-07-19'),
    hevyWorkouts: [], templatesById: {} }, {}, { ...POPULATION_PRIORS }, MAANDAG);
  const minuten = prescriptions.reduce((t, p) => t + p.target_duration_min, 0);
  const begrensd = !prescriptions.some(p => p.session_type === 'threshold') && minuten < 180 * 0.8;
  assert.ok(!runRulesReady() || begrensd, `het register zegt dat de planner LOP volgt, maar een beginner krijgt ${minuten} min (${prescriptions.map(p => p.session_type)})`);
  assert.ok(prescriptions.length > 0);
});
