'use strict';
// Voortgang-coachkaart (AI4): laatste 90 dagen tegenover de 90 daarvoor,
// alleen verschillen, geen absolute waarden die al op de pagina staan.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../engine');
const ai = require('../aiBlock');

const TODAY = new Date().toISOString().slice(0, 10);
const ago = n => new Date(Date.parse(TODAY + 'T12:00:00Z') - n * 864e5).toISOString().slice(0, 10);
const mmpArr = (w5, w20) => { const a = new Array(1200).fill(0); a[299] = w5; a[1199] = w20; return a; };
const ride = (daysAgo, id, { np = 200, hr = 140, w5 = 300, w20 = 250, min = 90 } = {}) => ({
  id, type: 'Ride', start_date: ago(daysAgo) + 'T08:00:00Z', moving_time: min * 60,
  average_watts: np, weighted_average_watts: np, average_heartrate: hr, powerSource: 'measured',
  mmp: { v: 2, powerSource: 'measured', mmpArray: mmpArr(w5, w20), date: ago(daysAgo) },
});
const settings = { ftp: 250 };

const acts = [
  // vorige periode (90-179 dagen geleden): lager vermogen, lagere EF
  ride(170, 1, { np: 190, hr: 150, w5: 300, w20: 250 }), ride(150, 2, { np: 190, hr: 150 }), ride(120, 3, { np: 190, hr: 150 }),
  // laatste 90 dagen: hoger vermogen, hogere EF
  ride(80, 4, { np: 210, hr: 140, w5: 330, w20: 260 }), ride(50, 5, { np: 210, hr: 140 }), ride(20, 6, { np: 210, hr: 140 }),
  { id: 7, type: 'Run', start_date: ago(10) + 'T07:00:00Z', moving_time: 3600 },
];
const set = (kg, reps) => ({ weight_kg: kg, reps });
const squat = (daysAgo, kg) => ({ start_time: ago(daysAgo) + 'T17:00:00Z', exercises: [{ title: 'Squat (Barbell)', sets: [set(kg, 5)] }] });
const hevy = [squat(160, 100), squat(130, 100), squat(60, 110), squat(30, 110)];
const weight = { [ago(150)]: 82, [ago(100)]: 82, [ago(60)]: 80, [ago(5)]: 80 };

test('progressComparison: verschillen per kwartaal in procent', () => {
  const r = engine.progressComparison(acts, hevy, weight, settings, TODAY);
  assert.equal(r.recent.van, ago(89));
  assert.equal(r.previous.tot, ago(90));
  assert.equal(r.recent.rittenMetVermogen, 3);
  assert.equal(r.fiets.beste5minVerschilPct, 10);
  assert.equal(r.fiets.beste20minVerschilPct, 4);
  // EF 210/140 = 1,5 tegenover 190/150 = 1,267 → +18,4%
  assert.equal(r.fiets.efVerschilPct, 18.4);
  assert.equal(r.gewichtVerschilKg, -2);
  // e1RM Epley afgerond per sessie: 117 tegenover 128 kg
  assert.deepEqual(r.kracht.map(l => [l.oefening, l.verschilPct]), [['Squat (Barbell)', 9.4]]);
  assert.equal(r.recent.loopUrenPerWeek, 0.1);
});

test('progressComparison: te weinig ritten geeft geen EF-vergelijking', () => {
  const r = engine.progressComparison(acts.slice(3), [], {}, settings, TODAY);
  assert.equal(r.previous.ef, null);
  assert.equal(r.fiets.efVerschilPct, null);
  assert.equal(r.fiets.beste5minVerschilPct, null);
  assert.equal(r.gewichtVerschilKg, null);
  assert.deepEqual(r.kracht, []);
});

test('progressComparison: onbetrouwbaar vermogen telt niet mee', () => {
  const s = { unreliablePowerStart: ago(179), unreliablePowerEnd: ago(90) };
  const r = engine.progressComparison(acts, [], {}, s, TODAY);
  assert.equal(r.previous.rittenMetVermogen, 0);
  assert.equal(r.previous.beste5min, null);
});

test('aiBlock: getal uit de context mag, absolute watt uit de tegels niet', () => {
  const r = engine.progressComparison(acts, hevy, weight, settings, TODAY);
  const context = { verschil: { beste5MinVermogenProcent: r.fiets.beste5minVerschilPct } };
  const raw = JSON.stringify({ kop: 'Je wordt fitter', vergelijking: 'Je beste vijf minuten ligt [[10%]] hoger. Je haalt nu [[330 W]].', advies: 'Houd het volume vast.' });
  const out = ai.processResponse(raw, { context, sections: [{ key: 'vergelijking', label: 'v' }, { key: 'advies', label: 'a' }] });
  assert.equal(out.sections[0].text, 'Je beste vijf minuten ligt [[10%]] hoger.');
});
