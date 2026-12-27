'use strict';
// planAdjust.js — Het plan tot het doel bijsturen (canon:PLA-04 tot en met canon:PLA-09).
// Puur: geen I/O, geen eigen klok, geen AI. server.js levert de gegevens, roept de
// planner aan voor een week die opnieuw gepland moet worden en bewaart de uitkomst
// (goal_plans). Elke wijziging komt terug als { regel, reden, days: { datum: { voor, na } } },
// zodat hij uit te leggen en terug te zetten is.

const engine = require('./engine');
const planner = require('./planner');
const { addDaysISO } = require('./planOverview');
const { name: sessionName } = require('./public/js/session-name.js');
const {
  FIXED_HARD_MIN_IF, FIXED_HARD_MIN_IF_RUNNING, MIN_HOURS_BETWEEN_HIT,
  PLAN_FIXED_WEEKS, POOR_RECOVERY_DAYS, POOR_RECOVERY_WINDOW_DAYS, RUN_QUALITY_LONG_GAP_DAYS,
} = require('./canonConstants.generated');

const { getMondayOf, isHardSession, isReplaceableSession, sessionModality } = planner;

const VERSION = 1;
const KEEP_CHANGES = 60;
const KEEP_HANDLED_DAYS = 42;
const STALE_COPY_HOURS = 48;    // zo lang herkennen we een oude kopie van het weekplan
const EXTRA_MIN_MINUTES = 20;   // keuze: korter telt niet als extra harde training

const DAY = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
const MONTH = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
const dayName = iso => DAY[new Date(iso + 'T12:00:00Z').getUTCDay()];
const dateName = iso => `${Number(iso.slice(8, 10))} ${MONTH[Number(iso.slice(5, 7)) - 1]}`;
const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const isOpen = s => !!s && s.completionScore === undefined && s.matchedActivityId == null && !s.missed && !s.unplanned;
const SPORT = { cycling: 'rit', running: 'loop' };
const label = s => (s.title ? sessionName(s) : SPORT[sessionModality(s)] || 'training');

// ── Vergelijken ──────────────────────────────────────────────────────────────
// Velden die elke opslag opnieuw afleidt, zeggen niets over een wijziging. Sleutels
// op volgorde: Postgres geeft jsonb in een andere volgorde terug.
const DERIVED = new Set(['tss', 'duur_min', 'startTime', 'startReason']);
const canonical = v => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).filter(k => v[k] !== undefined && !DERIVED.has(k)).sort().map(k => [k, canonical(v[k])])) : v);
const contentOf = day => JSON.stringify(canonical(day && day.length ? day : null));
const same = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const sameDay = (a, b) => contentOf(a) === contentOf(b);

function diffDays(before, after, from, until = '9999') {
  const out = {};
  for (const d of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
    if (d < from || d > until || sameDay((before || {})[d], (after || {})[d])) continue;
    out[d] = { voor: (before || {})[d] || null, na: (after || {})[d] || null };
  }
  return out;
}

// ── Sessies bouwen ───────────────────────────────────────────────────────────
// Rustige versie van een sessie: zelfde dag, tijd en duur.
function easyVersion(s, date, { ftp = null, thresholdPace = null }) {
  const minutes = Math.round(Number(s.duration) || 0);
  const built = s.type === 'running' ? planner.buildRunSession(date, 'recovery', 1e6, minutes, thresholdPace)
    : planner.buildSession(date, 'endurance', 1e6, minutes, ftp);
  return { ...built, ...(s.timeOfDay ? { timeOfDay: s.timeOfDay } : {}) };
}

// canon:PLA-08: andere drempel, zelfde training. Alleen doelwaarden die precies uit de
// oude drempel volgen veranderen; wat iemand zelf invulde blijft staan.
function retargetSession(s, before, after) {
  if (!isOpen(s) || !Array.isArray(s.blokken)) return s;
  const run = s.type === 'running';
  if (!run && s.type !== 'cycling') return s;
  const indoor = !run && s.omgeving === 'binnen';
  const [a, b] = [before, after].map(t => (run ? t.thresholdPace : indoor && t.ftpIndoor ? t.ftpIndoor : t.ftp) || null);
  if (!b || a === b) return s;
  const table = run ? planner.runPaceZones : planner.zoneWatts;
  const [from, to] = [table(a), table(b)];
  const [lo, hi] = run ? ['paceMinSec', 'paceMaxSec'] : ['wattMin', 'wattMax'];
  const own = s.source === 'planner' && !s.pinned;
  let changed = false;
  const convert = x => {
    if (!x || !(lo in x || hi in x)) return x;
    const now = [x[lo] ?? null, x[hi] ?? null];
    const key = [x.zone, ...Object.keys(from)].find(z => from[z] && from[z][0] === now[0] && from[z][1] === now[1]);
    let next = null;
    if (key) next = to[key];
    else if (own && a) next = now.map(v => (v == null ? null : Math.round(v * b / a)));
    if (!next || (next[0] === now[0] && next[1] === now[1])) return x;
    changed = true;
    const out = { ...x, [lo]: next[0], [hi]: next[1] };
    if (!a && out.opGevoel) { delete out.opGevoel; if (/^Op gevoel/.test(out.structuur || '')) delete out.structuur; }
    return out;
  };
  const blokken = s.blokken.map(x => {
    const out = convert(x);
    const rest = out && out.herstelBlok ? convert(out.herstelBlok) : null;
    return rest && rest !== out.herstelBlok ? { ...out, herstelBlok: rest } : out;
  });
  if (!changed) return s;
  const out = { ...s, blokken };
  if (run && s.title) {
    const [old, neu] = [planner.runSessionTitle(s.sessionType, s.blokken), planner.runSessionTitle(s.sessionType, blokken)];
    // Titels noemen het tempo, soms met iets ervoor of erachter.
    const pace = t => (/\d+:\d{2}-\d+:\d{2}\/km/.exec(t) || [])[0];
    out.title = pace(old) && pace(neu) ? s.title.replace(pace(old), pace(neu)) : s.title;
  }
  return out;
}

function retargetPlan(weekPlan, before, after, today) {
  const out = { ...(weekPlan || {}) };
  for (const [date, list] of Object.entries(out)) {
    if (date < today || !Array.isArray(list)) continue;
    const next = list.map(s => retargetSession(s, before, after));
    if (next.some((s, i) => s !== list[i])) out[date] = next;
  }
  return out;
}

// ── Eigen keuzes (canon:PLA-07) ──────────────────────────────────────────────
// Vergelijkt het weekplan voor en na een wijziging door de atleet. Een plannersessie
// die er anders uitziet, wordt vastgezet (pinned); een weggehaalde training onthoudt
// het plan, zodat bijsturen hem niet terugzet. autoWrites: dagen die het plan kort
// geleden zelf schreef. Stuurt de pagina daarvan nog de oude versie mee, dan blijft
// de nieuwe staan.
function ownChoices({ before, after, today, autoWrites = [] }) {
  const weekPlan = { ...(after || {}) };
  const removed = [], added = [];
  const dayOf = (plan, d) => (Array.isArray((plan || {})[d]) ? plan[d] : []);
  // Een oude kopie kent geen enkele dag in de nieuwe vorm. Staat een deel er wel, dan
  // heeft de atleet de andere dagen zelf gewijzigd. Was er maar één dag en was die
  // leeg, dan is leegmaken een eigen keuze.
  const isStale = write => {
    const days = Object.keys(write.days).filter(d => d >= today && sameDay(dayOf(before, d), write.days[d].na) && !sameDay(write.days[d].voor, write.days[d].na));
    return !days.some(d => sameDay(dayOf(after, d), write.days[d].na)) && !(days.length === 1 && !(write.days[days[0]].voor || []).length);
  };
  for (const d of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
    if (d < today) continue;
    const old = (before || {})[d] || [], now = Array.isArray(weekPlan[d]) ? weekPlan[d] : [];
    if (sameDay(old, now)) continue;
    const write = [...autoWrites].reverse().find(w => w.days[d]);
    if (write && sameDay(write.days[d].voor, now) && sameDay(write.days[d].na, old) && isStale(write)) {
      if (old.length) weekPlan[d] = old; else delete weekPlan[d];
      continue;
    }
    const known = new Set(old.map(s => contentOf([s])));
    weekPlan[d] = now.map(s => (s && s.source === 'planner' && isOpen(s) && !s.pinned && !known.has(contentOf([s])) ? { ...s, pinned: true } : s));
    if (!weekPlan[d].length) delete weekPlan[d];
    for (const sport of ['cycling', 'running', 'strength']) {
      const count = list => list.filter(s => sessionModality(s) === sport && !s.unplanned).length;
      if (count(now) < count(old)) removed.push({ date: d, sport });
      else if (count(now) > count(old)) added.push({ date: d, sport });
    }
  }
  return { weekPlan, removed, added };
}

const mergeRemoved = (list, { removed = [], added = [] }, today) => {
  const key = r => r.date + '|' + r.sport;
  const back = new Set(added.map(key));
  return [...new Map([...(list || []), ...removed].filter(r => r.date >= today && !back.has(key(r))).map(r => [key(r), r])).values()];
};

// Tijdvakken zonder de sport die de atleet die dag weghaalde.
function withoutRemoved(slots, removed) {
  const off = new Set((removed || []).map(r => r.date + '|' + r.sport));
  if (!off.size) return slots;
  return slots.map(s => ({ ...s, modalities: (s.modalities || []).filter(m => !off.has(s.slot_date + '|' + m)) })).filter(s => s.modalities.length);
}

// ── Gebeurtenissen (canon:PLA-04, canon:PLA-06) ──────────────────────────────
const hardDaysOf = (weekPlan, extra = []) => [...new Set([...extra, ...Object.entries(weekPlan || {}).flatMap(([date, list]) =>
  ((list || []).some(s => isHardSession(s) || (s && !s.missed && s.source === 'fixed' && ['cycling', 'running'].includes(sessionModality(s))
    && planner.fixedRoleOfSession(s, sessionModality(s)).hard)) ? [date] : []))])];

// Echte harde ritten en lopen die niet bij een geplande harde training horen.
// Zelfde maat als de rol van een vaste sessie (canon:PER-27); een belasting die
// alleen op duur is geschat telt niet.
function extraHard({ activities, weekPlan, settings, from, today }) {
  const planned = new Set(Object.values(weekPlan || {}).flatMap(list => (list || []).filter(s => isHardSession(s) && s.matchedActivityId != null).map(s => String(s.matchedActivityId))));
  return (activities || []).flatMap(a => {
    const date = String(a.start_date || '').slice(0, 10), sport = planner.stravaModality(a.type);
    const minutes = (a.moving_time || 0) / 60;
    if (date < from || date > today || !['cycling', 'running'].includes(sport) || planned.has(String(a.id)) || minutes < EXTRA_MIN_MINUTES) return [];
    const { etl, tssSource } = engine.computeETLForActivity(a, settings || {}, engine.ftpForDate(activities, settings || {}, date));
    if (tssSource === 'fallback' || !(etl > 0)) return [];
    return Math.sqrt(etl / (minutes / 60) / 100) >= (sport === 'running' ? FIXED_HARD_MIN_IF_RUNNING : FIXED_HARD_MIN_IF) ? [{ id: String(a.id), date, sport }] : [];
  });
}

// Bijsturen op wat er gebeurd is. input:
//   weekPlan, handled (sleutels die al verwerkt zijn), today, activities, settings,
//   targets { ftp, ftpIndoor, thresholdPace }, minHoursBetweenHit, slotsFor(datum) → tijdvakken,
//   ceilingsFor(weekPlan) → { datum: { maxZone, blocked } }, poor: { reden } of null (slecht herstel vandaag),
//   schedule: weekrijen (week_start, phase, is_deload), dropShort (canon:PLA-06), skipMissed (canon:PLA-05 gaat voor)
// → { weekPlan, changes, handled }
function adjustEvents(input) {
  const { today, activities = [], settings = {}, targets = {}, slotsFor = () => [], ceilingsFor = () => ({}), poor = null, schedule = [], dropShort = false, skipMissed = false } = input;
  const monday = getMondayOf(today), sunday = addDaysISO(monday, 6);
  const last = addDaysISO(monday, 7 * PLAN_FIXED_WEEKS - 1);
  const restDays = (input.minHoursBetweenHit || MIN_HOURS_BETWEEN_HIT) / 24;
  const handled = { ...(input.handled || {}) };
  const changes = [];
  let wp = { ...(input.weekPlan || {}) };

  const free = (s, date) => isOpen(s) && isReplaceableSession(s, date, monday, last, today);
  const ctxOf = s => ({ ftp: s.omgeving === 'binnen' && targets.ftpIndoor ? targets.ftpIndoor : targets.ftp, thresholdPace: targets.thresholdPace });
  const replace = (date, s, next) => { wp = { ...wp, [date]: (wp[date] || []).map(x => (x === s ? next : x)) }; };
  const record = (regel, kind, reden, before) => {
    const days = diffDays(before, wp, today);
    if (Object.keys(days).length) changes.push({ regel, kind, reden, days });
  };
  const eachOpen = (from, until) => Object.keys(wp).filter(d => d >= from && d <= until).sort()
    .flatMap(date => (wp[date] || []).filter(s => free(s, date)).map(s => ({ date, s })));
  const extras = extraHard({ activities, weekPlan: wp, settings, from: addDaysISO(monday, -restDays), today });
  const longestOf = (sport, from) => {
    const week = Object.keys(wp).filter(d => d >= from && d <= addDaysISO(from, 6)).sort()
      .flatMap(date => (wp[date] || []).filter(s => sessionModality(s) === sport && !s.missed && !s.unplanned).map(s => ({ date, s })));
    const max = Math.max(0, ...week.map(x => Number(x.s.duration) || 0));
    return week.filter(x => (Number(x.s.duration) || 0) === max).pop() || null;
  };

  // Mag deze harde sessie op die dag? Rust van canon:PER-23, afstand tot de lange loop
  // (canon:LOP-09), benen (canon:INT-13) en wedstrijden (canon:PER-30), en genoeg tijd.
  const fits = (s, date, ignore) => {
    const sport = sessionModality(s);
    const rest = { ...wp, [date]: (wp[date] || []).filter(x => x !== ignore) };
    if (hardDaysOf(rest, extras.map(e => e.date)).some(d => Math.abs(dayDiff(d, date)) < restDays)) return false;
    const long = longestOf(sport, monday);
    if (sport === 'running' && long && Math.abs(dayDiff(long.date, date)) < RUN_QUALITY_LONG_GAP_DAYS) return false;
    // Op de tijd van de training die plaatsmaakt; het plafond kijkt alleen naar een rit met een tijd.
    const time = ignore && (ignore.startTime || ignore.timeOfDay);
    const c = ceilingsFor(time ? { ...rest, [date]: [{ type: 'cycling', startTime: time }, ...rest[date]] } : rest)[date] || {};
    const zone = planner.HIT_MIN_ZONE[s.sessionType] || 4;
    if (c.blocked || (c.maxZone != null && c.maxZone < zone)) return false;
    const minutes = Math.max(0, ...slotsFor(date).filter(x => (x.modalities || []).includes(sport)).map(x => Number(x.minutes) || 0), Number(ignore && ignore.duration) || 0);
    return minutes >= (Number(s.duration) || 0);
  };
  // Rustige dagen later deze week waar een harde sessie van die sport heen kan; een dag
  // op afstand van de lange sessie eerst.
  const easyDays = (s, after) => {
    const sport = sessionModality(s), long = longestOf(sport, monday);
    return eachOpen(after < today ? today : after, sunday)
      .filter(x => x.date > after && sessionModality(x.s) === sport && !isHardSession(x.s) && !x.s.runWalk && !x.s.rideNovice && (!long || x.s !== long.s) && fits(s, x.date, x.s))
      .sort((a, b) => (long ? (Math.abs(dayDiff(long.date, b.date)) >= restDays) - (Math.abs(dayDiff(long.date, a.date)) >= restDays) : 0) || a.date.localeCompare(b.date));
  };
  const moved = (s, date, target) => {
    const out = { ...s, date };
    for (const k of ['missed', 'timeOfDay', 'startTime', 'startReason', 'execution', 'rpe', 'stravaRpe', 'actualZoneBreakdown', 'actualZoneFetched', 'actualZoneEstimated']) delete out[k];
    return target && target.timeOfDay ? { ...out, timeOfDay: target.timeOfDay } : out;
  };

  // 1. Slecht herstel vandaag (canon:PLA-06): alleen de harde training van vandaag lichter.
  if (poor && !handled['herstel:' + today]) {
    handled['herstel:' + today] = today;
    const before = wp;
    for (const { s } of eachOpen(today, today)) {
      if (!isHardSession(s) || s.recoveryHit) continue;
      const lower = planner.lowerStep(s, today, { lighter: true, ...ctxOf(s) });
      replace(today, s, lower ? lower.session : easyVersion(s, today, ctxOf(s)));
    }
    record('PLA-06', 'lichter', `Je herstel is vandaag laag (${poor.reden}). De harde training van vandaag is lichter; de rest van het plan blijft staan.`, before);
  }

  // 2. Aanhoudend slecht herstel in een herstelweek, taper of wedstrijdweek: de korte
  // prikkel van canon:PER-05 vervalt.
  if (dropShort) {
    const before = wp;
    const soft = new Set(schedule.filter(r => r.is_deload || r.phase === 'taper' || r.phase === 'race_week').map(r => r.week_start));
    for (const { date, s } of eachOpen(today, last)) if (s.recoveryHit && soft.has(getMondayOf(date))) replace(date, s, easyVersion(s, date, ctxOf(s)));
    record('PLA-06', 'prikkel_weg', `Je herstel was ${POOR_RECOVERY_DAYS} dagen laag. De korte harde training in deze rustige week wordt een rustige.`, before);
  }

  // 3. Gemiste harde trainingen van deze week (canon:PLA-04). Een gemiste rustige
  // training vervalt vanzelf: hij blijft als gemist staan en er komt niets bij.
  for (const date of Object.keys(wp).filter(d => d >= monday && d < today).sort()) {
    for (const s of wp[date] || []) {
      if (!s || !s.missed || !isHardSession({ ...s, missed: false }) || !['planner', 'coach'].includes(s.source) || !s.workout) continue;
      const key = `gemist:${date}:${s.sessionType}`;
      if (handled[key]) continue;
      handled[key] = today;
      if (skipMissed || s.recoveryHit) continue;
      const again = moved(s, today, null);
      const target = easyDays(again, addDaysISO(today, -1))[0];
      if (!target) continue; // de volgende keer komt dezelfde stap terug (stap 5)
      const before = wp;
      replace(target.date, target.s, { ...moved(s, target.date, target.s), source: 'planner', aiGenerated: true });
      record('PLA-04', 'gemist', `Je miste ${label(s)} op ${dayName(date)}. Die training neemt de plek in van ${label(target.s)} op ${dayName(target.date)}; de rustige training vervalt.`, before);
    }
  }

  // 4. Extra harde training (canon:PLA-04): de volgende harde schuift op.
  for (const e of extras.filter(x => x.date >= monday)) {
    const key = 'extra:' + e.id;
    if (handled[key]) continue;
    handled[key] = today;
    const next = eachOpen(today, last).find(x => isHardSession(x.s) && x.date >= e.date && dayDiff(e.date, x.date) < restDays);
    if (!next) continue;
    const before = wp;
    const saved = next.s;
    // Eerst de plek vrijmaken, anders houdt de sessie afstand van zichzelf.
    const easy = easyVersion(saved, next.date, ctxOf(saved));
    replace(next.date, saved, easy);
    const target = next.date <= sunday ? easyDays(saved, next.date)[0] : null;
    if (target) {
      const kept = { ...target.s, date: next.date, ...(saved.timeOfDay ? { timeOfDay: saved.timeOfDay } : {}) };
      const room = Math.max(Number(saved.duration) || 0, ...slotsFor(next.date).filter(x => (x.modalities || []).includes(sessionModality(saved))).map(x => Number(x.minutes) || 0));
      replace(next.date, easy, (Number(kept.duration) || 0) <= room ? kept : easy);
      replace(target.date, target.s, moved(saved, target.date, target.s));
      record('PLA-04', 'extra', `Je trainde ${dayName(e.date)} harder dan gepland. ${label(saved)} schuift daarom van ${dayName(next.date)} naar ${dayName(target.date)}.`, before);
    } else record('PLA-04', 'extra', `Je trainde ${dayName(e.date)} harder dan gepland. De training van ${dayName(next.date)} is daarom rustig; ${label(saved)} komt later terug.`, before);
  }

  // 5. De stap van de harde trainingen die nog komen: gemist, deels gehaald of te zwaar
  // betekent dezelfde of een lagere stap (canon:PLA-04, canon:PER-28).
  const REDEN = {
    gemist: x => `Je miste ${label(x.last)} op ${dayName(x.lastDate)}. ${dayName(x.date)[0].toUpperCase() + dayName(x.date).slice(1)} komt daarom dezelfde stap terug.`,
    zwaar: x => `${label(x.last)} van ${dayName(x.lastDate)} voelde zwaarder dan bedoeld. Je herhaalt die stap op ${dayName(x.date)}.`,
    deels: x => `${label(x.last)} van ${dayName(x.lastDate)} lukte voor een deel. Je herhaalt die stap op ${dayName(x.date)}.`,
    niet: x => `${label(x.last)} van ${dayName(x.lastDate)} lukte niet. ${dayName(x.date)[0].toUpperCase() + dayName(x.date).slice(1)} krijgt daarom een stap lager.`,
    overgeslagen: x => `De vorige harde training verviel of was lichter. ${dayName(x.date)[0].toUpperCase() + dayName(x.date).slice(1)} krijgt daarom de stap die nu aan de beurt is.`,
  };
  for (const { date, s } of eachOpen(today, last)) {
    if (!isHardSession(s) || !s.planStep || s.recoveryHit || !(wp[date] || []).includes(s)) continue;
    // Een aangepaste stap van eerder vandaag of deze week niet nog eens verlagen.
    const history = planner.hardSessionHistory(wp, getMondayOf(date), today);
    const lower = planner.lowerStep(s, date, { history, ...ctxOf(s) });
    if (!lower) continue;
    const prev = history.filter(e => !e.hold && e.sessionType === s.sessionType).pop();
    const before = wp;
    replace(date, s, lower.session);
    record('PLA-04', 'stap', REDEN[lower.reden]({ last: prev.session, lastDate: prev.date, date }), before);
  }
  return { weekPlan: wp, changes, handled };
}

// canon:PLA-06: moet de herstelweek eerder beginnen? poorDays: dagen met slecht herstel;
// since: vanaf wanneer ze tellen (na een vervroegde herstelweek opnieuw).
// → null, { week: maandag } of { dropShort: true } als deze of de volgende week al rustig is.
function earlyRecovery({ poorDays = [], since = null, today, rows = [] }) {
  const from = addDaysISO(today, -(POOR_RECOVERY_WINDOW_DAYS - 1));
  if (poorDays.filter(d => d >= from && d <= today && (!since || d >= since)).length < POOR_RECOVERY_DAYS) return null;
  const monday = getMondayOf(today), next = addDaysISO(monday, 7);
  const soft = r => !!r && (r.is_deload || r.phase === 'taper' || r.phase === 'race_week');
  const [a, b] = [monday, next].map(m => rows.find(r => r.week_start === m));
  return soft(a) || soft(b) ? { dropShort: true } : { week: next };
}

// ── Voorstellen (canon:PLA-09) ───────────────────────────────────────────────
// Waarop het plan rust: doelen, vaste week en vaste sessies. Verlopen doelen vallen weg.
const GOAL_FIELDS = ['id', 'date', 'priority', 'sport', ...engine.EVENT_PROFILE_FIELDS];
function planBasis({ goalEvents = [], goals = {}, settings = {}, patterns = [] }) {
  return {
    goalEvents: engine.normalizeGoalEvents(goalEvents),
    goals: { mode: goals.mode || null },
    weekPattern: settings.weekPattern || null,
    patterns: planner.normalizeFixedSessions(patterns),
  };
}
const goalKey = g => JSON.stringify(canonical(Object.fromEntries(GOAL_FIELDS.map(k => [k, g[k] ?? null]))));
const slotsKey = p => JSON.stringify(((p && p.slots) || []).map(s => JSON.stringify(canonical(s))).sort());
const fixedKey = list => JSON.stringify((list || []).map(({ skipDates, ...f }) => JSON.stringify(canonical(f))).sort());

function basisChanges(accepted, current, today) {
  const out = [];
  const future = b => (b.goalEvents || []).filter(g => g.date >= today);
  const [old, now] = [future(accepted), future(current)];
  const sameGoals = JSON.stringify(old.map(goalKey).sort()) === JSON.stringify(now.map(goalKey).sort());
  const name = g => (g.name || 'een doel');
  if (!sameGoals || (accepted.goals || {}).mode !== (current.goals || {}).mode) {
    const parts = [];
    for (const g of now) {
      const was = old.find(x => x.id != null && String(x.id) === String(g.id));
      if (!was) parts.push(`${name(g)} op ${dateName(g.date)} is nieuw`);
      else if (was.date !== g.date) parts.push(`${name(g)} gaat van ${dateName(was.date)} naar ${dateName(g.date)}`);
      else if (goalKey(was) !== goalKey(g)) parts.push(`${name(g)} op ${dateName(g.date)} is gewijzigd`);
    }
    for (const g of old) if (!now.some(x => String(x.id) === String(g.id))) parts.push(`${name(g)} op ${dateName(g.date)} is weg`);
    if (!parts.length) parts.push('je trainingsdoel is gewijzigd');
    out.push({ kind: 'doel', reden: `Je doelen zijn veranderd: ${parts.join(', ')}.` });
  }
  if (slotsKey(accepted.weekPattern) !== slotsKey(current.weekPattern) || fixedKey(accepted.patterns) !== fixedKey(current.patterns)) {
    out.push({ kind: 'vaste_week', reden: 'Je vaste week is veranderd. De trainingen verschuiven naar je nieuwe dagen; de stappen blijven gelijk.' });
  }
  return out;
}

const PRESET = { '5k': '5 km', '10k': '10 km', half_marathon: 'halve marathon', marathon: 'marathon' };
const warningKey = w => [w.kind, w.date, w.name || ''].join('|');
const CHOICES = [
  { id: 'toepassen', label: 'Pas het plan aan', gevolg: 'Het plan wordt vanaf vandaag opnieuw opgebouwd. Gedane trainingen en je eigen keuzes blijven staan.' },
  { id: 'houden', label: 'Houd het oude plan', gevolg: 'Er verandert niets.' },
];
// Voorstellen die nu open horen te staan. stand: { accepted, current (planBasis), warnings
// (goalWarnings), knownWarnings, gap (planWeek.trainingGap), today }
function wantedProposals({ accepted, current, warnings = [], knownWarnings = [], gap = null, today }) {
  const out = [];
  const changed = basisChanges(accepted, current, today);
  if (changed.length) {
    out.push({ kind: changed[0].kind, reden: changed.map(c => c.reden).join(' '), options: CHOICES,
      key: 'basis:' + JSON.stringify([current.goalEvents.filter(g => g.date >= today).map(goalKey).sort(), current.goals.mode, slotsKey(current.weekPattern), fixedKey(current.patterns)]) });
  }
  if (gap && gap.long) {
    out.push({ kind: 'herstart', key: 'herstart:' + gap.from, options: CHOICES,
      reden: `Je trainde ${gap.days} dagen niet. Opnieuw opbouwen begint korter en rustiger dan waar je gebleven was.` });
  }
  for (const w of warnings.filter(x => /_goal_tight$/.test(x.kind) && !knownWarnings.includes(warningKey(x)))) {
    const later = (w.options || []).find(o => o.kind === 'later'), shorter = (w.options || []).find(o => o.kind === 'shorter');
    const date = later ? later.date : addDaysISO(w.date, 7 * (w.weeksNeeded - w.weeksLeft));
    out.push({ kind: 'doel_in_gevaar', key: 'gevaar:' + warningKey(w), doel: { date: w.date, name: w.name, sport: w.kind.startsWith('run') ? 'running' : 'cycling' },
      reden: `${w.name || 'Je doel'} op ${dateName(w.date)} is krap: goed opbouwen kost ${w.weeksNeeded} weken en je hebt er ${w.weeksLeft}.`,
      options: [
        { id: 'later', label: `Kies ${dateName(date)}`, date, gevolg: 'Het doel schuift op en het plan bouwt rustig door.' },
        ...(shorter ? [{ id: 'korter', label: `Kies de ${PRESET[shorter.preset] || shorter.preset}`, preset: shorter.preset, gevolg: 'De datum blijft staan, de afstand wordt korter.' }] : []),
        { id: 'doorgaan', label: 'Ga toch door', gevolg: 'Datum en afstand blijven staan. De groeiregels blijven gelden, dus je staat minder voorbereid aan de start.' },
      ] });
  }
  return out;
}

// Zet de open voorstellen gelijk met wat er nu speelt: wat niet meer speelt vervalt, wat
// al beslist is komt niet terug.
function syncProposals(list, wanted, nowMs) {
  const out = (list || []).map(p => (p.status === 'open' && !wanted.some(w => w.key === p.key) ? { ...p, status: 'vervallen' } : p));
  const fresh = wanted.filter(w => !out.some(p => p.key === w.key && p.status !== 'vervallen'))
    .map((w, i) => ({ id: `v${nowMs.toString(36)}${i}`, at: new Date(nowMs).toISOString(), regel: 'PLA-09', status: 'open', ...w }));
  return { proposals: [...out.filter(p => p.status !== 'vervallen').slice(-KEEP_CHANGES), ...fresh], fresh };
}

// ── Bewaren en terugzetten ───────────────────────────────────────────────────
function addChanges(doc, changes, nowMs) {
  const at = new Date(nowMs).toISOString();
  const rows = changes.map((c, i) => ({ id: `w${nowMs.toString(36)}${(doc.changes || []).length + i}`, at, status: 'actief', ...c }));
  return { ...doc, changes: [...(doc.changes || []), ...rows].slice(-KEEP_CHANGES) };
}
// Wat het plan zelf net schreef, om een oude kopie van de pagina te herkennen.
function noteAutoWrite(doc, days, nowMs) {
  const since = new Date(nowMs - STALE_COPY_HOURS * 36e5).toISOString();
  const kept = (doc.autoWrites || []).filter(w => w.at >= since);
  return { ...doc, autoWrites: Object.keys(days).length ? [...kept, { at: new Date(nowMs).toISOString(), days }] : kept };
}
const pruneHandled = (handled, today) => Object.fromEntries(Object.entries(handled || {}).filter(([, d]) => d >= addDaysISO(today, -KEEP_HANDLED_DAYS)));

// Kan deze wijziging nog terug? Alleen dagen vanaf vandaag, en alleen als ze nog
// precies zo zijn als na de wijziging.
function undoState(change, weekPlan, today) {
  if (!change || change.status !== 'actief') return { ok: false, reden: 'Deze wijziging is al teruggezet.' };
  const dates = Object.keys(change.days).filter(d => d >= today).sort();
  if (!dates.length && !(change.herstelweek && change.herstelweek > today)) return { ok: false, reden: 'Deze dagen zijn voorbij.' };
  const moved = dates.find(d => !sameDay((weekPlan || {})[d], change.days[d].na));
  // Een geschoven training staat op twee dagen: is er een voorbij, dan zou terugzetten
  // hem laten verdwijnen of dubbel neerzetten.
  if (change.kind === 'extra' && Object.keys(change.days).some(d => d < today)) return { ok: false, reden: 'Een van deze dagen is al voorbij.' };
  return moved ? { ok: false, reden: `${dayName(moved)} ${dateName(moved)} is daarna nog veranderd.` } : { ok: true, dates };
}
// Teruggezette trainingen zijn een eigen keuze: het plan verandert ze niet opnieuw.
function undoChange(change, weekPlan, today) {
  const state = undoState(change, weekPlan, today);
  if (!state.ok) return { error: state.reden };
  const out = { ...(weekPlan || {}) };
  for (const d of state.dates) {
    const list = (change.days[d].voor || []).map(s => (s && s.source === 'planner' && isOpen(s) && change.regel !== 'PLA-08' ? { ...s, pinned: true } : s));
    if (list.length) out[d] = list; else delete out[d];
  }
  return { weekPlan: out };
}

module.exports = {
  VERSION, adjustEvents, addChanges, basisChanges, diffDays, earlyRecovery, easyVersion, extraHard, mergeRemoved, noteAutoWrite,
  ownChoices, planBasis, pruneHandled, retargetPlan, retargetSession, same, sameDay, syncProposals, undoChange, undoState,
  wantedProposals, warningKey, withoutRemoved, isOpen,
};
