'use strict';
// AGN3: de begintijd van één training wijzigen (startTimes.js, PUT /api/weekplan/:date/:index/tijd),
// de melding als de agenda achterloopt (calendarFeed.js) en het scherm (start-time.js).
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_DAY_TIMES, chooseTime, forgetDate, dayEffect, withStartTimes, slotsWithStart } = require('../startTimes');
const { feedState, feedLag } = require('../calendarFeed');
const T = require('../public/js/start-time.js');
const { start, account } = require('./plan-server');
const { invoer, NOW, SITUATIES } = require('./plan-scenarios');

const DI = '2027-01-05', DI2 = '2027-01-12', VANDAAG = '2027-01-04';
const s = (type, duration, x = {}) => ({ type, duration, title: type, ...x });
const vak = (modalities, time_of_day = null) => ({ modalities, minutes: 60, time_of_day });
const KRACHT = ['strength'], FIETS = ['cycling'];
const reken = (days, own, slots = []) => withStartTimes(days, { slotsOn: () => slots, times: DEFAULT_DAY_TIMES, own, from: VANDAAG });
const tijden = list => list.map(x => [x.startTime, x.startReason]);
const kies = (own, sessions, i, time, x = {}) => chooseTime(own, { date: DI, sessions, session: sessions[i], slots: [], time, every: false, today: VANDAAG, ...x });

describe('eigen tijd per training', () => {
  it('deze keer geldt alleen op die dag, elke week ook daarna', () => {
    const dag = [s('cycling', 60)];
    const een = kies(null, dag, 0, '17:45').own, elke = kies(een, dag, 0, '16:00', { every: true }).own;
    assert.deepEqual(['2027-01-05', DI2].map(d => tijden(reken({ [d]: dag }, een)[d])[0]), [['17:45', 'deze_keer'], ['18:30', 'gewoon']]);
    assert.deepEqual(['2027-01-05', DI2].map(d => tijden(reken({ [d]: dag }, elke)[d])[0]), [['16:00', 'elke_week'], ['16:00', 'elke_week']]);
    assert.equal(tijden(reken({ '2027-01-06': dag }, elke)['2027-01-06'])[0][1], 'gewoon');
  });
  it('terugzetten haalt eerst de keuze van die dag weg, dan die van elke week', () => {
    const dag = [s('cycling', 60)];
    const beide = kies(kies(null, dag, 0, '16:00', { every: true }).own, dag, 0, '17:45').own;
    const een = kies(beide, dag, 0, null).own, geen = kies(een, dag, 0, null).own;
    assert.equal(reken({ [DI]: dag }, een)[DI][0].startReason, 'elke_week');
    assert.equal(reken({ [DI]: dag }, geen)[DI][0].startReason, 'gewoon');
  });
  it('een andere training schuift mee naar zes uur ertussen', () => {
    const dag = [s('strength', 60), s('cycling', 60)], vakken = [vak(KRACHT, '08:00'), vak(FIETS, '20:00')];
    const voor = reken({ [DI]: dag }, null, vakken)[DI];
    const na = reken({ [DI]: voor }, kies(null, voor, 1, '12:00', { slots: vakken }).own, vakken)[DI];
    assert.deepEqual(tijden(na), [['06:00', 'zes_uur'], ['12:00', 'deze_keer']]);
    assert.deepEqual(dayEffect(voor, na, 1), { moved: [{ index: 0, from: '07:00', to: '06:00' }], clashes: [] });
  });
  it('twee vaste tijden schuiven niet, maar geven een waarschuwing', () => {
    const dag = [s('strength', 60), s('cycling', 90, { source: 'fixed', fixedId: 'club', timeOfDay: '09:00' })];
    const op = t => { const na = reken({ [DI]: dag }, kies(null, dag, 0, t).own)[DI]; return dayEffect(dag.map((x, i) => ({ ...x, startTime: na[i].startTime })), na, 0).clashes; };
    assert.deepEqual(op('09:30'), [{ index: 1, kind: 'overlap' }]);
    assert.deepEqual(op('12:00'), [{ index: 1, kind: 'zes_uur', minutes: 180 }]);
    assert.deepEqual(op('15:00'), []);
  });
  it('een vaste sessie kan één keer anders, niet elke week', () => {
    const dag = [s('cycling', 90, { source: 'fixed', fixedId: 'club', timeOfDay: '09:00' })];
    assert.deepEqual(tijden(reken({ [DI]: dag }, kies(null, dag, 0, '10:00').own)[DI]), [['10:00', 'deze_keer']]);
    assert.ok(kies(null, dag, 0, '10:00', { every: true }).error);
  });
  it('twee ritten op een dag houden elk hun eigen tijd', () => {
    const dag = [s('cycling', 60), s('cycling', 45)];
    assert.deepEqual(tijden(reken({ [DI]: dag }, kies(null, dag, 1, '07:15').own)[DI]), [['18:30', 'gewoon'], ['07:15', 'deze_keer']]);
  });
  it('een ander dagdeel in de vaste week gaat voor een oudere keuze', () => {
    const dag = [s('cycling', 60)], avond = [vak(FIETS, '20:00')], ochtend = [vak(FIETS, '08:00')];
    const own = kies(null, dag, 0, '17:45', { every: true, slots: avond }).own;
    assert.equal(reken({ [DI]: dag }, own, avond)[DI][0].startTime, '17:45');
    assert.equal(reken({ [DI]: dag }, own, ochtend)[DI][0].startTime, '07:00');
  });
  it('een dagdeel voor één dag vergeet de keuze van die dag, niet die van de vaste sessie', () => {
    const own = { dates: { [DI + '|cycling']: '17:45', [DI + '|vast:x']: '10:00', [DI2 + '|cycling']: '16:00' }, weekly: {} };
    assert.deepEqual(Object.keys(forgetDate(own, DI).dates), [DI + '|vast:x', DI2 + '|cycling']);
    assert.equal(forgetDate(own, '2027-01-07'), own);
  });
  it('controleert de invoer en ruimt voorbije dagen op', () => {
    const dag = [s('cycling', 60)];
    for (const fout of ['', '25:00', '7:00', '04:45', '22:15']) assert.ok(kies(null, dag, 0, fout).error, fout);
    assert.deepEqual(kies({ dates: { '2027-01-03|cycling': '10:00' } }, dag, 0, '17:45').own.dates, { [DI + '|cycling']: '17:45' });
  });
  it('de planner rekent met de gekozen tijd', () => {
    const vakken = [{ slot_date: DI, ...vak(KRACHT, '08:00') }, { slot_date: DI, ...vak(FIETS, '20:00') }];
    const own = { dates: { [DI + '|cycling']: '12:00' } };
    assert.deepEqual(slotsWithStart(vakken, {}, DEFAULT_DAY_TIMES, false, own).map(x => x.start_time), ['06:00', '12:00']);
    assert.deepEqual(slotsWithStart(vakken, {}, DEFAULT_DAY_TIMES).map(x => x.start_time), ['07:00', '18:30']);
  });
});

describe('wat de agenda nog niet weet', () => {
  const nowMs = Date.parse(DI + 'T08:00:00Z');
  const stand = weekPlan => feedState({ weekPlan, goalPlan: null, skeleton: null, nowMs });
  const rit = x => s('cycling', 70, { title: 'Duur Z2 70min', startTime: '18:30', ...x });
  const lag = (a, b) => feedLag(stand(a), stand(b), DI);
  it('andere tijd, duur, naam of blokken, nieuw en vervallen', () => {
    assert.deepEqual(lag({ [DI]: [rit()] }, { [DI]: [rit({ startTime: '17:45' })] }), [{ date: DI, was: { time: '18:30', name: 'Rustige duurrit', minutes: 70 }, now: { time: '17:45', name: 'Rustige duurrit', minutes: 70 } }]);
    assert.equal(lag({ [DI]: [rit()] }, { [DI]: [rit({ duration: 60 })] }).length, 1);
    assert.equal(lag({ [DI]: [rit()] }, { [DI]: [rit({ blokken: [{ type: 'work', zone: 'Z2', duration: 70 }] })] }).length, 1);
    assert.deepEqual(lag({ [DI]: [rit()] }, { [DI2]: [rit()] }).map(x => [x.date, !!x.was, !!x.now]), [[DI, true, false], [DI2, false, true]]);
  });
  it('gelijk, teruggezet, gedaan, voorbij of nooit opgehaald is geen achterstand', () => {
    assert.deepEqual(lag({ [DI]: [rit()] }, { [DI]: [rit()] }), []);
    assert.deepEqual(lag({ [DI]: [rit()] }, { [DI]: [rit({ matchedActivityId: 5, duration: 90 })] }), []);
    assert.deepEqual(lag({ '2027-01-04': [rit()] }, {}), []);
    assert.deepEqual(feedLag(null, stand({ [DI]: [rit()] }), DI), []);
  });
});

describe('teksten op het scherm', () => {
  const rit = x => s('cycling', 70, { title: 'Duur Z2 70min', startTime: '18:30', startReason: 'gewoon', ...x });
  it('paneel: knoppen passen bij de training', () => {
    const h = x => T.sheetHtml({ session: rit(x), date: DI });
    assert.match(h(), /Dinsdag 5 januari, 18:30 tot 19:40/);
    assert.match(h(), /Alleen deze dinsdag.*Elke dinsdag/);
    assert.doesNotMatch(h(), /data-td="terug"/);
    assert.match(h({ startReason: 'deze_keer' }), /Terugzetten/);
    assert.match(h({ startReason: 'elke_week' }), /Niet meer elke dinsdag/);
    assert.doesNotMatch(h({ source: 'fixed' }), /data-td="elke"/);
    assert.doesNotMatch(T.sheetHtml({ session: rit({ title: '<img src=x>' }), date: DI }), /<img/);
  });
  it('resultaat noemt wat meeschuift en wat knelt', () => {
    const list = [s('strength', 60, { title: 'Kracht: benen', startTime: '06:00' }), rit({ startTime: '12:00' })];
    const t = T.resultText({ list, index: 1, date: DI, kind: 'een', r: { moved: [{ index: 0, from: '07:00', to: '06:00' }], clashes: [{ index: 0, kind: 'zes_uur', minutes: 210 }] }, agenda: true });
    assert.equal(t[0], 'Alleen op dinsdag 5 januari om 12:00.');
    assert.equal(t[1], 'Kracht: benen schuift mee van 07:00 naar 06:00.');
    assert.match(t[2], /3,5 uur/);
    assert.match(t[3], /agenda/);
  });
  it('melding alleen voor de dagen op het scherm', () => {
    const x = (name, time, minutes = 70) => ({ name, time, minutes });
    const feed = { fetchedAt: DI + 'T10:40:00Z', lag: [{ date: DI, was: x('Rustige duurrit', '18:30'), now: x('Rustige duurrit', '17:45') }, { date: DI2, was: null, now: x('Herstelrit', '18:30') }] };
    assert.match(T.lagHtml(feed, [DI], DI), /Vandaag: rustige duurrit staat er nog om 18:30, het is nu 17:45\./);
    assert.match(T.lagHtml(feed, [DI2], DI), /Dinsdag: herstelrit om 18:30 ontbreekt nog\./);
    assert.equal(T.lagHtml(feed, ['2027-01-07'], DI), '');
    assert.equal(T.lagHtml(null, [DI], DI), '');
  });
  it('gedane trainingen tonen geen begintijd; de volgorde volgt de klok', () => {
    assert.equal(T.time(rit({ matchedActivityId: 5 })), null);
    assert.equal(T.canChange(rit(), '2027-01-04', DI), false);
    assert.deepEqual(T.inOrder([rit(), rit({ startTime: '07:00' })]).map(x => x.i), [1, 0]);
  });
});

describe('op de server', () => {
  let h, f, datum, plek;
  const put = (body, d = datum, i = plek) => h.api(2, 'PUT', `/api/weekplan/${d}/${i}/tijd`, body);
  const feed = async () => (await h.api(2, 'GET', '/api/calendar-feed')).body.feed;
  const ics = async () => (await (await fetch(h.base + f.path)).text()).replace(/\r\n /g, '');
  const inAgenda = async t => (await ics()).includes(`DTSTART;TZID=Europe/Amsterdam:${datum.replace(/-/g, '')}T${t.replace(':', '')}00`);
  const plan = async () => (await h.state()).users[2].week_plan;
  before(async () => {
    const i = invoer('fietser');
    h = await start({ now: NOW, users: { 1: account(1, 'eigenaar'), 2: account(2, 'u2', { settings: { ...i.input.state.settings, onboardingDone: true } }), 3: account(3, 'u3') },
      activities: { 2: i.input.state.activities }, goals: { 2: SITUATIES.fietser.doelen.map((d, k) => ({ ...d, id: k + 1 })) } });
    await h.hour(NOW);
    const wp = await plan(), vandaag = new Date(NOW).toISOString().slice(0, 10);
    datum = Object.keys(wp).sort().find(d => d > vandaag && wp[d].some(x => x.type === 'cycling' && x.source !== 'fixed'));
    plek = wp[datum].findIndex(x => x.type === 'cycling' && x.source !== 'fixed');
    f = (await h.api(2, 'POST', '/api/calendar-feed', {})).body.feed;
  });
  after(() => h && h.stop());

  it('app en agenda krijgen de tijd, en de melding is er tot de agenda hem ophaalt', async () => {
    assert.deepEqual((await feed()).lag, []); // nog nooit opgehaald
    await ics();
    assert.deepEqual((await feed()).lag, []);
    const wp = await plan(), titel = wp[datum][plek].title;
    const r = await put({ time: '17:10', title: titel });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.weekPlan[datum][plek].startTime, r.body.weekPlan[datum][plek].startReason, r.body.weekPlan[datum][plek].title], ['17:10', 'deze_keer', titel]);
    const { lag } = await feed();
    assert.deepEqual(lag.map(x => [x.date, x.now.time]), [[datum, '17:10']]);
    assert.ok(await inAgenda('17:10'));
    assert.deepEqual((await feed()).lag, []);
  });
  it('blijft staan na opnieuw plannen, de uurrun en een oude kopie van de instellingen', async () => {
    const oud = { ...(await h.state()).users[2].settings, ownTimes: { dates: {}, weekly: {} } };
    assert.equal((await h.api(2, 'POST', '/api/data', { settings: oud })).status, 200);
    assert.equal((await h.api(2, 'POST', '/api/weekplan/generate', { week: 'deze' })).status, 200);
    await h.hour(NOW + 36e5);
    const s2 = (await plan())[datum].filter(x => x.type === 'cycling');
    assert.equal(s2[0].startTime, '17:10');
    assert.ok(await inAgenda('17:10'));
  });
  it('elke week geldt ook in de weken tot het doel', async () => {
    plek = (await plan())[datum].findIndex(x => x.type === 'cycling' && x.source !== 'fixed');
    assert.equal((await put({ time: '16:20', every: true })).status, 200);
    const st = await h.state(), dag = d => new Date(d + 'T00:00:00Z').getUTCDay();
    const later = Object.entries(st.plans[2].sessions).filter(([d, l]) => dag(d) === dag(datum) && l.some(x => x.type === 'cycling' && x.source !== 'fixed'));
    assert.ok(later.length > 3);
    for (const [d, l] of later) assert.equal(l.find(x => x.type === 'cycling' && x.source !== 'fixed').startTime, '16:20', d);
  });
  it('wijzigen zet een training niet vast en geeft geen voorstel of wijziging in het plan', async () => {
    const st = await h.state();
    assert.ok(!st.users[2].week_plan[datum][plek].pinned);
    assert.deepEqual((await h.api(2, 'GET', '/api/plan/goal')).body.proposals.filter(p => p.kind === 'vaste_week'), []);
  });
  it('terugzetten geeft de gewone tijd weer', async () => {
    assert.equal((await put({ time: null })).status, 200);
    assert.ok(!['deze_keer', 'elke_week'].includes((await plan())[datum][plek].startReason));
  });
  it('weigert wat niet kan', async () => {
    assert.equal((await put({ time: '17:00', title: 'iets anders' })).status, 409);
    assert.equal((await put({ time: 'laat' })).status, 400);
    assert.equal((await put({ time: 17 })).status, 400);
    assert.equal((await put({ time: '17:00' }, datum, 9)).status, 404);
    assert.equal((await put({ time: '17:00' }, datum, 'x')).status, 404);
    assert.equal((await h.api(3, 'PUT', `/api/weekplan/${datum}/0/tijd`, { time: '17:00' })).status, 404);
    const wp = await plan(), oud = '2020-01-01';
    await h.set({ users: { 2: { week_plan: { ...wp, [oud]: wp[datum], [datum]: wp[datum].map((x, i) => (i === plek ? { ...x, matchedActivityId: 7 } : x)) } } } });
    assert.equal((await put({ time: '17:00' }, oud)).status, 409);
    assert.equal((await put({ time: '17:00' })).status, 409);
  });
});
