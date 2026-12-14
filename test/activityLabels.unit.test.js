'use strict';
// Labelmapping van de activiteit-detailpagina: belastingbron, vermogensbron en
// compliance-drempels. labels.js is ESM (Vite-subapp), dus dynamic import.

const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

let L;
before(async () => {
  L = await import(pathToFileURL(path.join(__dirname, '..', 'activity-detail', 'src', 'labels.js')).href);
});

describe('loadLabel', () => {
  test('gemeten vermogen heet TSS zonder flag', () => {
    assert.deepEqual(L.loadLabel('power'), { l: 'TSS', flag: null });
  });
  test('onbevestigd vermogen krijgt flag', () => {
    assert.deepEqual(L.loadLabel('power_unverified'), { l: 'TSS', flag: 'onbevestigd' });
  });
  test('hartslagbron heet hrTSS', () => {
    assert.equal(L.loadLabel('hr').l, 'hrTSS');
  });
  test('fallback is een schatting en heet geen TSS', () => {
    assert.deepEqual(L.loadLabel('fallback'), { l: 'Belasting', flag: 'schatting' });
  });
});

describe('powerFlag', () => {
  test('gemeten: geen flag', () => assert.equal(L.powerFlag('measured'), null));
  test('geschat: Strava-schatting', () => assert.equal(L.powerFlag('estimated'), 'Strava-schatting'));
  test('onbekend', () => assert.equal(L.powerFlag('unknown'), 'bron onbekend'));
});

describe('complianceFromScore', () => {
  test('geen score geeft null', () => assert.equal(L.complianceFromScore(null), null));
  test('8 en hoger: volgens plan', () => assert.equal(L.complianceFromScore(8).tone, 'ok'));
  test('5 tot 8: deels', () => assert.equal(L.complianceFromScore(7.9).tone, 'warn'));
  test('onder 5: afwijking', () => assert.equal(L.complianceFromScore(4.9).tone, 'bad'));
});
