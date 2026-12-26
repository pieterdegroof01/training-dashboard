'use strict';
// Alle testcases delen dezelfde vaste nowMs (maandag 2026-07-13T00:00:00Z) en
// hetzelfde week_start, zodat het venster (week_start .. +6 dagen) en
// "vandaag"-filter (slot_date >= todayISO(nowMs)) voorspelbaar blijven.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { solveWeek } = require('../planner');
const { slot, mesoRow, planParams, runProfile } = require('./helpers');

const NOW_MS = Date.UTC(2026, 6, 13);

function baseState(overrides) {
  return Object.assign({
    ftp: 250,
    thresholdPace: 300, // 5:00/km
    runBaseline: null,
    runAcwr: null,
    runProfile: runProfile('2026-07-13', [60, 60, 45]),
  }, overrides);
}

describe('solveWeek — C5a', () => {
  test('a. legszoneplafond uit engine: Z2 dag erna, Z3 tweede dag, Z5 derde dag; geen sweetspot/threshold op Z2-dag', () => {
    const meso = mesoRow({
      phase: 'build', dominant_type: 'ftp', dominant_modality: 'cycling',
      strength_sessions: 1, running_minutes_cap: 0, endurance_tss_target: 400,
    });
    const slots = [
      slot({ date: '2026-07-13', modalities: ['strength'], minutes: 60, hour: '18:00' }),
      slot({ date: '2026-07-14', modalities: ['cycling'],  minutes: 90, hour: '18:00' }),
      slot({ date: '2026-07-15', modalities: ['cycling'],  minutes: 90, hour: '18:00' }),
      slot({ date: '2026-07-16', modalities: ['cycling'],  minutes: 90, hour: '18:00' }),
    ];
    const state = baseState({ thresholdPace: null });

    // Sinds KR2 plant de planner zelf hele lichaam (matig); een zware beensessie
    // staat er dus al, bijvoorbeeld als vaste sessie.
    const legs = { '2026-07-13': [{ type: 'strength', split: 'legs', timeOfDay: '18:00', duration: 60 }] };
    const result = solveWeek(meso, slots, state, legs, planParams(), NOW_MS);

    assert.strictEqual(result.diagnostics.zoneCeilings['2026-07-14'], 2);
    assert.strictEqual(result.diagnostics.zoneCeilings['2026-07-15'], 3);
    assert.strictEqual(result.diagnostics.zoneCeilings['2026-07-16'], 5);

    const tuePresc = result.prescriptions.find(p => p.prescribed_date === '2026-07-14' && p.modality === 'cycling');
    assert.ok(tuePresc, 'dinsdag heeft een fietsprescriptie');
    assert.notStrictEqual(tuePresc.session_type, 'sweetspot');
    assert.notStrictEqual(tuePresc.session_type, 'threshold');

    assert.ok(!result.prescriptions.some(p => p.modality === 'strength'), 'de vaste beensessie is de krachttraining van de week');

    const planned = solveWeek(meso, slots, state, {}, planParams(), NOW_MS);
    const strength = planned.prescriptions.find(p => p.modality === 'strength');
    assert.deepStrictEqual([strength.session_type, strength.prescribed_date], ['full', '2026-07-13']);
    assert.deepStrictEqual(['14', '15'].map(d => planned.diagnostics.zoneCeilings[`2026-07-${d}`]), [3, 5]);
  });

  test('b. idempotentie: tweede aanroep met output van de eerste levert nul nieuwe sessies', () => {
    const meso = mesoRow({
      phase: 'build', dominant_type: 'ftp', dominant_modality: 'cycling',
      strength_sessions: 1, running_minutes_cap: 0, endurance_tss_target: 400,
    });
    const slots = [
      slot({ date: '2026-07-13', modalities: ['strength'], minutes: 60, hour: '18:00' }),
      slot({ date: '2026-07-14', modalities: ['cycling'],  minutes: 90, hour: '18:00' }),
      slot({ date: '2026-07-15', modalities: ['cycling'],  minutes: 90, hour: '18:00' }),
    ];
    const state = baseState({ thresholdPace: null });

    const first = solveWeek(meso, slots, state, {}, planParams(), NOW_MS);
    const second = solveWeek(meso, slots, state, first.sessions, planParams(), NOW_MS);

    assert.strictEqual(Object.keys(second.sessions).length, 0);
    assert.strictEqual(second.prescriptions.length, 0);
  });

  test('c. handmatige krachtsessie blijft staan en telt af van strength_sessions', () => {
    const meso = mesoRow({
      phase: 'build', dominant_type: 'base', dominant_modality: 'cycling',
      strength_sessions: 2, running_minutes_cap: 0, endurance_tss_target: 200,
    });
    const slots = [
      slot({ date: '2026-07-14', modalities: ['strength'], minutes: 60, hour: '18:00' }),
      slot({ date: '2026-07-15', modalities: ['strength'], minutes: 60, hour: '18:00' }),
    ];
    const existingSessions = {
      '2026-07-13': [{
        date: '2026-07-13', type: 'strength', split: 'push', duration: 60,
        timeOfDay: '07:00', targetTSS: null, aiGenerated: false, source: 'manual', title: 'Manual Push',
      }],
    };
    const before = JSON.parse(JSON.stringify(existingSessions));
    const state = baseState({ thresholdPace: null });

    const result = solveWeek(meso, slots, state, existingSessions, planParams(), NOW_MS);

    const newStrength = Object.values(result.sessions).flat().filter(s => s.type === 'strength');
    assert.strictEqual(newStrength.length, 1); // 2 - 1 bestaande = 1 nieuwe
    assert.deepStrictEqual(existingSessions, before); // input niet gemuteerd
  });

  test('d. loopslot binnen 6u van legs: conflict; op 24u: geplaatst', () => {
    const meso = mesoRow({
      phase: 'build', dominant_type: 'base', dominant_modality: 'cycling',
      strength_sessions: 0, running_minutes_cap: 180, endurance_tss_target: 100,
    });
    const slots = [
      slot({ date: '2026-07-13', modalities: ['running'], minutes: 60, hour: '21:00' }), // 3u na legs
      slot({ date: '2026-07-14', modalities: ['running'], minutes: 60, hour: '18:00' }), // 24u na legs
    ];
    const existingSessions = {
      '2026-07-13': [{
        date: '2026-07-13', type: 'strength', split: 'legs', duration: 60,
        timeOfDay: '18:00', targetTSS: null,
      }],
    };
    const state = baseState({ runBaseline: { longestM: 50000, runCount: 10 } });

    const result = solveWeek(meso, slots, state, existingSessions, planParams(), NOW_MS);

    assert.ok(result.diagnostics.constraints.some(
      c => c.kind === 'run_legs_conflict' && c.date === '2026-07-13'));
    const runOn13 = (result.sessions['2026-07-13'] || []).some(s => s.type === 'running');
    assert.strictEqual(runOn13, false);
    const runOn14 = (result.sessions['2026-07-14'] || []).some(s => s.type === 'running');
    assert.strictEqual(runOn14, true);
  });

  test('e. spike-guard kort de lange duurloop in tot hoogstens 11km bij runBaseline longestM=10000', () => {
    const meso = mesoRow({
      phase: 'build', dominant_type: 'base', dominant_modality: 'cycling',
      strength_sessions: 0, running_minutes_cap: 200, endurance_tss_target: 100,
    });
    const slots = [
      slot({ date: '2026-07-13', modalities: ['running'], minutes: 97, hour: '18:00' }),
    ];
    const state = baseState({ runBaseline: { longestM: 10000, runCount: 5, reliability: 'ok' }, runProfile: runProfile('2026-07-13', [90]) });

    const result = solveWeek(meso, slots, state, {}, planParams(), NOW_MS);

    const runSession = (result.sessions['2026-07-13'] || []).find(s => s.type === 'running');
    assert.ok(runSession, 'lange duurloop is geplaatst');
    const { plannedRunDistanceM } = require('../planner');
    const distanceM = plannedRunDistanceM(runSession.blokken, state.thresholdPace);
    assert.ok(distanceM <= 11000, `distanceM=${distanceM}`);
    assert.ok(result.diagnostics.constraints.some(c => c.kind === 'run_spike_capped'));
  });

  test('f. runAcwr.status high geeft een melding en houdt geen loop tegen (canon:LOP-05)', () => {
    const meso = mesoRow({
      phase: 'build', dominant_type: 'base', dominant_modality: 'cycling',
      strength_sessions: 0, running_minutes_cap: 200, endurance_tss_target: 100,
    });
    const slots = [
      slot({ date: '2026-07-13', modalities: ['running'], minutes: 60, hour: '18:00' }),
    ];
    const state = baseState({ runAcwr: { status: 'high', acwr: 1.8 } });

    const result = solveWeek(meso, slots, state, {}, planParams(), NOW_MS);

    const zonder = solveWeek(meso, slots, baseState(), {}, planParams(), NOW_MS);
    assert.ok(Object.values(result.sessions).flat().some(s => s.type === 'running'));
    assert.deepStrictEqual(result.sessions, zonder.sessions);
    assert.ok(result.diagnostics.constraints.some(c => c.kind === 'acwr_warn'));
  });

  test('g. referentieweek van 100 min begrenst het loopvolume op hoogstens 110 min ondanks hogere running_minutes_cap', () => {
    const meso = mesoRow({
      phase: 'build', dominant_type: 'base', dominant_modality: 'cycling',
      strength_sessions: 0, running_minutes_cap: 300, endurance_tss_target: 100,
    });
    const slots = [
      slot({ date: '2026-07-13', modalities: ['running'], minutes: 90, hour: '18:00' }),
      slot({ date: '2026-07-14', modalities: ['running'], minutes: 90, hour: '18:00' }),
    ];
    const state = baseState({ runProfile: runProfile('2026-07-13', [50, 50]) });

    const result = solveWeek(meso, slots, state, {}, planParams(), NOW_MS);

    const totalMin = Object.values(result.sessions).flat()
      .filter(s => s.type === 'running')
      .reduce((s, x) => s + x.duration, 0);
    // De lange loop groeit naar 55 (LOP-04), de rustige loop houdt zijn 50.
    assert.equal(totalMin, 105);
  });

  test('h. krachtsessies hebben targetTSS null; endurance-TSS (fiets+loop) overschrijdt endurance_tss_target niet', () => {
    const meso = mesoRow({
      phase: 'build', dominant_type: 'base', dominant_modality: 'cycling',
      strength_sessions: 1, running_minutes_cap: 60, endurance_tss_target: 300,
    });
    const slots = [
      slot({ date: '2026-07-13', modalities: ['strength'], minutes: 60, hour: '18:00' }),
      slot({ date: '2026-07-14', modalities: ['running'],  minutes: 60, hour: '18:00' }),
      slot({ date: '2026-07-15', modalities: ['cycling'],  minutes: 90, hour: '18:00' }),
    ];
    const state = baseState({ runBaseline: { longestM: 50000, runCount: 10 } });

    const result = solveWeek(meso, slots, state, {}, planParams(), NOW_MS);

    const strengthSessions = Object.values(result.sessions).flat().filter(s => s.type === 'strength');
    assert.ok(strengthSessions.length > 0);
    for (const s of strengthSessions) assert.strictEqual(s.targetTSS, null);
    for (const p of result.prescriptions.filter(p => p.modality === 'strength')) {
      assert.strictEqual(p.target_tss, null);
    }

    const enduranceTSS = result.prescriptions
      .filter(p => p.modality === 'cycling' || p.modality === 'running')
      .reduce((sum, p) => sum + (p.target_tss || 0), 0);
    assert.ok(enduranceTSS <= meso.endurance_tss_target, `enduranceTSS=${enduranceTSS}`);
  });

  test('i. is_deload: true levert geen enkele HIT-sessie', () => {
    const meso = mesoRow({
      phase: 'build', dominant_type: 'ftp', dominant_modality: 'cycling',
      is_deload: true, strength_sessions: 0, running_minutes_cap: 0, endurance_tss_target: 300,
    });
    const slots = [
      slot({ date: '2026-07-16', modalities: ['cycling'], minutes: 90, hour: '18:00' }),
      slot({ date: '2026-07-17', modalities: ['cycling'], minutes: 90, hour: '18:00' }),
      slot({ date: '2026-07-18', modalities: ['cycling'], minutes: 60, hour: '18:00' }),
    ];
    const state = baseState({ thresholdPace: null });

    const result = solveWeek(meso, slots, state, {}, planParams(), NOW_MS);

    const hitTypes = ['threshold', 'vo2max', 'sweetspot', 'tempo'];
    for (const p of result.prescriptions.filter(p => p.modality === 'cycling')) {
      assert.ok(!hitTypes.includes(p.session_type), `onverwacht HIT-type in deload: ${p.session_type}`);
    }
  });

  test('j. zonder thresholdPace: rustige loop op gevoel zonder tempodoel (canon:LOP-07)', () => {
    const meso = mesoRow({
      phase: 'build', dominant_type: 'base', dominant_modality: 'cycling',
      strength_sessions: 0, running_minutes_cap: 100, endurance_tss_target: 100,
    });
    const slots = [
      slot({ date: '2026-07-13', modalities: ['running'], minutes: 60, hour: '18:00' }),
    ];
    const state = baseState({ thresholdPace: null });

    const result = solveWeek(meso, slots, state, {}, planParams(), NOW_MS);

    const [loop] = Object.values(result.sessions).flat().filter(s => s.type === 'running');
    assert.ok(loop && loop.duration > 0);
    assert.match(loop.title, /op gevoel/);
    assert.ok(loop.blokken.every(b => b.opGevoel && b.paceMinSec === undefined && ['Z1', 'Z2'].includes(b.zone)));
    assert.ok(result.diagnostics.constraints.some(c => c.kind === 'no_threshold_pace'));
  });

  test('k. zonder loopprofiel plaatst de solver geen lopen: er is dan geen grens om op te bouwen', () => {
    const meso = mesoRow({ strength_sessions: 0, running_minutes_cap: 100 });
    const result = solveWeek(meso, [slot({ date: '2026-07-13', modalities: ['running'], minutes: 60, hour: '18:00' })],
      baseState({ runProfile: null }), {}, planParams(), NOW_MS);
    assert.deepStrictEqual(result.sessions, {});
    assert.ok(result.diagnostics.constraints.some(c => c.kind === 'run_profile_missing'));
  });
});

describe('solveWeek: één slot is één tijdvak', () => {
  const both = (date, minutes, hour) => slot({ date, minutes, modalities: ['cycling', 'running'], hour });
  const meso = o => mesoRow({ strength_sessions: 0, running_minutes_cap: 300, endurance_tss_target: 300, ...o });

  test('een loop die het slot vult laat geen rit in dezelfde minuten toe', () => {
    const r = solveWeek(meso({ running_minutes_cap: 60 }), [both('2026-07-14', 60)], baseState(), {}, planParams(), NOW_MS);
    assert.deepStrictEqual((r.sessions['2026-07-14'] || []).map(s => s.type), ['running']);
  });

  test('blijft er genoeg over, dan krijgt de rit de rest van het slot', () => {
    const r = solveWeek(meso({ running_minutes_cap: 40 }), [both('2026-07-14', 120)], baseState(), {}, planParams(), NOW_MS);
    const day = r.sessions['2026-07-14'];
    assert.deepStrictEqual(day.map(s => s.type).sort(), ['cycling', 'running']);
    assert.ok(day.reduce((t, s) => t + s.duration, 0) <= 120, JSON.stringify(day.map(s => s.duration)));
  });

  test('geen dag krijgt meer duurminuten dan er slots zijn, over 500 willekeurige weken', () => {
    let seed = 11;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const pick = a => a[Math.floor(rnd() * a.length)];
    for (let i = 0; i < 500; i++) {
      const slots = [];
      for (let d = 13; d < 20; d++) {
        for (let k = 0; k < pick([0, 1, 1, 2]); k++) {
          slots.push(slot({ date: `2026-07-${d}`, minutes: pick([30, 45, 60, 90, 120]), hour: k ? '18:00' : '07:00',
            modalities: pick([['cycling'], ['running'], ['cycling', 'running']]) }));
        }
      }
      const r = solveWeek(meso({ phase: pick(['base', 'build', 'peak']), endurance_tss_target: pick([100, 200, 400]) }),
        slots, baseState({ ftp: pick([null, 250]) }), {}, planParams(), NOW_MS);
      for (const [date, sess] of Object.entries(r.sessions)) {
        const room = slots.filter(s => s.slot_date === date).reduce((t, s) => t + s.minutes, 0);
        const used = sess.reduce((t, s) => t + s.duration, 0);
        assert.ok(used <= room, `week ${i} ${date}: ${used} van ${room} min`);
      }
    }
  });
});
