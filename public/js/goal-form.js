// Doelformulier met eventprofiel (EP5, Planning-tab).
// Canon: docs/PeakForm_Trainingstheorie.md, sectie "Specificiteit per
// eventtype". De engine (validateEventProfile, deriveEventProfile) is de bron
// voor wat de velden betekenen; dit bestand vult alleen het formulier in en
// rekent bij hardlopen afstand + doeltijd of doeltempo om naar minuten.
// De startwaarden per snelkeuze zijn typische waarden (geen literatuur) die
// de atleet daarna aanpast. Eén bron: de browser leest window.PFGoalForm, de
// tests require() dit bestand.
(function (root) {
  'use strict';

  const PROFILE_FIELDS = Object.freeze(['duration_min', 'elevation_m', 'effort_pattern', 'days', 'surface', 'preset']);

  // Sleutels gelijk aan engine.EVENT_PROFILE_PRESETS. Lopen: afstand in km en
  // een doeltijd in minuten; duration_min volgt daaruit.
  const PRESETS = Object.freeze({
    cycling: Object.freeze([
      { key: 'prologue',      label: 'Proloog',          duration_min: 6,   elevation_m: 30,   effort_pattern: 'steady',   days: 1, surface: 'road' },
      { key: 'time_trial',    label: 'Tijdrit',          duration_min: 60,  elevation_m: 150,  effort_pattern: 'steady',   days: 1, surface: 'road' },
      { key: 'hill_climb_tt', label: 'Klimtijdrit',      duration_min: 30,  elevation_m: 600,  effort_pattern: 'steady',   days: 1, surface: 'road' },
      { key: 'criterium',     label: 'Criterium',        duration_min: 60,  elevation_m: 50,   effort_pattern: 'variable', days: 1, surface: 'road' },
      { key: 'road_race',     label: 'Wegwedstrijd',     duration_min: 180, elevation_m: 1200, effort_pattern: 'variable', days: 1, surface: 'road' },
      { key: 'gran_fondo',    label: 'Granfondo of klimtocht', duration_min: 360, elevation_m: 3500, effort_pattern: 'steady', days: 1, surface: 'road' },
    ]),
    running: Object.freeze([
      { key: '5k',            label: '5 km',             distance_km: 5,     goal_min: 25,  elevation_m: 30,  effort_pattern: 'steady',   days: 1, surface: 'road' },
      { key: '10k',           label: '10 km',            distance_km: 10,    goal_min: 52,  elevation_m: 50,  effort_pattern: 'steady',   days: 1, surface: 'road' },
      { key: 'half_marathon', label: 'Halve marathon',   distance_km: 21.1,  goal_min: 115, elevation_m: 100, effort_pattern: 'steady',   days: 1, surface: 'road' },
      { key: 'marathon',      label: 'Marathon',         distance_km: 42.2,  goal_min: 240, elevation_m: 150, effort_pattern: 'steady',   days: 1, surface: 'road' },
      { key: 'trail',         label: 'Trail',            distance_km: 25,    goal_min: 180, elevation_m: 800, effort_pattern: 'variable', days: 1, surface: 'trail' },
    ]),
  });

  const SURFACES = Object.freeze({
    cycling: Object.freeze([['road', 'Weg'], ['gravel', 'Gravel'], ['mtb', 'MTB']]),
    running: Object.freeze([['road', 'Weg'], ['trail', 'Trail']]),
  });
  const EFFORTS = Object.freeze([['steady', 'Constant'], ['variable', 'Wisselend']]);

  function presetFor(sport, key) {
    return (PRESETS[sport === 'running' ? 'running' : 'cycling'] || []).find(p => p.key === key) || null;
  }

  // De naam bij een andere loopafstand. Een naam die alleen de afstand noemt ("10 km",
  // "Halve marathon") gaat mee, een eigen naam ("Singelloop", "10 km Rotterdam") blijft.
  const DISTANCE_NAME = /^(?:\d+(?:[.,]\d+)?\s*(?:k|km|kilometer)|(?:halve |hele )?marathon)$/i;
  function nameForPreset(name, key) {
    const p = PRESETS.running.find(x => x.key === key && x.surface === 'road');
    return p && DISTANCE_NAME.test(String(name || '').trim()) ? p.label : name;
  }

  // Een loopafstand zonder eigen snelkeuze volgt de eerstvolgende langere uit de
  // canon (LOP-20 kent vier afstanden); dat is een keuze, geen canonregel.
  function runPresetForKm(km) {
    const list = PRESETS.running.filter(p => p.surface === 'road');
    return (list.find(p => km <= p.distance_km) || list[list.length - 1]).key;
  }

  // "1:55:00" (u:mm:ss), "52:30" (mm:ss, zoals een loophorloge) of "52"
  // (minuten). Geeft seconden of null.
  function parseClock(str) {
    const s = String(str == null ? '' : str).trim().replace(',', '.');
    if (!s) return null;
    if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s) * 60);
    const parts = s.split(':');
    if (parts.length < 2 || parts.length > 3 || parts.some(p => !/^\d+$/.test(p))) return null;
    const n = parts.map(Number);
    if (n.slice(1).some(v => v > 59)) return null;
    return parts.length === 3 ? n[0] * 3600 + n[1] * 60 + n[2] : n[0] * 60 + n[1];
  }

  function formatClock(sec, withHours) {
    if (sec == null || !isFinite(sec) || sec < 0) return '';
    const t = Math.round(sec);
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    const pad = v => String(v).padStart(2, '0');
    return h > 0 || withHours ? h + ':' + pad(m) + ':' + pad(s) : m + ':' + pad(s);
  }

  function parseKm(v) {
    const n = Number(String(v == null ? '' : v).trim().replace(',', '.'));
    return String(v == null ? '' : v).trim() !== '' && isFinite(n) && n > 0 ? n : null;
  }

  // Lopen: duur in hele minuten uit doeltijd, of anders uit afstand × tempo.
  // Doeltijd wint, want dat is wat de atleet als doel opgeeft.
  function runDurationMin({ distance_km, goal_time, pace } = {}) {
    const time = parseClock(goal_time);
    if (time != null && time > 0) return Math.max(1, Math.round(time / 60));
    const km = parseKm(distance_km);
    const p = parseClock(pace);
    if (km != null && p != null && p > 0) return Math.max(1, Math.round(km * p / 60));
    return null;
  }

  // Tempo per km uit afstand en doeltijd (en omgekeerd), voor de live
  // omrekening in het formulier.
  function paceFromTime(distance_km, goal_time) {
    const km = parseKm(distance_km), t = parseClock(goal_time);
    return km != null && t != null && t > 0 ? formatClock(t / km) : '';
  }
  function timeFromPace(distance_km, pace) {
    const km = parseKm(distance_km), p = parseClock(pace);
    return km != null && p != null && p > 0 ? formatClock(km * p, true) : '';
  }

  const intOrNull = v => {
    const s = String(v == null ? '' : v).trim();
    if (s === '') return null;
    const n = Number(s.replace(',', '.'));
    // Geen getal: ongewijzigd door, zodat de server het met reden weigert
    // in plaats van dat het veld stil gewist wordt.
    return isFinite(n) ? Math.round(n) : s;
  };

  // Formulierwaarden naar de body voor POST/PUT. Alle zes profielvelden gaan
  // altijd mee (null wist), want PUT zet alleen velden die in de body staan.
  function buildGoalBody(f) {
    const sport = f.sport === 'running' ? 'running' : 'cycling';
    const duration = sport === 'running'
      ? runDurationMin({ distance_km: f.distance_km, goal_time: f.goal_time, pace: f.pace })
      : intOrNull(f.duration_min);
    const body = {
      name: String(f.name || '').trim(),
      date: f.date || '',
      priority: f.priority,
      sport,
      duration_min: duration,
      elevation_m: intOrNull(f.elevation_m),
      effort_pattern: f.effort_pattern || null,
      days: intOrNull(f.days),
      surface: f.surface || null,
      preset: f.preset || null,
    };
    return body;
  }

  // Doel naar formulierwaarden. Lopen heeft geen afstandskolom: afstand komt
  // uit de snelkeuze, de doeltijd uit duration_min.
  function formFromGoal(e) {
    const sport = e && e.sport === 'running' ? 'running' : 'cycling';
    const out = {
      name: (e && e.name) || '', date: (e && e.date) || '', priority: (e && e.priority) || 'B', sport,
      preset: (e && e.preset) || '', duration_min: e && e.duration_min != null ? String(e.duration_min) : '',
      elevation_m: e && e.elevation_m != null ? String(e.elevation_m) : '',
      effort_pattern: (e && e.effort_pattern) || '', days: e && e.days != null ? String(e.days) : '',
      surface: (e && e.surface) || '', distance_km: '', goal_time: '', pace: '',
    };
    if (sport === 'running') {
      const p = presetFor('running', out.preset);
      if (p) out.distance_km = String(p.distance_km).replace('.', ',');
      if (e && e.duration_min != null) out.goal_time = formatClock(e.duration_min * 60, true);
      out.pace = paceFromTime(out.distance_km, out.goal_time);
    }
    return out;
  }

  // Snelkeuze vult alle velden in; de atleet past ze daarna aan.
  function applyPreset(form, key) {
    const p = presetFor(form.sport, key);
    const out = Object.assign({}, form, { preset: p ? p.key : '' });
    if (!p) return out;
    out.elevation_m = String(p.elevation_m);
    out.effort_pattern = p.effort_pattern;
    out.days = String(p.days);
    out.surface = p.surface;
    if (form.sport === 'running') {
      out.distance_km = String(p.distance_km).replace('.', ',');
      out.goal_time = formatClock(p.goal_min * 60, true);
      out.pace = paceFromTime(out.distance_km, out.goal_time);
      out.duration_min = String(p.goal_min);
    } else {
      out.duration_min = String(p.duration_min);
    }
    return out;
  }

  // Korte omschrijving voor de doelenlijst, alleen uit opgeslagen velden.
  function profileSummary(e) {
    if (!e) return '';
    const parts = [];
    const p = presetFor(e.sport, e.preset);
    if (p) parts.push(p.label.toLowerCase());
    if (e.duration_min != null) parts.push(e.duration_min >= 120 ? formatClock(e.duration_min * 60, true).slice(0, -3) + ' u' : e.duration_min + ' min');
    if (e.elevation_m != null && e.elevation_m > 0) parts.push(e.elevation_m + ' hm');
    if (e.effort_pattern === 'variable' && !(p && p.effort_pattern === 'variable')) parts.push('wisselend');
    if (e.days != null && e.days > 1) parts.push(e.days + ' dagen');
    return parts.join(' · ');
  }

  // Opslaan en verwijderen met de afhandeling van een doel dat al weg is.
  // api(path, opts) gooit bij !ok een Error met .message = serverreden en
  // .status. Uitkomst: { ok, list, close, message }. list is de verse lijst
  // (of null als die niet op te halen was); close betekent formulier dicht.
  async function refreshAfterMissing(api) {
    try { const r = await api('/api/goal-events'); return (r && r.goalEvents) || null; } catch (_) { return null; }
  }
  async function submitGoal(api, id, body) {
    try {
      const res = await api(id != null ? '/api/goal-events/' + id : '/api/goal-events',
        { method: id != null ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return { ok: true, list: (res && res.goalEvents) || null, close: true, message: '' };
    } catch (err) {
      if (err && err.status === 404) return { ok: false, list: await refreshAfterMissing(api), close: true, message: 'Dit doel bestaat niet meer.' };
      return { ok: false, list: null, close: false, message: (err && err.message) || 'Opslaan mislukt.' };
    }
  }
  async function deleteGoal(api, id) {
    try {
      const res = await api('/api/goal-events/' + id, { method: 'DELETE' });
      return { ok: true, list: (res && res.goalEvents) || null, close: true, message: '' };
    } catch (err) {
      // Al weg (andere tab, dubbele klik): het doel is wat de gebruiker wilde.
      if (err && err.status === 404) return { ok: true, list: await refreshAfterMissing(api), close: true, message: '' };
      return { ok: false, list: null, close: false, message: (err && err.message) || 'Verwijderen mislukt.' };
    }
  }

  // Het formulier blijft alleen open voor een doel dat nog in de lijst staat.
  function stillExists(list, id) {
    return id == null || (Array.isArray(list) && list.some(e => e.id === id));
  }

  const api = {
    PROFILE_FIELDS, PRESETS, SURFACES, EFFORTS, presetFor, nameForPreset, runPresetForKm, parseClock, formatClock, runDurationMin,
    paceFromTime, timeFromPace, buildGoalBody, formFromGoal, applyPreset, profileSummary,
    submitGoal, deleteGoal, stillExists,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PFGoalForm = api;
})(typeof window !== 'undefined' ? window : this);
