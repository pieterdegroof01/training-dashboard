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

// P1 coachprofiel: lichaam, beschikbaarheid en achtergrond erbij, zodat elke
// knoop van het profiel (coachProfile.NODES) ook geheugenpunten kan hebben.
const CATEGORIES = ['blessure', 'voorkeur', 'afspraak', 'gevoel', 'doel', 'lichaam', 'beschikbaarheid', 'achtergrond'];
const CATEGORY_LABEL = {
  blessure: 'Blessure', voorkeur: 'Voorkeur', afspraak: 'Afspraak', gevoel: 'Gevoel', doel: 'Doel',
  lichaam: 'Lichaam en drempels', beschikbaarheid: 'Beschikbaarheid', achtergrond: 'Achtergrond',
};
const OPS = ['toevoegen', 'bijwerken', 'schrappen'];
// Zelfde lijst als LINK_KINDS verderop (M6k); hier nodig voor het extractieschema.
const LINK_KINDS_SCHEMA = ['oefening', 'spiergroep', 'sessietype', 'sport', 'weekdag', 'doel', 'gesprek', 'punt'];
const FACT_MIN = 3;
const FACT_MAX = 200;
const MAX_OPS = 3;        // per coachbeurt
const MAX_OPS_TRANSCRIPT = 10; // per volledig gesprek (P4 nalopen)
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
          koppelingen: {
            type: 'array',
            description: 'Bij toevoegen en bijwerken: waar het feit bij hoort, alleen doelen uit de lijst GELDIGE KOPPELINGEN. Bij bijwerken vervangt dit de bestaande koppelingen; weglaten = ongewijzigd.',
            items: {
              type: 'object',
              properties: { soort: { type: 'string', enum: LINK_KINDS_SCHEMA }, doel: { type: 'string' } },
              required: ['soort', 'doel'],
              additionalProperties: false,
            },
          },
          verloopt: { type: 'string', description: 'Alleen bij een tijdgebonden feit: laatste dag dat het geldt, JJJJ-MM-DD.' },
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
- lichaam: lichaamskenmerken die niet in de instellingen staan (bv. "is 1,86 m lang", "heeft een lage rusthartslag van nature")
- beschikbaarheid: werk, gezin, reizen en vaste verplichtingen die zijn trainingstijd bepalen (bv. "werkt dinsdag en donderdag op kantoor", "op wintersport van 3 tot 10 februari")
- achtergrond: trainingsjaren, sportverleden en materiaal (bv. "fietst sinds 2019", "rijdt op een racefiets met vermogensmeter en een Tacx-trainer")

Nooit onthouden: berekende waarden zoals CTL, ATL, TSB, ACWR, readiness, FTP, TSS, e1RM, belasting of vorm (die berekent het systeem elke dag opnieuw), losse trainingsresultaten van één dag, vragen, wat de coach zelf beweert zonder instemming van de atleet, en wat al in PeakForm zelf staat (doelen die als event zijn ingevoerd, ingestelde drempels, weekcapaciteit, vaste sessies, gewichtsmetingen): dat leest de coach daar live.

Operaties:
- toevoegen: nieuw feit, met feit en categorie, zonder id.
- bijwerken: een bestaand feit (id uit de lijst) is veranderd of preciezer geworden; geef id, het volledige nieuwe feit en de categorie.
- schrappen: een bestaand feit klopt niet meer (bv. blessure is over); geef alleen het id.
Voeg niets toe dat al in de lijst staat. Schrijf elk feit als één korte zin in de derde persoon, in het Nederlands. Hoogstens ${MAX_OPS} operaties.

Koppelingen: geef bij toevoegen en bijwerken aan waar het feit bij hoort, zodat de coach het terugziet als het gesprek over die oefening, spiergroep, sessie, sport, weekdag of dat doel gaat. Gebruik alleen doelen die letterlijk in GELDIGE KOPPELINGEN staan (de code vóór het =-teken), nooit zelf bedachte. Koppel ruim maar terecht: een knieklacht bij squats hoort bij de oefening squat, de spiergroep quadriceps en het sessietype kracht benen. Koppel aan het huidige gesprek als het feit daar is ontstaan. Een punt kan wijzen naar een ander punt uit het geheugen (soort punt, doel = id) als ze samenhangen.
Vervaldatum (verloopt): alleen bij een feit dat vanzelf ophoudt, zoals een drukke periode tot een datum of een tijdelijke klacht met een einde dat de atleet noemt. Anders weglaten.`;

// De gebruikersinhoud van de extractie-aanroep.
// Met links (M6l): { targets, conversationId, topicKeys, todayISO } voegt de
// geldige koppeldoelen toe, met de doelen van het onderwerp als hint.
const MAX_TARGETS_PER_KIND = 150;
function memoryListForExtraction(memories, links) {
  return (memories || []).length
    ? memories.map(m => {
      const extra = [
        (m.links || []).length ? 'koppelingen: ' + m.links.map(l => l.kind + ':' + l.target).join(', ') : null,
        m.expires_at ? 'verloopt ' + String(m.expires_at).slice(0, 10) : null,
      ].filter(Boolean).join('; ');
      return `[${m.id}] (${m.category}) ${m.fact}${links && extra ? ' {' + extra + '}' : ''}`;
    }).join('\n')
    : '(nog leeg)';
}

function extractionInput(memories, userText, coachText, links = null) {
  const list = memoryListForExtraction(memories, links);
  let out = `HUIDIG GEHEUGEN\n${list}\n\nLAATSTE BEURT\nAtleet: ${String(userText || '').trim()}\nCoach: ${String(coachText || '').trim()}`;
  if (links?.targets) out += '\n\n' + linkTargetsForPrompt(links);
  return out + '\n\nWelke operaties zijn nodig?';
}

// P4 coachprofiel: één extractie over een volledig eerder gesprek.
// messages = [{ role: 'user'|'assistant', content }] in volgorde.
const EXTRACTION_SYSTEM_TRANSCRIPT = EXTRACTION_SYSTEM
  .replace('Na elke gespreksbeurt bepaal je', 'Je krijgt een volledig eerder gesprek en bepaalt')
  .replace(`Hoogstens ${MAX_OPS} operaties.`, `Hoogstens ${MAX_OPS_TRANSCRIPT} operaties.`);

function transcriptExtractionInput(memories, messages, links = null) {
  const list = memoryListForExtraction(memories, links);
  const lines = (messages || [])
    .filter(m => (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
    .map(m => `${m.role === 'user' ? 'Atleet' : 'Coach'}: ${String(m.content).trim()}`);
  let out = `HUIDIG GEHEUGEN\n${list}\n\nVOLLEDIG GESPREK\n${lines.join('\n\n')}`;
  if (links?.targets) out += '\n\n' + linkTargetsForPrompt(links);
  return out + '\n\nWelke operaties zijn nodig?';
}

// Geldige koppeldoelen als tekst. Gesprek: alleen het huidige; punt: de ids
// uit HUIDIG GEHEUGEN.
function linkTargetsForPrompt({ targets, conversationId = null, topicKeys = null, todayISO = null }) {
  const lines = [];
  for (const kind of LINK_KINDS) {
    if (kind === 'punt') continue;
    let entries = [...(targets[kind] || new Map())];
    if (kind === 'gesprek') entries = entries.filter(([t]) => conversationId != null && t === String(conversationId));
    if (!entries.length) continue;
    lines.push(`${kind}: ` + entries.slice(0, MAX_TARGETS_PER_KIND).map(([t, l]) => `${t}=${l}`).join('; '));
  }
  lines.push('punt: een id uit HUIDIG GEHEUGEN');
  let out = `GELDIGE KOPPELINGEN (soort: code=naam)\n${lines.join('\n')}`;
  if (topicKeys?.size) out += `\nOnderwerp van dit gesprek: ${[...topicKeys].map(k => k.replace('|', ':')).join(', ')}`;
  if (todayISO) out += `\nVandaag: ${todayISO}`;
  return out;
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
// Met opts.targets (M6l) gaan koppelingen en vervaldatum mee: elke koppeling
// los door validateLinks en de vervaldatum door validateExpiry. Een ongeldige
// koppeling of datum valt weg (staat in rejected); het feit zelf blijft.
// op.links / op.expires_at ontbreken = ongewijzigd laten (bijwerken).
function linksAndExpiry(r, opts, memoryId, rejected) {
  const out = {};
  if (!opts?.targets) return out;
  if (Array.isArray(r.koppelingen)) {
    const links = [];
    for (const k of r.koppelingen) {
      const v = validateLinks([{ kind: k?.soort, target: k?.doel }], opts.targets, memoryId);
      if (v.error) { rejected.push({ op: r, reden: v.error }); continue; }
      const l = v.links[0];
      if (links.some(x => x.kind === l.kind && x.target === l.target)) continue;
      if (links.length >= MAX_LINKS) { rejected.push({ op: r, reden: `meer dan ${MAX_LINKS} koppelingen` }); break; }
      links.push(l);
    }
    out.links = links;
  }
  if (r.verloopt != null && r.verloopt !== '') {
    const e = validateExpiry(r.verloopt, opts.todayISO);
    if (e.error) rejected.push({ op: r, reden: e.error });
    else out.expires_at = e.expires_at;
  }
  return out;
}

const sameLinks = (a, b) => {
  const key = l => l.kind + '|' + l.target;
  const A = (a || []).map(key).sort(), B = (b || []).map(key).sort();
  return A.length === B.length && A.every((x, i) => x === B[i]);
};

function validateOps(raw, memories, opts = null) {
  const byId = new Map((memories || []).map(m => [Number(m.id), m]));
  const ops = [], rejected = [];
  const touched = new Set();
  let count = (memories || []).length;
  for (const r of (Array.isArray(raw) ? raw : []).slice(0, opts?.maxOps || MAX_OPS)) {
    const op = r?.op;
    if (!OPS.includes(op)) { rejected.push({ op: r, reden: 'onbekende operatie' }); continue; }
    if (op === 'toevoegen') {
      const v = validateFact(r.feit, r.categorie);
      if (v.error) { rejected.push({ op: r, reden: v.error }); continue; }
      const dup = (memories || []).some(m => sameFact(m.fact, v.fact)) || ops.some(o => o.fact && sameFact(o.fact, v.fact));
      if (dup) { rejected.push({ op: r, reden: 'staat al in het geheugen' }); continue; }
      if (count >= MAX_FACTS) { rejected.push({ op: r, reden: 'geheugen vol' }); continue; }
      count++;
      ops.push({ op, fact: v.fact, category: v.category, ...linksAndExpiry(r, opts, null, rejected) });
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
    const extra = linksAndExpiry(r, opts, id, rejected);
    if (extra.links && sameLinks(extra.links, cur.links)) delete extra.links;
    if (extra.expires_at !== undefined && extra.expires_at === (cur.expires_at ? String(cur.expires_at).slice(0, 10) : null)) delete extra.expires_at;
    if (sameFact(v.fact, cur.fact) && v.category === cur.category && !extra.links && extra.expires_at === undefined) { rejected.push({ op: r, reden: 'niets veranderd' }); continue; }
    touched.add(id);
    ops.push({ op, id, fact: v.fact, category: v.category, before: cur.fact, ...extra });
  }
  return { ops, rejected };
}

// Wat onder het coachantwoord verschijnt ("Onthouden: …"), bewaard bij het bericht.
function notesFromOps(ops) {
  return (ops || []).map(o => (o.op === 'schrappen'
    ? { op: o.op, fact: o.before }
    : { op: o.op, fact: o.fact, category: o.category,
      ...(o.links?.length ? { links: o.links.map(l => l.label) } : {}),
      ...(o.expires_at ? { expires_at: o.expires_at } : {}) }));
}

// ── Koppelingen en vervaldatum (M6k) ─────────────────────────────────────────
// Een feit kan wijzen naar bestaande PeakForm-objecten, zodat de coach (M6l)
// bij een beendag de knienotitie ziet en de kaart (M6m) verbanden toont. Elk
// koppeldoel komt uit een vaste lijst of bestaat in de database; vrije
// trefwoorden bestaan niet. linkTargets bouwt de geldige doelen uit wat de
// server ophaalt, validateLinks toetst er een voorstel tegen.
const LINK_KINDS = LINK_KINDS_SCHEMA;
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
  'cycling:first_interval': 'Rustige rit met eerste intervallen', 'cycling:opener': 'Opener (fiets)', 'running:opener': 'Opener (loop)',
  'running:recovery': 'Herstelloop', 'running:endurance': 'Duurloop', 'running:tempo': 'Tempoloop',
  'running:tempo_blocks': 'Tempoblokken (loop)', 'running:threshold': 'Drempelloop', 'running:critical_speed': 'Critical speed',
  'running:race_sim': 'Racesimulatie (loop)', 'running:vo2max': 'VO2max-intervallen (loop)', 'running:repetition': 'Herhalingen',
  'running:run_walk': 'Lopen en wandelen', 'running:strides': 'Rustige loop met versnellingen',
  'strength:push': 'Kracht push', 'strength:pull': 'Kracht pull', 'strength:legs': 'Kracht benen', 'strength:full': 'Kracht full body',
  'strength:upper': 'Kracht bovenlichaam', 'strength:lower': 'Kracht onderlichaam',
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

// Zelf toevoegen (P3 coachprofiel): body { fact, category, links?, expires_at? }
// van POST /api/coach/memory. Dezelfde toetsen als de extractie (feit,
// categorie, geen engine-termen, geen dubbel, geheugen niet vol) plus
// koppelingen en vervaldatum. targets: linkTargets() van nu; memories: alle
// punten (ook verlopen, die tellen mee voor vol en dubbel). Geeft
// { fact, category, links, expires_at } of { error, status } (400 ongeldig,
// 409 dubbel of vol).
function validateNewFact(body, { memories = [], targets = null, todayISO = null } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Geen punt meegestuurd', status: 400 };
  const v = validateFact(body.fact, body.category);
  if (v.error) return { error: v.error, status: 400 };
  const e = validateExpiry(body.expires_at, todayISO);
  if (e.error) return { error: e.error, status: 400 };
  let links = [];
  if (body.links != null) {
    const l = validateLinks(body.links, targets || {}, null);
    if (l.error) return { error: l.error, status: 400 };
    links = l.links;
  }
  if (memories.some(m => sameFact(m.fact, v.fact))) return { error: 'Dit punt staat al in het geheugen', status: 409 };
  if (memories.length >= MAX_FACTS) return { error: `Het geheugen is vol (${MAX_FACTS} punten). Vergeet eerst iets.`, status: 409 };
  return { fact: v.fact, category: v.category, links, expires_at: e.expires_at };
}

// Verlopen = de vervaldatum ligt vóór vandaag; op de vervaldag zelf telt het
// punt nog mee.
function isExpired(m, todayISO) {
  return !!(m && m.expires_at && todayISO && String(m.expires_at).slice(0, 10) < todayISO);
}
function activeMemories(memories, todayISO) {
  return (memories || []).filter(m => !isExpired(m, todayISO));
}

// ── Onderwerp van het gesprek (M6l) ─────────────────────────────────────────
// Welke koppeldoelen bij het onderwerp horen, als Set 'soort|doel'. Een
// activiteit geeft sport en weekdag; een krachtsessie ook de Hevy-oefeningen
// en spiergroepen van die dag; een geplande krachtsessie die dag het
// sessietype (split). Een geplande fiets- of loopsessie die dag van dezelfde
// sport geeft haar plannertype (sessionType, M6l-vervolgfix); oudere weekplannen
// zonder dat veld geven geen sessietype. Het gesprek zelf telt altijd.
const ACTIVITY_SPORT = {
  Ride: 'cycling', VirtualRide: 'cycling', GravelRide: 'cycling', MountainBikeRide: 'cycling', EBikeRide: 'cycling',
  Run: 'running', TrailRun: 'running', VirtualRun: 'running', WeightTraining: 'strength',
};
const WEEKDAY_KEYS = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];

function topicKeys({ activity = null, hevyWorkouts = [], templatesById = {}, weekPlan = {}, conversationId = null } = {}) {
  const keys = new Set();
  if (conversationId != null) keys.add('gesprek|' + conversationId);
  if (!activity) return keys;
  const date = String(activity.start_date_local || activity.start_date || '').slice(0, 10);
  const sport = ACTIVITY_SPORT[activity.type];
  if (sport) keys.add('sport|' + sport);
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) keys.add('weekdag|' + WEEKDAY_KEYS[new Date(date + 'T12:00:00Z').getUTCDay()]);
  if (sport === 'strength' && date) {
    for (const w of hevyWorkouts || []) {
      if (String(w?.start_time || '').slice(0, 10) !== date) continue;
      for (const ex of w.exercises || []) {
        const id = ex?.exercise_template_id;
        if (!id) continue;
        keys.add('oefening|' + id);
        const t = templatesById?.[id];
        for (const g of [t?.primary, ...(Array.isArray(t?.secondary) ? t.secondary : [])]) if (g) keys.add('spiergroep|' + g);
      }
    }
  }
  if (sport && date) {
    for (const s of weekPlan?.[date] || []) {
      if (s?.type !== sport) continue;
      const key = sport + ':' + (sport === 'strength' ? s.split : s.sessionType);
      if (SESSION_TYPES[key]) keys.add('sessietype|' + key);
    }
  }
  return keys;
}

const linkedTo = (m, keys) => (m.links || []).some(l => keys.has(l.kind + '|' + l.target));

// Blok voor de systeemprompt van elk gesprek. Verlopen punten (M6k) gaan
// niet mee; zonder todayISO filtert er niets. Met keys (M6l, topicKeys)
// komen de punten die aan het onderwerp gekoppeld zijn eerst, apart.
function memoryForPrompt(memories, todayISO = null, keys = null) {
  const active = todayISO ? activeMemories(memories, todayISO) : (memories || []);
  if (!active.length) return '';
  const line = m => {
    const d = m.updated_at ? new Date(m.updated_at).toISOString().slice(0, 10) : null;
    const tot = m.expires_at ? `, geldt t/m ${String(m.expires_at).slice(0, 10)}` : '';
    return `- ${CATEGORY_LABEL[m.category] || m.category}: ${m.fact}${d ? ` (${d}${tot})` : (tot ? ` (${tot.slice(2)})` : '')}`;
  };
  const head = `WAT JE ONTHOUDT UIT EERDERE GESPREKKEN
Dit zijn eigen woorden en afspraken van de atleet; hij ziet en beheert deze lijst. Houd er rekening mee waar het ertoe doet, maar som ze niet op en noem ze niet als het niet relevant is. Het zijn geen berekende waarden: cijfers over belasting en vorm komen alleen uit het engine-blok.`;
  const linked = keys?.size ? active.filter(m => linkedTo(m, keys)) : [];
  if (!linked.length) return `${head}\n${active.map(line).join('\n')}`;
  const rest = active.filter(m => !linkedTo(m, keys));
  return `${head}
Hoort bij het onderwerp van dit gesprek (weeg deze het eerst mee):
${linked.map(line).join('\n')}${rest.length ? `\nOverig:\n${rest.map(line).join('\n')}` : ''}`;
}

module.exports = {
  CATEGORIES, CATEGORY_LABEL, OPS, FACT_MAX, MAX_OPS, MAX_OPS_TRANSCRIPT, MAX_FACTS,
  EXTRACTION_SCHEMA, EXTRACTION_SYSTEM, EXTRACTION_SYSTEM_TRANSCRIPT, transcriptExtractionInput,
  validateFact, extractionInput, parseExtraction, validateOps, notesFromOps, memoryForPrompt,
  LINK_KINDS, MAX_LINKS, MUSCLE_GROUPS, SPORTS, SESSION_TYPES, WEEKDAYS, EXPIRY_MAX_DAYS,
  linkTargets, validateLinks, validateExpiry, validateNewFact, isExpired, activeMemories,
  linkTargetsForPrompt, topicKeys, ACTIVITY_SPORT,
};
