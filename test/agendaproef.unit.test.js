'use strict';
// AGN4a: de proefagenda (agendaProef.js), aangesproken zoals een iPhone dat doet.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { newDb } = require('pg-mem');
const p = require('../agendaProef');
const db = require('../db');

const NU = Date.parse('2027-01-06T08:00:00Z');
const slepen = (ics, van, tot, { alarm } = {}) => {
  const uit = ics.replace(/\r\n /g, '')
    .replace(/DTSTART;TZID=Europe\/Amsterdam:\d{8}T\d{6}/, 'DTSTART;TZID=Europe/Amsterdam:' + van)
    .replace(/DTEND;TZID=Europe\/Amsterdam:\d{8}T\d{6}/, 'DTEND;TZID=Europe/Amsterdam:' + tot);
  return alarm ? uit.replace('END:VEVENT', 'BEGIN:VALARM\r\nTRIGGER:-PT15M\r\nDESCRIPTION:Herinnering\r\nDURATION:PT5M\r\nEND:VALARM\r\nEND:VEVENT') : uit;
};

describe('lezen', () => {
  const [rit] = p.startAfspraken(NU);
  it('leest de eigen afspraak terug, niet de tijdzone of de herinnering', () => {
    const e = p.leesAfspraak(slepen(rit.ics, '20270108T193000', '20270108T203000', { alarm: true }));
    assert.deepEqual([e.date, e.start, e.minutes, e.heleDag, e.herhaalt, e.uid, e.gewijzigd], ['2027-01-08', '19:30', 60, false, false, rit.uid, NU]);
  });
  it('UTC, duur, hele dag, herhaling, over middernacht en onleesbaar', () => {
    const v = r => p.leesAfspraak(`BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\n${r}\r\nEND:VEVENT\r\nEND:VCALENDAR`);
    assert.equal(v('DTSTART:20270701T170000Z\r\nDURATION:PT1H30M').start, '19:00');
    assert.equal(v('DTSTART:20270701T170000Z\r\nDURATION:PT1H30M').minutes, 90);
    assert.equal(v('DTSTART;VALUE=DATE:20270108\r\nDTEND;VALUE=DATE:20270109').heleDag, true);
    assert.equal(v('DTSTART:20270108T170000\r\nRRULE:FREQ=WEEKLY').herhaalt, true);
    assert.equal(v('DTSTART:20270108T233000\r\nDTEND:20270109T003000').minutes, 60);
    assert.equal(v('SUMMARY:zonder tijd'), null);
    assert.equal(p.leesAfspraak(''), null);
  });
  it('gevraagde eigenschappen, met elke prefix en zonder geneste elementen', () => {
    const A = 'DAV:', B = 'urn:ietf:params:xml:ns:caldav';
    assert.deepEqual(p.gevraagd(`<?xml version="1.0"?><A:propfind xmlns:A="${A}"><A:prop><A:getetag/><B:calendar-home-set xmlns:B="${B}"/><B:calendar-data xmlns:B="${B}"><B:comp name="x"/></B:calendar-data><A:owner></A:owner></A:prop></A:propfind>`),
      [{ ns: A, naam: 'getetag' }, { ns: B, naam: 'calendar-home-set' }, { ns: B, naam: 'calendar-data' }, { ns: A, naam: 'owner' }]);
    assert.equal(p.gevraagd(''), null);
  });
  it('staat alleen aan op staging', () => {
    assert.equal(p.aan({ RAILWAY_ENVIRONMENT_NAME: 'Staging' }), true);
    assert.equal(p.aan({ RAILWAY_ENVIRONMENT_NAME: 'production' }), false);
    assert.equal(p.aan({}), false);
  });
});

describe('langs de server, zoals een iPhone', () => {
  let srv, basis, auth, opslag;
  before(async () => {
    const mem = newDb(), { Pool } = mem.adapters.createPg(), pool = new Pool();
    await pool.query('CREATE TABLE users (id BIGINT PRIMARY KEY); INSERT INTO users VALUES (1), (2);');
    // db.query leest de pool van de module; hier dezelfde SQL op pg-mem.
    const bron = require('fs').readFileSync(require.resolve('../db'), 'utf8');
    opslag = new Function('query', 'CALDAV_PROEF_SQL', bron.slice(bron.indexOf('const caldavProef = {'), bron.indexOf('// Gecachete leesfuncties')) + 'return caldavProef;')((s, a) => pool.query(s, a), db.CALDAV_PROEF_SQL);
    await opslag.init();
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => { req.userId = 1; next(); });
    p.koppel(app, { db: opslag, requireOwner: (q, r, n) => n(), attachSession: async () => true, pagina: '<p>proef</p>' });
    srv = await new Promise(r => { const s = app.listen(0, () => r(s)); });
    basis = `http://localhost:${srv.address().port}`;
  });
  after(() => srv.close());

  const dav = (method, pad, { body, headers = {}, wie = auth } = {}) => new Promise((resolve, reject) => {
    const r = http.request(basis + pad, { method, headers: { ...(wie ? { authorization: 'Basic ' + Buffer.from(wie).toString('base64') } : {}), ...(body ? { 'content-type': method === 'PUT' ? 'text/calendar' : 'text/xml', 'content-length': Buffer.byteLength(body) } : {}), ...headers } }, x => {
      let t = ''; x.on('data', d => { t += d; }); x.on('end', () => resolve({ status: x.statusCode, headers: x.headers, body: t }));
    });
    r.on('error', reject); r.end(body);
  });
  const stand = async () => (await fetch(basis + '/api/agendaproef/')).json();
  const vind = async gedrag => (await opslag.lees(1, 'afspraak')).map(r => r.data).find(e => e.gedrag === gedrag);
  const pad = ev => p.AGENDA + ev.id + '.ics';
  const put = (ev, van, tot, etag = ev.etag, extra) => dav('PUT', pad(ev), { body: slepen(ev.ics, van, tot, extra), headers: { 'if-match': etag } });
  const haal = ev => dav('REPORT', p.AGENDA, { headers: { depth: '1' }, body: `<B:calendar-multiget xmlns:B="urn:ietf:params:xml:ns:caldav"><A:prop xmlns:A="DAV:"><A:getetag/><B:calendar-data/></A:prop><A:href xmlns:A="DAV:">${pad(ev)}</A:href></B:calendar-multiget>` });
  const vraag = (...n) => `<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:s="http://calendarserver.org/ns/"><d:prop>${n.map(x => `<${x}/>`).join('')}</d:prop></d:propfind>`;

  it('het profiel bevat een wachtwoord dat alleen gehasht bewaard is', async () => {
    const r = await fetch(basis + '/api/agendaproef/peakform-proef.mobileconfig'), t = await r.text();
    assert.equal(r.headers.get('content-type'), 'application/x-apple-aspen-config');
    const veld = k => new RegExp(`<key>${k}</key><string>([^<]*)</string>`).exec(t)[1];
    auth = veld('CalDAVUsername') + ':' + veld('CalDAVPassword');
    assert.equal(veld('CalDAVPrincipalURL'), p.PRINCIPAAL);
    assert.ok(veld('CalDAVPassword').length >= 32);
    const toestellen = await opslag.lees(1, 'toestel');
    assert.equal(toestellen[0].data.wachtwoord, p.hash(veld('CalDAVPassword')));
    assert.ok(!JSON.stringify([toestellen, await opslag.lees(1, 'log')]).includes(veld('CalDAVPassword')));
  });
  it('zonder of met een fout wachtwoord komt niemand binnen', async () => {
    for (const wie of [null, 'proef-x:y', auth + 'x', auth.split(':')[0] + ':']) {
      const r = await dav('PROPFIND', p.PRINCIPAAL, { wie });
      assert.equal(r.status, 401);
      assert.match(r.headers['www-authenticate'], /^Basic /);
    }
  });
  it('de iPhone vindt van principal via thuis naar de agenda met drie trainingen', async () => {
    assert.match((await dav('OPTIONS', p.PRINCIPAAL)).headers.dav, /calendar-access/);
    for (const x of ['/', '/.well-known/caldav']) assert.equal((await dav('PROPFIND', x)).headers.location, p.BASIS);
    let r = await dav('PROPFIND', p.PRINCIPAAL, { body: vraag('c:calendar-home-set', 'd:onbekend'), headers: { depth: '0' } });
    assert.equal(r.status, 207);
    assert.ok(r.body.includes(`<c:calendar-home-set><d:href>${p.THUIS}</d:href></c:calendar-home-set>`));
    assert.match(r.body, /<d:onbekend\/><\/d:prop><d:status>HTTP\/1.1 404/);
    r = await dav('PROPFIND', p.THUIS, { body: vraag('d:resourcetype', 's:getctag'), headers: { depth: '1' } });
    assert.ok(r.body.includes(`<d:href>${p.AGENDA}</d:href>`) && r.body.includes('<c:calendar/>'));
    r = await dav('PROPFIND', p.AGENDA, { body: vraag('d:getetag'), headers: { depth: '1' } });
    assert.equal(r.body.match(/<d:getetag>&#34;/g).length, 3);
    assert.equal(r.headers.etag, undefined);
  });
  it('verplaatsen: letterlijk overgenomen, met de ETag die de agenda ook toont', async () => {
    const ctag = async () => (await dav('PROPFIND', p.AGENDA, { body: vraag('s:getctag'), headers: { depth: '0' } })).body;
    const ev = await vind('duurrit'), voor = await ctag();
    const r = await put(ev, '20270109T070000', '20270109T080000', `W/${ev.etag}`);
    assert.equal(r.status, 204);
    const na = await vind('duurrit');
    assert.deepEqual([na.date, na.start, na.minutes, na.etag], ['2027-01-09', '07:00', 60, r.headers.etag]);
    assert.notEqual(await ctag(), voor);
    // Een oude versie overschrijft niets.
    assert.equal((await put(ev, '20270110T070000', '20270110T080000')).status, 412);
    assert.equal((await vind('duurrit')).date, '2027-01-09');
  });
  it('langer maken: begin blijft, duur terug, geen ETag en het ophalen wordt gemeten', async () => {
    const r = await put(await vind('duurrit'), '20270109T063000', '20270109T080000');
    assert.deepEqual([r.status, r.headers.etag], [204, undefined]);
    const ev = await vind('duurrit');
    assert.deepEqual([ev.start, ev.minutes], ['06:30', 60]);
    assert.match((await haal(ev)).body, /DTEND;TZID=Europe\/Amsterdam:20270109T073000/);
    assert.match((await stand()).log.find(x => x.stap === 'opgehaald').wat, /duur teruggezet/);
    await haal(ev);
    assert.equal((await stand()).log.filter(x => x.stap === 'opgehaald').length, 1);
  });
  it('korter mag, een herinnering toevoegen ook, hele dag gaat terug', async () => {
    assert.equal((await put(await vind('duurrit'), '20270109T063000', '20270109T071500')).status, 204);
    assert.equal((await vind('duurrit')).minutes, 45);
    assert.ok((await put(await vind('duurrit'), '20270109T063000', '20270109T071500', undefined, { alarm: true })).headers.etag);
    const ev = await vind('duurrit');
    assert.match(ev.ics, /VALARM/);
    const h = await dav('PUT', pad(ev), { headers: { 'if-match': ev.etag }, body: ev.ics.replace(/DTSTART;TZID[^\r]*/, 'DTSTART;VALUE=DATE:20270109').replace(/DTEND;[^\r]*/, 'DTEND;VALUE=DATE:20270110') });
    assert.deepEqual([h.status, h.headers.etag, (await vind('duurrit')).start], [204, undefined, '06:30']);
  });
  it('kracht: eerst geweigerd, ook als de iPhone het herhaalt, daarna stil teruggezet', async () => {
    const ev = await vind('kracht');
    for (let i = 0; i < 2; i++) assert.equal((await put(await vind('kracht'), '20270110T070000', '20270110T080000')).status, 403);
    assert.equal((await vind('kracht')).ics, ev.ics);
    const r = await put(await vind('kracht'), '20270110T090000', '20270110T100000');
    assert.deepEqual([r.status, r.headers.etag], [204, undefined]);
    const na = await vind('kracht');
    assert.deepEqual([na.date, na.start], [ev.date, ev.start]);
    assert.notEqual(na.etag, ev.etag);
  });
  it('interval: eerst een conflict, daarna samengevoegd, daarna gewoon', async () => {
    assert.equal((await put(await vind('interval'), '20270111T070000', '20270111T080000')).status, 412);
    const ev = await vind('interval');
    assert.match(ev.naam, /rustiger/);
    const r = await put(ev, '20270111T070000', '20270111T080000');
    assert.deepEqual([r.status, r.headers.etag], [204, undefined]);
    const na = await vind('interval');
    assert.deepEqual([na.date, na.start, na.minutes, na.naam], ['2027-01-11', '07:00', 45, 'Proef 3: interval, rustiger']);
    assert.ok((await put(na, '20270112T070000', '20270112T080000')).headers.etag);
  });
  it('wijziging vanuit PeakForm', async () => {
    const r = await fetch(basis + '/api/agendaproef/wijzig', { method: 'POST' });
    assert.equal((await r.json()).start, '07:30');
    assert.match((await haal(await vind('duurrit'))).body, /T073000/);
    assert.match((await stand()).log.find(x => x.stap === 'opgehaald').wat, /gewijzigd in PeakForm/);
  });
  it('een training verwijderen mag, de hele agenda nooit', async () => {
    const ev = await vind('interval');
    assert.equal((await dav('DELETE', pad(ev), { headers: { 'if-match': '"oud"' } })).status, 412);
    assert.equal((await dav('DELETE', pad(ev), { headers: { 'if-match': ev.etag } })).status, 204);
    assert.equal((await dav('DELETE', pad(ev))).status, 404);
    for (const x of [p.AGENDA, p.AGENDA.slice(0, -1), p.THUIS, p.BASIS, p.PRINCIPAAL]) assert.equal((await dav('DELETE', x)).status, 403);
    assert.equal((await opslag.lees(1, 'afspraak')).length, 2);
    assert.match((await haal(ev)).body, /404 Not Found/);
  });
  it('een eigen afspraak toevoegen kan, een bestaande overschrijven als nieuw niet', async () => {
    const body = slepen((await vind('duurrit')).ics, '20270113T070000', '20270113T080000'), headers = { 'if-none-match': '*' };
    assert.equal((await dav('PUT', p.AGENDA + 'EIGEN-1.ics', { body, headers })).status, 201);
    assert.equal((await dav('PUT', p.AGENDA + 'EIGEN-1.ics', { body, headers })).status, 412);
    assert.equal((await dav('PUT', p.AGENDA + 'x.ics', { body: 'geen agenda' })).status, 400);
  });
  it('intrekken sluit de iPhone buiten en bewaart het logboek; een ander account ziet niets', async () => {
    assert.equal((await opslag.lees(2, 'log')).length, 0);
    await fetch(basis + '/api/agendaproef/stop', { method: 'POST' });
    assert.equal((await dav('PROPFIND', p.PRINCIPAAL)).status, 401);
    const s = await stand();
    assert.deepEqual([s.toestellen, s.afspraken.length], [0, 0]);
    assert.ok(s.log.length > 20);
  });
});
