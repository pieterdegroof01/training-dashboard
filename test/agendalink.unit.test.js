'use strict';
// AGN2: het plan als agenda-abonnement (calendarFeed.js) en de geheime link in server.js.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { newDb } = require('pg-mem');
const { buildFeed, emptyFeed, feedSessions } = require('../calendarFeed');
const db = require('../db');
const { start, account } = require('./plan-server');
const { invoer, NOW, SITUATIES } = require('./plan-scenarios');

const BASE = 'https://peakform.test';
const VANDAAG = '2027-01-06'; // woensdag
const nowMs = Date.parse(VANDAAG + 'T08:00:00Z');
const SKELET = { weekStart: '2027-01-04', next: { weekStart: '2027-01-11' } };
const rit = (x = {}) => ({ type: 'cycling', title: 'Duur Z2 70min', duration: 70, startTime: '18:30', startReason: 'dagdeel', ...x });
const feed = (x = {}) => buildFeed({ weekPlan: {}, goalPlan: null, skeleton: SKELET, goalEvents: [], base: BASE, nowMs, ...x });

// Leest de agenda zoals een agenda-app: regels samenvoegen, afspraken als object.
function lees(ics) {
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  for (const r of ics.split('\r\n')) assert.ok(Buffer.byteLength(r) <= 75, 'regel te lang: ' + r);
  assert.ok(!/[^\r]\n/.test(ics), 'elke regel eindigt op CRLF');
  const regels = ics.replace(/\r\n /g, '').split('\r\n'), uit = [];
  let e = null;
  for (const r of regels) {
    if (r === 'BEGIN:VEVENT') e = {};
    else if (r === 'END:VEVENT') { uit.push(e); e = null; }
    else if (e) { const i = r.indexOf(':'); e[r.slice(0, i)] = r.slice(i + 1); }
  }
  assert.equal(new Set(uit.map(x => x.UID)).size, uit.length, 'elke afspraak heeft een eigen UID');
  return uit;
}
const T = 'DTSTART;TZID=Europe/Amsterdam', E = 'DTEND;TZID=Europe/Amsterdam';

describe('agenda vullen', () => {
  it('een training heeft kloktijd, duur, blokken en de reden van zijn tijd', () => {
    const [e] = lees(feed({ weekPlan: { '2027-01-07': [rit({ title: 'Sweet Spot 3×10min', duration: 60, blokken: [
      { type: 'warmup', zone: 'Z2', duration: 10, wattMin: 140, wattMax: 188 },
      { type: 'work', zone: 'Z4', duration: 10, wattMin: 220, wattMax: 235, herhalingen: 3, herstelBlok: { duration: 5, zone: 'Z2' } },
      { type: 'cooldown', zone: 'Z1', duration: 5, wattMin: 0, wattMax: 138 }] })] } }));
    assert.equal(e[T], '20270107T183000');
    assert.equal(e[E], '20270107T193000');
    assert.equal(e.SUMMARY, 'Sweet Spot 3 × 10 min');
    assert.equal(e.DESCRIPTION, '10 min warming-up\\, zone 2\\, 140-188 W\\n3 × 10 min zone 4\\, 220-235 W\\, steeds 5 min rustig ertussen\\n5 min uitrijden\\, zone 1\\, tot 138 W\\n\\nBegintijd: het dagdeel uit je vaste week.');
    assert.equal(e.URL, BASE + '/week');
  });
  it('vaste weken uit het weekplan, latere weken uit het plan met de melding dat ze kunnen schuiven', () => {
    const goalPlan = { sessions: { '2027-01-13': [rit({ title: 'Verouderd' })], '2027-01-20': [rit()], '2027-01-21': [rit()] } };
    const uit = lees(feed({ goalPlan, weekPlan: { '2027-01-13': [rit({ title: 'Tempo Z3 3×10min' })], '2027-01-21': [rit({ title: 'Zelf gezet' })] } }));
    assert.deepEqual(uit.map(x => x.SUMMARY), ['Tempo 3 × 10 min', 'Rustige duurrit', 'Zelf gezet']);
    assert.deepEqual(uit.map(x => /nog veranderen/.test(x.DESCRIPTION)), [false, true, false]);
  });
  it('zonder plan tot het doel telt alleen het weekplan', () => {
    assert.equal(lees(feed({ skeleton: null, weekPlan: { '2027-01-07': [rit()], '2027-01-14': [rit()] } })).length, 2);
  });
  it('gedaan krijgt een vinkje en blijft twee weken, gemist en ongepland staan er niet in', () => {
    const weekPlan = { '2026-12-22': [rit({ completionScore: 90 })], '2026-12-23': [rit({ completionScore: 90 })], '2027-01-04': [rit()], '2027-01-05': [rit(), rit({ missed: true, completionScore: 0 }), rit({ unplanned: true })],
      '2027-01-06': [rit({ matchedActivityId: 5 }), { type: 'rest' }] };
    assert.deepEqual(feedSessions({ weekPlan, skeleton: SKELET, today: VANDAAG }).map(x => [x.date, x.done]), [['2026-12-23', true], ['2027-01-05', false], ['2027-01-06', true]]);
    assert.equal(lees(feed({ weekPlan }))[0].SUMMARY, '✓ Rustige duurrit');
  });
  it('een wedstrijddag staat bij de hele dag', () => {
    const [e] = lees(feed({ goalEvents: [{ name: 'Ronde; van, Zuid', date: '2027-05-16', priority: 'A', sport: 'cycling' }, { name: 'Oud', date: '2026-11-01' }] }));
    assert.equal(e['DTSTART;VALUE=DATE'], '20270516');
    assert.equal(e['DTEND;VALUE=DATE'], '20270517');
    assert.equal(e.SUMMARY, 'Wedstrijd: Ronde\\; van\\, Zuid');
  });
  it('zonder begintijd de hele dag, over middernacht loopt door, twee op een dag blijven uit elkaar', () => {
    const uit = lees(feed({ weekPlan: { '2027-01-08': [rit({ startTime: undefined }), rit({ startTime: '23:30', duration: 60 })] } }));
    assert.equal(uit[0]['DTSTART;VALUE=DATE'], '20270108');
    assert.equal(uit[1][E], '20270109T003000');
  });
  it('herstel, notities en meldingen komen er nooit in, en er zijn geen herinneringen', () => {
    const ics = feed({ weekPlan: { '2027-01-07': [rit({ description: 'knie doet pijn', notes: 'gewicht 80', rationale: 'herstel laag', fueling: { gram: 60 } })] } });
    assert.doesNotMatch(ics.replace(/\r\n /g, ''), /knie|gewicht|herstel laag|VALARM/);
  });
  it('een lange naam met speciale tekens breekt niet midden in een teken', () => {
    const naam = 'Clubrit é × ✓ '.repeat(12).trim();
    assert.equal(lees(feed({ weekPlan: { '2027-01-07': [rit({ title: naam })] } }))[0].SUMMARY, naam);
  });
  it('een ingetrokken link geeft een geldige agenda zonder afspraken', () => assert.equal(lees(emptyFeed(nowMs)).length, 0));
});

describe('opslag van de link (pg-mem)', () => {
  it('maken, ophalen, vervangen en intrekken', async () => {
    const mem = newDb(), { Pool } = mem.adapters.createPg(), pool = new Pool();
    await pool.query('CREATE TABLE users (id BIGINT PRIMARY KEY); INSERT INTO users VALUES (1), (2);');
    await pool.query(db.CALENDAR_FEEDS_SQL);
    // db.query leest de pool van de module; hier dezelfde SQL op pg-mem.
    const bron = require('fs').readFileSync(require.resolve('../db'), 'utf8');
    const f = new Function('query', bron.slice(bron.indexOf('async function getCalendarFeed'), bron.indexOf('// Gecachete leesfuncties')) + 'return { getCalendarFeed, findCalendarFeedUser, saveCalendarFeed, touchCalendarFeed, deleteCalendarFeed };')((s, p) => pool.query(s, p));
    await f.saveCalendarFeed(1, 'a'); await f.saveCalendarFeed(1, 'b'); await f.saveCalendarFeed(2, 'c');
    assert.equal((await f.getCalendarFeed(1)).token, 'a');
    await f.touchCalendarFeed('a');
    assert.ok((await f.getCalendarFeed(1)).fetched_at);
    assert.equal((await f.getCalendarFeed(2)).fetched_at, null);
    await f.saveCalendarFeed(1, 'd', { replace: true });
    assert.equal(await f.findCalendarFeedUser('a'), null);
    assert.equal(Number(await f.findCalendarFeedUser('d')), 1);
    assert.equal((await f.getCalendarFeed(1)).fetched_at, null);
    await f.deleteCalendarFeed(1);
    assert.equal(await f.getCalendarFeed(1), null);
  });
});

describe('de link op de server', () => {
  let s;
  before(async () => {
    const i = invoer('fietser');
    const user = id => account(id, 'u' + id, { settings: { ...i.input.state.settings, onboardingDone: true } });
    const doelen = SITUATIES.fietser.doelen.map((d, k) => ({ ...d, id: k + 1 }));
    s = await start({ now: NOW, users: { 1: account(1, 'eigenaar'), 2: user(2), 3: account(3, 'u3') }, activities: { 2: i.input.state.activities }, goals: { 2: doelen } });
    await s.hour(NOW);
  });
  after(() => s && s.stop());
  const haal = path => fetch(s.base + path);
  const maak = async (id, body = {}) => (await s.api(id, 'POST', '/api/calendar-feed', body)).body.feed;

  it('geeft zonder inloggen het hele plan tot en met het laatste doel', async () => {
    const f = await maak(2);
    assert.match(f.path, /^\/agenda\/[\w-]{32}\.ics$/);
    assert.equal((await maak(2)).path, f.path); // nog een keer tikken maakt geen nieuwe
    const r = await haal(f.path), uit = lees(await r.text());
    assert.match(r.headers.get('content-type'), /^text\/calendar; charset=utf-8/);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const st = await s.state();
    const gepland = [...Object.values(st.users[2].week_plan), ...Object.values(st.plans[2].sessions)].flat().length;
    assert.equal(uit.length, gepland + 4);
    assert.equal(uit.filter(x => x.SUMMARY.startsWith('Wedstrijd: ')).length, 4);
    assert.ok(uit.every(x => x[T] || x['DTSTART;VALUE=DATE']));
    assert.ok((await s.api(2, 'GET', '/api/calendar-feed')).body.feed.fetchedAt);
  });
  it('volgt een andere trainingstijd bij de eerstvolgende keer ophalen', async () => {
    const f = await maak(2);
    const st = await s.state(), datum = Object.keys(st.users[2].week_plan).sort().find(d => st.users[2].week_plan[d].length === 1);
    const plan = { ...st.users[2].week_plan, [datum]: [{ type: 'cycling', title: 'Duur Z2 70min', duration: 70, timeOfDay: '08:00', source: 'user' }] };
    await s.set({ users: { 2: { week_plan: plan, settings: { ...st.users[2].settings, weekPattern: undefined } } } });
    assert.equal((await s.api(2, 'PUT', '/api/day-times', { week: ['06:15', '12:00', '19:00'], weekend: ['06:15', '13:00', '17:00'], usual: { week: 2, weekend: 0 } })).status, 200);
    const e = lees(await (await haal(f.path)).text()).find(x => (x[T] || '').startsWith(datum.replace(/-/g, '')));
    assert.equal(e[T].slice(9), '061500');
  });
  it('intrekken en vervangen maken de oude link leeg; een ander account ziet niets', async () => {
    const oud = await maak(2), nieuw = await maak(2, { replace: true });
    assert.notEqual(nieuw.path, oud.path);
    assert.equal(lees(await (await haal(oud.path)).text()).length, 0);
    assert.ok(lees(await (await haal(nieuw.path)).text()).length > 0);
    assert.equal((await s.api(3, 'GET', '/api/calendar-feed')).body.feed, null);
    assert.equal(lees(await (await haal((await maak(3)).path)).text()).length, 0); // nog geen plan
    await s.api(2, 'DELETE', '/api/calendar-feed');
    assert.equal(lees(await (await haal(nieuw.path)).text()).length, 0);
    assert.equal((await haal('/agenda/onzin.ics')).status, 200);
  });
  it('de instellingen zelf vragen wel een sessie', async () => assert.equal((await haal('/api/calendar-feed')).status, 401));
  it('een storing geeft een fout en nooit een lege agenda', async () => {
    const f = await maak(2);
    await s.set({ feeds: { kapot: true } });
    assert.equal((await haal(f.path)).status, 503);
    await s.set({ feeds: { kapot: false } });
  });
});
