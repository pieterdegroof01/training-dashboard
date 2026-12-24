'use strict';
// HC-2: computeCalibrationFactor (suffer_score -> TSS voor ritten zonder vermogen)
// ijkt alleen op ritten met een echte vermogensmeter en rekent TSS per ijkrit
// met de FTP die op de ritdatum gold (ftpForDate), niet met één globale FTP.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { computeCalibrationFactor, ftpForDate } = require('../engine');

// Buiten het standaard onbetrouwbare-vermogensvenster (2020).
const SETTINGS = { ftp: 280, unreliablePowerStart: '2020-01-01', unreliablePowerEnd: '2020-12-31' };

function ride(date, np, suffer, extra = {}) {
  return {
    id: Math.floor(Math.random() * 1e9), type: 'Ride', name: 'rit', start_date: `${date}T08:00:00Z`,
    moving_time: 3600, average_watts: np, weighted_average_watts: np, suffer_score: suffer,
    powerSource: 'measured', device_watts: true,
    mmp: { powerSource: extra.powerSource || 'measured', mmpArray: Array(1200).fill(np) }, ...extra,
  };
}

// Elke rit in zijn eigen 60-dagenvenster: rollingFtp ankert dan op die rit zelf
// (afgerond beste 20 min x 0,95, hier gelijk aan de NP), dus IF ~ 1/0,95.
const tssSelf = np => (np / Math.round(np * 0.95)) ** 2 * 100;

describe('computeCalibrationFactor: alleen gemeten vermogen', () => {
  test('geschatte ritten tellen niet mee', () => {
    const acts = [
      ride('2022-01-10', 250, 50), ride('2022-04-10', 250, 50), ride('2022-07-10', 250, 50),
      ...[1, 2, 3, 4, 5, 6].map(i => ride(`2022-0${i}-20`, 150, 100, { powerSource: 'estimated', device_watts: false })),
    ];
    const r = computeCalibrationFactor(acts, SETTINGS);
    assert.equal(r.count, 3);
    assert.equal(r.factor, +(tssSelf(250) / 50).toFixed(3));
  });

  test('onbekende bron (unknown) telt niet mee', () => {
    const acts = [1, 2, 3, 4].map(i => ride(`2022-0${i}-10`, 250, 50, { powerSource: 'unknown', device_watts: undefined }));
    const r = computeCalibrationFactor(acts, SETTINGS);
    assert.deepStrictEqual(r, { factor: 1.0, count: 0, reliable: false });
  });

  test('device_watts:true zonder powerSource telt als gemeten', () => {
    const acts = [ride('2022-01-10', 250, 50), ride('2022-04-10', 250, 50), ride('2022-07-10', 250, 50)]
      .map(a => { delete a.powerSource; return a; });
    assert.equal(computeCalibrationFactor(acts, SETTINGS).count, 3);
  });

  test('onder 3 gemeten ritten standaard 1,0, ook met veel geschatte ritten', () => {
    const acts = [
      ride('2022-01-10', 250, 50), ride('2022-04-10', 250, 50),
      ...[1, 2, 3, 4, 5].map(i => ride(`2022-0${i}-20`, 200, 60, { powerSource: 'estimated', device_watts: false })),
    ];
    assert.deepStrictEqual(computeCalibrationFactor(acts, SETTINGS), { factor: 1.0, count: 2, reliable: false });
  });

  test('ritten in het onbetrouwbare-vermogensvenster tellen niet mee', () => {
    const acts = [ride('2020-02-10', 250, 50), ride('2020-05-10', 250, 50), ride('2020-08-10', 250, 50)];
    assert.equal(computeCalibrationFactor(acts, SETTINGS).count, 0);
  });
});

describe('computeCalibrationFactor: FTP op ritdatum', () => {
  // Drie ritten met verschillende NP, elk in een eigen venster. Met een globale
  // FTP van 280 W zou de mediaan (250/280)^2 x 100 / 50 = 1,594 zijn; met de FTP
  // op ritdatum heeft elke rit IF 1/0,95 en is elke ratio gelijk.
  const acts = [ride('2022-01-10', 200, 50), ride('2022-04-10', 250, 50), ride('2022-07-10', 300, 50)];

  test('gebruikt ftpForDate per rit', () => {
    for (const a of acts) {
      const d = a.start_date.slice(0, 10);
      assert.equal(ftpForDate(acts, SETTINGS, d, 60), Math.round(a.weighted_average_watts * 0.95));
    }
    const r = computeCalibrationFactor(acts, SETTINGS);
    const expected = acts.map(a => {
      const ftp = Math.round(a.weighted_average_watts * 0.95);
      return (a.weighted_average_watts / ftp) ** 2 * 100 / 50;
    }).sort((x, y) => x - y)[1];
    assert.equal(r.factor, +expected.toFixed(3));
    assert.notEqual(r.factor, +((250 / 280) ** 2 * 100 / 50).toFixed(3));
  });

  test('globale settings.ftp verandert de factor niet als er een FTP op ritdatum is', () => {
    const a = computeCalibrationFactor(acts, { ...SETTINGS, ftp: 200 });
    const b = computeCalibrationFactor(acts, { ...SETTINGS, ftp: 350 });
    assert.equal(a.factor, b.factor);
  });

  test('een latere FTP-stijging verandert oudere ijkritten niet', () => {
    const before = computeCalibrationFactor(acts, SETTINGS);
    // Sterke rit ruim na het venster van de laatste ijkrit (geen suffer score).
    const later = [...acts, ride('2023-06-01', 380, 0)];
    assert.equal(computeCalibrationFactor(later, SETTINGS).factor, before.factor);
  });
});
