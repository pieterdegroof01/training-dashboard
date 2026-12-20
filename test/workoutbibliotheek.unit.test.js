'use strict';
// WB1 workoutbibliotheek (docs/canon/workouts/): toetsing in canonRegister.js en
// pariteit met de huidige switch. Zolang de selectie (WB2) er niet is, moet elke
// workout in fiets.json exact de blokken opleveren die buildSessionBlocks nu voor
// zijn sessietype bouwt, over een raster van doel-TSS, slotduur en FTP.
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
