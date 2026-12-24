'use strict';
// ════════════════════════════════════════════════════════════════════════════
// canonRegister.js — laden, toetsen en genereren van het trainingsregelregister
// ════════════════════════════════════════════════════════════════════════════
//
// Het register in docs/canon/ is de enige normatieve bron voor trainings-
// wetenschappelijke getallen. Dit bestand:
//   loadRegister(dir)        leest assen, domeinen, bibliografie, regels en
//                            de workoutbibliotheek (docs/canon/workouts/*.json)
//   validateRegister(reg, o) geeft { errors, warnings } (de conflicttests)
//   generateModule(reg)      levert de broncode van canonConstants.generated.js
//   loadMatrix(dir)          leest de dekkingsmatrix en de beslissingeninventaris
//   validateMatrix(reg, m)   toetst dat elke cel gevuld of expliciet leeg is
//   generateCoverageDoc      levert docs/canon/DEKKING.md
//
// CLI:
//   node canonRegister.js --write   toetst en schrijft canonConstants.generated.js
//                                   en docs/canon/DEKKING.md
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
// Een narratieve review is wetenschappelijk (DOI verplicht) maar geen synthese
// en geen losse studie: hij draagt nooit op zichzelf een harde regel.
const SOURCE_KINDS = ['meta_analyse', 'systematische_review', 'position_stand', 'rct',
  'observationeel', 'narratieve_review', 'praktijkbeschrijving', 'coachingpraktijk'];
const SCIENTIFIC_KINDS = new Set(['meta_analyse', 'systematische_review', 'position_stand', 'rct', 'observationeel', 'narratieve_review']);
const SYNTHESIS_KINDS = new Set(['meta_analyse', 'systematische_review', 'position_stand']);
const PRIMARY_KINDS = new Set(['rct', 'observationeel']);

const ID_RE = /^([A-Z]{2,6})-(\d{2,3})$/;
const CONST_RE = /^[A-Z][A-Z0-9_]*$/;
const DOI_RE = /^10\.\d{4,9}\/\S+$/;
const PROGRESS_ITEM_RE = /^[A-Z]+\d+[a-z]?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Verwijzing naar een regel in code: `canon:TAP-02`. Een expliciete markering,
// omdat PROGRESS-ID's als HC-1 en T2-2 anders als regel-ID zouden tellen.
const CITATION_RE = /canon:([A-Z]{2,6}-\d{2,3})\b/g;
const REVIEW_MAX_DAYS = 365;

// ─── Workoutbibliotheek (WB1) ────────────────────────────────────────────────
// Concrete formats per sessietype, als docs/canon/workouts/<sport>.json. De
// sessietypes zijn de sleutels die de planner nu uitgeeft (buildSessionBlocks
// en buildRunSessionBlocks); test/workoutbibliotheek.unit.test.js bewaakt dat
// die lijst en de switch gelijk blijven.
const WORKOUT_SPORTS = {
  fiets: {
    prefix: 'F',
    sessietypes: ['recovery', 'endurance', 'tempo', 'sweetspot', 'threshold', 'vo2max', 'anaerobic',
      'over_under', 'surges', 'tempo_blocks', 'race_sim', 'race_pace', 'vo2max_30_15', 'long_tempo', 'opener'],
    energiesystemen: ['herstel', 'duur', 'tempo', 'sweetspot', 'drempel', 'vo2max', 'anaeroob'],
    zones: ['Z1', 'Z2', 'Z3', 'Z4', 'Z5'],
    tssZones: ['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'SS'],
  },
  loop: {
    prefix: 'L',
    sessietypes: ['recovery', 'endurance', 'tempo', 'sweetspot', 'threshold', 'vo2max', 'repetition',
      'critical_speed', 'tempo_blocks', 'race_sim', 'opener'],
    energiesystemen: ['herstel', 'duur', 'tempo', 'drempel', 'vo2max', 'snelheid', 'heuvels'],
    zones: ['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'Z6'],
    tssZones: ['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'Z6'],
  },
};
// Krachtbibliotheek (KR4), docs/canon/workouts/kracht.json: een eigen vorm, want
// kracht kent geen zones of duur. Gelezen door strengthLibrary.js.
const STRENGTH_MOVEMENTS = ['knie', 'heup', 'duwen', 'trekken', 'romp'];
const STRENGTH_EQUIPMENT = ['sportschool', 'dumbbells', 'lichaamsgewicht'];
const STRENGTH_SPLITS = ['full', 'upper', 'lower'];
const STRENGTH_EXERCISE_FIELDS = ['id', 'status', 'naam', 'titel', 'beweging', 'spier', 'materiaal', 'vanaf_niveau', 'uitvoering'];
const WORKOUT_PHASES = ['base', 'build', 'peak', 'taper', 'race_week'];
const WORKOUT_ENVIRONMENTS = ['buiten', 'binnen'];
const WORKOUT_EVIDENCE = ['bewijs', 'afleiding', 'keuze'];
const WORKOUT_BUILDERS = ['herstel', 'duur', 'interval', 'lange_tempo', 'opener'];
const WORKOUT_SCALE_KNOBS = ['herhalingen', 'duur'];
const WORKOUT_ID_RE = /^([A-Z])-[A-Z0-9]{2,5}(?:-[A-Za-z0-9]+)*$/;
const WORKOUT_FIELDS = new Set(['id', 'status', 'sport', 'naam', 'familie', 'sessietype', 'energiesysteem',
  'niveau', 'fasen', 'profielen', 'min_plafond', 'omgeving', 'structuur', 'schaal', 'uitleg', 'regels',
  'bronnen', 'bewijs', 'laatste_beoordeling', 'toelichting']);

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
  const workouts = [];
  let kracht = null;
  const workoutDir = path.join(dir, 'workouts');
  if (fs.existsSync(workoutDir)) {
    for (const f of fs.readdirSync(workoutDir).filter(n => n.endsWith('.json')).sort()) {
      const content = readJson(path.join(workoutDir, f));
      const bestand = `workouts/${f}`;
      if (content.sport === 'kracht') { kracht = { ...content, _bestand: bestand }; continue; }
      if (WORKOUT_SPORTS[content.sport] === undefined) { loadErrors.push(`${bestand}: onbekende sport ${content.sport}`); continue; }
      if (!Array.isArray(content.workouts)) { loadErrors.push(`${bestand}: veld workouts moet een lijst zijn`); continue; }
      for (const w of content.workouts) workouts.push({ ...w, _sport: content.sport, _bestand: bestand });
    }
  }
  return { assen, domeinen, bibliografie, regels, workouts, kracht, loadErrors };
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
      if (engine.length === 0 && r.engine_volgt === undefined) err(r, `sterkte ${r.sterkte} vereist een engine-verwijzing`);
      if (tests.length === 0) err(r, `sterkte ${r.sterkte} vereist een test`);
      for (const t of tests) {
        const p = path.join(root, t);
        if (!fs.existsSync(p)) err(r, `test ${t} bestaat niet`);
        else if (!fs.readFileSync(p, 'utf8').includes(r.id)) err(r, `test ${t} noemt ${r.id} niet`);
      }
    }
    // De regel staat vast maar de engine voert hem nog niet (helemaal) uit: het
    // PROGRESS-item dat dat oplost. Een harde regel moet afgedwongen zijn.
    if (r.engine_volgt !== undefined) {
      if (typeof r.engine_volgt !== 'string' || !PROGRESS_ITEM_RE.test(r.engine_volgt)) err(r, 'engine_volgt moet een PROGRESS-item zijn, bijvoorbeeld CAN09a');
      if (r.sterkte === 'hard') err(r, 'sterkte hard kan niet met engine_volgt: de engine moet een harde regel afdwingen');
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

  validateWorkouts(reg, byId, today, errors, warnings);
  if (reg.kracht) validateStrength(reg, byId, errors);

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

// Workoutbibliotheek: elk format volledig beschreven, bronnen in de
// bibliografie, regel-ID's actief, het bewijslabel eerlijk (bewijs en afleiding
// vragen een bron, bewijs een wetenschappelijke) en de structuur bouwbaar door
// planner.buildBlocksFromWorkout. Het dagplafond moet de hoogste werkzone
// toelaten, anders zou de selectie een format kiezen dat de dag verbiedt.
// Krachtbibliotheek (KR4): oefeningen en de opbouw van trainingen, zonder
// aantallen. Getallen horen in de KRA- en INT-regels, dus elk ander veld faalt.
function validateStrength(reg, byId, errors) {
  const k = reg.kracht;
  const err = msg => errors.push(`${k._bestand}: ${msg}`);
  const velden = (o, naam, verwacht) => {
    for (const v of verwacht) if (o[v] === undefined) err(`${naam}: veld ${v} ontbreekt`);
    for (const v of Object.keys(o)) if (!verwacht.includes(v)) err(`${naam}: onbekend veld ${v}`);
  };
  for (const r of k.regels || []) if (!byId.has(r) || byId.get(r).status === 'vervallen') err(`regel ${r} staat niet actief in het register`);
  if (!DATE_RE.test(k.laatste_beoordeling || '')) err('laatste_beoordeling (YYYY-MM-DD) ontbreekt');
  const oefeningen = new Map();
  for (const o of k.oefeningen || []) {
    velden(o, `oefening ${o.id}`, STRENGTH_EXERCISE_FIELDS);
    if (!/^K-[A-Z0-9]+$/.test(o.id || '')) err(`oefening ${o.id}: ongeldig ID (verwacht bijvoorbeeld K-SQUAT)`);
    if (oefeningen.has(o.id)) err(`oefening ${o.id} staat dubbel`);
    oefeningen.set(o.id, o);
    if (!STATUSES.includes(o.status)) err(`oefening ${o.id}: onbekende status ${o.status}`);
    if (!STRENGTH_MOVEMENTS.includes(o.beweging)) err(`oefening ${o.id}: onbekende beweging ${o.beweging}`);
    if (!reg.assen.assen.niveau.includes(o.vanaf_niveau)) err(`oefening ${o.id}: onbekend niveau ${o.vanaf_niveau}`);
    if (!Array.isArray(o.materiaal) || !o.materiaal.length || o.materiaal.some(m => !STRENGTH_EQUIPMENT.includes(m))) err(`oefening ${o.id}: materiaal klopt niet`);
  }
  // Elke plek heeft per materiaal een oefening die ook een beginner kan doen.
  const keuze = (naam, beweging, perMateriaal) => {
    for (const m of STRENGTH_EQUIPMENT) {
      const lijst = (perMateriaal && perMateriaal[m]) || [];
      for (const id of lijst) {
        const o = oefeningen.get(id);
        if (!o || o.status !== 'actief') err(`${naam}: oefening ${id} bestaat niet of is vervallen`);
        else if (o.beweging !== beweging || !o.materiaal.includes(m)) err(`${naam}: ${id} past niet bij ${beweging} met ${m}`);
      }
      if (!lijst.some(id => oefeningen.get(id)?.vanaf_niveau === 'novice')) err(`${naam}: geen oefening voor een beginner met ${m}`);
    }
  };
  const ids = new Set();
  for (const t of k.trainingen || []) {
    velden(t, `training ${t.id}`, ['id', 'naam', 'split', 'plekken']);
    if (ids.has(t.id)) err(`training ${t.id} staat dubbel`);
    ids.add(t.id);
    if (!STRENGTH_SPLITS.includes(t.split)) err(`training ${t.id}: onbekende split ${t.split}`);
    (t.plekken || []).forEach((p, i) => {
      velden(p, `training ${t.id}, plek ${i + 1}`, ['beweging', 'rol', 'keuze']);
      if (!['hoofd', 'bij'].includes(p.rol)) err(`training ${t.id}, plek ${i + 1}: onbekende rol ${p.rol}`);
      keuze(`training ${t.id}, plek ${i + 1}`, p.beweging, p.keuze);
    });
  }
  for (const m of STRENGTH_MOVEMENTS.filter(b => b !== 'romp')) keuze(`wissel ${m}`, m, k.wissel && k.wissel[m]);
}

function validateWorkouts(reg, byId, today, errors, warnings) {
  const seen = new Set();
  const doeltypes = new Set([...(reg.assen.assen.doeltype || []), 'geen']);
  for (const w of reg.workouts || []) {
    const id = w && w.id ? w.id : '?';
    const err = msg => errors.push(`workout ${id} (${w._bestand}): ${msg}`);
    const sport = WORKOUT_SPORTS[w._sport];
    const m = WORKOUT_ID_RE.exec(w.id || '');
    if (!m) err('ongeldig ID (verwacht bijvoorbeeld F-DRE-12)');
    else if (m[1] !== sport.prefix) err(`prefix ${m[1]} hoort niet bij sport ${w._sport} (verwacht ${sport.prefix})`);
    if (seen.has(w.id)) err('ID komt meer dan één keer voor');
    seen.add(w.id);
    for (const k of Object.keys(w)) if (!k.startsWith('_') && !WORKOUT_FIELDS.has(k)) err(`onbekend veld ${k}`);
    if (!STATUSES.includes(w.status)) err(`status moet een van ${STATUSES.join('/')} zijn`);
    if (w.status === 'vervallen') continue;
    if (w.sport !== w._sport) err(`sport ${w.sport} wijkt af van het bestand (${w._sport})`);

    for (const k of ['naam', 'familie', 'uitleg']) if (typeof w[k] !== 'string' || !w[k].trim()) err(`veld ${k} ontbreekt`);
    if (!sport.sessietypes.includes(w.sessietype)) err(`onbekend sessietype ${w.sessietype}`);
    if (!sport.energiesystemen.includes(w.energiesysteem)) err(`onbekend energiesysteem ${w.energiesysteem}`);
    if (!Number.isInteger(w.niveau) || w.niveau < 1 || w.niveau > 10) err('niveau moet een geheel getal van 1 tot en met 10 zijn');

    const list = (veld, allowed) => {
      const v = w[veld];
      if (v === 'alle') return;
      if (!Array.isArray(v) || v.length === 0) { err(`${veld}: geef 'alle' of een niet-lege lijst`); return; }
      for (const x of v) if (!allowed.has(x)) err(`${veld}: onbekende waarde ${x}`);
    };
    list('fasen', new Set(WORKOUT_PHASES));
    list('profielen', doeltypes);
    if (!Array.isArray(w.omgeving) || w.omgeving.length === 0) err('omgeving: geef een niet-lege lijst');
    else for (const x of w.omgeving) if (!WORKOUT_ENVIRONMENTS.includes(x)) err(`omgeving: onbekende waarde ${x}`);
    if (!Number.isInteger(w.min_plafond) || w.min_plafond < 1 || w.min_plafond > sport.zones.length) {
      err(`min_plafond moet een zonenummer van 1 tot en met ${sport.zones.length} zijn`);
    }

    // Structuur
    const s = w.structuur;
    const workZones = [];
    const part = (p, naam, { duur = true, tss = false, vrij = false } = {}) => {
      if (!isObj(p)) { err(`structuur.${naam} ontbreekt`); return; }
      if (!sport.zones.includes(p.zone)) err(`structuur.${naam}: onbekende zone ${p.zone}`);
      if (duur && !(typeof p.duur_min === 'number' && p.duur_min > 0)) err(`structuur.${naam}: duur_min moet positief zijn`);
      if (vrij && !(Number.isInteger(p.min_duur_min) && p.min_duur_min > 0)) err(`structuur.${naam}: min_duur_min moet een positief geheel getal zijn`);
      if (tss && !sport.tssZones.includes(p.tss_zone)) err(`structuur.${naam}: onbekende tss_zone ${p.tss_zone}`);
      if (p.watt !== undefined && p.watt !== 'maximaal' && !sport.zones.includes(p.watt)) err(`structuur.${naam}: watt moet maximaal of een zone zijn`);
      if (p.tekst !== undefined && (typeof p.tekst !== 'string' || !p.tekst.trim())) err(`structuur.${naam}: tekst is leeg`);
    };
    if (!isObj(s) || !WORKOUT_BUILDERS.includes(s.bouwer)) err(`structuur.bouwer moet een van ${WORKOUT_BUILDERS.join('/')} zijn`);
    else if (s.bouwer === 'herstel') {
      part(s.werk, 'werk', { duur: false, vrij: true });
      if (isObj(s.werk)) workZones.push(s.werk.zone);
    } else if (s.bouwer === 'duur' || s.bouwer === 'lange_tempo') {
      part(s.warmup, 'warmup');
      part(s.werk, 'werk', { duur: false, vrij: true });
      if (isObj(s.werk)) workZones.push(s.werk.zone);
      if (s.bouwer === 'lange_tempo') {
        const t = s.staart;
        if (!isObj(t)) err('structuur.staart ontbreekt');
        else {
          if (!Number.isInteger(t.herhalingen) || t.herhalingen < 1) err('structuur.staart.herhalingen moet een positief geheel getal zijn');
          if (!Number.isInteger(t.min_z2_ervoor_min) || t.min_z2_ervoor_min < 0) err('structuur.staart.min_z2_ervoor_min ontbreekt');
          part(t.werk, 'staart.werk', { tss: true });
          part(t.herstel, 'staart.herstel');
          if (isObj(t.werk)) workZones.push(t.werk.zone);
        }
      }
    } else if (s.bouwer === 'opener') {
      // C8b: vast aantal korte inspanningen, de warming-up vangt de slotduur op.
      part(s.warmup, 'warmup', { duur: false, vrij: true });
      part(s.werk, 'werk', { tss: true });
      part(s.herstel, 'herstel');
      part(s.cooldown, 'cooldown');
      if (isObj(s.werk)) {
        workZones.push(s.werk.zone);
        if (!Number.isInteger(s.werk.herhalingen) || s.werk.herhalingen < 1) err('structuur.werk.herhalingen moet een positief geheel getal zijn');
      }
      if (!Number.isInteger(s.totaal_max_min) || s.totaal_max_min < 1) err('structuur.totaal_max_min moet een positief geheel getal zijn');
    } else {
      part(s.warmup, 'warmup');
      part(s.werk, 'werk', { tss: true });
      part(s.herstel, 'herstel');
      part(s.cooldown, 'cooldown');
      if (isObj(s.werk)) workZones.push(s.werk.zone);
      if (s.slotsprint !== undefined) {
        const sp = s.slotsprint;
        if (!isObj(sp) || !(typeof sp.duur_min === 'number' && sp.duur_min > 0)) err('structuur.slotsprint: duur_min moet positief zijn');
      }
    }
    if (isObj(s)) for (const k of Object.keys(s)) {
      if (!['bouwer', 'warmup', 'werk', 'herstel', 'cooldown', 'slotsprint', 'staart', 'totaal_max_min'].includes(k)) err(`structuur: onbekend veld ${k}`);
    }
    const hoogste = Math.max(0, ...workZones.map(z => sport.zones.indexOf(z) + 1));
    if (Number.isInteger(w.min_plafond) && hoogste > w.min_plafond) {
      err(`min_plafond ${w.min_plafond} is lager dan de hoogste werkzone Z${hoogste}`);
    }

    // Schaal
    const sc = w.schaal;
    if (!isObj(sc) || !WORKOUT_SCALE_KNOBS.includes(sc.knop)) err(`schaal.knop moet een van ${WORKOUT_SCALE_KNOBS.join('/')} zijn`);
    else {
      if (!Number.isInteger(sc.min) || sc.min < 1) err('schaal.min moet een positief geheel getal zijn');
      if (sc.max !== null && !(Number.isInteger(sc.max) && sc.max >= sc.min)) err('schaal.max moet null of minstens schaal.min zijn');
      if (sc.knop === 'herhalingen' && isObj(s) && s.bouwer !== 'interval') err('schaal op herhalingen kan alleen bij bouwer interval');
    }

    // Regels, bronnen en bewijslabel
    const regels = Array.isArray(w.regels) ? w.regels : (err('regels moet een lijst zijn'), []);
    for (const r of regels) {
      const rr = byId.get(r);
      if (!rr) err(`regel ${r} staat niet in het register`);
      else if (rr.status === 'vervallen') err(`regel ${r} is vervallen`);
    }
    const bronnen = Array.isArray(w.bronnen) ? w.bronnen : (err('bronnen moet een lijst sleutels zijn'), []);
    for (const b of bronnen) if (!reg.bibliografie[b]) err(`bron ${b} staat niet in bibliografie.json`);
    if (!WORKOUT_EVIDENCE.includes(w.bewijs)) err(`bewijs moet een van ${WORKOUT_EVIDENCE.join('/')} zijn`);
    if ((w.bewijs === 'bewijs' || w.bewijs === 'afleiding') && bronnen.length === 0) err(`bewijs ${w.bewijs} vereist minstens één bron`);
    if (w.bewijs === 'bewijs' && !bronnen.some(b => reg.bibliografie[b] && SCIENTIFIC_KINDS.has(reg.bibliografie[b].soort))) {
      err('bewijs bewijs vereist minstens één wetenschappelijke bron');
    }

    if (!DATE_RE.test(w.laatste_beoordeling || '')) err('laatste_beoordeling (YYYY-MM-DD) ontbreekt');
    else if ((Date.parse(today) - Date.parse(w.laatste_beoordeling)) / 86400000 > REVIEW_MAX_DAYS) {
      warnings.push(`workout ${id}: laatste beoordeling ${w.laatste_beoordeling} is ouder dan twaalf maanden`);
    }
  }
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
      ...(r.engine_volgt ? { engine_volgt: r.engine_volgt } : {}),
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

// ─── Dekkingsmatrix ──────────────────────────────────────────────────────────
//
// docs/canon/dekkingsmatrix.json spant de cellen op uit de vier assen en koppelt
// elke cel per domein aan vragen in PICO-vorm. Een vraag is gevuld met regels of
// expliciet leeg met een terugval. docs/canon/beslissingen.json is de inventaris
// van wat engine.js en planner.js nu beslissen. Schema: docs/canon/README.md.

const COVERAGE_FILE = path.join(DEFAULT_DIR, 'DEKKING.md');
const CANON_TEXT = path.join(ROOT, 'docs', 'PeakForm_Trainingstheorie.md');
const DECISION_ID_RE = /^B-([A-Z]{2,6})-\d{2,3}$/;
const QUESTION_ID_RE = /^V-([A-Z]{2,6})-\d{2,3}$/;
const MODQ_ID_RE = /^M-[A-Z]{3}-\d{2,3}$/;
const GROUNDS = ['canon', 'literatuur_in_code', 'coachingpraktijk', 'afleiding', 'eigen_keuze', 'geen'];
const FALLBACK_KINDS = ['canon', 'engine', 'geen'];
const ROLES = ['primair', 'secundair', 'ondersteunend'];

function loadMatrix(dir = DEFAULT_DIR) {
  return {
    ...readJson(path.join(dir, 'dekkingsmatrix.json')),
    beslissingen: readJson(path.join(dir, 'beslissingen.json')).beslissingen,
  };
}

function canonHeadings(file = CANON_TEXT) {
  if (!fs.existsSync(file)) return new Set();
  return new Set([...fs.readFileSync(file, 'utf8').matchAll(/^#{2,3} (.+)$/gm)].map(m => m[1].trim()));
}

// Alle cellen: het kruisproduct van de vier assen.
function allCells(assen) {
  let cells = [{}];
  for (const [as, waarden] of Object.entries(assen.assen)) {
    cells = cells.flatMap(c => waarden.map(w => ({ ...c, [as]: w })));
  }
  return cells;
}

function cellInScope(cell, toepassing) {
  return Object.entries(toepassing || {}).every(([as, v]) => v === 'alle' || v.includes(cell[as]));
}

// Welke terugval of regel dekt deze cel binnen één vraag? Geeft 'gevuld',
// het leeg-blok, of null (gat).
function questionCoverage(q, cell, byId) {
  for (const id of q.regels || []) {
    const r = byId.get(id);
    if (r && cellInScope(cell, r.toepassing)) return 'gevuld';
  }
  return (q.leeg || []).find(l => cellInScope(cell, l.toepassing)) || null;
}

// options: { root, headings (Set van canonsectiekoppen) }
function validateMatrix(reg, matrix, options = {}) {
  const root = options.root || ROOT;
  const headings = options.headings || canonHeadings();
  const errors = [];
  const refCache = new Map();
  const axes = reg.assen.assen;
  const factors = reg.assen.modifierfactoren;
  const prefixes = new Set(reg.domeinen.map(d => d.prefix));
  const byId = new Map(reg.regels.filter(r => r.status !== 'vervallen').map(r => [r.id, r]));
  const text = v => typeof v === 'string' && v.trim().length > 0;

  const checkScope = (where, toepassing) => {
    if (toepassing === undefined) return;
    if (!isObj(toepassing)) { errors.push(`${where}: toepassing moet een object zijn`); return; }
    for (const [as, v] of Object.entries(toepassing)) {
      if (!axes[as]) { errors.push(`${where}: onbekende as ${as}`); continue; }
      if (v === 'alle') continue;
      if (!Array.isArray(v) || !v.length) { errors.push(`${where}: as ${as} vraagt 'alle' of een niet-lege lijst`); continue; }
      for (const w of v) if (!axes[as].includes(w)) errors.push(`${where}: as ${as} kent de waarde ${w} niet`);
    }
  };
  const checkRefs = (where, refs) => {
    for (const e of refs || []) if (!referenceExists(e, root, refCache)) errors.push(`${where}: engine-verwijzing ${e} bestaat niet`);
  };
  const checkFallback = (where, l) => {
    if (!isObj(l) || !FALLBACK_KINDS.includes(l.soort)) { errors.push(`${where}: terugval vraagt soort ${FALLBACK_KINDS.join('/')}`); return; }
    if (!text(l.gedrag)) errors.push(`${where}: terugval zonder gedrag (wat doet de engine nu)`);
    if (l.soort === 'canon' && !text(l.canon_sectie)) errors.push(`${where}: terugval van soort canon vraagt een canon_sectie`);
    if (l.soort === 'engine' && !(Array.isArray(l.engine) && l.engine.length)) errors.push(`${where}: terugval van soort engine vraagt een engine-verwijzing`);
    if (l.canon_sectie !== undefined && !headings.has(l.canon_sectie)) errors.push(`${where}: canonsectie "${l.canon_sectie}" bestaat niet in de Trainingstheorie`);
    checkRefs(where, l.engine);
  };
  const checkPico = (where, pico) => {
    for (const k of ['p', 'i', 'c', 'o']) if (!isObj(pico) || !text(pico[k])) errors.push(`${where}: PICO-onderdeel ${k} ontbreekt`);
  };

  // Assen: elke modifierfactor heeft een waardenlijst en elke as en factor een definitie.
  for (const [f, waarden] of Object.entries(factors)) {
    if (!Array.isArray(waarden) || !waarden.length) errors.push(`assen.json: modifierfactor ${f} heeft geen waardenlijst`);
    const def = (reg.assen.modifier_definities || {})[f];
    if (!isObj(def) || !text(def.betekenis)) errors.push(`assen.json: modifierfactor ${f} heeft geen definitie`);
    else if (Array.isArray(waarden) && !waarden.includes(def.standaard)) errors.push(`assen.json: standaardwaarde van ${f} staat niet in de waardenlijst`);
  }
  for (const as of Object.keys(axes)) {
    const def = (reg.assen.as_definities || {})[as];
    if (!isObj(def) || !text(def.betekenis)) errors.push(`assen.json: as ${as} heeft geen definitie`);
    else checkRefs(`assen.json as ${as}`, def.engine);
  }

  // Rollen: per doeltype de prioriteit van elke discipline.
  for (const d of axes.doeltype) {
    const rol = (matrix.rollen || {})[d];
    for (const disc of axes.discipline) {
      if (!isObj(rol) || !ROLES.includes(rol[disc])) errors.push(`rollen: doeltype ${d} mist een rol voor ${disc}`);
    }
  }

  // Vragen
  const questions = new Map();
  for (const q of matrix.vragen || []) {
    const where = q.id || '?';
    const m = QUESTION_ID_RE.exec(q.id || '');
    if (!m) { errors.push(`${where}: ongeldig vraag-ID (verwacht V-PREFIX-NN)`); continue; }
    if (questions.has(q.id)) errors.push(`${where}: vraag-ID komt meer dan één keer voor`);
    questions.set(q.id, q);
    if (m[1] !== q.domein || !prefixes.has(q.domein)) errors.push(`${where}: domein ${q.domein} past niet bij het ID of bestaat niet`);
    if (!text(q.vraag)) errors.push(`${where}: vraag ontbreekt`);
    checkPico(where, q.pico);
    checkScope(where, q.toepassing);
    for (const as of q.onderscheid || []) if (!axes[as]) errors.push(`${where}: onderscheid noemt onbekende as ${as}`);
    const regels = Array.isArray(q.regels) ? q.regels : [];
    for (const id of regels) {
      const r = byId.get(id);
      if (!r) errors.push(`${where}: regel ${id} bestaat niet of is vervallen`);
      else if (r.modifier) errors.push(`${where}: ${id} is een modifier en hoort bij een modifiervraag`);
    }
    const legen = Array.isArray(q.leeg) ? q.leeg : [];
    if (!regels.length && !legen.length) errors.push(`${where}: niet gevuld en niet expliciet leeg`);
    legen.forEach((l, i) => { checkScope(`${where} leeg[${i}]`, l.toepassing); checkFallback(`${where} leeg[${i}]`, l); });
  }

  // Cellen: per domein minstens één vraag of expliciet niet van toepassing, en
  // elke vraag die een cel raakt is voor die cel gevuld of expliciet leeg.
  const nvt = Array.isArray(matrix.niet_van_toepassing) ? matrix.niet_van_toepassing : [];
  nvt.forEach((n, i) => {
    if (!prefixes.has(n.domein) || !text(n.reden)) errors.push(`niet_van_toepassing[${i}]: domein of reden ontbreekt`);
    checkScope(`niet_van_toepassing[${i}]`, n.toepassing);
  });
  const cells = allCells(reg.assen);
  const stats = { cellen: cells.length, gevuld: 0, leeg: 0, nvt: 0, perDomein: {} };
  const key = c => Object.values(c).join(' × ');
  const gaps = new Map();
  const gap = (msg, cell) => { if (!gaps.has(msg)) gaps.set(msg, []); gaps.get(msg).push(key(cell)); };
  for (const d of reg.domeinen) {
    const ds = stats.perDomein[d.prefix] = { gevuld: 0, leeg: 0, nvt: 0 };
    const qs = [...questions.values()].filter(q => q.domein === d.prefix);
    for (const cell of cells) {
      const applicable = qs.filter(q => cellInScope(cell, q.toepassing));
      const excluded = nvt.some(n => n.domein === d.prefix && cellInScope(cell, n.toepassing));
      if (excluded && applicable.length) { gap(`domein ${d.prefix}: cel heeft een vraag en staat ook op niet van toepassing`, cell); continue; }
      if (excluded) { ds.nvt++; stats.nvt++; continue; }
      if (!applicable.length) { gap(`domein ${d.prefix}: cel zonder vraag en zonder niet-van-toepassing`, cell); continue; }
      let filled = 0;
      for (const q of applicable) {
        const cov = questionCoverage(q, cell, byId);
        if (cov === null) gap(`${q.id}: cel is niet gevuld en niet expliciet leeg`, cell);
        else if (cov === 'gevuld') filled++;
      }
      if (filled === applicable.length) { ds.gevuld++; stats.gevuld++; } else { ds.leeg++; stats.leeg++; }
    }
  }
  for (const [msg, list] of gaps) errors.push(`${msg} (${list.length} cellen, bijvoorbeeld ${list[0]})`);

  // Modifiers: per factor en domein een vraag of expliciet niet van toepassing.
  const mod = matrix.modifiers || {};
  const modQuestions = new Map();
  for (const q of mod.vragen || []) {
    const where = q.id || '?';
    if (!MODQ_ID_RE.test(q.id || '')) { errors.push(`${where}: ongeldig modifiervraag-ID (verwacht M-XXX-NN)`); continue; }
    if (modQuestions.has(q.id)) errors.push(`${where}: ID komt meer dan één keer voor`);
    modQuestions.set(q.id, q);
    const known = factors[q.factor];
    if (!Array.isArray(known)) { errors.push(`${where}: onbekende factor ${q.factor}`); continue; }
    if (!Array.isArray(q.waarden) || !q.waarden.length) errors.push(`${where}: waarden ontbreken`);
    else for (const w of q.waarden) if (!known.includes(w)) errors.push(`${where}: factor ${q.factor} kent de waarde ${w} niet`);
    if (!text(q.vraag)) errors.push(`${where}: vraag ontbreekt`);
    checkPico(where, q.pico);
    const doms = Array.isArray(q.domeinen) ? q.domeinen : [];
    if (!doms.length) errors.push(`${where}: domeinen ontbreken`);
    for (const d of doms) if (!prefixes.has(d)) errors.push(`${where}: onbekend domein ${d}`);
    const doelen = Array.isArray(q.doel_vragen) ? q.doel_vragen : [];
    if (!doelen.length) errors.push(`${where}: doel_vragen ontbreken`);
    for (const id of doelen) {
      const t = questions.get(id);
      if (!t) errors.push(`${where}: doelvraag ${id} bestaat niet`);
      else if (!doms.includes(t.domein)) errors.push(`${where}: doelvraag ${id} ligt in domein ${t.domein}, dat niet in domeinen staat`);
    }
    for (const d of doms) if (!doelen.some(id => questions.get(id) && questions.get(id).domein === d)) errors.push(`${where}: domein ${d} zonder doelvraag`);
    const regels = Array.isArray(q.regels) ? q.regels : [];
    for (const id of regels) {
      const r = byId.get(id);
      if (!r) errors.push(`${where}: regel ${id} bestaat niet of is vervallen`);
      else if (!r.modifier || r.modifier.factor !== q.factor) errors.push(`${where}: ${id} is geen modifier op ${q.factor}`);
    }
    if (!regels.length) {
      if (q.leeg === undefined) errors.push(`${where}: niet gevuld en niet expliciet leeg`);
      else checkFallback(where, q.leeg);
    }
  }
  const modNvt = Array.isArray(mod.niet_van_toepassing) ? mod.niet_van_toepassing : [];
  for (const f of Object.keys(factors)) for (const d of reg.domeinen) {
    const has = [...modQuestions.values()].some(q => q.factor === f && (q.domeinen || []).includes(d.prefix));
    const out = modNvt.filter(n => n.factor === f && n.domein === d.prefix);
    if (has && out.length) errors.push(`modifier ${f} × ${d.prefix}: heeft een vraag en staat ook op niet van toepassing`);
    else if (!has && !out.length) errors.push(`modifier ${f} × ${d.prefix}: geen vraag en niet expliciet niet van toepassing`);
    else if (!has && !text(out[0].reden)) errors.push(`modifier ${f} × ${d.prefix}: niet van toepassing zonder reden`);
  }
  for (const n of modNvt) if (!(n.factor in factors) || !prefixes.has(n.domein)) errors.push(`modifiers.niet_van_toepassing: onbekende factor of domein (${n.factor} × ${n.domein})`);

  // Beslissingen: elke beslissing wijst naar bestaande code en naar een vraag.
  const decided = new Set();
  const seen = new Set();
  for (const b of matrix.beslissingen || []) {
    const where = b.id || '?';
    const m = DECISION_ID_RE.exec(b.id || '');
    if (!m) { errors.push(`${where}: ongeldig beslissing-ID (verwacht B-PREFIX-NN)`); continue; }
    if (seen.has(b.id)) errors.push(`${where}: ID komt meer dan één keer voor`);
    seen.add(b.id);
    if (m[1] !== b.domein || !prefixes.has(b.domein)) errors.push(`${where}: domein ${b.domein} past niet bij het ID of bestaat niet`);
    if (!text(b.beslissing) || !text(b.waarde_nu)) errors.push(`${where}: beslissing of waarde_nu ontbreekt`);
    if (!GROUNDS.includes(b.onderbouwing)) errors.push(`${where}: onderbouwing moet een van ${GROUNDS.join('/')} zijn`);
    if (b.canon_sectie !== null && !headings.has(b.canon_sectie)) errors.push(`${where}: canonsectie "${b.canon_sectie}" bestaat niet in de Trainingstheorie`);
    if (!Array.isArray(b.engine) || !b.engine.length) errors.push(`${where}: engine-verwijzing ontbreekt`);
    checkRefs(where, b.engine);
    for (const v of b.varieert_nu_op || []) if (!axes[v] && !(v in factors)) errors.push(`${where}: varieert_nu_op noemt onbekende as of factor ${v}`);
    const vragen = Array.isArray(b.vragen) ? b.vragen : [];
    if (!vragen.some(id => questions.has(id))) errors.push(`${where}: geen vraag in de matrix gekoppeld`);
    for (const id of vragen) {
      if (!questions.has(id) && !modQuestions.has(id)) errors.push(`${where}: vraag ${id} bestaat niet`);
      decided.add(id);
    }
  }
  // Een vraag zonder beslissing is alleen geldig als de engine er niets over beslist.
  for (const q of questions.values()) {
    if (decided.has(q.id) || (q.regels || []).length) continue;
    if (!(q.leeg || []).some(l => l.soort === 'geen')) errors.push(`${q.id}: geen beslissing gekoppeld, terwijl de terugval zegt dat de engine wel iets beslist`);
  }

  // Elke actieve regel staat in de matrix.
  const placed = new Set([...questions.values(), ...modQuestions.values()].flatMap(q => q.regels || []));
  for (const r of byId.values()) if (!placed.has(r.id)) errors.push(`${r.id}: regel staat bij geen enkele vraag in de dekkingsmatrix`);

  // Ontbrekende aswaarden: gaten op de assen zelf.
  (matrix.ontbrekende_aswaarden || []).forEach((o, i) => {
    const where = `ontbrekende_aswaarden[${i}]`;
    if (!axes[o.as]) errors.push(`${where}: onbekende as ${o.as}`);
    else if (axes[o.as].includes(o.waarde)) errors.push(`${where}: ${o.waarde} staat al op de as ${o.as}`);
    if (!text(o.gedrag_nu)) errors.push(`${where}: gedrag_nu ontbreekt`);
    if (!questions.has(o.vraag)) errors.push(`${where}: vraag ${o.vraag} bestaat niet`);
    checkRefs(where, o.engine);
  });

  return { errors, stats };
}

// Leesbare weergave van de matrix: docs/canon/DEKKING.md.
function generateCoverageDoc(reg, matrix) {
  const { stats } = validateMatrix(reg, matrix);
  const axes = reg.assen.assen;
  const byId = new Map(reg.regels.filter(r => r.status !== 'vervallen').map(r => [r.id, r]));
  const qs = matrix.vragen || [];
  const mqs = (matrix.modifiers && matrix.modifiers.vragen) || [];
  const scopeText = t => {
    const parts = Object.entries(t || {}).filter(([, v]) => v !== 'alle').map(([as, v]) => `${as}: ${v.join(', ')}`);
    return parts.length ? parts.join('; ') : 'alle cellen';
  };
  const modsFor = id => [...new Set(mqs.filter(m => (m.doel_vragen || []).includes(id)).map(m => m.factor))];
  const L = [];
  L.push('# Dekkingsmatrix van de canon', '');
  L.push('Gegenereerd door canonRegister.js uit dekkingsmatrix.json, beslissingen.json en assen.json.',
    'Niet met de hand wijzigen: pas de bronbestanden aan en draai `npm run canon:gen`.', '');
  L.push('## Stand', '');
  L.push(`De vier assen spannen ${stats.cellen} cellen op (${Object.entries(axes).map(([as, w]) => `${w.length} × ${as}`).join(', ')}).`,
    `Per domein is elke cel gevuld, expliciet leeg met een terugval, of niet van toepassing: ${stats.gevuld} gevuld, ${stats.leeg} leeg, ${stats.nvt} niet van toepassing.`,
    `De inventaris telt ${matrix.beslissingen.length} beslissingen, de matrix ${qs.length} vragen en ${mqs.length} modifiervragen.`, '');
  L.push('| Domein | Status | Beslissingen | Vragen | Gevuld | Leeg: canon | Leeg: alleen engine | Leeg: engine beslist niets | Cellen gevuld | Cellen leeg | Cellen n.v.t. |',
    '|---|---|---|---|---|---|---|---|---|---|---|');
  for (const d of reg.domeinen) {
    const dq = qs.filter(q => q.domein === d.prefix);
    const kinds = k => dq.filter(q => !(q.regels || []).length && (q.leeg || []).some(l => l.soort === k)).length;
    const s = stats.perDomein[d.prefix];
    L.push(`| ${d.prefix} ${d.naam} | ${d.status} | ${matrix.beslissingen.filter(b => b.domein === d.prefix).length} | ${dq.length} | ${dq.filter(q => (q.regels || []).length).length} | ${kinds('canon')} | ${kinds('engine')} | ${kinds('geen')} | ${s.gevuld} | ${s.leeg} | ${s.nvt} |`);
  }
  L.push('', 'Een vraag met meerdere terugvallen telt in elke kolom waar hij een terugval heeft.', '');

  L.push('## Cellen per doeltype en discipline', '');
  L.push('Elke regel is een groep van ' + (axes.niveau.length * axes.urenbudget.length) + ' cellen (niveau × urenbudget). Per domein het aantal vragen dat de groep raakt; een streepje betekent niet van toepassing. Alle vragen zijn leeg tot hun domein is omgezet; gevulde vragen staan er dan als gevuld/totaal.', '');
  L.push(`| Doeltype | Discipline | Rol | ${reg.domeinen.map(d => d.prefix).join(' | ')} |`, `|---|---|---|${reg.domeinen.map(() => '---').join('|')}|`);
  for (const dt of axes.doeltype) for (const disc of axes.discipline) {
    const cols = reg.domeinen.map(d => {
      const hit = qs.filter(q => q.domein === d.prefix && cellInScope({ doeltype: dt, discipline: disc }, { doeltype: (q.toepassing || {}).doeltype || 'alle', discipline: (q.toepassing || {}).discipline || 'alle' }));
      if (!hit.length) return '-';
      const filled = hit.filter(q => (q.regels || []).length).length;
      return filled ? `${filled}/${hit.length}` : String(hit.length);
    });
    L.push(`| ${dt} | ${disc} | ${matrix.rollen[dt][disc]} | ${cols.join(' | ')} |`);
  }
  L.push('');

  L.push('## Vragen per domein', '');
  L.push('Onderscheid: de assen waarop het antwoord naar verwachting verschilt. Modifiers: de factoren met een modifiervraag op deze vraag.', '');
  for (const d of reg.domeinen) {
    L.push(`### ${d.prefix} ${d.naam}`, '');
    for (const q of qs.filter(x => x.domein === d.prefix)) {
      const bs = matrix.beslissingen.filter(b => (b.vragen || []).includes(q.id)).map(b => b.id);
      L.push(`**${q.id}** ${q.vraag}`, '');
      L.push(`- Populatie: ${q.pico.p}. Ingreep: ${q.pico.i}. Vergelijking: ${q.pico.c}. Uitkomst: ${q.pico.o}.`);
      L.push(`- Cellen: ${scopeText(q.toepassing)}. Onderscheid: ${(q.onderscheid || []).join(', ') || 'geen'}. Modifiers: ${modsFor(q.id).join(', ') || 'geen'}.`);
      L.push(`- Beslissingen nu: ${bs.join(', ') || 'geen, de engine beslist hier niets'}.`);
      if ((q.regels || []).length) L.push(`- Regels: ${q.regels.join(', ')}.`);
      for (const l of q.leeg || []) {
        const src = [l.canon_sectie ? `canon "${l.canon_sectie}"` : null, ...(l.engine || [])].filter(Boolean).join(', ');
        const covered = (q.regels || []).some(id => byId.has(id));
        L.push(`- ${covered ? 'Terugval buiten de regels' : 'Leeg'}${l.toepassing ? ` (${scopeText(l.toepassing)})` : ''}, terugval ${l.soort}: ${l.gedrag}${src ? ` Bron: ${src}.` : ''}`);
      }
      L.push('');
    }
  }

  L.push('## Modifiers', '');
  L.push('Een modifier verschuift een parameter binnen de band van een regel. Per factor en domein staat er een modifiervraag of een reden waarom de factor daar niet speelt.', '');
  L.push(`| Factor | Waarden | ${reg.domeinen.map(d => d.prefix).join(' | ')} |`, `|---|---|${reg.domeinen.map(() => '---').join('|')}|`);
  for (const [f, waarden] of Object.entries(reg.assen.modifierfactoren)) {
    const cols = reg.domeinen.map(d => {
      const ids = mqs.filter(m => m.factor === f && (m.domeinen || []).includes(d.prefix)).map(m => m.id.replace(/^M-/, ''));
      return ids.length ? ids.join(' ') : 'n.v.t.';
    });
    L.push(`| ${f} | ${(waarden || []).join(', ')} | ${cols.join(' | ')} |`);
  }
  L.push('');
  for (const m of mqs) {
    L.push(`**${m.id}** (${m.factor}: ${m.waarden.join(', ')}) ${m.vraag}`, '');
    L.push(`- Populatie: ${m.pico.p}. Ingreep: ${m.pico.i}. Vergelijking: ${m.pico.c}. Uitkomst: ${m.pico.o}.`);
    L.push(`- Verschuift: ${m.doel_vragen.join(', ')}.`);
    if ((m.regels || []).length) L.push(`- Regels: ${m.regels.join(', ')}.`);
    else L.push(`- Leeg, terugval ${m.leeg.soort}: ${m.leeg.gedrag}${(m.leeg.engine || []).length ? ` Bron: ${m.leeg.engine.join(', ')}.` : ''}`);
    L.push('');
  }
  L.push('Niet van toepassing:', '');
  for (const n of (matrix.modifiers && matrix.modifiers.niet_van_toepassing) || []) L.push(`- ${n.factor} × ${n.domein}: ${n.reden}`);
  L.push('');

  L.push('## Niet van toepassing per cel', '');
  for (const n of matrix.niet_van_toepassing || []) L.push(`- ${n.domein} (${scopeText(n.toepassing)}): ${n.reden}`);
  L.push('');

  L.push('## Gaten op de assen zelf', '');
  L.push('Atleetsituaties die geen eigen waarde op een as hebben en dus stil op een andere cel terugvallen. Of ze een waarde krijgen is een besluit, geen bevinding.', '');
  L.push('| As | Ontbrekende waarde | Wat er nu gebeurt | Vraag |', '|---|---|---|---|');
  for (const o of matrix.ontbrekende_aswaarden || []) L.push(`| ${o.as} | ${o.waarde} | ${o.gedrag_nu} | ${o.vraag} |`);
  L.push('', 'Voorgestelde extra modifierfactoren, nog niet in assen.json:', '');
  for (const v of matrix.voorgestelde_factoren || []) L.push(`- ${v.factor}: ${v.reden}`);
  L.push('');

  L.push('## Beslissingen die de engine nu neemt', '');
  L.push('| ID | Beslissing | Waarde nu | Onderbouwing | Varieert nu op | Vragen |', '|---|---|---|---|---|---|');
  for (const b of matrix.beslissingen) {
    L.push(`| ${b.id} | ${b.beslissing} | ${b.waarde_nu} | ${b.onderbouwing}${b.canon_sectie ? `: "${b.canon_sectie}"` : ''} | ${(b.varieert_nu_op || []).join(', ') || 'niets'} | ${b.vragen.join(', ')} |`);
  }
  L.push('');
  return L.join('\n');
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
  const matrix = loadMatrix();
  const matrixErrors = validateMatrix(reg, matrix).errors;
  if (matrixErrors.length) {
    for (const e of matrixErrors) console.error('fout:', e);
    return 1;
  }
  const src = generateModule(reg);
  const doc = generateCoverageDoc(reg, matrix);
  if (argv.includes('--write')) {
    fs.writeFileSync(GENERATED_FILE, src);
    fs.writeFileSync(COVERAGE_FILE, doc);
    console.log(`geschreven: ${path.relative(ROOT, GENERATED_FILE)} (${reg.regels.length} regels, ${reg.workouts.length} workouts getoetst) en ${path.relative(ROOT, COVERAGE_FILE)}`);
    return 0;
  }
  const read = f => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null);
  if (read(GENERATED_FILE) !== src || read(COVERAGE_FILE) !== doc) {
    console.error('canonConstants.generated.js of docs/canon/DEKKING.md loopt achter op het register; draai npm run canon:gen');
    return 1;
  }
  console.log('register, dekkingsmatrix en gegenereerde bestanden zijn in orde');
  return 0;
}

if (require.main === module) process.exitCode = run(process.argv.slice(2));

module.exports = {
  loadRegister, validateRegister, generateModule, listCodeFiles,
  loadMatrix, validateMatrix, generateCoverageDoc, allCells,
  GENERATED_FILE, COVERAGE_FILE, DEFAULT_DIR, WORKOUT_SPORTS,
};
