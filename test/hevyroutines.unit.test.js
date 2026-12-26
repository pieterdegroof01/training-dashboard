'use strict';
// KR6: PeakForm-schema als routines in Hevy, alleen na een klik. Hevy is nagebootst
// volgens developers.hevy.com/openapi.json, plus wat de echte server volgens
// github.com/alexseipel/hevy-skill strenger doet: onbekende sleutels en
// rep_range null zijn een 400. Er gaat niets naar een echt account.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const os = require('os');
const net = require('net');
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');
const H = require('../hevyRoutines');
const LIBRARY = require('../docs/canon/workouts/kracht.json');
const { CANON_REGELS } = require('../canonConstants.generated');

const NU = '2026-12-24T12:00:00.000Z';
const KEUZE = { goal: 'hypertrophy', equipment: 'sportschool', level: 'intermediate', sessions: 2, minutes: 60 };
const kopie = v => JSON.parse(JSON.stringify(v));
const fout = (status, data) => Object.assign(new Error('HTTP ' + status), { response: { status, data } });

function nepHevy({ onbekend = [], types = {} } = {}) {
  const titels = new Map(Object.values(H.HEVY_EXERCISES).filter(Boolean).map(e => [e.id, e.title]));
  const s = { routines: [], storing: null, antwoord: r => ({ routine: r }), nr: 0 };
  const keur = body => {
    const strikt = (o, ok) => { for (const k of Object.keys(o)) if (!ok.includes(k)) throw fout(400, { error: `Unrecognized key(s) in object: '${k}'` }); };
    strikt(body, ['routine']);
    strikt(body.routine, ['title', 'folder_id', 'notes', 'exercises']);
    if (!body.routine.exercises.length) throw fout(400, { error: 'Array must contain at least 1 element(s)' });
    for (const ex of body.routine.exercises) {
      strikt(ex, ['exercise_template_id', 'superset_id', 'rest_seconds', 'notes', 'sets']);
      if (!titels.has(ex.exercise_template_id)) throw fout(400, { error: 'Invalid exercise template id' });
      for (const set of ex.sets) {
        strikt(set, ['type', 'weight_kg', 'reps', 'distance_meters', 'duration_seconds', 'custom_metric', 'rep_range']);
        if (set.rep_range === null) throw fout(400, { error: 'Expected object, received null' });
      }
    }
  };
  // Zoals Hevy een routine teruggeeft: zonder notes op de routine, met index en titel.
  const lees = (r, vorig = {}) => ({ id: vorig.id, title: r.title, folder_id: r.folder_id ?? vorig.folder_id ?? null, created_at: vorig.created_at, updated_at: NU,
    exercises: r.exercises.map((ex, index) => ({ index, title: titels.get(ex.exercise_template_id), rest_seconds: null, ...ex,
      sets: ex.sets.map((set, i) => ({ index: i, rep_range: null, distance_meters: null, duration_seconds: null, custom_metric: null, ...set })) })) });
  const storing = m => { const f = s.storing; if (f?.method === m) { s.storing = null; return f; } return null; };
  s.http = {
    get: async (url, opts) => {
      if (opts.headers['api-key'] !== 'sleutel') throw fout(401, 'InvalidApiKey');
      const tpl = /exercise_templates\/(\w+)$/.exec(url)?.[1];
      if (tpl) {
        if (!titels.has(tpl) || onbekend.includes(tpl)) throw fout(404, 'Exercise template not found');
        return { data: { id: tpl, title: titels.get(tpl), type: types[tpl] || 'weight_reps' } };
      }
      const r = s.routines.find(x => url.endsWith('/v1/routines/' + x.id));
      if (!r) throw fout(404, { error: 'Routine not found' });
      return { data: { routine: kopie(r) } };
    },
    post: async (url, body) => {
      const f = storing('POST');
      if (f?.err && !f.aangekomen) throw f.err;
      keur(body);
      const r = lees(body.routine, { id: 'nieuw-' + ++s.nr, created_at: NU });
      s.routines.push(r);
      if (f?.err) throw f.err;
      return { data: s.antwoord(kopie(r)) };
    },
    put: async (url, body) => {
      const f = storing('PUT');
      keur(body);
      const i = s.routines.findIndex(x => url.endsWith('/v1/routines/' + x.id));
      if (i < 0) throw fout(404, { error: 'Routine not found' });
      s.routines[i] = lees(body.routine, s.routines[i]);
      if (f?.err) throw f.err;
      return { data: s.antwoord(kopie(s.routines[i])) };
    },
  };
  return s;
}

function opzet({ workouts = [], secret = 'sleutel', ...hevyOpts } = {}) {
  const hevy = nepHevy(hevyOpts);
  const user = { id: 1, settings: {} }, templates = {};
  const db = {
    getUserById: async () => kopie(user),
    saveUserSetting: async (id, key, value) => { user.settings[key] = kopie(value); },
    getHevyWorkouts: async () => workouts,
    getExerciseTemplates: async () => kopie(templates),
    upsertExerciseTemplate: async (id, t) => { templates[t.id] = { title: t.title, type: t.type }; },
  };
  const klok = { nu: NU };
  const dienst = H.createHevyRoutines({ http: hevy.http, db, getSecret: async () => secret, listRoutines: async () => kopie(hevy.routines), now: () => new Date(klok.nu) });
  return { hevy, user, klok, klik: (keuze = KEUZE, opts) => dienst.send(1, keuze, opts) };
}
const statussen = r => r.routines.map(x => x.status);

describe('KR6: koppeltabel', () => {
  test('elke oefening uit de bibliotheek staat erin, gekoppeld of als ontbrekend', () => {
    assert.deepEqual(Object.keys(H.HEVY_EXERCISES).sort(), LIBRARY.oefeningen.map(o => o.id).sort());
    assert.deepEqual(Object.entries(H.HEVY_EXERCISES).filter(([, e]) => !e).map(([id]) => id), ['K-SLIDE', 'K-ANGEL']);
  });
  test('zonder variant is de titel letterlijk die van de bibliotheek', () => {
    for (const o of LIBRARY.oefeningen) {
      const e = H.HEVY_EXERCISES[o.id];
      if (e && !e.variant) assert.equal(e.title, o.titel, o.id);
      if (e) assert.match(e.id, /^[0-9A-F]{8}$/);
    }
  });
  test('elk materiaal, doel en aantal geeft geldige routines zonder dubbele oefening', async () => {
    for (const equipment of ['sportschool', 'dumbbells', 'lichaamsgewicht']) for (const goal of ['KRA-15', 'KRA-17'].flatMap(r => CANON_REGELS[r].toepassing.doeltype)) {
      for (const level of ['novice', 'advanced']) for (const sessions of [1, 2, 3, 4]) {
        const o = opzet();
        const r = await o.klik({ goal, equipment, level, sessions, minutes: 60 });
        for (const x of o.hevy.routines) {
          const ids = x.exercises.map(e => e.exercise_template_id);
          assert.equal(new Set(ids).size, ids.length, `${goal} ${equipment} ${level} ${sessions}: ${ids}`);
        }
        assert.equal(r.routines.length, o.hevy.routines.length);
      }
    }
  });
});

describe('KR6: klaarzetten', () => {
  test('eerste klik maakt aan, tweede werkt bij: geen dubbele routines', async () => {
    const { hevy, klik, user } = opzet();
    hevy.routines.push({ id: 'eigen', title: 'PeakForm: Hele lichaam A', created_at: NU, exercises: [] });
    const eigen = kopie(hevy.routines[0]);
    assert.deepEqual(statussen(await klik()), ['aangemaakt', 'aangemaakt']);
    assert.deepEqual(hevy.routines.map(r => r.title), ['PeakForm: Hele lichaam A', 'PeakForm: Hele lichaam A', 'PeakForm: Hele lichaam B']);
    assert.deepEqual(statussen(await klik()), ['bijgewerkt', 'bijgewerkt']);
    assert.equal(hevy.routines.length, 3);
    assert.deepEqual(hevy.routines[0], eigen, 'een eigen routine met dezelfde naam blijft onaangeroerd');
    assert.deepEqual(Object.keys(user.settings.strengthHevy.routines), ['peakform-full-a', 'peakform-full-b']);
  });
  test('dubbelklik: de tweede wacht op de eerste', async () => {
    const { hevy, klik } = opzet();
    const [a, b] = await Promise.all([klik(), klik()]);
    assert.deepEqual([statussen(a)[0], statussen(b)[0], hevy.routines.length], ['aangemaakt', 'bijgewerkt', 2]);
  });
  test('bereik als rep_range, vast aantal als reps, instructie in de opmerking', async () => {
    const { hevy, klik } = opzet();
    await klik();
    const squat = hevy.routines[0].exercises[0];
    assert.equal(squat.exercise_template_id, 'D04AC939');
    assert.deepEqual([squat.sets.length, squat.sets[0].reps, squat.sets[0].rep_range, squat.sets[0].weight_kg], [3, null, { start: 6, end: 12 }, null]);
    assert.match(squat.notes, /Stop als je nog 1 of 2 herhalingen over hebt/);
    const start = opzet();
    await start.klik({ ...KEUZE, level: 'novice' });
    assert.deepEqual([start.hevy.routines[0].exercises[0].sets[0].reps, start.hevy.routines[0].exercises[0].sets[0].rep_range], [10, null]);
  });
  test('gewicht komt uit de eigen historie, niet bij een variant', () => {
    const w = (id, kg) => [18, 21].map(d => ({ start_time: `2026-12-${d}T10:00:00Z`, exercises: [{ exercise_template_id: id, sets: [{ type: 'normal', reps: 8, weight_kg: kg }] }] }));
    const maak = (equipment, workouts) => {
      const plan = H.planForUser({ ...KEUZE, equipment }, workouts, '2026-12-24');
      const templatesById = Object.fromEntries(Object.values(H.HEVY_EXERCISES).filter(Boolean).map(e => [e.id, { title: e.title }]));
      return plan.trainings.flatMap(t => H.routineFor(t, { ...plan, templatesById, workouts, equipment }).routine.exercises);
    };
    const gewicht = (lijst, id) => lijst.find(e => e.exercise_template_id === id).sets[0].weight_kg;
    assert.equal(gewicht(maak('sportschool', w('D04AC939', 80)), 'D04AC939'), 80);
    assert.equal(gewicht(maak('dumbbells', w('D57C2EC7', 120)), 'D57C2EC7'), null);
  });
  test('zesde oefening: de routine heeft die van deze week en noemt de volgende', async () => {
    const { hevy, klik } = opzet();
    await klik();
    const wissel = hevy.routines[0].exercises.filter(e => /wisselt per week/.test(e.notes));
    assert.equal(wissel.length, 1);
    assert.match(wissel[0].notes, /hierna: .+\. Werk de routine bij vanuit PeakForm/);
    const kort = opzet();
    await kort.klik({ ...KEUZE, minutes: 45 });
    assert.ok(!JSON.stringify(kort.hevy.routines).includes('wisselt per week'));
  });
  test('ontbrekende en vervangende oefeningen worden gemeld', async () => {
    const { hevy, klik } = opzet({ onbekend: ['D04AC939'], types: { '2B4B7310': 'duration' } });
    const r = await klik();
    assert.deepEqual(r.missing.map(m => [m.exerciseId, m.reason]), [['K-SQUAT', 'Deze oefening bestaat niet in Hevy.'], ['K-RDL', 'Hevy telt deze oefening niet in herhalingen.']]);
    assert.ok(!hevy.routines[0].exercises.some(e => ['D04AC939', '2B4B7310'].includes(e.exercise_template_id)));
    const thuis = await opzet().klik({ ...KEUZE, equipment: 'lichaamsgewicht' });
    assert.ok(thuis.variants.some(v => v.exerciseId === 'K-PACK' && v.hevyTitle === 'Bent Over Row (Dumbbell)'));
  });
  test('minder trainingen: de overbodige routine wordt gemeld en later hergebruikt', async () => {
    const { hevy, klik } = opzet();
    await klik({ ...KEUZE, goal: 'strength', sessions: 3 });
    const minder = await klik({ ...KEUZE, goal: 'strength', sessions: 2 });
    assert.deepEqual(minder.leftover.map(l => l.trainingId), ['peakform-full-c']);
    assert.deepEqual(statussen(await klik({ ...KEUZE, goal: 'strength', sessions: 3 })), ['bijgewerkt', 'bijgewerkt', 'bijgewerkt']);
    assert.equal(hevy.routines.length, 3);
  });
});

describe('KR6: wat de gebruiker in Hevy doet', () => {
  test('een aangepaste PeakForm-routine blijft staan tot de gebruiker vervangen kiest', async () => {
    const { hevy, klik } = opzet();
    await klik();
    hevy.routines[0].exercises.pop();
    const aangepast = kopie(hevy.routines[0]);
    assert.deepEqual(statussen(await klik()), ['aangepast_in_hevy', 'bijgewerkt']);
    assert.deepEqual(hevy.routines[0], aangepast);
    assert.deepEqual(statussen(await klik(KEUZE, { overwrite: true })), ['bijgewerkt', 'bijgewerkt']);
    assert.equal(hevy.routines[0].exercises.length, 6);
  });
  test('andere gewichten en herhalingen na een training tellen niet als aanpassing', async () => {
    const { hevy, klik } = opzet();
    await klik();
    hevy.routines[0].exercises[0].sets.forEach(s => { s.weight_kg = 90; s.reps = 7; });
    assert.deepEqual(statussen(await klik()), ['bijgewerkt', 'bijgewerkt']);
  });
  test('verwijderd in Hevy: opnieuw aanmaken; verplaatst naar een map: blijft daar', async () => {
    const { hevy, klik } = opzet();
    await klik();
    hevy.routines[1].folder_id = 42;
    hevy.routines.shift();
    assert.deepEqual(statussen(await klik()), ['aangemaakt', 'bijgewerkt']);
    assert.equal(hevy.routines[0].folder_id, 42);
  });
});

describe('KR6: storingen', () => {
  const geenAntwoord = Object.assign(new Error('timeout'), { code: 'ECONNABORTED' });
  test('aanmaak zonder antwoord maar wel aangekomen: volgende klik neemt hem over', async () => {
    const { hevy, klik } = opzet();
    hevy.storing = { method: 'POST', err: geenAntwoord, aangekomen: true };
    await assert.rejects(klik(), e => e.status === 502 && /niet bereikbaar/.test(e.message));
    assert.deepEqual(statussen(await klik()), ['bijgewerkt', 'aangemaakt']);
    assert.equal(hevy.routines.length, 2);
  });
  test('niet aangekomen: volgende klik maakt aan, ook naast een oudere eigen routine met die naam', async () => {
    const { hevy, klik } = opzet();
    await klik();
    const oud = { ...kopie(hevy.routines[0]), id: 'eigen', created_at: '2026-12-01T10:00:00Z' };
    const nieuw = opzet();
    nieuw.hevy.routines.push(oud);
    nieuw.hevy.storing = { method: 'POST', err: geenAntwoord };
    await assert.rejects(nieuw.klik());
    assert.deepEqual(statussen(await nieuw.klik()), ['aangemaakt', 'aangemaakt']);
    assert.deepEqual(nieuw.hevy.routines[0], oud);
  });
  test('bijwerking zonder antwoord telt daarna niet als aanpassing van de gebruiker', async () => {
    const { hevy, klik } = opzet();
    await klik();
    hevy.storing = { method: 'PUT', err: geenAntwoord };
    const korter = { ...KEUZE, minutes: 45 };
    await assert.rejects(klik(korter));
    assert.deepEqual(statussen(await klik(korter)), ['bijgewerkt', 'bijgewerkt']);
  });
  test('leeg antwoord of een lijst als antwoord mag', async () => {
    for (const antwoord of [() => ({}), r => ({ routine: [r] })]) {
      const { hevy, klik } = opzet();
      hevy.antwoord = antwoord;
      assert.deepEqual(statussen(await klik()), ['aangemaakt', 'aangemaakt']);
      assert.deepEqual(statussen(await klik()), ['bijgewerkt', 'bijgewerkt']);
      assert.equal(hevy.routines.length, 2);
    }
  });
  test('duidelijke fouten, met wat al klaarstaat', async () => {
    const { hevy, klik, user } = opzet();
    await klik();
    hevy.routines.pop();
    hevy.storing = { method: 'POST', err: fout(403, { error: 'routine-limit-exceeded' }) };
    await assert.rejects(klik(), e => e.status === 409 && /maximale aantal/.test(e.message) && e.result.routines.length === 1);
    assert.deepEqual(Object.keys(user.settings.strengthHevy.routines), ['peakform-full-a']);
    await assert.rejects(opzet({ secret: 'fout' }).klik(), /weigert de sleutel/);
    await assert.rejects(opzet({ secret: null }).klik(), e => e.status === 400 && /niet gekoppeld/.test(e.message));
    await assert.rejects(opzet().klik({ goal: 'onzin' }), e => e.status === 400);
    await assert.rejects(opzet().klik(null), e => e.status === 400);
  });
});

// De echte route in een kindproces, met database en Hevy nagebootst.
const BOOT = `
  const real = require('./db');
  const users = { 1: { id: 1, username: 'eigenaar', settings: {} }, 2: { id: 2, username: 'tweede', settings: {} } };
  const templates = {}, routines = [];
  const kopie = v => JSON.parse(JSON.stringify(v));
  const stub = {
    pool: {},
    query: async (sql, params = []) => ({ rows: /from users/i.test(sql) ? Object.values(users).filter(u => String(u.id) === String(params[0])) : [] }),
    getUserById: async id => kopie(users[id]), getDefaultUser: async () => kopie(users[1]), getUserIntegration: async () => null,
    getExerciseTemplates: async () => kopie(templates),
    upsertExerciseTemplate: async (uid, t) => { templates[t.id] = { title: t.title, type: t.type }; },
    saveUserFields: async (id, f) => { Object.assign(users[id], kopie(f)); },
    saveUserSetting: async (id, k, v) => { users[id].settings[k] = kopie(v); },
  };
  const fake = {};
  for (const [k, v] of Object.entries(real)) fake[k] = stub[k] || (typeof v !== 'function' ? v : async () => (['getWeightMap', 'getNutrition', 'getSleep'].includes(k) ? {} : []));
  require.cache[require.resolve('./db')].exports = fake;
  const axios = require('axios');
  axios.get = async url => {
    const id = url.split('/').pop();
    if (url.includes('exercise_templates')) return { data: { id, title: id, type: 'weight_reps' } };
    return { data: { routine: routines.find(r => r.id === id) } };
  };
  axios.post = async (url, body) => { const r = { ...body.routine, id: 'h' + routines.length }; routines.push(r); return { data: { routine: r } }; };
  axios.put = async (url, body) => { const r = routines.find(x => url.endsWith(x.id)); Object.assign(r, body.routine); return { data: { routine: r } }; };
  require('./server.js');
`;

test('KR6: route, alleen voor de ingelogde gebruiker met eigen Hevy', async t => {
  const port = await new Promise(resolve => { const s = net.createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => resolve(p)); }); });
  const SECRET = 'kr6-test-geheim', base = `http://localhost:${port}`;
  const child = spawn(process.execPath, ['-e', BOOT], { cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, PORT: String(port), JWT_SECRET: SECRET, MULTI_USER_LOGIN: '1', AUTH_USERNAME: 'eigenaar', HEVY_API_KEY: 'sleutel',
      AUTH_PASSWORD_HASH: '$2a$04$' + 'a'.repeat(53), DATA_PATH: path.join(os.tmpdir(), 'kr6-geen-data.json') } });
  t.after(() => child.kill());
  let log = '';
  child.stdout.on('data', d => { log += d; });
  child.stderr.on('data', d => { log += d; });
  for (let i = 0; ; i++) {
    try { await fetch(base + '/api/login', { method: 'POST' }); break; }
    catch { if (i > 100) throw new Error('server startte niet:\n' + log); await new Promise(r => setTimeout(r, 100)); }
  }
  const roep = async (url, body, uid = 1, username = 'eigenaar') => {
    const r = await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', ...(uid ? { cookie: 'peakform_session=' + jwt.sign({ uid, username }, SECRET) } : {}) }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const eerste = await roep('/api/strength-plan/hevy', KEUZE);
  assert.deepEqual([eerste.status, statussen(eerste.body)], [200, ['aangemaakt', 'aangemaakt']], log);
  await roep('/api/data', { settings: { strengthHevy: null } }); // oude kopie van settings
  assert.deepEqual(statussen((await roep('/api/strength-plan/hevy', KEUZE)).body), ['bijgewerkt', 'bijgewerkt'], log);
  assert.equal((await roep('/api/strength-plan/hevy', { goal: 'onzin' })).status, 400);
  assert.equal((await roep('/api/strength-plan/hevy', KEUZE, 2, 'tweede')).status, 400);
  assert.equal((await roep('/api/strength-plan/hevy', KEUZE, null)).status, 401);
});
