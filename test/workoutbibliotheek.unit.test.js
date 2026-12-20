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

describe('pariteit met buildSessionBlocks', () => {
  const tssGrid = [15, 30, 45, 60, 80, 100, 130, 160, 220];
  const durGrid = [25, 40, 60, 75, 90, 120, 180, 300];
  const ftps = [280, 190, null];
  for (const w of fiets) {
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

  test('elk buitengeschikt sessietype krijgt zijn format; binnenformats alleen binnen', () => {
    for (const w of fiets) {
      const buiten = selectWorkout('fiets', w.sessietype, ctx());
      if (w.omgeving.includes('buiten')) assert.strictEqual(buiten.workout && buiten.workout.id, w.id);
      else assert.deepStrictEqual(buiten, { workout: null, reason: 'omgeving' });
      assert.strictEqual(selectWorkout('fiets', w.sessietype, ctx({ environment: 'binnen' })).workout.id, w.id);
    }
  });

  test('dagplafond en slotduur sluiten een format uit', () => {
    assert.strictEqual(selectWorkout('fiets', 'threshold', ctx({ maxZone: 3 })).reason, 'dagplafond');
    const drempel = fiets.find(w => w.id === 'F-DRE-12');
    assert.strictEqual(workoutMinDuration(drempel), 12 + 8 + 12 + 5);
    assert.strictEqual(selectWorkout('fiets', 'threshold', ctx({ maxDur: 36 })).reason, 'slotduur');
    assert.strictEqual(selectWorkout('fiets', 'threshold', ctx({ maxDur: 37 })).workout.id, 'F-DRE-12');
    assert.strictEqual(selectWorkout('fiets', 'onbekend', ctx()).reason, 'geen format voor dit sessietype');
  });

  // Synthetische familie: drie drempelformats op niveau 3, 5 en 7, plus een
  // tweede familie op niveau 5 die alleen binnen kan.
  const fam = (id, niveau, familie = 'drempel_lang', extra = {}) => {
    const w = JSON.parse(JSON.stringify(fiets.find(x => x.id === 'F-DRE-12')));
    return { ...w, id, niveau, familie, ...extra };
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

  test('buildSession met workout: blokken gelijk aan de switch, workout op de sessie', () => {
    const w = fiets.find(x => x.id === 'F-SS-15');
    const a = buildSession('2026-07-14', 'sweetspot', 70, 90, 250, w);
    const b = buildSession('2026-07-14', 'sweetspot', 70, 90, 250);
    assert.deepStrictEqual(a.blokken, b.blokken);
    assert.deepStrictEqual(a.workout, { id: 'F-SS-15', naam: 'Sweet spot 15 min', familie: 'sweetspot', niveau: 6, energiesysteem: 'sweetspot' });
    assert.strictEqual(b.workout, undefined);
  });

  test('solveWeek: binnenformat buiten valt terug op de switch met library_no_fit', () => {
    const ep = eventProfileForWeek(deriveEventProfile({ sport: 'cycling', duration_min: 60, elevation_m: 0, effort_pattern: 'steady' }), 'peak', false, 'moderate');
    const meso = mesoRow({ dominant_type: 'event', dominant_modality: 'cycling', strength_sessions: 0, running_minutes_cap: 0,
      endurance_tss_target: 700, event_profile: ep, level: 'intermediate' });
    const slots = ['2026-07-14', '2026-07-16', '2026-07-18', '2026-07-19'].map(date => slot({ date, minutes: 90 }));
    const res = solveWeek(meso, slots, { ftp: 250, thresholdPace: 300, runBaseline: null, runAcwr: null, lastWeekRunMinutes: 0 },
      [], planParams(), Date.UTC(2026, 6, 13));
    const bikes = Object.values(res.sessions).flat().filter(s => s.type === 'cycling');
    const t3015 = bikes.find(s => s.sessionType === 'vo2max_30_15');
    assert.ok(t3015, `geen 30/15 gepland: ${bikes.map(s => s.sessionType)}`);
    assert.strictEqual(t3015.workout, undefined);
    assert.ok(res.diagnostics.constraints.some(c => c.kind === 'library_no_fit' && c.date === t3015.date && /omgeving/.test(c.detail)));
    for (const s of bikes.filter(x => x !== t3015)) assert.ok(s.workout, `${s.sessionType} zonder workout`);
  });
});
