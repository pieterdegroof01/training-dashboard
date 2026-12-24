'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../activity-detail/src/components/chartZoom.js');

describe('chartZoom', () => {
  test('smoothing schaalt met het beeld en is tot 5 min uit', async () => {
    const { zoomSmoothingSec } = await load();
    assert.equal(zoomSmoothingSec(72), 0);
    assert.equal(zoomSmoothingSec(300), 0);
    assert.equal(zoomSmoothingSec(1200), 4);
    assert.equal(zoomSmoothingSec(3600), 12);
  });

  test('smoothByTime: zonder venster ongewijzigd, constante reeks blijft constant', async () => {
    const { smoothByTime } = await load();
    const pts = Array.from({ length: 50 }, (_, t) => ({ t, w: 200 }));
    assert.equal(smoothByTime(pts, 'w', 0), pts);
    for (const p of smoothByTime(pts, 'w', 10)) assert.ok(Math.abs(p.w - 200) < 1e-9);
    assert.deepEqual(smoothByTime(null, 'w', 4), []);
  });

  test('smoothByTime: venster telt in seconden, ook bij 2 s per punt en over een gat', async () => {
    const { smoothByTime } = await load();
    const piek = (step) => Array.from({ length: 61 }, (_, i) => ({ t: i * step, w: i * step === 40 ? 1000 : 0 }));
    const breedte = (pts) => smoothByTime(pts, 'w', 4).filter(p => p.w > 1e-9).map(p => p.t);
    assert.deepEqual([Math.min(...breedte(piek(1))), Math.max(...breedte(piek(1)))], [38, 42]);
    assert.deepEqual([Math.min(...breedte(piek(2))), Math.max(...breedte(piek(2)))], [38, 42]);
    const gat = smoothByTime([{ t: 0, w: 100 }, { t: 1, w: 100 }, { t: 60, w: 300 }], 'w', 4);
    assert.equal(gat[2].w, 300);
  });

  test('intervalSelection: aanloop en uitloop, begrensd op de rit', async () => {
    const { intervalSelection } = await load();
    assert.deepEqual(intervalSelection({ start: 1000, end: 1200 }, 5000),
      { tStart: 1000, tEnd: 1200, viewStart: 970, viewEnd: 1230 });
    assert.deepEqual(intervalSelection({ start: 3, end: 12 }, 15),
      { tStart: 3, tEnd: 12, viewStart: 0, viewEnd: 15 });
    assert.equal(intervalSelection({ start: 0, end: 3600 }, 9000).viewEnd, 3660);
  });

  test('distanceTickStep geeft altijd meerdere streepjes in een kort stuk', async () => {
    const { distanceTickStep } = await load();
    assert.equal(distanceTickStep(0.73), 0.2);
    assert.equal(distanceTickStep(2), 0.5);
    assert.equal(distanceTickStep(60), 10);
  });

  test('pointsInView: één buur aan elke kant, leeg buiten de reeks', async () => {
    const { pointsInView } = await load();
    const pts = Array.from({ length: 20 }, (_, i) => ({ t: i * 5 }));
    assert.deepEqual(pointsInView(pts, 12, 23).map(p => p.t), [10, 15, 20, 25]);
    assert.equal(pointsInView(pts, 0, 95).length, 20);
    assert.deepEqual(pointsInView(pts, 200, 300), []);
    assert.deepEqual(pointsInView(null, 0, 1), []);
  });
});
