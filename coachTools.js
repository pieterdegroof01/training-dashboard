'use strict';
// Opvraagtools en vaste kern voor het coachgesprek (M6f).
// Pure functies: data komt van de aanroeper (DB via loadCoachContext), geen
// I/O, geen Hevy-API en geen eigen klok. Elk resultaat bevat alleen opgeslagen
// waarden of uitkomsten van engine.js (computeWorkoutStrengthSummary,
// computeSleepMetrics, summarizeNutrition), compact en met een rijlimiet.

const engine = require('./engine');
const { addDaysISO } = require('./planOverview');
const { computeProgressionLevels } = require('./planner');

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
const MAX_WEIGHT_DAYS = 365;
const MAX_VOLUME_WEEKS = 26;
const MAX_E1RM_WEEKS = 52;
const MAX_E1RM_EXERCISES = 20;
const MAX_E1RM_SESSIONS = 16;
const MAX_GARMIN_DAYS = 92;

const LIT_CHUNK = 12000;   // tekens per deel van haal_literatuur en haal_canon
const MAX_SESSION_DAYS = 14;     // haal_sessie_inhoud: dagen per aanroep
const PROGRESS_LOG_DEFAULT = 10; // haal_progressie: logregels standaard
const PROGRESS_LOG_MAX = 40;
const CORE_EXEC_DAYS = 14;       // vaste regel laatste uitvoeringen
const CORE_EXEC_MAX = 3;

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
    description: 'Haal gelogde voeding per dag (kcal, eiwit, koolhydraten, vet) in een periode op, plus het gemiddelde per volledig gelogde dag van de engine. ' +
      'Een dag met onvolledig: true is maar deels gelogd, telt niet mee in het gemiddelde en zegt niets over ondervoeding.',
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
  {
    name: 'haal_sessie_inhoud',
    description: 'Haal de inhoud van geplande sessies op uit het weekplan: blokken (zone, duur, wattdoel of tempodoel, herhalingen, herstel, structuur), ' +
      'de workout uit de bibliotheek (naam, familie, niveau, energiesysteem, doelniveau) en plan-TSS. Bij uitgevoerde sessies ook de uitvoering: ' +
      'uitvoeringsscore per herhaling (gehaald/deels/niet), RPE, werkelijke duur en TSS, of gemist. Maximaal ' + MAX_SESSION_DAYS + ' dagen per aanroep.',
    input_schema: {
      type: 'object',
      properties: {
        van: { type: 'string', description: 'YYYY-MM-DD' },
        tot: { type: 'string', description: 'YYYY-MM-DD (tot en met); weglaten = alleen van.' },
        sessie: { type: 'integer', minimum: 0, description: 'Alleen deze sessie (nummer tussen [ ] uit het weekplan); alleen samen met één dag.' },
      },
      required: ['van'],
    },
  },
  {
    name: 'haal_progressie',
    description: 'Haal de progressie van de intervalworkouts op: het huidige niveau per energiesysteem (berekend door de planner uit uitvoering en RPE, met detraining) ' +
      'en de laatste regels van de progressielog (datum, workout, niveau, uitkomst, RPE). Hiermee leg je uit waarom de planner een format of niveau kiest.',
    input_schema: {
      type: 'object',
      properties: {
        aantal: { type: 'integer', minimum: 1, maximum: PROGRESS_LOG_MAX, description: 'Aantal logregels, nieuwste eerst (standaard ' + PROGRESS_LOG_DEFAULT + ').' },
        systeem: { type: 'string', description: 'Alleen dit energiesysteem (sleutel zoals in het resultaat); weglaten = alle.' },
      },
    },
  },
  {
    name: 'haal_canon',
    description: 'Haal een sectie op uit de trainingscanon van PeakForm (PeakForm_Trainingstheorie.md), de wetenschappelijke basis van engine en planner. ' +
      'Zonder sectie krijg je de lijst met sectiekoppen. Citeer de canon op sectiekop. Lange secties komen in delen van ' + LIT_CHUNK + ' tekens.',
    input_schema: {
      type: 'object',
      properties: {
        sectie: { type: 'string', description: 'Sectiekop zoals in de lijst; een deel van de kop mag ook.' },
        deel: { type: 'integer', minimum: 1, description: 'Welk deel (standaard 1).' },
      },
    },
  },
  {
    name: 'haal_gewicht',
    description: 'Haal gewichtsmetingen in een periode op, plus per week (maandag t/m zondag) het gemiddelde van de wegingen en het verschil met de vorige week met wegingen, berekend door de engine. ' +
      'Maximaal ' + MAX_WEIGHT_DAYS + ' dagen per aanroep.',
    input_schema: {
      type: 'object',
      properties: { van: { type: 'string', description: 'YYYY-MM-DD' }, tot: { type: 'string', description: 'YYYY-MM-DD (tot en met)' } },
      required: ['van', 'tot'],
    },
  },
  {
    name: 'haal_krachtvolume',
    description: 'Haal per week de werksets per spiergroep (borst, rug, schouders, armen, benen, core) op, geteld door de engine: primaire spier 1, meewerkende spier 0,5, warming-ups tellen niet. ' +
      'Met de richtwaarde per spiergroep per week. Weken zonder krachtsessie staan erin met 0.',
    input_schema: {
      type: 'object',
      properties: { weken: { type: 'integer', minimum: 1, maximum: MAX_VOLUME_WEEKS, description: 'Aantal weken terug inclusief de lopende week (max ' + MAX_VOLUME_WEEKS + ', standaard 8).' } },
    },
  },
  {
    name: 'haal_e1rm_trend',
    description: 'Haal de e1RM-trend van krachtoefeningen op: per sessie de e1RM van de engine (beste werkset), en eerste tegen laatste sessie in de periode met verschil in kg en procent en of dat binnen de meetruis van 4,2% valt. ' +
      'Zonder oefening: alle oefeningen met minstens twee sessies in de periode, alleen van/naar.',
    input_schema: {
      type: 'object',
      properties: {
        oefening: { type: 'string', description: 'Naam van de oefening (deel mag); leeg = alle oefeningen.' },
        weken: { type: 'integer', minimum: 2, maximum: MAX_E1RM_WEEKS, description: 'Aantal weken terug vanaf vandaag (max ' + MAX_E1RM_WEEKS + ', standaard 8).' },
      },
    },
  },
  {
    name: 'haal_hrv_rusthartslag',
    description: 'Haal de ruwe Garmin-waarden per dag op: HRV afgelopen nacht, HRV-weekgemiddelde en HRV-status zoals Garmin ze geeft, en rusthartslag. ' +
      'Deze waarden zitten niet in de readiness-score en PeakForm geeft er geen eigen oordeel over. Maximaal ' + MAX_GARMIN_DAYS + ' dagen per aanroep.',
    input_schema: {
      type: 'object',
      properties: { van: { type: 'string', description: 'YYYY-MM-DD' }, tot: { type: 'string', description: 'YYYY-MM-DD (tot en met)' } },
      required: ['van', 'tot'],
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

const PHASE_NL = { base: 'basis', build: 'opbouw', peak: 'piek', taper: 'taper', race_week: 'wedstrijdweek', transition: 'overgang' };
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);

// Periodisering voor de vaste kern (coach-gaten 2). Alles uit
// engine.computeTrainingPlan; doneTSS = duur-TSS maandag t/m vandaag
// (engine.weekLoadSoFar), plannedTSS = som plan-TSS van het weekplan deze week.
function phaseCore(trainingPlan, todayISO, { doneTSS = null, plannedTSS = null } = {}) {
  const tp = trainingPlan;
  if (!tp) return null;
  const out = {
    doelmodus: tp.goalType || null,
    fase: PHASE_NL[tp.phase] || tp.phase || null,
    blokweek: tp.mesocycleWeek ? tp.mesocycleWeek + ' van ' + tp.cadence : null,
    herstelweek: !!tp.isRecoveryWeek,
  };
  if (tp.eventDate) {
    out.a_doel = { naam: tp.eventName || null, datum: tp.eventDate, dagen_tot: todayISO ? daysBetween(todayISO, tp.eventDate) : null,
      weken_tot: tp.weeksToEvent ?? null };
  } else out.a_doel = null;
  out.weekdoel_duur_tss = tp.weeklyTSSTarget ?? null;
  out.duur_tss_tot_nu = doneTSS;
  out.plan_tss_week = plannedTSS;
  if (tp.weeklyTSSTarget > 0 && doneTSS != null) out.resterend_tot_weekdoel_tss = Math.max(0, Math.round(tp.weeklyTSSTarget - doneTSS));
  out.verdelingsmodel = tp.distributionModel || null;
  if (tp.distribution) out.streefverdeling_pct = { laag: Math.round(tp.distribution.low * 100), midden: Math.round(tp.distribution.mid * 100), hoog: Math.round(tp.distribution.high * 100) };
  const warn = (tp.goalWarnings || []).map(w => w.kind === 'a_events_close'
    ? 'A-doelen ' + w.first + ' en ' + w.second + ' liggen ' + w.weeks + ' weken uit elkaar (minder dan ' + engine.A_EVENT_MIN_SPACING_WEEKS + ')'
    : w.kind === 'event_recovery_breaks_block'
      ? w.priority + '-doel ' + (w.name || '') + ' op ' + w.date + ' geeft ' + w.easyDays + ' hersteldagen (Z2, waarvan ' + w.noRunDays + ' zonder lopen): onderbreekt in de praktijk het blok'
      : w.kind === 'run_goal_tight'
        ? 'Loopdoel ' + (w.name || '') + ' op ' + w.date + ' is krap: ' + w.weeksLeft + ' weken, opbouwen vraagt er ' + w.weeksNeeded
      : w.kind === 'ride_goal_tight'
        ? 'Fietsdoel ' + (w.name || '') + ' op ' + w.date + ' is krap: ' + w.weeksLeft + ' weken, opbouwen vraagt er ' + w.weeksNeeded
      : JSON.stringify(w));
  if (warn.length) out.waarschuwingen = warn;
  return out;
}

const READINESS_NAMES = { tsb: 'vorm (TSB)', sleep: 'slaap', acwr: 'ACWR', monotony: 'monotony', loadSlope: 'opbouw (helling belasting)', nutrition: 'voeding', strengthFatigue: 'krachtherstel' };

// Readiness-opbouw (coach-gaten 5): elk onderdeel als score/max uit
// engine.readinessScore, plus welk onderdeel de meeste punten kost.
function readinessCore(readiness) {
  if (!readiness || !Number.isFinite(readiness.total)) return null;
  const b = readiness.breakdown || {};
  const parts = Object.entries(engine.READINESS_PART_MAX).map(([k, max]) => ({ k, max, v: Number.isFinite(b[k]) ? b[k] : null }));
  const onderdelen = {};
  for (const p of parts) onderdelen[READINESS_NAMES[p.k]] = p.v == null ? null : p.v + '/' + p.max;
  const known = parts.filter(p => p.v != null);
  const worst = known.reduce((a, p) => (!a || (p.max - p.v) > (a.max - a.v) ? p : a), null);
  return {
    totaal: readiness.total, oordeel: readiness.interpretation || null, onderdelen,
    meeste_puntverlies: worst && worst.v < worst.max ? READINESS_NAMES[worst.k] + ' (' + worst.v + '/' + worst.max + ')' : null,
  };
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
  const volledig = days.map(([, v]) => v).filter(engine.nutritionDayComplete);
  return {
    van, tot, dagen_gelogd: days.length, dagen_volledig_gelogd: volledig.length,
    gemiddeld_per_volledig_gelogde_dag: volledig.length ? engine.summarizeNutrition(volledig, weightKg) : null,
    dagen: days.map(([d, v]) => ({ datum: d, kcal: num(v.kcal), eiwit_g: num(v.protein), kh_g: num(v.carbs), vet_g: num(v.fat), ...(engine.nutritionDayComplete(v) ? {} : { onvolledig: true }) })),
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

// ── Sessie-inhoud, uitvoering en progressie (coach-gaten §4) ────────────────
// Alles komt uit het opgeslagen weekplan (planner) en users.progression_levels;
// niveaus herrekent planner.computeProgressionLevels, zoals de server dat doet.
const isNum = v => typeof v === 'number' && Number.isFinite(v);
// Tempo in s/km als m:ss (alleen opmaak, geen rekenwerk op de inhoud).
const fmtPace = sec => (isNum(sec) && sec > 0 ? Math.floor(sec / 60) + ':' + String(Math.round(sec % 60)).padStart(2, '0') : null);
const paceFromSpeed = v => (isNum(v) && v > 0 ? fmtPace(1000 / v) : null);
const SESSION_TYPE = { cycling: 'fiets', running: 'loop', strength: 'kracht', gym: 'kracht', swimming: 'zwem', rest: 'rust' };

function blockTargets(b) {
  const out = {};
  if (isNum(b.wattMin) && b.wattMin > 0) out.watt = [b.wattMin, isNum(b.wattMax) ? b.wattMax : null];
  if (isNum(b.paceMinSec) || isNum(b.paceMaxSec)) out.tempo_per_km = [fmtPace(b.paceMinSec), fmtPace(b.paceMaxSec)];
  return out;
}

function compactBlock(b) {
  if (!b || typeof b !== 'object') return null;
  const out = { soort: b.type || null, zone: b.zone || null, duur_min: isNum(b.duration) ? b.duration : null, ...blockTargets(b) };
  if (isNum(b.herhalingen) && b.herhalingen > 1) {
    out.herhalingen = b.herhalingen;
    if (b.herstelBlok) out.herstel = { duur_min: b.herstelBlok.duration ?? null, zone: b.herstelBlok.zone || null, ...blockTargets(b.herstelBlok) };
  }
  if (b.structuur) out.structuur = b.structuur;
  return out;
}

function sessionStatus(s, date, todayISO) {
  if (s.missed) return 'gemist';
  if (s.unplanned) return 'ongepland uitgevoerd';
  if (s.completionScore !== undefined || s.matchedActivityId || s.matchedWorkoutId) return 'uitgevoerd';
  if (date < todayISO) return 'niet gekoppeld';
  return 'gepland';
}

function compactExecution(ex, isRun) {
  if (!ex) return null;
  const val = v => (isRun ? paceFromSpeed(v) : v);
  return {
    uitkomst: ex.uitkomst, bron: ex.bron, gehaald: ex.gehaald ?? null, totaal: ex.totaal ?? null,
    ...(Array.isArray(ex.herhalingen) && ex.herhalingen.length ? {
      eenheid: isRun ? 'tempo per km' : 'watt',
      herhalingen: ex.herhalingen.map(r => ({
        doel: Array.isArray(r.doel) ? (isRun ? r.doel.map(paceFromSpeed) : r.doel) : null,
        gemiddeld: val(r.gemiddeld), status: r.status,
      })),
    } : {}),
  };
}

function sessionContent(date, index, s, todayISO) {
  const isRun = s.type === 'running';
  const status = sessionStatus(s, date, todayISO);
  const rpe = isNum(s.rpe) ? { rpe: s.rpe, rpe_bron: 'PeakForm' } : isNum(s.stravaRpe) ? { rpe: s.stravaRpe, rpe_bron: 'Strava' } : {};
  const w = s.workout;
  return {
    datum: date, sessie: index, titel: s.title || null, type: SESSION_TYPE[s.type] || s.type || null,
    ...(s.split ? { split: s.split } : {}), ...(s.sessionType ? { sessietype: s.sessionType } : {}),
    ...(s.source === 'fixed' ? { vast: true } : {}), ...(s.omgeving ? { omgeving: s.omgeving } : {}),
    duur_min: isNum(Number(s.duration)) && s.duration != null ? Math.round(Number(s.duration)) : null,
    plan_tss: isNum(Number(s.targetTSS)) && s.targetTSS != null ? Number(s.targetTSS) : null,
    ...(w ? { workout: {
      naam: w.naam || null, familie: w.familie || null, niveau: w.niveau ?? null, energiesysteem: w.energiesysteem || null,
      ...(isNum(w.doelniveau) ? { doelniveau: w.doelniveau } : {}),
    } } : {}),
    blokken: (s.blokken || []).map(compactBlock).filter(Boolean),
    status,
    ...(status === 'uitgevoerd' || status === 'ongepland uitgevoerd' ? {
      uitvoering: {
        compliance_score: s.completionScore ?? null,
        werkelijke_duur_min: s.actualDuration ?? null,
        werkelijke_tss: s.actualTSS ?? null,
        ...rpe,
        ...(s.execution ? { herhalingen_oordeel: compactExecution(s.execution, isRun) } : {}),
      },
    } : {}),
  };
}

function toolSessieInhoud(input, { weekPlan, todayISO }) {
  const van = input?.van;
  const tot = input?.tot || van;
  const err = rangeError(van, tot, MAX_SESSION_DAYS);
  if (err) return { fout: err };
  const idx = input?.sessie;
  const wantIdx = idx !== undefined && idx !== null;
  if (wantIdx && van !== tot) return { fout: 'sessie kan alleen met één dag (laat tot weg)' };
  const sessies = [];
  for (const [d, ss] of Object.entries(weekPlan || {}).filter(([d]) => DATE_RE.test(d) && d >= van && d <= tot).sort((a, b) => a[0].localeCompare(b[0]))) {
    (ss || []).forEach((s, i) => { if (s && (!wantIdx || i === Number(idx))) sessies.push(sessionContent(d, i, s, todayISO)); });
  }
  if (wantIdx && !sessies.length) return { fout: 'geen sessie [' + idx + '] op ' + van };
  return { van, tot, aantal: sessies.length, sessies };
}

// Workoutnaam bij een logregel: uit het weekplan (de log bewaart alleen het id).
function workoutNames(weekPlan) {
  const names = new Map();
  for (const [d, ss] of Object.entries(weekPlan || {})) {
    for (const s of ss || []) if (s?.workout?.id) names.set(d + '|' + s.workout.id, s.workout.naam || null);
  }
  return names;
}

function logRow(e, names) {
  return {
    datum: e.datum, workout: names.get(e.datum + '|' + e.workoutId) || e.workoutId || null, familie: e.familie || null,
    systeem: e.systeem, niveau: e.niveau ?? null, uitkomst: e.uitkomst, rpe: isNum(e.rpe) ? e.rpe : null,
  };
}

function toolProgressie(input, { progressionLog = [], weekPlan, todayISO }) {
  const log = (progressionLog || []).filter(e => e && e.datum && e.systeem && e.uitkomst);
  if (!log.length) return { fout: 'nog geen uitgevoerde workouts uit de bibliotheek in de progressielog' };
  const niveaus = computeProgressionLevels(log, todayISO);
  const sys = String(input?.systeem || '').trim();
  if (sys && !niveaus[sys]) return { fout: 'onbekend energiesysteem', systemen: Object.keys(niveaus) };
  const n = Math.min(PROGRESS_LOG_MAX, Math.max(1, Number.parseInt(input?.aantal, 10) || PROGRESS_LOG_DEFAULT));
  const names = workoutNames(weekPlan);
  const rows = log.filter(e => !sys || e.systeem === sys).sort((a, b) => b.datum.localeCompare(a.datum)).slice(0, n);
  const pick = sys ? { [sys]: niveaus[sys] } : niveaus;
  return {
    berekend_op: todayISO,
    niveaus: Object.fromEntries(Object.entries(pick).map(([k, v]) => [k, {
      niveau: v.niveau, laatst: v.laatst, familie: v.familie,
      ...(v.herhaal ? { herhaal_workout: v.herhaal } : {}), ...(v.mijdFamilie ? { mijd_familie: v.mijdFamilie } : {}),
    }])),
    log_totaal: log.length, log: rows.map(e => logRow(e, names)),
  };
}

// Vaste regel (coach-gaten §4): de laatste uitgevoerde bibliotheekworkouts,
// nieuwste eerst. Leeg = geen regel.
function executionCore(progressionLog, weekPlan, todayISO, days = CORE_EXEC_DAYS, max = CORE_EXEC_MAX) {
  const from = addDaysISO(todayISO, -(days - 1));
  const names = workoutNames(weekPlan);
  return (progressionLog || []).filter(e => e && e.uitkomst && e.datum >= from && e.datum <= todayISO)
    .sort((a, b) => b.datum.localeCompare(a.datum)).slice(0, max).map(e => logRow(e, names));
}

// Trainingscanon (docs/PeakForm_Trainingstheorie.md), per ##-sectie. De tekst
// komt van de aanroeper (server leest het bestand één keer).
function canonSections(text) {
  const parts = String(text || '').split(/^(?=## )/m).filter(p => p.startsWith('## '));
  return parts.map(p => ({ kop: p.slice(3, p.indexOf('\n') < 0 ? undefined : p.indexOf('\n')).trim(), tekst: p.trim() }));
}

function toolCanon(input, { canonText } = {}) {
  const secs = canonSections(canonText);
  if (!secs.length) return { fout: 'canon niet beschikbaar' };
  const q = String(input?.sectie || '').trim().toLowerCase();
  if (!q) return { secties: secs.map(s => s.kop) };
  const exact = secs.filter(s => s.kop.toLowerCase() === q);
  const hits = exact.length ? exact : secs.filter(s => s.kop.toLowerCase().includes(q));
  if (!hits.length) return { fout: 'geen sectie met deze kop', secties: secs.map(s => s.kop) };
  if (hits.length > 1) return { fout: 'meerdere treffers, kies een sectie', secties: hits.map(s => s.kop) };
  const doc = hits[0];
  const delen = Math.max(1, Math.ceil(doc.tekst.length / LIT_CHUNK));
  const deel = Math.min(Math.max(1, Math.floor(Number(input?.deel) || 1)), delen);
  return { sectie: doc.kop, deel, delen, inhoud: doc.tekst.slice((deel - 1) * LIT_CHUNK, deel * LIT_CHUNK) };
}

// Gewicht (coachtool): metingen uit de weights-tabel, weekgemiddelden uit de engine.
function toolGewicht(input, { weightMap }) {
  const { van, tot } = input || {};
  const err = rangeError(van, tot, MAX_WEIGHT_DAYS);
  if (err) return { fout: err };
  const metingen = Object.entries(weightMap || {})
    .filter(([d, v]) => d >= van && d <= tot && Number(v) > 0)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([d, v]) => ({ datum: d, kg: r1(v) }));
  const weken = engine.weightByWeek(weightMap || {}, van, tot)
    .map(w => ({ week_vanaf: w.weekStart, wegingen: w.weighIns, gem_kg: w.avgKg, verschil_vorige_week_kg: w.diffKg }));
  return { van, tot, aantal_metingen: metingen.length, metingen, weken };
}

// Werksets per spiergroep per week (engine.muscleRegionVolumeByWeek).
function toolKrachtvolume(input, { hevyWorkouts, templatesById, todayISO }) {
  const weeks = Math.min(MAX_VOLUME_WEEKS, Math.max(1, Number.parseInt(input?.weken, 10) || 8));
  const t = new Date(todayISO + 'T12:00:00Z');
  const monday = addDaysISO(todayISO, -((t.getUTCDay() + 6) % 7));
  const from = addDaysISO(monday, -(weeks - 1) * 7);
  const v = engine.muscleRegionVolumeByWeek(hevyWorkouts || [], templatesById || {}, from, todayISO);
  const labels = Object.fromEntries(v.regions.map(r => [r.key, r.label.toLowerCase()]));
  return {
    van: from, tot: todayISO, richtwaarde_sets_per_spiergroep_per_week: v.target,
    lopende_week_tot_en_met: todayISO,
    weken: v.weeks.map(w => ({
      week_vanaf: w.weekStart, krachtsessies: w.sessions,
      sets: Object.fromEntries(Object.entries(w.regions).map(([k, n]) => [labels[k] || k, n])),
    })),
    ...(v.unmapped.length ? { niet_toegewezen_oefeningen: v.unmapped } : {}),
  };
}

// e1RM-trend: e1RM per sessie uit exerciseSessions (engine), verschil via engine.e1rmChange.
function toolE1rmTrend(input, { hevyWorkouts, todayISO }) {
  const weeks = Math.min(MAX_E1RM_WEEKS, Math.max(2, Number.parseInt(input?.weken, 10) || 8));
  const from = addDaysISO(todayISO, -(weeks * 7 - 1));
  const q = String(input?.oefening || '').trim().toLowerCase();
  const byName = new Map();
  const match = !q ? () => true : t => t.trim().toLowerCase() === q;
  let sessions = exerciseSessions(hevyWorkouts, match, from, todayISO);
  if (q && !sessions.length) sessions = exerciseSessions(hevyWorkouts, t => t.toLowerCase().includes(q), from, todayISO);
  for (const s of sessions) {
    if (!(s.e1rm > 0)) continue;
    const list = byName.get(s.oefening) || [];
    const last = list[list.length - 1];
    if (last && last.datum === s.datum) last.e1rm = Math.max(last.e1rm, s.e1rm);
    else list.push({ datum: s.datum, e1rm: s.e1rm });
    byName.set(s.oefening, list);
  }
  const trend = list => {
    const a = list[0], b = list[list.length - 1];
    const c = list.length >= 2 ? engine.e1rmChange(a.e1rm, b.e1rm) : null;
    return {
      sessies: list.length, van: { datum: a.datum, e1rm_kg: a.e1rm }, naar: { datum: b.datum, e1rm_kg: b.e1rm },
      ...(c ? { verschil_kg: c.diffKg, verschil_pct: c.diffPct, binnen_meetruis: c.withinNoise } : {}),
    };
  };
  if (q) {
    if (!byName.size) {
      const known = [...new Set((hevyWorkouts || []).flatMap(w => (w.exercises || []).map(e => String(e.title || '').trim())))].filter(Boolean).sort();
      return { oefening: input.oefening, weken: weeks, van: from, tot: todayISO, oefeningen: [], bekende_oefeningen: known.slice(0, 60) };
    }
    return {
      weken: weeks, van: from, tot: todayISO,
      oefeningen: [...byName.entries()].map(([name, list]) => ({
        oefening: name, ...trend(list),
        ...(list.length > MAX_E1RM_SESSIONS ? { ingekort_tot_laatste: MAX_E1RM_SESSIONS } : {}),
        per_sessie: list.slice(-MAX_E1RM_SESSIONS),
      })),
    };
  }
  const all = [...byName.entries()].filter(([, list]) => list.length >= 2)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  return {
    weken: weeks, van: from, tot: todayISO, aantal: all.length,
    ...(all.length > MAX_E1RM_EXERCISES ? { ingekort_tot: MAX_E1RM_EXERCISES } : {}),
    oefeningen: all.slice(0, MAX_E1RM_EXERCISES).map(([name, list]) => ({ oefening: name, ...trend(list) })),
  };
}

// Garmin HRV en rusthartslag: alleen opgeslagen ruwe waarden uit garmin_daily,
// geen berekening en geen oordeel (geen canonsectie, niet in readiness).
function toolHrvRusthartslag(input, { garminDaily }) {
  const { van, tot } = input || {};
  const err = rangeError(van, tot, MAX_GARMIN_DAYS);
  if (err) return { fout: err };
  const dagen = (garminDaily || [])
    .filter(r => r && r.date >= van && r.date <= tot)
    .filter(r => r.hrvLastNight != null || r.hrvWeeklyAvg != null || r.hrvStatus || r.restingHr != null)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(r => ({ datum: r.date, hrv_nacht_ms: r1(r.hrvLastNight), hrv_weekgem_ms: r1(r.hrvWeeklyAvg), hrv_status_garmin: r.hrvStatus || null, rusthartslag: r.restingHr ?? null }));
  return {
    van, tot, bron: 'Garmin, ruwe waarden', in_readiness: false,
    let_op: 'Niet meegerekend in readiness of planning; PeakForm heeft hier geen eigen norm voor.',
    dagen_met_data: dagen.length, dagen,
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
    if (name === 'haal_sessie_inhoud') return toolSessieInhoud(input, data);
    if (name === 'haal_progressie') return toolProgressie(input, data);
    if (name === 'haal_canon') return toolCanon(input, data);
    if (name === 'haal_gewicht') return toolGewicht(input, data);
    if (name === 'haal_krachtvolume') return toolKrachtvolume(input, data);
    if (name === 'haal_e1rm_trend') return toolE1rmTrend(input, data);
    if (name === 'haal_hrv_rusthartslag') return toolHrvRusthartslag(input, data);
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
  strengthCore, sleepCore, sessionsCore, phaseCore, readinessCore, stravaWindow, hevyWindow, clockFields, runReadTool, runToolLoop,
  toolKrachtoefening, toolActiviteiten, toolSlaap, toolVoeding, toolLiteratuur, LIT_CHUNK,
  toolSessieInhoud, toolProgressie, toolCanon, executionCore, canonSections,
  toolGewicht, toolKrachtvolume, toolE1rmTrend, toolHrvRusthartslag,
};
