'use strict';
// Voedingsregels (M7 stap 2): validatie (foodLog.js) en rekenwerk (engine.js).

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const foodLog = require('../foodLog');
const { foodEntryNutrients, foodLogDayTotals, nutritionWithFoodLog, nutritionSummary } = require('../engine');

const kwark = { key: 'kookboek:food:1', name: 'Magere kwark', basis: '100g', kcal: 57, protein: 10, carbs: 4, fat: 0.2 };
const brood = { name: 'Volkorenbrood', brand: 'Bakker', basis: '100g', kcal: 230, protein: 10, carbs: 40, fat: 3, portionG: 35, portionLabel: '1 snee' };
const reep  = { name: 'Eiwitreep', basis: 'portie', kcal: 200, protein: 20, carbs: 18, fat: 6 };

function entry(over) {
  return { date: '2026-12-15', meal: 'breakfast', status: 'gegeten', source: 'peakform', product: kwark, quantity: 250, unit: 'g', ...over };
}

describe('foodLog: maaltijdmomenten', () => {
  test('vijf vaste momenten plus Tijdens training (canon:VOE-12)', () => {
    assert.deepEqual(foodLog.MEAL_KEYS, ['breakfast', 'snack', 'lunch', 'dinner', 'bedtime', 'during']);
    assert.equal(foodLog.MEAL_MOMENTS[4].label, 'Voor het slapen');
    assert.equal(foodLog.MEAL_MOMENTS[5].label, 'Tijdens training');
  });
});

describe('foodLog.validateNewEntry', () => {
  const base = { date: '2026-12-15', meal: 'breakfast', product: kwark, quantity: 250, unit: 'g' };

  test('geldige regel krijgt bron peakform en status gegeten als standaard', () => {
    const { entry: e, error } = foodLog.validateNewEntry(base);
    assert.equal(error, undefined);
    assert.equal(e.source, 'peakform');
    assert.equal(e.status, 'gegeten');
    assert.equal(e.product.key, 'kookboek:food:1');
  });

  test('bron kookboek via de API wordt genegeerd: altijd peakform', () => {
    const { entry: e } = foodLog.validateNewEntry({ ...base, source: 'kookboek' });
    assert.equal(e.source, 'peakform');
  });

  test('voedingswaarden op de regel zelf worden geweigerd', () => {
    for (const f of ['kcal', 'protein', 'carbs', 'fat']) {
      const { error } = foodLog.validateNewEntry({ ...base, [f]: 100 });
      assert.match(error, /product maal hoeveelheid/);
    }
  });

  test('onbekend maaltijdmoment, ongeldige datum of status geweigerd', () => {
    assert.ok(foodLog.validateNewEntry({ ...base, meal: 'brunch' }).error);
    assert.ok(foodLog.validateNewEntry({ ...base, date: '2026-02-30' }).error);
    assert.ok(foodLog.validateNewEntry({ ...base, status: 'misschien' }).error);
  });

  test('product zonder waarde of met negatieve waarde geweigerd', () => {
    const { fat, ...zonderVet } = kwark;
    assert.match(foodLog.validateNewEntry({ ...base, product: zonderVet }).error, /product.fat/);
    assert.ok(foodLog.validateNewEntry({ ...base, product: { ...kwark, kcal: -1 } }).error);
  });

  test('eenheid moet passen bij de basis van het product', () => {
    assert.ok(foodLog.validateNewEntry({ ...base, unit: 'portie' }).error, 'per 100 g zonder portionG');
    assert.ok(foodLog.validateNewEntry({ ...base, product: reep, unit: 'g' }).error, 'per portie in gram');
    assert.equal(foodLog.validateNewEntry({ ...base, product: brood, quantity: 2, unit: 'portie' }).error, undefined);
    assert.equal(foodLog.validateNewEntry({ ...base, product: reep, quantity: 1, unit: undefined }).entry.unit, 'portie');
  });

  test('hoeveelheid nul of negatief geweigerd', () => {
    assert.ok(foodLog.validateNewEntry({ ...base, quantity: 0 }).error);
    assert.ok(foodLog.validateNewEntry({ ...base, quantity: -5 }).error);
  });

  test('productsleutel valt terug op naam en merk', () => {
    const { entry: e } = foodLog.validateNewEntry({ ...base, product: brood, quantity: 70 });
    assert.equal(e.product.key, 'naam:volkorenbrood|bakker');
  });
});

describe('foodLog.validateEntryPatch', () => {
  const existing = entry({});

  test('hoeveelheid en status zijn te wijzigen', () => {
    assert.deepEqual(foodLog.validateEntryPatch({ quantity: 300 }, existing).patch, { quantity: 300 });
    assert.deepEqual(foodLog.validateEntryPatch({ status: 'gepland' }, existing).patch, { status: 'gepland' });
  });

  test('product, maaltijd of waarden wijzigen wordt geweigerd', () => {
    assert.match(foodLog.validateEntryPatch({ kcal: 10 }, existing).error, /alleen quantity en status/);
    assert.ok(foodLog.validateEntryPatch({ meal: 'lunch' }, existing).error);
    assert.ok(foodLog.validateEntryPatch({ product: reep }, existing).error);
    assert.ok(foodLog.validateEntryPatch({}, existing).error);
    assert.ok(foodLog.validateEntryPatch({ quantity: 0 }, existing).error);
  });
});

describe('engine.foodEntryNutrients: product maal hoeveelheid', () => {
  test('gram bij waarden per 100 g', () => {
    assert.deepEqual(foodEntryNutrients(entry({})), { kcal: 143, protein: 25, carbs: 10, fat: 0.5 });
  });

  test('porties bij waarden per 100 g met portiegewicht', () => {
    // 2 sneden = 70 g: 161 kcal, 7 g eiwit, 28 g kh, 2,1 g vet
    assert.deepEqual(foodEntryNutrients(entry({ product: brood, quantity: 2, unit: 'portie' })), { kcal: 161, protein: 7, carbs: 28, fat: 2.1 });
  });

  test('porties bij waarden per portie', () => {
    assert.deepEqual(foodEntryNutrients(entry({ product: reep, quantity: 1.5, unit: 'portie' })), { kcal: 300, protein: 30, carbs: 27, fat: 9 });
  });

  test('onmogelijke combinatie levert nul, geen schatting', () => {
    assert.deepEqual(foodEntryNutrients(entry({ product: reep, quantity: 100, unit: 'g' })), { kcal: 0, protein: 0, carbs: 0, fat: 0 });
  });
});

describe('engine.foodLogDayTotals', () => {
  test('gegeten en gepland apart, ook per maaltijdmoment', () => {
    const t = foodLogDayTotals([
      entry({}),
      entry({ meal: 'bedtime', product: reep, quantity: 1, unit: 'portie', status: 'gepland' }),
      entry({ meal: 'lunch', product: brood, quantity: 2, unit: 'portie' }),
    ]);
    assert.deepEqual(t.gegeten, { kcal: 304, protein: 32, carbs: 38, fat: 2.6 });
    assert.deepEqual(t.gepland, { kcal: 200, protein: 20, carbs: 18, fat: 6 });
    assert.deepEqual(t.byMeal.bedtime.gepland.kcal, 200);
    assert.deepEqual(t.byMeal.bedtime.gegeten.kcal, 0);
    assert.equal(t.byMeal.dinner, undefined);
  });

  test('lege dag geeft nullen', () => {
    assert.deepEqual(foodLogDayTotals([]).gegeten, { kcal: 0, protein: 0, carbs: 0, fat: 0 });
  });
});

describe('engine.nutritionWithFoodLog: dagtotaal = som van de regels', () => {
  const history = {
    '2026-12-13': { kcal: 2400, protein: 160, carbs: 250, fat: 70 },
    '2026-12-14': { kcal: 9999, protein: 1, carbs: 1, fat: 1 },
  };

  test('dag met gegeten regels vervangt het historische dagtotaal', () => {
    const out = nutritionWithFoodLog(history, [entry({ date: '2026-12-14' })]);
    assert.equal(out['2026-12-14'].kcal, 143);
    assert.equal(out['2026-12-14'].source, 'voedingsregels');
    assert.equal(out['2026-12-14'].entryCount, 1);
  });

  test('dagen zonder regels houden hun historie', () => {
    const out = nutritionWithFoodLog(history, [entry({ date: '2026-12-15' })]);
    assert.deepEqual(out['2026-12-13'], history['2026-12-13']);
    assert.equal(out['2026-12-15'].kcal, 143);
  });

  test('geplande regels tellen niet als inname', () => {
    const out = nutritionWithFoodLog(history, [entry({ date: '2026-12-14', status: 'gepland' }), entry({ date: '2026-12-16', status: 'gepland' })]);
    assert.deepEqual(out['2026-12-14'], history['2026-12-14']);
    assert.equal(out['2026-12-16'], undefined);
  });

  test('history wordt niet gemuteerd', () => {
    const copy = JSON.parse(JSON.stringify(history));
    nutritionWithFoodLog(history, [entry({ date: '2026-12-14' })]);
    assert.deepEqual(history, copy);
  });

  test('nutritionSummary: een dag met alleen ontbijt en een reep telt niet als inname', () => {
    const now = Date.parse('2026-12-15T12:00:00Z');
    const nutrition = nutritionWithFoodLog({}, [entry({}), entry({ meal: 'lunch', product: reep, quantity: 1, unit: 'portie' })]);
    const s = nutritionSummary(nutrition, { '2026-12-10': 80 }, now, 2500);
    assert.equal(s.daysLogged, 0);
    assert.equal(s.daysPartial, 1);
    assert.equal(s.avgKcal, null);
    assert.ok(s.macroTargets && s.macroTargets.kcal === 2500);
  });
});
