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

// Blok voor de systeemprompt van elk gesprek.
function memoryForPrompt(memories) {
  if (!memories || !memories.length) return '';
  const lines = memories.map(m => {
    const d = m.updated_at ? new Date(m.updated_at).toISOString().slice(0, 10) : null;
    return `- ${CATEGORY_LABEL[m.category] || m.category}: ${m.fact}${d ? ` (${d})` : ''}`;
  });
  return `WAT JE ONTHOUDT UIT EERDERE GESPREKKEN
Dit zijn eigen woorden en afspraken van de atleet; hij ziet en beheert deze lijst. Houd er rekening mee waar het ertoe doet, maar som ze niet op en noem ze niet als het niet relevant is. Het zijn geen berekende waarden: cijfers over belasting en vorm komen alleen uit het engine-blok.
${lines.join('\n')}`;
}

module.exports = {
  CATEGORIES, CATEGORY_LABEL, OPS, FACT_MAX, MAX_OPS, MAX_FACTS,
  EXTRACTION_SCHEMA, EXTRACTION_SYSTEM,
  validateFact, extractionInput, parseExtraction, validateOps, notesFromOps, memoryForPrompt,
};
