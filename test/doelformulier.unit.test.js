'use strict';
// EP5: doelformulier met eventprofiel. Canon: docs/PeakForm_Trainingstheorie.md,
// sectie "Specificiteit per eventtype".
const { test, describe } = require('node:test');
const assert = require('node:assert');
const GF = require('../public/js/goal-form.js');
const engine = require('../engine');

describe('snelkeuzes', () => {
  test('sleutels gelijk aan engine.EVENT_PROFILE_PRESETS', () => {
    for (const sport of ['cycling', 'running']) {
      const keys = GF.PRESETS[sport].map(p => p.key);
      const presets = { cycling: ['prologue', 'time_trial', 'hill_climb_tt', 'criterium', 'road_race', 'gran_fondo'], running: ['5k', '10k', 'half_marathon', 'marathon', 'trail'] };
      assert.deepStrictEqual(keys, presets[sport]);
      assert.deepStrictEqual(GF.SURFACES[sport].map(s => s[0]), sport === 'cycling' ? ['road', 'gravel', 'mtb'] : ['road', 'trail']);
    }
  });

  test('elke snelkeuze geeft een body die de engine zonder fouten accepteert', () => {
    for (const sport of ['cycling', 'running']) {
      for (const p of GF.PRESETS[sport]) {
        const f = GF.applyPreset(GF.formFromGoal({ sport, date: '2027-06-27', priority: 'A' }), p.key);
        const body = GF.buildGoalBody(f);
        const { errors, profile } = engine.validateEventProfile(body, sport);
        assert.deepStrictEqual(errors, [], sport + ' ' + p.key);
        assert.strictEqual(profile.preset, p.key);
        assert.ok(profile.duration_min > 0, p.key);
      }
    }
  });

  test('startwaarden van elke snelkeuze geven het engineprofiel van die snelkeuze', () => {
    const expected = { prologue: 'short_steady', time_trial: 'threshold_steady', hill_climb_tt: 'threshold_steady', criterium: 'variable',
      road_race: 'variable', gran_fondo: 'long_steady', '5k': 'run_short', '10k': 'run_short', half_marathon: 'run_threshold', marathon: 'run_long', trail: 'run_long' };
    for (const sport of ['cycling', 'running']) {
      for (const p of GF.PRESETS[sport]) {
        const body = GF.buildGoalBody(GF.applyPreset(GF.formFromGoal({ sport }), p.key));
        assert.strictEqual(engine.deriveEventProfile(body).key, expected[p.key], p.key);
      }
    }
  });
});

describe('lopen: afstand + doeltijd naar duration_min', () => {
  test('doeltijd u:mm:ss wordt hele minuten', () => {
    assert.strictEqual(GF.runDurationMin({ distance_km: '21,1', goal_time: '1:55:00' }), 115);
    assert.strictEqual(GF.runDurationMin({ distance_km: '10', goal_time: '49:40' }), 50);
    assert.strictEqual(GF.runDurationMin({ distance_km: '5', goal_time: '0:22:29' }), 22);
  });

  test('zonder doeltijd: afstand × tempo', () => {
    assert.strictEqual(GF.runDurationMin({ distance_km: '10', pace: '5:00' }), 50);
    assert.strictEqual(GF.runDurationMin({ distance_km: '42,2', pace: '5:41' }), 240);
  });

  test('doeltijd wint van tempo; ongeldige invoer geeft null', () => {
    assert.strictEqual(GF.runDurationMin({ distance_km: '10', goal_time: '45:00', pace: '6:00' }), 45);
    assert.strictEqual(GF.runDurationMin({ distance_km: '10', goal_time: '45:75' }), null);
    assert.strictEqual(GF.runDurationMin({ distance_km: '', pace: '5:00' }), null);
    assert.strictEqual(GF.runDurationMin({}), null);
  });

  test('tempo en doeltijd rekenen in elkaar om', () => {
    assert.strictEqual(GF.paceFromTime('10', '0:50:00'), '5:00');
    assert.strictEqual(GF.timeFromPace('21.1', '5:00'), '1:45:30');
  });

  test('body voor een halve marathon draagt de omgerekende duur, geen afstand', () => {
    const body = GF.buildGoalBody({ name: 'HM', date: '2027-04-04', priority: 'A', sport: 'running', distance_km: '21,1', goal_time: '1:45:30', preset: 'half_marathon', elevation_m: '80', effort_pattern: 'steady', days: '1', surface: 'road', duration_min: '999' });
    assert.strictEqual(body.duration_min, 106);
    assert.ok(!('distance_km' in body));
    assert.deepStrictEqual(engine.validateEventProfile(body, 'running').errors, []);
  });

  test('opgeslagen loopdoel terug in het formulier: afstand uit snelkeuze, doeltijd uit duur', () => {
    const f = GF.formFromGoal({ sport: 'running', preset: '10k', duration_min: 50, date: '2027-05-01', priority: 'B' });
    assert.strictEqual(f.distance_km, '10');
    assert.strictEqual(f.goal_time, '0:50:00');
    assert.strictEqual(f.pace, '5:00');
    assert.strictEqual(GF.buildGoalBody(f).duration_min, 50);
  });
});

describe('PUT-body: alle profielvelden mee', () => {
  test('lege velden gaan als null mee, zodat PUT ze wist', () => {
    const body = GF.buildGoalBody({ name: 'TT', date: '2027-06-27', priority: 'A', sport: 'cycling', duration_min: '', elevation_m: '', effort_pattern: '', days: '', surface: '', preset: '' });
    for (const k of GF.PROFILE_FIELDS) {
      assert.ok(Object.prototype.hasOwnProperty.call(body, k), k);
      assert.strictEqual(body[k], null, k);
    }
    assert.deepStrictEqual(GF.PROFILE_FIELDS, engine.EVENT_PROFILE_FIELDS.slice());
  });

  test('geen getal gaat ongewijzigd mee, zodat de server met reden weigert', () => {
    const body = GF.buildGoalBody({ sport: 'cycling', date: '2027-06-27', priority: 'A', duration_min: 'abc' });
    assert.strictEqual(body.duration_min, 'abc');
    assert.ok(engine.validateEventProfile(body, 'cycling').errors.length > 0);
  });
});

// Nep-api met dezelfde vorm als app.js api(): gooit bij !ok een Error met
// message = serverreden en status.
function fakeApi(routes) {
  const calls = [];
  const fn = async (path, opts = {}) => {
    const key = (opts.method || 'GET') + ' ' + path;
    calls.push(key);
    const r = routes[key];
    if (!r) throw Object.assign(new Error('onbekend ' + key), { status: 500 });
    if (r.status && r.status >= 400) throw Object.assign(new Error(r.error), { status: r.status, body: { error: r.error } });
    return r.body;
  };
  fn.calls = calls;
  return fn;
}
const LIST = [{ id: 1, name: 'TT', date: '2027-06-27', priority: 'A', sport: 'cycling' }];

describe('verwijderflow', () => {
  test('gelukt: verse lijst, formulier dicht', async () => {
    const api = fakeApi({ 'DELETE /api/goal-events/2': { body: { goalEvents: LIST } } });
    const out = await GF.deleteGoal(api, 2);
    assert.deepStrictEqual(out, { ok: true, list: LIST, close: true, message: '' });
  });

  test('404 (al weg): lijst opnieuw ophalen en formulier dicht, geen foutmelding', async () => {
    const api = fakeApi({
      'DELETE /api/goal-events/2': { status: 404, error: 'Doel niet gevonden' },
      'GET /api/goal-events': { body: { goalEvents: LIST } },
    });
    const out = await GF.deleteGoal(api, 2);
    assert.deepStrictEqual(out, { ok: true, list: LIST, close: true, message: '' });
    assert.deepStrictEqual(api.calls, ['DELETE /api/goal-events/2', 'GET /api/goal-events']);
  });

  test('andere fout: formulier blijft open met de reden van de server', async () => {
    const api = fakeApi({ 'DELETE /api/goal-events/2': { status: 500, error: 'database onbereikbaar' } });
    const out = await GF.deleteGoal(api, 2);
    assert.deepStrictEqual(out, { ok: false, list: null, close: false, message: 'database onbereikbaar' });
  });

  test('opslaan: 400 toont de serverreden, 404 sluit met melding', async () => {
    const bad = fakeApi({ 'PUT /api/goal-events/1': { status: 400, error: 'Ongeldig eventprofiel: days moet een geheel getal van 1 tot 30 zijn' } });
    const o1 = await GF.submitGoal(bad, 1, {});
    assert.strictEqual(o1.close, false);
    assert.match(o1.message, /days moet een geheel getal/);
    const gone = fakeApi({ 'PUT /api/goal-events/9': { status: 404, error: 'Doel niet gevonden' }, 'GET /api/goal-events': { body: { goalEvents: LIST } } });
    const o2 = await GF.submitGoal(gone, 9, {});
    assert.strictEqual(o2.close, true);
    assert.deepStrictEqual(o2.list, LIST);
    const post = fakeApi({ 'POST /api/goal-events': { body: { goalEvents: LIST } } });
    assert.strictEqual((await GF.submitGoal(post, null, {})).ok, true);
  });

  test('formulier blijft alleen open voor een doel dat nog bestaat', () => {
    assert.strictEqual(GF.stillExists(LIST, 1), true);
    assert.strictEqual(GF.stillExists(LIST, 2), false);
    assert.strictEqual(GF.stillExists(LIST, null), true);
  });
});

describe('lijstomschrijving', () => {
  test('alleen opgeslagen velden', () => {
    assert.strictEqual(GF.profileSummary({ sport: 'cycling', preset: 'criterium', duration_min: 60, elevation_m: 50, effort_pattern: 'variable', days: 1 }), 'criterium · 60 min · 50 hm');
    assert.strictEqual(GF.profileSummary({ sport: 'cycling', duration_min: 330, elevation_m: 5000, days: 3 }), '5:30 u · 5000 hm · 3 dagen');
    assert.strictEqual(GF.profileSummary({ sport: 'cycling' }), '');
  });
});
