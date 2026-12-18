'use strict';
// ════════════════════════════════════════════════════════════════════════════
// canonRegister.js — laden, toetsen en genereren van het trainingsregelregister
// ════════════════════════════════════════════════════════════════════════════
//
// Het register in docs/canon/ is de enige normatieve bron voor trainings-
// wetenschappelijke getallen. Dit bestand:
//   loadRegister(dir)        leest assen, domeinen, bibliografie en regels
//   validateRegister(reg, o) geeft { errors, warnings } (de conflicttests)
//   generateModule(reg)      levert de broncode van canonConstants.generated.js
//
// CLI:
//   node canonRegister.js --write   toetst en schrijft canonConstants.generated.js
//   node canonRegister.js --check   toetst en faalt als het gegenereerde bestand
//                                   niet overeenkomt met het register
//
// De testsuite (test/canonregister.unit.test.js) draait toetsing en generator bij
// elke `npm test`. Schema en werkwijze: docs/canon/README.md.

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const DEFAULT_DIR = path.join(ROOT, 'docs', 'canon');
const GENERATED_FILE = path.join(ROOT, 'canonConstants.generated.js');

const RULE_TYPES = ['definitie', 'bewijs', 'afleiding', 'keuze'];
const STRENGTHS = ['hard', 'standaard', 'advies'];
const CERTAINTY = ['hoog', 'matig', 'laag', 'zeer_laag'];
const DIRECTNESS = ['hoog', 'matig', 'laag'];
const STATUSES = ['actief', 'vervallen'];
const ADVICE_LEVELS = ['info', 'waarschuwing'];
const DOMAIN_STATUSES = ['gepland', 'in_omzetting', 'omgezet'];

// Bronsoorten. Wetenschappelijk = DOI verplicht. Synthese = draagt op zichzelf
// een harde regel; losse studies alleen met twee of meer.
const SOURCE_KINDS = ['meta_analyse', 'systematische_review', 'position_stand', 'rct',
  'observationeel', 'praktijkbeschrijving', 'coachingpraktijk'];
const SCIENTIFIC_KINDS = new Set(['meta_analyse', 'systematische_review', 'position_stand', 'rct', 'observationeel']);
const SYNTHESIS_KINDS = new Set(['meta_analyse', 'systematische_review', 'position_stand']);
const PRIMARY_KINDS = new Set(['rct', 'observationeel']);

const ID_RE = /^([A-Z]{2,6})-(\d{2,3})$/;
const CONST_RE = /^[A-Z][A-Z0-9_]*$/;
const DOI_RE = /^10\.\d{4,9}\/\S+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Verwijzing naar een regel in code: `canon:TAP-02`. Een expliciete markering,
// omdat PROGRESS-ID's als HC-1 en T2-2 anders als regel-ID zouden tellen.
const CITATION_RE = /canon:([A-Z]{2,6}-\d{2,3})\b/g;
const REVIEW_MAX_DAYS = 365;

// ─── Laden ───────────────────────────────────────────────────────────────────

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function loadRegister(dir = DEFAULT_DIR) {
  const assen = readJson(path.join(dir, 'assen.json'));
  const domeinen = readJson(path.join(dir, 'domeinen.json')).domeinen;
  const bibliografie = readJson(path.join(dir, 'bibliografie.json')).bronnen;
  const regels = [];
  const loadErrors = [];
  for (const d of domeinen) {
    if (d.status === 'gepland') continue;
    const file = path.join(dir, d.bestand);
    if (!fs.existsSync(file)) { loadErrors.push(`domein ${d.prefix}: bestand ${d.bestand} ontbreekt terwijl status ${d.status} is`); continue; }
    const content = readJson(file);
    if (content.domein !== d.prefix) loadErrors.push(`${d.bestand}: veld domein is ${content.domein}, verwacht ${d.prefix}`);
    for (const r of content.regels || []) regels.push({ ...r, _domein: d.prefix, _bestand: d.bestand });
  }
  return { assen, domeinen, bibliografie, regels, loadErrors };
}

// ─── Hulpfuncties ────────────────────────────────────────────────────────────

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// Toepassing → per as een Set van waarden (ontbrekende as of 'alle' = alles).
function scopeSets(toepassing, assen) {
  const out = {};
  for (const [as, waarden] of Object.entries(assen.assen)) {
    const v = toepassing ? toepassing[as] : undefined;
    out[as] = (v === undefined || v === 'alle') ? new Set(waarden) : new Set(v);
  }
  return out;
}

function scopesOverlap(a, b, assen) {
  const sa = scopeSets(a.toepassing, assen), sb = scopeSets(b.toepassing, assen);
  return Object.keys(sa).every(as => [...sa[as]].some(v => sb[as].has(v)));
}

function hasPrecedence(a, b) {
  const over = r => (r.voorrang || []).map(v => v.boven);
  return over(a).includes(b.id) || over(b).includes(a.id);
}

function sameValue(x, y) {
  return JSON.stringify(x) === JSON.stringify(y);
}

// Bestaat `module.identifier` als declaratie in <module>.js? Een constante die
// uit het register komt telt ook mee als hij uit de gegenereerde module wordt
// gedestructureerd: `const { X } = CANON;` of `const { X } = require('./canonConstants.generated');`.
function referenceExists(ref, root, cache) {
  const m = /^([A-Za-z][\w-]*)\.([A-Za-z_$][\w$]*)$/.exec(ref);
  if (!m) return false;
  const file = path.join(root, m[1] + '.js');
  if (!cache.has(file)) cache.set(file, fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
  const src = cache.get(file);
  if (src === null) return false;
  const id = m[2].replace(/\$/g, '\\$');
  const declared = new RegExp(`(?:function\\s*\\*?\\s+${id}\\b|(?:const|let|var|class)\\s+${id}\\b|^\\s*${id}\\s*[:=(])`, 'm');
  if (declared.test(src)) return true;
  const destructure = /(?:const|let|var)\s*\{([^}]*)\}\s*=\s*(?:CANON\b|require\(\s*['"]\.\/canonConstants\.generated['"]\s*\))/g;
  for (const d of src.matchAll(destructure)) {
    if (d[1].split(',').map(s => s.trim().split(':')[0].trim()).includes(m[2])) return true;
  }
  return false;
}

function listCodeFiles(root) {
  const out = [];
  const walk = (dir, recurse) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (recurse) walk(p, true); }
      else if (e.name.endsWith('.js') && p !== GENERATED_FILE && p !== __filename) out.push(p);
    }
  };
  walk(root, false);
  for (const sub of ['public/js', 'activity-detail/src']) {
    const p = path.join(root, sub);
    if (fs.existsSync(p)) walk(p, true);
  }
  return out;
}

// ─── Toetsing ────────────────────────────────────────────────────────────────
//
// options: { root, today (YYYY-MM-DD), codeFiles (array of { file, src }) }

function validateRegister(reg, options = {}) {
  const root = options.root || ROOT;
  const today = options.today || new Date().toISOString().slice(0, 10);
  const errors = [...(reg.loadErrors || [])];
  const warnings = [];
  const err = (r, msg) => errors.push(`${r && r.id ? r.id : '?'}: ${msg}`);
  const refCache = new Map();

  // Vocabulaire
  const domainPrefixes = new Set();
  for (const d of reg.domeinen) {
    if (domainPrefixes.has(d.prefix)) errors.push(`domein ${d.prefix} staat dubbel in domeinen.json`);
    domainPrefixes.add(d.prefix);
    if (!DOMAIN_STATUSES.includes(d.status)) errors.push(`domein ${d.prefix}: onbekende status ${d.status}`);
  }

  // Bibliografie
  for (const [key, b] of Object.entries(reg.bibliografie)) {
    if (!SOURCE_KINDS.includes(b.soort)) errors.push(`bron ${key}: onbekende soort ${b.soort}`);
    if (!b.titel || !b.jaar) errors.push(`bron ${key}: titel en jaar zijn verplicht`);
    if (SCIENTIFIC_KINDS.has(b.soort) && !(typeof b.doi === 'string' && DOI_RE.test(b.doi))) {
      errors.push(`bron ${key}: soort ${b.soort} vereist een geldige DOI`);
    }
    if (!SCIENTIFIC_KINDS.has(b.soort) && !b.doi && !b.isbn && !b.url) {
      errors.push(`bron ${key}: geef een DOI, ISBN of URL`);
    }
  }

  // ID's: uniek over het hele register, prefix = domein, nooit hergebruikt
  // (vervallen regels blijven staan met status vervallen).
  const byId = new Map();
  for (const r of reg.regels) {
    const m = ID_RE.exec(r.id || '');
    if (!m) { err(r, `ongeldig ID (verwacht PREFIX-NN, bijvoorbeeld TAP-02)`); continue; }
    if (m[1] !== r._domein) err(r, `prefix ${m[1]} hoort niet in domein ${r._domein}`);
    if (byId.has(r.id)) err(r, 'ID komt meer dan één keer voor');
    byId.set(r.id, r);
  }

  const constOwners = new Map();
  const active = reg.regels.filter(r => r.status !== 'vervallen');

  for (const r of reg.regels) {
    if (!STATUSES.includes(r.status)) err(r, `status moet een van ${STATUSES.join('/')} zijn`);
    if (r.status === 'vervallen') continue;

    if (typeof r.regel !== 'string' || !r.regel.trim()) err(r, 'veld regel (de regel in één zin) ontbreekt');
    if (!RULE_TYPES.includes(r.type)) err(r, `type moet een van ${RULE_TYPES.join('/')} zijn`);
    if (!STRENGTHS.includes(r.sterkte)) err(r, `sterkte moet een van ${STRENGTHS.join('/')} zijn`);

    // Toepassingsgebied
    if (r.toepassing !== undefined && !isObj(r.toepassing)) err(r, 'toepassing moet een object zijn');
    for (const [as, v] of Object.entries(r.toepassing || {})) {
      const allowed = reg.assen.assen[as];
      if (!allowed) { err(r, `onbekende as ${as} in toepassing`); continue; }
      if (v === 'alle') continue;
      if (!Array.isArray(v) || v.length === 0) { err(r, `as ${as}: geef 'alle' of een niet-lege lijst`); continue; }
      for (const w of v) if (!allowed.includes(w)) err(r, `as ${as}: onbekende waarde ${w}`);
    }

    // Parameters
    if (r.parameters !== undefined && !isObj(r.parameters)) err(r, 'parameters moet een object zijn');
    for (const [naam, p] of Object.entries(r.parameters || {})) {
      if (!isObj(p) || !('waarde' in p)) { err(r, `parameter ${naam}: waarde ontbreekt`); continue; }
      if (typeof p.eenheid !== 'string' || !p.eenheid) err(r, `parameter ${naam}: eenheid ontbreekt`);
      if (p.band !== undefined) {
        const ok = Array.isArray(p.band) && p.band.length === 2 && p.band.every(Number.isFinite) && p.band[0] <= p.band[1];
        if (!ok) err(r, `parameter ${naam}: band moet [ondergrens, bovengrens] zijn`);
        else if (typeof p.waarde !== 'number' || p.waarde < p.band[0] || p.waarde > p.band[1]) {
          err(r, `parameter ${naam}: waarde ${p.waarde} valt buiten de band [${p.band}]`);
        }
      }
      if (p.constante !== undefined) {
        if (!CONST_RE.test(p.constante) || p.constante.startsWith('CANON_')) err(r, `parameter ${naam}: ongeldige constantenaam ${p.constante}`);
        else if (r.modifier) err(r, `parameter ${naam}: een modifier levert geen eigen constante`);
        else if (constOwners.has(p.constante)) err(r, `constante ${p.constante} wordt ook al gedefinieerd door ${constOwners.get(p.constante)}`);
        else constOwners.set(p.constante, `${r.id}.${naam}`);
      }
    }

    // Bewijs, zekerheid en bronnen
    const bronnen = Array.isArray(r.bronnen) ? r.bronnen : [];
    if (r.bronnen !== undefined && !Array.isArray(r.bronnen)) err(r, 'bronnen moet een lijst sleutels zijn');
    for (const b of bronnen) if (!reg.bibliografie[b]) err(r, `bron ${b} staat niet in bibliografie.json`);
    if (['bewijs', 'afleiding', 'definitie'].includes(r.type) && bronnen.length === 0) {
      err(r, `type ${r.type} vereist minstens één bron`);
    }
    if (r.type === 'bewijs' || r.type === 'afleiding') {
      if (!CERTAINTY.includes(r.zekerheid)) err(r, `type ${r.type} vereist zekerheid (${CERTAINTY.join('/')})`);
    }
    if (r.type === 'bewijs') {
      const d = r.directheid;
      if (!isObj(d) || !DIRECTNESS.includes(d.oordeel) || !d.toelichting) {
        err(r, 'type bewijs vereist directheid { oordeel, toelichting } voor de hybride atleet');
      }
    }

    // Sterkte. Hard alleen bij voldoende bewijs (besluit Pieter 2026-12-18,
    // optie b): nooit bij afleiding of keuze, nooit als alle bronnen
    // coachingpraktijk of praktijkbeschrijving zijn, nooit op één losse studie.
    // Geen uitzondering voor veiligheidsgrenzen: die worden standaard of advies
    // met een atleetmelding.
    if (r.sterkte === 'hard') {
      if (r.type === 'afleiding' || r.type === 'keuze') err(r, `sterkte hard kan niet bij type ${r.type}`);
      if (r.type === 'bewijs') {
        const kinds = bronnen.map(b => reg.bibliografie[b] && reg.bibliografie[b].soort).filter(Boolean);
        const synth = kinds.filter(k => SYNTHESIS_KINDS.has(k)).length;
        const primary = kinds.filter(k => PRIMARY_KINDS.has(k)).length;
        if (!['hoog', 'matig'].includes(r.zekerheid)) err(r, 'sterkte hard vereist zekerheid hoog of matig');
        if (synth === 0 && primary < 2) err(r, 'sterkte hard vereist een meta-analyse, review of position stand, of minstens twee studies');
      }
    }
    if (r.sterkte === 'hard' || r.sterkte === 'standaard') {
      const engine = Array.isArray(r.engine) ? r.engine : [];
      const tests = Array.isArray(r.tests) ? r.tests : [];
      if (engine.length === 0) err(r, `sterkte ${r.sterkte} vereist een engine-verwijzing`);
      if (tests.length === 0) err(r, `sterkte ${r.sterkte} vereist een test`);
      for (const t of tests) {
        const p = path.join(root, t);
        if (!fs.existsSync(p)) err(r, `test ${t} bestaat niet`);
        else if (!fs.readFileSync(p, 'utf8').includes(r.id)) err(r, `test ${t} noemt ${r.id} niet`);
      }
    }
    for (const e of (Array.isArray(r.engine) ? r.engine : [])) {
      if (!referenceExists(e, root, refCache)) err(r, `engine-verwijzing ${e} bestaat niet`);
    }

    // Atleetmelding: verplicht bij advies, toegestaan bij standaard en hard.
    if (r.atleetmelding !== undefined || r.sterkte === 'advies') {
      const a = r.atleetmelding;
      if (!isObj(a) || !ADVICE_LEVELS.includes(a.niveau) || typeof a.tekst !== 'string' || !a.tekst.trim()) {
        err(r, `atleetmelding { niveau: ${ADVICE_LEVELS.join('/')}, tekst } is ${r.sterkte === 'advies' ? 'verplicht bij sterkte advies' : 'onvolledig'}`);
      }
    }

    // Modifier: verschuift één parameter van een andere regel binnen diens band.
    if (r.modifier !== undefined) {
      const mod = r.modifier;
      if (!isObj(mod) || !(mod.factor in reg.assen.modifierfactoren) || typeof mod.doel !== 'string') {
        err(r, 'modifier { factor, waarden, doel: "ID.parameter" } is onvolledig of de factor bestaat niet');
      } else {
        const known = reg.assen.modifierfactoren[mod.factor];
        if (!Array.isArray(mod.waarden) || mod.waarden.length === 0) err(r, 'modifier: waarden ontbreken');
        else if (Array.isArray(known)) for (const w of mod.waarden) if (!known.includes(w)) err(r, `modifier: onbekende waarde ${w} voor ${mod.factor}`);
        const [doelId, doelParam] = mod.doel.split('.');
        const target = byId.get(doelId);
        const tp = target && target.parameters && target.parameters[doelParam];
        if (!target || target.status === 'vervallen' || !tp) err(r, `modifier: doel ${mod.doel} bestaat niet`);
        else if (target.modifier) err(r, `modifier: doel ${mod.doel} is zelf een modifier`);
        else if (!Array.isArray(tp.band)) err(r, `modifier: doel ${mod.doel} heeft geen band om binnen te verschuiven`);
        else {
          const own = r.parameters && r.parameters[doelParam];
          if (!own) err(r, `modifier: parameter ${doelParam} ontbreekt in de eigen parameters`);
          else if (typeof own.waarde !== 'number' || own.waarde < tp.band[0] || own.waarde > tp.band[1]) {
            err(r, `modifier: ${own.waarde} valt buiten de band [${tp.band}] van ${mod.doel}`);
          }
        }
      }
    }

    // Voorrang
    for (const v of (Array.isArray(r.voorrang) ? r.voorrang : [])) {
      if (!isObj(v) || !byId.has(v.boven) || !v.reden) err(r, 'voorrang { boven: ID, reden } is onvolledig of het ID bestaat niet');
      else if ((byId.get(v.boven).voorrang || []).some(w => w.boven === r.id)) err(r, `voorrang over ${v.boven} is wederzijds`);
    }

    // Beoordeling
    if (!DATE_RE.test(r.laatste_beoordeling || '')) err(r, 'laatste_beoordeling (YYYY-MM-DD) ontbreekt');
    else {
      const days = (Date.parse(today) - Date.parse(r.laatste_beoordeling)) / 86400000;
      if (days > REVIEW_MAX_DAYS) warnings.push(`${r.id}: laatste beoordeling ${r.laatste_beoordeling} is ouder dan twaalf maanden`);
    }
  }

  // Eén plek per parameter. Twee regels met dezelfde parameter en een
  // overlappend toepassingsgebied: dubbele definitie (zelfde waarde) of
  // conflict (andere waarde), tenzij voorrang is vastgelegd. Modifiers worden
  // alleen met modifiers op hetzelfde doel en dezelfde factor vergeleken.
  const paramKey = (r, naam) => r.modifier
    ? `mod|${r.modifier.doel}|${r.modifier.factor}|${naam}`
    : `par|${naam}`;
  const groups = new Map();
  for (const r of active) for (const naam of Object.keys(r.parameters || {})) {
    if (r.modifier && !(isObj(r.modifier) && Array.isArray(r.modifier.waarden))) continue;
    const k = paramKey(r, naam);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  for (const [k, rs] of groups) {
    const naam = k.split('|').pop();
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i], b = rs[j];
      if (!scopesOverlap(a, b, reg.assen)) continue;
      if (a.modifier && !a.modifier.waarden.some(w => b.modifier.waarden.includes(w))) continue;
      if (hasPrecedence(a, b)) continue;
      const same = sameValue(a.parameters[naam].waarde, b.parameters[naam].waarde);
      errors.push(same
        ? `${a.id}/${b.id}: parameter ${naam} is dubbel gedefinieerd voor een overlappend toepassingsgebied; één plek per parameter`
        : `${a.id}/${b.id}: parameter ${naam} heeft een andere waarde voor een overlappend toepassingsgebied en er is geen voorrang vastgelegd`);
    }
  }

  // Regel-ID's in code moeten bestaan en actief zijn.
  const codeFiles = options.codeFiles || listCodeFiles(root).map(file => ({ file, src: fs.readFileSync(file, 'utf8') }));
  for (const { file, src } of codeFiles) {
    for (const m of src.matchAll(CITATION_RE)) {
      const r = byId.get(m[1]);
      const where = path.relative(root, file) || file;
      if (!r) errors.push(`${where}: verwijst naar canon:${m[1]}, dat niet in het register staat`);
      else if (r.status === 'vervallen') errors.push(`${where}: verwijst naar canon:${m[1]}, dat vervallen is`);
    }
  }

  return { errors, warnings };
}

// ─── Generator ───────────────────────────────────────────────────────────────

function sortedObject(obj) {
  return Object.fromEntries(Object.keys(obj).sort().map(k => [k, obj[k]]));
}

function generateModule(reg) {
  const constants = {};
  const meta = {};
  for (const r of reg.regels) {
    if (r.status === 'vervallen') continue;
    const params = {};
    for (const [naam, p] of Object.entries(r.parameters || {})) {
      params[naam] = sortedObject({
        waarde: p.waarde, eenheid: p.eenheid,
        ...(p.band ? { band: p.band } : {}),
        ...(p.constante ? { constante: p.constante } : {}),
      });
      if (p.constante && !r.modifier) constants[p.constante] = p.waarde;
    }
    meta[r.id] = sortedObject({
      sterkte: r.sterkte,
      type: r.type,
      parameters: sortedObject(params),
      ...(r.toepassing ? { toepassing: r.toepassing } : {}),
      ...(r.modifier ? { modifier: r.modifier } : {}),
      ...(r.atleetmelding ? { atleetmelding: r.atleetmelding } : {}),
    });
  }
  const lines = [
    "'use strict';",
    '// GEGENEREERD door canonRegister.js uit docs/canon/. Niet met de hand wijzigen:',
    '// pas het register aan en draai `npm run canon:gen`. De testsuite faalt als dit',
    '// bestand afwijkt van het register.',
    '//',
    '// Exporteert elke registerparameter met een constante als eigen naam, plus',
    '// CANON_REGELS met per regel-ID de sterkte, parameters (met band voor de',
    '// leerlaag), toepassingsgebied, modifier en atleetmelding.',
    '',
    `const CONSTANTEN = ${JSON.stringify(sortedObject(constants), null, 2)};`,
    '',
    `const CANON_REGELS = ${JSON.stringify(sortedObject(meta), null, 2)};`,
    '',
    'module.exports = Object.freeze({ ...CONSTANTEN, CANON_REGELS: Object.freeze(CANON_REGELS) });',
    '',
  ];
  return lines.join('\n');
}

// ─── CLI ─────────────────────────────────────────────────────────────────────

function run(argv) {
  const reg = loadRegister();
  const { errors, warnings } = validateRegister(reg);
  for (const w of warnings) console.warn('waarschuwing:', w);
  if (errors.length) {
    for (const e of errors) console.error('fout:', e);
    return 1;
  }
  const src = generateModule(reg);
  if (argv.includes('--write')) {
    fs.writeFileSync(GENERATED_FILE, src);
    console.log(`geschreven: ${path.relative(ROOT, GENERATED_FILE)} (${reg.regels.length} regels)`);
    return 0;
  }
  const current = fs.existsSync(GENERATED_FILE) ? fs.readFileSync(GENERATED_FILE, 'utf8') : null;
  if (current !== src) {
    console.error('canonConstants.generated.js loopt achter op het register; draai npm run canon:gen');
    return 1;
  }
  console.log('register en gegenereerde module zijn in orde');
  return 0;
}

if (require.main === module) process.exitCode = run(process.argv.slice(2));

module.exports = {
  loadRegister, validateRegister, generateModule, listCodeFiles,
  GENERATED_FILE, DEFAULT_DIR,
};
