'use strict';
// Week-tab (M3): compliance per sessie volgens de TrainingPeaks-banden.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { sessionCompliance, COMPLIANCE_TSS_BANDS } = require('../public/js/compliance.js');

const done = (targetTSS, actualTSS) => ({ type: 'cycling', targetTSS, actualTSS, completionScore: 8, matchedActivityId: 1 });

describe('sessionCompliance', () => {
  test('banden zijn 20% en 50%', () => {
    assert.deepEqual({ ...COMPLIANCE_TSS_BANDS }, { ok: 0.20, warn: 0.50 });
  });
  test('binnen 20% is op plan, ook precies op de grens', () => {
    assert.equal(sessionCompliance(done(100, 100)).tone, 'ok');
    assert.equal(sessionCompliance(done(100, 80)).tone, 'ok');
    assert.equal(sessionCompliance(done(100, 120)).tone, 'ok');
  });
  test('21 tot 50% is een afwijking, in beide richtingen', () => {
    assert.equal(sessionCompliance(done(100, 79)).tone, 'warn');
    assert.equal(sessionCompliance(done(100, 150)).tone, 'warn');
    assert.equal(sessionCompliance(done(100, 50)).tone, 'warn');
  });
  test('meer dan 50% is rood', () => {
    assert.equal(sessionCompliance(done(100, 49)).tone, 'bad');
    assert.equal(sessionCompliance(done(100, 151)).tone, 'bad');
  });
  test('ratio is gedaan gedeeld door gepland', () => {
    assert.equal(sessionCompliance(done(80, 60)).ratio, 0.75);
  });
  test('gemist is rood, ook zonder TSS', () => {
    assert.equal(sessionCompliance({ type: 'gym', split: 'legs', missed: true }).tone, 'bad');
  });
  test('kracht zonder TSS-kanaal is gedaan zodra hij gematcht is', () => {
    assert.deepEqual(sessionCompliance({ type: 'gym', split: 'push', completionScore: 7, matchedWorkoutId: 'x' }), { tone: 'ok', ratio: null });
  });
  test('nog niet uitgevoerd is gepland, ongepland is extra, rust telt niet', () => {
    assert.equal(sessionCompliance({ type: 'cycling', targetTSS: 60 }).tone, 'plan');
    assert.equal(sessionCompliance({ type: 'cycling', unplanned: true, actualTSS: 40 }).tone, 'extra');
    assert.equal(sessionCompliance({ type: 'rest' }).tone, 'rest');
  });
});
