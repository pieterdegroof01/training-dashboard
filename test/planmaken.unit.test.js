'use strict';
// PM4, route "Maak je plan": antwoorden naar instellingen (planStart.js) en de
// routes /api/plan/* in een echt serverproces met ./db in het geheugen.

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');
const engine = require('../engine');
const CANON = require('../canonConstants.generated');
const { getMondayOf } = require('../planner');
const { addDaysISO } = require('../planOverview');
const { parseWeekPattern } = require('../availability');
const planStart = require('../planStart');
const { runPresetForKm } = require('../public/js/goal-form');

const NU = '2026-07-15';
const loop = extra => ({ mainSport: 'running', goalType: 'fit', ...extra });
const fiets = extra => ({ mainSport: 'cycling', goalType: 'fit', ...extra });
const bewaar = a => { const r = planStart.parsePlanAnswers(a, NU); assert.equal(r.error, undefined); return r; };
const fout = a => assert.ok(planStart.parsePlanAnswers(a, NU).error, JSON.stringify(a));

describe('antwoorden naar instellingen', () => {
  test('sport en doel zijn verplicht en moeten bij elkaar passen', () => {
    fout(null); fout({ mainSport: 'swimming', goalType: 'fit' }); fout({ mainSport: 'running' });
    fout({ mainSport: 'running', goalType: 'ftp' });
    assert.deepEqual(bewaar(loop()), { settings: { mainSport: 'running' }, goals: { mode: 'auto' } });
    assert.equal(bewaar(fiets({ goalType: 'ftp' })).goals.mode, 'ftp');
  });

  test('loopniveau geeft in de planner het bijbehorende profiel (canon:LOP-11, canon:LOP-16)', () => {
    const mode = run => engine.computeRunProfile([], {}, bewaar(loop({ run })).settings, getMondayOf(NU), NU).mode;
    assert.equal(mode({ level: 'new' }), 'beginner');
    const back = mode({ level: 'back', runsPerWeek: 3, minutesPerRun: 40 }), active = mode({ level: 'active', runsPerWeek: 3, minutesPerRun: 40 });
    assert.notEqual(back, 'beginner'); assert.notEqual(active, 'beginner'); assert.notEqual(back, active);
    fout(loop({ run: { level: 'active' } })); fout(loop({ run: { level: 'pro' } })); fout(loop({ run: { level: 'active', runsPerWeek: 9, minutesPerRun: 40 } }));
  });

  test('een wedstrijdtijd wordt een drempeltempo via de engine', () => {
    const race = { distanceKm: 10, timeSec: 57 * 60 };
    assert.equal(bewaar(loop({ race })).settings.thresholdPace, engine.thresholdPaceFromRace(race).value);
    fout(loop({ race: { distanceKm: 10, timeSec: 600 } })); fout(loop({ race: { distanceKm: 10, timeSec: null } }));
    fout(loop({ thresholdPace: 20 }));
  });

  test('blessuredatum: leeg mag, toekomst en onzin niet', () => {
    assert.equal(bewaar(loop({ runInjuryDate: null })).settings.runInjuryDate, null);
    assert.equal(bewaar(loop({ runInjuryDate: '2026-05-01' })).settings.runInjuryDate, '2026-05-01');
    fout(loop({ runInjuryDate: '2026-08-01' })); fout(loop({ runInjuryDate: '2026-02-30' }));
  });

  test('fietsniveau en vermogen', () => {
    const nieuw = bewaar(fiets({ ride: { level: 'new' } })).settings.rideStart;
    assert.equal(nieuw.ridesPerWeek, 0); assert.equal(nieuw.rodeLastYear, false);
    const terug = bewaar(fiets({ ride: { level: 'back', minutesPerRide: 60, weeksOff: 14 } })).settings.rideStart;
    assert.equal(terug.ridesPerWeek, 0); assert.equal(terug.rodeLastYear, true); assert.equal(terug.weeksOff, 14);
    assert.equal(bewaar(fiets({ ride: { level: 'active', ridesPerWeek: 3, minutesPerRide: 60 } })).settings.rideStart.ridesPerWeek, 3);
    fout(fiets({ ride: { level: 'active', minutesPerRide: 60 } }));
    const s = bewaar(fiets({ ftpTest: { kind: '20min', watts: 250 } })).settings;
    assert.equal(s.ftp, engine.parseFtpTest({ date: NU, kind: '20min', watts: 250 }).ftp);
    assert.equal(s.ftpDate, NU);
    fout(fiets({ ftpTest: { kind: '20min', watts: 0 } }));
  });
});

describe('eerste invulling van de week', () => {
  const geldig = slots => { const { pattern, error } = parseWeekPattern(slots, getMondayOf(NU)); assert.equal(error, undefined); return pattern.slots; };
  test('beginner krijgt het aantal dagen uit de canon, met ruimte voor de langste stap', () => {
    const slots = geldig(planStart.defaultWeek(['running'], { running: { mode: 'beginner' } }, null, null));
    assert.equal(slots.length, CANON.RUN_WALK_DAYS);
    const langste = Math.max(...CANON.RUN_WALK_PROGRAM.map((_, i) => engine.runWalkDuration(i + 1)));
    assert.ok(slots.every(s => s.minutes >= langste));
  });
  test('tweede sport krijgt een eigen dag', () => {
    const slots = geldig(planStart.defaultWeek(['cycling', 'running'], { cycling: { usualMin: 60, longestMin: 120, perWeek: 3 }, running: { mode: 'beginner' } }, null, null));
    assert.equal(slots.filter(s => s.modalities[0] === 'running').length, 1);
    assert.equal(new Set(slots.map(s => s.day)).size, slots.length);
  });
  test('de lange dag is lang genoeg voor de lange loop van het doel', () => {
    const goal = { preset: 'marathon' }, pace = [390, 450];
    const zo = geldig(planStart.defaultWeek(['running'], { running: { usualMin: 40, longestMin: 60, perWeek: 3 } }, goal, pace)).find(s => s.day === 'sunday');
    assert.ok(zo.minutes >= Math.min(360, planStart.goalLongMinutes('running', goal, pace)));
  });
});

describe('intensiteit en doel', () => {
  test('stevig alleen met fietsen als hoofdsport (canon:PER-31)', () => {
    assert.equal(bewaar(loop({ intensity: 'easy' })).settings.intensity, 'easy');
    assert.equal(bewaar(fiets({ intensity: 'hard' })).settings.intensity, 'hard');
    fout(loop({ intensity: 'hard' })); fout(fiets({ intensity: 'extreem' }));
  });
  const ma = getMondayOf(NU);
  const profielen = { running: engine.computeRunProfile([], {}, bewaar(loop({ run: { level: 'new' } })).settings, ma, NU),
    cycling: engine.computeRideProfile([], {}, bewaar(fiets({ ride: { level: 'active', ridesPerWeek: 3, minutesPerRide: 60 } })).settings, ma, NU) };
  test('weken en datum komen uit de engine; de datum is de zondag van de laatste week', () => {
    const t = planStart.goalTiming({ sport: 'running', preset: '10k', distanceKm: 10 }, profielen, { startMonday: ma });
    assert.equal(t.weeks, engine.weeksToRunGoal('10k', profielen.running, null));
    assert.equal(t.date, addDaysISO(ma, t.weeks * 7 - 1));
    assert.equal(t.predictedSec, null);
    const f = planStart.goalTiming({ sport: 'cycling', preset: 'gran_fondo', distanceKm: 100, durationMin: 270 }, profielen, { startMonday: ma });
    assert.equal(f.weeks, engine.weeksToRideGoal({ preset: 'gran_fondo', duration_min: 270, distance_km: 100 }, profielen.cycling));
    assert.ok(f.weeks > 0);
  });
  test('verwachte tijd is de omkering van het drempeltempo uit een wedstrijd (canon:LOP-08)', () => {
    for (const km of [5, 10, 21.1]) {
      const sec = planStart.predictedRaceTime(km, 300);
      assert.ok(Math.abs(engine.thresholdPaceFromRace({ distanceKm: km, timeSec: sec }).value - 300) <= 1);
    }
    assert.equal(planStart.predictedRaceTime(42.2, 300), null);
    assert.equal(planStart.predictedRaceTime(10, null), null);
  });
  test('een tussenafstand volgt de eerstvolgende langere afstand', () => {
    assert.deepEqual([3, 5, 6, 12, 21, 22, 42].map(runPresetForKm), ['5k', '5k', '10k', 'half_marathon', 'half_marathon', 'marathon', 'marathon']);
  });
});

// ── Routes ──────────────────────────────────────────────────────────────────
const SECRET = 'pm4-test-geheim';
const BOOT = `
  const real = require('./db');
  const leeg = id => ({ id, username: 'u' + id, settings: { taal: 'nl' }, goals: { gewicht: 70 }, patterns: [], week_plan: {}, week_availability: {},
    ai_insights: {}, progression_levels: {}, workout_environment: {}, plan_skeleton: {} });
  const users = { 1: leeg(1), 2: leeg(2) };
  const doelen = [];
  const out = (fn, args) => console.log('SCHRIJF ' + JSON.stringify({ fn, args }));
  const stub = {
    pool: {}, query: async (sql) => ({ rows: /from users/i.test(sql) ? [users[2]] : [] }),
    getUserById: async id => users[id], getDefaultUser: async () => users[1],
    saveUserFields: async (id, fields) => { out('saveUserFields', [id, fields]); Object.assign(users[id], fields); },
    saveUserSetting: async (id, k, v) => { out('saveUserSetting', [id, k]); users[id].settings = { ...users[id].settings, [k]: v }; },
    getGoalEvents: async id => doelen.filter(d => d.user === id),
    insertGoalEvent: async (id, e) => { out('insertGoalEvent', [id, e]); doelen.push({ ...e, user: id, id: doelen.length + 1 }); return doelen.at(-1); },
    replaceActivePrescriptions: async (id, p) => { out('replaceActivePrescriptions', [id]); return { inserted: p.length, superseded: 0 }; },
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

describe('routes van Maak je plan voor een leeg account', () => {
  let child, base, log = '';
  const ma = getMondayOf(new Date().toISOString().slice(0, 10)), volgende = addDaysISO(ma, 7);
  const dagen = (minutes, sport) => ['tuesday', 'thursday', 'sunday'].map(day => ({ day, minutes, modalities: [sport] }));
  const vraag = async (method, url, body) => {
    log = '';
    const r = await fetch(base + url, { method, body: body && JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', cookie: 'peakform_session=' + jwt.sign({ uid: 2, username: 'u2' }, SECRET) } });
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
      env: { PATH: process.env.PATH, PORT: String(port), JWT_SECRET: SECRET, MULTI_USER_LOGIN: '1', AUTH_USERNAME: 'u1',
             AUTH_PASSWORD_HASH: '$2a$04$' + 'a'.repeat(53), DATA_PATH: path.join(os.tmpdir(), 'pm4-geen-data.json') },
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

  test('startgegevens: niets bekend, grenzen uit de canon', async () => {
    const { status, json, writes } = await vraag('GET', '/api/plan/start');
    assert.equal(status, 200, JSON.stringify(json));
    assert.equal(json.running.known, false); assert.equal(json.cycling.known, false);
    assert.equal(json.limits.runNoviceMaxKm, CANON.RUN_NOVICE_MAX_KM);
    assert.equal(json.autoPlan, false);
    assert.deepEqual(json.ownDays, []);
    assert.deepEqual(writes, []);
  });

  test('voorbeeld rekent met de antwoorden en schrijft niets', async () => {
    for (const sport of ['running', 'cycling']) {
      const answers = { mainSport: sport, goalType: 'fit', ...(sport === 'running' ? { run: { level: 'new' } } : { ride: { level: 'new' } }) };
      const { status, json, writes } = await vraag('POST', '/api/weekplan/preview', { week: 'volgende', answers, slots: dagen(60, sport) });
      assert.equal(status, 200, JSON.stringify(json));
      assert.equal(Object.keys(json.days).length, 3, sport + ': op elke gekozen dag een training');
      assert.ok(json.forecast.length > 4);
      assert.deepEqual(writes, []);
    }
  });

  test('de startweek is in het voorbeeld nooit een herstelweek (canon:PER-32)', async () => {
    const answers = { mainSport: 'running', goalType: 'fit', run: { level: 'active', runsPerWeek: 3, minutesPerRun: 40 } };
    const { json } = await vraag('POST', '/api/weekplan/preview', { week: 'volgende', answers, slots: dagen(60, 'running') });
    assert.deepEqual(json.forecast.slice(0, 4).map(w => w.is_deload), [false, false, false, true]);
  });

  test('ongeldige antwoorden bewaren niets', async () => {
    const answers = { mainSport: 'running', goalType: 'fit', run: { level: 'new' } };
    for (const body of [{}, { answers }, { answers, slots: [] }, { answers: { mainSport: 'x' }, slots: dagen(60, 'running') },
      { answers, slots: dagen(60, 'running'), week: 'ooit' }, { answers, slots: dagen(60, 'running'), goal: { name: 'zonder datum' } }]) {
      const { status, writes } = await vraag('POST', '/api/plan/start', body);
      assert.equal(status, 400, JSON.stringify(body));
      assert.deepEqual(writes, []);
    }
  });

  test('opslaan bewaart alles, plant de week en zet het doel maar één keer neer', async () => {
    const goal = { name: 'Tien', date: addDaysISO(ma, 7 * 14 + 6), priority: 'A', sport: 'running' };
    const body = { week: 'volgende', answers: { mainSport: 'running', goalType: 'event', intensity: 'easy', run: { level: 'new' } }, slots: dagen(60, 'running'), goal };
    const een = await vraag('POST', '/api/plan/start', body);
    assert.equal(een.status, 200, JSON.stringify(een.json));
    assert.equal(een.json.week_start, volgende); assert.ok(een.json.sessions >= 2);
    const [, velden] = een.writes.find(w => w.fn === 'saveUserFields').args;
    assert.equal(velden.settings.taal, 'nl', 'bestaande instellingen blijven staan');
    assert.equal(velden.goals.gewicht, 70);
    assert.equal(velden.settings.mainSport, 'running');
    assert.equal(velden.settings.planStart, volgende);
    assert.equal(velden.settings.intensity, 'easy');
    assert.equal(velden.settings.weekPattern.slots.length, 3);
    assert.ok(velden.settings.onboardingDone);
    assert.equal(een.writes.filter(w => w.fn === 'insertGoalEvent').length, 1);
    const twee = await vraag('POST', '/api/plan/start', body);
    assert.equal(twee.status, 200);
    assert.equal(twee.writes.filter(w => w.fn === 'insertGoalEvent').length, 0);
  });

  test('kracht: krachtdagen in de week, uitleg in het voorbeeld en een onbekende oefening wordt gevraagd', async () => {
    const strength = { source: 'peakform', equipment: 'dumbbells', experience: 'new', pause: null };
    const answers = { mainSport: 'running', goalType: 'fit', run: { level: 'new' }, strength };
    const check = await vraag('POST', '/api/plan/check', { answers });
    assert.equal(check.status, 200, JSON.stringify(check.json));
    assert.equal(check.json.slots.filter(s => s.modalities.includes('strength')).length, CANON.STRENGTH_SUPPORT_SESSIONS.base);
    const vb = await vraag('POST', '/api/weekplan/preview', { week: 'volgende', answers, slots: check.json.slots });
    const sessies = Object.values(vb.json.days).flat().filter(s => s.type === 'strength');
    assert.equal(sessies.length, 2, JSON.stringify(vb.json));
    assert.ok(sessies.every(s => s.exercises.length && vb.json.strength.exercises[s.exercises[0].exerciseId]));
    assert.ok(vb.json.strength.notices.some(n => n.rule === 'KRA-18'));
    assert.deepEqual(vb.writes, []);
    const eigen = { source: 'eigen', trainings: [{ name: 'A', exercises: [{ title: 'Zercher ding', sets: [{ reps: 8 }] }] }] };
    assert.deepEqual((await vraag('POST', '/api/plan/check', { answers: { ...answers, strength: eigen } })).json.unknownExercises, ['Zercher ding']);
    assert.equal((await vraag('POST', '/api/plan/check', { answers: { ...answers, strength: {} } })).status, 400);
  });

  test('zonder kracht geen melding over een ontbrekend krachtvak', async () => {
    const answers = { mainSport: 'running', goalType: 'fit', run: { level: 'new' } };
    const { json } = await vraag('POST', '/api/weekplan/preview', { week: 'volgende', answers, slots: dagen(60, 'running') });
    assert.ok(!json.diagnostics.some(n => n.kind.startsWith('strength_'))); assert.equal(json.strength, null);
  });

  test('alleen kracht: opslaan, oefening wisselen en schema aanpassen', async () => {
    const answers = { mainSport: 'strength', goalType: 'strength', endurance: [], strength: { source: 'peakform', equipment: 'sportschool', experience: 'mid' } };
    const { json: { slots } } = await vraag('POST', '/api/plan/check', { answers });
    assert.equal(slots.length, CANON.STRENGTH_GOAL_SESSIONS.intermediate);
    const een = await vraag('POST', '/api/plan/start', { week: 'volgende', answers, slots });
    assert.equal(een.status, 200, JSON.stringify(een.json)); assert.equal(een.json.sessions, slots.length);
    const [, velden] = een.writes.find(w => w.fn === 'saveUserFields').args;
    assert.equal(velden.goals.mode, 'strength'); assert.equal(velden.settings.strengthChoice.enduranceSessions, 0);
    const na = await vraag('GET', '/api/strength-choice?date=' + volgende);
    const [van, info] = Object.entries(na.json.details.exercises).find(([, e]) => e.opties.length);
    assert.equal(na.json.context.choice.source, 'peakform');
    assert.ok((await vraag('PUT', '/api/strength-choice', { swap: { from: van, to: info.opties.at(-1).id } })).json.changed >= 1);
    assert.equal((await vraag('PUT', '/api/strength-choice', { swap: { from: van, to: 'K-ONZIN' } })).status, 400);
    const aan = await vraag('PUT', '/api/strength-choice', { answer: { source: 'peakform', equipment: 'lichaamsgewicht', experience: 'mid' } });
    assert.deepEqual([aan.status, aan.json.weeks], [200, [volgende]], JSON.stringify(aan.json));
  });

  test('POST /api/data weigert een onbekende hoofdsport', async () => {
    const r = await vraag('POST', '/api/data', { settings: { mainSport: 'zwemmen' } });
    assert.equal(r.status, 400); assert.deepEqual(r.writes, []);
    assert.equal((await vraag('POST', '/api/data', { settings: { intensity: 'veel' } })).status, 400);
  });

  test('POST /api/data: alleen een bevestigde FTP krijgt een nieuwe datum (canon:FIE-04)', async () => {
    const vandaag = new Date().toISOString().slice(0, 10), oud = addDaysISO(vandaag, -100);
    const bewaar = async body => {
      const r = await vraag('POST', '/api/data', body);
      assert.equal(r.status, 200, JSON.stringify(r.json));
      const { settings } = r.writes.find(w => w.fn === 'saveUserFields').args[1];
      assert.ok(!('ftpConfirmed' in settings));
      assert.equal(r.json.ftpSettings.ftpDate, settings.ftpDate, 'de pagina krijgt de datum terug');
      return settings;
    };
    const kopie = await bewaar({ settings: { ftpTest: { date: oud, kind: 'ftp', watts: 250 } } });
    assert.deepEqual([kopie.ftp, kopie.ftpDate], [250, oud]);
    assert.equal((await bewaar({ settings: { ...kopie, lthr: 170 } })).ftpDate, oud, 'andere drempel opslaan');
    assert.equal((await bewaar({ settings: { ...kopie, defaultRPE: 8 }, ftpConfirmed: false })).ftpDate, oud);
    const na = await bewaar({ settings: kopie, ftpConfirmed: true });
    assert.deepEqual([na.ftp, na.ftpDate], [250, vandaag]);
    assert.equal((await bewaar({ settings: { ...kopie, defaultRPE: 7 } })).ftpDate, vandaag, 'een oude kopie zet de datum niet terug');
  });
});
