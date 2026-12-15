'use strict';
// Vandaag-coachkaart (AI-blok): sessiesoort, vorige keer dezelfde soort,
// werkblokuitvoering en plaatsing in de week.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../engine');
const ai = require('../aiBlock');

const ss = (extra = {}) => ({ type: 'cycling', title: 'Sweet Spot 3×15min', targetTSS: 80, duration: 75, blokken: [
  { type: 'warmup', zone: 'Z2', duration: 10 },
  { type: 'work', zone: 'Z4', _tssZone: 'SS', duration: 15, herhalingen: 3, herstelBlok: { zone: 'Z2', duration: 5 } },
  { type: 'cooldown', zone: 'Z1', duration: 5 },
], ...extra });
const duur = (extra = {}) => ({ type: 'cycling', title: 'Duur Z2 90min', targetTSS: 60, duration: 90, blokken: [{ type: 'work', zone: 'Z2', duration: 90 }], ...extra });

test('plannedSessionKind: zwaarste werkzone, SS los van Z4, kracht op split', () => {
  const k = engine.plannedSessionKind(ss());
  assert.equal(k.key, 'cycling:SS');
  assert.equal(k.label, 'sweetspotrit');
  assert.equal(k.plannedReps, 3);
  assert.equal(engine.plannedSessionKind(duur()).key, 'cycling:Z2');
  assert.equal(engine.plannedSessionKind(duur()).plannedReps, null);
  assert.equal(engine.plannedSessionKind({ type: 'gym', split: 'legs' }).key, 'kracht:legs');
  assert.equal(engine.plannedSessionKind({ type: 'cycling', unplanned: true }), null);
  assert.equal(engine.plannedSessionKind({ type: 'cycling' }), null);
});

test('previousPlannedSessionOfKind: laatste beoordeelde van dezelfde soort, telt in venster', () => {
  const plan = {
    '2026-12-01': [ss({ completionScore: 9, actualTSS: 84, actualDuration: 74, matchedActivityId: 11 })],
    '2026-12-08': [ss({ missed: true })],
    '2026-12-10': [duur({ completionScore: 8, actualTSS: 58 })],
    '2026-12-14': [ss()], // nog niet beoordeeld
  };
  const r = engine.previousPlannedSessionOfKind(ss(), plan, '2026-12-15');
  assert.equal(r.previous.date, '2026-12-08');
  assert.equal(r.previous.missed, true);
  assert.equal(r.countInWindow, 2);
  const r2 = engine.previousPlannedSessionOfKind(ss(), plan, '2026-12-05');
  assert.equal(r2.previous.tssPct, 105);
  assert.equal(r2.previous.activityId, 11);
  assert.equal(engine.previousPlannedSessionOfKind(ss(), {}, '2026-12-15').previous, null);
});

test('boutExecution: gepland tegen gedaan en terugval in het laatste blok', () => {
  const iv = { basis: 'power', bouts: [{ avgW: 250 }, { avgW: 250 }, { avgW: 230 }] };
  assert.deepEqual(engine.boutExecution(iv, 3), { basis: 'power', detected: 3, planned: 3, allDone: true, lastVsEarlierPct: -8 });
  assert.equal(engine.boutExecution(iv, 4).allDone, false);
  assert.equal(engine.boutExecution({ bouts: [] }, 3), null);
});

test('todayPlacement: effect van de rit vandaag op TSB eind week, beendag met plafond', () => {
  const etl = {};
  for (let i = 0; i < 60; i++) etl[new Date(Date.UTC(2026, 9, 17 + i)).toISOString().slice(0, 10)] = 50;
  // Dinsdag 15 december 2026; week loopt tot zondag 20 december.
  const plan = {
    '2026-12-15': [duur({ timeOfDay: '18:00' })],
    '2026-12-16': [{ type: 'gym', split: 'legs' }],
    '2026-12-17': [ss({ timeOfDay: '18:00' })],
  };
  const legEvents = [{ startMs: Date.UTC(2026, 11, 16, 18), date: '2026-12-16', loadClass: 'heavy', score: 14, source: 'plan_default' }];
  const p = engine.todayPlacement(plan, '2026-12-15', { enduranceDailyETL: etl, legEvents });
  assert.equal(p.weekEnd, '2026-12-20');
  assert.ok(p.tsbWeekEnd < p.tsbWeekEndWithoutToday);
  assert.equal(p.todayEffect, Math.round((p.tsbWeekEnd - p.tsbWeekEndWithoutToday) * 10) / 10);
  assert.equal(p.legs.date, '2026-12-16');
  assert.equal(p.legs.executed, false);
  assert.equal(p.legs.nextRide.date, '2026-12-17');
  assert.equal(p.legs.nextRide.maxZone, 2);
  assert.equal(p.legs.nextRide.conflict, true);
  assert.equal(p.keySession.date, '2026-12-17');
  assert.equal(p.keySession.kind, 'sweetspotrit');
  assert.equal(p.keySession.conflict, true);
});

test('todayPlacement: oude beendag zonder plafond meer telt niet; zonder rit vandaag geen effect', () => {
  const plan = { '2026-12-18': [duur()] };
  const legEvents = [{ startMs: Date.UTC(2026, 11, 10, 18), date: '2026-12-10', loadClass: 'moderate', score: 5 }];
  const p = engine.todayPlacement(plan, '2026-12-15', { enduranceDailyETL: { '2026-12-14': 40 }, legEvents });
  assert.equal(p.legs, null);
  assert.equal(p.todayEffect, null);
  assert.equal(p.keySession, null);
});

test('runAiBlock: cacheTag maakt een entry met andere vingerafdruk ongeldig', async () => {
  const store = { k: { ts: Date.now(), tag: 'a', sections: [{ key: 'advies', label: 'Advies', text: 'oud' }], text: 'oud' } };
  let calls = 0;
  const deps = {
    callModel: async () => { calls++; return '{"kop":"Nieuw","vergelijking":"x.","plaatsing":"y.","advies":"z."}'; },
    readCache: async k => store[k] || null, writeCache: async (k, e) => { store[k] = e; },
  };
  const hit = await ai.runAiBlock({ cacheKey: 'k', cacheTag: 'a', role: 'r', context: {} }, deps);
  assert.equal(hit.cached, true);
  const miss = await ai.runAiBlock({ cacheKey: 'k', cacheTag: 'b', role: 'r', context: {} }, deps);
  assert.equal(miss.cached, false);
  assert.equal(calls, 1);
  assert.equal(store.k.tag, 'b');
});
