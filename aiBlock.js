// Gedeelde opbouw voor AI-blokken naast tegels (voorstel "AI-blokken zonder
// dubbele cijfers"). De engine levert per blok een contextobject; de AI schrijft
// alleen duiding in vaste onderdelen (standaard vergelijking, plaatsing, advies)
// plus een kop. Elk getal in de tekst moet letterlijk uit dat contextobject
// komen en tussen [[ ]] staan. De server controleert dat per zin en laat een zin
// met een onbekend, los of al getoond getal weg. Puur, op callModel en de
// cachefuncties na die de aanroeper meegeeft.

const DEFAULT_SECTIONS = Object.freeze([
  Object.freeze({ key: 'vergelijking', label: 'Vergelijking', instruction: 'wat dit zegt tegenover eerdere vergelijkbare sessies of weken.' }),
  Object.freeze({ key: 'plaatsing',    label: 'Plaatsing in je week', instruction: 'wat dit betekent voor de rest van de week en het plan, met de gevolgen.' }),
  Object.freeze({ key: 'advies',       label: 'Advies', instruction: 'één concreet advies, niet meer.' }),
]);

const NUM_RE = /[-−–+]?\d+(?:[.,]\d+)?/g;

// Canonieke vorm van een getal: absolute waarde, punt als decimaalteken, zonder
// overbodige nullen. Het teken telt niet mee, want "3,2% lager" en een delta van
// -3.2 zijn hetzelfde feit.
function canonNumber(raw) {
  const n = Number(String(raw).replace(/^[-−–+]/, '').replace(',', '.'));
  return Number.isFinite(n) ? String(Math.abs(n)) : null;
}

function numbersIn(text) {
  return (String(text ?? '').match(NUM_RE) || []).map(canonNumber).filter(v => v != null);
}

// Alle getallen in een (genest) contextobject, inclusief getallen in strings.
// Id's en ISO-datums tellen niet: die horen niet als getal in de tekst.
const ISO_DATE_RE = /\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?/g;
function collectNumbers(value, out = new Set()) {
  if (value == null) return out;
  if (typeof value === 'number') { if (Number.isFinite(value)) out.add(String(Math.abs(value))); return out; }
  if (typeof value === 'string') { numbersIn(value.replace(ISO_DATE_RE, ' ')).forEach(n => out.add(n)); return out; }
  if (Array.isArray(value)) { value.forEach(v => collectNumbers(v, out)); return out; }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) if (!/(^|[a-z])(id|Id|ID)$/.test(k)) collectNumbers(v, out);
    return out;
  }
  return out;
}

// Een cijfer dat direct op een letter volgt (Z2, W', 5x) is een label, geen los getal.
const BARE_NUM_RE = /(?<![\p{L}\d.,])\d/u;

function splitSentences(text) {
  return String(text || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[^\s])/).filter(Boolean);
}

const BARE_NUMS_RE = /(?<![\p{L}\d.,])\d+(?:[.,]\d+)?/gu;

// Controleert één tekst zin voor zin. allowed: Set van canonieke getallen uit de
// context. shown: Set van getallen die al in tegels op dezelfde pagina staan.
// checkBare (coachgesprek): een los getal buiten [[ ]] laat de zin niet
// automatisch vallen maar wordt net zo tegen allowed getoetst.
function verifyText(text, allowed, shown = new Set(), { checkBare = false } = {}) {
  const kept = [], dropped = [];
  for (const sentence of splitSentences(text)) {
    let ok = true;
    for (const m of sentence.matchAll(/\[\[(.+?)\]\]/g)) {
      for (const n of numbersIn(m[1])) {
        if (!allowed.has(n) || shown.has(n)) { ok = false; break; }
      }
      if (!ok) break;
    }
    const outside = sentence.replace(/\[\[.+?\]\]/g, '');
    if (ok && checkBare) ok = (outside.match(BARE_NUMS_RE) || []).map(canonNumber).every(n => n != null && allowed.has(n) && !shown.has(n));
    else if (ok && BARE_NUM_RE.test(outside)) ok = false;
    if (ok && /\[\[|\]\]/.test(sentence.replace(/\[\[.+?\]\]/g, ''))) ok = false;
    (ok ? kept : dropped).push(sentence);
  }
  return { text: kept.join(' '), dropped };
}

function stripMarks(text) {
  return String(text || '').replace(/\[\[(.+?)\]\]/g, '$1');
}

// Eerste JSON-object uit het modelantwoord.
function parseJsonObject(raw) {
  const s = String(raw || '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

// Gedeelde regels; het blok zelf geeft rol, onderdelen en wat al op de pagina staat.
function buildSystemPrompt({ role, sections = DEFAULT_SECTIONS, shownText = null, instructions = {} }) {
  const keys = sections.map(s => s.key);
  return [
    role,
    shownText ? `Al zichtbaar op de pagina, dus niet herhalen en niet als getal noemen: ${shownText}.` : null,
    'Je krijgt een CONTEXT als JSON, berekend door de engine. Reken of schat niets zelf.',
    `Antwoord met één JSON-object zonder tekst eromheen: {"kop": "...", ${keys.map(k => `"${k}": "..."`).join(', ')}}.`,
    'kop: één oordeel van maximaal 10 woorden zonder getallen en zonder punt aan het eind.',
    ...sections.map(s => `${s.key}: ${instructions[s.key] || s.instruction}`),
    'Elk onderdeel is één zin, hooguit twee. Ontbreekt de informatie in de CONTEXT, zeg dat in één korte zin.',
    'Getallen: alleen letterlijk uit de CONTEXT en altijd tussen [[ en ]], bijvoorbeeld [[4,2%]] of [[12 bpm]]. Een zin met een ander getal wordt weggelaten. Schrijf data, dagen en tijdsduren in woorden (dinsdag, overmorgen, de komende twee dagen).',
    'Nederlands, platte tekst, geen markdown, geen opsommingen, geen gedachtestreepjes.',
  ].filter(Boolean).join('\n');
}

// Verwerkt een modelantwoord tot { verdict, sections, text, dropped }.
function processResponse(raw, { context, sections = DEFAULT_SECTIONS, shown = [] }) {
  const obj = parseJsonObject(raw);
  if (!obj) return null;
  const allowed = collectNumbers(context);
  const shownSet = new Set(shown.map(canonNumber).filter(v => v != null));
  const dropped = [];
  const out = [];
  for (const s of sections) {
    const v = verifyText(obj[s.key], allowed, shownSet);
    dropped.push(...v.dropped);
    if (v.text) out.push({ key: s.key, label: s.label, text: v.text });
  }
  let verdict = String(obj.kop || '').trim().replace(/[.\s]+$/, '');
  if (!verdict || /\d/.test(verdict.replace(/\p{L}\d/gu, ''))) verdict = null;
  else verdict = verdict.split(/\s+/).slice(0, 12).join(' ');
  if (!out.length && !verdict) return null;
  return { verdict, sections: out, text: stripMarks(out.map(s => s.text).join(' ')), dropped };
}

// Cachehit op een goedkope invoerstempel (laadtijd maatregel 2): de entry is
// binnen de ttl en zijn stempel is gelijk aan de stempel van nu. De stempel
// beschrijft de invoer van de context (data, plan, instellingen, datum,
// serverstart); de tag blijft de vingerafdruk van de context zelf.
function stampHit(hit, stamp, ttlMs, nowMs = Date.now()) {
  return !!(stamp && hit?.stamp === stamp && hit.ts && nowMs - hit.ts < ttlMs && hit.sections);
}

// Volledige run met cache. cacheTag (optioneel): vingerafdruk van de context;
// een cache-entry met een andere tag telt als verlopen. cacheStamp (optioneel)
// wordt bij de entry bewaard voor stampHit. deps: { callModel({system, user, maxTokens}) -> tekst,
// readCache(key) -> entry|null, writeCache(key, entry) }.
async function runAiBlock(opts, deps) {
  const { cacheKey, cacheTag = null, ttlMs = 7 * 864e5, role, context, sections = DEFAULT_SECTIONS, instructions = {}, shown = [], shownText = null, maxTokens = 700, force = false, cacheStamp = null } = opts;
  if (!force && cacheKey) {
    const hit = await deps.readCache(cacheKey);
    if (hit?.ts && Date.now() - hit.ts < ttlMs && hit.sections && (cacheTag == null || hit.tag === cacheTag)) return { ...hit, cached: true };
  }
  const system = buildSystemPrompt({ role, sections, shownText, instructions });
  const raw = await deps.callModel({ system, user: 'CONTEXT\n' + JSON.stringify(context), maxTokens });
  const res = processResponse(raw, { context, sections, shown });
  if (!res) return null;
  if (res.dropped.length) console.warn(`AI-blok ${cacheKey}: ${res.dropped.length} zin(nen) weggelaten wegens onbekende getallen`);
  const entry = { verdict: res.verdict, sections: res.sections, text: res.text, ts: Date.now(), ...(cacheTag != null ? { tag: cacheTag } : {}), ...(cacheStamp ? { stamp: cacheStamp } : {}) };
  if (cacheKey) await deps.writeCache(cacheKey, entry);
  return { ...entry, cached: false };
}

module.exports = {
  DEFAULT_SECTIONS, canonNumber, numbersIn, collectNumbers, verifyText, stripMarks,
  parseJsonObject, buildSystemPrompt, processResponse, runAiBlock, stampHit,
};
