'use strict';
// Vandaag, tegel Recent: routelijn uit Strava summary_polyline en keuze van de bovenste rijen.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { decodePolyline, routeGeometry, pickLatest } = require('../public/js/last-activity.js');

describe('decodePolyline', () => {
  test('voorbeeld uit de Google-documentatie', () => {
    const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    assert.deepEqual(pts, [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]);
  });
  test('leeg, null en afgebroken string', () => {
    assert.deepEqual(decodePolyline(''), []);
    assert.deepEqual(decodePolyline(null), []);
    assert.deepEqual(decodePolyline('_p~iF~ps|U_ulL'), [[38.5, -120.2]]);
  });
});

describe('routeGeometry', () => {
  test('past binnen het vak met marge en behoudt de verhouding', () => {
    const g = routeGeometry('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 160, 132, 12);
    assert.ok(g.d.startsWith('M'));
    const nums = g.d.slice(1).split(/[ L]/).map(Number);
    for (let i = 0; i < nums.length; i += 2) {
      assert.ok(nums[i] >= 11.9 && nums[i] <= 148.1, 'x binnen marge: ' + nums[i]);
      assert.ok(nums[i + 1] >= 11.9 && nums[i + 1] <= 120.1, 'y binnen marge: ' + nums[i + 1]);
    }
    // noorden boven: het eerste punt (zuidelijkst) ligt onderaan
    assert.ok(g.start[1] > g.end[1]);
  });
  test('geen route bij indoor zonder polyline of één punt', () => {
    assert.equal(routeGeometry('', 160, 132), null);
    assert.equal(routeGeometry(undefined, 160, 132), null);
    assert.equal(routeGeometry('_p~iF~ps|U', 160, 132), null);
  });
});

describe('pickLatest', () => {
  const ride = { kind: 'strava', a: { id: 1 } };
  const run = { kind: 'strava', a: { id: 2 } };
  const gym = { kind: 'gym', w: { id: 'a' } };
  const gym2 = { kind: 'gym', w: { id: 'b' } };
  test('rit of loop als laatste: één grote rij, twee compact', () => {
    assert.deepEqual(pickLatest([ride, gym, run, gym2]), { featured: [ride], compact: [gym, run] });
  });
  test('kracht als laatste: laatste rit/loop én de workout groot, niets dubbel', () => {
    const r = pickLatest([gym, gym2, run, ride]);
    assert.deepEqual(r.featured, [run, gym]);
    assert.deepEqual(r.compact, [gym2, ride]);
  });
  test('alleen kracht', () => {
    assert.deepEqual(pickLatest([gym, gym2]), { featured: [gym], compact: [gym2] });
  });
  test('leeg', () => {
    assert.deepEqual(pickLatest([]), { featured: [], compact: [] });
  });
});
