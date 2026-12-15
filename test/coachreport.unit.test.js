'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const {
  acwrStatus, distributionOverWeeks, tsbSeries, weekAdjustments,
  coachFingerprint, refreshReason, parseCoachReport, SECTION_TITLES,
} = require('../coachReport');
const { classifyTrainingModel } = require('../engine');

describe('acwrStatus', () => {
  test('drempels uit settings.alerts, standaard 0,8 / 1,3 / 1,5', () => {
    assert.equal(acwrStatus(0.7), 'laag');
    assert.equal(acwrStatus(1.1), 'normaal');
    assert.equal(acwrStatus(1.34), 'verhoogd');
    assert.equal(acwrStatus(1.6), 'spike');
    assert.equal(acwrStatus(1.34, { acwrWarn: 1.4 }), 'normaal');
    assert.equal(acwrStatus(null), null);
  });
});

describe('distributionOverWeeks', () => {
  test('weegt op minuten over de laatste weken en classificeert met de engine', () => {
    const zb = [
      { lowMin: 999, midMin: 0, highMin: 0, totalMin: 999 },   // valt buiten 2 weken
      { lowMin: 300, midMin: 60, highMin: 40, totalMin: 400 },
      { lowMin: 100, midMin: 40, highMin: 60, totalMin: 200 },
    ];
    const r = distributionOverWeeks(zb, classifyTrainingModel, 2);
    assert.deepStrictEqual(r, { weeks: 2, lowPct: 67, midPct: 17, highPct: 17, model: classifyTrainingModel(400 / 600, 100 / 600, 100 / 600) });
  });
  test('null zonder minuten', () => {
    assert.equal(distributionOverWeeks([], classifyTrainingModel), null);
  });
});

describe('tsbSeries', () => {
  test('vaste lengte t/m vandaag, null bij ontbrekende dagen', () => {
    const r = tsbSeries({ '2026-12-14': { tsb: -12.5 }, '2026-12-15': { tsb: -14 } }, '2026-12-15', 3);
    assert.deepStrictEqual(r, [{ date: '2026-12-13', tsb: null }, { date: '2026-12-14', tsb: -12.5 }, { date: '2026-12-15', tsb: -14 }]);
  });
});

describe('weekAdjustments', () => {
  test('alleen sessies met een voorstel, van vandaag t/m zondag', () => {
    const ap = {
      '2026-12-14': [{ type: 'gym', suggestion: 'x' }],
      '2026-12-16': [{ type: 'gym', split: 'Legs', suggestion: 'verander rep range', reason: 'Plateau RDL' }, { type: 'cycling', suggestion: null }],
    };
    assert.deepStrictEqual(weekAdjustments(ap, '2026-12-15', '2026-12-20'), [
      { date: '2026-12-16', type: 'gym', split: 'Legs', title: null, suggestion: 'verander rep range', reason: 'Plateau RDL' },
    ]);
  });
});

describe('coachFingerprint en refreshReason', () => {
  const base = {
    state: { readiness: { total: 58 }, enduranceMetrics: { tsb: -14, acwr: 1.34 }, overreaching: { level: 'mild' }, plateaus: [], adaptivePlan: {} },
    mondayISO: '2026-12-14', todayISO: '2026-12-15', sundayISO: '2026-12-20',
    weekPlan: {}, lastActivity: { id: 1, type: 'Ride', start_date: '2026-12-13T09:00:00Z' }, lastHevyDate: '2026-12-12',
  };
  test('kleine verschuiving binnen een band geeft dezelfde afdruk', () => {
    const a = coachFingerprint(base);
    const b = coachFingerprint({ ...base, state: { ...base.state, enduranceMetrics: { tsb: -11, acwr: 1.36 }, readiness: { total: 51 } } });
    assert.equal(a.key, b.key);
  });
  test('nieuwe rit geeft een nieuwe afdruk met de rit als reden', () => {
    const a = coachFingerprint(base);
    const act = { id: 2, type: 'Ride', start_date: '2026-12-15T07:00:00Z' };
    const b = coachFingerprint({ ...base, lastActivity: act });
    assert.notEqual(a.key, b.key);
    assert.equal(refreshReason(a.parts, b.parts, act), 'na je rit van di 15 dec');
  });
  test('nieuwe week wint, en zonder vorige afdruk is het het eerste rapport', () => {
    const a = coachFingerprint(base);
    const b = coachFingerprint({ ...base, mondayISO: '2026-12-21' });
    assert.equal(refreshReason(a.parts, b.parts, null), 'nieuwe week');
    assert.equal(refreshReason(null, a.parts, null), 'eerste rapport van deze week');
  });
  test('gewijzigd weekplan telt mee', () => {
    const a = coachFingerprint(base);
    const b = coachFingerprint({ ...base, weekPlan: { '2026-12-17': [{ type: 'cycling', duration: 90, title: 'Clubrit' }] } });
    assert.equal(refreshReason(a.parts, b.parts, base.lastActivity), 'weekplan aangepast');
  });
});

describe('parseCoachReport', () => {
  const secties = SECTION_TITLES.map(t => ({ titel: t, samenvatting: 'kort', tekst: 'lang', actie: 'doe' }));
  test('leest JSON, ook in een codeblok', () => {
    const r = parseCoachReport('```json\n' + JSON.stringify({ prioriteit: 'Eerst herstellen.', secties }) + '\n```');
    assert.equal(r.prioriteit, 'Eerst herstellen.');
    assert.equal(r.secties.length, 6);
    assert.equal(r.secties[3].titel, 'Voeding en gewicht');
  });
  test('null bij ontbrekende samenvatting of kapotte JSON', () => {
    assert.equal(parseCoachReport('{"prioriteit":"x","secties":[{"titel":"Samenhang"}]}'), null);
    assert.equal(parseCoachReport('geen json'), null);
  });
});
