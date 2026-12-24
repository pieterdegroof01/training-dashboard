'use strict';
// Domein FIE van het regelregister (docs/canon/regels/FIE.json). Alle regels
// dragen engine_volgt: tot CAN13a ze in de planner zet, toetst deze test de
// onderlinge samenhang en de rekenvoorbeelden uit de toelichtingen.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const CANON = require('../canonConstants.generated');
const engine = require('../engine');

const R = CANON.CANON_REGELS;
const par = (id, naam) => R[id].parameters[naam].waarde;
const som = a => a.reduce((x, y) => x + y, 0);

// FIE-06: de langste rit na één stap.
const volgendeRit = min => Math.min(min + par('FIE-06', 'rideLongMaxStepMinutes'), min * (1 + par('FIE-06', 'rideLongMaxStepFraction')));

test('FIE-01 en FIE-11: beginner en herstarter sluiten op elkaar aan', () => {
  assert.ok(par('FIE-11', 'rideRestartGapDays') < par('FIE-01', 'rideNoviceWindowDays'));
  assert.ok(par('FIE-11', 'rideRestartGapDays') < par('FIE-11', 'rideRestartLongGapDays'));
  assert.ok(par('FIE-11', 'rideRestartLongFraction') < par('FIE-11', 'rideRestartFraction'));
});

test('FIE-02: het beginschema groeit geleidelijk van 90 naar 180 minuten', () => {
  const p = par('FIE-02', 'rideNoviceProgram');
  assert.equal(p.length, 8);
  assert.equal(som(p[0]), 90);
  assert.equal(som(p.at(-1)), 180);
  p.forEach((week, i) => {
    assert.equal(week.length, par('FIE-09', 'rideDaysAdvised'));
    assert.equal(Math.max(...week), week.at(-1), `week ${i + 1}: lange rit als laatste`);
    assert.ok(week.at(-1) <= som(week) * par('FIE-09', 'rideFewDaysLongShare'), `week ${i + 1}: lange rit hoogstens de helft`);
    if (!i) return;
    assert.ok(som(week) > som(p[i - 1]), `week ${i + 1}: groeit`);
    assert.ok(som(week) - som(p[i - 1]) <= par('FIE-05', 'rideWeekGrowthMinMinutes'), `week ${i + 1}: weekstap`);
    assert.ok(week.at(-1) <= volgendeRit(p[i - 1].at(-1)), `week ${i + 1}: stap van de lange rit`);
  });
  assert.ok(par('FIE-02', 'rideNoviceFitStartWeek') <= p.length);
});

test('FIE-03: rustig op gevoel past bij de verwachte RPE van een duurrit (PER-28)', () => {
  assert.ok(par('FIE-03', 'rideEasyRpeMax') >= CANON.EXPECTED_RPE.duur);
  assert.ok(par('FIE-03', 'rideEasyRpeMax') < par('FIE-07', 'rideFirstIntervalRpe'));
});

test('FIE-04: 20-minutenfactor en venster zijn die van de engine', () => {
  const rit = dagen => ({
    id: 1, name: 'test', type: 'Ride', powerSource: 'measured', average_watts: 200, moving_time: 3600,
    start_date: new Date(Date.UTC(2026, 0, 31) - dagen * 86400000).toISOString(),
    mmp: { powerSource: 'measured', mmpArray: Array(1200).fill(200) },
  });
  const ftp = dagen => engine.rollingFtp([rit(dagen)], {}, '2026-01-31')?.ftp ?? null;
  assert.equal(ftp(par('FIE-04', 'rideFtpWindowDays') - 1), Math.round(200 * par('FIE-04', 'rideFtp20minFactor')));
  assert.equal(ftp(par('FIE-04', 'rideFtpWindowDays') + 2), null);
  assert.ok(par('FIE-04', 'rideFtpMaxAgeDays') >= par('FIE-04', 'rideFtpWindowDays'));
});

test('FIE-05: 60 minuten wordt 90, en het venster is een blok van belasting en herstel', () => {
  const plafond = ref => Math.max(ref * par('FIE-05', 'rideWeekGrowth'), ref + par('FIE-05', 'rideWeekGrowthMinMinutes'));
  assert.equal(plafond(60), 90);
  assert.equal(Math.round(plafond(300)), 345);
  assert.equal(par('FIE-05', 'rideGrowthReferenceWeeks'), par('PER-02', 'loadWeeksBeforeRecovery') + 1);
});

test('FIE-06: van 60 minuten naar 90, 120 en 150', () => {
  assert.deepEqual([60, 90, 120].map(volgendeRit), [90, 120, 150]);
  assert.equal(volgendeRit(30), 45);
});

test('FIE-07: het eerste blok past in een korte rit van de week waarin het mag', () => {
  const f = par('FIE-07', 'rideFirstInterval');
  const duur = n => f.warmupMin + n * f.werkMin + (n - 1) * f.herstelMin + f.cooldownMin;
  assert.equal(duur(f.herhalingen), 40);
  const week = par('FIE-02', 'rideNoviceProgram')[par('FIE-07', 'rideFirstIntervalAfterWeeks')];
  assert.ok(Math.min(...week) >= duur(f.herhalingen));
  assert.equal(duur(f.maxHerhalingen), 60);
});

test('FIE-08: wie het beginschema afmaakt haalt de drempel voor wattsessies', () => {
  const laatste = par('FIE-02', 'rideNoviceProgram').slice(-par('FIE-08', 'rideQualityWindowWeeks'));
  assert.ok(som(laatste.map(som)) / laatste.length >= par('FIE-08', 'rideQualityMinWeekMinutes'));
  assert.ok(par('FIE-09', 'rideDaysAdvised') >= par('FIE-08', 'rideQualityMinRides'));
});

test('FIE-09, FIE-13 en FIE-14: adviezen hebben een melding en blokkeren niets', () => {
  for (const id of ['FIE-09', 'FIE-13', 'FIE-14']) {
    assert.equal(R[id].sterkte, 'advies');
    assert.ok(R[id].atleetmelding.tekst);
  }
});

test('FIE-10: 1 keer 60 minuten met drie ritdagen wordt 60 + 30 + 30', () => {
  const extra = Math.max(par('FIE-10', 'rideExtraDayMinMinutes'), 60 * par('FIE-10', 'rideExtraDayFraction'));
  assert.equal(60 + par('FIE-10', 'rideExtraDaysLowVolume') * extra, 120);
  assert.ok(120 <= par('FIE-10', 'rideLowVolumeMinutes'));
});

test('FIE-12: weken tot het doel volgen uit de stap per rit, blokweek en minimum', () => {
  const blok = par('PER-02', 'loadWeeksBeforeRecovery');
  const weken = (km, langste) => {
    const doel = km / par('FIE-12', 'rideDefaultSpeedKmh') * 60 * par('FIE-12', 'rideGoalLongFraction');
    let n = 0;
    for (let m = langste; m < doel; m = volgendeRit(m)) n++;
    return n + Math.max(0, Math.floor((n - 1) / blok)) + 2;
  };
  const min = par('FIE-12', 'rideGoalMinWeeks'), schema = par('FIE-02', 'rideNoviceProgram');
  const eind = schema.at(-1).at(-1);
  const plan = km => Math.max(min[`gran_fondo_${km}`], weken(km, 60));
  const beginner = km => Math.max(min[`gran_fondo_${km}`], schema.length + weken(km, eind));
  assert.deepEqual([75, 100, 150].map(plan), [8, 10, 13]);
  assert.deepEqual([75, 100, 150].map(beginner), [13, 15, 20]);
});

test('FIE: regels die de code nog niet volgt wijzen naar een open PROGRESS-item', () => {
  const progress = fs.readFileSync(path.join(__dirname, '..', 'PROGRESS.md'), 'utf8');
  for (const [id, r] of Object.entries(R)) {
    if (id.startsWith('FIE-') && r.engine_volgt) assert.match(progress, new RegExp(`^- \\[[ ~!]\\] ${r.engine_volgt} `, 'm'), id);
  }
});
