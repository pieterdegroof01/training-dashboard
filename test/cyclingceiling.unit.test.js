'use strict';
// C5l: engine.js is de enige bron voor het fietsplafond rond beendagen.
// Canon "Concurrent training: fietsen en krachttraining combineren".
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../engine');

describe('cyclingCeiling — C5l', () => {
  test('beendag Z2, dag erna Z2, tweede dag Z3, daarna Z5', () => {
    assert.deepEqual([0, 1, 2, 3].map(d => engine.cyclingCeilingForDays(d).maxZone), [2, 2, 3, 5]);
    assert.equal(engine.cyclingCeilingForDays(-1).maxZone, 5, 'beensessie ná de dag legt geen plafond op');
  });

  test('strengste plafond wint bij meerdere beendagen', () => {
    const c = engine.cyclingCeilingForDate('2026-07-16', ['2026-07-14', '2026-07-15']);
    assert.equal(c.reason, 'day_after_legs');
    assert.equal(c.maxZone, 2);
  });

  test('weekplan: legs-detectie op split en titel, fiets/loop tellen niet', () => {
    const plan = {
      '2026-07-13': [{ type: 'gym', split: 'Legs' }],
      '2026-07-14': [{ type: 'cycling', title: 'Leg openers' }],
      '2026-07-15': [{ type: 'running', title: 'lower body' }],
      '2026-07-20': [{ type: 'strength', title: 'Squat dag' }],
      '2026-07-21': [{ type: 'cycling' }],
    };
    const c = engine.cyclingCeilingsForPlan(plan);
    assert.equal(c['2026-07-14'].maxZone, 2);
    assert.equal(c['2026-07-15'].maxZone, 3);
    assert.equal(c['2026-07-21'].reason, 'day_after_legs');
    const extra = engine.cyclingCeilingsForPlan(plan, ['2026-07-16']);
    assert.equal(extra['2026-07-16'].maxZone, 5);
  });
});
