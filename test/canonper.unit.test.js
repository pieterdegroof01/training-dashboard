'use strict';
// Domein PER van het regelregister (docs/canon/regels/PER.json): de engine en
// de planner rekenen met de waarden uit het register, niet met eigen getallen.
// Elke test noemt het regel-ID dat hij bewaakt.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const CANON = require('../canonConstants.generated');
const engine = require('../engine');
const planner = require('../planner');
const { POPULATION_PRIORS } = require('../athleteParams');

const R = CANON.CANON_REGELS;
const par = (id, naam) => R[id].parameters[naam].waarde;
const NOW = Date.UTC(2026, 0, 5); // maandag
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const macro = extra => engine.computeMacrocycle({ nowMs: NOW, ctl: 60, weeklyHours: 20, goalType: 'base', ...extra });

test('PER-01: fasegrenzen volgen het register', () => {
  const b = par('PER-01', 'buildMaxWeeksToEvent'), p = par('PER-01', 'peakMaxWeeksToEvent');
  assert.equal(engine.phaseForWeeksToEvent(b + 1), 'base');
  assert.equal(engine.phaseForWeeksToEvent(b), 'build');
  assert.equal(engine.phaseForWeeksToEvent(p + 1), 'build');
  assert.equal(engine.phaseForWeeksToEvent(p), 'peak');
  assert.equal(engine.phaseForWeeksToEvent(3), 'peak');
});

test('PER-02 en PER-03: blokweek 3 om 1, vanaf 50 jaar 2 om 1', () => {
  assert.equal(POPULATION_PRIORS.loadWeeksBeforeRecovery, par('PER-02', 'loadWeeksBeforeRecovery'));
  assert.equal(macro().cadence, par('PER-02', 'loadWeeksBeforeRecovery') + 1);
  assert.equal(macro({ masters: true }).cadence, par('PER-03', 'loadWeeksBeforeRecovery') + 1);
});

// De korte harde prikkel van PER-05 staat in plantotdoel.unit.test.js.
test('PER-04 en PER-05: herstelweek op de registerfractie, de verdeling volledig in de lage band', () => {
  assert.equal(engine.RECOVERY_LOAD_FACTOR, par('PER-04', 'recoveryLoadFactor'));
  assert.deepEqual(engine.weekDistribution('polarized', 'build', 'base', true), { low: 1, mid: 0, high: 0 });
  const rows = macro().rows;
  const i = rows.findIndex(r => r.is_deload);
  assert.ok(i > 0, 'er is een herstelweek na een belastingsweek');
  assert.ok(rows[i].tss_aim < rows[i - 1].tss_aim * 0.75, 'herstelweek ligt duidelijk onder de belastingsweek');
});

test('PER-06, PER-07 en PER-08: opbouwtempo, plafond en lagere grens voor beginners en masters', () => {
  assert.deepEqual(engine.PHASE_RAMP_CTL, par('PER-06', 'phaseRampCtl'));
  assert.equal(POPULATION_PRIORS.rampCapCtlPerWeek, par('PER-06', 'rampCapCtlPerWeek'));
  const first = extra => macro(extra).rows.find(r => !r.is_deload).tss_aim;
  // Doorlopend blok heet build: min(build, plafond) bovenop CTL 60.
  // C5n: de ramp is een CTL-stijging per week, dus de dagbelasting ligt
  // ramp / (1 - e^(-7/τ)) boven de CTL.
  const ramp = Math.min(par('PER-06', 'phaseRampCtl').build, par('PER-06', 'rampCapCtlPerWeek'));
  const k = 1 - Math.exp(-7 / POPULATION_PRIORS.ctlTimeConstantDays);
  assert.equal(first({ goalType: 'event' }), Math.round((60 + ramp / k) * 7));
  assert.equal(first({ goalType: 'event', masters: true }), Math.round((60 + par('PER-08', 'rampCapCtlPerWeek') / k) * 7));
  assert.equal(first({ goalType: 'event', ctl: 30 }), Math.round((30 + par('PER-07', 'rampCapCtlPerWeek') / k) * 7));
  assert.equal(first({ goalType: 'maintenance', ctl: 1 }), par('PER-06', 'weekTargetFloorTss'));
});

test('PER-09 en PER-18: opbouwtempo en verschuiving per doeltype komen uit het register', () => {
  for (const [goal, profile] of Object.entries(engine.GOAL_PROFILES)) {
    assert.equal(profile.rampMultiplier, par('PER-09', 'goalRampMultiplier')[goal], goal);
    assert.deepEqual(profile.distShift, par('PER-18', 'goalDistShift')[goal], goal);
  }
});

test('PER-10: zonder A-doel een doorlopend blok in fase build', () => {
  const rows = macro().rows;
  assert.equal(rows.length, par('PER-10', 'rollingBlockWeeks'));
  assert.ok(rows.every(r => r.phase === 'build'));
});

test('PER-11: urenplafond is uren maal gewogen IF-kwadraat maal 100', () => {
  const d = { low: 0.8, mid: 0.15, high: 0.05 };
  const if2 = d.low * engine.ZONE_IF.Z2 ** 2 + d.mid * engine.ZONE_IF.SS ** 2 + d.high * engine.ZONE_IF.Z4 ** 2;
  assert.equal(engine.hoursTSSCap(6, d), Math.round(6 * if2 * 100));
  assert.equal(engine.hoursTSSCap(0, d), null);
});

test('PER-12 en PER-13: niveau uit CTL-grenzen, novice bij te korte historie', () => {
  const b = par('PER-12', 'levelCtlBounds');
  assert.deepEqual(engine.LEVEL_CTL_BOUNDS, b);
  assert.equal(engine.deriveLevel({ ctl: b.cycling.novice - 1 }), 'novice');
  assert.equal(engine.deriveLevel({ ctl: b.cycling.intermediate }), 'intermediate');
  assert.equal(engine.deriveLevel({ ctl: b.running.advanced + 1 }, 'running'), 'elite');
  const d = par('PER-13', 'levelMinHistoryDays');
  assert.equal(engine.deriveLevel({ ctl: 90, historyDays: d - 1 }), 'novice');
  assert.equal(engine.deriveLevel({ ctl: 90, historyDays: d }), 'advanced');
});

test('PER-14: urenbudgetgrenzen en de bodem voor de leerlaag', () => {
  const lo = R['PER-14'].parameters.timeBudgetModerateMinHours, hi = R['PER-14'].parameters.timeBudgetHighMinHours;
  assert.equal(POPULATION_PRIORS.timeBudgetModerateMinHours, lo.waarde);
  assert.equal(POPULATION_PRIORS.timeBudgetHighMinHours, hi.waarde);
  const sel = h => engine.selectPeriodizationProfile({ weeklyHours: h, level: 'intermediate' }, POPULATION_PRIORS).timeBudget;
  assert.equal(sel(lo.waarde - 0.5), 'low');
  assert.equal(sel(lo.waarde), 'moderate');
  assert.equal(sel(hi.waarde), 'high');
  const clamped = engine.clampProfileParams({ timeBudgetModerateMinHours: 1, timeBudgetHighMinHours: 1 });
  assert.equal(clamped.timeBudgetModerateMinHours, lo.band[0]);
  assert.equal(clamped.timeBudgetHighMinHours, hi.band[0]);
});

test('PER-15: verdelingsmodel per atleetsituatie', () => {
  const m = s => engine.selectPeriodizationProfile(s, POPULATION_PRIORS).distributionModel;
  assert.equal(m({ weeklyHours: 14, level: 'novice' }), 'pyramidal');
  assert.equal(m({ weeklyHours: 5, level: 'intermediate', discipline: 'running', role: 'secondary' }), 'pyramidal');
  assert.equal(m({ weeklyHours: 5, level: 'intermediate' }), 'sweetspot');
  assert.equal(m({ weeklyHours: 8, level: 'intermediate' }), 'pyramidal');
  assert.equal(m({ weeklyHours: 14, level: 'advanced', phase: 'base' }), 'pyramidal');
  assert.equal(m({ weeklyHours: 14, level: 'advanced', phase: 'build' }), 'polarized');
  assert.equal(m({ weeklyHours: 5, level: 'intermediate', discipline: 'running' }), 'polarized');
  assert.equal(m({ weeklyHours: 8, level: 'intermediate', discipline: 'running', phase: 'build' }), 'pyramidal');
  assert.equal(m({ weeklyHours: 8, level: 'intermediate', discipline: 'running', phase: 'peak' }), 'polarized');
});

test('PER-16 en PER-17: streefverdeling per model en per fase', () => {
  assert.deepEqual(engine.DIST_BASE, par('PER-16', 'distBase'));
  for (const [phase, dist] of Object.entries(par('PER-17', 'pyramidalPhaseDist'))) {
    const got = engine.weekDistribution('pyramidal', phase, 'event', false);
    for (const band of ['low', 'mid', 'high']) assert.ok(Math.abs(got[band] - dist[band]) < 1e-9, `${phase} ${band}`);
  }
  for (const d of [...Object.values(par('PER-16', 'distBase')), ...Object.values(par('PER-17', 'pyramidalPhaseDist'))]) {
    assert.ok(Math.abs(d.low + d.mid + d.high - 1) < 1e-9, 'verdeling telt op tot 1');
  }
});

test('PER-19: afgeleid doel: event, dan vetverlies boven de drempel, anders base', () => {
  const kg = par('PER-19', 'fatlossTriggerKg');
  assert.equal(engine.deriveMode({ eventDate: iso(NOW + 30 * 86400000) }, 80, NOW), 'event');
  assert.equal(engine.deriveMode({ weightTarget: '75 kg' }, 75 + kg + 0.1, NOW), 'fatloss');
  assert.equal(engine.deriveMode({ weightTarget: '75 kg' }, 75 + kg, NOW), 'base');
  assert.equal(engine.deriveMode({}, 80, NOW), 'base');
});

test('PER-20: onderhoud zonder opbouw met 2 tot 3 sessies', () => {
  const p = engine.GOAL_PROFILES.maintenance;
  assert.equal(p.rampMultiplier, 0);
  assert.equal(p.minSessions, par('PER-20', 'maintenanceMinSessions'));
  assert.equal(p.maxSessions, par('PER-20', 'maintenanceMaxSessions'));
});

test('PER-22: harde sessie per doeltype', () => {
  assert.equal(planner.resolveHitType('ftp', 'build'), 'threshold');
  assert.equal(planner.resolveHitType('vo2max', 'build'), 'vo2max');
  assert.equal(planner.resolveHitType('maintenance', 'build'), 'sweetspot');
  assert.equal(planner.resolveHitType('base', 'build'), null);
  assert.equal(planner.resolveHitType('fatloss', 'build'), null);
});

test('PER-23: plafond en spreiding van harde sessies komen uit het register', () => {
  assert.equal(POPULATION_PRIORS.maxHitSessionsPerWeek, par('PER-23', 'maxHitSessionsPerWeek'));
  assert.equal(POPULATION_PRIORS.minHoursBetweenHit, par('PER-23', 'minHoursBetweenHit'));
  assert.equal(CANON.HIT_SESSION_TSS, par('PER-23', 'hitSessionTss'));
  assert.ok(par('PER-23', 'maintenanceHitSessions') <= par('PER-23', 'maxHitSessionsPerWeek'));
});

test('PER-24: sessietabel per dominante modaliteit', () => {
  const T = planner.SESSION_TABLE;
  assert.deepEqual(T.cycling('base'), { cycling: 4, strength: 2, running: 1 });
  assert.deepEqual(T.cycling('build'), { cycling: 4, strength: 2, running: 1 });
  assert.deepEqual(T.cycling('peak'), { cycling: 4, strength: 1, running: 1 });
  assert.deepEqual(T.running('peak'), { running: 4, strength: 1, cycling: 1 });
  assert.deepEqual(T.strength('build'), { strength: 3, cycling: 2, running: 1 });
});

test('PER-25: doel binnen het venster wint, ook met lager gewicht', () => {
  const days = par('PER-25', 'goalPriorityWindowDays');
  const week = iso(NOW);
  const goals = d => [
    { type: 'strength', status: 'active', weight: 5 },
    { type: 'event', status: 'active', weight: 1, target_date: iso(NOW + d * 86400000) },
  ];
  assert.equal(planner.resolveGoalPriority(goals(days), week, NOW).dominant.type, 'event');
  assert.equal(planner.resolveGoalPriority(goals(days + 1), week, NOW).dominant.type, 'strength');
});

test('PER-26: de lange rit groeit per belastingsweek met een kleine, eigen gekozen stap', () => {
  const deel = par('PER-26', 'longRideGrowth'), minuten = par('PER-26', 'longRideGrowthMinMinutes');
  assert.equal(CANON.LONG_RIDE_GROWTH, deel);
  assert.equal(CANON.LONG_RIDE_GROWTH_MIN_MINUTES, minuten);
  // Voorzichtiger dan de stap van een novice (FIE-06).
  assert.ok(deel < CANON.RIDE_LONG_MAX_STEP_FRACTION && minuten < CANON.RIDE_LONG_MAX_STEP_MINUTES);
  assert.equal(CANON.LONGEST_DAY_LOAD_SHARE, undefined);
  assert.equal(CANON.OTHER_DAY_MAX_LOAD_SHARE, undefined);
});

test('PER-21 is een advies met een melding aan de atleet, geen planregel', () => {
  assert.equal(R['PER-21'].sterkte, 'advies');
  assert.ok(R['PER-21'].atleetmelding.tekst.length > 0);
});

// ── Samenhang binnen het register; het gedrag staat in plantotdoel.unit.test.js ──
test('PER-02 en PER-03: minstens twee belastingsweken tussen herstelweken past in elk blokritme', () => {
  const min = par('PER-02', 'minLoadWeeksBetweenRecovery');
  assert.ok(min <= par('PER-02', 'loadWeeksBeforeRecovery'));
  assert.ok(min <= par('PER-03', 'loadWeeksBeforeRecovery'));
});

test('PER-04 en PER-05: herstelweek is korter, met hoogstens één korte prikkel', () => {
  assert.ok(par('PER-04', 'recoveryMinutesMaxShare') < 1);
  assert.ok(par('PER-04', 'recoveryMinutesMaxShare') >= par('PER-04', 'recoveryLoadFactor'), 'rustiger werk mag relatief iets langer duren');
  assert.equal(par('PER-05', 'recoveryHitSessions'), 1);
  assert.ok(par('PER-05', 'recoveryHitWorkMaxShare') <= 0.6);
});

test('PER-22: accenten zijn sessietypes die de bibliotheek voor die sport heeft', () => {
  const types = sport => new Set(require(`../docs/canon/workouts/${sport}.json`).workouts.map(w => w.sessietype));
  const base = par('PER-22', 'baseAccents'), goal = par('PER-22', 'goalAccents');
  for (const sport of ['fiets', 'loop']) {
    const t = types(sport === 'loop' ? 'lopen' : sport);
    assert.ok(base[sport].length > 0);
    for (const a of base[sport]) assert.ok(t.has(a), `${sport}: ${a}`);
  }
  for (const [doel, accenten] of Object.entries(goal)) {
    for (const a of accenten) assert.ok(types('fiets').has(a), `${doel}: ${a}`);
    // Het laatste accent is de sessie die de planner nu altijd kiest.
    assert.equal(accenten.at(-1) ?? null, planner.resolveHitType(doel, 'build'), doel);
  }
});
