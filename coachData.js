'use strict';
// Gegevens uit het coachgesprek vastleggen (M6j). Puur: geen I/O en geen eigen
// klok; datum, huidige instellingen en zoekresultaten komen van de aanroeper.
//
// Twee soorten:
// 1. Metingen (gewicht, slaap, voedingsregel) legt de coach direct vast met
//    leg_meting_vast. De server schrijft via de bestaande opslag (weights,
//    sleep, food_log) en zet onder het antwoord een bon met Ongedaan maken.
// 2. Instellingen en doelen (FTP, drempels, streefgewicht, doel) stelt de coach
//    voor met stel_gegevenswijziging_voor; de atleet beslist met Toepassen of
//    Niet doen, zoals bij een schemavoorstel.
// De AI levert alleen wat de atleet zelf noemde. Voedingswaarden komen nooit
// van de AI: een voedingsregel gebruikt een product dat PeakForm al kent.

const foodLog = require('./foodLog');
const nutritionPhase = require('./nutritionPhase');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS_BACK = 60;
const MEAS_KINDS = ['gewicht', 'slaap', 'voeding'];
const LIMITS = {
  gewicht: { min: 30, max: 250 },
  slaap: { min: 0.5, max: 16 },
  gram: { max: 3000 },
  portie: { max: 20 },
};
const MON = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const MEAL_LABEL = Object.fromEntries(foodLog.MEAL_MOMENTS.map(m => [m.key, m.label.toLowerCase()]));

const DATA_TOOL = {
  name: 'leg_meting_vast',
  description:
    'Leg een meting vast die de atleet zelf als feit noemt: zijn gewicht, hoe lang hij sliep, of iets wat hij at. ' +
    'Wordt direct opgeslagen; de atleet ziet een bon met Ongedaan maken. Nooit voor schattingen, plannen of ' +
    'getallen die hij niet zelf noemde. Slaap hoort bij de ochtend waarop hij wakker werd (vannacht = vandaag). ' +
    'Voeding kan alleen met een product dat hij eerder in PeakForm logde; voedingswaarden geef je nooit op.',
  input_schema: {
    type: 'object',
    properties: {
      soort: { type: 'string', enum: MEAS_KINDS },
      datum: { type: 'string', description: 'YYYY-MM-DD; weglaten = vandaag. Nooit in de toekomst.' },
      gewicht_kg: { type: 'number', description: 'Bij gewicht: kilo zoals de atleet het noemde.' },
      slaap_uren: { type: 'number', description: 'Bij slaap: uren geslapen zoals de atleet het noemde.' },
      slaap_kwaliteit: { type: 'integer', description: 'Bij slaap, alleen als de atleet het noemt: 1 (slecht) tot 5 (uitstekend).' },
      product: { type: 'string', description: 'Bij voeding: productnaam zoals de atleet het noemde.' },
      hoeveelheid: { type: 'number', description: 'Bij voeding: hoeveelheid in de eenheid hieronder.' },
      eenheid: { type: 'string', enum: foodLog.UNITS, description: 'Bij voeding: g of portie.' },
      maaltijd: { type: 'string', enum: foodLog.MEAL_KEYS, description: 'Bij voeding: het eetmoment.' },
    },
    required: ['soort'],
  },
};

// Velden die de coach via een bevestigingskaart mag wijzigen. scope = waar het
// in de user-rij staat (settings of goals), key = de sleutel daarin. Grenzen
// gelijk aan POST /api/data en de Instellingen-tab.
const intIn = (min, max) => v => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
function parsePace(v) {
  const s = String(v ?? '').trim().replace(/\s*(\/\s*km|min\/km)$/i, '');
  let sec = null;
  const m = s.match(/^(\d{1,2})[:.,'](\d{2})$/);
  if (m) sec = Number(m[1]) * 60 + Number(m[2]);
  else if (/^\d{3}$/.test(s)) sec = Number(s);
  return Number.isInteger(sec) && sec >= 150 && sec <= 600 ? sec : null;
}
const paceLabel = sec => Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0') + ' /km';
const nl = n => String(n).replace('.', ',');

const FIELDS = {
  ftp:              { label: 'FTP',               scope: 'settings', parse: intIn(80, 600),  fmt: v => v + ' W' },
  lthr:             { label: 'LTHR fiets',        scope: 'settings', parse: intIn(100, 220), fmt: v => v + ' bpm' },
  lthrRun:          { label: 'LTHR hardlopen',    scope: 'settings', parse: intIn(100, 220), fmt: v => v + ' bpm' },
  hrMax:            { label: 'Max hartslag',      scope: 'settings', parse: intIn(120, 230), fmt: v => v + ' bpm' },
  thresholdPace:    { label: 'Drempeltempo',      scope: 'settings', parse: parsePace,       fmt: paceLabel },
  weightTarget:     { label: 'Streefgewicht',     scope: 'goals',
                      parse: v => { const n = Math.round(Number(String(v).replace(',', '.')) * 10) / 10; return Number.isFinite(n) && n >= 40 && n <= 200 ? n : null; },
                      fmt: v => nl(v) + ' kg' },
  weightTargetDate: { label: 'Streefdatum gewicht', scope: 'goals', future: true,
                      parse: v => (isValidISO(v) ? v : null), fmt: v => dateLabel(v, true) },
  nutritionPhase:   { label: 'Voedingsfase',      scope: 'settings', parse: nutritionPhase.parsePhase, fmt: v => nutritionPhase.LABEL[v] || v },
  nutritionPhaseSince: { label: 'Voedingsfase sinds', scope: 'settings', past: true,
                      parse: nutritionPhase.parseSince, fmt: v => dateLabel(v, true) },
  primary:          { label: 'Hoofddoel',         scope: 'goals', parse: text(3, 200),       fmt: v => v },
  timeline:         { label: 'Termijn',           scope: 'goals', parse: text(2, 100),       fmt: v => v },
};
const FIELD_KEYS = Object.keys(FIELDS);
const MAX_SETTING_CHANGES = 4;

function text(min, max) {
  return v => {
    const s = String(v ?? '').replace(/\s+/g, ' ').trim();
    return s.length >= min ? s.slice(0, max) : null;
  };
}

const SETTINGS_TOOL = {
  name: 'stel_gegevenswijziging_voor',
  description:
    'Stel een wijziging van een instelling of doel voor die de atleet zelf noemt of vraagt: FTP, LTHR, drempeltempo, ' +
    'max hartslag, streefgewicht (met streefdatum), voedingsfase (cut, onderhoud of opbouw; startdatum standaard vandaag), hoofddoel of termijn. De atleet ziet een kaart met de oude en nieuwe ' +
    'waarde en beslist met Toepassen of Niet doen; er verandert niets zonder zijn klik. Geef alleen waarden die de atleet ' +
    'noemde of die letterlijk in de context staan; reken of schat niets zelf.',
  input_schema: {
    type: 'object',
    properties: {
      samenvatting: { type: 'string', description: 'Eén korte zin: wat verandert er.' },
      wijzigingen: {
        type: 'array', minItems: 1, maxItems: MAX_SETTING_CHANGES,
        items: {
          type: 'object',
          properties: {
            veld: { type: 'string', enum: FIELD_KEYS },
            waarde: { type: 'string', description: 'Nieuwe waarde. FTP in watt, LTHR en hartslag in bpm, drempeltempo als m:ss per km, streefgewicht in kg, streefdatum YYYY-MM-DD, voedingsfase cut|onderhoud|opbouw, startdatum fase YYYY-MM-DD, doel en termijn in woorden.' },
            reden: { type: 'string', description: 'Korte reden in woorden.' },
          },
          required: ['veld', 'waarde'],
        },
      },
    },
    required: ['wijzigingen'],
  },
};

function isValidISO(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// "18 dec", met jaar alleen als dat erom vraagt.
function dateLabel(iso, withYear = false) {
  const d = new Date(iso + 'T12:00:00Z');
  return d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + (withYear ? ' ' + d.getUTCFullYear() : '');
}

const round1 = n => Math.round(Number(n) * 10) / 10;
const hoursLabel = h => nl(round1(h)) + ' uur';

// Datum van een meting: weglaten = vandaag; niet in de toekomst, niet ouder dan 60 dagen.
function measurementDate(raw, todayISO) {
  if (raw == null || raw === '') return { datum: todayISO };
  if (!isValidISO(raw)) return { fout: 'datum moet YYYY-MM-DD zijn' };
  if (raw > todayISO) return { fout: 'datum ligt in de toekomst; leg alleen vast wat al gebeurd is' };
  if (raw < addDays(todayISO, -MAX_DAYS_BACK)) return { fout: 'datum ligt meer dan ' + MAX_DAYS_BACK + ' dagen terug; laat de atleet dat zelf invoeren' };
  return { datum: raw };
}

// Toetst de tool-invoer van leg_meting_vast. Geeft { meting } of { fout }.
// Bij voeding blijft het product een naam; de server zoekt het op (pickFood).
function validateMeasurement(input, { todayISO }) {
  const soort = input?.soort;
  if (!MEAS_KINDS.includes(soort)) return { fout: 'soort moet gewicht, slaap of voeding zijn' };
  const d = measurementDate(input.datum, todayISO);
  if (d.fout) return d;
  const datum = d.datum;

  if (soort === 'gewicht') {
    const kg = round1(input.gewicht_kg);
    if (!Number.isFinite(kg) || kg < LIMITS.gewicht.min || kg > LIMITS.gewicht.max) {
      return { fout: `gewicht moet tussen ${LIMITS.gewicht.min} en ${LIMITS.gewicht.max} kg liggen` };
    }
    return { meting: { soort, datum, kg } };
  }

  if (soort === 'slaap') {
    const uren = Math.round(Number(input.slaap_uren) * 100) / 100;
    if (!Number.isFinite(uren) || uren < LIMITS.slaap.min || uren > LIMITS.slaap.max) {
      return { fout: `slaap moet tussen ${nl(LIMITS.slaap.min)} en ${LIMITS.slaap.max} uur liggen` };
    }
    let kwaliteit = null;
    if (input.slaap_kwaliteit != null && input.slaap_kwaliteit !== '') {
      kwaliteit = Number(input.slaap_kwaliteit);
      if (!Number.isInteger(kwaliteit) || kwaliteit < 1 || kwaliteit > 5) return { fout: 'slaapkwaliteit moet 1 tot 5 zijn' };
    }
    return { meting: { soort, datum, uren, kwaliteit } };
  }

  // voeding
  const product = String(input.product || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (product.length < 2) return { fout: 'productnaam ontbreekt' };
  if (!foodLog.MEAL_KEYS.includes(input.maaltijd)) return { fout: 'maaltijd ontbreekt; vraag de atleet bij welk eetmoment het hoort' };
  const eenheid = input.eenheid === 'portie' ? 'portie' : 'g';
  const q = Number(input.hoeveelheid);
  const max = eenheid === 'g' ? LIMITS.gram.max : LIMITS.portie.max;
  if (!Number.isFinite(q) || q <= 0 || q > max) return { fout: `hoeveelheid moet groter dan 0 en hoogstens ${max} ${eenheid === 'g' ? 'g' : 'porties'} zijn` };
  return { meting: { soort, datum, product, hoeveelheid: q, eenheid, maaltijd: input.maaltijd } };
}

// Kiest het product uit de zoekresultaten van db.searchFoods. Exacte naam
// (zonder hoofdletters) wint, anders alleen een eenduidige treffer.
function pickFood(results, name) {
  const list = (results || []).filter(r => r?.product?.name);
  if (!list.length) return { fout: 'PeakForm kent geen product "' + name + '". Vraag de atleet het één keer toe te voegen in Voeding; daarna kun je het vastleggen.' };
  const want = String(name).trim().toLowerCase();
  const exact = list.filter(r => r.product.name.trim().toLowerCase() === want);
  if (exact.length >= 1) return { product: exact[0].product };
  if (list.length === 1) return { product: list[0].product };
  return { fout: 'Meerdere producten passen: ' + list.slice(0, 5).map(r => r.product.name + (r.product.brand ? ' (' + r.product.brand + ')' : '')).join(', ') + '. Vraag welke hij bedoelt.' };
}

// Body voor foodLog.validateNewEntry (dezelfde regels als POST /api/food-log).
function foodEntryBody(meting, product) {
  return { date: meting.datum, meal: meting.maaltijd, status: 'gegeten', product, quantity: meting.hoeveelheid, unit: meting.eenheid };
}

function quantityLabel(q, unit, product) {
  if (unit === 'portie') return nl(q) + ' ' + (q === 1 ? (product?.portionLabel || 'portie') : 'porties');
  return nl(q) + ' g';
}

// Tekst op de bon, zonder AI: "gewicht 90 kg op 18 dec".
function entryText(e) {
  const op = ' op ' + dateLabel(e.datum);
  if (e.soort === 'gewicht') return 'gewicht ' + nl(e.nieuw.kg) + ' kg' + op;
  if (e.soort === 'slaap') return 'slaap ' + hoursLabel(e.nieuw.hours) + (e.nieuw.quality ? ', kwaliteit ' + e.nieuw.quality + '/5' : '') + op;
  return quantityLabel(e.nieuw.quantity, e.nieuw.unit, e.nieuw.product) + ' ' + e.nieuw.product.name + ' bij ' + (MEAL_LABEL[e.nieuw.meal] || e.nieuw.meal) + op;
}

function oldText(e) {
  if (!e.oud) return null;
  if (e.soort === 'gewicht') return nl(round1(e.oud.kg)) + ' kg';
  if (e.soort === 'slaap') return hoursLabel(e.oud.hours) + (e.oud.quality ? ', kwaliteit ' + e.oud.quality + '/5' : '');
  return null;
}

// Bonregel voor de opslag op het coachbericht.
function makeEntry(id, soort, datum, nieuw, oud, extra = {}) {
  const e = { id, soort, datum, nieuw, oud: oud || null, status: 'vastgelegd', ...extra };
  e.tekst = entryText(e);
  e.was = oldText(e);
  return e;
}

// Wat de coach na het vastleggen terugkrijgt als toolresultaat.
function toolResultFor(e) {
  return {
    vastgelegd: e.tekst,
    vorige_waarde: e.was || (e.soort === 'voeding' ? null : 'geen'),
    opmerking: 'Staat opgeslagen; de atleet ziet een bon met Ongedaan maken. Bevestig kort, zonder de waarde te herhalen.',
  };
}

// ── Bevestigingskaart instellingen en doelen ───────────────────────────────

// Vergelijkbare vorm: leeg = null, getalstring = getal.
function norm(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'string' && /^-?\d+(?:[.,]\d+)?$/.test(v.trim())) return Number(v.replace(',', '.'));
  return v;
}
const same = (a, b) => norm(a) === norm(b);

function currentValue(field, { settings, goals }) {
  const src = FIELDS[field].scope === 'settings' ? settings : goals;
  return src ? src[field] : undefined;
}

function valueLabel(field, v) {
  const n = norm(v);
  return n === null ? 'niet ingesteld' : FIELDS[field].fmt(n);
}

// Toetst het tool-voorstel. Geeft { proposal, rejected }; proposal is null als
// er niets geldigs overblijft. oud = de waarde nu, voor de conflictcheck.
function validateSettingsProposal(input, { settings, goals, todayISO }) {
  const rejected = [];
  const list = Array.isArray(input?.wijzigingen) ? input.wijzigingen : [];
  const changes = [];
  const seen = new Set();
  list.forEach((w, n) => {
    const reject = why => rejected.push({ index: n, veld: w?.veld || null, reden: why });
    if (n >= MAX_SETTING_CHANGES) return reject('meer dan ' + MAX_SETTING_CHANGES + ' wijzigingen');
    const f = FIELDS[w?.veld];
    if (!f) return reject('onbekend veld');
    if (seen.has(w.veld)) return reject('veld staat al in dit voorstel');
    const nieuw = f.parse(w.waarde);
    if (nieuw === null) return reject('waarde valt buiten het toegestane bereik of is onleesbaar');
    if (f.future && nieuw < todayISO) return reject('datum ligt in het verleden');
    if (f.past && todayISO && nieuw > todayISO) return reject('datum ligt in de toekomst');
    const oud = currentValue(w.veld, { settings, goals });
    if (same(oud, nieuw)) return reject('staat al zo ingesteld');
    seen.add(w.veld);
    changes.push({
      veld: w.veld, label: f.label, oud: oud === undefined ? null : oud, nieuw,
      van: valueLabel(w.veld, oud), naar: valueLabel(w.veld, nieuw),
      reden: String(w.reden || '').trim().slice(0, 200),
    });
  });
  // Nieuwe voedingsfase zonder startdatum: die begint vandaag.
  if (todayISO && changes.some(c => c.veld === 'nutritionPhase') && !seen.has('nutritionPhaseSince')) {
    const oud = currentValue('nutritionPhaseSince', { settings, goals });
    if (!same(oud, todayISO)) changes.push({
      veld: 'nutritionPhaseSince', label: FIELDS.nutritionPhaseSince.label, oud: oud === undefined ? null : oud, nieuw: todayISO,
      van: valueLabel('nutritionPhaseSince', oud), naar: valueLabel('nutritionPhaseSince', todayISO), reden: 'startdatum nieuwe fase',
    });
  }
  if (!changes.length) return { proposal: null, rejected };
  return {
    proposal: {
      samenvatting: String(input.samenvatting || '').trim().slice(0, 240) || 'Voorstel voor je gegevens',
      wijzigingen: changes,
      status: 'open',
    },
    rejected,
  };
}

// Toepassen: elke waarde moet nog gelijk zijn aan oud, anders conflict en
// verandert er niets. Geeft { settings, goals } met alleen de gewijzigde scopes.
function applySettingsProposal(proposal, { settings, goals }) {
  return swap(proposal, { settings, goals }, 'oud', 'nieuw',
    w => w.label + ' is intussen veranderd naar ' + valueLabel(w.veld, currentValue(w.veld, { settings, goals })) + '.');
}

// Ongedaan maken: alleen als niemand de nieuwe waarde sindsdien veranderde.
function undoSettingsProposal(proposal, { settings, goals }) {
  return swap(proposal, { settings, goals }, 'nieuw', 'oud',
    w => w.label + ' is sinds het toepassen nog eens veranderd.');
}

function swap(proposal, { settings, goals }, expectKey, writeKey, conflictText) {
  const cur = { settings: { ...(settings || {}) }, goals: { ...(goals || {}) } };
  const conflicts = [];
  const touched = new Set();
  for (const w of proposal?.wijzigingen || []) {
    const f = FIELDS[w.veld];
    if (!f) { conflicts.push({ veld: w.veld, reden: 'Onbekend veld.' }); continue; }
    if (!same(currentValue(w.veld, cur), w[expectKey])) { conflicts.push({ veld: w.veld, reden: conflictText(w) }); continue; }
    cur[f.scope][w.veld] = w[writeKey];
    touched.add(f.scope);
  }
  if (conflicts.length) return { conflicts };
  const out = {};
  for (const s of touched) out[s] = cur[s];
  return out;
}

// ── Gesprekshistorie ───────────────────────────────────────────────────────
// Korte tekst over bon en kaart, zodat de coach in een volgende beurt weet wat
// er vastligt en wat de atleet ermee deed.
function historyNote(row) {
  const parts = [];
  for (const e of row?.data_log || []) {
    parts.push('[Vastgelegd: ' + e.tekst + (e.status === 'ongedaan' ? ' (door de atleet ongedaan gemaakt)' : '') + ']');
  }
  const p = row?.settings_proposal;
  if (p) {
    const st = { open: 'nog niet beslist', toegepast: 'toegepast', afgewezen: 'afgewezen door de atleet', teruggedraaid: 'toegepast en daarna ongedaan gemaakt' }[p.status] || p.status;
    parts.push('[Voorstel gegevens (' + st + '): ' + p.wijzigingen.map(w => w.label + ' ' + w.van + ' → ' + w.naar).join('; ') + ']');
  }
  return parts.join('\n');
}

module.exports = {
  DATA_TOOL, SETTINGS_TOOL, FIELDS, FIELD_KEYS, LIMITS, MAX_DAYS_BACK,
  validateMeasurement, pickFood, foodEntryBody, makeEntry, entryText, toolResultFor,
  validateSettingsProposal, applySettingsProposal, undoSettingsProposal, historyNote,
  parsePace, dateLabel,
};
