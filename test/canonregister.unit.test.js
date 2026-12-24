'use strict';
// Regelregister (docs/canon/): toetsing, conflictdetectie en generator.
// Elke `npm test` controleert het echte register en of canonConstants.generated.js
// nog overeenkomt met wat de generator er nu van maakt. De overige tests draaien
// op een los fixtureregister met één dummyregel (TST-01).
const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { loadRegister, validateRegister, generateModule, GENERATED_FILE } = require('../canonRegister');

const ROOT = path.join(__dirname, '..');

describe('echt register', () => {
  test('register is zonder fouten en de gegenereerde module is actueel', t => {
    const reg = loadRegister();
    const { errors, warnings } = validateRegister(reg);
    for (const w of warnings) t.diagnostic(w);
    assert.deepStrictEqual(errors, []);
    assert.strictEqual(fs.readFileSync(GENERATED_FILE, 'utf8'), generateModule(reg),
      'canonConstants.generated.js loopt achter op het register; draai npm run canon:gen');
  });

  test('engine.js leest de gegenereerde module', () => {
    const src = fs.readFileSync(path.join(ROOT, 'engine.js'), 'utf8');
    assert.match(src, /require\(['"]\.\/canonConstants\.generated['"]\)/);
  });
});

// ─── Fixture ─────────────────────────────────────────────────────────────────

const FIX_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'canon-'));
fs.writeFileSync(path.join(FIX_ROOT, 'engine.js'), [
  'const TST_FACTOR = 0.5;',
  'function tstFunctie() {}',
  "const CANON = require('./canonConstants.generated');",
  "const { TST_UIT_REGISTER } = CANON;",
  "const { TST_DIRECT } = require('./canonConstants.generated');",
  '// TST_ALLEEN_IN_COMMENTAAR',
].join('\n'));
fs.mkdirSync(path.join(FIX_ROOT, 'test'));
fs.writeFileSync(path.join(FIX_ROOT, 'test', 'tst.test.js'), '// bewaakt TST-01, TST-02 en TST-03\n');

const assen = {
  assen: {
    discipline: ['fiets', 'loop', 'kracht'],
    niveau: ['novice', 'intermediate', 'advanced', 'elite'],
    urenbudget: ['low', 'moderate', 'high'],
    doeltype: ['base', 'ftp'],
  },
  modifierfactoren: { leeftijd: ['masters'], slaap_stress: null },
};

const bib = {
  meta2020: { soort: 'meta_analyse', titel: 'Meta', jaar: 2020, doi: '10.1000/meta' },
  rct2019: { soort: 'rct', titel: 'RCT een', jaar: 2019, doi: '10.1000/rct1' },
  rct2021: { soort: 'rct', titel: 'RCT twee', jaar: 2021, doi: '10.1000/rct2' },
  friel2009: { soort: 'coachingpraktijk', titel: 'Bible', jaar: 2009, isbn: '978-1-934030-55-1' },
};

const dummy = (over = {}) => ({
  id: 'TST-01',
  status: 'actief',
  regel: 'Dummyregel voor de raamwerktests.',
  toepassing: { discipline: ['fiets'] },
  parameters: { tstFactor: { waarde: 0.5, eenheid: 'fractie', band: [0.4, 0.6], constante: 'TST_FACTOR' } },
  type: 'bewijs',
  zekerheid: 'matig',
  directheid: { oordeel: 'laag', toelichting: 'Eén discipline, geen concurrent training.' },
  sterkte: 'standaard',
  bronnen: ['meta2020'],
  engine: ['engine.TST_FACTOR'],
  tests: ['test/tst.test.js'],
  laatste_beoordeling: '2026-12-18',
  ...over,
});

const reg = (...regels) => ({
  assen,
  domeinen: [{ prefix: 'TST', naam: 'Test', bestand: 'regels/TST.json', status: 'in_omzetting' }],
  bibliografie: bib,
  regels: regels.map(r => ({ ...r, _domein: 'TST', _bestand: 'regels/TST.json' })),
  loadErrors: [],
});

const check = (r, codeFiles = []) => validateRegister(r, { root: FIX_ROOT, today: '2026-12-18', codeFiles });
const ok = (r, codeFiles) => assert.deepStrictEqual(check(r, codeFiles).errors, []);
const fails = (r, pattern, codeFiles) => {
  const { errors } = check(r, codeFiles);
  assert.ok(errors.some(e => pattern.test(e)), `verwacht fout ${pattern}, kreeg: ${JSON.stringify(errors)}`);
};

describe('fixture: dummyregel en generator', () => {
  test('de dummyregel is geldig', () => ok(reg(dummy())));

  test('generator exporteert de constante en de regelmetadata', () => {
    const src = generateModule(reg(dummy({ atleetmelding: { niveau: 'info', tekst: 'Uitleg.' } })));
    const m = new Module('fixture'); m._compile(src, 'fixture.js');
    assert.strictEqual(m.exports.TST_FACTOR, 0.5);
    assert.deepStrictEqual(m.exports.CANON_REGELS['TST-01'].parameters.tstFactor.band, [0.4, 0.6]);
    assert.strictEqual(m.exports.CANON_REGELS['TST-01'].sterkte, 'standaard');
    assert.strictEqual(m.exports.CANON_REGELS['TST-01'].atleetmelding.niveau, 'info');
    assert.ok(Object.isFrozen(m.exports));
  });

  test('generator is deterministisch', () => {
    assert.strictEqual(generateModule(reg(dummy())), generateModule(reg(dummy())));
  });

  test('vervallen regel komt niet in de module maar het ID blijft bezet', () => {
    const src = generateModule(reg(dummy({ status: 'vervallen' })));
    assert.doesNotMatch(src, /TST_FACTOR/);
    fails(reg(dummy({ status: 'vervallen' }), dummy()), /meer dan één keer/);
  });
});

describe('fixture: engine_volgt', () => {
  test('een standaardregel mag zonder engine als een PROGRESS-item hem oplost', () => {
    ok(reg(dummy({ engine: undefined, engine_volgt: 'CAN09a' })));
    fails(reg(dummy({ engine: undefined })), /vereist een engine-verwijzing/);
    fails(reg(dummy({ engine: undefined, engine_volgt: 'ooit' })), /moet een PROGRESS-item zijn/);
  });

  test('een harde regel moet afgedwongen zijn', () =>
    fails(reg(dummy({ sterkte: 'hard', engine_volgt: 'CAN09a' })), /hard kan niet met engine_volgt/));
});

describe('fixture: één plek per parameter', () => {
  const tweede = over => dummy({ id: 'TST-02', parameters: { tstFactor: { waarde: 0.5, eenheid: 'fractie', band: [0.4, 0.6] } }, ...over });

  test('zelfde parameter, overlappend gebied, zelfde waarde: dubbel', () =>
    fails(reg(dummy(), tweede()), /dubbel gedefinieerd/));

  test('andere waarde zonder voorrang: conflict', () =>
    fails(reg(dummy(), tweede({ parameters: { tstFactor: { waarde: 0.45, eenheid: 'fractie', band: [0.4, 0.6] } } })), /geen voorrang/));

  test('andere waarde met voorrang: toegestaan', () =>
    ok(reg(dummy(), tweede({
      parameters: { tstFactor: { waarde: 0.45, eenheid: 'fractie', band: [0.4, 0.6] } },
      voorrang: [{ boven: 'TST-01', reden: 'Specifieker toepassingsgebied.' }],
    }))));

  test('wederzijdse voorrang faalt', () =>
    fails(reg(
      dummy({ voorrang: [{ boven: 'TST-02', reden: 'x' }] }),
      tweede({ voorrang: [{ boven: 'TST-01', reden: 'y' }] }),
    ), /wederzijds/));

  test('gescheiden toepassingsgebied: toegestaan', () =>
    ok(reg(dummy(), tweede({ toepassing: { discipline: ['loop'] } }))));

  test('ontbrekende as telt als alle waarden en overlapt dus', () =>
    fails(reg(dummy(), tweede({ toepassing: undefined })), /dubbel gedefinieerd/));

  test('dezelfde constante op twee plekken faalt', () =>
    fails(reg(dummy(), tweede({ toepassing: { discipline: ['loop'] },
      parameters: { ander: { waarde: 1, eenheid: 'x', constante: 'TST_FACTOR' } } })), /constante TST_FACTOR/));

  test('waarde buiten de band faalt', () =>
    fails(reg(dummy({ parameters: { tstFactor: { waarde: 0.7, eenheid: 'fractie', band: [0.4, 0.6] } } })), /buiten de band/));

  test('onbekende as of waarde faalt', () => {
    fails(reg(dummy({ toepassing: { leeftijd: ['masters'] } })), /onbekende as/);
    fails(reg(dummy({ toepassing: { discipline: ['zwemmen'] } })), /onbekende waarde/);
  });
});

describe('fixture: bewijs en sterkte', () => {
  test('bewijs zonder bron faalt', () => fails(reg(dummy({ bronnen: [] })), /minstens één bron/));
  test('onbekende bron faalt', () => fails(reg(dummy({ bronnen: ['nergens2020'] })), /niet in bibliografie/));
  test('bewijs zonder directheid faalt', () => fails(reg(dummy({ directheid: undefined })), /directheid/));
  test('wetenschappelijke bron zonder DOI faalt', () => {
    const r = reg(dummy());
    r.bibliografie = { ...bib, meta2020: { soort: 'meta_analyse', titel: 'Meta', jaar: 2020 } };
    fails(r, /DOI/);
  });

  test('hard op meta-analyse met zekerheid matig: toegestaan', () => ok(reg(dummy({ sterkte: 'hard' }))));
  test('hard op twee RCT\'s: toegestaan', () => ok(reg(dummy({ sterkte: 'hard', bronnen: ['rct2019', 'rct2021'] }))));
  test('hard op één losse studie faalt', () =>
    fails(reg(dummy({ sterkte: 'hard', bronnen: ['rct2019'] })), /minstens twee studies/));
  test('hard op alleen coachingpraktijk faalt', () =>
    fails(reg(dummy({ sterkte: 'hard', bronnen: ['friel2009'] })), /minstens twee studies/));
  test('hard met zekerheid laag faalt', () =>
    fails(reg(dummy({ sterkte: 'hard', zekerheid: 'laag' })), /zekerheid hoog of matig/));
  test('hard bij afleiding of keuze faalt, ook als veiligheidsgrens', () => {
    fails(reg(dummy({ sterkte: 'hard', type: 'afleiding' })), /sterkte hard kan niet bij type afleiding/);
    fails(reg(dummy({ sterkte: 'hard', type: 'keuze' })), /sterkte hard kan niet bij type keuze/);
  });
  test('veiligheidsgrens op coachingpraktijk: standaard met waarschuwing aan de atleet', () =>
    ok(reg(dummy({ type: 'afleiding', zekerheid: 'zeer_laag', bronnen: ['friel2009'], directheid: undefined,
      atleetmelding: { niveau: 'waarschuwing', tekst: 'Laat de lange duurloop niet sneller groeien dan dit.' } }))));

  test('standaard zonder engine-verwijzing of test faalt', () => {
    fails(reg(dummy({ engine: [] })), /engine-verwijzing/);
    fails(reg(dummy({ tests: [] })), /vereist een test/);
  });
  test('engine-verwijzing moet als declaratie bestaan', () => {
    ok(reg(dummy({ engine: ['engine.tstFunctie', 'engine.TST_UIT_REGISTER', 'engine.TST_DIRECT'] })));
    fails(reg(dummy({ engine: ['engine.bestaatNiet'] })), /bestaat niet/);
    fails(reg(dummy({ engine: ['engine.TST_ALLEEN_IN_COMMENTAAR'] })), /bestaat niet/);
    fails(reg(dummy({ engine: ['planner.TST_FACTOR'] })), /bestaat niet/);
  });
  test('test moet bestaan en het regel-ID noemen', () => {
    fails(reg(dummy({ tests: ['test/geen.test.js'] })), /bestaat niet/);
    fails(reg(dummy({ id: 'TST-09' })), /noemt TST-09 niet/);
  });
  test('advies zonder atleetmelding faalt, met melding zonder engine is geldig', () => {
    fails(reg(dummy({ sterkte: 'advies', engine: [], tests: [] })), /verplicht bij sterkte advies/);
    ok(reg(dummy({ sterkte: 'advies', engine: [], tests: [], atleetmelding: { niveau: 'waarschuwing', tekst: 'Let op.' } })));
  });
});

describe('fixture: ID\'s, modifiers, beoordeling en codeverwijzingen', () => {
  test('ongeldig ID of verkeerde prefix faalt', () => {
    fails(reg(dummy({ id: 'TST-1' })), /ongeldig ID/);
    fails(reg(dummy({ id: 'TAP-01' })), /hoort niet in domein TST/);
  });

  const mod = over => ({
    id: 'TST-03', status: 'actief', regel: 'Masters tapert iets dieper.',
    parameters: { tstFactor: { waarde: 0.45, eenheid: 'fractie' } },
    modifier: { factor: 'leeftijd', waarden: ['masters'], doel: 'TST-01.tstFactor' },
    type: 'afleiding', zekerheid: 'laag', bronnen: ['rct2019'], sterkte: 'standaard',
    engine: ['engine.tstFunctie'], tests: ['test/tst.test.js'], laatste_beoordeling: '2026-12-18',
    ...over,
  });
  test('modifier binnen de band van het doel: geldig, geen dubbele definitie', () => ok(reg(dummy(), mod())));
  test('modifier buiten de band faalt', () =>
    fails(reg(dummy(), mod({ parameters: { tstFactor: { waarde: 0.3, eenheid: 'fractie' } } })), /buiten de band/));
  test('modifier op onbekende factor of doel faalt', () => {
    fails(reg(dummy(), mod({ modifier: { factor: 'schoenmaat', waarden: ['44'], doel: 'TST-01.tstFactor' } })), /factor bestaat niet/);
    fails(reg(dummy(), mod({ modifier: { factor: 'leeftijd', waarden: ['masters'], doel: 'TST-01.anders' } })), /bestaat niet/);
    fails(reg(dummy(), mod({ modifier: { factor: 'leeftijd', waarden: ['jong'], doel: 'TST-01.tstFactor' } })), /onbekende waarde jong/);
  });
  test('twee modifiers op hetzelfde doel en dezelfde waarde zonder voorrang faalt', () =>
    fails(reg(dummy(), mod(), mod({ id: 'TST-04', tests: [], engine: [], sterkte: 'advies',
      atleetmelding: { niveau: 'info', tekst: 'x' } })), /TST-03\/TST-04/));

  test('beoordeling ouder dan twaalf maanden is een waarschuwing, geen fout', () => {
    const { errors, warnings } = check(reg(dummy({ laatste_beoordeling: '2025-11-01' })));
    assert.deepStrictEqual(errors, []);
    assert.strictEqual(warnings.length, 1);
  });
  test('ontbrekende beoordelingsdatum faalt', () => fails(reg(dummy({ laatste_beoordeling: undefined })), /laatste_beoordeling/));

  test('regel-ID in code moet bestaan en actief zijn', () => {
    ok(reg(dummy()), [{ file: 'engine.js', src: '// canon:TST-01 taperfactor; PROGRESS HC-1 en T2-2 tellen niet' }]);
    fails(reg(dummy()), /canon:TST-07/, [{ file: 'engine.js', src: '// canon:TST-07' }]);
    fails(reg(dummy({ status: 'vervallen' })), /vervallen/, [{ file: 'engine.js', src: '// canon:TST-01' }]);
  });

  test('laden: domein buiten gepland zonder bestand geeft een fout', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canon-load-'));
    fs.writeFileSync(path.join(dir, 'assen.json'), JSON.stringify(assen));
    fs.writeFileSync(path.join(dir, 'bibliografie.json'), JSON.stringify({ bronnen: bib }));
    fs.writeFileSync(path.join(dir, 'domeinen.json'), JSON.stringify({ domeinen: [
      { prefix: 'TST', naam: 'Test', bestand: 'regels/TST.json', status: 'in_omzetting' },
      { prefix: 'ZZZ', naam: 'Later', bestand: 'regels/ZZZ.json', status: 'gepland' },
    ] }));
    let r = loadRegister(dir);
    assert.match(r.loadErrors[0], /TST.json ontbreekt/);
    fs.mkdirSync(path.join(dir, 'regels'));
    fs.writeFileSync(path.join(dir, 'regels', 'TST.json'), JSON.stringify({ domein: 'TST', regels: [dummy()] }));
    r = loadRegister(dir);
    assert.deepStrictEqual(r.loadErrors, []);
    assert.strictEqual(r.regels[0]._domein, 'TST');
  });
});
