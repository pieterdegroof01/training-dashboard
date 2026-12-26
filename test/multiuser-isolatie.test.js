'use strict';
// MU2: isolatietest met twee gebruikers over alle GET-endpoints.
//
// Draait alleen met een echte Postgres (pg-mem kan het volledige schema niet):
//   TEST_DATABASE_URL=postgres://postgres@localhost:5432/pftest?sslmode=disable npm test
// De databasenaam moet "test" bevatten, want het schema wordt leeggemaakt.
// Zonder TEST_DATABASE_URL wordt alleen de statische controle uitgevoerd.
//
// Opzet: gebruiker A (eigenaar, AUTH_USERNAME) krijgt data met unieke
// markeringen, gebruiker B niets. Daarna roept de test elk GET-endpoint uit
// server.js aan als B, met A's id's in de padparameters, en eist dat geen
// enkele markering van A in het antwoord staat. Als A moeten de markeringen
// wel ergens verschijnen, anders bewijst de test niets.

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SERVER_JS = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');

// ── Statisch: altijd ────────────────────────────────────────────────────────
describe('MU2 statisch: geen getDefaultUser in routes', () => {
  test('getDefaultUser() staat alleen op de toegestane eigenaarsplekken', () => {
    const lines = SERVER_JS.split('\n');
    const calls = [];
    let ctx = null;
    lines.forEach((l, i) => {
      if (/^(app\.\w+\(|async function |function |const \w+ = )/.test(l) || /^\s+getDefaultUserId:/.test(l)) ctx = l.trim().slice(0, 60);
      if (/getDefaultUser\(\)/.test(l) && !/^\s*\/\//.test(l)) calls.push({ line: i + 1, ctx });
    });
    const allowed = [
      /^getDefaultUserId:/,                       // auth: eigenaar herkennen
      /^async function attachSession/,            // bypass-IP = eigenaar
      /^async function isOwnerId/,                // eigenaarscheck zelf
      /^const koppelingen = /,                    // MU3: eigenaar valt terug op env-sleutels
      /^app\.listen/,
    ];
    const bad = calls.filter(c => !allowed.some(re => re.test(c.ctx || '')));
    assert.deepEqual(bad, [], 'getDefaultUser() buiten de toegestane plekken: ' + JSON.stringify(bad));
  });

  test('/api/admin is afgeschermd vóór de eerste admin-route', () => {
    const guard = SERVER_JS.indexOf("app.use('/api/admin', requireOwner)");
    const firstAdmin = SERVER_JS.search(/app\.(get|post|put|patch|delete)\('\/api\/admin/);
    assert.ok(guard > 0, 'requireOwner-guard ontbreekt');
    assert.ok(firstAdmin > guard, 'guard staat na een admin-route');
  });
});

// ── Integratie: alleen met TEST_DATABASE_URL ────────────────────────────────
const DB_URL = process.env.TEST_DATABASE_URL;
const runIntegration = !!DB_URL && /test/i.test(new URL(DB_URL).pathname);

const M = {
  actId: 987654321,
  actName: 'MARKER_A_RIT',
  hevyId: 'hevy-marker-a-1',
  hevyTitle: 'MARKER_A_KRACHT',
  weight: 93.3,
  food: 'MARKER_A_PRODUCT',
  memory: 'MARKER_A_GEHEUGEN',
  goal: 'MARKER_A_DOEL',
  convTitle: 'MARKER_A_GESPREK',
  message: 'MARKER_A_BERICHT',
  setting: 'MARKER_A_INSTELLING',
};
const LEAK_PATTERNS = ['MARKER_A_', String(M.actId), M.hevyId, '93.3'];

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
    srv.on('error', reject);
  });
}

function getRoutes(method) {
  const re = new RegExp(`app\\.${method}\\('(/api/[^']+)'`, 'g');
  return [...SERVER_JS.matchAll(re)].map(m => m[1]);
}

describe('MU2 integratie: twee gebruikers, geen lek', { skip: runIntegration ? false : 'TEST_DATABASE_URL niet gezet' }, () => {
  let child, base, db, jwt, ids = {}, cookieA, cookieB, log = '';
  const today = new Date().toISOString().split('T')[0];
  const env = {
    JWT_SECRET: 'mu2-test-geheim',
    AUTH_USERNAME: 'eigenaar',
    AUTH_PASSWORD_HASH: '$2a$04$' + 'a'.repeat(53), // ongeldige nephash, nooit gelijk
    MULTI_USER_LOGIN: '1',
    // MU3: Pieters env-sleutels staan aan; B mag er nooit op draaien.
    INTEGRATIONS_KEY: '11'.repeat(32),
    HEVY_API_KEY: 'hevy-env-van-eigenaar',
    KOOKBOEK_API_KEY: 'kb_env_van_eigenaar',
    KOOKBOEK_API_URL: 'http://127.0.0.1:1',
    STRAVA_REFRESH_TOKEN: 'strava-env-van-eigenaar',
  };

  async function req(method, url, cookie, body) {
    const r = await fetch(base + url, {
      method, redirect: 'manual', headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, text: await r.text() };
  }

  before(async () => {
    process.env.DATABASE_URL = DB_URL;
    db = require('../db');
    jwt = require('jsonwebtoken');
    await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await db.initSchema();

    const port = await freePort();
    base = `http://localhost:${port}`;
    child = spawn(process.execPath, ['server.js'], {
      cwd: ROOT,
      env: { PATH: process.env.PATH, DATABASE_URL: DB_URL, PORT: String(port), DATA_PATH: path.join(require('os').tmpdir(), 'mu2-geen-data.json'), ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', d => { log += d; });
    child.stderr.on('data', d => { log += d; });
    for (let i = 0; i < 100; i++) {
      try { await fetch(base + '/api/login', { method: 'POST' }); break; } catch { await new Promise(r => setTimeout(r, 100)); }
    }
    // Wacht tot de opstartmigraties van de server klaar zijn.
    await new Promise(r => setTimeout(r, 1500));

    const a = (await db.query(`INSERT INTO users (username, password_hash) VALUES ('eigenaar', 'x') RETURNING id`)).rows[0].id;
    const b = (await db.query(`INSERT INTO users (username, password_hash) VALUES ('tweede', 'x') RETURNING id`)).rows[0].id;
    ids.a = a; ids.b = b;

    await db.saveUserFields(a, {
      settings: { ftp: 287, hrMax: 191, note: M.setting },
      goals: { primary: M.goal },
      week_plan: { [today]: [{ type: 'cycling', title: M.setting, duration: 60 }] },
      ai_insights: { vandaag_ai: { text: M.setting } },
    });
    await db.upsertActivity(a, {
      id: M.actId, name: M.actName, type: 'Ride', start_date: today + 'T08:00:00Z', moving_time: 3600,
      average_watts: 210, weighted_average_watts: 220, device_watts: true, powerSource: 'measured', average_heartrate: 140,
    });
    await db.upsertActivityStream(a, String(M.actId), { powerTimeline: [{ t: 0, w: 200 }, { t: 1, w: 210 }], note: M.setting });
    await db.upsertHevyWorkout(a, { id: M.hevyId, title: M.hevyTitle, start_time: today + 'T18:00:00Z', end_time: today + 'T19:00:00Z', exercises: [] });
    await db.upsertWeight(a, today, M.weight);
    await db.upsertSleep(a, today, { hours: 7.5, quality: 4 });
    await db.upsertNutrition(a, today, { kcal: 2777, protein: 177, carbs: 277, fat: 77 });
    const food = await db.insertFoodLogEntry(a, {
      date: today, meal: 'breakfast', status: 'gegeten', source: 'peakform',
      product: { key: 'marker-a', name: M.food, brand: M.food, basis: '100g', kcal: 100, protein: 10, carbs: 10, fat: 1 },
      quantity: 100, unit: 'g',
    });
    ids.food = food.id;
    ids.memory = (await db.addCoachMemory(a, { fact: M.memory, category: 'blessure', addedBy: 'atleet' })).id;
    ids.goal = await db.insertGoalEvent(a, { priority: 'A', date: today, name: M.goal, sport: 'cycling' });
    if (typeof ids.goal === 'object') ids.goal = ids.goal.id;
    const conv = await db.createCoachConversation(a, M.convTitle);
    ids.conv = conv.id;
    ids.msg = (await db.insertCoachMessage(a, { conversation_id: conv.id, role: 'user', content: M.message })).id;
    await db.recordSourceEvent(a, { source: 'strava', kind: 'ophalen', ok: false, error: M.setting });

    cookieA = 'peakform_session=' + jwt.sign({ uid: a, username: 'eigenaar' }, env.JWT_SECRET);
    cookieB = 'peakform_session=' + jwt.sign({ uid: b, username: 'tweede' }, env.JWT_SECRET);
  });

  after(async () => {
    if (child) child.kill();
    if (db?.pool) await db.pool.end().catch(() => {});
  });

  function fill(route) {
    const p = route
      .replace(':stravaId', String(M.actId))
      .replace(':hevyId', M.hevyId)
      .replace(':ean', '12345678')
      .replace(':date', today)
      .replace(':index', '0')
      .replace(':page', 'vandaag')
      .replace(':id', String(ids.memory));
    const from = new Date(Date.now() - 30 * 86400000).toISOString().split('T')[0];
    return p + `?date=${today}&from=${from}&to=${today}&sync=0&q=MARKER&conversation=${ids.conv}&activity=${M.actId}`;
  }

  test('elk GET-endpoint lekt niets van A naar B', async () => {
    const routes = getRoutes('get');
    assert.ok(routes.length > 30, 'te weinig routes gevonden: ' + routes.length);
    const leaks = [], crashes = [], seenByA = new Set();
    for (const route of routes) {
      const url = fill(route);
      const rb = await req('GET', url, cookieB);
      const hit = LEAK_PATTERNS.filter(m => rb.text.includes(m));
      if (hit.length) leaks.push(`${route} (${rb.status}): ${hit.join(', ')}`);
      if (rb.status >= 500 && rb.status !== 503) crashes.push(`${route} (${rb.status}): ${rb.text.slice(0, 120)}`);
      const ra = await req('GET', url, cookieA);
      for (const m of LEAK_PATTERNS) if (ra.text.includes(m)) seenByA.add(m);
      if (ra.status >= 500 && ra.status !== 503) crashes.push(`A ${route} (${ra.status}): ${ra.text.slice(0, 120)}`);
    }
    if (crashes.length) console.log('Endpoints met 5xx (geen lek, wel nalopen):\n  ' + crashes.join('\n  '));
    assert.deepEqual(leaks, [], 'lekken naar B:\n' + leaks.join('\n'));
    // De test moet A's data kunnen zien, anders zegt een leeg lekrapport niets.
    for (const m of ['MARKER_A_', String(M.actId), M.hevyId, '93.3']) {
      assert.ok(seenByA.has(m), `markering ${m} verschijnt nergens voor A`);
    }
  });

  test('B kan A\'s records niet wijzigen of verwijderen via hun id', async () => {
    const tries = [
      ['PATCH', `/api/coach/memory/${ids.memory}`, { fact: 'overschreven door B' }],
      ['DELETE', `/api/coach/memory/${ids.memory}`],
      ['DELETE', `/api/food-log/${ids.food}`],
      ['PATCH', `/api/food-log/${ids.food}`, { quantity: 1 }],
      ['DELETE', `/api/goal-events/${ids.goal}`],
      ['PUT', `/api/goal-events/${ids.goal}`, { priority: 'C', date: today, name: 'B', sport: 'running' }],
      ['DELETE', `/api/weight/${today}`],
      ['DELETE', `/api/nutrition/${today}`],
    ];
    for (const [method, url, body] of tries) await req(method, url, cookieB, body);
    const mem = await db.listCoachMemory(ids.a);
    assert.ok(mem.some(m => m.fact === M.memory), 'geheugenregel van A gewijzigd of weg');
    const goals = await db.getGoalEvents(ids.a);
    assert.ok(goals.some(g => g.name === M.goal), 'doel van A gewijzigd of weg');
    const w = await db.getWeightMap(ids.a);
    assert.ok(Object.values(w).includes(M.weight), 'gewicht van A weg');
    const n = await db.getNutrition(ids.a);
    assert.ok(n[today], 'voeding van A weg');
    const f = await db.getFoodLogEntries(ids.a, { date: today });
    assert.ok(f.some(e => (e.product?.name || e.product_name) === M.food && Number(e.quantity) === 100), 'voedingsregel van A gewijzigd of weg');
  });

  test('KR3: saveUserSetting raakt alleen die ene instelling van die ene gebruiker', async () => {
    const settings = async id => (await db.query('SELECT settings FROM users WHERE id = $1', [id])).rows[0].settings;
    const [a, b] = [await settings(ids.a), await settings(ids.b)];
    const plan = { updatedAt: 'x', trainings: [{ id: 'eigen-1', name: 'MARKER_A_SCHEMA', exercises: [] }] };
    await db.saveUserSetting(ids.a, 'strengthPlan', plan);
    assert.deepEqual(await settings(ids.a), { ...a, strengthPlan: plan });
    assert.deepEqual(await settings(ids.b), b);
    await db.saveUserSetting(ids.a, 'strengthPlan', null);
    assert.deepEqual(await settings(ids.a), a);
  });

  test('/api/admin is alleen voor de eigenaar', async () => {
    for (const url of ['/api/admin/waitlist', '/api/admin/integraties', '/api/admin/waitlist.csv']) {
      assert.equal((await req('GET', url, cookieB)).status, 403, url + ' voor B');
      assert.notEqual((await req('GET', url, cookieA)).status, 403, url + ' voor A');
    }
    const mig = await req('POST', '/api/admin/migrate-to-postgres', cookieB, { confirm: 'MIGRATE' });
    assert.equal(mig.status, 403);
  });

  test('MU3: B ziet geen koppelingen van A en draait niet op A\'s sleutels', async () => {
    const sa = JSON.parse((await req('GET', '/api/koppelingen', cookieA)).text);
    const sb = JSON.parse((await req('GET', '/api/koppelingen', cookieB)).text);
    assert.equal(sa.hevy.bron, 'server');
    assert.equal(sa.strava.bron, 'server');
    for (const p of ['strava', 'hevy', 'kookboek', 'garmin']) assert.equal(sb[p].gekoppeld, false, p + ' voor B');
    // Strava-routes voor B: geen token, dus geen data (en zeker geen 2xx met A's atleet).
    for (const [method, url] of [['GET', '/api/strava/athlete'], ['POST', '/api/strava/sync-all'], ['POST', '/api/strava/mmp-batch']]) {
      const r = await req(method, url, cookieB);
      assert.ok(r.status >= 400, `${method} ${url} voor B gaf ${r.status}`);
    }
    const sync = JSON.parse((await req('POST', '/api/bronnen/sync', cookieB, {})).text);
    assert.equal(sync.resultaat.strava.ok, false);
    assert.equal(sync.resultaat.hevy.ok, false);
  });

  test('MU3: sleutel van B staat versleuteld en per gebruiker', async () => {
    const r = await req('PUT', '/api/koppelingen/kookboek', cookieB, { sleutel: 'kb_sleutel_van_b_123' });
    assert.equal(r.status, 200, r.text);
    const body = JSON.parse(r.text);
    assert.equal(body.kookboek.bron, 'eigen');
    assert.ok(!r.text.includes('kb_sleutel_van_b_123'), 'sleutel terug naar de browser');
    const row = (await db.query(`SELECT secret_enc FROM user_integrations WHERE user_id = $1 AND provider = 'kookboek'`, [ids.b])).rows[0];
    assert.ok(row.secret_enc.startsWith('v1:') && !row.secret_enc.includes('kb_sleutel_van_b'), 'niet versleuteld');
    // A houdt zijn eigen (env-)sleutel.
    assert.equal(JSON.parse((await req('GET', '/api/koppelingen', cookieA)).text).kookboek.bron, 'server');
    // Geheim van B gekopieerd naar A's rij: ontsleutelen faalt (AAD), A valt terug op env.
    await db.query(`INSERT INTO user_integrations (user_id, provider, secret_enc) VALUES ($1, 'kookboek', $2)`, [ids.a, row.secret_enc]);
    assert.equal(JSON.parse((await req('GET', '/api/koppelingen', cookieA)).text).kookboek.bron, 'server');
    await db.query(`DELETE FROM user_integrations WHERE user_id = $1`, [ids.a]);
    // Ontkoppelen haalt alleen B's rij weg.
    const d = JSON.parse((await req('DELETE', '/api/koppelingen/kookboek', cookieB)).text);
    assert.equal(d.kookboek.gekoppeld, false);
  });

  test('MU3: een Strava-atleet hoort bij één gebruiker; webhook zoekt op owner_id', async () => {
    await db.saveUserIntegration(ids.b, 'strava', { secretEnc: 'v1:x:y:z', meta: { athleteId: '555' } });
    assert.equal(String(await db.findUserIdByStravaAthlete(555)), String(ids.b));
    assert.equal(await db.findUserIdByStravaAthlete(999), null);
    await assert.rejects(db.saveUserIntegration(ids.a, 'strava', { secretEnc: 'v1:x:y:z', meta: { athleteId: '555' } }));
    await db.deleteUserIntegration(ids.b, 'strava');
  });

  test('B schrijft in zijn eigen account, niet in dat van A', async () => {
    const r = await req('POST', '/api/sleep', cookieB, { date: today, hours: 5.25, quality: 2 });
    assert.ok(r.status < 300, 'POST /api/sleep voor B: ' + r.status + ' ' + r.text.slice(0, 100));
    const sa = await db.getSleep(ids.a), sb = await db.getSleep(ids.b);
    assert.equal(sa[today]?.hours, 7.5);
    assert.equal(sb[today]?.hours, 5.25);
  });
});
