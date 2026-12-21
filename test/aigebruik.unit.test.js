'use strict';
// MU4: AI-gebruik per gebruiker (aiUsage.js) en het atletenprofiel uit de data
// (athleteProfile.js). DB-deel op pg-mem; server.js wordt alleen van schijf gelezen.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { newDb } = require('pg-mem');

const aiUsageLib = require('../aiUsage');
const { athleteProfile, describeAthlete, sportHours } = require('../athleteProfile');

const SERVER_JS = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const COACHCHAT_JS = fs.readFileSync(path.join(__dirname, '..', 'coachChat.js'), 'utf8');

describe('aiUsage: kosten', () => {
  test('sonnet 5.5: input, output en cache tegen de prijslijst', () => {
    const c = aiUsageLib.costUsd('claude-sonnet-5-5', {
      input_tokens: 1_000_000, output_tokens: 100_000, cache_creation_input_tokens: 0, cache_read_input_tokens: 1_000_000,
    });
    assert.equal(Number(c.toFixed(6)), 2 + 1 + 0.1);
  });
  test('onbekend model rekent met de sonnet-prijs', () => {
    assert.equal(aiUsageLib.costUsd('claude-onbekend', { input_tokens: 1e6 }), 2);
  });
  test('maand in Nederlandse tijd: 31 dec 23:30 UTC is al januari', () => {
    assert.equal(aiUsageLib.monthKey(new Date('2026-12-31T23:30:00Z')), '2027-01');
    assert.equal(aiUsageLib.monthKey(new Date('2026-12-31T22:30:00Z')), '2026-12');
  });
  test('eigenaar onbegrensd, anderen standaard of eigen limiet', () => {
    assert.equal(aiUsageLib.effectiveLimit({ isOwner: true, storedLimit: 1 }), null);
    assert.equal(aiUsageLib.effectiveLimit({ isOwner: false, storedLimit: null }), aiUsageLib.defaultLimitUsd());
    assert.equal(aiUsageLib.effectiveLimit({ isOwner: false, storedLimit: '7.50' }), 7.5);
  });
});

describe('aiUsage: registratie en budget (pg-mem)', () => {
  async function setup() {
    const mem = newDb();
    const { Pool } = mem.adapters.createPg();
    const pool = new Pool();
    await pool.query(`CREATE TABLE users (id BIGSERIAL PRIMARY KEY, username TEXT UNIQUE NOT NULL)`);
    for (const stmt of aiUsageLib.SCHEMA_SQL.split(';').map(x => x.replace(/--.*$/gm, '').trim()).filter(Boolean)) {
      await pool.query(stmt);
    }
    await pool.query(`INSERT INTO users (username) VALUES ('pieter'), ('vriendin')`);
    return aiUsageLib.createAiUsage({ query: (t, p) => pool.query(t, p) });
  }

  test('record telt op per maand en assertBudget stopt bij de limiet', async () => {
    const u = await setup();
    await u.setLimit(2, 0.05);
    await u.assertBudget(2, { isOwner: false });
    await u.record(2, 'coachchat', 'claude-sonnet-5-5', { input_tokens: 10_000, output_tokens: 3_000 });
    const t = await u.monthTotals(2);
    assert.equal(t.calls, 1);
    assert.equal(Number(t.costUsd.toFixed(4)), 0.05);
    await assert.rejects(() => u.assertBudget(2, { isOwner: false }), err => err.code === 'AI_BUDGET' && err.status === 429);
    // vorige maand telt niet mee
    assert.equal((await u.monthTotals(2, '2000-01')).calls, 0);
  });

  test('eigenaar wordt nooit tegengehouden', async () => {
    const u = await setup();
    await u.record(1, 'weekrapport', 'claude-sonnet-5-5', { input_tokens: 50_000_000 });
    await u.assertBudget(1, { isOwner: true });
  });

  test('overzicht: eigenaar onbegrensd, ander met standaardlimiet', async () => {
    const u = await setup();
    const rows = await u.overview([{ id: 1, username: 'pieter' }, { id: 2, username: 'vriendin' }], async id => String(id) === '1');
    assert.equal(rows[0].limitUsd, null);
    assert.equal(rows[1].limitIsDefault, true);
    await u.setLimit(2, 10);
    assert.equal((await u.overview([{ id: 2, username: 'vriendin' }], async id => String(id) === '1'))[0].limitUsd, 10);
  });
});

describe('server.js: één weg naar Anthropic', () => {
  test('api.anthropic.com komt alleen in anthropicMessages voor', () => {
    assert.equal(SERVER_JS.split('api.anthropic.com').length - 1, 1);
    const a = SERVER_JS.indexOf('async function anthropicMessages(');
    const b = SERVER_JS.indexOf('api.anthropic.com');
    assert.ok(a >= 0 && b > a && b - a < 600);
  });
  test('anthropicMessages controleert het budget vóór en registreert ná de aanroep', () => {
    const body = SERVER_JS.slice(SERVER_JS.indexOf('async function anthropicMessages('), SERVER_JS.indexOf('async function callClaude('));
    assert.ok(body.indexOf('assertBudget') < body.indexOf('axios.post'));
    assert.ok(body.indexOf('aiUsage.record') > body.indexOf('axios.post'));
    assert.ok(body.includes('model: ANTHROPIC_MODEL'));
  });
  test('geen vaste atletenbeschrijving meer in de prompts', () => {
    for (const src of [SERVER_JS, COACHCHAT_JS]) {
      assert.ok(!/time-crunched (hybride )?atleet die fietst/.test(src));
      assert.ok(!src.includes('concurrent training (fietsen, hardlopen, kracht)'));
      assert.ok(!src.includes('voor een fietser die ook krachttraint'));
    }
  });
  test('limiet zetten alleen voor de eigenaar', () => {
    assert.ok(SERVER_JS.includes("app.put('/api/ai-usage/:userId/limit', requireOwner,"));
  });
});

describe('athleteProfile', () => {
  const today = '2026-12-21';
  const act = (type, date, min) => ({ type, start_date: date + 'T08:00:00Z', moving_time: min * 60 });

  test('loopt meer dan ze fietst: hardlopen eerst', () => {
    const acts = [act('Run', '2026-12-01', 300), act('Run', '2026-12-10', 300), act('Ride', '2026-12-05', 120)];
    const hevy = [{ start_time: '2026-12-02T18:00:00Z', end_time: '2026-12-02T19:00:00Z' }];
    const p = athleteProfile(acts, hevy, today);
    assert.deepEqual(p.order, ['run', 'ride', 'strength']);
    assert.equal(p.description, 'hybride atleet die vooral hardloopt en daarnaast fietst en krachttraint');
    assert.equal(p.sports, 'hardlopen, fietsen, kracht');
  });

  test('ongeveer gelijk: geen "vooral"', () => {
    assert.equal(describeAthlete({ ride: 5, run: 4, strength: 0 }), 'hybride atleet die fietst en hardloopt');
  });

  test('buiten het venster van 12 weken telt niet; Strava-kracht alleen zonder Hevy', () => {
    const h = sportHours([act('Ride', '2026-01-01', 600), act('WeightTraining', '2026-12-10', 60)], [], today);
    assert.equal(h.ride, 0);
    assert.equal(h.strength, 1);
    const h2 = sportHours([act('WeightTraining', '2026-12-10', 60)], [{ start_time: '2026-12-10T08:00:00Z', end_time: '2026-12-10T08:30:00Z' }], today);
    assert.equal(h2.strength, 0.5);
  });

  test('zonder data geen sporten', () => {
    assert.equal(athleteProfile([], [], today).description, 'atleet die nog weinig trainingsdata heeft');
  });
});
