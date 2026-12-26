'use strict';
// PM2: volgende week plannen, voorbeeldplan zonder opslaan en de weekprognose.
// Puur deel (planWeek.js) plus de routes in een echt serverproces met ./db in
// het geheugen, zoals weekplanroute.unit.test.js.

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');
const engine = require('../engine');
const { buildMacrocycle, buildRunSession, goalsToGoalSet, getMondayOf } = require('../planner');
const { mergeAvailabilityView, parseWeekPattern } = require('../availability');
const { addDaysISO } = require('../planOverview');
const { skeletonForWeek, storeSkeleton, withOpenRuns, planWeek, forecastWeeks } = require('../planWeek');

const MA = '2026-07-13', VOLGENDE = '2026-07-20';
const WO = Date.parse('2026-07-15T10:00:00Z');
const PACE = 300;

describe('plan_skeleton voor twee weken', () => {
  const deze = { weekStart: MA, plannedTSS: 100 }, volgende = { weekStart: VOLGENDE, plannedTSS: 200 };
  test('vooruit plannen laat de lopende week staan, en andersom', () => {
    const beide = storeSkeleton(deze, volgende, MA);
    assert.deepEqual(skeletonForWeek(beide, MA), deze);
    assert.deepEqual(skeletonForWeek(beide, VOLGENDE), volgende);
    const opnieuw = storeSkeleton(beide, { weekStart: MA, plannedTSS: 90 }, MA);
    assert.equal(skeletonForWeek(opnieuw, MA).plannedTSS, 90);
    assert.deepEqual(skeletonForWeek(opnieuw, VOLGENDE), volgende);
  });
  test('na de weekwissel geldt de vooruit geplande week', () => {
    const beide = storeSkeleton({}, volgende, MA);
    assert.equal(skeletonForWeek(beide, MA), null);
    const later = storeSkeleton(beide, { weekStart: addDaysISO(VOLGENDE, 7) }, VOLGENDE);
    assert.deepEqual(skeletonForWeek(later, VOLGENDE), volgende);
  });
  test('leeg of oud formaat', () => {
    assert.equal(skeletonForWeek({}, MA), null);
    assert.equal(skeletonForWeek(null, MA), null);
    assert.deepEqual(skeletonForWeek(deze, MA), deze);
  });
});

function setup({ weekPlan = {}, activities = [], minuten = 60 } = {}) {
  const { pattern } = parseWeekPattern(['tuesday', 'thursday', 'saturday'].map(day => ({ day, minutes: minuten, modalities: ['running'] })), MA);
  const goalEvents = engine.normalizeGoalEvents([{ name: 'Tien', date: '2026-09-27', priority: 'A', sport: 'running' }]);
  const goals = engine.effectiveGoals({}, goalEvents, WO);
  const tp = engine.computeTrainingPlan({ goals: {}, goalEvents, planWeeklyHours: 3 }, { settings: {}, nowMs: WO, metrics: {} });
  const rows = buildMacrocycle(goalsToGoalSet(goals, null, WO, goalEvents), tp, WO);
  const slotsFor = m => mergeAvailabilityView([], {}, m, addDaysISO(m, 6), pattern);
  const input = { fixedSessions: [], derivedRoles: {}, params: { ...engine.POPULATION_PRIORS }, nowMs: WO,
    state: { ftp: null, thresholdPace: PACE, activities, runningDailyETL: {}, hevyWorkouts: [], templatesById: {} } };
  return { rows, slotsFor, input, weekPlan };
}
const loop = (date, min) => ({ ...buildRunSession(date, 'endurance', 9999, min, PACE), source: 'planner', aiGenerated: true });
const minuten = list => list.reduce((t, s) => t + s.duration, 0);

describe('planWeek vooruit', () => {
  test('open loopjes van deze week tellen mee, gedane en gemiste niet dubbel', () => {
    const wp = { '2026-07-14': [loop('2026-07-14', 40)], '2026-07-16': [loop('2026-07-16', 40)],
                 '2026-07-17': [{ ...loop('2026-07-17', 40), completionScore: 80 }], '2026-07-18': [{ ...loop('2026-07-18', 40), missed: true }] };
    const r = withOpenRuns({ activities: [], runningDailyETL: {}, thresholdPace: PACE }, wp, '2026-07-15', VOLGENDE);
    assert.deepEqual(r.activities.map(a => a.start_date), ['2026-07-16']);
    assert.ok(r.activities[0].distance > 0);
    assert.deepEqual(Object.keys(r.runningDailyETL), ['2026-07-16']);
  });

  test('10%-grens rekent met gedaan plus nog gepland van deze week', () => {
    const run = (d, m) => ({ type: 'Run', start_date: d + 'T08:00:00Z', moving_time: m * 60, distance: m * 180 });
    const s = setup({ activities: [run('2026-07-06', 30), run('2026-07-08', 30), run('2026-07-14', 30)], weekPlan: { '2026-07-16': [loop('2026-07-16', 30)] } });
    const r = planWeek({ ...s.input, meso: s.rows[1], slots: s.slotsFor(VOLGENDE), weekPlan: s.weekPlan });
    const nieuw = Object.values(r.plan.sessions).flat();
    assert.ok(nieuw.length > 0);
    assert.ok(Object.keys(r.plan.sessions).every(d => d >= VOLGENDE && d <= '2026-07-26'));
    assert.ok(minuten(nieuw) <= 66, `gepland ${minuten(nieuw)} min op 60 min deze week`);
    assert.ok(minuten(nieuw) > 33, 'alleen de gedane 30 min telden mee');
    assert.deepEqual(r.weekPlan['2026-07-16'], s.weekPlan['2026-07-16'], 'lopende week gewijzigd');
    assert.equal(r.skeleton.weekStart, VOLGENDE);
  });
});

describe('halve week zonder plan', () => {
  const run = (d, m) => ({ type: 'Run', start_date: d + 'T08:00:00Z', moving_time: m * 60, distance: m * 180 });
  const gepland = activities => {
    const s = setup({ activities });
    return minuten(Object.values(planWeek({ ...s.input, meso: s.rows[1], slots: s.slotsFor(VOLGENDE), weekPlan: {} }).plan.sessions).flat());
  };
  test('de laatste volle week telt als deze week nog weinig of niets heeft', () => {
    const vorige = [run('2026-07-06', 30), run('2026-07-08', 30), run('2026-07-10', 30)];
    for (const extra of [[], [run('2026-07-14', 30)]]) {
      const m = gepland([...vorige, ...extra]);
      assert.ok(m > 33 && m <= 99, `${m} min na een week van 90 min`);
    }
  });
});

describe('forecastWeeks', () => {
  const s = setup();
  const eerste = planWeek({ ...s.input, meso: s.rows[1], slots: s.slotsFor(VOLGENDE), weekPlan: {} });
  const f = forecastWeeks({ ...s.input, rows: s.rows, from: VOLGENDE, slotsFor: s.slotsFor, weekPlan: eerste.weekPlan });

  test('één rij per week tot en met de doelweek, fases uit de engine', () => {
    assert.equal(f[0].week_start, VOLGENDE);
    assert.equal(f.at(-1).week_start, getMondayOf('2026-09-27'));
    assert.equal(f.at(-1).events[0].name, 'Tien');
    assert.deepEqual(f.map(w => w.phase), s.rows.slice(1).map(r => r.phase));
    // Een beginnende loper heeft binnen het schema geen herstelweek (canon:LOP-12), daarna wel.
    assert.equal(f[0].is_deload, false);
    assert.ok(f.every((w, i) => !w.is_deload || s.rows[i + 1].is_deload));
  });
  test('week 1 is exact het getoonde plan', () => {
    assert.equal(f[0].minutes.running, minuten(Object.values(eerste.plan.sessions).flat()));
    assert.equal(f[0].minutes.total, f[0].minutes.running);
  });
  test('elke week is wat de planner op dat moment zou plannen', () => {
    // Zelfde uitkomst als de weken één voor één plannen en steeds uitvoeren.
    let wp = eerste.weekPlan;
    for (const [i, row] of s.rows.slice(2).entries()) {
      const r = planWeek({ ...s.input, meso: row, slots: s.slotsFor(row.week_start), weekPlan: wp, assumeDone: true });
      wp = r.weekPlan;
      assert.equal(f[i + 1].minutes.running, minuten(Object.values(r.plan.sessions).flat()), row.week_start);
    }
  });
  test('zonder tijdvakken onbekend in plaats van te laag', () => {
    const g = forecastWeeks({ ...s.input, rows: s.rows, from: VOLGENDE, slotsFor: () => null, weekPlan: eerste.weekPlan });
    assert.ok(g[0].minutes.running > 0);
    assert.ok(g.slice(1).every(w => w.minutes === null));
  });
  test('loopminuten groeien nooit meer dan 10% boven de hoogste van de laatste vier weken (canon:LOP-02, canon:LOP-03)', () => {
    const run = (d, m) => ({ type: 'Run', start_date: d + 'T08:00:00Z', moving_time: m * 60, distance: m * 180 });
    const activities = [1, 2, 3, 4, 5].flatMap(w => [0, 2, 4].map(d => run(addDaysISO(MA, d - 7 * w), 35)));
    const l = setup({ activities });
    const w1 = planWeek({ ...l.input, meso: l.rows[1], slots: l.slotsFor(VOLGENDE), weekPlan: {} });
    const m = [105, ...forecastWeeks({ ...l.input, rows: l.rows, from: VOLGENDE, slotsFor: l.slotsFor, weekPlan: w1.weekPlan }).map(w => w.minutes.running)];
    for (let i = 1; i < m.length; i++) assert.ok(m[i] > 0 && m[i] <= Math.floor(Math.max(...m.slice(Math.max(0, i - 4), i)) * 1.1), `week ${i}: ${m}`);
    assert.ok(Math.max(...m) > 105, 'de weken groeien');
  });
});

// ── Routes ──────────────────────────────────────────────────────────────────
const SECRET = 'pm2-test-geheim';
const BOOT = `
  const real = require('./db');
  const { getMondayOf } = require('./planner');
  const ma = getMondayOf(new Date().toISOString().slice(0, 10));
  const slots = ['tuesday','thursday','sunday'].map(day => ({ day, minutes: 60, modalities: ['cycling'], time_of_day: null }));
  const users = { 1: { id: 1, username: 'eigenaar', settings: { ftp: 250, weekPattern: { from: ma, slots } }, goals: {}, patterns: [],
    week_plan: {}, week_availability: {}, ai_insights: {}, progression_levels: {}, workout_environment: {}, plan_skeleton: { weekStart: ma, plannedTSS: 111 } } };
  const out = (fn, args) => console.log('SCHRIJF ' + JSON.stringify({ fn, args }));
  const stub = {
    pool: {},
    query: async (sql) => ({ rows: /from users/i.test(sql) ? [users[1]] : [] }),
    getUserById: async id => users[id], getDefaultUser: async () => users[1],
    saveUserFields: async (id, fields) => { out('saveUserFields', [id, fields]); Object.assign(users[id], fields); },
    replaceActivePrescriptions: async (id, p, van, tot) => { out('replaceActivePrescriptions', [van, tot]); return { inserted: p.length, superseded: 0 }; },
  };
  const objects = ['getWeightMap', 'getNutrition', 'getSleep'];
  const fake = {};
  for (const [k, v] of Object.entries(real)) {
    fake[k] = stub[k] || (typeof v !== 'function' ? v : async () => {
      if (/^(insert|upsert|save|replace|update|delete|set)/.test(k)) out(k, []);
      return objects.includes(k) ? {} : [];
    });
  }
  require.cache[require.resolve('./db')].exports = fake;
  require('./server.js');
`;

describe('routes voor volgende week en voorbeeldplan', () => {
  let child, base, log = '';
  const ma = getMondayOf(new Date().toISOString().slice(0, 10)), volgende = addDaysISO(ma, 7);
  const post = async (url, body) => {
    log = '';
    const r = await fetch(base + url, { method: 'POST', body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', cookie: 'peakform_session=' + jwt.sign({ uid: 1, username: 'eigenaar' }, SECRET) } });
    const json = await r.json();
    await new Promise(res => setTimeout(res, 50));
    return { status: r.status, json, writes: log.split('\n').filter(l => l.startsWith('SCHRIJF ')).map(l => JSON.parse(l.slice(8))) };
  };

  before(async () => {
    const port = await new Promise((resolve, reject) => {
      const srv = net.createServer();
      srv.listen(0, () => { const p = srv.address().port; srv.close(() => resolve(p)); });
      srv.on('error', reject);
    });
    base = `http://localhost:${port}`;
    child = spawn(process.execPath, ['-e', BOOT], {
      cwd: path.join(__dirname, '..'),
      env: { PATH: process.env.PATH, PORT: String(port), JWT_SECRET: SECRET, MULTI_USER_LOGIN: '1', AUTH_USERNAME: 'eigenaar',
             AUTH_PASSWORD_HASH: '$2a$04$' + 'a'.repeat(53), DATA_PATH: path.join(os.tmpdir(), 'pm2-geen-data.json') },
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

  test('voorbeeldplan geeft week en prognose en schrijft niets', async () => {
    const { status, json, writes } = await post('/api/weekplan/preview', { week: 'volgende' });
    assert.equal(status, 200, JSON.stringify(json));
    assert.equal(json.week_start, volgende);
    assert.ok(Object.keys(json.days).length > 0);
    assert.ok(Object.keys(json.days).every(d => d >= volgende));
    assert.equal(json.forecast.length, engine.ROLLING_BLOCK_WEEKS - 1);
    assert.ok(json.forecast.every(w => w.minutes.cycling > 0));
    assert.deepEqual(writes, []);
  });

  test('voorbeeldplan met nog niet bewaarde dagen en doel', async () => {
    const datum = addDaysISO(ma, 7 * 19 + 6);
    const { json, writes } = await post('/api/weekplan/preview', { week: 'volgende',
      slots: [{ day: 'monday', minutes: 45, modalities: ['cycling'] }], goal: { name: 'Tocht', date: datum, priority: 'A', sport: 'cycling' } });
    assert.deepEqual(Object.keys(json.days), [volgende]);
    assert.equal(json.forecast.at(-1).week_start, getMondayOf(datum));
    assert.equal(json.forecast.at(-1).events[0].name, 'Tocht');
    assert.deepEqual(writes, []);
  });

  test('weigert ongeldige invoer', async () => {
    assert.equal((await post('/api/weekplan/preview', { week: 'ooit' })).status, 400);
    assert.equal((await post('/api/weekplan/preview', { slots: [{ day: 'x' }] })).status, 400);
    assert.equal((await post('/api/weekplan/preview', { goal: { name: 'zonder datum' } })).status, 400);
    assert.equal((await post('/api/weekplan/generate', { week: 'ooit' })).status, 400);
  });

  test('volgende week opslaan raakt de lopende week niet', async () => {
    const { status, writes } = await post('/api/weekplan/generate', { week: 'volgende' });
    assert.equal(status, 200);
    const saved = writes.find(w => w.fn === 'saveUserFields').args[1];
    assert.ok(Object.keys(saved.week_plan).length > 0);
    assert.ok(Object.keys(saved.week_plan).every(d => d >= volgende));
    assert.equal(saved.plan_skeleton.plannedTSS, 111);
    assert.equal(saved.plan_skeleton.next.weekStart, volgende);
    assert.deepEqual(writes.find(w => w.fn === 'replaceActivePrescriptions').args, [volgende, addDaysISO(volgende, 6)],
      'voorschriften van de lopende week vervallen');
  });
});
