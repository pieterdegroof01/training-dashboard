'use strict';
// Voedingsregels (M7 stap 2): constanten en invoervalidatie, puur en zonder I/O.
// Een regel draagt een kopie van het product (naam en waarden per 100 g of per
// portie) plus een hoeveelheid. Voedingswaarden van een regel zijn altijd
// product maal hoeveelheid (engine.foodEntryNutrients); er is geen veld om kcal
// of macro's van een regel zelf te zetten.

// Zelfde sleutels als settings.mealTimes / getMealTimings in server.js, plus
// 'during' (tijdens training, canon VOE-12): dat moment heeft geen vaste tijd,
// de tijd is de start van de sessie, en /api/food-log toont het alleen op een
// dag met een duursessie vanaf 75 minuten of als er al iets op staat.
const MEAL_MOMENTS = [
  { key: 'breakfast', label: 'Ontbijt' },
  { key: 'snack',     label: 'Tussendoor' },
  { key: 'lunch',     label: 'Lunch' },
  { key: 'dinner',    label: 'Diner' },
  { key: 'bedtime',   label: 'Voor het slapen' },
  { key: 'during',    label: 'Tijdens training' },
];
const MEAL_KEYS = MEAL_MOMENTS.map(m => m.key);
const STATUSES = ['gegeten', 'gepland'];
const SOURCES = ['peakform', 'kookboek'];
const BASES = ['100g', 'portie'];
const UNITS = ['g', 'portie'];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

function nonNegNumber(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  // Bovengrens past bij de NUMERIC-kolommen van food_log.
  return Number.isFinite(n) && n >= 0 && n < 100000 ? n : null;
}

function cleanText(v, max) {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

// Productsleutel voor "recent gebruikt": de catalogussleutel als die er is
// (bijv. "kookboek:food:123"), anders naam + merk.
function productKey(p) {
  const given = cleanText(p.key, 200);
  if (given) return given;
  return 'naam:' + [p.name, p.brand].filter(Boolean).join('|').toLowerCase();
}

// Valideert de productkopie. Geeft { product } of { error }.
function validateProduct(raw) {
  if (!raw || typeof raw !== 'object') return { error: 'product (object) vereist' };
  const name = cleanText(raw.name, 200);
  if (!name) return { error: 'product.name vereist' };
  const basis = raw.basis;
  if (!BASES.includes(basis)) return { error: `product.basis moet een van ${BASES.join(', ')} zijn` };
  const vals = {};
  for (const f of ['kcal', 'protein', 'carbs', 'fat']) {
    const n = nonNegNumber(raw[f]);
    if (n == null) return { error: `product.${f} vereist (getal >= 0, per ${basis === '100g' ? '100 g' : 'portie'})` };
    vals[f] = n;
  }
  let portionG = null;
  if (raw.portionG != null && raw.portionG !== '') {
    portionG = nonNegNumber(raw.portionG);
    if (!portionG) return { error: 'product.portionG moet een getal > 0 zijn' };
  }
  const product = {
    key: null,
    name,
    brand: cleanText(raw.brand, 200),
    basis,
    ...vals,
    portionG,
    portionLabel: cleanText(raw.portionLabel, 100),
  };
  product.key = productKey({ ...product, key: raw.key });
  return { product };
}

// Hoeveelheid en eenheid passend bij de basis van het product.
function validateQuantity(quantity, unit, product) {
  const q = nonNegNumber(quantity);
  if (!q) return 'quantity moet een getal > 0 zijn';
  if (!UNITS.includes(unit)) return `unit moet een van ${UNITS.join(', ')} zijn`;
  if (product.basis === 'portie' && unit !== 'portie') return 'product per portie: unit moet portie zijn';
  if (product.basis === '100g' && unit === 'portie' && !product.portionG) return 'product per 100 g zonder portionG: unit moet g zijn';
  return null;
}

const NUTRIENT_FIELDS = ['kcal', 'protein', 'carbs', 'fat', 'protein_g', 'carbs_g', 'fat_g'];

// Nieuwe regel via de API. Bron is altijd peakform; kookboekregels komen
// alleen via de (latere) synchronisatie binnen.
function validateNewEntry(body) {
  if (!body || typeof body !== 'object') return { error: 'body vereist' };
  if (NUTRIENT_FIELDS.some(f => body[f] !== undefined)) {
    return { error: 'voedingswaarden van een regel komen uit product maal hoeveelheid en zijn niet zelf te zetten' };
  }
  if (!isValidDate(body.date)) return { error: 'date (YYYY-MM-DD) vereist' };
  if (!MEAL_KEYS.includes(body.meal)) return { error: `meal moet een van ${MEAL_KEYS.join(', ')} zijn` };
  const status = body.status === undefined ? 'gegeten' : body.status;
  if (!STATUSES.includes(status)) return { error: `status moet een van ${STATUSES.join(', ')} zijn` };
  const { product, error } = validateProduct(body.product);
  if (error) return { error };
  const unit = body.unit === undefined ? (product.basis === 'portie' ? 'portie' : 'g') : body.unit;
  const qErr = validateQuantity(body.quantity, unit, product);
  if (qErr) return { error: qErr };
  return { entry: { date: body.date, meal: body.meal, status, source: 'peakform', product, quantity: Number(body.quantity), unit } };
}

// Wijzigen: alleen hoeveelheid (en gepland -> gegeten). Product, maaltijd,
// datum en waarden liggen vast; voor iets anders verwijder je de regel.
function validateEntryPatch(body, existing) {
  if (!body || typeof body !== 'object') return { error: 'body vereist' };
  const allowed = ['quantity', 'status'];
  const extra = Object.keys(body).filter(k => !allowed.includes(k));
  if (extra.length) return { error: `alleen quantity en status zijn te wijzigen, niet: ${extra.join(', ')}` };
  if (body.quantity === undefined && body.status === undefined) return { error: 'quantity of status vereist' };
  const patch = {};
  if (body.quantity !== undefined) {
    const qErr = validateQuantity(body.quantity, existing.unit, existing.product);
    if (qErr) return { error: qErr };
    patch.quantity = Number(body.quantity);
  }
  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status)) return { error: `status moet een van ${STATUSES.join(', ')} zijn` };
    patch.status = body.status;
  }
  return { patch };
}

module.exports = {
  MEAL_MOMENTS, MEAL_KEYS, STATUSES, SOURCES, BASES, UNITS,
  isValidDate, validateProduct, validateNewEntry, validateEntryPatch, productKey,
};
