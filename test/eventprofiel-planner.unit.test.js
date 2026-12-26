'use strict';
// Eventprofiel stap 4 (EP4): solveWeek bouwt sessies uit mesocycle.event_profile
// (engine.eventProfileForWeek). Canon docs/PeakForm_Trainingstheorie.md,
// sectie "Specificiteit per eventtype" met de subsecties "Lange rit, lange
// loop en het urenbudget" en "Kracht en spierbehoud bij een lang doel".
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { deriveEventProfile, eventProfileForWeek } = require('../engine');
const { solveWeek, zoneWatts } = require('../planner');
const { slot, mesoRow, planParams, runProfile } = require('./helpers');
const { corpus } = require('./eventprofiel-planner.corpus');

const NOW_MS = Date.UTC(2026, 6, 13); // maandag 2026-07-13
const sha = x => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');

function profile(fields, phase, { sport = 'cycling', deload = false, budget = 'moderate' } = {}) {
  return eventProfileForWeek(deriveEventProfile({ sport, ...fields }), phase, deload, budget);
}
function meso(event_profile, overrides = {}) {
  return mesoRow({ phase: event_profile ? undefined : 'build', dominant_type: 'event', dominant_modality: 'cycling',
    strength_sessions: 2, running_minutes_cap: 0, endurance_tss_target: 600, event_profile, ...overrides });
}
function state(o = {}) {
  return { ftp: 250, thresholdPace: 300, runBaseline: null, runAcwr: null, runProfile: runProfile('2026-07-13', [130, 60, 60, 45]), ...o };
}
const bike = (res, type) => res.prescriptions.filter(p => p.modality === 'cycling' && (!type || p.session_type === type));
const sessionOn = (res, date, type) => (res.sessions[date] || []).find(s => s.type === type);

// Week met vier fietsslots, de lange op zaterdag, en twee krachtslots.
const WEEK = [
  slot({ date: '2026-07-13', modalities: ['strength'], minutes: 60, hour: '07:00' }),
  slot({ date: '2026-07-14', modalities: ['cycling'], minutes: 75, hour: '18:00' }),
  slot({ date: '2026-07-15', modalities: ['cycling'], minutes: 60, hour: '18:00' }),
  slot({ date: '2026-07-16', modalities: ['cycling', 'strength'], minutes: 90, hour: '18:00' }),
  slot({ date: '2026-07-18', modalities: ['cycling'], minutes: 240, hour: '09:00' }),
  slot({ date: '2026-07-19', modalities: ['cycling'], minutes: 90, hour: '10:00' }),
];

describe('EP4 regressie: zonder event_profile', () => {
  test('648 echte weken (fiets-, loop- en blokdoel, drie slotsjablonen) bit-gelijk aan de planner vóór EP4', () => {
    // Hash vastgelegd op staging 59a6621, vóór de EP4-wijziging in planner.js.
    // Bewust bijgewerkt 2026-12-18 (TT-piek, besluit Pieter): een fietsdoel
    // zonder profiel krijgt het tijdritplan, dus in de piek racetempo in
    // plaats van VO2max. Precies 24 van de 648 weken wijzigen, allemaal
    // fiets-A-doel, piekfase, geen herstelweek: vo2max -> race_pace, de rest
    // van de week en alle loop- en krachtsessies bit-gelijk (besluitlog).
    // Bewust bijgewerkt 2026-12-18 (CAN01-fix 2): de macrocyclus kiest het
    // verdelingsmodel bij een loop-A-doel met de looptak. In 36 van de 648
    // weken (loop-A-doel, piek, taper en raceweek) wordt pyramidal
    // polarized; in de planneruitvoer verandert alleen het label
    // distribution_model op de voorschriften, sessies en TSS bit-gelijk.
    // Bewust bijgewerkt 2026-12-18 (M6l-vervolgfix): fiets- en loopsessies
    // dragen hun plannertype als sessionType, zodat sessietype-koppelingen
    // in het coachgeheugen op een onderwerp matchen. Zonder dat veld is de
    // uitvoer bit-gelijk aan de vorige hash (07c9cc5e...); het veld staat op
    // alle 2712 fiets- en loopsessies en is gelijk aan session_type van het
    // voorschrift.
    // Bewust bijgewerkt 2026-12-20 (WB2): solveWeek kiest het fietsformat uit
    // de workoutbibliotheek en de sessie draagt het veld workout {id, naam,
    // familie, niveau}. De eerste set is de switch één op één, dus zonder dat
    // veld (en zonder library_no_fit-meldingen, die hier niet voorkomen) is
    // de uitvoer bit-gelijk aan de C8b-hash hieronder.
    // Bewust bijgewerkt 2026-12-20 (C8b, akkoord Pieter): wedstrijdbelasting
    // uit de engine (race_tss, A-doel 0), B-reductie over de mini-taperdagen,
    // opener de dag vóór A en B. diagnostics.budget.cycling krijgt overal
    // raceReserve; verder zijn alle weken vóór 2027-03-08 (de week van het
    // B-doel op zondag 14-03) en het hele blokdoel bit-gelijk. 227 van de 648
    // weken wijzigen, allemaal fiets- of loop-A-scenario vanaf de B-week: de
    // B-week en de week erna (factor 0,85 en 0,95 in plaats van 0,80 en 1),
    // de weken daarna via de CTL-projectie, de raceweek door de opener en
    // het vervallen van de 70 TSS-reservering voor het A-doel. 40 openers.
    // Bewust bijgewerkt 2026-12-20 (WB2a, canon:PER-28): workout op de sessie
    // draagt ook energiesysteem en doelniveau (het niveau waarop de selectie
    // zocht). Het corpus heeft geen progressielog en geen lage readiness, dus
    // zonder die twee velden is de uitvoer bit-gelijk aan de WB2-hash 981f....
    // Bewust bijgewerkt 2026-12-20 (WB3): per sessietype meerdere formats op
    // niveau 1-10 met een vast aantal herhalingen in base, build en piek; de
    // vrije WB1-formats alleen nog in taper en raceweek. Past geen vast
    // format binnen doel-TSS + 10% (WORKOUT_TSS_TOLERANCE), dan bouwt de
    // switch de sessie (library_no_fit, reden doel-TSS). 468 van de 648 weken
    // en 724 fietssessies wijzigen (sweetspot 348, drempel 312, racetempo 24,
    // VO2max 24, tempo 16); alle loop- en krachtsessies bit-gelijk. Geplande
    // fiets-TSS over het corpus -1,1%, per week tussen -7,1% en +8,1%
    // (mediaan 0). 137 keer terugval op doel-TSS, vooral drempeldagen van
    // ~35 TSS waar zelfs 2 x 10 te zwaar is.
    // Bewust bijgewerkt 2026-12-20 (C5n, akkoord Pieter): het weekdoel uit de
    // engine bouwt de CTL nu echt op met de ramp van PER-06 en taper en
    // raceweek rekenen vanaf de laatste belastingsweek. Het weekdoel van
    // vrijwel elke week verandert, dus beide hashes zijn opnieuw vastgelegd op
    // de uitvoer met WB3 en C5n; vorige (alleen WB3): e8e30393..., zonder
    // workout 1835a036....
    // Bewust bijgewerkt 2026-12-20 (WB4): loopsessies kiezen hun format uit
    // docs/canon/workouts/lopen.json en dragen het veld workout (met sport
    // loop). Het corpus heeft geen loopprofiel, dus alleen herstel- en
    // duurlopen (WB1-formats, blokken bit-gelijk aan de switch) plus
    // library_no_fit voor herstelloopslots korter dan 20 min. Zonder workout
    // en library_no_fit is de uitvoer bit-gelijk (tweede hash ongewijzigd);
    // vorige (WB3 + C5n): e0f16ea2....
    // Bewust bijgewerkt 2026-12-21 (canon:PER-30, akkoord Pieter): de dag
    // na het B-doel heet after_event met een dagteller in het label, en in
    // dat herstelvenster mag een herstelloop (geen lange of kwaliteitsloop)
    // behalve op een dag zonder lopen. 2 van de 648 weken wijzigen (week
    // 2027-03-15, loop-A-scenario, sjabloon runner, tweede toestand): de
    // herstelloop van 30 min schuift van woensdag naar maandag, de dag na het
    // fiets-B-doel. Al het andere is bit-gelijk. Vorige: a5b38594...,
    // zonder workout 73797b4f....
    // Vorige hashes: 35fa060b... (WB2a), 981f60dc... (WB2), zonder workout
    // 29e55302..., zonder sessionType 47f2449f..., 5f74828a..., 07c9cc5e....
    // Bewust bijgewerkt 2026-12-21 (AUD1): een loop en een rit deelden dezelfde
    // minuten van één slot. De rit krijgt nu wat de loop overlaat (vanaf 30
    // min). 285 van de 648 weken wijzigen, uitsluitend weken met zo'n dubbele
    // dag; alle loop- en krachtsessies bit-gelijk, geplande fiets-TSS -5,2%.
    // Vorige: 2907779a..., zonder workout 7801a374....
    // Bewust bijgewerkt 2026-12-24 (CAN09a, besluit Pieter: het plan volgt altijd
    // de canon): de loopweek komt uit runPlan.js volgens domein LOP en het corpus
    // kreeg een loophistorie per toestand. Alle 648 weken wijzigen (minuten,
    // meldingen, budget). Krachtsessies bit-gelijk; fietssessies wijzigen alleen
    // in 213 weken waar ook de lopen wijzigen, want een loop deelt TSS en slot.
    // Vorige: 1c503341..., zonder workout dad2e062....
    // Bewust bijgewerkt 2026-12-24 (CAN13a, verzoek Pieter: de canon ook voor
    // fietsen). Het corpus heeft geen fietsprofiel, dus alleen wat altijd geldt:
    // zonder FTP een omschrijving op gevoel (FIE-03), bij hoogstens drie ritten
    // de lange rit tot de helft en het hele weekdoel verdeeld (FIE-09), en
    // hoogstens een rit per dag. 500 van de 648 weken wijzigen, 349 daarvan in
    // meer dan die omschrijving; geplande fiets-TSS +3,9%. Alle loop- en
    // krachtsessies bit-gelijk. Vorige: d63a39f1..., zonder workout ab649e37....
    // Bewust bijgewerkt 2026-12-24 (KR2, het plan volgt de krachtcanon INT en
    // KRA): 636 van de 648 weken wijzigen. Krachtsessies: 552 push en 540 benen
    // worden 770 hele lichaam en 254 bovenlichaam (KRA-13), in 68 weken 1 in
    // plaats van 2 omdat anders de lange of de harde sessie wegviel (INT-13).
    // Harde sessies 760 naar 570, weken met minstens een harde 504 naar 496:
    // tweede harde sessies vallen vaker in de uren na de benen. Geplande
    // fiets-TSS -1,3%, loopminuten +17% (een loop mag nu op een krachtdag).
    // Vorige: 05ffcf6d..., zonder workout 755a5594....
    // Bewust bijgewerkt 2026-12-24 (CAN09c, canon:LOP-22): 4 x 45 minuten is geen
    // plafond meer voor wie structureel meer loopt. 124 van de 648 weken
    // wijzigen, allemaal loop-A-doel met de loper van 215 min per week; geen week
    // boven 215. Loopminuten daar +16%, aantal lopen gelijk, geplande fiets-TSS
    // -12% (lopen en fietsen delen het weekdoel), krachtsessies bit-gelijk.
    // Vorige: de03230e..., zonder workout 7240e510....
    // Bewust bijgewerkt 2026-12-26 (PLA2, akkoord Pieter): het corpus heeft geen
    // fietsprofiel, dus alleen lopen verandert. 116 van de 648 weken wijzigen:
    // rustige lopen korter dan de lange loop, de harde loop op de ruimere dag.
    // Loopminuten -0,6%, geplande fiets-TSS -0,5%, evenveel harde sessies (812),
    // krachtsessies bit-gelijk. Vorige: a943e540....
    const out = corpus().map(x => x.res);
    assert.equal(out.length, 648);
    assert.equal(sha(out), '537fdb1914d52041bb4fd1f94eeab005b9002fab804dbee7fbc176ab13b34503');
    const withoutWorkout = JSON.parse(JSON.stringify(out, (k, v) => (k === 'workout' ? undefined : v)));
    for (const res of withoutWorkout) {
      if (res.diagnostics) res.diagnostics.constraints = res.diagnostics.constraints.filter(c => c.kind !== 'library_no_fit');
    }
    assert.equal(sha(withoutWorkout), '342bae352b6cdf28d5ea13dec99ba2c0a8700699e862dfece523abf9c34075b5');
    for (const res of out) {
      for (const p of res.prescriptions || []) {
        if (p.modality === 'strength') continue;
        const same = (res.sessions[p.prescribed_date] || []).filter(x => x.type === p.modality);
        if (same.length === 1) assert.equal(same[0].sessionType, p.session_type);
      }
    }
  });

  test('tijdrit-profiel (drempel en constant) plant exact hetzelfde als geen profiel', () => {
    const plain = corpus(null, ['cycling']).map(x => x.res);
    const tt = corpus({ preset: 'time_trial', duration_min: 55 }, ['cycling']);
    assert.ok(tt.some(x => x.row.event_profile && x.row.event_profile.key === 'threshold_steady'));
    assert.deepEqual(tt.map(x => x.res), plain);
  });
});

describe('EP4 harde sessie per profiel en fase (fiets)', () => {
  test('proloog, piek: maximale inspanningen boven Z5 zonder wattplafond', () => {
    const ep = profile({ preset: 'prologue', duration_min: 6 }, 'peak');
    const res = solveWeek(meso(ep, { phase: 'peak' }), WEEK, state(), {}, planParams(), NOW_MS);
    const hit = bike(res, 'anaerobic');
    assert.ok(hit.length >= 1);
    const work = hit[0].blocks.find(b => b.type === 'work');
    assert.equal(work.wattMin, zoneWatts(250).Z5[1] + 1);
    assert.equal(work.wattMax, null);
    assert.equal(work.duration, 1);
  });

  test('criterium, build: over-unders, tweede harde dag VO2max', () => {
    const ep = profile({ preset: 'criterium', duration_min: 60 }, 'build');
    assert.deepEqual(ep.hit_types, ['over_under', 'vo2max']);
    const res = solveWeek(meso(ep, { phase: 'build', endurance_tss_target: 900, strength_sessions: 0 }), WEEK, state(), {}, planParams(), NOW_MS);
    const types = bike(res).map(p => p.session_type);
    assert.ok(types.includes('over_under'));
    assert.ok(types.includes('vo2max'));
    const ou = bike(res, 'over_under')[0].blocks.find(b => b.type === 'work');
    assert.equal(ou.zone, 'Z5');
    assert.equal(ou.herstelBlok.zone, 'Z4');
  });

  test('criterium, piek: surges met slotsprint; lange rit blijft Z2-duurrit op 35%', () => {
    const ep = profile({ preset: 'criterium', duration_min: 60 }, 'peak');
    const res = solveWeek(meso(ep, { phase: 'peak' }), WEEK, state(), {}, planParams(), NOW_MS);
    const surge = bike(res, 'surges')[0];
    assert.ok(surge);
    const work = surge.blocks.filter(b => b.type === 'work');
    assert.equal(work.length, 2);
    assert.match(work[1].structuur, /sprint/i);
    assert.equal(sessionOn(res, '2026-07-18', 'cycling').blokken.every(b => b.zone !== 'Z3'), true);
  });

  test('granfondo, build: tempoblokken als harde sessie en tempo laat in de lange rit', () => {
    const ep = profile({ preset: 'gran_fondo', duration_min: 330, elevation_m: 3000 }, 'build');
    const res = solveWeek(meso(ep, { phase: 'build' }), WEEK, state(), {}, planParams(), NOW_MS);
    assert.ok(bike(res, 'tempo_blocks').length >= 1);
    const long = sessionOn(res, '2026-07-18', 'cycling');
    assert.match(long.title, /Lange rit/);
    assert.deepEqual(long.blokken.slice(-1)[0].zone, 'Z3');
    // Richtlijn 60-75% van 330 min = 198-248 min, slot 240: tussen 198 en 240.
    assert.ok(long.duration >= 198 && long.duration <= 240, `duur ${long.duration}`);
  });

  test('granfondo, piek: racesimulatie met klimblokken en fueling', () => {
    const ep = profile({ preset: 'gran_fondo', duration_min: 330 }, 'peak');
    const res = solveWeek(meso(ep, { phase: 'peak' }), WEEK, state(), {}, planParams(), NOW_MS);
    const rs = bike(res, 'race_sim')[0];
    assert.ok(rs);
    assert.match(rs.blocks.find(b => b.type === 'work').structuur, /fueling/);
  });

  test('herstelweek: geen harde sessie, lange rit zonder eventrichtlijn (alleen het aandeel)', () => {
    const ep = profile({ preset: 'gran_fondo', duration_min: 330 }, 'build', { deload: true });
    const res = solveWeek(meso(ep, { phase: 'build', is_deload: true, endurance_tss_target: 150 }), WEEK, state(), {}, planParams(), NOW_MS);
    assert.ok(bike(res).every(p => ['endurance', 'recovery', 'tempo', 'sweetspot'].includes(p.session_type)));
    assert.ok(bike(res).every(p => p.session_type !== 'tempo_blocks'));
    const long = sessionOn(res, '2026-07-18', 'cycling');
    assert.ok(long.duration < 198, `duur ${long.duration}`);
    assert.doesNotMatch(long.title, /tempo/);
    assert.ok(!res.diagnostics.constraints.some(c => c.kind === 'long_session_short'));
  });
});

describe('EP4 lange rit en urenbudget', () => {
  test('langste slot korter dan de richtlijn: rit op het slot plus melding, niet stil ingekort', () => {
    const ep = profile({ preset: 'gran_fondo', duration_min: 360 }, 'build');
    const week = WEEK.map(s => s.slot_date === '2026-07-18' ? { ...s, minutes: 150 } : s);
    const res = solveWeek(meso(ep, { phase: 'build' }), week, state(), {}, planParams(), NOW_MS);
    assert.equal(sessionOn(res, '2026-07-18', 'cycling').duration, 150);
    const warn = res.diagnostics.constraints.find(c => c.kind === 'long_session_short');
    assert.equal(warn.date, '2026-07-18');
    assert.match(warn.detail, /216-270/);
  });

  test('geen enkele sessie overschrijdt zijn slot', () => {
    for (const fields of [{ preset: 'gran_fondo', duration_min: 330 }, { preset: 'criterium' }, { preset: 'prologue' }]) {
      for (const phase of ['base', 'build', 'peak', 'taper']) {
        const res = solveWeek(meso(profile(fields, phase), { phase }), WEEK, state(), {}, planParams(), NOW_MS);
        for (const p of res.prescriptions.filter(x => x.modality === 'cycling')) {
          const s = WEEK.find(w => w.slot_date === p.prescribed_date);
          assert.ok(p.target_duration_min <= s.minutes, `${fields.preset} ${phase} ${p.prescribed_date}`);
        }
      }
    }
  });

  test('lange rit is nooit een harde dag', () => {
    const ep = profile({ preset: 'gran_fondo', duration_min: 330 }, 'build');
    const res = solveWeek(meso(ep, { phase: 'build', endurance_tss_target: 1200 }), WEEK, state(), {}, planParams(), NOW_MS);
    const long = res.prescriptions.find(p => p.prescribed_date === '2026-07-18' && p.modality === 'cycling');
    assert.equal(long.session_type, 'long_tempo');
  });
});

describe('EP4 kracht bij een lang doel', () => {
  test('twee full-body sessies met RPE 7-9 en 1-3 werksets, geen push/pull/legs', () => {
    const ep = profile({ preset: 'gran_fondo', duration_min: 330 }, 'build');
    const week = WEEK.map(s => s.slot_date === '2026-07-14' ? { ...s, modalities: ['cycling', 'strength'] } : s);
    const res = solveWeek(meso(ep, { phase: 'build' }), week, state(), {}, planParams(), NOW_MS);
    const str = res.prescriptions.filter(p => p.modality === 'strength');
    assert.equal(str.length, 2);
    assert.ok(str.every(p => p.session_type === 'full'));
    const s = sessionOn(res, str[0].prescribed_date, 'strength');
    assert.equal(s.title, 'Kracht full body');
    assert.deepEqual(s.strengthTarget, { setsPerExercise: [1, 3], rpe: [7, 9], legsVolume: 'lowest' });
  });

  test('budget laag: één full-body sessie', () => {
    const ep = profile({ preset: 'gran_fondo', duration_min: 330 }, 'build', { budget: 'low' });
    const res = solveWeek(meso(ep, { phase: 'build' }), WEEK, state(), {}, planParams(), NOW_MS);
    assert.equal(res.prescriptions.filter(p => p.modality === 'strength').length, 1);
  });

  test('geen niet-lichte krachtsessie binnen 48 u vóór de lange rit', () => {
    const ep = profile({ preset: 'gran_fondo', duration_min: 330 }, 'build');
    const week = [...WEEK,
      slot({ date: '2026-07-17', modalities: ['strength'], minutes: 60, hour: '07:00' })];
    const res = solveWeek(meso(ep, { phase: 'build' }), week, state(), {}, planParams(), NOW_MS);
    const longMs = Date.UTC(2026, 6, 18, 9);
    const str = res.prescriptions.filter(x => x.modality === 'strength');
    for (const p of str.filter(x => x.session_type !== 'upper')) {
      const s = sessionOn(res, p.prescribed_date, 'strength');
      const ms = Date.UTC(...p.prescribed_date.split('-').map((v, i) => i === 1 ? v - 1 : +v), +s.timeOfDay.slice(0, 2));
      assert.ok(ms > longMs || longMs - ms >= 48 * 3600000, `${p.prescribed_date} ${s.timeOfDay}`);
    }
    // Do 18:00 (39 u) en vr 07:00 (26 u) vallen af voor benen; sinds KR2 staat
    // daar bovenlichaam in plaats van niets (canon:INT-09, canon:KRA-13).
    assert.deepEqual(str.map(p => [p.prescribed_date, p.session_type]), [['2026-07-13', 'full'], ['2026-07-17', 'upper']]);
    assert.ok(res.diagnostics.constraints.some(c => c.kind === 'strength_kept_from_long'));
  });

  test('alleen een krachtslot vlak voor de lange rit: bovenlichaam, en melding dat het minimum niet gehaald is', () => {
    const ep = profile({ preset: 'gran_fondo', duration_min: 330 }, 'build');
    const week = WEEK.filter(s => !s.modalities.includes('strength') || s.slot_date === '2026-07-16')
      .map(s => s.slot_date === '2026-07-16' ? { ...s, modalities: ['strength'] } : s);
    const res = solveWeek(meso(ep, { phase: 'build' }), week, state(), {}, planParams(), NOW_MS);
    assert.deepEqual(res.prescriptions.filter(p => p.modality === 'strength').map(p => p.session_type), ['upper']);
    assert.ok(res.diagnostics.constraints.some(c => c.kind === 'strength_min_not_met'));
  });

  test('kort/wisselend doel: indeling van de canon (KRA-13), niet het full-body-doel van het profiel', () => {
    const ep = profile({ preset: 'criterium' }, 'build');
    const res = solveWeek(meso(ep, { phase: 'build' }), WEEK, state(), {}, planParams(), NOW_MS);
    const splits = res.prescriptions.filter(p => p.modality === 'strength').map(p => p.session_type);
    // Donderdag 18:00 ligt binnen 48 uur voor de lange rit (canon:INT-09).
    assert.deepEqual(splits, ['full', 'upper']);
    assert.ok(Object.values(res.sessions).flat().every(s => !s.strengthTarget));
  });
});

describe('EP4 lopen', () => {
  const RUN_WEEK = [
    slot({ date: '2026-07-13', modalities: ['running'], minutes: 60, hour: '07:00' }),
    slot({ date: '2026-07-14', modalities: ['strength'], minutes: 60, hour: '18:00' }),
    slot({ date: '2026-07-15', modalities: ['running'], minutes: 60, hour: '07:00' }),
    slot({ date: '2026-07-16', modalities: ['strength'], minutes: 60, hour: '18:00' }),
    slot({ date: '2026-07-17', modalities: ['running'], minutes: 45, hour: '07:00' }),
    slot({ date: '2026-07-19', modalities: ['running'], minutes: 180, hour: '08:00' }),
  ];
  const runMeso = (ep, o = {}) => meso(ep, { dominant_modality: 'running', running_minutes_cap: 300,
    endurance_tss_target: 400, ...o });

  test('10 km, piek: critical-speed-intervallen, minstens 2 dagen van de lange loop', () => {
    const ep = profile({ preset: '10k', duration_min: 48 }, 'peak', { sport: 'running' });
    const res = solveWeek(runMeso(ep, { phase: 'peak' }), RUN_WEEK, state(), {}, planParams(), NOW_MS);
    const q = res.prescriptions.find(p => p.session_type === 'critical_speed');
    assert.ok(q);
    const long = res.prescriptions.find(p => p.modality === 'running' && p.rationale === 'lange duurloop');
    assert.ok(Math.abs(Date.parse(q.prescribed_date) - Date.parse(long.prescribed_date)) >= 2 * 86400000);
  });

  test('marathon, build: lange loop op de richtlijn (60-75% van 225 min), binnen het slot', () => {
    const ep = profile({ preset: 'marathon', duration_min: 225 }, 'build', { sport: 'running' });
    const res = solveWeek(runMeso(ep, { phase: 'build' }), RUN_WEEK, state(), {}, planParams(), NOW_MS);
    const long = res.prescriptions.find(p => p.rationale === 'lange duurloop');
    assert.equal(long.prescribed_date, '2026-07-19');
    assert.ok(long.target_duration_min >= 135 && long.target_duration_min <= 169, `duur ${long.target_duration_min}`);
    assert.ok(res.prescriptions.some(p => p.session_type === 'tempo_blocks'));
  });

  test('marathon: 10%-grens t.o.v. de langste loop in 30 dagen wint van de richtlijn, vrijgekomen minuten blijven bruikbaar', () => {
    const ep = profile({ preset: 'marathon', duration_min: 225 }, 'build', { sport: 'running' });
    const baseline = { longestM: 15000, reliability: 'ok', runsInWindow: 6 };
    const res = solveWeek(runMeso(ep, { phase: 'build', running_minutes_cap: 200 }), RUN_WEEK,
      state({ runBaseline: baseline }), {}, planParams(), NOW_MS);
    const long = res.prescriptions.find(p => p.rationale === 'lange duurloop');
    assert.ok(long.target_duration_min < 135, `duur ${long.target_duration_min}`);
    assert.ok(res.prescriptions.some(p => p.session_type === 'tempo_blocks'), 'kwaliteitsloop krijgt de vrijgekomen minuten');
  });
});

describe('TT-piek: racetempo plus VO2max 30/15 (besluit Pieter 2026-12-18)', () => {
  // Canon "Specificiteit per eventtype" en "Periodisering: fasen, mesocycli
  // en de 3:1 structuur". Genoeg budget voor twee harde dagen, geen kracht.
  const peakWeek = (ep, extra = {}) => solveWeek(meso(ep, { phase: 'peak', endurance_tss_target: 900, strength_sessions: 0, ...extra }),
    WEEK, state(), {}, planParams(), NOW_MS);
  const hitTypes = res => bike(res).map(p => p.session_type).filter(t => t === 'race_pace' || t === 'vo2max_30_15' || t === 'vo2max');

  test('tijdritprofiel: eerste harde dag racetempo op tijdritvermogen, tweede VO2max 30/15', () => {
    const ep = profile({ preset: 'time_trial', duration_min: 40 }, 'peak');
    assert.deepEqual(ep.hit_types, ['race_pace', 'vo2max_30_15']);
    const res = peakWeek(ep);
    assert.deepEqual(hitTypes(res), ['race_pace', 'vo2max_30_15']);
    const rp = bike(res, 'race_pace')[0].blocks.find(b => b.type === 'work');
    assert.equal(rp.zone, 'Z4');
    assert.deepEqual([rp.wattMin, rp.wattMax], zoneWatts(250).Z4);
    assert.ok(rp.herhalingen * rp.duration >= 16, 'minstens 2x8 min op racetempo');
    const v = bike(res, 'vo2max_30_15')[0].blocks.find(b => b.type === 'work');
    assert.equal(v.zone, 'Z5');
    assert.deepEqual([v.wattMin, v.wattMax], zoneWatts(250).Z5);
    // WB3: harde sessies standaard buiten (besluit Pieter 2026-12-20), dus
    // de buitenvariant 40/20; 30/15 alleen als de sessie op binnen staat (WB5).
    assert.match(v.structuur, /40 s hard \/ 20 s/);
  });

  test('doel zonder profiel plant dezelfde piekweek als het tijdritprofiel', () => {
    const ep = profile({ preset: 'time_trial', duration_min: 40 }, 'peak');
    // WB5: de selectie op de sessie (voor binnen/buiten) noemt het profiel
    // waarmee gezocht is; dat label verschilt, de geplande week niet.
    const noSel = res => JSON.parse(JSON.stringify(res, (k, v) => (k === 'selectie' ? undefined : v)));
    assert.deepEqual(noSel(peakWeek(null)), noSel(peakWeek(ep)));
  });

  test('dagplafond Z4 op de tweede harde dag: geen VO2max, wel racetempo', () => {
    const ep = profile({ preset: 'time_trial', duration_min: 40 }, 'peak');
    const first = peakWeek(ep);
    const second = bike(first, 'vo2max_30_15')[0].prescribed_date;
    const res = peakWeek(ep, { event_days: { [second]: { maxZone: 4, reason: 'test', blocked: false } } });
    assert.ok(!hitTypes(res).includes('vo2max_30_15'));
    assert.equal(hitTypes(res)[0], 'race_pace');
  });

  test('klein budget: één harde sessie, en dat is racetempo', () => {
    const res = peakWeek(null, { endurance_tss_target: 250 });
    assert.deepEqual(hitTypes(res), ['race_pace']);
  });

  test('buildweek zonder profiel blijft drempel', () => {
    const res = solveWeek(meso(null, { phase: 'build', endurance_tss_target: 900, strength_sessions: 0 }), WEEK, state(), {}, planParams(), NOW_MS);
    assert.ok(bike(res, 'threshold').length >= 1);
    assert.equal(hitTypes(res).length, 0);
  });
});
