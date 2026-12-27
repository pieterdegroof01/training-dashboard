'use strict';
// PLA3 langs de echte server: het plan tot het doel bewaren, bijsturen, terugzetten en
// voorstellen, met een geheugendatabase en een verzette klok (plan-server.js).
// De regels zelf staan in planbijsturen.unit.test.js.
const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const { start, account } = require('./plan-server');
const { invoer, NOW, START } = require('./plan-scenarios');
const planner = require('../planner');
const { addDaysISO } = require('../planOverview');
const engine = require('../engine');

const DAG = 864e5;
const servers = [];
after(() => servers.forEach(s => s.stop()));

const doelen = naam => require('./plan-scenarios').SITUATIES[naam].doelen.map((d, i) => ({ ...d, id: i + 1 }));
async function maak(naam, { uid = 2, env = {}, extra = {}, run = true } = {}) {
  const i = invoer(naam);
  const s = await start({ now: NOW, env, users: { 1: account(1, 'eigenaar'), 2: account(2, 'tweede'), [uid]: account(uid, uid === 1 ? 'eigenaar' : 'tweede', { settings: i.input.state.settings, ...extra }) },
    activities: { [uid]: i.input.state.activities }, goals: { [uid]: doelen(naam) } });
  servers.push(s);
  const h = { ...s, uid, activities: i.input.state.activities,
    user: async () => (await s.state()).users[uid], doc: async () => (await s.state()).plans[uid],
    get: async () => (await s.api(uid, 'GET', '/api/plan/goal')).body,
    bewaar: weekPlan => s.api(uid, 'POST', '/api/data', { weekPlan }) };
  if (run) await s.hour(NOW);
  return h;
}
const alle = wp => Object.keys(wp).sort().flatMap(date => wp[date].map(s => ({ date, s })));
const hard = wp => alle(wp).filter(x => planner.isHardSession(x.s) && !x.s.recoveryHit);
const vorm = wp => alle(wp).map(({ date, s }) => [date, s.type, s.title, s.duration, (s.workout || {}).id || null, !!s.pinned]);
const kopie = x => JSON.parse(JSON.stringify(x));

describe('canon:PLA-01, canon:PLA-07: het hele plan staat klaar', () => {
  test('twee vaste weken, de rest gepland tot en met het doel, en niets schrijven zonder wijziging', async () => {
    const h = await maak('fietser');
    const g = await h.get();
    assert.deepEqual(g.plan.weeks.slice(0, 3).map(w => w.status), ['vast', 'vast', 'gepland']);
    const doel = doelen('fietser')[0].date;
    assert.ok(g.plan.weeks.some(w => w.week_start <= doel && addDaysISO(w.week_start, 6) >= doel && w.events.some(e => e.date === doel)));
    assert.ok(g.plan.weeks.every(w => w.sessions.length && w.minutes.total > 0));
    assert.deepEqual([g.changes, g.proposals], [[], []]);
    const week = await h.api(2, 'GET', '/api/plan/goal/week/' + addDaysISO(START, 21));
    assert.equal(week.body.status, 'gepland');
    assert.ok(Object.values(week.body.days).flat().filter(s => s.type !== 'strength').every(s => (s.blokken || []).length));
    const { schrijf } = await h.state();
    for (const uur of [1, 2, 3]) assert.equal((await h.hour(NOW + uur * 36e5)).schrijf, schrijf);
  });

  test('de weekrun zet de week daarna vast en legt uit wat anders werd', async () => {
    const h = await maak('halveMarathon');
    const eerst = (await h.get()).plan.weeks[2];
    assert.equal(eerst.status, 'gepland');
    await h.hour(NOW + 7 * DAG);
    const g = await h.get();
    assert.equal(g.plan.weeks.find(w => w.week_start === eerst.week_start).status, 'vast');
    for (const c of g.changes) { assert.ok(c.reden.length > 20); assert.ok(Object.keys(c.days).length); }
  });

  test('een account met een lopende week verliest niets', async () => {
    const eerst = await maak('fietser');
    const u = await eerst.user();
    const eigen = { ...kopie(u.week_plan), [addDaysISO(START, 1)]: [{ type: 'cycling', title: 'Mijn rit', duration: 77, source: 'manual' }] };
    const h = await maak('fietser', { extra: { week_plan: eigen, plan_skeleton: u.plan_skeleton } });
    assert.ok((await h.doc()).madeAt);
    assert.deepEqual(vorm((await h.user()).week_plan), vorm(eigen));
    assert.deepEqual((await h.get()).changes, []);
  });
});

describe('canon:PLA-04: gemist, met terugzetten', () => {
  test('gemiste harde training: reden, terugzetten, en daarna blijft het zo', async () => {
    const h = await maak('halveMarathon');
    const voor = (await h.user()).week_plan;
    const x = hard(voor)[0];
    const wp = kopie(voor);
    wp[x.date].find(s => s.workout && s.workout.id === x.s.workout.id).missed = true;
    await h.set({ users: { 2: { week_plan: wp } } });
    const nu = Date.parse(addDaysISO(x.date, 1) + 'T06:00:00Z');
    await h.hour(nu);
    const { changes } = await h.get();
    assert.ok(changes.length, 'geen wijziging na een gemiste harde training');
    const c = changes[0];
    assert.equal(c.regel, 'PLA-04');
    assert.match(c.reden, /Je miste/);
    assert.equal(c.can_undo, true);
    const r = await h.api(2, 'POST', `/api/plan/goal/changes/${c.id}/undo`);
    assert.equal(r.status, 200);
    for (const [d] of Object.entries(c.days)) assert.deepEqual(vorm({ [d]: r.body.weekPlan[d] }).map(v => v.slice(0, 5)), vorm({ [d]: wp[d] }).map(v => v.slice(0, 5)));
    assert.equal((await h.api(2, 'POST', `/api/plan/goal/changes/${c.id}/undo`)).status, 409);
    assert.equal((await h.api(2, 'POST', '/api/plan/goal/changes/bestaatniet/undo')).status, 404);
    await h.hour(nu + 36e5);
    assert.deepEqual(vorm((await h.user()).week_plan), vorm(r.body.weekPlan));
    assert.equal((await h.get()).changes.filter(y => y.status !== 'teruggezet').length, 0);
  });
});

describe('canon:PLA-05: week weg', () => {
  test('na 7 dagen zonder training is de week korter, vooral de lange training', async () => {
    for (const naam of ['fietser', 'halveMarathon']) {
      const h = await maak(naam);
      const sport = naam === 'fietser' ? 'cycling' : 'running';
      await h.hour(NOW + 6 * DAG);
      const voor = (await h.user()).week_plan;
      const today = addDaysISO(START, 7);
      await h.hour(NOW + 7 * DAG);
      const na = (await h.user()).week_plan;
      const c = (await h.get()).changes.find(y => y.regel === 'PLA-05');
      assert.match(c.reden, /7 dagen niet/);
      const minuten = wp => alle(wp).filter(x => x.date >= today && x.date <= addDaysISO(today, 6) && x.s.type === sport).map(x => x.s.duration);
      const som = l => l.reduce((a, b) => a + b, 0);
      assert.ok(Math.max(...minuten(na)) < Math.max(...minuten(voor)));
      assert.ok(som(minuten(na)) < som(minuten(voor)));
      // Wat er van de lange training af gaat, komt niet bij de rustige.
      const rustig = wp => som(minuten(wp)) - Math.max(...minuten(wp));
      assert.ok(rustig(na) <= rustig(voor), `${naam}: ${rustig(voor)} → ${rustig(na)} min naast de lange training`);
      assert.equal((await h.hour(NOW + 7 * DAG + 36e5)).schrijf, (await h.state()).schrijf);
    }
  });
});

describe('canon:PLA-06: slecht herstel', () => {
  test('drie slechte dagen: de herstelweek begint maandag, en terugzetten draait dat terug', async () => {
    const h = await maak('fietser');
    const voor = (await h.get()).plan;
    assert.equal(voor.weeks[1].is_deload, false);
    // Waarschuwingsgrens boven elke TSB: vanaf nu is elke dag een slechte dag.
    await h.set({ users: { 2: { settings: { ...(await h.user()).settings, alerts: { tsbWarn: 100 } } } } });
    for (const n of [1, 2, 3]) {
      await h.hour(NOW + n * DAG);
      if (n < 3) assert.ok(!(await h.get()).changes.some(c => c.kind === 'herstelweek'));
    }
    const g = await h.get();
    const c = g.changes.find(y => y.kind === 'herstelweek');
    assert.ok(c, JSON.stringify((await h.doc()).poorDays));
    assert.equal(g.plan.weeks[1].is_deload, true);
    assert.ok(g.plan.weeks[1].minutes.total < voor.weeks[1].minutes.total);
    assert.equal(g.plan.until, voor.until);
    const r = await h.api(2, 'POST', `/api/plan/goal/changes/${c.id}/undo`);
    assert.equal(r.status, 200, r.body.error);
    await h.hour(NOW + 3 * DAG + 36e5);
    assert.equal((await h.get()).plan.weeks[1].is_deload, false);
  });
});

describe('canon:PLA-08: nieuwe drempel', () => {
  test('een hogere FTP verandert watts in de vaste en de latere weken, verder niets', async () => {
    const h = await maak('fietser');
    const [u, d] = [await h.user(), await h.doc()];
    await h.set({ users: { 2: { settings: { ...u.settings, ftp: Math.round(u.settings.ftp * 1.05), ftpDate: START } } } });
    await h.hour(NOW + 36e5);
    const [u2, d2] = [await h.user(), await h.doc()];
    assert.deepEqual(vorm(u2.week_plan), vorm(u.week_plan));
    const watt = wp => alle(wp).flatMap(x => (x.s.blokken || []).map(b => b.wattMax || 0)).reduce((a, b) => a + b, 0);
    assert.ok(watt(u2.week_plan) > watt(u.week_plan) * 1.03);
    assert.ok(watt(d2.sessions) > watt(d.sessions) * 1.03);
    assert.match((await h.get()).changes[0].reden, /FTP \d+ watt/);
  });
});

describe('canon:PLA-09: grote wijzigingen wachten op akkoord', () => {
  test('een andere doeldatum: het oude plan blijft tot akkoord, daarna telt het nieuwe', async () => {
    const h = await maak('fietser');
    const voor = (await h.user()).week_plan;
    const [doel] = doelen('fietser');
    const datum = addDaysISO(doel.date, -28);
    await h.set({ goals: { 2: [{ ...doel, date: datum }] } });
    await h.hour(NOW + 36e5);
    const g = await h.get();
    assert.deepEqual(g.proposals.map(p => p.kind), ['doel']);
    assert.deepEqual(vorm((await h.user()).week_plan), vorm(voor));
    assert.ok(g.plan.weeks.some(w => w.events.some(e => e.date === doel.date)));
    const p = g.proposals[0];
    assert.equal((await h.api(2, 'POST', '/api/plan/goal/proposals/' + p.id, { keuze: 'iets' })).status, 400);
    const r = await h.api(2, 'POST', '/api/plan/goal/proposals/' + p.id, { keuze: 'toepassen' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.proposals, []);
    assert.ok(r.body.plan.weeks.some(w => w.events.some(e => e.date === datum)));
    assert.ok(r.body.plan.until < g.plan.until);
    assert.equal((await h.api(2, 'POST', '/api/plan/goal/proposals/' + p.id, { keuze: 'houden' })).status, 409);
  });
  test('houden: het voorstel komt niet terug', async () => {
    const h = await maak('fietser');
    const [doel] = doelen('fietser');
    await h.set({ goals: { 2: [{ ...doel, date: addDaysISO(doel.date, -28) }] } });
    await h.hour(NOW + 36e5);
    const [p] = (await h.get()).proposals;
    assert.equal((await h.api(2, 'POST', '/api/plan/goal/proposals/' + p.id, { keuze: 'houden' })).status, 200);
    await h.hour(NOW + DAG);
    const g = await h.get();
    assert.deepEqual(g.proposals, []);
    assert.ok(g.plan.weeks.some(w => w.events.some(e => e.date === doel.date)));
  });
  test('doel in gevaar: later kiezen verzet het doel', async () => {
    const h = await maak('beginnendeLoper');
    await h.hour(NOW + 7 * DAG);
    const [p] = (await h.get()).proposals;
    assert.equal(p.kind, 'doel_in_gevaar');
    const later = p.options.find(o => o.id === 'later');
    const r = await h.api(2, 'POST', '/api/plan/goal/proposals/' + p.id, { keuze: 'later' });
    assert.equal(r.status, 200);
    assert.equal((await h.state()).goals[2][0].date, later.date);
    assert.ok(r.body.plan.weeks.some(w => w.events.some(e => e.date === later.date)));
  });
  test('doel in gevaar: korter kiezen wijzigt afstand en naam, in het doel en in het plan', async () => {
    const h = await maak('beginnendeLoper');
    await h.hour(NOW + 7 * DAG);
    const [p] = (await h.get()).proposals;
    assert.equal(p.options.find(o => o.id === 'korter').preset, '5k');
    const r = await h.api(2, 'POST', '/api/plan/goal/proposals/' + p.id, { keuze: 'korter' });
    const [doel] = (await h.state()).goals[2];
    assert.deepEqual([doel.name, doel.preset, doel.date], ['5 km', '5k', p.doel.date]);
    assert.deepEqual(r.body.plan.weeks.flatMap(w => w.events.map(e => e.name)), ['5 km']);
    assert.deepEqual(r.body.proposals, []);
  });
});

describe('canon:PLA-07: eigen keuzes blijven staan', () => {
  // Alles tegelijk: bewerkt, verplaatst, weggehaald, zelf toegevoegd en een vaste sessie.
  async function metEigenKeuzes(opties) {
    const vast = planner.normalizeFixedSessions([{ day: 'friday', modality: 'cycling', zone: 'Z2', duration: 50, title: 'Clubrondje' }]);
    const h = await maak('fietser', { ...opties, extra: { patterns: vast }, run: false });
    if (h.uid === 1 && !(opties.env || {}).AUTO_WEEKPLAN_OWNER) return h;
    await h.hour(NOW);
    const wp = kopie((await h.user()).week_plan);
    const plan = alle(wp).filter(x => x.date > addDaysISO(START, 7) && x.s.source === 'planner');
    assert.ok(plan.length >= 3, 'te weinig trainingen in de tweede week');
    const [bewerkt, verplaatst, weg] = plan;
    bewerkt.s.duration = 41; bewerkt.s.title = 'Zelf aangepast';
    wp[verplaatst.date] = wp[verplaatst.date].filter(s => s !== verplaatst.s);
    const vrij = Array.from({ length: 6 }, (_, i) => addDaysISO(START, 7 + i)).find(d => ![bewerkt, verplaatst, weg].some(x => x.date === d));
    wp[vrij] = [...(wp[vrij] || []), { ...verplaatst.s, title: 'Verschoven' }];
    wp[weg.date] = wp[weg.date].filter(s => s !== weg.s);
    const eigenDag = addDaysISO(START, 13);
    wp[eigenDag] = [...(wp[eigenDag] || []), { type: 'cycling', title: 'Eigen rit', duration: 66, source: 'manual' }];
    { const r = await h.bewaar(wp); assert.equal(r.status, 200, r.body.error); }
    const controle = async wanneer => {
      const nu = (await h.user()).week_plan;
      const op = (d, t) => (nu[d] || []).some(s => s.title === t);
      assert.ok(op(bewerkt.date, 'Zelf aangepast') && nu[bewerkt.date].find(s => s.title === 'Zelf aangepast').duration === 41, wanneer + ': bewerkte training weg');
      assert.ok(op(vrij, 'Verschoven'), wanneer + ': verschoven training weg');
      assert.ok(op(eigenDag, 'Eigen rit'), wanneer + ': eigen rit weg');
      assert.ok(!(nu[weg.date] || []).some(s => s.type === weg.s.type && s.source === 'planner'), wanneer + ': weggehaalde training terug ' + JSON.stringify([weg.date, weg.s.title, (nu[weg.date] || []).map(s => [s.title, s.duration])]));
      assert.ok(!(nu[verplaatst.date] || []).some(s => s.type === verplaatst.s.type && s.source === 'planner'), wanneer + ': oude dag weer gevuld');
      assert.ok(alle(nu).filter(x => x.date >= START && x.s.source === 'fixed').length >= 2, wanneer + ': vaste sessie weg');
    };
    return { h, controle };
  }
  for (const uid of [2, 1]) {
    test(uid === 1 ? 'ook op het account van de eigenaar, als hij is toegelaten' : 'door gemist, een week weg, een nieuwe FTP, een ander doel en de weekrun heen', async () => {
      const { h, controle } = await metEigenKeuzes({ uid, env: uid === 1 ? { AUTO_WEEKPLAN_OWNER: '1' } : {} });
      await controle('na opslaan');
      await h.hour(NOW + 36e5); await controle('na een uur');
      const u = await h.user();
      await h.set({ users: { [uid]: { settings: { ...u.settings, ftp: Math.round(u.settings.ftp * 1.05), ftpDate: START } } } });
      await h.hour(NOW + 2 * 36e5); await controle('na een nieuwe FTP');
      const [doel] = doelen('fietser');
      await h.set({ goals: { [uid]: [{ ...doel, date: addDaysISO(doel.date, -28) }] } });
      await h.hour(NOW + 3 * 36e5);
      const [p] = (await h.get()).proposals;
      const r = await h.api(uid, 'POST', '/api/plan/goal/proposals/' + p.id, { keuze: 'toepassen' });
      assert.equal(r.status, 200, r.body.error);
      await controle('na een ander doel');
      await h.hour(NOW + 6 * DAG + 12 * 36e5); await controle('na de weekrun van zondag');
      // Een week niets gedaan: dit plant beide weken opnieuw.
      await h.hour(NOW + 7 * DAG);
      assert.ok((await h.get()).changes.some(c => c.regel === 'PLA-05'));
      await controle('na een week weg');
    });
  }

  test('zonder AUTO_WEEKPLAN_OWNER verandert er bij de eigenaar niets', async () => {
    const h = await maak('fietser', { uid: 1 });
    for (const t of [0, DAG, 6 * DAG + 12 * 36e5, 7 * DAG]) await h.hour(NOW + t);
    const { schrijf, users, plans } = await h.state();
    assert.equal(schrijf, 0);
    assert.deepEqual(users[1].week_plan, {});
    assert.deepEqual(plans, {});
    assert.deepEqual((await h.get()).automatic, false);
  });
});

test('dezelfde gegevens geven hetzelfde plan', async () => {
  const [a, b] = [await maak('gevorderdeFietser'), await maak('gevorderdeFietser')];
  for (const h of [a, b]) await h.hour(NOW + 8 * DAG);
  assert.deepEqual((await a.user()).week_plan, (await b.user()).week_plan);
  assert.deepEqual((await a.doc()).sessions, (await b.doc()).sessions);
});

describe('begintijden langs de server', () => {
  const tijden = { week: ['06:30', '12:00', '17:15'], weekend: ['10:00', '13:00', '16:00'], usual: { week: 0, weekend: 1 } };
  const zonder = wp => JSON.stringify(vorm(wp));
  const kaal = wp => Object.fromEntries(Object.entries(wp).map(([d, l]) => [d, l.map(({ startTime, startReason, ...s }) => s)]));

  test('elke training heeft een tijd; andere dagdeeltijden verschuiven alleen de tijd, in alle weken', async () => {
    const h = await maak('fietser');
    const plan = (await h.get()).plan;
    assert.ok(plan.weeks.length > 20 && plan.weeks.every(w => w.sessions.every(s => /^\d\d:\d\d$/.test(s.start))));
    const [u0, d0] = [await h.user(), await h.doc()];
    // De historie van deze gebruiker (10:00 Nederlandse tijd) staat bewaard als zijn ochtend.
    assert.deepEqual([u0.settings.dayTimes.week[0], u0.settings.dayTimes.auto], ['10:00', true]);
    const ma = Object.keys(u0.week_plan).sort()[0];
    const kapot = await h.api(2, 'PUT', '/api/day-times', { week: ['12:00'] });
    assert.equal(kapot.status, 400);

    // Een vaste week met dagdelen: de tijden volgen de instelling.
    const slots = u0.settings.weekPattern.slots.map(s => ({ ...s, time_of_day: s.modalities[0] === 'strength' ? '08:00' : '20:00' }));
    assert.equal((await h.api(2, 'PUT', '/api/week-pattern', { slots })).status, 200);
    const r = await h.api(2, 'PUT', '/api/day-times', tijden);
    assert.equal(r.status, 200);
    const [u1, d1] = [await h.user(), await h.doc()];
    assert.equal(zonder(u1.week_plan), zonder(u0.week_plan));
    assert.equal(zonder(d1.sessions), zonder(d0.sessions));
    for (const { s } of [...alle(u1.week_plan), ...alle(d1.sessions)]) if (s.type !== 'strength') assert.ok(['17:15', '16:00'].includes(s.startTime) || s.startReason !== 'dagdeel', s.startTime);
    assert.ok(alle(d1.sessions).some(x => x.s.startTime === '17:15'));
    assert.deepEqual((await h.get()).changes, []);
    assert.deepEqual((await h.api(2, 'GET', '/api/day-times')).body.dayTimes, tijden);
    assert.ok(ma);
  });

  test('een pagina zonder tijden zet niets vast, en een oude kopie van settings zet de tijden niet terug', async () => {
    const h = await maak('fietser');
    const voor = await h.user();
    await h.api(2, 'PUT', '/api/day-times', tijden);
    await h.api(2, 'POST', '/api/data', { weekPlan: kaal(voor.week_plan), settings: voor.settings });
    await h.get();
    const na = await h.user();
    assert.deepEqual(na.settings.dayTimes, tijden);
    assert.ok(alle(na.week_plan).every(x => x.s.startTime && !x.s.pinned));
  });

  test('een plan van voor de begintijden krijgt ze bij de eerstvolgende uurrun, ook in de latere weken', async () => {
    const h = await maak('halveMarathon');
    const [u, d] = [await h.user(), await h.doc()];
    await h.set({ users: { 2: { week_plan: kaal(u.week_plan) } }, plans: { 2: { ...d, sessions: kaal(d.sessions) } } });
    await h.hour(NOW + 36e5);
    const [u1, d1] = [await h.user(), await h.doc()];
    assert.ok([...alle(u1.week_plan), ...alle(d1.sessions)].every(x => x.s.startTime));
    const { schrijf } = await h.state();
    assert.equal((await h.hour(NOW + 2 * 36e5)).schrijf, schrijf);
  });
});
