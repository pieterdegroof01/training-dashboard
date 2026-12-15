'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const {
  acwrStatus, distributionOverWeeks, tsbSeries, weekAdjustments,
  coachFingerprint, refreshReason, parseCoachReport, SECTION_TITLES,
  verifyCoachReport, previousWeekReport,
} = require('../coachReport');
const { classifyTrainingModel, weekReview } = require('../engine');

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
    assert.equal(r.secties.length, SECTION_TITLES.length);
    assert.equal(r.secties[0].titel, 'Vorige week');
    assert.equal(r.secties[4].titel, 'Voeding en gewicht');
  });
  test('null bij ontbrekende samenvatting of kapotte JSON', () => {
    assert.equal(parseCoachReport('{"prioriteit":"x","secties":[{"titel":"Samenhang"}]}'), null);
    assert.equal(parseCoachReport('geen json'), null);
  });
});

describe('verifyCoachReport (AI5)', () => {
  const context = { terugblik: { verschil: { belastingPct: 18, gewichtKg: -0.6 } }, voeding: { eiwitGPerKg: 2.1 } };
  const sec = (t, samenvatting, tekst = '', actie = '') => ({ titel: t, samenvatting, tekst, actie });
  test('houdt zinnen met getallen uit de context, laat verzonnen en losse getallen weg', () => {
    const r = verifyCoachReport({ prioriteit: 'Herstel eerst', secties: [
      sec('Vorige week', 'Je belasting lag [[18%]] hoger dan de week ervoor.', 'Je viel [[0,6 kg]] af. Dat is [[3 kg]] per maand.', 'Eet [[2,1 g/kg]] eiwit.'),
      sec('Kracht', 'Je deed 4 sessies.', 'Squat liep goed.'),
    ] }, context);
    assert.equal(r.report.secties[0].samenvatting, 'Je belasting lag [[18%]] hoger dan de week ervoor.');
    assert.equal(r.report.secties[0].tekst, 'Je viel [[0,6 kg]] af.');
    assert.equal(r.report.secties[1].samenvatting, 'Squat liep goed.');
    assert.equal(r.dropped.length, 2);
  });
  test('een getal dat al als tegel op de pagina staat valt weg', () => {
    const r = verifyCoachReport({ prioriteit: 'Rustig aan', secties: [
      sec('Vorige week', 'Je belasting lag [[18%]] hoger.', 'Je vorm is [[-14]].'),
    ] }, { ...context, x: -14 }, ['-14']);
    assert.equal(r.report.secties[0].tekst, '');
  });
  test('prioriteit met een getal of zonder geldige secties geeft null', () => {
    assert.equal(verifyCoachReport({ prioriteit: 'Rij 3 keer', secties: [sec('Kracht', 'Prima.')] }, context), null);
    assert.equal(verifyCoachReport({ prioriteit: 'Prima', secties: [sec('Kracht', 'Je deed 4 sessies.')] }, context), null);
  });
});

describe('previousWeekReport', () => {
  const entry = week => ({ parts: { week }, report: { prioriteit: 'Herstel [[eerst]]', secties: [
    { titel: 'Kracht', actie: 'Squat op [[80 kg]].' }, { titel: 'Duurtraining', actie: '' },
  ] } });
  test('neemt het bewaarde rapport als dat van een eerdere week is', () => {
    const p = previousWeekReport(entry('2026-12-07'), null, '2026-12-14');
    assert.deepEqual(p, { week: '2026-12-07', prioriteit: 'Herstel eerst', acties: [{ onderdeel: 'Kracht', actie: 'Squat op 80 kg.' }] });
  });
  test('valt terug op het apart bewaarde vorige rapport binnen dezelfde week', () => {
    assert.equal(previousWeekReport(entry('2026-12-14'), entry('2026-12-07'), '2026-12-14').week, '2026-12-07');
    assert.equal(previousWeekReport(entry('2026-12-14'), null, '2026-12-14'), null);
  });
});

describe('engine.weekReview', () => {
  const acts = [
    { type: 'Ride', start_date: '2026-12-09T08:00:00Z', moving_time: 7200 },
    { type: 'Ride', start_date: '2026-12-02T08:00:00Z', moving_time: 3600 },
    { type: 'Run', start_date: '2026-12-15T07:00:00Z', moving_time: 1800 },
  ];
  const hevy = [{ start_time: '2026-12-08T17:00:00Z' }, { start_time: '2026-12-10T17:00:00Z' }, { start_time: '2026-12-03T17:00:00Z' }];
  const plan = {
    '2026-12-09': [{ type: 'cycling', title: 'Z2', duration: 120, actualDuration: 120, completed: true }],
    '2026-12-11': [{ type: 'cycling', title: 'Z2', duration: 60, missed: true }],
    '2026-12-17': [{ type: 'cycling', title: 'Drempel' }, { type: 'rest' }],
    '2026-12-22': [{ type: 'cycling', title: 'Volgende week' }],
  };
  const r = weekReview(acts, hevy, plan, { '2026-12-08': 80.0, '2026-12-12': 79.6, '2026-12-02': 80.4 }, {}, '2026-12-15',
    { dailyETL: { '2026-12-09': 120, '2026-12-02': 100, '2026-12-15': 40 }, targetLossPerWeek: 0.7 });
  test('volle vorige week tegen de week daarvoor, lopende week apart', () => {
    assert.equal(r.vorigeWeek.van, '2026-12-07');
    assert.equal(r.weekDaarvoor.tot, '2026-12-06');
    assert.equal(r.verschil.belastingPct, 20);
    assert.equal(r.verschil.fietsUren, 1);
    assert.equal(r.verschil.krachtSessies, 1);
    assert.equal(r.verschil.gewichtKg, -0.6);
    assert.equal(r.doeltempoGewichtKgPerWeek, -0.7);
    assert.equal(r.dezeWeek.sessies.hardlopen, 1);
  });
  test('resterend: alleen deze week na vandaag, zonder rust, dag in woorden', () => {
    assert.deepEqual(r.dezeWeek.resterend, [{ dag: 'donderdag', soort: 'cycling', split: null, titel: 'Drempel' }]);
  });
  test('belasting gaat alleen als verschil mee, niet als weektotaal', () => {
    assert.equal(JSON.stringify(r).includes('belasting"'), false);
    assert.equal('_belasting' in r.vorigeWeek, false);
  });
});
