'use strict';
// C8b: wedstrijdbelasting uit duur en IF-band, meerdaagse doelen, B-reductie
// over de mini-taperdagen en een opener de dag vóór een A- of B-doel. Canon:
// docs/PeakForm_Trainingstheorie.md, sectie "Meerdere doelen: A-, B- en
// C-prioriteit".
const { test, describe } = require('node:test');
const assert = require('node:assert');
const {
  computeMacrocycle, normalizeGoalEvents, eventDayConstraintForDate, raceDayTSS,
  bTaperShareForWeek, EVENT_DAY_TSS_FALLBACK, B_EVENT_WEEK_FACTOR,
} = require('../engine');
const { solveWeek } = require('../planner');
const { slot, mesoRow, planParams, runProfile } = require('./helpers');

const at = iso => Date.parse(iso + 'T10:00:00Z');
const PARAMS = { rampCapCtlPerWeek: 6, loadWeeksBeforeRecovery: 3, timeBudgetHighMinHours: 12, timeBudgetModerateMinHours: 6 };
const A1 = { name: 'Tijdrit', date: '2027-04-18', priority: 'A' };
const macro = events => computeMacrocycle({ events, nowMs: at('2026-12-15'), ctl: 55, weeklyHours: 9, params: PARAMS });
const row = (m, ws) => m.rows.find(r => r.week_start === ws);

describe('raceDayTSS: duur x IF-band', () => {
  test('banden van Coggan, midden van de band', () => {
    assert.strictEqual(raceDayTSS({ priority: 'B', duration_min: 6 }), Math.round(0.1 * 1.2 * 1.2 * 100));
    assert.strictEqual(raceDayTSS({ priority: 'C', duration_min: 20 }), Math.round((20 / 60) * 1.1 * 1.1 * 100));
    assert.strictEqual(raceDayTSS({ priority: 'B', duration_min: 60 }), 100);
    assert.strictEqual(raceDayTSS({ priority: 'B', duration_min: 150 }), 250);
    assert.strictEqual(raceDayTSS({ priority: 'B', duration_min: 300 }), 405);
  });
  test('zonder duur de terugval; A-doel 0 (taper gaat over trainingsvolume)', () => {
    assert.strictEqual(raceDayTSS({ priority: 'C' }), EVENT_DAY_TSS_FALLBACK);
    assert.strictEqual(raceDayTSS({ priority: 'A', duration_min: 60 }), 0);
  });
  test('planner houdt race_tss vrij in plaats van de vaste 70', () => {
    const ev = normalizeGoalEvents([{ name: 'Proloog', date: '2026-07-18', priority: 'C', duration_min: 6 }]);
    const days = ['2026-07-13', '2026-07-14', '2026-07-15', '2026-07-16', '2026-07-17', '2026-07-18', '2026-07-19'];
    const eventDays = {};
    for (const d of days) { const c = eventDayConstraintForDate(d, ev); if (c.reason !== 'no_restriction') eventDays[d] = c; }
    const slots = days.map(date => slot({ date, modalities: ['cycling'], minutes: 90, hour: '18:00' }));
    const meso = mesoRow({ phase: 'build', dominant_type: 'ftp', dominant_modality: 'cycling', strength_sessions: 0,
      running_minutes_cap: 0, endurance_tss_target: 400, event_days: eventDays });
    const r = solveWeek(meso, slots, { ftp: 250, thresholdPace: 300 }, {}, planParams(), Date.UTC(2026, 6, 13));
    assert.strictEqual(r.diagnostics.budget.cycling.raceReserve, 14);
  });
});

describe('meerdaagse doelen', () => {
  const ev = normalizeGoalEvents([{ name: 'Etappekoers', date: '2027-03-12', priority: 'B', days: 3, duration_min: 180 }]);
  const c = d => eventDayConstraintForDate(d, ev);
  test('alle wedstrijddagen geblokkeerd met race_tss; Z2 ervoor en na de laatste dag', () => {
    assert.strictEqual(c('2027-03-10').maxZone, 2);
    assert.strictEqual(c('2027-03-11').opener.name, 'Etappekoers');
    for (const d of ['2027-03-12', '2027-03-13', '2027-03-14']) {
      assert.strictEqual(c(d).blocked, true, d);
      assert.strictEqual(c(d).race_tss, Math.round(3 * 0.9 * 0.9 * 100));
    }
    assert.strictEqual(c('2027-03-15').maxZone, 2);
    assert.strictEqual(c('2027-03-15').reason, 'after_event');
    // canon:PER-30: fiets langer dan 150 min 2 Z2-dagen, meerdaags +1.
    assert.strictEqual(c('2027-03-17').reason, 'after_event');
    assert.strictEqual(c('2027-03-18').reason, 'no_restriction');
  });
  test('eendaags doel blijft zoals het was', () => {
    const one = normalizeGoalEvents([{ name: 'B', date: '2027-03-12', priority: 'B' }]);
    assert.strictEqual(eventDayConstraintForDate('2027-03-13', one).reason, 'after_event');
    assert.strictEqual(eventDayConstraintForDate('2027-03-14', one).reason, 'no_restriction');
  });
});

describe('B-reductie volgt de mini-taperdagen', () => {
  test('B op maandag: de week ervoor en de eigen week elk de helft', () => {
    const B = { name: 'Clubkoers', date: '2027-03-08', priority: 'B' };
    const ev = normalizeGoalEvents([B]);
    assert.strictEqual(bTaperShareForWeek(ev, '2027-03-01', '2027-03-07'), 0.5);
    assert.strictEqual(bTaperShareForWeek(ev, '2027-03-08', '2027-03-14'), 0.5);
    const m = macro([A1, B]);
    const prev = row(m, '2027-03-01');
    const own = row(m, '2027-03-08');
    const half = +(1 - (1 - B_EVENT_WEEK_FACTOR) / 2).toFixed(3);
    for (const r of [prev, own]) {
      if (r.is_deload || r.phase === 'taper' || r.phase === 'race_week') continue;
      assert.strictEqual(r.b_event_reduced, true);
      assert.strictEqual(r.b_event_factor, half);
    }
  });
  test('B midweek: hele reductie in de eigen week', () => {
    const ev = normalizeGoalEvents([{ date: '2027-03-03', priority: 'B' }]);
    assert.strictEqual(bTaperShareForWeek(ev, '2027-03-01', '2027-03-07'), 1);
    assert.strictEqual(bTaperShareForWeek(ev, '2027-02-22', '2027-02-28'), 0);
  });
});

describe('opener', () => {
  const days = ['2026-07-13', '2026-07-14', '2026-07-15', '2026-07-16', '2026-07-17', '2026-07-18', '2026-07-19'];
  const eventDaysFor = list => {
    const ev = normalizeGoalEvents(list);
    const out = {};
    for (const d of days) { const c = eventDayConstraintForDate(d, ev); if (c.reason !== 'no_restriction') out[d] = c; }
    return out;
  };
  const meso = (eventDays, extra = {}) => mesoRow({ phase: 'race_week', dominant_type: 'ftp', dominant_modality: 'cycling',
    strength_sessions: 1, running_minutes_cap: 120, endurance_tss_target: 250, event_days: eventDays, ...extra });
  const state = { ftp: 250, thresholdPace: 300, runBaseline: null, runAcwr: null, runProfile: runProfile('2026-07-13', [60, 60]) };
  const NOW = Date.UTC(2026, 6, 13);

  test('engine: dag -1 van A en B draagt een opener, C niet', () => {
    for (const p of ['A', 'B']) {
      const e = eventDaysFor([{ name: 'X', date: '2026-07-18', priority: p }]);
      assert.strictEqual(e['2026-07-17'].opener.priority, p);
      assert.strictEqual(e['2026-07-17'].maxZone, 2);
    }
    const c = eventDaysFor([{ name: 'X', date: '2026-07-18', priority: 'C' }]);
    assert.strictEqual(c['2026-07-17'].opener, undefined);
  });

  test('fietsdoel: alleen de fietsopener op die dag, met korte inspanningen op wedstrijdintensiteit', () => {
    const slots = days.map(date => slot({ date, modalities: ['cycling', 'running', 'strength'], minutes: 90, hour: '18:00' }));
    const r = solveWeek(meso(eventDaysFor([{ name: 'TT', date: '2026-07-18', priority: 'A' }])), slots, state, {}, planParams(), NOW);
    const onDay = r.prescriptions.filter(p => p.prescribed_date === '2026-07-17');
    assert.deepStrictEqual(onDay.map(p => [p.modality, p.session_type]), [['cycling', 'opener']]);
    const o = onDay[0];
    assert.ok(o.target_duration_min >= 30 && o.target_duration_min <= 45, String(o.target_duration_min));
    const work = o.blocks.find(b => b.type === 'work');
    assert.strictEqual(work.zone, 'Z5');
    assert.strictEqual(work.herhalingen, 3);
    assert.match(r.sessions['2026-07-17'][0].title, /^Opener/);
  });

  test('loopdoel: loopopener met versnellingen, geen rit ernaast', () => {
    const slots = days.map(date => slot({ date, modalities: ['cycling', 'running'], minutes: 60, hour: '18:00' }));
    const ed = eventDaysFor([{ name: '10 km', date: '2026-07-18', priority: 'B', sport: 'running' }]);
    const r = solveWeek(meso(ed, { strength_sessions: 0 }), slots, state, {}, planParams(), NOW);
    const onDay = r.prescriptions.filter(p => p.prescribed_date === '2026-07-17');
    assert.deepStrictEqual(onDay.map(p => [p.modality, p.session_type]), [['running', 'opener']]);
    assert.strictEqual(onDay[0].blocks.find(b => b.type === 'work').herhalingen, 4);
  });

  test('te kort slot: geen opener, wel melding', () => {
    const slots = days.map(date => slot({ date, modalities: ['cycling'], minutes: date === '2026-07-17' ? 20 : 90, hour: '18:00' }));
    const r = solveWeek(meso(eventDaysFor([{ name: 'TT', date: '2026-07-18', priority: 'B' }])), slots, state, {}, planParams(), NOW);
    assert.ok(!r.prescriptions.some(p => p.session_type === 'opener'));
    assert.ok(r.diagnostics.constraints.some(c => c.kind === 'opener_no_slot' && c.date === '2026-07-17'));
  });
});
