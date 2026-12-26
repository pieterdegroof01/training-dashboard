'use strict';
// PM1: vast weekpatroon. Puur deel (availability.js) plus de routes in een echt
// serverproces met ./db in het geheugen, zoals weekplanroute.unit.test.js.

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');
const { parseWeekPattern, mergeAvailabilityView, dayFollowsPattern, mirrorDay } = require('../availability');

const MA = '2026-07-13', ZO = '2026-07-19';
const { pattern } = parseWeekPattern([
  { day: 'saturday', minutes: 90, modalities: ['running'] },
  { day: 'tuesday', minutes: 45, modalities: ['running'], time_of_day: '18:00' },
], MA);
const dagen = v => v.map(s => [s.slot_date, s.minutes, s.source]);

describe('parseWeekPattern', () => {
  test('sorteert op dag en bewaart de ingangsdatum', () => {
    assert.deepEqual(pattern.slots.map(s => [s.day, s.time_of_day]), [['tuesday', '18:00'], ['saturday', null]]);
    assert.equal(pattern.from, MA);
  });
  test('lege lijst = geen patroon', () => assert.deepEqual(parseWeekPattern([], MA), { pattern: null }));
  test('weigert ongeldige invoer', () => {
    const ok = { day: 'monday', minutes: 60, modalities: ['cycling'], time_of_day: '07:00' };
    for (const bad of [{ day: 'maandag' }, { minutes: 10 }, { minutes: 361 }, { minutes: '60' }, { modalities: [] }, { modalities: ['zwemmen'] }, { time_of_day: '25:00' }]) {
      assert.ok(parseWeekPattern([{ ...ok, ...bad }], MA).error, JSON.stringify(bad));
    }
    assert.ok(parseWeekPattern([ok, ok], MA).error, 'dubbele starttijd');
    assert.ok(parseWeekPattern(null, MA).error);
    assert.ok(parseWeekPattern([null], MA).error);
  });
});

describe('mergeAvailabilityView met patroon', () => {
  test('vult elke volgende week, ook over de klokwissel', () => {
    assert.deepEqual(dagen(mergeAvailabilityView([], {}, MA, '2026-07-26', pattern)),
      [['2026-07-14', 45, 'pattern'], ['2026-07-18', 90, 'pattern'], ['2026-07-21', 45, 'pattern'], ['2026-07-25', 90, 'pattern']]);
    assert.deepEqual(dagen(mergeAvailabilityView([], {}, '2026-10-19', '2026-11-01', pattern)).map(d => d[0]),
      ['2026-10-20', '2026-10-24', '2026-10-27', '2026-10-31']);
  });
  test('geldt niet vóór de ingangsdatum', () => {
    assert.deepEqual(mergeAvailabilityView([], {}, '2026-07-06', '2026-07-12', pattern), []);
  });
  test('zelf ingevulde dag wint, bewust lege dag blijft leeg', () => {
    const db = [{ slot_date: '2026-07-14', minutes: 30, modalities: ['cycling'], source: 'concrete' }];
    assert.deepEqual(dagen(mergeAvailabilityView(db, { '2026-07-18': { leeg: true } }, MA, ZO, pattern)), [['2026-07-14', 30, 'concrete']]);
  });
  test('zonder patroon ongewijzigd, ook met een oude markering', () => {
    const db = [{ slot_date: '2026-07-14', minutes: 30, modalities: ['cycling'], source: 'concrete' }];
    assert.deepEqual(mergeAvailabilityView(db, { '2026-07-18': { leeg: true } }, MA, ZO), db);
  });
});

describe('mirrorDay', () => {
  test('lege dag krijgt alleen een markering als het patroon daar iets invult', () => {
    assert.deepEqual(mirrorDay({}, '2026-07-14', [], pattern), { '2026-07-14': { leeg: true } });
    assert.deepEqual(mirrorDay({}, '2026-07-15', [], pattern), {});
    assert.deepEqual(mirrorDay({ '2026-07-14': { cycling: true, maxDuration: 60 } }, '2026-07-14', [], null), {});
  });
  test('gelijk aan het patroon = volgt het patroon weer', () => {
    const zelfde = [{ minutes: 45, modalities: ['running'], time_of_day: '18:00' }];
    assert.ok(dayFollowsPattern(zelfde, pattern, '2026-07-14'));
    assert.deepEqual(mirrorDay({ '2026-07-14': { leeg: true } }, '2026-07-14', zelfde, pattern), {});
    assert.ok(!dayFollowsPattern(zelfde, null, '2026-07-14'));
  });
});

// Draait in het kindproces, vóór server.js. De klok staat op maandag, zodat de
// planner een hele week heeft, los van de dag waarop de test draait.
const BOOT = `
  const Echt = Date, off = Echt.parse('${MA}T08:00:00Z') - Echt.now();
  global.Date = class extends Echt { constructor(...a) { a.length ? super(...a) : super(Echt.now() + off); } static now() { return Echt.now() + off; } };
  const real = require('./db');
  const users = { 1: { id: 1, username: 'eigenaar', settings: { ftp: 250, hrMax: 190, onboardingDone: true }, goals: {}, patterns: [], week_plan: {},
    week_availability: {}, ai_insights: {}, progression_levels: {}, workout_environment: {} } };
  let slots = [];
  const kopie = v => JSON.parse(JSON.stringify(v));
  const stub = {
    pool: {},
    query: async (sql, params = []) => ({ rows: /from users/i.test(sql) ? Object.values(users).filter(u => String(u.id) === String(params[0])) : [] }),
    getUserById: async id => kopie(users[id]),
    getDefaultUser: async () => kopie(users[1]),
    getAvailabilitySlots: async (uid, from, to) => kopie(slots.filter(s => s.slot_date >= from && s.slot_date <= to)),
    replaceAvailabilitySlotsForDate: async (uid, date, list) => { slots = slots.filter(s => s.slot_date !== date).concat(list.map(s => ({ ...s, slot_date: date }))); },
    saveUserFields: async (id, fields) => { Object.assign(users[id], kopie(fields)); },
    replaceActivePrescriptions: async (id, p) => ({ inserted: p.length, superseded: 0 }),
  };
  const objects = ['getWeightMap', 'getNutrition', 'getSleep'];
  const fake = {};
  for (const [k, v] of Object.entries(real)) fake[k] = stub[k] || (typeof v !== 'function' ? v : async () => (objects.includes(k) ? {} : []));
  require.cache[require.resolve('./db')].exports = fake;
  require('./server.js');
`;
const SECRET = 'pm1-test-geheim';

describe('PM1: routes', () => {
  let child, base, log = '';
  const roep = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie: 'peakform_session=' + SESSIE }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: await r.json() };
  };
  const SESSIE = jwt.sign({ uid: 1, username: 'eigenaar', iat: Math.floor(Date.parse(MA + 'T07:00:00Z') / 1000) }, SECRET);
  const week = async (from, to) => dagen((await roep('GET', `/api/availability-slots?from=${from}&to=${to}`)).body);

  before(async () => {
    const port = await new Promise((resolve, reject) => {
      const srv = net.createServer();
      srv.listen(0, () => { const { port: p } = srv.address(); srv.close(() => resolve(p)); });
      srv.on('error', reject);
    });
    base = `http://localhost:${port}`;
    child = spawn(process.execPath, ['-e', BOOT], {
      cwd: path.join(__dirname, '..'),
      env: { PATH: process.env.PATH, PORT: String(port), JWT_SECRET: SECRET, MULTI_USER_LOGIN: '1', AUTH_USERNAME: 'eigenaar',
             AUTH_PASSWORD_HASH: '$2a$04$' + 'a'.repeat(53), DATA_PATH: path.join(os.tmpdir(), 'pm1-geen-data.json') },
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

  const slots = [
    { day: 'tuesday', minutes: 60, modalities: ['cycling'], time_of_day: '18:00' },
    { day: 'saturday', minutes: 150, modalities: ['cycling'] },
  ];

  test('patroon opslaan vult nieuwe weken en de planner plant erop', async () => {
    assert.match((await roep('POST', '/api/weekplan/generate', {})).body.message, /Geen beschikbare slots/);
    const r = await roep('PUT', '/api/week-pattern', { slots });
    assert.equal(r.status, 200, log);
    assert.equal(r.body.weekPattern.from, MA);
    assert.deepEqual(await week('2026-08-03', '2026-08-09'), [['2026-08-04', 60, 'pattern'], ['2026-08-08', 150, 'pattern']]);
    const plan = await roep('POST', '/api/weekplan/generate', {});
    assert.ok(plan.body.sessions.length > 0, JSON.stringify(plan.body).slice(0, 300) + log);
    const { weekPlan } = (await roep('GET', '/api/data')).body;
    const gepland = Object.keys(weekPlan).filter(d => weekPlan[d].length);
    assert.ok(gepland.length && gepland.every(d => ['2026-07-14', '2026-07-18'].includes(d)), gepland.join());
  });

  test('een losse week blijft aanpasbaar: korter, leeg en terug naar het patroon', async () => {
    await roep('POST', '/api/availability-slots', { date: '2026-07-21', slots: [{ minutes: 30, modalities: ['running'], time_of_day: '07:00' }] });
    await roep('POST', '/api/availability-slots', { date: '2026-07-25', slots: [] });
    assert.deepEqual(await week('2026-07-20', '2026-08-02'), [['2026-07-21', 30, 'concrete'], ['2026-07-28', 60, 'pattern'], ['2026-08-01', 150, 'pattern']]);
    await roep('POST', '/api/availability-slots', { date: '2026-07-25', slots: [{ minutes: 150, modalities: ['cycling'], time_of_day: null }] });
    assert.deepEqual(await week('2026-07-25', '2026-07-25'), [['2026-07-25', 150, 'pattern']]);
  });

  test('een ander patroon laat zelf ingevulde dagen staan', async () => {
    await roep('PUT', '/api/week-pattern', { slots: [{ day: 'tuesday', minutes: 75, modalities: ['cycling'] }] });
    assert.deepEqual(await week('2026-07-20', '2026-08-02'), [['2026-07-21', 30, 'concrete'], ['2026-07-28', 75, 'pattern']]);
  });

  test('ongeldig patroon geeft 400 en wijzigt niets', async () => {
    assert.equal((await roep('PUT', '/api/week-pattern', { slots: [{ day: 'tuesday', minutes: 5, modalities: ['cycling'] }] })).status, 400);
    assert.deepEqual(await week('2026-07-28', '2026-07-28'), [['2026-07-28', 75, 'pattern']]);
  });

  test('een formulier met een oude kopie van settings zet het patroon niet terug', async () => {
    await roep('POST', '/api/data', { settings: { ftp: 260, weekPattern: null } });
    const { settings } = (await roep('GET', '/api/data')).body;
    assert.equal(settings.ftp, 260);
    assert.equal(settings.weekPattern.slots[0].minutes, 75);
  });

  test('vaste sessie op een patroondag: geen tweede rit in hetzelfde tijdvak', async () => {
    await roep('PUT', '/api/week-pattern', { slots });
    const r = await roep('PUT', '/api/fixed-sessions', { fixedSessions: [{ day: 'saturday', modality: 'cycling', zone: 'Z3', duration: 150 }] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await roep('POST', '/api/weekplan/generate', {});
    const { weekPlan } = (await roep('GET', '/api/data')).body;
    assert.deepEqual(weekPlan['2026-07-18'].map(s => s.source), ['fixed']);
    assert.ok(weekPlan['2026-07-14'].length === 1, 'de vrije dinsdag wordt wel gepland');
  });

  test('lege lijst zet het patroon uit, losse dagen blijven', async () => {
    assert.deepEqual((await roep('PUT', '/api/week-pattern', { slots: [] })).body, { weekPattern: null });
    assert.deepEqual(await week('2026-07-20', '2026-08-30'), [['2026-07-21', 30, 'concrete']]);
  });
});
