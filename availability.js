'use strict';
// availability.js — Pure adapter tussen het oude week_availability-JSONB-formaat
// en het nieuwe tweetraps availability_slots-formaat. Geen I/O, geen require van
// pg/db, analoog aan de pure laag in planner.js.

// legacyToSlots({ '2026-07-09': { cycling: true, maxDuration: 90 }, ... })
//   → [{ slot_date, minutes, modalities: ['cycling'], time_of_day: null, source: 'legacy' }, ...]
// Dagen zonder truthy modaliteit (bv. cycling: false) worden overgeslagen.
function legacyToSlots(weekAvailability) {
  const slots = [];
  for (const [date, v] of Object.entries(weekAvailability || {})) {
    if (!v || !v.cycling) continue;
    slots.push({
      slot_date: date,
      minutes: v.maxDuration || 90,
      modalities: ['cycling'],
      time_of_day: null,
      source: 'legacy',
    });
  }
  return slots.sort((a, b) => a.slot_date.localeCompare(b.slot_date));
}

// slotsToLegacyDay([{ minutes, modalities }, ...]) → { cycling: true, maxDuration } | null
// Neemt de slots van één dag. Bij meerdere cycling-slots wint de hoogste minutes.
// Geen cycling-slot → null (dag hoort uit week_availability verwijderd te worden).
function slotsToLegacyDay(slots) {
  const cyclingSlots = (slots || []).filter(s => (s.modalities || []).includes('cycling'));
  if (!cyclingSlots.length) return null;
  const maxDuration = Math.max(...cyclingSlots.map(s => s.minutes));
  return { cycling: true, maxDuration };
}

// toISODate(v): normaliseert een slot_date-waarde naar 'YYYY-MM-DD'.
// pg geeft een DATE-kolom terug als lokale-middernacht-Date. GEEN toISOString()
// gebruiken: dat converteert naar UTC en zou in een positieve UTC-offset
// (bv. Europe/Amsterdam) de datum een dag terugschuiven. Daarom bouwen we de
// string uit de lokale componenten.
function toISODate(v) {
  if (typeof v === 'string') return v.slice(0, 10);
  return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
}

// ── Vast weekpatroon (PM1) ──────────────────────────────────────────────────
// settings.weekPattern = { from: 'YYYY-MM-DD' (maandag), slots: [{ day, minutes,
// modalities, time_of_day, biweekly_from? }] }. biweekly_from (maandag) = om de
// week, in die week en elke tweede week ervoor en erna. Het patroon wordt nergens naar losse dagen
// gekopieerd: mergeAvailabilityView vult er bij het lezen elke dag mee die de
// atleet niet zelf invulde. Een zelf leeggemaakte dag heeft geen rijen en krijgt
// daarom de markering { leeg: true } in week_availability.
const PATTERN_DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const PATTERN_MODALITIES = ['cycling', 'strength', 'running'];
const PATTERN_MIN_MINUTES = 15;   // zelfde invoergrenzen als een tijdvak op Week
const PATTERN_MAX_MINUTES = 360;
const PATTERN_MAX_SLOTS = 21;

// parseWeekPattern(slots, from) → { pattern } of { error }. Strikt: alles of
// niets. Een lege lijst geeft pattern null (geen vast patroon).
function parseWeekPattern(slots, from) {
  if (!Array.isArray(slots) || slots.length > PATTERN_MAX_SLOTS) return { error: `slots moet een lijst van maximaal ${PATTERN_MAX_SLOTS} tijdvakken zijn` };
  const out = [];
  const seen = new Set();
  for (const s of slots) {
    if (!s || !PATTERN_DAYS.includes(s.day)) return { error: 'Kies voor elk tijdvak een dag' };
    if (!Number.isInteger(s.minutes) || s.minutes < PATTERN_MIN_MINUTES || s.minutes > PATTERN_MAX_MINUTES) {
      return { error: `Minuten moeten een geheel getal van ${PATTERN_MIN_MINUTES} tot ${PATTERN_MAX_MINUTES} zijn` };
    }
    if (!Array.isArray(s.modalities) || !s.modalities.length || s.modalities.some(m => !PATTERN_MODALITIES.includes(m))) {
      return { error: 'Kies voor elk tijdvak minstens één sport' };
    }
    const time = s.time_of_day || null;
    if (time !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: 'Starttijd moet HH:MM zijn' };
    // availability_slots kent per dag één tijdvak per starttijd.
    if (time !== null && seen.has(s.day + time)) return { error: 'Twee tijdvakken op dezelfde dag en tijd' };
    seen.add(s.day + time);
    const biweekly = s.biweekly_from || null;
    if (biweekly !== null && !isMonday(biweekly)) return { error: 'Om de week heeft een maandag als beginweek nodig' };
    out.push({ day: s.day, minutes: s.minutes, modalities: PATTERN_MODALITIES.filter(m => s.modalities.includes(m)), time_of_day: time,
               ...(biweekly ? { biweekly_from: biweekly } : {}) });
  }
  out.sort((a, b) => PATTERN_DAYS.indexOf(a.day) - PATTERN_DAYS.indexOf(b.day) || (a.time_of_day || '').localeCompare(b.time_of_day || ''));
  return { pattern: out.length ? { from, slots: out } : null };
}

function hasWeekPattern(pattern) {
  return !!(pattern && Array.isArray(pattern.slots) && pattern.slots.length);
}

const WEEK_MS = 7 * 86400000;

function isMonday(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const d = new Date(date + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === date && d.getUTCDay() === 1;
}

// Geldt een tijdvak in de week van deze datum? Zonder biweekly_from altijd.
function inPatternWeek(slot, date) {
  if (!slot.biweekly_from) return true;
  return Math.floor((Date.parse(date + 'T00:00:00Z') - Date.parse(slot.biweekly_from + 'T00:00:00Z')) / WEEK_MS) % 2 === 0;
}

// Tijdvakken van het patroon op één datum; vóór pattern.from geldt het niet.
function patternSlotsForDate(pattern, date) {
  if (!hasWeekPattern(pattern) || (pattern.from && date < pattern.from)) return [];
  const day = PATTERN_DAYS[(new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7];
  return pattern.slots.filter(s => s.day === day && inPatternWeek(s, date)).map(s => ({
    slot_date: date, minutes: s.minutes, modalities: [...s.modalities], time_of_day: s.time_of_day ?? null, source: 'pattern',
  }));
}

// Zijn deze tijdvakken gelijk aan het patroon van die dag? Dan hoeft de dag niet
// los bewaard te worden en blijft hij het patroon volgen (ook na Ongedaan in Coach).
function dayFollowsPattern(slots, pattern, date) {
  if (!hasWeekPattern(pattern) || (pattern.from && date < pattern.from)) return false;
  const key = list => JSON.stringify(list.map(s => [s.time_of_day || '', Number(s.minutes), [...(s.modalities || [])].sort()]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
  return key(slots || []) === key(patternSlotsForDate(pattern, date));
}

// Nieuwe week_availability na het opslaan van één dag: de fietsspiegel, en bij
// een vast patroon de markering voor een bewust lege dag. Zonder patroon
// verandert er niets aan wat er altijd al werd weggeschreven.
function mirrorDay(weekAvailability, date, slots, pattern) {
  const wa = { ...(weekAvailability || {}) };
  delete wa[date];
  if (dayFollowsPattern(slots, pattern, date)) return wa;
  const mirror = slotsToLegacyDay(slots);
  if (mirror !== null) wa[date] = mirror;
  else if (!(slots || []).length && hasWeekPattern(pattern)) wa[date] = { leeg: true };
  return wa;
}

// mergeAvailabilityView(dbSlots, weekAvailability, from, to, pattern)
//   → union van availability_slots, de legacy-spiegel en het vaste weekpatroon,
//   gededupliceerd per dag (dbSlots winnen, dan de spiegel, dan het patroon),
//   gesorteerd op datum. Enige leesadapter voor beschikbaarheid.
function mergeAvailabilityView(dbSlots, weekAvailability, from, to, pattern = null) {
  const normalized = (dbSlots || []).map(s => ({ ...s, slot_date: toISODate(s.slot_date) }));
  const seenDates = new Set(normalized.map(s => s.slot_date));
  const legacySlots = legacyToSlots(weekAvailability)
    .filter(s => s.slot_date >= from && s.slot_date <= to && !seenDates.has(s.slot_date));

  const all = [...normalized, ...legacySlots];
  if (hasWeekPattern(pattern)) {
    const filled = new Set(all.map(s => s.slot_date));
    for (let ms = Date.parse(from + 'T00:00:00Z'); ms <= Date.parse(to + 'T00:00:00Z'); ms += 86400000) {
      const date = new Date(ms).toISOString().slice(0, 10);
      if (filled.has(date) || (weekAvailability || {})[date]?.leeg) continue;
      all.push(...patternSlotsForDate(pattern, date));
    }
  }
  all.sort((a, b) => a.slot_date.localeCompare(b.slot_date));
  return all;
}

// ── Urenbudget ──────────────────────────────────────────────────────────────
// Uren duurtraining in een week: tijdvakken voor fietsen of lopen (een tijdvak
// zonder sport telt mee, een krachttijdvak niet, C5n) plus de vaste ritten en
// loopjes (users.patterns). Een vaste sessie op een dag met een tijdvak voor
// alleen diezelfde sport neemt dat tijdvak in en telt alleen voor wat hij langer is.
// slots en fixed: [{ key, minutes, modalities }] met key = dag of datum.
function enduranceHours(slots, fixed) {
  const isEndurance = mods => !Array.isArray(mods) || !mods.length || mods.includes('cycling') || mods.includes('running');
  const open = slots.filter(s => isEndurance(s.modalities)).map(s => ({ ...s }));
  let minutes = open.reduce((t, s) => t + s.minutes, 0);
  for (const f of fixed) {
    if (!isEndurance(f.modalities)) continue;
    const i = open.findIndex(s => s.key === f.key && (s.modalities || []).length === 1 && s.modalities[0] === f.modalities[0]);
    minutes += Math.max(0, f.minutes - (i === -1 ? 0 : open[i].minutes));
    if (i !== -1) open.splice(i, 1);
  }
  return minutes / 60;
}

// Weekuren voor het weekdoel (canon:PER-11). Met een vast weekpatroon zijn dat de
// uren van het patroon: een eigenschap van de atleet, geen uitkomst van één
// drukke of lege week. Om de week telt als gemiddelde van beide weken. Zonder
// patroon tellen de tijdvakken van de week van monday.
function weeklyEnduranceHours({ pattern, fixedSessions, view, monday }) {
  const fixed = fixedSessions || [];
  const asFixed = (f, key) => ({ key, minutes: Number(f.duration) || 0, modalities: [f.modality] });
  const dateOf = day => new Date(Date.parse(monday + 'T00:00:00Z') + PATTERN_DAYS.indexOf(day) * 86400000).toISOString().slice(0, 10);
  if (hasWeekPattern(pattern)) {
    const week = shift => pattern.slots
      .filter(s => inPatternWeek(s, new Date(Date.parse(monday + 'T00:00:00Z') + shift * WEEK_MS).toISOString().slice(0, 10)))
      .map(s => ({ key: s.day, minutes: s.minutes, modalities: s.modalities }));
    const list = fixed.map(f => asFixed(f, f.day));
    return (enduranceHours(week(0), list) + enduranceHours(week(1), list)) / 2;
  }
  return enduranceHours(
    (view || []).map(s => ({ key: s.slot_date, minutes: s.minutes, modalities: s.modalities })),
    fixed.filter(f => !(f.skipDates || []).includes(dateOf(f.day))).map(f => asFixed(f, dateOf(f.day))));
}

module.exports = { weeklyEnduranceHours, isMonday, PATTERN_DAYS, PATTERN_MODALITIES, PATTERN_MIN_MINUTES, PATTERN_MAX_MINUTES, legacyToSlots, slotsToLegacyDay, toISODate, mergeAvailabilityView, parseWeekPattern, hasWeekPattern, patternSlotsForDate, dayFollowsPattern, mirrorDay };
