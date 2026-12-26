'use strict';
// Domein PLA van het regelregister (docs/canon/regels/PLA.json): één plan tot
// het doel. Hier de samenhang met de regels eromheen; het gedrag van PLA-01 tot
// en met PLA-03 staat in plantotdoel.unit.test.js, dat van PLA-04 tot en met PLA-09
// in planbijsturen.unit.test.js en goalplan.unit.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const CANON = require('../canonConstants.generated');

const R = CANON.CANON_REGELS;
const par = (id, naam) => R[id].parameters[naam].waarde;

test('PLA: geen enkele regel is hard, elk getal heeft een constante', () => {
  const ids = Object.keys(R).filter(id => id.startsWith('PLA-'));
  assert.equal(ids.length, 9);
  for (const id of ids) {
    assert.equal(R[id].sterkte, 'standaard', id);
    assert.equal(R[id].engine_volgt, undefined, id);
    for (const p of Object.values(R[id].parameters)) assert.deepEqual(CANON[p.constante], p.waarde, id);
  }
});

test('PLA-01, PLA-07, PLA-08 en PLA-09: principes zonder eigen dagen of minuten', () => {
  for (const id of ['PLA-01', 'PLA-08', 'PLA-09']) assert.deepEqual(R[id].parameters, {}, id);
  assert.equal(par('PLA-07', 'planFixedWeeks'), 2);
});

test('PLA-02 en PLA-03: na een doel is de terugval in één belastingsweek ingehaald', () => {
  assert.ok(par('PLA-02', 'planRestartStepsBack') <= par('PLA-03', 'planStepMaxPerWeek'));
  // Hard werk blijft hoogstens de helft van de fietsweek, net als de lange rit (FIE-09).
  assert.ok(par('PLA-03', 'hardSessionsMaxWeekShare') <= par('FIE-09', 'rideFewDaysLongShare'));
});

test('PLA-04: een ruil raakt hoogstens twee dagen', () => {
  assert.equal(par('PLA-04', 'missedSessionMaxDaysChanged'), 2);
});

test('PLA-05: de gemiste week sluit aan op de herstartregels en is milder', () => {
  const dagen = par('PLA-05', 'missedWeekMinDays');
  assert.ok(dagen < par('PER-28', 'progressionDetrainDays'));
  assert.ok(dagen < par('FIE-11', 'rideRestartGapDays') && dagen < par('LOP-16', 'runRestartGapDays'));
  const lang = par('PLA-05', 'missedWeekLongFactor');
  assert.ok(lang > par('FIE-11', 'rideRestartFraction') && lang > par('LOP-16', 'runRestartFraction'));
});

test('PLA-06: één slechte dag vervroegt nooit een herstelweek', () => {
  assert.ok(par('PLA-06', 'poorRecoveryDays') > 1);
  assert.ok(par('PLA-06', 'poorRecoveryDays') < par('PLA-06', 'poorRecoveryWindowDays'));
});
