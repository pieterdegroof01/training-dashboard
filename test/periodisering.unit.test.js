'use strict';
// C5j: engine.js is de enige bron voor fase, blokweek, herstelweek, taper,
// weekdoel en verdeling. Canon: docs/PeakForm_Trainingstheorie.md, secties
// "Periodisering: fasen, mesocycli en de 3:1 structuur" en "Tapering: de kunst
// van het aftapereren".
const { test, describe } = require('node:test');
const assert = require('node:assert');
const { computeMacrocycle, computeTrainingPlan, phaseForWeeksToEvent, weekDistribution, defaultWeeklyHours } = require('../engine');

const at = iso => Date.parse(iso + 'T10:00:00Z');
const PARAMS = { rampCapCtlPerWeek: 6, loadWeeksBeforeRecovery: 3, timeBudgetHighMinHours: 12, timeBudgetModerateMinHours: 6 };

describe('computeMacrocycle — fase en blokweek verankerd op de eventdatum', () => {
  const EVENT = '2027-04-18'; // zondag

  test('regressie: niet elke week base/blokweek 1 (de oude rij-0-bug)', () => {
    const phaseAt = iso => computeMacrocycle({ eventDate: EVENT, nowMs: at(iso), ctl: 55, weeklyHours: 9, params: PARAMS }).rows[0];
    assert.strictEqual(phaseAt('2026-12-15').phase, 'base');
    assert.strictEqual(phaseAt('2027-03-01').phase, 'build');
    assert.strictEqual(phaseAt('2027-03-30').phase, 'peak');
    assert.strictEqual(phaseAt('2027-04-08').phase, 'taper');
    assert.strictEqual(phaseAt('2027-04-14').phase, 'race_week');
    const idx = ['2026-12-15', '2026-12-22', '2026-12-29', '2027-01-05'].map(d => phaseAt(d).week_index);
    assert.strictEqual(new Set(idx).size, 4, `blokweken ${idx}`);
  });

  test('dezelfde week krijgt dezelfde fase en blokweek, ongeacht wanneer je rekent', () => {
    const early = computeMacrocycle({ eventDate: EVENT, nowMs: at('2026-12-15'), ctl: 55, weeklyHours: 9, params: PARAMS }).rows;
    const late  = computeMacrocycle({ eventDate: EVENT, nowMs: at('2027-02-10'), ctl: 70, weeklyHours: 9, params: PARAMS }).rows;
    for (const r of late) {
      const e = early.find(x => x.week_start === r.week_start);
      assert.ok(e, r.week_start);
      assert.strictEqual(r.phase, e.phase, r.week_start);
      assert.strictEqual(r.week_index, e.week_index, r.week_start);
      assert.strictEqual(r.is_deload, e.is_deload, r.week_start);
    }
  });

  test('rijen lopen t/m de eventweek; blokweek telt in de tijd 1, 2, 3, herstel', () => {
    const { rows, cadence } = computeMacrocycle({ eventDate: EVENT, nowMs: at('2026-12-15'), ctl: 55, weeklyHours: 9, params: PARAMS });
    assert.strictEqual(cadence, 4);
    const last = rows[rows.length - 1];
    assert.ok(last.week_start <= EVENT && EVENT <= '2027-04-18');
    assert.strictEqual(last.phase, 'race_week');
    assert.strictEqual(last.weeks_to_event, 1);
    const load = rows.filter(r => r.week_index != null);
    for (let i = 1; i < load.length; i++) {
      const prev = load[i - 1].week_index, cur = load[i].week_index;
      assert.strictEqual(cur, prev === cadence ? 1 : prev + 1, `${load[i].week_start}: ${prev} -> ${cur}`);
    }
    load.forEach(r => assert.strictEqual(r.is_deload, r.week_index === 4));
  });

  test('geen herstelweek direct voor de taper; taper en raceweek hebben geen blokweek', () => {
    const { rows } = computeMacrocycle({ eventDate: EVENT, nowMs: at('2026-12-15'), ctl: 55, weeklyHours: 9, params: PARAMS });
    const firstTaper = rows.findIndex(r => r.phase === 'taper');
    assert.strictEqual(rows[firstTaper - 1].is_deload, false);
    assert.strictEqual(rows[firstTaper - 1].week_index, 3);
    rows.filter(r => r.phase === 'taper' || r.phase === 'race_week').forEach(r => {
      assert.strictEqual(r.week_index, null);
      assert.strictEqual(r.is_deload, false);
    });
  });

  test('fasegrenzen volgen de canon (base > 8, build 4-8, peak 2-4, taper, raceweek)', () => {
    assert.strictEqual(phaseForWeeksToEvent(9), 'base');
    assert.strictEqual(phaseForWeeksToEvent(8), 'build');
    assert.strictEqual(phaseForWeeksToEvent(5), 'build');
    assert.strictEqual(phaseForWeeksToEvent(4), 'peak');
    assert.strictEqual(phaseForWeeksToEvent(3), 'peak');
    assert.strictEqual(phaseForWeeksToEvent(2), 'taper');
    assert.strictEqual(phaseForWeeksToEvent(1), 'race_week');
  });

  test('masters: cadans 3 (2+1)', () => {
    const { rows, cadence } = computeMacrocycle({ eventDate: EVENT, nowMs: at('2026-12-15'), ctl: 55, weeklyHours: 9, masters: true, params: PARAMS });
    assert.strictEqual(cadence, 3);
    rows.filter(r => r.week_index != null).forEach(r => assert.strictEqual(r.is_deload, r.week_index === 3));
  });
});

describe('computeMacrocycle — weekdoel', () => {
  test('step-taper: T-2 op 50% en raceweek op 30% van CTL × 7; 40-60% onder de laatste piekweek', () => {
    const { rows } = computeMacrocycle({ eventDate: '2026-10-04', nowMs: at('2026-06-17'), ctl: 55, weeklyHours: 20, params: PARAMS });
    const peak = rows.filter(r => r.phase === 'peak' && !r.is_deload).pop();
    const taper = rows.find(r => r.phase === 'taper');
    const race = rows.find(r => r.phase === 'race_week');
    const red = 1 - taper.endurance_tss_target / peak.endurance_tss_target;
    assert.ok(red >= 0.40 && red <= 0.60, `reductie ${(red * 100).toFixed(1)}%`);
    assert.ok(race.endurance_tss_target < taper.endurance_tss_target);
    assert.strictEqual(taper.distribution_model, peak.distribution_model);
  });

  test('herstelweek op 60% van CTL × 7 met 100% lage band', () => {
    const { rows } = computeMacrocycle({ eventDate: '2027-04-18', nowMs: at('2026-12-15'), ctl: 60, weeklyHours: 20, params: PARAMS });
    const i = rows.findIndex((r, k) => k > 0 && r.is_deload);
    assert.ok(i > 0);
    assert.deepStrictEqual(rows[i].distribution, { low: 1, mid: 0, high: 0 });
    assert.ok(rows[i].endurance_tss_target < rows[i - 1].endurance_tss_target);
  });

  test('urenbudget is een plafond (C5k): 8 u loopt niet op tot ~950 TSS', () => {
    const { rows } = computeMacrocycle({ eventDate: '2027-04-18', nowMs: at('2026-12-15'), ctl: 75, weeklyHours: 8, params: PARAMS });
    const max = Math.max(...rows.map(r => r.endurance_tss_target));
    assert.ok(max <= 8 * 0.98 ** 2 * 100, `max ${max}`);
    assert.ok(rows.some(r => r.capped_by_hours));
    rows.forEach(r => assert.ok(r.endurance_tss_target <= r.tss_aim));
  });

  test('verre weken lopen niet weg: projectie met het PMC-model', () => {
    // C5n: een belastingsweek zonder urenplafond tilt de CTL precies met de
    // ramp (PARAMS: plafond 6), niet meer; zo blijft het weekdoel begrensd.
    const { rows } = computeMacrocycle({ eventDate: '2027-04-18', nowMs: at('2026-12-15'), ctl: 50, weeklyHours: 40, params: PARAMS });
    const k = 1 - Math.exp(-7 / 42);
    let ctl = 50;
    rows.forEach(r => {
      const next = ctl + (r.endurance_tss_target / 7 - ctl) * k;
      if (!r.is_deload && !r.capped_by_hours && (r.phase === 'base' || r.phase === 'build')) {
        assert.ok(Math.abs(next - ctl - 6) < 0.15, `${r.week_start}: +${(next - ctl).toFixed(2)}`);
      }
      ctl = next;
    });
    const max = Math.max(...rows.map(r => r.endurance_tss_target));
    assert.ok(max < (50 + 6 * rows.length + 6 / k) * 7, `max ${max}`);
  });

  test('taper en raceweek rekenen vanaf de laatste belastingsweek (C5n)', () => {
    const { rows } = computeMacrocycle({ eventDate: '2027-04-18', nowMs: at('2026-12-15'), ctl: 50, weeklyHours: 10, params: PARAMS });
    const taper = rows.findIndex(r => r.phase === 'taper');
    const lastLoad = rows.slice(0, taper).reverse().find(r => !r.is_deload);
    assert.strictEqual(rows[taper].tss_aim, Math.round(lastLoad.endurance_tss_target * 0.5));
    assert.strictEqual(rows[taper + 1].tss_aim, Math.round(lastLoad.endurance_tss_target * 0.3));
  });
});

describe('computeMacrocycle — doorlopend blok zonder toekomstig event', () => {
  test('12 weken, fase build, herstel elke 4e week, stabiel per kalenderweek', () => {
    const a = computeMacrocycle({ nowMs: at('2026-12-15'), ctl: 50, weeklyHours: 7, params: PARAMS });
    const b = computeMacrocycle({ nowMs: at('2026-12-29'), ctl: 50, weeklyHours: 7, params: PARAMS });
    assert.strictEqual(a.rows.length, 12);
    a.rows.forEach(r => assert.strictEqual(r.phase, 'build'));
    b.rows.forEach(r => {
      const m = a.rows.find(x => x.week_start === r.week_start);
      if (m) assert.strictEqual(r.week_index, m.week_index);
    });
    a.rows.forEach(r => assert.strictEqual(r.is_deload, r.week_index === 4));
  });

  test('na een verlopen event: eerst een herstelweek, daarna blokweek 1 (C8)', () => {
    const { rows } = computeMacrocycle({ nowMs: at('2026-07-01'), lastEventDate: '2026-06-28', ctl: 50, weeklyHours: 7, params: PARAMS });
    assert.strictEqual(rows[0].week_start, '2026-06-29');
    assert.strictEqual(rows[0].is_deload, true);
    assert.strictEqual(rows[0].post_event_recovery, true);
    assert.strictEqual(rows[1].week_index, 1);
    assert.strictEqual(rows[1].is_deload, false);
  });
});

describe('computeMacrocycle — verdeling per atleetsituatie', () => {
  test('13 u: pyramidaal in base, gepolariseerd in build/peak, taper erft gepolariseerd', () => {
    const { rows } = computeMacrocycle({ eventDate: '2026-10-04', nowMs: at('2026-06-17'), ctl: 55, weeklyHours: 13, params: PARAMS });
    rows.filter(r => r.phase === 'base').forEach(r => assert.strictEqual(r.distribution_model, 'pyramidal'));
    rows.filter(r => r.phase === 'build' || r.phase === 'peak').forEach(r => assert.strictEqual(r.distribution_model, 'polarized'));
    assert.strictEqual(rows.find(r => r.phase === 'taper').distribution_model, 'polarized');
  });

  test('pyramidaal volgt de canon-streefverdeling per fase', () => {
    const d = weekDistribution('pyramidal', 'base', 'event', false);
    assert.ok(Math.abs(d.low - 0.80) < 1e-9 && Math.abs(d.mid - 0.15) < 1e-9 && Math.abs(d.high - 0.05) < 1e-9);
    const p = weekDistribution('pyramidal', 'peak', 'event', false);
    assert.ok(Math.abs(p.high - 0.15) < 1e-9);
  });
});

describe('computeTrainingPlan — de huidige week uit dezelfde rijen', () => {
  test('velden van deze week gelijk aan rij 0, deterministisch op nowMs', () => {
    const data = { goals: { eventDate: '2027-04-18', eventName: 'Voorjaarsklassieker' }, settings: { weekCapacity: { hours: 9 } }, athleteParams: PARAMS };
    const tp = computeTrainingPlan(data, { metrics: { ctl: 60 }, nowMs: at('2026-12-15') });
    const r0 = tp.macrocycle[0];
    assert.strictEqual(tp.phase, r0.phase);
    assert.strictEqual(tp.mesocycleWeek, r0.week_index);
    assert.strictEqual(tp.isRecoveryWeek, r0.is_deload);
    assert.strictEqual(tp.weeklyTSSTarget, r0.endurance_tss_target);
    assert.strictEqual(tp.distributionModel, r0.distribution_model);
    assert.strictEqual(tp.weeksToEvent, 18);
    assert.strictEqual(tp.budgetSource, 'weekCapacity');
    assert.deepStrictEqual(tp, computeTrainingPlan(data, { metrics: { ctl: 60 }, nowMs: at('2026-12-15') }));
  });

  test('verlopen event: doorlopend blok, geen eventnaam', () => {
    const tp = computeTrainingPlan({ goals: { eventDate: '2026-06-28', eventName: '40 km tt' } }, { metrics: { ctl: 50 }, nowMs: at('2026-12-15') });
    assert.strictEqual(tp.phase, 'build');
    assert.strictEqual(tp.eventDate, null);
    assert.strictEqual(tp.weeksToEvent, null);
  });

  test('urenbudget uit beschikbaarheid als weekcapaciteit ontbreekt', () => {
    const tp = computeTrainingPlan({ goals: {}, planWeeklyHours: 5 }, { metrics: { ctl: 50 }, nowMs: at('2026-12-15') });
    assert.strictEqual(tp.budgetSource, 'availability');
    assert.strictEqual(tp.distributionModel, 'sweetspot');
  });
});

// CAN01-besluitlog, afwijkingen 1 en 2. Canon docs/PeakForm_Trainingstheorie.md,
// sectie "Intensiteitsverdeling en periodisering per atleetsituatie".
describe('niveau: beginnersregel en discipline van het doel', () => {
  const { historyDaysOf, computeFullState } = require('../engine');
  const days = n => Object.fromEntries(Array.from({ length: n }, (_, i) => [`2026-01-${String(i + 1).padStart(2, '0')}x${i}`, { ctl: 0 }]));

  test('historyDaysOf leest de historie als object (zoals computeLoadMetrics hem levert)', () => {
    assert.strictEqual(historyDaysOf(days(30)), 30);
    assert.strictEqual(historyDaysOf([1, 2, 3]), 3);
    assert.strictEqual(historyDaysOf(undefined), null);
  });

  test('minder dan 84 dagen historie geeft novice, ook bij hoge CTL (fout 1)', () => {
    const data = { goals: {}, planWeeklyHours: 9, athleteParams: PARAMS };
    const kort = computeTrainingPlan(data, { metrics: { ctl: 90, history: days(30) }, nowMs: at('2026-12-15') });
    const lang = computeTrainingPlan(data, { metrics: { ctl: 90, history: days(120) }, nowMs: at('2026-12-15') });
    assert.ok(kort.macrocycle.every(r => r.level === 'novice'));
    assert.strictEqual(kort.distributionModel, 'pyramidal');
    assert.strictEqual(lang.macrocycle[0].level, 'advanced');
    // novice begrenst de ramp op 4 i.p.v. 6
    const k0 = kort.macrocycle.find(r => !r.is_deload), l0 = lang.macrocycle.find(r => !r.is_deload);
    assert.ok(k0.tss_aim < l0.tss_aim);
  });

  test('computeFullState: korte echte historie wordt als novice herkend', () => {
    const acts = Array.from({ length: 30 }, (_, i) => ({
      type: 'Ride', start_date: new Date(Date.now() - (30 - i) * 864e5).toISOString(),
      moving_time: 7200, average_heartrate: 165, average_watts: 260, weighted_average_watts: 270,
    }));
    const st = computeFullState(acts, [], [], [], {}, { ftp: 250, maxHR: 190 }, { goals: {} });
    assert.ok(Object.keys(st.enduranceMetrics.history).length < 84);
    assert.strictEqual(st.trainingPlan.macrocycle[0].level, 'novice');
  });

  test('loopdoel: niveau en verdeling met de loopgrenzen en looptakken (fout 2)', () => {
    const events = [{ name: 'Halve marathon', date: '2027-04-18', priority: 'A', sport: 'running' }];
    const { rows } = computeMacrocycle({ events, goalType: 'event', nowMs: at('2026-12-15'), ctl: 50, runningCtl: 30, weeklyHours: 5, params: PARAMS });
    const anker = rows.filter(r => r.anchor_date === '2027-04-18');
    assert.ok(anker.length > 0);
    anker.forEach(r => assert.strictEqual(r.discipline, 'running'));
    // loop-CTL 30 valt tussen 20 en 40: intermediate (fiets met CTL 50 zou ook intermediate zijn)
    assert.strictEqual(anker[0].level, 'intermediate');
    // laag urenbudget lopen: gepolariseerd (Muñoz & Seiler), fiets zou sweetspot kiezen
    assert.strictEqual(anker[0].distribution_model, 'polarized');
    assert.ok(anker.every(r => r.distribution_model !== 'sweetspot'));
  });

  test('loopdoel: loopniveau volgt de loop-CTL, niet de duur-CTL', () => {
    const events = [{ name: 'Marathon', date: '2027-04-18', priority: 'A', sport: 'running' }];
    const r0 = computeMacrocycle({ events, goalType: 'event', nowMs: at('2026-12-15'), ctl: 75, runningCtl: 45, weeklyHours: 9, params: PARAMS }).rows[0];
    assert.strictEqual(r0.level, 'advanced'); // loopgrens 40 < 45 <= 60; fiets met 75 zou ook advanced zijn
    const r1 = computeMacrocycle({ events, goalType: 'event', nowMs: at('2026-12-15'), ctl: 75, runningCtl: 15, weeklyHours: 9, params: PARAMS }).rows[0];
    assert.strictEqual(r1.level, 'novice');
  });

  test('computeTrainingPlan geeft de loop-CTL door bij een loopdoel', () => {
    const data = { goals: {}, goalEvents: [{ name: '10 km', date: '2027-04-18', priority: 'A', sport: 'running' }], planWeeklyHours: 5, athleteParams: PARAMS };
    const tp = computeTrainingPlan(data, { metrics: { ctl: 60 }, runningCtl: 10, nowMs: at('2026-12-15') });
    assert.strictEqual(tp.goalType, 'event');
    assert.strictEqual(tp.macrocycle[0].discipline, 'running');
    assert.strictEqual(tp.macrocycle[0].level, 'novice');
  });

  test('fietsdoel en geen doel blijven fiets', () => {
    const events = [{ name: 'Tijdrit', date: '2027-04-18', priority: 'A', sport: 'cycling' }];
    const { rows } = computeMacrocycle({ events, goalType: 'event', nowMs: at('2026-12-15'), ctl: 50, runningCtl: 5, weeklyHours: 5, params: PARAMS });
    rows.forEach(r => assert.strictEqual(r.discipline, 'cycling'));
    assert.strictEqual(rows[0].distribution_model, 'sweetspot');
    computeMacrocycle({ nowMs: at('2026-12-15'), ctl: 50, weeklyHours: 5, params: PARAMS }).rows
      .forEach(r => assert.strictEqual(r.discipline, 'cycling'));
  });
});

// canon:PER-29 (C5n): standaard urenbudget zonder weekcapaciteit en beschikbaarheid.
describe('PER-29 standaard urenbudget', () => {
  const NOW = Date.parse('2026-12-16T10:00:00Z'); // woensdag, maandag 14-12
  const act = (date, type, min) => ({ start_date: date + 'T08:00:00Z', type, moving_time: min * 60 });

  test('gemiddelde fiets- en loopuren van 8 volle weken plus 10%, kracht en deze week tellen niet', () => {
    const acts = [];
    for (let w = 1; w <= 8; w++) {
      const mon = new Date(Date.parse('2026-12-14') - w * 7 * 86400000).toISOString().slice(0, 10);
      acts.push(act(mon, 'Ride', 300), act(mon, 'Run', 60), act(mon, 'WeightTraining', 480));
    }
    acts.push(act('2026-12-15', 'Ride', 600)); // deze week
    acts.push(act('2026-10-01', 'Ride', 6000)); // ouder dan 8 weken
    // 6 u per week × 1,1 = 6,6 → 6,5
    assert.strictEqual(defaultWeeklyHours(acts, NOW), 6.5);
    assert.strictEqual(defaultWeeklyHours([act('2026-12-01', 'WeightTraining', 600)], NOW), null);
  });

  test('computeTrainingPlan gebruikt hem alleen zonder weekcapaciteit en beschikbaarheid', () => {
    const base = { goals: {}, athleteParams: PARAMS };
    const st = extra => ({ metrics: { ctl: 50, history: {} }, nowMs: NOW, recentEnduranceHours: 6.5, ...extra });
    const a = computeTrainingPlan(base, st({ settings: {} }));
    assert.strictEqual(a.weeklyHours, 6.5);
    assert.strictEqual(a.budgetSource, 'recent');
    const b = computeTrainingPlan(base, st({ settings: { weekCapacity: { hours: 8 } } }));
    assert.strictEqual(b.weeklyHours, 8);
    assert.strictEqual(b.budgetSource, 'weekCapacity');
    const c = computeTrainingPlan({ ...base, planWeeklyHours: 5 }, st({ settings: {} }));
    assert.strictEqual(c.budgetSource, 'availability');
  });
});
