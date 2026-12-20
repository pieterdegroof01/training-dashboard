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
  const B = it => ({ it, big: true }), C = it => ({ it, big: false });
  test('rit of loop als laatste: één grote rij, twee compact', () => {
    assert.deepEqual(pickLatest([ride, gym, run, gym2]), [B(ride), C(gym), C(run)]);
  });
  test('kracht als laatste: nieuwste bovenaan, rit/loop groot op zijn eigen plek', () => {
    assert.deepEqual(pickLatest([gym, gym2, run, ride]), [B(gym), C(gym2), B(run), C(ride)]);
    assert.deepEqual(pickLatest([gym, run, gym2, ride]), [B(gym), B(run), C(gym2), C(ride)]);
  });
  test('rit/loop pas na de laatste compacte rij: niet groot, lijst blijft op datum', () => {
    assert.deepEqual(pickLatest([gym, gym2, gym, ride]), [B(gym), C(gym2), C(gym)]);
  });
  test('alleen kracht', () => {
    assert.deepEqual(pickLatest([gym, gym2]), [B(gym), C(gym2)]);
  });
  test('leeg', () => {
    assert.deepEqual(pickLatest([]), []);
  });
});

describe('smoothPath en fitLines (M1c)', () => {
  const { smoothPath, fitLines, splitLine } = require('../public/js/last-activity.js');
  test('kromme begint en eindigt op de eerste en laatste punt', () => {
    const d = smoothPath([[0, 0], [10, 5], [20, 0], [30, 5]]);
    assert.ok(d.startsWith('M0 0C'));
    assert.ok(d.endsWith(' 30 5'));
    assert.equal((d.match(/C/g) || []).length, 3);
  });
  test('fitLines projecteert meerdere reeksen in één vak', () => {
    const f = fitLines([[[52, 5], [52.01, 5.01]], [[52.01, 5.01], [52.02, 5]]], 100, 100, 10);
    assert.equal(f.length, 2);
    for (const [x, y] of [].concat(...f)) { assert.ok(x >= 9.9 && x <= 90.1); assert.ok(y >= 9.9 && y <= 90.1); }
    assert.equal(fitLines([[[52, 5]]], 100, 100, 10), null);
  });
  test('splitLine deelt met een gedeeld naadpunt', () => {
    const parts = splitLine([[0, 0], [1, 1], [2, 2], [3, 3], [4, 4]], 2);
    assert.deepEqual(parts[0][parts[0].length - 1], parts[1][0]);
  });
});

describe('engine.routeZoneTrack (M1c)', () => {
  const engine = require('../engine.js');
  const gps = Array.from({ length: 120 }, (_, i) => ({ t: i * 5, lat: 52 + i * 1e-4, lng: 5 }));
  test('powerZoneOf volgt de grenzen van calcZoneBreakdown', () => {
    assert.equal(engine.powerZoneOf(153, 280), 1);
    assert.equal(engine.powerZoneOf(154, 280), 2);
    assert.equal(engine.powerZoneOf(294, 280), 5);
    assert.equal(engine.powerZoneOf(100, null), null);
  });
  test('vermogen: eerst Z2, dan Z4; segmenten sluiten op elkaar aan', () => {
    const tl = Array.from({ length: 600 }, (_, t) => ({ t, w: t < 300 ? 180 : 270 }));
    const r = engine.routeZoneTrack(gps, tl, { basis: 'power', ftp: 280 });
    assert.equal(r.basis, 'power');
    const zones = r.segments.map(s => s.zone);
    assert.equal(zones[0], 2);
    assert.equal(zones[zones.length - 1], 4);
    assert.ok(zones.length <= 3, 'hooguit één overgangssegment door de middeling');
    assert.deepEqual(r.segments[0].pts[r.segments[0].pts.length - 1], r.segments[1].pts[0]);
  });
  test('hartslag middelt over 30 s: één piek van 5 s maakt geen eigen segment', () => {
    const tl = gps.map(g => ({ t: g.t, hr: g.t === 300 ? 190 : 130 }));
    const r = engine.routeZoneTrack(gps, tl, { basis: 'hr', lthr: 180, sport: 'ride' });
    assert.equal(r.segments.length, 1);
    assert.equal(r.segments[0].zone, 1);
  });
  test('zonder FTP, LTHR, GPS of tijdlijn: null', () => {
    const tl = [{ t: 0, w: 200 }];
    assert.equal(engine.routeZoneTrack(gps, tl, { basis: 'power' }), null);
    assert.equal(engine.routeZoneTrack(gps, [{ t: 0, hr: 140 }], { basis: 'hr' }), null);
    assert.equal(engine.routeZoneTrack(null, tl, { basis: 'power', ftp: 280 }), null);
    assert.equal(engine.routeZoneTrack(gps, [], { basis: 'power', ftp: 280 }), null);
  });
  test('maxPoints begrenst de punten', () => {
    const big = Array.from({ length: 5000 }, (_, i) => ({ t: i * 5, lat: 52 + i * 1e-5, lng: 5 }));
    const tl = big.map(g => ({ t: g.t, hr: 140 }));
    const r = engine.routeZoneTrack(big, tl, { basis: 'hr', lthr: 170, maxPoints: 300 });
    assert.ok(r.segments[0].pts.length <= 301);
  });
});
