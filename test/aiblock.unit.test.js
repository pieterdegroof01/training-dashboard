'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../aiBlock');
const { similarActivities, activityTrendContext, buildDailyETLSeries, activityPlacement, intensityBand, workBoutSummary } = require('../engine');

test('collectNumbers: getallen uit context, zonder id en ISO-datum, teken telt niet', () => {
  const set = ai.collectNumbers({ id: 999, delta: { efPct: -4.2 }, datum: '2026-12-10', naam: 'Rit 3x10', n: [5] });
  assert.deepEqual([...set].sort(), ['10', '3', '4.2', '5']);
});

test('verifyText: zin met onbekend, los of al getoond getal valt weg', () => {
  const allowed = new Set(['4.2', '6', '250']);
  const r = ai.verifyText('EF lag [[4,2%]] hoger in Z2. Hartslag [[−6 bpm]]. Dit was 10 dagen geleden. NP [[260 W]]. Vermogen [[250 W]].', allowed, new Set(['250']));
  assert.equal(r.text, 'EF lag [[4,2%]] hoger in Z2. Hartslag [[−6 bpm]].');
  assert.equal(r.dropped.length, 3);
});

test('processResponse: JSON met kop en onderdelen; kop met getal vervalt', () => {
  const ctx = { delta: 3 };
  const raw = 'Hier: {"kop":"Rustige duurrit, 3 keer","vergelijking":"[[3 bpm]] lager.","plaatsing":"Morgen beendag.","advies":"Rij [[4]] blokken."}';
  const r = ai.processResponse(raw, { context: ctx });
  assert.equal(r.verdict, null);
  assert.deepEqual(r.sections.map(s => s.key), ['vergelijking', 'plaatsing']);
  assert.equal(r.text, '3 bpm lager. Morgen beendag.');
  assert.equal(ai.processResponse('geen json', { context: ctx }), null);
});

test('runAiBlock: cache-hit slaat het model over, anders schrijft hij de cache', async () => {
  const store = {};
  let calls = 0;
  const deps = {
    callModel: async ({ system, user }) => { calls++; assert.match(system, /\[\[/); assert.match(user, /^CONTEXT/); return '{"kop":"Goed","vergelijking":"Gelijk.","plaatsing":"Rustig.","advies":"Slapen."}'; },
    readCache: async k => store[k] || null,
    writeCache: async (k, v) => { store[k] = v; },
  };
  const a = await ai.runAiBlock({ cacheKey: 'k', role: 'Coach.', context: {} }, deps);
  assert.equal(a.cached, false);
  const b = await ai.runAiBlock({ cacheKey: 'k', role: 'Coach.', context: {} }, deps);
  assert.equal(b.cached, true);
  assert.equal(calls, 1);
});

test('stampHit: alleen gelijke stempel binnen de ttl telt als hit (laadtijd maatregel 2)', async () => {
  const store = {};
  const deps = {
    callModel: async () => '{"kop":"Goed","vergelijking":"Gelijk.","plaatsing":"Rustig.","advies":"Slapen."}',
    readCache: async k => store[k] || null,
    writeCache: async (k, v) => { store[k] = v; },
  };
  await ai.runAiBlock({ cacheKey: 'k', cacheTag: 't1', cacheStamp: 's1', role: 'Coach.', context: {} }, deps);
  const hit = store.k;
  assert.equal(hit.stamp, 's1');
  assert.equal(hit.tag, 't1');
  const ttl = 6 * 3600e3;
  assert.equal(ai.stampHit(hit, 's1', ttl), true);
  assert.equal(ai.stampHit(hit, 's2', ttl), false, 'andere invoer');
  assert.equal(ai.stampHit(hit, null, ttl), false, 'stempel mislukt: oude route');
  assert.equal(ai.stampHit(hit, 's1', ttl, hit.ts + ttl + 1), false, 'ttl verlopen');
  assert.equal(ai.stampHit({ ...hit, stamp: undefined }, undefined, ttl), false, 'entry zonder stempel');
  assert.equal(ai.stampHit(null, 's1', ttl), false);
  // Zonder cacheStamp blijft de entry zoals hij was.
  await ai.runAiBlock({ cacheKey: 'k2', cacheTag: 't1', role: 'Coach.', context: {} }, deps);
  assert.equal('stamp' in store.k2, false);
});

const settings = { ftp: 250 };
const ride = (id, day, min, np, hr, extra = {}) => ({
  id, type: 'Ride', start_date: `2026-12-${day}T08:00:00Z`, moving_time: min * 60,
  weighted_average_watts: np, average_watts: np - 10, average_heartrate: hr, powerSource: 'measured', ...extra,
});

test('intensityBand: IF-equivalent op de zonegrenzen', () => {
  assert.equal(intensityBand(ride(1, 10, 90, 175, 130), settings).key, 'duur');     // IF 0,70
  assert.equal(intensityBand(ride(1, 10, 60, 215, 150), settings).key, 'tempo');    // IF 0,86
  assert.equal(intensityBand(ride(1, 10, 60, 240, 160), settings).key, 'drempel');  // IF 0,96
});

test('similarActivities: zelfde band en duur, laatste drie, verschil met gemiddelde', () => {
  const acts = [
    ride(1, '01', 90, 175, 135), ride(2, '03', 95, 170, 134), ride(3, '05', 85, 172, 136), ride(4, '07', 88, 176, 135),
    ride(5, '06', 40, 175, 130),          // te kort
    ride(6, '08', 90, 230, 160),          // andere band
    { ...ride(7, '08', 90, 175, 130), type: 'Run' },
    ride(8, '02', 40, 263, 170),          // legt de gemeten FTP op 250 (0,95 x 263)
  ];
  const cur = ride(9, 10, 90, 178, 130);
  const r = similarActivities(cur, [...acts, cur], settings);
  assert.equal(r.band, 'duur');
  assert.deepEqual(r.sessions.map(s => s.id), ['4', '3', '2']);
  assert.equal(r.delta.avgHRBpm, -5);
  assert.ok(r.delta.efPct > 0);
});

test('similarActivities en activityTrendContext: belasting met de FTP op de ritdatum, zoals de vormcurve', () => {
  const acts = [ride(8, '02', 40, 263, 170), ...['03', '05', '07'].map((d, i) => ride(i + 1, d, 90, 175, 135))];
  const cur = ride(9, 10, 90, 175, 130);
  const all = [...acts, cur];
  const oud = { ftp: 200 }; // ingestelde FTP loopt achter op de meting
  const { enduranceDailyETL } = buildDailyETLSeries(all, [], oud);
  assert.equal(similarActivities(cur, all, oud).sessions[0].load, enduranceDailyETL['2026-12-07']);
  assert.equal(activityTrendContext(cur, all, oud).load.value, enduranceDailyETL['2026-12-10']);
});

test('similarActivities: werkblokken tegen de laatste sessie met blokken', () => {
  const prev = ride(1, '03', 60, 215, 150);
  const cur = ride(2, 10, 60, 216, 149);
  const boutsById = { '1': { basis: 'power', count: 4, workMin: 32, avgW: 240, avgHR: 160 } };
  const currentBouts = workBoutSummary({ basis: 'power', bouts: [{ durS: 480, avgW: 250, avgHR: 158 }, { durS: 480, avgW: 246, avgHR: 160 }] });
  const r = similarActivities(cur, [prev, cur], settings, { boutsById, currentBouts });
  assert.equal(currentBouts.avgW, 248);
  assert.equal(r.delta.bouts.avgWDelta, 8);
  assert.equal(r.delta.bouts.countThen, 4);
});

test('activityPlacement: komende twee dagen, beendag en rest van het weekdoel', () => {
  const act = ride(9, 15, 90, 178, 130); // dinsdag 15 december
  const weekPlan = {
    '2026-12-15': [{ type: 'cycling', targetTSS: 80, matchedActivityId: 9 }],
    '2026-12-16': [{ type: 'strength', title: 'Legs', split: 'legs' }],
    '2026-12-17': [{ type: 'cycling', title: 'Sweet spot', targetTSS: 90, duration: 75 }],
    '2026-12-19': [{ type: 'cycling', title: 'Duur', targetTSS: 120 }],
    '2026-12-20': [{ type: 'running', targetTSS: 40, missed: true }],
  };
  const now = Date.parse('2026-12-15T18:00:00Z');
  const p = activityPlacement(act, weekPlan, { enduranceDailyETL: { '2026-12-14': 50, '2026-12-15': 90 }, activities: [act], nowMs: now });
  assert.equal(p.recent, true);
  assert.deepEqual(p.next48.map(n => [n.dayOffset, n.title, n.legs]), [[1, 'Legs', true], [2, 'Sweet spot', false]]);
  assert.deepEqual(p.week, { plannedTSS: 290, doneTSS: 140, remainingPlannedTSS: 210, remainingSessions: 2 });
  assert.deepEqual(activityPlacement(act, weekPlan, { nowMs: now + 10 * 864e5 }), { recent: false });
});
