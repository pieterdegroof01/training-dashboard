'use strict';
// Eventprofiel stap 3 (EP3): engine leidt uit de doelvelden een profiel af
// en computeMacrocycle gebruikt het. Canon: docs/PeakForm_Trainingstheorie.md,
// sectie "Specificiteit per eventtype" met de subsecties "Lange rit, lange
// loop en het urenbudget" en "Kracht en spierbehoud bij een lang doel".
const { test, describe } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const engine = require('../engine');
const { computeMacrocycle, deriveEventProfile, weekDistribution, EVENT_PROFILES } = engine;

const NOW = Date.parse('2026-12-18T10:00:00Z');
const PARAMS = { rampCapCtlPerWeek: 6, loadWeeksBeforeRecovery: 3, timeBudgetHighMinHours: 12, timeBudgetModerateMinHours: 6 };
const A_DATE = '2027-05-02';
const macro = (fields, extra = {}) => computeMacrocycle({
  events: [{ name: 'Doel', date: A_DATE, priority: 'A', sport: 'cycling', ...fields }],
  nowMs: NOW, ctl: 55, weeklyHours: 9, goalType: 'event', params: PARAMS, ...extra,
});
const phaseRow = (m, phase) => m.rows.find(r => r.phase === phase && !r.is_deload);

describe('regressie: doelen zonder profielvelden', () => {
  test('macrocyclus bit-gelijk aan de engine vóór EP3 (staging 70cde2c)', () => {
    // Zelfde scenario's als bij het vastleggen van de hash op 70cde2c:
    // meerdere doelen, legacy eventDate, doorlopend blok en een expliciete
    // ftp-modus, over vier urenbudgetten en drie CTL-niveaus.
    const ev = [
      { name: 'X', date: '2027-05-02', priority: 'A', sport: 'cycling' },
      { name: 'B', date: '2027-03-10', priority: 'B', sport: 'cycling' },
      { name: 'C', date: '2027-06-20', priority: 'C', sport: 'running' },
    ];
    const out = [];
    for (const h of [null, 5, 9, 14]) for (const ctl of [30, 55, 90]) out.push(
      computeMacrocycle({ events: ev, nowMs: NOW, ctl, weeklyHours: h, goalType: 'event' }),
      computeMacrocycle({ eventDate: '2027-04-18', nowMs: NOW, ctl, weeklyHours: h, goalType: 'event', masters: ctl === 90 }),
      computeMacrocycle({ nowMs: NOW, ctl, weeklyHours: h }),
      computeMacrocycle({ events: ev, nowMs: NOW, ctl, weeklyHours: h, goalType: 'ftp' }));
    // CAN01-fix 2 voegt per rij discipline toe; zonder dat veld moet alles
    // bit-gelijk blijven, en in deze fietsscenario's is het altijd fiets.
    out.forEach(m => m.rows.forEach(r => assert.strictEqual(r.discipline, 'cycling')));
    const sha = x => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
    // CAN13a voegt per rij cycling_level toe; ook dat veld telt hier niet mee.
    const noDisc = (k, v) => (k === 'discipline' || k === 'cycling_level' ? undefined : v);
    // Bewust bijgewerkt 2026-12-20 (C8b, akkoord Pieter): per rij
    // b_event_factor, race_tss op wedstrijddagen, een openerdag (-1) vóór
    // elk A-doel uit events en dag -1 van een B-doel heet opener_b_event.
    // Zonder die vier verschillen is de uitvoer bit-gelijk aan de oude hash.
    // Bewust bijgewerkt 2026-12-20 (C5n, akkoord Pieter): het weekdoel legt de
    // ramp van PER-06 op de CTL (aim = (CTL + ramp / (1 - e^(-7/τ))) × 7) en
    // taper en raceweek rekenen vanaf de laatste belastingsweek. Dat raakt
    // elke belastings-, taper- en raceweek, dus beide hashes zijn opnieuw
    // vastgelegd op de C5n-uitvoer; vorige: 3a5b6dfb... en 77282335....
    // Bewust bijgewerkt 2026-12-21 (canon:PER-30, akkoord Pieter): herstel na
    // elk doel. Hier zonder duur dus één Z2-dag, nu ook na A en C, en de dag
    // na een B-doel heet after_event met een dagteller in het label. Draai je
    // dat terug, dan is de uitvoer bit-gelijk aan de vorige twee hashes.
    // Bewust bijgewerkt 2026-12-26 (PLA2, akkoord Pieter): herstelweken volgen
    // canon:PER-02 (minstens twee belastingsweken ertussen, geen startweek en
    // geen week vlak voor de taper), een week draagt het accent van zijn blok
    // (canon:PLA-02), en rijen dragen last_load_week, prev_event_date,
    // anchor_event, goal_type en accent. Vorige: 26dee333... en d70b2f4d....
    const prePer30 = JSON.parse(JSON.stringify(out, (k, v) => {
      if (k === 'event_days' && v) {
        const o = {};
        for (const [d, c] of Object.entries(v)) {
          if (c.reason !== 'after_event') { o[d] = c; continue; }
          if (c.event.priority === 'B') o[d] = { ...c, reason: 'after_b_event', label: 'na B-doel' };
        }
        return o;
      }
      return v;
    }));
    assert.strictEqual(sha(JSON.parse(JSON.stringify(out, noDisc))), 
      '7a88be39596d0487d77a2f6f0a645e361c0a382853874cad3a538176981fe91b');
    assert.strictEqual(sha(JSON.parse(JSON.stringify(prePer30, noDisc))),
      'dd52534613dd5492ccfc731b987631fc3546252a4d2d24e33dd4da25554fe389');
    const preC8b = JSON.parse(JSON.stringify(prePer30, (k, v) => {
      if (k === 'discipline' || k === 'cycling_level' || k === 'b_event_factor' || k === 'race_tss' || k === 'opener') return undefined;
      if (k === 'event_days' && v) {
        const o = {};
        for (const [d, c] of Object.entries(v)) {
          if (c.reason === 'opener_a_event') continue;
          o[d] = c.reason === 'opener_b_event' ? { ...c, reason: 'before_b_event', label: 'vóór B-doel' } : c;
        }
        return o;
      }
      return v;
    }));
    assert.strictEqual(sha(preC8b), '050c99e05050be0b8f9432de70460e5802bb1e762b3fd6a498eda6c85994e93c');
  });

  test('lege profielvelden (null, "") geven hetzelfde als geen velden en geen event_profile', () => {
    const plain = macro({});
    const empty = macro({ duration_min: null, elevation_m: '', effort_pattern: null, days: null, surface: '', preset: null });
    assert.deepStrictEqual(empty, plain);
    assert.ok(plain.rows.every(r => !('event_profile' in r)));
    assert.strictEqual(deriveEventProfile({ sport: 'cycling' }), null);
  });

  test('expliciete modus (ftp) wint: profiel van het doel wordt genegeerd', () => {
    const withProfile = macro({ preset: 'criterium' }, { goalType: 'ftp' });
    const without = macro({}, { goalType: 'ftp' });
    assert.deepStrictEqual(withProfile.rows.map(({ events, ...r }) => r), without.rows.map(({ events, ...r }) => r));
  });

  test('profiel op een B-doel verandert de macrocyclus niet (alleen het A-anker telt)', () => {
    const base = [{ name: 'A', date: A_DATE, priority: 'A', sport: 'cycling' }];
    const b = { name: 'B', date: '2027-03-10', priority: 'B', sport: 'cycling' };
    const m1 = computeMacrocycle({ events: [...base, b], nowMs: NOW, ctl: 55, weeklyHours: 9, goalType: 'event', params: PARAMS });
    const m2 = computeMacrocycle({ events: [...base, { ...b, preset: 'gran_fondo', duration_min: 300 }], nowMs: NOW, ctl: 55, weeklyHours: 9, goalType: 'event', params: PARAMS });
    // C8b: alleen de verwachte wedstrijdbelasting (race_tss) leest de duur
    // van een B-doel; fase, blokweek, weekdoel en verdeling blijven gelijk.
    // canon:PER-30: en het herstelvenster na het doel (granfondo 300 min: 2 Z2-dagen).
    const noRace = rows => JSON.parse(JSON.stringify(rows.map(({ events, ...r }) => r), (k, v) => {
      if (k === 'race_tss') return undefined;
      if (k === 'event_days' && v) return Object.fromEntries(Object.entries(v).filter(([, c]) => c.reason !== 'after_event'));
      return v;
    }));
    assert.deepStrictEqual(noRace(m2.rows), noRace(m1.rows));
    assert.strictEqual(m2.rows.find(r => r.event_days['2027-03-12']).event_days['2027-03-12'].reason, 'after_event');
    assert.strictEqual(m2.rows.find(r => r.event_days['2027-03-10']).event_days['2027-03-10'].race_tss, 405);
  });
});

describe('deriveEventProfile: fiets', () => {
  const k = f => deriveEventProfile({ sport: 'cycling', ...f }).key;
  test('kort constant onder 8 min', () => {
    assert.strictEqual(k({ duration_min: 6 }), 'short_steady');
    assert.strictEqual(k({ preset: 'prologue' }), 'short_steady');
  });
  test('drempel constant 8-180 min, ook klimtijdrit (met klimvlag)', () => {
    assert.strictEqual(k({ duration_min: 8 }), 'threshold_steady');
    assert.strictEqual(k({ duration_min: 60, effort_pattern: 'steady' }), 'threshold_steady');
    assert.strictEqual(k({ preset: 'time_trial' }), 'threshold_steady');
    const htt = deriveEventProfile({ sport: 'cycling', preset: 'hill_climb_tt', duration_min: 25 });
    assert.strictEqual(htt.key, 'threshold_steady');
    assert.strictEqual(htt.flags.climbing, true);
  });
  test('wisselend: patroon, snelkeuze of gravel/MTB zonder patroon', () => {
    assert.strictEqual(k({ duration_min: 60, effort_pattern: 'variable' }), 'variable');
    assert.strictEqual(k({ preset: 'criterium' }), 'variable');
    assert.strictEqual(k({ preset: 'road_race', duration_min: 150 }), 'variable');
    assert.strictEqual(k({ surface: 'gravel', duration_min: 120 }), 'variable');
    assert.strictEqual(k({ surface: 'gravel', duration_min: 120, effort_pattern: 'steady' }), 'threshold_steady');
  });
  test('criterium en tijdrit van 60 min krijgen een ander profiel', () => {
    assert.notStrictEqual(k({ duration_min: 60, preset: 'criterium' }), k({ duration_min: 60, preset: 'time_trial' }));
  });
  test('lang: > 3 u of >= 2000 hoogtemeters, wint van wisselend', () => {
    assert.strictEqual(k({ duration_min: 181 }), 'long_steady');
    assert.strictEqual(k({ duration_min: 180 }), 'threshold_steady');
    assert.strictEqual(k({ duration_min: 150, elevation_m: 2400 }), 'long_steady');
    assert.strictEqual(k({ preset: 'gran_fondo' }), 'long_steady');
    assert.strictEqual(k({ preset: 'road_race', duration_min: 300 }), 'long_steady');
  });
  test('expliciete duur wint van de snelkeuze', () => {
    assert.strictEqual(k({ preset: 'gran_fondo', duration_min: 60 }), 'threshold_steady');
  });
  test('meerdaags zet back-to-back', () => {
    assert.strictEqual(deriveEventProfile({ sport: 'cycling', preset: 'road_race', days: 3 }).flags.back_to_back, true);
    assert.strictEqual(deriveEventProfile({ sport: 'cycling', preset: 'road_race', days: 1 }).flags.back_to_back, false);
  });
});

describe('deriveEventProfile: lopen (duur bepaalt)', () => {
  const d = f => deriveEventProfile({ sport: 'running', ...f });
  test('duur kiest het profiel, ook tegen de snelkeuze in', () => {
    assert.strictEqual(d({ duration_min: 25 }).key, 'run_short');
    assert.strictEqual(d({ duration_min: 60 }).key, 'run_short');
    assert.strictEqual(d({ duration_min: 105 }).key, 'run_threshold');
    assert.strictEqual(d({ duration_min: 230 }).key, 'run_long');
    assert.strictEqual(d({ preset: 'marathon', duration_min: 100 }).key, 'run_threshold');
  });
  test('snelkeuze zonder duur', () => {
    assert.strictEqual(d({ preset: '5k' }).key, 'run_short');
    assert.strictEqual(d({ preset: '10k' }).key, 'run_short');
    assert.strictEqual(d({ preset: 'half_marathon' }).key, 'run_threshold');
    assert.strictEqual(d({ preset: 'marathon' }).key, 'run_long');
  });
  test('trail of hoogteprofiel geeft heuvel- en afdaalwerk', () => {
    const t = d({ preset: 'trail' });
    assert.strictEqual(t.key, 'run_long');
    assert.deepStrictEqual([t.flags.hills, t.flags.downhill, t.flags.technical], [true, true, true]);
    assert.strictEqual(d({ duration_min: 50, elevation_m: 400 }).flags.hills, true);
    assert.strictEqual(d({ duration_min: 50, elevation_m: 100 }).flags.hills, false);
  });
});

describe('computeMacrocycle met eventprofiel', () => {
  test('drempel constant: verdeling gelijk aan het oude gedrag, piek racetempo plus 30/15', () => {
    const tt = macro({ preset: 'time_trial', duration_min: 40 });
    const old = macro({});
    tt.rows.forEach((r, i) => {
      assert.deepStrictEqual(r.distribution, old.rows[i].distribution);
      assert.strictEqual(r.endurance_tss_target, old.rows[i].endurance_tss_target);
    });
    assert.deepStrictEqual(phaseRow(tt, 'build').event_profile.hit_types, ['threshold']);
    // Besluit Pieter 2026-12-18 (was ['vo2max']): eerst racetempo, dan VO2max 30/15.
    assert.deepStrictEqual(phaseRow(tt, 'peak').event_profile.hit_types, ['race_pace', 'vo2max_30_15']);
    assert.deepStrictEqual(EVENT_PROFILES.threshold_steady.hit.race_week, ['race_pace']);
    assert.strictEqual(phaseRow(tt, 'build').event_profile.long_session.share_of_week, 0.35);
    assert.strictEqual(phaseRow(tt, 'build').event_profile.strength, null);
  });

  test('kort constant: meer hoog in de verdeling, anaeroob in de piek', () => {
    const m = macro({ preset: 'prologue', duration_min: 6 });
    const old = macro({});
    const b = phaseRow(m, 'build'), bo = phaseRow(old, 'build');
    assert.ok(b.distribution.high > bo.distribution.high);
    assert.deepStrictEqual(b.event_profile.hit_types, ['threshold', 'vo2max']);
    assert.deepStrictEqual(phaseRow(m, 'peak').event_profile.hit_types, ['anaerobic', 'vo2max']);
    assert.strictEqual(m.rows.find(r => r.phase === 'race_week').event_profile.hit_types[0], 'anaerobic');
  });

  test('criterium-wisselend: over-unders in build, surges in piek, lange rit groeit niet', () => {
    const m = macro({ preset: 'criterium', duration_min: 60, effort_pattern: 'variable' });
    const b = phaseRow(m, 'build');
    assert.deepStrictEqual(b.event_profile.hit_types, ['over_under', 'vo2max']);
    assert.deepStrictEqual(phaseRow(m, 'peak').event_profile.hit_types, ['surges', 'vo2max']);
    assert.strictEqual(b.event_profile.long_session.grows_to_event, false);
    assert.strictEqual(b.event_profile.long_session.target_min, null);
    assert.ok(b.distribution.high > phaseRow(macro({}), 'build').distribution.high);
  });

  test('lang (fiets): meer mid, minder hoog, lange rit 50% en 60-75% van de eventduur', () => {
    const m = macro({ preset: 'gran_fondo', duration_min: 360, elevation_m: 3000 });
    const old = macro({});
    const b = phaseRow(m, 'build'), bo = phaseRow(old, 'build');
    assert.ok(b.distribution.mid > bo.distribution.mid);
    assert.ok(b.distribution.high < bo.distribution.high);
    assert.deepStrictEqual(b.event_profile.hit_types, ['tempo_blocks', 'sweetspot']);
    assert.deepStrictEqual(phaseRow(m, 'peak').event_profile.hit_types[0], 'race_sim');
    assert.strictEqual(b.event_profile.long_session.share_of_week, 0.5);
    assert.deepStrictEqual(b.event_profile.long_session.target_min, [216, 270]);
    assert.strictEqual(b.event_profile.flags.climbing, true);
  });

  test('lang: urenbudget blijft hard (weekdoel nooit boven de urencap)', () => {
    for (const h of [5, 9, 14]) {
      const m = macro({ preset: 'gran_fondo', duration_min: 360 }, { weeklyHours: h, ctl: 90 });
      for (const r of m.rows) assert.ok(r.endurance_tss_target <= Math.max(50, engine.hoursTSSCap(h, r.distribution)));
    }
  });

  test('lang: spierbehoud vanaf build, 1 full-body bij laag budget, 2 als het past, benen 48 u vrij', () => {
    const m = macro({ preset: 'gran_fondo', duration_min: 300 });
    const base = m.rows.find(r => r.phase === 'base');
    assert.strictEqual(base.event_profile.strength, null);
    for (const ph of ['build', 'peak', 'taper', 'race_week']) {
      const r = m.rows.find(x => x.phase === ph);
      assert.ok(r.event_profile.strength, ph);
      assert.strictEqual(r.event_profile.strength.full_body_min, 1);
      assert.strictEqual(r.event_profile.strength.no_heavy_legs_hours_before_long, 48);
      assert.deepStrictEqual(r.event_profile.strength.rpe, [7, 9]);
    }
    assert.strictEqual(phaseRow(m, 'build').event_profile.strength.full_body_target, 2); // 9 u = gematigd
    const low = macro({ preset: 'gran_fondo', duration_min: 300 }, { weeklyHours: 5 });
    assert.strictEqual(phaseRow(low, 'build').event_profile.strength.full_body_target, 1);
    // Niet-lange profielen: kracht zoals nu.
    assert.strictEqual(phaseRow(macro({ preset: 'criterium' }), 'build').event_profile.strength, null);
  });

  test('herstelweek: geen harde sessies, verdeling 100% laag', () => {
    const m = macro({ preset: 'criterium' });
    const d = m.rows.find(r => r.is_deload && r.event_profile);
    assert.deepStrictEqual(d.event_profile.hit_types, []);
    assert.deepStrictEqual(d.distribution, { low: 1, mid: 0, high: 0 });
  });

  test('taper blijft twee weken op 50% en 30%, ook voor een lang doel', () => {
    const m = macro({ preset: 'gran_fondo', duration_min: 360 });
    const old = macro({});
    assert.deepStrictEqual(m.rows.map(r => r.phase), old.rows.map(r => r.phase));
    assert.deepStrictEqual(m.rows.map(r => r.is_deload), old.rows.map(r => r.is_deload));
    assert.strictEqual(m.rows.filter(r => r.phase === 'taper').length, 1);
    assert.strictEqual(m.rows.filter(r => r.phase === 'race_week').length, 1);
  });
});

describe('computeMacrocycle met eventprofiel: lopen', () => {
  const run = f => macro({ sport: 'running', ...f });
  test('5-10 km: critical speed in de piek', () => {
    const m = run({ preset: '10k', duration_min: 48 });
    assert.strictEqual(phaseRow(m, 'peak').event_profile.key, 'run_short');
    assert.deepStrictEqual(phaseRow(m, 'peak').event_profile.hit_types, ['critical_speed', 'vo2max']);
    assert.strictEqual(phaseRow(m, 'build').event_profile.long_session.max_growth_vs_longest_30d, 0.10);
  });
  test('halve marathon: drempel als kern', () => {
    const m = run({ preset: 'half_marathon', duration_min: 110 });
    assert.strictEqual(phaseRow(m, 'build').event_profile.hit_types[0], 'threshold');
    assert.strictEqual(phaseRow(m, 'peak').event_profile.hit_types[0], 'threshold');
  });
  test('marathon: lange loop groeit naar eventduur met 10%-grens, spierbehoud actief', () => {
    const m = run({ preset: 'marathon', duration_min: 240 });
    const b = phaseRow(m, 'build').event_profile;
    assert.strictEqual(b.key, 'run_long');
    assert.strictEqual(b.long_session.grows_to_event, true);
    assert.deepStrictEqual(b.long_session.target_min, [144, 180]);
    assert.strictEqual(b.long_session.max_growth_vs_longest_30d, 0.10);
    assert.ok(b.strength);
  });
});

describe('weekDistribution', () => {
  test('zonder eventShift identiek aan de oude aanroep', () => {
    for (const model of ['pyramidal', 'polarized', 'sweetspot'])
      for (const ph of ['base', 'build', 'peak', 'taper'])
        assert.deepStrictEqual(weekDistribution(model, ph, 'event', false), weekDistribution(model, ph, 'event', false, null));
  });
  test('elk profiel geeft een genormaliseerde verdeling', () => {
    for (const key of Object.keys(EVENT_PROFILES)) {
      const d = weekDistribution('pyramidal', 'build', 'event', false, EVENT_PROFILES[key].distShift);
      assert.ok(Math.abs(d.low + d.mid + d.high - 1) < 1e-9, key);
    }
  });
});
