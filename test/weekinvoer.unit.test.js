'use strict';
// Vaste week met schuiven en dagdelen (PM1b): om de week, urenbudget, voorstel uit
// historie en het pure deel van de weekinvoer.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { parseWeekPattern, mergeAvailabilityView, dayFollowsPattern, weeklyEnduranceHours } = require('../availability');
const { suggestWeekPattern } = require('../weekSuggestion');
const { separationLevel } = require('../planner');
const E = require('../public/js/week-editor.js');
const engine = require('../engine');

const MA = '2026-07-13';
const slot = (day, minutes, modalities, extra = {}) => ({ day, minutes, modalities, ...extra });
const patroon = slots => parseWeekPattern(slots, MA).pattern;
const plusDagen = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

describe('om de week', () => {
  const p = patroon([slot('monday', 60, ['cycling'], { biweekly_from: '2026-07-20' }), slot('tuesday', 45, ['running'])]);
  test('vult alleen elke tweede week, ook over de klokwissel', () => {
    const maandagen = mergeAvailabilityView([], {}, MA, '2026-11-15', p).filter(s => s.minutes === 60).map(s => s.slot_date);
    assert.deepEqual(maandagen.slice(0, 3), ['2026-07-20', '2026-08-03', '2026-08-17']);
    assert.equal(maandagen.at(-1), '2026-11-09');
  });
  test('een beginweek later dan de datum telt terug', () => {
    const later = patroon([slot('monday', 60, ['cycling'], { biweekly_from: '2026-08-10' })]);
    assert.deepEqual(mergeAvailabilityView([], {}, MA, '2026-08-02', later).map(s => s.slot_date), [MA, '2026-07-27']);
  });
  test('een lege dag in de vrije week volgt het patroon', () => {
    assert.ok(dayFollowsPattern([], p, MA));
    assert.ok(!dayFollowsPattern([], p, '2026-07-20'));
  });
  test('beginweek moet een maandag zijn', () => {
    for (const bad of ['2026-07-21', 'nu', 5, '2026-02-30']) assert.ok(parseWeekPattern([slot('monday', 60, ['cycling'], { biweekly_from: bad })], MA).error, String(bad));
  });
});

describe('urenbudget', () => {
  const clubrit = { day: 'saturday', modality: 'cycling', duration: 150 };
  const uren = (slots, fixedSessions = [], extra = {}) => weeklyEnduranceHours({ pattern: patroon(slots), fixedSessions, monday: MA, ...extra });
  test('kracht telt niet, vaste ritten wel', () => {
    assert.equal(uren([slot('tuesday', 60, ['cycling']), slot('wednesday', 60, ['strength'])], [clubrit, { day: 'monday', modality: 'strength', duration: 60 }]), 3.5);
  });
  test('vaste sessie op een tijdvak van dezelfde sport telt niet dubbel', () => {
    assert.equal(uren([slot('saturday', 90, ['cycling'])], [clubrit]), 2.5);
    assert.equal(uren([slot('saturday', 180, ['cycling'])], [clubrit]), 3);
    assert.equal(uren([slot('saturday', 60, ['running'])], [clubrit]), 3.5);
  });
  test('om de week is het gemiddelde van beide weken', () => {
    assert.equal(uren([slot('monday', 120, ['cycling'], { biweekly_from: MA }), slot('tuesday', 60, ['running'])]), 2);
  });
  test('zonder patroon tellen de tijdvakken van die week, zonder overgeslagen vaste sessies', () => {
    const view = [{ slot_date: '2026-07-14', minutes: 60, modalities: ['cycling'] }];
    const met = skipDates => weeklyEnduranceHours({ pattern: null, view, monday: MA, fixedSessions: [{ ...clubrit, skipDates }] });
    assert.equal(met(undefined), 3.5);
    assert.equal(met(['2026-07-18']), 1);
  });
  test('met een patroon wint het patroon van het oude veld weekuren', () => {
    const plan = settings => engine.computeTrainingPlan({ goals: {}, planWeeklyHours: 6 }, { settings, nowMs: Date.parse(MA), metrics: { ctl: 40 } });
    const oud = plan({ weekCapacity: { hours: 9 } });
    const nieuw = plan({ weekCapacity: { hours: 9 }, weekPattern: patroon([slot('tuesday', 60, ['cycling'])]) });
    assert.deepEqual([oud.weeklyHours, oud.budgetSource, nieuw.weeklyHours, nieuw.budgetSource], [9, 'weekCapacity', 6, 'weekPattern']);
  });
});

describe('voorstel uit Strava en Hevy', () => {
  const rit = (date, uur, min, type = 'Ride') => ({ type, moving_time: min * 60, start_date_local: `${date}T${String(uur).padStart(2, '0')}:00:00Z` });
  const weken = (n, f) => Array.from({ length: n }, (_, w) => f(plusDagen(MA, -7 * (w + 1)), w)).flat();
  const voorstel = (activities, hevyWorkouts = [], fixedSessions = []) => suggestWeekPattern({ activities, hevyWorkouts, fixedSessions, monday: MA });

  test('dag met minstens de helft van de weken, mediaan naar boven op een kwartier', () => {
    const acts = weken(8, (m, w) => [rit(plusDagen(m, 1), 18, 62 + w), ...(w < 3 ? [rit(plusDagen(m, 4), 18, 60)] : [])]);
    assert.deepEqual(voorstel(acts), { weeks: 8, slots: [{ day: 'tuesday', minutes: 75, modalities: ['cycling'], time_of_day: null }] });
  });
  test('kracht en fietsen op één dag krijgen elk een dagdeel, op volgorde', () => {
    // 05:30 UTC is 07:30 in Nederland.
    const hevy = weken(8, m => [{ start_time: plusDagen(m, 1) + 'T05:30:00Z', end_time: plusDagen(m, 1) + 'T06:25:00Z' }]);
    const r = voorstel(weken(8, m => [rit(plusDagen(m, 1), 10, 60)]), hevy);
    assert.deepEqual(r.slots.map(s => [s.modalities[0], s.minutes, s.time_of_day]), [['strength', 60, '08:00'], ['cycling', 60, '14:00']]);
  });
  test('afwisselend fietsen en lopen wordt één dag met fietsen of lopen', () => {
    const r = voorstel(weken(8, (m, w) => [rit(plusDagen(m, 3), 18, 60, w < 3 ? 'Ride' : w < 6 ? 'Run' : 'Swim')]));
    assert.deepEqual(r.slots.map(s => [s.day, s.modalities]), [['thursday', ['cycling', 'running']]]);
  });
  test('vaste sessies staan er al en komen niet in het voorstel', () => {
    assert.deepEqual(voorstel(weken(8, m => [rit(plusDagen(m, 5), 9, 150)]), [], [{ day: 'saturday', modality: 'cycling' }]).slots, []);
  });
  test('te weinig historie geeft geen voorstel', () => {
    assert.deepEqual(voorstel(weken(3, m => [rit(plusDagen(m, 1), 18, 60)])), { weeks: 3, slots: [] });
    assert.deepEqual(voorstel([]), { weeks: 0, slots: [] });
  });
  test('elk voorstel past in PUT /api/week-pattern', () => {
    const druk = weken(8, m => [rit(plusDagen(m, 1), 18, 400), rit(plusDagen(m, 1), 19, 30, 'Run')]);
    const hevy = weken(8, m => [{ start_time: plusDagen(m, 1) + 'T18:30:00Z', end_time: plusDagen(m, 1) + 'T19:30:00Z' }]);
    const { slots } = voorstel(druk, hevy);
    assert.deepEqual(slots.map(s => s.time_of_day), ['08:00', '14:00', '20:00']);
    assert.ok(!parseWeekPattern(slots, MA).error);
  });
});

describe('weekinvoer in de browser', () => {
  const k = (t, extra) => ({ minutes: 60, modalities: ['strength'], time_of_day: t, ...extra });
  test('tweede training: de eerste krijgt een dagdeel, de nieuwe het volgende', () => {
    const r = E.addTraining([{ minutes: 60, modalities: ['cycling'], time_of_day: null }], [], ['cycling']);
    assert.deepEqual(r.slots.map(s => [s.modalities[0], s.time_of_day]), [['cycling', '08:00'], ['strength', '14:00']]);
    assert.equal(r.index, 1);
  });
  test('na een avondtraining komt de nieuwe ervoor; om de week gaat mee; bij drie is de dag vol', () => {
    const r = E.addTraining([k('20:00', { biweekly_from: MA })], [], ['running']);
    assert.deepEqual([r.index, r.slots[0].time_of_day, r.slots[0].modalities, r.slots[0].biweekly_from], [0, '08:00', ['running'], MA]);
    assert.equal(E.addTraining([k('08:00'), k('14:00'), k('20:00')], [], null), null);
    assert.equal(E.addTraining([k('08:00'), k('14:00')], ['19:00'], null), null);
  });
  test('blijft binnen de toegestane sporten', () => {
    assert.deepEqual(E.addTraining([{ minutes: 60, modalities: ['running'], time_of_day: null }], [], ['running'], ['running', 'cycling']).slots[1].modalities, ['running']);
  });
  test('dagdelen liggen ver genoeg uit elkaar voor de minimale scheiding lopen en benen', () => {
    const uur = t => Number(t.slice(0, 2));
    const [a, b, c] = E.addTraining([k('08:00'), k('14:00')], [], null).slots.map(s => uur(s.time_of_day));
    for (const gat of [b - a, c - b]) assert.notEqual(separationLevel(gat, 24, {}), 'conflict');
  });
  test('labels', () => {
    assert.deepEqual([null, '08:00', '14:00', '18:30'].map(E.partLabel), ['', 'Ochtend', 'Middag', 'Avond 18:30']);
    assert.equal(E.sportLabel(['running', 'cycling']), 'fietsen of lopen');
    assert.deepEqual([45, 60, 75].map(E.duration), ['45 min', '1 uur', '1 uur 15']);
  });
  test('zelfde om de week als de server', () => {
    const p = patroon([slot('monday', 60, ['cycling'], { biweekly_from: '2026-07-20' })]);
    for (let w = -4; w < 20; w++) {
      const m = plusDagen(MA, 7 * w);
      assert.equal(E.patternFor(p.slots, 0, m).length, mergeAvailabilityView([], {}, m, m, { ...p, from: null }).length, m);
    }
  });
});
