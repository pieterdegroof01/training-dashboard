'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../engine');

const series = (n, fn, step = 5) => Array.from({ length: n }, (_, i) => fn(i * step, i));

describe('hartslagzones op LTHR (Friel)', () => {
  test('fietsgrenzen 81/90/94/100% LTHR', () => {
    assert.deepStrictEqual(engine.hrZoneBounds(170, 'ride'), [138, 153, 160, 170]);
    assert.deepStrictEqual(engine.hrZoneBounds(170, 'run'), [145, 153, 162, 170]);
    assert.strictEqual(engine.hrZoneBounds(null), null);
  });
  test('hrZoneOf randen', () => {
    assert.strictEqual(engine.hrZoneOf(137, 170), 1);
    assert.strictEqual(engine.hrZoneOf(138, 170), 2);
    assert.strictEqual(engine.hrZoneOf(159, 170), 3);
    assert.strictEqual(engine.hrZoneOf(160, 170), 4);
    assert.strictEqual(engine.hrZoneOf(170, 170), 5);
    assert.strictEqual(engine.hrZoneOf(150, null), null);
  });
  test('computeRideHrZones telt 5s per punt en eist LTHR', () => {
    const hr = series(120, t => ({ t, hr: 150 })); // 10 min op 88% LTHR = zone 2
    const z = engine.computeRideHrZones(hr, 170);
    assert.strictEqual(z.z2Min, 10);
    assert.strictEqual(z.basis, 'lthr');
    assert.strictEqual(engine.computeRideHrZones(hr, null), null);
  });
});

describe('detectWorkIntervals', () => {
  test('vermogen: drie blokken van 5 min op 95% FTP', () => {
    const ftp = 250;
    const pw = series(720, t => {
      const m = Math.floor(t / 300) % 2; // 5 min aan, 5 min uit, 60 min totaal
      return { t, w: (m === 1 && t < 1800) ? 238 : 140 };
    });
    const res = engine.detectWorkIntervals({ powerTimeline: pw.map(p => ({ t: p.t, w: p.w })) }, { ftp, powerMeasured: true });
    assert.strictEqual(res.basis, 'power');
    assert.strictEqual(res.bouts.length, 3);
    for (const b of res.bouts) {
      assert.ok(b.durS >= 270 && b.durS <= 300, `duur ${b.durS}`);
      assert.ok(b.avgW >= 225, `avgW ${b.avgW}`);
    }
  });
  test('hartslag zonder vermogen: korte pieken < 2 min tellen niet', () => {
    const lthr = 170;
    const hr = series(720, t => ({ t, hr: (t >= 600 && t < 1200) ? 160 : (t >= 2000 && t < 2060) ? 165 : 130 }));
    const res = engine.detectWorkIntervals({ hrTimeline: hr }, { lthr, powerMeasured: false });
    assert.strictEqual(res.basis, 'hr');
    assert.strictEqual(res.bouts.length, 1);
    assert.strictEqual(res.bouts[0].pctLthr, 94);
  });
  test('geen FTP-vermogen en geen LTHR: null', () => {
    assert.strictEqual(engine.detectWorkIntervals({ hrTimeline: series(100, t => ({ t, hr: 150 })) }, {}), null);
  });
  test('plan-ondergrens verlaagt de drempel voor tempoblokken', () => {
    const pw = series(720, t => ({ t, w: (t >= 600 && t < 1800) ? 215 : 140 }));
    assert.strictEqual(engine.detectWorkIntervals({ powerTimeline: pw }, { ftp: 268, powerMeasured: true }).bouts.length, 0);
    const res = engine.detectWorkIntervals({ powerTimeline: pw }, { ftp: 268, powerMeasured: true, planFloorW: 210 });
    assert.strictEqual(res.bouts.length, 1);
    assert.match(res.thresholdLabel, /plan-ondergrens/);
  });
  test('ondergrens daalt met de blokduur', () => {
    assert.strictEqual(engine.workBoutFloor(4), Infinity);
    assert.strictEqual(engine.workBoutFloor(10), 1.5);
    assert.ok(Math.abs(engine.workBoutFloor(30) - 1.21) < 1e-9);
    assert.ok(Math.abs(engine.workBoutFloor(60) - 1.08) < 0.01);
    assert.strictEqual(engine.workBoutFloor(180), 0.88);
    assert.strictEqual(engine.workBoutFloor(1200), 0.88);
  });
  test('sprints van 9 s ver boven FTP tellen elk apart', () => {
    const pw = series(900, t => ({ t, w: t >= 100 && t < 700 && t % 60 < 9 ? 800 : 130 }), 1);
    const { bouts } = engine.detectWorkIntervals({ powerTimeline: pw }, { ftp: 250, powerMeasured: true });
    assert.deepStrictEqual(bouts.map(b => b.durS), Array(10).fill(9));
  });
  test('korte stukken rond 90% FTP zijn geen interval, een sprint en een minuut hard wel', () => {
    const at = (t, a, d) => t >= a && t < a + d;
    const pw = series(1800, t => ({ t, w: at(t, 300, 40) ? 235 : at(t, 900, 14) ? 500 : at(t, 1500, 60) ? 300 : at(t, 2400, 240) ? 225 : 140 }), 2);
    const { bouts } = engine.detectWorkIntervals({ powerTimeline: pw }, { ftp: 250, powerMeasured: true });
    assert.strictEqual(bouts.length, 3);
    // Start, duur en vermogen horen bij het stuk zelf, niet verschoven door het gemiddelde.
    [[900, 14, 500], [1500, 60, 300], [2400, 240, 225]].forEach(([start, dur, w], i) => {
      assert.ok(Math.abs(bouts[i].start - start) <= 8, `start ${bouts[i].start}`);
      assert.ok(Math.abs(bouts[i].durS - dur) <= 12, `duur ${bouts[i].durS}`);
      assert.ok(Math.abs(bouts[i].avgW - w) <= w * 0.12, `avgW ${bouts[i].avgW}`);
    });
  });
  test('geschat vermogen telt niet als vermogen', () => {
    const res = engine.detectWorkIntervals({ powerTimeline: series(100, t => ({ t, w: 300 })) }, { ftp: 250, powerMeasured: false });
    assert.strictEqual(res, null);
  });
});

describe('computeDistanceSplits', () => {
  test('5 km-splits met korte rest weggelaten', () => {
    // 30 km/u = 1 km per 120 s; 12 km in 1440 s
    const dt = series(289, t => ({ t, d: Math.round(t / 120 * 100) / 100 }));
    const res = engine.computeDistanceSplits({ distanceTimeline: dt }, 5);
    assert.strictEqual(res.splits.length, 3); // rest 2 km >= 30% van 5 km
    assert.strictEqual(res.splits[0].durS, 600);
    assert.strictEqual(res.splits[0].avgKmh, 30);
  });
  test('rest korter dan 30% van de splitlengte vervalt', () => {
    const dt = series(133, t => ({ t, d: Math.round(t / 120 * 100) / 100 })); // 5,5 km
    assert.strictEqual(engine.computeDistanceSplits({ distanceTimeline: dt }, 5).splits.length, 1);
  });
});

describe('activityTrendContext', () => {
  const day = d => `2026-12-${String(d).padStart(2, '0')}T08:00:00Z`;
  const ride = (id, d, np, hr) => ({ id, type: 'Ride', start_date: day(d), moving_time: 3600, powerSource: 'measured',
    average_watts: np - 10, weighted_average_watts: np, average_heartrate: hr });
  test('EF tegen mediaan van eerdere gemeten ritten, minimaal 3', () => {
    const acts = [ride(1, 2, 200, 140), ride(2, 4, 210, 140), ride(3, 6, 220, 140), ride(9, 10, 231, 140)];
    const res = engine.activityTrendContext(acts[3], acts, { ftp: 250 });
    assert.strictEqual(res.ef.n, 3);
    assert.strictEqual(res.ef.median, 1.5);
    assert.strictEqual(res.ef.deltaPct, 10);
    assert.strictEqual(res.load.n, 3);
  });
  test('te weinig vergelijkbare ritten: geen EF-trend', () => {
    const acts = [ride(1, 2, 200, 140), ride(9, 10, 231, 140)];
    assert.strictEqual(engine.activityTrendContext(acts[1], acts, { ftp: 250 }).ef, null);
  });
  test('geschat vermogen telt niet mee voor EF', () => {
    const acts = [1, 2, 3].map(i => ({ ...ride(i, i * 2, 200, 140), powerSource: 'estimated' }));
    const cur = ride(9, 10, 231, 140);
    assert.strictEqual(engine.activityTrendContext(cur, [...acts, cur], { ftp: 250 }).ef, null);
  });
});

describe('weekLoadSoFar en adjacentActivities', () => {
  test('week loopt van maandag tot en met de activiteitsdag', () => {
    // 2026-12-14 is een maandag
    const etl = { '2026-12-13': 99, '2026-12-14': 40, '2026-12-16': 60, '2026-12-17': 70 };
    const res = engine.weekLoadSoFar(etl, '2026-12-16T07:00:00Z', []);
    assert.strictEqual(res.from, '2026-12-14');
    assert.strictEqual(res.etl, 100);
  });
  test('vorige en volgende van dezelfde soort', () => {
    const acts = [
      { id: 1, type: 'Ride', start_date: '2026-12-01T08:00:00Z' },
      { id: 2, type: 'Run', start_date: '2026-12-02T08:00:00Z' },
      { id: 3, type: 'VirtualRide', start_date: '2026-12-03T08:00:00Z' },
      { id: 4, type: 'Ride', start_date: '2026-12-04T08:00:00Z' },
    ];
    assert.deepStrictEqual(engine.adjacentActivities(acts[2], acts), { prevId: '1', nextId: '4' });
    assert.deepStrictEqual(engine.adjacentActivities(acts[1], acts), { prevId: null, nextId: null });
  });
});

describe('computeMeanMaxCurve', () => {
  test('continue curve van één stap tot de hele reeks, met piekvenster per duur', () => {
    const hr = series(240, t => ({ t, hr: t >= 300 && t < 900 ? 170 : 140 })); // 20 min, 10 min op 170
    const res = engine.computeMeanMaxCurve(hr, 'hr');
    assert.ok(res.length > 50, 'veel punten, geen vaste duren');
    assert.strictEqual(res[0].dur, 5);
    assert.strictEqual(res[res.length - 1].dur, 1200);
    for (let i = 1; i < res.length; i++) {
      assert.ok(res[i].dur > res[i - 1].dur, 'duren oplopend');
      assert.ok(res[i].value <= res[i - 1].value, 'waarden niet stijgend');
    }
    const tenMin = res.find(p => p.dur === 600);
    assert.deepStrictEqual(tenMin, { dur: 600, value: 170, tStart: 300, tEnd: 900 });
    assert.strictEqual(res[res.length - 1].value, 155);
  });

  test('pauzes in de reeks tellen niet als duur', () => {
    const p = [...series(60, t => ({ t, w: 200 })), ...series(60, t => ({ t: t + 3600, w: 300 }))];
    const res = engine.computeMeanMaxCurve(p, 'w');
    const last = res[res.length - 1];
    assert.strictEqual(last.dur, 600);
    assert.strictEqual(last.value, 250);
  });
});

describe('computeRideAnalysis', () => {
  // 60 min rijden op ~200 W, met een stop van 3 min na 30 min en een sprint van 800 W.
  const power = [], hr = [], cad = [];
  for (let t = 0; t < 3600; t++) {
    if (t >= 1800 && t < 1980) continue; // stilstand: geen samples
    const sprint = t >= 2000 && t < 2010;
    power.push({ t, w: sprint ? 800 : 200 + ((t * 7) % 40) - 20 });
    if (t % 5 === 0) {
      const afterStop = t >= 1980 && t < 2040;
      hr.push({ t, hr: afterStop ? 110 : 140 + Math.round(t / 360) });
      cad.push({ t, c: t < 900 ? 75 : 92 });
    }
  }
  const res = engine.computeRideAnalysis({ powerTimeline: power, hrTimeline: hr, cadenceTimeline: cad });

  test('assen op percentielen: sprint rekt de vermogensas niet op', () => {
    assert.ok(res.powerHr.xDomain[1] <= 250, `xmax ${res.powerHr.xDomain[1]}`);
    assert.ok(res.powerHr.cells.length > 0);
    assert.ok(res.powerHr.cells.every(c => c.share > 0 && c.share <= 1));
  });
  test('EF-verloop in 5-minutenvensters zonder piek na de stop', () => {
    const efs = res.efCourse.filter(p => p.ef != null).map(p => p.ef);
    assert.ok(Math.max(...efs) < 1.7, `max EF ${Math.max(...efs)}`);
    // vensters die over de stop vallen hebben te weinig dekking
    assert.ok(res.efCourse.some(p => p.ef == null));
  });
  test('cadansbanden tellen alleen trappend', () => {
    const b = Object.fromEntries(res.cadenceBands.map(x => [x.label, x.min]));
    assert.strictEqual(b['70–80'], 15);
    assert.strictEqual(b['90–100'], 42);
  });
  test('zonder data null', () => {
    assert.strictEqual(engine.computeRideAnalysis({}), null);
  });
});
