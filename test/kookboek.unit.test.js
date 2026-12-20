'use strict';
// K2: kookboekkoppeling. Omzetting van producten en maaltijden (puur), het
// verschil tussen kopie en kookboek, de sync met een nagebootste fetch en de
// echte db-functie tegen pg-mem, en de nette terugval bij een onbereikbaar of
// niet gekoppeld kookboek.
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { newDb } = require('pg-mem');
const kookboek = require('../kookboek');
const db = require('../db');
const { foodEntryNutrients, foodLogDayTotals } = require('../engine');

const ENV = { KOOKBOEK_API_KEY: 'kb_test', KOOKBOEK_API_URL: 'https://kb.example/' };

const KWARK = {
  key: 'off:8710400011600', name: 'Magere kwark', brand: 'AH', barcode: '8710400011600', source: 'off', basis: 'g',
  per100: { kcal: 57, protein: 10, carbs: 3.9, fat: 0.2, fiber: null, sugars: null, satFat: null, salt: null }, packageText: '1 kg',
};

function meal(over = {}) {
  return {
    id: 'pm-1', date: '2026-12-20', moment: 'diner', momentName: 'Diner', peakformMeal: 'dinner',
    recipe: { id: 'r-1', number: '047b', title: 'Chili', variantName: 'Vega', changesText: null },
    status: 'gegeten', cookedAt: '2026-12-20T18:30:00.000Z', leftover: false, fromFreezer: false,
    portions: 1.2, perPortion: { kcal: 352, protein: 7, carbs: 78, fat: 1 },
    nutrients: { kcal: 422.4, protein: 8.4, carbs: 93.6, fat: 1.2 }, confidence: 'volledig', ...over,
  };
}

function fakeFetch(routes, calls = []) {
  return async (url, init) => {
    calls.push({ url, auth: init.headers.Authorization });
    const path = url.replace('https://kb.example', '');
    const r = typeof routes === 'function' ? routes(path) : routes[path];
    if (r instanceof Error) throw r;
    if (!r) return { status: 404, ok: false, json: async () => ({ reden: 'onbekend' }) };
    return { status: r.status || 200, ok: (r.status || 200) < 400, json: async () => r.body };
  };
}

describe('config', () => {
  test('zonder sleutel uit, URL zonder slash aan het eind', () => {
    assert.equal(kookboek.config({}).enabled, false);
    const c = kookboek.config(ENV);
    assert.equal(c.enabled, true);
    assert.equal(c.url, 'https://kb.example');
  });
});

describe('toPeakformProduct', () => {
  test('kookboekproduct wordt productkopie per 100 g met kookboek-sleutel', () => {
    const p = kookboek.toPeakformProduct(KWARK);
    assert.deepEqual(
      { key: p.key, name: p.name, brand: p.brand, basis: p.basis, kcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat },
      { key: 'kookboek:off:8710400011600', name: 'Magere kwark', brand: 'AH', basis: '100g', kcal: 57, protein: 10, carbs: 3.9, fat: 0.2 });
  });
  test('ontbrekende macro (null = onbekend) maakt het product onlogbaar', () => {
    assert.equal(kookboek.toPeakformProduct({ ...KWARK, per100: { ...KWARK.per100, fat: null } }), null);
  });
});

describe('toFoodLogEntry', () => {
  test('recept per portie maal eigen porties geeft exact de nutrients van het kookboek', () => {
    const { entry } = kookboek.toFoodLogEntry(meal());
    assert.equal(entry.source, 'kookboek');
    assert.equal(entry.externalId, 'pm-1');
    assert.equal(entry.meal, 'dinner');
    assert.equal(entry.status, 'gegeten');
    assert.equal(entry.product.basis, 'portie');
    assert.equal(entry.product.name, 'Chili (Vega)');
    assert.equal(entry.unit, 'portie');
    const n = foodEntryNutrients(entry);
    assert.equal(n.kcal, 422);
    assert.equal(n.protein, 8.4);
  });
  test('status gepland zonder cooked_at; gepland telt niet als inname', () => {
    const { entry } = kookboek.toFoodLogEntry(meal({ status: 'gepland', cookedAt: null }));
    assert.equal(entry.status, 'gepland');
    assert.equal(foodLogDayTotals([entry]).gegeten.kcal, 0);
  });
  test('recept zonder macro\'s wordt overgeslagen met titel', () => {
    assert.deepEqual(kookboek.toFoodLogEntry(meal({ perPortion: null })), { skip: 'geen_macros', title: 'Chili' });
  });
});

describe('planSync', () => {
  const desired = kookboek.toFoodLogEntry(meal()).entry;
  test('nieuw, ongewijzigd, gewijzigd en verdwenen', () => {
    assert.deepEqual(kookboek.planSync([], [desired]).insert.length, 1);
    const same = { ...desired, id: 7 };
    assert.deepEqual(kookboek.planSync([same], [desired]), { insert: [], update: [], remove: [] });
    const cooked = { ...desired, status: 'gepland', id: 7 };
    assert.equal(kookboek.planSync([cooked], [desired]).update[0].id, 7);
    assert.deepEqual(kookboek.planSync([{ ...desired, id: 9, externalId: 'weg' }], [desired]).remove, [9]);
  });
});

describe('productzoeken en barcode', () => {
  test('zoeken stuurt sleutel en geeft alleen logbare producten', async () => {
    const calls = [];
    const list = await kookboek.searchProducts('kwark', 20, {
      env: ENV,
      fetchImpl: fakeFetch({ '/api/peakform/producten?q=kwark&limit=20': { body: { producten: [KWARK, { ...KWARK, key: 'x', per100: {} }] } } }, calls),
    });
    assert.equal(list.length, 1);
    assert.equal(calls[0].auth, 'Bearer kb_test');
  });
  test('barcode: gevonden, onbekend, ongeldig', async () => {
    const fetchImpl = fakeFetch({ '/api/peakform/producten/barcode/8710400011600': { body: { product: KWARK } } });
    assert.equal((await kookboek.productByBarcode('8710400011600', { env: ENV, fetchImpl })).product.key, 'kookboek:off:8710400011600');
    assert.equal((await kookboek.productByBarcode('12345678', { env: ENV, fetchImpl })).reden, 'onbekend');
    assert.equal((await kookboek.productByBarcode('abc', { env: ENV, fetchImpl })).reden, 'ongeldig');
  });
  test('401 en netwerkfout geven een KookboekError', async () => {
    await assert.rejects(kookboek.searchProducts('kw', 5, { env: ENV, fetchImpl: fakeFetch(() => ({ status: 401, body: { fout: 'x' } })) }), e => e.status === 401);
    await assert.rejects(kookboek.searchProducts('kw', 5, { env: ENV, fetchImpl: fakeFetch(() => new Error('ECONNREFUSED')) }), /onbereikbaar/);
  });
});

async function freshDb() {
  const mem = newDb();
  mem.public.none(`
    CREATE TABLE food_log (
      id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL, date TEXT NOT NULL, meal TEXT NOT NULL, status TEXT NOT NULL,
      source TEXT NOT NULL, external_id TEXT, product_key TEXT NOT NULL, product_name TEXT NOT NULL, product_brand TEXT,
      basis TEXT NOT NULL, kcal NUMERIC(7,1) NOT NULL, protein_g NUMERIC(7,2) NOT NULL, carbs_g NUMERIC(7,2) NOT NULL,
      fat_g NUMERIC(7,2) NOT NULL, portion_g NUMERIC(7,1), portion_label TEXT, quantity NUMERIC(7,2) NOT NULL,
      unit TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
  `);
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  db._setPoolForTest(pool);
  return pool;
}

describe('syncMeals tegen pg-mem', () => {
  beforeEach(() => kookboek._resetForTest());
  const day = '/api/peakform/maaltijden?datum=2026-12-20';

  test('zet maaltijden als read-only kookboekregels, werkt status bij en haalt verdwenen weg', async () => {
    await freshDb();
    // Eigen regel blijft altijd staan.
    await db.insertFoodLogEntry(1, { date: '2026-12-20', meal: 'breakfast', status: 'gegeten', source: 'peakform',
      product: { key: 'k', name: 'Kwark', brand: null, basis: '100g', kcal: 57, protein: 10, carbs: 4, fat: 0, portionG: null, portionLabel: null }, quantity: 200, unit: 'g' });

    let r = await kookboek.syncMeals(1, '2026-12-20', '2026-12-20', db, { env: ENV, fetchImpl: fakeFetch({ [day]: { body: { maaltijden: [meal({ status: 'gepland' }), meal({ id: 'pm-2', perPortion: null })] } } }) });
    assert.equal(r.status, 'ok');
    assert.deepEqual(r.changes, { inserted: 1, updated: 0, removed: 0 });
    assert.deepEqual(r.skipped, [{ date: '2026-12-20', meal: 'dinner', title: 'Chili' }]);
    let rows = await db.getFoodLogEntries(1, { date: '2026-12-20' });
    const kb = rows.find(e => e.source === 'kookboek');
    assert.equal(kb.status, 'gepland');
    assert.equal(kb.externalId, 'pm-1');

    // Binnen een minuut geen nieuwe aanvraag.
    const calls = [];
    await kookboek.syncMeals(1, '2026-12-20', '2026-12-20', db, { env: ENV, fetchImpl: fakeFetch({}, calls) });
    assert.equal(calls.length, 0);

    // Gekookt in het kookboek: status gegeten, telt mee in het dagtotaal.
    r = await kookboek.syncMeals(1, '2026-12-20', '2026-12-20', db, { env: ENV, force: true, fetchImpl: fakeFetch({ [day]: { body: { maaltijden: [meal()] } } }) });
    assert.deepEqual(r.changes, { inserted: 0, updated: 1, removed: 0 });
    rows = await db.getFoodLogEntries(1, { date: '2026-12-20' });
    assert.equal(foodLogDayTotals(rows).gegeten.kcal, Math.round(57 * 2 + 422.4));

    // Ongewijzigd: geen schrijfactie.
    r = await kookboek.syncMeals(1, '2026-12-20', '2026-12-20', db, { env: ENV, force: true, fetchImpl: fakeFetch({ [day]: { body: { maaltijden: [meal()] } } }) });
    assert.deepEqual(r.changes, { inserted: 0, updated: 0, removed: 0 });

    // Uit de planning gehaald: regel weg, eigen regel blijft.
    r = await kookboek.syncMeals(1, '2026-12-20', '2026-12-20', db, { env: ENV, force: true, fetchImpl: fakeFetch({ [day]: { body: { maaltijden: [] } } }) });
    assert.equal(r.changes.removed, 1);
    rows = await db.getFoodLogEntries(1, { date: '2026-12-20' });
    assert.deepEqual(rows.map(e => e.source), ['peakform']);
  });

  test('onbereikbaar: status zegt het, laatste kopie blijft staan', async () => {
    await freshDb();
    await kookboek.syncMeals(1, '2026-12-20', '2026-12-20', db, { env: ENV, fetchImpl: fakeFetch({ [day]: { body: { maaltijden: [meal()] } } }) });
    const r = await kookboek.syncMeals(1, '2026-12-20', '2026-12-20', db, { env: ENV, force: true, fetchImpl: fakeFetch(() => new Error('timeout')) });
    assert.equal(r.status, 'onbereikbaar');
    assert.equal((await db.getFoodLogEntries(1, { date: '2026-12-20' })).length, 1);
  });

  test('niet gekoppeld: geen aanvraag', async () => {
    const calls = [];
    const r = await kookboek.syncMeals(1, '2026-12-20', '2026-12-20', db, { env: {}, fetchImpl: fakeFetch({}, calls) });
    assert.equal(r.status, 'niet_gekoppeld');
    assert.equal(calls.length, 0);
  });

  test('periode gebruikt van/tot', async () => {
    await freshDb();
    const calls = [];
    await kookboek.syncMeals(1, '2026-12-07', '2026-12-20', db, { env: ENV, fetchImpl: fakeFetch(() => ({ body: { maaltijden: [] } }), calls) });
    assert.match(calls[0].url, /\?van=2026-12-07&tot=2026-12-20$/);
  });
});

// Vaste dagproducten (Week > Elke dag in het kookboek).
function daily(over = {}) {
  return {
    id: 'dagelijks:d1:2026-12-20', dailyId: 'd1', date: '2026-12-20', moment: 'slapen', peakformMeal: 'bedtime',
    name: 'Magere kwark', product: KWARK, grams: 500, status: 'gepland',
    nutrients: { kcal: 285, protein: 50, carbs: 19.5, fat: 1 }, ...over,
  };
}

describe('dagproducten', () => {
  beforeEach(() => kookboek._resetForTest());
  const day = '/api/peakform/maaltijden?datum=2026-12-20';

  test('product per 100 g maal jouw gram, op het gekozen moment', () => {
    const { entry } = kookboek.toDailyEntry(daily());
    assert.equal(entry.meal, 'bedtime');
    assert.equal(entry.externalId, 'dagelijks:d1:2026-12-20');
    assert.equal(entry.unit, 'g');
    assert.equal(entry.quantity, 500);
    assert.equal(entry.product.key, 'kookboek:off:8710400011600');
    const n = foodEntryNutrients(entry);
    assert.equal(n.kcal, 285);
    assert.equal(n.protein, 50);
  });
  test('zonder logbaar product overgeslagen met naam', () => {
    assert.deepEqual(kookboek.toDailyEntry(daily({ product: null })), { skip: 'geen_macros', title: 'Magere kwark' });
  });
  test('zelf gelogd met hetzelfde product: dagproduct valt weg, maaltijden niet', () => {
    const d = kookboek.toDailyEntry(daily()).entry;
    const m = kookboek.toFoodLogEntry(meal()).entry;
    const manual = [{ date: '2026-12-20', productKey: 'kookboek:off:8710400011600' }];
    assert.deepEqual(kookboek.dropLoggedDaily([d, m], manual), [m]);
    assert.deepEqual(kookboek.dropLoggedDaily([d], [{ date: '2026-12-21', productKey: d.product.key }]), [d]);
  });

  test('sync: dagproduct erbij, en weg zodra je hem zelf logt', async () => {
    await freshDb();
    const body = { maaltijden: [], dagproducten: [daily({ status: 'gegeten' }), daily({ id: 'dagelijks:d2:2026-12-20', name: 'Melk', product: null })] };
    let r = await kookboek.syncMeals(1, '2026-12-20', '2026-12-20', db, { env: ENV, fetchImpl: fakeFetch({ [day]: { body } }) });
    assert.deepEqual(r.changes, { inserted: 1, updated: 0, removed: 0 });
    assert.deepEqual(r.skipped, [{ date: '2026-12-20', meal: 'bedtime', title: 'Melk', kind: 'dagproduct' }]);
    let rows = await db.getFoodLogEntries(1, { date: '2026-12-20' });
    assert.equal(foodLogDayTotals(rows).gegeten.kcal, 285);

    await db.insertFoodLogEntry(1, { date: '2026-12-20', meal: 'breakfast', status: 'gegeten', source: 'peakform',
      product: kookboek.toPeakformProduct(KWARK), quantity: 250, unit: 'g' });
    r = await kookboek.syncMeals(1, '2026-12-20', '2026-12-20', db, { env: ENV, force: true, fetchImpl: fakeFetch({ [day]: { body } }) });
    assert.equal(r.changes.removed, 1);
    rows = await db.getFoodLogEntries(1, { date: '2026-12-20' });
    assert.deepEqual(rows.map(e => e.source), ['peakform']);
  });
});
