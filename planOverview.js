'use strict';
// Pure helpers voor GET /api/plan/overview (M4, Planning-tab).
// Geen I/O en geen eigen klok: datum en nowMs komen van de aanroeper.

const { deriveMode } = require('./planner');
const { CANON_REGELS, INTENSITY_HARD_MIN_RIDES } = require('./canonConstants.generated');
const canonText = id => CANON_REGELS[id].atleetmelding.tekst;

function addDaysISO(iso, n) {
  return new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
}

// Weektotalen van een dagreeks {YYYY-MM-DD: load}.
//   past:    de `weeksBack` volle weken vóór mondayISO, oudste eerst
//   current: maandag t/m todayISO van de lopende week
function weeklyLoadTotals(dailyETL, mondayISO, todayISO, weeksBack = 8) {
  const daily = dailyETL || {};
  const sum = (from, to) => {
    let t = 0;
    for (let d = from; d <= to; d = addDaysISO(d, 1)) t += Number(daily[d]) || 0;
    return Math.round(t);
  };
  const past = [];
  for (let w = weeksBack; w >= 1; w--) {
    const start = addDaysISO(mondayISO, -7 * w);
    past.push({ week_start: start, tss: sum(start, addDaysISO(start, 6)) });
  }
  return { past, current: { week_start: mondayISO, through: todayISO, tss: sum(mondayISO, todayISO) } };
}

// Welk doeltype de planner volgt en waarom. Spiegelt de mode-resolutie van
// goalsToGoalSet: een expliciete mode wint, anders deriveMode.
function resolveModeInfo(goals, currentWeight, nowMs) {
  const g = goals || {};
  if (g.mode && g.mode !== 'auto') return { mode: g.mode, source: 'manual', reason: 'zelf ingesteld' };
  const mode = deriveMode(g, currentWeight, nowMs);
  const reason = mode === 'event' ? 'er staat een event in de toekomst'
    : mode === 'fatloss' ? 'je zit meer dan 1 kg boven je doelgewicht'
    : 'geen event in de toekomst en geen gewichtsdoel onder je huidige gewicht';
  return { mode, source: 'auto', reason };
}

// Datums waarvoor de Week-tab een fietsplafond nodig heeft: elke plandag plus
// de twee kalenderdagen erna, en vier weken rond de lopende week (mondayISO).
// Zonder die aanvulling krijgt een rustdag na een beendag (geen sleutel in het
// weekplan, of een beensessie die alleen in Hevy staat) geen plafond.
function ceilingDatesForPlan(weekPlan, mondayISO = null) {
  const set = new Set();
  for (const d of Object.keys(weekPlan || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    set.add(d); set.add(addDaysISO(d, 1)); set.add(addDaysISO(d, 2));
  }
  if (mondayISO) for (let i = -28; i < 28; i++) set.add(addDaysISO(mondayISO, i));
  return [...set].sort();
}

// C8: gewichtsdoel met een eigen datum, los van de prestatiedoelen. Puur
// rekenwerk: kg per week die nodig is om op de doeldatum te zijn, en of dat
// sneller is dan 0,7% lichaamsgewicht per week (Garthe et al. 2011, canon
// "Macrodoelen bij concurrent training"). Geen datum of geen gewicht: null.
function weightGoalInfo(goals, currentWeight, todayISO) {
  const g = goals || {};
  const m = g.weightTarget ? String(g.weightTarget).match(/[\d.]+/) : null;
  const target = m ? parseFloat(m[0]) : null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(g.weightTargetDate || '')) ? g.weightTargetDate : null;
  if (target == null || isNaN(target)) return null;
  const out = { target, date, requiredPerWeek: null, aboveGuideline: false };
  if (date && currentWeight > 0 && date > todayISO) {
    const weeks = (Date.parse(date) - Date.parse(todayISO)) / (7 * 86400000);
    const perWeek = (currentWeight - target) / weeks;
    if (perWeek > 0) {
      out.requiredPerWeek = Math.round(perWeek * 100) / 100;
      out.aboveGuideline = perWeek > currentWeight * 0.007;
    }
  }
  return out;
}


// G7: planner-diagnostics van de lopende week als leesbare waarschuwingen voor
// de Planning-tab. De planner (solveWeek) bepaalt wat er knelt; hier alleen
// vertaling naar tekst. Alleen de meldingen die over het eventprofiel gaan;
// een skeleton van een andere week telt niet (dan is er deze week nog niet
// gepland). Getallen komen uit de detailtekst of de structuurvelden van de planner zelf.
const PLAN_NOTES = {
  long_session_short: (c) => {
    const m = /Langste (fiets|loop)slot (\d+) min, richtlijn (\d+)-(\d+) min/.exec(c.detail || '');
    return { tone: 'warn', title: 'Lange sessie korter dan je event vraagt',
      text: m ? 'Je langste ' + (m[1] === 'loop' ? 'loopslot' : 'fietsslot') + ' deze week is ' + m[2] + ' min; voor je event is ' + m[3] + ' tot ' + m[4] + ' min de richtlijn. Maak één dag langer vrij.'
              : 'Je langste slot is korter dan de richtlijn voor je event. Maak één dag langer vrij.' };
  },
  strength_min_not_met: (c) => {
    const m = /(\d+) van minimaal (\d+)/.exec(c.detail || '');
    return { tone: 'warn', title: 'Te weinig kracht voor spierbehoud',
      text: (m ? m[1] + ' van minimaal ' + m[2] + ' krachtsessies geplaatst. ' : 'Minder krachtsessies geplaatst dan het minimum. ') +
        'Bij een lang doel is minstens één zware full-body per week de eis; geef een krachtslot vrij dat niet vlak voor de lange sessie valt.' };
  },
  strength_kept_from_long: (c) => {
    const m = /(\d+) krachtslot\(s\) niet gebruikt: binnen (\d+) u/.exec(c.detail || '');
    const light = /(\d+) krachtslot\(s\) zonder zware benen: binnen (\d+) u/.exec(c.detail || '');
    if (light) return { tone: 'info', title: 'Geen zware benen vlak voor de lange sessie',
      text: (light[1] === '1' ? 'Eén krachtvak valt' : light[1] + ' krachtvakken vallen') + ' op de dag van de lange sessie of binnen ' + light[2] +
            ' uur ervoor. Daar plant PeakForm geen zware benen, zodat je fris aan de lange sessie begint.' };
    return { tone: 'info', title: 'Kracht weggehouden van de lange sessie',
      text: m ? m[1] + (m[1] === '1' ? ' krachtslot valt' : ' krachtsloten vallen') + (m[2] === '0' ? ' op de dag van de lange sessie' : ' binnen ' + m[2] + ' uur vóór de lange sessie') +
                (m[1] === '1' ? ' en is' : ' en zijn') + ' niet gebruikt, zodat je benen fris zijn.'
              : 'Een krachtslot vlak vóór de lange sessie is niet gebruikt, zodat je benen fris zijn.' };
  },
  ride_no_budget: () => ({ tone: 'info', title: 'Een rit minder deze week',
    text: 'De belasting van deze week is klein. Verdeeld over al je fietsvakken worden de ritten te kort, daarom blijft er een vak leeg.' }),
  // Kracht in de week (domeinen INT en KRA).
  strength_lighter: (c) => ({ tone: 'info', title: 'Lichtere krachtweek',
    text: 'De helft van de sets op hetzelfde gewicht, en stop een herhaling eerder dan anders. ' +
      (c.rule === 'KRA-21' ? 'Zo herstel je van de zware weken ervoor.' : 'Zo herstelt je kracht mee met de herstelweek van je duurplan.') }),
  strength_reduced: (c) => ({ tone: 'warn', title: c.placed ? c.placed + ' van ' + c.wanted + ' krachttrainingen deze week' : 'Geen krachttraining deze week',
    text: c.placed === 1 ? canonText('INT-13')
      : c.placed ? 'De andere past niet naast je lange en je harde duursessie.'
      : 'Kracht past deze week niet naast je lange en je harde duursessie. Maak een krachtvak vrij op minstens twee dagen voor je lange sessie.' }),
  strength_no_slot: (c) => (c.wanted ? { tone: 'info', title: c.placed + ' van ' + c.wanted + ' krachttrainingen gepland',
    text: 'Er zijn deze week niet genoeg dagen met een vrij krachtvak van minstens 30 minuten.' } : null),
  strength_slot_too_short: (c) => ({ tone: 'info', title: 'Krachtvak te kort',
    text: 'Een krachttraining duurt minstens ' + c.need + ' minuten; een vak van ' + c.minutes + ' minuten blijft daarom leeg.' }),
  strength_plan_long: (c) => ({ tone: 'info', title: (c.title || 'Je krachttraining') + ' past niet helemaal',
    text: 'Je schema heeft meer sets dan er in ' + c.minutes + ' minuten passen. Doe de belangrijkste oefeningen eerst of maak het vak langer.' }),
  strength_once: () => ({ tone: 'info', title: 'Eén krachttraining per week', text: canonText('KRA-28') }),
  run_quality_no_slot: () => ({ tone: 'warn', title: 'Geen ruimte voor de kwaliteitsloop',
    text: 'Er is geen loopslot op twee of meer dagen afstand van de lange loop. Zonder die afstand plant de planner alleen duurlopen.' }),
  back_to_back_no_slot: () => ({ tone: 'warn', title: 'Geen back-to-back naast de lange rit',
    text: 'Voor je meerdaagse event hoort er een tweede duurrit op de dag vóór of na de lange rit, maar daar is geen fietsslot.' }),
  // Vaste sessies v2 (canon:PER-27). Structuurvelden komen van de planner.
  fixed_role: (c) => ({ tone: 'info',
    title: (c.title || (c.modality === 'running' ? 'Vaste loop' : 'Vaste rit')) + ' telt mee als ' + [c.hard && 'harde', c.long && 'lange'].filter(Boolean).join(' en ') + ' sessie',
    text: [c.hard && 'De planner zet er geen extra harde sessie bij en houdt de rustafstand tot je andere harde sessies aan.',
           c.long && (c.modality === 'running' ? 'Er komt geen tweede lange loop in deze week.' : 'Er komt geen tweede lange rit in deze week.')].filter(Boolean).join(' ') }),
  fixed_adjusted: (c) => {
    const evt = c.label ? c.label.replace(/\b([ABC])-doel/, 'je $1-doel') : 'rond je doel';
    const why = { recovery: 'Herstelweek', taper: 'Taper', event_ceiling: evt.charAt(0).toUpperCase() + evt.slice(1) }[c.reason] || 'Deze week';
    return { tone: 'info', title: (c.title || (c.modality === 'running' ? 'Vaste loop' : 'Vaste rit')) + ' deze week rustiger',
      text: why + (c.modality === 'running' ? ': loop in ' : ': rij mee in ') + (c.toZone || 'Z2') + ' in plaats van ' + (c.fromZone || 'je gewone zone') + '. De duur blijft gelijk.' };
  },
  fixed_over_budget: (c) => ({ tone: 'warn', title: 'Vaste ritten groter dan het weekdoel',
    text: (c.fixedTSS != null && c.weekTarget != null
      ? 'Je vaste ritten zijn samen ' + c.fixedTSS + ' TSS, het weekdoel is ' + c.weekTarget + ' TSS. '
      : 'Je vaste ritten zijn samen groter dan het weekdoel. ') +
      'De planner zet er geen eigen duurwerk meer bij. Sla hem deze week over of rij hem rustiger.' }),
  fixed_skipped: (c) => ({ tone: 'info', title: (c.title || 'Vaste sessie') + ' deze week overgeslagen',
    text: 'Je hebt hem voor deze dag overgeslagen. Staat er die dag een beschikbaar slot, dan plant de planner daar zelf; volgende week staat hij er weer.' }),
  fixed_skipped_event: (c) => ({ tone: 'info', title: (c.title || 'Vaste sessie') + ' vervalt op je wedstrijddag',
    text: 'Op de dag van ' + (c.label ? 'je ' + c.label : 'je wedstrijd') + ' plant PeakForm niets anders. Volgende week staat hij er weer.' }),
  // canon:PER-30: vaste loop op een dag zonder lopen na een doel.
  run_blocked_after_event: (c) => ({ tone: 'info', title: (c.title || 'Vaste loop') + ' vervalt: herstel na je doel',
    text: 'Na een loopwedstrijd herstellen je benen sneller zonder te lopen (Sherman 1984). ' +
      (c.label ? 'Deze dag is ' + c.label.replace(/\b([ABC])-doel/, 'je $1-doel') + '. ' : '') +
      'Rustig fietsen tot Z2 mag wel. Volgende week staat hij er weer.' }),
  downhill_no_room: (c) => {
    const m = /voor (\d+) min bergaf/.exec(c.detail || '');
    return { tone: 'warn', title: 'Geen ruimte voor afdaalwerk',
      text: 'De lange loop is te kort om ' + (m ? m[1] + ' min ' : '') + 'bergaf in te passen.' };
  },
  // C8b: opener de dag vóór een A- of B-doel.
  opener_no_slot: (c) => {
    const m = /(Fiets|Loop)slot (\d+) min, opener vraagt (\d+)/.exec(c.detail || '');
    return { tone: 'info', title: 'Geen opener vóór je doel',
      text: m ? 'De dag vóór je doel heb je een ' + m[1].toLowerCase() + 'slot van ' + m[2] + ' min; een opener vraagt minstens ' + m[3] + ' min.'
        : c.detail === 'herstel na vorig doel' ? 'De dag vóór je doel valt nog in het herstel na je vorige wedstrijd, zonder lopen.'
        : 'De dag vóór je doel is er geen slot in de sport van je doel voor een korte opener.' };
  },
  // Loopregels (domein LOP). Teksten met een atleetmelding komen uit het register.
  run_walk: (c) => ({ tone: 'info', title: 'Beginnersschema, stap ' + c.stap + ' van ' + c.stappen, text: canonText('LOP-12') }),
  run_walk_no_slot: (c) => ({ tone: 'warn', title: 'Geen tijdvak lang genoeg voor je looptraining',
    text: 'Deze stap van het beginnersschema duurt ' + String(c.need).replace('.', ',') + ' min, inclusief wandelen vooraf en na afloop. Maak een loopdag zo lang vrij.' }),
  run_walk_skipped: () => ({ tone: 'info', title: 'Geen looptraining met wandelen deze week',
    text: 'Je liep deze week al een stuk van 20 minuten of langer aaneen. Lopen met wandelpauzes hoort niet in dezelfde week.' }),
  run_restart: () => ({ tone: 'info', title: 'Rustig terug na een looppauze', text: canonText('LOP-16') }),
  run_injury: () => ({ tone: 'warn', title: 'Langzamer opbouwen na je blessure', text: canonText('LOP-21') }),
  run_days_advice: (c) => ({ tone: 'info', title: (c.dagen === 1 ? 'Eén loopdag' : c.dagen + ' loopdagen') + ' deze week',
    text: c.langDoel ? 'Voor een halve of hele marathon zijn minstens drie loopdagen per week het advies. Minder mag, maar reken op minder vooruitgang.' : canonText('LOP-14') }),
  run_volume_high: () => ({ tone: 'info', title: 'Je loopvolume blijft gelijk', text: canonText('LOP-22') }),
  run_extra_day: (c) => ({ tone: 'info', title: c.dagen === 1 ? 'Een extra loopdag' : c.dagen + ' extra loopdagen',
    text: 'De nieuwe loop is rustig en kort, en je andere lopen blijven even lang. Daarna blijft het weektotaal twee weken gelijk.' }),
  run_quality_not_ready: () => ({ tone: 'info', title: 'Nog geen tempowerk',
    text: 'Tempo- en drempellopen komen erbij als je vier weken gemiddeld minstens drie keer en 90 minuten per week loopt.' }),
  run_spike_capped: () => ({ tone: 'info', title: 'Lange loop korter dan gepland',
    text: 'Hij is hoogstens 10 procent langer dan je langste loop van de afgelopen 30 dagen.' }),
  no_threshold_pace: () => ({ tone: 'info', title: 'Lopen op gevoel',
    text: 'Je drempeltempo is niet bekend, dus alle lopen zijn rustig: je kunt hele zinnen praten. Loop een wedstrijd van 5 of 10 km of vul je tempo in onder Instellingen voor tempo per zone.' }),
  // Fietsregels (domein FIE).
  ride_novice: (c) => ({ tone: 'info', title: 'Beginschema fietsen, week ' + c.week + ' van ' + c.weken, text: canonText('FIE-02') }),
  ride_novice_no_slot: (c) => ({ tone: 'warn', title: 'Geen fietsvak lang genoeg voor je lange rit',
    text: 'De lange rit van deze week van het beginschema duurt ' + c.need + ' min. Maak één fietsdag zo lang vrij; zonder die rit blijft het schema op deze week staan.' }),
  ride_restart: () => ({ tone: 'info', title: 'Rustig terug na een fietspauze', text: canonText('FIE-11') }),
  ride_no_ftp: () => ({ tone: 'info', title: 'Fietsen op gevoel',
    text: 'Je FTP is niet bekend, dus er staan geen watts in je plan en alle ritten zijn rustig: je kunt hele zinnen praten. Doe een test van 20 minuten of een ramptest voor intervallen met wattdoelen.' }),
  ride_ftp_stale: (c) => ({ tone: 'warn', title: 'Nieuwe FTP-test nodig voor intervallen',
    text: (c.known ? 'Je FTP is ouder dan 12 weken' : 'Van je ingevulde FTP is de testdatum niet bekend') +
      ' en er is geen gemeten rit van de laatste 60 dagen. Tot er een nieuwe waarde is plant PeakForm alleen rustige ritten.' }),
  // canon:PER-31
  intensity_few_rides: () => ({ tone: 'info', title: 'Eén harde rit in plaats van twee',
    text: 'Twee harde ritten per week kan vanaf ' + INTENSITY_HARD_MIN_RIDES + ' ritten. Zo blijft minstens de helft rustig.' }),
  ride_quality_not_ready: () => ({ tone: 'info', title: 'Nog geen intervallen op vermogen',
    text: 'Sweetspot, drempel en VO2max komen in je plan als je vier weken gemiddeld minstens twee ritten en 120 minuten per week fietst.' }),
  ride_first_interval: () => ({ tone: 'info', title: 'Je eerste intervallen', text: canonText('FIE-07') }),
  ride_extra_day: (c) => ({ tone: 'info', title: c.dagen === 1 ? 'Een extra ritdag' : c.dagen + ' extra ritdagen',
    text: 'De nieuwe rit is rustig en kort, en je andere ritten blijven even lang. Daarna blijft het weektotaal een week gelijk.' }),
  ride_days_advice: () => ({ tone: 'info', title: 'Eén rit deze week', text: canonText('FIE-09') }),
  ride_week_growth: () => ({ tone: 'info', title: 'Meer fietsen dan je gewend bent', text: canonText('FIE-05') }),
  ride_complaint: () => ({ tone: 'warn', title: 'Niet opbouwen met klachten', text: canonText('FIE-14') }),
  ride_indoor: () => ({ tone: 'info', title: 'Lager wattdoel binnen', text: canonText('FIE-13') }),
  acwr_warn: () => ({ tone: 'info', title: 'Meer lopen dan je gewend bent', text: canonText('LOP-05') }),
};
function planDiagnostics(skeleton, mondayISO) {
  if (!skeleton || skeleton.weekStart !== mondayISO || !skeleton.diagnostics) return null;
  const seen = new Set();
  return (skeleton.diagnostics.constraints || [])
    .filter(c => PLAN_NOTES[c.kind])
    .filter(c => { const k = c.kind + '|' + (c.date || ''); if (seen.has(k)) return false; seen.add(k); return true; })
    .map(c => [c, PLAN_NOTES[c.kind](c)]).filter(([, n]) => n)
    .map(([c, n]) => Object.assign({ kind: c.kind, date: c.date || null }, n));
}

module.exports = { addDaysISO, weeklyLoadTotals, resolveModeInfo, weightGoalInfo, ceilingDatesForPlan, planDiagnostics };
