'use strict';
// Geheugen van de coach tussen gesprekken (M6i). Pure helpers, geen I/O.
//
// Na een coachantwoord bepaalt een korte AI-aanroep (Mem0-werkwijze) of er uit
// die beurt iets blijvends over de atleet te onthouden is: toevoegen, een
// bestaand feit bijwerken of een feit schrappen. De AI levert alleen woorden;
// de server toetst elke operatie hier (bestaand id, categorie, lengte, geen
// engine-getallen) voordat er iets in coach_memory komt. Feiten gaan als
// eigen woorden van de atleet mee in de systeemprompt van elk gesprek. De
// atleet ziet en beheert de lijst in de Coach-tab.

const CATEGORIES = ['blessure', 'voorkeur', 'afspraak', 'gevoel', 'doel'];
const CATEGORY_LABEL = { blessure: 'Blessure', voorkeur: 'Voorkeur', afspraak: 'Afspraak', gevoel: 'Gevoel', doel: 'Doel' };
const OPS = ['toevoegen', 'bijwerken', 'schrappen'];
const FACT_MIN = 3;
const FACT_MAX = 200;
const MAX_OPS = 3;        // per coachbeurt
const MAX_FACTS = 60;     // hele geheugen; daarboven geen nieuwe feiten

// Wat de engine berekent hoort niet in het geheugen: dat is morgen anders en
// staat al vers in de prompt. Een feit met zo'n term wordt geweigerd.
const ENGINE_TERMS = /\b(ctl|atl|tsb|acwr|monotony|monotonie|readiness|e1rm|etl|tss|w'?bal|ftp)\b/i;

function normalizeFact(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

// Eén feit toetsen (AI of handmatig). Geeft { fact, category } of { error }.
function validateFact(fact, category) {
  const f = normalizeFact(fact);
  if (f.length < FACT_MIN) return { error: 'Feit is te kort' };
  if (f.length > FACT_MAX) return { error: `Feit is langer dan ${FACT_MAX} tekens` };
  if (!CATEGORIES.includes(category)) return { error: 'Onbekende categorie' };
  if (ENGINE_TERMS.test(f)) return { error: 'Berekende waarden van de engine worden niet onthouden' };
  return { fact: f, category };
}

const sameFact = (a, b) => normalizeFact(a).toLowerCase() === normalizeFact(b).toLowerCase();

// Structured output voor de extractie-aanroep (output_config.format).
const EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    operaties: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          op: { type: 'string', enum: OPS },
          id: { type: 'integer', description: 'Bij bijwerken en schrappen: id uit het huidige geheugen.' },
          feit: { type: 'string', description: 'Bij toevoegen en bijwerken: het volledige feit.' },
          categorie: { type: 'string', enum: CATEGORIES },
        },
        required: ['op'],
        additionalProperties: false,
      },
    },
  },
  required: ['operaties'],
  additionalProperties: false,
};

const EXTRACTION_SYSTEM = `Je beheert het geheugen van een personal coach over één atleet. Na elke gespreksbeurt bepaal je of er iets blijvends over de atleet te onthouden is voor volgende gesprekken. Meestal is dat niet zo: geef dan een lege lijst. Liever niets onthouden dan ruis, want de atleet ziet elk onthouden feit terug.

Onthoud alleen wat de atleet zelf zegt of waar hij mee instemt en wat over een week nog relevant is:
- blessure: pijn, blessures, beperkingen (bv. "linkerknie gevoelig bij diepe squats")
- voorkeur: hoe hij wil trainen of gecoacht worden (bv. "traint liever 's ochtends")
- afspraak: wat atleet en coach samen afspraken (bv. "zaterdagrit blijft altijd staan")
- gevoel: terugkerend gevoel of omstandigheid (bv. "drukke werkperiode tot eind januari")
- doel: doelen in zijn eigen woorden (bv. "wil in juni de Amstel Gold toertocht rijden")

Nooit onthouden: berekende waarden zoals CTL, ATL, TSB, ACWR, readiness, FTP, TSS, e1RM, belasting of vorm (die berekent het systeem elke dag opnieuw), losse trainingsresultaten van één dag, vragen, en wat de coach zelf beweert zonder instemming van de atleet.

Operaties:
- toevoegen: nieuw feit, met feit en categorie, zonder id.
- bijwerken: een bestaand feit (id uit de lijst) is veranderd of preciezer geworden; geef id, het volledige nieuwe feit en de categorie.
- schrappen: een bestaand feit klopt niet meer (bv. blessure is over); geef alleen het id.
Voeg niets toe dat al in de lijst staat. Schrijf elk feit als één korte zin in de derde persoon, in het Nederlands. Hoogstens ${MAX_OPS} operaties.`;

// De gebruikersinhoud van de extractie-aanroep.
function extractionInput(memories, userText, coachText) {
  const list = (memories || []).length
    ? memories.map(m => `[${m.id}] (${m.category}) ${m.fact}`).join('\n')
    : '(nog leeg)';
  return `HUIDIG GEHEUGEN\n${list}\n\nLAATSTE BEURT\nAtleet: ${String(userText || '').trim()}\nCoach: ${String(coachText || '').trim()}\n\nWelke operaties zijn nodig?`;
}

// Modeltekst naar ruwe operaties. Tolerant voor codeblokken eromheen; bij
// onleesbare uitvoer een lege lijst (dan wordt er niets onthouden).
function parseExtraction(text) {
  let s = String(text || '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1].trim();
  const start = s.indexOf('{'), end = s.lastIndexOf('}');
  if (start < 0 || end <= start) return [];
  try {
    const obj = JSON.parse(s.slice(start, end + 1));
    return Array.isArray(obj?.operaties) ? obj.operaties : [];
  } catch { return []; }
}

// Toetst ruwe operaties tegen het huidige geheugen. Geeft { ops, rejected };
// ops zijn klaar om uit te voeren: { op:'toevoegen', fact, category } |
// { op:'bijwerken', id, fact, category, before } | { op:'schrappen', id, before }.
function validateOps(raw, memories) {
  const byId = new Map((memories || []).map(m => [Number(m.id), m]));
  const ops = [], rejected = [];
  const touched = new Set();
  let count = (memories || []).length;
  for (const r of (Array.isArray(raw) ? raw : []).slice(0, MAX_OPS)) {
    const op = r?.op;
    if (!OPS.includes(op)) { rejected.push({ op: r, reden: 'onbekende operatie' }); continue; }
    if (op === 'toevoegen') {
      const v = validateFact(r.feit, r.categorie);
      if (v.error) { rejected.push({ op: r, reden: v.error }); continue; }
      const dup = (memories || []).some(m => sameFact(m.fact, v.fact)) || ops.some(o => o.fact && sameFact(o.fact, v.fact));
      if (dup) { rejected.push({ op: r, reden: 'staat al in het geheugen' }); continue; }
      if (count >= MAX_FACTS) { rejected.push({ op: r, reden: 'geheugen vol' }); continue; }
      count++;
      ops.push({ op, fact: v.fact, category: v.category });
      continue;
    }
    const id = Number(r.id);
    const cur = byId.get(id);
    if (!cur) { rejected.push({ op: r, reden: 'onbekend id' }); continue; }
    if (touched.has(id)) { rejected.push({ op: r, reden: 'id al geraakt in deze beurt' }); continue; }
    if (op === 'schrappen') {
      touched.add(id); count--;
      ops.push({ op, id, before: cur.fact });
      continue;
    }
    const v = validateFact(r.feit, r.categorie || cur.category);
    if (v.error) { rejected.push({ op: r, reden: v.error }); continue; }
    if (sameFact(v.fact, cur.fact) && v.category === cur.category) { rejected.push({ op: r, reden: 'niets veranderd' }); continue; }
    touched.add(id);
    ops.push({ op, id, fact: v.fact, category: v.category, before: cur.fact });
  }
  return { ops, rejected };
}

// Wat onder het coachantwoord verschijnt ("Onthouden: …"), bewaard bij het bericht.
function notesFromOps(ops) {
  return (ops || []).map(o => (o.op === 'schrappen'
    ? { op: o.op, fact: o.before }
    : { op: o.op, fact: o.fact, category: o.category }));
}

// ── Koppelingen en vervaldatum (M6k) ─────────────────────────────────────────
// Een feit kan wijzen naar bestaande PeakForm-objecten, zodat de coach (M6l)
// bij een beendag de knienotitie ziet en de kaart (M6m) verbanden toont. Elk
// koppeldoel komt uit een vaste lijst of bestaat in de database; vrije
// trefwoorden bestaan niet. linkTargets bouwt de geldige doelen uit wat de
// server ophaalt, validateLinks toetst er een voorstel tegen.
const LINK_KINDS = ['oefening', 'spiergroep', 'sessietype', 'sport', 'weekdag', 'doel', 'gesprek', 'punt'];
const MAX_LINKS = 12;     // per feit

// Spiergroepen zoals de Hevy-API ze levert (primary_muscle_group). Wat in
// exercise_templates voorkomt telt ook, zodat een nieuwe Hevy-groep niet
// geweigerd wordt.
const MUSCLE_GROUPS = {
  abdominals: 'Buikspieren', obliques: 'Schuine buikspieren', chest: 'Borst', shoulders: 'Schouders',
  biceps: 'Biceps', triceps: 'Triceps', forearms: 'Onderarmen', lats: 'Lats', upper_back: 'Bovenrug',
  lower_back: 'Onderrug', traps: 'Trapezius', neck: 'Nek', quadriceps: 'Quadriceps',
  hamstrings: 'Hamstrings', glutes: 'Bilspieren', calves: 'Kuiten', adductors: 'Adductoren',
  abductors: 'Abductoren', full_body: 'Hele lichaam', cardio: 'Cardio', other: 'Overig',
};

// Modaliteiten zoals planner.sessionModality ze kent.
const SPORTS = { cycling: 'Fietsen', running: 'Hardlopen', strength: 'Kracht' };

// Sessietypen die de planner bouwt: fiets (buildSessionBlocks), loop
// (buildRunSessionBlocks) en krachtsplits (STRENGTH_SPLIT_TITLES). Sleutel =
// modaliteit:type, want recovery of tempo bestaat bij fiets en loop.
const SESSION_TYPES = {
  'cycling:recovery': 'Herstelrit', 'cycling:endurance': 'Duurrit Z2', 'cycling:long_tempo': 'Lange rit met tempo',
  'cycling:tempo': 'Temporit', 'cycling:tempo_blocks': 'Tempoblokken (fiets)', 'cycling:sweetspot': 'Sweet spot',
  'cycling:threshold': 'Drempelintervallen (fiets)', 'cycling:over_under': 'Over-unders',
  'cycling:race_pace': 'Racetempo (fiets)', 'cycling:race_sim': 'Racesimulatie (fiets)', 'cycling:surges': 'Surges',
  'cycling:vo2max': 'VO2max-intervallen (fiets)', 'cycling:vo2max_30_15': 'VO2max 30/15', 'cycling:anaerobic': 'Anaerobe intervallen',
  'running:recovery': 'Herstelloop', 'running:endurance': 'Duurloop', 'running:tempo': 'Tempoloop',
  'running:tempo_blocks': 'Tempoblokken (loop)', 'running:threshold': 'Drempelloop', 'running:critical_speed': 'Critical speed',
  'running:race_sim': 'Racesimulatie (loop)', 'running:vo2max': 'VO2max-intervallen (loop)', 'running:repetition': 'Herhalingen',
  'strength:push': 'Kracht push', 'strength:pull': 'Kracht pull', 'strength:legs': 'Kracht benen', 'strength:full': 'Kracht full body',
};

const WEEKDAYS = { ma: 'Maandag', di: 'Dinsdag', wo: 'Woensdag', do: 'Donderdag', vr: 'Vrijdag', za: 'Zaterdag', zo: 'Zondag' };

// Geldige koppeldoelen per soort, als Map doel -> label. Invoer zoals de
// server hem uit de database haalt: templatesById (getExerciseTemplates),
// goalEvents (getGoalEvents), conversations ([{id,title}]), memories.
function linkTargets({ templatesById = {}, goalEvents = [], conversations = [], memories = [] } = {}) {
  const muscles = new Map(Object.entries(MUSCLE_GROUPS));
  const exercises = new Map();
  for (const [id, t] of Object.entries(templatesById || {})) {
    exercises.set(String(id), t?.title || String(id));
    for (const g of [t?.primary, ...(Array.isArray(t?.secondary) ? t.secondary : [])]) {
      if (typeof g === 'string' && g && !muscles.has(g)) muscles.set(g, g.replace(/_/g, ' '));
    }
  }
  return {
    oefening: exercises,
    spiergroep: muscles,
    sessietype: new Map(Object.entries(SESSION_TYPES)),
    sport: new Map(Object.entries(SPORTS)),
    weekdag: new Map(Object.entries(WEEKDAYS)),
    doel: new Map((goalEvents || []).map(g => [String(g.id), g.name || `Doel ${g.date || g.id}`])),
    gesprek: new Map((conversations || []).map(c => [String(c.id), c.title || `Gesprek ${c.id}`])),
    punt: new Map((memories || []).map(m => [String(m.id), m.fact])),
  };
}

// Toetst een lijst koppelingen [{ kind, target }] voor feit memoryId.
// Geeft { links } (genormaliseerd, ontdubbeld, met label) of { error }. Eén
// ongeldige koppeling weigert het geheel: de atleet of coach krijgt dan te
// zien welke, in plaats van een stil weggevallen deel.
function validateLinks(raw, targets, memoryId = null) {
  if (!Array.isArray(raw)) return { error: 'links moet een lijst zijn' };
  const seen = new Set(), links = [];
  for (const r of raw) {
    const kind = r?.kind;
    if (!LINK_KINDS.includes(kind)) return { error: `Onbekende koppelsoort: ${kind}` };
    const target = r?.target == null ? '' : String(r.target).trim();
    if (!target) return { error: `Koppeling ${kind} zonder doel` };
    if (kind === 'punt' && memoryId != null && target === String(memoryId)) return { error: 'Een punt kan niet naar zichzelf wijzen' };
    const map = targets?.[kind];
    if (!map || !map.has(target)) return { error: `Onbekend ${kind}: ${target}` };
    const key = kind + '|' + target;
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ kind, target, label: map.get(target) });
  }
  if (links.length > MAX_LINKS) return { error: `Hoogstens ${MAX_LINKS} koppelingen per punt` };
  return { links };
}

// Vervaldatum: leeg = blijft staan, anders YYYY-MM-DD vanaf vandaag tot
// hoogstens twee jaar vooruit. Geeft { expires_at } (string of null) of { error }.
const EXPIRY_MAX_DAYS = 730;
function validateExpiry(value, todayISO) {
  if (value == null || value === '') return { expires_at: null };
  const s = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return { error: 'Vervaldatum moet JJJJ-MM-DD zijn' };
  const ms = Date.parse(s + 'T00:00:00Z');
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== s) return { error: 'Ongeldige vervaldatum' };
  if (todayISO && s < todayISO) return { error: 'Vervaldatum ligt in het verleden' };
  if (todayISO && ms - Date.parse(todayISO + 'T00:00:00Z') > EXPIRY_MAX_DAYS * 864e5) return { error: 'Vervaldatum ligt meer dan twee jaar vooruit' };
  return { expires_at: s };
}

// Verlopen = de vervaldatum ligt vóór vandaag; op de vervaldag zelf telt het
// punt nog mee.
function isExpired(m, todayISO) {
  return !!(m && m.expires_at && todayISO && String(m.expires_at).slice(0, 10) < todayISO);
}
function activeMemories(memories, todayISO) {
  return (memories || []).filter(m => !isExpired(m, todayISO));
}

// Blok voor de systeemprompt van elk gesprek. Verlopen punten (M6k) gaan
// niet mee; zonder todayISO filtert er niets.
function memoryForPrompt(memories, todayISO = null) {
  const active = todayISO ? activeMemories(memories, todayISO) : (memories || []);
  if (!active.length) return '';
  const lines = active.map(m => {
    const d = m.updated_at ? new Date(m.updated_at).toISOString().slice(0, 10) : null;
    const tot = m.expires_at ? `, geldt t/m ${String(m.expires_at).slice(0, 10)}` : '';
    return `- ${CATEGORY_LABEL[m.category] || m.category}: ${m.fact}${d ? ` (${d}${tot})` : (tot ? ` (${tot.slice(2)})` : '')}`;
  });
  return `WAT JE ONTHOUDT UIT EERDERE GESPREKKEN
Dit zijn eigen woorden en afspraken van de atleet; hij ziet en beheert deze lijst. Houd er rekening mee waar het ertoe doet, maar som ze niet op en noem ze niet als het niet relevant is. Het zijn geen berekende waarden: cijfers over belasting en vorm komen alleen uit het engine-blok.
${lines.join('\n')}`;
}

module.exports = {
  CATEGORIES, CATEGORY_LABEL, OPS, FACT_MAX, MAX_OPS, MAX_FACTS,
  EXTRACTION_SCHEMA, EXTRACTION_SYSTEM,
  validateFact, extractionInput, parseExtraction, validateOps, notesFromOps, memoryForPrompt,
  LINK_KINDS, MAX_LINKS, MUSCLE_GROUPS, SPORTS, SESSION_TYPES, WEEKDAYS, EXPIRY_MAX_DAYS,
  linkTargets, validateLinks, validateExpiry, isExpired, activeMemories,
};
