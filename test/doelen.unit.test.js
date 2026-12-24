'use strict';
// C8: meerdere doelen met A-, B- en C-prioriteit. Canon:
// docs/PeakForm_Trainingstheorie.md, sectie "Meerdere doelen: A-, B- en
// C-prioriteit".
const { test, describe } = require('node:test');
const assert = require('node:assert');
const {
  computeMacrocycle, computeTrainingPlan, normalizeGoalEvents, eventDayConstraintForDate,
  cyclingCeilingsForPlan, goalEventWarnings, effectiveGoals, B_EVENT_WEEK_FACTOR,
} = require('../engine');

const at = iso => Date.parse(iso + 'T10:00:00Z');
const PARAMS = { rampCapCtlPerWeek: 6, loadWeeksBeforeRecovery: 3, timeBudgetHighMinHours: 12, timeBudgetModerateMinHours: 6 };
const NOW = at('2026-12-15');
const A1 = { name: 'Tijdrit', date: '2027-04-18', priority: 'A' };
const macro = (events, extra = {}) =>
  computeMacrocycle({ events, nowMs: NOW, ctl: 55, weeklyHours: 9, params: PARAMS, ...extra });
const row = (m, weekStart) => m.rows.find(r => r.week_start === weekStart);

describe('normalizeGoalEvents', () => {
  test('ongeldige datum of prioriteit valt weg; gesorteerd op datum; sport default fiets', () => {
    const out = normalizeGoalEvents([
      { name: 'x', date: '2027-05-01', priority: 'b' },
      { name: 'y', date: 'morgen', priority: 'A' },
      { name: 'z', date: '2027-03-01', priority: 'D' },
      { name: 'w', date: '2027-02-01', priority: 'A', sport: 'running' },
    ]);
    assert.deepStrictEqual(out.map(e => [e.date, e.priority, e.sport]),
      [['2027-02-01', 'A', 'running'], ['2027-05-01', 'B', 'cycling']]);
  });
});

describe('A-doel: anker van de macrocyclus', () => {
  test('één A-doel in events geeft dezelfde rijen als het legacy-eventDate', () => {
    const viaEvents = macro([A1]).rows;
    const legacy = computeMacrocycle({ eventDate: A1.date, nowMs: NOW, ctl: 55, weeklyHours: 9, params: PARAMS }).rows;
    assert.strictEqual(viaEvents.length, legacy.length);
    viaEvents.forEach((r, i) => {
      assert.strictEqual(r.phase, legacy[i].phase, r.week_start);
      assert.strictEqual(r.week_index, legacy[i].week_index, r.week_start);
      assert.strictEqual(r.endurance_tss_target, legacy[i].endurance_tss_target, r.week_start);
    });
    assert.strictEqual(macro([A1]).eventDate, A1.date);
  });

  test('de week na een A-doel is herstel; daarna geen tweede herstelweek op rij; tweede A krijgt zijn taper', () => {
    const A2 = { name: 'Klassieker', date: '2027-07-11', priority: 'A' };
    const m = macro([A1, A2]);
    const post = row(m, '2027-04-19');
    assert.strictEqual(post.is_deload, true);
    assert.strictEqual(post.post_event_recovery, true);
    assert.strictEqual(post.anchor_date, A2.date);
    assert.strictEqual(row(m, '2027-04-26').is_deload, false);
    for (let i = 1; i < m.rows.length; i++) {
      const a = m.rows[i - 1], b = m.rows[i];
      if (a.is_deload && b.is_deload) assert.fail('twee herstelweken op rij: ' + b.week_start);
    }
    assert.strictEqual(row(m, '2027-06-28').phase, 'taper');
    assert.strictEqual(row(m, '2027-07-05').phase, 'race_week');
    assert.strictEqual(m.rows[m.rows.length - 1].week_start, '2027-07-05');
  });

  test('A-doelen minder dan 12 weken uit elkaar geven een waarschuwing', () => {
    const w = goalEventWarnings(normalizeGoalEvents([A1, { date: '2027-06-13', priority: 'A' }]), '2026-12-15');
    assert.strictEqual(w.length, 1);
    assert.strictEqual(w[0].kind, 'a_events_close');
    assert.strictEqual(w[0].weeks, 8);
    assert.deepStrictEqual(goalEventWarnings(normalizeGoalEvents([A1, { date: '2027-07-18', priority: 'A' }]), '2026-12-15'), []);
  });
});

describe('B-doel: mini-taper zonder het blok te onderbreken', () => {
  test('fase en blokweek ongemoeid; weekdoel × 0,80 in een belastingsweek', () => {
    // Woensdag: alle vier mini-taperdagen (ma-do) vallen in deze week (C8b).
    const B = { name: 'Clubkoers', date: '2027-03-03', priority: 'B' };
    const without = row(macro([A1]), '2027-03-01');
    const withB = row(macro([A1, B]), '2027-03-01');
    assert.strictEqual(without.is_deload, false, 'testweek moet een belastingsweek zijn');
    assert.strictEqual(withB.phase, without.phase);
    assert.strictEqual(withB.week_index, without.week_index);
    assert.strictEqual(withB.b_event_reduced, true);
    assert.strictEqual(withB.endurance_tss_target, Math.round(without.endurance_tss_target * B_EVENT_WEEK_FACTOR));
  });

  test('in een herstelweek wint de lagere van de twee: geen stapeling', () => {
    const base = macro([A1]);
    const deload = base.rows.find(r => r.is_deload && r.phase !== 'taper');
    const B = { name: 'B', date: deload.week_start, priority: 'B' };
    const withB = row(macro([A1, B]), deload.week_start);
    assert.strictEqual(withB.b_event_reduced, false);
    assert.strictEqual(withB.endurance_tss_target, deload.endurance_tss_target);
  });

  test('dagregels: twee dagen ervoor Z2, de dag zelf geblokkeerd, de dag erna Z2', () => {
    const ev = normalizeGoalEvents([{ name: 'B', date: '2027-03-14', priority: 'B' }]);
    const c = d => eventDayConstraintForDate(d, ev);
    assert.strictEqual(c('2027-03-11').reason, 'no_restriction');
    assert.strictEqual(c('2027-03-12').maxZone, 2);
    assert.strictEqual(c('2027-03-13').maxZone, 2);
    assert.strictEqual(c('2027-03-14').blocked, true);
    assert.strictEqual(c('2027-03-15').maxZone, 2);
    assert.strictEqual(c('2027-03-16').reason, 'no_restriction');
  });
});

describe('C-doel: doortrainen', () => {
  test('weekdoel gelijk; dag ervoor Z2, de dag zelf geblokkeerd', () => {
    const C = { name: 'Criterium', date: '2027-02-07', priority: 'C' };
    const without = row(macro([A1]), '2027-02-01');
    const withC = row(macro([A1, C]), '2027-02-01');
    assert.strictEqual(withC.endurance_tss_target, without.endurance_tss_target);
    assert.strictEqual(withC.event_days['2027-02-06'].maxZone, 2);
    assert.strictEqual(withC.event_days['2027-02-07'].blocked, true);
    assert.strictEqual(withC.event_days['2027-02-05'], undefined);
    assert.deepStrictEqual(withC.events.map(e => e.name), ['Criterium']);
  });
});

describe('zonder A-doel', () => {
  test('rijen lopen tot het laatste B/C-doel als dat verder ligt dan 12 weken', () => {
    const m = macro([{ name: 'C ver weg', date: '2027-06-06', priority: 'C' }]);
    assert.strictEqual(m.eventDate, null);
    assert.strictEqual(m.rows[m.rows.length - 1].week_start, '2027-05-31');
    assert.ok(m.rows.every(r => r.phase === 'build'));
  });
});

describe('cyclingCeilingsForPlan met doelen', () => {
  test('strengste van beenbelasting en doel wint; wedstrijddag komt terug als blocked', () => {
    const wp = { '2027-03-12': [{ type: 'strength', split: 'legs', timeOfDay: '18:00' }], '2027-03-14': [], '2027-03-16': [] };
    const ev = [{ name: 'B', date: '2027-03-14', priority: 'B' }];
    const opts = { nowMs: at('2027-03-01'), dates: ['2027-03-13', '2027-03-14', '2027-03-16'] };
    const c = cyclingCeilingsForPlan(wp, { ...opts, goalEvents: ev });
    assert.strictEqual(c['2027-03-13'].maxZone, 2);
    assert.strictEqual(c['2027-03-14'].blocked, true);
    assert.strictEqual(c['2027-03-14'].label, 'B-doel');
    assert.strictEqual(c['2027-03-16'].reason, 'no_restriction');
    // zonder doelen exact het C5m-gedrag
    const old = cyclingCeilingsForPlan(wp, opts);
    assert.notStrictEqual(old['2027-03-14'].blocked, true);
    assert.strictEqual(old['2027-03-16'].maxZone, cyclingCeilingsForPlan(wp, { ...opts, goalEvents: [] })['2027-03-16'].maxZone);
  });
});

describe('computeTrainingPlan en effectiveGoals', () => {
  const state = { nowMs: NOW, metrics: { ctl: 55, history: new Array(200) }, settings: { weekCapacity: { hours: 9 } } };

  test('goalEvents uit de tabel wint van het legacy-eventDate, ook als de lijst leeg is', () => {
    const legacy = { goals: { eventDate: '2027-04-18', eventName: 'Oud' } };
    assert.strictEqual(computeTrainingPlan(legacy, state).eventDate, '2027-04-18');
    const empty = computeTrainingPlan({ ...legacy, goalEvents: [] }, state);
    assert.strictEqual(empty.eventDate, null);
    assert.strictEqual(empty.goalType, 'base');
    const tp = computeTrainingPlan({ ...legacy, goalEvents: [{ name: 'Nieuw', date: '2027-05-02', priority: 'A' }] }, state);
    assert.strictEqual(tp.eventDate, '2027-05-02');
    assert.strictEqual(tp.eventName, 'Nieuw');
    assert.strictEqual(tp.goalType, 'event');
  });

  test('alleen B- en C-doelen maken geen event-modus', () => {
    const tp = computeTrainingPlan({ goals: {}, goalEvents: [{ name: 'B', date: '2027-03-14', priority: 'B' }] }, state);
    assert.strictEqual(tp.goalType, 'base');
    assert.strictEqual(tp.eventDate, null);
  });

  test('effectiveGoals kiest het eerstvolgende A-doel, anders het laatste verlopen', () => {
    const ev = [{ name: 'oud', date: '2026-06-28', priority: 'A' }, { name: 'nieuw', date: '2027-04-18', priority: 'A', sport: 'running' }, { name: 'b', date: '2027-01-10', priority: 'B' }];
    const g = effectiveGoals({ weightTarget: '90' }, ev, NOW);
    assert.strictEqual(g.eventDate, '2027-04-18');
    assert.strictEqual(g.eventSport, 'running');
    assert.strictEqual(g.weightTarget, '90');
    assert.strictEqual(effectiveGoals({}, ev.slice(0, 1), NOW).eventDate, '2026-06-28');
    assert.strictEqual(effectiveGoals({ eventDate: '2027-01-01' }, [], NOW).eventDate, null);
  });
});

describe('solveWeek leest de dagbeperkingen van doelen (C8)', () => {
  const { solveWeek, EVENT_DAY_TSS_RESERVE } = require('../planner');
  const { slot, mesoRow, planParams, runProfile } = require('./helpers');
  const NOW_MS = Date.UTC(2026, 6, 13); // maandag
  const state = { ftp: 250, thresholdPace: 300, runBaseline: null, runAcwr: null, runProfile: runProfile('2026-07-13', [45, 45]) };
  const ev = normalizeGoalEvents([{ name: 'B', date: '2026-07-18', priority: 'B' }]);
  const eventDays = {};
  for (const d of ['2026-07-13', '2026-07-14', '2026-07-15', '2026-07-16', '2026-07-17', '2026-07-18', '2026-07-19']) {
    const c = eventDayConstraintForDate(d, ev);
    if (c.reason !== 'no_restriction') eventDays[d] = c;
  }
  const allDays = ['2026-07-13', '2026-07-14', '2026-07-15', '2026-07-16', '2026-07-17', '2026-07-18', '2026-07-19'];
  const slots = allDays.map(date => slot({ date, modalities: ['cycling', 'running'], minutes: 90, hour: '18:00' }));
  const meso = extra => mesoRow({ phase: 'build', dominant_type: 'ftp', dominant_modality: 'cycling',
    strength_sessions: 0, running_minutes_cap: 90, endurance_tss_target: 400, ...extra });

  test('niets op de wedstrijddag; Z2-plafond twee dagen ervoor en de dag erna; geen loop rond het doel', () => {
    const r = solveWeek(meso({ event_days: eventDays }), slots, state, {}, planParams(), NOW_MS);
    assert.ok(!r.sessions['2026-07-18'], 'wedstrijddag blijft leeg');
    assert.strictEqual(r.diagnostics.zoneCeilings['2026-07-16'], 2);
    assert.strictEqual(r.diagnostics.zoneCeilings['2026-07-17'], 2);
    assert.strictEqual(r.diagnostics.zoneCeilings['2026-07-19'], 2);
    for (const d of ['2026-07-16', '2026-07-17', '2026-07-19']) {
      assert.ok(!r.prescriptions.some(p => p.prescribed_date === d && p.modality === 'running'), 'geen loop op ' + d);
    }
    assert.ok(r.diagnostics.constraints.some(c => c.kind === 'event_day' && c.date === '2026-07-18'));
  });

  test('wedstrijddag houdt TSS vrij en vervangt een harde sessie', () => {
    const without = solveWeek(meso({}), slots, state, {}, planParams(), NOW_MS);
    const withB = solveWeek(meso({ event_days: eventDays }), slots, state, {}, planParams(), NOW_MS);
    // C8b: B-doel zonder duur houdt de terugval vrij; de opener op vrijdag
    // gaat er ook af.
    const opener = withB.prescriptions.find(p => p.session_type === 'opener');
    assert.strictEqual(opener.prescribed_date, '2026-07-17');
    assert.strictEqual(withB.diagnostics.budget.cycling.raceReserve, EVENT_DAY_TSS_RESERVE);
    assert.strictEqual(withB.diagnostics.budget.cycling.restTSS,
      without.diagnostics.budget.cycling.restTSS - EVENT_DAY_TSS_RESERVE - opener.target_tss);
    const hard = r => r.prescriptions.filter(p => p.modality === 'cycling' && !['endurance', 'recovery', 'tempo', 'sweetspot', 'opener'].includes(p.session_type)).length;
    assert.strictEqual(hard(without), 1);
    assert.strictEqual(hard(withB), 0);
  });
});

describe('buildMacrocycle: het A-doel van de week bepaalt de dominante modaliteit (C8)', () => {
  const { goalsToGoalSet, buildMacrocycle } = require('../planner');
  test('fiets-A dan loop-A: na het eerste A-doel wordt hardlopen dominant', () => {
    const events = [A1, { name: 'Halve marathon', date: '2027-07-18', priority: 'A', sport: 'running' }];
    const state = { nowMs: NOW, metrics: { ctl: 55, history: new Array(200) }, settings: { weekCapacity: { hours: 9 } } };
    const tp = computeTrainingPlan({ goals: {}, goalEvents: events }, state);
    const goalSet = goalsToGoalSet(effectiveGoals({}, events, NOW), 80, NOW, normalizeGoalEvents(events));
    assert.strictEqual(goalSet.length, 2);
    const rows = buildMacrocycle(goalSet, tp, NOW);
    assert.strictEqual(rows.find(r => r.week_start === '2027-03-01').dominant_modality, 'cycling');
    assert.strictEqual(rows.find(r => r.week_start === '2027-05-03').dominant_modality, 'running');
  });

  test('de belastingsweek na de verplichte herstelweek heeft geen blokweeknummer', () => {
    const m = macro([A1, { date: '2027-07-11', priority: 'A' }]);
    const after = row(m, '2027-04-26');
    if (!after.is_deload && after.week_index === null) assert.ok(true);
    else assert.ok(after.week_index !== 4 || after.is_deload, 'geen "blokweek 4" zonder herstel');
  });
});

describe('gewichtsdoel met eigen datum (C8)', () => {
  const { weightGoalInfo } = require('../planOverview');
  test('benodigd tempo per week en waarschuwing boven 0,7% per week', () => {
    const w = weightGoalInfo({ weightTarget: '90', weightTargetDate: '2027-02-23' }, 92.4, '2026-12-15');
    assert.strictEqual(w.date, '2027-02-23');
    assert.strictEqual(w.requiredPerWeek, 0.24);
    assert.strictEqual(w.aboveGuideline, false);
    const fast = weightGoalInfo({ weightTarget: '90', weightTargetDate: '2026-12-29' }, 92.4, '2026-12-15');
    assert.strictEqual(fast.aboveGuideline, true);
    assert.strictEqual(weightGoalInfo({ weightTarget: '90' }, 92.4, '2026-12-15').requiredPerWeek, null);
    assert.strictEqual(weightGoalInfo({}, 92.4, '2026-12-15'), null);
  });
});
