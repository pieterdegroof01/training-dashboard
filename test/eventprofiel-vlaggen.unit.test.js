'use strict';
// Eventprofielvlaggen in de planner: klimblokken (klimtijdrit), back-to-back
// (meerdaagse koers) en heuvel- en afdaalwerk (trail). Canon
// docs/PeakForm_Trainingstheorie.md, secties "Specificiteit per eventtype" en
// "Excentrische belasting en spierschade". Urenbudget en dagplafond blijven
// leidend: de vlaggen veranderen de inhoud van sessies, niet hun duur of TSS,
// behalve back-to-back, dat binnen hetzelfde weekbudget een tweede lange dag maakt.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { deriveEventProfile, eventProfileForWeek, eventWorkForWeek } = require('../engine');
const { solveWeek } = require('../planner');
const { slot, mesoRow, planParams, runProfile } = require('./helpers');
const { corpus, slotsFor } = require('./eventprofiel-planner.corpus');

const NOW_MS = Date.UTC(2026, 6, 13); // maandag 2026-07-13

function profile(fields, phase, { sport = 'cycling', deload = false, budget = 'moderate' } = {}) {
  return eventProfileForWeek(deriveEventProfile({ sport, ...fields }), phase, deload, budget);
}
function meso(event_profile, overrides = {}) {
  return mesoRow({ dominant_type: 'event', dominant_modality: 'cycling', strength_sessions: 0,
    running_minutes_cap: 0, endurance_tss_target: 900, event_profile, ...overrides });
}
function state(o = {}) {
  return { ftp: 250, thresholdPace: 300, runBaseline: null, runAcwr: null, runProfile: runProfile('2026-07-13', [130, 60, 60, 45]), ...o };
}
const bike = res => res.prescriptions.filter(p => p.modality === 'cycling');
const workOf = p => p.blocks.find(b => b.type === 'work' && b.herhalingen);
// Duur, TSS, type en datum: wat het urenbudget en het weekdoel raken.
const shape = res => res.prescriptions.map(p => [p.prescribed_date, p.modality, p.session_type, p.target_duration_min, p.target_tss]);

const WEEK = [
  slot({ date: '2026-07-14', modalities: ['cycling'], minutes: 75, hour: '18:00' }),
  slot({ date: '2026-07-15', modalities: ['cycling'], minutes: 60, hour: '18:00' }),
  slot({ date: '2026-07-16', modalities: ['cycling', 'strength'], minutes: 90, hour: '18:00' }),
  slot({ date: '2026-07-18', modalities: ['cycling'], minutes: 240, hour: '09:00' }),
  slot({ date: '2026-07-19', modalities: ['cycling'], minutes: 120, hour: '10:00' }),
];

describe('engine eventWorkForWeek', () => {
  test('zonder vlaggen: niets', () => {
    for (const phase of ['base', 'build', 'peak', 'taper', 'race_week']) {
      assert.deepEqual(profile({ preset: 'time_trial' }, phase).event_work,
        { climb_blocks: null, back_to_back: null, hill_work: false, downhill_min: null });
    }
  });

  test('klimtijdrit: klimblokken op 60-70 rpm alleen in gewone build- en piekweken', () => {
    assert.deepEqual(profile({ preset: 'hill_climb_tt' }, 'build').event_work.climb_blocks, { cadence_rpm: [60, 70] });
    assert.ok(profile({ preset: 'hill_climb_tt' }, 'peak').event_work.climb_blocks);
    for (const phase of ['base', 'taper', 'race_week']) assert.equal(profile({ preset: 'hill_climb_tt' }, phase).event_work.climb_blocks, null);
    assert.equal(profile({ preset: 'hill_climb_tt' }, 'build', { deload: true }).event_work.climb_blocks, null);
    assert.ok(profile({ preset: 'road_race', elevation_m: 1500 }, 'build').event_work.climb_blocks, 'ook via hoogtemeters');
  });

  test('meerdaags: back-to-back bij fietsen in build en piek, niet bij lopen', () => {
    assert.deepEqual(profile({ preset: 'road_race', days: 3 }, 'build').event_work.back_to_back, { second_day_fraction: 0.75 });
    assert.equal(profile({ preset: 'road_race', days: 3 }, 'taper').event_work.back_to_back, null);
    assert.equal(profile({ preset: 'road_race', days: 1 }, 'build').event_work.back_to_back, null);
    assert.equal(profile({ preset: 'trail', days: 2 }, 'build', { sport: 'running' }).event_work.back_to_back, null);
  });

  test('trail: heuvelwerk in de opbouw, afdalen per fase opgebouwd', () => {
    const w = (phase, deload = false) => profile({ preset: 'trail', duration_min: 240 }, phase, { sport: 'running', deload }).event_work;
    assert.equal(w('build').hill_work, true);
    assert.equal(w('base').hill_work, false);
    assert.deepEqual(['base', 'build', 'peak', 'taper', 'race_week'].map(p => w(p).downhill_min), [5, 10, 15, 5, null]);
    assert.equal(w('peak', true).downhill_min, 5, 'herstelweek: hoogstens 5 min');
    assert.equal(eventWorkForWeek({ hills: true, downhill: true }, 'cycling', 'build', false).downhill_min, null);
  });
});

describe('planner: klimblokken bij een klimtijdrit', () => {
  const run = (fields, phase, o = {}) => solveWeek(meso(profile(fields, phase), { phase, ...o }), WEEK, state(), {}, planParams(), NOW_MS);

  test('piek: racetempo wordt klimblok op lage cadans, VO2max 30/15 niet; duur en TSS gelijk aan de tijdrit', () => {
    const climb = run({ preset: 'hill_climb_tt', duration_min: 30 }, 'peak');
    const flat = run({ preset: 'time_trial', duration_min: 30 }, 'peak');
    assert.deepEqual(shape(climb), shape(flat));
    const rp = bike(climb).find(p => p.session_type === 'race_pace');
    assert.deepEqual(workOf(rp).cadenceRpm, [60, 70]);
    assert.match(workOf(rp).structuur, /bergop.*60-70 rpm/);
    assert.match(rp.rationale, /klimblokken op 60-70 rpm/);
    assert.match(climb.sessions[rp.prescribed_date][0].title, /^Klimblokken: Racetempo/);
    const vo2 = bike(climb).find(p => p.session_type === 'vo2max_30_15');
    assert.ok(vo2);
    assert.equal(workOf(vo2).cadenceRpm, undefined);
  });

  test('build: drempelsessie krijgt de klimblokken, precies één per week', () => {
    const res = run({ preset: 'hill_climb_tt', duration_min: 30 }, 'build');
    const climbs = bike(res).filter(p => (workOf(p) || {}).cadenceRpm);
    assert.equal(climbs.length, 1);
    assert.equal(climbs[0].session_type, 'threshold');
  });

  test('base en herstelweek: identiek aan de tijdrit', () => {
    for (const [phase, o] of [['base', {}], ['build', { is_deload: true }]]) {
      const a = solveWeek(meso(profile({ preset: 'hill_climb_tt', duration_min: 30 }, phase, { deload: !!o.is_deload }), { phase, ...o }), WEEK, state(), {}, planParams(), NOW_MS);
      const b = solveWeek(meso(profile({ preset: 'time_trial', duration_min: 30 }, phase, { deload: !!o.is_deload }), { phase, ...o }), WEEK, state(), {}, planParams(), NOW_MS);
      assert.deepEqual(a, b);
    }
  });
});

describe('planner: back-to-back bij een meerdaagse koers', () => {
  // Zondag 180 min: ruim genoeg voor 75% van de lange rit.
  const B2B_WEEK = WEEK.map(s => s.slot_date === '2026-07-19' ? { ...s, minutes: 180 } : s);
  const run = (fields, phase, slots = B2B_WEEK, o = {}) =>
    solveWeek(meso(profile(fields, phase), { phase, ...o }), slots, state(), {}, planParams(), NOW_MS);

  test('build: Z2-rit op de dag na de lange rit, 75% van de lange rit, nooit een harde dag', () => {
    const res = run({ preset: 'road_race', duration_min: 150, days: 3 }, 'build');
    const long = bike(res).find(p => p.prescribed_date === '2026-07-18');
    const b2b = bike(res).find(p => p.prescribed_date === '2026-07-19');
    assert.equal(long.session_type, 'endurance');
    assert.equal(b2b.session_type, 'endurance');
    assert.match(b2b.rationale, /^back-to-back/);
    assert.match(res.sessions['2026-07-19'][0].title, /^Back-to-back: Duur Z2/);
    assert.ok(Math.abs(b2b.target_tss - Math.round(long.target_tss * 0.75)) <= 3, `${b2b.target_tss} vs ${long.target_tss}`);
    assert.ok(b2b.target_duration_min <= 180);
  });

  test('weekbudget blijft hard: niet meer fiets-TSS dan zonder back-to-back', () => {
    const tss = res => bike(res).reduce((s, p) => s + p.target_tss, 0);
    for (const target of [300, 500, 900]) {
      for (const slots of [WEEK, B2B_WEEK]) {
        const with2 = run({ preset: 'road_race', duration_min: 150, days: 3 }, 'build', slots, { endurance_tss_target: target });
        assert.ok(tss(with2) <= target, `${tss(with2)} > ${target}`);
      }
    }
  });

  test('geen fietsslot naast de lange rit: melding, verder het gewone plan', () => {
    const slots = B2B_WEEK.filter(s => s.slot_date !== '2026-07-19');
    const res = run({ preset: 'road_race', duration_min: 150, days: 3 }, 'build', slots);
    assert.ok(res.diagnostics.constraints.some(c => c.kind === 'back_to_back_no_slot' && c.date === '2026-07-18'));
    assert.ok(!bike(res).some(p => /^back-to-back/.test(p.rationale)));
  });

  test('dag ervoor als de dag erna niet kan', () => {
    const slots = [...B2B_WEEK.filter(s => s.slot_date !== '2026-07-19'),
      slot({ date: '2026-07-17', modalities: ['cycling'], minutes: 120, hour: '18:00' })];
    const res = run({ preset: 'road_race', duration_min: 150, days: 3 }, 'build', slots);
    assert.match(bike(res).find(p => p.prescribed_date === '2026-07-17').rationale, /^back-to-back/);
  });

  test('taper: identiek aan een eendaagse koers', () => {
    const a = run({ preset: 'road_race', duration_min: 150, days: 3 }, 'taper');
    const b = run({ preset: 'road_race', duration_min: 150 }, 'taper');
    assert.deepEqual(a, b);
  });
});

describe('planner: heuvel- en afdaalwerk bij trail', () => {
  const RUN_WEEK = [
    slot({ date: '2026-07-13', modalities: ['running'], minutes: 60, hour: '07:00' }),
    slot({ date: '2026-07-15', modalities: ['running'], minutes: 60, hour: '07:00' }),
    slot({ date: '2026-07-17', modalities: ['running'], minutes: 45, hour: '07:00' }),
    slot({ date: '2026-07-19', modalities: ['running'], minutes: 180, hour: '08:00' }),
  ];
  const run = (preset, phase, o = {}) => solveWeek(
    meso(profile({ preset, duration_min: 240 }, phase, { sport: 'running', deload: !!o.is_deload }),
      { phase, dominant_modality: 'running', running_minutes_cap: 300, endurance_tss_target: 400, ...o }),
    RUN_WEEK, state(), {}, planParams(), NOW_MS);

  test('build: kwaliteitsloop bergop, lange loop met 10 min bergaf; duur en TSS gelijk aan de marathon', () => {
    const trail = run('trail', 'build');
    assert.deepEqual(shape(trail), shape(run('marathon', 'build')));
    const q = trail.prescriptions.find(p => p.session_type === 'tempo_blocks');
    assert.match(workOf(q).structuur, /^Bergop/);
    assert.match(q.rationale, /bergop$/);
    const long = trail.prescriptions.find(p => p.rationale.startsWith('lange duurloop'));
    const down = long.blocks.filter(b => /^Bergaf/.test(b.structuur || ''));
    assert.equal(down.length, 1);
    assert.equal(down[0].duration, 10);
    assert.equal(down[0].zone, 'Z2');
    assert.equal(long.rationale, 'lange duurloop, 10 min bergaf');
  });

  test('afdalen groeit per fase: base 5, piek 15; geen heuvelwerk in base', () => {
    const downMin = res => res.prescriptions.find(p => p.rationale.startsWith('lange duurloop'))
      .blocks.filter(b => /^Bergaf/.test(b.structuur || '')).reduce((s, b) => s + b.duration, 0);
    const base = run('trail', 'base');
    assert.equal(downMin(base), 5);
    assert.ok(!base.prescriptions.some(p => /^Bergop/.test((workOf(p) || {}).structuur || '')));
    assert.equal(downMin(run('trail', 'peak')), 15);
  });

  test('lange loop te kort voor het afdaalblok: melding, geen afdaalblok', () => {
    const res = solveWeek(meso(profile({ preset: 'trail', duration_min: 240 }, 'peak', { sport: 'running' }),
      { phase: 'peak', dominant_modality: 'running', running_minutes_cap: 30, endurance_tss_target: 400 }),
      RUN_WEEK, state({ runProfile: runProfile('2026-07-13', [30]) }), {}, planParams(), NOW_MS);
    assert.ok(res.diagnostics.constraints.some(c => c.kind === 'downhill_no_room'));
  });
});

describe('corpus met vlaggen: urenbudget en slots blijven leidend', () => {
  const pairs = [
    [{ preset: 'hill_climb_tt', duration_min: 30 }, { preset: 'time_trial', duration_min: 30 }, ['cycling']],
    [{ preset: 'trail', duration_min: 240 }, { preset: 'marathon', duration_min: 240 }, ['running']],
  ];
  test('klimtijdrit en trail: elke week dezelfde duur en TSS als het profiel zonder vlag', () => {
    for (const [flagged, plain, sports] of pairs) {
      const a = corpus(flagged, sports).map(x => shape(x.res));
      const b = corpus(plain, sports).map(x => shape(x.res));
      assert.deepEqual(a, b);
    }
  });

  test('meerdaags: geen sessie langer dan zijn slot, fiets-TSS niet boven het weekbudget', () => {
    // Het weekbudget kan zonder vlag al licht overschreden worden door de
    // minimumduur van een sessie (2 van de 252 weken, bestaand gedrag); de
    // eis is dat back-to-back daar nooit iets bovenop zet.
    const rows = corpus({ preset: 'road_race', duration_min: 180, days: 3 }, ['cycling']);
    const plain = corpus({ preset: 'road_race', duration_min: 180 }, ['cycling']);
    assert.ok(rows.some(x => x.res.prescriptions.some(p => /^back-to-back/.test(p.rationale || ''))));
    for (const [i, x] of rows.entries()) {
      const slots = slotsFor(x.week, x.tpl);
      for (const p of x.res.prescriptions) {
        if (p.modality === 'strength') continue;
        const max = Math.max(...slots.filter(s => s.slot_date === p.prescribed_date).map(s => s.minutes));
        assert.ok(p.target_duration_min <= max, `${x.week} ${x.tpl} ${p.prescribed_date}: ${p.target_duration_min} > ${max}`);
      }
      const bikeTSS = bike(x.res).reduce((s, p) => s + p.target_tss, 0);
      const cap = Math.max(x.row.endurance_tss_target, bike(plain[i].res).reduce((s, p) => s + p.target_tss, 0));
      assert.ok(bikeTSS <= cap, `${x.week} ${x.tpl}: ${bikeTSS} > ${cap}`);
    }
  });
});
