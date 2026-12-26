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

describe('planDiagnostics (G7)', () => {
  const { planDiagnostics } = require('../planOverview');
  const sk = (weekStart, constraints) => ({ weekStart, diagnostics: { constraints } });
  test('null als er deze week nog niet gepland is', () => {
    assert.equal(planDiagnostics(null, '2026-12-14'), null);
    assert.equal(planDiagnostics({}, '2026-12-14'), null);
    assert.equal(planDiagnostics(sk('2026-12-07', []), '2026-12-14'), null);
  });
  test('vertaalt eventprofielmeldingen met getallen uit de planner, negeert de rest', () => {
    const r = planDiagnostics(sk('2026-12-14', [
      { kind: 'long_session_short', date: '2026-12-19', detail: 'Langste fietsslot 120 min, richtlijn 180-270 min' },
      { kind: 'long_session_short', date: '2026-12-19', detail: 'dubbel' },
      { kind: 'strength_min_not_met', date: null, detail: '0 van minimaal 1 krachtsessie(s) geplaatst' },
      { kind: 'strength_kept_from_long', date: '2026-12-19', detail: '1 krachtslot(s) niet gebruikt: binnen 24 u vóór de lange sessie' },
      { kind: 'run_quality_no_slot', date: null, detail: 'x' },
      { kind: 'back_to_back_no_slot', date: '2026-12-19', detail: 'x' },
      { kind: 'event_day', date: '2026-12-20', detail: 'x' },
      { kind: 'library_no_fit', date: null, detail: 'x' },
    ]), '2026-12-14');
    assert.deepEqual(r.map(n => n.kind), ['long_session_short', 'strength_min_not_met', 'strength_kept_from_long', 'run_quality_no_slot', 'back_to_back_no_slot']);
    assert.match(r[0].text, /fietsslot deze week is 120 min; voor je event is 180 tot 270 min/);
    assert.match(r[1].text, /^0 van minimaal 1 krachtsessies/);
    assert.equal(r[2].tone, 'info');
    assert.match(r[2].text, /^1 krachtslot valt binnen 24 uur/);
    assert.equal(r[0].tone, 'warn');
  });
});

test('planDiagnostics: loopmeldingen hebben een titel en tekst zonder lege velden', () => {
  const { planDiagnostics } = require('../planOverview');
  const list = [{ kind: 'run_walk', stap: 2, stappen: 10 }, { kind: 'run_walk_no_slot', need: 28.5 }, { kind: 'run_walk_skipped' }, { kind: 'run_restart' },
    { kind: 'run_injury' }, { kind: 'run_volume_high' }, { kind: 'run_days_advice', dagen: 1, langDoel: false }, { kind: 'run_extra_day', dagen: 2 }, { kind: 'run_quality_not_ready' },
    { kind: 'run_spike_capped', date: '2026-12-19' }, { kind: 'no_threshold_pace' }, { kind: 'acwr_warn' }];
  const r = planDiagnostics({ weekStart: '2026-12-14', diagnostics: { constraints: list } }, '2026-12-14');
  assert.equal(r.length, list.length);
  for (const n of r) assert.ok(n.title && n.text && !/undefined|null|NaN/.test(n.title + n.text), n.kind);
  assert.equal(r[0].title, 'Beginnersschema, stap 2 van 10');
  assert.match(r[1].text, /28,5 min/);
});

test('planDiagnostics: krachtslot op de dag van de lange sessie (0 u)', () => {
  const { planDiagnostics } = require('../planOverview');
  const r = planDiagnostics({ weekStart: '2026-12-14', diagnostics: { constraints: [
    { kind: 'strength_kept_from_long', date: '2026-12-19', detail: '2 krachtslot(s) niet gebruikt: binnen 0 u vóór de lange sessie' }] } }, '2026-12-14');
  assert.equal(r[0].text, '2 krachtsloten vallen op de dag van de lange sessie en zijn niet gebruikt, zodat je benen fris zijn.');
});
