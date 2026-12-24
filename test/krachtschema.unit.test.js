'use strict';
// KR3: eigen krachtschema uit Hevy-routines of zelf ingevuld, met beenbelasting
// uit de oefeningen. Hevy is hier nagebootst in de vorm van de openapi-spec.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const os = require('os');
const net = require('net');
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');
const K = require('../strengthPlan');

const T = {
  SQ: { title: 'Squat (Barbell)', primary: 'quadriceps', secondary: ['glutes'] },
  BP: { title: 'Bench Press (Barbell)', primary: 'chest', secondary: ['triceps'] },
};
const set = (o = {}) => ({ index: 0, type: 'normal', weight_kg: 80, reps: 8, distance_meters: null, duration_seconds: null, ...o });
const routine = (id, title, tpl, sets, updated_at = '2026-12-01T10:00:00Z') => ({ id, title, folder_id: null, updated_at,
  exercises: [{ index: 0, title: T[tpl].title, exercise_template_id: tpl, rest_seconds: 90, superset_id: null, sets }] });
const eigen = (title, n = 3, extra = {}) => ({ title, sets: Array.from({ length: n }, () => ({ reps: 8 })), ...extra });
const NU = '2026-12-24T12:00:00Z';
const parse = (trainings, opts = {}) => K.parseStrengthPlan(trainings, { nowIso: NU, ...opts });

describe('KR3: schema lezen', () => {
  test('Hevy-routine en eigen training op volgorde, met herhalingsbereik', () => {
    const r = routine('r1', ' Leg day ', 'SQ', [set({ type: 'warmup', reps: 5 }), set({ reps: null, rep_range: { start: 8, end: 12 } })]);
    const { plan } = parse([{ hevyRoutineId: 'r1' }, { name: 'Boven', exercises: [eigen('Bankdrukken')] }], { routines: [r] });
    assert.deepEqual(plan.trainings.map(t => [t.id, t.name, t.source]), [['hevy-r1', 'Leg day', 'hevy'], ['eigen-1', 'Boven', 'eigen']]);
    assert.deepEqual(plan.trainings[0].exercises[0].sets[1], { type: 'normal', reps: 8, repsMax: 12, weightKg: 80, seconds: null });
    assert.deepEqual(K.strengthPlanView(plan, T).trainings.map(t => t.letter), ['A', 'B']);
  });
  test('id blijft bij omwisselen, een nieuwe training krijgt een vrij nummer', () => {
    const { plan } = parse([{ name: 'X', exercises: [eigen('Row')] }, { name: 'Y', exercises: [eigen('Row')] }]);
    const om = parse([plan.trainings[1], { name: 'Z', exercises: [eigen('Row')] }], { current: plan }).plan;
    assert.deepEqual(om.trainings.map(t => t.id), ['eigen-2', 'eigen-3']);
  });
  test('zonder verse routines blijft de bewaarde kopie; onbekend is een fout', () => {
    const { plan } = parse([{ hevyRoutineId: 'r1' }], { routines: [routine('r1', 'A', 'SQ', [set()])] });
    assert.deepEqual(parse([{ hevyRoutineId: 'r1' }], { current: plan }).plan.trainings, plan.trainings);
    assert.equal(parse([{ hevyRoutineId: 'r2' }], { current: plan }).missingRoutine, true);
  });
  test('foute invoer wordt geweigerd, lege lijst is uit', () => {
    assert.equal(parse([]).plan, null);
    const met = ex => [{ name: 'A', exercises: [ex] }];
    for (const [t, re] of [
      [undefined, /lijst/], [[null], /naam/], [[{ name: 'A', exercises: [] }], /oefeningen/], [met(null), /naam/],
      [met({ title: 'Row', sets: [] }), /sets/], [met({ title: 'Row', sets: [null] }), /herhalingen of een duur/],
      [met({ title: 'Row', sets: [{ reps: 0 }] }), /1 tot 100/], [met({ title: 'Row', sets: [{ reps: '8' }] }), /1 tot 100/],
      [met({ title: 'Row', sets: [{ reps: 8, repsMax: 6 }] }), /onder het laagste/], [met(eigen('Row', 1, { muscle: 'benen' })), /spiergroep/],
    ]) assert.match(parse(t).error, re, JSON.stringify(t));
    const r = [routine('r1', 'A', 'SQ', [set()]), routine('r2', 'Leeg', 'SQ', [])];
    assert.match(parse([{ hevyRoutineId: 'r1' }, { hevyRoutineId: 'r1' }], { routines: r }).error, /staat al/);
    assert.match(parse([{ hevyRoutineId: 'r2' }], { routines: r }).error, /geen sets/);
    assert.ok(parse(met({ title: 'Plank', sets: [{ seconds: 45 }, { type: 'failure' }] })).plan);
  });
});

describe('KR3: beenbelasting', () => {
  const load = (exercises, tpl = {}) => K.trainingLegLoad(parse([{ name: 'Leg day', exercises }]).plan.trainings[0], tpl);
  test('volgt de oefeningen, niet de naam', () => {
    // 3 sets squat x 1,5 op RPE 8 = 4,5 (matig); alleen bankdrukken = 0.
    const hevy = (tpl, sets) => K.trainingFromRoutine(routine('r', 'Leg day', tpl, sets));
    const squat = K.trainingLegLoad(hevy('SQ', [set({ type: 'warmup' }), set(), set(), set()]), T);
    assert.deepEqual([squat.score, squat.loadClass, squat.countedSets, squat.z2Hours], [4.5, 'moderate', 3, 24]);
    const bench = K.trainingLegLoad(hevy('BP', [set(), set(), set()]), T);
    assert.deepEqual([bench.score, bench.loadClass, bench.unknownExercises], [0, 'light', []]);
  });
  test('zelf ingevuld: titel, gekozen spiergroep of bekende template', () => {
    assert.equal(load([eigen('Squat')]).score, 4.5);
    assert.equal(load([eigen('squat (barbell)')], T).score, 4.5);
    assert.equal(load([eigen('Sissy ding', 3, { muscle: 'quadriceps' })]).score, 3);
    assert.equal(load([eigen('Deadlift', 3, { muscle: 'lower_back' })]).score, 4.5);
    assert.deepEqual(load([eigen('Bankdrukken', 3, { muscle: 'chest' })]).unknownExercises, []);
  });
  test('zonder spiergroep heet een onbekende oefening onbekend, niet licht', () => {
    assert.deepEqual(load([eigen('Beenpers'), eigen('Squat')]).unknownExercises, ['Beenpers']);
  });
});

test('KR3: verversen neemt alleen echte wijzigingen over', () => {
  const r1 = routine('r1', 'A', 'SQ', [set()]);
  const plan = parse([{ hevyRoutineId: 'r1' }, { name: 'B', exercises: [eigen('Row')] }], { routines: [r1] }).plan;
  assert.equal(K.refreshFromRoutines(plan, [r1], 'later'), null);
  assert.equal(K.refreshFromRoutines(plan, [], 'later'), null);
  assert.equal(K.refreshFromRoutines(null, [r1], 'later'), null);
  assert.equal(K.refreshFromRoutines(plan, [routine('r1', 'A', 'SQ', [])], 'later'), null);
  const nieuw = K.refreshFromRoutines(plan, [routine('r1', 'A2', 'SQ', [set(), set()], '2026-12-20T10:00:00Z')], 'later');
  assert.deepEqual([nieuw.updatedAt, nieuw.trainings[0].name, nieuw.trainings[0].exercises[0].sets.length], ['later', 'A2', 2]);
  assert.deepEqual(nieuw.trainings[1], plan.trainings[1]);
});

// Draait in het kindproces, vóór server.js: database en Hevy nagebootst.
// Gebruiker 1 (eigenaar) heeft een Hevy-sleutel, gebruiker 2 niet. De naam van de
// routine 'stand' stuurt het gedrag van Hevy: ok, gewijzigd of stuk.
const BOOT = `
  const T = ${JSON.stringify(T)};
  const real = require('./db');
  const users = {};
  for (const [id, username] of [[1, 'eigenaar'], [2, 'tweede']]) users[id] = { id, username, settings: { ftp: 250 }, goals: {}, patterns: [], week_plan: {},
    week_availability: {}, ai_insights: {}, progression_levels: {}, workout_environment: {} };
  const templates = {};
  const kopie = v => JSON.parse(JSON.stringify(v));
  const stub = {
    pool: {},
    query: async (sql, params = []) => ({ rows: /from users/i.test(sql) ? Object.values(users).filter(u => String(u.id) === String(params[0])) : [] }),
    getUserById: async id => kopie(users[id]),
    getDefaultUser: async () => kopie(users[1]),
    getUserIntegration: async () => null,
    getExerciseTemplates: async () => kopie(templates),
    upsertExerciseTemplate: async (uid, t) => { templates[t.id] = { title: t.title, primary: t.primary_muscle_group, secondary: t.secondary_muscle_groups }; },
    saveUserFields: async (id, fields) => { Object.assign(users[id], kopie(fields)); },
    saveUserSetting: async (id, key, value) => { if (value == null) delete users[id].settings[key]; else users[id].settings[key] = kopie(value); },
  };
  const objects = ['getWeightMap', 'getNutrition', 'getSleep'];
  const fake = {};
  for (const [k, v] of Object.entries(real)) fake[k] = stub[k] || (typeof v !== 'function' ? v : async () => (objects.includes(k) ? {} : []));
  require.cache[require.resolve('./db')].exports = fake;
  let stand = 'ok';
  require('axios').get = async (url, opts = {}) => {
    const fout = status => Object.assign(new Error('HTTP ' + status), { response: { status } });
    if (opts.headers?.['api-key'] !== 'sleutel') throw fout(401);
    if (url.endsWith('/v1/workouts')) return { data: { workouts: [] } };
    const tpl = /exercise_templates\\/(\\w+)$/.exec(url)?.[1];
    if (tpl) return { data: { id: tpl, title: T[tpl].title, primary_muscle_group: T[tpl].primary, secondary_muscle_groups: T[tpl].secondary } };
    if (!url.endsWith('/v1/routines')) throw fout(404);
    if (stand === 'stuk') throw fout(500);
    const { page, pageSize } = opts.params;
    if (pageSize > 10) throw fout(400);
    const alle = Array.from({ length: 12 }, (_, i) => ({ id: 'r' + i, title: 'Routine ' + i, updated_at: stand, exercises: [{ index: 0,
      title: i % 2 ? T.BP.title : T.SQ.title, exercise_template_id: i % 2 ? 'BP' : 'SQ',
      sets: Array.from({ length: stand === 'gewijzigd' ? 8 : 3 }, () => ({ type: 'normal', reps: 8, weight_kg: 80 })) }] }));
    return { data: { page, page_count: 2, routines: alle.slice((page - 1) * 10, page * 10) } };
  };
  process.stdin.on('data', d => { stand = String(d).trim(); });
  require('./server.js');
`;
const SECRET = 'kr3-test-geheim';

describe('KR3: routes', () => {
  let child, base, log = '';
  const cookie = (uid, username) => 'peakform_session=' + jwt.sign({ uid, username }, SECRET);
  const roep = async (method, url, body, c = cookie(1, 'eigenaar')) => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie: c }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: await r.json() };
  };
  const hevy = async stand => { child.stdin.write(stand + '\n'); await new Promise(r => setTimeout(r, 100)); };
  const TWEE = cookie(2, 'tweede');

  before(async () => {
    const port = await new Promise((resolve, reject) => {
      const srv = net.createServer();
      srv.listen(0, () => { const { port: p } = srv.address(); srv.close(() => resolve(p)); });
      srv.on('error', reject);
    });
    base = `http://localhost:${port}`;
    child = spawn(process.execPath, ['-e', BOOT], {
      cwd: path.join(__dirname, '..'),
      env: { PATH: process.env.PATH, PORT: String(port), JWT_SECRET: SECRET, MULTI_USER_LOGIN: '1', AUTH_USERNAME: 'eigenaar', HEVY_API_KEY: 'sleutel',
             AUTH_PASSWORD_HASH: '$2a$04$' + 'a'.repeat(53), DATA_PATH: path.join(os.tmpdir(), 'kr3-geen-data.json') },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    child.stdout.on('data', d => { log += d; });
    child.stderr.on('data', d => { log += d; });
    for (let i = 0; i < 100; i++) {
      try { await fetch(base + '/api/login', { method: 'POST' }); return; } catch { await new Promise(r => setTimeout(r, 100)); }
    }
    throw new Error('server startte niet:\n' + log);
  });
  after(() => { if (child) child.kill(); });

  test('routines komen van alle pagina\'s, zonder Hevy een lege lijst', async () => {
    const r = await roep('GET', '/api/hevy/routines');
    assert.deepEqual([r.status, r.body.connected, r.body.routines.length], [200, true, 12], log);
    assert.deepEqual((await roep('GET', '/api/hevy/routines', null, TWEE)).body, { connected: false, routines: [] });
  });

  test('schema bewaren en lezen, per gebruiker', async () => {
    assert.deepEqual((await roep('GET', '/api/strength-plan')).body, { strengthPlan: null });
    const put = await roep('PUT', '/api/strength-plan', { trainings: [{ hevyRoutineId: 'r10' }, { name: 'Boven', exercises: [eigen('Bench Press (Barbell)')] }] });
    assert.equal(put.status, 200, JSON.stringify(put.body) + log);
    const { strengthPlan } = (await roep('GET', '/api/strength-plan')).body;
    assert.deepEqual(strengthPlan, put.body.strengthPlan);
    assert.deepEqual(strengthPlan.trainings.map(t => [t.letter, t.name, t.legLoad.loadClass]), [['A', 'Routine 10', 'moderate'], ['B', 'Boven', 'light']]);
    assert.deepEqual((await roep('GET', '/api/strength-plan', null, TWEE)).body, { strengthPlan: null });
    const twee = await roep('PUT', '/api/strength-plan', { trainings: [{ name: 'Thuis', exercises: [eigen('Squat')] }] }, TWEE);
    assert.equal(twee.body.strengthPlan.trainings[0].legLoad.loadClass, 'moderate');
    assert.equal((await roep('GET', '/api/strength-plan')).body.strengthPlan.trainings.length, 2);
  });

  test('een oude kopie van settings zet het schema niet terug', async () => {
    await roep('POST', '/api/data', { settings: { ftp: 260, strengthPlan: null } });
    const { settings } = (await roep('GET', '/api/data')).body;
    assert.deepEqual([settings.ftp, settings.strengthPlan.trainings.length], [260, 2]);
  });

  test('een wijziging in Hevy komt mee met de Hevy-sync', async () => {
    await hevy('gewijzigd');
    await roep('POST', '/api/bronnen/sync', { bron: 'hevy' });
    const [a] = (await roep('GET', '/api/strength-plan')).body.strengthPlan.trainings;
    assert.deepEqual([a.exercises[0].sets.length, a.legLoad.loadClass], [8, 'heavy'], log);
  });

  test('Hevy stuk: omwisselen kan nog, een nieuwe routine niet; fouten bewaren niets', async () => {
    await hevy('stuk');
    assert.equal((await roep('GET', '/api/hevy/routines')).status, 502);
    assert.equal((await roep('PUT', '/api/strength-plan', { trainings: [{ hevyRoutineId: 'r1' }] })).status, 502);
    assert.equal((await roep('PUT', '/api/strength-plan', { trainings: [{ hevyRoutineId: 'r1' }] }, TWEE)).status, 400);
    assert.equal((await roep('PUT', '/api/strength-plan', { trainings: [{ name: '' }] })).status, 400);
    const { trainings } = (await roep('GET', '/api/strength-plan')).body.strengthPlan;
    const om = await roep('PUT', '/api/strength-plan', { trainings: [trainings[1], trainings[0]] });
    assert.deepEqual(om.body.strengthPlan.trainings.map(t => t.id), ['eigen-1', 'hevy-r10']);
    assert.deepEqual((await roep('PUT', '/api/strength-plan', { trainings: [] })).body, { strengthPlan: null });
    assert.deepEqual((await roep('GET', '/api/strength-plan')).body, { strengthPlan: null });
  });
});
