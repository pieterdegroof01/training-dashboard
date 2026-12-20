'use strict';
// canon:PER-27: de rol van een vaste fietssessie volgt uit de echte ritten op
// die weekdag (engine.deriveFixedRideRole); een eigen vinkje wint, zonder genoeg
// ritten geldt zone en duur.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const CANON = require('../canonConstants.generated');
const engine = require('../engine');
const planner = require('../planner');
const { normalizeFixedSessions, applyFixedSessions, fixedSessionRole, fixedRoleDetail, fixedDerivedRoles } = planner;

const TODAY = '2026-12-21';   // maandag
const SUNDAY_NEXT = '2026-12-27';
const settings = { ftp: 250, powerMeterInstalledDate: '2020-01-01' };
// Rit met gemeten vermogen. Elke rit draagt een beste 20 minuten van 250/0,95 W,
// zodat de rollende FTP van de engine op 250 uitkomt en IF = np / 250.
const MMP20 = 250 / 0.95;
const ride = (date, min, np, extra = {}) => ({
  id: date + min, type: 'Ride', start_date: date + 'T08:00:00Z', start_date_local: date + 'T09:00:00Z',
  moving_time: min * 60, average_watts: np - 10, weighted_average_watts: np, powerSource: 'measured',
  mmp: { powerSource: 'measured', mmpArray: new Array(1200).fill(MMP20) }, ...extra,
});
const sundays = ['2026-11-15', '2026-11-22', '2026-11-29', '2026-12-06', '2026-12-13', '2026-12-20'];
const SUN = { isoWeekday: 6, duration: 150 };

describe('PER-27: afleiding uit ritten', () => {
  test('constanten uit het register', () => {
    const p = CANON.CANON_REGELS['PER-27'].parameters;
    assert.equal(CANON.FIXED_HARD_MIN_IF, p.fixedHardMinIF.waarde);
    assert.equal(CANON.FIXED_ROLE_WINDOW_DAYS, p.fixedRoleWindowDays.waarde);
    assert.equal(CANON.FIXED_ROLE_MIN_RIDES, p.fixedRoleMinRides.waarde);
    assert.equal(CANON.FIXED_ROLE_MIN_DURATION_FRAC, p.fixedRoleMinDurationFrac.waarde);
  });

  test('clubrit in Z3 over 2,5 uur telt als hard en lang', () => {
    const acts = sundays.slice(-3).map(d => ride(d, 150, 205)); // IF 0,82
    const r = engine.deriveFixedRideRole(SUN, acts, settings, TODAY);
    assert.equal(r.enough, true);
    assert.equal(r.rides, 3);
    assert.equal(r.medianIF, 0.82);
    assert.equal(r.medianMin, 150);
    assert.equal(r.hard, true);
    assert.equal(r.long, true);
    assert.equal(r.medianTSS, Math.round(0.82 ** 2 * 2.5 * 100));
  });

  test('rustige duurrit is lang maar niet hard; korte rit is niet lang', () => {
    const easy = engine.deriveFixedRideRole(SUN, sundays.slice(-3).map(d => ride(d, 150, 170)), settings, TODAY); // IF 0,68
    assert.equal(easy.hard, false); assert.equal(easy.long, true);
    const short = engine.deriveFixedRideRole({ isoWeekday: 6, duration: 90 }, sundays.slice(-3).map(d => ride(d, 95, 210)), settings, TODAY);
    assert.equal(short.hard, true); assert.equal(short.long, false);
  });

  test('alleen die weekdag, binnen het venster, lang genoeg, per dag de langste, geen schatting', () => {
    const acts = [
      ride('2026-12-19', 150, 230),                  // zaterdag
      ride('2026-10-25', 150, 230),                  // zondag buiten 42 dagen
      ride('2026-12-20', 40, 260),                   // te kort (< helft van 150)
      ride('2026-12-20', 150, 180),                  // langste van die zondag, IF 0,72
      ride('2026-12-13', 150, 180),
      { ...ride('2026-12-06', 150, 0), average_watts: null, weighted_average_watts: null, powerSource: null }, // alleen duur: fallback
      ride(TODAY, 150, 260),                         // vandaag telt niet
      { ...ride('2026-11-29', 150, 230), type: 'Run' },
    ];
    const r = engine.deriveFixedRideRole(SUN, acts, settings, TODAY);
    assert.deepEqual(r.dates, ['2026-12-13', '2026-12-20']);
    assert.equal(r.medianIF, 0.72);
    assert.equal(r.hard, false);
  });

  test('te weinig ritten: enough false', () => {
    const r = engine.deriveFixedRideRole(SUN, [ride('2026-12-20', 150, 210)], settings, TODAY);
    assert.equal(r.enough, false); assert.equal(r.rides, 1); assert.equal(r.minRides, CANON.FIXED_ROLE_MIN_RIDES);
    assert.equal(r.hard, undefined);
  });
});

describe('PER-27: vinkje wint, dan ritten, dan regel', () => {
  const club = (extra = {}) => normalizeFixedSessions([{ id: 'fx-club', day: 'sunday', modality: 'cycling', zone: 'Z3', duration: 150, ...extra }]);
  const hardRides = sundays.slice(-3).map(d => ride(d, 150, 205));

  test('zonder vinkje: Z3 is via de regel niet hard, via de ritten wel', () => {
    const [f] = club();
    assert.deepEqual(fixedSessionRole(f), { hard: false, long: true });
    const derived = fixedDerivedRoles([f], hardRides, settings, TODAY);
    assert.deepEqual(fixedSessionRole(f, derived[f.id]), { hard: true, long: true });
    const d = fixedRoleDetail(f, derived[f.id]);
    assert.deepEqual(d.bron, { hard: 'ritten', long: 'ritten' });
    assert.equal(d.afleiding.medianIF, 0.82);
  });

  test('eigen vinkje gaat boven de ritten', () => {
    const [f] = club({ hard: false });
    const derived = fixedDerivedRoles([f], hardRides, settings, TODAY);
    const d = fixedRoleDetail(f, derived[f.id]);
    assert.equal(d.hard, false); assert.deepEqual(d.bron, { hard: 'zelf', long: 'ritten' });
  });

  test('te weinig ritten: terug naar zone en duur', () => {
    const [f] = club();
    const derived = fixedDerivedRoles([f], hardRides.slice(-1), settings, TODAY);
    const d = fixedRoleDetail(f, derived[f.id]);
    assert.deepEqual([d.hard, d.long], [false, true]);
    assert.deepEqual(d.bron, { hard: 'regel', long: 'regel' });
  });

  test('applyFixedSessions zet de afgeleide rol op de instantie; kracht krijgt geen afleiding', () => {
    const list = [...club(), ...normalizeFixedSessions([{ day: 'tuesday', modality: 'running', zone: 'Z2', duration: 45 },
      { day: 'wednesday', modality: 'strength', split: 'push', duration: 60 }])];
    const derivedRoles = fixedDerivedRoles(list, hardRides, settings, TODAY);
    assert.deepEqual(Object.keys(derivedRoles).sort(), ['fx-club', 'fx-tuesday-running-Z2']);
    assert.equal(derivedRoles['fx-tuesday-running-Z2'].modality, 'running');
    const s = applyFixedSessions({}, list, TODAY, TODAY, { derivedRoles })[SUNDAY_NEXT].find(x => x.fixedId === 'fx-club');
    assert.deepEqual(s.fixedRole, { hard: true, long: true });
  });
});
