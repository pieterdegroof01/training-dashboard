'use strict';
// Opvraagtools en vaste kern voor het coachgesprek (M6f).
// Pure functies: data komt van de aanroeper (DB via loadCoachContext), geen
// I/O, geen Hevy-API en geen eigen klok. Elk resultaat bevat alleen opgeslagen
// waarden of uitkomsten van engine.js (computeWorkoutStrengthSummary,
// computeSleepMetrics, summarizeNutrition), compact en met een rijlimiet.

const engine = require('./engine');
const { addDaysISO } = require('./planOverview');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CORE_WEEKS = 4;            // oefeningen uit de laatste 4 weken
const CORE_SESSIONS = 2;         // per oefening de laatste 2 sessies
const CORE_MAX_EXERCISES = 20;
const CORE_SLEEP_DAYS = 7;
const CORE_SESSION_DAYS = 7;     // sessies met kloktijden in de vaste kern
const MAX_EXERCISE_WEEKS = 26;
const MAX_EXERCISE_SESSIONS = 40;
const MAX_ACTIVITIES = 40;
const MAX_RANGE_DAYS = 92;
const MAX_SLEEP_DAYS = 92;
const MAX_FOOD_DAYS = 92;
const MAX_ROUNDS = 4;

const LIT_CHUNK = 12000;   // tekens per deel van haal_literatuur

const READ_TOOLS = [
  {
    name: 'haal_krachtoefening',
    description: 'Haal de geschiedenis van één krachtoefening uit Hevy op: per sessie de werksets (gewicht, reps, RPE, settype) en het e1RM van de engine. ' +
      'Gebruik de oefeningnaam zoals die in de context staat; een deel van de naam mag ook.',
    input_schema: {
      type: 'object',
      properties: {
        oefening: { type: 'string', description: 'Naam van de oefening, bijv. "Incline Chest Press".' },
        weken: { type: 'integer', minimum: 1, maximum: MAX_EXERCISE_WEEKS, description: 'Aantal weken terug vanaf vandaag (max ' + MAX_EXERCISE_WEEKS + ').' },
      },
      required: ['oefening'],
    },
  },
  {
    name: 'haal_activiteiten',
    description: 'Haal activiteiten in een periode op met de berekende waarden van de engine (duur, afstand, vermogen, hartslag, zone, IF, belasting). ' +
      'Krachtsessies komen uit Hevy (werksets, tonnage, gem. RPE). start en eind zijn lokale kloktijden, op volgorde per dag. Maximaal ' + MAX_RANGE_DAYS + ' dagen per aanroep.',
    input_schema: {
      type: 'object',
      properties: {
        van: { type: 'string', description: 'YYYY-MM-DD' },
        tot: { type: 'string', description: 'YYYY-MM-DD (tot en met)' },
        sport: { type: 'string', enum: ['alle', 'fiets', 'loop', 'kracht', 'overig'] },
      },
      required: ['van', 'tot'],
    },
  },
  {
    name: 'haal_slaap',
    description: 'Haal geregistreerde nachten (uren, kwaliteit 1-5) in een periode op, plus de slaapsamenvatting van de engine op de laatste dag (behoefte, schuld, nachtscore).',
    input_schema: {
      type: 'object',
      properties: { van: { type: 'string', description: 'YYYY-MM-DD' }, tot: { type: 'string', description: 'YYYY-MM-DD (tot en met)' } },
      required: ['van', 'tot'],
    },
  },
  {
    name: 'haal_voeding',
    description: 'Haal gelogde voeding per dag (kcal, eiwit, koolhydraten, vet) in een periode op, plus het gemiddelde per gelogde dag van de engine.',
    input_schema: {
      type: 'object',
      properties: { van: { type: 'string', description: 'YYYY-MM-DD' }, tot: { type: 'string', description: 'YYYY-MM-DD (tot en met)' } },
      required: ['van', 'tot'],
    },
  },
  {
    name: 'haal_literatuur',
    description: 'Haal de inhoud op van een stuk eigen literatuur van de atleet (titels staan in het coachprofiel onder Achtergrond). ' +
      'Lange stukken komen in delen van ' + LIT_CHUNK + ' tekens; vraag met deel een volgend deel op.',
    input_schema: {
      type: 'object',
      properties: {
        titel: { type: 'string', description: 'Titel zoals in het profiel; een deel van de titel mag ook.' },
        deel: { type: 'integer', minimum: 1, description: 'Welk deel (standaard 1).' },
      },
      required: ['titel'],
    },
  },
];
const READ_TOOL_NAMES = new Set(READ_TOOLS.map(t => t.name));

const isoOf = v => String(v || '').slice(0, 10);
const r1 = v => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : null);

// Kloktijden (lokaal, Europe/Amsterdam) zodat de coach volgorde en tussentijd
// van sessies op één dag ziet (kracht vóór duur, minimaal 6 uur ertussen).
// Wandklok-ms = lokale datum + tijd gecodeerd als UTC, zodat verschillen in
// minuten kloppen en datum/tijd met getUTC* af te lezen zijn.
const TZ = 'Europe/Amsterdam';
const WALL_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function wallFromUtc(iso) {
  const d = new Date(iso);
  if (!iso || isNaN(d)) return null;
  const p = Object.fromEntries(WALL_FMT.formatToParts(d).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
}
// Strava: start_date_local is al lokale wandklok (met een Z erachter).
function stravaWindow(a) {
  let start = Date.parse(a?.start_date_local || '');
  if (!Number.isFinite(start)) start = wallFromUtc(a?.start_date);
  if (!Number.isFinite(start)) return null;
  const sec = Number(a.elapsed_time) || Number(a.moving_time) || 0;
  return { start, end: start + sec * 1000 };
}
// Hevy: start_time/end_time zijn UTC.
function hevyWindow(w) {
  const start = wallFromUtc(w?.start_time);
  if (!Number.isFinite(start)) return null;
  const end = wallFromUtc(w.end_time);
  return { start, end: Number.isFinite(end) && end >= start ? end : start };
}
const hhmm = ms => new Date(ms).toISOString().slice(11, 16);
const wallDate = ms => new Date(ms).toISOString().slice(0, 10);
function clockFields(win) {
  return win ? { start: hhmm(win.start), eind: hhmm(win.end) } : {};
}

// Werksets van één oefening in één workout, via engine.computeWorkoutStrengthSummary.
function exerciseSessions(hevyWorkouts, matchFn, fromISO, toISO) {
  const out = [];
  for (const w of hevyWorkouts || []) {
    const date = isoOf(w?.start_time);
    if (!DATE_RE.test(date) || date < fromISO || date > toISO) continue;
    const hits = (w.exercises || []).filter(ex => matchFn(String(ex?.title || '')));
    if (!hits.length) continue;
    const sum = engine.computeWorkoutStrengthSummary({ ...w, exercises: hits });
    for (const ex of sum.perExercise) {
      if (!ex.sets.length) continue;
      out.push({
        datum: date, workout: w.title || null, oefening: ex.name,
        sets: ex.sets.map(s => ({ kg: s.weight, reps: s.reps, rpe: s.rpe, type: s.type })),
        e1rm: ex.bestE1rm,
      });
    }
  }
  return out.sort((a, b) => a.datum.localeCompare(b.datum));
}

// Vaste kern: per oefening uit de laatste 4 weken de werksets van de laatste 2 sessies.
function strengthCore(hevyWorkouts, todayISO) {
  const from = addDaysISO(todayISO, -(CORE_WEEKS * 7 - 1));
  const names = new Map();
  for (const w of hevyWorkouts || []) {
    const date = isoOf(w?.start_time);
    if (date < from || date > todayISO) continue;
    for (const ex of w.exercises || []) {
      const t = String(ex?.title || '').trim();
      if (t && (!names.has(t) || names.get(t) < date)) names.set(t, date);
    }
  }
  const recent = [...names.entries()].sort((a, b) => b[1].localeCompare(a[1]) || a[0].localeCompare(b[0]))
    .slice(0, CORE_MAX_EXERCISES).map(([n]) => n);
  return recent.map(name => {
    const sessions = exerciseSessions(hevyWorkouts, t => t.trim() === name, '0000-01-01', todayISO).slice(-CORE_SESSIONS);
    return { oefening: name, sessies: sessions.map(({ oefening, ...s }) => s) };
  }).filter(x => x.sessies.length);
}

// Vaste kern slaap: nachten van de laatste 7 dagen + engine-samenvatting uit computeFullState.
function sleepCore(sleepMap, sleepMetrics, todayISO) {
  const nights = [];
  for (let i = CORE_SLEEP_DAYS - 1; i >= 0; i--) {
    const d = addDaysISO(todayISO, -i);
    const n = sleepMap?.[d];
    if (n && n.hours != null) nights.push({ datum: d, uren: r1(n.hours), kwaliteit: n.quality ?? null });
  }
  return { nachten: nights, engine: sleepSummary(sleepMetrics) };
}

// Vaste kern sessies: alle activiteiten (Strava zonder kracht, kracht uit Hevy)
// van de laatste 7 dagen in chronologische volgorde met lokale start- en
// eindtijd. uur_na_vorige = uren tussen het einde van de vorige sessie en de
// start van deze, alleen als dat binnen 24 uur valt.
function sessionsCore(activities, hevyWorkouts, todayISO, days = CORE_SESSION_DAYS) {
  const from = addDaysISO(todayISO, -(days - 1));
  const rows = [];
  for (const a of activities || []) {
    const s = SPORT_OF(a);
    if (s === 'kracht') continue;
    const win = stravaWindow(a);
    if (!win) continue;
    rows.push({ win, sport: s, naam: a.name || null, duur_min: a.moving_time ? Math.round(a.moving_time / 60) : null });
  }
  for (const w of hevyWorkouts || []) {
    const win = hevyWindow(w);
    if (!win) continue;
    rows.push({ win, sport: 'kracht', naam: w.title || null, duur_min: Math.round((win.end - win.start) / 60000) || null });
  }
  rows.sort((a, b) => a.win.start - b.win.start);
  const out = [];
  let prevEnd = null;
  for (const r of rows) {
    const d = wallDate(r.win.start);
    if (d >= from && d <= todayISO) {
      const gapH = prevEnd != null ? (r.win.start - prevEnd) / 3600000 : null;
      out.push({
        datum: d, ...clockFields(r.win), sport: r.sport, naam: r.naam, duur_min: r.duur_min,
        ...(gapH != null && gapH < 24 ? { uur_na_vorige: Math.max(0, r1(gapH)) } : {}),
      });
    }
    prevEnd = prevEnd == null ? r.win.end : Math.max(prevEnd, r.win.end);
  }
  return out;
}

function sleepSummary(m) {
  if (!m) return null;
  return {
    slaapbehoefte_u: m.sleepNeed, behoefte_betrouwbaar: m.reliable,
    slaapschuld_u: m.sleepDebt, schuld_categorie: m.debtCategory,
    nachtscore: m.sleepScore, nachten_beschikbaar_90d: m.availableNights,
  };
}

function rangeError(van, tot, maxDays) {
  if (!DATE_RE.test(String(van || '')) || !DATE_RE.test(String(tot || ''))) return 'van en tot moeten YYYY-MM-DD zijn';
  if (van > tot) return 'van ligt na tot';
  if (addDaysISO(van, maxDays - 1) < tot) return 'periode langer dan ' + maxDays + ' dagen; vraag een kortere periode op';
  return null;
}

function toolKrachtoefening(input, { hevyWorkouts, todayISO }) {
  const q = String(input?.oefening || '').trim().toLowerCase();
  if (!q) return { fout: 'oefening ontbreekt' };
  const weeks = Math.min(MAX_EXERCISE_WEEKS, Math.max(1, Number.parseInt(input?.weken, 10) || 12));
  const from = addDaysISO(todayISO, -(weeks * 7 - 1));
  let sessions = exerciseSessions(hevyWorkouts, t => t.trim().toLowerCase() === q, from, todayISO);
  if (!sessions.length) sessions = exerciseSessions(hevyWorkouts, t => t.toLowerCase().includes(q), from, todayISO);
  if (!sessions.length) {
    const known = [...new Set((hevyWorkouts || []).flatMap(w => (w.exercises || []).map(e => String(e.title || '').trim())))].filter(Boolean).sort();
    return { oefening: input.oefening, weken: weeks, sessies: [], bekende_oefeningen: known.slice(0, 60) };
  }
  const total = sessions.length;
  const shown = sessions.slice(-MAX_EXERCISE_SESSIONS);
  return {
    oefening: [...new Set(shown.map(s => s.oefening))].join(' / '), weken: weeks, van: from, tot: todayISO,
    sessies_totaal: total, ...(total > shown.length ? { ingekort_tot_laatste: shown.length } : {}),
    sessies: shown.map(s => ({ datum: s.datum, workout: s.workout, ...(s.oefening.toLowerCase() !== q ? { oefening: s.oefening } : {}), sets: s.sets, e1rm: s.e1rm })),
  };
}

const SPORT_OF = a => (a.type === 'Ride' || a.type === 'VirtualRide' || /Ride$/.test(a.type || '')) ? 'fiets'
  : engine.RUN_TYPES.has(a.type) || a.type === 'VirtualRun' ? 'loop'
  : engine.STRENGTH_TYPES.has(a.type) ? 'kracht' : 'overig';

function toolActiviteiten(input, { activities, hevyWorkouts, activityFacts }) {
  const { van, tot } = input || {};
  const err = rangeError(van, tot, MAX_RANGE_DAYS);
  if (err) return { fout: err };
  const sport = ['fiets', 'loop', 'kracht', 'overig'].includes(input.sport) ? input.sport : 'alle';
  const rows = [];
  if (sport !== 'kracht') {
    for (const a of activities || []) {
      const d = isoOf(a.start_date_local || a.start_date);
      if (d < van || d > tot) continue;
      const s = SPORT_OF(a);
      if (s === 'kracht') continue;          // kracht komt uit Hevy, niet dubbel uit Strava
      if (sport !== 'alle' && s !== sport) continue;
      rows.push({ sport: s, id: Number(a.id), ...activityFacts(a), ...clockFields(stravaWindow(a)), _t: stravaWindow(a)?.start ?? 0 });
    }
  }
  if (sport === 'alle' || sport === 'kracht') {
    for (const w of hevyWorkouts || []) {
      const hw = hevyWindow(w);
      const d = hw ? wallDate(hw.start) : isoOf(w?.start_time);
      if (d < van || d > tot) continue;
      const sum = engine.computeWorkoutStrengthSummary(w);
      rows.push({
        sport: 'kracht', datum: d, ...clockFields(hevyWindow(w)), _t: hevyWindow(w)?.start ?? 0, naam: w.title || null, duur_min: sum.durationMin,
        werksets: sum.workingSets, tonnage_kg: sum.tonnage, gem_rpe: sum.avgRPE,
        oefeningen: sum.perExercise.filter(e => e.sets.length).map(e => e.name),
      });
    }
  }
  rows.sort((a, b) => String(a.datum).localeCompare(String(b.datum)) || a._t - b._t);
  for (const r of rows) delete r._t;
  const total = rows.length;
  const shown = rows.slice(-MAX_ACTIVITIES);
  return { van, tot, sport, aantal: total, ...(total > shown.length ? { ingekort_tot_laatste: shown.length } : {}), activiteiten: shown };
}

function toolSlaap(input, { sleepMap }) {
  const { van, tot } = input || {};
  const err = rangeError(van, tot, MAX_SLEEP_DAYS);
  if (err) return { fout: err };
  const nights = [];
  for (let d = van; d <= tot; d = addDaysISO(d, 1)) {
    const n = sleepMap?.[d];
    if (n && n.hours != null) nights.push({ datum: d, uren: r1(n.hours), kwaliteit: n.quality ?? null });
  }
  // Zelfde opbouw als computeFullState: 90 dagen tot en met de einddatum, ontbrekend = null.
  const arr = [];
  for (let i = 89; i >= 0; i--) {
    const d = addDaysISO(tot, -i);
    arr.push(sleepMap?.[d] ? { date: d, ...sleepMap[d] } : null);
  }
  return { van, tot, nachten_gelogd: nights.length, nachten: nights, engine_op_tot: sleepSummary(engine.computeSleepMetrics(arr)) };
}

function toolVoeding(input, { nutrition, weightKg }) {
  const { van, tot } = input || {};
  const err = rangeError(van, tot, MAX_FOOD_DAYS);
  if (err) return { fout: err };
  const num = v => (Number.isFinite(parseFloat(v)) ? Math.round(parseFloat(v)) : null);
  const days = Object.entries(nutrition || {})
    .filter(([d, v]) => d >= van && d <= tot && v && (num(v.kcal) != null || num(v.protein) != null))
    .sort((a, b) => a[0].localeCompare(b[0]));
  return {
    van, tot, dagen_gelogd: days.length,
    gemiddeld_per_gelogde_dag: days.length ? engine.summarizeNutrition(days.map(([, v]) => v), weightKg) : null,
    dagen: days.map(([d, v]) => ({ datum: d, kcal: num(v.kcal), eiwit_g: num(v.protein), kh_g: num(v.carbs), vet_g: num(v.fat) })),
  };
}

// Eigen literatuur (P1 coachprofiel): alleen-lezen, uit users.literature.
// Zoeken op (deel van de) titel; bij meerdere treffers wint een exacte titel,
// anders de lijst met titels zodat de coach kan kiezen.
function toolLiteratuur(input, { literature = [] } = {}) {
  const items = (literature || []).filter(l => l && l.title);
  if (!items.length) return { fout: 'de atleet heeft geen literatuur toegevoegd' };
  const q = String(input?.titel || '').trim().toLowerCase();
  if (!q) return { fout: 'titel ontbreekt', titels: items.map(l => l.title) };
  const exact = items.filter(l => String(l.title).trim().toLowerCase() === q);
  const hits = exact.length ? exact : items.filter(l => String(l.title).toLowerCase().includes(q));
  if (!hits.length) return { fout: 'geen literatuur met deze titel', titels: items.map(l => l.title) };
  if (hits.length > 1) return { fout: 'meerdere treffers, kies een titel', titels: hits.map(l => l.title) };
  const doc = hits[0];
  const content = String(doc.content || '');
  const delen = Math.max(1, Math.ceil(content.length / LIT_CHUNK));
  const deel = Math.min(Math.max(1, Math.floor(Number(input?.deel) || 1)), delen);
  return {
    titel: doc.title, toegevoegd: doc.addedDate || null, deel, delen,
    inhoud: content.slice((deel - 1) * LIT_CHUNK, deel * LIT_CHUNK),
  };
}

// Voert één alleen-lezen tool uit. Onbekende tool of fout = { fout }.
function runReadTool(name, input, data) {
  try {
    if (name === 'haal_krachtoefening') return toolKrachtoefening(input, data);
    if (name === 'haal_activiteiten') return toolActiviteiten(input, data);
    if (name === 'haal_slaap') return toolSlaap(input, data);
    if (name === 'haal_voeding') return toolVoeding(input, data);
    if (name === 'haal_literatuur') return toolLiteratuur(input, data);
    return { fout: 'onbekende tool' };
  } catch (e) {
    return { fout: 'ophalen mislukt: ' + e.message };
  }
}

// Server-side tool-loop. callModel(messages, { final }) geeft de API-respons (data).
// Alleen-lezen tools worden uitgevoerd en teruggegeven; het voorstel-tool sluit
// de loop af (validatie en opslag doet de aanroeper). Na MAX_ROUNDS rondes volgt
// een laatste aanroep zonder tools (final: true).
// actions (M6j): tools met een effect (vastleggen, gegevensvoorstel). run(name,
// input) is async en geeft het resultaat voor het model; de loop gaat daarna
// door zodat de coach er in tekst op reageert.
async function runToolLoop({ messages, callModel, data, proposalToolName, maxRounds = MAX_ROUNDS, actions = null }) {
  const actionNames = actions?.names || new Set();
  const convo = messages.slice();
  const texts = [];
  const calls = [];
  for (let round = 0; ; round++) {
    const final = round >= maxRounds;
    const resp = await callModel(convo, { final });
    const blocks = resp?.content || [];
    const text = blocks.filter(b => b.type === 'text').map(b => b.text).join('').trim();
    if (text) texts.push(text);
    const proposal = blocks.find(b => b.type === 'tool_use' && b.name === proposalToolName);
    const reads = blocks.filter(b => b.type === 'tool_use' && (READ_TOOL_NAMES.has(b.name) || actionNames.has(b.name)));
    if (proposal && !final) {
      // Een vastlegging naast het schemavoorstel gaat niet verloren.
      for (const b of blocks.filter(x => x.type === 'tool_use' && actionNames.has(x.name))) {
        let result;
        try { result = await actions.run(b.name, b.input || {}); } catch (e) { result = { fout: 'opslaan mislukt: ' + e.message }; }
        calls.push({ name: b.name, input: b.input, fout: result?.fout || null });
      }
    }
    if (final || proposal || !reads.length) {
      // trace: de tool-rondes van deze beurt (assistant tool_use + user tool_result),
      // zodat het gesprek ze bij een volgende vraag kan terugspelen.
      return { text: text || texts.join('\n\n'), toolInput: proposal ? proposal.input : null, calls, rounds: round, trace: convo.slice(messages.length) };
    }
    convo.push({ role: 'assistant', content: blocks });
    const results = [];
    for (const b of blocks.filter(x => x.type === 'tool_use')) {
      let result;
      if (READ_TOOL_NAMES.has(b.name)) result = runReadTool(b.name, b.input, data);
      else if (actionNames.has(b.name)) {
        try { result = await actions.run(b.name, b.input || {}); } catch (e) { result = { fout: 'opslaan mislukt: ' + e.message }; }
      } else result = { fout: 'tool niet beschikbaar in deze ronde' };
      calls.push({ name: b.name, input: b.input, fout: result?.fout || null });
      results.push({ type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(result), ...(result?.fout ? { is_error: true } : {}) });
    }
    convo.push({ role: 'user', content: results });
  }
}

module.exports = {
  READ_TOOLS, READ_TOOL_NAMES, MAX_ROUNDS, MAX_EXERCISE_WEEKS, MAX_ACTIVITIES,
  strengthCore, sleepCore, sessionsCore, stravaWindow, hevyWindow, clockFields, runReadTool, runToolLoop,
  toolKrachtoefening, toolActiviteiten, toolSlaap, toolVoeding, toolLiteratuur, LIT_CHUNK,
};
