'use strict';
// Woorden bij vorm en ACWR op de schermen, op de echte uitkomst van de engine.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../engine');
const V = require('../public/js/load-verdict');

const AS_OF = '2026-12-17';
const reeks = (dagen, etl) => Object.fromEntries(Array.from({ length: dagen }, (_, i) =>
  [new Date(Date.parse(AS_OF + 'T12:00:00Z') - i * 864e5).toISOString().slice(0, 10), etl]));

test('onder 28 dagen: geen vermoeid en geen ACWR-woord, ook bij sterk negatieve TSB', () => {
  const m = engine.computeLoadMetrics(reeks(14, 60), AS_OF);
  assert.ok(m.tsb < -20, 'ruwe TSB is hier misleidend laag');
  assert.equal(m.acwr, null);
  assert.equal(V.tsbLabel(m), 'nog geen oordeel');
  assert.equal(V.acwrLabel(m), 'vanaf 28 dagen');
  assert.equal(V.projectedTsbBand(m, -30), '');
});

test('opstart: gelijke belasting is optimaal terwijl de ruwe TSB nog vermoeid zegt', () => {
  const m = engine.computeLoadMetrics(reeks(40, 80), AS_OF);
  assert.equal(m.reliability, 'startup');
  assert.ok(m.tsb < -20);
  assert.equal(V.tsbLabel(m), 'optimaal');
  assert.equal(V.acwrLabel(m), 'optimaal');
  assert.equal(V.projectedTsbBand(m, -30), '');
});

test('lange historie: oordeel op de gewone TSB, zoals voorheen', () => {
  const m = engine.computeLoadMetrics(reeks(400, 80), AS_OF);
  assert.equal(V.judgedTsb(m), m.tsb);
  assert.equal(V.projectedTsbBand(m, -30), 'overbelast');
  assert.equal(V.projectedTsbBand(m, 6), 'fris');
  assert.equal(V.tsbLabel({ tsb: -21 }), 'vermoeid');
  assert.equal(V.tsbLabel({ tsb: 11 }), 'uitgerust');
  assert.equal(V.tsbLabel({ tsb: -15 }, -10), 'vermoeid');
  assert.deepEqual([0.7, 1.3, 1.4, 1.6].map(acwr => V.acwrLabel({ acwr })), ['weinig prikkel', 'optimaal', 'verhoogd', 'spike']);
});

test('zonder cijfers: leeg, geen fout', () => {
  for (const m of [undefined, null, {}]) { assert.equal(V.tsbLabel(m), ''); assert.equal(V.acwrLabel(m), ''); }
});
