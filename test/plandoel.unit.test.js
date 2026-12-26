'use strict';
// PLA4: het plan tot het doel op het scherm (public/js/plan-goal.js). De plannen komen
// uit de echte planner via de testserver, zodat de schermtekst past bij wat hij levert.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ui = require('../public/js/plan-goal');
const { start, account } = require('./plan-server');
const { invoer, NOW, START, SITUATIES } = require('./plan-scenarios');

const lees = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const tekst = html => html.replace(/<[^>]+>/g, ' ').replace(/[\s\u00a0]+/g, ' ').trim();
const vandaag = START;
const NAMEN = Object.keys(SITUATIES);
const views = {}, weken = {};
let s;

before(async () => {
  const users = { 1: account(1, 'eigenaar'), 99: account(99, 'leeg') }, activities = {}, goals = {};
  NAMEN.forEach((naam, k) => {
    const i = invoer(naam), id = k + 2;
    users[id] = account(id, 'u' + id, { settings: i.input.state.settings, goals: SITUATIES[naam].goals || {} });
    activities[id] = i.input.state.activities;
    goals[id] = SITUATIES[naam].doelen.map((d, n) => ({ ...d, id: n + 1 }));
  });
  s = await start({ now: NOW, users, activities, goals });
  await s.hour(NOW);
  for (const [k, naam] of NAMEN.entries()) {
    views[naam] = (await s.api(k + 2, 'GET', '/api/plan/goal')).body;
    const eerste = views[naam].plan && views[naam].plan.weeks[0].week_start;
    if (eerste) weken[naam] = (await s.api(k + 2, 'GET', '/api/plan/goal/week/' + eerste)).body.days;
  }
  views.leeg = (await s.api(99, 'GET', '/api/plan/goal')).body;
});
after(() => s.stop());

describe('het hele plan op Doelen', () => {
  test('elke situatie: elke week, elke training en elk doel staat erin', () => {
    let gezien = 0;
    for (const naam of NAMEN) {
      const { plan } = views[naam];
      if (!plan) continue;
      gezien++;
      const html = ui.allHtml(plan, { today: vandaag, sel: plan.weeks[0].week_start, wide: true });
      for (const w of plan.weeks) assert.ok(html.includes('data-week="' + w.week_start + '"'), naam + ' ' + w.week_start);
      const cellen = (html.match(/class="gp-x[ "]/g) || []).length;
      const verwacht = plan.weeks.reduce((n, w) => n + (w.sessions || []).length + (w.events || []).length, 0);
      assert.equal(cellen, verwacht, naam);
    }
    assert.ok(gezien >= 10, 'te weinig situaties met een plan: ' + gezien);
  });

  test('geen lege of kapotte tekst, geen km/u en geen gedachtestreepje', () => {
    for (const naam of NAMEN) {
      const v = views[naam];
      if (!v.plan) continue;
      const sel = v.plan.weeks[0].week_start;
      const html = [ui.headline(v, vandaag).join(' '), ui.timelineHtml(v.plan, { sel, m: 'uren' }), ui.allHtml(v.plan, { today: vandaag, sel }), ui.railHtml(v, { today: vandaag }),
        ui.weekHtml(v.plan, sel, { today: vandaag, days: weken[naam] })].join(' ');
      assert.doesNotMatch(html, /undefined|null|NaN|\[object|km\/u|\u2014/, naam);
    }
  });

  test('verre weken heten verwachting, de vaste weken niet', () => {
    const { plan } = views.fietser;
    const vast = plan.weeks.find(w => w.status === 'vast'), ver = plan.weeks.find(w => w.status === 'gepland');
    assert.match(ui.weekHtml(plan, vast.week_start, { today: vandaag }), /Staat vast/);
    const html = ui.weekHtml(plan, ver.week_start, { today: vandaag });
    assert.match(html, /Verwachting/);
    assert.doesNotMatch(html, /Staat vast/);
    assert.match(ui.timelineHtml(plan, { sel: ver.week_start, m: 'uren' }), /gp-fc/);
    assert.match(ui.allHtml(plan, { today: vandaag, sel: ver.week_start }), /Vanaf hier is het een verwachting/);
  });

  test('looptempo staat in minuten per kilometer', () => {
    assert.match(tekst(ui.weekHtml(views.halveMarathon.plan, views.halveMarathon.plan.weeks[0].week_start, { today: vandaag, days: weken.halveMarathon })), /\d:\d\d(-\d:\d\d| of rustiger) per km/);
  });

  test('de kop noemt het laatste doel, of zegt dat er geen datum is', () => {
    assert.match(ui.headline(views.fietser, vandaag)[0], /^Je plan staat tot en met /);
    assert.match(ui.headline(views.zonderDatum, vandaag)[0], /weken vooruit/);
    assert.equal(ui.headline({ ...views.fietser, proposals: [{}] }, vandaag)[0], 'Er ligt een voorstel klaar.');
  });

  test('fasen sluiten op elkaar aan en dekken elke week', () => {
    const { plan } = views.fietser, blokken = ui.phaseBlocks(plan.weeks);
    assert.deepEqual(blokken.flatMap(b => b.weeks.map(w => w.week_start)), plan.weeks.map(w => w.week_start));
    for (let i = 1; i < blokken.length; i++) assert.notEqual(blokken[i].key, blokken[i - 1].key);
  });

  test('leeg account: geen kaart en geen plan', () => {
    assert.equal(views.leeg.plan, null);
    assert.equal(ui.cardHtml(views.leeg, { today: vandaag }), '');
  });
});

describe('namen en duur', () => {
  test('plannertitels worden gewone woorden', () => {
    const n = (title, type, session_type, duration) => ui.name({ title, type, session_type, duration });
    assert.equal(n('Duur Z2 70min', 'cycling', 'endurance', 70), 'Rustige duurrit');
    assert.equal(n('Herstel Z1 42min', 'running', 'recovery', 42), 'Herstelloop');
    assert.equal(n('Sweet Spot 3×10min', 'cycling', 'sweet_spot', 60), 'Sweet Spot 3 × 10 min');
    assert.equal(n('Drempel 4:44-5:05/km 4×6min + 6 min Z2', 'running', 'threshold', 56), 'Drempel 4 × 6 min + 6 min rustig');
  });
  test('duur', () => { assert.equal(ui.duration(45), '45 min'); assert.equal(ui.duration(65), '1:05 u'); });
});

describe('kaart met wijziging en voorstel', () => {
  const rit = d => ({ type: 'cycling', title: 'Duur Z2 ' + d + 'min', session_type: 'endurance', duration: d });
  const wijziging = (x = {}) => ({ id: 'a', at: vandaag + 'T06:00:00Z', reden: 'Je trainde 7 dagen niet. Je pakt het rustiger op.', status: 'actief', can_undo: true, days: { [vandaag]: { voor: [rit(60)], na: [rit(45)] } }, ...x });
  const view = (changes, proposals = []) => ({ automatic: true, plan: { weeks: [] }, changes, proposals });

  test('toont wat, waarom en terugzetten', () => {
    const html = ui.cardHtml(view([wijziging()]), { today: vandaag });
    assert.match(html, /<h2>Je trainde 7 dagen niet\.<\/h2><p>Je pakt het rustiger op\.<\/p>/);
    assert.match(tekst(html), /was Rustige duurrit, 1:00 u wordt Rustige duurrit, 45 min/);
    assert.match(html, /data-terug/);
    assert.match(html, /data-gezien/);
  });
  test('gezien, teruggezet of ouder dan een week: geen kaart', () => {
    assert.equal(ui.cardHtml(view([wijziging()]), { today: vandaag, seen: ['a'] }), '');
    assert.equal(ui.cardHtml(view([wijziging({ status: 'teruggezet' })]), { today: vandaag }), '');
    assert.equal(ui.cardHtml(view([wijziging({ at: '2020-01-01T06:00:00Z' })]), { today: vandaag }), '');
  });
  test('niet meer terug te zetten: geen knop, wel de reden', () => {
    const html = ui.railHtml(view([wijziging({ can_undo: false, undo_reden: 'Je hebt al getraind.' })]), { today: vandaag });
    assert.doesNotMatch(html, /data-terug/);
    assert.match(html, /Je hebt al getraind\./);
  });
  test('een voorstel gaat voor en heeft een knop per keuze', () => {
    const options = [['later', 'Kies 6 juni'], ['korter', 'Kies de 5 km'], ['doorgaan', 'Ga toch door']].map(([id, label]) => ({ id, label, gevolg: 'g' }));
    const html = ui.cardHtml(view([wijziging()], [{ id: 'p', kind: 'doel_in_gevaar', reden: 'Krap.', options, days: {} }]), { today: vandaag });
    assert.deepEqual([...html.matchAll(/data-keuze="(\w+)"/g)].map(m => m[1]), ['later', 'korter', 'doorgaan']);
    assert.match(html, /nog niet doorgevoerd/);
    assert.doesNotMatch(html, /data-change/);
  });
  test('gelijk gebleven trainingen tellen niet als wijziging', () => {
    const [d] = ui.changedDays({ [vandaag]: { voor: [rit(60), rit(30)], na: [rit(60), rit(20)] } });
    assert.deepEqual([d.voor.map(x => x.duration), d.na.map(x => x.duration), d.targetOnly], [[30], [20], false]);
  });
  test('tekst van buiten wordt onschadelijk gemaakt', () => {
    assert.doesNotMatch(ui.cardHtml(view([wijziging({ reden: '<img src=x onerror=1>.' })]), { today: vandaag }), /<img/);
    assert.doesNotMatch(ui.tightHtml({ name: '<img src=x>', date: vandaag, weeksNeeded: 22, weeksLeft: 11, options: [] }, {}), /<img/);
  });
  test('krappe datum die al bekend was: alleen keuzes die bestaan', () => {
    const w = { name: '10 km', date: vandaag, weeksNeeded: 22, weeksLeft: 11, options: [{ kind: 'later', date: '2027-06-06' }, { kind: 'continue' }] };
    const html = ui.tightHtml(w, {});
    assert.match(html, /data-krap="later"/);
    assert.doesNotMatch(html, /data-krap="korter"/);
    assert.match(html, /Verplaats naar 6 jun/);
  });
});

describe('koppeling met de pagina', () => {
  const app = lees('public/js/app.js'), html = lees('public/index.html');
  test('de plekken bestaan en het script laadt voor app.js', () => {
    for (const id of ['vdPlan', 'wkPlan', 'plChange', 'plWeekDetail', 'plAll', 'plTight', 'plTimeline']) assert.ok(html.includes('id="' + id + '"'), id);
    assert.ok(html.indexOf('/js/plan-goal.js') > 0 && html.indexOf('/js/plan-goal.js') < html.indexOf('/js/app.js'));
  });
  test('een verwachte week komt nooit in het bewaarde weekplan', () => {
    assert.doesNotMatch(app, /weekPlan(\[[^\]]+\])?\s*=[^=][^;\n]*_wkForecast/);
  });
});
