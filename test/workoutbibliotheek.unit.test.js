'use strict';
// WB1 workoutbibliotheek (docs/canon/workouts/): toetsing in canonRegister.js en
// pariteit met de switch: elke workout in fiets.json moet exact de blokken
// opleveren die buildSessionBlocks voor zijn sessietype bouwt, over een raster
// van doel-TSS, slotduur en FTP. Sinds WB2 is de switch de terugval van de
// selectie; die selectie (selectWorkout) staat onderaan getest.
const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadRegister, validateRegister, WORKOUT_SPORTS } = require('../canonRegister');
const { buildSessionBlocks, buildBlocksFromWorkout, zoneWatts } = require('../planner');

const ROOT = path.join(__dirname, '..');
const reg = loadRegister();
const fiets = reg.workouts.filter(w => w._sport === 'fiets' && w.status === 'actief');

// Sleutels van een switch in planner.js, gelezen uit de broncode.
function switchKeys(fnName) {
  const src = fs.readFileSync(path.join(ROOT, 'planner.js'), 'utf8');
  const start = src.indexOf(`function ${fnName}(`);
  const end = src.indexOf('\n}\n', start);
  return [...src.slice(start, end).matchAll(/case '([a-z_0-9]+)':/g)].map(m => m[1]).sort();
}

describe('register', () => {
  test('bibliotheek is zonder fouten getoetst', () => {
    assert.ok(reg.workouts.length > 0, 'geen workouts geladen');
    const { errors } = validateRegister(reg);
    assert.deepStrictEqual(errors.filter(e => e.startsWith('workout')), []);
  });

  test('sessietypes in canonRegister zijn precies de switchsleutels van de planner', () => {
    assert.deepStrictEqual([...WORKOUT_SPORTS.fiets.sessietypes].sort(), switchKeys('buildSessionBlocks'));
    assert.deepStrictEqual([...WORKOUT_SPORTS.loop.sessietypes].sort(), switchKeys('buildRunSessionBlocks'));
  });

  test('elk fietssessietype heeft minstens één actieve workout', () => {
    const covered = new Set(fiets.map(w => w.sessietype));
    for (const t of WORKOUT_SPORTS.fiets.sessietypes) assert.ok(covered.has(t), `geen workout voor ${t}`);
  });
});

// WB1-formats: vrije schaal (schaal.max null) en, bij lange_tempo en opener,
// de vaste staart of herhalingen van de switch. WB3-formats met een vast
// aantal herhalingen bouwen bewust iets anders dan de switch.
const WB1_IDS = ['F-HER-Z1', 'F-DUU-Z2', 'F-TEM-18', 'F-SS-15', 'F-DRE-12', 'F-VO2-4', 'F-ANA-1', 'F-OU-2-3',
  'F-SUR-4020', 'F-TBL-20', 'F-RSIM-12', 'F-RP-8', 'F-VO2-3015', 'F-LTEM-2x15', 'F-OPN-3x1'];

describe('pariteit met buildSessionBlocks', () => {
  const tssGrid = [15, 30, 45, 60, 80, 100, 130, 160, 220];
  const durGrid = [25, 40, 60, 75, 90, 120, 180, 300];
  const ftps = [280, 190, null];
  test('alle WB1-formats staan nog in de bibliotheek', () => {
    assert.deepStrictEqual(WB1_IDS.filter(id => !fiets.some(w => w.id === id)), []);
  });
  for (const w of fiets.filter(x => WB1_IDS.includes(x.id))) {
    test(`${w.id} (${w.sessietype}) bouwt dezelfde blokken als de switch`, () => {
      for (const ftp of ftps) for (const tss of tssGrid) for (const dur of durGrid) {
        const zones = zoneWatts(ftp);
        assert.deepStrictEqual(
          buildBlocksFromWorkout(w, tss, dur, zones),
          buildSessionBlocks(w.sessietype, tss, dur, zones),
          `ftp ${ftp}, tss ${tss}, duur ${dur}`);
      }
    });
  }
});

describe('toetsing vangt fouten', () => {
  const base = fiets.find(w => w.id === 'F-DRE-12');
  const check = mutate => {
    const w = JSON.parse(JSON.stringify(base));
    mutate(w);
    const r = { ...reg, workouts: [{ ...w, _sport: 'fiets', _bestand: 'workouts/test.json' }] };
    return validateRegister(r, { codeFiles: [] }).errors.filter(e => e.startsWith('workout'));
  };
  const cases = [
    ['onbekende bron', w => { w.bronnen = ['bestaatniet2099']; }, /bron bestaatniet2099 staat niet in bibliografie/],
    ['onbekende regel', w => { w.regels = ['PER-99']; }, /regel PER-99 staat niet in het register/],
    ['bewijs zonder bron', w => { w.bewijs = 'bewijs'; w.bronnen = []; }, /vereist minstens één bron/],
    ['bewijs op coachingpraktijk', w => { w.bewijs = 'bewijs'; w.bronnen = ['allen2019']; }, /wetenschappelijke bron/],
    ['plafond onder de werkzone', w => { w.min_plafond = 3; }, /lager dan de hoogste werkzone Z4/],
    ['onbekend sessietype', w => { w.sessietype = 'sprintjes'; }, /onbekend sessietype/],
    ['niveau buiten 1-10', w => { w.niveau = 11; }, /niveau moet/],
    ['verkeerde prefix', w => { w.id = 'L-DRE-12'; }, /prefix L hoort niet bij sport fiets/],
    ['onbekende omgeving', w => { w.omgeving = ['zolder']; }, /omgeving: onbekende waarde zolder/],
    ['onbekende fase', w => { w.fasen = ['offseason']; }, /fasen: onbekende waarde offseason/],
    ['tikfout in veldnaam', w => { w.bronen = []; }, /onbekend veld bronen/],
    ['werkblok zonder duur', w => { delete w.structuur.werk.duur_min; }, /structuur.werk: duur_min/],
    ['schaal max onder min', w => { w.schaal = { knop: 'herhalingen', min: 3, max: 2 }; }, /schaal.max/],
  ];
  for (const [naam, mutate, re] of cases) {
    test(naam, () => {
      const errs = check(mutate);
      assert.ok(errs.some(e => re.test(e)), `verwacht ${re}, kreeg ${JSON.stringify(errs)}`);
    });
  }
  test('ongewijzigde workout geeft geen fouten', () => assert.deepStrictEqual(check(() => {}), []));
  test('dubbel ID', () => {
    const r = { ...reg, workouts: [base, base].map(w => ({ ...w, _sport: 'fiets', _bestand: 'workouts/t.json' })) };
    assert.ok(validateRegister(r, { codeFiles: [] }).errors.some(e => /meer dan één keer/.test(e)));
  });
});

describe('WB2: selectWorkout kiest het format', () => {
  const { selectWorkout, workoutMinDuration, solveWeek, buildSession } = require('../planner');
  const { deriveEventProfile, eventProfileForWeek } = require('../engine');
  const { slot, mesoRow, planParams } = require('./helpers');
  const zones = zoneWatts(250);
  const ctx = o => ({ phase: 'build', profile: 'geen', level: 'intermediate', maxZone: 5, maxDur: 120, targetTSS: 80, zones, ...o });

  test('elk sessietype krijgt in elke fase een format dat bij de fase en omgeving past', () => {
    for (const type of WORKOUT_SPORTS.fiets.sessietypes) {
      for (const phase of ['base', 'build', 'peak', 'taper', 'race_week']) {
        for (const environment of ['buiten', 'binnen']) {
          const own = fiets.filter(w => w.sessietype === type && (w.fasen === 'alle' || w.fasen.includes(phase)));
          const r = selectWorkout('fiets', type, ctx({ phase, environment, maxDur: 300, targetTSS: 150 }));
          if (!own.length) { assert.strictEqual(r.reason, 'fase of profiel', `${type} ${phase}`); continue; }
          if (!own.some(w => w.omgeving.includes(environment))) { assert.strictEqual(r.reason, 'omgeving', `${type} ${phase} ${environment}`); continue; }
          assert.ok(r.workout, `${type} ${phase} ${environment}: ${r.reason}`);
          assert.ok(own.some(w => w.id === r.workout.id) && r.workout.omgeving.includes(environment));
        }
      }
    }
  });

  test('dagplafond en slotduur sluiten een format uit', () => {
    const taper = o => ctx({ phase: 'taper', ...o });
    assert.strictEqual(selectWorkout('fiets', 'threshold', taper({ maxZone: 3 })).reason, 'dagplafond');
    const drempel = fiets.find(w => w.id === 'F-DRE-12');
    assert.strictEqual(workoutMinDuration(drempel), 12 + 8 + 12 + 5);
    assert.strictEqual(selectWorkout('fiets', 'threshold', taper({ maxDur: 36 })).reason, 'slotduur');
    assert.strictEqual(selectWorkout('fiets', 'threshold', taper({ maxDur: 37 })).workout.id, 'F-DRE-12');
    assert.strictEqual(selectWorkout('fiets', 'onbekend', ctx()).reason, 'geen format voor dit sessietype');
    // WB3: 3 x 10 mag één herhaling laten vallen (2 x 15 min past nog); een
    // format van twee herhalingen niet, anders zakt 2 x 20 naar 20 min drempel.
    assert.strictEqual(workoutMinDuration(fiets.find(w => w.id === 'F-DRE-3x10')), 12 + 8 + 2 * 15);
    assert.strictEqual(workoutMinDuration(fiets.find(w => w.id === 'F-DRE-2x20')), 12 + 8 + 2 * 25);
    assert.strictEqual(selectWorkout('fiets', 'threshold', ctx({ maxDur: 49 })).reason, 'slotduur');
    assert.strictEqual(selectWorkout('fiets', 'threshold', ctx({ maxDur: 50 })).workout.id, 'F-DRE-3x10');
  });

  // Synthetische familie: drie drempelformats op niveau 3, 5 en 7, plus een
  // tweede familie op niveau 5 die alleen binnen kan.
  const fam = (id, niveau, familie = 'drempel_lang', extra = {}) => {
    const w = JSON.parse(JSON.stringify(fiets.find(x => x.id === 'F-DRE-12')));
    return { ...w, id, niveau, familie, fasen: 'alle', ...extra };
  };
  const lib = [fam('A3', 3), fam('A5', 5), fam('A7', 7), fam('B5', 5, 'drempel_kort', { omgeving: ['binnen'] })];

  test('niveau op of net onder het startniveau uit het engine-niveau', () => {
    const pick = level => selectWorkout('fiets', 'threshold', ctx({ library: lib, level })).workout.id;
    assert.strictEqual(pick('novice'), 'A3');
    assert.strictEqual(pick('intermediate'), 'A5');
    assert.strictEqual(pick('advanced'), 'A7');
    assert.strictEqual(pick('elite'), 'A7');
    assert.strictEqual(pick(undefined), 'A5');
    // Alles boven het doelniveau: het laagste.
    assert.strictEqual(selectWorkout('fiets', 'threshold', ctx({ library: [fam('A7', 7)], level: 'novice' })).workout.id, 'A7');
  });

  test('familie van het blok blijft gelijk; buiten wint de buitenfamilie', () => {
    const binnen = selectWorkout('fiets', 'threshold', ctx({ library: lib, environment: 'binnen' })).workout;
    assert.strictEqual(binnen.familie, 'drempel_kort');
    for (const targetTSS of [40, 80, 140]) {
      assert.strictEqual(selectWorkout('fiets', 'threshold', ctx({ library: lib, targetTSS })).workout.familie, 'drempel_lang');
    }
  });

  test('fase- en profielfilter', () => {
    const l = [fam('P', 5, 'drempel_lang', { fasen: ['peak'], profielen: ['threshold_steady'] })];
    assert.strictEqual(selectWorkout('fiets', 'threshold', ctx({ library: l })).reason, 'fase of profiel');
    assert.strictEqual(selectWorkout('fiets', 'threshold', ctx({ library: l, phase: 'peak', profile: 'threshold_steady' })).workout.id, 'P');
  });

  test('WB3: het niveau kiest het format binnen de familie', () => {
    const pick = (type, level, o) => selectWorkout('fiets', type, ctx({ level, maxDur: 300, targetTSS: 200, ...o })).workout.id;
    assert.strictEqual(pick('threshold', 'novice'), 'F-DRE-3x10');
    assert.strictEqual(pick('threshold', 'intermediate'), 'F-DRE-2x20');
    assert.strictEqual(pick('threshold', 'advanced'), 'F-DRE-2x25');
    assert.strictEqual(pick('threshold', 'elite'), 'F-DRE-3x20');
    assert.strictEqual(pick('vo2max', 'elite'), 'F-VO2-4x8');
    assert.strictEqual(pick('race_pace', 'intermediate', { phase: 'peak' }), 'F-RP-8x4');
    // Over-unders en 30/15: buiten de buitenfamilie, binnen de korte wissels.
    assert.strictEqual(pick('over_under', 'intermediate'), 'F-OU-2-6x3');
    assert.strictEqual(pick('over_under', 'intermediate', { environment: 'binnen' }), 'F-OU-2-3x6');
    assert.strictEqual(pick('vo2max_30_15', 'advanced', { phase: 'peak' }), 'F-4020-3x10');
    assert.strictEqual(pick('vo2max_30_15', 'advanced', { phase: 'peak', environment: 'binnen' }), 'F-3015-3x13');
    // Progressie per energiesysteem wint van het startniveau.
    assert.strictEqual(pick('threshold', 'novice', { progression: { drempel: { niveau: 6 } } }), 'F-DRE-3x15');
  });

  test('WB3: de doel-TSS van de dag begrenst het niveau (tolerantie 10%)', () => {
    const pick = targetTSS => {
      const r = selectWorkout('fiets', 'threshold', ctx({ targetTSS, maxDur: 120 }));
      return r.workout ? r.workout.id : r.reason;
    };
    assert.strictEqual(pick(90), 'F-DRE-2x20');   // niveau 5 past
    assert.strictEqual(pick(75), 'F-DRE-3x12');   // 2 x 20 te zwaar: niveau 4
    assert.strictEqual(pick(30), 'doel-TSS');     // zelfs 2 x 10 te zwaar: switch
    // Vrije schaal valt nooit af op de tolerantie.
    assert.strictEqual(selectWorkout('fiets', 'endurance', ctx({ targetTSS: 5 })).workout.id, 'F-DUU-Z2');
    assert.strictEqual(selectWorkout('fiets', 'threshold', ctx({ phase: 'taper', targetTSS: 30 })).workout.id, 'F-DRE-12');
  });

  test('WB3: vaste formats houden zich aan schaal.min en schaal.max', () => {
    for (const w of fiets.filter(x => !WB1_IDS.includes(x.id) && x.schaal.knop === 'herhalingen')) {
      const reps = (tss, dur) => buildBlocksFromWorkout(w, tss, dur, zones).find(b => b.herhalingen).herhalingen;
      assert.strictEqual(reps(1000, 600), w.schaal.max, `${w.id} bij veel TSS`);
      assert.strictEqual(reps(1, 600), w.schaal.min, `${w.id} bij weinig TSS`);
      assert.ok(w.schaal.max - w.schaal.min <= 1, `${w.id}: hoogstens één herhaling speling`);
      if (w.schaal.max <= 2) assert.strictEqual(w.schaal.min, w.schaal.max, `${w.id}: twee herhalingen staan vast`);
      assert.match(w.naam, new RegExp(`${w.schaal.max}`), `${w.id}: naam noemt het aantal herhalingen`);
    }
  });

  test('WB3: binnen een familie heeft elk vast format een eigen niveau', () => {
    const seen = new Map();
    for (const w of fiets.filter(x => !WB1_IDS.includes(x.id))) {
      const key = `${w.familie}:${w.niveau}`;
      assert.ok(!seen.has(key), `${w.id} en ${seen.get(key)} delen ${key}`);
      seen.set(key, w.id);
    }
  });

  test('WB3: bewijslabels van de gecontroleerde studies', () => {
    const lab = id => { const w = fiets.find(x => x.id === id); return `${w.bewijs}:${w.bronnen.join(',')}`; };
    assert.strictEqual(lab('F-VO2-4x8'), 'bewijs:seiler2013');
    assert.strictEqual(lab('F-RP-8x4'), 'bewijs:stepto1999');
    assert.strictEqual(lab('F-3015-3x13'), 'bewijs:ronnestad2015,ronnestad2020');
    assert.strictEqual(lab('F-VO2-4x4'), 'afleiding:helgerud2007,wen2019');
    assert.strictEqual(lab('F-RP-8'), 'afleiding:stepto1999,laursen2002');
  });

  test('buildSession met workout: blokken gelijk aan de switch, workout op de sessie', () => {
    const w = fiets.find(x => x.id === 'F-SS-15');
    const a = buildSession('2026-07-14', 'sweetspot', 70, 90, 250, w);
    const b = buildSession('2026-07-14', 'sweetspot', 70, 90, 250);
    assert.deepStrictEqual(a.blokken, b.blokken);
    assert.deepStrictEqual(a.workout, { id: 'F-SS-15', naam: 'Sweet spot 15 min', familie: 'sweetspot', niveau: 6, energiesysteem: 'sweetspot' });
    assert.strictEqual(b.workout, undefined);
  });

  test('solveWeek: TT-piek buiten krijgt 40/20 in plaats van de binnenformat 30/15 (WB3)', () => {
    const ep = eventProfileForWeek(deriveEventProfile({ sport: 'cycling', duration_min: 60, elevation_m: 0, effort_pattern: 'steady' }), 'peak', false, 'moderate');
    const meso = mesoRow({ dominant_type: 'event', dominant_modality: 'cycling', strength_sessions: 0, running_minutes_cap: 0,
      endurance_tss_target: 700, event_profile: ep, level: 'intermediate' });
    const slots = ['2026-07-14', '2026-07-16', '2026-07-18', '2026-07-19'].map(date => slot({ date, minutes: 90 }));
    const res = solveWeek(meso, slots, { ftp: 250, thresholdPace: 300, runBaseline: null, runAcwr: null, lastWeekRunMinutes: 0 },
      [], planParams(), Date.UTC(2026, 6, 13));
    const bikes = Object.values(res.sessions).flat().filter(s => s.type === 'cycling');
    const t3015 = bikes.find(s => s.sessionType === 'vo2max_30_15');
    assert.ok(t3015, `geen 30/15 gepland: ${bikes.map(s => s.sessionType)}`);
    // Tot WB3 viel dit sessietype buiten terug op de switch (30/15 binnen);
    // nu kiest de selectie de buitenfamilie 40/20.
    assert.strictEqual(t3015.workout && t3015.workout.familie, 'vo2max_40_20');
    assert.ok(!res.diagnostics.constraints.some(c => c.kind === 'library_no_fit' && c.date === t3015.date));
    for (const s of bikes) assert.ok(s.workout, `${s.sessionType} zonder workout`);
  });
});
