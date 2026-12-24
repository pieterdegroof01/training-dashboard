'use strict';
// Dekkingsmatrix (CAN01): docs/canon/dekkingsmatrix.json en beslissingen.json.
// Elke cel (discipline × niveau × urenbudget × doeltype) is per domein gevuld
// met regels, expliciet leeg met een terugval, of expliciet niet van toepassing.
// De tests na "echte matrix" muteren een kopie om te tonen dat elk gat faalt.
const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const {
  loadRegister, loadMatrix, validateMatrix, generateCoverageDoc, allCells, COVERAGE_FILE,
} = require('../canonRegister');

const reg = loadRegister();
const matrix = loadMatrix();
const copy = () => ({ reg: structuredClone(reg), matrix: structuredClone(matrix) });
const errorsOf = ({ reg: r, matrix: m }) => validateMatrix(r, m).errors;
const has = (errors, re) => assert.ok(errors.some(e => re.test(e)), `verwacht een fout die past op ${re}, kreeg:\n${errors.join('\n')}`);
const vraag = (m, id) => m.vragen.find(q => q.id === id);

describe('echte matrix', () => {
  test('elke cel is per domein gevuld, expliciet leeg of niet van toepassing', () => {
    const { errors, stats } = validateMatrix(reg, matrix);
    assert.deepStrictEqual(errors, []);
    const cellen = allCells(reg.assen).length;
    assert.strictEqual(cellen, 3 * 4 * 3 * 14);
    assert.strictEqual(stats.cellen, cellen);
    assert.strictEqual(stats.gevuld + stats.leeg + stats.nvt, cellen * reg.domeinen.length);
  });

  test('elke modifierfactor heeft een waardenlijst', () => {
    for (const [factor, waarden] of Object.entries(reg.assen.modifierfactoren)) {
      assert.ok(Array.isArray(waarden) && waarden.length > 1, `${factor} heeft geen waardenlijst`);
    }
  });

  test('elke beslissing hangt aan een vraag en elke vraag heeft een PICO', () => {
    assert.ok(matrix.beslissingen.length >= 90);
    for (const q of matrix.vragen) for (const k of ['p', 'i', 'c', 'o']) assert.ok(q.pico[k], `${q.id} mist ${k}`);
  });

  test('docs/canon/DEKKING.md is actueel', () => {
    assert.strictEqual(fs.readFileSync(COVERAGE_FILE, 'utf8'), generateCoverageDoc(reg, matrix),
      'docs/canon/DEKKING.md loopt achter op de matrix; draai npm run canon:gen');
  });
});

describe('een gat in de matrix faalt', () => {
  test('vraag zonder regels en zonder terugval', () => {
    const c = copy();
    vraag(c.matrix, 'V-TAP-01').leeg = [];
    has(errorsOf(c), /V-TAP-01: niet gevuld en niet expliciet leeg/);
  });

  test('terugval die niet alle cellen van de vraag dekt', () => {
    const c = copy();
    vraag(c.matrix, 'V-TAP-01').leeg[0].toepassing = { discipline: ['fiets'] };
    has(errorsOf(c), /V-TAP-01: cel is niet gevuld en niet expliciet leeg/);
  });

  test('cel zonder vraag en zonder niet-van-toepassing', () => {
    const c = copy();
    c.matrix.niet_van_toepassing = c.matrix.niet_van_toepassing.filter(n => n.domein !== 'TAP');
    has(errorsOf(c), /domein TAP: cel zonder vraag en zonder niet-van-toepassing/);
  });

  test('cel met een vraag die ook op niet van toepassing staat', () => {
    const c = copy();
    c.matrix.niet_van_toepassing.push({ domein: 'PER', toepassing: { discipline: ['kracht'] }, reden: 'test' });
    has(errorsOf(c), /domein PER: cel heeft een vraag en staat ook op niet van toepassing/);
  });

  test('terugval zonder gedrag, met een onbekende canonsectie of een onbekende engine-verwijzing', () => {
    const c = copy();
    const l = vraag(c.matrix, 'V-TAP-02').leeg[0];
    l.gedrag = '';
    l.canon_sectie = 'Bestaat niet';
    l.engine = ['engine.BESTAAT_NIET'];
    const errors = errorsOf(c);
    has(errors, /V-TAP-02 leeg\[0\]: terugval zonder gedrag/);
    has(errors, /canonsectie "Bestaat niet" bestaat niet/);
    has(errors, /engine-verwijzing engine\.BESTAAT_NIET bestaat niet/);
  });

  test('vraag zonder volledige PICO of met een onbekende aswaarde', () => {
    const c = copy();
    delete vraag(c.matrix, 'V-PER-01').pico.c;
    vraag(c.matrix, 'V-PER-01').toepassing.doeltype = ['triatlon'];
    const errors = errorsOf(c);
    has(errors, /V-PER-01: PICO-onderdeel c ontbreekt/);
    has(errors, /V-PER-01: as doeltype kent de waarde triatlon niet/);
  });

  test('beslissing zonder vraag of met een verdwenen engine-verwijzing', () => {
    const c = copy();
    c.matrix.beslissingen[0].vragen = [];
    c.matrix.beslissingen[1].engine = ['engine.VERDWENEN'];
    const errors = errorsOf(c);
    has(errors, /B-PER-01: geen vraag in de matrix gekoppeld/);
    has(errors, /B-PER-02: engine-verwijzing engine\.VERDWENEN bestaat niet/);
  });

  test('vraag zonder beslissing terwijl de engine wel beslist', () => {
    const c = copy();
    for (const b of c.matrix.beslissingen) b.vragen = b.vragen.filter(id => id !== 'V-TAP-04');
    has(errorsOf(c).filter(e => e.startsWith('V-TAP-04')), /geen beslissing gekoppeld/);
  });

  test('modifierfactor zonder waardenlijst, of factor × domein zonder vraag en zonder reden', () => {
    const c = copy();
    c.reg.assen.modifierfactoren.omgeving = null;
    c.matrix.modifiers.niet_van_toepassing = c.matrix.modifiers.niet_van_toepassing
      .filter(n => !(n.factor === 'slaap_stress' && n.domein === 'TAP'));
    const errors = errorsOf(c);
    has(errors, /modifierfactor omgeving heeft geen waardenlijst/);
    has(errors, /modifier slaap_stress × TAP: geen vraag en niet expliciet niet van toepassing/);
  });

  test('modifiervraag met een doelvraag buiten zijn domeinen', () => {
    const c = copy();
    c.matrix.modifiers.vragen.find(q => q.id === 'M-OMG-02').doel_vragen.push('V-KRA-01');
    has(errorsOf(c), /M-OMG-02: doelvraag V-KRA-01 ligt in domein KRA/);
  });
});

describe('vullen met regels', () => {
  const regel = over => ({ id: 'TAP-04', status: 'actief', _domein: 'TAP', toepassing: { discipline: ['fiets', 'loop'] }, ...over });

  test('een regel die alle cellen van de vraag dekt maakt de terugval overbodig', () => {
    const c = copy();
    c.reg.regels.push(regel());
    const q = vraag(c.matrix, 'V-TAP-04');
    q.regels = ['TAP-04'];
    q.leeg = [];
    assert.deepStrictEqual(errorsOf(c), []);
  });

  test('een regel die een deel dekt laat de rest als gat staan', () => {
    const c = copy();
    c.reg.regels.push(regel({ toepassing: { discipline: ['fiets'] } }));
    const q = vraag(c.matrix, 'V-TAP-04');
    q.regels = ['TAP-04'];
    q.leeg = [];
    has(errorsOf(c), /V-TAP-04: cel is niet gevuld en niet expliciet leeg \(\d+ cellen/);
  });

  test('een cel telt pas als gevuld wanneer al zijn vragen gevuld zijn', () => {
    const c = copy();
    c.reg.regels.push(regel());
    for (const q of c.matrix.vragen.filter(x => x.domein === 'TAP')) q.regels = ['TAP-04'];
    const { errors, stats } = validateMatrix(c.reg, c.matrix);
    assert.deepStrictEqual(errors, []);
    // V-TAP-05 raakt ook kracht, waar de regel niet geldt: die cellen blijven leeg.
    assert.strictEqual(stats.perDomein.TAP.gevuld, 2 * 4 * 3 * 7);
    assert.strictEqual(stats.perDomein.TAP.leeg, 1 * 4 * 3 * 7);
  });

  test('een actieve regel die bij geen enkele vraag staat faalt', () => {
    const c = copy();
    c.reg.regels.push(regel());
    has(errorsOf(c), /TAP-04: regel staat bij geen enkele vraag in de dekkingsmatrix/);
  });

  test('een modifierregel hoort bij een modifiervraag van dezelfde factor', () => {
    const c = copy();
    c.reg.regels.push(regel({ modifier: { factor: 'leeftijd', waarden: ['masters_50_59'], doel: 'TAP-01.x' } }));
    vraag(c.matrix, 'V-TAP-04').regels = ['TAP-04'];
    has(errorsOf(c), /V-TAP-04: TAP-04 is een modifier en hoort bij een modifiervraag/);
    vraag(c.matrix, 'V-TAP-04').regels = [];
    c.matrix.modifiers.vragen.find(q => q.id === 'M-OMG-01').regels = ['TAP-04'];
    has(errorsOf(c), /M-OMG-01: TAP-04 is geen modifier op omgeving/);
  });
});
