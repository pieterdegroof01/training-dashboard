'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { weeklyLoadTotals, resolveModeInfo, addDaysISO, ceilingDatesForPlan } = require('../planOverview');
const engine = require('../engine');

describe('weeklyLoadTotals', () => {
  test('somt volle weken vóór maandag en de lopende week t/m vandaag', () => {
    const daily = {
      '2026-12-07': 50, '2026-12-13': 30,   // vorige week (ma en zo)
      '2026-11-30': 100,                    // twee weken terug
      '2026-12-14': 60, '2026-12-15': 68,   // deze week t/m di
      '2026-12-16': 999,                    // na vandaag: telt niet mee
    };
    const r = weeklyLoadTotals(daily, '2026-12-14', '2026-12-15', 2);
    assert.deepStrictEqual(r.past, [
      { week_start: '2026-11-30', tss: 100 },
      { week_start: '2026-12-07', tss: 80 },
    ]);
    assert.deepStrictEqual(r.current, { week_start: '2026-12-14', through: '2026-12-15', tss: 128 });
  });

  test('lege reeks geeft nullen, geen NaN', () => {
    const r = weeklyLoadTotals(null, '2026-12-14', '2026-12-14', 3);
    assert.strictEqual(r.past.length, 3);
    assert.ok(r.past.every(w => w.tss === 0));
    assert.strictEqual(r.current.tss, 0);
  });

  test('addDaysISO over een maandgrens', () => {
    assert.strictEqual(addDaysISO('2026-12-28', 7), '2027-01-04');
  });
});

describe('resolveModeInfo', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');

  test('expliciete mode wint', () => {
    assert.deepStrictEqual(resolveModeInfo({ mode: 'ftp', eventDate: '2027-04-18' }, 93, now),
      { mode: 'ftp', source: 'manual', reason: 'zelf ingesteld' });
  });

  test('auto met toekomstig event kiest event', () => {
    const r = resolveModeInfo({ mode: 'auto', eventDate: '2027-04-18' }, 93, now);
    assert.strictEqual(r.mode, 'event');
    assert.strictEqual(r.source, 'auto');
  });

  test('auto zonder event, >1 kg boven doel kiest fatloss', () => {
    assert.strictEqual(resolveModeInfo({ weightTarget: '91' }, 93.4, now).mode, 'fatloss');
  });

  test('auto zonder event en zonder gewicht kiest base', () => {
    assert.strictEqual(resolveModeInfo({}, null, now).mode, 'base');
  });
});

describe('ceilingDatesForPlan (M3)', () => {
  test('elke plandag plus de twee dagen erna, gesorteerd en zonder dubbelen', () => {
    assert.deepEqual(ceilingDatesForPlan({ '2026-12-14': [], '2026-12-15': [], junk: [] }),
      ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']);
  });
  test('rustdag na een beendag krijgt zijn plafond', () => {
    const plan = { '2026-12-14': [{ type: 'gym', split: 'legs' }], '2026-12-18': [{ type: 'cycling' }] };
    const c = engine.cyclingCeilingsForPlan(plan, { dates: ceilingDatesForPlan(plan), nowMs: Date.parse('2026-12-13T12:00:00Z') });
    assert.ok(c['2026-12-15'].maxZone < 5);
    assert.equal(c['2026-12-18'].reason, 'no_restriction');
  });
  test('met maandag ook vier weken rond de lopende week', () => {
    const d = ceilingDatesForPlan({}, '2026-12-14');
    assert.equal(d.length, 56);
    assert.equal(d[0], '2026-11-16');
    assert.equal(d[55], '2027-01-10');
  });
  test('leeg plan geeft geen datums', () => {
    assert.deepEqual(ceilingDatesForPlan(null), []);
  });
});
