'use strict';
// WB4 loopbibliotheek (docs/canon/workouts/lopen.json): pariteit van de
// WB1-formats met buildRunSessionBlocks, selectie in solveWeek met de
// TSS+10%-regel, en progressie op uitvoering per sport (canon:PER-28).
const { test, describe } = require('node:test');
const assert = require('node:assert');
const { loadRegister, WORKOUT_SPORTS } = require('../canonRegister');
const {
  buildRunSessionBlocks, buildRunBlocksFromWorkout, buildRunSession, runPaceZones, calcRunSessionTSS,
  selectWorkout, solveWeek, progressionEntry, computeProgressionLevels,
} = require('../planner');
const { deriveEventProfile, eventProfileForWeek } = require('../engine');
const { slot, mesoRow, planParams, runProfile } = require('./helpers');

const loop = loadRegister().workouts.filter(w => w._sport === 'loop' && w.status === 'actief');
const byId = id => loop.find(w => w.id === id);
const WB1_IDS = ['L-HER-Z1', 'L-DUU-Z2', 'L-TEM-20', 'L-SS-20', 'L-DRE-10', 'L-VO2-4', 'L-REP-1', 'L-CS-5',
  'L-TBL-20', 'L-RSIM-15', 'L-OPN-4x1'];

describe('WB4 pariteit met buildRunSessionBlocks', () => {
  test('elk loopsessietype heeft een WB1-format', () => {
    const covered = new Set(loop.filter(w => WB1_IDS.includes(w.id)).map(w => w.sessietype));
    for (const t of WORKOUT_SPORTS.loop.sessietypes) assert.ok(covered.has(t), `geen WB1-format voor ${t}`);
  });
  for (const id of WB1_IDS) {
    test(`${id} bouwt dezelfde blokken als de switch`, () => {
      const w = byId(id);
      assert.ok(w, `${id} ontbreekt`);
      for (const pace of [240, 300, 390]) for (const tss of [20, 40, 60, 90, 9999]) for (const dur of [20, 30, 45, 60, 90, 150]) {
        const zones = runPaceZones(pace);
        assert.deepStrictEqual(buildRunBlocksFromWorkout(w, tss, dur, zones), buildRunSessionBlocks(w.sessietype, tss, dur, zones),
          `tempo ${pace}, tss ${tss}, duur ${dur}`);
      }
    });
  }
});

describe('WB4 families', () => {
  const vast = loop.filter(w => w.schaal.knop === 'herhalingen' && w.schaal.max != null);
  test('drempel, VO2max, critical speed, tempoblokken en racetempo hebben elk een familie met minstens drie niveaus', () => {
    for (const t of ['threshold', 'vo2max', 'critical_speed', 'tempo_blocks', 'race_sim']) {
      const lv = new Set(vast.filter(w => w.sessietype === t).map(w => w.niveau));
      assert.ok(lv.size >= 3, `${t}: ${[...lv]}`);
    }
  });
  test('vaste formats alleen in base, build en piek; elk niveau één format per familie', () => {
    const seen = new Set();
    for (const w of vast) {
      assert.deepStrictEqual(w.fasen, ['base', 'build', 'peak'], w.id);
      const k = `${w.familie}|${w.niveau}`;
      assert.ok(!seen.has(k), `${w.id} deelt ${k}`);
      seen.add(k);
    }
  });
  test('4 x 4 Helgerud draagt het bewijslabel van de loopstudie', () => {
    const w = byId('L-VO2-4x4');
    assert.strictEqual(`${w.bewijs}:${w.bronnen.join(',')}`, 'bewijs:helgerud2007');
    assert.deepStrictEqual([w.structuur.werk.duur_min, w.structuur.herstel.duur_min, w.schaal.max], [4, 3, 4]);
  });
});

describe('WB4 selectWorkout voor lopen', () => {
  const zones = runPaceZones(300);
  const ctx = (o = {}) => {
    const dur = o.maxDur || 75;
    const sType = o.sType || 'threshold';
    return { phase: 'build', profile: 'run_threshold', level: 'intermediate', maxZone: 6, maxDur: dur, zones,
      targetTSS: calcRunSessionTSS(buildRunSessionBlocks(sType, 9999, dur, zones)), ...o };
  };
  test('kiest op het startniveau uit het engine-niveau', () => {
    assert.strictEqual(selectWorkout('loop', 'threshold', ctx()).workout.id, 'L-DRE-4x8');
    assert.strictEqual(selectWorkout('loop', 'threshold', ctx({ level: 'novice' })).workout.id, 'L-DRE-5x6');
  });
  test('taper krijgt het vrije WB1-format', () => {
    assert.strictEqual(selectWorkout('loop', 'threshold', ctx({ phase: 'taper' })).workout.id, 'L-DRE-10');
  });
  test('progressie leest het loopniveau, niet het fietsniveau', () => {
    const fiets = { drempel: { niveau: 9, familie: 'drempel_lang', bron: 'uitvoering' } };
    assert.strictEqual(selectWorkout('loop', 'threshold', ctx({ progression: fiets })).workout.id, 'L-DRE-4x8');
    const lopen = { loop_drempel: { niveau: 7, familie: 'drempel_cruise', bron: 'uitvoering' } };
    assert.strictEqual(selectWorkout('loop', 'threshold', ctx({ progression: lopen })).workout.id, 'L-DRE-4x10');
  });
  test('een vast format gaat niet boven de belasting van het slot onder de switch plus 10%', () => {
    for (const dur of [40, 50, 60, 75, 90]) for (const level of ['novice', 'intermediate', 'advanced', 'elite']) {
      const c = ctx({ maxDur: dur, level });
      const pick = selectWorkout('loop', 'threshold', c);
      if (!pick.workout) continue;
      const tss = calcRunSessionTSS(buildRunBlocksFromWorkout(pick.workout, c.targetTSS, dur, zones));
      assert.ok(tss <= c.targetTSS * 1.1 + 1e-9, `${pick.workout.id} ${tss} > ${c.targetTSS}`);
    }
  });
});

describe('WB4 loopsessie draagt een workout', () => {
  test('buildRunSession met workout: workout met sport loop op de sessie', () => {
    const s = buildRunSession('2026-07-15', 'threshold', 9999, 75, 300, byId('L-DRE-4x8'), 5);
    assert.deepStrictEqual(s.workout, { id: 'L-DRE-4x8', naam: 'Cruise-intervallen 4 x 8', familie: 'drempel_cruise',
      niveau: 5, energiesysteem: 'drempel', sport: 'loop', doelniveau: 5 });
    const work = s.blokken.find(b => b.herhalingen);
    assert.deepStrictEqual([work.herhalingen, work.duration], [4, 8]);
    assert.strictEqual(buildRunSession('2026-07-15', 'threshold', 9999, 75, 300).workout, undefined);
  });

  test('progressielog en niveaus voor lopen staan los van de fiets', () => {
    const run = buildRunSession('2026-07-15', 'threshold', 9999, 75, 300, byId('L-DRE-4x8'), 5);
    run.execution = { uitkomst: 'gehaald' };
    const e = progressionEntry('2026-07-15', run);
    assert.strictEqual(e.systeem, 'loop_drempel');
    const levels = computeProgressionLevels([e], '2026-07-16');
    assert.strictEqual(levels.loop_drempel.niveau, 6);
    assert.strictEqual(levels.drempel, undefined);
    // Gehaald maar zwaarder dan verwacht (RPE 10 > drempel 7 + marge): niveau blijft.
    const hard = computeProgressionLevels([{ ...e, rpe: 10 }], '2026-07-16');
    assert.strictEqual(hard.loop_drempel.niveau, 5);
  });

  test('solveWeek: halve marathon, build: de drempelloop komt uit de bibliotheek', () => {
    const ep = eventProfileForWeek(deriveEventProfile({ sport: 'running', preset: 'half_marathon', duration_min: 105 }), 'build', false, 'moderate');
    const meso = mesoRow({ phase: 'build', dominant_type: 'event', dominant_modality: 'running', strength_sessions: 0,
      running_minutes_cap: 300, endurance_tss_target: 400, event_profile: ep, level: 'intermediate' });
    const slots = [
      slot({ date: '2026-07-13', modalities: ['running'], minutes: 60, hour: '07:00' }),
      slot({ date: '2026-07-15', modalities: ['running'], minutes: 75, hour: '07:00' }),
      slot({ date: '2026-07-17', modalities: ['running'], minutes: 45, hour: '07:00' }),
      slot({ date: '2026-07-19', modalities: ['running'], minutes: 120, hour: '08:00' }),
    ];
    const res = solveWeek(meso, slots, { ftp: 250, thresholdPace: 300, runBaseline: null, runAcwr: null, runProfile: runProfile('2026-07-13', [120, 75, 60, 45]) },
      {}, planParams(), Date.UTC(2026, 6, 13));
    const runs = Object.values(res.sessions).flat().filter(s => s.type === 'running');
    const q = runs.find(s => s.sessionType === 'threshold');
    assert.ok(q, `geen drempelloop: ${runs.map(s => s.sessionType)}`);
    assert.strictEqual(q.workout.familie, 'drempel_cruise');
    assert.strictEqual(q.workout.sport, 'loop');
    for (const s of runs) assert.ok(s.workout, `${s.sessionType} zonder workout`);
  });

  test('vrijgekomen minuten van de kwaliteitsloop komen als Z2 vóór de uitloop (loopvolume gelijk)', () => {
    const ep = eventProfileForWeek(deriveEventProfile({ sport: 'running', preset: 'half_marathon', duration_min: 105 }), 'build', false, 'moderate');
    const meso = mesoRow({ phase: 'build', dominant_type: 'event', dominant_modality: 'running', strength_sessions: 0,
      running_minutes_cap: 300, endurance_tss_target: 400, event_profile: ep, level: 'intermediate' });
    const slots = [
      slot({ date: '2026-07-13', modalities: ['running'], minutes: 60, hour: '07:00' }),
      slot({ date: '2026-07-15', modalities: ['running'], minutes: 75, hour: '07:00' }),
      slot({ date: '2026-07-19', modalities: ['running'], minutes: 120, hour: '08:00' }),
    ];
    const res = solveWeek(meso, slots, { ftp: 250, thresholdPace: 300, runBaseline: null, runAcwr: null, runProfile: runProfile('2026-07-13', [120, 75, 60, 45]) },
      {}, planParams(), Date.UTC(2026, 6, 13));
    const q = Object.values(res.sessions).flat().find(s => s.type === 'running' && s.sessionType === 'threshold');
    assert.ok(q && q.workout, 'geen drempelloop uit de bibliotheek');
    // De harde loop krijgt de ruimere van de twee dagen (75 min); het format alleen is korter.
    assert.strictEqual(q.duration, 75);
    const i = q.blokken.findIndex(b => b.type === 'work' && b.zone === 'Z2');
    assert.ok(i > 0, 'geen Z2-blok');
    assert.strictEqual(q.blokken[i + 1].type, 'cooldown');
    assert.ok(q.blokken[i - 1].herhalingen > 0, 'Z2 staat niet direct na de herhalingen');
    assert.strictEqual(q.workout.familie, 'drempel_cruise');
    assert.ok(res.diagnostics.constraints.some(c => c.kind === 'run_z2_tail' && c.date === '2026-07-15'));
  });

  test('lichter format vandaag krijgt geen Z2 erbij', () => {
    const meso = mesoRow({ phase: 'build', dominant_type: 'event', dominant_modality: 'running', strength_sessions: 0,
      running_minutes_cap: 300, endurance_tss_target: 400,
      event_profile: eventProfileForWeek(deriveEventProfile({ sport: 'running', preset: 'half_marathon', duration_min: 105 }), 'build', false, 'moderate'),
      level: 'intermediate' });
    const slots = [
      slot({ date: '2026-07-13', modalities: ['running'], minutes: 60, hour: '07:00' }),
      slot({ date: '2026-07-19', modalities: ['running'], minutes: 120, hour: '08:00' }),
    ];
    const res = solveWeek(meso, slots, { ftp: 250, thresholdPace: 300, runBaseline: null, runAcwr: null, runProfile: runProfile('2026-07-13', [120, 75, 60, 45]),
      lighterToday: { reden: 'readiness 40' } }, {}, planParams(), Date.UTC(2026, 6, 13));
    const q = Object.values(res.sessions).flat().find(s => s.type === 'running' && s.sessionType === 'threshold');
    assert.ok(q, 'geen drempelloop');
    assert.ok(!q.blokken.some(b => b.type === 'work' && b.zone === 'Z2'));
  });
});
