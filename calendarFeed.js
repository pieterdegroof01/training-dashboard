'use strict';
// calendarFeed.js — Het plan als agenda-abonnement (iCalendar, RFC 5545). Puur: geen I/O
// en geen eigen klok. De route en de geheime link staan in server.js.
//
// Wat erin staat: naam, tijd, duur en blokken van elke training, en de wedstrijddagen.
// Nooit herstel, gewicht, meldingen of vrije tekst van de atleet of de coach: een agenda
// wordt gedeeld en staat op een vergrendeld scherm.

const crypto = require('crypto');
const { addDaysISO } = require('./planOverview');
const { getMondayOf, sessionModality } = require('./planner');
const { skeletonForWeek } = require('./planWeek');
const sessionName = require('./public/js/session-name.js');

const TZ = 'Europe/Amsterdam';
const DONE_DAYS = 14;        // zo lang blijft een gedane training staan
const DEFAULT_MINUTES = 60;  // training zonder duur, gelijk aan startTimes.js
const REASON = {
  deze_keer: 'door jou gekozen', elke_week: 'door jou gekozen voor elke week', vast: 'je vaste sessie', eigen: 'door jou gekozen', dagdeel: 'het dagdeel uit je vaste week', gewoon: 'je gewone tijd',
  zes_uur: 'verschoven, zodat er zes uur tussen kracht en duur zit', ruimte: 'verschoven, omdat de training anders niet past',
};

const isDone = s => !s.missed && (s.completionScore !== undefined || s.matchedActivityId != null || s.matchedWorkoutId != null);

// ── Wat er in de agenda staat ────────────────────────────────────────────────
// De vaste weken komen uit week_plan, de weken daarna uit het plan tot het doel, met
// voorrang voor een dag die de atleet daar zelf al vulde: gelijk aan de tab Week.
// → [{ date, session, done, later }]
function feedSessions({ weekPlan, goalPlan, skeleton, today }) {
  const wp = weekPlan || {}, planned = (goalPlan || {}).sessions || {};
  const monday = getMondayOf(today);
  const out = [];
  for (const date of [...new Set([...Object.keys(wp), ...Object.keys(planned)])].sort()) {
    if (date < addDaysISO(today, -DONE_DAYS)) continue;
    const week = getMondayOf(date);
    const own = week <= monday || !!skeletonForWeek(skeleton, week) || (Array.isArray(wp[date]) && wp[date].length > 0);
    for (const session of (own ? wp[date] : planned[date]) || []) {
      if (!session || session.missed || session.unplanned || /^(rest|rust)$/i.test(session.type || '')) continue;
      const done = isDone(session);
      // Gisteren kan nog binnenkomen; wat daarvoor niet gedaan is, komt niet meer.
      if (!done && date < addDaysISO(today, -1)) continue;
      out.push({ date, session, done, later: !own });
    }
  }
  return out;
}

const pace = sec => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
function blockLine(b, sport) {
  const what = b.wandelen ? 'wandelen' : b.type === 'warmup' ? 'warming-up' : b.type === 'cooldown' ? (sport === 'running' ? 'uitlopen' : 'uitrijden') : '';
  const how = b.opGevoel ? (b.wandelen ? '' : sessionName.lower(b.structuur || 'op gevoel')) : b.zone ? 'zone ' + String(b.zone).replace('Z', '') : '';
  const target = b.wattMax ? (b.wattMin ? `${b.wattMin}-${b.wattMax} W` : `tot ${b.wattMax} W`)
    : b.paceMinSec ? (b.paceMaxSec ? `${pace(b.paceMinSec)}-${pace(b.paceMaxSec)} per km` : `${pace(b.paceMinSec)} per km of rustiger`) : '';
  const rest = b.herstelBlok;
  return [`${b.herhalingen > 1 ? b.herhalingen + ' × ' : ''}${String(b.duration).replace('.', ',')} min ${what || how}`.trim(), what ? how : '', target,
    rest ? `steeds ${String(rest.duration).replace('.', ',')} min ${rest.wandelen ? 'wandelen' : 'rustig'} ertussen` : ''].filter(Boolean).join(', ');
}

function describe({ session: s, done, later }) {
  const sport = sessionModality(s), blocks = (s.blokken || []).map(b => blockLine(b, sport));
  const parts = [blocks.length ? blocks.join('\n') : sport === 'strength' && s.type !== 'custom' ? 'Je oefeningen staan in PeakForm.' : ''];
  if (!done && REASON[s.startReason]) parts.push(`Begintijd: ${REASON[s.startReason]}.`);
  if (later && !done) parts.push('Deze week ligt nog niet vast: de training kan nog veranderen.');
  return parts.filter(Boolean).join('\n\n');
}

// ── iCalendar ────────────────────────────────────────────────────────────────
const escapeText = t => String(t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
// Een regel is hoogstens 75 bytes; een vervolgregel begint met een spatie.
function fold(line) {
  const out = [];
  let cur = '', size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (size + n > 75) { out.push(cur); cur = ' '; size = 1; }
    cur += ch; size += n;
  }
  return [...out, cur].join('\r\n');
}
const stamp = ms => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
const day = iso => iso.replace(/-/g, '');
// Kloktijd zonder omrekenen: de tijdzone staat ernaast. Loopt over middernacht heen door.
const wall = (date, hm, plusMinutes = 0) => stamp(Date.parse(`${date}T${hm}:00Z`) + plusMinutes * 60000).slice(0, 15);

const TIMEZONE = ['BEGIN:VTIMEZONE', 'TZID:' + TZ,
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE'];

function calendar(events, nowMs) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PeakForm//Trainingsplan//NL', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:PeakForm', 'X-WR-TIMEZONE:' + TZ,
    // Verzoek om elk uur op te halen; Apple beslist zelf hoe vaak het echt gebeurt.
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H', ...TIMEZONE];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}@peakform.me`, 'DTSTAMP:' + stamp(nowMs), ...e.when, 'SUMMARY:' + escapeText(e.summary));
    if (e.description) lines.push('DESCRIPTION:' + escapeText(e.description));
    lines.push('URL:' + e.url, 'END:VEVENT');
  }
  return [...lines, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}

const allDay = date => ['DTSTART;VALUE=DATE:' + day(date), 'DTEND;VALUE=DATE:' + day(addDaysISO(date, 1)), 'TRANSP:TRANSPARENT'];

// Een tweede training van die sport op één dag krijgt nummer 2: zo blijft een afspraak
// dezelfde als er iets wijzigt.
function uids() {
  const seen = new Map();
  return key => { const n = (seen.get(key) || 0) + 1; seen.set(key, n); return n > 1 ? `${key}-${n}` : key; };
}
const sessionUid = ({ date, session }) => `${date}-${sessionModality(session) || 'training'}`;
const minutesOf = s => Number(s.duration) || DEFAULT_MINUTES;

// ── Loopt de agenda achter? ──────────────────────────────────────────────────
// Wat er per afspraak vanaf vandaag in de agenda staat: { uid: { t: tijd, m: minuten, n: naam,
// b: vingerafdruk van de blokken } }. Bij elke ophaling bewaard; het verschil met nu is wat
// de agenda nog niet weet. Zelfde input als buildFeed.
function feedState({ weekPlan, goalPlan, skeleton, nowMs }) {
  const today = new Date(nowMs).toISOString().slice(0, 10), uid = uids(), out = {};
  for (const item of feedSessions({ weekPlan, goalPlan, skeleton, today })) {
    const { date, session: s, done } = item, id = uid(sessionUid(item));
    if (date < today) continue;
    const blocks = (s.blokken || []).map(b => blockLine(b, sessionModality(s))).join('\n');
    out[id] = { t: s.startTime || null, m: minutesOf(s), n: sessionName.name(s), ...(blocks ? { b: crypto.createHash('sha1').update(blocks).digest('hex').slice(0, 8) } : {}), ...(done ? { done: 1 } : {}) };
  }
  return out;
}
// → [{ date, was, now }], was of now is null als de training nieuw of vervallen is. Een
// gedane training telt niet: het vinkje komt vanzelf en hoeft niemand te missen.
function feedLag(served, state, today) {
  if (!served) return []; // nog nooit opgehaald, of van voor deze functie
  const out = [], show = x => (x ? { time: x.t, name: x.n, minutes: x.m } : null);
  for (const id of [...new Set([...Object.keys(served), ...Object.keys(state)])].sort()) {
    const was = served[id], now = state[id], date = id.slice(0, 10);
    if (date < today || (now || was).done) continue;
    if (was && now && ['t', 'm', 'n', 'b'].every(k => was[k] === now[k])) continue;
    out.push({ date, was: show(was), now: show(now) });
  }
  return out;
}

// input: { weekPlan, goalPlan (rij uit goal_plans of null), skeleton (users.plan_skeleton), goalEvents, base (https://…), nowMs }
function buildFeed({ weekPlan, goalPlan, skeleton, goalEvents, base, nowMs }) {
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const events = [], uid = uids();
  for (const item of feedSessions({ weekPlan, goalPlan, skeleton, today })) {
    const { date, session: s, done } = item;
    // Een training van voor de begintijden heeft er geen en staat dan bij de hele dag.
    const start = s.startTime || null, minutes = minutesOf(s);
    events.push({
      uid: uid(sessionUid(item)), summary: (done ? '✓ ' : '') + sessionName.name(s), description: describe(item), url: base + '/week',
      when: start ? [`DTSTART;TZID=${TZ}:${wall(date, start)}`, `DTEND;TZID=${TZ}:${wall(date, start, minutes)}`] : allDay(date),
    });
  }
  for (const g of goalEvents || []) {
    if (!g || !/^\d{4}-\d{2}-\d{2}$/.test(g.date || '') || g.date < addDaysISO(today, -DONE_DAYS)) continue;
    events.push({ uid: uid(`${g.date}-wedstrijd`), summary: 'Wedstrijd: ' + (g.name || `${g.priority || 'A'}-doel`), description: `Je ${g.priority || 'A'}-doel in PeakForm.`, url: base + '/doelen', when: allDay(g.date) });
  }
  return calendar(events, nowMs);
}

// Voor een ingetrokken link: de agenda bestaat nog, maar is leeg, zodat de trainingen verdwijnen.
const emptyFeed = nowMs => calendar([], nowMs);

// fold t/m TZ: ook voor agendaProef.js.
module.exports = { buildFeed, emptyFeed, feedSessions, feedState, feedLag, fold, escapeText, stamp, wall, TIMEZONE, TZ };
