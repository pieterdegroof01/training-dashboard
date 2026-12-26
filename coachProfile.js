'use strict';
// Coachprofiel (P1, voorstel coach-profiel). Puur, geen I/O.
//
// Eén profiel = de geheugenkaart. Elke knoop is een hoofdstuk met twee soorten
// regels:
//   origin 'site'      live gelezen uit PeakForm bij elke aanroep (instellingen,
//                      doelen, beschikbaarheid, bronnen, literatuurtitels). Nooit
//                      gekopieerd naar coach_memory; href wijst naar de plek waar
//                      de atleet het aanpast.
//   origin 'geheugen'  coach_memory: eigen woorden en afspraken uit gesprekken.
// Engine-uitvoer (CTL/ATL/TSB, rolling FTP, readiness, kcal-/macrodoelen van de
// engine) hoort hier niet: die staat vers in het engine-blok van de prompt.
// Een leeg veld geeft geen regel, nooit "onbekend".

const coachMemory = require('./coachMemory');
const { describeFixedSessions } = require('./planner');
const bronnen = require('./bronnen');
const nutritionPhase = require('./nutritionPhase');

// Volgorde van de kaart. Elke geheugencategorie is precies één knoop.
const NODES = Object.freeze([
  { key: 'doel', label: 'Doel' },
  { key: 'lichaam', label: 'Lichaam en drempels' },
  { key: 'beschikbaarheid', label: 'Beschikbaarheid' },
  { key: 'voorkeur', label: 'Voorkeur' },
  { key: 'achtergrond', label: 'Achtergrond' },
  { key: 'blessure', label: 'Blessure' },
  { key: 'gevoel', label: 'Gevoel' },
  { key: 'afspraak', label: 'Afspraak' },
]);

// Waar de atleet een site-regel aanpast (SPA-routes uit TAB_ROUTES).
const HREF = Object.freeze({
  doelen: '/doelen', instellingen: '/instellingen', week: '/week', voeding: '/voeding', coach: '/coach',
});

const AVAILABILITY_DAYS = 14;

const DAY_NL = { monday: 'ma', tuesday: 'di', wednesday: 'wo', thursday: 'do', friday: 'vr', saturday: 'za', sunday: 'zo' };
const WEEKDAY_SHORT = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
const SPORT_NL = { cycling: 'fietsen', running: 'hardlopen', strength: 'kracht' };
const MODALITY_NL = { cycling: 'fiets', running: 'lopen', strength: 'kracht' };
const PATTERN_NL = { steady: 'gelijkmatig', variable: 'wisselend' };
const SURFACE_NL = { road: 'weg', gravel: 'gravel', mtb: 'mountainbike', trail: 'trail' };
const PRESET_NL = {
  prologue: 'proloog', time_trial: 'tijdrit', hill_climb_tt: 'klimtijdrit', criterium: 'criterium',
  road_race: 'wegwedstrijd', gran_fondo: 'gran fondo', '5k': '5 km', '10k': '10 km',
  half_marathon: 'halve marathon', marathon: 'marathon', trail: 'trailrun',
};
const MODE_NL = {
  base: 'aerobe basis opbouwen', ftp: 'FTP / drempel verbeteren', vo2max: 'VO2max verbeteren',
  fatloss: 'vetverlies met behoud vermogen', maintenance: 'onderhoud (weinig tijd)',
  strength: 'sterker worden (kracht als hoofddoel)', hypertrophy: 'meer spiermassa (kracht als hoofddoel)',
};
const MEAL_NL = [['Breakfast', 'ontbijt'], ['Snack', 'tussendoor'], ['Lunch', 'lunch'], ['Dinner', 'diner'], ['Bedtime', 'voor het slapen']];

const str = v => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
const pos = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
const nlNum = n => String(n).replace('.', ',');

function addDays(iso, n) {
  return new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
}
function shortDate(iso) {
  return `${WEEKDAY_SHORT[new Date(iso + 'T12:00:00Z').getUTCDay()]} ${iso.slice(8, 10)}-${iso.slice(5, 7)}`;
}
function minutesText(min) {
  const m = Math.round(min), h = Math.floor(m / 60), r = m % 60;
  if (!h) return `${r} min`;
  return r ? `${h} u ${r} min` : `${h} u`;
}
function paceText(sec) {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} per km`;
}

// display: optionele kortere tekst voor de kaart (P2) waar text promptwoorden bevat.
const site = (node, sourceKey, href, text, display) => ({ node, text, origin: 'site', sourceKey, href, ...(display ? { display } : {}) });

// ── Doel ────────────────────────────────────────────────────────────────────
function goalEventLine(g, todayISO) {
  const parts = [];
  const dur = pos(g.duration_min);
  if (dur) parts.push(`duur ${minutesText(dur)}${pos(g.days) > 1 ? ' per dag' : ''}`);
  if (pos(g.days) > 1) parts.push(`${g.days} dagen`);
  if (g.elevation_m != null && Number(g.elevation_m) >= 0 && g.elevation_m !== '') parts.push(`${Math.round(Number(g.elevation_m))} hoogtemeters`);
  if (PATTERN_NL[g.effort_pattern]) parts.push(`inspanning ${PATTERN_NL[g.effort_pattern]}`);
  if (SURFACE_NL[g.surface]) parts.push(`ondergrond ${SURFACE_NL[g.surface]}`);
  if (PRESET_NL[g.preset]) parts.push(`soort ${PRESET_NL[g.preset]}`);
  const weeks = todayISO && g.date ? Math.floor((Date.parse(g.date) - Date.parse(todayISO)) / (7 * 864e5)) : null;
  const when = `${g.date}${weeks != null && weeks >= 0 ? `, over ${weeks} ${weeks === 1 ? 'week' : 'weken'}` : ''}`;
  const name = str(g.name) || 'Doel zonder naam';
  return `${g.priority || 'B'}-doel: ${name} op ${when} (${SPORT_NL[g.sport] || g.sport})${parts.length ? '; ' + parts.join(', ') : ''}`;
}

function doelLines({ goals = {}, settings = {}, goalEvents = [], today }) {
  const out = [];
  for (const g of goalEvents || []) {
    if (!g || !g.date || (today && g.date < today)) continue;
    out.push(site('doel', `goal_event:${g.id}`, HREF.doelen, goalEventLine(g, today)));
  }
  const primary = str(goals.primary || goals.primaryGoal);
  if (primary) out.push(site('doel', 'goals.primary', HREF.doelen, `Hoofddoel: ${primary}`));
  if (MODE_NL[goals.mode]) out.push(site('doel', 'goals.mode', HREF.doelen, `Trainingsfocus: ${MODE_NL[goals.mode]}`));
  const timeline = str(goals.timeline);
  if (timeline) out.push(site('doel', 'goals.timeline', HREF.doelen, `Termijn: ${timeline}`));
  const wt = str(goals.weightTarget);
  if (wt) out.push(site('doel', 'goals.weightTarget', HREF.doelen,
    `Streefgewicht: ${wt} kg${str(goals.weightTargetDate) ? ` (bereiken op ${str(goals.weightTargetDate)})` : ''}`));
  const phase = nutritionPhase.nutritionPhase(settings, today);
  if (phase) out.push(site('doel', 'settings.nutritionPhase', HREF.doelen,
    `Voedingsfase: ${nutritionPhase.LABEL[phase.fase]}${phase.sinds ? ` sinds ${phase.sinds}` : ''}`));
  // Afvaltempo hoort alleen bij een cut; buiten een cut zou de regel misleiden.
  const loss = pos(settings.targetWeightLossPerWeek);
  if (loss && (!phase || nutritionPhase.isCut(phase))) out.push(site('doel', 'settings.targetWeightLossPerWeek', HREF.doelen, `Gewenst afvaltempo: ${nlNum(loss)} kg per week`));
  const kcal = pos(settings.targetKcalPerDay);
  if (kcal) out.push(site('doel', 'settings.targetKcalPerDay', HREF.doelen, `Zelf ingesteld kcal-doel: ${Math.round(kcal)} kcal per dag`));
  const context = str(goals.context);
  if (context) out.push(site('doel', 'goals.context', HREF.doelen, `Context bij de doelen: ${context}`));
  const notes = str(goals.notes);
  if (notes) out.push(site('doel', 'goals.notes', HREF.doelen, `Notitie bij de doelen: ${notes}`));
  return out;
}

// ── Lichaam en drempels ─────────────────────────────────────────────────────
// Ingestelde waarden, niet wat de engine eruit afleidt.
function latestWeight(weight, todayISO) {
  let best = null;
  for (const [d, kg] of Object.entries(weight || {})) {
    if (todayISO && d > todayISO) continue;
    if (!pos(kg)) continue;
    if (!best || d > best.date) best = { date: d, kg: Number(kg) };
  }
  return best;
}

function lichaamLines({ settings = {}, weight = {}, today }) {
  const out = [];
  const I = HREF.instellingen;
  const age = pos(settings.age);
  if (age) out.push(site('lichaam', 'settings.age', I, `Leeftijd: ${Math.round(age)} jaar`));
  const height = pos(settings.height ?? settings.heightCm);
  if (height) out.push(site('lichaam', 'settings.height', I, `Lengte: ${Math.round(height)} cm`));
  const w = latestWeight(weight, today);
  if (w) out.push(site('lichaam', 'weights', HREF.voeding, `Laatst gemeten gewicht: ${nlNum(Math.round(w.kg * 10) / 10)} kg (${w.date})`));
  const lthr = pos(settings.lthr);
  if (lthr) out.push(site('lichaam', 'settings.lthr', I, `LTHR fiets (ingesteld): ${Math.round(lthr)} bpm`));
  const lthrRun = pos(settings.lthrRun);
  if (lthrRun) out.push(site('lichaam', 'settings.lthrRun', I, `LTHR hardlopen (ingesteld): ${Math.round(lthrRun)} bpm`));
  const pace = pos(settings.thresholdPace);
  if (pace) out.push(site('lichaam', 'settings.thresholdPace', I, `Drempeltempo hardlopen (ingesteld): ${paceText(pace)}`));
  const hrMax = pos(settings.hrMax);
  if (hrMax) out.push(site('lichaam', 'settings.hrMax', I, `Maximale hartslag (ingesteld): ${Math.round(hrMax)} bpm`));
  const ftp = pos(settings.ftp);
  if (ftp) out.push(site('lichaam', 'settings.ftp', I, `FTP ingesteld${settings.ftpDate ? ' op ' + settings.ftpDate : ', testdatum onbekend'} (geldt 84 dagen; een hogere waarde uit een gemeten rit van de afgelopen 60 dagen gaat voor): ${Math.round(ftp)} W`));
  return out;
}

// ── Beschikbaarheid ─────────────────────────────────────────────────────────
function beschikbaarheidLines({ settings = {}, patterns = [], availabilitySlots = [], today }) {
  const out = [];
  // Met een vast weekpatroon vervallen de losse velden uit weekCapacity.
  const pattern = settings.weekPattern && settings.weekPattern.slots || [];
  const wc = pattern.length ? {} : settings.weekCapacity || {};
  if (pattern.length) {
    const sport = { cycling: 'fietsen', running: 'lopen', strength: 'kracht' };
    out.push(site('beschikbaarheid', 'settings.weekPattern', HREF.doelen, 'Vaste week (tijd per dag is een maximum): ' + pattern.map(s =>
      `${DAY_NL[s.day]}${s.time_of_day ? ' ' + s.time_of_day : ''} ${s.minutes} min ${s.modalities.map(m => sport[m]).join(' of ')}${s.biweekly_from ? ' (om de week)' : ''}`).join('; ')));
  }
  const hours = pos(wc.hours);
  if (hours) out.push(site('beschikbaarheid', 'settings.weekCapacity.hours', HREF.doelen, `Weekcapaciteit: ${nlNum(hours)} uur training per week`));
  const ss = Number(wc.strengthSessions);
  if (Number.isFinite(ss) && wc.strengthSessions !== '' && wc.strengthSessions != null) {
    out.push(site('beschikbaarheid', 'settings.weekCapacity.strengthSessions', HREF.doelen, `Krachtsessies per week: ${ss}`));
  }
  const days = (Array.isArray(wc.preferredDays) ? wc.preferredDays : []).map(d => DAY_NL[d]).filter(Boolean);
  if (days.length) out.push(site('beschikbaarheid', 'settings.weekCapacity.preferredDays', HREF.doelen, `Voorkeursdagen om te trainen: ${days.join(', ')}`));
  const fixed = describeFixedSessions(patterns || []);
  if (fixed) out.push(site('beschikbaarheid', 'patterns', HREF.doelen, `Vaste sessies (de planner plant eromheen): ${fixed}`));
  if (today) {
    const end = addDays(today, AVAILABILITY_DAYS - 1);
    const slots = (availabilitySlots || [])
      .filter(s => s && s.slot_date >= today && s.slot_date <= end && pos(s.minutes))
      .sort((a, b) => (a.slot_date + (a.time_of_day || '')).localeCompare(b.slot_date + (b.time_of_day || '')));
    if (slots.length) {
      const txt = slots.map(s => {
        const extra = [(s.modalities || []).map(m => MODALITY_NL[m] || m).join('/'), s.time_of_day ? 'vanaf ' + s.time_of_day : ''].filter(Boolean).join(', ');
        return `${shortDate(s.slot_date)} ${minutesText(s.minutes)}${extra ? ` (${extra})` : ''}`;
      }).join('; ');
      out.push(site('beschikbaarheid', 'availability_slots', HREF.week, `Opgegeven tijd vandaag t/m ${shortDate(end)}: ${txt}`));
    }
  }
  return out;
}

// ── Voorkeur ────────────────────────────────────────────────────────────────
function voorkeurLines({ settings = {} }) {
  const out = [];
  const mt = settings.mealTimes || {};
  const part = prefix => MEAL_NL.map(([k, nl]) => (str(mt[prefix + k]) ? `${nl} ${str(mt[prefix + k])}` : null)).filter(Boolean).join(', ');
  const wd = part('weekday'), we = part('weekend');
  if (wd) out.push(site('voorkeur', 'settings.mealTimes.weekday', HREF.voeding, `Maaltijdtijden doordeweeks: ${wd}`));
  if (we) out.push(site('voorkeur', 'settings.mealTimes.weekend', HREF.voeding, `Maaltijdtijden weekend: ${we}`));
  return out;
}

// ── Achtergrond ─────────────────────────────────────────────────────────────
// bronStatus: optioneel de uitkomst van bronnen.evaluateBronnen; dan komt een
// verouderde bron met reden mee.
function achtergrondLines({ settings = {}, literature = [], bronStatus = null }) {
  const out = [];
  const defs = bronnen.BRONNEN.filter(b => b.id !== 'handmatig' && b.id !== 'coach');
  const linked = defs.filter(b => b.synchroniseerbaar);
  const manual = defs.filter(b => !b.synchroniseerbaar);
  if (linked.length) out.push(site('achtergrond', 'bronnen.gekoppeld', HREF.instellingen,
    `Gekoppelde bronnen: ${linked.map(b => `${b.label} (${b.levert})`).join('; ')}`));
  // B4: met Garmin gekoppeld is er wel een slaaptracker; HRV en rusthartslag
  // worden alleen opgeslagen (nog niet in readiness, eerst een canonsectie).
  const tracker = linked.some(b => b.id === 'garmin')
    ? 'Slaap komt via Garmin binnen; HRV en rusthartslag worden alleen opgeslagen en nog nergens in meegerekend.'
    : 'Er is geen slaaptracker of hartslagvariabiliteit gekoppeld.';
  if (manual.length) out.push(site('achtergrond', 'bronnen.zonder_koppeling', HREF.instellingen,
    `Zonder automatische koppeling: ${manual.map(b => `${b.label} (${b.manier})`).join('; ')}. ${tracker}`));
  for (const b of bronStatus || []) {
    if (!b || b.id === 'handmatig' || b.id === 'coach') continue;
    if (b.status === 'verouderd') out.push(site('achtergrond', `bronnen.${b.id}`, HREF.instellingen, `${b.label} loopt achter: ${str(b.reden) || 'verouderd'}`));
    else if (b.status === 'geen_data') out.push(site('achtergrond', `bronnen.${b.id}`, HREF.instellingen, `${b.label}: nog geen gegevens binnen`));
  }
  const ps = str(settings.unreliablePowerStart), pe = str(settings.unreliablePowerEnd);
  if (ps && pe) out.push(site('achtergrond', 'settings.unreliablePower', HREF.instellingen,
    `Vermogensmeter onbetrouwbaar van ${ps} t/m ${pe}: vermogen uit die periode telt niet mee`));
  const titles = (literature || []).map(l => str(l?.title)).filter(Boolean);
  if (titles.length) out.push(site('achtergrond', 'literature', HREF.coach,
    `Eigen literatuur van de atleet (inhoud op te vragen met haal_literatuur): ${titles.map(t => `"${t}"`).join('; ')}`,
    `Eigen literatuur: ${titles.map(t => `"${t}"`).join('; ')}`));
  return out;
}

// ── Profiel ─────────────────────────────────────────────────────────────────
function memoryLine(m, keys) {
  return {
    node: m.category, text: m.fact, origin: 'geheugen', sourceKey: `coach_memory:${m.id}`, href: '/coach/geheugen',
    id: m.id, added_by: m.added_by === 'atleet' ? 'atleet' : 'coach', updated_at: m.updated_at || null, expires_at: m.expires_at ? String(m.expires_at).slice(0, 10) : null,
    linked: !!(keys?.size && (m.links || []).some(l => keys.has(l.kind + '|' + l.target))),
  };
}

// Invoer zoals de server hem ophaalt. memories: listCoachMemory (verlopen
// punten vallen weg); keys: coachMemory.topicKeys (M6l) markeert punten die bij
// het onderwerp horen. Geeft { nodes: [{ key, label, lines }] } in kaartvolgorde.
function buildProfile({
  user = {}, settings = null, goalEvents = [], weight = {}, availabilitySlots = [], bronStatus = null,
  memories = [], today = null, keys = null,
} = {}) {
  const s = settings || user.settings || {};
  const siteLines = [
    ...doelLines({ goals: user.goals || {}, settings: s, goalEvents, today }),
    ...lichaamLines({ settings: s, weight, today }),
    ...beschikbaarheidLines({ settings: s, patterns: user.patterns || [], availabilitySlots, today }),
    ...voorkeurLines({ settings: s }),
    ...achtergrondLines({ settings: s, literature: user.literature || [], bronStatus }),
  ];
  const active = today ? coachMemory.activeMemories(memories, today) : (memories || []);
  const memLines = active.map(m => memoryLine(m, keys));
  return {
    nodes: NODES.map(n => ({
      key: n.key, label: n.label,
      lines: [...siteLines.filter(l => l.node === n.key), ...memLines.filter(l => l.node === n.key)],
    })),
  };
}

// Blok voor de systeemprompt (vervangt memoryForPrompt). Punten die bij het
// onderwerp horen staan vooraan en niet nog eens in hun knoop. Lege knopen
// vallen weg. Geen profielregels = lege string.
function profileForPrompt(profile) {
  const nodes = (profile?.nodes || []).filter(n => n.lines.length);
  if (!nodes.length) return '';
  const memText = l => {
    const d = l.updated_at ? new Date(l.updated_at).toISOString().slice(0, 10) : null;
    const tot = l.expires_at ? `geldt t/m ${l.expires_at}` : null;
    const meta = [d, tot].filter(Boolean).join(', ');
    return `${l.text}${meta ? ` (${meta})` : ''}`;
  };
  const lineText = l => (l.origin === 'site' ? `- [site] ${l.text}` : `- [${l.added_by === 'atleet' ? 'zelf' : 'gesprek'}] ${memText(l)}`);
  const label = Object.fromEntries(NODES.map(n => [n.key, n.label]));
  const linked = nodes.flatMap(n => n.lines.filter(l => l.linked));
  const parts = [`COACHPROFIEL VAN DE ATLEET
Alles wat je over de atleet weet buiten de berekende waarden, per onderdeel. [site] = live uit PeakForm (instellingen, doelen, beschikbaarheid, bronnen); verwijs voor aanpassen naar die plek of stel een gegevenswijziging voor. [gesprek] = eigen woorden en afspraken van de atleet uit eerdere gesprekken; [zelf] = door de atleet zelf ingevoerd in zijn profiel. Hij ziet en beheert beide. Houd er rekening mee waar het ertoe doet, maar som het profiel niet op en noem niets dat niet relevant is. Belasting, vorm, rolling FTP, readiness en voedingsdoelen van de engine staan alleen in het engine-blok.`];
  if (linked.length) parts.push(`Hoort bij het onderwerp van dit gesprek (weeg deze het eerst mee):\n${linked.map(l => `- ${label[l.node] || l.node}: ${memText(l)}`).join('\n')}`);
  for (const n of nodes) {
    const rest = n.lines.filter(l => !l.linked);
    if (rest.length) parts.push(`${n.label}\n${rest.map(lineText).join('\n')}`);
  }
  return parts.join('\n\n');
}

module.exports = {
  NODES, HREF, AVAILABILITY_DAYS,
  buildProfile, profileForPrompt,
  doelLines, lichaamLines, beschikbaarheidLines, voorkeurLines, achtergrondLines, latestWeight,
};
