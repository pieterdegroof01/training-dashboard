'use strict';
// Eenrichtingsafhankelijkheid: planner.js mag engine.js importeren, nooit andersom.
// engine.js mag planner.js nooit importeren.
const { RUN_ZONE_IF, RUN_ZONE_BOUNDS, RUN_SPIKE_BAND, classifyRunSpike,
        runZoneFromActivity, computeRunningLoad, activityZoneClassification,
        ZONE_IF, GOAL_PROFILES, DIST_BASE, LEVEL_CTL_BOUNDS, LEVEL_MIN_HISTORY_DAYS,
        deriveLevel, historyDaysOf, clampProfileParams, selectPeriodizationProfile, deriveMode,
        phaseForWeeksToEvent, weekDistribution,
        isPlannedLegsSession, isChosenWorkout, ftpForDate, computeETLForActivity, legLoadHistory, legLoadEvents, estimatePlannedLegLoad,
        cyclingCeilingAt, EVENT_PROFILES, B_EVENT_WEEK_FACTOR, EVENT_DAY_TSS_FALLBACK, deriveFixedSessionRole,
        planRideWeek, FIRST_INTERVAL_MIN_RIDE, planRunWeek, runWeekLimits, firstIntervalFor, runWalkMinutes, runWalkDuration, TAPER_LOAD_FACTOR, RACE_WEEK_LOAD_FACTOR } = require('./engine');
// Periodiseringsconstanten uit het regelregister (docs/canon/regels/PER.json):
// harde sessies (canon:PER-23) en dagverdeling (canon:PER-26). Niet hier
// wijzigen: pas het register aan en draai `npm run canon:gen`.
const { MIN_HOURS_BETWEEN_HIT, MAINTENANCE_HIT_SESSIONS, HIT_SESSION_TSS,
        GOAL_PRIORITY_WINDOW_DAYS,
        FIXED_LONG_MIN_CYCLING, FIXED_LONG_MIN_RUNNING,
        // WB2a progressie op uitvoering (canon:PER-28).
        EXEC_REP_TOLERANCE, EXEC_COMPLETE_FRAC, EXEC_PARTIAL_FRAC, PROGRESSION_DETRAIN_DAYS,
        RPE_HIGH_MARGIN, EXPECTED_RPE,
        // Lopen op gevoel en het beginnersschema (canon:LOP-07, canon:LOP-12).
        RUN_EASY_RPE_MAX, RUN_WALK_PROGRAM, RUN_WALK_WARMUP_MIN,
        // Fietsen op gevoel, eerste intervallen en weinig ritten (canon:FIE-03, 07, 09).
        RIDE_EASY_RPE_MAX, RIDE_FIRST_INTERVAL, RIDE_FIRST_INTERVAL_RPE, RIDE_FEW_DAYS_MAX, RIDE_FEW_DAYS_LONG_SHARE, RIDE_WEEK_GROWTH,
        // Gekozen intensiteit (canon:PER-31).
        INTENSITY_NORMAL_HIT_SESSIONS, INTENSITY_HARD_HIT_SESSIONS, INTENSITY_HARD_MIN_RIDES,
        // Lange sessie, stap en korte prikkel in de herstelweek (canon:PER-05, canon:PER-26, canon:PLA-02, canon:PLA-03).
        LONG_RIDE_GROWTH, LONG_RIDE_GROWTH_MIN_MINUTES, HARD_SESSIONS_MAX_WEEK_SHARE, PLAN_RESTART_STEPS_BACK, PLAN_STEP_MAX_PER_WEEK, MISSED_WEEK_STEPS_BACK, MISSED_WEEK_LONG_FACTOR,
        RECOVERY_HIT_SESSIONS, RECOVERY_HIT_WORK_MAX_SHARE, RUN_GOAL_LONG_RUN_KM } = require('./canonConstants.generated');
const CANON = require('./canonConstants.generated');
// Verdeling zonder rithistorie (buildPlan, en solveWeek zonder rideProfile): er is
// dan geen langste rit om van uit te gaan. Geen canonnorm; planWeek geeft altijd
// een profiel mee en volgt canon:PER-26.
const LONGEST_DAY_LOAD_SHARE = 0.35;
const OTHER_DAY_MAX_LOAD_SHARE = 0.20;
const { isStrengthGoal, sessionsForWeek, weekTrainings, placeTrainings, enduranceCeiling, legsBeforeLong, isStrength } = require('./strengthWeek');
// Sinds C5j zijn fase, blokweek, herstelweek, taper, weekdoel en verdeling
// engine-uitvoer (computeTrainingPlan/computeMacrocycle). De planner verdeelt
// die cijfers alleen nog over sessies.
// planner.js — Deterministische planningsmodule. Geen I/O, geen netwerkverzoeken.

// ─── Zone-constanten ──────────────────────────────────────────────────────────

// ZONE_IF staat sinds C5j in engine.js (de urencap van het weekdoel rekent ermee).

// Zonder geldige FTP geen wattdoel: elke zone krijgt [null, null] en een
// sessie draagt alleen zone, duur en TSS (TSS komt uit ZONE_IF, niet uit watt).
// Geen aangenomen FTP als terugval.
function zoneWatts(ftp) {
  if (!(Number.isFinite(ftp) && ftp > 0)) {
    const none = [null, null];
    return { Z1: none, Z2: none, Z3: none, Z4: none, Z5: none, SS: none };
  }
  return {
    Z1: [0,                      Math.round(ftp * 0.55)],
    Z2: [Math.round(ftp * 0.56), Math.round(ftp * 0.75)],
    Z3: [Math.round(ftp * 0.76), Math.round(ftp * 0.90)],
    Z4: [Math.round(ftp * 0.91), Math.round(ftp * 1.05)],
    Z5: [Math.round(ftp * 1.06), Math.round(ftp * 1.20)],
    SS: [Math.round(ftp * 0.88), Math.round(ftp * 0.94)],
  };
}

// Loop-equivalent van zoneWatts: leest RUN_ZONE_BOUNDS (fracties van drempelsnelheid)
// en zet ze om naar tempo in sec/km. Omkering t.o.v. snelheid: een hogere
// snelheidsratio is een LAGER tempo, dus de ondergrens van een ratio-band levert de
// bovengrens (traagste kant) van de tempo-band op, en omgekeerd. Per zone
// [paceSnelSec, paceTraagSec], paceSnelSec < paceTraagSec. Z1 heeft geen trage
// bovengrens (null), Z6 geen snelle ondergrens (null): buiten drempel is er geen
// vastgelegd uiterste.
// Zonder drempeltempo geen tempodoel: elke zone [null, null], zoals zoneWatts.
function runPaceZones(thresholdPace) {
  if (!(thresholdPace > 0)) return Object.fromEntries(['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'Z6'].map(z => [z, [null, null]]));
  const b = RUN_ZONE_BOUNDS;
  const pace = ratio => Math.round(thresholdPace / ratio);
  return {
    Z1: [pace(b.z1), null],
    Z2: [pace(b.z2), pace(b.z1)],
    Z3: [pace(b.z3), pace(b.z2)],
    Z4: [pace(b.z4), pace(b.z3)],
    Z5: [pace(b.z5), pace(b.z4)],
    Z6: [null,       pace(b.z5)],
  };
}

// ─── Hulpfuncties ─────────────────────────────────────────────────────────────

function blockTSS(durationMin, ifKey) {
  const v = ZONE_IF[ifKey];
  return (durationMin / 60) * v * v * 100;
}

// RUN_ZONE_IF is prescriptief en mag uitsluitend geplande loopbelasting berekenen;
// de load van een werkelijke loop komt altijd uit computeRunningLoad, dat IF uit
// NGP afleidt.
function runBlockTSS(durationMin, ifKey) {
  const v = RUN_ZONE_IF[ifKey];
  return (durationMin / 60) * v * v * 100;
}

function dateToUTCms(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d);        // UTC-middernacht, DST-onafhankelijk
}

function daysBetweenUTC(a, b) {
  return Math.round((dateToUTCms(b) - dateToUTCms(a)) / 86400000);
}

function getMondayOf(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = (dt.getUTCDay() + 6) % 7;   // 0 = maandag
  dt.setUTCDate(dt.getUTCDate() - dow);
  return dt.toISOString().split('T')[0];
}

/**
 * Berekent het supersede-venster voor een planrun. Begint bij nowMs (vandaag), niet
 * bij de maandag van de week: buildAvailDays schrijft alleen vanaf vandaag voor, dus
 * verstreken voorschriften in dezelfde week moeten actief blijven zodat
 * reconcilePrescriptions ze nog kan matchen of als missed markeren. Eindigt op de
 * zondag van de week waarin de eerste prescription valt, zodat toekomstige dagen die
 * uit de beschikbaarheid zijn verdwenen alsnog hun voorschrift verliezen.
 * Puur: nowMs wordt ingegeven, geen systeemklok-aanroepen hier.
 */
function computePlanWindow(prescriptionDates, nowMs) {
  const dates       = [...prescriptionDates].sort();
  const windowStart = new Date(nowMs).toISOString().split('T')[0];
  const weekMonday  = getMondayOf(dates[0]);
  const windowEnd   = new Date(new Date(weekMonday + 'T00:00:00Z').getTime() + 6 * 864e5)
                        .toISOString().split('T')[0];
  return { windowStart, windowEnd };
}

function daysBetween(a, b) {
  return daysBetweenUTC(a, b);
}

// ─── Blok-TSS en duur ────────────────────────────────────────────────────────

function calcBlockDuration(b) {
  const n = b.herhalingen || 1;
  return b.duration * n + (b.herstelBlok ? b.herstelBlok.duration * n : 0);
}

function calcBlockTSS(b) {
  const n = b.herhalingen || 1;
  // _tssZone overrides zone for IF-berekening (sweetspot: 'SS' ipv 'Z4')
  const tss = blockTSS(b.duration, b._tssZone || b.zone) * n;
  return tss + (b.herstelBlok ? blockTSS(b.herstelBlok.duration, b.herstelBlok.zone) * n : 0);
}

function calcSessionTSS(blokken) {
  return blokken.reduce((s, b) => s + calcBlockTSS(b), 0);
}

function calcSessionDuration(blokken) {
  return blokken.reduce((s, b) => s + calcBlockDuration(b), 0);
}

// calcBlockDuration/calcSessionDuration zijn IF-agnostisch (alleen duration ×
// herhalingen) en gelden onveranderd voor loopblokken. calcBlockTSS niet: die
// leest ZONE_IF via blockTSS, dus loopblokken hebben hun eigen paar op RUN_ZONE_IF.
// Wandelen (beginnersschema, canon:LOP-12) telt niet als loopbelasting.
function calcRunBlockTSS(b) {
  const n = b.herhalingen || 1;
  const tss = b.wandelen ? 0 : runBlockTSS(b.duration, b._tssZone || b.zone) * n;
  return tss + (b.herstelBlok && !b.herstelBlok.wandelen ? runBlockTSS(b.herstelBlok.duration, b.herstelBlok.zone) * n : 0);
}

function calcRunSessionTSS(blokken) {
  return blokken.reduce((s, b) => s + calcRunBlockTSS(b), 0);
}

// Herrekent de belasting van één geplande sessie uit haar blokken. Pure functie:
// geen I/O, geen datum, geen settings. De frontend mag TSS nooit zelf schatten,
// dus dit is de enige plek waar een bewerkte sessie zijn tss terugkrijgt.
// Kracht en 'other' krijgen géén tss: krachtbelasting is Foster-sRPE en dus een
// ander kanaal dan Coggan-TSS; die twee mogen niet in hetzelfde veld landen.
function recomputeSessionLoad(session) {
  if (!session || !Array.isArray(session.blokken) || session.blokken.length === 0) return session;
  const mod = sessionModality(session);
  if (mod !== 'cycling' && mod !== 'running') return session;
  const tss = mod === 'running'
    ? calcRunSessionTSS(session.blokken)
    : calcSessionTSS(session.blokken);
  return { ...session, tss: Math.round(tss), duur_min: Math.round(calcSessionDuration(session.blokken)) };
}

// ─── Blok-bouwers ────────────────────────────────────────────────────────────

function buildRecoveryBlocks(targetTSS, maxDur, zones) {
  const ifv = ZONE_IF['Z1'];
  const dur = Math.min(maxDur, Math.max(20, Math.round(targetTSS / (ifv * ifv * 100) * 60)));
  return [{ type: 'work', zone: 'Z1', duration: dur, wattMin: zones.Z1[0], wattMax: zones.Z1[1] }];
}

function buildEnduranceBlocks(targetTSS, maxDur, zones) {
  const warmup = 10;
  const remainTSS = Math.max(0, targetTSS - blockTSS(warmup, 'Z1'));
  const ifv = ZONE_IF['Z2'];
  const workDur = Math.min(Math.max(10, Math.round(remainTSS / (ifv * ifv * 100) * 60)), maxDur - warmup);
  return [
    { type: 'warmup',  zone: 'Z1', duration: warmup,   wattMin: zones.Z1[0], wattMax: zones.Z1[1] },
    { type: 'work',    zone: 'Z2', duration: workDur,   wattMin: zones.Z2[0], wattMax: zones.Z2[1] },
  ];
}

function buildIntervalBlocks(cfg, targetTSS, maxDur, zones) {
  const { warmupDur, warmupZone, cooldownDur, cooldownZone,
          workDur, workZone, workIfKey, recoveryDur, recoveryZone } = cfg;

  const fixedDur = warmupDur + cooldownDur;
  const fixedTSS = blockTSS(warmupDur, warmupZone) + blockTSS(cooldownDur, cooldownZone);
  const perRepTSS = blockTSS(workDur, workIfKey) + blockTSS(recoveryDur, recoveryZone);
  const perRepDur = workDur + recoveryDur;

  const nTarget = Math.max(1, Math.round((targetTSS - fixedTSS) / Math.max(perRepTSS, 0.1)));
  const nMax    = Math.max(1, Math.floor((maxDur - fixedDur) / perRepDur));
  // WB3: een bibliotheekformat begrenst het aantal herhalingen (schaal.min en
  // schaal.max); het slot gaat voor, zodat de sessie nooit langer wordt dan
  // de dag toelaat. Zonder die velden (switch, WB1-formats) exact als voorheen.
  let n = Math.min(nTarget, nMax);
  if (cfg.maxReps != null) n = Math.min(n, cfg.maxReps);
  if (cfg.minReps != null) n = Math.max(n, Math.min(cfg.minReps, nMax));

  // Sweetspot: zone='Z4' voor frontend, maar watts en IF van 'SS'
  const wattKey = workIfKey;
  // EP4: wattRange overschrijft het wattdoel (maximale inspanningen boven Z5),
  // structuur beschrijft wat binnen één herhaling gebeurt. Zonder die velden
  // is het blok exact zoals voorheen.
  const [wMin, wMax] = cfg.wattRange || zones[wattKey];
  const work = {
    type: 'work', zone: workZone, duration: workDur,
    wattMin: wMin, wattMax: wMax,
    herhalingen: n,
    herstelBlok: { duration: recoveryDur, zone: recoveryZone, wattMin: zones[recoveryZone][0], wattMax: zones[recoveryZone][1] },
    _tssZone: workIfKey,
  };
  if (cfg.structuur) work.structuur = cfg.structuur;

  return [
    { type: 'warmup',   zone: warmupZone,   duration: warmupDur,   wattMin: zones[warmupZone][0],   wattMax: zones[warmupZone][1] },
    work,
    { type: 'cooldown', zone: cooldownZone, duration: cooldownDur, wattMin: zones[cooldownZone][0], wattMax: zones[cooldownZone][1] },
  ];
}

// EP4: wattdoel voor maximale inspanningen (sprint, 30 s-2 min, de harde
// helft van 40/20): alles boven Z5, zonder bovengrens. Zonder FTP null.
function maximalWattRange(zones) {
  return [zones.Z5[1] != null ? zones.Z5[1] + 1 : null, null];
}

// EP4: lange rit met tempoblokken laat in de rit (canon "Specificiteit per
// eventtype", profiel Lang). Duur en TSS komen uit de duurrit; de laatste 40
// minuten Z2 worden 2x15 min Z3 met 5 min Z2 ertussen. Te kort: gewone duurrit.
const LONG_TEMPO_REPS = 2, LONG_TEMPO_MIN = 15, LONG_TEMPO_REC = 5;
function buildLongTempoBlocks(targetTSS, maxDur, zones) {
  const blocks = buildEnduranceBlocks(targetTSS, maxDur, zones);
  const tail = LONG_TEMPO_REPS * (LONG_TEMPO_MIN + LONG_TEMPO_REC);
  const z2 = blocks[1];
  if (z2.duration < tail + 60) return blocks;
  return [
    blocks[0],
    { ...z2, duration: z2.duration - tail },
    {
      type: 'work', zone: 'Z3', duration: LONG_TEMPO_MIN, wattMin: zones.Z3[0], wattMax: zones.Z3[1],
      herhalingen: LONG_TEMPO_REPS,
      herstelBlok: { duration: LONG_TEMPO_REC, zone: 'Z2', wattMin: zones.Z2[0], wattMax: zones.Z2[1] },
      _tssZone: 'Z3',
      structuur: 'Tempo laat in de rit, op vermoeide benen',
    },
  ];
}

function buildSessionBlocks(sessionType, targetTSS, maxDur, zones) {
  switch (sessionType) {
    case 'recovery':   return buildRecoveryBlocks(targetTSS, maxDur, zones);
    case 'endurance':  return buildEnduranceBlocks(targetTSS, maxDur, zones);
    case 'tempo':
      return buildIntervalBlocks({
        warmupDur: 10, warmupZone: 'Z2', cooldownDur: 5, cooldownZone: 'Z1',
        workDur: 18, workZone: 'Z3', workIfKey: 'Z3', recoveryDur: 5, recoveryZone: 'Z2',
      }, targetTSS, maxDur, zones);
    case 'sweetspot':
      return buildIntervalBlocks({
        warmupDur: 10, warmupZone: 'Z2', cooldownDur: 5, cooldownZone: 'Z1',
        workDur: 15, workZone: 'Z4', workIfKey: 'SS', recoveryDur: 5, recoveryZone: 'Z2',
      }, targetTSS, maxDur, zones);
    case 'threshold':
      return buildIntervalBlocks({
        warmupDur: 12, warmupZone: 'Z2', cooldownDur: 8, cooldownZone: 'Z1',
        workDur: 12, workZone: 'Z4', workIfKey: 'Z4', recoveryDur: 5, recoveryZone: 'Z2',
      }, targetTSS, maxDur, zones);
    case 'vo2max':
      return buildIntervalBlocks({
        warmupDur: 12, warmupZone: 'Z2', cooldownDur: 8, cooldownZone: 'Z1',
        workDur: 4, workZone: 'Z5', workIfKey: 'Z5', recoveryDur: 4, recoveryZone: 'Z1',
      }, targetTSS, maxDur, zones);
    case 'opener': {
      // C8b: vaste vorm, geen TSS-doel. 30-45 min: Z2, 3x 1 min op
      // wedstrijdintensiteit met 3 min rustig, 8 min uitrijden.
      const warm = Math.max(10, Math.min(maxDur, 45) - 20);
      return buildIntervalBlocks({
        warmupDur: warm, warmupZone: 'Z2', cooldownDur: 8, cooldownZone: 'Z1',
        workDur: 1, workZone: 'Z5', workIfKey: 'Z5', recoveryDur: 3, recoveryZone: 'Z1',
        structuur: 'Opbouwen naar wedstrijdintensiteit, de laatste 10 s aanzetten; niet tot het gaatje',
      }, 1e6, warm + 8 + 12, zones);
    }
    // ── EP4: sessiesleutels uit engine EVENT_PROFILES (hit_types) ──
    // Canon "Specificiteit per eventtype". TSS rekent de werkherhaling op Z5
    // (anaeroob) of op de gemiddelde intensiteit (40/20 ~ drempel), omdat
    // ZONE_IF geen zone boven Z5 kent.
    case 'anaerobic':
      return buildIntervalBlocks({
        warmupDur: 15, warmupZone: 'Z2', cooldownDur: 10, cooldownZone: 'Z1',
        workDur: 1, workZone: 'Z5', workIfKey: 'Z5', recoveryDur: 5, recoveryZone: 'Z1',
        wattRange: maximalWattRange(zones), structuur: '30 s tot 2 min maximaal, afwisselend vanuit een staande start',
      }, targetTSS, maxDur, zones);
    case 'over_under':
      return buildIntervalBlocks({
        warmupDur: 12, warmupZone: 'Z2', cooldownDur: 8, cooldownZone: 'Z1',
        workDur: 2, workZone: 'Z5', workIfKey: 'Z5', recoveryDur: 3, recoveryZone: 'Z4',
        structuur: '2 min boven de drempel, direct 3 min net onder de drempel, zonder rust',
      }, targetTSS, maxDur, zones);
    case 'surges': {
      const blocks = buildIntervalBlocks({
        warmupDur: 15, warmupZone: 'Z2', cooldownDur: 10, cooldownZone: 'Z1',
        workDur: 5, workZone: 'Z5', workIfKey: 'Z4', recoveryDur: 5, recoveryZone: 'Z2',
        wattRange: maximalWattRange(zones), structuur: '5x 40 s hard / 20 s rustig (of 30/30)',
      }, targetTSS, maxDur - 1, zones);
      const [mn, mx] = maximalWattRange(zones);
      blocks.splice(2, 0, { type: 'work', zone: 'Z5', duration: 1, wattMin: mn, wattMax: mx,
        structuur: 'Slotsprint 10-15 s op vermoeide benen, daarna rustig' });
      return blocks;
    }
    case 'tempo_blocks':
      return buildIntervalBlocks({
        warmupDur: 10, warmupZone: 'Z2', cooldownDur: 5, cooldownZone: 'Z1',
        workDur: 20, workZone: 'Z3', workIfKey: 'Z3', recoveryDur: 5, recoveryZone: 'Z2',
      }, targetTSS, maxDur, zones);
    case 'race_sim':
      return buildIntervalBlocks({
        warmupDur: 15, warmupZone: 'Z2', cooldownDur: 10, cooldownZone: 'Z1',
        workDur: 12, workZone: 'Z4', workIfKey: 'SS', recoveryDur: 8, recoveryZone: 'Z2',
        structuur: 'Klimblok op doelvermogen; oefen de fueling van de wedstrijddag',
      }, targetTSS, maxDur, zones);
    // TT-piek (besluit Pieter 2026-12-18). Canon "Specificiteit per
    // eventtype": racetempo op tijdritvermogen (Stepto 1999: blokken van
    // 4-8 min rond tijdritintensiteit) en VO2max als 30/15 (Rønnestad 2015:
    // series van 13x 30 s / 15 s, 3 min rust ertussen). 30/15 rekent TSS op
    // de gemiddelde intensiteit (~drempel); het wattdoel van de harde 30 s is Z5.
    case 'race_pace':
      return buildIntervalBlocks({
        warmupDur: 15, warmupZone: 'Z2', cooldownDur: 10, cooldownZone: 'Z1',
        workDur: 8, workZone: 'Z4', workIfKey: 'Z4', recoveryDur: 4, recoveryZone: 'Z2',
        structuur: 'Op tijdritvermogen, in tijdritpositie en op racecadans',
      }, targetTSS, maxDur, zones);
    case 'vo2max_30_15':
      return buildIntervalBlocks({
        warmupDur: 15, warmupZone: 'Z2', cooldownDur: 10, cooldownZone: 'Z1',
        workDur: 10, workZone: 'Z5', workIfKey: 'Z4', recoveryDur: 3, recoveryZone: 'Z1',
        wattRange: zones.Z5, structuur: 'Serie van 13x 30 s hard / 15 s rustig trappen',
      }, targetTSS, maxDur, zones);
    case 'long_tempo':
      return buildLongTempoBlocks(targetTSS, maxDur, zones);
    default:
      return buildEnduranceBlocks(targetTSS, maxDur, zones);
  }
}

// WB1: bouwt de fietsblokken van één workout uit de bibliotheek
// (docs/canon/workouts/fiets.json, getoetst door canonRegister.js). Hergebruikt
// de bouwers hierboven, zodat een workout die een switch-format één op één
// beschrijft bit-gelijke blokken oplevert (test/workoutbibliotheek.unit.test.js).
// Sinds WB2 kiest selectWorkout het format en is de switch de terugval.
function buildBlocksFromWorkout(workout, targetTSS, maxDur, zones) {
  const s = workout.structuur;
  if (s.bouwer === 'herstel') {
    const z = s.werk.zone, ifv = ZONE_IF[z];
    const dur = Math.min(maxDur, Math.max(s.werk.min_duur_min, Math.round(targetTSS / (ifv * ifv * 100) * 60)));
    return [{ type: 'work', zone: z, duration: dur, wattMin: zones[z][0], wattMax: zones[z][1] }];
  }
  if (s.bouwer === 'duur' || s.bouwer === 'lange_tempo') {
    const wu = s.warmup, z = s.werk.zone, ifv = ZONE_IF[z];
    const remainTSS = Math.max(0, targetTSS - blockTSS(wu.duur_min, wu.zone));
    const workDur = Math.min(Math.max(s.werk.min_duur_min, Math.round(remainTSS / (ifv * ifv * 100) * 60)), maxDur - wu.duur_min);
    const blocks = [
      { type: 'warmup', zone: wu.zone, duration: wu.duur_min, wattMin: zones[wu.zone][0], wattMax: zones[wu.zone][1] },
      { type: 'work',   zone: z,       duration: workDur,     wattMin: zones[z][0],       wattMax: zones[z][1] },
    ];
    if (s.bouwer === 'duur') return blocks;
    const t = s.staart;
    const tail = t.herhalingen * (t.werk.duur_min + t.herstel.duur_min);
    if (workDur < tail + t.min_z2_ervoor_min) return blocks;
    const work = {
      type: 'work', zone: t.werk.zone, duration: t.werk.duur_min,
      wattMin: zones[t.werk.zone][0], wattMax: zones[t.werk.zone][1],
      herhalingen: t.herhalingen,
      herstelBlok: { duration: t.herstel.duur_min, zone: t.herstel.zone, wattMin: zones[t.herstel.zone][0], wattMax: zones[t.herstel.zone][1] },
      _tssZone: t.werk.tss_zone,
    };
    if (t.werk.tekst) work.structuur = t.werk.tekst;
    return [blocks[0], { ...blocks[1], duration: workDur - tail }, work];
  }
  if (s.bouwer === 'opener') {
    // C8b: vast aantal herhalingen; de warming-up vult tot totaal_max_min.
    const w = s.werk;
    const fixed = s.cooldown.duur_min + w.herhalingen * (w.duur_min + s.herstel.duur_min);
    const warm = Math.max(s.warmup.min_duur_min, Math.min(maxDur, s.totaal_max_min) - fixed);
    const cfg = {
      warmupDur: warm, warmupZone: s.warmup.zone, cooldownDur: s.cooldown.duur_min, cooldownZone: s.cooldown.zone,
      workDur: w.duur_min, workZone: w.zone, workIfKey: w.tss_zone, recoveryDur: s.herstel.duur_min, recoveryZone: s.herstel.zone,
    };
    if (w.tekst) cfg.structuur = w.tekst;
    return buildIntervalBlocks(cfg, 1e6, warm + fixed, zones);
  }
  // interval
  const w = s.werk;
  const cfg = {
    warmupDur: s.warmup.duur_min, warmupZone: s.warmup.zone,
    cooldownDur: s.cooldown.duur_min, cooldownZone: s.cooldown.zone,
    workDur: w.duur_min, workZone: w.zone, workIfKey: w.tss_zone,
    recoveryDur: s.herstel.duur_min, recoveryZone: s.herstel.zone,
  };
  const sc = workout.schaal;
  if (sc && sc.knop === 'herhalingen') {
    if (sc.min > 1) cfg.minReps = sc.min;
    if (sc.max != null) cfg.maxReps = sc.max;
  }
  if (w.watt === 'maximaal') cfg.wattRange = maximalWattRange(zones);
  else if (w.watt) cfg.wattRange = zones[w.watt];
  if (w.tekst) cfg.structuur = w.tekst;
  if (!s.slotsprint) return buildIntervalBlocks(cfg, targetTSS, maxDur, zones);
  const blocks = buildIntervalBlocks(cfg, targetTSS, maxDur - s.slotsprint.duur_min, zones);
  const [mn, mx] = maximalWattRange(zones);
  const sprint = { type: 'work', zone: 'Z5', duration: s.slotsprint.duur_min, wattMin: mn, wattMax: mx };
  if (s.slotsprint.tekst) sprint.structuur = s.slotsprint.tekst;
  blocks.splice(2, 0, sprint);
  return blocks;
}

// ─── WB2: formatkeuze uit de workoutbibliotheek ──────────────────────────────
// Voorstel /mnt/project-files/voorstellen/trainingsbibliotheek.md, §4. Engine en
// solveWeek bepalen zoals voorheen het sessietype, de doel-TSS en het slot; deze
// laag kiest alleen welk format uit docs/canon/workouts/<sport>.json die sessie
// invult. Deterministisch, geen AI. Past niets, dan bouwt de switch de sessie
// zoals voorheen en meldt solveWeek library_no_fit met de reden.
const WORKOUT_LIBRARY = Object.freeze({
  fiets: require('./docs/canon/workouts/fiets.json').workouts.filter(w => w.status === 'actief'),
  loop: require('./docs/canon/workouts/lopen.json').workouts.filter(w => w.status === 'actief'),
});

// WB4: progressie per sport. Een loopniveau stijgt niet door een gehaalde
// fietssessie en andersom (keuze: de overdracht tussen fietsen en lopen is
// beperkt, en de mechanische belasting van lopen is anders). Fiets houdt de
// kale systeemnaam, zodat bestaande logregels geldig blijven.
const progressionKey = (sport, systeem) => (sport === 'loop' ? 'loop_' + systeem : systeem);
const progressionSystem = key => String(key).replace(/^loop_/, '');

// Startniveau zolang er geen uitvoering is in een energiesysteem: het
// engine-niveau van de week (mesocycle.level, CTL tegen LEVEL_CTL_BOUNDS)
// vertaald naar workoutniveau 1-10. Coachingkeuze, geen bron. Daarna komt het
// niveau uit computeProgressionLevels (WB2a, canon:PER-28).
const START_WORKOUT_LEVEL = Object.freeze({ novice: 3, intermediate: 5, advanced: 7, elite: 8 });
const DEFAULT_WORKOUT_LEVEL = START_WORKOUT_LEVEL.intermediate;
const MIN_WORKOUT_LEVEL = 1;
const MAX_WORKOUT_LEVEL = 10;
// Besluit Pieter 2026-12-20: harde sessies standaard buiten, per sessie de
// keuze "ik doe het binnen" (WB5). Binnen kiest de selectie eerst uit de
// formats die alleen binnen kunnen (30/15, korte over-unders).
const DEFAULT_WORKOUT_ENVIRONMENT = 'buiten';
const WORKOUT_ENVIRONMENTS = Object.freeze(['buiten', 'binnen']);
const indoorOnly = w => Array.isArray(w.omgeving) && !w.omgeving.includes('buiten');
// Sessietypes waar de omgeving het format verandert: er is minstens één
// format dat alleen binnen kan. Alleen daar biedt Week en de coach de keuze.
function workoutEnvironmentApplies(sport, sessionType) {
  return (WORKOUT_LIBRARY[sport] || []).some(w => w.sessietype === sessionType && indoorOnly(w));
}

// Kortste sessie die het format nog als zichzelf bouwt (schaal.min herhalingen
// of de minimale werkduur). Een korter slot past niet.
function workoutMinDuration(w) {
  const s = w.structuur;
  if (s.bouwer === 'herstel') return s.werk.min_duur_min;
  if (s.bouwer === 'duur' || s.bouwer === 'lange_tempo') return s.warmup.duur_min + s.werk.min_duur_min;
  if (s.bouwer === 'opener') return s.warmup.min_duur_min + s.cooldown.duur_min + s.werk.herhalingen * (s.werk.duur_min + s.herstel.duur_min);
  const reps = (w.schaal && w.schaal.min) || 1;
  return s.warmup.duur_min + s.cooldown.duur_min + reps * (s.werk.duur_min + s.herstel.duur_min)
    + (s.slotsprint ? s.slotsprint.duur_min : 0);
}

// WB3: hoeveel een format met vaste herhalingen boven de doel-TSS van de dag
// mag uitkomen voordat de selectie een lager niveau kiest. Keuze, geen bron:
// de afronding van één herhaling in de vrije schaal gaf al zo'n marge.
const WORKOUT_TSS_TOLERANCE = 0.10;
// Hoogste niveau op of onder max in een lijst, met alle formats op dat niveau.
function nearLevelOf(list, max) {
  const below = list.filter(w => w.niveau <= max);
  const lvl = Math.max(...below.map(w => w.niveau));
  return below.filter(w => w.niveau === lvl);
}

const inList = (val, list) => list === 'alle' || (Array.isArray(list) && list.includes(val));
const clampLevel = n => Math.max(MIN_WORKOUT_LEVEL, Math.min(MAX_WORKOUT_LEVEL, n));

// ctx: { phase, profile, maxZone, maxDur, targetTSS, zones, level, environment,
// progression? (uitvoer computeProgressionLevels), lighter? (bool, vandaag
// lage readiness), library? (alleen tests) }.
// Geeft { workout, doelniveau } of { workout: null, reason }.
function selectWorkout(sport, sessionType, ctx) {
  let cands = (ctx.library || WORKOUT_LIBRARY[sport] || []).filter(w => w.sessietype === sessionType);
  if (!cands.length) return { workout: null, reason: 'geen format voor dit sessietype' };
  const steps = [
    ['fase of profiel', w => inList(ctx.phase, w.fasen) && inList(ctx.profile || 'geen', w.profielen)],
    ['omgeving', w => w.omgeving.includes(ctx.environment || DEFAULT_WORKOUT_ENVIRONMENT)],
  ];
  for (const [reason, keep] of steps) {
    cands = cands.filter(keep);
    if (!cands.length) return { workout: null, reason };
  }
  // WB5: binnen gekozen, dan de formats die alleen binnen kunnen, zolang er
  // één onder het dagplafond en in het slot past. Die keuze gaat voor de
  // familie van het blok: de atleet wisselt bewust van omgeving.
  if (ctx.environment === 'binnen') {
    const indoor = cands.filter(indoorOnly);
    if (indoor.some(w => w.min_plafond <= ctx.maxZone && workoutMinDuration(w) <= ctx.maxDur)) cands = indoor;
  }
  // WB2a: niveau per energiesysteem uit de uitvoering; zonder uitvoering in
  // dit systeem het startniveau. Bij lage readiness vandaag één lager.
  const prog = (ctx.progression || {})[progressionKey(sport, cands[0].energiesysteem)] || null;
  const base = prog ? prog.niveau : (START_WORKOUT_LEVEL[ctx.level] || DEFAULT_WORKOUT_LEVEL);
  const target = clampLevel(base - (ctx.lighter ? 1 : 0));
  // Op of net onder het doelniveau; ligt alles erboven, dan het laagste.
  const nearLevel = list => {
    const below = list.filter(w => w.niveau <= target);
    const lvl = below.length ? Math.max(...below.map(w => w.niveau)) : Math.min(...list.map(w => w.niveau));
    return list.filter(w => w.niveau === lvl);
  };
  // Familie van het blok (besluit Pieter 2026-12-20: één familie per blok).
  // Met uitvoering: de familie van de laatste sessie in dit systeem, tenzij
  // die twee keer op rij niet gehaald is. Zonder: alleen uit wat binnen een
  // blok vastligt (sessietype, fase, profiel, omgeving, niveau), niet uit slot
  // of doel-TSS, zodat dezelfde familie de hele blok terugkomt.
  const avoid = prog && prog.mijdFamilie;
  const open = cands.filter(w => w.familie !== avoid);
  const famPool = open.length ? open : cands;
  const family = prog && prog.familie && prog.familie !== avoid && famPool.some(w => w.familie === prog.familie)
    ? prog.familie
    : nearLevel(famPool).map(w => w.familie).sort()[0];
  for (const [reason, keep] of [
    ['dagplafond', w => w.min_plafond <= ctx.maxZone],
    ['slotduur', w => workoutMinDuration(w) <= ctx.maxDur],
  ]) {
    cands = cands.filter(keep);
    if (!cands.length) return { workout: null, reason };
  }
  // Deels gehaald: hetzelfde format nog een keer, als het past.
  const again = prog && prog.herhaal && !ctx.lighter ? cands.find(w => w.id === prog.herhaal) : null;
  if (again) return { workout: again, doelniveau: target };
  const inFamily = cands.filter(w => w.familie === family);
  const famCands = inFamily.length ? inFamily : cands;
  const tssOf = sport === 'loop'
    ? w => calcRunSessionTSS(buildRunBlocksFromWorkout(w, ctx.targetTSS, ctx.maxDur, ctx.zones))
    : w => calcSessionTSS(buildBlocksFromWorkout(w, ctx.targetTSS, ctx.maxDur, ctx.zones));
  const byDev = list => list
    .map(w => ({ w, d: Math.abs(tssOf(w) - ctx.targetTSS) }))
    .sort((a, b) => a.d - b.d || a.w.id.localeCompare(b.w.id))[0].w;
  // WB3: formats met een vast aantal herhalingen kunnen de doel-TSS van de
  // dag niet volgen. Het weekdoel van de engine gaat voor: past het format op
  // niveau niet binnen de doel-TSS plus WORKOUT_TSS_TOLERANCE, dan het hoogste
  // lagere niveau dat wel past; past niets, dan bouwt de switch de sessie op
  // de doel-TSS (library_no_fit, reden doel-TSS), zoals vóór de bibliotheek.
  const atLevel = nearLevel(famCands);
  // Formats met vrije schaal (duur, of herhalingen zonder max) volgen de
  // doel-TSS zelf en vallen nooit af op de tolerantie.
  const cap = ctx.targetTSS * (1 + WORKOUT_TSS_TOLERANCE);
  const fits = w => !(w.schaal && w.schaal.knop === 'herhalingen' && w.schaal.max != null) || tssOf(w) <= cap;
  if (atLevel.some(fits)) return { workout: byDev(atLevel.filter(fits)), doelniveau: target };
  const fitting = famCands.filter(w => w.niveau <= atLevel[0].niveau && fits(w));
  if (fitting.length) return { workout: byDev(nearLevelOf(fitting, atLevel[0].niveau)), doelniveau: target };
  return { workout: null, reason: 'doel-TSS' };
}

// WB5: omgeving van een dag en modaliteit uit users.workout_environment
// ({ 'YYYY-MM-DD': { cycling: 'binnen' } }); niets opgeslagen = buiten.
function environmentFor(store, date, modality) {
  const v = store && store[date] && store[date][modality];
  return WORKOUT_ENVIRONMENTS.includes(v) ? v : DEFAULT_WORKOUT_ENVIRONMENT;
}

// WB5: zelfde fietssessie, format opnieuw gekozen voor een andere omgeving.
// Gebruikt de selectie die solveWeek op de sessie zette; zonder die selectie
// (sessie van vóór WB5) null, dan volgt het nieuwe format bij de volgende
// planning. Herkomst, tijd en coachgegevens blijven staan.
// ctx: { ftp, progression }.
function rebuildForEnvironment(session, environment, ctx = {}) {
  if (!session || !session.selectie || !WORKOUT_ENVIRONMENTS.includes(environment)) return null;
  if (sessionModality(session) !== 'cycling' || !session.sessionType) return null;
  const sel = session.selectie;
  const pick = selectWorkout('fiets', session.sessionType, {
    ...sel, zones: zoneWatts(ctx.ftp), progression: ctx.progression || null, environment,
  });
  const built = buildSession(session.date, session.sessionType, sel.targetTSS, sel.maxDur, ctx.ftp,
    pick.workout, pick.workout ? pick.doelniveau : null);
  const out = { ...session, ...built, omgeving: environment, selectie: sel };
  if (!pick.workout) delete out.workout;
  // De bouwer zet source 'planner'; een coachsessie blijft een coachsessie.
  if (session.source !== undefined) out.source = session.source;
  return out;
}

// ─── WB2a: uitvoering en progressie (canon:PER-28) ───────────────────────────
// Voorstel trainingsbibliotheek §5. Puur en deterministisch: de server levert
// de stream en de sessie, deze laag oordeelt. scoreEnduranceSession blijft
// voor de completionScore; die kijkt naar de hele rit en is te grof om een
// herhaling te beoordelen.

const ZONE_RANK = { Z1: 1, Z2: 2, Z3: 3, Z4: 4, Z5: 5, Z6: 6 };

// Doelbereik per herhaling in de eenheid van de stream: watt (fiets) of m/s
// (lopen, uit paceMinSec/paceMaxSec in s/km; sneller tempo = hogere snelheid).
// Samengestelde blokken (structuurtekst, zoals 30/15 of 40/20) krijgen de
// ondergrens van hun belastingszone en geen bovengrens: het blokgemiddelde
// ligt per definitie onder het doel van het harde deel.
function repTarget(block, zones) {
  if (block.paceMinSec !== undefined || block.paceMaxSec !== undefined) {
    const lo = block.paceMaxSec > 0 ? 1000 / block.paceMaxSec : 0;
    const hi = block.paceMinSec > 0 ? 1000 / block.paceMinSec : null;
    return lo > 0 ? [lo, hi] : null;
  }
  if (block.structuur && block._tssZone && zones && zones[block._tssZone] && zones[block._tssZone][0] != null) {
    return [zones[block._tssZone][0], null];
  }
  return block.wattMin > 0 ? [block.wattMin, block.wattMax != null ? block.wattMax : null] : null;
}

// Herhalingen uit de geplande blokken: werkblokken vanaf Z3; Z1/Z2-werk
// (duurrit, herstelrit) heeft geen herhalingen en wordt op duur beoordeeld.
function plannedReps(planned, zones) {
  const groups = [];
  for (const b of planned.blokken || []) {
    // Op gevoel (canon:LOP-18): geen tempodoel, dus beoordeeld op duur.
    if (b.type !== 'work' || b.opGevoel || (ZONE_RANK[b.zone] || 0) < 3 || !(b.duration > 0)) continue;
    groups.push({ sec: Math.round(b.duration * 60), n: b.herhalingen || 1, target: repTarget(b, zones), zone: b.zone });
  }
  return groups;
}

// Stream naar 1 Hz. Gaten tot 10 s (bemonsterde cache) vullen met de vorige
// waarde; langere gaten (pauze) tellen als 0.
const STREAM_FILL_MAX_SEC = 10;
function toPerSecond(samples) {
  const pts = (samples || []).filter(p => Number.isFinite(p.t) && Number.isFinite(p.v)).sort((a, b) => a.t - b.t);
  if (!pts.length) return null;
  const t0 = pts[0].t, len = Math.round(pts[pts.length - 1].t - t0) + 1;
  const out = new Float64Array(len);
  for (let i = 0; i < pts.length; i++) {
    const a = Math.round(pts[i].t - t0);
    out[a] = pts[i].v;
    const next = i + 1 < pts.length ? Math.round(pts[i + 1].t - t0) : a + 1;
    if (next - a <= STREAM_FILL_MAX_SEC) for (let k = a + 1; k < next; k++) out[k] = pts[i].v;
  }
  return out;
}

// planned: sessie met blokken. samples: [{ t (s), v (watt of m/s) }] of null.
// opts: { zones (zoneWatts(ftp), fiets), movingMin, fallbackScore
// (completionScore uit scoreEnduranceSession) }.
// Geeft { uitkomst: 'gehaald'|'deels'|'niet', bron: 'stream'|'duur'|'score',
// gehaald, totaal, herhalingen: [{ doel, gemiddeld, status }] }.
function scoreWorkoutExecution(planned, samples, opts = {}) {
  const groups = plannedReps(planned, opts.zones);
  const verdict = frac => (frac >= EXEC_COMPLETE_FRAC ? 'gehaald' : frac >= EXEC_PARTIAL_FRAC ? 'deels' : 'niet');
  if (!groups.length) {
    // Duur en herstel: alleen de duur telt, met of zonder stream.
    const plannedMin = planned.duration || 0;
    const ratio = plannedMin > 0 ? (opts.movingMin || 0) / plannedMin : 0;
    return { uitkomst: verdict(ratio), bron: 'duur', gehaald: null, totaal: null, herhalingen: [] };
  }
  const series = groups.every(g => g.target) ? toPerSecond(samples) : null;
  if (!series) {
    // Zonder stream (of zonder wattdoel) kan een intervalsessie het niveau
    // nooit opdrijven: hooguit deels.
    const sc = opts.fallbackScore;
    return { uitkomst: Number.isFinite(sc) && sc >= 4 ? 'deels' : 'niet', bron: 'score', gehaald: null, totaal: null, herhalingen: [] };
  }
  const prefix = new Float64Array(series.length + 1);
  for (let i = 0; i < series.length; i++) prefix[i + 1] = prefix[i] + series[i];
  const used = new Uint8Array(series.length);
  const usedPrefix = () => { const u = new Int32Array(used.length + 1); for (let i = 0; i < used.length; i++) u[i + 1] = u[i] + used[i]; return u; };
  const reps = [];
  // Langste herhalingen eerst, zodat korte herhalingen geen stuk uit een lang
  // blok halen. Per herhaling het beste vrije venster van de geplande duur.
  for (const g of groups.slice().sort((a, b) => b.sec - a.sec)) {
    for (let r = 0; r < g.n; r++) {
      const u = usedPrefix();
      let best = -1, bestMean = -Infinity;
      for (let s = 0; s + g.sec <= series.length; s++) {
        if (u[s + g.sec] - u[s] > 0) continue;
        const m = (prefix[s + g.sec] - prefix[s]) / g.sec;
        if (m > bestMean) { bestMean = m; best = s; }
      }
      const [lo, hi] = g.target;
      if (best < 0) { reps.push({ doel: g.target, gemiddeld: null, status: 'niet_gestart' }); continue; }
      used.fill(1, best, best + g.sec);
      const mean = Math.round(bestMean * 100) / 100;
      const status = bestMean >= lo * (1 - EXEC_REP_TOLERANCE)
        ? (hi != null && bestMean > hi * (1 + EXEC_REP_TOLERANCE) ? 'boven' : 'binnen')
        : 'onder';
      reps.push({ doel: g.target, gemiddeld: mean, status });
    }
  }
  const totaal = reps.length;
  const ok = reps.filter(r => r.status === 'binnen' || r.status === 'boven').length;
  const allStarted = reps.every(r => r.status !== 'niet_gestart');
  let uitkomst = verdict(ok / totaal);
  if (uitkomst === 'gehaald' && !allStarted) uitkomst = 'deels';
  return { uitkomst, bron: 'stream', gehaald: ok, totaal, herhalingen: reps };
}

// Eén stap van de niveautabel (voorstel §5). entry: { niveau (van de
// workout), systeem, uitkomst, rpe? }.
function progressionStep(current, entry) {
  if (entry.houd) return current; // korte prikkel in een herstelweek: houdt het niveau vast (canon:PER-05)
  if (entry.uitkomst === 'niet') return clampLevel(current - 1);
  if (entry.uitkomst !== 'gehaald') return current;
  const expected = EXPECTED_RPE[progressionSystem(entry.systeem)];
  const hard = Number.isFinite(entry.rpe) && expected != null && entry.rpe > expected + RPE_HIGH_MARGIN;
  if (hard) return current;
  if (entry.niveau > current) return clampLevel(entry.niveau);
  if (entry.niveau === current) return clampLevel(current + 1);
  return current;
}

// Detraining: na PROGRESSION_DETRAIN_DAYS zonder sessie in een systeem 1
// niveau omlaag per volgende PROGRESSION_DETRAIN_DAYS.
function detrain(level, gapDays) {
  if (!(gapDays > PROGRESSION_DETRAIN_DAYS)) return level;
  return clampLevel(level - Math.ceil((gapDays - PROGRESSION_DETRAIN_DAYS) / PROGRESSION_DETRAIN_DAYS));
}

// log: [{ datum, workoutId, familie, systeem, niveau, basis (doelniveau bij
// het plannen), uitkomst, rpe? }]. Herrekent alles vanaf het begin, zodat een
// RPE die later binnenkomt de keten eerlijk bijstelt.
// Geeft per systeem { niveau, laatst, bron, familie, herhaal, mijdFamilie }.
function computeProgressionLevels(log, today) {
  const bySystem = {};
  for (const e of (log || []).filter(x => x && x.systeem && x.datum && x.uitkomst)) {
    (bySystem[e.systeem] = bySystem[e.systeem] || []).push(e);
  }
  const out = {};
  for (const [systeem, entries] of Object.entries(bySystem)) {
    entries.sort((a, b) => a.datum.localeCompare(b.datum) || String(a.workoutId).localeCompare(String(b.workoutId)));
    let level = clampLevel(Number.isFinite(entries[0].basis) ? entries[0].basis : DEFAULT_WORKOUT_LEVEL);
    let last = null;
    for (const e of entries) {
      if (last) level = detrain(level, daysBetweenUTC(last, e.datum));
      level = progressionStep(level, e);
      last = e.datum;
    }
    if (today && today > last) level = detrain(level, daysBetweenUTC(last, today));
    const scored = entries.filter(e => !e.houd);
    const lastE = scored[scored.length - 1] || entries[entries.length - 1], prevE = scored[scored.length - 2];
    out[systeem] = {
      niveau: level,
      laatst: last,
      bron: 'uitvoering',
      familie: lastE.familie || null,
      herhaal: lastE.uitkomst === 'deels' ? lastE.workoutId : null,
      mijdFamilie: lastE.uitkomst === 'niet' && prevE && prevE.uitkomst === 'niet' && prevE.familie === lastE.familie
        ? lastE.familie : null,
    };
  }
  return out;
}

// Logregel uit een uitgevoerde plannersessie, of null als die niet meetelt
// (geen workout, geen oordeel, gemist).
function progressionEntry(date, session) {
  if (!session || session.missed || !session.workout || !session.execution) return null;
  const w = session.workout;
  if (!w.energiesysteem) return null;
  const rpe = Number.isFinite(session.rpe) ? session.rpe : (Number.isFinite(session.stravaRpe) ? session.stravaRpe : null);
  return {
    datum: date, workoutId: w.id, familie: w.familie, systeem: progressionKey(w.sport, w.energiesysteem), niveau: w.niveau,
    basis: Number.isFinite(w.doelniveau) ? w.doelniveau : w.niveau,
    uitkomst: session.execution.uitkomst, rpe, ...(session.recoveryHit ? { houd: true } : {}),
    activiteit: session.matchedActivityId != null ? String(session.matchedActivityId) : null,
  };
}

// Voegt de uitgevoerde sessies uit het weekplan samen met de bestaande log
// (sleutel datum + workout). Een regel uit het weekplan wint, want daar komt
// een latere RPE binnen; regels van verwijderde sessies blijven staan.
const PROGRESSION_LOG_MAX = 400;
function mergeProgressionLog(log, weekPlan) {
  const key = e => e.datum + '|' + e.workoutId;
  const map = new Map((log || []).map(e => [key(e), e]));
  for (const [date, sessions] of Object.entries(weekPlan || {})) {
    for (const s of sessions || []) {
      const e = progressionEntry(date, s);
      if (e) map.set(key(e), e);
    }
  }
  return [...map.values()].sort((a, b) => a.datum.localeCompare(b.datum) || String(a.workoutId).localeCompare(String(b.workoutId)))
    .slice(-PROGRESSION_LOG_MAX);
}

// ─── Loopblok-bouwers ────────────────────────────────────────────────────────
// Parallel aan de fietsbouwers hierboven, niet generaliseren: de eenheid (tempo
// i.p.v. watt) en de zonesemantiek (snelheidsratio i.p.v. vermogensratio) lopen
// uiteen, en gedeelde code zou dat verschil verhullen. runPaceZones levert de
// zones-tabel; velden heten paceMinSec/paceMaxSec i.p.v. wattMin/wattMax.

function buildRunRecoveryBlocks(targetTSS, maxDur, zones) {
  const ifv = RUN_ZONE_IF['Z1'];
  const dur = Math.min(maxDur, Math.max(20, Math.round(targetTSS / (ifv * ifv * 100) * 60)));
  return [{ type: 'work', zone: 'Z1', duration: dur, paceMinSec: zones.Z1[0], paceMaxSec: zones.Z1[1] }];
}

function buildRunEnduranceBlocks(targetTSS, maxDur, zones) {
  const warmup = 10;
  const remainTSS = Math.max(0, targetTSS - runBlockTSS(warmup, 'Z1'));
  const ifv = RUN_ZONE_IF['Z2'];
  const workDur = Math.min(Math.max(10, Math.round(remainTSS / (ifv * ifv * 100) * 60)), maxDur - warmup);
  return [
    { type: 'warmup',  zone: 'Z1', duration: warmup,   paceMinSec: zones.Z1[0], paceMaxSec: zones.Z1[1] },
    { type: 'work',    zone: 'Z2', duration: workDur,   paceMinSec: zones.Z2[0], paceMaxSec: zones.Z2[1] },
  ];
}

function buildRunIntervalBlocks(cfg, targetTSS, maxDur, zones) {
  const { warmupDur, warmupZone, cooldownDur, cooldownZone,
          workDur, workZone, workIfKey, recoveryDur, recoveryZone } = cfg;

  const fixedDur = warmupDur + cooldownDur;
  const fixedTSS = runBlockTSS(warmupDur, warmupZone) + runBlockTSS(cooldownDur, cooldownZone);
  const perRepTSS = runBlockTSS(workDur, workIfKey) + runBlockTSS(recoveryDur, recoveryZone);
  const perRepDur = workDur + recoveryDur;

  const nTarget = Math.max(1, Math.round((targetTSS - fixedTSS) / Math.max(perRepTSS, 0.1)));
  const nMax    = Math.max(1, Math.floor((maxDur - fixedDur) / perRepDur));
  // WB4: zoals buildIntervalBlocks begrenst een bibliotheekformat het aantal
  // herhalingen; zonder die velden (switch, WB1-formats) exact als voorheen.
  let n = Math.min(nTarget, nMax);
  if (cfg.maxReps != null) n = Math.min(n, cfg.maxReps);
  if (cfg.minReps != null) n = Math.max(n, Math.min(cfg.minReps, nMax));

  const paceKey = workIfKey;
  const work = {
    type: 'work', zone: workZone, duration: workDur,
    paceMinSec: zones[paceKey][0], paceMaxSec: zones[paceKey][1],
    herhalingen: n,
    herstelBlok: { duration: recoveryDur, zone: recoveryZone, paceMinSec: zones[recoveryZone][0], paceMaxSec: zones[recoveryZone][1] },
    _tssZone: workIfKey,
  };
  if (cfg.structuur) work.structuur = cfg.structuur; // EP4

  return [
    { type: 'warmup',   zone: warmupZone,   duration: warmupDur,   paceMinSec: zones[warmupZone][0],   paceMaxSec: zones[warmupZone][1] },
    work,
    { type: 'cooldown', zone: cooldownZone, duration: cooldownDur, paceMinSec: zones[cooldownZone][0], paceMaxSec: zones[cooldownZone][1] },
  ];
}

function buildRunSessionBlocks(sessionType, targetTSS, maxDur, zones) {
  switch (sessionType) {
    case 'recovery':   return buildRunRecoveryBlocks(targetTSS, maxDur, zones);
    case 'endurance':  return buildRunEnduranceBlocks(targetTSS, maxDur, zones);
    case 'tempo':
      return buildRunIntervalBlocks({
        warmupDur: 10, warmupZone: 'Z1', cooldownDur: 10, cooldownZone: 'Z1',
        workDur: 20, workZone: 'Z3', workIfKey: 'Z3', recoveryDur: 3, recoveryZone: 'Z1',
      }, targetTSS, maxDur, zones);
    case 'sweetspot':
      // Z3 IS het sweetspot-analoog bij lopen; geen aparte SS-zone zoals bij fietsen.
      return buildRunIntervalBlocks({
        warmupDur: 10, warmupZone: 'Z1', cooldownDur: 10, cooldownZone: 'Z1',
        workDur: 20, workZone: 'Z3', workIfKey: 'Z3', recoveryDur: 3, recoveryZone: 'Z1',
      }, targetTSS, maxDur, zones);
    case 'threshold':
      // Daniels cruise intervals, 5-15 min werkblokken.
      return buildRunIntervalBlocks({
        warmupDur: 12, warmupZone: 'Z1', cooldownDur: 10, cooldownZone: 'Z1',
        workDur: 10, workZone: 'Z4', workIfKey: 'Z4', recoveryDur: 2, recoveryZone: 'Z1',
      }, targetTSS, maxDur, zones);
    case 'vo2max':
      // Daniels I, 3-5 min werkblokken.
      return buildRunIntervalBlocks({
        warmupDur: 15, warmupZone: 'Z1', cooldownDur: 10, cooldownZone: 'Z1',
        workDur: 4, workZone: 'Z5', workIfKey: 'Z5', recoveryDur: 3, recoveryZone: 'Z1',
      }, targetTSS, maxDur, zones);
    case 'repetition':
      // Daniels R, kortdurend.
      return buildRunIntervalBlocks({
        warmupDur: 15, warmupZone: 'Z1', cooldownDur: 10, cooldownZone: 'Z1',
        workDur: 1, workZone: 'Z6', workIfKey: 'Z6', recoveryDur: 3, recoveryZone: 'Z1',
      }, targetTSS, maxDur, zones);
    // ── EP4: sessiesleutels uit engine EVENT_PROFILES (lopen) ──
    case 'critical_speed':
      // Canon "Critical speed en D'": net boven de drempel, onderkant van Z5.
      return buildRunIntervalBlocks({
        warmupDur: 15, warmupZone: 'Z1', cooldownDur: 10, cooldownZone: 'Z1',
        workDur: 5, workZone: 'Z5', workIfKey: 'Z5', recoveryDur: 2, recoveryZone: 'Z1',
        structuur: 'Rond critical speed: de onderkant van dit tempobereik',
      }, targetTSS, maxDur, zones);
    case 'tempo_blocks':
      return buildRunIntervalBlocks({
        warmupDur: 10, warmupZone: 'Z1', cooldownDur: 10, cooldownZone: 'Z1',
        workDur: 20, workZone: 'Z3', workIfKey: 'Z3', recoveryDur: 3, recoveryZone: 'Z1',
      }, targetTSS, maxDur, zones);
    case 'race_sim':
      return buildRunIntervalBlocks({
        warmupDur: 10, warmupZone: 'Z1', cooldownDur: 10, cooldownZone: 'Z1',
        workDur: 15, workZone: 'Z3', workIfKey: 'Z3', recoveryDur: 3, recoveryZone: 'Z1',
        structuur: 'Racetempo; oefen de fueling van de wedstrijddag',
      }, targetTSS, maxDur, zones);
    case 'opener': {
      // C8b: 25-30 min rustig met 4 versnellingen, 5 min uitlopen.
      const warm = Math.max(8, Math.min(maxDur, 30) - 17);
      return buildRunIntervalBlocks({
        warmupDur: warm, warmupZone: 'Z1', cooldownDur: 5, cooldownZone: 'Z1',
        workDur: 1, workZone: 'Z5', workIfKey: 'Z5', recoveryDur: 2, recoveryZone: 'Z1',
        structuur: '20-30 s versnellen tot wedstrijdtempo, daarna rustig dribbelen',
      }, 1e6, warm + 5 + 12, zones);
    }
    default:
      return buildRunEnduranceBlocks(targetTSS, maxDur, zones);
  }
}

// WB4: loopblokken van één workout uit docs/canon/workouts/lopen.json. Zelfde
// schema als de fiets, maar met de loopbouwers (tempo i.p.v. watt), zodat een
// WB1-format bit-gelijk is aan buildRunSessionBlocks (pariteitstest).
function buildRunBlocksFromWorkout(workout, targetTSS, maxDur, zones) {
  const s = workout.structuur;
  const pace = (z, extra = {}) => ({ ...extra, paceMinSec: zones[z][0], paceMaxSec: zones[z][1] });
  if (s.bouwer === 'herstel') {
    const z = s.werk.zone, ifv = RUN_ZONE_IF[z];
    const dur = Math.min(maxDur, Math.max(s.werk.min_duur_min, Math.round(targetTSS / (ifv * ifv * 100) * 60)));
    return [pace(z, { type: 'work', zone: z, duration: dur })];
  }
  if (s.bouwer === 'duur') {
    const wu = s.warmup, z = s.werk.zone, ifv = RUN_ZONE_IF[z];
    const remainTSS = Math.max(0, targetTSS - runBlockTSS(wu.duur_min, wu.zone));
    const workDur = Math.min(Math.max(s.werk.min_duur_min, Math.round(remainTSS / (ifv * ifv * 100) * 60)), maxDur - wu.duur_min);
    return [
      pace(wu.zone, { type: 'warmup', zone: wu.zone, duration: wu.duur_min }),
      pace(z, { type: 'work', zone: z, duration: workDur }),
    ];
  }
  const w = s.werk;
  const cfg = {
    cooldownDur: s.cooldown.duur_min, cooldownZone: s.cooldown.zone,
    workDur: w.duur_min, workZone: w.zone, workIfKey: w.tss_zone,
    recoveryDur: s.herstel.duur_min, recoveryZone: s.herstel.zone,
  };
  if (w.tekst) cfg.structuur = w.tekst;
  if (s.bouwer === 'opener') {
    const fixed = s.cooldown.duur_min + w.herhalingen * (w.duur_min + s.herstel.duur_min);
    const warm = Math.max(s.warmup.min_duur_min, Math.min(maxDur, s.totaal_max_min) - fixed);
    return buildRunIntervalBlocks({ ...cfg, warmupDur: warm, warmupZone: s.warmup.zone }, 1e6, warm + fixed, zones);
  }
  // interval
  cfg.warmupDur = s.warmup.duur_min; cfg.warmupZone = s.warmup.zone;
  const sc = workout.schaal;
  if (sc && sc.knop === 'herhalingen') {
    if (sc.min > 1) cfg.minReps = sc.min;
    if (sc.max != null) cfg.maxReps = sc.max;
  }
  return buildRunIntervalBlocks(cfg, targetTSS, maxDur, zones);
}

function sessionTitle(sessionType, blokken) {
  const w = blokken.find(b => b.type === 'work');
  const dur = calcSessionDuration(blokken);
  switch (sessionType) {
    case 'recovery':   return `Herstel Z1 ${dur}min`;
    case 'endurance':  return `Duur Z2 ${dur}min`;
    case 'tempo':      return w ? `Tempo Z3 ${w.herhalingen}×${w.duration}min` : `Tempo ${dur}min`;
    case 'sweetspot':  return w ? `Sweet Spot ${w.herhalingen}×${w.duration}min` : `Sweet Spot ${dur}min`;
    case 'threshold':  return w ? `Drempel Z4 ${w.herhalingen}×${w.duration}min` : `Drempel ${dur}min`;
    case 'vo2max':     return w ? `VO2max Z5 ${w.herhalingen}×${w.duration}min` : `VO2max ${dur}min`;
    case 'anaerobic':    return w ? `Maximaal ${w.herhalingen}×${w.duration}min + starts` : `Maximaal ${dur}min`;
    case 'over_under':   return w ? `Over-unders ${w.herhalingen}×(${w.duration}+${w.herstelBlok.duration})min` : `Over-unders ${dur}min`;
    case 'surges':       return w ? `Surges ${w.herhalingen}×${w.duration}min 40/20 + sprint` : `Surges ${dur}min`;
    case 'tempo_blocks': return w ? `Tempoblokken Z3 ${w.herhalingen}×${w.duration}min` : `Tempoblokken ${dur}min`;
    case 'race_sim':     return w ? `Racesimulatie ${w.herhalingen}×${w.duration}min klim` : `Racesimulatie ${dur}min`;
    case 'race_pace':    return w ? `Racetempo ${w.herhalingen}×${w.duration}min` : `Racetempo ${dur}min`;
    case 'vo2max_30_15': return w ? `VO2max 30/15 ${w.herhalingen}×${w.duration}min` : `VO2max 30/15 ${dur}min`;
    case 'long_tempo':   return `Lange rit Z2 ${dur}min met tempo`;
    case 'opener':       return w ? `Opener ${dur}min met ${w.herhalingen}×${w.duration}min` : `Opener ${dur}min`;
    default:           return `Training ${dur}min`;
  }
}

function formatPaceMinSec(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// Labels volgen RUN_ZONE_NAMES-semantiek (Herstel/Duur/Tempo/Drempel/VO2max/
// Herhaling). Sweetspot krijgt hetzelfde label als tempo: bij lopen is Z3 het
// sweetspot-analoog, er is geen aparte SS-zone om te onderscheiden.
function runSessionTitle(sessionType, blokken) {
  const w = blokken.find(b => b.type === 'work');
  const dur = calcSessionDuration(blokken);
  const paceStr = (w && w.paceMinSec != null && w.paceMaxSec != null)
    ? ` ${formatPaceMinSec(w.paceMinSec)}-${formatPaceMinSec(w.paceMaxSec)}/km`
    : '';
  switch (sessionType) {
    case 'recovery':   return `Herstel Z1 ${dur}min`;
    case 'endurance':  return `Duur Z2 ${dur}min`;
    case 'tempo':      return w ? `Tempo${paceStr} ${w.herhalingen}×${w.duration}min` : `Tempo ${dur}min`;
    case 'sweetspot':  return w ? `Tempo${paceStr} ${w.herhalingen}×${w.duration}min` : `Tempo ${dur}min`;
    case 'threshold':  return w ? `Drempel${paceStr} ${w.herhalingen}×${w.duration}min` : `Drempel ${dur}min`;
    case 'vo2max':     return w ? `VO2max${paceStr} ${w.herhalingen}×${w.duration}min` : `VO2max ${dur}min`;
    case 'repetition': return w ? `Herhaling${paceStr} ${w.herhalingen}×${w.duration}min` : `Herhaling ${dur}min`;
    case 'critical_speed': return w ? `Critical speed${paceStr} ${w.herhalingen}×${w.duration}min` : `Critical speed ${dur}min`;
    case 'tempo_blocks':   return w ? `Tempoblokken${paceStr} ${w.herhalingen}×${w.duration}min` : `Tempoblokken ${dur}min`;
    case 'race_sim':       return w ? `Racesimulatie${paceStr} ${w.herhalingen}×${w.duration}min` : `Racesimulatie ${dur}min`;
    case 'opener':         return w ? `Opener ${dur}min met ${w.herhalingen} versnellingen` : `Opener ${dur}min`;
    default:           return `Duur Z2 ${dur}min`;
  }
}

// canon:FIE-03. Zonder bekende FTP staan er geen watts in het plan: rustige
// blokken krijgen de omschrijving op gevoel.
const RIDE_FEEL_TEXT = `Op gevoel: hele zinnen kunnen praten, hoogstens ${RIDE_EASY_RPE_MAX} op een schaal van 10`;
const rideFeel = b => (['Z1', 'Z2'].includes(b.zone) && !b.structuur ? { ...b, opGevoel: true, structuur: RIDE_FEEL_TEXT } : b);

// workout (WB2): format uit selectWorkout; zonder workout bouwt de switch.
// doelniveau (WB2a): het niveau waarop de selectie zocht; de progressielog
// start daar als dit systeem nog geen uitvoering heeft.
function buildSession(date, sessionType, targetTSS, maxDur, ftp, workout = null, doelniveau = null) {
  const zones = zoneWatts(ftp);
  const rawBlokken = workout
    ? buildBlocksFromWorkout(workout, targetTSS, maxDur, zones)
    : buildSessionBlocks(sessionType, targetTSS, maxDur, zones);

  // _tssZone bewaren: onderscheidt sweetspot (SS) van threshold (Z4) voor zone-classificatie
  const blokken = rawBlokken.map(b => (ftp > 0 ? { ...b } : rideFeel({ ...b })));

  const targetTSSCalc = Math.round(calcSessionTSS(rawBlokken));
  const duration = calcSessionDuration(rawBlokken);

  return {
    date,
    type: 'cycling',
    sessionType,
    aiGenerated: true,
    source: 'planner',
    title: sessionTitle(sessionType, blokken),
    targetTSS: targetTSSCalc,
    duration,
    blokken,
    ...(workout ? { workout: {
      id: workout.id, naam: workout.naam, familie: workout.familie, niveau: workout.niveau,
      energiesysteem: workout.energiesysteem, ...(Number.isFinite(doelniveau) ? { doelniveau } : {}),
    } } : {}),
  };
}

// canon:FIE-07. Zet het eerste intervalblok in een rustige rit, in plaats van
// rustige minuten: de duur blijft gelijk. Altijd op gevoel, ook met een FTP. Het
// herstel na de laatste herhaling is het uitrijden.
function applyFirstIntervals(session, reps, ftp) {
  const f = RIDE_FIRST_INTERVAL, zones = zoneWatts(ftp);
  const n = Math.min(reps, Math.floor((session.duration - f.warmupMin) / (f.werkMin + f.herstelMin)));
  if (n < f.herhalingen) return false;
  const easy = (type, zone, duration) => ({ type, zone, duration, wattMin: zones[zone][0], wattMax: zones[zone][1] });
  const rest = session.duration - f.warmupMin - n * (f.werkMin + f.herstelMin);
  const { type, duration, ...herstel } = easy('', 'Z1', 0);
  session.blokken = [
    easy('warmup', 'Z1', f.warmupMin),
    ...(rest > 0 ? [easy('work', 'Z2', rest)] : []),
    { type: 'work', zone: 'Z3', duration: f.werkMin, herhalingen: n, wattMin: null, wattMax: null, opGevoel: true,
      structuur: `Vlot, ${RIDE_FIRST_INTERVAL_RPE} op een schaal van 10: je praat nog in korte zinnen`,
      herstelBlok: { duration: f.herstelMin, ...herstel } },
  ].map(b => (ftp > 0 ? b : rideFeel(b)));
  session.sessionType = 'first_interval';
  session.title = `Rustige rit met ${n}×${f.werkMin}min vlot`;
  session.targetTSS = Math.round(calcSessionTSS(session.blokken));
  delete session.workout;
  return true;
}

// canon:LOP-07. Zonder drempeltempo is er geen tempodoel: alleen rustige lopen
// op gevoel (en de opener, met versnellingen op gevoel). Tempo-, drempel- en
// VO2max-sessies geven null; de planner gokt nooit een tempo.
const RUN_FEEL_TYPES = new Set(['recovery', 'endurance', 'opener']);
const RUN_FEEL_TEXT = `Op gevoel: hele zinnen kunnen praten, hoogstens ${RUN_EASY_RPE_MAX} op een schaal van 10`;
const RUN_FAST_TEXT = 'Vlot op gevoel, geen sprint; daarna rustig doorlopen';
function onFeel(session) {
  for (const b of session.blokken) {
    for (const x of [b, b.herstelBlok]) if (x) { delete x.paceMinSec; delete x.paceMaxSec; }
    b.opGevoel = true;
    if (!b.structuur && !b.wandelen) b.structuur = RUN_FEEL_TEXT;
  }
  return session;
}

// workout (WB4): format uit selectWorkout('loop', ...); zonder workout bouwt de switch.
function buildRunSession(date, sessionType, targetTSS, maxDur, thresholdPace, workout = null, doelniveau = null) {
  const feel = !(thresholdPace > 0);
  if (feel && !RUN_FEEL_TYPES.has(sessionType)) return null;

  const zones = runPaceZones(thresholdPace);
  const rawBlokken = workout
    ? buildRunBlocksFromWorkout(workout, targetTSS, maxDur, zones)
    : buildRunSessionBlocks(sessionType, targetTSS, maxDur, zones);

  const blokken = rawBlokken.map(b => Object.assign({}, b));

  const targetTSSCalc = Math.round(calcRunSessionTSS(rawBlokken));
  const duration = calcSessionDuration(rawBlokken);

  const session = {
    date,
    type: 'running',
    sessionType,
    aiGenerated: true,
    source: 'planner',
    title: feel && sessionType !== 'opener' ? `Rustige loop ${duration}min op gevoel` : runSessionTitle(sessionType, blokken),
    targetTSS: targetTSSCalc,
    duration,
    blokken,
    ...(workout ? { workout: {
      id: workout.id, naam: workout.naam, familie: workout.familie, niveau: workout.niveau,
      energiesysteem: workout.energiesysteem, sport: 'loop', ...(Number.isFinite(doelniveau) ? { doelniveau } : {}),
    } } : {}),
  };
  return feel ? onFeel(session) : session;
}

function runSessionFrom(date, sessionType, title, blokken, extra) {
  return { date, type: 'running', sessionType, aiGenerated: true, source: 'planner', title,
    targetTSS: Math.round(calcRunSessionTSS(blokken)), duration: calcSessionDuration(blokken), blokken, ...extra };
}

// canon:LOP-12. Eén training van het beginnersschema: wandelen vooraf en na
// afloop, wandelpauzes alleen tússen de herhalingen.
function buildRunWalkSession(date, stap) {
  const p = RUN_WALK_PROGRAM[stap - 1];
  const walk = type => ({ type, zone: 'Z1', duration: RUN_WALK_WARMUP_MIN, wandelen: true, opGevoel: true, structuur: 'Wandelen' });
  const run = extra => ({ type: 'work', zone: 'Z1', duration: p.lopen_min, opGevoel: true, structuur: RUN_FEEL_TEXT, ...extra });
  const blokken = [walk('warmup')];
  if (p.herhalingen > 1) blokken.push(run({ herhalingen: p.herhalingen - 1, herstelBlok: { duration: p.wandelen_min, zone: 'Z1', wandelen: true } }));
  blokken.push(run(), walk('cooldown'));
  const nl = n => String(n).replace('.', ',');
  const title = p.herhalingen > 1 ? `Lopen en wandelen ${p.herhalingen}×${nl(p.lopen_min)}min` : `Rustige loop ${p.lopen_min}min aaneen`;
  return runSessionFrom(date, 'run_walk', title, blokken,
    { duration: runWalkDuration(stap), runWalk: { stap, loopMin: runWalkMinutes(stap), wandelen: p.wandelen_min > 0 } });
}

// canon:LOP-18. Rustige loop met de eerste korte versnellingen, op gevoel. De
// duur van de loop blijft gelijk (canon:LOP-17).
function buildStridesSession(date, minutes) {
  const f = firstIntervalFor(minutes);
  const work = f.werkS / 60, rust = f.herstelS / 60;
  const rest = minutes - f.herhalingen * (work + rust);
  const cooldown = Math.min(5, Math.floor(rest / 2));
  const easy = (type, duration) => ({ type, zone: 'Z1', duration, opGevoel: true, structuur: RUN_FEEL_TEXT });
  const blokken = [
    easy('warmup', rest - cooldown),
    { type: 'work', zone: 'Z5', duration: work, herhalingen: f.herhalingen, opGevoel: true, structuur: RUN_FAST_TEXT, herstelBlok: { duration: rust, zone: 'Z1' } },
    easy('cooldown', cooldown),
  ];
  return runSessionFrom(date, 'strides', `Rustige loop ${minutes}min met ${f.herhalingen}×${f.werkS < 60 ? f.werkS + 's' : f.werkS / 60 + 'min'} vlot`, blokken, {});
}

// ─── Dag-selectie helpers ─────────────────────────────────────────────────────

function selectSpreadDays(eligibleDays, count, minDaysBetween) {
  const selected = [];
  for (const day of eligibleDays) {
    if (selected.length >= count) break;
    if (!selected.some(s => daysBetween(s.date, day.date) < minDaysBetween)) {
      selected.push(day);
    }
  }
  return selected;
}

// canon:PER-22
function resolveHitType(mode, phase) {
  const hit = GOAL_PROFILES[mode].hit;
  if (hit === 'phase')     return (phase === 'peak' || phase === 'race_week') ? 'vo2max' : 'threshold';
  if (hit === 'threshold') return 'threshold';
  if (hit === 'vo2max')    return 'vo2max';
  if (hit === 'hold')      return 'sweetspot';
  return null; // 'low' → geen HIT
}

function addZoneTime(acc, zone, minutes) {
  acc.total += minutes;
  if (zone === 'Z1' || zone === 'Z2') acc.low  += minutes;
  else if (zone === 'Z3')             acc.mid  += minutes;
  else                                acc.high += minutes;
}

function buildRationale(sessionType, mode, phase, isRecoveryWeek, ctl) {
  if (isRecoveryWeek) return `Herstelweek: volume 55% van CTL-baseline (CTL ${Math.round(ctl)}).`;
  const mLabel = { event: 'wedstrijdvoorbereiding', base: 'basisopbouw', ftp: 'drempelverbetering', vo2max: 'VO2max-ontwikkeling', fatloss: 'vetverbranding', maintenance: 'onderhoud' };
  const pLabel = { base: 'basisfase', build: 'opbouwfase', peak: 'piekfase', taper: 'afbouwfase', race_week: 'wedstrijdweek' };
  const sLabel = { recovery: 'herstelrit', endurance: 'duurrit Z2', tempo: 'temporit Z3', sweetspot: 'sweet spot Z3-4', threshold: 'drempelintervals Z4', vo2max: 'VO2max-intervals Z5' };
  const base = `${mLabel[mode] || mode} — ${pLabel[phase] || phase}`;
  return sessionType ? `${sLabel[sessionType] || sessionType}: ${base}` : base;
}

// ─── Hoofd-planfunctie ────────────────────────────────────────────────────────

function buildPlan(input, params) {
  const { goals = {}, metrics, currentWeight, availDays, ftp, settings = {} } = input;
  const {
    rampCapCtlPerWeek, loadWeeksBeforeRecovery,
    maxHitSessionsPerWeek, minHoursBetweenHit,
    timeBudgetModerateMinHours, timeBudgetHighMinHours,
  } = params;
  const { ctl } = metrics;

  // 1. Mode
  const mode = (goals.mode && goals.mode !== 'auto') ? goals.mode : deriveMode(goals, currentWeight, params.nowMs);

  // 2. weekStart & weeklyHours
  const sortedDays = [...availDays].sort((a, b) => a.date.localeCompare(b.date));
  if (!sortedDays.length) return { skeleton: {}, sessions: {}, prescriptions: [] };
  const weekStart = getMondayOf(sortedDays[0].date);
  const weeklyHours = sortedDays.reduce((s, d) => s + d.maxDuration / 60, 0);

  // 3. tijdsbudget & niveau
  // Tijdsbudget is een structurele atleeteigenschap, geen weekgrid-uitkomst.
  // Zonder deze fallback klapt het model om zodra één week minder slots heeft.
  const budgetHours = Number(settings.weekCapacity?.hours) > 0
    ? Number(settings.weekCapacity.hours)
    : weeklyHours;
  const level = deriveLevel({ ctl, historyDays: historyDaysOf(metrics.history) }, 'cycling');
  const masters = (settings.age || 0) >= 50;

  // 4. rampCap & cadence
  let rampCap = rampCapCtlPerWeek;
  if (level === 'novice' || masters) rampCap = Math.min(rampCap, 4);
  const cadence = (masters ? 2 : loadWeeksBeforeRecovery) + 1;

  // 5. Fase & mesocycle — volledig UTC, geen lokale-tijd Date-objecten
  let phase, mesocycleWeek, weeksToEvent = null;

  if (mode === 'event' && goals.eventDate &&
      dateToUTCms(goals.eventDate) > dateToUTCms(weekStart)) {
    weeksToEvent = Math.ceil(daysBetweenUTC(weekStart, goals.eventDate) / 7);
    phase = weeksToEvent <= 1 ? 'race_week' : weeksToEvent <= 2 ? 'taper'
          : weeksToEvent <= 4 ? 'peak'      : weeksToEvent <= 8 ? 'build' : 'base';
    mesocycleWeek = ((weeksToEvent - 1) % cadence) + 1;
  } else {
    phase = 'build';
    const ORIGIN = '2024-01-01';         // maandag; weekStart is ook maandag → exact veelvoud van 7
    const weekIndex = Math.floor(daysBetweenUTC(ORIGIN, weekStart) / 7);
    mesocycleWeek = ((weekIndex % cadence) + cadence) % cadence + 1;
  }
  const isRecoveryWeek = mesocycleWeek === cadence;

  // 5.5. Periodiseringsprofiel — heeft phase nodig, dus pas na stap 5
  const prof = selectPeriodizationProfile(
    { weeklyHours: budgetHours, level, discipline: 'cycling', phase }, params);
  const distributionModel = prof.distributionModel;

  // 5.6. hitType vooraf bepalen — nodig voor distributie-gewogen cap (FIX 1)
  const hitType = isRecoveryWeek ? null : resolveHitType(mode, phase);
  const hitMinZone = hitType === 'vo2max' ? 5 : 4;

  // 7 (verplaatst vóór 6). Distributie (FIX 1)
  const profile = GOAL_PROFILES[mode];
  let distribution;
  if (isRecoveryWeek) {
    distribution = { low: 1, mid: 0, high: 0 };
  } else {
    const base = DIST_BASE[distributionModel];
    const shift = profile.distShift;
    const raw = {
      low:  Math.max(0, Math.min(1, base.low  + shift.low)),
      mid:  Math.max(0, Math.min(1, base.mid  + shift.mid)),
      high: Math.max(0, Math.min(1, base.high + shift.high)),
    };
    const sum = raw.low + raw.mid + raw.high || 1;
    distribution = { low: raw.low / sum, mid: raw.mid / sum, high: raw.high / sum };

    // Event peak/race: extra verschuiving richting high
    if (mode === 'event' && (phase === 'peak' || phase === 'race_week')) {
      const extra = phase === 'peak' ? 0.05 : 0.08;
      const take = Math.min(distribution.low, extra);
      distribution.low  -= take;
      distribution.high += take;
    }
  }

  // 6. weeklyTSSAim (CTL-ramp) + distributie-gewogen maxFeasible + weeklyTSSTarget (FIX 1)
  const rampEff = Math.min(rampCap, rampCap * profile.rampMultiplier);
  let weeklyTSSAim;

  if (isRecoveryWeek) {
    weeklyTSSAim = Math.round(ctl * 7 * 0.55);
  } else if (mode === 'maintenance') {
    weeklyTSSAim = Math.round(ctl * 7);
  } else if (mode === 'event' && weeksToEvent !== null) {
    if      (phase === 'taper')     weeklyTSSAim = Math.round(ctl * 7 * 0.5);
    else if (phase === 'race_week') weeklyTSSAim = Math.round(ctl * 7 * 0.3);
    else {
      const r = phase === 'peak' ? rampEff * 0.6 : rampEff;
      weeklyTSSAim = Math.round((ctl + r) * 7);
    }
  } else {
    weeklyTSSAim = Math.round((ctl + rampEff) * 7);
    if (mode === 'fatloss') weeklyTSSAim = Math.round(weeklyTSSAim * (profile.deficitVolumeFactor || 1));
  }
  weeklyTSSAim = Math.max(50, weeklyTSSAim);

  const bandIF = {
    low:  ZONE_IF.Z2,
    mid:  ZONE_IF.SS,
    high: hitType === 'vo2max' ? ZONE_IF.Z5 : ZONE_IF.Z4,
  };
  const effIF2 = distribution.low * bandIF.low ** 2
               + distribution.mid * bandIF.mid ** 2
               + distribution.high * bandIF.high ** 2;
  const totalHours = sortedDays.reduce((s, d) => s + d.maxDuration, 0) / 60;
  const maxFeasible = Math.round(totalHours * effIF2 * 100);

  let weeklyTSSTarget = Math.max(50, Math.min(weeklyTSSAim, maxFeasible));
  const volumeLimited = weeklyTSSAim > maxFeasible;

  // 8a. HIT-dagen
  const minDaysBetweenHIT = (minHoursBetweenHit || MIN_HOURS_BETWEEN_HIT) / 24;
  let hitCount = 0;

  if (!isRecoveryWeek) {
    if (mode === 'maintenance') {
      hitCount = Math.min(MAINTENANCE_HIT_SESSIONS, maxHitSessionsPerWeek); // canon:PER-23
    } else if (hitType !== null) {
      hitCount = Math.min(
        Math.max(1, Math.round(weeklyTSSTarget * distribution.high / HIT_SESSION_TSS)),
        maxHitSessionsPerWeek
      );
    }
  }

  const eligibleHIT = sortedDays.filter(d => d.maxZone >= hitMinZone);
  const hitDays = selectSpreadDays(eligibleHIT, hitCount, minDaysBetweenHIT);
  const hitDateSet = new Set(hitDays.map(d => d.date));

  // 8b. Langste niet-HIT-dag → endurance
  const nonHitDays = sortedDays.filter(d => !hitDateSet.has(d.date));
  const longestDay = nonHitDays.reduce((best, d) => (!best || d.maxDuration > best.maxDuration) ? d : best, null);
  const longestDayTSS = longestDay ? Math.round(weeklyTSSTarget * LONGEST_DAY_LOAD_SHARE) : 0;

  // 8c & 8d. Overige TSS proportioneel verdelen
  const otherNonHit = longestDay ? nonHitDays.filter(d => d.date !== longestDay.date) : [];
  const allOther = [...hitDays, ...otherNonHit];
  const totalOtherDur = allOther.reduce((s, d) => s + d.maxDuration, 0) || 1;
  const remainingTSS = Math.max(0, weeklyTSSTarget - longestDayTSS);

  const dayAssignment = {};
  const dayTargetTSS  = {};

  if (longestDay) {
    dayAssignment[longestDay.date] = 'endurance';
    const capZ2 = Math.round((longestDay.maxDuration / 60) * ZONE_IF['Z2'] ** 2 * 100);
    dayTargetTSS[longestDay.date] = Math.min(longestDayTSS, capZ2);
  }

  for (const d of hitDays) {
    dayAssignment[d.date] = hitType || 'endurance';
    const prop = d.maxDuration / totalOtherDur;
    const feasible = Math.round((d.maxDuration / 60) * ZONE_IF['Z' + Math.min(d.maxZone, 4)] ** 2 * 100);
    const tss = Math.min(Math.round(remainingTSS * prop), feasible, Math.round(weeklyTSSTarget * OTHER_DAY_MAX_LOAD_SHARE));
    dayTargetTSS[d.date] = Math.max(20, tss);
  }

  // FIX 2: minuten-gestuurd mid-budget voor otherNonHit
  const sortedOtherNonHit = [...otherNonHit].sort((a, b) => {
    if (b.maxZone !== a.maxZone) return b.maxZone - a.maxZone;
    return b.maxDuration - a.maxDuration;
  });
  const totalOtherMin = otherNonHit.reduce((s, d) => s + d.maxDuration, 0);
  let midBudgetMin = Math.round(totalOtherMin * distribution.mid);
  let midUsedMin = 0;

  for (const d of sortedOtherNonHit) {
    let sType;
    if (d.maxZone <= 2) {
      sType = 'endurance';
    } else if (midUsedMin < midBudgetMin) {
      sType = d.maxZone >= 4 ? 'sweetspot' : 'tempo';
      midUsedMin += Math.round(d.maxDuration * 0.7);
    } else {
      sType = 'endurance';
    }
    dayAssignment[d.date] = sType;
    const prop = d.maxDuration / totalOtherDur;
    const tssIfKey = sType === 'sweetspot' ? 'SS' : sType === 'tempo' ? 'Z3' : 'Z2';
    const ifv = ZONE_IF[tssIfKey];
    const feasible = Math.round((d.maxDuration / 60) * ifv * ifv * 100);
    const tss = Math.min(Math.round(remainingTSS * prop), feasible, Math.round(weeklyTSSTarget * OTHER_DAY_MAX_LOAD_SHARE));
    dayTargetTSS[d.date] = Math.max(15, tss);
  }

  // 9 & 10. Sessies en prescriptions bouwen
  const sessions = {};
  const prescriptions = [];

  for (const d of sortedDays) {
    const sType = dayAssignment[d.date] || 'endurance';
    const tTSS  = dayTargetTSS[d.date]  || 30;
    const session = buildSession(d.date, sType, tTSS, d.maxDuration, ftp);
    sessions[d.date] = [session];

    const targetIf = session.duration > 0
      ? +Math.sqrt(session.targetTSS / (session.duration / 60 * 100)).toFixed(3)
      : 0;

    prescriptions.push({
      prescribed_date: d.date,
      session_type:    sType,
      target_duration_min: session.duration,
      target_tss:      session.targetTSS,
      target_if:       targetIf,
      blocks:          session.blokken,
      mesocycle:       { phase, mesocycleWeek, isRecoveryWeek, weeksToEvent },
      distribution_model: distributionModel,
      rationale:       buildRationale(sType, mode, phase, isRecoveryWeek, ctl),
    });
  }

  // FIX 3: reconcilieer weeklyTSSTarget en tidMinutes met de werkelijk gebouwde sessies.
  // Sweet spot werkblokken (zone='Z4', sessie='sweetspot') tellen als mid, niet als high.
  let sumTSS = 0;
  const tidMinutes = { low: 0, mid: 0, high: 0 };

  for (const p of prescriptions) {
    sumTSS += p.target_tss;
    const isSweetspot = p.session_type === 'sweetspot';
    for (const b of p.blocks) {
      const n = b.herhalingen || 1;
      const isSweetspotWork = isSweetspot && b.type === 'work' && b.zone === 'Z4';
      const cat = isSweetspotWork ? 'mid'
        : (b.zone === 'Z1' || b.zone === 'Z2') ? 'low'
        : b.zone === 'Z3' ? 'mid' : 'high';
      tidMinutes[cat] += b.duration * n;
      if (b.herstelBlok) {
        const hCat = (b.herstelBlok.zone === 'Z1' || b.herstelBlok.zone === 'Z2') ? 'low'
          : b.herstelBlok.zone === 'Z3' ? 'mid' : 'high';
        tidMinutes[hCat] += b.herstelBlok.duration * n;
      }
    }
  }
  tidMinutes.total = tidMinutes.low + tidMinutes.mid + tidMinutes.high;
  weeklyTSSTarget = Math.round(sumTSS);

  const _t = tidMinutes.total || 1;
  const realizedDistribution = {
    low:  Math.round(tidMinutes.low  / _t * 100) / 100,
    mid:  Math.round(tidMinutes.mid  / _t * 100) / 100,
    high: Math.round(tidMinutes.high / _t * 100) / 100,
  };

  const skeleton = {
    mode, phase, mesocycleWeek, isRecoveryWeek, weeksToEvent,
    weeklyTSSAim, weeklyTSSTarget, volumeLimited,
    distributionModel, distribution, realizedDistribution, tidMinutes,
    eventDate:  goals.eventDate  || null,
    eventName:  goals.eventName  || null,
    rationale:  buildRationale(null, mode, phase, isRecoveryWeek, ctl),
    athleteSituation: {
      timeBudget: prof.timeBudget, level, budgetHours,
      budgetSource: settings.weekCapacity?.hours > 0 ? 'weekCapacity' : 'availDays',
      rationale: prof.rationale,
    },
  };

  return { skeleton, sessions, prescriptions };
}

// ─── C3 Backward planner: doel-sets, prioriteit, macrocyclus ────────────────
// Puur; geen I/O. Bouwt voort op deriveMode/GOAL_PROFILES zonder ze te wijzigen.

function goalsToGoalSet(legacyGoals, currentWeight, nowMs, events = null) {
  // Zelfde mode-resolutie als buildPlan stap 1: expliciete goals.mode wint,
  // anders deriveMode. deriveMode zelf blijft ongemoeid.
  const resolved = (legacyGoals.mode && legacyGoals.mode !== 'auto')
    ? legacyGoals.mode
    : deriveMode(legacyGoals, currentWeight, nowMs);

  let type = resolved;
  let target_date = null;
  let target_value = null;
  let baseline_value = null;

  let sport = null;
  if (resolved === 'event') {
    target_date = legacyGoals.eventDate || null;
    // C8: eventSport komt uit engine.effectiveGoals (het A-doel).
    sport = legacyGoals.eventSport || null;
  } else if (resolved === 'fatloss') {
    type = 'composition';
    const m = legacyGoals.weightTarget ? String(legacyGoals.weightTarget).match(/[\d.]+/) : null;
    target_value = m ? parseFloat(m[0]) : null;
    baseline_value = currentWeight;
  }

  // C8: elk toekomstig A-doel wordt een event-doel met zijn sport, zodat
  // buildMacrocycle per week het A-doel kan kiezen waar die week naartoe werkt.
  if (resolved === 'event' && Array.isArray(events)) {
    const today = todayISO(nowMs);
    const aGoals = events.filter(e => e.priority === 'A' && e.date >= today)
      .map(e => ({ type: 'event', weight: 2, target_date: e.date, target_value: null, baseline_value: null,
                   status: 'active', sport: e.sport === 'running' ? 'running' : 'cycling' }));
    if (aGoals.length) return aGoals;
  }
  const goal = { type, weight: 2, target_date, target_value, baseline_value, status: 'active' };
  if (sport) goal.sport = sport;
  return [goal];
}

// Vaste modaliteitsvolgorde: laatste, deterministische tie-break bij gelijk
// gewicht en gelijke fase-voorkeur (sectie 5).
const MODALITY_ORDER = ['cycling', 'strength', 'running'];

// Fietsen is het ijkpunt (1,0). Running is null omdat dat gewicht uit params
// komt, zie modalityInterferenceWeight. Kracht is hier de ontvanger van de
// interferentie, niet de bron, en heeft geen gewicht nodig. canon:INT-02
const MODALITY_INTERFERENCE = { cycling: 1.0, running: null, strength: null };
const [RUN_INTERFERENCE_MIN, RUN_INTERFERENCE_MAX] = CANON.CANON_REGELS['INT-02'].parameters.runInterferenceWeight.band;

// Puur. Geeft het interferentiegewicht van modality t.o.v. het fiets-anker
// (1.0). Voor running komt de waarde uit params, geclampt op de band van
// INT-02. Ontbreekt de waarde, dan is de bandbodem de enige terugval.
function modalityInterferenceWeight(modality, params) {
  if (modality === 'cycling') return MODALITY_INTERFERENCE.cycling;
  if (modality === 'running') {
    const w = typeof params?.runInterferenceWeight === 'number' ? params.runInterferenceWeight : RUN_INTERFERENCE_MIN;
    return Math.min(RUN_INTERFERENCE_MAX, Math.max(RUN_INTERFERENCE_MIN, w));
  }
  return 1.0;
}

// Puur, muteert params niet. De ondergrens van zes uur tussen lopen en benen
// (canon:INT-03, Robineau e.a. 2016) mag de leerlaag (C9) niet onderschrijden.
// preferredHoursRunToLegs en eimdRecoveryHours (canon:INT-10) zijn daarom ook
// naar boven toe verankerd op elkaar (eimd >= preferred >= min), zodat een
// geleerde waarde de volgorde niet kan omdraaien.
function clampInterferenceParams(params) {
  const runInterferenceWeight = Math.min(RUN_INTERFERENCE_MAX, Math.max(RUN_INTERFERENCE_MIN, params.runInterferenceWeight));
  const minHoursRunToLegs = Math.max(CANON.MIN_HOURS_RUN_TO_LEGS, params.minHoursRunToLegs);
  const preferredHoursRunToLegs = Math.max(minHoursRunToLegs, params.preferredHoursRunToLegs);
  const eimdRecoveryHours = Math.max(preferredHoursRunToLegs, params.eimdRecoveryHours);
  return { ...params, runInterferenceWeight, minHoursRunToLegs, preferredHoursRunToLegs, eimdRecoveryHours };
}

// Puur. prev/next zijn descriptors { modality, isLegs, eimdFlag }. Fiets-legs
// valt hier bewust buiten: daarvoor geldt het zoneplafond uit engine.js
// (canon:INT-04 canon:INT-07).
function requiredSeparationHours(prev, next, params) {
  const p = clampInterferenceParams(params);
  const runLegsPair =
    (prev.modality === 'running' && next.modality === 'strength' && next.isLegs) ||
    (prev.modality === 'strength' && prev.isLegs && next.modality === 'running');
  if (!runLegsPair) {
    return { hours: 0, level: 'ok', reason: 'geen loop-legs-paar' };
  }
  if (prev.modality === 'running' && prev.eimdFlag && next.modality === 'strength' && next.isLegs) {
    return { hours: p.eimdRecoveryHours, level: 'eimd' };
  }
  return { hours: p.preferredHoursRunToLegs, level: 'preferred' };
}

// Puur.
function separationLevel(hoursBetween, required, params) {
  const p = clampInterferenceParams(params);
  if (hoursBetween < p.minHoursRunToLegs) return 'conflict';
  if (hoursBetween < required) return 'suboptimaal';
  return 'ok';
}

// C8: een A-loopdoel (event met sport running) verschuift de dominante
// modaliteit naar hardlopen. Een doel zonder wedstrijd krijgt zijn sport van de
// weekrij (engine-discipline, canon:PER-24); zie buildMacrocycle.
function goalModalityOf(goal) {
  if (goal && goal.sport === 'running' && !isStrengthGoal(goal.type)) return 'running';
  return goalModality(goal && goal.type);
}

function goalModality(type) {
  if (isStrengthGoal(type)) return 'strength';
  if (type === 'running')  return 'running';
  return 'cycling'; // event, composition, ftp, vo2max, base, maintenance: fiets, tenzij het doel een loopsport draagt
}

// Fase van een event-doel t.o.v. weekStartISO, voor de kracht/uithouding-
// sequencing in resolveGoalPriority. Fasegrenzen uit de engine
// (phaseForWeeksToEvent), waarbij weken tot het event 1 is voor de eventweek.
function phaseForGoal(goal, weekStartISO) {
  if (goal && goal.type === 'event' && goal.target_date &&
      dateToUTCms(goal.target_date) >= dateToUTCms(weekStartISO)) {
    const weeksToEvent = Math.floor(daysBetweenUTC(weekStartISO, goal.target_date) / 7) + 1;
    return phaseForWeeksToEvent(weeksToEvent);
  }
  return 'build'; // geen (toekomstige) event-datum: doorlopend blokmodel
}

// Sessietabel sectie 5: dominante modaliteit → concreet sessieaantal per
// modaliteit (nooit een bereik). Fiets-dominant kiest 4 uit 3-5 (midden);
// kracht-dominant kiest 3 uit 3-4 (ondergrens, PPL-herstelbaarheid). De
// hardloop-dominante tabel staat niet expliciet in sectie 5 ("etc.") en is
// naar analogie met de fiets-tabel geëxtrapoleerd.
// Het aantal krachttrainingen volgt uit canon:KRA-15 en, met kracht als hoofddoel,
// uit canon:KRA-17; de eigen keuze gaat voor (strengthWeek.sessionsForWeek).
// canon:PER-24
const SESSION_TABLE = {
  cycling:  (phase) => ({ cycling: 4, strength: CANON.STRENGTH_SUPPORT_SESSIONS[phase], running: 1 }),
  strength: ()      => ({ strength: 3, cycling: 2, running: 1 }),
  running:  (phase) => ({ running: 4, strength: CANON.STRENGTH_SUPPORT_SESSIONS[phase], cycling: 1 }),
};

function resolveGoalPriority(goalSet, weekStartISO, nowMs) {
  const active = (goalSet || []).filter(g => g.status === 'active');
  if (!active.length) {
    return { dominant: null, sessionBudget: { cycling: 0, strength: 0, running: 0 } };
  }

  // Regel 1: doel met target_date binnen 4 weken krijgt tijdelijke voorrang,
  // los van weight.
  const windowed = active.filter(g => g.target_date &&
    daysBetweenUTC(weekStartISO, g.target_date) >= 0 &&
    daysBetweenUTC(weekStartISO, g.target_date) <= GOAL_PRIORITY_WINDOW_DAYS); // canon:PER-25
  const pool = windowed.length ? windowed : active;

  // Regel 2: hoogste weight wint. Bij gelijk weight: fase-sequencing
  // (Rønnestad/Mujika) — kracht voorrang in de base-fase, uithouding
  // (fiets/hardlopen) voorrang in build/peak/taper/race_week — en als dat
  // ook gelijk blijft, de vaste modaliteitsvolgorde (MODALITY_ORDER).
  const maxWeight = Math.max(...pool.map(g => g.weight));
  const tied = pool.filter(g => g.weight === maxWeight);

  let dominant = tied[0];
  if (tied.length > 1) {
    const eventGoal = tied.find(g => g.type === 'event') || active.find(g => g.type === 'event');
    const phase = phaseForGoal(eventGoal, weekStartISO);
    const favoured = phase === 'base' ? 'strength' : null;
    const score = (g) => {
      const modality = goalModalityOf(g);
      if (favoured ? modality === favoured : (modality === 'cycling' || modality === 'running')) return 0;
      return 1 + MODALITY_ORDER.indexOf(modality);
    };
    dominant = [...tied].sort((a, b) => score(a) - score(b))[0];
  }

  // Regel 3: de lagere modaliteit verliest sessies (naar onderhoud), niet uren.
  const dominantModality = goalModalityOf(dominant);
  const eventGoal = active.find(g => g.type === 'event');
  const phase = phaseForGoal(dominant.type === 'event' ? dominant : eventGoal, weekStartISO);
  const sessionBudget = SESSION_TABLE[dominantModality](phase);

  return { dominant, sessionBudget };
}

// Loopregels uit het regelregister (docs/canon/regels/LOP.json): duur per
// loopsessie (canon:LOP-06), afstand tussen kwaliteitsloop en lange loop
// (canon:LOP-09) en het aanbevolen aantal loopdagen (canon:LOP-14). De opbouw
// van de week zelf staat in runPlan.js. Niet hier wijzigen.
const { RUNNING_SESSION_MIN, RUN_WEEK_GROWTH_CAP, RUN_QUALITY_LONG_GAP_DAYS, RUN_DAYS_ADVISED, RECOVERY_LOAD_FACTOR } = require('./canonConstants.generated');

// Frequentie in taper en raceweek als deel van normaal.
const TAPER_DAY_FACTOR = 0.8;

// Puur. Neemt de weekrijen van de engine (trainingPlan.macrocycle) over en
// voegt alleen toe wat de planner zelf beslist: de sessieverdeling over
// modaliteiten. Fase, blokweek, herstelweek, taper, weekdoel en verdeling
// komen ongewijzigd uit de engine; hier wordt niets daarvan herrekend.
// strength: { settings, hevyWorkouts } voor het gekozen aantal krachttrainingen en
// het krachtniveau; zonder die invoer geldt het aantal van de canon.
function buildMacrocycle(goalSet, trainingPlan, nowMs, strength = {}) {
  const active = (goalSet || []).filter(g => g.status === 'active');
  return ((trainingPlan && trainingPlan.macrocycle) || []).map(row => {
    // C8: van de A-doelen telt alleen het anker van deze week (engine anchor_date).
    const rowGoals = (row.anchor_date && active.some(g => g.type === 'event' && g.target_date === row.anchor_date)
      ? active.filter(g => g.type !== 'event' || g.target_date === row.anchor_date)
      : active)
      .map(g => (g.type === 'event' || !row.discipline ? g : { ...g, sport: row.discipline }));
    const priority = resolveGoalPriority(rowGoals, row.week_start, nowMs);
    const dominantType = priority.dominant ? priority.dominant.type : 'base';
    const dominantModality = priority.dominant ? goalModalityOf(priority.dominant) : 'cycling';
    const kracht = priority.dominant ? sessionsForWeek({ ...row, dominant_type: dominantType, dominant_modality: dominantModality }, strength) : null;
    const strengthSessions = kracht ? kracht.sessions : 0;
    let runningSessions = priority.sessionBudget.running;
    let runningMinutesCap = runningSessions * RUNNING_SESSION_MIN;
    if (row.phase === 'taper' || row.phase === 'race_week') {
      // Frequentie hooguit 20% omlaag in de taper; intensiteit blijft ongemoeid.
      // Kracht staat vanaf de piek al op zijn eigen aantal (canon:KRA-15).
      // Is lopen de hoofdsport, dan verlaagt runVolumeFactor de minuten al.
      if (runningSessions > 0) runningSessions = Math.max(1, Math.round(runningSessions * TAPER_DAY_FACTOR));
      if (dominantModality !== 'running') runningMinutesCap = Math.round(runningMinutesCap * TAPER_DAY_FACTOR);
    }
    // canon:INT-15: bij een krachtdoel begrenst endurance_sessions fietsen en
    // lopen samen; de solver verdeelt ze over de sporten met een tijdvak.
    if (kracht && kracht.enduranceSessions != null) {
      runningSessions = kracht.enduranceSessions;
      runningMinutesCap = runningSessions * RUNNING_SESSION_MIN;
    }
    return {
      ...row,
      strength_sessions: strengthSessions,
      strength_chosen: !!(kracht && kracht.chosen),
      endurance_sessions: kracht ? kracht.enduranceSessions : null,
      running_sessions: runningSessions,
      running_minutes_cap: runningMinutesCap,
      dominant_modality: dominantModality,
      dominant_type: dominantType,
    };
  });
}

// Loopvolume van de week als deel van normaal: herstelweek volgens PER-04
// (canon:LOP-03); in taper en raceweek dezelfde factoren als het weekdoel van de
// engine, als lopen de hoofdsport is.
function runVolumeFactor(row) {
  if (row.is_deload) return RECOVERY_LOAD_FACTOR;
  if (row.dominant_modality !== 'running') return 1;
  return row.phase === 'taper' ? TAPER_LOAD_FACTOR : row.phase === 'race_week' ? RACE_WEEK_LOAD_FACTOR : 1;
}

// ─── C5a Multimodale weeksolver ───────────────────────────────────────────────

// Aanname, geen bron. Slots en bestaande sessies zonder time_of_day vallen
// hierop terug, zodat de interferentierekening in uren altijd een anker
// heeft. Deze aanname komt in C5b uit echte slot-uren zodra alle slots een
// uur dragen.
const DEFAULT_SLOT_HOUR = 18;

// Het fietsplafond rond beendagen komt sinds C5l uit engine.js; sinds C5m
// op beenbelasting uit Hevy (legLoadEvents, cyclingCeilingAt). De planner
// rekent het niet zelf.

// Lengte van een krachtsessie zonder bekend tijdvak (vaste sessies). canon:KRA-24
const { STRENGTH_SESSION_MIN } = CANON;

// C8: terugval voor de TSS die een wedstrijddag van het weekbudget vrijhoudt,
// voor een rij zonder race_tss. Sinds C8b levert de engine race_tss per
// wedstrijddag (engine.raceDayTSS: duur x IF-band, A-doel 0); de echte
// wedstrijdbelasting telt mee zodra de rit binnenkomt.
const EVENT_DAY_TSS_RESERVE = EVENT_DAY_TSS_FALLBACK;
// C8b: opener de dag vóór een A- of B-doel (canon "Meerdere doelen: A-, B- en
// C-prioriteit"). Coachingpraktijk (TrainerRoad, Friel): korte rit of loop met
// een paar korte versnellingen op wedstrijdintensiteit; past bij Bosquet 2007
// (intensiteit behouden in de taper). Korter slot: geen opener, wel melding.
const OPENER_MIN_SLOT = { cycling: 30, running: 25 };

// Aangenomen starttijd van een wedstrijd (keuze); telt alleen voor de 48 uur zonder zware benen.
const RACE_START = '09:00';
const LEGS_BEFORE_LONG_MS = CANON.LEGS_BEFORE_LONG_HOURS * 3600000;
// Kortste krachttraining. canon:KRA-24
const MIN_STRENGTH_SLOT = Math.min(...Object.keys(CANON.STRENGTH_SESSION_CONTENT).map(Number));

// Kortste rit die nog in een slot past waar al een loop in staat (keuze).
const MIN_SHARED_RIDE_MIN = 30;
// Kortste rustige rit die nog zin heeft; keuze.
const RIDE_MIN_USEFUL_MIN = 25;
// Kortste tempoblok uit de bibliotheek (2 x 10 min): minder middenband is geen aparte rit.
const TEMPO_MIN_WORK_MIN = 20;
const MID_BAND_TYPES = new Set(['sweetspot', 'tempo', 'tempo_blocks', 'race_sim']);
// Belasting van het inrijden in Z1 als deel van dezelfde minuten in Z2.
const RIDE_WARMUP_SHARE = (ZONE_IF.Z1 / ZONE_IF.Z2) ** 2;

function todayISO(nowMs) {
  return new Date(nowMs).toISOString().split('T')[0];
}

function hoursBetweenMs(aMs, bMs) {
  return Math.abs(aMs - bMs) / 3600000;
}

// Begintijd van een tijdvak en van een sessie: de berekende tijd (startTimes.js),
// anders het gekozen dagdeel of de gekozen tijd.
const slotTime = s => s.start_time || s.time_of_day;
const sessionTime = s => s.startTime || s.timeOfDay;

// Date.UTC op de datumcomponenten plus uur en minuten uit de tijd ('HH:MM'). Bij null of
// onparsebaar: DEFAULT_SLOT_HOUR. Geen lokale-tijd-Date-objecten.
function slotStartMs(slotDate, timeOfDay) {
  const [y, m, d] = slotDate.split('-').map(Number);
  const match = typeof timeOfDay === 'string' && timeOfDay.match(/^(\d{1,2}):(\d{2})$/);
  const valid = match && Number(match[1]) <= 23 && Number(match[2]) <= 59;
  return Date.UTC(y, m - 1, d, valid ? Number(match[1]) : DEFAULT_SLOT_HOUR, valid ? Number(match[2]) : 0);
}

function sessionModality(session) {
  const t = session.type;
  if (t === 'cycling') return 'cycling';
  if (t === 'running' || t === 'Run' || t === 'TrailRun') return 'running';
  if (t === 'other') return 'other';
  return 'strength';
}

// De matchlus vraagt niet naar de modaliteit maar naar de bron waartegen een
// voorschrift gematcht wordt. Dat zijn twee dingen: sessionModality bedient
// solveWeek en geeft bewust 'strength' als default zodat legacy-sessies een
// dag bezetten, maar een 'custom'-sessie (knop Overig: zwemmen, yoga) heeft
// geen bron en mag dus niet tegen Hevy gematcht of gemist verklaard worden.
// Geeft null als er geen bron is: de aanroeper slaat de sessie dan over.
// De uitgevoerde sessie bij een voorschrift: zelfde modaliteit, en bij meer dan
// één de sessie waarvan de belasting het dichtst bij het doel ligt. null = geen.
// Een loop- of krachtvoorschrift hoort nooit bij een rit op dezelfde dag.
function sessionForPrescription(presc, daySessions) {
  const modality = presc.modality || 'cycling';
  const gap = s => Math.abs((s.actualTSS || 0) - (presc.target_tss || 0));
  return (daySessions || [])
    .filter(s => sessionModality(s) === modality && s.completionScore !== undefined && !s.missed && !s.unplanned)
    .reduce((best, s) => (!best || gap(s) < gap(best) ? s : best), null);
}

function matchSourceForSession(session) {
  const mod = sessionModality(session);
  if (mod === 'cycling') return 'strava-cycling';
  if (mod === 'running') return 'strava-running';
  // Split-check ná fiets/loop: een loopsessie heeft geen split, maar een
  // legacy gym-sessie wel.
  if (session.type === 'strength' || session.type === 'gym' || session.split) return 'hevy';
  return null;
}

// Strava-activiteitstype naar modaliteit. Bewust geen hergebruik van
// sessionModality: die leest een weekPlan-sessie en geeft alles wat geen fiets
// of loop is 'strength', wat voor een Swim onjuist is.
function stravaModality(type) {
  if (type === 'Ride' || type === 'VirtualRide') return 'cycling';
  if (type === 'Run' || type === 'TrailRun') return 'running';
  return 'other';
}

// Verplaatst uit server.js (was computeSessionScore): scoringslogica hoort in de
// pure laag, niet in server.js waar geen enkele test hem raakte. Fietsuitkomst
// blijft byte-identiek t.o.v. de oude computeSessionScore.
function scoreEnduranceSession(planned, actual, settings) {
  const ftp      = settings?.ftp || null;   // geen FTP: beoordeling op duur en hartslag (canon:FIE-03)
  const modality = stravaModality(actual.type);
  const hasPower = !!(actual.weighted_average_watts || actual.average_watts);

  // plannedMin
  let plannedMin;
  if (planned.duration) {
    plannedMin = planned.duration;
  } else if (planned.blokken?.length) {
    plannedMin = planned.blokken.reduce((sum, b) => {
      const reps = b.herhalingen || 1;
      return sum + (b.duration || 0) * reps + (b.herstelBlok?.duration || 0) * reps;
    }, 0);
  }
  if (!plannedMin) plannedMin = 60;

  const actualMin = (actual.moving_time || 0) / 60;

  // Component 1 — Duration
  const durRatio = actualMin / plannedMin;
  const durScore = durRatio >= 0.90 ? 10 : durRatio >= 0.75 ? 7 : durRatio >= 0.50 ? 4 : 1;

  // Component 2 — Intensity
  let intScore = null;
  if (planned.targetTSS && plannedMin > 0) {
    let actualIF = null;
    if (modality === 'running') {
      actualIF = computeRunningLoad(actual.moving_time || 0,
        actual.average_speed > 0 ? actual.average_speed : 0, actual, settings).IF;
    } else if (hasPower && ftp) {
      actualIF = (actual.weighted_average_watts || actual.average_watts) / ftp;
    }
    if (actualIF !== null) {
      const plannedIF = Math.sqrt(planned.targetTSS / ((plannedMin / 60) * 100));
      if (plannedIF > 0) {
        const diff = Math.abs(actualIF / plannedIF - 1);
        intScore = diff < 0.05 ? 10 : diff < 0.10 ? 8 : diff < 0.20 ? 5 : 2;
      }
    }
  }

  // Component 3 — Zone alignment
  let plannedPrimaryZone;
  if (planned.blokken?.length) {
    const zoneMins = {};
    planned.blokken.forEach(b => {
      const reps = b.herhalingen || 1;
      const z    = b.zone || 'Z2';
      zoneMins[z] = (zoneMins[z] || 0) + (b.duration || 0) * reps;
      if (b.herstelBlok) zoneMins['Z1'] = (zoneMins['Z1'] || 0) + (b.herstelBlok.duration || 0) * reps;
    });
    plannedPrimaryZone = Object.entries(zoneMins).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Z3';
  } else {
    plannedPrimaryZone = planned.zone || 'Z3';
  }

  const zoneAnchor = modality === 'running'
    ? !!(runZoneFromActivity(actual, settings) || actual.average_heartrate)
    : !!((hasPower && ftp) || actual.average_heartrate);

  let zoneScore;
  if (!zoneAnchor) {
    zoneScore = 5;
  } else {
    const zNum = { Z1:1, Z2:2, Z3:3, Z4:4, Z5:5, Z6:6 };
    const actualZone = activityZoneClassification(actual, ftp, settings?.hrMax || 197, settings).zone;
    const diff = Math.abs((zNum[actualZone] || 3) - (zNum[plannedPrimaryZone] || 3));
    zoneScore = diff === 0 ? 10 : diff === 1 ? 7 : diff === 2 ? 4 : 1;
  }

  const score = (intScore !== null)
    ? 0.40 * durScore + 0.35 * intScore + 0.25 * zoneScore
    : 0.55 * durScore + 0.45 * zoneScore;

  return Math.min(10.0, Math.max(1.0, Math.round(score * 10) / 10));
}

// Kracht heeft geen zones en geen TSS: alleen de duurcomponent. Splitverificatie
// (push/pull/legs tegen de gelogde oefeningen) gebeurt hier bewust niet — dat
// vereist oefeningclassificatie en valt buiten C5g.
function scoreStrengthSession(planned, workout) {
  if (!workout.end_time) return 5;
  const plannedMin = planned.duration || 60;
  const actualMin  = (new Date(workout.end_time) - new Date(workout.start_time)) / 60000;
  const durRatio   = actualMin / plannedMin;
  const durScore   = durRatio >= 0.90 ? 10 : durRatio >= 0.75 ? 7 : durRatio >= 0.50 ? 4 : 1;
  return Math.min(10, Math.max(1, Math.round(durScore * 10) / 10));
}

// Koppelt geplande sessies van de laatste 14 dagen aan wat er echt gedaan is.
// Puur: geeft { weekPlan, changed } terug, de invoer blijft gelijk. Eén training
// hoort bij hooguit één geplande sessie. markMissed (alleen na een sync): een
// afgelopen dag zonder training is gemist.
function linkSessionsToActual(weekPlan, { activities = [], hevyWorkouts = [], settings = {}, nowMs, markMissed = false }) {
  const cutoff = new Date(nowMs - 14 * 86400000).toISOString().split('T')[0];
  const byDate = {}; // datum -> bron -> trainingen
  const add = (iso, src, x) => {
    const d = iso?.split('T')[0];
    if (d && d >= cutoff) ((byDate[d] ??= {})[src] ??= []).push(x);
  };
  for (const a of activities) {
    const mod = stravaModality(a.type);
    if (mod === 'cycling' || mod === 'running') add(a.start_date, 'strava-' + mod, a);
  }
  for (const w of hevyWorkouts) add(w.start_time, 'hevy', w);
  const workoutMs = w => (w.end_time ? new Date(w.end_time) - new Date(w.start_time) : 0);
  const longest = (list, dur) => list.reduce((best, x) => (!best || dur(x) > dur(best) ? x : best), null);

  let changed = false;
  const out = { ...weekPlan };
  for (const [date, original] of Object.entries(weekPlan || {})) {
    if (date < cutoff || !Array.isArray(original)) continue;
    let dayChanged = false;
    const day = original.map(s => (s && typeof s === 'object' ? { ...s } : s));
    // Einde van de dag (UTC) plus 2 uur speling voor een late sync.
    const dayOver = nowMs - (dateToUTCms(date) + 86400000) > 2 * 3600000;
    const used = new Set(day.filter(s => s && !s.unplanned).flatMap(s => [s.matchedActivityId, s.matchedWorkoutId]).filter(x => x != null).map(String));
    // Een sessie met een gekozen Hevy-workout eerst: die weet welke training van hem is.
    const order = day.filter(Boolean).sort((a, b) => !!(b.hevyTitle || b.hevyRoutineId) - !!(a.hevyTitle || a.hevyRoutineId));
    for (const s of order) {
      const src = matchSourceForSession(s);
      if (!src || s.unplanned || s.completionScore !== undefined || s.missed) continue;
      const free = ((byDate[date] || {})[src] || []).filter(x => !used.has(String(x.id)));
      let actual;
      if (src === 'hevy') {
        const chosen = free.filter(w => isChosenWorkout(s, w));
        // Andere workout gedaan dan gekozen: pas na afloop van de dag telt die
        // als vervanging, want de gekozen workout kan vandaag nog komen.
        const pool = chosen.length || ((s.hevyTitle || s.hevyRoutineId) && !dayOver) ? chosen : free;
        actual = longest(pool, workoutMs);
        if (actual) {
          // Coggan-TSS en het Foster sRPE-krachtkanaal zijn incommensurabel; de
          // krachtbelasting staat al in strengthDailyETL. Geen actualTSS hier.
          s.completionScore = scoreStrengthSession(s, actual);
          s.actualDuration = actual.end_time ? Math.round(workoutMs(actual) / 60000) : null;
          s.matchedWorkoutId = actual.id;
        }
      } else {
        actual = longest(free, a => a.moving_time || 0);
        if (actual) {
          const ftp = ftpForDate(activities, settings, date);
          s.completionScore = scoreEnduranceSession(s, actual, { ...settings, ftp });
          s.actualTSS = computeETLForActivity(actual, settings, ftp).etl;
          s.actualDuration = Math.round((actual.moving_time || 0) / 60);
          s.matchedActivityId = actual.id;
          // WB2a: RPE uit Strava als die ingevuld is; een tik in PeakForm wint.
          if (Number.isFinite(actual.perceived_exertion)) s.stravaRpe = actual.perceived_exertion;
        }
      }
      if (actual) { used.add(String(actual.id)); dayChanged = true; }
      else if (markMissed && dayOver) { s.missed = true; dayChanged = true; }
    }
    // Stond de training al als ongepland in het plan, dan vervalt die regel nu
    // hij bij een geplande sessie hoort; RPE en zoneverdeling gaan mee.
    const rest = day.filter(u => {
      if (!u?.unplanned || u.stravaId == null) return true;
      const s = day.find(x => x && !x.unplanned && x.matchedActivityId != null && String(x.matchedActivityId) === String(u.stravaId));
      if (!s) return true;
      for (const k of ['rpe', 'actualZoneBreakdown', 'actualZoneFetched', 'actualZoneEstimated']) if (s[k] === undefined && u[k] !== undefined) s[k] = u[k];
      dayChanged = true;
      return false;
    });
    if (dayChanged) { out[date] = rest; changed = true; }
  }
  return { weekPlan: out, changed };
}

// Bij lopen ís RUN_ZONE_IF de snelheidsfractie van drempelsnelheid, en dat is
// precies waarom deze afleiding mag en de fiets-ZONE_IF niet zo gebruikt mag
// worden.
function plannedRunDistanceM(blokken, thresholdPace) {
  if (!(thresholdPace > 0)) return null;
  const speedMps = zone => (1000 / thresholdPace) * RUN_ZONE_IF[zone];
  return blokken.reduce((sum, b) => {
    const n = b.herhalingen || 1;
    let d = b.duration * 60 * speedMps(b.zone) * n;
    if (b.herstelBlok) d += b.herstelBlok.duration * 60 * speedMps(b.herstelBlok.zone) * n;
    return sum + d;
  }, 0);
}

const STRENGTH_SPLIT_TITLES = { push: 'Kracht push', pull: 'Kracht pull', legs: 'Kracht benen', full: 'Kracht full body', upper: 'Kracht bovenlichaam', lower: 'Kracht onderlichaam' };

function buildStrengthSession(date, split, durationMin, timeOfDay) {
  return {
    date,
    type: 'strength',
    split,
    timeOfDay,
    aiGenerated: true,
    source: 'planner',
    title: STRENGTH_SPLIT_TITLES[split] || `Kracht ${split}`,
    duration: durationMin,
    // Coggan-TSS en het Foster sRPE-krachtkanaal zijn incommensurabel en
    // worden nooit gesommeerd; kracht telt in de solver mee als bezetting en
    // als interferentiebron, nooit als aftrek op endurance_tss_target.
    targetTSS: null,
  };
}

function cyclingRationale(sessionType, mesocycle) {
  const sLabel = { recovery: 'herstelrit', endurance: 'duurrit Z2', tempo: 'temporit Z3', sweetspot: 'sweet spot Z3-4', threshold: 'drempelintervals Z4', vo2max: 'VO2max-intervals Z5',
    anaerobic: 'maximale inspanningen en starts', over_under: 'over-unders rond de drempel', surges: 'herhaalde surges met slotsprint',
    tempo_blocks: 'lange tempoblokken', race_sim: 'racesimulatie met klimblokken en fueling', long_tempo: 'lange rit met tempo laat in de rit',
    race_pace: 'racetempo op tijdritvermogen', vo2max_30_15: 'VO2max-intervallen 30/15',
    first_interval: 'rustige rit met de eerste intervallen',
    opener: 'opener: korte rit met versnellingen de dag vóór het doel' };
  return `${sLabel[sessionType] || sessionType} — ${mesocycle.phase}`;
}

// ─── EP4: eventprofiel in de weeksolver ──────────────────────────────────────
// mesocycle.event_profile is engine-uitvoer (eventProfileForWeek): harde
// sessies per fase, lange rit/loop en kracht. De planner rekent daar niets
// van na; hij kiest alleen dagen en bouwt de sessies. Zonder event_profile
// loopt elke tak hieronder exact zoals vóór EP4.

// Laagste dagplafond (fietsplafond/doelbeperking) waarop een harde sessie mag.
const HIT_MIN_ZONE = { vo2max: 5, vo2max_30_15: 5, anaerobic: 5, surges: 5, over_under: 5, threshold: 4, race_pace: 4, sweetspot: 4, race_sim: 4, tempo_blocks: 3 };
const RUN_HIT_TYPES = new Set(['threshold', 'vo2max', 'tempo_blocks', 'critical_speed', 'race_sim']);
const RUN_HIT_LABEL = { threshold: 'drempelloop', vo2max: 'VO2max-intervallen', tempo_blocks: 'tempoblokken',
                        critical_speed: 'critical-speed-intervallen', race_sim: 'racesimulatie met fueling' };
// ─── De stap van de harde sessie (canon:PLA-02, canon:PLA-03, canon:PER-28) ───
// Het plan onthoudt zijn stap in de sessies zelf: elke harde sessie draagt het
// format dat gepland is. De volgende stap is het eerstvolgende zwaardere format in
// dezelfde lijn. Een geplande sessie die nog open staat telt als gehaald, zodat
// het plan tot het doel doorloopt; is hij gemist, dan komt dezelfde stap terug.
const isHardSession = s => !!s && !s.missed && (s.type === 'cycling'
  ? HIT_MIN_ZONE[s.sessionType] !== undefined : !!s.runQuality || (s.type === 'running' && RUN_HIT_TYPES.has(s.sessionType)));
const isTaperFormat = id => {
  const w = [...WORKOUT_LIBRARY.fiets, ...WORKOUT_LIBRARY.loop].find(x => x.id === id);
  return !!w && Array.isArray(w.fasen) && !w.fasen.includes('build');
};

// Puur. Harde plansessies voor `before`, oudste eerst.
function hardSessionHistory(weekPlan, before, today) {
  const out = [];
  for (const [date, list] of Object.entries(weekPlan || {})) {
    if (date >= before) continue;
    for (const s of list || []) {
      const w = s && s.workout;
      if (!w || !w.energiesysteem || s.unplanned || !isHardSession({ ...s, missed: false })) continue;
      const done = s.matchedActivityId != null || s.completionScore !== undefined || !!s.execution;
      const entry = progressionEntry(date, s);
      const tooHard = entry && progressionStep(entry.niveau, entry) === entry.niveau && entry.uitkomst === 'gehaald';
      out.push({ date, sport: s.type === 'running' ? 'loop' : 'fiets', session: s, key: progressionKey(s.type === 'running' ? 'loop' : 'fiets', w.energiesysteem),
        sessionType: s.sessionType, id: w.id, familie: w.familie, niveau: w.niveau,
        // Houdt alleen vast wat er was: geen stap om op verder te bouwen.
        hold: !!s.recoveryHit || isTaperFormat(w.id),
        // Door de coach ingekort: de stap is hoogstens voor een deel gedaan (canon:PLA-04).
        status: s.missed ? 'gemist' : (s.planStep || {}).ingekort ? 'deels' : tooHard ? 'zwaar' : entry ? entry.uitkomst : done ? 'deels' : date >= today ? 'open' : 'gemist' });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// Puur. Format van een harde sessie in een belastingsweek.
//   ctx: { history (hardSessionHistory), progression, level, phase, profile, environment, zones, maxZone,
//          maxDur, maxTSS, weekStart, prevEventDate, lighter, holdStep (canon:LOP-17),
//          gap: { from, until } week of langer zonder training (canon:PLA-05) }
// → { workout, doelniveau, tss, step: { systeem, niveau, vorige, reden } } of null als
// de bibliotheek geen vast format heeft dat past.
//   reden: null (een stap verder), 'start', 'herhaal', 'na_doel', 'pauze', 'week_weg', 'top', 'past_niet', 'houd' of 'lichter'
// Een format dat al in het plan stond mag in een iets lichtere week blijven staan:
// de ruimte in de week remt de groei, niet wat iemand al aankan (keuze).
const HELD_STEP_TSS_MARGIN = 4 / 3;
function stepWorkout(sport, sessionType, ctx) {
  let cands = WORKOUT_LIBRARY[sport].filter(w => w.sessietype === sessionType && w.schaal && w.schaal.max != null
    && inList(ctx.phase, w.fasen) && inList(ctx.profile || 'geen', w.profielen)
    && w.omgeving.includes(ctx.environment || DEFAULT_WORKOUT_ENVIRONMENT));
  if (ctx.environment === 'binnen' && cands.some(indoorOnly)) cands = cands.filter(indoorOnly);
  if (!cands.length) return null;
  const key = progressionKey(sport, cands[0].energiesysteem);
  const prog = (ctx.progression || {})[key] || null;
  const open = cands.filter(w => !(prog && prog.mijdFamilie === w.familie));
  if (open.length) cands = open;

  // canon:PLA-05: wat in de weg gevallen week gemist is, telt als één onderbreking.
  const gapWeek = ctx.gap || null;
  const inSystem = (ctx.history || []).filter(e => e.key === key && !(gapWeek && e.status === 'gemist' && e.date > gapWeek.from && e.date <= gapWeek.until));
  const steps = inSystem.filter(e => !e.hold);
  const lastAny = steps[steps.length - 1] || null;
  const lastSame = steps.filter(e => e.sessionType === sessionType).pop() || null;
  // Twee soorten sessies in een systeem hebben elk hun eigen lijn, zolang ze
  // naast elkaar lopen.
  const last = lastSame && daysBetween(lastSame.date, lastAny.date) <= PROGRESSION_DETRAIN_DAYS ? lastSame : lastAny;
  const same = !!last && last === lastSame;

  const start = prog ? prog.niveau : START_WORKOUT_LEVEL[ctx.level] || DEFAULT_WORKOUT_LEVEL;
  const atMost = max => {
    const lvl = nearest(cands, max);
    const families = cands.filter(w => w.niveau === lvl).map(w => w.familie).sort();
    const family = last && cands.some(w => w.familie === last.familie) ? last.familie : prog && cands.some(w => w.familie === prog.familie) ? prog.familie : families[0];
    return { ladder: ladderOf(family), max };
  };
  const nearest = (list, max) => { const below = list.filter(w => w.niveau <= max); return below.length ? Math.max(...below.map(w => w.niveau)) : Math.min(...list.map(w => w.niveau)); };
  // Een format per niveau, oplopend.
  const ladderOf = family => cands.filter(w => w.familie === family).sort((a, b) => a.niveau - b.niveau || a.id.localeCompare(b.id))
    .filter((w, i, l) => !i || l[i - 1].niveau !== w.niveau);
  const indexFor = (ladder, max) => Math.max(0, ladder.findIndex(w => w.niveau === nearest(ladder, max)));

  let ladder, at, reden = null;
  if (!last) {
    ({ ladder } = atMost(start));
    at = indexFor(ladder, start);
    reden = 'start';
  } else {
    // Niveau nu: gemeten uit de uitvoering, of aangenomen gehaald, met het
    // zakken na een pauze zonder sessie in dit systeem.
    const gap = daysBetween([...inSystem].reverse().find(e => e.status !== 'gemist')?.date || last.date, ctx.weekStart);
    const made = last.status === 'open' || last.status === 'gehaald';
    const level = last.status !== 'open' && prog ? prog.niveau : clampLevel(detrain(clampLevel(last.niveau + (made ? 1 : 0)), gap));
    ({ ladder } = atMost(last.niveau));
    const current = indexFor(ladder, last.niveau);
    if (ctx.prevEventDate && last.date <= ctx.prevEventDate) {
      const ok = steps.filter(e => ['open', 'gehaald', 'zwaar'].includes(e.status)).pop() || last;
      at = Math.max(0, indexFor(ladder, ok.niveau) - PLAN_RESTART_STEPS_BACK);
      reden = 'na_doel';
    } else if (gapWeek && last.date <= gapWeek.from) {
      // De grootste van de twee verlagingen geldt, ze tellen niet op (canon:PER-28).
      at = Math.max(0, Math.min(current - MISSED_WEEK_STEPS_BACK, indexFor(ladder, level)));
      reden = 'week_weg';
    } else if (last.status === 'niet') { at = indexFor(ladder, Math.min(last.niveau - 1, level)); reden = 'herhaal'; }
    else if (!made) { at = current; reden = 'herhaal'; }
    else if (level <= last.niveau) { at = indexFor(ladder, level); reden = 'pauze'; }
    else if (!same) { at = current; reden = 'start'; }
    else if (ctx.holdStep) { at = current; reden = 'houd'; }
    else {
      const above = ladder.findIndex(w => w.niveau > last.niveau);
      at = above < 0 ? ladder.length - 1 : Math.min(ladder.length - 1, above + PLAN_STEP_MAX_PER_WEEK - 1);
      if (above < 0) reden = 'top';
    }
  }
  if (ctx.lighter && at > 0) { at -= 1; reden = 'lichter'; }

  const full = w => {
    const blocks = sport === 'loop' ? buildRunBlocksFromWorkout(w, 1e6, 1e6, ctx.zones) : buildBlocksFromWorkout(w, 1e6, 1e6, ctx.zones);
    return { duration: calcSessionDuration(blocks), tss: Math.round(sport === 'loop' ? calcRunSessionTSS(blocks) : calcSessionTSS(blocks)) };
  };
  for (let i = at; i >= 0; i--) {
    const w = ladder[i], f = full(w);
    if (w.min_plafond > ctx.maxZone || f.duration > ctx.maxDur || (ctx.maxTSS != null && f.tss > ctx.maxTSS * (last && w.niveau <= last.niveau ? HELD_STEP_TSS_MARGIN : 1 + WORKOUT_TSS_TOLERANCE))) continue;
    return { workout: w, doelniveau: ladder[at].niveau, tss: f.tss, duration: f.duration,
      step: { systeem: key, niveau: w.niveau, vorige: last ? last.niveau : null, reden: i < at ? 'past_niet' : reden } };
  }
  return null;
}

// Puur. Past een al geplande harde sessie aan op wat er sindsdien echt gedaan is
// (canon:PLA-04, canon:PLA-06): dezelfde of een lagere stap in dezelfde lijn, nooit
// een hogere. lighter: precies een stap lager, voor vandaag.
//   ctx: { history (hardSessionHistory tot de week van deze sessie), lighter, ftp, thresholdPace }
// → { session, reden: 'gemist' | 'zwaar' | 'deels' | 'niet' | 'overgeslagen' | 'lichter' } of
// null als er niets hoeft te zakken of er geen lichter format is.
function lowerStep(session, date, { history = [], lighter = false, ftp = null, thresholdPace = null }) {
  const sport = session.type === 'running' ? 'loop' : 'fiets';
  const cur = WORKOUT_LIBRARY[sport].find(w => w.id === (session.workout || {}).id);
  if (!cur || !session.planStep) return null;
  const ladder = WORKOUT_LIBRARY[sport].filter(w => w.sessietype === cur.sessietype && w.familie === cur.familie && w.schaal && w.schaal.max != null
    && w.omgeving.includes(session.omgeving || DEFAULT_WORKOUT_ENVIRONMENT)).sort((a, b) => a.niveau - b.niveau || a.id.localeCompare(b.id));
  const below = max => ladder.filter(w => w.niveau <= max).pop() || null;
  let target, reden = 'lichter', last = null;
  if (lighter) target = below(cur.niveau - 1);
  else {
    const line = history.filter(e => !e.hold && e.key === session.planStep.systeem);
    last = line.filter(e => e.sessionType === session.sessionType).pop() || null;
    // Een lijn die al even stilligt, is geen maat meer (zie stepWorkout).
    if (!last || daysBetween(last.date, line[line.length - 1].date) > PROGRESSION_DETRAIN_DAYS) return null;
    // Niet gemeld als gemist en niet gekoppeld: we weten het nog niet.
    if ( (last.status === 'gemist' && !last.session.missed)) return null;
    if (last.status === 'deels' && !last.session.execution && !(last.session.planStep || {}).ingekort) return null;
    if (last.status === 'open' || last.status === 'gehaald') {
      // Alleen als de stap waar deze op verder bouwde er niet meer is.
      if (!(session.planStep.vorige > last.niveau)) return null;
      const next = ladder.find(w => w.niveau > last.niveau);
      target = next || below(last.niveau);
      reden = 'overgeslagen';
    } else {
      target = (last.status === 'niet' && below(last.niveau - 1)) || below(last.niveau);
      reden = last.status;
    }
  }
  if (!target || target.niveau >= cur.niveau) return null;
  const built = sport === 'loop' ? buildRunSession(date, session.sessionType, 1e6, 1e6, thresholdPace, target, target.niveau)
    : buildSession(date, session.sessionType, 1e6, 1e6, ftp, target, target.niveau);
  if (!built || built.duration > session.duration) return null;
  // De loop houdt zijn minuten: wat vrijkomt wordt rustig (niet als het vandaag lichter moet).
  if (sport === 'loop' && !lighter) addRunZ2Tail(built, session.duration - built.duration, thresholdPace);
  const work = list => (list || []).find(b => b.type === 'work' && b.herhalingen);
  const hill = (work(session.blokken) || {}).structuur;
  if (hill && /^Klimblok|bergop/i.test(hill) && work(built.blokken)) work(built.blokken).structuur = hill;
  return { reden, session: { ...session, ...built, planStep: { systeem: session.planStep.systeem, niveau: target.niveau,
    vorige: last ? last.niveau : cur.niveau, reden: reden === 'lichter' ? 'lichter' : 'herhaal' } } };
}

// Puur. Korte versie van een harde sessie voor de herstelweek (canon:PER-05):
// zelfde intensiteit, hoogstens de helft van de herhalingen of van de duur.
function shortHardSession(s, date, { ftp, thresholdPace } = {}) {
  const run = s.type === 'running';
  const w = WORKOUT_LIBRARY[run ? 'loop' : 'fiets'].find(x => x.id === (s.workout || {}).id);
  const fresh = !w ? s : run ? buildRunSession(date, s.sessionType, 1e6, 1e6, thresholdPace, w) : buildSession(date, s.sessionType, 1e6, 1e6, ftp, w);
  if (!fresh) return null;
  const planned = (s.blokken || []).find(b => b.type === 'work' && b.herhalingen);
  const blokken = fresh.blokken.filter(b => b.type !== 'work' || b.herhalingen).map(b => {
    if (b.type !== 'work') return { ...b };
    const n = planned ? Math.min(b.herhalingen, planned.herhalingen) : b.herhalingen;
    const reps = Math.floor(n * RECOVERY_HIT_WORK_MAX_SHARE);
    return reps >= 1 ? { ...b, herhalingen: reps } : { ...b, herhalingen: 1, duration: Math.floor(b.duration * RECOVERY_HIT_WORK_MAX_SHARE) };
  });
  if (!blokken.some(b => b.type === 'work' && b.duration > 0)) return null;
  return { date, type: s.type, sessionType: s.sessionType, aiGenerated: true, source: 'planner',
    title: `Kort: ${run ? runSessionTitle(s.sessionType, blokken) : sessionTitle(s.sessionType, blokken)}`,
    targetTSS: Math.round(run ? calcRunSessionTSS(blokken) : calcSessionTSS(blokken)), duration: calcSessionDuration(blokken), blokken,
    ...(s.workout ? { workout: { ...s.workout } } : {}), ...(run ? { runQuality: true } : {}), recoveryHit: true };
}

// Vlaggen uit het eventprofiel (engine eventWorkForWeek, canon "Specificiteit
// per eventtype"). Ze veranderen alleen de inhoud van sessies die de solver al
// plaatst; duur, zone en TSS blijven gelijk, dus urenbudget en dagplafond ook.
const CLIMB_TYPES = new Set(['threshold', 'race_pace', 'sweetspot', 'tempo_blocks', 'race_sim']);
function applyClimbBlocks(session, sessionType, cadence) {
  const work = session.blokken.find(b => b.type === 'work' && b.herhalingen);
  if (!work) return false;
  work.structuur = `Klimblok: bergop (of op de trainer met hoge weerstand), zittend op ${cadence[0]}-${cadence[1]} rpm`
    + (sessionType === 'race_sim' ? '; oefen de fueling van de wedstrijddag' : '');
  work.cadenceRpm = [...cadence];
  session.title = `Klimblokken: ${session.title}`;
  return true;
}
function applyHillWork(session) {
  const work = session.blokken.find(b => b.type === 'work' && b.herhalingen);
  if (!work) return false;
  work.structuur = 'Bergop: houd de inspanning van dit tempo vast (hartslag of RPE) en laat het tempo los; rustig terug naar beneden';
  session.title = `Heuvel: ${session.title}`;
  return true;
}
// Loopvolume na WB4 (besluit Pieter 2026-12-21): een vast loopformat vult het
// slot niet meer, dus de kwaliteitsloop houdt minuten over van wat het
// loopbudget hem toekende. Die minuten komen als Z2-blok direct na de laatste
// herhaling, vóór de uitloop. Ze blijven zo binnen het slot (dagplafond) en
// binnen het weekbudget, en de lange loop houdt zijn eigen regels (EP4-lengte
// en sprongregel); de andere lopen zijn herstellopen in Z1 en blijven dat.
const RUN_Z2_TAIL_MIN = 5; // keuze: korter dan 5 min is geen zinvol Z2-blok
function addRunZ2Tail(session, minutes, thresholdPace) {
  if (!session || !(minutes >= RUN_Z2_TAIL_MIN)) return false;
  const i = session.blokken.findIndex(b => b.type === 'cooldown');
  if (i < 0) return false;
  const z = runPaceZones(thresholdPace).Z2;
  session.blokken.splice(i, 0, { type: 'work', zone: 'Z2', duration: minutes, paceMinSec: z[0], paceMaxSec: z[1],
    structuur: 'Z2 aansluitend: rustig duurtempo, houdt je loopvolume op peil' });
  session.duration = calcSessionDuration(session.blokken);
  session.targetTSS = Math.round(calcRunSessionTSS(session.blokken));
  session.title = `${runSessionTitle(session.sessionType, session.blokken)} + ${minutes} min Z2`;
  return true;
}
// Splitst minuten bergaf af van het Z2-blok van de lange loop. Zelfde zone en
// tempo, dus duur, afstand en TSS blijven gelijk. Te kort: geen afdaalblok.
function applyDownhill(session, minutes) {
  const i = session.blokken.findIndex(b => b.type === 'work' && b.zone === 'Z2' && !b.herhalingen);
  if (i < 0 || session.blokken[i].duration < minutes + 10) return false;
  const z2 = session.blokken[i];
  session.blokken.splice(i, 1, { ...z2, duration: z2.duration - minutes },
    { ...z2, duration: minutes, structuur: 'Bergaf: rustig en gecontroleerd, korte passen; dosis groeit per fase (gewenning aan afdalen)' });
  return true;
}

// Lange rit en lange loop starten met 10 min Z1 (buildEnduranceBlocks).
function enduranceTSSForMinutes(min, tssFn) {
  const warm = Math.min(10, min);
  return tssFn(warm, 'Z1') + tssFn(Math.max(0, min - warm), 'Z2');
}
function enduranceMinutesForTSS(tss, tssFn, ifTable) {
  const warmTSS = tssFn(10, 'Z1');
  return 10 + Math.max(0, tss - warmTSS) / (ifTable.Z2 * ifTable.Z2 * 100) * 60;
}
// Lengte van de lange rit/loop uit het engine-aandeel, binnen de
// eventrichtlijn (target_min) en nooit langer dan het slot (urenbudget hard).
// De richtlijn geldt alleen in gewone build- en piekweken (canon: de lange
// rit groeit in de opbouw); in base, herstel, taper en raceweek telt alleen
// het aandeel, zodat de lagere weekbelasting niet door één rit opgeheven wordt.
function longTargetFor(longCfg, mesocycle) {
  const t = longCfg && longCfg.target_min;
  return t && !mesocycle.is_deload && (mesocycle.phase === 'build' || mesocycle.phase === 'peak') ? t : null;
}
function longSessionMinutes(shareMinutes, target, slotMinutes) {
  let want = shareMinutes;
  const t = target;
  if (t) want = Math.min(Math.max(want, t[0]), t[1]);
  return Math.max(0, Math.min(Math.round(want), slotMinutes));
}

// Groot genoeg zodat de sessieduur nooit TSS-gebonden is: alleen maxDur (het
// toegewezen minutenbudget) begrenst de gebouwde loopsessie.
const RUN_TSS_SENTINEL = 9999;
// Kortste loop waarvoor de bibliotheek een format heeft (L-HER-Z1, L-DUU-Z2).
const RUN_LIBRARY_MIN = 20;
// Hoogste loopzone (Z6, herhalingswerk); lopen kent geen dagplafond.
const RUN_ZONES_MAX = 6;

// Puur. mesocycle is één rij uit buildMacrocycle. slots is
// [{ slot_date, minutes, modalities, time_of_day, start_time? }]. state is { ftp,
// thresholdPace, runProfile (engine.computeRunProfile), runBaseline, runAcwr,
// rideProfile (engine.computeRideProfile), ftpStatus (engine.ftpStatus) }.
// Zonder rideProfile gelden de opbouwregels van het fietsen (FIE) niet: de
// solver verdeelt dan het weekdoel over alle fietsdagen.
// Zonder runProfile plaatst de solver geen lopen: zonder historie is er geen
// grens om een loopweek op te bouwen. existingSessions
// is { 'YYYY-MM-DD': [session] } in week_plan-vorm. Retourneert
// { sessions, prescriptions, diagnostics }.
// Rol van een vaste fiets- of loopinstantie in het weekplan. Nieuwe instanties
// dragen fixedRole (fixedInstanceFor); oudere, al opgeslagen instanties niet:
// dan uit de zwaarste werkzone en de duur, met dezelfde drempels als
// fixedSessionRole.
function _fixedRoleOfSession(s, modality = 'cycling') {
  if (s.fixedRole) return { hard: !!s.fixedRole.hard, long: !!s.fixedRole.long };
  const zones = (s.blokken || []).map(b => Number(String(b.zone || '').slice(1)) || 0);
  return fixedSessionRole({ modality, zone: 'Z' + (zones.length ? Math.max(...zones) : 2), duration: s.duration || 0 });
}

// Puur. Minuten waar de lange loop naartoe groeit (canon:LOP-20), of null. Bij
// een lang doel de bovenkant van de richtlijn uit het eventprofiel.
function runGoalLongMinutes(event, profile, longTarget) {
  if (longTarget) return longTarget[1];
  const km = event && event.sport === 'running' ? RUN_GOAL_LONG_RUN_KM[event.preset] : null;
  return km ? Math.ceil(km * profile.paceSecPerKm / 60) : null;
}

function solveWeek(mesocycle, slots, state, existingSessions, params, nowMs) {
  const weekStart = mesocycle.week_start;
  const weekEnd = new Date(dateToUTCms(weekStart) + 6 * 86400000).toISOString().split('T')[0];
  const today = todayISO(nowMs);
  const inWindow = date => date >= weekStart && date <= weekEnd;

  // C8: dagbeperkingen door doelen (engine computeMacrocycle, event_days).
  // Op een wedstrijddag (blocked) plant de planner niets; rond B- en C-doelen
  // geldt een zoneplafond voor fietsen en geen geplande loop. canon:PER-30:
  // in het herstelvenster na een doel (reason after_event) mag een rustige
  // loop, behalve op een dag zonder lopen (noRun); geen lange of kwaliteitsloop.
  const eventDays = mesocycle.event_days || {};
  const recoveryRunOnly = d => !!eventDays[d] && eventDays[d].reason === 'after_event' && !eventDays[d].noRun && !eventDays[d].opener;
  const raceDates = Object.keys(eventDays).filter(d => eventDays[d].blocked && inWindow(d) && d >= today);
  // C8b: openerdagen per sport van het doel.
  const openerDates = Object.keys(eventDays).filter(d => eventDays[d].opener && inWindow(d) && d >= today).sort();
  const openerSport = d => (eventDays[d].opener.sport === 'running' ? 'running' : 'cycling');
  // De opener is de enige sessie van die dag: geen kracht en geen sessie in
  // de andere duursport ernaast.
  const openerDateSet = new Set(openerDates);
  const openerPrescription = (date, session, modality) => ({
    prescribed_date: date,
    session_type: 'opener',
    target_duration_min: session.duration,
    target_tss: session.targetTSS,
    target_if: session.duration > 0 ? +Math.sqrt(session.targetTSS / (session.duration / 60 * 100)).toFixed(3) : 0,
    blocks: session.blokken,
    mesocycle: { phase: mesocycle.phase, mesocycleWeek: mesocycle.week_index, isRecoveryWeek: mesocycle.is_deload, weeksToEvent: mesocycle.weeks_to_event ?? null },
    distribution_model: mesocycle.distribution_model,
    rationale: `opener vóór ${eventDays[date].opener.priority}-doel ${eventDays[date].opener.name || ''}`.trim(),
    modality,
  });

  // Stap 1: venster.
  const windowSlots = (slots || [])
    .filter(s => inWindow(s.slot_date) && s.slot_date >= today && !(eventDays[s.slot_date] && eventDays[s.slot_date].blocked))
    .slice()
    .sort((a, b) => a.slot_date === b.slot_date
      ? (slotTime(a) || '').localeCompare(slotTime(b) || '')
      : a.slot_date.localeCompare(b.slot_date));

  const diagnostics = { zoneCeilings: {}, placed: [], skipped: [], constraints: [], unplacedTSS: 0, budget: {} };
  for (const d of raceDates) {
    diagnostics.constraints.push({ kind: 'event_day', date: d, detail: eventDays[d].reason });
  }
  const sessions = {};
  const prescriptions = [];
  const addSession = (date, session, modality) => {
    if (!sessions[date]) sessions[date] = [];
    sessions[date].push(session);
    diagnostics.placed.push({ date, modality });
  };

  // EP4: eventprofiel van deze week (null = gedrag vóór EP4).
  const ep = mesocycle.event_profile || null;
  const epSport = ep ? ep.sport : null;
  const epLong = ep ? ep.long_session || null : null;
  const epStrength = ep ? ep.strength || null : null;
  // Bij een lang doel (lange sessie groeit naar de eventduur, of spierbehoud
  // actief) ligt de dag van de lange rit/loop vóór de krachtplaatsing vast.
  const epWork = ep ? ep.event_work || null : null;
  const epB2B = epWork && epSport === 'cycling' ? epWork.back_to_back : null;
  const reserveLong = !!(ep && ((epLong && epLong.grows_to_event) || epStrength || epB2B));

  // Stap 2: bezetting. Bestaande sessies blijven ongewijzigd, tellen als
  // bezetting van hun datum plus modaliteit en als interferentiebron met hun
  // eigen tijd (sessionTime als aanwezig, anders DEFAULT_SLOT_HOUR).
  const occupiedByDate = {};
  // Beenbelasting (C5m): uitgevoerde Hevy-workouts plus bestaande geplande
  // krachtsessies, geschat uit de eigen Hevy-historie. Lichte sessies vallen weg.
  const legHistory = legLoadHistory(state.hevyWorkouts || [], state.templatesById || {});
  const legsEvents = legLoadEvents({ weekPlan: existingSessions || {}, hevyWorkouts: state.hevyWorkouts || [],
                                     templatesById: state.templatesById || {}, nowMs });
  const existingStrength = []; // krachtsessies in deze week, zonder gemiste
  let existingLegsInWindow = 0;
  let existingEnduranceTSSInWindow = 0; // fietsen + lopen delen dezelfde PMC-as

  for (const [date, sessOnDate] of Object.entries(existingSessions || {})) {
    if (!occupiedByDate[date]) occupiedByDate[date] = new Set();
    for (const s of sessOnDate) {
      const modality = sessionModality(s);
      occupiedByDate[date].add(modality);

      const legs = !s.missed && isPlannedLegsSession(s, legHistory);
      if (inWindow(date) && legs) existingLegsInWindow++;
      if (inWindow(date) && isStrength(s) && !s.missed) existingStrength.push({ date, s, id: s.strengthTrainingId || null, legs });
      if (modality === 'running' && inWindow(date)) {
        existingEnduranceTSSInWindow += s.targetTSS || 0;
      }
      if (modality === 'cycling' && inWindow(date)) {
        existingEnduranceTSSInWindow += s.targetTSS || 0;
      }
    }
  }

  // canon:PER-27: vaste fiets- en loopsessies met een rol. Hard telt als
  // harde sessie (stap 5 en 7), lang is de lange rit of lange loop van de week.
  const fixedRides = [];
  const fixedRuns = [];
  for (const [date, sessOnDate] of Object.entries(existingSessions || {})) {
    if (!inWindow(date)) continue;
    for (const s of sessOnDate) {
      if (!s || s.source !== 'fixed') continue;
      const mod = sessionModality(s);
      if (mod === 'cycling') fixedRides.push({ date, s, modality: mod, role: _fixedRoleOfSession(s, mod) });
      if (mod === 'running') fixedRuns.push({ date, s, modality: mod, role: _fixedRoleOfSession(s, mod) });
    }
  }
  const longest = list => list.filter(r => r.role.long)
    .reduce((best, r) => (!best || (r.s.duration || 0) > (best.s.duration || 0)) ? r : best, null);
  const fixedHardRides = fixedRides.filter(r => r.role.hard);
  const fixedHardRuns = fixedRuns.filter(r => r.role.hard);
  const fixedLong = longest(fixedRides);
  const fixedLongRun = longest(fixedRuns);
  for (const r of [...fixedRides, ...fixedRuns]) {
    if (r.date < today) continue;
    const noun = r.modality === 'running' ? 'loop' : 'rit';
    if (r.role.hard || r.role.long) {
      diagnostics.constraints.push({ kind: 'fixed_role', date: r.date, title: r.s.title, modality: r.modality, hard: r.role.hard, long: r.role.long,
        detail: `vaste ${noun} telt als ${[r.role.hard && 'harde', r.role.long && 'lange'].filter(Boolean).join(' en ')} sessie` });
    }
    if (r.s.fixedAdjust) {
      diagnostics.constraints.push({ kind: 'fixed_adjusted', date: r.date, ...r.s.fixedAdjust, modality: r.modality, title: r.s.fixedAdjust.baseTitle || r.s.title,
        detail: `${r.s.fixedAdjust.fromZone} -> ${r.s.fixedAdjust.toZone} (${r.s.fixedAdjust.reason})` });
    }
  }

  // Harde sessies rond en in deze week die al vaststaan of gedaan zijn: een
  // nieuwe harde sessie houdt daar canon:PER-23 afstand van, ook over de
  // weekgrens heen.
  const minDaysBetweenHIT = (params.minHoursBetweenHit || MIN_HOURS_BETWEEN_HIT) / 24;
  const hardDates = Object.entries(existingSessions || {}).flatMap(([date, list]) =>
    Math.abs(daysBetween(date, date < weekStart ? weekStart : weekEnd)) <= 6 + minDaysBetweenHIT && (list || []).some(s => isHardSession(s)
      || (s && !s.missed && s.source === 'fixed' && ['cycling', 'running'].includes(sessionModality(s)) && _fixedRoleOfSession(s, sessionModality(s)).hard)) ? [date] : []);
  const nearHard = date => hardDates.some(d => Math.abs(daysBetween(d, date)) < minDaysBetweenHIT);
  // Eerder deze week al hard gereden of gelopen (vaste sessies tellen verderop).
  const doneHardInWeek = Object.entries(existingSessions || {}).reduce((t, [date, list]) =>
    t + (inWindow(date) ? (list || []).filter(s => s && s.source !== 'fixed' && isHardSession(s)).length : 0), 0);
  // canon:PLA-03: de stap volgt uit de harde sessies van de weken hiervoor.
  const hardHistory = state.rideProfile || state.runProfile ? hardSessionHistory(existingSessions, weekStart, today) : [];
  const stepBase = { history: hardHistory, progression: state.progression || null, level: mesocycle.level, phase: mesocycle.phase,
                     weekStart, prevEventDate: mesocycle.prev_event_date || null, gap: state.gap || null };
  const inTaperWeek = mesocycle.phase === 'taper' || mesocycle.phase === 'race_week';
  // canon:PER-05: de korte prikkel van een herstelweek is de laatste harde sessie
  // van dit blok. Niet na een A-doel, in een week met een wedstrijd, bij gekozen
  // rust of bij slecht herstel (canon:PLA-06).
  const shortHit = mesocycle.is_deload && RECOVERY_HIT_SESSIONS > 0 && !mesocycle.post_event_recovery && mesocycle.accent && mesocycle.accent.block_start
    && !raceDates.length && state.intensity !== 'easy' && !state.poorRecovery && !hardDates.some(inWindow)
    ? (() => {
      const block = hardHistory.filter(e => e.date >= mesocycle.accent.block_start && !e.hold && e.status !== 'gemist');
      const own = block.filter(e => e.sport === (mesocycle.dominant_modality === 'running' ? 'loop' : 'fiets'));
      const last = own.pop() || block.pop();
      return last ? { sport: last.sport, session: last.session } : null;
    })() : null;

  // EP4: dag van de lange rit (fietsdoel) of lange loop (loopdoel): het
  // langste vrije slot van die modaliteit, bij gelijkstand het vroegste.
  // Een vaste lange rit of lange loop is zelf het anker (canon:PER-27).
  let longAnchor = null;
  const fixedAnchor = epSport === 'running' ? fixedLongRun : fixedLong;
  if (reserveLong && fixedAnchor) {
    longAnchor = { date: fixedAnchor.date, minutes: fixedAnchor.s.duration || 0,
                   ms: slotStartMs(fixedAnchor.date, sessionTime(fixedAnchor.s)), fixed: true };
  } else if (reserveLong) {
    const mod = epSport === 'running' ? 'running' : 'cycling';
    for (const s of windowSlots) {
      if (!(s.modalities || []).includes(mod) || (occupiedByDate[s.slot_date] || new Set()).has(mod)) continue;
      if ((mod === 'running' || state.rideProfile) && eventDays[s.slot_date]) continue;
      if (!longAnchor || s.minutes > longAnchor.minutes) longAnchor = s;
    }
    if (longAnchor) longAnchor = { date: longAnchor.slot_date, minutes: longAnchor.minutes,
                                   ms: slotStartMs(longAnchor.slot_date, slotTime(longAnchor)), slot: longAnchor };
  }
  // Back-to-back (meerdaagse koers): fietsslot op de dag na de lange rit, anders
  // de dag ervoor. Ligt net als de lange rit vast vóór kracht en harde dagen.
  let b2bDate = null;
  if (epB2B && longAnchor) {
    for (const off of [1, -1]) {
      const d = new Date(dateToUTCms(longAnchor.date) + off * 86400000).toISOString().split('T')[0];
      if (windowSlots.some(s => s.slot_date === d && (s.modalities || []).includes('cycling')
          && !(occupiedByDate[d] || new Set()).has('cycling'))) { b2bDate = d; break; }
    }
    if (!b2bDate) diagnostics.constraints.push({ kind: 'back_to_back_no_slot', date: longAnchor.date,
      detail: 'Geen fietsslot op de dag na of vóór de lange rit' });
  }

  // Stap 3: kracht. strengthWeek.js kiest de trainingen en de tijdvakken volgens
  // de canondomeinen INT en KRA; hier komen ze in de week.
  const strengthFirst = isStrengthGoal(mesocycle.dominant_type);
  const settings = state.settings || {};
  const withMs = s => ({ ...s, ms: slotStartMs(s.slot_date, slotTime(s)), slot: s });
  const occupied = (date, modality) => (occupiedByDate[date] || new Set()).has(modality);
  // Met een eigen gekozen aantal geldt dat; anders het lagere van de canon en
  // van het eventprofiel, dat het urenbudget meeweegt (EP4, spierbehoud).
  const strengthWanted = epStrength && !mesocycle.strength_chosen
    ? Math.min(epStrength.full_body_target, mesocycle.strength_sessions) : mesocycle.strength_sessions;
  const strengthTarget = Math.max(0, strengthWanted - existingStrength.length);

  // Tijdvakken waar fietsen of lopen nog kan. Bij een krachtdoel vult duur wat overblijft.
  const enduranceSlots = windowSlots.filter(s => (s.modalities || []).some(m => (m === 'cycling' || m === 'running') && !occupied(s.slot_date, m))).map(withMs);
  // Dagen van de lange sessie en van wedstrijden: elke groep moet minstens een
  // tijdvak overhouden zonder zware benen in de 48 uur ervoor. canon:INT-09
  const longGroups = raceDates.map(d => [{ slot: null, ms: slotStartMs(d, RACE_START) }]);
  for (const f of [fixedLong, fixedLongRun]) {
    if (f && f.date >= today) longGroups.push([{ slot: null, ms: slotStartMs(f.date, sessionTime(f.s)) }]);
  }
  if (longAnchor && !longAnchor.fixed) longGroups.push([longAnchor]);
  else if (!longAnchor && !(mesocycle.dominant_modality === 'running' ? fixedLongRun : fixedLong)) {
    const mod = mesocycle.dominant_modality === 'running' ? 'running' : 'cycling';
    const options = enduranceSlots.filter(s => (s.modalities || []).includes(mod) && !occupied(s.slot_date, mod) && !eventDays[s.slot_date]);
    const longestMin = Math.max(0, ...options.map(s => s.minutes));
    if (options.length) longGroups.push(options.filter(s => s.minutes === longestMin));
  }

  const strengthCandidates = windowSlots.filter(s =>
    (s.modalities || []).includes('strength') && !occupied(s.slot_date, 'strength')
    && !openerDateSet.has(s.slot_date)).map(withMs);
  const usedStrengthSlots = new Set();
  // Minuten die een geplande loop al van een slot gebruikt (sleutel = het slot
  // uit windowSlots). Een slot voor fietsen én lopen heeft één tijdvak: de
  // fietsverdeling krijgt alleen wat de loop overlaat.
  const runMinutesBySlot = new Map();
  // Starttijden van alle krachttrainingen: binnen 6 uur blijft duur rustig (canon:INT-05).
  const strengthStarts = existingStrength.filter(e => sessionTime(e.s)).map(e => slotStartMs(e.date, sessionTime(e.s)));
  const note = (kind, extra = {}) => diagnostics.constraints.push({ kind, date: null, ...extra });

  if (strengthTarget > 0) {
    const withEndurance = strengthFirst && mesocycle.endurance_sessions !== 0
      && (enduranceSlots.length > 0 || Object.entries(existingSessions || {}).some(([d, list]) => inWindow(d) && list.some(s => ['cycling', 'running'].includes(sessionModality(s)))));
    const trainings = weekTrainings({ row: mesocycle, settings, weekPlan: existingSessions || {}, hevyWorkouts: state.hevyWorkouts || [],
      templatesById: state.templatesById || {}, today, sessions: strengthTarget, withEndurance, legHistory, weekEnd, existing: existingStrength });
    const short = strengthCandidates.filter(s => s.minutes < MIN_STRENGTH_SLOT);
    if (short.length) note('strength_slot_too_short', { minutes: Math.max(...short.map(s => s.minutes)), need: MIN_STRENGTH_SLOT });
    // EP4: geen kracht op de dag van de lange sessie of van de tweede lange dag.
    const reserved = s => !!longAnchor && (s.slot_date === longAnchor.date || s.slot_date === b2bDate);
    const longFree = (s, t) => t.load.loadClass === 'light' || !longAnchor || !(longAnchor.ms >= s.ms && longAnchor.ms - s.ms < LEGS_BEFORE_LONG_MS);
    if (longAnchor) {
      const kept = strengthCandidates.filter(s => s.minutes >= MIN_STRENGTH_SLOT
        && (reserved(s) || !(trainings.lists(1)[0] || []).every(t => longFree(s, t.build(s)))));
      if (kept.length) note('strength_kept_from_long', { date: longAnchor.date,
        detail: `${kept.length} krachtslot(s) zonder zware benen: binnen ${LEGS_BEFORE_LONG_MS / 3600000} u vóór of op de dag van de lange sessie` });
    }
    // canon:INT-11: hoogstens 2 beensessies naast duur, 1 vanaf de piek. Een eigen
    // schema volgt PeakForm zoals het is.
    const legSessions = ['base', 'build'].includes(mesocycle.phase) ? CANON.LEG_SESSIONS_BUILD : CANON.LEG_SESSIONS_RACE;
    // canon:INT-13: een harde dag blijft vrij, tenzij een vaste rit of loop of een wedstrijd die al is.
    const wantHard = strengthFirst || mesocycle.is_deload || state.intensity === 'easy'
      || fixedHardRides.length || fixedHardRuns.length || raceDates.length ? 0 : 1;
    const { chosen, room } = placeTrainings({
      trainings, candidates: strengthCandidates, endurance: enduranceSlots, long: longGroups, legsEvents, strengthStarts,
      goalFirst: strengthFirst, wantHard,
      maxLegs: strengthFirst || trainings.own ? Infinity : Math.max(0, legSessions - existingLegsInWindow),
      blocked: reserved,
    });
    for (const { slot, training } of chosen) {
      usedStrengthSlots.add(slot.slot);
      strengthStarts.push(slot.ms);
      const { split, minutes, load, fields } = training;
      const session = Object.assign(buildStrengthSession(slot.slot_date, split, minutes, slot.time_of_day), fields);
      const lighter = session.strengthLighter;
      if (lighter) session.title += ', lichte week';
      if (split === 'full' && epStrength && !session.strengthSource && !lighter) {
        session.strengthTarget = { setsPerExercise: epStrength.sets_per_exercise, rpe: epStrength.rpe, legsVolume: epStrength.legs_volume };
      }
      addSession(slot.slot_date, session, 'strength');
      if (load.loadClass !== 'light') legsEvents.push({ date: slot.slot_date, startMs: slot.ms, ...load });
      if (training.short) note('strength_plan_long', { date: slot.slot_date, title: session.title, minutes: slot.minutes });
      prescriptions.push({
        prescribed_date: slot.slot_date,
        session_type: split,
        target_duration_min: minutes,
        target_tss: null,
        target_if: null,
        blocks: [],
        mesocycle: { phase: mesocycle.phase, mesocycleWeek: mesocycle.week_index, isRecoveryWeek: mesocycle.is_deload, weeksToEvent: mesocycle.weeks_to_event ?? null },
        distribution_model: mesocycle.distribution_model,
        rationale: session.strengthTarget
          ? `Kracht full body: spierbehoud richting lang doel, ${epStrength.sets_per_exercise.join('-')} werksets per oefening op RPE ${epStrength.rpe.join('-')}, beenvolume laag`
          : session.title,
        modality: 'strength',
      });
    }
    if (trainings.lighter && chosen.length) note('strength_lighter', { rule: trainings.lighter.rule });
    const wanted = Math.min(trainings.count, strengthTarget) + existingStrength.length;
    const placed = chosen.length + existingStrength.length;
    if (chosen.length < room) note('strength_reduced', { placed, wanted }); // canon:INT-13
    else if (placed < wanted) note('strength_no_slot', { placed, wanted, detail: `${placed} van ${wanted} krachttrainingen geplaatst` });
    // canon:KRA-28: niet in een lichtere week, bij een beginnersstart, een herstart of vanaf de piek.
    else if (!strengthFirst && mesocycle.strength_sessions === 1 && ['base', 'build'].includes(mesocycle.phase)
      && !trainings.lighter && trainings.stage === 'normal') note('strength_once');
  }
  if (epStrength && strengthWanted > 0) {
    const placedFull = prescriptions.filter(p => p.modality === 'strength' && p.session_type !== 'upper').length + existingStrength.length;
    if (placedFull < epStrength.full_body_min) {
      diagnostics.constraints.push({ kind: 'strength_min_not_met', date: null,
        detail: `${placedFull} van minimaal ${epStrength.full_body_min} krachtsessie(s) geplaatst` });
    }
  }

  // Stap 4: zoneplafonds. Vervangt maxZoneForDate.
  const remainingCyclingSlots = windowSlots
    .filter(s => (s.modalities || []).includes('cycling')
      && !usedStrengthSlots.has(s)
      && !(occupiedByDate[s.slot_date] || new Set()).has('cycling'))
    .map(s => {
      const legsZone = enduranceCeiling(slotStartMs(s.slot_date, slotTime(s)), legsEvents, strengthStarts);
      const maxZone = eventDays[s.slot_date] ? Math.min(legsZone, eventDays[s.slot_date].maxZone) : legsZone;
      diagnostics.zoneCeilings[s.slot_date] = maxZone;
      return Object.assign({}, s, { maxZone, slot: s });
    });

  // Stap 5: lopen.
  const hitGapDays = (params.minHoursBetweenHit || MIN_HOURS_BETWEEN_HIT) / 24;
  // EP4: kwaliteitsloop van het profieltype bij een loopdoel. canon:PER-27:
  // een vaste harde loop is die kwaliteitsloop al.
  // canon:PER-31: de atleet koos rustig, dus geen harde sessie en geen versnellingen.
  const easyOnly = state.intensity === 'easy';
  const runHitWanted = !easyOnly && epSport === 'running' && !mesocycle.is_deload && (ep.hit_types || []).find(t => RUN_HIT_TYPES.has(t));
  const runHitReplaced = !!(runHitWanted && fixedHardRuns.length);
  const rp = state.runProfile || null;
  // Al vaste lopen in deze week: nog open sessies, plus uitgevoerde waarvan de
  // activiteit niet in het profiel zit. Gedane lopen telt het profiel zelf.
  const plannedRuns = [];
  let runQualityInWeek = false;
  const doneRunDates = new Set(rp ? rp.done.map(r => r.date) : []);
  for (const [date, list] of Object.entries(existingSessions || {})) {
    if (!inWindow(date)) continue;
    for (const s of list) {
      if (sessionModality(s) !== 'running' || s.missed) continue;
      if (s.runQuality || s.sessionType === 'strides') runQualityInWeek = true;
      const done = s.matchedActivityId != null || s.unplanned || s.completionScore !== undefined;
      if (done ? !doneRunDates.has(date) : date >= today) plannedRuns.push({ date, minutes: s.duration || 0 });
    }
  }

  // canon:LOP-05: de ACWR geeft hooguit een melding en houdt geen loop tegen.
  if (state.runAcwr && (state.runAcwr.status === 'high' || state.runAcwr.status === 'warn')) {
    diagnostics.constraints.push({ kind: 'acwr_warn', date: null, detail: `runAcwr=${state.runAcwr.acwr}` });
  }

  // C8b: loopopener vóór een A- of B-loopdoel, vóór de rest van het loopbudget.
  for (const d of openerDates.filter(x => openerSport(x) === 'running')) {
    if ((occupiedByDate[d] || new Set()).has('running')) continue;
    if (eventDays[d].noRun) {
      diagnostics.constraints.push({ kind: 'opener_no_slot', date: d, detail: 'herstel na vorig doel' });
      continue;
    }
    const slot = windowSlots.find(s => s.slot_date === d && (s.modalities || []).includes('running') && !usedStrengthSlots.has(s));
    const session = slot && slot.minutes >= OPENER_MIN_SLOT.running
      ? buildRunSession(d, 'opener', RUN_TSS_SENTINEL, slot.minutes, state.thresholdPace) : null;
    if (!session) {
      diagnostics.constraints.push({ kind: 'opener_no_slot', date: d,
        detail: slot ? `Loopslot ${slot.minutes} min, opener vraagt ${OPENER_MIN_SLOT.running}` : 'geen loopslot' });
      continue;
    }
    addSession(d, session, 'running');
    runMinutesBySlot.set(slot, session.duration);
    prescriptions.push(openerPrescription(d, session, 'running'));
    plannedRuns.push({ date: d, minutes: session.duration });
  }

  const runCandidatesRaw = windowSlots.filter(s =>
    (s.modalities || []).includes('running')
    && !(occupiedByDate[s.slot_date] || new Set()).has('running')
    && !usedStrengthSlots.has(s)
    && (!eventDays[s.slot_date] || recoveryRunOnly(s.slot_date)));

  const runnableCandidates = [];
  for (const cand of runCandidatesRaw) {
    const candMs = slotStartMs(cand.slot_date, slotTime(cand));
    let conflict = false;
    let suboptimal = false;
    for (const legs of legsEvents) {
      // eimdFlag van een gepláánde loop is altijd false: een geplande sessie
      // heeft geen hoogteprofiel, en gokken is hier niet toegestaan.
      const runDesc = { modality: 'running', isLegs: false, eimdFlag: false };
      const legsDesc = { modality: 'strength', isLegs: true, eimdFlag: false };
      const prev = candMs <= legs.startMs ? runDesc : legsDesc;
      const next = candMs <= legs.startMs ? legsDesc : runDesc;
      const required = requiredSeparationHours(prev, next, params).hours;
      const level = separationLevel(hoursBetweenMs(candMs, legs.startMs), required, params);
      if (level === 'conflict') { conflict = true; break; }
      if (level === 'suboptimaal') suboptimal = true;
    }
    if (conflict) {
      diagnostics.constraints.push({ kind: 'run_legs_conflict', date: cand.slot_date, detail: 'separationLevel conflict' });
      continue;
    }
    if (suboptimal) {
      diagnostics.constraints.push({ kind: 'run_legs_suboptimaal', date: cand.slot_date, detail: 'separationLevel suboptimaal' });
    }
    // canon:INT-08 en canon:INT-05: zelfde plafond als voor fietsen; canon:INT-09: geen lange loop.
    runnableCandidates.push({ ...cand, slot: cand, maxZone: enduranceCeiling(candMs, legsEvents, strengthStarts), afterLegs: legsBeforeLong(candMs, legsEvents) });
  }

  // canon:INT-15: naast een krachtdoel een vast aantal duursessies samen, verdeeld
  // over de sporten met een tijdvak; de hoofdsport eerst. Wat er al staat telt mee.
  const usedRunDates = new Set([...plannedRuns, ...(rp ? rp.done : [])].map(r => r.date));
  let enduranceLeft = null;
  if (strengthFirst && mesocycle.endurance_sessions != null) {
    const usedRides = new Set((state.rideProfile ? state.rideProfile.done : []).map(r => r.date));
    for (const [date, list] of Object.entries(existingSessions || {})) {
      if (inWindow(date) && list.some(s => sessionModality(s) === 'cycling' && !s.missed)) usedRides.add(date);
    }
    const left = Math.max(0, mesocycle.endurance_sessions - usedRunDates.size - usedRides.size);
    const room = { running: rp ? new Set(runnableCandidates.map(c => c.slot_date)).size : 0, cycling: new Set(remainingCyclingSlots.map(s => s.slot_date)).size };
    const [first, second] = mesocycle.discipline === 'running' ? ['running', 'cycling'] : ['cycling', 'running'];
    const forSecond = Math.min(room[second], Math.max(Math.floor(left / 2), left - room[first]));
    enduranceLeft = { [first]: Math.min(room[first], left - forSecond), [second]: forSecond };
  }

  const paceKnown = state.thresholdPace > 0;
  const runSessions = enduranceLeft ? enduranceLeft.running + usedRunDates.size : mesocycle.running_sessions ?? Math.ceil((mesocycle.running_minutes_cap || 0) / RUNNING_SESSION_MIN);
  if (!rp && runSessions > 0 && runnableCandidates.length) {
    diagnostics.constraints.push({ kind: 'run_profile_missing', date: null, detail: 'geen loopprofiel: geen loopsessies geplaatst' });
  } else if (rp && runSessions > 0 && (runnableCandidates.length || plannedRuns.length || rp.done.length)) {
    // EP4: bij een loopdoel met vastgelegde lange-loopdag krijgt die dag de lange duurloop.
    const epRun = epSport === 'running' ? ep : null;
    // Eén slot per dag: bij meerdere loopslots het langste.
    const candByDate = new Map();
    for (const c of runnableCandidates) {
      const best = candByDate.get(c.slot_date);
      if (!best || c.minutes > best.minutes || (c.minutes === best.minutes && c.maxZone > best.maxZone)) candByDate.set(c.slot_date, c);
    }
    // canon:PER-30: geen lange of kwaliteitsloop in het herstelvenster na een doel.
    const days = [...candByDate.values()].map(c => ({ date: c.slot_date, minutes: c.minutes, long: !recoveryRunOnly(c.slot_date) && !c.afterLegs }));

    // canon:LOP-04: sprongregel op afstand, vertaald naar minuten van een
    // duurloop (10 min Z1, dan Z2). Zonder tempo of afstanden rekent runPlan
    // met de duur.
    let maxRunMin = null;
    const base = state.runBaseline;
    if (paceKnown && base && classifyRunSpike(0, base).reliability === 'ok') {
      const perMin = z => (60000 / state.thresholdPace) * RUN_ZONE_IF[z];
      const capM = (1 + RUN_SPIKE_BAND.small) * base.longestM;
      maxRunMin = Math.floor(capM <= 10 * perMin('Z1') ? capM / perMin('Z1') : 10 + (capM - 10 * perMin('Z1')) / perMin('Z2'));
    }
    // canon:PLA-05: na een week zonder training is de lange loop een kwart korter.
    const gapRun = state.gap && state.gap.running;
    if (gapRun) maxRunMin = Math.min(maxRunMin ?? Infinity, gapRun.grow ? Math.floor(gapRun.longest * (1 + RUN_SPIKE_BAND.small)) : gapRun.longest);
    const longTarget = epRun && epLong ? longTargetFor(epLong, mesocycle) : null;
    const inTaper = mesocycle.phase === 'taper' || mesocycle.phase === 'race_week';
    const langDoel = !!epRun && epRun.key !== 'run_short';
    // canon:LOP-22: 4 x 45 minuten is geen plafond voor wie structureel meer loopt.
    // Alleen als lopen de hoofdsport is; bij een krachtdoel geldt canon:INT-15.
    const limits = !strengthFirst && mesocycle.dominant_modality === 'running'
      ? runWeekLimits(rp, { sessions: runSessions, minutes: mesocycle.running_minutes_cap, longGoal: langDoel, dayFactor: inTaper ? TAPER_DAY_FACTOR : 1 })
      : { sessions: runSessions, minutes: enduranceLeft ? runSessions * RUNNING_SESSION_MIN : mesocycle.running_minutes_cap, high: false };
    const week = { running_sessions: limits.sessions, running_minutes_cap: limits.minutes,
                   running_volume_factor: runVolumeFactor(mesocycle), is_deload: !!mesocycle.is_deload, loading: !inTaper && !strengthFirst };
    // canon:INT-08: tempo en intervallen pas als het plafond na de benen het toelaat;
    // de eerste versnellingen niet in de uren waarin alleen Z2 mag.
    const runQualityZone = paceKnown && runHitWanted ? HIT_MIN_ZONE[runHitWanted] || 4 : 3;
    const opts = {
      planned: plannedRuns, hasLong: !!fixedLongRun, longDate: fixedLongRun ? fixedLongRun.date : epRun && longAnchor ? longAnchor.date : null,
      // EP4: lengte uit het engine-aandeel van de loopminuten, binnen de eventrichtlijn.
      longWant: epRun && epLong ? (budget, slotMin) => longSessionMinutes(budget * epLong.share_of_week, longTarget, slotMin) : null,
      maxRunMin, hit: paceKnown && runHitWanted ? runHitWanted : null, hasQuality: runHitReplaced || runQualityInWeek, noQuality: easyOnly,
      // canon:LOP-09: minstens 2 dagen van de lange loop.
      qualityDay: (date, longDate) => candByDate.get(date).maxZone >= runQualityZone && (longDate == null || Math.abs(daysBetween(date, longDate)) >= RUN_QUALITY_LONG_GAP_DAYS)
        && !fixedHardRides.some(r => Math.abs(daysBetween(r.date, date)) < hitGapDays) && !nearHard(date),
      // canon:LOP-20: de lange loop groeit naar de afstand die het doel vraagt.
      longGoalMin: !inTaper && !strengthFirst && !gapRun ? runGoalLongMinutes(mesocycle.anchor_event, rp, longTarget) : null,
      // canon:PER-04: hoogstens tweederde van de laatste belastingsweek.
      // canon:PLA-05: wat er van de lange loop af gaat, komt niet bij de andere lopen.
      maxTotal: mesocycle.is_deload && state.recoveryMinutes ? state.recoveryMinutes.running
        : gapRun && !gapRun.grow && rp.referenceMinutes ? Math.max(gapRun.longest, Math.round(rp.referenceMinutes - gapRun.longest * (1 / MISSED_WEEK_LONG_FACTOR - 1))) : null,
    };
    const shortRun = shortHit && shortHit.sport === 'loop' && paceKnown ? shortHardSession(shortHit.session, weekStart, { thresholdPace: state.thresholdPace }) : null;
    if (shortRun) {
      opts.recoveryHitMin = shortRun.duration;
      opts.qualityDay = (date, longDate) => candByDate.get(date).maxZone >= (HIT_MIN_ZONE[shortRun.sessionType] || 4) && candByDate.get(date).minutes >= shortRun.duration
        && (longDate == null || Math.abs(daysBetween(date, longDate)) >= RUN_QUALITY_LONG_GAP_DAYS) && !nearHard(date);
    }
    // canon:PLA-03: de kwaliteitsloop wordt zo lang als zijn stap vraagt.
    const runZones = runPaceZones(state.thresholdPace);
    let holdStep = false;
    const stepRun = (date, maxDur) => (paceKnown && runHitWanted && !inTaperWeek ? stepWorkout('loop', runHitWanted, { ...stepBase, profile: epRun ? epRun.key : 'geen',
      zones: runZones, maxZone: RUN_ZONES_MAX, maxDur, holdStep, lighter: !!(date === today && state.lighterToday) }) : null);
    const setQualityMin = () => {
      const best = days.filter(d => d.long !== false).map(d => stepRun(d.date, d.minutes)).filter(Boolean).sort((a, b) => b.workout.niveau - a.workout.niveau)[0];
      // Taper en raceweek: ruimte voor de kortste vorm van het format.
      opts.qualityMin = best ? best.duration : !(paceKnown && runHitWanted && inTaperWeek) ? null
        : Math.min(...WORKOUT_LIBRARY.loop.filter(w => w.sessietype === runHitWanted && inList(mesocycle.phase, w.fasen)).map(workoutMinDuration));
      return best;
    };
    setQualityMin();
    let runPlan = planRunWeek(rp, week, days, opts);

    // WB4: format uit de loopbibliotheek. Lopen heeft geen dag-TSS maar een
    // minutenbudget; de doel-TSS voor de TSS+10%-regel is wat het slot onder de
    // switch opleverde, zodat een vast format de loopbelasting niet opdrijft.
    let progression = state.progression || null;
    const pickRun = (date, sType, dur) => {
      const lighter = date === today && state.lighterToday ? state.lighterToday : null;
      const step = sType === runHitWanted ? stepRun(date, dur) : null;
      if (step) return { lighter: step.step.reden === 'lichter' ? lighter : null, ...step };
      return { lighter, ...selectWorkout('loop', sType, {
        phase: mesocycle.phase, profile: epRun ? epRun.key : 'geen', level: mesocycle.level,
        maxZone: RUN_ZONES_MAX, maxDur: dur, zones: runZones,
        targetTSS: calcRunSessionTSS(buildRunSessionBlocks(sType, RUN_TSS_SENTINEL, dur, runZones)),
        progression, lighter: !!lighter,
      }) };
    };
    // canon:LOP-17: een zwaarder format en meer minuten niet in dezelfde week.
    // Om de beurt: na een week met een zwaarder format groeien de minuten en
    // blijft het niveau staan, anders blijven de minuten gelijk.
    const hardRun = runPlan.runs.find(r => r.kind === 'quality');
    if (hardRun && runPlan.growing && rp.quality.last > 0) {
      const { workout, step } = pickRun(hardRun.date, runHitWanted, hardRun.minutes);
      if (workout && workout.niveau > rp.quality.last) {
        if (rp.quality.raised && step) {
          holdStep = true;
          setQualityMin();
          runPlan = planRunWeek(rp, week, days, opts);
        } else if (rp.quality.raised) {
          const key = progressionKey('loop', workout.energiesysteem);
          progression = { ...progression, [key]: { ...((progression || {})[key] || {}), niveau: rp.quality.last } };
        } else runPlan = planRunWeek(rp, week, days, { ...opts, hold: true });
      }
    }
    diagnostics.budget.running = { budgetMinutes: runPlan.budget, mode: runPlan.mode, referenceMinutes: rp.referenceMinutes };
    for (const { kind, date = null, ...extra } of runPlan.notes) {
      diagnostics.constraints.push({ kind, date, ...extra, ...(kind === 'run_quality_no_slot'
        ? { detail: `Geen loopslot voor ${runHitWanted} op ${RUN_QUALITY_LONG_GAP_DAYS}+ dagen van de lange loop` } : {}) });
    }
    if (runPlan.runs.length && limits.high && !inTaper) diagnostics.constraints.push({ kind: 'run_volume_high', date: null });
    if (runPlan.runs.length && rp.injury) diagnostics.constraints.push({ kind: 'run_injury', date: null });
    if (runPlan.runs.length && !paceKnown && runPlan.mode === 'loper') {
      diagnostics.constraints.push({ kind: 'no_threshold_pace', date: null, detail: 'Geen drempeltempo: lopen op gevoel' });
    }
    // canon:LOP-14: advies, nooit een blokkade.
    const loopdagen = new Set([...runPlan.runs, ...plannedRuns, ...rp.done].map(r => r.date)).size;
    if (mesocycle.dominant_modality === 'running' && !inTaper && loopdagen > 0 && loopdagen < (langDoel ? RUN_DAYS_ADVISED : 2)) {
      diagnostics.constraints.push({ kind: 'run_days_advice', date: null, dagen: loopdagen, langDoel });
    }

    const RUN_KIND_LABEL = { long: 'lange duurloop', easy: 'herstelloop', strides: 'rustige loop met versnellingen' };
    for (const r of runPlan.runs) {
      const cand = candByDate.get(r.date);
      let kind = r.kind, session, runNote = '';
      if (kind === 'quality' && shortRun) session = { ...shortRun, date: r.date };
      else if (kind === 'runwalk') session = buildRunWalkSession(r.date, runPlan.stap);
      else if (kind === 'strides') session = buildStridesSession(r.date, r.minutes);
      else {
        const build = sType => {
          const pick = pickRun(r.date, sType, r.minutes);
          const built = buildRunSession(r.date, sType, RUN_TSS_SENTINEL, r.minutes, state.thresholdPace, pick.workout, pick.workout ? pick.doelniveau : null);
          const past = built && built.duration <= r.minutes;
          if (!pick.workout && !(past && r.minutes < RUN_LIBRARY_MIN)) diagnostics.constraints.push({ kind: 'library_no_fit', date: r.date, detail: `loop ${sType}: ${pick.reason}` });
          else if (pick.lighter) diagnostics.constraints.push({ kind: 'lighter_format', date: r.date, detail: `loop ${sType}: ${pick.lighter.reden}` });
          return { pick, built: past ? built : null };
        };
        const easyType = k => (k === 'long' && r.minutes >= RUN_LIBRARY_MIN ? 'endurance' : 'recovery');
        let res = build(kind === 'quality' ? runHitWanted : easyType(kind));
        // Past het harde format niet in de toegestane minuten: rustig lopen.
        if (!res.built && kind === 'quality') { kind = 'easy'; res = build('recovery'); }
        session = res.built;
        if (!session) continue;
        if (kind === 'quality') {
          session.runQuality = true;
          if (res.pick.step) session.planStep = res.pick.step;
          // Vrijgekomen minuten van een kwaliteitsformat als Z2 (niet bij een
          // lichter format vandaag: dat is juist bedoeld om minder te doen).
          const freed = r.minutes - session.duration;
          if (res.pick.workout && !res.pick.lighter && addRunZ2Tail(session, freed, state.thresholdPace)) {
            runNote = `, ${freed} min Z2 aansluitend`;
            diagnostics.constraints.push({ kind: 'run_z2_tail', date: r.date, detail: `${freed} min Z2 aansluitend` });
          }
          if (epWork && epWork.hill_work && applyHillWork(session)) runNote += ', bergop';
        }
        if (kind === 'long' && epWork && epRun && epWork.downhill_min) {
          if (applyDownhill(session, epWork.downhill_min)) runNote = `, ${epWork.downhill_min} min bergaf`;
          else diagnostics.constraints.push({ kind: 'downhill_no_room', date: r.date, detail: `Lange loop te kort voor ${epWork.downhill_min} min bergaf` });
        }
        if (kind === 'long' && longTarget && r.minutes < longTarget[0] && cand.minutes < longTarget[0]) {
          diagnostics.constraints.push({ kind: 'long_session_short', date: r.date, detail: `Langste loopslot ${cand.minutes} min, richtlijn ${longTarget[0]}-${longTarget[1]} min` });
        }
      }

      const label = session.recoveryHit ? 'korte prikkel in de herstelweek' : kind === 'quality' ? `${RUN_HIT_LABEL[runHitWanted]} — ${mesocycle.phase}`
        : kind === 'runwalk' ? `beginnersschema stap ${runPlan.stap} van ${RUN_WALK_PROGRAM.length}` : RUN_KIND_LABEL[kind];
      if (kind === 'quality') hardDates.push(r.date);
      addSession(r.date, session, 'running');
      runMinutesBySlot.set(cand.slot, session.duration);
      prescriptions.push({
        prescribed_date: r.date,
        session_type: session.sessionType,
        target_duration_min: session.duration,
        target_tss: session.targetTSS,
        target_if: session.duration > 0 ? +Math.sqrt(session.targetTSS / (session.duration / 60 * 100)).toFixed(3) : 0,
        blocks: session.blokken,
        mesocycle: { phase: mesocycle.phase, mesocycleWeek: mesocycle.week_index, isRecoveryWeek: mesocycle.is_deload, weeksToEvent: mesocycle.weeks_to_event ?? null },
        distribution_model: mesocycle.distribution_model,
        rationale: label + runNote,
        modality: 'running',
      });
    }
  }

  // Stap 6: fiets-TSS-budget. Hardlopen zit in enduranceDailyETL en deelt dus
  // dezelfde PMC-as als fietsen; dit is één budget, en dat is het enige punt
  // waar de twee kanalen wél optellen. Kracht doet hier niet aan mee.
  const placedRunningTSS = prescriptions
    .filter(p => p.modality === 'running')
    .reduce((s, p) => s + (p.target_tss || 0), 0);
  // C8: elke wedstrijddag in het venster houdt EVENT_DAY_TSS_RESERVE van het
  // weekbudget vrij, zodat de rest van de week niet het hele weekdoel krijgt.
  // C8b: per wedstrijddag de verwachte belasting uit de engine (race_tss).
  const raceReserve = raceDates.reduce((sum, d) =>
    sum + (typeof eventDays[d].race_tss === 'number' ? eventDays[d].race_tss : EVENT_DAY_TSS_RESERVE), 0);
  let restTSS = Math.max(0, mesocycle.endurance_tss_target - placedRunningTSS - existingEnduranceTSSInWindow - raceReserve);
  diagnostics.budget.cycling = { restTSS, raceReserve };
  const fixedTSS = fixedRides.reduce((t, r) => t + (r.s.targetTSS || 0), 0);
  if (fixedTSS > 0 && fixedTSS + raceReserve > mesocycle.endurance_tss_target) {
    diagnostics.constraints.push({ kind: 'fixed_over_budget', date: null, fixedTSS, weekTarget: mesocycle.endurance_tss_target,
      detail: `vaste ritten ${fixedTSS} TSS boven weekdoel ${mesocycle.endurance_tss_target}` });
  }

  // Stap 7: distributie. Analoog aan buildPlan stap 7 en 8a-10; buildPlan
  // blijft ongewijzigd en blijft de solver die productie draait tot C5b.
  // De streefverdeling is engine-uitvoer (C5j). Een rij zonder distribution
  // (handgebouwde testrij) krijgt hem uit dezelfde engine-functie.
  const isDeload = !!mesocycle.is_deload;
  const dominantType = mesocycle.dominant_type || 'base';
  const distribution = mesocycle.distribution ||
    weekDistribution(mesocycle.distribution_model, mesocycle.phase, dominantType, isDeload);

  // GOAL_PROFILES kent geen 'strength'/'running'/'composition'-sleutel; als
  // dominant_type daarop uitkomt is er geen HIT-regel gedefinieerd en valt
  // hitType terug op null (geen HIT), conservatiever dan crashen.
  let hitType = (isDeload || !GOAL_PROFILES[dominantType]) ? null : resolveHitType(dominantType, mesocycle.phase);
  // EP4: bij een fietsdoel bepaalt het eventprofiel het type harde sessie.
  const epBike = epSport === 'cycling' ? ep : null;
  // Een fietsdoel zonder profielvelden krijgt het tijdritplan (canon
  // "Specificiteit per eventtype"): dezelfde harde sessies per fase als het
  // profiel Drempel en constant, uit de engine.
  const ttHits = !ep && dominantType === 'event' && mesocycle.dominant_modality === 'cycling'
    ? (EVENT_PROFILES.threshold_steady.hit[mesocycle.phase] || null) : null;
  // canon:PER-22: het accent van het blok, als de weekrij dat draagt. Bij een
  // loopdoel gaat het accent over het lopen.
  const accentHits = mesocycle.accent && dominantType !== 'event' && dominantType === mesocycle.goal_type ? mesocycle.accent.types
    : mesocycle.accent && ttHits ? mesocycle.accent.types : null;
  const epHits = accentHits ? (isDeload ? [] : accentHits) : epBike ? (ep.hit_types || []) : (ttHits || []);
  if (hitType !== null && epHits.length) hitType = epHits[0];
  const hitMinZone = (epBike || ttHits || accentHits) && hitType ? (HIT_MIN_ZONE[hitType] || 4) : (hitType === 'vo2max' ? 5 : 4);

  let cyclingDays = remainingCyclingSlots
    .map(s => ({ date: s.slot_date, maxDuration: s.minutes - (runMinutesBySlot.get(s.slot) || 0), maxZone: s.maxZone, timeOfDay: slotTime(s),
                 shared: runMinutesBySlot.has(s.slot) }))
    .filter(d => !d.shared || d.maxDuration >= MIN_SHARED_RIDE_MIN)
    .sort((a, b) => a.date.localeCompare(b.date));
  // Eén rit per dag, in het langste fietsvak: een dag heeft per sport hoogstens
  // één actief voorschrift.
  cyclingDays = cyclingDays.filter(d => cyclingDays.find(x => x.date === d.date
    && x.maxDuration === Math.max(...cyclingDays.filter(y => y.date === d.date).map(y => y.maxDuration))) === d);

  // C8b: fietsopener vóór een A- of B-fietsdoel. De dag doet niet mee in de
  // verdeling hieronder; de openerbelasting gaat van het weekbudget af.
  for (const d of openerDates.filter(x => openerSport(x) === 'cycling')) {
    if ((occupiedByDate[d] || new Set()).has('cycling')) continue;
    const day = cyclingDays.find(x => x.date === d);
    if (!day || day.maxDuration < OPENER_MIN_SLOT.cycling) {
      diagnostics.constraints.push({ kind: 'opener_no_slot', date: d,
        detail: day ? `Fietsslot ${day.maxDuration} min, opener vraagt ${OPENER_MIN_SLOT.cycling}` : 'geen fietsslot' });
      continue;
    }
    const session = buildSession(d, 'opener', 0, day.maxDuration, state.ftpStatus ? state.ftpStatus.ftp : state.ftp);
    addSession(d, session, 'cycling');
    prescriptions.push(openerPrescription(d, session, 'cycling'));
    restTSS = Math.max(0, restTSS - session.targetTSS);
    cyclingDays = cyclingDays.filter(x => x !== day);
  }
  cyclingDays = cyclingDays.filter(x => !openerDateSet.has(x.date));

  // canon:INT-15: het langste vak en daarna de dagen met de meeste ruimte na de benen.
  if (enduranceLeft) {
    const longestFirst = [...cyclingDays].sort((a, b) => b.maxDuration - a.maxDuration || b.maxZone - a.maxZone || a.date.localeCompare(b.date));
    const [long, ...rest] = longestFirst;
    const keep = [long, ...rest.sort((a, b) => b.maxZone - a.maxZone || b.maxDuration - a.maxDuration || a.date.localeCompare(b.date))].slice(0, enduranceLeft.cycling);
    cyclingDays = cyclingDays.filter(d => keep.includes(d));
  }
  // Het plafond van het vak waarin de rit valt; een dag kan twee vakken hebben.
  for (const d of cyclingDays) diagnostics.zoneCeilings[d.date] = d.maxZone;

  // Fietsweek volgens de canon (domein FIE, ridePlan.js): beginschema en
  // herstart liggen in minuten vast; anders begrenst het profiel de ritdagen,
  // de minuten en wat er hard mag.
  const longBikeDate = epBike && longAnchor ? longAnchor.date : null;
  const nearFixedHard = date => [...fixedHardRides, ...fixedHardRuns].some(r => Math.abs(daysBetween(r.date, date)) < minDaysBetweenHIT);
  const ftpNow = state.ftpStatus || { ftp: state.ftp > 0 ? state.ftp : null, fresh: state.ftp > 0 };
  const plannedRides = [];
  const doneRideDates = new Set(state.rideProfile ? state.rideProfile.done.map(r => r.date) : []);
  for (const [date, list] of Object.entries(existingSessions || {})) {
    if (!inWindow(date)) continue;
    for (const s of list) {
      if (sessionModality(s) !== 'cycling' || s.missed) continue;
      const done = s.matchedActivityId != null || s.unplanned || s.completionScore !== undefined;
      if (done ? !doneRideDates.has(date) : date >= today) plannedRides.push({ date, minutes: s.duration || 0 });
    }
  }
  for (const p of prescriptions) if (p.modality === 'cycling') plannedRides.push({ date: p.prescribed_date, minutes: p.target_duration_min });
  // canon:PER-26: de lange rit komt op de ruimste dag van deze week, liever niet
  // op een dag rond een doel. canon:INT-09: bij gelijke ruimte zonder zware benen.
  const afterLegs = d => legsBeforeLong(slotStartMs(d.date, d.timeOfDay), legsEvents);
  const roomiestDay = list => {
    const free = list.filter(d => !eventDays[d.date]);
    return (free.length ? free : list).reduce((b, d) => (!b || d.maxDuration > b.maxDuration
      || (d.maxDuration === b.maxDuration && afterLegs(b) && !afterLegs(d)) ? d : b), null);
  };
  let ridePlan = null;
  if (state.rideProfile && (cyclingDays.length || plannedRides.length)) {
    const longestSlot = roomiestDay(cyclingDays);
    const raceSport = d => ((mesocycle.events || []).find(e => e.date === d) || {}).sport || 'cycling';
    ridePlan = planRideWeek(state.rideProfile, {
      novice: (mesocycle.cycling_level || mesocycle.level) === 'novice', is_deload: isDeload,
      taperFactor: mesocycle.phase === 'race_week' ? RACE_WEEK_LOAD_FACTOR : mesocycle.phase === 'taper' ? TAPER_LOAD_FACTOR : 1,
      race: raceDates.some(d => raceSport(d) === 'cycling'),
    }, cyclingDays.map(d => ({ date: d.date, minutes: d.maxDuration })), {
      planned: plannedRides, ftp: ftpNow,
      keep: [...new Set([longBikeDate, b2bDate, fixedLong || !longestSlot ? null : longestSlot.date].filter(Boolean))],
      hardOk: date => (cyclingDays.find(d => d.date === date) || {}).maxZone >= hitMinZone && !nearFixedHard(date) && !nearHard(date),
    });
    for (const n of ridePlan.notes) diagnostics.constraints.push({ date: null, ...n });
    if (ridePlan.exact) { restTSS = 0; cyclingDays = []; }
    else {
      cyclingDays = cyclingDays.filter(d => ridePlan.days.has(d.date)).map(d => ({ ...d, maxDuration: ridePlan.days.get(d.date) }));
      // Minutenplafond als belasting: per rit 10 min Z1, de rest Z2.
      if (ridePlan.budget != null) {
        const warm = Math.min(ridePlan.budget, 10 * cyclingDays.length);
        restTSS = Math.min(restTSS, Math.floor(blockTSS(warm, 'Z1') + blockTSS(ridePlan.budget - warm, 'Z2')));
      }
      if (ridePlan.budget === 0) cyclingDays = [];
    }
  }
  const mayGoHard = !easyOnly && (!ridePlan || ridePlan.hard);
  const rideDatesInWeek = new Set([...cyclingDays, ...plannedRides, ...(state.rideProfile ? state.rideProfile.done : [])].map(d => d.date));
  diagnostics.budget.cycling.restTSS = restTSS;

  let hitCount = 0;
  if (!isDeload && mayGoHard) {
    if (dominantType === 'maintenance') {
      hitCount = Math.min(2, params.maxHitSessionsPerWeek);
    } else if (hitType !== null) {
      hitCount = Math.min(Math.max(1, Math.round(restTSS * distribution.high / HIT_SESSION_TSS)), params.maxHitSessionsPerWeek);
    }
    // canon:PER-31: gekozen intensiteit; de kwaliteitsloop van deze week telt mee.
    if (hitCount > 0 && state.intensity) {
      const twice = state.intensity === 'hard' && rideDatesInWeek.size >= INTENSITY_HARD_MIN_RIDES;
      hitCount = twice ? Math.min(INTENSITY_HARD_HIT_SESSIONS, params.maxHitSessionsPerWeek) : INTENSITY_NORMAL_HIT_SESSIONS;
      if (state.intensity === 'hard' && !twice) diagnostics.constraints.push({ kind: 'intensity_few_rides', date: null });
      hitCount = Math.max(0, hitCount - prescriptions.filter(p => p.modality === 'running' && RUN_HIT_TYPES.has(p.session_type)).length);
    }
    else if (hitCount > 0 && state.rideProfile && !strengthFirst) {
      // canon:PER-23: de kwaliteitsloop is een harde sessie van de week.
      hitCount = Math.max(0, hitCount - prescriptions.filter(p => p.modality === 'running' && RUN_HIT_TYPES.has(p.session_type)).length);
    }
    // canon:INT-15
    if (strengthFirst) {
      hitCount = Math.max(0, Math.min(hitCount, CANON.STRENGTH_GOAL_HARD_SESSIONS_MAX)
        - prescriptions.filter(p => p.modality === 'running' && RUN_HIT_TYPES.has(p.session_type)).length);
    }
    // C8: een wedstrijd is de harde sessie van die dag; hij vervangt er één.
    hitCount = Math.max(0, hitCount - raceDates.length);
    // canon:PER-27: een vaste harde rit vervangt er ook één, net als een
    // vaste harde loop die niet al de kwaliteitsloop verving (PER-23 telt
    // harde sessies per week, niet per sport).
    if (state.rideProfile) hitCount = Math.max(0, hitCount - doneHardInWeek);
    const extraHardRuns = Math.max(0, fixedHardRuns.length - (runHitReplaced ? 1 : 0));
    hitCount = Math.max(0, hitCount - fixedHardRides.length - extraHardRuns);
  }

  const isExtraDay = d => !!(ridePlan && ridePlan.extraDates && ridePlan.extraDates.includes(d.date));
  const b2bDay = epBike && b2bDate ? cyclingDays.find(d => d.date === b2bDate) || null : null;
  const fixedLongIsAnchor = !!(fixedLong && fixedLong.date === longBikeDate);
  const ridesInWeek = rideDatesInWeek.size;
  const cyclingWeekTSS = restTSS + plannedRides.reduce((t, r) => t + enduranceTSSForMinutes(r.minutes, blockTSS), 0);
  const extraTSS = d => Math.round(enduranceTSSForMinutes(d.maxDuration, blockTSS));
  const dayAssignment = new Map();
  const dayTargetTSS = new Map();
  const dayPick = new Map(); // format volgens de stap van het plan (canon:PLA-03)
  let hitDays = [], b2b = null, shortRide = null;
  if (ridePlan && !ridePlan.exact) distributeFromProfile();
  else distributeByShare();

  // Zonder rithistorie: vaste aandelen van het weekdoel per dag.
  function distributeByShare() {
    // canon:INT-09: ligt er een beensessie binnen 48 uur vóór een ritdag, dan gaat de
    // lange rit naar de langste dag zonder benen ervoor, en blijft die dag rustig
    // zolang er een andere dag voor de harde rit is.
    const freshLong = !longBikeDate && !fixedLong && cyclingDays.some(afterLegs)
      ? cyclingDays.filter(d => !afterLegs(d)).reduce((best, d) => (!best || d.maxDuration > best.maxDuration) ? d : best, null) : null;
    const otherHit = freshLong && cyclingDays.some(d => d !== freshLong && d.maxZone >= hitMinZone && !isExtraDay(d) && !nearFixedHard(d.date));
    const eligibleHIT = cyclingDays.filter(d => d.maxZone >= hitMinZone && d.date !== longBikeDate && d !== b2bDay && !(otherHit && d === freshLong)
      && !isExtraDay(d) && !nearFixedHard(d.date));
    hitDays = selectSpreadDays(eligibleHIT, hitCount, minDaysBetweenHIT);
    const hitDaySet = new Set(hitDays);

    const nonHitDays = cyclingDays.filter(d => !hitDaySet.has(d));
    // canon:PER-27: met een vaste lange rit plant de planner geen tweede.
    const longestDay = fixedLong ? null : ((longBikeDate && nonHitDays.find(d => d.date === longBikeDate))
      || nonHitDays.find(d => d === freshLong)
      || nonHitDays.reduce((best, d) => (!best || d.maxDuration > best.maxDuration) ? d : best, null));
    // Een rit kort na de benen wordt dan niet alsnog langer dan de lange.
    if (freshLong && longestDay === freshLong) {
      for (const d of cyclingDays) if (afterLegs(d)) d.maxDuration = Math.min(d.maxDuration, freshLong.maxDuration);
    }
    // canon:FIE-09: bij hoogstens drie ritten mag de lange rit tot de helft van de
    // fietsweek zijn en verdelen de andere wat overblijft, zodat er niets van het
    // weekdoel blijft liggen; één rit is de hele week. Daarboven geldt canon:PER-26.
    const fewRides = ridesInWeek <= RIDE_FEW_DAYS_MAX;
    const fewRidesLongTSS = ridesInWeek === 1 ? restTSS : Math.min(restTSS, Math.round(cyclingWeekTSS * RIDE_FEW_DAYS_LONG_SHARE));
    const otherDayCap = fewRides ? Infinity : Math.round(restTSS * OTHER_DAY_MAX_LOAD_SHARE);
    let longestDayTSS = !longestDay ? 0 : fewRides ? fewRidesLongTSS : Math.round(restTSS * LONGEST_DAY_LOAD_SHARE);
    let longType = 'endurance';
    if (longestDay && epBike && epLong) {
      // EP4: aandeel van het weekbudget uit de engine (35% of 50%), en bij een
      // lang doel binnen 60-75% van de eventduur; nooit langer dan het slot.
      const shareMin = enduranceMinutesForTSS(restTSS * epLong.share_of_week, blockTSS, ZONE_IF);
      const target = longTargetFor(epLong, mesocycle);
      const min = longSessionMinutes(shareMin, target, longestDay.maxDuration);
      longestDayTSS = target
        ? Math.min(Math.round(enduranceTSSForMinutes(min, blockTSS)), restTSS)
        : Math.max(Math.round(restTSS * epLong.share_of_week), fewRides ? fewRidesLongTSS : 0);
      if (target && longestDay.maxDuration < target[0]) {
        diagnostics.constraints.push({ kind: 'long_session_short', date: longestDay.date,
          detail: `Langste fietsslot ${longestDay.maxDuration} min, richtlijn ${target[0]}-${target[1]} min` });
      }
      // Canon, profiel Lang: tempoblokken laat in de lange rit in build en piek.
      if (epLong.grows_to_event && !isDeload && mayGoHard
          && (mesocycle.phase === 'build' || mesocycle.phase === 'peak')) longType = 'long_tempo';
    }

    b2b = b2bDay && ((longestDay && longestDay.date === longBikeDate) || fixedLongIsAnchor) ? b2bDay : null;
    const otherNonHit = nonHitDays.filter(d => d !== longestDay && d !== b2b);
    // canon:FIE-10: een extra ritdag krijgt precies zijn korte duur; de andere
    // dagen verdelen wat overblijft.
    const extraDays = otherNonHit.filter(isExtraDay);
    const allOther = [...hitDays, ...otherNonHit].filter(d => !isExtraDay(d));
    const totalOtherDur = allOther.reduce((s, d) => s + d.maxDuration, 0) || 1;
    let remainingRestTSS = Math.max(0, restTSS - longestDayTSS - extraDays.reduce((t, d) => t + extraTSS(d), 0));

    if (longestDay) {
      dayAssignment.set(longestDay, longType);
      const capZ2 = Math.round((longestDay.maxDuration / 60) * ZONE_IF['Z2'] ** 2 * 100);
      dayTargetTSS.set(longestDay, Math.min(longestDayTSS, capZ2));
    }
    if (b2b) {
      // Tweede lange dag: Z2, een vast deel van de lange rit, binnen het slot en
      // uit hetzelfde weekbudget (de rest van de week krijgt dat deel minder).
      const capZ2 = Math.round((b2b.maxDuration / 60) * ZONE_IF['Z2'] ** 2 * 100);
      const longTSS = longestDay ? dayTargetTSS.get(longestDay) : (fixedLong.s.targetTSS || 0);
      const tss = Math.min(Math.round(longTSS * epB2B.second_day_fraction), capZ2, remainingRestTSS);
      dayAssignment.set(b2b, 'endurance');
      dayTargetTSS.set(b2b, Math.max(15, tss));
      remainingRestTSS = Math.max(0, remainingRestTSS - tss);
    }

    for (const [i, d] of hitDays.entries()) {
      // EP4: de tweede harde dag krijgt het tweede profieltype als het plafond dat toelaat.
      const alt = i > 0 && epHits[i] && d.maxZone >= (HIT_MIN_ZONE[epHits[i]] || 4) ? epHits[i] : null;
      dayAssignment.set(d, alt || hitType || 'endurance');
      const prop = d.maxDuration / totalOtherDur;
      const feasible = Math.round((d.maxDuration / 60) * ZONE_IF['Z' + Math.min(d.maxZone, 4)] ** 2 * 100);
      const tss = Math.min(Math.round(remainingRestTSS * prop), feasible, otherDayCap);
      dayTargetTSS.set(d, Math.max(20, tss));
    }

    const sortedOtherNonHit = [...otherNonHit].sort((a, b) => {
      if (b.maxZone !== a.maxZone) return b.maxZone - a.maxZone;
      return b.maxDuration - a.maxDuration;
    });
    const totalOtherMin = otherNonHit.reduce((s, d) => s + d.maxDuration, 0);
    const midBudgetMin = strengthFirst ? 0 : Math.round(totalOtherMin * distribution.mid); // canon:INT-15
    let midUsedMin = 0;

    for (const d of sortedOtherNonHit) {
      let sType;
      if (d.maxZone <= 2 || !mayGoHard || isExtraDay(d)) {
        sType = 'endurance';
      } else if (midUsedMin < midBudgetMin) {
        sType = d.maxZone >= 4 ? 'sweetspot' : 'tempo';
        midUsedMin += Math.round(d.maxDuration * 0.7);
      } else {
        sType = 'endurance';
      }
      dayAssignment.set(d, sType);
      const prop = d.maxDuration / totalOtherDur;
      const tssIfKey = sType === 'sweetspot' ? 'SS' : sType === 'tempo' ? 'Z3' : 'Z2';
      const ifv = ZONE_IF[tssIfKey];
      const feasible = Math.round((d.maxDuration / 60) * ifv * ifv * 100);
      const tss = Math.min(Math.round(remainingRestTSS * prop), feasible, otherDayCap);
      dayTargetTSS.set(d, isExtraDay(d) ? extraTSS(d) : Math.max(15, tss));
    }
  }

  // canon:PER-26, canon:PLA-03, canon:FIE-09, canon:PER-04. Eerst de lange rit op de
  // ruimste dag en de harde ritten met het format van hun stap; de rustige
  // ritten verdelen wat er van het weekdoel overblijft.
  function distributeFromProfile() {
    const profile = state.rideProfile;
    // Doel-TSS waarmee de bouwer precies tot maxDuration vult.
    const fillTSS = min => Math.ceil(rideTSS(min)) + 1;
    const rideTSS = min => (min > 0 ? enduranceTSSForMinutes(min, blockTSS) : 0);
    const rideMinutes = tss => Math.max(0, Math.floor(enduranceMinutesForTSS(tss, blockTSS, ZONE_IF)));
    const dayOf = date => cyclingDays.find(d => d.date === date) || null;
    // Minuten die een herstelweek nog mag vullen.
    let capMin = isDeload && state.recoveryMinutes
      ? Math.max(0, state.recoveryMinutes.total - [...prescriptions.filter(p => p.modality === 'running').map(p => p.target_duration_min),
        ...plannedRides.map(r => r.minutes), ...profile.done.map(r => r.minutes)].reduce((t, m) => t + m, 0)) : Infinity;

    // ── De lange rit ──
    let longDay = fixedLong ? null : (longBikeDate && dayOf(longBikeDate)) || roomiestDay(cyclingDays);
    let longDate = fixedLong ? fixedLong.date : longDay ? longDay.date : null;

    // ── Harde ritten: dag en format ──
    const spread = (a, b) => Math.abs(daysBetween(a, b)) >= minDaysBetweenHIT;
    const hitOk = d => !isExtraDay(d) && d !== b2bDay && !nearFixedHard(d.date) && !nearHard(d.date);
    const hardCap = ridesInWeek > 1 ? Math.round(cyclingWeekTSS * HARD_SESSIONS_MAX_WEEK_SHARE) : restTSS;
    const typeFor = (d, i) => (i > 0 && epHits[i] && d.maxZone >= (HIT_MIN_ZONE[epHits[i]] || 4) ? epHits[i] : hitType);
    const pickFor = (d, type, n) => {
      if (inTaperWeek) return null; // taper en raceweek: korte formats met vrije schaal
      const environment = workoutEnvironmentApplies('fiets', type) ? environmentFor(state.workoutEnvironment, d.date, 'cycling') : DEFAULT_WORKOUT_ENVIRONMENT;
      const ftp = environment === 'binnen' && state.ftpIndoor ? state.ftpIndoor : ftpNow.ftp;
      return stepWorkout('fiets', type, { ...stepBase, profile: epBike ? epBike.key : 'geen', environment, zones: zoneWatts(ftp),
        maxZone: d.maxZone, maxDur: d.maxDuration, maxTSS: hardCap / n, lighter: !!(d.date === today && state.lighterToday) });
    };
    const chooseHits = (n, onLongDay = cyclingDays.length === 1) => {
      const options = cyclingDays.filter(d => d.maxZone >= hitMinZone && hitOk(d) && (d !== longDay || onLongDay));
      let best = null;
      const walk = (from, chosen) => {
        if (chosen.length === n) {
          const picks = chosen.map((d, i) => pickFor(d, typeFor(d, i), n));
          const score = [chosen.filter(d => longDate && !spread(d.date, longDate)).length, -picks.reduce((t, p) => t + (p ? p.workout.niveau : 0), 0)];
          const k = best ? score.findIndex((x, j) => x !== best.score[j]) : 0;
          if (!best || (k >= 0 && score[k] < best.score[k])) best = { chosen, picks, score };
          return;
        }
        for (let i = from; i < options.length; i++) if (chosen.every(c => spread(c.date, options[i].date))) walk(i + 1, [...chosen, options[i]]);
      };
      walk(0, []);
      return best;
    };
    let hits = null;
    for (let n = hitCount; n > 0 && !hits; n--) hits = chooseHits(n);
    // canon:INT-15: bij kracht als hoofddoel houdt de ene harde rit de conditie vast.
    // Kan hij alleen op de ruimste dag, dan gaat hij voor de lange rit.
    if (!hits && hitCount > 0 && strengthFirst && longDay) {
      hits = chooseHits(1, true);
      if (hits) {
        longDay = roomiestDay(cyclingDays.filter(d => !hits.chosen.includes(d)));
        longDate = longDay ? longDay.date : null;
      }
    }
    hitDays = hits ? hits.chosen : [];
    let hardTSS = 0;
    hitDays.forEach((d, i) => {
      dayAssignment.set(d, typeFor(d, i));
      const pick = hits.picks[i];
      if (pick) { dayPick.set(d, pick); dayTargetTSS.set(d, pick.tss); hardTSS += pick.tss; }
    });
    // canon:PER-05: korte versie van de laatste harde rit van dit blok.
    if (shortHit && shortHit.sport === 'fiets' && ridePlan.hard && !hitDays.length) {
      const minZone = HIT_MIN_ZONE[shortHit.session.sessionType] || 4;
      const built = shortHardSession(shortHit.session, weekStart, { ftp: ftpNow.ftp });
      const options = !built ? [] : cyclingDays.filter(d => d !== longDay && hitOk(d) && d.maxZone >= minZone && d.maxDuration >= built.duration && built.duration <= capMin / 2);
      const day = options.sort((a, b) => (longDate ? spread(b.date, longDate) - spread(a.date, longDate) : 0) || a.date.localeCompare(b.date))[0];
      if (day) {
        shortRide = { ...built, date: day.date };
        dayAssignment.set(day, built.sessionType);
        dayTargetTSS.set(day, built.targetTSS);
        hardTSS += built.targetTSS;
        capMin -= built.duration;
      }
    }

    const easy = cyclingDays.filter(d => d !== longDay && !dayAssignment.has(d) && d !== b2bDay);
    const extraDays = easy.filter(isExtraDay);
    const others = easy.filter(d => !isExtraDay(d));
    // Harde ritten zonder vast format (taper, raceweek of een te kort vak) delen naar rato mee.
    const loose = hitDays.filter(d => !dayPick.has(d));

    // ── Lengte van de lange rit ──
    // canon:PLA-05: na een week zonder training is de lange rit een kwart korter en
    // groeit hij van daaruit weer.
    const gapRide = state.gap && state.gap.cycling;
    const longest = gapRide ? gapRide.longest : profile.longestMin || Math.round(profile.usualMin || 0);
    const longDaySlotMin = longDay ? longDay.maxDuration : 0;
    let longMin = 0;
    if (longDay) {
      const target = epBike && epLong ? epLong.target_min : null;
      const factor = isDeload ? RECOVERY_LOAD_FACTOR : mesocycle.phase === 'race_week' ? RACE_WEEK_LOAD_FACTOR
        : mesocycle.phase === 'taper' ? TAPER_LOAD_FACTOR : raceDates.length ? B_EVENT_WEEK_FACTOR : 1;
      let want = longest * factor;
      if (factor === 1 && !strengthFirst && !(gapRide && !gapRide.grow)) want = Math.max(longest * (1 + LONG_RIDE_GROWTH), longest + LONG_RIDE_GROWTH_MIN_MINUTES);
      if (target) want = Math.min(want, Math.max(longest, target[1]));
      // Ruimte in het weekdoel: hoogstens de helft van de fietsweek, en de
      // andere ritten houden een zinvolle duur. Zitten de andere dagen al vol,
      // dan mag de lange rit de rest hebben.
      const reserve = (others.length + loose.length) * rideTSS(MIN_SHARED_RIDE_MIN) + extraDays.reduce((t, d) => t + extraTSS(d), 0);
      const roomTSS = ridesInWeek === 1 ? restTSS
        : Math.min(Math.max(cyclingWeekTSS * RIDE_FEW_DAYS_LONG_SHARE, restTSS - hardTSS - [...others, ...loose, ...extraDays].reduce((t, d) => t + rideTSS(d.maxDuration), 0)), Math.max(restTSS - hardTSS - reserve, restTSS / Math.max(1, cyclingDays.length)));
      longMin = Math.max(Math.min(MIN_SHARED_RIDE_MIN, longDay.maxDuration),
        Math.floor(Math.min(want || Infinity, longDay.maxDuration, rideMinutes(roomTSS), ridesInWeek === 1 ? capMin : Math.max(MIN_SHARED_RIDE_MIN, capMin * RIDE_FEW_DAYS_LONG_SHARE))));
      const slotMin = Math.max(0, ...windowSlots.filter(s => s.slot_date === longDay.date && (s.modalities || []).includes('cycling')).map(s => s.minutes));
      if (target && longTargetFor(epLong, mesocycle) && slotMin < target[0]) {
        diagnostics.constraints.push({ kind: 'long_session_short', date: longDay.date,
          detail: `Langste fietsslot ${slotMin} min, richtlijn ${target[0]}-${target[1]} min` });
      }
      // Canon, profiel Lang: tempoblokken laat in de lange rit in build en piek.
      const longTempo = epBike && epLong && epLong.grows_to_event && !isDeload && mayGoHard && (mesocycle.phase === 'build' || mesocycle.phase === 'peak');
      longDay.maxDuration = longMin;
      dayAssignment.set(longDay, longTempo ? 'long_tempo' : 'endurance');
      dayTargetTSS.set(longDay, fillTSS(longMin));
      capMin -= longMin;
    }
    const longLimit = longDay ? longMin : fixedLong ? fixedLong.s.duration || Infinity : Infinity;
    // canon:PLA-05: wat er van de lange rit af gaat, komt niet bij de andere ritten.
    const cut = longDay && gapRide && !gapRide.grow
      ? Math.max(0, Math.round(Math.min(longDaySlotMin, longMin / MISSED_WEEK_LONG_FACTOR * (1 + LONG_RIDE_GROWTH))) - longMin) : 0;
    capMin -= cut;
    let left = Math.max(0, restTSS - hardTSS - (longDay ? rideTSS(longMin + cut) : 0));

    // Back-to-back: tweede lange dag, een vast deel van de eerste.
    b2b = b2bDay && ((longDay && longDay.date === longBikeDate) || fixedLongIsAnchor) ? b2bDay : null;
    if (b2b) {
      const base = longDay ? longMin : fixedLong.s.duration || 0;
      b2b.maxDuration = Math.floor(Math.min(b2b.maxDuration, base * epB2B.second_day_fraction, Math.max(MIN_SHARED_RIDE_MIN, rideMinutes(left))));
      dayAssignment.set(b2b, 'endurance');
      dayTargetTSS.set(b2b, fillTSS(b2b.maxDuration));
      left = Math.max(0, left - rideTSS(b2b.maxDuration));
    }
    // canon:FIE-10: een extra ritdag krijgt precies zijn korte duur.
    for (const d of extraDays) {
      d.maxDuration = Math.min(d.maxDuration, longLimit);
      dayAssignment.set(d, 'endurance');
      dayTargetTSS.set(d, fillTSS(d.maxDuration));
      left = Math.max(0, left - extraTSS(d));
      capMin -= d.maxDuration;
    }
    const looseWeight = loose.reduce((t, d) => t + d.maxDuration, 0);
    const looseTSS = looseWeight ? left * looseWeight / (looseWeight + others.reduce((t, d) => t + d.maxDuration, 0)) : 0;
    for (const d of loose) {
      const feasible = Math.round((d.maxDuration / 60) * ZONE_IF['Z' + Math.min(d.maxZone, 4)] ** 2 * 100);
      dayTargetTSS.set(d, Math.max(20, Math.min(Math.round(looseTSS * d.maxDuration / looseWeight), feasible)));
    }
    left = Math.max(0, left - loose.reduce((t, d) => t + dayTargetTSS.get(d), 0));

    // ── Rustige ritten: naar rato van de ruimte, nooit langer dan de lange ──
    let days = [...others].sort((a, b) => b.maxDuration - a.maxDuration || a.date.localeCompare(b.date));
    // Te weinig belasting over voor zinvolle ritten: dan een rit minder.
    while (days.length && (rideMinutes(left / days.length) < RIDE_MIN_USEFUL_MIN || capMin / days.length < RIDE_MIN_USEFUL_MIN)) {
      const d = days.pop();
      diagnostics.constraints.push({ kind: 'ride_no_budget', date: d.date });
    }
    const limit = d => Math.min(d.maxDuration, longLimit);
    const minutes = new Map(days.map(d => [d, 0]));
    let rest = Math.min(capMin, rideMinutes(left) + Math.max(0, days.length - 1) * 10 * (1 - RIDE_WARMUP_SHARE));
    for (let open = days; open.length && rest >= 1;) {
      const weight = open.reduce((t, d) => t + d.maxDuration, 0);
      const full = open.filter(d => minutes.get(d) + rest * d.maxDuration / weight >= limit(d));
      if (!full.length) { for (const d of open) minutes.set(d, minutes.get(d) + rest * d.maxDuration / weight); break; }
      for (const d of full) { rest -= limit(d) - minutes.get(d); minutes.set(d, limit(d)); }
      open = open.filter(d => !full.includes(d));
    }
    // Een middenbandrit (tempo) alleen als de verdeling dat vraagt, het blok zelf
    // nog geen middenband traint en de rust van canon:PER-23 blijft.
    const midAccent = epHits.some(t => MID_BAND_TYPES.has(t));
    const tempoOk = !strengthFirst && mayGoHard && !isDeload && !inTaperWeek && !state.intensity && !midAccent && !raceDates.length
      && hitDays.length + hardDates.filter(inWindow).length + 1 <= params.maxHitSessionsPerWeek
      && distribution.mid * [...minutes.values()].reduce((t, m) => t + m, longMin) >= TEMPO_MIN_WORK_MIN;
    const tempoDay = !tempoOk ? null : days.filter(d => d.maxZone >= 3 && !nearFixedHard(d.date) && !nearHard(d.date) && (!longDate || spread(d.date, longDate))
      && hitDays.every(h => spread(h.date, d.date))).sort((a, b) => minutes.get(b) - minutes.get(a) || a.date.localeCompare(b.date))[0] || null;
    for (const d of days) {
      const m = Math.floor(minutes.get(d));
      d.maxDuration = m;
      dayAssignment.set(d, d === tempoDay ? 'tempo' : 'endurance');
      dayTargetTSS.set(d, fillTSS(m));
    }
  }

  const climb = epBike && epWork && epWork.climb_blocks ? epWork.climb_blocks : null;
  const climbDate = climb ? (hitDays.find(d => CLIMB_TYPES.has(dayAssignment.get(d))) || {}).date || null : null;

  // Back-to-back als laatste bouwen: die Z2-rit vangt de afronding van de
  // intervalherhalingen op, zodat de week niet boven het weekdoel uitkomt.
  const buildOrder = b2b ? [...cyclingDays.filter(d => d !== b2b), b2b] : cyclingDays;
  let assignedTSSSum = 0;
  for (const d of buildOrder) {
    if (!dayAssignment.get(d)) continue;
    let sType = dayAssignment.get(d);
    const tTSS = b2b && d === b2b
      ? Math.max(15, Math.min(dayTargetTSS.get(d), restTSS - assignedTSSSum))
      : dayTargetTSS.get(d) || 30;
    // Past het kortste intervalformat niet in het slot, dan wordt het duurwerk.
    if (sType !== 'endurance' && !dayPick.has(d) && !(shortRide && shortRide.date === d.date) && buildSession(d.date, sType, tTSS, d.maxDuration, ftpNow.ftp).duration > d.maxDuration) {
      diagnostics.constraints.push({ kind: 'slot_too_short', date: d.date, detail: `${sType} past niet in ${d.maxDuration} min` });
      sType = 'endurance';
    }
    // WB2a (canon:PER-28): niveau uit de uitvoering; vandaag bij lage
    // readiness of diepe TSB een format één niveau lager.
    const lighter = d.date === today && state.lighterToday ? state.lighterToday : null;
    // WB5: omgeving per dag uit users.workout_environment, anders buiten.
    const envApplies = workoutEnvironmentApplies('fiets', sType);
    const environment = envApplies ? environmentFor(state.workoutEnvironment, d.date, 'cycling') : DEFAULT_WORKOUT_ENVIRONMENT;
    const selectie = {
      phase: mesocycle.phase, profile: epBike ? epBike.key : 'geen', level: mesocycle.level,
      maxZone: d.maxZone, maxDur: d.maxDuration, targetTSS: tTSS, lighter: !!lighter,
    };
    // canon:FIE-13: binnen een lager wattdoel als het zwaarder voelde dan bedoeld.
    const ftp = environment === 'binnen' && state.ftpIndoor ? state.ftpIndoor : ftpNow.ftp;
    if (environment === 'binnen' && state.ftpIndoor) diagnostics.constraints.push({ kind: 'ride_indoor', date: d.date });
    const step = dayPick.get(d) || null;
    const short = shortRide && shortRide.date === d.date ? shortRide : null;
    const pick = step || (short ? { workout: short.workout } : selectWorkout('fiets', sType, {
      ...selectie, zones: zoneWatts(ftp), progression: state.progression || null, environment,
    }));
    if (!pick.workout) diagnostics.constraints.push({ kind: 'library_no_fit', date: d.date, detail: `${sType}: ${pick.reason}` });
    else if (lighter) diagnostics.constraints.push({ kind: 'lighter_format', date: d.date, detail: `${sType}: ${lighter.reden}` });
    const session = short || buildSession(d.date, sType, step ? 1e6 : tTSS, d.maxDuration, ftp, pick.workout, pick.workout ? pick.doelniveau : null);
    if (step) session.planStep = step.step;
    // De selectie gaat mee, zodat Week en de coach het format bij een andere
    // omgeving opnieuw kunnen kiezen zonder de hele week te herplannen.
    if (envApplies && !short) Object.assign(session, { omgeving: environment, selectie });
    let rationale = short ? 'korte prikkel in de herstelweek' : cyclingRationale(sType, mesocycle);
    if (pick.workout && lighter) rationale += `, lichter format (${lighter.reden})`;
    if (d.date === climbDate && applyClimbBlocks(session, sType, climb.cadence_rpm)) {
      rationale += `, klimblokken op ${climb.cadence_rpm.join('-')} rpm`;
    }
    if (b2b && d.date === b2b.date) {
      const work = session.blokken.find(b => b.type === 'work');
      if (work) work.structuur = 'Tweede lange dag op rij: Z2 op vermoeide benen, zoals in een meerdaagse koers';
      session.title = `Back-to-back: ${session.title}`;
      rationale = `back-to-back: tweede lange dag naast de lange rit — ${mesocycle.phase}`;
    }
    addSession(d.date, session, 'cycling');
    assignedTSSSum += session.targetTSS;

    const targetIf = session.duration > 0
      ? +Math.sqrt(session.targetTSS / (session.duration / 60 * 100)).toFixed(3)
      : 0;

    prescriptions.push({
      prescribed_date: d.date,
      session_type: sType,
      target_duration_min: session.duration,
      target_tss: session.targetTSS,
      target_if: targetIf,
      blocks: session.blokken,
      mesocycle: { phase: mesocycle.phase, mesocycleWeek: mesocycle.week_index, isRecoveryWeek: mesocycle.is_deload, weeksToEvent: mesocycle.weeks_to_event ?? null },
      distribution_model: mesocycle.distribution_model,
      rationale,
      modality: 'cycling',
    });
  }

  diagnostics.unplacedTSS = Math.max(0, restTSS - assignedTSSSum);

  if (ridePlan) placeCanonRides();
  function placeCanonRides() {
    const cyclingMeso = { phase: mesocycle.phase, mesocycleWeek: mesocycle.week_index, isRecoveryWeek: mesocycle.is_deload, weeksToEvent: mesocycle.weeks_to_event ?? null };
    const load = s => ({ target_tss: s.targetTSS, target_if: s.duration > 0 ? +Math.sqrt(s.targetTSS / (s.duration / 60 * 100)).toFixed(3) : 0, blocks: s.blokken });
    for (const r of ridePlan.exact || []) {
      const session = buildSession(r.date, 'endurance', enduranceTSSForMinutes(r.minutes, blockTSS), r.minutes, ftpNow.ftp);
      if (ridePlan.mode === 'beginner') session.rideNovice = { week: ridePlan.week, min: r.schema, lang: r.lang };
      addSession(r.date, session, 'cycling');
      prescriptions.push({ prescribed_date: r.date, session_type: 'endurance', target_duration_min: session.duration, ...load(session),
        mesocycle: cyclingMeso, distribution_model: mesocycle.distribution_model, modality: 'cycling',
        rationale: ridePlan.mode === 'beginner' ? `beginschema week ${ridePlan.week}${r.lang ? ', lange rit' : ''}` : 'rustige rit na een pauze' });
    }

    // canon:FIE-07: het eerste blok in een rustige rit, liefst niet de lange.
    const rides = Object.entries(sessions).flatMap(([date, list]) => list.filter(s => s.type === 'cycling').map(s => ({ date, s })));
    if (ridePlan.reps && !easyOnly) {
      const isLong = r => rides.every(x => x.s.duration <= r.s.duration);
      const ok = rides.filter(r => r.s.sessionType === 'endurance' && r.s.duration >= FIRST_INTERVAL_MIN_RIDE
        && diagnostics.zoneCeilings[r.date] >= 3 && !nearFixedHard(r.date) && r.date !== b2bDate)
        .sort((a, b) => isLong(a) - isLong(b) || b.s.duration - a.s.duration || a.date.localeCompare(b.date));
      if (ok.length && applyFirstIntervals(ok[0].s, ridePlan.reps, ftpNow.ftp)) {
        const p = prescriptions.find(x => x.modality === 'cycling' && x.prescribed_date === ok[0].date);
        Object.assign(p, { session_type: 'first_interval', ...load(ok[0].s), rationale: cyclingRationale('first_interval', mesocycle) });
        diagnostics.constraints.push({ kind: 'ride_first_interval', date: ok[0].date });
      }
    }

    if (!rides.length) return;
    const note = (kind, extra = {}) => diagnostics.constraints.push({ kind, date: null, ...extra });
    if (ridePlan.mode === 'rijder') {
      if (!ftpNow.ftp) note('ride_no_ftp');
      else if (!ftpNow.fresh) note('ride_ftp_stale', { known: !!ftpNow.date });
      else if (!ridePlan.qualityReady) note('ride_quality_not_ready');
    }
    if (ridesInWeek === 1 && mesocycle.dominant_modality === 'cycling' && !raceDates.length) note('ride_days_advice');
    const minutes = rides.reduce((t, r) => t + r.s.duration, 0) + (state.rideProfile.done.reduce((t, r) => t + r.minutes, 0));
    if (ridePlan.mode === 'rijder' && ridePlan.referenceMinutes && minutes > ridePlan.referenceMinutes * RIDE_WEEK_GROWTH) note('ride_week_growth');
  }

  return { sessions, prescriptions, diagnostics };
}

// ─── C5b: plan_skeleton-realisatie voor solveWeek-output ─────────────────────
// plan_skeleton heeft precies één consument (buildPrescriptionBlock), die
// weeklyTSSTarget/tidMinutes/realizedDistribution leest. solveWeek levert die
// realisatie zelf niet, dus deze helper rekent hem na uit de prescriptions.
// Band-indeling identiek aan buildPlan FIX 3 en de R2-besluitlog: Z1/Z2 laag,
// Z3 midden, Z4 en hoger hoog, met als enige uitzondering het
// sweetspot-werkblok dat als midden telt. Kracht doet niet mee: geen zones,
// geen TSS. zoneToCategory splitst loop-Z4 bewust niet (R2-besluitlog), dus
// loopblokken volgen dezelfde indeling als fietsblokken.
function summarizeWeek(prescriptions) {
  let sumTSS = 0;
  const tidMinutes = { low: 0, mid: 0, high: 0 };

  for (const p of (prescriptions || [])) {
    if (p.modality !== 'cycling' && p.modality !== 'running') continue;
    sumTSS += p.target_tss || 0;
    const isSweetspot = p.session_type === 'sweetspot';
    for (const b of (p.blocks || [])) {
      const n = b.herhalingen || 1;
      const isSweetspotWork = isSweetspot && b.type === 'work' && b.zone === 'Z4';
      const cat = isSweetspotWork ? 'mid'
        : (b.zone === 'Z1' || b.zone === 'Z2') ? 'low'
        : b.zone === 'Z3' ? 'mid' : 'high';
      tidMinutes[cat] += b.duration * n;
      if (b.herstelBlok) {
        const hCat = (b.herstelBlok.zone === 'Z1' || b.herstelBlok.zone === 'Z2') ? 'low'
          : b.herstelBlok.zone === 'Z3' ? 'mid' : 'high';
        tidMinutes[hCat] += b.herstelBlok.duration * n;
      }
    }
  }
  tidMinutes.total = tidMinutes.low + tidMinutes.mid + tidMinutes.high;
  const weeklyTSSTarget = Math.round(sumTSS);

  const _t = tidMinutes.total || 1;
  const realizedDistribution = {
    low:  Math.round(tidMinutes.low  / _t * 100) / 100,
    mid:  Math.round(tidMinutes.mid  / _t * 100) / 100,
    high: Math.round(tidMinutes.high / _t * 100) / 100,
  };

  return { weeklyTSSTarget, tidMinutes, realizedDistribution };
}

// ─── M4b: vaste sessies ──────────────────────────────────────────────────────
// Een vaste sessie is een wekelijks terugkerende afspraak (clubrit, vaste
// krachtdag) die de atleet zelf vastlegt via keuzes, zonder vrije tekst:
// { id, day, modality, split?, hevyTitle?, hevyRoutineId?, zone?, duration,
// timeOfDay? }. Kracht heeft een algemene split of een eigen Hevy-workout; de
// beenbelasting van die workout komt uit de Hevy-historie. Ze wonen in
// users.patterns. De weekgenerator zet ze als source 'fixed' in het weekplan
// en geeft ze daarna als bestaande sessies aan solveWeek, die er net als bij
// handmatige sessies omheen plant (bezetting, kracht- en legsbudget,
// TSS-aftrek, fietsplafond via engine.cyclingCeilingAt).
const FIXED_DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const FIXED_MODALITIES = ['cycling', 'running', 'strength'];
const FIXED_SPLITS = ['push', 'pull', 'legs', 'full'];
const FIXED_ZONES = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5'];
const FIXED_DURATION_MIN = 10;
const FIXED_DURATION_MAX = 360;
const FIXED_SKIP_MAX = 26;
const HEVY_TITLE_MAX = 80;
const FIXED_REDUCED_ZONE = 'Z2';
const FIXED_ROLE_MODALITIES = new Set(['cycling', 'running']); // canon:PER-27
const NL_DAY_TO_EN = { maandag: 'monday', dinsdag: 'tuesday', woensdag: 'wednesday', donderdag: 'thursday', vrijdag: 'friday', zaterdag: 'saturday', zondag: 'sunday' };
const FIXED_ZONE_LABELS = { Z1: 'herstel', Z2: 'duur', Z3: 'tempo', Z4: 'drempel', Z5: 'VO2max' };
const FIXED_SPLIT_TITLES = { push: 'Kracht push', pull: 'Kracht pull', legs: 'Kracht benen', full: 'Kracht full body' };

function _fixedDay(day) {
  const d = String(day || '').trim().toLowerCase();
  if (FIXED_DAYS.includes(d)) return d;
  return NL_DAY_TO_EN[d] || null;
}

function _fixedTime(t) {
  if (typeof t !== 'string') return null;
  const m = t.match(/^(\d{1,2}):(\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

function _fixedDuration(v, fallback) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(FIXED_DURATION_MAX, Math.max(FIXED_DURATION_MIN, n));
}

// Eén invoer naar de vaste-sessievorm, of null als hij niet planbaar is.
// Leest drie vormen: de nieuwe (modality), de PPL-vinkjes uit Instellingen
// ({ day: 'monday', type: 'gym', split: 'push' }) en het oude
// patronenformulier ({ day: 'Donderdag', type: 'Wielrennen (buiten)', duration }).
// Uit het oude formulier wordt alleen het gekozen type gelezen, nooit de vrije
// omschrijving; duursessies krijgen dan Z2 en reviewZone, zodat de tab vraagt
// om de intensiteit te controleren. Zwemmen en Overig plant de solver niet en
// vallen weg.
function normalizeFixedSession(p) {
  if (!p || typeof p !== 'object') return null;
  const day = _fixedDay(p.day);
  if (!day) return null;

  let modality = null, split = null, hevyTitle = null, zone = null, reviewZone = false;
  if (p.modality !== undefined) {
    modality = FIXED_MODALITIES.includes(p.modality) ? p.modality : null;
    if (modality === 'strength' && typeof p.hevyTitle === 'string') hevyTitle = p.hevyTitle.trim().slice(0, HEVY_TITLE_MAX) || null;
    if (hevyTitle) { /* eigen Hevy-workout: geen split, die zou op naam gokken */ }
    else if (modality === 'strength') split = FIXED_SPLITS.includes(String(p.split || '').toLowerCase()) ? String(p.split).toLowerCase() : null;
    else zone = FIXED_ZONES.includes(p.zone) ? p.zone : null;
    reviewZone = !!p.reviewZone && modality !== 'strength';
  } else if (p.type === 'gym' && p.split) {
    modality = 'strength';
    const sp = String(p.split).toLowerCase();
    split = sp === 'full body' ? 'full' : (FIXED_SPLITS.includes(sp) ? sp : null);
  } else if (typeof p.type === 'string') {
    const t = p.type.toLowerCase();
    const km = t.match(/kracht.*\((push|pull|legs)\)/);
    if (km) { modality = 'strength'; split = km[1]; }
    else if (/wielren|fiets/.test(t)) { modality = 'cycling'; zone = 'Z2'; reviewZone = true; }
    else if (/hardlo/.test(t)) { modality = 'running'; zone = 'Z2'; reviewZone = true; }
  }
  if (!modality) return null;
  if (modality === 'strength' && !split && !hevyTitle) return null;
  if (modality !== 'strength' && !zone) return null;

  const out = {
    id: typeof p.id === 'string' && p.id ? p.id : null,
    day,
    modality,
    duration: _fixedDuration(p.duration, modality === 'strength' ? STRENGTH_SESSION_MIN : 60),
  };
  if (split) out.split = split;
  if (hevyTitle) {
    out.hevyTitle = hevyTitle;
    if (typeof p.hevyRoutineId === 'string' && p.hevyRoutineId) out.hevyRoutineId = p.hevyRoutineId.slice(0, HEVY_TITLE_MAX);
  }
  if (zone) out.zone = zone;
  const tod = _fixedTime(p.timeOfDay);
  if (tod) out.timeOfDay = tod;
  if (reviewZone) out.reviewZone = true;
  // v2 (canon:PER-27): rol bij fietsen en lopen, en alleen als de atleet hem
  // zelf zette; zonder veld volgt de rol uit de activiteiten of uit zone en duur.
  if (modality === 'cycling' || modality === 'running') {
    if (typeof p.hard === 'boolean') out.hard = p.hard;
    if (typeof p.long === 'boolean') out.long = p.long;
  }
  const skips = _fixedSkipDates(p.skipDates);
  if (skips.length) out.skipDates = skips;
  return out;
}

// Data waarop één instantie van de vaste sessie niet doorgaat (week overslaan).
function _fixedSkipDates(list) {
  if (!Array.isArray(list)) return [];
  const ok = list.filter(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(dateToUTCms(d)));
  return [...new Set(ok)].sort().slice(-FIXED_SKIP_MAX);
}

// Lijst normaliseren: onplanbare invoer valt weg, dubbelingen (zelfde dag,
// sport, split/zone en tijd, zoals een PPL-vinkje plus hetzelfde oude patroon)
// worden er één, ids worden deterministisch aangevuld. Gesorteerd op dag en tijd.
function normalizeFixedSessions(list) {
  const seen = new Set();
  const usedIds = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const f = normalizeFixedSession(raw);
    if (!f) continue;
    const what = f.hevyTitle ? 'hevy ' + f.hevyTitle.toLowerCase() : f.split || f.zone;
    const key = [f.day, f.modality, what, f.timeOfDay || ''].join(':');
    if (seen.has(key)) continue;
    seen.add(key);
    if (!f.id || usedIds.has(f.id)) {
      const slug = key.replace(/[^a-zA-Z0-9]+/g, '-');
      let id = `fx-${slug}`.replace(/-+$/, '');
      let n = 2;
      while (usedIds.has(id)) id = `fx-${slug}-${n++}`;
      f.id = id;
    }
    usedIds.add(f.id);
    out.push(f);
  }
  const dayIdx = d => FIXED_DAYS.indexOf(d);
  return out.sort((a, b) => dayIdx(a.day) - dayIdx(b.day) || (a.timeOfDay || '').localeCompare(b.timeOfDay || ''));
}

function _isoWeekdayName(dateISO) {
  const dow = new Date(dateToUTCms(dateISO)).getUTCDay(); // 0 = zondag
  return FIXED_DAYS[(dow + 6) % 7];
}

function fixedSessionTitle(f) {
  if (f.hevyTitle) return /^kracht/i.test(f.hevyTitle) ? f.hevyTitle : `Kracht ${f.hevyTitle}`;
  if (f.modality === 'strength') return FIXED_SPLIT_TITLES[f.split] || `Kracht ${f.split}`;
  const sport = f.modality === 'running' ? 'Hardlopen' : 'Fietsen';
  return `${sport} ${FIXED_ZONE_LABELS[f.zone] || ''} ${f.zone}`.replace(/\s+/g, ' ').trim();
}

// Weekplan-sessie voor één datum. Duursessies krijgen één werkblok op de
// gekozen gemiddelde zone, zodat targetTSS uit dezelfde IF-tabellen komt als
// elke andere geplande sessie (ZONE_IF fiets, RUN_ZONE_IF lopen). Kracht houdt
// targetTSS null: Foster-sRPE en Coggan-TSS worden nooit gesommeerd.
function buildFixedSession(date, f) {
  const s = {
    date,
    type: f.modality,
    source: 'fixed',
    fixedId: f.id,
    title: fixedSessionTitle(f),
    duration: f.duration,
    targetTSS: null,
  };
  if (f.timeOfDay) s.timeOfDay = f.timeOfDay;
  if (f.modality === 'strength') {
    if (f.split) s.split = f.split;
    if (f.hevyTitle) s.hevyTitle = f.hevyTitle;
    if (f.hevyRoutineId) s.hevyRoutineId = f.hevyRoutineId;
  } else {
    s.blokken = [{ type: 'work', zone: f.zone, duration: f.duration }];
    s.targetTSS = Math.round(f.modality === 'running'
      ? calcRunSessionTSS(s.blokken)
      : calcSessionTSS(s.blokken));
  }
  return s;
}

// Puur. Zet de vaste sessies in de week van monday, alleen op data vanaf
// vandaag. Eerdere vaste instanties op die data die nog niet uitgevoerd of
// gemist zijn, worden eerst weggehaald, zodat een gewijzigde of verwijderde
// vaste sessie direct doorwerkt en opnieuw genereren nooit verdubbelt.
// Uitgevoerde instanties blijven staan en blokkeren een nieuwe met dezelfde id.
// Een sessie is vervangbaar door een nieuwe generate-run als hij door de
// planner is gezet, nog niet uitgevoerd of overgeslagen is, en binnen het
// vooruitkijkende venster valt. Alles daarbuiten (verleden, handmatig,
// vast, coach, uitgevoerd, unplanned) blijft ongewijzigd bezetting en
// interferentiebron; daardoor krijgt solveWeek zijn eigen output nooit als
// bestaand terug en is opnieuw genereren geen no-op.
// Ook vervangbaar: fietssessies die de vroegere AI-weekbijsturing na een
// Strava-sync stil schreef (adjustedAt, geen source). Die schrijfweg bestaat
// niet meer; zo ruimt Plan opnieuw maken de restanten in de huidige week op.
// Een sessie die de atleet zelf verplaatste, aanpaste of terugzette draagt
// pinned (canon:PLA-07) en blijft staan.
function isReplaceableSession(s, date, monday, sunday, todayISO) {
  if (!s || s.pinned) return false;
  const byPlanner  = s.source === 'planner' && !!s.aiGenerated;
  const legacyAiAdjusted = s.source === undefined && !!s.aiGenerated && !!s.adjustedAt && s.type === 'cycling';
  return (byPlanner || legacyAiAdjusted) && s.completionScore === undefined &&
    !s.missed && !s.unplanned && date >= monday && date <= sunday && date >= todayISO;
}

// canon:PER-27. Rol van een vaste fiets- of loopsessie: hard (telt als harde
// sessie in solveWeek) en lang (is de lange rit of lange loop van de week). Een
// veld dat de atleet zelf zette wint; dan de afleiding uit de echte
// activiteiten op die weekdag (engine.deriveFixedSessionRole, alleen bij genoeg
// activiteiten); anders Z4 en hoger = hard, FIXED_LONG_MIN_CYCLING (fiets) of
// FIXED_LONG_MIN_RUNNING (loop) of langer = lang.
// Kracht heeft geen rol: die telt zoals voorheen (bezetting, beenbelasting).
function fixedSessionRole(f, derived = null) {
  const d = fixedRoleDetail(f, derived);
  return { hard: d.hard, long: d.long };
}

// Afleiding per vaste fiets- of loopsessie (id -> engine.deriveFixedSessionRole),
// voor ctx.derivedRoles en het formulier. Kracht krijgt er geen.
function fixedDerivedRoles(fixedSessions, activities, settings, todayISO) {
  const out = {};
  for (const f of normalizeFixedSessions(fixedSessions)) {
    if (!FIXED_ROLE_MODALITIES.has(f.modality)) continue;
    out[f.id] = deriveFixedSessionRole({ isoWeekday: FIXED_DAYS.indexOf(f.day), duration: f.duration, modality: f.modality },
      activities, settings, todayISO);
  }
  return out;
}

// Zelfde als fixedSessionRole, met per veld de bron: 'zelf' (vinkje), 'ritten'
// (afleiding) of 'regel' (zone en duur), en de afleiding zelf voor het formulier.
function fixedRoleDetail(f, derived = null) {
  if (!f || !FIXED_ROLE_MODALITIES.has(f.modality)) return { hard: false, long: false, bron: { hard: 'regel', long: 'regel' }, afleiding: null };
  const z = Number(String(f.zone || '').slice(1)) || 0;
  // Een afleiding van de andere sport (oud opgeslagen) telt niet.
  const hist = derived && derived.enough && (derived.modality || 'cycling') === f.modality ? derived : null;
  const longMin = f.modality === 'running' ? FIXED_LONG_MIN_RUNNING : FIXED_LONG_MIN_CYCLING;
  const pick = (own, fromHist, fromRule) =>
    typeof own === 'boolean' ? [own, 'zelf'] : hist ? [!!fromHist, 'ritten'] : [fromRule, 'regel'];
  const [hard, hb] = pick(f.hard, hist && hist.hard, z >= 4);
  const [long, lb] = pick(f.long, hist && hist.long, (f.duration || 0) >= longMin);
  return { hard, long, bron: { hard: hb, long: lb }, afleiding: derived || null };
}

// Puur. Wat er op date met vaste sessie f gebeurt, gegeven de weekcontext:
// { skip: 'user' } (atleet sloeg deze week over), { skip: 'event', label }
// (wedstrijddag) of { session } met eventueel session.fixedAdjust als de week
// de intensiteit verlaagde (canon:PER-27). De duur blijft altijd gelijk.
// ctx (optioneel): { eventDays: { date: engine.eventDayConstraintForDate },
//                    weeks: { maandag: { recovery, taper } },
//                    derivedRoles: { fixedId: engine.deriveFixedSessionRole } }
function fixedInstanceFor(date, f, ctx = null) {
  if ((f.skipDates || []).includes(date)) return { skip: 'user' };
  const ev = ctx && ctx.eventDays ? ctx.eventDays[date] || null : null;
  if (ev && ev.blocked) return { skip: 'event', label: ev.label || null };
  // canon:PER-30: dag zonder lopen na een doel; een vaste loop vervalt.
  if (ev && ev.noRun && f.modality === 'running') return { skip: 'after_event', label: ev.label || null };
  const session = buildFixedSession(date, f);
  if (!FIXED_ROLE_MODALITIES.has(f.modality)) return { session };
  const role = fixedSessionRole(f, ctx && ctx.derivedRoles ? ctx.derivedRoles[f.id] || null : null);
  const zn = z => Number(String(z).slice(1)) || 0;
  const wk = ctx && ctx.weeks ? ctx.weeks[getMondayOf(date)] || null : null;
  let zone = f.zone, reason = null;
  if (wk && (wk.recovery || wk.taper) && zn(zone) > zn(FIXED_REDUCED_ZONE)) {
    zone = FIXED_REDUCED_ZONE;
    reason = wk.taper ? 'taper' : 'recovery';
  }
  // Het B/C-dagplafond vóór een doel is een fietsplafond; voor een vaste loop
  // geldt het niet. Het herstelplafond na een doel (canon:PER-30) geldt voor beide.
  const ceilingApplies = f.modality === 'cycling' || (ev && ev.reason === 'after_event');
  if (ceilingApplies && ev && Number.isFinite(ev.maxZone) && zn(zone) > ev.maxZone) {
    zone = 'Z' + ev.maxZone;
    reason = 'event_ceiling';
  }
  if (zone !== f.zone) {
    const adj = buildFixedSession(date, { ...f, zone });
    adj.title = fixedSessionTitle({ ...f, zone });
    adj.fixedAdjust = { reason, fromZone: f.zone, toZone: zone, baseTitle: fixedSessionTitle(f) };
    if (reason === 'event_ceiling' && ev.label) adj.fixedAdjust.label = ev.label;
    // Een verlaagde rit of loop is geen harde sessie meer; lang blijft hij wel.
    adj.fixedRole = { hard: false, long: role.long };
    return { session: adj };
  }
  session.fixedRole = role;
  return { session };
}

function applyFixedSessions(weekPlan, fixedSessions, monday, todayISO, ctx = null) {
  const fixed = normalizeFixedSessions(fixedSessions);
  const out = { ...(weekPlan || {}) };
  for (let i = 0; i < 7; i++) {
    const date = new Date(dateToUTCms(monday) + i * 86400000).toISOString().split('T')[0];
    if (date < todayISO) continue;
    const kept = (out[date] || []).filter(s => !(s && s.source === 'fixed' &&
      s.completionScore === undefined && !s.missed));
    const weekday = _isoWeekdayName(date);
    for (const f of fixed) {
      if (f.day !== weekday) continue;
      if (kept.some(s => s && s.source === 'fixed' && s.fixedId === f.id)) continue;
      const inst = fixedInstanceFor(date, f, ctx);
      if (inst.session) kept.push(inst.session);
    }
    if (kept.length) out[date] = kept; else delete out[date];
  }
  return out;
}

// Puur. Meldingen voor de vaste sessies die deze week niet doorgaan (vanaf
// vandaag): overgeslagen door de atleet of vervallen op een wedstrijddag.
// De aanpassingen (fixed_adjusted) meldt solveWeek zelf uit session.fixedAdjust.
function fixedSkipNotes(fixedSessions, monday, todayISO, ctx = null) {
  const out = [];
  const fixed = normalizeFixedSessions(fixedSessions);
  for (let i = 0; i < 7; i++) {
    const date = new Date(dateToUTCms(monday) + i * 86400000).toISOString().split('T')[0];
    if (date < todayISO) continue;
    for (const f of fixed) {
      if (f.day !== _isoWeekdayName(date)) continue;
      const inst = fixedInstanceFor(date, f, ctx);
      if (inst.skip === 'user') out.push({ kind: 'fixed_skipped', date, fixedId: f.id, title: fixedSessionTitle(f), detail: 'overgeslagen door de atleet' });
      if (inst.skip === 'event') out.push({ kind: 'fixed_skipped_event', date, fixedId: f.id, title: fixedSessionTitle(f), label: inst.label, detail: 'wedstrijddag' });
      if (inst.skip === 'after_event') out.push({ kind: 'run_blocked_after_event', date, fixedId: f.id, title: fixedSessionTitle(f), label: inst.label, detail: 'dag zonder lopen na doel' });
    }
  }
  return out;
}

// Puur. Vervangt de open instanties (niet uitgevoerd, niet gemist, vanaf
// vandaag) van vaste sessies die al in het weekplan staan door de huidige
// versie, en haalt overgeslagen instanties weg. Zet geen nieuwe instanties in
// weken die nog niet gegenereerd zijn; gebruikt door Toepassen van de coach.
function refreshFixedInstances(weekPlan, fixedSessions, todayISO, ctx = null) {
  const byId = new Map(normalizeFixedSessions(fixedSessions).map(f => [f.id, f]));
  const out = {};
  for (const [date, day] of Object.entries(weekPlan || {})) {
    if (!Array.isArray(day) || date < todayISO) { out[date] = day; continue; }
    const next = [];
    for (const s of day) {
      const open = s && s.source === 'fixed' && s.completionScore === undefined && !s.missed;
      if (!open) { next.push(s); continue; }
      const f = byId.get(s.fixedId);
      if (!f || f.day !== _isoWeekdayName(date)) continue;
      const inst = fixedInstanceFor(date, f, ctx);
      if (inst.session) next.push(inst.session);
    }
    if (next.length) out[date] = next;
  }
  return out;
}

// Puur. Per vaste fietssessie: botst de gekozen zone met het fietsplafond dat
// de vaste krachtsessies opleggen? Beenbelasting per vaste krachtsessie uit
// engine.estimatePlannedLegLoad (eigen Hevy-historie als die is meegegeven,
// anders legs zwaar, full body matig), plafond uit engine.cyclingCeilingAt op
// een referentieweek inclusief de week ervoor (zondag-legs raakt maandag).
// Hardlopen kent geen plafond in de canon en telt niet mee.
function fixedSessionConflicts(fixedSessions, legHistory = [], nowMs = null) {
  const fixed = normalizeFixedSessions(fixedSessions);
  const REF_MONDAY = '2024-01-08';
  const dateFor = (day, weekOffset) => new Date(dateToUTCms(REF_MONDAY) +
    (FIXED_DAYS.indexOf(day) + 7 * weekOffset) * 86400000).toISOString().split('T')[0];
  const events = [];
  for (const f of fixed) {
    if (f.modality !== 'strength') continue;
    for (const wk of [-1, 0]) {
      const startMs = slotStartMs(dateFor(f.day, wk), f.timeOfDay);
      // Historie is echt en de referentieweek ligt in 2024: schat op "nu".
      const est = estimatePlannedLegLoad(f, legHistory, nowMs ?? Infinity);
      if (est.loadClass !== 'light') events.push({ startMs, ...est });
    }
  }
  const out = {};
  for (const f of fixed) {
    if (f.modality !== 'cycling') continue;
    const ceiling = cyclingCeilingAt(slotStartMs(dateFor(f.day, 0), f.timeOfDay), events);
    const zoneNum = Number(String(f.zone).slice(1));
    if (zoneNum > ceiling.maxZone) out[f.id] = { maxZone: ceiling.maxZone, reason: ceiling.reason, label: ceiling.label };
  }
  return out;
}

// Leesbare regel per vaste sessie voor de AI-prompts (die lazen de oude
// patronen als JSON). Alleen gestructureerde velden en de eigen workoutnaam uit Hevy.
function describeFixedSessions(fixedSessions) {
  const nl = { monday: 'ma', tuesday: 'di', wednesday: 'wo', thursday: 'do', friday: 'vr', saturday: 'za', sunday: 'zo' };
  return normalizeFixedSessions(fixedSessions)
    .map(f => `${nl[f.day]}${f.timeOfDay ? ' ' + f.timeOfDay : ''}: ${fixedSessionTitle(f).toLowerCase()} ${f.duration} min`)
    .join('; ');
}

module.exports = {
  sessionForPrescription,
  buildPlan, zoneWatts, blockTSS, deriveMode,
  resolveHitType, SESSION_TABLE,
  calcSessionTSS, calcSessionDuration, calcBlockTSS, calcBlockDuration,
  DIST_BASE, ZONE_IF, GOAL_PROFILES,
  dateToUTCms, daysBetweenUTC, getMondayOf, computePlanWindow,
  goalsToGoalSet, resolveGoalPriority, buildMacrocycle, goalModalityOf, EVENT_DAY_TSS_RESERVE,
  buildRunSession, buildRunWalkSession, buildStridesSession, applyFirstIntervals, runVolumeFactor, runPaceZones, runBlockTSS, buildRunSessionBlocks,
  buildSessionBlocks, buildBlocksFromWorkout, buildRunBlocksFromWorkout, selectWorkout, workoutMinDuration,
  WORKOUT_ENVIRONMENTS, workoutEnvironmentApplies, environmentFor, rebuildForEnvironment,
  scoreWorkoutExecution, computeProgressionLevels, progressionEntry, mergeProgressionLog, START_WORKOUT_LEVEL,
  calcRunBlockTSS, calcRunSessionTSS, recomputeSessionLoad,
  buildSession,
  modalityInterferenceWeight, clampInterferenceParams,
  requiredSeparationHours, separationLevel,
  deriveLevel, selectPeriodizationProfile, clampProfileParams,
  LEVEL_CTL_BOUNDS, LEVEL_MIN_HISTORY_DAYS,
  HIT_MIN_ZONE, runSessionTitle, fixedRoleOfSession: _fixedRoleOfSession,
  solveWeek, stepWorkout, lowerStep, shortHardSession, hardSessionHistory, isHardSession, buildStrengthSession, slotStartMs, sessionModality,
  stravaModality, scoreEnduranceSession, scoreStrengthSession, matchSourceForSession, linkSessionsToActual,
  plannedRunDistanceM, summarizeWeek, isReplaceableSession,
  DEFAULT_SLOT_HOUR,
  STRENGTH_SESSION_MIN, RUN_WEEK_GROWTH_CAP,
  normalizeFixedSession, normalizeFixedSessions, buildFixedSession, applyFixedSessions,
  fixedSessionRole, fixedRoleDetail, fixedDerivedRoles, fixedInstanceFor, fixedSkipNotes, refreshFixedInstances,
  fixedSessionConflicts, describeFixedSessions, fixedSessionTitle,
  FIXED_DAYS, FIXED_MODALITIES, FIXED_SPLITS, FIXED_ZONES,
};

// ─── Zelftest ────────────────────────────────────────────────────────────────

if (require.main === module) {
  const defaultParams = {
    rampCapCtlPerWeek:            7,
    loadWeeksBeforeRecovery:      3,
    ctlTimeConstantDays:         42,
    atlTimeConstantDays:          7,
    minTsbForQuality:           -10,
    runInterferenceWeight:      CANON.RUN_INTERFERENCE_WEIGHT,
    minHoursRunToLegs:          CANON.MIN_HOURS_RUN_TO_LEGS,
    preferredHoursRunToLegs:    CANON.PREFERRED_HOURS_RUN_TO_LEGS,
    eimdRecoveryHours:          CANON.EIMD_RECOVERY_HOURS,
    maxHitSessionsPerWeek:         2,
    minHoursBetweenHit:           48,
    timeBudgetHighMinHours:       12,
    timeBudgetModerateMinHours:    5,
  };

  // FIX 4: consistentiecheck per testcase
  function runTest(label, plan, availDays) {
    const sk = plan.skeleton;
    const sumPrescribed = plan.prescriptions.reduce((s, p) => s + p.target_tss, 0);
    const deviation = sk.weeklyTSSTarget > 0
      ? Math.abs(sumPrescribed - sk.weeklyTSSTarget) / sk.weeklyTSSTarget
      : 0;
    const tssOk = deviation <= 0.05;

    const rd = sk.realizedDistribution;
    const midEligible = sk.distribution.mid > 0.10 && availDays.some(d => d.maxZone >= 3);
    const midOk = !midEligible || rd.mid >= 0.6 * sk.distribution.mid;

    const verdict = (tssOk && midOk) ? 'CONSISTENT'
      : 'INCONSISTENT' + (!tssOk ? ` — TSS-afwijking ${(deviation * 100).toFixed(1)}%` : '')
                       + (!midOk ? ` — gerealiseerde mid ${rd.mid.toFixed(2)} < 60% van doel ${sk.distribution.mid.toFixed(2)}` : '');

    console.log(`\n=== ${label} ===`);
    console.log(`weeklyTSSAim=${sk.weeklyTSSAim} weeklyTSSTarget=${sk.weeklyTSSTarget} volumeLimited=${sk.volumeLimited}`);
    console.log(`sumPrescribed=${sumPrescribed} afwijking=${(deviation * 100).toFixed(1)}%`);
    console.log(`dist low=${sk.distribution.low.toFixed(2)} mid=${sk.distribution.mid.toFixed(2)} high=${sk.distribution.high.toFixed(2)}`);
    console.log(`realized low=${rd.low.toFixed(2)} mid=${rd.mid.toFixed(2)} high=${rd.high.toFixed(2)}  (mid-fractie: ${rd.mid.toFixed(2)}, doel: ${sk.distribution.mid.toFixed(2)})`);
    console.log(`tidMinutes low=${sk.tidMinutes.low} mid=${sk.tidMinutes.mid} high=${sk.tidMinutes.high} total=${sk.tidMinutes.total}`);
    console.log(verdict);
    plan.prescriptions.forEach(p => {
      console.log(`  ${p.prescribed_date} ${p.session_type.padEnd(12)} TSS=${p.target_tss} dur=${p.target_duration_min}min IF=${p.target_if} — ${p.rationale}`);
    });
  }

  // Test 1: basismodus, intermediate atleet, 5 dagen (base → geen HIT, weinig mid)
  const ad1 = [
    { date: '2026-06-15', maxDuration: 60,  maxZone: 5 },
    { date: '2026-06-16', maxDuration: 45,  maxZone: 3 },
    { date: '2026-06-17', maxDuration: 120, maxZone: 5 },
    { date: '2026-06-18', maxDuration: 90,  maxZone: 4 },
    { date: '2026-06-20', maxDuration: 60,  maxZone: 5 },
  ];
  const plan1 = buildPlan({
    goals: { mode: 'base' }, metrics: { ctl: 55, atl: 58, tsb: -3, acwr: 1.05 },
    currentWeight: 78, ftp: 280, settings: { age: 35 }, availDays: ad1,
  }, defaultParams);
  runTest('TEST 1: base, CTL 55, 5 dagen', plan1, ad1);

  // Test 2: event-modus, 7 weken tot wedstrijd (build fase, threshold HIT)
  const ad2 = [
    { date: '2026-06-16', maxDuration: 75,  maxZone: 5 },
    { date: '2026-06-17', maxDuration: 150, maxZone: 5 },
    { date: '2026-06-18', maxDuration: 60,  maxZone: 3 },
    { date: '2026-06-19', maxDuration: 75,  maxZone: 5 },
    { date: '2026-06-21', maxDuration: 90,  maxZone: 5 },
  ];
  const plan2 = buildPlan({
    goals: { mode: 'event', eventDate: '2026-07-28', eventName: 'Gran Fondo Limburg' },
    metrics: { ctl: 72, atl: 68, tsb: 4, acwr: 0.94 },
    currentWeight: 75, ftp: 300, settings: { age: 42 }, availDays: ad2,
  }, defaultParams);
  runTest('TEST 2: event (7 wk, build), CTL 72, FTP 300', plan2, ad2);
  // Toon blokken van de HIT-sessie
  plan2.prescriptions.filter(p => ['threshold','vo2max'].includes(p.session_type)).forEach(p => {
    console.log(`  → blokken ${p.prescribed_date} (${p.session_type}):`);
    p.blocks.forEach(b => {
      const reps = b.herhalingen ? ` ×${b.herhalingen}` : '';
      const rec  = b.herstelBlok ? ` + ${b.herstelBlok.duration}min ${b.herstelBlok.zone}` : '';
      console.log(`    [${b.type}] ${b.zone} ${b.duration}min${reps}${rec} ${b.wattMin}-${b.wattMax}W`);
    });
  });

  // Test 3: ftp-modus, masters (51), cadence 3
  const ad3 = [
    { date: '2026-06-15', maxDuration: 60,  maxZone: 4 },
    { date: '2026-06-17', maxDuration: 75,  maxZone: 5 },
    { date: '2026-06-19', maxDuration: 90,  maxZone: 5 },
  ];
  const plan3 = buildPlan({
    goals: { mode: 'ftp' }, metrics: { ctl: 60, atl: 65, tsb: -5, acwr: 1.08 },
    currentWeight: 80, ftp: 260, settings: { age: 51 }, availDays: ad3,
  }, { ...defaultParams, loadWeeksBeforeRecovery: 2 });
  runTest('TEST 3: ftp, masters (51), cadence 3', plan3, ad3);
}
