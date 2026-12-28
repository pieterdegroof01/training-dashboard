'use strict';
// agendaProef.js — Proef (AGN4a): wat stuurt een iPhone als je in Apple Agenda een training
// versleept? Een losse CalDAV-agenda (RFC 4791) met drie verzonnen trainingen en een logboek.
// Raakt week_plan, goal_plans en calendar_feeds nooit en staat alleen aan op staging.
//
// De drie trainingen reageren elk anders, zodat elk gedrag van de iPhone zichtbaar wordt:
//   duurrit   neemt elke tijd over, maar zet een langere duur terug;
//   kracht    weigert de eerste wijziging (403) en zet de volgende stil terug;
//   interval  wijzigt zelf tijdens het slepen: eerst als conflict (412), daarna samengevoegd.

const crypto = require('crypto');
const express = require('express');
const { fold, escapeText, stamp, wall, TIMEZONE, TZ } = require('./calendarFeed');
const { addDaysISO } = require('./planOverview');

const BASIS = '/agendaproef/dav/';
const PRINCIPAAL = BASIS + 'p/';
const THUIS = BASIS + 'agendas/';
const AGENDA = THUIS + 'proef/';
const NAAM = 'PeakForm proef';
const MAX_BODY = '256kb';
const MAX_AFSPRAKEN = 50;

const aan = env => env.CALDAV_PROEF === '1' || /^staging$/i.test(env.RAILWAY_ENVIRONMENT_NAME || '');
const hash = t => crypto.createHash('sha256').update(t).digest('hex');
const gelijk = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const xml = t => String(t).replace(/[<>&"']/g, c => `&#${c.charCodeAt(0)};`);

// ── Afspraken ────────────────────────────────────────────────────────────────
function maakIcs(ev, nowMs) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PeakForm//Agendaproef//NL', 'CALSCALE:GREGORIAN', ...TIMEZONE,
    'BEGIN:VEVENT', 'UID:' + ev.uid, 'DTSTAMP:' + stamp(nowMs), 'LAST-MODIFIED:' + stamp(nowMs), 'SEQUENCE:' + ev.versie,
    `DTSTART;TZID=${TZ}:${wall(ev.date, ev.start)}`, `DTEND;TZID=${TZ}:${wall(ev.date, ev.start, ev.minutes)}`,
    'SUMMARY:' + escapeText(ev.naam), 'DESCRIPTION:' + escapeText('Verzonnen training voor de proef. Je echte plan verandert niet.'),
    'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
const etagVan = ics => `"${hash(ics).slice(0, 20)}"`;
// Nieuwe inhoud van PeakForm zelf; `wacht` onthoudt sinds wanneer de iPhone die nog moet ophalen.
function vanPeakForm(ev, wijziging, wat, nowMs) {
  const uit = { ...ev, ...wijziging, versie: ev.versie + 1, wacht: { sinds: nowMs, wat } };
  uit.ics = maakIcs(uit, nowMs);
  uit.etag = etagVan(uit.ics);
  return uit;
}
function startAfspraken(nowMs, maakId = () => crypto.randomBytes(8).toString('hex')) {
  const vandaag = lokaal(nowMs).date;
  return [['duurrit', 'Proef 1: duurrit', 60], ['kracht', 'Proef 2: kracht', 60], ['interval', 'Proef 3: interval', 60]].map(([gedrag, naam, minutes], i) => {
    const id = maakId();
    const ev = { id, uid: `proef-${id}@peakform.me`, gedrag, naam, date: addDaysISO(vandaag, i + 1), start: '18:30', minutes, basis: minutes, poging: 0, versie: 0 };
    ev.ics = maakIcs(ev, nowMs);
    ev.etag = etagVan(ev.ics);
    return ev;
  });
}

const klok = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' });
function lokaal(ms) { const [date, start] = klok.format(ms).split(' '); return { date, start }; }
// → { wandMs, date, start, utc } | null; wandMs rekent alleen met de klok, niet met de zomertijd.
function leesTijd(waarde, heleDag) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/.exec(waarde || '');
  if (!m || (!m[4] && !heleDag)) return null;
  let date = `${m[1]}-${m[2]}-${m[3]}`, start = m[4] ? `${m[4]}:${m[5]}` : '00:00';
  const utc = m[7] ? Date.parse(`${date}T${start}:${m[6]}Z`) : null;
  if (utc !== null && !Number.isNaN(utc)) ({ date, start } = lokaal(utc));
  const wandMs = Date.parse(`${date}T${start}:00Z`);
  return Number.isNaN(wandMs) ? null : { wandMs, date, start, utc };
}
// Leest de eerste VEVENT. Een herinnering (VALARM) en de tijdzone hebben eigen velden met
// dezelfde namen en tellen dus niet mee. → null als er geen leesbare afspraak in staat.
function leesAfspraak(ics) {
  const stapel = [], v = {}, params = {};
  let klaar = false;
  for (const regel of String(ics).replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    const m = /^([\w-]+)((?:;[\w-]+=(?:"[^"]*"|[^;:]*))*):(.*)$/.exec(regel);
    if (!m) continue;
    const naam = m[1].toUpperCase();
    if (naam === 'BEGIN') stapel.push(m[3].toUpperCase());
    else if (naam === 'END') { if (stapel.pop() === 'VEVENT') { klaar = true; break; } }
    else if (stapel.at(-1) === 'VEVENT' && !(naam in v)) { v[naam] = m[3]; params[naam] = m[2]; }
  }
  if (!klaar) return null;
  const heleDag = /VALUE=DATE(;|$)/i.test(params.DTSTART || '');
  const van = leesTijd(v.DTSTART, heleDag), tot = leesTijd(v.DTEND, heleDag);
  if (!van) return null;
  let minutes = tot ? Math.round((tot.wandMs - van.wandMs) / 60000) : null;
  const d = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(v.DURATION || '');
  if (minutes === null && d) minutes = (+d[1] || 0) * 10080 + (+d[2] || 0) * 1440 + (+d[3] || 0) * 60 + (+d[4] || 0);
  const tz = /TZID="?([^";:]+)/i.exec(params.DTSTART || '')?.[1] || null;
  return { uid: v.UID || null, naam: (v.SUMMARY || '').replace(/\\n/gi, ' ').replace(/\\(.)/g, '$1').slice(0, 200), date: van.date, start: van.start, minutes: minutes ?? 0, heleDag, herhaalt: 'RRULE' in v,
    tz: tz && tz !== TZ ? tz : null, gewijzigd: leesTijd(v['LAST-MODIFIED'], false)?.utc ?? leesTijd(v.DTSTAMP, false)?.utc ?? null };
}
const tekst = e => `${e.date} ${e.heleDag ? 'hele dag' : e.start}, ${e.minutes} min`;

// ── Oordeel over een wijziging ───────────────────────────────────────────────
// Puur. ev is wat er staat (of null), n wat de iPhone stuurt.
// → { status, wat, stap?, ev? (nieuwe stand), etag? (alleen als de inhoud letterlijk is overgenomen) }
// Wijkt de bewaarde inhoud af, dan mag er geen ETag mee (RFC 4791, 5.3.4): dan weet de
// iPhone dat hij de training opnieuw moet ophalen.
const kaalEtag = t => (t || '').trim().replace(/^W\//, '');
function beoordeel(ev, n, { ics, ifMatch, ifNoneMatch, nowMs }) {
  if (kaalEtag(ifNoneMatch) === '*' && ev) return { status: 412, wat: 'Bestond al, niet overschreven' };
  if (ifMatch && kaalEtag(ifMatch) !== '*' && kaalEtag(ifMatch) !== ev?.etag) return { status: 412, stap: 'oude_versie', wat: ev ? 'iPhone wijzigde een oude versie, geweigerd' : 'Training bestaat niet meer, geweigerd' };
  if (!n) return { status: 400, wat: 'Onleesbare afspraak, geweigerd' };
  const over = (extra = {}) => ({ ...ev, naam: n.naam, date: n.date, start: n.start, minutes: n.minutes, ics, etag: etagVan(ics), wacht: null, ...extra });
  if (!ev) return { status: 201, stap: 'nieuw', wat: `Nieuwe afspraak: ${tekst(n)}`, etag: true, ev: { ...over(), uid: n.uid, gedrag: 'eigen', basis: n.minutes, poging: 0, versie: 0 } };

  const route = `${tekst(ev)} → ${tekst(n)}`;
  if (n.heleDag !== !!ev.heleDag || n.herhaalt) {
    if (ev.gedrag !== 'eigen') return { status: 204, stap: 'teruggezet', wat: `${n.herhaalt ? 'Herhaling' : 'Hele dag'} teruggezet: ${route}`, ev: vanPeakForm(ev, {}, 'teruggezet', nowMs) };
  } else if (n.date === ev.date && n.start === ev.start && n.minutes === ev.minutes) {
    return { status: 204, stap: 'details', wat: 'Tijd gelijk, andere gegevens gewijzigd', etag: true, ev: over() };
  }
  if (ev.gedrag === 'kracht') {
    // Dezelfde wijziging nog een keer is de iPhone die het opnieuw probeert, niet Pieter.
    const vraag = tekst(n);
    if (ev.poging === 0 || ev.geweigerd === vraag) return { status: 403, stap: 'geweigerd', wat: `${ev.poging ? 'Opnieuw geprobeerd en geweigerd' : 'Geweigerd'}: ${route}`, ev: { ...ev, poging: 1, geweigerd: vraag } };
    return { status: 204, stap: 'teruggezet', wat: `Aangenomen en teruggezet: ${route}`, ev: vanPeakForm(ev, { poging: 2, geweigerd: null }, 'teruggezet', nowMs) };
  }
  if (ev.gedrag === 'interval' && ev.poging === 0) {
    return { status: 412, stap: 'conflict', wat: `Tegelijk gewijzigd in PeakForm, geweigerd: ${route}`, ev: vanPeakForm(ev, { poging: 1, naam: 'Proef 3: interval, rustiger' }, 'conflict', nowMs) };
  }
  if (ev.gedrag === 'interval' && ev.poging === 1) {
    return { status: 204, stap: 'samengevoegd', wat: `Tegelijk ingekort in PeakForm, samengevoegd: ${tekst(ev)} → ${tekst({ ...n, minutes: 45 })}`, ev: vanPeakForm(ev, { poging: 2, date: n.date, start: n.start, minutes: 45 }, 'samengevoegd', nowMs) };
  }
  if (ev.gedrag === 'duurrit' && n.minutes > ev.basis) {
    return { status: 204, stap: 'langer', wat: `Langer gemaakt, duur teruggezet naar ${ev.basis} min: ${route}`, ev: vanPeakForm(ev, { date: n.date, start: n.start, minutes: ev.basis }, 'duur teruggezet', nowMs) };
  }
  return { status: 204, stap: n.minutes < ev.minutes ? 'korter' : 'verplaatst', wat: `${n.minutes < ev.minutes ? 'Korter gemaakt' : 'Verplaatst'}: ${route}`, etag: true, ev: over({ heleDag: n.heleDag }) };
}

// ── WebDAV ───────────────────────────────────────────────────────────────────
const DAV = 'DAV:', CAL = 'urn:ietf:params:xml:ns:caldav', CS = 'http://calendarserver.org/ns/', ICAL = 'http://apple.com/ns/ical/';
const NS = { d: DAV, c: CAL, cs: CS, a: ICAL };
const href = p => `<d:href>${xml(p)}</d:href>`;

// Welke eigenschappen de iPhone vraagt: de directe kinderen van het eerste <prop>.
// → [{ ns, naam }] of null voor alles
function gevraagd(body) {
  const ns = {}, uit = [];
  let diepte = 0, binnen = 0;
  for (const m of String(body || '').matchAll(/<(\/?)(?:([\w.-]+):)?([\w.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g)) {
    const [, dicht, prefix = '', naam, attrs, leeg] = m;
    if (dicht) { diepte--; if (binnen && diepte < binnen) break; continue; }
    for (const a of attrs.matchAll(/xmlns(?::([\w.-]+))?\s*=\s*["']([^"']*)["']/g)) ns[a[1] || ''] = a[2];
    if (binnen && diepte === binnen) uit.push({ ns: ns[prefix] || '', naam });
    diepte++;
    if (!binnen && naam === 'prop' && !leeg) binnen = diepte;
    if (leeg) diepte--;
  }
  return binnen ? uit : null;
}
const sleutel = p => `${Object.keys(NS).find(k => NS[k] === p.ns) || '?'}:${p.naam}`;
const element = (p, inhoud = '') => {
  const k = Object.keys(NS).find(x => NS[x] === p.ns), tag = k ? `${k}:${p.naam}` : p.naam;
  return `<${tag}${k ? '' : ` xmlns="${xml(p.ns)}"`}${inhoud === '' ? '/>' : `>${inhoud}</${tag}>`}`;
};
function antwoord(pad, props, vraag) {
  const lijst = vraag || Object.keys(props).filter(k => k !== 'c:calendar-data').map(k => ({ ns: NS[k.split(':')[0]], naam: k.split(':')[1] }));
  const goed = lijst.filter(p => sleutel(p) in props), mis = lijst.filter(p => !(sleutel(p) in props));
  const stat = (x, status) => (x ? `<d:propstat><d:prop>${x}</d:prop><d:status>HTTP/1.1 ${status}</d:status></d:propstat>` : '');
  return `<d:response>${href(pad)}${stat(goed.map(p => element(p, props[sleutel(p)])).join(''), '200 OK') + stat(mis.map(p => element(p)).join(''), '404 Not Found') || '<d:propstat><d:prop/><d:status>HTTP/1.1 200 OK</d:status></d:propstat>'}</d:response>`;
}
const multistatus = delen => `<?xml version="1.0" encoding="utf-8"?>\n<d:multistatus xmlns:d="${DAV}" xmlns:c="${CAL}" xmlns:cs="${CS}" xmlns:a="${ICAL}">${delen.join('')}</d:multistatus>`;
const fout = naam => `<?xml version="1.0" encoding="utf-8"?>\n<d:error xmlns:d="${DAV}"><d:${naam}/></d:error>`;
const rechten = (...r) => r.map(x => `<d:privilege><d:${x}/></d:privilege>`).join('');

const ctag = evs => hash(evs.map(e => e.id + e.etag).sort().join('|')).slice(0, 20);
const gemeen = { 'd:current-user-principal': href(PRINCIPAAL), 'd:principal-URL': href(PRINCIPAAL), 'd:owner': href(PRINCIPAAL), 'd:principal-collection-set': href(BASIS),
  'c:calendar-home-set': href(THUIS), 'c:calendar-user-address-set': href(PRINCIPAAL) };
const propsPrincipaal = { ...gemeen, 'd:displayname': NAAM, 'd:resourcetype': '<d:collection/><d:principal/>' };
const propsThuis = { ...gemeen, 'd:displayname': NAAM, 'd:resourcetype': '<d:collection/>', 'd:current-user-privilege-set': rechten('read') };
const propsAgenda = evs => ({ ...gemeen, 'd:displayname': NAAM, 'd:resourcetype': '<d:collection/><c:calendar/>', 'cs:getctag': ctag(evs), 'a:calendar-color': '#2F5BFFFF',
  'c:supported-calendar-component-set': '<c:comp name="VEVENT"/>', 'd:current-user-privilege-set': rechten('read', 'write', 'write-content', 'write-properties', 'bind', 'unbind'),
  'd:supported-report-set': ['calendar-multiget', 'calendar-query'].map(r => `<d:supported-report><d:report><c:${r}/></d:report></d:supported-report>`).join('') });
const propsAfspraak = ev => ({ 'd:getetag': xml(ev.etag), 'd:getcontenttype': 'text/calendar; charset=utf-8; component=vevent', 'd:resourcetype': '', 'c:calendar-data': xml(ev.ics), 'd:owner': href(PRINCIPAAL) });
const padVan = ev => AGENDA + ev.id + '.ics';
const idVan = pad => {
  if (!pad.startsWith(AGENDA) || !pad.endsWith('.ics')) return null;
  let id; try { id = decodeURIComponent(pad.slice(AGENDA.length, -4)); } catch { return null; }
  return /^[^/\\]{1,200}$/.test(id) ? id : null;
};

// Eén verzoek van de iPhone. opslag: { lees() → [ev], bewaar(ev), wis(id) } van deze gebruiker.
// → { status, headers, body, wat?, stap?, extra? (logregels erbij) }
async function verwerk({ method, pad, headers, body, opslag, nowMs }) {
  const dav = (status, delen) => ({ status, headers: { 'Content-Type': 'application/xml; charset=utf-8' }, body: delen });
  const id = idVan(pad), inAgenda = pad === AGENDA || pad + '/' === AGENDA;
  if (method === 'OPTIONS') return { status: 200, headers: {}, body: '' };
  const evs = await opslag.lees(), ev = id ? evs.find(e => e.id === id) || null : null;

  // De iPhone haalt inhoud op: wachtte er een wijziging van PeakForm, dan is dit het moment.
  const extra = [];
  const opgehaald = async e => {
    if (!e.wacht) return;
    extra.push({ stap: 'opgehaald', wat: `${e.naam}: opgehaald na ${Math.round((nowMs - e.wacht.sinds) / 1000)} s (${e.wacht.wat})`, na: Math.round((nowMs - e.wacht.sinds) / 1000), om: e.wacht.wat });
    await opslag.bewaar({ ...e, wacht: null });
  };

  if (method === 'PROPFIND') {
    const vraag = gevraagd(body), diep = headers.depth !== '0';
    if (id) return ev ? dav(207, multistatus([antwoord(pad, propsAfspraak(ev), vraag)])) : { status: 404, headers: {}, body: '' };
    if (inAgenda) return { ...dav(207, multistatus([antwoord(AGENDA, propsAgenda(evs), vraag), ...(diep ? evs.map(e => antwoord(padVan(e), propsAfspraak(e), vraag)) : [])])), stap: 'verbonden', wat: 'Agenda bekeken' };
    if (pad === THUIS || pad + '/' === THUIS) return dav(207, multistatus([antwoord(THUIS, propsThuis, vraag), ...(diep ? [antwoord(AGENDA, propsAgenda(evs), vraag)] : [])]));
    if ([BASIS, PRINCIPAAL].some(p => pad === p || pad + '/' === p)) return dav(207, multistatus([antwoord(pad, propsPrincipaal, vraag)]));
    return { status: 404, headers: {}, body: '' };
  }
  if (method === 'REPORT' && inAgenda) {
    const soort = /<(?:[\w.-]+:)?(calendar-multiget|calendar-query)[\s>]/.exec(body || '')?.[1], vraag = gevraagd(body) || [];
    if (!soort) return { ...dav(403, fout('supported-report')), wat: 'Onbekend rapport gevraagd' };
    const metInhoud = vraag.some(p => sleutel(p) === 'c:calendar-data');
    // De query geeft alle afspraken, ook buiten de gevraagde periode: het zijn er maar een paar.
    let delen;
    if (soort === 'calendar-multiget') {
      delen = [];
      for (const m of body.matchAll(/<(?:[\w.-]+:)?href[^>]*>\s*([^<]+?)\s*<\//g)) {
        const p = m[1].replace(/&amp;/g, '&').replace(/^https?:\/\/[^/]+/, ''), e = evs.find(x => x.id === idVan(p));
        delen.push(e ? antwoord(p, propsAfspraak(e), vraag) : `<d:response>${href(p)}<d:status>HTTP/1.1 404 Not Found</d:status></d:response>`);
        if (e && metInhoud) await opgehaald(e);
      }
    } else {
      delen = evs.map(e => antwoord(padVan(e), propsAfspraak(e), vraag));
      if (metInhoud) for (const e of evs) await opgehaald(e);
    }
    return { ...dav(207, multistatus(delen)), extra };
  }
  if (method === 'PROPPATCH') {
    // Kleur en volgorde kiest de iPhone zelf; bewaren hoeft niet voor de proef.
    const vraag = gevraagd(body) || [], props = Object.fromEntries(vraag.map(p => [sleutel(p), '']));
    return { ...dav(207, multistatus([antwoord(pad, props, vraag)])), wat: `Instelling van de agenda gewijzigd: ${vraag.map(p => p.naam).join(', ')}` };
  }
  if ((method === 'GET' || method === 'HEAD') && id) {
    if (!ev) return { status: 404, headers: {}, body: '' };
    await opgehaald(ev);
    return { status: 200, headers: { 'Content-Type': 'text/calendar; charset=utf-8', ETag: ev.etag }, body: method === 'HEAD' ? '' : ev.ics, extra };
  }
  if (method === 'PUT' && id) {
    if (!ev && evs.length >= MAX_AFSPRAKEN) return { status: 403, headers: {}, body: '', wat: 'Te veel afspraken in de proef' };
    const n = leesAfspraak(body);
    const r = beoordeel(ev, n, { ics: String(body || ''), ifMatch: headers['if-match'], ifNoneMatch: headers['if-none-match'], nowMs });
    if (r.ev) await opslag.bewaar({ ...r.ev, id });
    return { status: r.status, headers: { ...(r.etag ? { ETag: r.ev.etag } : {}), ...(r.status === 403 ? { 'Content-Type': 'application/xml; charset=utf-8' } : {}) }, body: r.status === 403 ? fout('need-privileges') : '',
      stap: r.stap, wat: `${ev?.naam || n?.naam || 'Afspraak'}: ${r.wat}${n?.tz ? ` (tijdzone ${n.tz})` : ''}`, onderweg: n?.gewijzigd ? Math.round((nowMs - n.gewijzigd) / 1000) : null };
  }
  if (method === 'DELETE') {
    if (!id) return { ...dav(403, fout('need-privileges')), stap: 'agenda_wissen', wat: 'Hele agenda verwijderen geweigerd' };
    if (!ev) return { status: 404, headers: {}, body: '', wat: 'Verwijderen van een training die er niet meer is' };
    const m = kaalEtag(headers['if-match']);
    if (m && m !== '*' && m !== ev.etag) return { status: 412, headers: {}, body: '', stap: 'oude_versie', wat: `${ev.naam}: verwijderen van een oude versie geweigerd` };
    await opslag.wis(id);
    return { status: 204, headers: {}, body: '', stap: 'verwijderd', wat: `${ev.naam}: verwijderd` };
  }
  return { status: 403, headers: {}, body: '', wat: `${method} niet toegestaan` };
}

// ── Profiel voor de iPhone ───────────────────────────────────────────────────
// Principal als pad en niet als volledige link, zoals mailcow en SOGo het doen.
function profiel({ host, gebruiker, wachtwoord, uuid = crypto.randomUUID }) {
  const s = (k, v) => `<key>${k}</key><string>${xml(v)}</string>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><array><dict>
${s('CalDAVAccountDescription', NAAM)}
${s('CalDAVHostName', host)}
<key>CalDAVPort</key><integer>443</integer>
<key>CalDAVUseSSL</key><true/>
${s('CalDAVPrincipalURL', PRINCIPAAL)}
${s('CalDAVUsername', gebruiker)}
${s('CalDAVPassword', wachtwoord)}
${s('PayloadType', 'com.apple.caldav.account')}
${s('PayloadIdentifier', 'me.peakform.agendaproef.caldav')}
${s('PayloadUUID', uuid())}
${s('PayloadDisplayName', NAAM)}
<key>PayloadVersion</key><integer>1</integer>
</dict></array>
${s('PayloadType', 'Configuration')}
${s('PayloadIdentifier', 'me.peakform.agendaproef')}
${s('PayloadUUID', uuid())}
${s('PayloadDisplayName', NAAM)}
${s('PayloadDescription', 'Testagenda met drie verzonnen trainingen. Je echte plan en je andere agenda’s doen niet mee.')}
<key>PayloadVersion</key><integer>1</integer>
</dict></plist>
`;
}

// ── Routes ───────────────────────────────────────────────────────────────────
// db: { lees(userId, soort, max), vindToestel(gebruiker), bewaar(userId, soort, sleutel, data), wis(userId, soort, sleutel?) }
function koppel(app, { db, requireOwner, attachSession, pagina }) {
  const nu = () => Date.now();
  const log = async (userId, regel) => {
    console.info('Agendaproef:', [regel.method, regel.status, regel.wat].filter(Boolean).join(' '));
    await db.bewaar(userId, 'log', null, { at: new Date(nu()).toISOString(), ...regel }).catch(e => console.error('Agendaproef, logboek:', e.message));
  };
  const opnieuw = async userId => {
    await db.wis(userId, 'afspraak');
    for (const ev of startAfspraken(nu())) await db.bewaar(userId, 'afspraak', ev.id, ev);
  };

  // Vangnet als de iPhone de principal uit het profiel niet gebruikt maar zelf gaat zoeken.
  app.use((req, res, next) => {
    if (req.path === '/.well-known/caldav' || (req.method === 'PROPFIND' && ['/', '/principals/', '/principals'].includes(req.path))) {
      console.info('Agendaproef: zoekt de agenda via', req.method, req.path);
      return res.redirect(301, BASIS);
    }
    next();
  });

  app.use(BASIS.slice(0, -1), express.text({ type: () => true, limit: MAX_BODY }), async (req, res) => {
    const pad = req.originalUrl.split('?')[0], nowMs = nu();
    res.set({ DAV: '1, 3, calendar-access', Allow: 'OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, PROPPATCH, REPORT', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    try {
      const m = /^Basic (.+)$/i.exec(req.headers.authorization || ''), [gebruiker, ...rest] = m ? Buffer.from(m[1], 'base64').toString('utf8').split(':') : [''];
      const toestel = gebruiker ? await db.vindToestel(gebruiker) : null;
      if (!toestel || !gelijk(toestel.data.wachtwoord, hash(rest.join(':')))) {
        console.info('Agendaproef: zonder geldig wachtwoord,', req.method, pad);
        // end en niet send: send zet zelf een ETag, en die mag hier alleen van een training komen.
        return res.status(401).set('WWW-Authenticate', 'Basic realm="PeakForm proef", charset="UTF-8"').end();
      }
      const userId = toestel.user_id, body = typeof req.body === 'string' ? req.body : '';
      const opslag = { lees: async () => (await db.lees(userId, 'afspraak')).map(r => r.data), bewaar: ev => db.bewaar(userId, 'afspraak', ev.id, ev), wis: id => db.wis(userId, 'afspraak', id) };
      const r = await verwerk({ method: req.method, pad, headers: req.headers, body, opslag, nowMs });
      const kop = { at: new Date(nowMs).toISOString(), toestel: gebruiker, agent: String(req.headers['user-agent'] || '').slice(0, 200) };
      const schrijft = ['PUT', 'DELETE', 'PROPPATCH', 'MKCALENDAR'].includes(req.method);
      await log(userId, { ...kop, method: req.method, pad, status: r.status, ms: nu() - nowMs, depth: req.headers.depth, ifMatch: req.headers['if-match'], ifNoneMatch: req.headers['if-none-match'],
        ...(r.stap ? { stap: r.stap } : {}), ...(r.wat ? { wat: r.wat } : {}), ...(r.onderweg != null ? { onderweg: r.onderweg } : {}), ...(process.uptime() < 60 ? { koud: true } : {}), ...(body ? { body: body.slice(0, schrijft ? 6000 : 1500) } : {}) });
      for (const x of r.extra || []) await log(userId, { ...kop, ...x });
      res.status(r.status).set(r.headers).end(r.body);
    } catch (err) {
      console.error('Agendaproef:', err.message);
      if (!res.headersSent) res.status(503).end();
    }
  });

  app.get('/agendaproef', async (req, res) => {
    if (!(await attachSession(req).catch(() => false))) return res.redirect(302, '/login.html');
    res.set('Cache-Control', 'no-store').type('html').send(pagina);
  });
  const api = express.Router();
  const route = fn => (req, res) => fn(req, res).catch(err => res.status(500).json({ error: err.message }));
  api.use(requireOwner);
  api.get('/', route(async (req, res) => {
    const [afspraken, toestellen, regels] = await Promise.all([db.lees(req.userId, 'afspraak'), db.lees(req.userId, 'toestel'), db.lees(req.userId, 'log', 400)]);
    res.set('Cache-Control', 'no-store').json({ toestellen: toestellen.length, log: regels.map(r => ({ ...r.data, nr: Number(r.id) })),
      afspraken: afspraken.map(({ data: e }) => ({ naam: e.naam, date: e.date, start: e.start, minutes: e.minutes, wacht: !!e.wacht })).sort((a, b) => (a.naam < b.naam ? -1 : 1)) });
  }));
  // Elke download maakt een eigen wachtwoord; alleen de hash blijft bewaard.
  api.get('/peakform-proef.mobileconfig', route(async (req, res) => {
    if (!(await db.lees(req.userId, 'afspraak')).length) await opnieuw(req.userId);
    const gebruiker = 'proef-' + crypto.randomBytes(6).toString('hex'), wachtwoord = crypto.randomBytes(24).toString('base64url');
    await db.bewaar(req.userId, 'toestel', gebruiker, { wachtwoord: hash(wachtwoord), at: new Date(nu()).toISOString() });
    await log(req.userId, { stap: 'profiel', wat: 'Profiel gedownload' });
    res.set({ 'Content-Type': 'application/x-apple-aspen-config', 'Content-Disposition': 'attachment; filename="peakform-proef.mobileconfig"', 'Cache-Control': 'no-store' }).end(profiel({ host: req.get('host'), gebruiker, wachtwoord }));
  }));
  api.post('/wijzig', route(async (req, res) => {
    const ev = (await db.lees(req.userId, 'afspraak')).map(r => r.data).find(e => e.gedrag === 'duurrit');
    if (!ev) return res.status(409).json({ error: 'Proef 1 staat niet meer in de agenda. Begin opnieuw.' });
    const start = ev.start < '20:00' && !ev.heleDag ? String(+ev.start.slice(0, 2) + 1).padStart(2, '0') + ev.start.slice(2) : '10:00';
    const na = vanPeakForm(ev, { start, minutes: Math.min(ev.minutes || ev.basis, ev.basis), heleDag: false }, 'gewijzigd in PeakForm', nu());
    await db.bewaar(req.userId, 'afspraak', ev.id, na);
    await log(req.userId, { stap: 'peakform', wat: `${ev.naam}: in PeakForm gewijzigd, ${tekst(ev)} → ${tekst(na)}` });
    res.json({ ok: true, start });
  }));
  // Wat Pieter op zijn scherm zag; de server kan dat niet weten.
  api.post('/gezien', route(async (req, res) => {
    const stap = String(req.body?.stap || '').slice(0, 40), wat = String(req.body?.wat || '').slice(0, 500);
    if (!stap || !wat) return res.status(400).json({ error: 'Stap en antwoord zijn nodig' });
    await log(req.userId, { stap: 'gezien', bij: stap, wat });
    res.json({ ok: true });
  }));
  api.post('/opnieuw', route(async (req, res) => {
    await opnieuw(req.userId);
    await log(req.userId, { stap: 'opnieuw', wat: 'Opnieuw begonnen met drie trainingen' });
    res.json({ ok: true });
  }));
  // Trekt elk wachtwoord in. Het logboek blijft staan, daar gaat de proef om.
  api.post('/stop', route(async (req, res) => {
    await db.wis(req.userId, 'toestel');
    await db.wis(req.userId, 'afspraak');
    await log(req.userId, { stap: 'gestopt', wat: 'Toegang ingetrokken' });
    res.json({ ok: true });
  }));
  app.use('/api/agendaproef', api);
}

module.exports = { aan, koppel, beoordeel, leesAfspraak, startAfspraken, gevraagd, verwerk, profiel, hash, BASIS, PRINCIPAAL, THUIS, AGENDA };
