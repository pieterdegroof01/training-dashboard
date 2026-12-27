'use strict';
// Draait server.js in een kindproces met een geheugendatabase en een verzetbare klok,
// zodat tests het hele bijsturen (PLA3) langs de echte routes en de echte uurrun
// kunnen lopen. Gebruikers staan in `users`, activiteiten en doelen per gebruiker.
const net = require('net');
const os = require('os');
const path = require('path');
const { fork } = require('child_process');
const jwt = require('jsonwebtoken');
const fs = require('fs');

const SECRET = 'pla3-test-geheim';

const BOOT = `
  const RealDate = Date;
  let nu = Number(process.env.TEST_NOW);
  global.Date = class extends RealDate {
    constructor(...a) { a.length ? super(...a) : super(nu); }
    static now() { return nu; }
  };
  const intervals = [];
  const realInterval = setInterval, realTimeout = setTimeout;
  global.setInterval = (fn, ms, ...r) => { if (ms === 3600000) { intervals.push(fn); return { unref() {} }; } return realInterval(fn, ms, ...r); };
  global.setTimeout = (fn, ms, ...r) => (ms >= 15000 ? { unref() {} } : realTimeout(fn, ms, ...r));
  const real = require(process.env.TEST_ROOT + '/db');
  const state = { feeds: {}, coach: {}, ...JSON.parse(process.env.TEST_STATE) };
  const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  // jsonb bewaart geen sleutelvolgorde: draai hem om, zodat vergelijken daar niet op leunt.
  const jsonb = v => (Array.isArray(v) ? v.map(jsonb) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).reverse().map(k => [k, jsonb(v[k])])) : v);
  const store = v => jsonb(clone(v));
  const u = id => { const x = state.users[id]; if (!x) throw new Error('onbekend account ' + id); return x; };
  let schrijf = 0;
  const stub = {
    pool: {},
    query: async (sql, params = []) => ({ rows: /from users/i.test(sql) ? Object.values(state.users).filter(x => String(x.id) === String(params[0])) : [] }),
    getUserById: async id => clone(u(id)),
    getDefaultUser: async () => clone(u(1)),
    listUserIdsWithWeekPattern: async () => Object.values(state.users).filter(x => x.settings.weekPattern).map(x => x.id),
    getAvailabilitySlots: async () => [],
    getActivities: async id => clone(state.activities[id] || []),
    getActivitiesLite: async id => clone(state.activities[id] || []),
    getGoalEvents: async id => clone(state.goals[id] || []),
    insertGoalEvent: async (id, e) => { (state.goals[id] ||= []).push({ ...e, id: 100 + state.goals[id].length }); },
    updateGoalEvent: async (id, gid, e) => { const g = (state.goals[id] || []).find(x => x.id === gid); if (!g) return false; Object.assign(g, e, { id: gid }); return true; },
    deleteGoalEvent: async (id, gid) => { const n = state.goals[id].length; state.goals[id] = state.goals[id].filter(x => x.id !== gid); return state.goals[id].length < n; },
    saveUserFields: async (id, f) => { schrijf++; Object.assign(u(id), store(f)); },
    saveUserSetting: async (id, k, v) => { schrijf++; const s = { ...u(id).settings, [k]: store(v) }; if (v == null) delete s[k]; u(id).settings = s; },
    getGoalPlan: async id => clone(state.plans[id] || null),
    saveGoalPlan: async (id, plan) => { schrijf++; state.plans[id] = store(plan); },
    getCalendarFeed: async id => clone(state.feeds[id] || null),
    findCalendarFeedUser: async token => { if (state.feeds.kapot) throw new Error('database weg'); return Object.keys(state.feeds).find(id => state.feeds[id].token === token) ?? null; },
    saveCalendarFeed: async (id, token, { replace } = {}) => { if (replace || !state.feeds[id]) state.feeds[id] = { token, created_at: new Date().toISOString(), fetched_at: null, served: null }; },
    touchCalendarFeed: async (token, served) => { for (const f of Object.values(state.feeds)) if (f.token === token) Object.assign(f, { fetched_at: new Date().toISOString(), served: store(served) }); },
    deleteCalendarFeed: async id => { delete state.feeds[id]; },
    getCoachMessage: async (id, mid) => clone((state.coach[id] || []).find(m => m.id === mid) || null),
    updateCoachProposal: async (id, mid, status, proposal) => { const m = (state.coach[id] || []).find(x => x.id === mid && x.proposal?.status === status); if (!m) return null; m.proposal = store(proposal); return clone(m); },
    replaceActivePrescriptions: async (id, p) => ({ inserted: p.length, superseded: 0 }),
  };
  const objects = ['getWeightMap', 'getNutrition', 'getSleep', 'getExerciseTemplates'];
  const fake = {};
  for (const [k, v] of Object.entries(real)) fake[k] = stub[k] || (typeof v !== 'function' ? v : async () => (objects.includes(k) ? {} : []));
  require.cache[require.resolve(process.env.TEST_ROOT + '/db')].exports = fake;
  process.on('message', async m => {
    let out = null;
    try {
      if (m.nu) nu = m.nu;
      if (m.zet) for (const [k, v] of Object.entries(m.zet)) for (const [id, x] of Object.entries(v)) state[k][id] = k === 'users' ? { ...state[k][id], ...x } : x;
      if (m.uur) for (const fn of intervals) await fn();
      out = clone({ ...state, schrijf });
    } catch (e) { out = { fout: e.stack }; }
    process.send({ id: m.id, out });
  });
  require(process.env.TEST_ROOT + '/server.js');
`;

const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.listen(0, () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  srv.on('error', reject);
});

const account = (id, username, extra = {}) => ({ id, username, settings: { hrMax: 190, onboardingDone: true }, goals: {}, patterns: [], week_plan: {},
  week_availability: {}, ai_insights: {}, progression_levels: {}, workout_environment: {}, plan_skeleton: null, ...extra });

async function start({ users, activities = {}, goals = {}, plans = {}, now, env = {} }) {
  const port = await freePort();
  const base = `http://localhost:${port}`;
  const boot = path.join(os.tmpdir(), `pla3-boot-${process.pid}-${port}.js`);
  fs.writeFileSync(boot, BOOT);
  const child = fork(boot, [], { cwd: path.join(__dirname, '..'), silent: true, env: {
    PATH: process.env.PATH, PORT: String(port), JWT_SECRET: SECRET, MULTI_USER_LOGIN: '1', AUTH_USERNAME: 'eigenaar', AUTH_PASSWORD_HASH: '$2a$04$' + 'a'.repeat(53),
    DATABASE_URL: 'postgres://nergens/niets', DATA_PATH: path.join(os.tmpdir(), 'pla3-geen-data.json'), AUTO_WEEKPLAN: '1', TEST_ROOT: path.join(__dirname, '..'),
    TEST_NOW: String(now), TEST_STATE: JSON.stringify({ users, activities, goals, plans }), ...env } });
  let log = '', seq = 0;
  child.stdout.on('data', d => { log += d; });
  child.stderr.on('data', d => { log += d; });
  const waiting = new Map();
  child.on('message', m => { waiting.get(m.id)?.(m.out); waiting.delete(m.id); });
  const send = async m => {
    const id = ++seq;
    const out = await new Promise(resolve => { waiting.set(id, resolve); child.send({ id, ...m }); });
    if (out.fout) throw new Error(out.fout);
    return out;
  };
  for (let i = 0; ; i++) {
    try { await fetch(base + '/api/login', { method: 'POST' }); break; } catch (e) { if (i > 150) throw new Error('server startte niet:\n' + log); await new Promise(r => setTimeout(r, 100)); }
  }
  const api = async (uid, method, url, body) => {
    // De sessie verloopt op de verzette klok, dus zelf geldig maken.
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie: 'peakform_session=' + jwt.sign({ uid, username: users[uid].username }, SECRET) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: await r.json() };
  };
  return { base, api, state: () => send({}), clock: nu => send({ nu }), set: zet => send({ zet }), hour: nu => send({ nu, uur: true }), log: () => log,
    stop: () => { child.kill(); fs.rmSync(boot, { force: true }); } };
}

module.exports = { start, account };
