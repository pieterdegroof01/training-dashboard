'use strict';
// Kookboekkoppeling (K2): PeakForm leest de lees-API van het kookboek
// (repo Kookboek, docs/peakform-api.md). Het kookboek is de bron voor de
// productcatalogus, de weekplanning en of een maaltijd gekookt is; PeakForm
// bewaart een kopie van de maaltijden als read-only voedingsregels
// (food_log, source 'kookboek', external_id = plan_meal-id), zodat het
// dagtotaal en de engine ze zonder extra pad meetellen.
//
// Configuratie: KOOKBOEK_API_KEY (persoonlijke kb_-sleutel uit het kookboek,
// Account) en optioneel KOOKBOEK_API_URL. Zonder sleutel is de koppeling uit;
// kookboek onbereikbaar = laatste kopie blijft staan, de rest werkt door.

const DEFAULT_URL = 'https://kookboek-robin-en-pieter.up.railway.app';
const TIMEOUT_MS = 4000;
const MEAL_TTL_MS = 60 * 1000;
const MEAL_KEYS = ['breakfast', 'snack', 'lunch', 'dinner', 'bedtime'];

function config(env = process.env) {
  const key = (env.KOOKBOEK_API_KEY || '').trim();
  const url = (env.KOOKBOEK_API_URL || DEFAULT_URL).trim().replace(/\/+$/, '');
  return { enabled: !!key, key, url };
}

class KookboekError extends Error {
  constructor(message, status) { super(message); this.status = status || null; }
}

// GET naar de kookboek-API. 404 geeft { notFound, body } terug, de rest van
// de fouten gooit een KookboekError.
async function getJson(path, { env, fetchImpl } = {}) {
  const cfg = config(env);
  if (!cfg.enabled) throw new KookboekError('niet gekoppeld');
  const f = fetchImpl || fetch;
  let res;
  try {
    res = await f(cfg.url + path, {
      headers: { Authorization: 'Bearer ' + cfg.key, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new KookboekError('kookboek onbereikbaar');
  }
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  if (res.status === 404) return { notFound: true, body };
  if (res.status === 401) throw new KookboekError('kookboeksleutel ongeldig of vervallen', 401);
  if (!res.ok) throw new KookboekError((body && body.fout) || ('kookboek gaf ' + res.status), res.status);
  return { body };
}

// ── Producten ───────────────────────────────────────────────────────────────

const num = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) ? null : Number(v);

// Kookboekproduct -> productkopie zoals foodLog.validateProduct hem kent.
// De catalogus rekent per 100 g of per 100 ml; PeakForm logt in gram, dus een
// drank per 100 ml telt hier als per 100 g. Zonder kcal of een macro is het
// product niet te loggen (null is onbekend, niet nul): dan null.
function toPeakformProduct(p) {
  if (!p || typeof p !== 'object' || !p.key || !p.name) return null;
  const v = p.per100 || {};
  const vals = { kcal: num(v.kcal), protein: num(v.protein), carbs: num(v.carbs), fat: num(v.fat) };
  if (Object.values(vals).some(x => x == null || x < 0)) return null;
  return {
    key: 'kookboek:' + p.key,
    name: String(p.name).slice(0, 200),
    brand: p.brand ? String(p.brand).slice(0, 200) : null,
    basis: '100g',
    ...vals,
    portionG: null,
    portionLabel: null,
    barcode: p.barcode || null,
    catalogSource: p.source || null,
  };
}

async function searchProducts(q, limit = 20, opts) {
  const qs = '?q=' + encodeURIComponent(q) + '&limit=' + Math.min(Math.max(limit, 1), 50);
  const { body } = await getJson('/api/peakform/producten' + qs, opts);
  return ((body && body.producten) || []).map(toPeakformProduct).filter(Boolean);
}

const BARCODE_RE = /^\d{8,14}$/;

// { product } of { product: null, reden }.
async function productByBarcode(ean, opts) {
  if (!BARCODE_RE.test(String(ean))) return { product: null, reden: 'ongeldig' };
  const { body, notFound } = await getJson('/api/peakform/producten/barcode/' + ean, opts);
  if (notFound) return { product: null, reden: (body && body.reden) || 'onbekend', toelichting: (body && body.toelichting) || null };
  const product = toPeakformProduct(body && body.product);
  return product ? { product } : { product: null, reden: 'onvolledig' };
}

// ── Maaltijden ──────────────────────────────────────────────────────────────

// Kookboekmaaltijd -> gewenste voedingsregel. Waarden blijven product maal
// hoeveelheid: het product is het recept per portie, de hoeveelheid het eigen
// aantal porties (zoals Week rekent). Zonder receptmacro's geen regel: dan
// staat hij in skipped, zodat de frontend kan zeggen dat er iets ontbreekt.
function toFoodLogEntry(m) {
  if (!m || !m.id || !m.date || !MEAL_KEYS.includes(m.peakformMeal)) return { skip: 'ongeldig' };
  const pp = m.perPortion;
  const portions = num(m.portions);
  const title = m.recipe?.title || m.momentName || 'Kookboekmaaltijd';
  if (!pp || !(portions > 0)) return { skip: 'geen_macros', title };
  const vals = { kcal: num(pp.kcal), protein: num(pp.protein), carbs: num(pp.carbs), fat: num(pp.fat) };
  if (Object.values(vals).some(x => x == null || x < 0)) return { skip: 'geen_macros', title };
  const variant = m.recipe?.variantName ? ' (' + m.recipe.variantName + ')' : '';
  return {
    entry: {
      date: m.date,
      meal: m.peakformMeal,
      status: m.status === 'gegeten' ? 'gegeten' : 'gepland',
      source: 'kookboek',
      externalId: String(m.id),
      product: {
        key: 'kookboek:recept:' + (m.recipe?.id || m.id),
        name: (title + variant).slice(0, 200),
        brand: m.recipe?.number ? 'Recept ' + m.recipe.number : null,
        basis: 'portie',
        ...vals,
        portionG: null,
        portionLabel: null,
      },
      quantity: Math.round(portions * 100) / 100,
      unit: 'portie',
    },
  };
}

// Vast dagproduct uit het kookboek (Week > Elke dag: kwark, melk) -> gewenste
// voedingsregel: het product per 100 g maal jouw deel in gram, op het moment
// dat je er in het kookboek bij kiest. Status zoals het kookboek hem geeft
// (een voorbije dag is gegeten). Zonder logbaar product geen regel.
function toDailyEntry(d) {
  if (!d || !d.id || !d.date || !MEAL_KEYS.includes(d.peakformMeal)) return { skip: 'ongeldig' };
  const title = d.name || (d.product && d.product.name) || 'Dagproduct';
  const product = toPeakformProduct(d.product);
  const grams = num(d.grams);
  if (!product || !(grams > 0)) return { skip: 'geen_macros', title };
  return {
    entry: {
      date: d.date,
      meal: d.peakformMeal,
      status: d.status === 'gegeten' ? 'gegeten' : 'gepland',
      source: 'kookboek',
      externalId: String(d.id),
      product,
      quantity: Math.round(grams * 100) / 100,
      unit: 'g',
    },
  };
}

const DAILY_PREFIX = 'dagelijks:';

// Een dagproduct dat je die dag zelf al met hetzelfde kookboekproduct hebt
// gelogd, telt niet dubbel: dan wint je eigen regel. manual = [{ date, productKey }].
function dropLoggedDaily(desired, manual) {
  const own = new Set((manual || []).map(m => m.date + '|' + m.productKey));
  return desired.filter(d => !String(d.externalId).startsWith(DAILY_PREFIX) || !own.has(d.date + '|' + d.product.key));
}

const r2 = v => Math.round(Number(v) * 100) / 100;
function sameEntry(a, b) {
  const pa = a.product, pb = b.product;
  return a.date === b.date && a.meal === b.meal && a.status === b.status &&
    pa.key === pb.key && pa.name === pb.name && (pa.brand || null) === (pb.brand || null) &&
    ['kcal', 'protein', 'carbs', 'fat'].every(k => r2(pa[k]) === r2(pb[k])) &&
    r2(a.quantity) === r2(b.quantity);
}

// Verschil tussen de kopie in food_log (bestaande kookboekregels in de
// periode) en het antwoord van het kookboek. Een id die uit het antwoord
// verdwijnt, is uit de planning gehaald: die regel gaat weg. Een dagproduct
// dat je zelf al gelogd hebt (manual), valt eerst weg.
function planSync(existing, desired, manual) {
  desired = dropLoggedDaily(desired, manual);
  const byId = new Map(existing.map(e => [e.externalId, e]));
  const seen = new Set();
  const insert = [], update = [];
  for (const d of desired) {
    seen.add(d.externalId);
    const cur = byId.get(d.externalId);
    if (!cur) insert.push(d);
    else if (!sameEntry(cur, d)) update.push({ id: cur.id, entry: d });
  }
  const remove = existing.filter(e => !seen.has(e.externalId)).map(e => e.id);
  return { insert, update, remove };
}

function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Haalt de maaltijden van van..tot (max 14 dagen) op en brengt de kopie in
// food_log gelijk via store.applyKookboekSync. Hooguit eens per minuut per
// periode; daartussen het vorige resultaat. Gooit nooit: de status zegt hoe
// het ging en de laatste kopie blijft staan.
const _recent = new Map();
const _locks = new Map();
async function syncMeals(userId, van, tot, store, opts = {}) {
  const cfg = config(opts.env);
  if (!cfg.enabled) return { status: 'niet_gekoppeld' };
  const k = userId + ':' + van + ':' + tot;
  const now = Date.now();
  const hit = _recent.get(k);
  if (hit && hit.pending) return hit.pending;
  if (!opts.force && hit && now - hit.at < MEAL_TTL_MS) return hit.result;
  const pending = (async () => {
    try {
      const qs = van === tot ? '?datum=' + van : '?van=' + van + '&tot=' + tot;
      const { body } = await getJson('/api/peakform/maaltijden' + qs, opts);
      const desired = [], skipped = [];
      for (const m of (body && body.maaltijden) || []) {
        const r = toFoodLogEntry(m);
        if (r.entry) desired.push(r.entry);
        else if (r.skip === 'geen_macros') skipped.push({ date: m.date, meal: m.peakformMeal, title: r.title });
      }
      for (const d of (body && body.dagproducten) || []) {
        const r = toDailyEntry(d);
        if (r.entry) desired.push(r.entry);
        else if (r.skip === 'geen_macros') skipped.push({ date: d.date, meal: d.peakformMeal, title: r.title, kind: 'dagproduct' });
      }
      // Na elkaar per gebruiker: Voeding vraagt dag en overzicht tegelijk op,
      // en twee overlappende syncs zouden anders dezelfde regel invoegen.
      const run = (_locks.get(userId) || Promise.resolve()).then(() => store.applyKookboekSync(userId, van, tot, desired, planSync));
      _locks.set(userId, run.catch(() => {}));
      const changes = await run;
      return { status: 'ok', syncedAt: new Date().toISOString(), meals: desired.length, skipped, changes };
    } catch (err) {
      if (!(err instanceof KookboekError)) console.error('kookboek-sync:', err.message);
      const status = !(err instanceof KookboekError) ? 'fout' : err.status === 401 ? 'sleutel_ongeldig' : 'onbereikbaar';
      return { status, error: err.message };
    }
  })();
  _recent.set(k, { at: now, result: hit?.result, pending });
  const result = await pending;
  _recent.set(k, { at: Date.now(), result });
  return result;
}

function _resetForTest() { _recent.clear(); _locks.clear(); }

module.exports = {
  config, getJson, KookboekError, toPeakformProduct, searchProducts, productByBarcode,
  toFoodLogEntry, toDailyEntry, dropLoggedDaily, planSync, syncMeals, addDays, BARCODE_RE, _resetForTest,
};
