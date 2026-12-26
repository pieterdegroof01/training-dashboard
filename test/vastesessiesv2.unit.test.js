'use strict';
// Vaste sessies v2 (canon:PER-27): rol van een vaste fietssessie (hard, lang),
// bijsturing door het weektype (herstel, taper, B/C-plafond, wedstrijddag) bij
// gelijke duur, week overslaan, en de doorwerking in solveWeek.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const CANON = require('../canonConstants.generated');
const planner = require('../planner');
const { normalizeFixedSessions, applyFixedSessions, fixedSessionRole, fixedSkipNotes,
        refreshFixedInstances, solveWeek } = planner;
const { slot, mesoRow, planParams } = require('./helpers');

const NOW_MS = Date.UTC(2026, 6, 13); // maandag 2026-07-13
const MONDAY = '2026-07-13';
const SUNDAY = '2026-07-19';
const club = (extra = {}) => normalizeFixedSessions([{ id: 'fx-club', day: 'sunday', modality: 'cycling', zone: 'Z3', duration: 150, timeOfDay: '09:00', hard: true, ...extra }]);
const state = () => ({ ftp: 250, thresholdPace: null, runBaseline: null, runAcwr: null });

describe('PER-27: rol', () => {
  test('drempel lange rit uit het register, Z4+ is hard zonder veld, eigen veld wint', () => {
    assert.equal(CANON.FIXED_LONG_MIN_CYCLING, CANON.CANON_REGELS['PER-27'].parameters.fixedLongMinCycling.waarde);
    assert.deepEqual(fixedSessionRole({ modality: 'cycling', zone: 'Z4', duration: 60 }), { hard: true, long: false });
    assert.deepEqual(fixedSessionRole({ modality: 'cycling', zone: 'Z2', duration: CANON.FIXED_LONG_MIN_CYCLING }), { hard: false, long: true });
    assert.deepEqual(fixedSessionRole(club()[0]), { hard: true, long: true });
    assert.deepEqual(fixedSessionRole({ modality: 'cycling', zone: 'Z5', duration: 200, hard: false, long: false }), { hard: false, long: false });
    // Lopen (Pieter 2026-12-20): zelfde regel met de langeloopgrens; kracht heeft geen rol.
    assert.deepEqual(fixedSessionRole({ modality: 'running', zone: 'Z4', duration: 40 }), { hard: true, long: false });
    assert.deepEqual(fixedSessionRole({ modality: 'running', zone: 'Z2', duration: CANON.FIXED_LONG_MIN_RUNNING }), { hard: false, long: true });
    assert.deepEqual(fixedSessionRole({ modality: 'strength', split: 'legs', duration: 60 }), { hard: false, long: false });
  });

  test('normalisatie bewaart rol (fiets en loop) en skipDates, gesorteerd en uniek', () => {
    const [f] = normalizeFixedSessions([{ day: 'sunday', modality: 'cycling', zone: 'Z3', duration: 150, hard: true, long: false,
      skipDates: ['2026-07-26', 'onzin', '2026-07-19', '2026-07-26'] }]);
    assert.equal(f.hard, true); assert.equal(f.long, false);
    assert.deepEqual(f.skipDates, ['2026-07-19', '2026-07-26']);
    const [r] = normalizeFixedSessions([{ day: 'monday', modality: 'running', zone: 'Z4', duration: 40, hard: true }]);
    assert.equal(r.hard, true);
    const [k] = normalizeFixedSessions([{ day: 'monday', modality: 'strength', split: 'legs', duration: 60, hard: true }]);
    assert.equal(k.hard, undefined);
    assert.deepEqual(normalizeFixedSessions(normalizeFixedSessions([f])), normalizeFixedSessions([f]));
  });
});

describe('PER-27: weektype past de vaste rit aan, duur blijft', () => {
  test('gewone week: rit zoals ingesteld, met rol', () => {
    const s = applyFixedSessions({}, club(), MONDAY, MONDAY)[SUNDAY][0];
    assert.equal(s.blokken[0].zone, 'Z3'); assert.equal(s.duration, 150);
    assert.deepEqual(s.fixedRole, { hard: true, long: true });
    assert.equal(s.fixedAdjust, undefined);
  });

  for (const [naam, wk] of [['herstelweek', { recovery: true }], ['taper', { taper: true }]]) {
    test(naam + ': Z3 wordt Z2, duur gelijk, niet meer hard', () => {
      const s = applyFixedSessions({}, club(), MONDAY, MONDAY, { weeks: { [MONDAY]: wk } })[SUNDAY][0];
      assert.equal(s.blokken[0].zone, 'Z2');
      assert.equal(s.duration, 150);
      assert.deepEqual(s.fixedAdjust, { reason: wk.taper ? 'taper' : 'recovery', fromZone: 'Z3', toZone: 'Z2', baseTitle: 'Fietsen tempo Z3' });
      assert.deepEqual(s.fixedRole, { hard: false, long: true });
      assert.ok(s.targetTSS < applyFixedSessions({}, club(), MONDAY, MONDAY)[SUNDAY][0].targetTSS);
    });
  }

  test('wedstrijddag: vervalt, met melding; B/C-plafond klemt de zone', () => {
    const blocked = { eventDays: { [SUNDAY]: { blocked: true, maxZone: 0, label: 'Wedstrijddag' } } };
    assert.equal(applyFixedSessions({}, club(), MONDAY, MONDAY, blocked)[SUNDAY], undefined);
    assert.deepEqual(fixedSkipNotes(club(), MONDAY, MONDAY, blocked).map(n => n.kind), ['fixed_skipped_event']);
    const capped = applyFixedSessions({}, club({ zone: 'Z4' }), MONDAY, MONDAY,
      { eventDays: { [SUNDAY]: { blocked: false, maxZone: 2, label: 'Dag voor je B-doel' } } })[SUNDAY][0];
    assert.equal(capped.blokken[0].zone, 'Z2');
    assert.equal(capped.fixedAdjust.reason, 'event_ceiling');
    assert.equal(capped.fixedAdjust.label, 'Dag voor je B-doel');
  });

  test('week overslaan: geen instantie, wel een melding; volgende week gewoon weer', () => {
    const fx = club({ skipDates: [SUNDAY] });
    assert.equal(applyFixedSessions({}, fx, MONDAY, MONDAY)[SUNDAY], undefined);
    assert.deepEqual(fixedSkipNotes(fx, MONDAY, MONDAY).map(n => [n.kind, n.date]), [['fixed_skipped', SUNDAY]]);
    assert.ok(applyFixedSessions({}, fx, '2026-07-20', '2026-07-20')['2026-07-26']);
  });

  test('refreshFixedInstances vervangt open instanties en zet geen nieuwe', () => {
    const wp = applyFixedSessions({}, club(), MONDAY, MONDAY);
    const changed = refreshFixedInstances(wp, club({ zone: 'Z2', duration: 120 }), MONDAY);
    assert.equal(changed[SUNDAY][0].duration, 120);
    assert.equal(changed['2026-07-26'], undefined);
    assert.equal(refreshFixedInstances(wp, club({ skipDates: [SUNDAY] }), MONDAY)[SUNDAY], undefined);
    const done = { [SUNDAY]: [{ ...wp[SUNDAY][0], completionScore: 0.9 }] };
    assert.deepEqual(refreshFixedInstances(done, club({ zone: 'Z1' }), MONDAY), done);
  });
});

describe('PER-27: solveWeek telt de vaste rit mee', () => {
  const slots = [
    slot({ date: '2026-07-14', modalities: ['cycling'], minutes: 90, hour: '18:00' }),
    slot({ date: '2026-07-16', modalities: ['cycling'], minutes: 90, hour: '18:00' }),
    slot({ date: '2026-07-18', modalities: ['cycling'], minutes: 120, hour: '09:00' }),
    slot({ date: SUNDAY, modalities: ['cycling'], minutes: 180, hour: '09:00' }),
  ];
  const meso = () => mesoRow({ phase: 'build', dominant_type: 'ftp', dominant_modality: 'cycling',
    strength_sessions: 0, running_minutes_cap: 0, endurance_tss_target: 450 });
  const hardDates = r => r.prescriptions.filter(p => ['threshold', 'vo2max'].includes(p.session_type)).map(p => p.prescribed_date);

  test('harde vaste rit vervangt een harde sessie en houdt 48 uur afstand', () => {
    const without = solveWeek(meso(), slots, state(), {}, planParams(), NOW_MS);
    const withFixed = solveWeek(meso(), slots, state(), applyFixedSessions({}, club(), MONDAY, MONDAY), planParams(), NOW_MS);
    const n = hardDates(without).length, m = hardDates(withFixed).length;
    assert.ok(n >= 1);
    assert.equal(m, Math.max(0, n - 1));
    assert.ok(!hardDates(withFixed).includes('2026-07-18'), 'geen harde sessie op zaterdag, de dag voor de clubrit');
    assert.ok(withFixed.diagnostics.constraints.some(c => c.kind === 'fixed_role' && c.hard && c.long));
  });

  test('lange vaste rit: de planner plant geen tweede lange rit', () => {
    const r = solveWeek(meso(), slots, state(), applyFixedSessions({}, club({ hard: false }), MONDAY, MONDAY), planParams(), NOW_MS);
    const share = 0.35; // aandeel van de lange rit zonder fietsprofiel (planner.js)
    const big = r.prescriptions.filter(p => p.modality === 'cycling' && p.target_tss >= Math.round(r.diagnostics.budget.cycling.restTSS * share));
    assert.equal(big.length, 0, 'geen dag krijgt het lange-ritaandeel');
  });

  test('herstelweek: verlaagde rit telt niet als hard; vaste TSS boven het weekdoel geeft een melding', () => {
    const wp = applyFixedSessions({}, club({ zone: 'Z4' }), MONDAY, MONDAY, { weeks: { [MONDAY]: { recovery: true } } });
    const low = mesoRow({ phase: 'build', dominant_type: 'ftp', dominant_modality: 'cycling', is_deload: true,
      strength_sessions: 0, running_minutes_cap: 0, endurance_tss_target: 60 });
    const r = solveWeek(low, slots, state(), wp, planParams(), NOW_MS);
    const kinds = r.diagnostics.constraints.map(c => c.kind);
    assert.ok(kinds.includes('fixed_adjusted'));
    assert.ok(kinds.includes('fixed_over_budget'));
    assert.ok(!r.diagnostics.constraints.some(c => c.kind === 'fixed_role' && c.hard));
  });
});
