'use strict';
// startTimes.js — Begintijd voor elke training. Puur: geen I/O en geen eigen klok.
//
// Een tijdvak zegt alleen ochtend, middag of avond (PART_TIMES in weekSuggestion.js);
// hoe laat dat is, verschilt per account: settings.dayTimes = { week: [ochtend, middag,
// avond], weekend: [...], usual: { week, weekend }, auto? }. usual is het dagdeel (0, 1, 2)
// voor een training zonder dagdeel; auto betekent: vooraf ingevuld uit eerdere trainingen.
//
// Elke open training krijgt startTime ('HH:MM') en startReason:
//   deze_keer zelf gekozen voor deze training (settings.ownTimes)
//   vast      kloktijd van een vaste sessie
//   elke_week zelf gekozen voor deze sport op deze weekdag (settings.ownTimes)
//   eigen     kloktijd in de vaste week, van voor de dagdelen
//   dagdeel   het gekozen dagdeel, op de eigen tijd
//   gewoon    geen dagdeel gekozen: de gewone tijd
//   zes_uur   verschoven: zes uur tussen kracht en duur (canon:INT-05)
//   ruimte    verschoven: anders overlapt hij, of is hij na 22:30 pas klaar
// Beide velden zijn afgeleid en worden bij elke opslag opnieuw bepaald. timeOfDay
// blijft wat de atleet of het tijdvak koos.

const { sessionModality } = require('./planner');
const { PART_TIMES, trainingsFrom, partOfHour } = require('./weekSuggestion');
const { PATTERN_DAYS } = require('./availability');
const CANON = require('./canonConstants.generated');

const GAP_MIN = CANON.SAME_DAY_MIN_HOURS * 60;
// Keuzes, geen bron.
const DEFAULT_DAY_TIMES = { week: ['07:00', '12:30', '18:30'], weekend: ['09:00', '13:00', '17:00'], usual: { week: 2, weekend: 0 } };
const EARLIEST = 6 * 60;            // vroeger schuift een training nooit
const LATEST_END = 22 * 60 + 30;    // uiterlijk klaar
const EARLIEST_OWN = 5 * 60;        // vroegste ochtendtijd
const LATEST_OWN = 22 * 60;
const STEP = 15;
const HISTORY_DAYS = 56;            // zelfde acht weken als het voorstel voor de vaste week
const HISTORY_MIN = 3;              // minder trainingen in een dagdeel zegt te weinig
const KEEP_AFTER_DAYS = 28;         // vanaf zoveel dagen historie staan de tijden vast
const DEFAULT_MINUTES = 60;         // training zonder duur

const toMin = t => { const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(t || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const toHm = x => `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
const dayKind = date => ([0, 6].includes(new Date(date + 'T00:00:00Z').getUTCDay()) ? 'weekend' : 'week');
const shiftDate = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const mondayOf = iso => shiftDate(iso, -((new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7));

// ── Eigen dagdeeltijden ──────────────────────────────────────────────────────
// Uit de trainingen van de laatste acht weken: per dagdeel de middelste begintijd, op
// een kwartier, apart voor werkdagen en weekend. → { dayTimes, keep }: keep zegt dat er
// genoeg historie is om de tijden te bewaren, zodat ze daarna niet meer meebewegen.
function deriveDayTimes({ activities, hevyWorkouts, today }) {
  const from = shiftDate(today, -HISTORY_DAYS);
  const list = trainingsFrom(activities, hevyWorkouts).filter(t => t.date >= from && t.date <= today && t.at >= EARLIEST_OWN && t.at <= LATEST_OWN);
  const out = { usual: {} };
  for (const kind of ['week', 'weekend']) {
    const parts = [0, 1, 2].map(p => list.filter(t => dayKind(t.date) === kind && partOfHour(Math.floor(t.at / 60)) === p).map(t => t.at).sort((a, b) => a - b));
    // Naar beneden afgerond, zodat 11:55 in de ochtend blijft.
    out[kind] = parts.map((ts, p) => (ts.length < HISTORY_MIN ? DEFAULT_DAY_TIMES[kind][p] : toHm(Math.floor(ts[Math.floor((ts.length - 1) / 2)] / STEP) * STEP)));
    const most = Math.max(...parts.map(ts => ts.length));
    const fallback = DEFAULT_DAY_TIMES.usual[kind];
    out.usual[kind] = most < HISTORY_MIN || parts[fallback].length === most ? fallback : parts.findIndex(ts => ts.length === most);
  }
  const first = list.reduce((m, t) => (t.date < m ? t.date : m), today);
  return { dayTimes: { ...out, auto: true }, keep: list.length >= HISTORY_MIN && first <= shiftDate(today, -KEEP_AFTER_DAYS) };
}

// Controle van PUT /api/day-times → { dayTimes } of { error }.
function parseDayTimes(body) {
  const out = { usual: {} };
  for (const kind of ['week', 'weekend']) {
    const list = body && body[kind];
    if (!Array.isArray(list) || list.length !== 3) return { error: 'Geef voor werkdagen en weekend een tijd voor ochtend, middag en avond' };
    const mins = list.map(toMin);
    if (mins.some(m => m === null)) return { error: 'Een tijd moet HH:MM zijn' };
    if (mins[0] < EARLIEST_OWN || mins[2] > LATEST_OWN) return { error: `Kies tijden van ${toHm(EARLIEST_OWN)} tot ${toHm(LATEST_OWN)}` };
    if (!(mins[0] < mins[1] && mins[1] < mins[2])) return { error: 'De ochtend moet voor de middag liggen en de middag voor de avond' };
    const usual = (body.usual || {})[kind];
    if (![0, 1, 2].includes(usual)) return { error: 'Kies je gewone dagdeel voor werkdagen en weekend' };
    out[kind] = mins.map(toHm);
    out.usual[kind] = usual;
  }
  return { dayTimes: out };
}

// ── Eigen tijd per training ──────────────────────────────────────────────────
// settings.ownTimes = { dates: { 'datum|sport': 'HH:MM' }, weekly: { 'tuesday|sport': { time, part } } }.
// Een tweede training van die sport op dezelfde dag heeft '|2' achter de sleutel. De keuze
// hangt aan dag en sport en niet aan de training zelf, zodat hij blijft staan als de week
// opnieuw gepland wordt. part: het dagdeel uit de vaste week toen de tijd gekozen werd;
// kiest de atleet daarna een ander dagdeel, dan geldt dat.
const keyOf = (day, sport, n) => `${day}|${sport}${n > 1 ? '|' + n : ''}`;
const weekday = date => PATTERN_DAYS[(new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7];

function ownWish(own, date, sport, n, slots) {
  const once = toMin(((own || {}).dates || {})[keyOf(date, sport, n)]);
  if (once !== null) return { at: once, hard: true, reason: 'deze_keer' };
  const weekly = ((own || {}).weekly || {})[keyOf(weekday(date), sport, n)];
  if (!weekly || toMin(weekly.time) === null) return null;
  const parts = (slots || []).filter(x => (x.modalities || []).includes(sport)).map(x => x.time_of_day || null);
  if (!parts.includes(weekly.part || null) && (parts.length || weekly.part)) return null;
  return { at: toMin(weekly.time), hard: true, reason: 'elke_week' };
}

// Rangnummer per training binnen zijn sport op die dag; vaste sessies tellen niet mee.
function numbered(plan) {
  const count = {}, out = new Map();
  for (const s of plan) if (s.source !== 'fixed') out.set(s, count[sportOf(s)] = (count[sportOf(s)] || 0) + 1);
  return out;
}
const planned = sessions => (sessions || []).filter(s => s && !s.unplanned);

// Nieuwe ownTimes na een keuze bij training `session`; time null haalt de keuze weg, eerst
// die van deze dag en anders die van elke week. Voorbije dagen vallen eraf.
//   → { own } of { error }
function chooseTime(own, { date, sessions, session, slots, time, every, today }) {
  const dates = Object.fromEntries(Object.entries((own || {}).dates || {}).filter(([k]) => k.slice(0, 10) >= today));
  const weekly = { ...((own || {}).weekly || {}) };
  const plan = planned(sessions), sport = sportOf(session);
  const fixed = session.source === 'fixed';
  if (fixed && every) return { error: 'De tijd van elke week wijzig je bij Vaste sessies' };
  const n = numbered(plan).get(session), day = fixed ? `${date}|vast:${session.fixedId}` : keyOf(date, sport, n), week = keyOf(weekday(date), sport, n);
  if (time === null) {
    if (dates[day]) delete dates[day]; else if (!fixed) delete weekly[week];
    return { own: { dates, weekly } };
  }
  const at = toMin(time);
  if (at === null || time.length !== 5) return { error: 'Een tijd moet HH:MM zijn' };
  if (at < EARLIEST_OWN || at > LATEST_OWN) return { error: `Kies een tijd van ${toHm(EARLIEST_OWN)} tot ${toHm(LATEST_OWN)}` };
  if (every) {
    const slot = matchSlots(plan.filter(s => s.source !== 'fixed'), slots || []).get(session);
    weekly[week] = { time, part: (slot || {}).time_of_day || null };
    delete dates[day];
  } else dates[day] = time;
  return { own: { dates, weekly } };
}

const ownFixed = (own, date, s) => {
  const at = toMin(((own || {}).dates || {})[`${date}|vast:${s.fixedId}`]);
  return at === null ? null : { at, hard: true, reason: 'deze_keer' };
};

// Een dag waarvan de atleet het dagdeel wijzigt, volgt weer dat dagdeel.
function forgetDate(own, date) {
  const keep = Object.entries((own || {}).dates || {}).filter(([k]) => !k.startsWith(date + '|') || k.includes('|vast:'));
  return keep.length === Object.keys((own || {}).dates || {}).length ? own : { ...own, dates: Object.fromEntries(keep) };
}

// Wat een gekozen tijd met de rest van de dag doet: welke trainingen meeschuiven, en waar
// het niet past omdat beide tijden vaststaan. before en after: dezelfde dag, zelfde volgorde.
function dayEffect(before, after, index) {
  const chosen = after[index], open = s => s && !s.unplanned && !s.missed && toMin(s.startTime) !== null;
  const item = s => ({ sport: sportOf(s), minutes: minutesOf(s), at: toMin(s.startTime) });
  const moved = [], clashes = [];
  after.forEach((s, i) => {
    if (i === index || !open(s) || !open(chosen)) return;
    if (s.startTime !== (before[i] || {}).startTime) moved.push({ index: i, from: (before[i] || {}).startTime || null, to: s.startTime });
    const a = item(chosen), b = item(s);
    if (!apart(a, a.at, b)) clashes.push({ index: i, kind: 'overlap' });
    else if (needsGap(a, b) && Math.abs(a.at - b.at) < GAP_MIN) clashes.push({ index: i, kind: 'zes_uur', minutes: Math.abs(a.at - b.at) });
  });
  return { moved, clashes };
}

// ── Eén dag plaatsen ─────────────────────────────────────────────────────────
// Gewenste tijd van een dagdeel, een eigen kloktijd of niets.
function wish(date, time, minutes, times) {
  const kind = dayKind(date), part = PART_TIMES.indexOf(time);
  if (toMin(time) !== null && part < 0) return { at: toMin(time), hard: true, reason: 'eigen' };
  const at = toMin(times[kind][part < 0 ? times.usual[kind] : part]);
  const start = Math.max(Math.min(at, EARLIEST), Math.min(at, LATEST_END - minutes));
  return { at: start, hard: false, open: part < 0, reason: start !== at ? 'ruimte' : part < 0 ? 'gewoon' : 'dagdeel' };
}

const isStrength = x => x.sport === 'strength';
const isEndurance = x => x.sport === 'cycling' || x.sport === 'running';
const needsGap = (a, b) => (isStrength(a) && isEndurance(b)) || (isEndurance(a) && isStrength(b));
const apart = (a, t, b) => t >= b.at + b.minutes || t + a.minutes <= b.at;

// items: [{ sport, minutes, at, hard, first, open, reason }] → dezelfde items met definitieve
// at en reason. Een eigen kloktijd (hard) schuift nooit; daarna vaste sessies zonder tijd
// (first), dan de rest. Wie niet past gaat naar het dichtstbijzijnde kwartier dat wel past.
// strengthLeads: wie bij gelijke tijd het eerst zijn plek krijgt; strengthFirst: kracht is het hoofddoel.
function arrange(items, strengthLeads, strengthFirst) {
  const placed = [];
  const order = items.map((x, i) => ({ ...x, i })).sort((a, b) => (b.hard ? 1 : 0) - (a.hard ? 1 : 0) || (b.first ? 1 : 0) - (a.first ? 1 : 0)
    || a.at - b.at || (isStrength(a) !== isStrength(b) ? (isStrength(a) === strengthLeads ? -1 : 1) : a.i - b.i));
  let moved = 0, tight = 0;
  for (const x of order) {
    const free = t => placed.every(p => apart(x, t, p));
    const spaced = t => free(t) && placed.every(p => !needsGap(x, p) || Math.abs(t - p.at) >= GAP_MIN);
    if (!x.hard && !spaced(x.at)) {
      const nearest = ok => {
        let best = null;
        for (let t = EARLIEST; t + x.minutes <= LATEST_END; t += STEP) if (ok(t) && (best === null || Math.abs(t - x.at) < Math.abs(best - x.at))) best = t;
        return best;
      };
      const reason = free(x.at) ? 'zes_uur' : placed.some(p => needsGap(x, p) && !apart(x, x.at, p)) ? 'zes_uur' : 'ruimte';
      let at = nearest(spaced);
      const full = at === null;
      if (full) { tight++; at = nearest(free); }
      // Een overvolle dag: achter de laatste training, liever laat dan dubbel.
      if (at === null) at = Math.min(Math.max(...placed.map(p => p.at + p.minutes)), 23 * 60 + 45);
      moved += Math.abs(at - x.at);
      if (at !== x.at) Object.assign(x, { at, reason: full ? 'ruimte' : reason });
    }
    placed.push(x);
  }
  // canon:INT-05: zonder gekozen dagdeel hoort het hoofddoel eerst op de dag.
  const wrong = placed.filter(isStrength).reduce((n, s) => n + placed.filter(e => isEndurance(e) && s.open && e.open && (s.at < e.at) !== strengthFirst).length, 0);
  return { placed: placed.sort((a, b) => a.i - b.i), cost: tight * 1e6 + wrong * 1e4 + moved };
}

function placeDay(items, strengthFirst = false) {
  const [a, b] = [strengthFirst, !strengthFirst].map(leads => arrange(items, leads, strengthFirst));
  return (b.cost < a.cost ? b : a).placed;
}

// ── Trainingen ───────────────────────────────────────────────────────────────
const isDone = s => s.completionScore !== undefined || s.matchedActivityId != null || !!s.missed;
// 'custom' (zwemmen, yoga) is geen kracht en geen duur: alleen niet overlappen.
const sportOf = s => (s.type === 'custom' ? 'other' : sessionModality(s));

// Trainingen van één dag bij hun tijdvak: elk een eigen vak, het langste eerst, zoals de
// planner ze verdeelt; alleen als er geen vrij vak meer is samen in hetzelfde.
function matchSlots(sessions, slots) {
  const used = new Set(), out = new Map();
  const rank = s => ({ strength: 0, running: 1 })[sportOf(s)] ?? 2;
  for (const s of [...sessions].sort((a, b) => rank(a) - rank(b))) {
    const time = s.timeOfDay || null;
    const hit = slots.filter(x => (x.modalities || []).includes(sportOf(s)))
      .sort((a, b) => ((b.time_of_day || null) === time && time ? 1 : 0) - ((a.time_of_day || null) === time && time ? 1 : 0)
        || used.has(a) - used.has(b) || b.minutes - a.minutes)[0];
    if (hit) { used.add(hit); out.set(s, hit); }
  }
  return out;
}

const minutesOf = s => Number(s.duration) || DEFAULT_MINUTES;

function dayWithTimes(date, sessions, slots, times, strengthFirst, own) {
  const plan = planned(sessions);
  if (!plan.length) return sessions;
  const slotOf = matchSlots(plan.filter(s => s.source !== 'fixed'), slots || []);
  const rank = numbered(plan);
  const items = plan.map(s => {
    const minutes = minutesOf(s), base = { sport: sportOf(s), minutes, first: s.source === 'fixed' };
    if (isDone(s) && toMin(s.startTime) !== null) return { ...base, at: toMin(s.startTime), hard: true, reason: s.startReason };
    const chosen = s.source === 'fixed' ? ownFixed(own, date, s) : ownWish(own, date, base.sport, rank.get(s), slots);
    if (chosen) return { ...base, ...chosen };
    if (s.source === 'fixed' && toMin(s.timeOfDay) !== null) return { ...base, at: toMin(s.timeOfDay), hard: true, reason: 'vast' };
    return { ...base, ...wish(date, s.timeOfDay || (slotOf.get(s) || {}).time_of_day || null, minutes, times) };
  });
  const placed = new Map(placeDay(items, strengthFirst).map((x, i) => [plan[i], x]));
  return sessions.map(s => {
    const x = placed.get(s);
    if (!x || (s.startTime === toHm(x.at) && s.startReason === x.reason)) return s;
    return { ...s, startTime: toHm(x.at), startReason: x.reason };
  });
}

// Begintijden voor alle dagen vanaf `from` tot en met `until`.
//   slotsOn(datum) → tijdvakken; times: settings.dayTimes; strengthFirst(maandag) → bool;
//   own: settings.ownTimes
// → het weekplan; hetzelfde object als er niets verandert.
function withStartTimes(weekPlan, { slotsOn, times, own = null, from, until = '9999', strengthFirst = () => false }) {
  let out = weekPlan || {};
  for (const [date, list] of Object.entries(weekPlan || {})) {
    if (date < from || date > until || !Array.isArray(list) || !list.length) continue;
    const next = dayWithTimes(date, list, slotsOn(date), times || DEFAULT_DAY_TIMES, strengthFirst(mondayOf(date)), own);
    if (next.some((s, i) => s !== list[i])) {
      if (out === weekPlan) out = { ...weekPlan };
      out[date] = next;
    }
  }
  return out;
}

// Tijdvakken met start_time, vóór het plannen: zo rekent de planner met dezelfde tijden
// en dezelfde zes uur als waarop de trainingen straks staan. existing: trainingen die al
// vaststaan, met startTime.
function slotsWithStart(slots, existing, times, strengthFirst = false, own = null) {
  const byDate = new Map();
  for (const s of slots || []) byDate.set(s.slot_date, [...(byDate.get(s.slot_date) || []), s]);
  const start = new Map();
  for (const [date, list] of byDate) {
    const fixed = ((existing || {})[date] || []).filter(s => s && !s.unplanned && toMin(s.startTime) !== null)
      .map(s => ({ sport: sportOf(s), minutes: minutesOf(s), at: toMin(s.startTime), hard: true }));
    const taken = new Set(fixed.map(x => x.sport)), used = new Set();
    const items = list.map(s => {
      const mods = s.modalities || [], minutes = Number(s.minutes) || DEFAULT_MINUTES;
      // Een eigen tijd geldt voor het eerste tijdvak van die sport.
      const chosen = mods.filter(m => !taken.has(m) && !used.has(m)).map(m => [m, ownWish(own, date, m, 1, list)]).find(x => x[1]);
      if (chosen) used.add(chosen[0]);
      return { slot: s, sport: mods.find(m => m !== 'strength') || 'strength', minutes, busy: mods.every(m => taken.has(m)),
        ...chosen?.[1] || wish(date, s.time_of_day || null, minutes, times || DEFAULT_DAY_TIMES) };
    });
    for (const x of items) start.set(x.slot, x.at);
    const open = items.filter(x => !x.busy);
    placeDay([...fixed, ...open], strengthFirst).forEach(x => { if (x.slot) start.set(x.slot, x.at); });
  }
  return (slots || []).map(s => ({ ...s, start_time: toHm(start.get(s)) }));
}

module.exports = { DEFAULT_DAY_TIMES, chooseTime, forgetDate, dayEffect, deriveDayTimes, parseDayTimes, withStartTimes, slotsWithStart };
