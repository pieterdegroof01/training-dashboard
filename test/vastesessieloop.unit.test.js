'use strict';
// canon:PER-27, uitbreiding lopen (Pieter 2026-12-20): een vaste looptraining
// krijgt dezelfde rol als een vaste rit (hard, lang), afgeleid uit de echte
// loopjes op die weekdag; solveWeek telt hem mee. Daarnaast mag de coach dag en
// tijd van een vaste sessie wijzigen (vaste_sessie_wijzigen).

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const CANON = require('../canonConstants.generated');
const engine = require('../engine');
const planner = require('../planner');
const { deriveEventProfile, eventProfileForWeek } = engine;
const { normalizeFixedSessions, applyFixedSessions, fixedRoleDetail, fixedInstanceFor, solveWeek, buildFixedSession } = planner;
const { validateProposal } = require('../coachChat');
const { applyProposal } = require('../coachApply');
const { slot, mesoRow, planParams, runProfile } = require('./helpers');

describe('PER-27 lopen: afleiding uit de loopjes', () => {
  const TODAY = '2026-12-21'; // maandag
  const settings = { thresholdPace: 300 }; // 5:00/km = 3,333 m/s
  // Loop op dinsdag met snelheid als fractie van het drempeltempo: IF = ratio.
  const run = (date, min, ratio) => ({ id: date + min, type: 'Run', start_date: date + 'T17:00:00Z', start_date_local: date + 'T18:00:00Z',
    moving_time: min * 60, average_speed: (1000 / 300) * ratio });
  const tuesdays = ['2026-11-24', '2026-12-01', '2026-12-08', '2026-12-15'];
  const TUE = { isoWeekday: 1, duration: 60, modality: 'running' };

  test('constanten uit het register', () => {
    const p = CANON.CANON_REGELS['PER-27'].parameters;
    assert.equal(CANON.FIXED_HARD_MIN_IF_RUNNING, p.fixedHardMinIFRunning.waarde);
    assert.equal(CANON.FIXED_LONG_MIN_RUNNING, p.fixedLongMinRunning.waarde);
    assert.deepEqual(CANON.CANON_REGELS['PER-27'].toepassing.discipline, ['fiets', 'loop']);
  });

  test('clubtraining met tempo telt als hard, niet lang; ritten tellen niet', () => {
    const acts = [...tuesdays.slice(-3).map(d => run(d, 60, 0.88)), { ...run('2026-12-15', 120, 0), type: 'Ride', weighted_average_watts: 300 }];
    const r = engine.deriveFixedSessionRole(TUE, acts, settings, TODAY);
    assert.equal(r.modality, 'running');
    assert.equal(r.enough, true);
    assert.equal(r.rides, 3);
    assert.equal(r.medianIF, 0.88);
    assert.equal(r.hard, true);
    assert.equal(r.long, false);
    assert.equal(r.hardMinIF, CANON.FIXED_HARD_MIN_IF_RUNNING);
  });

  test('rustige lange duurloop is lang, niet hard; zonder drempeltempo of hartslag telt een loop niet', () => {
    const easy = engine.deriveFixedSessionRole({ ...TUE, duration: 90 }, tuesdays.map(d => run(d, 90, 0.78)), settings, TODAY);
    assert.equal(easy.hard, false); assert.equal(easy.long, true);
    const none = engine.deriveFixedSessionRole(TUE, tuesdays.map(d => run(d, 60, 0.9)), {}, TODAY);
    assert.equal(none.enough, false); assert.equal(none.rides, 0);
  });

  test('de oude fietsnaam blijft alleen ritten lezen', () => {
    const r = engine.deriveFixedRideRole({ isoWeekday: 1, duration: 60 }, tuesdays.map(d => run(d, 60, 0.9)), settings, TODAY);
    assert.equal(r.modality, 'cycling'); assert.equal(r.rides, 0);
  });

  test('volgorde vinkje > loopjes > regel; afleiding van de andere sport telt niet', () => {
    const f = normalizeFixedSessions([{ id: 'fx-run', day: 'tuesday', modality: 'running', zone: 'Z2', duration: 60 }])[0];
    const derived = engine.deriveFixedSessionRole(TUE, tuesdays.map(d => run(d, 60, 0.88)), settings, TODAY);
    assert.deepEqual(fixedRoleDetail(f, derived).bron, { hard: 'ritten', long: 'ritten' });
    assert.equal(fixedRoleDetail(f, derived).hard, true);
    assert.equal(fixedRoleDetail({ ...f, hard: false }, derived).hard, false);
    const rideDerived = { ...derived, modality: 'cycling' };
    assert.deepEqual(fixedRoleDetail(f, rideDerived).bron, { hard: 'regel', long: 'regel' });
  });
});

describe('PER-27 lopen: weektype en instantie', () => {
  const run = extra => normalizeFixedSessions([{ id: 'fx-run', day: 'tuesday', modality: 'running', zone: 'Z4', duration: 50, ...extra }])[0];

  test('herstelweek: Z4-loop naar Z2, duur gelijk, niet meer hard', () => {
    const { session } = fixedInstanceFor('2026-07-14', run(), { weeks: { '2026-07-13': { recovery: true } } });
    assert.equal(session.blokken[0].zone, 'Z2');
    assert.equal(session.duration, 50);
    assert.equal(session.fixedAdjust.reason, 'recovery');
    assert.deepEqual(session.fixedRole, { hard: false, long: false });
  });

  test('B/C-dagplafond is een fietsplafond: de vaste loop blijft staan', () => {
    const { session } = fixedInstanceFor('2026-07-14', run(), { eventDays: { '2026-07-14': { blocked: false, maxZone: 2 } } });
    assert.equal(session.blokken[0].zone, 'Z4');
    assert.deepEqual(session.fixedRole, { hard: true, long: false });
  });
});

describe('PER-27 lopen: solveWeek telt de vaste loop mee', () => {
  const NOW_MS = Date.UTC(2026, 6, 13); // maandag 2026-07-13
  const MONDAY = '2026-07-13';
  const state = () => ({ ftp: 250, thresholdPace: 300, runBaseline: null, runAcwr: null, runProfile: runProfile('2026-07-13', [130, 60, 60, 45]) });
  const RUN_WEEK = [
    slot({ date: '2026-07-13', modalities: ['running'], minutes: 60, hour: '07:00' }),
    slot({ date: '2026-07-15', modalities: ['running'], minutes: 60, hour: '07:00' }),
    slot({ date: '2026-07-17', modalities: ['running'], minutes: 45, hour: '07:00' }),
    slot({ date: '2026-07-19', modalities: ['running'], minutes: 180, hour: '08:00' }),
  ];
  const fixedRun = extra => normalizeFixedSessions([{ id: 'fx-run', day: 'thursday', modality: 'running', zone: 'Z2', duration: 100, timeOfDay: '19:00', ...extra }]);

  test('lange vaste loop: geen tweede lange duurloop, de rest wordt duurloop', () => {
    const meso = mesoRow({ running_minutes_cap: 300, strength_sessions: 0 });
    const without = solveWeek(meso, RUN_WEEK, state(), {}, planParams(), NOW_MS);
    assert.ok(without.prescriptions.some(p => p.rationale === 'lange duurloop'));
    const wp = applyFixedSessions({}, fixedRun(), MONDAY, MONDAY);
    const r = solveWeek(meso, RUN_WEEK, state(), wp, planParams(), NOW_MS);
    assert.ok(!r.prescriptions.some(p => p.rationale === 'lange duurloop'));
    assert.ok(r.prescriptions.some(p => p.modality === 'running'));
    const c = r.diagnostics.constraints.find(x => x.kind === 'fixed_role');
    assert.deepEqual([c.modality, c.hard, c.long], ['running', false, true]);
  });

  test('harde vaste loop vervangt de kwaliteitsloop van een loopdoel', () => {
    const ep = eventProfileForWeek(deriveEventProfile({ sport: 'running', preset: '10k', duration_min: 48 }), 'peak', false, 'moderate');
    const meso = mesoRow({ dominant_type: 'event', dominant_modality: 'running', strength_sessions: 0, running_minutes_cap: 300,
      endurance_tss_target: 400, event_profile: ep });
    const without = solveWeek(meso, RUN_WEEK, state(), {}, planParams(), NOW_MS);
    assert.ok(without.prescriptions.some(p => p.session_type === 'critical_speed'));
    const wp = applyFixedSessions({}, fixedRun({ zone: 'Z4', duration: 50 }), MONDAY, MONDAY);
    const r = solveWeek(meso, RUN_WEEK, state(), wp, planParams(), NOW_MS);
    assert.ok(!r.prescriptions.some(p => p.session_type === 'critical_speed'));
  });

  test('harde vaste loop zonder loopdoel vervangt een harde fietssessie en houdt 48 uur afstand', () => {
    const BIKE = [
      slot({ date: '2026-07-14', modalities: ['cycling'], minutes: 90, hour: '18:00' }),
      slot({ date: '2026-07-15', modalities: ['cycling'], minutes: 90, hour: '18:00' }),
      slot({ date: '2026-07-17', modalities: ['cycling'], minutes: 90, hour: '18:00' }),
      slot({ date: '2026-07-18', modalities: ['cycling'], minutes: 120, hour: '09:00' }),
    ];
    const meso = mesoRow({ phase: 'build', dominant_type: 'ftp', dominant_modality: 'cycling', strength_sessions: 0,
      running_minutes_cap: 0, endurance_tss_target: 450 });
    const hard = r => r.prescriptions.filter(p => ['threshold', 'vo2max'].includes(p.session_type)).map(p => p.prescribed_date);
    const n = hard(solveWeek(meso, BIKE, state(), {}, planParams(), NOW_MS)).length;
    const wp = applyFixedSessions({}, fixedRun({ zone: 'Z4', duration: 50 }), MONDAY, MONDAY); // donderdag 16-07
    const m = hard(solveWeek(meso, BIKE, state(), wp, planParams(), NOW_MS));
    assert.ok(n >= 1);
    assert.equal(m.length, Math.max(0, n - 1));
    assert.ok(!m.some(d => ['2026-07-15', '2026-07-17'].includes(d)), 'geen harde rit binnen 48 uur van de harde loop');
  });
});

describe('coach: dag en tijd van een vaste sessie wijzigen', () => {
  const today = '2026-12-15'; // dinsdag
  const patterns = [{ id: 'fx-sun', day: 'sunday', modality: 'cycling', zone: 'Z3', duration: 150, timeOfDay: '09:00', skipDates: ['2026-12-27'] }];
  const ctx = { todayISO: today, nowMs: Date.parse('2026-12-15T08:00:00Z'), ftp: 280, thresholdPace: 270, messageId: 9, slotsByDate: {},
    patterns, fixedCtx: { eventDays: {}, weeks: {}, derivedRoles: {} } };
  const wp = () => ({
    '2026-12-20': [buildFixedSession('2026-12-20', normalizeFixedSessions(patterns)[0])],
    '2026-12-22': [{ type: 'running', title: 'Duurloop', duration: 40, source: 'planner', aiGenerated: true }],
  });
  const propose = (plan, w) => {
    const { proposal, rejected } = validateProposal({ samenvatting: 's', wijzigingen: w }, { weekPlan: plan, todayISO: today });
    return { proposal, rejected };
  };

  test('validatie: dag en tijd, kaarttekst zonder AI-getallen', () => {
    const { proposal } = propose(wp(), [{ actie: 'vaste_sessie_wijzigen', datum: '2026-12-20', sessie: 0, dag: 'zaterdag', tijd: '08:30', reden: 'clubrit is op zaterdag' }]);
    assert.equal(proposal.wijzigingen[0].dag, 'zaterdag');
    assert.equal(proposal.wijzigingen[0].naar, 'voortaan op zaterdag om 08:30');
    const bad = propose(wp(), [
      { actie: 'vaste_sessie_wijzigen', datum: '2026-12-20', sessie: 0, dag: 'zondagmiddag', reden: 'r' },
      { actie: 'vaste_sessie_wijzigen', datum: '2026-12-20', sessie: 0, tijd: '25:00', reden: 'r' },
    ]);
    assert.deepEqual(bad.rejected.map(r => r.index), [0, 1]);
    assert.equal(propose(wp(), [{ actie: 'vaste_sessie_wijzigen', datum: '2026-12-20', sessie: 0, tijd: 'geen', reden: 'r' }]).proposal.wijzigingen[0].naar,
      'voortaan elke week zonder vaste tijd');
  });

  test('andere dag: instantie verhuist in deze en volgende week, skipDates vervallen, tijd mee', () => {
    const plan = wp();
    const { proposal } = propose(plan, [{ actie: 'vaste_sessie_wijzigen', datum: '2026-12-20', sessie: 0, dag: 'zaterdag', tijd: '08:30', reden: 'r' }]);
    const r = applyProposal(plan, proposal, ctx);
    assert.ok(!r.conflicts, JSON.stringify(r.conflicts));
    assert.equal(r.patterns[0].day, 'saturday');
    assert.equal(r.patterns[0].timeOfDay, '08:30');
    assert.equal(r.patterns[0].skipDates, undefined);
    assert.equal(r.weekPlan['2026-12-20'], undefined, 'zondag leeg');
    const sat = r.weekPlan['2026-12-19'].find(s => s.fixedId === 'fx-sun');
    assert.equal(sat.timeOfDay, '08:30');
    assert.ok(r.weekPlan['2026-12-26'].some(s => s.fixedId === 'fx-sun'), 'ook in de week die al in het plan staat');
    assert.deepEqual(r.weekPlan['2026-12-22'], plan['2026-12-22'], 'andere dagen ongemoeid');
  });

  test('tijd weghalen; botsing met een gelijke vaste sessie geeft een conflict', () => {
    const plan = wp();
    const r = applyProposal(plan, propose(plan, [{ actie: 'vaste_sessie_wijzigen', datum: '2026-12-20', sessie: 0, tijd: 'geen', reden: 'r' }]).proposal, ctx);
    assert.equal(r.patterns[0].timeOfDay, undefined);
    assert.equal(r.weekPlan['2026-12-20'][0].timeOfDay, undefined);
    const twin = [...patterns, { id: 'fx-sat', day: 'saturday', modality: 'cycling', zone: 'Z3', duration: 90, timeOfDay: '09:00' }];
    const p2 = propose(plan, [{ actie: 'vaste_sessie_wijzigen', datum: '2026-12-20', sessie: 0, dag: 'zaterdag', reden: 'r' }]).proposal;
    assert.match(applyProposal(plan, p2, { ...ctx, patterns: twin }).conflicts[0].reden, /al precies zo/);
  });

  test('met activiteiten leidt coachApply de rol voor de nieuwe weekdag opnieuw af', () => {
    const plan = wp();
    const p = propose(plan, [{ actie: 'vaste_sessie_wijzigen', datum: '2026-12-20', sessie: 0, dag: 'zaterdag', reden: 'r' }]).proposal;
    // Geen ritten op zaterdag: geen afleiding, dus de regel (Z3, 150 min = lang, niet hard).
    const r = applyProposal(plan, p, { ...ctx, activities: [], settings: {},
      fixedCtx: { ...ctx.fixedCtx, derivedRoles: { 'fx-sun': { enough: true, modality: 'cycling', hard: true, long: true } } } });
    assert.deepEqual(r.weekPlan['2026-12-19'].find(s => s.fixedId === 'fx-sun').fixedRole, { hard: false, long: true });
  });
});
