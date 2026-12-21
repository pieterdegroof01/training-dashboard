'use strict';
// MU2b: POST /api/weekplan/generate echt aanroepen, zonder database.
//
// De route gaf sinds MU2 500 "req is not defined": de helper las reqUser(req)
// terwijl req niet werd doorgegeven. De isolatietest liep alleen GET-routes na
// en draait alleen met TEST_DATABASE_URL. Deze test draait altijd: server.js
// start in een kindproces met ./db vervangen door een geheugenversie met twee
// gebruikers, en schrijfacties komen als regel op stdout terug.

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');

const ROOT = path.join(__dirname, '..');
const SECRET = 'mu2b-test-geheim';

// Draait in het kindproces, vóór server.js.
const BOOT = `
  const real = require('./db');
  const days = ['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
  const user = (id, username, ftp) => ({
    id, username, settings: { ftp, hrMax: 190, onboardingDone: true }, goals: {}, patterns: [], week_plan: {},
    week_availability: {}, ai_insights: {}, progression_levels: {}, workout_environment: {},
  });
  const users = { 1: user(1, 'eigenaar', 300), 2: user(2, 'tweede', 200) };
  const out = (fn, args) => console.log('SCHRIJF ' + JSON.stringify({ fn, args }));
  const stub = {
    pool: {},
    // auth.js zoekt de sessiegebruiker via query op de users-tabel.
    query: async (sql, params = []) => ({ rows: /from users/i.test(sql) ? Object.values(users).filter(u => String(u.id) === String(params[0])) : [] }),
    getUserById: async id => users[id] || null,
    getDefaultUser: async () => users[1],
    getAvailabilitySlots: async (uid, from) => Array.from({ length: 7 }, (_, i) => {
      const d = new Date(from + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + i);
      return { slot_date: d.toISOString().slice(0, 10), minutes: 60, modalities: ['cycling'], time_of_day: '18:00' };
    }),
    saveUserFields: async (id, fields) => { out('saveUserFields', [id, Object.keys(fields), fields.week_plan]); Object.assign(users[id], fields); },
    replaceActivePrescriptions: async (id, p) => { out('replaceActivePrescriptions', [id, p.length]); return { inserted: p.length, superseded: 0 }; },
  };
  const objects = ['getWeightMap', 'getNutrition', 'getSleep'];
  const fake = {};
  for (const [k, v] of Object.entries(real)) {
    fake[k] = stub[k] || (typeof v !== 'function' ? v : async () => (objects.includes(k) ? {} : []));
  }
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

describe('MU2b: POST /api/weekplan/generate', () => {
  let child, base, log = '';

  before(async () => {
    const port = await freePort();
    base = `http://localhost:${port}`;
    child = spawn(process.execPath, ['-e', BOOT], {
      cwd: ROOT,
      env: {
        PATH: process.env.PATH, PORT: String(port), JWT_SECRET: SECRET, MULTI_USER_LOGIN: '1', AUTH_BYPASS_IPS: '203.0.113.7',
        AUTH_USERNAME: 'eigenaar', AUTH_PASSWORD_HASH: '$2a$04$' + 'a'.repeat(53),
        DATA_PATH: path.join(os.tmpdir(), 'mu2b-geen-data.json'),
      },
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

  for (const [uid, username] of [[1, 'eigenaar'], [2, 'tweede']]) {
    test(`maakt een plan voor de ingelogde gebruiker (${username})`, async () => {
      log = '';
      const r = await fetch(base + '/api/weekplan/generate', {
        method: 'POST',
        headers: { cookie: 'peakform_session=' + jwt.sign({ uid, username }, SECRET) },
      });
      const text = await r.text();
      assert.equal(r.status, 200, text + '\n' + log);
      assert.ok(JSON.parse(text).sessions.length > 0, 'geen sessies: ' + text.slice(0, 200));

      const writes = log.split('\n').filter(l => l.startsWith('SCHRIJF ')).map(l => JSON.parse(l.slice(8)));
      const plan = writes.find(w => w.fn === 'saveUserFields' && w.args[1].includes('week_plan'));
      assert.ok(plan, 'weekplan niet opgeslagen');
      assert.ok(Object.values(plan.args[2]).flat().length > 0, 'opgeslagen weekplan is leeg');
      assert.ok(writes.some(w => w.fn === 'replaceActivePrescriptions'), 'geen voorschriften geschreven');
      assert.ok(writes.every(w => w.args[0] === uid), 'geschreven bij een andere gebruiker: ' + JSON.stringify(writes.map(w => [w.fn, w.args[0]])));
    });
  }

  // AUD6: het bypass-IP won van de login, dus de tweede gebruiker kreeg vanaf
  // dat adres de gegevens van de eigenaar.
  test('een login gaat voor op een bypass-IP', async () => {
    const schrijver = async (cookie) => {
      log = '';
      const r = await fetch(base + '/api/weekplan/generate', {
        method: 'POST', headers: { 'x-forwarded-for': '203.0.113.7', ...(cookie ? { cookie } : {}) },
      });
      assert.equal(r.status, 200, await r.text());
      return [...new Set(log.split('\n').filter(l => l.startsWith('SCHRIJF ')).map(l => JSON.parse(l.slice(8)).args[0]))];
    };
    assert.deepEqual(await schrijver('peakform_session=' + jwt.sign({ uid: 2, username: 'tweede' }, SECRET)), [2]);
    assert.deepEqual(await schrijver(null), [1]);
  });
});
