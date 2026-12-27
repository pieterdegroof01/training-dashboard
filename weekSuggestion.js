'use strict';
// weekSuggestion.js — Voorstel voor het vaste weekpatroon uit de laatste weken
// Strava en Hevy. Puur: geen I/O en geen eigen klok. Het is alleen een
// vooringevulde week die de atleet nakijkt; het zegt niets over wat goed is om te
// trainen, dat bepaalt de planner volgens de canon.

const { PATTERN_DAYS, PATTERN_MODALITIES, PATTERN_MIN_MINUTES, PATTERN_MAX_MINUTES } = require('./availability');

const WINDOW_WEEKS = 8;
const MIN_WEEKS = 4;      // korter zegt te weinig over een vaste gewoonte
const STEP_MINUTES = 15;  // stap van de schuif
const DAY_MS = 86400000;
const TIMEZONE = 'Europe/Amsterdam';
const SPORT_OF_TYPE = { Ride: 'cycling', VirtualRide: 'cycling', Run: 'running', TrailRun: 'running' };

// Dagdelen als starttijd; hoe laat dat voor dit account is, staat in
// settings.dayTimes (startTimes.js). Minstens zes uur uit elkaar, zodat de scheiding tussen
// lopen en beentraining (planner.separationLevel) klopt. Zelfde waarden als
// public/js/week-editor.js.
const PART_TIMES = ['08:00', '14:00', '20:00'];
const partOfHour = h => (h < 12 ? 0 : h < 17 ? 1 : 2);

const isoOf = ms => new Date(ms).toISOString().slice(0, 10);
const median = list => {
  const s = [...list].sort((a, b) => a - b), i = Math.floor(s.length / 2);
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
};

function localParts(iso) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), at: Number(p.hour) * 60 + Number(p.minute) };
}

// → [{ date, hour, at (minuten na middernacht, kloktijd), sport, minutes }]
function trainingsFrom(activities, hevyWorkouts) {
  const out = [];
  for (const a of activities || []) {
    const sport = SPORT_OF_TYPE[a && a.type];
    const local = a && a.start_date_local;
    if (!sport || !(local || a.start_date)) continue;
    // start_date_local is al kloktijd, ondanks de Z erachter.
    const clock = i => Number(String(local).slice(i, i + 2)) || 0;
    const at = local ? { date: String(local).slice(0, 10), hour: clock(11), at: clock(11) * 60 + clock(14) } : localParts(a.start_date);
    out.push({ ...at, sport, minutes: (Number(a.moving_time) || 0) / 60 });
  }
  for (const w of hevyWorkouts || []) {
    if (!w || !w.start_time || isNaN(new Date(w.start_time))) continue;
    out.push({ ...localParts(w.start_time), sport: 'strength', minutes: (new Date(w.end_time) - new Date(w.start_time)) / 60000 });
  }
  return out.filter(t => t.minutes >= PATTERN_MIN_MINUTES);
}

// → { weeks, slots }: slots in de vorm van PUT /api/week-pattern, leeg als er te
// weinig historie is. Een weekdag telt mee als de sport er in minstens de helft
// van de weken op stond. Vaste sessies staan al in de week en vallen hier weg.
function suggestWeekPattern({ activities, hevyWorkouts, fixedSessions, monday }) {
  const end = Date.parse(monday + 'T00:00:00Z');
  const trainings = trainingsFrom(activities, hevyWorkouts).filter(t => t.date < monday);
  if (!trainings.length) return { weeks: 0, slots: [] };
  const first = trainings.reduce((m, t) => (t.date < m ? t.date : m), monday);
  const weeks = Math.min(WINDOW_WEEKS, Math.ceil((end - Date.parse(first + 'T00:00:00Z')) / (7 * DAY_MS)));
  if (weeks < MIN_WEEKS) return { weeks, slots: [] };
  const from = isoOf(end - weeks * 7 * DAY_MS);
  const need = Math.ceil(weeks / 2);

  // Per weekdag en sport: per datum de minuten samen en het eerste startuur.
  const seen = {};
  for (const t of trainings) {
    if (t.date < from) continue;
    const day = PATTERN_DAYS[(new Date(t.date + 'T00:00:00Z').getUTCDay() + 6) % 7];
    const dates = ((seen[day] ??= {})[t.sport] ??= {});
    const d = (dates[t.date] ??= { minutes: 0, hour: 24 });
    d.minutes += t.minutes;
    d.hour = Math.min(d.hour, t.hour);
  }

  const slots = [];
  for (const day of PATTERN_DAYS) {
    const fixed = new Set((fixedSessions || []).filter(f => f.day === day).map(f => f.modality));
    const found = [];
    const add = (modalities, entries) => found.push({
      modalities, hour: median(entries.map(e => e.hour)),
      minutes: Math.min(PATTERN_MAX_MINUTES, Math.ceil(median(entries.map(e => e.minutes)) / STEP_MINUTES) * STEP_MINUTES),
    });
    const bySport = Object.fromEntries(PATTERN_MODALITIES.map(m => [m, fixed.has(m) ? {} : (seen[day] || {})[m] || {}]));
    const often = m => Object.keys(bySport[m]).length >= need;
    if (often('strength')) add(['strength'], Object.values(bySport.strength));
    // De ene week fietsen, de andere lopen: samen één vaste trainingsdag. Alleen
    // wie beide op dezelfde dag doet, krijgt twee trainingen.
    const both = Object.keys(bySport.cycling).filter(d => bySport.running[d]).length >= need;
    const either = { ...bySport.running, ...bySport.cycling };
    if (!both && often('cycling') === often('running')) {
      if (Object.keys(either).length >= need) add(['cycling', 'running'], Object.values(either));
    } else for (const m of ['cycling', 'running']) if (often(m)) add([m], Object.values(bySport[m]));
    found.sort((a, b) => a.hour - b.hour);
    // Dagdeel alleen bij meer trainingen op een dag; elk een eigen dagdeel, op volgorde.
    const last = PART_TIMES.length - found.length;
    let next = 0;
    found.forEach((f, i) => {
      const part = Math.min(last + i, Math.max(next, partOfHour(f.hour)));
      next = part + 1;
      slots.push({ day, minutes: f.minutes, modalities: f.modalities, time_of_day: found.length > 1 ? PART_TIMES[part] : null });
    });
  }
  return { weeks, slots };
}

module.exports = { suggestWeekPattern, trainingsFrom, partOfHour, PART_TIMES };
