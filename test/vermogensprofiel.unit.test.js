'use strict';
// G20: GET /api/state/power-profile, zonder database. Watt, W/kg, rit en niveau
// moeten uit dezelfde inspanning van de laatste 12 maanden komen. Server.js
// start in een kindproces met ./db vervangen, zoals in weekplanroute.

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');
const engine = require('../engine');

const ROOT = path.join(__dirname, '..');
const SECRET = 'g20-test-geheim';

const BOOT = `
  const real = require('./db');
  const day = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const ride = (id, ago, sprint, power, src = 'measured') => ({
    id, type: 'Ride', start_date: day(ago) + 'T08:00:00Z', name: 'Rit ' + id,
    mmp: { v: 2, powerSource: src, date: day(ago), name: 'Rit ' + id, dur: 1300,
      mmpArray: Array.from({ length: 1300 }, (_, i) => i < 10 ? sprint : power) },
  });
  const user = { id: 1, username: 'eigenaar', settings: { ftp: 250, onboardingDone: true }, goals: {}, patterns: [], week_plan: {},
    week_availability: {}, ai_insights: {}, progression_levels: {}, workout_environment: {} };
  const stub = {
    pool: {},
    query: async (sql) => ({ rows: /from users/i.test(sql) ? [user] : [] }),
    getUserById: async () => user, getDefaultUser: async () => user,
    // 101 is de beste ooit maar ouder dan 12 maanden; 104 is geschat vermogen.
    getActivitiesLite: async () => [ride(101, 500, 1300, 400), ride(102, 200, 900, 260), ride(103, 20, 800, 280), ride(104, 10, 1500, 500, 'estimated')],
    getWeightMap: async () => ({ [day(500)]: 80, [day(200)]: 80, [day(20)]: 80 }),
  };
  const fake = {};
  for (const [k, v] of Object.entries(real)) fake[k] = stub[k] || (typeof v !== 'function' ? v : async () => (['getNutrition', 'getSleep'].includes(k) ? {} : []));
  require.cache[require.resolve('./db')].exports = fake;
  require('./server.js');
`;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
    srv.on('error', reject);
  });
}

describe('G20: vermogensprofiel over 12 maanden', () => {
  let child, base, log = '';

  before(async () => {
    const port = await freePort();
    base = `http://localhost:${port}`;
    child = spawn(process.execPath, ['-e', BOOT], {
      cwd: ROOT,
      env: { PATH: process.env.PATH, PORT: String(port), JWT_SECRET: SECRET, MULTI_USER_LOGIN: '1',
        AUTH_USERNAME: 'eigenaar', AUTH_PASSWORD_HASH: '$2a$04$' + 'a'.repeat(53), DATA_PATH: path.join(os.tmpdir(), 'g20-geen-data.json') },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', d => { log += d; });
    child.stderr.on('data', d => { log += d; });
    for (let i = 0; i < 100; i++) {
      try { await fetch(base + '/api/login', { method: 'POST' }); return; } catch { await new Promise(r => setTimeout(r, 100)); }
    }
    throw new Error('server startte niet:\n' + log);
  });

  after(() => { if (child) child.kill(); });

  test('watt, W/kg, rit en niveau horen bij dezelfde inspanning', async () => {
    const r = await fetch(base + '/api/state/power-profile', { headers: { cookie: 'peakform_session=' + jwt.sign({ uid: 1, username: 'eigenaar' }, SECRET) } });
    const text = await r.text();
    assert.equal(r.status, 200, text + '\n' + log);
    const best = Object.fromEntries(JSON.parse(text).durations.map(d => [d.key, d.best]));

    assert.deepEqual([best['5s'].watts, best['5s'].activityId, best['5s'].wattsPerKg], [900, '102', 11.25]);
    assert.equal(best['5s'].level, engine.powerProfileLevel(11.25, '5s').level);
    assert.deepEqual([best['5min'].watts, best['5min'].activityId], [280, '103']);
    // 20 min: gemeten watt op het scherm, niveau op 95% als FTP-maat.
    assert.deepEqual([best['20min'].watts, best['20min'].ftpWatts, best['20min'].wattsPerKg], [280, 266, 3.5]);
    assert.equal(best['20min'].level, engine.powerProfileLevel(3.33, '20min').level);
  });
});
