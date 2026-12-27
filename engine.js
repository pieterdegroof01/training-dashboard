// ════════════════════════════════════════════════════════════════════════════
// engine.js — Deterministische rekenlaag voor het training dashboard
// ════════════════════════════════════════════════════════════════════════════

// Constanten uit het regelregister (docs/canon/), gegenereerd door
// canonRegister.js. Domeinen verhuizen hun constanten hierheen bij omzetting;
// tot dan geldt de waarde in deze file en citeert commentaar de oude canon.
const CANON = require('./canonConstants.generated');
const { mainEnduranceSport } = require('./athleteProfile');

const ATL_TAU = 7;
const CTL_TAU = 42;
const DEFAULT_HR_MAX = 197;

const ENDURANCE_TYPES = new Set(['Ride','VirtualRide','Run','TrailRun','Swim','Hike','Walk']);
const RUN_TYPES = new Set(['Run','TrailRun']);
const runPlan = require('./runPlan');
const ridePlan = require('./ridePlan');
const STRENGTH_TYPES  = new Set(['WeightTraining','Workout']);

// Setwaarde per rol van de spier (canon:KRA-04); aangenomen RPE zonder logging (canon:KRA-22).
const { PRIMARY_WEIGHT, SECONDARY_WEIGHT, STRENGTH_DEFAULT_RPE, LEG_DEFAULT_RPE, LEG_RPE_COVERAGE_MIN } = CANON;

// ────────────────────────────────────────────────────────────────────────────
// HULPFUNCTIES
// ────────────────────────────────────────────────────────────────────────────
function isUnreliablePower(date, settings) {
  return settings && date >= (settings.unreliablePowerStart || '2020-01-01') &&
         date <= (settings.unreliablePowerEnd || '2020-12-31');
}

function dateRange(start, end) {
  const out = [];
  const d = new Date(start); d.setHours(12);
  const last = new Date(end); last.setHours(12);
  while (d <= last) {
    out.push(d.toISOString().split('T')[0]);
    d.setDate(d.getDate() + 1);
  }
  return out;
}

function pctile(arr, p) {
  if (!arr.length) return null;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.floor((p / 100) * (sorted.length - 1));
  return sorted[idx];
}

// ────────────────────────────────────────────────────────────────────────────
// HARTSLAG-GEBASEERDE TSS (hrTSS)
// ────────────────────────────────────────────────────────────────────────────
function computeHrTSS(activity, lthr) {
  if (!lthr || !activity.average_heartrate) return null;
  const durSec = activity.moving_time || 0;
  if (durSec === 0) return null;
  const hrIF = activity.average_heartrate / lthr;
  return Math.round((durSec * hrIF * hrIF) / 3600 * 100);
}

// ────────────────────────────────────────────────────────────────────────────
// KALIBRATIE — suffer_score → TSS conversiefactor
// ────────────────────────────────────────────────────────────────────────────
// De factor zet Strava Relative Effort (suffer_score) om naar TSS voor ritten
// zonder vermogen en zonder LTHR-anker (computeETLForActivity, fallbacktak).
// Hij wordt alleen geijkt op ritten met een echte vermogensmeter
// (powerSource 'measured', Strava device_watts:true): geschat vermogen kent geen
// wind of drafting en is geen TSS-referentie, en 'unknown' is niet geverifieerd.
// TSS per ijkrit gebruikt de FTP die op de ritdatum gold (ftpForDate, 60 dagen,
// hetzelfde anker als de ETL-tak), niet één globale settings-FTP: bij een
// globale FTP ijkt een FTP-stijging alle oudere ritten met terugwerkende kracht
// lager. Canon: docs/PeakForm_Trainingstheorie.md, sectie "Training Stress
// Score en FTP" (TSS = (NP/FTP)² × uren × 100; een verkeerde FTP maakt alles
// wat ervan afhangt verkeerd). PROGRESS HC-2.
function computeCalibrationFactor(activities, settings) {
  const ratios = [];
  const ftpMemo = {};

  activities.forEach(a => {
    if (a.type !== 'Ride' && a.type !== 'VirtualRide') return;
    if (a.powerSource !== 'measured' && a.device_watts !== true) return;
    if (a.powerSource === 'estimated') return;
    if (!a.suffer_score || a.suffer_score <= 0) return;
    const date = a.start_date?.split('T')[0] || '';
    if (!date || isUnreliablePower(date, settings)) return;
    if (!a.average_watts || a.moving_time < 600) return;
    const ftp = (ftpMemo[date] ??= ftpForDate(activities, settings, date));
    if (!ftp) return;
    const durH = a.moving_time / 3600;
    const np = a.weighted_average_watts || a.average_watts;
    const IF = np / ftp;
    const tss = IF * IF * durH * 100;
    if (tss > 0) ratios.push(tss / a.suffer_score);
  });

  const count = ratios.length;
  if (count < 3) return { factor: 1.0, count, reliable: false };
  const factor = pctile(ratios, 50);
  return { factor: +factor.toFixed(3), count, reliable: count >= 5 };
}

// ────────────────────────────────────────────────────────────────────────────
// ROLLING FTP ESTIMATE
// ────────────────────────────────────────────────────────────────────────────
// canon:FIE-04. Een FTP uit ritten is 95 procent van het beste gemiddelde over
// 20 minuten uit gemeten vermogen (secondedata, mmpArray[1199]). Geschat of
// ongeverifieerd vermogen en het genormaliseerde ritvermogen tellen nooit.
// Aggregatie is de hoogste waarde in het venster, geen mediaan: bij een
// sporadisch gebruikte powermeter gaf een mediaan de laagste van twee ritten.
//
// _ftpRides: de ritten die los van de datum in aanmerking komen. Wie per
// activiteit een FTP opvraagt, geeft deze korte lijst door in plaats van de
// hele historie; de uitkomst is dezelfde.
const FTP_EFFORT_SEC = 1200;
const _best20 = a => (a.mmp?.powerSource === 'measured' && Array.isArray(a.mmp.mmpArray)
  && a.mmp.mmpArray.length >= FTP_EFFORT_SEC && a.mmp.mmpArray[FTP_EFFORT_SEC - 1]) || 0;
function _ftpRides(activities) {
  return (activities || []).filter(a => (a.type === 'Ride' || a.type === 'VirtualRide') && a.powerSource === 'measured' && _best20(a) > 0);
}

function rollingFtp(activities, settings, asOfDate = null, windowDays = CANON.RIDE_FTP_WINDOW_DAYS) {
  const cutoffEnd = asOfDate ? new Date(asOfDate) : new Date();
  const cutoffStart = new Date(cutoffEnd); cutoffStart.setDate(cutoffStart.getDate() - windowDays);

  // Datumgrenzen als ISO-tekst: dit filter draait per activiteit over de hele
  // historie en een Date per rit was het duurste deel van de staat.
  const toISO = cutoffEnd.toISOString().slice(0, 10);
  const fromISO = new Date(Math.ceil(cutoffStart.getTime() / 86400000) * 86400000).toISOString().slice(0, 10);

  const top3 = _ftpRides(activities)
    .filter(a => {
      const d = a.start_date?.split('T')[0] || '';
      return d && d >= fromISO && d <= toISO && !isUnreliablePower(d, settings);
    })
    .map(a => ({ id: a.id, date: a.start_date.split('T')[0], np: _best20(a), name: a.name, powerSource: a.powerSource,
                 effortSource: 'mmp20', indoor: a.type === 'VirtualRide' || a.trainer === true }))
    .sort((a, b) => b.np - a.np).slice(0, 3);
  if (!top3.length) return null;

  return { ftp: Math.round(top3[0].np * CANON.RIDE_FTP_20MIN_FACTOR), basedOn: top3, best: top3[0], uncertainCount: 0, method: 'best measured 20min (mmp[1199]) × 0.95' };
}

// Een zelf gedane test: { date, kind: '20min' | 'ramp' | 'ftp', watts }, met
// watts het gemeten getal, of bij 'ftp' de FTP zelf. Geeft de test met de
// omgerekende ftp, of null bij ongeldige invoer. canon:FIE-04.
const FTP_TEST_FACTORS = { '20min': CANON.RIDE_FTP_20MIN_FACTOR, ramp: CANON.RIDE_FTP_RAMP_FACTOR, ftp: 1 };
function parseFtpTest(v) {
  const factor = v && typeof v === 'object' ? FTP_TEST_FACTORS[v.kind] : null;
  const watts = Math.round(Number(v?.watts));
  if (!factor || !/^\d{4}-\d{2}-\d{2}$/.test(String(v.date || '')) || isNaN(Date.parse(v.date))) return null;
  const ftp = Math.round(watts * factor);
  return ftp >= 50 && ftp <= 600 ? { date: v.date, kind: v.kind, watts, ftp } : null;
}

// Puur. Bepaalt ftp, ftpDate en ftpTest voor een wijziging van de instellingen;
// een datum uit de invoer telt nooit. Een nieuwe ftpTest zet de FTP op zijn
// testdatum; een andere ftp is vandaag ingevuld. Een ramptest wijkt voor een
// 20-minutentest die nog geldt (canon:FIE-04). Dezelfde ftp krijgt alleen een
// nieuwe datum met confirmed: formulieren sturen hun hele kopie mee, en dat is
// geen bevestiging.
// → { patch } of { error }; ongewijzigde velden vallen uit de patch.
function resolveFtpSettings(before, patch, todayISO, { confirmed = false } = {}) {
  const cur = before || {};
  const { ftp, ftpDate, ftpTest, ...rest } = patch || {};
  const same = (a, b) => (a || null) === (b || null);
  if (ftpTest && JSON.stringify(ftpTest) !== JSON.stringify(cur.ftpTest || null)) {
    const test = parseFtpTest(ftpTest);
    if (!test || test.date > todayISO) return { error: "ftpTest moet { date, kind: '20min' | 'ramp' | 'ftp', watts } zijn, met een datum tot en met vandaag en een FTP van 50 tot 600 watt" };
    const prev = cur.ftpTest;
    if (test.kind === 'ramp' && prev && prev.kind === '20min' && Math.abs(_daysBetweenISO(prev.date, test.date)) <= CANON.RIDE_FTP_MAX_AGE_DAYS) return { patch: rest };
    const { ftp: value, ...stored } = test;
    return { patch: { ...rest, ftp: value, ftpDate: test.date, ftpTest: stored } };
  }
  if (ftp === undefined) return { patch: rest };
  if (same(Number(ftp), Number(cur.ftp))) return { patch: confirmed && Number(ftp) > 0 ? { ...rest, ftpDate: todayISO } : rest };
  return { patch: { ...rest, ftp, ftpDate: Number(ftp) > 0 ? todayISO : null, ftpTest: null } };
}

// canon:FIE-04 en canon:FIE-11. De FTP die op een datum geldt, met de reden.
//   settings.ftp met settings.ftpDate: de ingevulde of geteste waarde.
//   opts.beginner: tijdens het beginschema geldt nog geen FTP.
//   opts.pauseBefore: laatste rit vóór een pauze van 28 dagen of langer; een
//   waarde van toen telt voor 90 procent, tot er een nieuwe is.
// Geldige waarden: gemeten ritten van 60 dagen en een test van hoogstens 84
// dagen; de hoogste telt, want een rustige rit laat de FTP niet zien.
// → { ftp, source: 'ride' | 'test' | null, date, fresh, reason, indoor }
//   fresh false: wel te gebruiken voor rustige ritten, niet voor hard werk.
function ftpStatus(activities, settings, dateISO, { beginner = false, pauseBefore = null } = {}) {
  if (beginner) return { ftp: null, source: null, date: null, fresh: false, reason: 'beginner', indoor: null };
  const old = d => pauseBefore != null && (!d || d <= pauseBefore);
  const scale = (ftp, d) => (old(d) ? Math.round(ftp * CANON.RIDE_RESTART_FTP_FACTOR) : ftp);
  const rides = _ftpRides(activities);
  const sets = pauseBefore == null ? [rides] : [rides.filter(a => !old(a.start_date.slice(0, 10))), rides.filter(a => old(a.start_date.slice(0, 10)))];
  const valid = sets.map(list => rollingFtp(list, settings, dateISO)).filter(Boolean)
    .map(r => ({ ftp: scale(r.ftp, r.best.date), source: 'ride', date: r.best.date, indoor: r.best.indoor }));

  const own = Number(settings?.ftp) > 0 ? Number(settings.ftp) : null;
  const ownDate = settings?.ftpDate && settings.ftpDate <= dateISO ? settings.ftpDate : null;
  const test = own ? { ftp: scale(own, ownDate), source: 'test', date: ownDate, indoor: null } : null;
  if (test && ownDate && _daysBetweenISO(ownDate, dateISO) <= CANON.RIDE_FTP_MAX_AGE_DAYS) valid.push(test);

  const best = valid.sort((a, b) => b.ftp - a.ftp)[0];
  if (best) return { ...best, fresh: true, reason: null };
  if (test) return { ...test, fresh: false, reason: ownDate ? 'verouderd' : 'datum onbekend' };
  return { ftp: null, source: null, date: null, fresh: false, reason: 'onbekend', indoor: null };
}

// canon:FIE-13. Lagere FTP voor een rit binnen, of null als de gewone geldt:
// alleen als de waarde van een rit buiten komt en de laatste sessie binnen
// zwaarder voelde dan bedoeld.
function indoorFtp(status, rideProfile) {
  return status.ftp && status.source === 'ride' && !status.indoor && rideProfile.indoorHeavy
    ? Math.round(status.ftp * (1 - CANON.RIDE_INDOOR_FTP_REDUCTION)) : null;
}

// FTP op een datum voor belasting en zones; null als er geen is. Er wordt
// nooit met een aangenomen FTP gerekend (canon:FIE-03).
function knownFtpForDate(activities, settings, date) {
  return ftpStatus(activities, settings, date).ftp;
}
const ftpForDate = knownFtpForDate;

// ────────────────────────────────────────────────────────────────────────────
// ZONE-CLASSIFICATIE
// ────────────────────────────────────────────────────────────────────────────
function activityZoneClassification(activity, ftp, hrMax, settings) {
  const inUnreliable = activity.average_watts && (activity._unreliablePower || false);
  const z = settings?.zones || {};
  // zones opgeslagen als gehele getallen (55, 75, 90, 105), omzetten naar fracties
  const z1 = (z.z1 != null ? z.z1 / 100 : null) ?? 0.55;
  const z2 = (z.z2 != null ? z.z2 / 100 : null) ?? 0.75;
  const z3 = (z.z3 != null ? z.z3 / 100 : null) ?? 0.91; // Z3 = 76-90% FTP, Z4 vanaf 91% (PeakForm_Trainingstheorie.md §Zones)
  const z4 = (z.z4 != null ? z.z4 / 100 : null) ?? 1.05;
  const hrMaxEff = settings?.hrMax || hrMax || DEFAULT_HR_MAX;
  const isRun = activity.type === 'Run' || activity.type === 'TrailRun';

  // Hardlopen eerst: Strava zet op loopjes een geschat hardloopvermogen, en dat is
  // een andere grootheid dan fietsvermogen. Delen door FTP maakt van een rustige
  // duurloop een Z4-sessie. Lopers slaan de vermogenstak daarom altijd over, ook
  // zonder drempeltempo; dan blijft HR over, wat voor hardlopen het juiste anker is.
  if (isRun) {
    const rz = runZoneFromActivity(activity, settings);
    if (rz) return rz;
  }

  if (activity.average_watts && ftp > 0 && !inUnreliable && !isRun) {
    const np = activity.weighted_average_watts || activity.average_watts;
    const IF = np / ftp;
    if (IF < z1) return { zone: 'Z1', method: 'power', IF: +IF.toFixed(2) };
    if (IF < z2) return { zone: 'Z2', method: 'power', IF: +IF.toFixed(2) };
    if (IF < z3) return { zone: 'Z3', method: 'power', IF: +IF.toFixed(2) };
    if (IF < z4) return { zone: 'Z4', method: 'power', IF: +IF.toFixed(2) };
    return { zone: 'Z5', method: 'power', IF: +IF.toFixed(2) };
  }

  if (activity.average_heartrate && hrMaxEff) {
    const hrPct = activity.average_heartrate / hrMaxEff;
    if (hrPct < 0.68) return { zone: 'Z1', method: 'hr', hrPct: +hrPct.toFixed(2) };
    if (hrPct < 0.83) return { zone: 'Z2', method: 'hr', hrPct: +hrPct.toFixed(2) };
    if (hrPct < 0.90) return { zone: 'Z3', method: 'hr', hrPct: +hrPct.toFixed(2) };
    if (hrPct < 0.95) return { zone: 'Z4', method: 'hr', hrPct: +hrPct.toFixed(2) };
    return { zone: 'Z5', method: 'hr', hrPct: +hrPct.toFixed(2) };
  }

  if (activity.suffer_score && activity.moving_time) {
    const intensity = activity.suffer_score / (activity.moving_time / 3600);
    if (intensity < 25) return { zone: 'Z2', method: 'suffer-rate' };
    if (intensity < 50) return { zone: 'Z3', method: 'suffer-rate' };
    if (intensity < 90) return { zone: 'Z4', method: 'suffer-rate' };
    return { zone: 'Z5', method: 'suffer-rate' };
  }

  return { zone: 'Z2', method: 'default' };
}

// Sessieniveau-loopzone uit gemiddelde snelheid en drempeltempo.
// ratio = gemiddelde snelheid / drempelsnelheid = average_speed × thresholdPace / 1000.
//
// Bewust geen gradientcorrectie: die vereist streams (computeNGP) en de aanroeper
// weeklyZoneBreakdown draait op getActivitiesLite zonder streams. Dit is symmetrisch
// met de fiets, die ook op sessiegemiddelde classificeert. Op heuvelachtige loopjes
// onderschat dit de intensiteit; de detailpagina heeft wel NGP en computeRunPaceZones.
function runZoneFromActivity(activity, settings) {
  const tp = settings?.thresholdPace;
  const v  = activity?.average_speed;
  if (!tp || !(v > 0)) return null;
  const ratio = v * tp / 1000;
  const z = runZoneFromSpeedRatio(ratio);
  if (!z) return null;
  return { zone: 'Z' + z, method: 'pace', ratio: +ratio.toFixed(2) };
}

// Seiler-3-zone-mapping, identiek voor fiets en loop zodat de TID-classificatie
// (polarized/pyramidaal/threshold) over beide sporten optelt.
//   laag  = Seiler 1 (< LT1):  fiets Z1/Z2, loop Z1/Z2 (< 83% drempelsnelheid)
//   matig = Seiler 2 (LT1-LT2): fiets Z3, loop Z3 (83-95% drempelsnelheid)
//   hoog  = Seiler 3 (> LT2):  fiets Z4/Z5, loop Z4/Z5/Z6 (>= 95%)
// De canon splitst loop-Z4 (95-102%) over Seiler 2 en 3, maar op sessieniveau is er
// één label per activiteit; dat splitsen voor loop en niet voor fiets zou de twee
// sporten juist onvergelijkbaar maken. Zie Besluitlog 2026-07-15 | R2.
function zoneToCategory(zone) {
  if (zone === 'Z1' || zone === 'Z2') return 'low';
  if (zone === 'Z3') return 'mid';
  return 'high';
}

// ────────────────────────────────────────────────────────────────────────────
// ETL — EQUIVALENT TRAINING LOAD
// ────────────────────────────────────────────────────────────────────────────
function computeETLForActivity(activity, settings, ftpOverride = null) {
  const date = activity.start_date?.split('T')[0] || '';
  const inUnreliable = isUnreliablePower(date, settings);
  const durH = (activity.moving_time || 0) / 3600;
  const ftp = ftpOverride ?? (settings?.ftp || null);
  const hrMax = settings?.hrMax || DEFAULT_HR_MAX;
  const sufferFactor = settings?.sufferToTSSFactor || 1.0;
  const lthr = settings?.lthr || null;

  // Cycling — prioriteitsvolgorde bronkeuze
  if (activity.type === 'Ride' || activity.type === 'VirtualRide') {
    // Prioriteit 1: defect vermogensmeter-venster → bestaande fallback
    if (inUnreliable) {
      if (activity.suffer_score > 0) return { etl: Math.round(activity.suffer_score * sufferFactor), tssSource: 'fallback' };
      return { etl: Math.round(durH * 50), tssSource: 'fallback' };
    }
    // Prioriteit 2: gemeten of onbekend-bron vermogen, alleen met een bekende
    // FTP (canon:FIE-03); anders hartslag, Relative Effort of duur.
    if (ftp > 0 && (activity.powerSource === 'measured' || activity.powerSource === 'unknown') && activity.average_watts && durH > 0) {
      const np = activity.weighted_average_watts || activity.average_watts;
      const IF = np / ftp;
      const tssSource = activity.powerSource === 'measured' ? 'power' : 'power_unverified';
      return { etl: Math.min(Math.round(IF * IF * durH * 100), 400), tssSource };
    }
    // Prioriteit 3: hrTSS via LTHR-instelling
    if (lthr && activity.average_heartrate) {
      const hrTss = computeHrTSS(activity, lthr);
      if (hrTss !== null) return { etl: Math.min(hrTss, 400), tssSource: 'hr' };
    }
    // Prioriteit 4: fallback (suffer_score of duur)
    if (activity.suffer_score > 0) return { etl: Math.round(activity.suffer_score * sufferFactor), tssSource: 'fallback' };
    return { etl: Math.round(durH * 50), tssSource: 'fallback' };
  }

  // Running — rTSS bij drempeltempo, dan hrTSS/TRIMP-fallback via computeRunningLoad.
  // Canon: docs/PeakForm_Trainingstheorie.md, sectie "Hardloopbelasting: rTSS, NGP en decoupling".
  // average_speed is een NGP-proxy zonder gradiëntcorrectie, dezelfde proxy die
  // runZoneFromActivity al gebruikt op dezelfde activity om de loopzone te bepalen —
  // zone- en belastingtak hanteren zo hetzelfde snelheidsanker. Echte NGP uit streams
  // blijft voorbehouden aan het activity-detail-pad; engine.js is een pure rekenlaag
  // zonder I/O en haalt geen streams op.
  // Correctie t.o.v. de oude tak: die begon met suffer_score (een hartslag-afgeleide),
  // terwijl drempeltempo daarboven hoort te gaan, niet eronder.
  if (activity.type === 'Run' || activity.type === 'TrailRun') {
    const ngpProxySpeed = activity.average_speed > 0 ? activity.average_speed : 0;
    const { load, source } = computeRunningLoad(activity.moving_time || 0, ngpProxySpeed, activity, settings);
    return { etl: load, tssSource: source };
  }

  if (activity.type === 'Swim') return { etl: Math.round(durH * 65), tssSource: 'fallback' };
  if (activity.type === 'Hike') return { etl: Math.round(durH * 35), tssSource: 'fallback' };
  if (activity.type === 'Walk') return { etl: Math.round(durH * 20), tssSource: 'fallback' };

  if (activity.type === 'WeightTraining' || activity.type === 'Workout') {
    return { etl: Math.round(durH * 45), tssSource: 'fallback' };
  }

  return { etl: Math.round(durH * 40), tssSource: 'fallback' };
}

// Krachttraining ETL uit Hevy workout data
function computeETLForHevyWorkout(workout, opts = {}) {
  if (!workout || !workout.exercises) return 0;

  const startTime = new Date(workout.start_time);
  const endTime = workout.end_time ? new Date(workout.end_time) : null;
  const durMin = endTime ? (endTime - startTime) / 60000 : 60;

  let totalSets = 0, totalReps = 0, totalTonnage = 0;
  let lowerBodySets = 0, upperBodySets = 0, compoundSets = 0;
  const highRPESets = [];

  const lowerBodyKeywords = ['squat','deadlift','leg press','lunge','rdl','leg curl','leg extension','hip thrust','calf','glute'];
  const compoundKeywords  = ['squat','deadlift','bench press','overhead press','row','pull-up','pullup','chin','press','rdl','clean','snatch'];

  workout.exercises.forEach(ex => {
    const name = (ex.title || '').toLowerCase();
    const isLower = lowerBodyKeywords.some(k => name.includes(k));
    const isCompound = compoundKeywords.some(k => name.includes(k));
    (ex.sets || []).forEach(s => {
      if (!s.reps && !s.weight_kg) return;
      totalSets++;
      totalReps += s.reps || 0;
      totalTonnage += (s.weight_kg || 0) * (s.reps || 0);
      if (isLower) lowerBodySets++; else upperBodySets++;
      if (isCompound) compoundSets++;
      if (s.rpe && s.rpe >= 8) highRPESets.push(s.rpe);
    });
  });

  if (totalSets === 0) return 0;

  const defaultRPE = opts.defaultRPE ?? STRENGTH_DEFAULT_RPE;
  let avgRPE = defaultRPE;
  if (highRPESets.length) {
    avgRPE = highRPESets.reduce((a, b) => a + b, 0) / highRPESets.length;
  }

  const lowerRatio    = lowerBodySets / totalSets;
  const muscleGroupFactor = 1.0 + 0.3 * lowerRatio;
  const compoundRatio = compoundSets / totalSets;
  const compoundFactor = 0.85 + 0.35 * compoundRatio;
  const volumeFactor  = Math.min(1.0 + (totalSets - 12) / 30, 1.5);
  const intensityFactor = avgRPE / 7.5;

  const etl = (avgRPE * durMin * volumeFactor * muscleGroupFactor * compoundFactor * intensityFactor) / 10;
  return {
    etl: Math.min(Math.round(etl), 250),
    breakdown: {
      durMin: Math.round(durMin), totalSets, totalReps,
      tonnage: Math.round(totalTonnage), avgRPE: +avgRPE.toFixed(1),
      lowerBodyRatio: +lowerRatio.toFixed(2), compoundRatio: +compoundRatio.toFixed(2)
    }
  };
}

// ────────────────────────────────────────────────────────────────────────────
// DAILY ETL SERIES — gesplitst in duur en kracht
// ────────────────────────────────────────────────────────────────────────────
function buildDailyETLSeries(activities, hevyWorkouts, settings) {
  const enduranceDailyETL = {};
  const strengthDailyETL  = {};
  const runningDailyETL   = {};
  const sources  = {};

  const _ftpMemo = {};
  const ftpRides = _ftpRides(activities);
  const ftpAsOf = (d) => (_ftpMemo[d] ??= ftpForDate(ftpRides, settings, d));

  activities.forEach(a => {
    const d = a.start_date?.split('T')[0];
    if (!d) return;
    a._unreliablePower = isUnreliablePower(d, settings);
    const result = computeETLForActivity(a, settings, ftpAsOf(a.start_date?.split('T')[0] || ''));
    const etl = result.etl;
    const tssSource = result.tssSource;
    if (!sources[d]) sources[d] = [];
    sources[d].push({ kind: 'strava', type: a.type, name: a.name, etl, tssSource, durMin: Math.round((a.moving_time || 0) / 60) });
    if (ENDURANCE_TYPES.has(a.type)) {
      enduranceDailyETL[d] = (enduranceDailyETL[d] || 0) + etl;
      if (RUN_TYPES.has(a.type)) {
        runningDailyETL[d] = (runningDailyETL[d] || 0) + etl;
      }
    } else {
      strengthDailyETL[d] = (strengthDailyETL[d] || 0) + etl;
    }
  });

  (hevyWorkouts || []).forEach(w => {
    const d = w.start_time?.split('T')[0];
    if (!d) return;
    const result = computeETLForHevyWorkout(w, { defaultRPE: settings?.defaultRPE });
    const etl = typeof result === 'number' ? result : result.etl;
    const breakdown = typeof result === 'number' ? null : result.breakdown;
    if (!sources[d]) sources[d] = [];
    strengthDailyETL[d] = (strengthDailyETL[d] || 0) + etl;
    sources[d].push({ kind: 'hevy', name: w.title || w.name || 'Workout', etl, breakdown });
  });

  return { enduranceDailyETL, strengthDailyETL, runningDailyETL, sources };
}

// ────────────────────────────────────────────────────────────────────────────
// KRACHT METRICS — per spiergroep, e1RM trend, herstelstatus
// ────────────────────────────────────────────────────────────────────────────
// Volume load (kg x reps) per week. De lopende week is nog niet af: een
// vergelijking met volle weken laat elke week tot het weekend "dalen". Daarom
// vergelijkt trend de week tot nu met DEZELFDE weekdagen (ma t/m vandaag) van
// de drie vorige weken. avgWeeklyLoad4w blijft het gemiddelde van de drie
// volle vorige weken, alleen als context. Warming-ups (Hevy settype warmup)
// tellen niet mee, gelijk aan computeWorkoutStrengthSummary en computeLegLoad.
function computeStrengthMetrics(hevyWorkouts, nowMs = Date.now()) {
  if (!hevyWorkouts || !hevyWorkouts.length) return null;

  const todayStr = new Date(nowMs).toISOString().split('T')[0];
  const todayDate = new Date(todayStr + 'T12:00:00');

  const groupKws = {
    lower_body: ['squat','deadlift','leg press','lunge','rdl','leg curl','leg extension','hip thrust','calf','glute'],
    push:  ['bench','fly','push-up','pushup','dip','tricep','chest press','incline','decline','lateral raise','shoulder press','overhead'],
    pull:  ['row','pull-up','pullup','lat','bicep','curl','chin','face pull','shrug'],
    core:  ['plank','crunch','ab ','core','hollow','sit-up','cable crunch']
  };

  const MAIN_KWS = ['squat','deadlift','bench','overhead press','row','pull-up','pullup'];

  // 4-week buckets: index 0 = lopende week, 1-3 = vorige weken
  const now = new Date(nowMs);
  const dow = (now.getDay() + 6) % 7;
  const weekStarts = Array.from({length: 4}, (_, i) => {
    const s = new Date(now);
    s.setDate(now.getDate() - dow - i * 7);
    s.setHours(0, 0, 0, 0);
    return s;
  });

  const buckets = weekStarts.map(() => ({ lower_body: 0, push: 0, pull: 0, core: 0, other: 0 }));
  // Zelfde buckets, maar alleen workouts op weekdag <= de weekdag van vandaag.
  const sameDays = weekStarts.map(() => ({ lower_body: 0, push: 0, pull: 0, core: 0, other: 0 }));
  const daysSince = { lower_body: 999, push: 999, pull: 999, core: 999 };
  const e1rmHistory = {};

  const sorted = [...hevyWorkouts].sort((a, b) => a.start_time.localeCompare(b.start_time));

  sorted.forEach(w => {
    const wDate = w.start_time?.split('T')[0];
    if (!wDate) return;
    const wDateObj = new Date(wDate + 'T12:00:00');
    const daysDiff = Math.round((todayDate - wDateObj) / 86400000);

    const bucketIdx = weekStarts.findIndex((s, i) => {
      const end = i === 0 ? new Date(now) : weekStarts[i - 1];
      return wDateObj >= s && wDateObj < (i === 0 ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) : weekStarts[i - 1]);
    });

    const inSameDays = bucketIdx >= 0 && ((new Date(wDate + 'T12:00:00Z').getUTCDay() + 6) % 7) <= dow;
    const groupsThisSession = new Set();

    (w.exercises || []).forEach(ex => {
      const name = (ex.title || '').toLowerCase();
      let exGroup = 'other';
      for (const [grp, kws] of Object.entries(groupKws)) {
        if (kws.some(k => name.includes(k))) { exGroup = grp; break; }
      }
      groupsThisSession.add(exGroup);

      let load = 0;
      const isMain = MAIN_KWS.some(k => name.includes(k));

      (ex.sets || []).forEach(s => {
        if (!s.reps || s.type === 'warmup') return;
        load += (s.weight_kg || 0) * s.reps;
        if (s.weight_kg > 0 && isMain) {
          const e1rm = s.weight_kg * (1 + s.reps / 30);
          if (!e1rmHistory[ex.title]) e1rmHistory[ex.title] = [];
          const arr = e1rmHistory[ex.title];
          const last = arr[arr.length - 1];
          if (last && last.date === wDate) {
            last.e1rm = Math.max(last.e1rm, e1rm);
          } else {
            arr.push({ date: wDate, e1rm });
          }
        }
      });

      if (bucketIdx >= 0) buckets[bucketIdx][exGroup] = (buckets[bucketIdx][exGroup] || 0) + load;
      if (inSameDays) sameDays[bucketIdx][exGroup] = (sameDays[bucketIdx][exGroup] || 0) + load;
    });

    groupsThisSession.forEach(grp => {
      if (grp !== 'other' && daysDiff < daysSince[grp]) daysSince[grp] = daysDiff;
    });
  });

  const currentWeek = buckets[0];
  const avgOf = (bs, grp) => bs.slice(1).reduce((t, b) => t + (b[grp] || 0), 0) / 3;
  const trendOf = (cur, ref) => {
    if (ref > 0) { const r = cur / ref; return r > 1.15 ? 'stijgend' : r < 0.85 ? 'dalend' : 'stabiel'; }
    return cur > 0 ? 'stijgend' : 'stabiel';
  };

  const muscleGroups = {};
  for (const grp of Object.keys(groupKws)) {
    const wkLoad = Math.round(currentWeek[grp] || 0);
    const sd = Math.round(avgOf(sameDays, grp));
    muscleGroups[grp] = {
      weeklyLoad: wkLoad, avgWeeklyLoad4w: Math.round(avgOf(buckets, grp)), avgSameDays3w: sd,
      trend: trendOf(wkLoad, sd), daysSinceLastSession: daysSince[grp],
    };
  }

  const e1RMTrends = Object.entries(e1rmHistory)
    .map(([exercise, sessions]) => ({
      exercise,
      sessions: sessions.slice(-8).map(s => ({ date: s.date, e1rm: Math.round(s.e1rm) }))
    }))
    .filter(e => e.sessions.length >= 2)
    .sort((a, b) => b.sessions[b.sessions.length - 1].date.localeCompare(a.sessions[a.sessions.length - 1].date));

  // Totalen over alle groepen inclusief 'other', aan beide kanten hetzelfde.
  const total = b => Object.values(b).reduce((t, v) => t + v, 0);
  const weeklyLoad = Math.round(total(currentWeek));
  const avgWeeklyLoad4w = Math.round(buckets.slice(1).reduce((t, b) => t + total(b), 0) / 3);
  const avgSameDays3w = Math.round(sameDays.slice(1).reduce((t, b) => t + total(b), 0) / 3);
  const DAG = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];

  const lastWorkout = sorted[sorted.length - 1];
  const daysSinceLastSession = lastWorkout
    ? Math.round((todayDate - new Date(lastWorkout.start_time?.split('T')[0] + 'T12:00:00')) / 86400000)
    : 99;

  return {
    muscleGroups, e1RMTrends, weeklyLoad, avgWeeklyLoad4w, avgSameDays3w,
    trend: trendOf(weeklyLoad, avgSameDays3w),
    weekToDate: { through: DAG[dow], days: dow + 1 },
    daysSinceLastSession,
  };
}

// Multi-joint bewegingen waarop een 1RM-schatting fysiologisch betekenis heeft.
// Stuurt de frontend-default van de krachttrend (de harde gate blijft repbereik)
// en telt in de planner als hoofdoefening bij stilstand (canon:KRA-21).
const MULTIJOINT_KWS = ['squat','deadlift','rdl','bench','chest press','shoulder press','overhead','incline','row','pulldown','pull-up','pullup','chin-up','chinup','leg press','hip thrust','lunge','dip'];
const isMultiJointLift = title => { const lc = String(title || '').toLowerCase(); return MULTIJOINT_KWS.some(k => lc.includes(k)); };

// ────────────────────────────────────────────────────────────────────────────
// KRACHT TRENDS — wekelijkse spiergroep-tonnage + e1RM-reeks per main lift
// Tijdreeks-variant van computeStrengthMetrics. Bewust NIET die functie herhaald
// aanroepen: die hardcodeert new Date() op meerdere plekken. Hier alles UTC-maandag
// geankerd zodat de weekindeling geen DST-drift kent (zelfde invariant als de
// planner-weektelling). Tonnage = weight_kg × reps; e1RM = Epley kg×(1+reps/30),
// beste set per sessie, alleen hoofdliften (MAIN_KWS).
// ────────────────────────────────────────────────────────────────────────────
function computeStrengthTrends(hevyWorkouts, opts = {}) {
  const weeks = opts.weeks || 26;
  const minSessions = opts.minSessions || 3;
  if (!hevyWorkouts || !hevyWorkouts.length) {
    return { muscleSeries: [], e1rmSeries: [], exerciseGroups: {}, weeks, minSessions };
  }

  const groupKws = {
    lower_body: ['squat','deadlift','leg press','lunge','rdl','leg curl','leg extension','hip thrust','calf','glute'],
    push:  ['bench','fly','push-up','pushup','dip','tricep','chest press','incline','decline','lateral raise','shoulder press','overhead'],
    pull:  ['row','pull-up','pullup','lat','bicep','curl','chin','face pull','shrug'],
    core:  ['plank','crunch','ab ','core','hollow','sit-up','cable crunch']
  };
  const GROUP_ORDER = ['lower_body','push','pull','core','other'];
  // e1RM-gate is datagedreven, niet naam-gebaseerd: Epley is gevalideerd tot ~10-12
  // reps en overschat daarboven. Elke extern belaste oefening met een mediaan
  // repbereik onder repCeiling kwalificeert; hoog-rep isolatiewerk valt eruit.
  const repCeiling = opts.repCeiling || 12;
  const DAY = 86400000;

  // UTC-maandag (ms) van een YYYY-MM-DD string.
  function utcMondayMs(dateStr) {
    const d = new Date(dateStr + 'T00:00:00Z');
    const dow = (d.getUTCDay() + 6) % 7; // 0 = maandag
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - dow * DAY;
  }

  const nowMonday = utcMondayMs(new Date().toISOString().split('T')[0]);
  const firstMonday = nowMonday - (weeks - 1) * 7 * DAY;
  const weekKeys = [];
  for (let i = 0; i < weeks; i++) {
    weekKeys.push(new Date(firstMonday + i * 7 * DAY).toISOString().split('T')[0]);
  }
  const weekIndex = {};
  weekKeys.forEach((k, i) => { weekIndex[k] = i; });

  const muscleSeries = weekKeys.map(week => ({ week, lower_body: 0, push: 0, pull: 0, core: 0, other: 0 }));

  const e1rmByExercise = {}; // title -> Map(date -> bestE1rm)
  const exerciseGroups = {}; // title -> spiergroep, zelfde indeling als muscleSeries
  const windowStartMs = firstMonday;

  for (const w of hevyWorkouts) {
    const wDate = w.start_time?.split('T')[0];
    if (!wDate) continue;
    const monday = new Date(utcMondayMs(wDate)).toISOString().split('T')[0];
    const idx = weekIndex[monday];

    for (const ex of (w.exercises || [])) {
      const name = (ex.title || '').toLowerCase();
      let grp = 'other';
      for (const [g, kws] of Object.entries(groupKws)) {
        if (kws.some(k => name.includes(k))) { grp = g; break; }
      }
      if (ex.title) exerciseGroups[ex.title] = grp;
      const inWindow = new Date(wDate + 'T00:00:00Z').getTime() >= windowStartMs;
      let bestE1rm = 0;
      for (const s of (ex.sets || [])) {
        if (!s.reps) continue;
        if (idx !== undefined) muscleSeries[idx][grp] += (s.weight_kg || 0) * s.reps;
        if (s.weight_kg > 0 && inWindow) {
          const e = s.weight_kg * (1 + s.reps / 30);
          if (e > bestE1rm) bestE1rm = e;
          if (!e1rmByExercise[ex.title]) e1rmByExercise[ex.title] = { sessions: new Map(), reps: [] };
          e1rmByExercise[ex.title].reps.push(s.reps);
        }
      }
      if (bestE1rm > 0 && inWindow) {
        const rec = e1rmByExercise[ex.title];
        const prev = rec.sessions.get(wDate);
        if (prev === undefined || bestE1rm > prev) rec.sessions.set(wDate, bestE1rm);
      }
    }
  }

  for (const row of muscleSeries) {
    for (const g of GROUP_ORDER) row[g] = Math.round(row[g]);
  }

  function _median(arr) {
    if (!arr.length) return Infinity;
    const s = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  const e1rmSeries = Object.entries(e1rmByExercise)
    .filter(([, rec]) => _median(rec.reps) <= repCeiling)
    .map(([exercise, rec]) => {
      const sessions = [...rec.sessions.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([date, e1rm]) => ({ date, e1rm: Math.round(e1rm) }));
      const compound = isMultiJointLift(exercise);
      return { exercise, sessions, enough: sessions.length >= minSessions, compound };
    })
    .sort((a, b) => (b.sessions.length - a.sessions.length) || a.exercise.localeCompare(b.exercise));

  return { muscleSeries, e1rmSeries, exerciseGroups, weeks, minSessions, repCeiling };
}

// ────────────────────────────────────────────────────────────────────────────
// SINGLE-WORKOUT STRENGTH SUMMARY
// ────────────────────────────────────────────────────────────────────────────
function computeWorkoutStrengthSummary(workout) {
  if (!workout) return null;

  let workingSets = 0;
  let tonnageRaw  = 0;
  let totalRpe    = 0;
  let loggedRpeSets = 0;
  let topE1rmEntry  = null;
  let warmupSets    = 0;
  const perExercise = [];

  let durationMin = null;
  if (workout.start_time && workout.end_time) {
    const diff = new Date(workout.end_time) - new Date(workout.start_time);
    if (!isNaN(diff) && diff > 0) durationMin = Math.round(diff / 60000);
  }

  (workout.exercises || []).forEach(ex => {
    const workSets = [];
    const warmups  = [];
    let bestE1rm = 0;

    (ex.sets || []).forEach(s => {
      // Hevy levert het settype als `type` (warmup, normal, failure, dropset); set_type bestaat niet
      const sType = s.type || s.set_type || 'normal';
      if (!WORKING_SET_TYPES.has(sType)) {
        // Warming-ups apart tonen, nooit meetellen
        if (sType === 'warmup') { warmupSets++; warmups.push({ weight: s.weight_kg || 0, reps: s.reps || 0 }); }
        return;
      }

      workingSets++;
      const w = s.weight_kg || 0;
      const r = s.reps || 0;
      tonnageRaw += w * r;

      if (s.rpe != null) { totalRpe += s.rpe; loggedRpeSets++; }

      const e1rm = (w > 0 && r > 0) ? w * (1 + r / 30) : null;
      const lowConfidence = r > 8;

      if (e1rm) {
        if (e1rm > bestE1rm) bestE1rm = e1rm;
        if (!topE1rmEntry || e1rm > topE1rmEntry.e1rm) {
          topE1rmEntry = { exercise: ex.title, e1rm: Math.round(e1rm * 10) / 10, reps: r, weight: w };
        }
      }

      workSets.push({
        weight: w, reps: r, rpe: s.rpe ?? null, type: sType,
        e1rm: e1rm ? Math.round(e1rm * 10) / 10 : null,
        lowConfidence,
      });
    });

    if (workSets.length || warmups.length) {
      perExercise.push({
        name: ex.title, sets: workSets, warmups,
        bestE1rm: bestE1rm > 0 ? Math.round(bestE1rm * 10) / 10 : null,
      });
    }
  });

  return {
    workingSets,
    warmupSets,
    tonnage: Math.round(tonnageRaw),
    durationMin,
    avgRPE: loggedRpeSets > 0 ? Math.round(totalRpe / loggedRpeSets * 10) / 10 : null,
    loggedRpeSets,
    topE1rm: topE1rmEntry,
    perExercise,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// ATL / CTL / TSB / ACWR / MONOTONY / STRAIN
// ────────────────────────────────────────────────────────────────────────────
// Korte historie. ATL en CTL starten op 0, dus bij een nieuwe gebruiker loopt
// de CTL (tau 42) weken achter op de ATL (tau 7) en lijkt elke belasting een
// spike: bij een volkomen gelijke dagbelasting is ATL/CTL op dag 14 nog 3,05
// en op dag 28 nog 2,02. Canon "Readiness Score" gebruikt ACWR als
// trendindicator, en een ratio zonder chronische basis is geen trend.
// 1. Minder dan LOAD_MIN_HISTORY_DAYS: geen ACWR en geen oordeel op TSB.
//    Gabbett (2016) rekent chronische belasting over 3 tot 6 weken; vier weken
//    is de gangbare keuze daarbinnen.
// 2. Daarna, tot LOAD_STARTUP_DAYS (5 x tau 42, dan is de startfout < 1%):
//    deel ATL en CTL door 1 - e^(-n/tau), het deel van de EWMA dat al data
//    gezien heeft. Een gelijke belasting geeft dan 1,0.
// 3. Langer: ongewijzigd.
// atl, ctl, tsb en history.tsb blijven de gewone PMC-waarden; tsbJudge is de
// TSB waarop oordelen (overreaching, readiness, lichter format) rusten.
const LOAD_MIN_HISTORY_DAYS = 28;
const LOAD_STARTUP_DAYS     = 5 * CTL_TAU;

function _startupCorrected(atl, ctl, n) {
  return { atl: atl / (1 - Math.exp(-n / ATL_TAU)), ctl: ctl / (1 - Math.exp(-n / CTL_TAU)) };
}
// TSB voor een oordeel; null = te weinig historie. Punten zonder tsbJudge
// (lange historie) gebruiken de gewone TSB.
function judgedTsb(point) {
  return point && point.tsbJudge !== undefined ? point.tsbJudge : point?.tsb;
}

// Vorm aan het eind van de dag vóór een activiteit: tsbPre is het getal,
// tsbPreJudge de waarde voor een oordeel (null = te weinig historie).
function preActivityForm(history, startDate) {
  const day = String(startDate).split('T')[0];
  const dayBefore = new Date(new Date(day + 'T12:00:00Z').getTime() - 864e5).toISOString().split('T')[0];
  const point = history?.[dayBefore];
  return { tsbPre: point?.tsb ?? null, tsbPreJudge: judgedTsb(point) ?? null };
}

// historyStartISO: eerste dag waarvan de belasting bekend is; standaard de
// eerste dag in de reeks. Voor een deelreeks (alleen lopen) is dat de start van
// de hele historie: nul loopbelasting daarvoor is dan bekend, niet onbekend.
function computeLoadMetrics(dailyETL, asOfDate = null, { historyStartISO = null } = {}) {
  const dates = Object.keys(dailyETL).sort();
  if (!dates.length) return { atl: 0, ctl: 0, tsb: 0, acwr: 0, monotony: 0, strain: 0, history: {} };

  const startDate = new Date(dates[0]);
  const endDate = asOfDate ? new Date(asOfDate) : new Date();
  const allDays = dateRange(startDate, endDate);

  const k_atl = 1 - Math.exp(-1 / ATL_TAU);
  const k_ctl = 1 - Math.exp(-1 / CTL_TAU);

  let atl = 0, ctl = 0;
  const history = {};
  const known0 = historyStartISO && historyStartISO < dates[0] ? _daysBetweenISO(historyStartISO, dates[0]) : 0;
  let n = known0; // dagen historie tot en met deze dag

  for (const day of allDays) {
    n++;
    const load = dailyETL[day] || 0;
    atl = atl + k_atl * (load - atl);
    ctl = ctl + k_ctl * (load - ctl);
    history[day] = {
      atl: Math.round(atl * 10) / 10,
      ctl: Math.round(ctl * 10) / 10,
      tsb: Math.round((ctl - atl) * 10) / 10,
      load: Math.round(load * 10) / 10
    };
    if (n < LOAD_MIN_HISTORY_DAYS) history[day].tsbJudge = null;
    else if (n < LOAD_STARTUP_DAYS) {
      const c = _startupCorrected(atl, ctl, n);
      history[day].tsbJudge = Math.round((c.ctl - c.atl) * 10) / 10;
    }
  }

  const reliability = n < LOAD_MIN_HISTORY_DAYS ? 'insufficient' : n < LOAD_STARTUP_DAYS ? 'startup' : 'ok';
  const ratio = reliability === 'startup' ? _startupCorrected(atl, ctl, n) : { atl, ctl };
  const acwr = reliability === 'insufficient' ? null : ctl > 0 ? +(ratio.atl / ratio.ctl).toFixed(2) : 0;
  const last7Days = allDays.slice(-7);
  const last7Loads = last7Days.map(d => dailyETL[d] || 0);
  const meanLoad = last7Loads.reduce((a, b) => a + b, 0) / 7;
  const variance = last7Loads.reduce((s, v) => s + (v - meanLoad) ** 2, 0) / 7;
  const sd = Math.sqrt(variance);
  const monotony = sd > 0.5 ? +(meanLoad / sd).toFixed(2) : (meanLoad > 0 ? 5 : 0);
  const totalLoad7 = last7Loads.reduce((a, b) => a + b, 0);
  const strain = Math.round(monotony * totalLoad7);

  return {
    atl: Math.round(atl * 10) / 10,
    ctl: Math.round(ctl * 10) / 10,
    tsb: Math.round((ctl - atl) * 10) / 10,
    acwr, monotony, strain,
    weeklyLoad: Math.round(totalLoad7),
    historyDays: n, reliability,
    ...(reliability === 'ok' ? {} : { tsbJudge: history[allDays[allDays.length - 1]].tsbJudge }),
    history
  };
}

// Projecteert de TSB op weekEndISO door geplande resterende load in de
// EWMA-reeks te mengen en computeLoadMetrics tot die datum te draaien.
// Pure functie: enduranceDailyETL = {date: load}, plannedRemainingLoads = {date: load}.
function projectWeekEndTSB(enduranceDailyETL, plannedRemainingLoads, weekEndISO) {
  if (!enduranceDailyETL || !Object.keys(enduranceDailyETL).length) return null;
  const merged = { ...enduranceDailyETL };
  for (const [date, load] of Object.entries(plannedRemainingLoads || {})) {
    if (!load) continue;
    merged[date] = (merged[date] || 0) + load;
  }
  const m = computeLoadMetrics(merged, weekEndISO);
  const tsbAtEnd = m.history && m.history[weekEndISO] ? m.history[weekEndISO].tsb : m.tsb;
  return typeof tsbAtEnd === 'number' ? tsbAtEnd : null;
}

// M5 stap 3: CTL/ATL/TSB-prognose tot het A-doel volgens plan. Zelfde EWMA als
// computeLoadMetrics (canon "Het Fitness-Vermoeidheidsmodel"). Dagbelasting
// vanaf vandaag, per week in deze volgorde:
// 1. Week met sessies in het weekschema: de nog niet uitgevoerde fiets- en
//    loopsessies (targetTSS), bovenop wat er al gedaan is.
// 2. Anders het weekdoel uit trainingPlan.macrocycle (endurance_tss_target),
//    minus wat deze week al gedaan is, gelijk verdeeld over de resterende
//    dagen; een B/C-wedstrijddag krijgt zijn race_tss uit event_days.
// Vorm op de wedstrijddag = stand aan het eind van de dag ervoor (ochtend van
// de wedstrijd), zodat de A-wedstrijd zelf niet meetelt.
// Op racedag een TSB tussen +5 en +25 (canon "Tapering: de kunst van het aftapereren").
const RACE_DAY_TSB_BAND = Object.freeze({ min: 5, max: 25 });

function _plannedEnduranceTSS(sessions) {
  let t = 0;
  for (const s of (sessions || [])) {
    if (!s || (s.type !== 'cycling' && s.type !== 'running')) continue;
    if (s.missed || s.matchedActivityId || s.completionScore !== undefined) continue;
    t += Number(s.targetTSS || s.tss) || 0;
  }
  return t;
}

function projectCtl({ enduranceDailyETL = {}, trainingPlan = null, weekPlan = {}, nowMs = Date.now() } = {}) {
  const rows = trainingPlan?.macrocycle || [];
  if (!rows.length) return null;
  const todayISO = new Date(nowMs).toISOString().slice(0, 10);
  const eventDate = trainingPlan.eventDate && trainingPlan.eventDate >= todayISO ? trainingPlan.eventDate : null;
  const lastRow = rows[rows.length - 1];
  const endDate = eventDate || _addDaysISO(lastRow.week_start, 6);
  if (endDate < todayISO) return null;

  // Stand aan het eind van gisteren uit de echte reeks.
  const k_atl = 1 - Math.exp(-1 / ATL_TAU);
  const k_ctl = 1 - Math.exp(-1 / CTL_TAU);
  let atl = 0, ctl = 0;
  const first = Object.keys(enduranceDailyETL).sort()[0];
  if (first && first < todayISO) {
    for (let d = first; d < todayISO; d = _addDaysISO(d, 1)) {
      const load = enduranceDailyETL[d] || 0;
      atl += k_atl * (load - atl);
      ctl += k_ctl * (load - ctl);
    }
  }
  const r1 = v => Math.round(v * 10) / 10;
  const start = { date: _addDaysISO(todayISO, -1), ctl: r1(ctl), atl: r1(atl), tsb: r1(ctl - atl) };

  // Dagbelasting per dag vanaf vandaag tot en met endDate.
  const rowByMonday = new Map(rows.map(r => [r.week_start, r]));
  const loads = {}, source = {};
  for (let mon = _mondayOfISO(todayISO); mon <= endDate; mon = _addDaysISO(mon, 7)) {
    const days = [0, 1, 2, 3, 4, 5, 6].map(i => _addDaysISO(mon, i));
    const left = days.filter(d => d >= todayISO && d <= endDate);
    const done = days.filter(d => d <= todayISO).reduce((t, d) => t + (enduranceDailyETL[d] || 0), 0);
    left.forEach(d => { loads[d] = d === todayISO ? (enduranceDailyETL[d] || 0) : 0; });
    const planned = days.some(d => Array.isArray(weekPlan?.[d]) && weekPlan[d].length);
    if (planned) {
      left.forEach(d => { loads[d] += _plannedEnduranceTSS(weekPlan[d]); source[d] = 'plan'; });
      continue;
    }
    const row = rowByMonday.get(mon);
    if (!row) { left.forEach(d => { source[d] = 'none'; }); continue; }
    const race = {};
    for (const [d, c] of Object.entries(row.event_days || {})) {
      if (left.includes(d) && c && c.blocked && typeof c.race_tss === 'number' && c.race_tss > 0) race[d] = c.race_tss;
    }
    const raceSum = Object.values(race).reduce((a, b) => a + b, 0);
    const spreadDays = left.filter(d => !(d in race));
    const rest = Math.max(0, row.endurance_tss_target - done - raceSum);
    left.forEach(d => {
      loads[d] += d in race ? race[d] : (spreadDays.length ? rest / spreadDays.length : 0);
      source[d] = 'macro';
    });
  }

  const daily = [];
  let peak = { date: start.date, ctl: start.ctl };
  for (let d = todayISO; d <= endDate; d = _addDaysISO(d, 1)) {
    const load = loads[d] || 0;
    atl += k_atl * (load - atl);
    ctl += k_ctl * (load - ctl);
    const p = { date: d, ctl: r1(ctl), atl: r1(atl), tsb: r1(ctl - atl), load: Math.round(load), source: source[d] || 'none' };
    daily.push(p);
    if (p.ctl > peak.ctl) peak = { date: d, ctl: p.ctl };
  }

  // Ochtend van de wedstrijd = eind van de dag ervoor.
  let atEvent = null;
  if (eventDate) {
    const prev = _addDaysISO(eventDate, -1);
    const p = prev < todayISO ? start : daily.find(x => x.date === prev);
    const tsb = p.tsb;
    atEvent = { date: eventDate, ctl: p.ctl, atl: p.atl, tsb,
      tsbVerdict: tsb < RACE_DAY_TSB_BAND.min ? 'below' : tsb > RACE_DAY_TSB_BAND.max ? 'above' : 'in_band' };
  }
  const last = daily[daily.length - 1];
  return {
    asOf: todayISO,
    endDate,
    eventDate,
    eventName: eventDate ? (trainingPlan.eventName || '') : '',
    start,
    end: { date: last.date, ctl: last.ctl, atl: last.atl, tsb: last.tsb },
    atEvent,
    peak,
    deltaCtl: r1((atEvent ? atEvent.ctl : last.ctl) - start.ctl),
    raceTsbBand: RACE_DAY_TSB_BAND,
    planDays: daily.filter(p => p.source === 'plan').length,
    cappedWeeks: rows.filter(r => r.week_start <= endDate && r.capped_by_hours).length,
    daily,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// WEEKLY ZONE BREAKDOWN
// ────────────────────────────────────────────────────────────────────────────
// fromISO begrenst alleen welke activiteiten geteld worden. De FTP op de
// ritdatum kijkt 60 dagen terug en heeft daarvoor de volledige lijst nodig;
// knip activities dus niet zelf af vóór de aanroep.
function weeklyZoneBreakdown(activities, settings, { fromISO = null } = {}) {
  const weeks = {};
  const ftpMemo = {};
  const ftpRides = _ftpRides(activities);
  activities.forEach(a => {
    if (!['Ride','VirtualRide','Run','TrailRun'].includes(a.type)) return;
    const date = a.start_date?.split('T')[0] || '';
    if (!date || (fromISO && date < fromISO)) return;
    const d = new Date(date);
    const dow = (d.getDay() + 6) % 7;
    const mon = new Date(d); mon.setDate(d.getDate() - dow);
    const wk = mon.toISOString().split('T')[0];
    a._unreliablePower = isUnreliablePower(date, settings);
    // Zonder bekende FTP (null) telt vermogen niet mee en beslist de hartslag.
    if (ftpMemo[date] === undefined) ftpMemo[date] = knownFtpForDate(ftpRides, settings, date);
    const ftp = ftpMemo[date];
    const hrMax = settings?.hrMax || DEFAULT_HR_MAX;
    const z = activityZoneClassification(a, ftp, hrMax, settings);
    const cat = zoneToCategory(z.zone);
    const minutes = (a.moving_time || 0) / 60;
    if (!weeks[wk]) weeks[wk] = { low: 0, mid: 0, high: 0, total: 0, sessions: 0 };
    weeks[wk][cat] += minutes;
    weeks[wk].total += minutes;
    weeks[wk].sessions++;
  });

  return Object.entries(weeks).sort((a, b) => a[0].localeCompare(b[0]))
    .map(([week, v]) => {
      const total = v.total || 1;
      return {
        week, sessions: v.sessions,
        lowMin: Math.round(v.low), midMin: Math.round(v.mid), highMin: Math.round(v.high), totalMin: Math.round(v.total),
        lowPct: Math.round(v.low / total * 100), midPct: Math.round(v.mid / total * 100), highPct: Math.round(v.high / total * 100),
        model: classifyTrainingModel(v.low / total, v.mid / total, v.high / total)
      };
    });
}

function classifyTrainingModel(lowFrac, midFrac, highFrac) {
  if (lowFrac < 0.5) return 'mixed/onbekend';
  if (highFrac >= 0.12 && midFrac < 0.20 && lowFrac >= 0.65) return 'polarized';
  if (midFrac >= 0.25 || (midFrac + highFrac) >= 0.40) return 'threshold-heavy';
  if (lowFrac > midFrac && midFrac > highFrac && highFrac >= 0.05) return 'pyramidal';
  if (lowFrac >= 0.85 && highFrac < 0.05) return 'volume-only';
  return 'gemengd';
}

// ────────────────────────────────────────────────────────────────────────────
// PERFORMANCE TRENDS
// ────────────────────────────────────────────────────────────────────────────
function performanceTrends(activities, hevyWorkouts, settings) {
  const cyclingPerf = {};
  activities.filter(a => (a.type === 'Ride' || a.type === 'VirtualRide') && a.moving_time > 1800)
    .forEach(a => {
      const date = a.start_date?.split('T')[0];
      if (!date || isUnreliablePower(date, settings)) return;
      const np = a.weighted_average_watts || a.average_watts;
      if (!np) return;
      const monthKey = date.substring(0, 7);
      if (!cyclingPerf[monthKey]) cyclingPerf[monthKey] = [];
      cyclingPerf[monthKey].push(np);
    });

  const cyclingMonthly = Object.entries(cyclingPerf).sort()
    .map(([month, vals]) => ({
      month,
      topNP: Math.round(Math.max(...vals)),
      avgNP: Math.round(vals.reduce((a, b) => a + b) / vals.length),
      rides: vals.length
    }));

  const runPerf = {};
  activities.filter(a => a.type === 'Run' && a.moving_time > 600)
    .forEach(a => {
      const date = a.start_date?.split('T')[0];
      const monthKey = date?.substring(0, 7);
      if (!monthKey || !a.distance || !a.moving_time) return;
      const speed = a.distance / a.moving_time;
      if (!runPerf[monthKey]) runPerf[monthKey] = [];
      runPerf[monthKey].push(speed);
    });

  const runMonthly = Object.entries(runPerf).sort()
    .map(([month, vals]) => {
      const topSpeed = Math.max(...vals);
      const avgSpeed = vals.reduce((a, b) => a + b) / vals.length;
      return {
        month,
        topPaceMinPerKm: +(1000 / topSpeed / 60).toFixed(2),
        avgPaceMinPerKm: +(1000 / avgSpeed / 60).toFixed(2),
        runs: vals.length
      };
    });

  const liftPerf = {};
  (hevyWorkouts || []).forEach(w => {
    const date = w.start_time?.split('T')[0];
    const monthKey = date?.substring(0, 7);
    if (!monthKey) return;
    (w.exercises || []).forEach(ex => {
      const exName = ex.title;
      if (!exName) return;
      (ex.sets || []).forEach(s => {
        if (!s.weight_kg || !s.reps) return;
        const e1rm = s.weight_kg * (1 + s.reps / 30);
        if (!liftPerf[exName]) liftPerf[exName] = {};
        if (!liftPerf[exName][monthKey] || liftPerf[exName][monthKey] < e1rm) {
          liftPerf[exName][monthKey] = e1rm;
        }
      });
    });
  });

  const liftTrends = Object.entries(liftPerf).map(([ex, byMonth]) => ({
    exercise: ex,
    months: Object.entries(byMonth).sort().map(([m, e1rm]) => ({ month: m, e1rm: Math.round(e1rm) }))
  }));

  return { cyclingMonthly, runMonthly, liftTrends };
}

// ────────────────────────────────────────────────────────────────────────────
// PLATEAU DETECTIE
// ────────────────────────────────────────────────────────────────────────────
// Krachtplateau: e1RM-verandering over 3 maanden kleiner dan de meetruis van een
// 1RM-test (mediane test-hertest-CV 4,2%, Grgic e.a. 2020). Relatief, zodat een
// stap van 2 kg bij een lichte isolatieoefening telt als progressie en 2,5 kg bij
// een zware squat niet. canon:KRA-02 canon:KRA-03
const STRENGTH_PLATEAU_REL = CANON.E1RM_NOISE_FRACTION;

// Een plateau vraagt drie maanden met data die samen hooguit vier
// kalendermaanden beslaan en waarvan de laatste deze of vorige maand is.
// Anders meldt een oefening of sport die lang geleden stopte zich voorgoed.
function _recentMonths(months, asOfISO) {
  const last3 = (months || []).slice(-3);
  if (last3.length < 3) return null;
  if (!asOfISO) return last3;
  const idx = m => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));
  const last = idx(last3[2].month);
  return idx(asOfISO) - last <= 1 && last - idx(last3[0].month) <= 3 ? last3 : null;
}

function detectPlateau(performanceTrend, hasIncreasingLoad, asOfISO = null) {
  const plateaus = [];
  const cycling3 = _recentMonths(performanceTrend.cyclingMonthly, asOfISO);
  const running3 = _recentMonths(performanceTrend.runMonthly, asOfISO);
  if (cycling3) {
    const tops = cycling3.map(m => m.topNP);
    if (Math.abs(tops[tops.length - 1] - tops[0]) < 5 && hasIncreasingLoad)
      plateaus.push({ domain: 'cycling', detail: `Top NP stagneert rond ${tops[0]}W over 3+ maanden ondanks gelijkblijvende of stijgende load.` });
  }
  if (running3) {
    const paces = running3.map(m => m.topPaceMinPerKm);
    if (Math.abs(paces[0] - paces[paces.length - 1]) < 0.05 && hasIncreasingLoad)
      plateaus.push({ domain: 'running', detail: `Top pace stagneert rond ${paces[0]} min/km over 3+ maanden.` });
  }
  performanceTrend.liftTrends?.forEach(lift => {
    const last3 = _recentMonths(lift.months, asOfISO);
    if (!last3) return;
    if (last3[0].e1rm > 0 && Math.abs(last3[last3.length - 1].e1rm - last3[0].e1rm) < STRENGTH_PLATEAU_REL * last3[0].e1rm)
      plateaus.push({ domain: 'strength', exercise: lift.exercise, detail: `e1RM ${lift.exercise} stagneert rond ${last3[0].e1rm}kg.` });
  });
  return plateaus;
}

// ────────────────────────────────────────────────────────────────────────────
// OVERREACHING DETECTIE — gebruikt instellingsdrempels
// ────────────────────────────────────────────────────────────────────────────
function detectOverreaching(metrics, history, settings) {
  const al = settings?.alerts || {};
  const tsbCrit    = al.tsbCrit    ?? -30;
  const tsbWarn    = al.tsbWarn    ?? -20;
  const acwrCrit   = al.acwrCrit   ?? 1.5;
  const acwrWarn   = al.acwrWarn   ?? 1.3;
  const monoWarn   = al.monotonyWarn ?? 2.0;

  const flags = [];
  const dates = Object.keys(history).sort().slice(-14);

  // null = te weinig historie voor een oordeel, dus geen vlag.
  const tsb = judgedTsb(metrics);
  if (tsb != null && tsb < tsbCrit) flags.push(`TSB ${tsb} < ${tsbCrit} (zwaar overbelast)`);
  if (metrics.acwr > acwrCrit) flags.push(`ACWR ${metrics.acwr} > ${acwrCrit} (acute spike, blessurerisico)`);
  if (metrics.monotony > monoWarn + 0.5) flags.push(`Monotony ${metrics.monotony} > ${monoWarn + 0.5} (te eentonig)`);
  if (metrics.strain > 6000) flags.push(`Strain ${metrics.strain} > 6000 (zeer hoge weekbelasting × eentonigheid)`);

  const negativeDays = dates.filter(d => { const v = judgedTsb(history[d]); return v != null && v < tsbWarn; }).length;
  if (negativeDays >= 7) flags.push(`TSB < ${tsbWarn} op ${negativeDays}/14 dagen (chronische vermoeidheid)`);

  let level = 'none';
  if (flags.length >= 3) level = 'severe';
  else if (flags.length >= 2) level = 'moderate';
  else if (flags.length >= 1) level = 'mild';

  return { level, flags };
}

// ────────────────────────────────────────────────────────────────────────────
// SLAAP METRICS — schuld, behoefte, nachtscore
// ────────────────────────────────────────────────────────────────────────────
function computeSleepMetrics(sleepData) {
  if (!sleepData || !sleepData.length) return null;

  const nights = sleepData.filter(d => d && d.hours >= 6 && d.hours <= 11);
  const availableNights = nights.length;
  let sleepNeed, reliable;
  if (availableNights < 5) {
    sleepNeed = 8.0; reliable = false;
  } else {
    const top3 = [...nights].sort((a, b) => b.hours - a.hours).slice(0, 3);
    const avg = top3.reduce((s, n) => s + n.hours, 0) / 3;
    sleepNeed = Math.round(avg * 2) / 2;
    reliable = availableNights >= 10;
  }

  const last14 = sleepData.slice(-14);
  let sleepDebt = 0;
  for (const night of last14) {
    if (!night || night.hours == null) continue;
    const h = night.hours;
    const deficit = sleepNeed - h;
    if (deficit > 0) sleepDebt += deficit;
    else sleepDebt = Math.max(0, sleepDebt - (-deficit) * 0.5);
  }
  sleepDebt = Math.max(0, Math.round(sleepDebt * 10) / 10);
  const debtCategory = sleepDebt < 0.5 ? 'optimal' : sleepDebt < 1.5 ? 'low' : sleepDebt < 3.0 ? 'moderate' : 'high';

  const yesterday = sleepData[sleepData.length - 1];
  let sleepScore, lastNight;
  if (!yesterday || yesterday.hours == null) {
    sleepScore = 50;
    lastNight = null;
  } else {
    lastNight = yesterday;
    const normalizedHours = Math.min(yesterday.hours / sleepNeed, 1.0);
    // Canon "SleepScore": uren en subjectieve kwaliteit. Ontbreekt de kwaliteit
    // (nacht van Garmin, of alleen uren ingevuld), dan telt alleen de duur; een
    // lege kwaliteit is geen 0. De Garmin-slaapscore telt hier bewust niet mee.
    sleepScore = yesterday.quality == null
      ? Math.round(normalizedHours * 100)
      : Math.round((normalizedHours * 0.6 + (yesterday.quality / 5) * 0.4) * 100);
  }

  return { sleepNeed, reliable, sleepDebt, debtCategory, sleepScore, lastNight, availableNights };
}

// ────────────────────────────────────────────────────────────────────────────
// VOEDING — 7-kalenderdagenvenster en samenvatting
// ────────────────────────────────────────────────────────────────────────────
const NUTRITION_WINDOW_DAYS = 7;

// Onder deze dagsom is een dag niet volledig gelogd en telt hij nergens als
// inname (canon §Readiness Score: plausibiliteitsvloer, geen voedingsnorm).
const NUTRITION_COMPLETE_DAY_KCAL = 1500;

// Een oude dag met alleen eiwit heeft geen kcal om te toetsen en telt gewoon mee.
function nutritionDayComplete(day) {
  const kcal = _num(day?.kcal);
  return kcal == null ? _num(day?.protein) != null : kcal >= NUTRITION_COMPLETE_DAY_KCAL;
}

function _num(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

// Gemiddelde per gelogde dag, per veld alleen over dagen waarop dat veld is
// ingevuld: een daglog zonder vet telt niet als 0 g vet.
function summarizeNutrition(entries, weightKg) {
  const avg = key => {
    const vals = entries.map(e => _num(e?.[key])).filter(v => v != null);
    return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
  };
  const avgKcal = avg('kcal'), avgProtein = avg('protein');
  const w = _num(weightKg);
  return {
    avgKcal, avgProtein, avgCarbs: avg('carbs'), avgFat: avg('fat'),
    proteinPerKg: avgProtein != null && w ? Math.round(avgProtein / w * 100) / 100 : null
  };
}

// Laatste NUTRITION_WINDOW_DAYS kalenderdagen t/m vandaag (UTC-datumsleutels,
// zoals de rest van engine.js), niet de laatste N invoeren. entries bevat alleen
// volledig gelogde dagen; partialDays telt de dagen die daarom afvallen.
function nutritionWindow(nutrition, nowMs = Date.now()) {
  const end = new Date(nowMs).toISOString().split('T')[0];
  const startD = new Date(end + 'T00:00:00Z');
  startD.setUTCDate(startD.getUTCDate() - (NUTRITION_WINDOW_DAYS - 1));
  const start = startD.toISOString().split('T')[0];
  const logged = Object.entries(nutrition || {})
    .filter(([d, v]) => d >= start && d <= end && v && (_num(v.kcal) != null || _num(v.protein) != null))
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([, v]) => v);
  const entries = logged.filter(nutritionDayComplete);
  return { windowStart: start, windowEnd: end, entries, partialDays: logged.length - entries.length };
}

// PeakForm-macrodoelen per dag uit het zelf ingestelde kcal-doel en de laatste
// weging (canon: "Macrodoelen bij concurrent training"). Eiwit 2,0 g/kg, vet
// 25% van kcal, koolhydraten de rest; 4/4/9 kcal per gram, zodat de drie samen
// op het kcal-doel uitkomen (afronding op hele grammen, hooguit enkele kcal).
// Los van de dagdoelen in het kookboek: dit zijn de doelen die PeakForm stelt.
const MACRO_PROTEIN_G_PER_KG = 2.0;
const MACRO_FAT_PCT = 25;

function macroTargets(targetKcal, weightKg) {
  const kcal = _num(targetKcal);
  if (kcal == null || kcal <= 0) return null;
  const w = _num(weightKg);
  const fatG = Math.round(kcal * MACRO_FAT_PCT / 100 / 9);
  const base = { kcal: Math.round(kcal), fatG, fatPct: MACRO_FAT_PCT, proteinGPerKg: MACRO_PROTEIN_G_PER_KG, weightUsed: w };
  // Zonder weging geen g/kg en dus geen eiwit- en koolhydraatdoel; geen aangenomen gewicht.
  if (!w || w <= 0) return { ...base, proteinG: null, carbsG: null, carbsGPerKg: null, feasible: null };
  const proteinG = Math.round(MACRO_PROTEIN_G_PER_KG * w);
  const restKcal = kcal - proteinG * 4 - fatG * 9;
  // Eiwit plus vet groter dan het kcal-doel: geen negatief koolhydraatdoel verzinnen.
  if (restKcal < 0) return { ...base, proteinG, carbsG: 0, carbsGPerKg: 0, feasible: false };
  const carbsG = Math.round(restKcal / 4);
  return { ...base, proteinG, carbsG, carbsGPerKg: Math.round(carbsG / w * 10) / 10, feasible: true };
}

// ── Fueling rond sessies (F1, canon VOE) ────────────────────────────────────
// Puur deterministisch: per geplande sessie het geschatte verbruik en vier
// adviezen (voor, tijdens, na, voor het slapen), per dag de dagklasse met de
// koolhydraatband en het kcal-doel van die dag. De AI rekent hier niets aan.
const {
  FUEL_DAY_CARB_G_PER_KG, FUEL_DAY_MODERATE_MIN, FUEL_DAY_HEAVY_MIN,
  CYCLING_KCAL_PER_KJ, RUN_KCAL_PER_KG_KM, TRAINING_DAY_EXTRA_KCAL_FRACTION,
  FUEL_LIGHT_MAX_MIN, FUEL_LONG_MIN,
  FUEL_PRE_MIN_DURATION, FUEL_PRE_WINDOW_H, FUEL_PRE_G_PER_KG_PER_H, FUEL_PRE_SNACK_G_PER_KG,
  FUEL_DURING_BANDS, FUEL_DURING_START_MIN, FUEL_FLUID_ML_PER_H,
  FUEL_POST_PROTEIN_G_PER_KG, FUEL_POST_PROTEIN_STRENGTH_G_PER_KG, FUEL_POST_MOMENT_MAX_H,
  FUEL_REFUEL_WINDOW_H, FUEL_REFUEL_G_PER_KG_PER_H, FUEL_REFUEL_HOURS,
  FUEL_BEDTIME_CASEIN_G, FUEL_DURING_MOMENT_MIN,
} = CANON;

// Zelfde terugval als de planner voor een sessie zonder tijd.
const FUEL_DEFAULT_START = '18:00';
// Maaltijdmomenten waar voor- en na-advies op kan landen; voor het slapen
// krijgt alleen het caseïne-advies (VOE-11) en eventueel eiwit na een late sessie.
const FUEL_MEAL_KEYS = ['breakfast', 'snack', 'lunch', 'dinner', 'bedtime'];

function _hmToMin(t) {
  const m = typeof t === 'string' && t.match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
function _minToHm(min) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
}
const _gPerKg = (w, perKg) => (w > 0 ? Math.round(w * perKg) : null);

function _isFuelSession(s) {
  return !!s && !s.unplanned && !s.missed && s.type !== 'rest' && (Number(s.duration) || 0) > 0;
}
function _isEnduranceType(s) { return s?.type === 'cycling' || s?.type === 'running'; }

// Geschat energieverbruik van een geplande duursessie (canon:VOE-03). IF volgt
// uit doel-TSS en duur; voor intervallen ligt het gemiddelde vermogen iets
// onder NP, dus de schatting zit daar een paar procent hoog. Kracht: geen getal.
function sessionEnergyKcal(s, { weightKg = null, ftp = null, thresholdPace = null } = {}) {
  if (!_isEnduranceType(s)) return null;
  const tss = Number(s.targetTSS ?? s.tss), min = Number(s.duration);
  if (!(tss > 0) || !(min > 0)) return null;
  const sec = min * 60;
  const IF = Math.sqrt(tss / (sec / 3600 * 100));
  if (s.type === 'cycling') {
    if (!(ftp > 0)) return null;
    const avgW = IF * ftp;
    const kj = avgW * sec / 1000;
    return { kcal: Math.round(kj * CYCLING_KCAL_PER_KJ), method: 'kj', IF: Math.round(IF * 100) / 100, avgW: Math.round(avgW), kj: Math.round(kj) };
  }
  if (!(thresholdPace > 0) || !(weightKg > 0)) return null;
  const km = IF * (1000 / thresholdPace) * sec / 1000;
  return { kcal: Math.round(km * weightKg * RUN_KCAL_PER_KG_KM), method: 'km', IF: Math.round(IF * 100) / 100, km: Math.round(km * 10) / 10 };
}

// Fuelingklasse van een duursessie (canon:VOE-05): lang, kwaliteit, matig, licht.
function fuelClass(s) {
  if (!_isEnduranceType(s)) return null;
  const dur = Number(s.duration) || 0;
  if (dur >= FUEL_LONG_MIN) return 'lang';
  const rank = plannedSessionKind(s)?.rank ?? null;
  if (rank != null && rank >= _KIND_RANK.SS) return 'kwaliteit';
  if ((rank == null || rank <= _KIND_RANK.Z2) && dur < FUEL_LIGHT_MAX_MIN) return 'licht';
  return 'matig';
}

// Koolhydraten en vocht tijdens de sessie (canon:VOE-07, canon:VOE-08).
function _duringAdvice(s, klasse) {
  const dur = Number(s.duration) || 0;
  const band = FUEL_DURING_BANDS.find(b => b.maxMin == null || dur < b.maxMin);
  const [lo, hi] = band.gPerH;
  const fluid = dur >= FUEL_DURING_BANDS[0].maxMin ? { mlPerH: FUEL_FLUID_ML_PER_H.slice(), regel: 'VOE-08' } : null;
  const base = { rangeGPerH: [lo, hi], vocht: fluid, regel: 'VOE-07' };
  if (hi === 0) return { ...base, advies: 'water', gPerH: 0, totalG: 0 };
  if (band.alleenKwaliteit) {
    return klasse === 'kwaliteit'
      ? { ...base, advies: 'mondspoelen', gPerH: null, totalG: null }
      : { ...base, advies: 'water', gPerH: 0, totalG: 0 };
  }
  const top = klasse === 'kwaliteit' || s.sessionType === 'race_sim';
  const gPerH = top ? hi : Math.round((lo + hi) / 2);
  const totalG = Math.round(gPerH * Math.max(0, dur - FUEL_DURING_START_MIN) / 60);
  return { ...base, advies: band.maxMin == null ? 'glucose_fructose' : 'koolhydraten', gPerH, totalG };
}

// Adviezen voor één sessie. ctx: { weightKg, ftp, thresholdPace, mealTimes
// (één dag: { breakfast: 'HH:MM', ... }), later: [{ startMin, klasse }] met
// de sessies erna (startMin in minuten vanaf middernacht van deze dag, de
// volgende dag dus vanaf 1440) }.
function sessionFueling(s, ctx = {}) {
  if (!_isFuelSession(s)) return null;
  const w = _num(ctx.weightKg);
  const meals = FUEL_MEAL_KEYS
    .map(key => ({ key, min: _hmToMin(ctx.mealTimes?.[key]) }))
    .filter(m => m.min != null);
  const startAssumed = _hmToMin(sessionTime(s)) == null;
  const start = startAssumed ? _hmToMin(FUEL_DEFAULT_START) : _hmToMin(sessionTime(s));
  const dur = Number(s.duration);
  const end = start + dur;
  const endurance = _isEnduranceType(s);
  const klasse = fuelClass(s);
  const regels = [];

  // Voor (canon:VOE-06): laatste moment 1 tot 4 uur voor de start, anders een snack.
  let voor = null;
  if (endurance && dur >= FUEL_PRE_MIN_DURATION && klasse !== 'licht') {
    const inWindow = meals.filter(m => m.key !== 'bedtime'
      && m.min <= start - FUEL_PRE_WINDOW_H.min * 60 && m.min >= start - FUEL_PRE_WINDOW_H.max * 60);
    const meal = inWindow.sort((a, b) => b.min - a.min)[0];
    if (meal) {
      const uren = (start - meal.min) / 60;
      const perKg = Math.round(FUEL_PRE_G_PER_KG_PER_H * uren * 100) / 100;
      voor = { moment: meal.key, tijd: _minToHm(meal.min), urenVoorStart: Math.round(uren * 10) / 10, carbsGPerKg: perKg, carbsG: _gPerKg(w, perKg), regel: 'VOE-06' };
    } else {
      voor = { moment: null, tijd: _minToHm(start - 60), urenVoorStart: 1, carbsGPerKg: FUEL_PRE_SNACK_G_PER_KG, carbsG: _gPerKg(w, FUEL_PRE_SNACK_G_PER_KG), regel: 'VOE-06' };
    }
    regels.push('VOE-06');
  }

  const tijdens = endurance ? _duringAdvice(s, klasse) : null;
  if (tijdens) regels.push('VOE-07', ...(tijdens.vocht ? ['VOE-08'] : []));

  // Na (canon:VOE-09): eerste moment binnen 2 uur na het einde, anders direct een snack.
  const proteinPerKg = endurance ? FUEL_POST_PROTEIN_G_PER_KG : FUEL_POST_PROTEIN_STRENGTH_G_PER_KG;
  const postMeal = meals.filter(m => m.min >= end && m.min - end <= FUEL_POST_MOMENT_MAX_H * 60)
    .sort((a, b) => a.min - b.min)[0];
  const na = {
    moment: postMeal ? postMeal.key : null, tijd: _minToHm(postMeal ? postMeal.min : end),
    proteinGPerKg: proteinPerKg, proteinG: _gPerKg(w, proteinPerKg), regel: 'VOE-09', herstel: null,
  };
  regels.push('VOE-09');

  // Snel bijvullen (canon:VOE-10) alleen als een kwaliteits- of lange sessie binnen 8 uur volgt.
  if (endurance) {
    const next = (ctx.later || []).find(n => n.startMin >= end && n.startMin - end <= FUEL_REFUEL_WINDOW_H * 60
      && (n.klasse === 'kwaliteit' || n.klasse === 'lang'));
    if (next) {
      na.herstel = {
        carbsGPerKgPerH: FUEL_REFUEL_G_PER_KG_PER_H, uren: FUEL_REFUEL_HOURS,
        carbsG: _gPerKg(w, FUEL_REFUEL_G_PER_KG_PER_H * FUEL_REFUEL_HOURS),
        volgendeOverUren: Math.round((next.startMin - end) / 6) / 10, regel: 'VOE-10',
      };
      regels.push('VOE-10');
    }
  }

  const energie = sessionEnergyKcal(s, { weightKg: w, ftp: ctx.ftp, thresholdPace: ctx.thresholdPace });
  if (energie) regels.push('VOE-03');
  if (klasse) regels.push('VOE-05');
  return {
    type: s.type, title: s.title || s.split || null, sessionType: s.sessionType || null,
    start: _minToHm(start), end: _minToHm(end), startMin: start, endMin: end, startAssumed,
    durationMin: dur, klasse, energie, voor, tijdens, na, regels,
  };
}

function _dayClass(enduranceMin) {
  if (enduranceMin >= FUEL_DAY_HEAVY_MIN) return 'zwaar';
  if (enduranceMin >= FUEL_DAY_MODERATE_MIN) return 'matig';
  return 'licht';
}

// Fueling van één dag (canon:VOE-01, canon:VOE-02, canon:VOE-04, canon:VOE-11,
// canon:VOE-12). ctx: { weightKg, ftp, thresholdPace, mealTimings (zoals
// getMealTimings: { weekday, weekend }), targetKcal }.
function dayFueling(date, weekPlan, ctx = {}) {
  const w = _num(ctx.weightKg);
  const weekend = [0, 6].includes(new Date(date + 'T12:00:00Z').getUTCDay());
  const mealTimes = ctx.mealTimings?.[weekend ? 'weekend' : 'weekday'] || ctx.mealTimes || {};
  const startOf = s => _hmToMin(sessionTime(s)) ?? _hmToMin(FUEL_DEFAULT_START);
  const own = (weekPlan?.[date] || []).filter(_isFuelSession)
    .map(s => ({ s, startMin: startOf(s) }))
    .sort((a, b) => a.startMin - b.startMin);
  const nextDay = (weekPlan?.[_addDaysISO(date, 1)] || []).filter(_isFuelSession)
    .map(s => ({ s, startMin: startOf(s) + 1440 }));
  const all = [...own, ...nextDay].map(x => ({ ...x, klasse: fuelClass(x.s) }));

  const sessions = own.map((x, i) => sessionFueling(x.s, {
    ...ctx, weightKg: w, mealTimes,
    later: all.filter(y => y.s !== x.s && y.startMin > x.startMin).map(y => ({ startMin: y.startMin, klasse: y.klasse })),
  }));

  const enduranceMin = sessions.filter(f => f.type === 'cycling' || f.type === 'running').reduce((a, f) => a + f.durationMin, 0);
  const dagklasse = _dayClass(enduranceMin);
  const band = FUEL_DAY_CARB_G_PER_KG[dagklasse];
  const koolhydraatBand = { gPerKg: band.slice(), g: w > 0 ? band.map(v => Math.round(v * w)) : null, regel: 'VOE-01' };

  // Kcal-doel van de dag: overbrugging eigen doel + fractie van het verbruik (VOE-04).
  const known = sessions.filter(f => f.energie);
  const verbruikKcal = known.reduce((a, f) => a + f.energie.kcal, 0);
  const verbruikOnvolledig = sessions.some(f => (f.type === 'cycling' || f.type === 'running') && !f.energie);
  const extraKcal = Math.round(verbruikKcal * TRAINING_DAY_EXTRA_KCAL_FRACTION);
  const base = macroTargets(ctx.targetKcal, w);
  let dagdoel = null;
  if (base) {
    const extraCarbsG = Math.round(extraKcal / 4);
    const carbsG = base.carbsG != null ? base.carbsG + extraCarbsG : null;
    dagdoel = {
      ...base, kcal: base.kcal + extraKcal, carbsG,
      carbsGPerKg: carbsG != null && w ? Math.round(carbsG / w * 10) / 10 : null,
      basisKcal: base.kcal, extraKcal, extraFractie: TRAINING_DAY_EXTRA_KCAL_FRACTION,
      methode: 'overbrugging', regel: 'VOE-04',
    };
  }

  // Adviezen per maaltijdmoment, in de volgorde van de sessies.
  const momenten = {};
  const push = (key, item) => { (momenten[key] ||= []).push(item); };
  sessions.forEach((f, i) => {
    if (f.voor?.moment) push(f.voor.moment, { rol: 'voor', sessie: i, carbsG: f.voor.carbsG, carbsGPerKg: f.voor.carbsGPerKg, regel: 'VOE-06' });
    if (f.na.moment) push(f.na.moment, { rol: 'na', sessie: i, proteinG: f.na.proteinG, proteinGPerKg: f.na.proteinGPerKg, regel: 'VOE-09' });
    // Een vast moment dat binnen de sessie valt (bijv. diner 18:30 bij een rit
    // van 18:00): de tijden in Instellingen kloppen dan niet met het plan.
    for (const key of FUEL_MEAL_KEYS) {
      const t = _hmToMin(mealTimes[key]);
      if (t != null && t >= f.startMin && t < f.endMin) push(key, { rol: 'valt_in_sessie', sessie: i });
    }
    if (f.na.herstel && f.na.moment) push(f.na.moment, { rol: 'herstel', sessie: i, carbsG: f.na.herstel.carbsG, regel: 'VOE-10' });
  });
  const caseine = sessions.some(f => f.type !== 'cycling' && f.type !== 'running')
    || sessions.some(f => f.klasse === 'kwaliteit' || f.klasse === 'lang');
  if (caseine && mealTimes.bedtime) push('bedtime', { rol: 'slapen', proteinG: FUEL_BEDTIME_CASEIN_G, eiwitsoort: 'caseine', regel: 'VOE-11' });

  // Moment tijdens training (VOE-12): open vanaf een duursessie van 75 minuten.
  const lange = sessions.find(f => (f.type === 'cycling' || f.type === 'running') && f.durationMin >= FUEL_DURING_MOMENT_MIN);
  const tijdensMoment = lange
    ? { open: true, tijd: lange.start, sessie: sessions.indexOf(lange), carbsG: lange.tijdens?.totalG ?? null, regel: 'VOE-12' }
    : { open: false, tijd: sessions.find(f => f.type === 'cycling' || f.type === 'running')?.start || null, sessie: null, carbsG: null, regel: 'VOE-12' };

  const regels = [...new Set(['VOE-01', 'VOE-02', ...(dagdoel ? ['VOE-04'] : []), ...sessions.flatMap(f => f.regels),
    ...(momenten.bedtime?.some(m => m.rol === 'slapen') ? ['VOE-11'] : []), 'VOE-12'])].sort();
  return {
    date, weightKg: w, dagklasse, duurMinuten: enduranceMin, koolhydraatBand,
    verbruikKcal, verbruikOnvolledig, dagdoel, sessies: sessions, momenten, tijdensMoment, regels,
  };
}

// ── Voedingsregels (M7 stap 2) ──────────────────────────────────────────────
// Een regel is een productkopie (waarden per 100 g of per portie) maal een
// hoeveelheid. Dit is de enige plek waar die vermenigvuldiging gebeurt.
function foodEntryFactor(entry) {
  const p = entry?.product || {};
  const q = _num(entry?.quantity);
  if (q == null || q <= 0) return 0;
  if (entry.unit === 'g') return p.basis === '100g' ? q / 100 : 0;
  if (entry.unit === 'portie') {
    if (p.basis === 'portie') return q;
    if (p.basis === '100g' && _num(p.portionG) > 0) return q * _num(p.portionG) / 100;
  }
  return 0;
}

function _roundMacros(t) {
  return {
    kcal: Math.round(t.kcal),
    protein: Math.round(t.protein * 10) / 10,
    carbs: Math.round(t.carbs * 10) / 10,
    fat: Math.round(t.fat * 10) / 10,
  };
}

function _rawEntryNutrients(entry) {
  const f = foodEntryFactor(entry);
  const p = entry?.product || {};
  return {
    kcal: (_num(p.kcal) || 0) * f,
    protein: (_num(p.protein) || 0) * f,
    carbs: (_num(p.carbs) || 0) * f,
    fat: (_num(p.fat) || 0) * f,
  };
}

function foodEntryNutrients(entry) {
  return _roundMacros(_rawEntryNutrients(entry));
}

// Totalen van één dag: gegeten en gepland apart, ook per maaltijdmoment.
// Onafgerond optellen, pas aan het eind afronden.
function foodLogDayTotals(entries) {
  const zero = () => ({ kcal: 0, protein: 0, carbs: 0, fat: 0 });
  const add = (a, b) => { a.kcal += b.kcal; a.protein += b.protein; a.carbs += b.carbs; a.fat += b.fat; };
  const totals = { gegeten: zero(), gepland: zero() };
  const byMeal = {};
  for (const e of entries || []) {
    if (e.status !== 'gegeten' && e.status !== 'gepland') continue;
    const n = _rawEntryNutrients(e);
    add(totals[e.status], n);
    if (!byMeal[e.meal]) byMeal[e.meal] = { gegeten: zero(), gepland: zero() };
    add(byMeal[e.meal][e.status], n);
  }
  const roundPair = o => ({ gegeten: _roundMacros(o.gegeten), gepland: _roundMacros(o.gepland) });
  const meals = {};
  for (const [k, v] of Object.entries(byMeal)) meals[k] = roundPair(v);
  return { ...roundPair(totals), byMeal: meals };
}

// Dagtotalen voor de rest van de engine: voor elke dag met minstens één
// gegeten regel is het dagtotaal de som van die regels; dagen zonder gegeten
// regels houden het historische dagtotaal uit de tabel nutrition. Geplande
// regels tellen nooit als inname.
function nutritionWithFoodLog(history, entries) {
  const byDate = {};
  for (const e of entries || []) {
    if (e.status !== 'gegeten') continue;
    (byDate[e.date] = byDate[e.date] || []).push(e);
  }
  const out = { ...(history || {}) };
  for (const [date, list] of Object.entries(byDate)) {
    out[date] = { ...foodLogDayTotals(list).gegeten, source: 'voedingsregels', entryCount: list.length };
  }
  return out;
}

function nutritionSummary(nutrition, weight, nowMs = Date.now(), targetKcal = null) {
  const { windowStart, windowEnd, entries, partialDays } = nutritionWindow(nutrition, nowMs);
  const wEntries = Object.entries(weight || {})
    .filter(([, v]) => _num(v) != null)
    .sort((a, b) => b[0].localeCompare(a[0]));
  const weightUsed = wEntries[0] ? _num(wEntries[0][1]) : null;
  const weightDate = wEntries[0] ? wEntries[0][0] : null;
  return {
    ...summarizeNutrition(entries, weightUsed),
    weightUsed, weightDate,
    daysLogged: entries.length, daysPartial: partialDays,
    windowStart, windowEnd,
    macroTargets: macroTargets(targetKcal, weightUsed)
  };
}

// Voedingsdeel van de readiness-score (×0.8 → max 8). Canon §Readiness Score:
// <3 volledig gelogde dagen of geen gewicht voor de eiwitdeelscore → neutraal, nooit
// laag. Eén bron voor readinessScore en de uitleg op de Voeding-tab.
const NUTRITION_READINESS = {
  minDays: 3,
  proteinGPerKg: [{ min: 2.0, points: 5 }, { min: 1.6, points: 3 }],
  kcal: [{ min: 1800, points: 5 }, { min: NUTRITION_COMPLETE_DAY_KCAL, points: 3 }],
  neutralPart: 2.5, neutralTotal: 5, factor: 0.8, max: 8,
};
function nutritionReadiness(recentNutrition, currentWeight) {
  const R = NUTRITION_READINESS;
  const tier = (v, tiers) => (tiers.find(t => v >= t.min) || { points: 0 }).points;
  if (!recentNutrition || recentNutrition.length < R.minDays) {
    return { score: Math.round(R.neutralTotal * R.factor), raw: R.neutralTotal, proteinPoints: null, kcalPoints: null, neutral: 'days', days: recentNutrition ? recentNutrition.length : 0 };
  }
  const ns = summarizeNutrition(recentNutrition, currentWeight);
  const proteinPoints = ns.proteinPerKg == null ? R.neutralPart : tier(ns.proteinPerKg, R.proteinGPerKg);
  const kcalPoints = ns.avgKcal == null ? R.neutralPart : tier(ns.avgKcal, R.kcal);
  const raw = proteinPoints + kcalPoints;
  return { score: Math.round(raw * R.factor), raw, proteinPoints, kcalPoints, neutral: ns.proteinPerKg == null ? 'weight' : null, days: recentNutrition.length };
}

// ────────────────────────────────────────────────────────────────────────────
// READINESS SCORE — duurbelasting + krachtherstel + voeding + slaap
// ────────────────────────────────────────────────────────────────────────────
// Maximum per onderdeel van readinessScore (som 100); de Vandaag-staven en de
// coachchat tonen elk onderdeel als score/max.
const READINESS_PART_MAX = Object.freeze({ tsb: 28, sleep: 20, acwr: 16, monotony: 12, loadSlope: 8, nutrition: 8, strengthFatigue: 8 });
function readinessScore(enduranceMetrics, strengthMetrics, recentNutrition, currentWeight, personalModel, settings, sleepMetrics = null) {
  const optimalTSB = personalModel?.optimalTSB ?? { min: -10, max: 5 };

  // TSB component (×0.8 → max 28) — alleen duurtraining
  // null = te weinig historie voor een oordeel: geen aftrek.
  const tsb = judgedTsb(enduranceMetrics);
  let tsbRaw = 35;
  if (tsb == null) tsbRaw = 35;
  else if (tsb < optimalTSB.min - 25) tsbRaw = 0;
  else if (tsb < optimalTSB.min - 10) tsbRaw = 8;
  else if (tsb < optimalTSB.min) tsbRaw = 22;
  else if (tsb > optimalTSB.max + 15) tsbRaw = 26;
  else if (tsb > optimalTSB.max + 5) tsbRaw = 30;
  const tsbScore = Math.round(tsbRaw * 0.8);

  // ACWR component (×0.8 → max 16) — alleen duurtraining
  let acwrRaw = 20;
  if (enduranceMetrics.acwr == null) acwrRaw = 20;      // te weinig historie: geen aftrek
  else if (enduranceMetrics.acwr > 1.5) acwrRaw = 0;
  else if (enduranceMetrics.acwr > 1.3) acwrRaw = 8;
  else if (enduranceMetrics.acwr > 1.2) acwrRaw = 14;
  else if (enduranceMetrics.acwr < 0.6) acwrRaw = 12;
  const acwrScore = Math.round(acwrRaw * 0.8);

  // Monotony component (×0.8 → max 12) — alleen duurtraining
  let monotonyRaw = 15;
  if (enduranceMetrics.monotony > 2.5) monotonyRaw = 0;
  else if (enduranceMetrics.monotony > 2.0) monotonyRaw = 6;
  else if (enduranceMetrics.monotony > 1.7) monotonyRaw = 11;
  const monotonyScore = Math.round(monotonyRaw * 0.8);

  // Load slope (×0.8 → max 8)
  let loadSlopeRaw = 10;
  if (enduranceMetrics.acwr > 1.4) loadSlopeRaw = 2;
  else if (enduranceMetrics.acwr > 1.25) loadSlopeRaw = 6;
  const loadSlopeScore = Math.round(loadSlopeRaw * 0.8);

  // Voeding (×0.8 → max 8), zie nutritionReadiness.
  const nutritionScore = nutritionReadiness(recentNutrition, currentWeight).score;

  // Krachtherstel component (×0.8 → max 8)
  let strengthFatigueRaw = 10;
  if (strengthMetrics) {
    const daysSinceLower = strengthMetrics.muscleGroups?.lower_body?.daysSinceLastSession ?? 99;
    // Week tot nu tegen dezelfde weekdagen van eerdere weken, niet tegen volle weken.
    const volRatio = strengthMetrics.avgSameDays3w > 0
      ? strengthMetrics.weeklyLoad / strengthMetrics.avgSameDays3w : 1;
    if (daysSinceLower <= 1) strengthFatigueRaw = 2;
    else if (daysSinceLower <= 2) strengthFatigueRaw = 5;
    else if (daysSinceLower <= 3) strengthFatigueRaw = 7;
    if (volRatio > 1.5) strengthFatigueRaw = Math.max(0, strengthFatigueRaw - 3);
    else if (volRatio > 1.2) strengthFatigueRaw = Math.max(0, strengthFatigueRaw - 1);
  }
  const strengthFatigueScore = Math.round(strengthFatigueRaw * 0.8);

  // Slaap component (max 20)
  const sleepScore = sleepMetrics ? Math.round(sleepMetrics.sleepScore * 0.20) : 10;

  const total = tsbScore + acwrScore + monotonyScore + loadSlopeScore + nutritionScore + strengthFatigueScore + sleepScore;
  return {
    total,
    breakdown: {
      tsb: tsbScore, acwr: acwrScore, monotony: monotonyScore,
      loadSlope: loadSlopeScore, nutrition: nutritionScore, strengthFatigue: strengthFatigueScore,
      sleep: sleepScore
    },
    interpretation: total >= 80 ? 'uitgerust' : total >= 65 ? 'goed' : total >= 50 ? 'matig' : total >= 35 ? 'vermoeid' : 'overbelast'
  };
}

// ────────────────────────────────────────────────────────────────────────────
// PERSONAL RESPONSE MODEL
// ────────────────────────────────────────────────────────────────────────────
function buildPersonalResponseModel(activities, history, settings) {
  const cyclingActs = activities.filter(a =>
    (a.type === 'Ride' || a.type === 'VirtualRide') &&
    a.moving_time > 1800 && a.average_watts &&
    !isUnreliablePower(a.start_date?.split('T')[0] || '', settings)
  );

  if (cyclingActs.length < 20) {
    return {
      optimalTSB: { min: -10, max: 5 },
      fatigueDelay: 1, loadTolerance: 'onbekend', interferenceSensitivity: 'onbekend',
      note: 'Onvoldoende data voor gepersonaliseerd model — defaults gebruikt.'
    };
  }

  const npValues = cyclingActs.map(a => a.weighted_average_watts || a.average_watts);
  const top10pct = pctile(npValues, 90);
  const topRides = cyclingActs.filter(a => (a.weighted_average_watts || a.average_watts) >= top10pct);
  const tsbAtTopRides = topRides.map(a => history[a.start_date?.split('T')[0]]?.tsb).filter(t => t !== undefined);

  let optimalTSB = { min: -10, max: 5 };
  if (tsbAtTopRides.length >= 5) {
    const srt = [...tsbAtTopRides].sort((a, b) => a - b);
    optimalTSB = {
      min: Math.round(srt[Math.floor(srt.length * 0.25)]),
      max: Math.round(srt[Math.floor(srt.length * 0.75)])
    };
  }

  const weeklyMax = {};
  Object.entries(history).forEach(([day, h]) => {
    const d = new Date(day);
    const dow = (d.getDay() + 6) % 7;
    const mon = new Date(d); mon.setDate(d.getDate() - dow);
    const wk = mon.toISOString().split('T')[0];
    if (!weeklyMax[wk]) weeklyMax[wk] = { totalLoad: 0, minTSB: 0 };
    weeklyMax[wk].totalLoad += h.load;
    if (h.tsb < weeklyMax[wk].minTSB) weeklyMax[wk].minTSB = h.tsb;
  });

  const sustainableWeeks = Object.values(weeklyMax).filter(w => w.minTSB > -25);
  const sustainableLoads = sustainableWeeks.map(w => w.totalLoad).sort((a, b) => b - a);
  const loadTolerance = sustainableLoads.length ? Math.round(pctile(sustainableLoads, 90)) : null;

  return {
    optimalTSB, fatigueDelay: 2,
    loadTolerance: loadTolerance ? `~${loadTolerance} ETL/week zonder overreaching` : 'onbekend',
    interferenceSensitivity: 'medium',
    sampleSize: { topRides: topRides.length, sustainableWeeks: sustainableWeeks.length }
  };
}

// ────────────────────────────────────────────────────────────────────────────
// ADAPTIVE PLANNING
// ────────────────────────────────────────────────────────────────────────────
function adaptiveWeekAdjustments(weekPlan, readiness, overreaching, plateaus, currentZoneModel, legHistory = []) {
  const suggestions = {};
  Object.entries(weekPlan || {}).forEach(([date, sessions]) => {
    const adjusted = sessions.map(s => ({ ...s, suggestion: null, reason: null }));
    adjusted.forEach(s => {
      const reasons = [];
      if (readiness.total < 50) {
        if (s.type === 'cycling' && s.duration > 60) {
          s.suggestion = 'recovery ride'; s.duration = Math.min(s.duration, 60);
          reasons.push(`Readiness ${readiness.total}/100 — beperk tot recovery ride`);
        }
        if (s.type === 'gym') {
          s.suggestion = 'reduce volume to MEV';
          reasons.push(`Readiness ${readiness.total}/100 — reduceer volume tot MEV`);
        }
      }
      if (overreaching.level === 'severe' || overreaching.level === 'moderate') {
        if (s.type === 'cycling' && s.duration > 45) {
          s.suggestion = 'recovery ride <45min Z1';
          reasons.push(`Overreaching ${overreaching.level} — vervang door pure recovery`);
        }
        if (s.type === 'gym' && (s.split === 'Legs' || (_isHevyChoice(s) && isPlannedLegsSession(s, legHistory)))) {
          s.suggestion = 'skip or move to next week';
          reasons.push(`Overreaching ${overreaching.level} — lower body sessie blokkeren`);
        }
      }
      const cyclingPlateau = plateaus.find(p => p.domain === 'cycling');
      if (cyclingPlateau && s.type === 'cycling' && !s.suggestion) {
        if (currentZoneModel?.lowPct > 80 && currentZoneModel?.highPct < 8) {
          s.suggestion = 'voeg VO2max intervallen toe (5×4min Z5, 3min herstel)';
          reasons.push('Plateau cycling — huidige verdeling te eenzijdig laag');
        } else if (currentZoneModel?.midPct > 30) {
          s.suggestion = 'shift naar polarized: meer Z2, minder Z3';
          reasons.push('Plateau cycling — te veel grey zone');
        }
      }
      const strengthPlateau = plateaus.find(p => p.domain === 'strength');
      if (strengthPlateau && s.type === 'gym' && !s.suggestion) {
        s.suggestion = 'verander rep range of voeg accommodating resistance toe';
        reasons.push(`Plateau ${strengthPlateau.exercise} — varieer prikkel`);
      }
      if (reasons.length) s.reason = reasons.join(' | ');
    });
    suggestions[date] = adjusted;
  });
  return suggestions;
}

// ────────────────────────────────────────────────────────────────────────────
// PERIODISERING (C5j): de enige bron voor fase, blokweek, herstelweek, taper,
// weekdoel en intensiteitsverdeling. planner.js bouwt hier alleen sessies op;
// de Planning-tab, de AI-context en de weekbijsturing lezen dezelfde rijen.
// Canon: docs/PeakForm_Trainingstheorie.md, secties "Periodisering: fasen,
// mesocycli en de 3:1 structuur", "Tapering: de kunst van het aftapereren",
// "Trainingsintensiteitsverdeling" en "Intensiteitsverdeling en periodisering
// per atleetsituatie".
// ────────────────────────────────────────────────────────────────────────────

// Prescriptieve IF per zone (planningsmidpoints). Verhuisd uit planner.js omdat
// de urencap van het weekdoel ermee rekent; planner.js importeert hem terug.
const { POPULATION_PRIORS } = require('./athleteParams');
const ZONE_IF = { Z1: 0.50, Z2: 0.65, Z3: 0.83, Z4: 0.98, Z5: 1.12, SS: 0.90 };

// ─── Doel-profielen ───────────────────────────────────────────────────────────

// Periodiseringsconstanten uit het regelregister (docs/canon/regels/PER.json).
// Niet hier wijzigen: pas het register aan en draai `npm run canon:gen`.
const {
  GOAL_RAMP_MULTIPLIER, GOAL_DIST_SHIFT, DIST_BASE, LEVEL_CTL_BOUNDS, LEVEL_MIN_HISTORY_DAYS,
  ROLLING_BLOCK_WEEKS, PHASE_RAMP_CTL, RAMP_CAP_CTL_PER_WEEK, NOVICE_RAMP_CAP_CTL_PER_WEEK,
  WEEK_TARGET_FLOOR_TSS, RECOVERY_LOAD_FACTOR, PYRAMIDAL_PHASE_DIST,
  BUILD_MAX_WEEKS_TO_EVENT, PEAK_MAX_WEEKS_TO_EVENT, FATLOSS_TRIGGER_KG,
  MAINTENANCE_MIN_SESSIONS, MAINTENANCE_MAX_SESSIONS, DEFAULT_BUDGET_WEEKS, DEFAULT_BUDGET_MARGIN, MAIN_SPORT_WEEKS, CANON_REGELS,
  MIN_LOAD_WEEKS_BETWEEN_RECOVERY, BASE_ACCENTS, GOAL_ACCENTS,
} = CANON;
// Modifiers leveren geen eigen constante: masters (vanaf 50 jaar) lezen hun
// waarde uit de regel zelf. canon:PER-03 canon:PER-08
const MASTERS_LOAD_WEEKS = CANON_REGELS['PER-03'].parameters.loadWeeksBeforeRecovery.waarde;
const MASTERS_RAMP_CAP_CTL_PER_WEEK = CANON_REGELS['PER-08'].parameters.rampCapCtlPerWeek.waarde;
// Bodem waar de leerlaag de urenbudgetgrenzen niet onder mag schuiven: de
// ondergrens van de band. canon:PER-14
const TIME_BUDGET_FLOORS = {
  moderate: CANON_REGELS['PER-14'].parameters.timeBudgetModerateMinHours.band[0],
  high: CANON_REGELS['PER-14'].parameters.timeBudgetHighMinHours.band[0],
};

// Opbouwtempo en verschuiving van de verdeling per doeltype komen uit het
// register (canon:PER-09 canon:PER-18); hit, deficitVolumeFactor en
// protectIntensity zijn nog geen registerparameters. canon:PER-20 canon:PER-22
const _goal = (key, rest) => ({ rampMultiplier: GOAL_RAMP_MULTIPLIER[key], distShift: { ...GOAL_DIST_SHIFT[key] }, ...rest });
const GOAL_PROFILES = {
  event:       _goal('event',       { hit: 'phase' }),
  base:        _goal('base',        { hit: 'low' }),
  ftp:         _goal('ftp',         { hit: 'threshold' }),
  vo2max:      _goal('vo2max',      { hit: 'vo2max' }),
  fatloss:     _goal('fatloss',     { hit: 'low', deficitVolumeFactor: 0.85, protectIntensity: true }),
  maintenance: _goal('maintenance', { hit: 'hold', minSessions: MAINTENANCE_MIN_SESSIONS, maxSessions: MAINTENANCE_MAX_SESSIONS }),
  // Kracht of spiermassa als hoofddoel: duur blijft op behoud en groeit niet (canon:INT-15).
  strength:    _goal('strength',    { hit: 'hold' }),
  hypertrophy: _goal('hypertrophy', { hit: 'hold' }),
};
// DIST_BASE (streefverdeling per model) komt uit het register. canon:PER-16

// ─── Periodisering per atleetsituatie (R7, canon:PER-12 canon:PER-15) ────────

// LEVEL_CTL_BOUNDS komt uit het register (canon:PER-12).
// cycling: bestaande niveaudrempels, ongewijzigd overgenomen.
// running: afgeleide synthese, GEEN gepubliceerde tabel. Geijkt op
// rTSS-equivalenten: rCTL 40 ≈ 280 rTSS/week ≈ 4-5u lopen rond drempel-IF.
// Zelfde status als RUN_ZONE_IF (zie R1-besluitlog).

// LEVEL_MIN_HISTORY_DAYS (canon:PER-13) is 2× ctlTimeConstantDays (42). Onder
// deze historielengte is CTL nog niet verzadigd en is 'novice' de veilige
// aanname, ongeacht de gemeten waarde. Voor een beginner is de verdeling
// ondergeschikt aan consistentie en geleidelijke volumeopbouw.

// Lengte van de PMC-historie in dagen. computeLoadMetrics levert history als
// object { datum: {...} }; een array telt ook. Zonder historie null, zodat
// deriveLevel dan alleen op CTL beslist (zelfde gedrag als zonder gegevens).
function historyDaysOf(history) {
  if (Array.isArray(history)) return history.length;
  if (history && typeof history === 'object') return Object.keys(history).length;
  return null;
}

function deriveLevel({ ctl, historyDays = null }, discipline = 'cycling') {
  if (historyDays !== null && historyDays < LEVEL_MIN_HISTORY_DAYS) return 'novice';
  const b = LEVEL_CTL_BOUNDS[discipline] || LEVEL_CTL_BOUNDS.cycling;
  return ctl < b.novice ? 'novice' : ctl <= b.intermediate ? 'intermediate' : ctl <= b.advanced ? 'advanced' : 'elite';
}

// Puur, muteert params niet. Analoog aan clampInterferenceParams (R4-precedent):
// de leerlaag mag deze knoppen verschuiven, maar niet onder de canon-bodem.
function clampProfileParams(params) {
  const timeBudgetHighMinHours = Math.max(TIME_BUDGET_FLOORS.high, params.timeBudgetHighMinHours);
  const timeBudgetModerateMinHours = Math.min(
    Math.max(TIME_BUDGET_FLOORS.moderate, params.timeBudgetModerateMinHours),
    timeBudgetHighMinHours - 1e-9
  );
  return { ...params, timeBudgetHighMinHours, timeBudgetModerateMinHours };
}

// situation: { weeklyHours, level, discipline = 'cycling', phase = 'build',
//              role = 'primary' }. Retourneert { distributionModel, timeBudget,
// rationale }. rationale is een korte Nederlandse string; geen AI, geen schatting.
function selectPeriodizationProfile(situation, params) {
  const { weeklyHours, level, discipline = 'cycling', phase = 'build', role = 'primary' } = situation;
  const p = clampProfileParams(params);
  const timeBudget = weeklyHours >= p.timeBudgetHighMinHours ? 'high'
    : weeklyHours >= p.timeBudgetModerateMinHours ? 'moderate' : 'low';
  // Bosquet-taper verlaagt volume, niet intensiteit: de taper erft het profiel
  // van de piekfase i.p.v. terug te vallen naar een lager model.
  const effPhase = (phase === 'taper' || phase === 'race_week') ? 'peak' : phase;

  let distributionModel, rationale;

  if (level === 'novice') {
    distributionModel = 'pyramidal';
    rationale = 'Beginner: verdeling ondergeschikt aan consistentie en geleidelijke volumeopbouw.';
  } else if (discipline === 'running' && role === 'secondary') {
    distributionModel = 'pyramidal';
    rationale = 'Lopen als tweede sport: laag loopvolume, hoog aandeel lage band, beperkt EIMD en interferentie.';
  } else if (discipline === 'cycling') {
    if (timeBudget === 'low') {
      distributionModel = 'sweetspot';
      rationale = '4-6u levert te weinig absolute uren in de lage band; licht drempelgericht is efficiënter.';
    } else if (timeBudget === 'moderate') {
      distributionModel = 'pyramidal';
      rationale = 'Gematigd tijdsbudget: pyramidale verdeling.';
    } else {
      distributionModel = effPhase === 'base' ? 'pyramidal' : 'polarized';
      rationale = effPhase === 'base'
        ? 'Hoog tijdsbudget, basisfase: pyramidaal bouwen.'
        : 'Hoog tijdsbudget, build/piek: polariseren.';
    }
  } else {
    if (timeBudget === 'low') {
      distributionModel = 'polarized';
      rationale = 'Recreatieve lopers op laag volume winnen meer met polarized dan drempeltraining (Muñoz & Seiler).';
    } else if (timeBudget === 'moderate') {
      distributionModel = effPhase === 'peak' ? 'polarized' : 'pyramidal';
      rationale = effPhase === 'peak'
        ? 'Richting wedstrijd: polariseren (Kenneally).'
        : 'Overwegend pyramidaal, polariseert richting wedstrijd (Kenneally).';
    } else {
      distributionModel = effPhase === 'base' ? 'pyramidal' : 'polarized';
      rationale = effPhase === 'base'
        ? 'Hoog tijdsbudget, basisfase: pyramidaal bouwen.'
        : 'Hoog tijdsbudget, build/piek: polariseren.';
    }
  }

  return { distributionModel, timeBudget, rationale };
}

// Zelfde regel als voorheen in planner.js: expliciete goals.mode wint elders,
// dit is de automatische afleiding.
function deriveMode(goals, currentWeight, nowMs = Date.now()) {
  if (goals.eventDate && _isoToUTCms(goals.eventDate) > nowMs) return 'event';
  if (goals.weightTarget) {
    const m = String(goals.weightTarget).match(/[\d.]+/);
    if (m) {
      const target = parseFloat(m[0]);
      if (!isNaN(target) && currentWeight - target > FATLOSS_TRIGGER_KG) return 'fatloss'; // canon:PER-19
    }
  }
  return 'base';
}

function _isoToUTCms(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}
function _mondayOfISO(iso) {
  const dt = new Date(_isoToUTCms(iso));
  dt.setUTCDate(dt.getUTCDate() - (dt.getUTCDay() + 6) % 7);
  return dt.toISOString().slice(0, 10);
}
function _addDaysISO(iso, n) {
  return new Date(_isoToUTCms(iso) + n * 86400000).toISOString().slice(0, 10);
}
function _daysBetweenISO(a, b) {
  return Math.round((_isoToUTCms(b) - _isoToUTCms(a)) / 86400000);
}

// Ankerweek voor de blokteller zonder toekomstig event. Een maandag; elke
// maandag ligt er een veelvoud van 7 dagen vanaf, dus de teller is stabiel.
const PLAN_ORIGIN_MONDAY = '2024-01-01';
// ROLLING_BLOCK_WEEKS (doorlopend blok zonder A-doel) komt uit het register.
// canon:PER-10

// PHASE_RAMP_CTL, de CTL-opbouw per belastingsweek per fase, komt uit het
// register (canon:PER-06). params.rampCapCtlPerWeek is de bovengrens (leerlaag).

// Weekdoel als fractie van normaal (CTL × 7). Herstelweek: RECOVERY_LOAD_FACTOR
// uit het register (canon:PER-04); taper T-2 50% en raceweek T-1 30% conform
// canon "Tapering": volume in één stap omlaag, intensiteit ongemoeid.
const TAPER_LOAD_FACTOR     = 0.50;
const RACE_WEEK_LOAD_FACTOR = 0.30;
const TAPER_WEEKS = 2; // T-2 taper + T-1 raceweek

// PYRAMIDAL_PHASE_DIST, de streefverdeling per fase voor het pyramidale
// profiel, komt uit het register (canon:PER-17). Polarized en sweetspot volgen
// DIST_BASE.

// Fase op weken tot het event, waarbij 1 de week is waarin het event valt.
// Grenzen uit het register (canon:PER-01): base boven BUILD_MAX_WEEKS_TO_EVENT,
// build tot en met die grens, piek tot en met PEAK_MAX_WEEKS_TO_EVENT, en de
// laatste twee weken taper (T-2) en raceweek (T-1).
function phaseForWeeksToEvent(weeksToEvent) {
  if (weeksToEvent <= 1) return 'race_week';
  if (weeksToEvent <= 2) return 'taper';
  if (weeksToEvent <= PEAK_MAX_WEEKS_TO_EVENT) return 'peak';
  if (weeksToEvent <= BUILD_MAX_WEEKS_TO_EVENT) return 'build';
  return 'base';
}

// Puur. Streefverdeling van de week: basisverdeling van het profiel, verschoven
// met de distShift van het doeltype, genormaliseerd. Herstelweek is 100% laag.
// Taper en raceweek erven de piekverdeling: de taper verlaagt volume, niet
// intensiteit. canon:PER-05
function weekDistribution(distributionModel, phase, goalType, isDeload, eventShift = null) {
  if (isDeload) return { low: 1, mid: 0, high: 0 };
  const effPhase = (phase === 'taper' || phase === 'race_week') ? 'peak' : phase;
  const base = distributionModel === 'pyramidal'
    ? (PYRAMIDAL_PHASE_DIST[effPhase] || PYRAMIDAL_PHASE_DIST.build)
    : (DIST_BASE[distributionModel] || DIST_BASE.pyramidal);
  const profile = GOAL_PROFILES[goalType === 'composition' ? 'fatloss' : goalType] || GOAL_PROFILES.base;
  // EP3: het eventprofiel telt op bij de distShift van het doeltype.
  const es = eventShift || { low: 0, mid: 0, high: 0 };
  const shift = { low: profile.distShift.low + es.low, mid: profile.distShift.mid + es.mid, high: profile.distShift.high + es.high };
  const raw = {
    low:  Math.max(0, Math.min(1, base.low  + shift.low)),
    mid:  Math.max(0, Math.min(1, base.mid  + shift.mid)),
    high: Math.max(0, Math.min(1, base.high + shift.high)),
  };
  const sum = raw.low + raw.mid + raw.high || 1;
  return { low: raw.low / sum, mid: raw.mid / sum, high: raw.high / sum };
}

// ─── Meerdere doelen: A-, B- en C-prioriteit (C8) ─────────────────────────────
// Canon docs/PeakForm_Trainingstheorie.md, sectie "Meerdere doelen: A-, B- en
// C-prioriteit". Alleen een A-doel krijgt de volle taper en is het anker van
// fase en blokweek; de week erna is altijd een herstelweek. Een B-doel krijgt
// een mini-taper (twee Z2-dagen ervoor, een Z2-dag erna, weekdoel × 0,80) en
// laat fase en blokweek ongemoeid. Een C-doel wordt doorgetraind: de dag zelf
// is de harde sessie van de week, de dag ervoor maximaal Z2.
const EVENT_PRIORITIES = Object.freeze(['A', 'B', 'C']);
const B_EVENT_WEEK_FACTOR = 0.80;
// TrainingPeaks/TrainerRoad: een echte piek lukt 2-3 keer per jaar met minstens
// 12 weken ertussen. Korter mag, maar de Planning-tab waarschuwt.
const A_EVENT_MIN_SPACING_WEEKS = 12;
const MACROCYCLE_MAX_WEEKS = 104;

// offset telt vanaf de eerste wedstrijddag; positieve offsets tellen vanaf de
// laatste dag van een meerdaags doel (C8b). Alle wedstrijddagen zijn offset 0.
// opener: de planner zet op die dag één openersessie in de sport van het doel
// (C8b, canon "Meerdere doelen: A-, B- en C-prioriteit").
const EVENT_DAY_RULES = Object.freeze({
  A: [
    { offset: -1, maxZone: 2, opener: true, reason: 'opener_a_event', label: 'opener vóór A-doel' },
    { offset: 0, blocked: true, maxZone: 5, reason: 'a_event', label: 'A-doel' },
  ],
  B: [
    { offset: -2, maxZone: 2, reason: 'before_b_event', label: 'vóór B-doel' },
    { offset: -1, maxZone: 2, opener: true, reason: 'opener_b_event', label: 'opener vóór B-doel' },
    { offset: 0, blocked: true, maxZone: 5, reason: 'b_event', label: 'B-doel' },
  ],
  C: [
    { offset: -1, maxZone: 2, reason: 'before_c_event', label: 'vóór C-doel' },
    { offset: 0, blocked: true, maxZone: 5, reason: 'c_event', label: 'C-doel' },
  ],
});
const NO_EVENT_CONSTRAINT = Object.freeze({ maxZone: 5, reason: 'no_restriction', blocked: false });

// Herstel na een wedstrijd (canon:PER-30, canon "Meerdere doelen: A-, B- en
// C-prioriteit", alinea Herstel na een wedstrijd). Geldt voor A, B en C: de
// prioriteit bepaalt alleen de voorbereiding. Puur. Geeft het aantal dagen na
// de (laatste) wedstrijddag met plafond Z2 (easyDays) en daarvan de eerste
// dagen zonder lopen (noRunDays); fietsen tot Z2 mag dan wel. Duur is per dag
// (C8b). Zonder duur de typische duur van de loopsnelkeuze, anders de terugval
// van één Z2-dag (het oude B-gedrag).
const { RECOVERY_BANDS } = CANON;
function postEventRecovery(event) {
  const B = RECOVERY_BANDS;
  const e = event || {};
  const running = e.sport === 'running';
  const minutes = Number(e.duration_min) > 0 ? Number(e.duration_min)
    : running && B.presetMinutes[e.preset] ? B.presetMinutes[e.preset] : null;
  if (minutes == null) return { easyDays: B.fallbackEasyDays, noRunDays: 0, minutes: null };
  const band = (running ? B.running : B.cycling).find(b => b.maxMin == null || minutes <= b.maxMin);
  let { easyDays, noRunDays } = band;
  // Trail: afdalen verlengt het functieverlies (canon "Excentrische belasting en spierschade").
  if (running && (e.surface === 'trail' || e.preset === 'trail')) {
    easyDays += B.downhillExtraDays;
    noRunDays += B.downhillExtraDays;
  }
  if ((e.days || 1) > 1) easyDays += B.multiDayExtraEasyDays;
  return { easyDays, noRunDays: Math.min(noRunDays, easyDays), minutes };
}

// C8b: wedstrijdbelasting per wedstrijddag uit de verwachte duur (per dag) en
// een IF per duurband. Banden: de IF-richtwaarden van Coggan (TrainingPeaks,
// "Normalized Power, Intensity Factor and Training Stress Score"): proloog
// >1,15; korte tijdrit (15 km) 1,05-1,15; 40 km-tijdrit, criterium en
// wegwedstrijd korter dan 2,5 u 0,95-1,05; wegwedstrijd langer dan 2,5 u
// 0,85-0,95. PeakForm neemt het midden van elke band. Hardlopen volgt
// dezelfde banden (drempel = ongeveer het tempo van een uur racen); dat is
// een aanname, geen gepubliceerde loop-tabel. Zonder duur valt de reservering
// terug op EVENT_DAY_TSS_FALLBACK (de oude vaste aanname).
const RACE_IF_BANDS = Object.freeze([
  Object.freeze({ maxMin: 8, if: 1.20 }),
  Object.freeze({ maxMin: 30, if: 1.10 }),
  Object.freeze({ maxMin: 150, if: 1.00 }),
  Object.freeze({ maxMin: Infinity, if: 0.90 }),
]);
const EVENT_DAY_TSS_FALLBACK = 70;

// Puur. Verwachte TSS van één wedstrijddag van dit doel. Een A-doel krijgt 0:
// de taper- en raceweekfactoren (Bosquet 2007) gaan over het trainingsvolume
// rond de wedstrijd, de wedstrijd zelf valt daarbuiten. B en C tellen mee in
// het weekdoel: het blok loopt door en de wedstrijd vervangt een sessie.
function raceDayTSS(event) {
  if (!event || event.priority === 'A') return 0;
  const dur = event.duration_min;
  if (!(dur > 0)) return EVENT_DAY_TSS_FALLBACK;
  const band = RACE_IF_BANDS.find(b => dur <= b.maxMin);
  return Math.round((dur / 60) * band.if * band.if * 100);
}

// Puur. Offset van dateISO ten opzichte van het doel, met alle dagen van een
// meerdaags doel als 0 en de dagen erna geteld vanaf de laatste wedstrijddag.
function _eventOffset(event, dateISO) {
  const off = _daysBetweenISO(event.date, dateISO);
  const last = Math.max(1, event.days || 1) - 1;
  if (off < 0) return off;
  return off <= last ? 0 : off - last;
}

// Eventprofiel (stap 2 van 5): optionele velden die het soort doel beschrijven.
// Canon: docs/PeakForm_Trainingstheorie.md, sectie "Specificiteit per eventtype".
// Leeg = huidig gedrag. Snelkeuze en ondergrond hangen af van de sport.
const EVENT_PROFILE_PRESETS = Object.freeze({
  cycling: Object.freeze(['prologue', 'time_trial', 'hill_climb_tt', 'criterium', 'road_race', 'gran_fondo']),
  running: Object.freeze(['5k', '10k', 'half_marathon', 'marathon', 'trail']),
});
const EVENT_PROFILE_SURFACES = Object.freeze({
  cycling: Object.freeze(['road', 'gravel', 'mtb']),
  running: Object.freeze(['road', 'trail']),
});
const EVENT_EFFORT_PATTERNS = Object.freeze(['steady', 'variable']);
const EVENT_PROFILE_FIELDS = Object.freeze(['duration_min', 'elevation_m', 'effort_pattern', 'days', 'surface', 'preset']);
const EVENT_PROFILE_LIMITS = Object.freeze({
  duration_min: [1, 2880],   // 1 min tot 48 u (ultra/meerdaags per dag ruim)
  elevation_m:  [0, 20000],  // hoogtemeters (fiets) of hoogteprofiel (lopen)
  days:         [1, 30],     // eendaags tot grote ronde
});

// Puur. Valideert de eventprofielvelden van één doel. Ontbrekend, null of ''
// is leeg (null). Geeft { profile, errors }: profile heeft alle zes sleutels,
// errors is een lijst Nederlandse meldingen voor ongeldige invoer.
function validateEventProfile(input, sport) {
  const sp = sport === 'running' ? 'running' : 'cycling';
  const src = input || {};
  const profile = {};
  const errors = [];
  const empty = v => v === undefined || v === null || v === '';
  for (const f of ['duration_min', 'elevation_m', 'days']) {
    const v = src[f];
    if (empty(v)) { profile[f] = null; continue; }
    const n = Number(v);
    const [lo, hi] = EVENT_PROFILE_LIMITS[f];
    if (!Number.isInteger(n) || n < lo || n > hi) { errors.push(`${f} moet een geheel getal van ${lo} tot ${hi} zijn`); profile[f] = null; }
    else profile[f] = n;
  }
  const pick = (f, allowed) => {
    const v = src[f];
    if (empty(v)) { profile[f] = null; return; }
    const t = String(v).trim().toLowerCase();
    if (!allowed.includes(t)) { errors.push(`${f} moet een van ${allowed.join(', ')} zijn`); profile[f] = null; }
    else profile[f] = t;
  };
  pick('effort_pattern', EVENT_EFFORT_PATTERNS);
  pick('surface', EVENT_PROFILE_SURFACES[sp]);
  pick('preset', EVENT_PROFILE_PRESETS[sp]);
  return { profile, errors };
}

// Puur. Valideert en sorteert doelen { id?, name, date, priority, sport }.
// Ongeldige datum of prioriteit valt weg; sport is fiets tenzij hardlopen.
// Geldige eventprofielvelden gaan mee, alleen als ze gevuld zijn, zodat een
// doel zonder profiel exact hetzelfde object blijft als voorheen.
function normalizeGoalEvents(list) {
  return (Array.isArray(list) ? list : [])
    .map(e => {
      const sport = e && e.sport === 'running' ? 'running' : 'cycling';
      const out = {
        id: e && e.id != null ? e.id : null,
        name: String((e && e.name) || '').trim().slice(0, 80),
        date: String((e && e.date) || '').slice(0, 10),
        priority: String((e && e.priority) || '').toUpperCase(),
        sport,
      };
      const { profile } = validateEventProfile(e, sport);
      for (const f of EVENT_PROFILE_FIELDS) if (profile[f] != null) out[f] = profile[f];
      return out;
    })
    .filter(e => /^\d{4}-\d{2}-\d{2}$/.test(e.date) && !isNaN(_isoToUTCms(e.date)) && EVENT_PRIORITIES.includes(e.priority))
    .sort((a, b) => a.date.localeCompare(b.date) || a.priority.localeCompare(b.priority));
}

// ─── Eventprofiel in de engine (EP3) ─────────────────────────────────────────
// Canon docs/PeakForm_Trainingstheorie.md, sectie "Specificiteit per
// eventtype" en de subsecties "Lange rit, lange loop en het urenbudget" en
// "Kracht en spierbehoud bij een lang doel". Uit de doelvelden van het
// A-doel volgt deterministisch één profiel. Een doel zonder profielvelden
// geeft null: dan blijft alles exact zoals het was (vlakke tijdrit rond de
// drempel). Het profiel stuurt hier alleen de streefverdeling; harde sessie,
// lange rit/loop en kracht zijn uitvoer voor de planner (EP4).
//
// hit_types per fase: geordend, de eerste is de belangrijkste harde sessie.
// Taper en raceweek volgen het bestaande patroon van planner.resolveHitType
// (taper als build, raceweek als piek).
// Sessiesleutels die nieuw zijn voor de planner: anaerobic (30 s-2 min
// maximaal plus starts), over_under, surges (30/30, 40/20 met slotsprint),
// tempo_blocks (3x20, 2x30 tempo/sweetspot), race_sim (racesimulatie met
// klimblokken en fueling), critical_speed (lopen, 5-10 km), race_pace
// (blokken op tijdritvermogen), vo2max_30_15 (series 30 s hard / 15 s rustig).
// Basisfase: het accent van het laatste basisblok (canon:PER-22).
const LAST_BASE_ACCENT = Object.freeze({ fiets: BASE_ACCENTS.fiets.slice(-1), loop: BASE_ACCENTS.loop.slice(-1) });
const EVENT_PROFILES = Object.freeze({
  // Fiets, korter dan 8 min (proloog).
  short_steady: Object.freeze({
    sport: 'cycling', label: 'Kort en constant',
    distShift: Object.freeze({ low: -0.05, mid: 0, high: +0.05 }),
    hit: Object.freeze({ base: LAST_BASE_ACCENT.fiets, build: ['threshold', 'vo2max'], peak: ['anaerobic', 'vo2max'], taper: ['threshold', 'vo2max'], race_week: ['anaerobic'] }),
    longShare: 0.35, longGrowsToEvent: false,
  }),
  // Fiets, 8-90 min constant (tijdrit, klimtijdrit). Ook het plan voor een
  // doel zonder profielvelden (planner.solveWeek). Piek (besluit Pieter
  // 2026-12-18): eerst racetempo op tijdritvermogen, als tweede harde sessie
  // VO2max in 30/15 als urenbudget en dagplafond dat toelaten. Canon
  // "Periodisering: fasen, mesocycli en de 3:1 structuur" en "Specificiteit
  // per eventtype" (Stepto 1999, Laursen 2002, Rønnestad 2015).
  threshold_steady: Object.freeze({
    sport: 'cycling', label: 'Drempel en constant',
    distShift: Object.freeze({ low: 0, mid: 0, high: 0 }),
    hit: Object.freeze({ base: LAST_BASE_ACCENT.fiets, build: ['threshold'], peak: ['race_pace', 'vo2max_30_15'], taper: ['threshold'], race_week: ['race_pace'] }),
    longShare: 0.35, longGrowsToEvent: false,
  }),
  // Fiets, wisselend (criterium, wegwedstrijd). Lange rit blijft Z2-basis.
  variable: Object.freeze({
    sport: 'cycling', label: 'Wisselend',
    distShift: Object.freeze({ low: -0.05, mid: 0, high: +0.05 }),
    hit: Object.freeze({ base: LAST_BASE_ACCENT.fiets, build: ['over_under', 'vo2max'], peak: ['surges', 'vo2max'], taper: ['over_under'], race_week: ['surges'] }),
    longShare: 0.35, longGrowsToEvent: false,
  }),
  // Fiets, > 3 u of veel hoogtemeters (granfondo, klimtocht). Minder VO2max.
  long_steady: Object.freeze({
    sport: 'cycling', label: 'Lang',
    distShift: Object.freeze({ low: 0, mid: +0.05, high: -0.05 }),
    hit: Object.freeze({ base: LAST_BASE_ACCENT.fiets, build: ['tempo_blocks', 'sweetspot'], peak: ['race_sim', 'tempo_blocks'], taper: ['tempo_blocks'], race_week: ['race_sim'] }),
    longShare: 0.50, longGrowsToEvent: true, strength: true,
  }),
  // Lopen, tot 60 min (5-10 km): VO2max en critical speed in de piek.
  run_short: Object.freeze({
    sport: 'running', label: '5-10 km',
    distShift: Object.freeze({ low: -0.05, mid: 0, high: +0.05 }),
    hit: Object.freeze({ base: LAST_BASE_ACCENT.loop, build: ['threshold', 'vo2max'], peak: ['critical_speed', 'vo2max'], taper: ['threshold'], race_week: ['critical_speed'] }),
    longShare: 0.35, longGrowsToEvent: false,
  }),
  // Lopen, 60-150 min (halve marathon): drempel en tempo als kern.
  run_threshold: Object.freeze({
    sport: 'running', label: 'Halve marathon',
    distShift: Object.freeze({ low: -0.05, mid: +0.05, high: 0 }),
    hit: Object.freeze({ base: LAST_BASE_ACCENT.loop, build: ['threshold', 'tempo_blocks'], peak: ['threshold', 'vo2max'], taper: ['threshold'], race_week: ['threshold'] }),
    longShare: 0.35, longGrowsToEvent: false,
  }),
  // Lopen, > 150 min (marathon, trail): lange duurloop met fueling als kern.
  run_long: Object.freeze({
    sport: 'running', label: 'Marathon en trail',
    distShift: Object.freeze({ low: +0.03, mid: 0, high: -0.03 }),
    hit: Object.freeze({ base: LAST_BASE_ACCENT.loop, build: ['tempo_blocks', 'threshold'], peak: ['race_sim', 'threshold'], taper: ['tempo_blocks'], race_week: ['race_sim'] }),
    longShare: 0.50, longGrowsToEvent: true, strength: true,
  }),
});

// Grenzen. Duurgrenzen fiets en de 3 u-grens uit de canon; de overige zijn
// expliciete schattingen (canon noemt "veel hoogtemeters" en "hoogteprofiel"
// zonder getal) en daarmee knoppen, geen literatuurwaarden.
const EVENT_PROFILE_BOUNDS = Object.freeze({
  shortMaxMin: 8,             // canon: korter dan acht minuten
  longMinMin: 180,            // canon: meer dan drie uur
  longMinElevationM: 2000,    // schatting: granfondo/klimtocht-niveau
  climbingMinElevationM: 1000,// schatting: klimwerk in de opbouw
  runShortMaxMin: 60,         // schatting: 10 km voor de meeste recreanten < 60 min
  runThresholdMaxMin: 150,    // schatting: halve marathon tot 2,5 u
  runHillsMinElevationM: 300, // schatting: glooiend tot heuvelachtig parcours
});
// Lange rit/loop: zachte richtlijn 60-75% van de eventduur (coachingpraktijk).
const LONG_SESSION_EVENT_FRACTION = Object.freeze([0.60, 0.75]);
// Lopen: lange duurloop hoogstens ~10% langer dan de langste loop in 30 dagen.
// Eén getal met de sprongregel. canon:LOP-04
const RUN_LONG_MAX_GROWTH = CANON.RUN_SPIKE_BAND.small;
const LONG_GOAL_LEGS_FREE_HOURS = 48;
// Vlaggen (canon "Specificiteit per eventtype"). Alle getallen hieronder zijn
// schattingen uit de coachingpraktijk, geen literatuurwaarden, en daarmee knoppen.
// Klimblokken: cadansbereik zoals in Paton et al. (2009, 60-70 rpm). Let op:
// Kristoffersen et al. (2014) en de review van Hansen en Rønnestad (2017)
// vinden geen meerwaarde van opgelegde lage cadans boven vrije cadans; het doel
// hier is specificiteit (klimcadans van het event), geen extra prikkel.
const CLIMB_BLOCK_CADENCE_RPM = Object.freeze([60, 70]);
// Back-to-back: tweede dag naast de lange rit, als deel van de lange rit.
const BACK_TO_BACK_SECOND_DAY_FRACTION = 0.75;
// Afdalen geleidelijk opbouwen (repeated bout effect, canon "Excentrische
// belasting en spierschade"): minuten bergaf in de lange loop per fase.
const DOWNHILL_MIN_BY_PHASE = Object.freeze({ base: 5, build: 10, peak: 15, taper: 5, race_week: 0 });
const DOWNHILL_DELOAD_MAX_MIN = 5;

// Puur. Wat de vlaggen in één week betekenen. Klimblokken, back-to-back en
// heuvelwerk alleen in gewone build- en piekweken (de opbouw); afdalen in elke
// fase met een dosis die per fase oploopt, zodat de gewenning doorloopt.
function eventWorkForWeek(flags, sport, phase, isDeload) {
  const f = flags || {};
  const loading = !isDeload && (phase === 'build' || phase === 'peak');
  const downMin = Math.min(DOWNHILL_MIN_BY_PHASE[phase] || 0, isDeload ? DOWNHILL_DELOAD_MAX_MIN : Infinity);
  return {
    climb_blocks: sport === 'cycling' && f.climbing && loading ? { cadence_rpm: [...CLIMB_BLOCK_CADENCE_RPM] } : null,
    back_to_back: sport === 'cycling' && f.back_to_back && loading ? { second_day_fraction: BACK_TO_BACK_SECOND_DAY_FRACTION } : null,
    hill_work: !!(sport === 'running' && f.hills && loading),
    downhill_min: sport === 'running' && f.downhill && downMin > 0 ? downMin : null,
  };
}

// Snelkeuze vult ontbrekende velden; expliciete velden winnen.
const PRESET_DEFAULTS = Object.freeze({
  prologue:      { key: 'short_steady' },
  time_trial:    { key: 'threshold_steady' },
  hill_climb_tt: { key: 'threshold_steady', climbing: true },
  criterium:     { key: 'variable' },
  road_race:     { key: 'variable' },
  gran_fondo:    { key: 'long_steady' },
  '5k':          { key: 'run_short' },
  '10k':         { key: 'run_short' },
  half_marathon: { key: 'run_threshold' },
  marathon:      { key: 'run_long' },
  trail:         { key: 'run_long', hills: true },
});

// Puur. Profielsleutel en vlaggen uit de doelvelden van één event, of null
// als geen enkel profielveld gevuld is.
function deriveEventProfile(event) {
  if (!event) return null;
  const sport = event.sport === 'running' ? 'running' : 'cycling';
  const { profile: f } = validateEventProfile(event, sport);
  if (EVENT_PROFILE_FIELDS.every(k => f[k] == null)) return null;
  const B = EVENT_PROFILE_BOUNDS;
  const preset = f.preset ? PRESET_DEFAULTS[f.preset] : null;
  const dur = f.duration_min;
  const elev = f.elevation_m;
  let key, basis;

  if (sport === 'running') {
    // Canon: bij lopen bepaalt de duur het profiel.
    if (dur != null) {
      key = dur <= B.runShortMaxMin ? 'run_short' : dur <= B.runThresholdMaxMin ? 'run_threshold' : 'run_long';
      basis = 'duration';
    } else if (preset) { key = preset.key; basis = 'preset'; }
    else { key = 'run_threshold'; basis = 'default'; }
  } else {
    const variable = f.effort_pattern ? f.effort_pattern === 'variable'
      : preset ? preset.key === 'variable'
      : (f.surface === 'gravel' || f.surface === 'mtb');
    if ((dur != null && dur > B.longMinMin) || (elev != null && elev >= B.longMinElevationM)) {
      key = 'long_steady'; basis = dur != null && dur > B.longMinMin ? 'duration' : 'elevation';
    } else if (variable) {
      key = 'variable'; basis = f.effort_pattern ? 'effort_pattern' : preset ? 'preset' : 'surface';
    } else if (dur != null) {
      // 90-180 min constant heeft geen eigen profiel in de canon: drempel en constant.
      key = dur < B.shortMaxMin ? 'short_steady' : 'threshold_steady';
      basis = 'duration';
    } else if (preset) { key = preset.key; basis = 'preset'; }
    else { key = 'threshold_steady'; basis = 'default'; }
  }

  const flags = {
    climbing: sport === 'cycling' && (!!(preset && preset.climbing) || (elev != null && elev >= B.climbingMinElevationM)),
    hills: sport === 'running' && (!!(preset && preset.hills) || f.surface === 'trail' || (elev != null && elev >= B.runHillsMinElevationM)),
    downhill: false,
    back_to_back: (f.days || 1) >= 2,
    technical: f.surface === 'gravel' || f.surface === 'mtb' || f.surface === 'trail' || f.preset === 'trail',
  };
  // Canon "Excentrische belasting en spierschade": afdalen opbouwen, niet vermijden.
  flags.downhill = flags.hills;
  return { key, sport, basis, duration_min: dur, flags };
}

// Puur. Wat het profiel in één week betekent voor de planner (EP4).
// timeBudget uit selectPeriodizationProfile: bij 'low' één full-body sessie,
// anders twee (canon: "twee sessies als het urenbudget dat toelaat").
function eventProfileForWeek(derived, phase, isDeload, timeBudget) {
  const p = EVENT_PROFILES[derived.key];
  const hitTypes = isDeload ? [] : [...(p.hit[phase] || p.hit.build)];
  const dur = derived.duration_min;
  const longTarget = p.longGrowsToEvent && dur != null
    ? [Math.round(dur * LONG_SESSION_EVENT_FRACTION[0]), Math.round(dur * LONG_SESSION_EVENT_FRACTION[1])]
    : null;
  const strengthActive = !!p.strength && phase !== 'base';
  return {
    key: derived.key,
    label: p.label,
    sport: derived.sport,
    basis: derived.basis,
    hit_types: hitTypes,
    long_session: {
      share_of_week: p.longShare,
      grows_to_event: p.longGrowsToEvent,
      target_min: longTarget,
      max_growth_vs_longest_30d: derived.sport === 'running' ? RUN_LONG_MAX_GROWTH : null,
      back_to_back: derived.flags.back_to_back,
    },
    strength: strengthActive ? {
      full_body_min: 1,
      full_body_target: timeBudget === 'low' ? 1 : 2,
      sets_per_exercise: [1, 3],
      rpe: [7, 9],
      legs_volume: 'lowest',
      no_heavy_legs_hours_before_long: LONG_GOAL_LEGS_FREE_HOURS,
    } : null,
    flags: { ...derived.flags },
    event_work: eventWorkForWeek(derived.flags, derived.sport, phase, isDeload),
  };
}

// Puur. Dagbeperking door doelen op of rond dateISO. blocked: de wedstrijddag
// zelf, waar de planner niets anders neerzet. Anders het laagste zoneplafond.
function eventDayConstraintForDate(dateISO, events) {
  let best = NO_EVENT_CONSTRAINT;
  let opener = null;
  let noRun = false;
  for (const e of events || []) {
    const off = _eventOffset(e, dateISO);
    const rules = [...(EVENT_DAY_RULES[e.priority] || [])];
    // canon:PER-30: herstelvenster na de wedstrijd, dag 1 t/m easyDays plafond
    // Z2, de eerste noRunDays daarvan zonder lopen.
    if (off >= 1) {
      const rec = postEventRecovery(e);
      if (off <= rec.easyDays) {
        rules.push({ offset: off, maxZone: 2, reason: 'after_event',
          label: `herstel na ${e.priority}-doel (dag ${off} van ${rec.easyDays})` });
        if (off <= rec.noRunDays) noRun = true;
      }
    }
    for (const r of rules) {
      if (r.offset !== off) continue;
      const ev = { date: e.date, name: e.name, priority: e.priority, sport: e.sport };
      if (r.opener && !opener) opener = ev;
      const better = (r.blocked && !best.blocked) || (!best.blocked && r.maxZone < best.maxZone);
      if (better) {
        best = { maxZone: r.maxZone, reason: r.reason, label: r.label, blocked: !!r.blocked, event: ev };
        if (r.blocked) best.race_tss = raceDayTSS(e);
      }
    }
  }
  // Opener alleen op een dag zonder wedstrijd; een strenger plafond van een
  // ander doel (bv. -2 van een volgend B-doel) houdt de opener niet tegen.
  if (opener && !best.blocked) best = { ...best, opener };
  if (noRun && !best.blocked) best = { ...best, noRun: true };
  return best;
}

// Puur. Aandeel (0-1) van de mini-taper van B-doelen dat in deze week valt:
// de dagen -2 en -1, de eerste wedstrijddag en de dag na de laatste
// wedstrijddag, elk een kwart. Twee B-doelen in één week stapelen niet.
function bTaperShareForWeek(events, weekStart, weekEnd) {
  let share = 0;
  for (const e of events || []) {
    if (e.priority !== 'B') continue;
    const last = Math.max(1, e.days || 1) - 1;
    for (const off of [-2, -1, 0, last + 1]) {
      const d = _addDaysISO(e.date, off);
      if (d >= weekStart && d <= weekEnd) share += 0.25;
    }
  }
  return Math.min(1, share);
}

// Puur. Strengste van fietsplafond (beendag) en doelbeperking.
function mergeDayConstraint(ceiling, eventConstraint) {
  if (!eventConstraint || eventConstraint.reason === 'no_restriction') return ceiling;
  if (eventConstraint.blocked || eventConstraint.maxZone < ceiling.maxZone) return eventConstraint;
  return ceiling;
}

// Puur. Waarschuwingen over de doelenkalender: A-doelen dichter dan 12 weken
// op elkaar (beide in de toekomst gezien vanaf todayISO).
function goalEventWarnings(events, todayISO) {
  const a = (events || []).filter(e => e.priority === 'A' && e.date >= todayISO);
  const out = [];
  for (let i = 1; i < a.length; i++) {
    const weeks = Math.floor(_daysBetweenISO(a[i - 1].date, a[i].date) / 7);
    if (weeks < A_EVENT_MIN_SPACING_WEEKS) {
      out.push({ kind: 'a_events_close', first: a[i - 1].date, second: a[i].date, weeks });
    }
  }
  // canon:PER-30 (atleetmelding): een lange loopwedstrijd als B- of C-doel
  // geeft een herstelvenster van een week; het weekdoel daalt niet extra
  // (besluit Pieter 2026-12-21), maar het blok wordt in de praktijk onderbroken.
  for (const e of events || []) {
    if (e.priority === 'A' || e.date < todayISO || e.sport !== 'running') continue;
    const rec = postEventRecovery(e);
    if (rec.easyDays >= 7) out.push({ kind: 'event_recovery_breaks_block', date: e.date, name: e.name || null, priority: e.priority, easyDays: rec.easyDays, noRunDays: rec.noRunDays });
  }
  return out;
}

// Puur. Hoeveel TSS past er maximaal in het urenbudget bij deze verdeling
// (TSS/u = IF² × 100; laag Z2, mid sweetspot, hoog Z4). Zonder urenbudget
// geen plafond. canon:PER-11
function hoursTSSCap(weeklyHours, distribution) {
  if (!(weeklyHours > 0)) return null;
  const if2 = distribution.low * ZONE_IF.Z2 ** 2 + distribution.mid * ZONE_IF.SS ** 2 + distribution.high * ZONE_IF.Z4 ** 2;
  return Math.round(weeklyHours * if2 * 100);
}

// Puur, deterministisch: alle tijd komt uit nowMs.
// input: { eventDate, nowMs, ctl, historyDays, weeklyHours, masters, goalType,
//          lastEventDate, events, params }
// events: doelen { name, date, priority A/B/C, sport } (C8). eventDate en
// lastEventDate zijn de legacy-vorm van één event en tellen als A-doel.
// Geeft { cadence, eventDate, events, warnings, rows } met één rij per week
// vanaf de maandag van vandaag: tot en met de week van het laatste toekomstige
// doel, of ROLLING_BLOCK_WEEKS zonder A-doel.
//
// Blokweek: met een A-doel wordt teruggeteld vanaf de start van de taper, zodat
// de laatste belastingsweken vóór de taper volle weken zijn en er geen
// herstelweek direct aan de taper voorafgaat (drie verlaagde weken op rij zou
// de taper buiten de 21-dagengrens van Bosquet oprekken). De week na een
// A-doel is altijd herstel. Zonder volgend A-doel telt de teller vooruit vanaf
// de week na die herstelweek, anders vanaf PLAN_ORIGIN_MONDAY. De teller loopt
// in de tijd altijd 1, 2, 3, herstel.
//
// Tussen twee herstelweken liggen minstens MIN_LOAD_WEEKS_BETWEEN_RECOVERY
// belastingsweken (canon:PER-02): valt de terugtelling eerder, dan schuift de
// herstelweek op, of vervalt hij als hij op de laatste week voor de taper komt.

// Puur. Fase, blokweek en herstelweek per week, van `from` tot en met `until`
// (maandagen). Het rekent vanaf de week na het vorige A-doel, of anders ruim een
// blok terug, zodat dezelfde week elke keer dezelfde uitkomst krijgt en ook een
// lopend blok zijn eerste weken kent.
// recoveryWeeks (canon:PLA-06): maandagen waarop de herstelweek eerder begint door
// slecht herstel; het blok telt daarna opnieuw, de doeldata blijven staan.
function weekSchedule({ from, until, aDates, cadence, planStart, recoveryWeeks = [] }) {
  const aMondays = aDates.map(_mondayOfISO);
  const past = aMondays.filter(m => m < from).pop() || null;
  const backstop = _addDaysISO(from, -7 * (cadence + MIN_LOAD_WEEKS_BETWEEN_RECOVERY));
  const start = past ? _addDaysISO(past, 7) : backstop;
  const weeks = [];
  let loadSince = Infinity, pending = false, shifted = false;
  let lastLoadWeek = null, block = null;
  for (let weekStart = start; weekStart <= until; weekStart = _addDaysISO(weekStart, 7)) {
    // Anker: het eerstvolgende A-doel waarvan de week nog niet voorbij is.
    const nextIdx = aMondays.findIndex(m => m >= weekStart);
    const prevIdx = (nextIdx === -1 ? aMondays.length : nextIdx) - 1;
    const prevMonday = prevIdx >= 0 ? aMondays[prevIdx] : null;
    const postEvent = !!prevMonday && _addDaysISO(prevMonday, 7) === weekStart;

    let phase, weekIndex, weeksToEvent = null, anchorDate = null, blockNo = null;
    let lastBeforeTaper = false;
    if (nextIdx !== -1) {
      anchorDate = aDates[nextIdx];
      weeksToEvent = _daysBetweenISO(weekStart, aMondays[nextIdx]) / 7 + 1;
      phase = phaseForWeeksToEvent(weeksToEvent);
      const j = weeksToEvent - TAPER_WEEKS; // 1 = laatste week vóór de taper
      weekIndex = j >= 1 ? cadence - (j % cadence) : null;
      lastBeforeTaper = j === 1;
    } else {
      phase = 'build';
      // Zonder volgend A-doel: blokweek 1 in de week na de herstelweek die op
      // het laatste A-doel volgt, anders vanaf PLAN_ORIGIN_MONDAY.
      // Een later begonnen plan telt vanaf zijn eigen startweek (canon:PER-32).
      const eventAnchor = prevMonday ? _addDaysISO(prevMonday, 14) : PLAN_ORIGIN_MONDAY;
      const rollingAnchor = planStart && planStart > eventAnchor && weekStart >= planStart ? planStart : eventAnchor;
      const n = Math.floor(_daysBetweenISO(rollingAnchor, weekStart) / 7);
      weekIndex = ((n % cadence) + cadence) % cadence + 1;
      blockNo = Math.floor(n / cadence);
    }
    const inTaper = phase === 'taper' || phase === 'race_week';
    let isDeload = false;
    if (inTaper) pending = false;
    else if (postEvent) { isDeload = true; pending = false; }
    else if (weekIndex === cadence || pending) {
      // canon:PER-32: de startweek van een plan is nooit een herstelweek.
      if (weekStart === planStart) { weekIndex = null; pending = false; }
      else if (loadSince < MIN_LOAD_WEEKS_BETWEEN_RECOVERY) { pending = true; shifted = true; weekIndex = null; }
      else if (pending && lastBeforeTaper) { pending = false; weekIndex = cadence - 1; }
      else { isDeload = true; pending = false; }
    }
    if (!inTaper && recoveryWeeks.includes(weekStart)) { isDeload = true; pending = false; }
    if (isDeload) weekIndex = cadence;
    else if (shifted && weekIndex != null) weekIndex = Math.min(loadSince + 1, cadence - 1);

    // Een blok is een reeks belastingsweken tot en met de herstelweek (canon:PER-22).
    if (inTaper || postEvent) block = null;
    else if (!block) block = { start: weekStart, phases: [], no: blockNo };
    const row = { weekStart, phase, weekIndex, isDeload, weeksToEvent, anchorDate, prevMonday,
      prevEventDate: prevIdx >= 0 ? aDates[prevIdx] : null, postEvent, inTaper, block, lastLoadWeek };
    weeks.push(row);
    if (isDeload) { loadSince = 0; shifted = false; block = null; }
    else if (!inTaper) {
      loadSince += 1;
      lastLoadWeek = weekStart;
      block.phases.push(phase);
    }
  }
  // Fase van het blok: waar de meeste belastingsweken in vallen, bij gelijke
  // aantallen de latere, zodat het accent met het doel meebeweegt.
  for (const b of new Set(weeks.map(w => w.block).filter(Boolean))) {
    const count = ph => b.phases.filter(x => x === ph).length;
    b.phase = [...b.phases].reverse().reduce((best, ph) => (best && count(best) >= count(ph) ? best : ph), null) || 'build';
  }
  // Blokken voor een A-doel tellen terug vanaf de taper: 0 is het laatste blok.
  // Ook het aantal blokken tot het eind van de basisfase telt zo.
  const byAnchor = new Map();
  for (const b of new Set(weeks.filter(w => w.anchorDate && w.block).map(w => w.block))) {
    const anchor = weeks.find(w => w.block === b).anchorDate;
    byAnchor.set(anchor, [...(byAnchor.get(anchor) || []), b]);
  }
  for (const blocks of byAnchor.values()) {
    let base = 0;
    blocks.reverse().forEach((b, i) => { b.fromEnd = i; if (b.phase === 'base') b.baseFromEnd = base++; });
  }
  return weeks.filter(w => w.weekStart >= from);
}

// Puur. Harde sessietypes van een week (canon:PER-22): één accent per blok. In
// taper en raceweek geldt het eventtype van die fase.
//   hit: sessies per fase van het eventprofiel, of null zonder wedstrijddoel
function accentForWeek(week, { goalType, sport, hit }) {
  const b = week.block;
  if (goalType === 'event') {
    if (!hit) return [];
    if (!b) return week.inTaper ? [...hit[week.phase]] : [];
    if (b.phase !== 'base') return [...hit[b.phase]];
    // Teruggeteld vanaf de opbouw: het laatste basisblok krijgt het laatste
    // accent, alles van voor de reeks het eerste.
    const list = BASE_ACCENTS[sport === 'running' ? 'loop' : 'fiets'];
    return [list[Math.max(0, list.length - 1 - (b.baseFromEnd || 0))]];
  }
  const list = GOAL_ACCENTS[goalType] || (GOAL_PROFILES[goalType]?.hit === 'hold' ? GOAL_ACCENTS.maintenance : []);
  if (!list.length || (!b && !week.inTaper)) return [];
  if (!b) return [list[list.length - 1]];
  if (b.fromEnd != null) return [list[list.length - 1 - (b.fromEnd % list.length)]];
  return [list[((b.no || 0) % list.length + list.length) % list.length]];
}

function computeMacrocycle(input) {
  const {
    eventDate = null, nowMs = Date.now(), ctl = 0, historyDays = null, runningCtl = null,
    weeklyHours = null, masters = false, goalType = 'base', lastEventDate = null,
    mainSport = 'cycling', planStart = null, recoveryWeeks = [],
    events: eventsIn = [], params: paramsIn = {},
  } = input || {};
  // Populatie-priors als vangnet; geleerde of meegegeven waarden winnen.
  const params = { ...POPULATION_PRIORS, ...paramsIn };
  const todayISO = new Date(nowMs).toISOString().slice(0, 10);
  const monday0 = _mondayOfISO(todayISO);
  const loadWeeks = masters ? MASTERS_LOAD_WEEKS : (Math.round(params.loadWeeksBeforeRecovery) || POPULATION_PRIORS.loadWeeksBeforeRecovery); // canon:PER-02
  const cadence = loadWeeks + 1;
  const tau = params.ctlTimeConstantDays || CTL_TAU;
  const rampCapParam = typeof params.rampCapCtlPerWeek === 'number' ? params.rampCapCtlPerWeek : RAMP_CAP_CTL_PER_WEEK;
  const profile = GOAL_PROFILES[goalType === 'composition' ? 'fatloss' : goalType] || GOAL_PROFILES.base;

  // C8: doelen met prioriteit. eventDate/lastEventDate (één event, legacy)
  // tellen als A-doel, zodat oude aanroepers ongewijzigd werken.
  const events = normalizeGoalEvents(eventsIn);
  const aDates = [...new Set([
    ...events.filter(e => e.priority === 'A').map(e => e.date),
    ...(eventDate && eventDate >= todayISO ? [eventDate] : []),
    ...(lastEventDate && lastEventDate < todayISO ? [lastEventDate] : []),
  ])].sort();
  const futureA = aDates.filter(d => d >= todayISO);
  const lastFutureMonday = [...futureA, ...events.filter(e => e.date >= todayISO).map(e => e.date)]
    .map(_mondayOfISO).sort().pop() || null;
  const weeksToLast = lastFutureMonday ? _daysBetweenISO(monday0, lastFutureMonday) / 7 + 1 : 0;
  const nWeeks = Math.min(MACROCYCLE_MAX_WEEKS,
    Math.max(futureA.length ? 0 : ROLLING_BLOCK_WEEKS, weeksToLast));

  let ctlProj = ctl;
  let lastLoadTarget = null;
  const rows = [];
  const schedule = weekSchedule({ from: monday0, until: _addDaysISO(monday0, (nWeeks - 1) * 7), aDates, cadence, planStart, recoveryWeeks });
  for (let i = 0; i < nWeeks; i++) {
    const weekStart = _addDaysISO(monday0, i * 7);
    const weekEnd = _addDaysISO(weekStart, 6);
    const week = schedule[i];
    const { phase, weekIndex, weeksToEvent, anchorDate, isDeload, inTaper } = week;

    const weekEvents = events.filter(e => e.date >= weekStart && e.date <= weekEnd);
    const bShare = bTaperShareForWeek(events, weekStart, weekEnd);

    // EP3: eventprofiel van het anker-A-doel, alleen als het doeltype 'event'
    // is (een expliciete modus zoals ftp wint). Zonder profielvelden null en
    // blijft de rij exact zoals voorheen.
    const anchorEvent = anchorDate && goalType === 'event'
      ? events.find(e => e.priority === 'A' && e.date === anchorDate) : null;
    // Niveau en verdelingsmodel in de discipline van het anker-A-doel: lopen
    // bij een loopdoel, anders fiets. Zonder wedstrijddoel de hoofdsport uit de
    // gesporte uren (canon:PER-24); FTP is per definitie een fietsdoel. De
    // planner leest deze discipline voor de sessieverdeling. Het loopniveau gebruikt de loop-CTL
    // tegen de loopgrenzen van LEVEL_CTL_BOUNDS, meegeschaald met de
    // geprojecteerde duur-CTL (aandeel lopen blijft gelijk). Zonder loop-CTL
    // is het loopniveau onbekend: dan blijft het niveau de duur-CTL tegen de
    // fietsgrenzen (het oude gedrag), want de duur-CTL tegen de lagere
    // loopgrenzen zou het niveau overschatten.
    const sport = goalType === 'event' ? anchorEvent?.sport : goalType === 'ftp' ? 'cycling' : mainSport;
    const discipline = sport === 'running' ? 'running' : 'cycling';
    const level = discipline === 'running' && typeof runningCtl === 'number'
      ? deriveLevel({ ctl: ctl > 0 ? runningCtl * ctlProj / ctl : runningCtl, historyDays }, 'running')
      : deriveLevel({ ctl: ctlProj, historyDays }, 'cycling');
    const prof = selectPeriodizationProfile(
      { weeklyHours: weeklyHours || 0, level, discipline, phase }, params);
    const derived = deriveEventProfile(anchorEvent);
    const evProfile = derived ? EVENT_PROFILES[derived.key] : null;
    // Een fietsdoel zonder profielvelden volgt het tijdritplan.
    const hit = evProfile ? evProfile.hit : discipline === 'cycling' ? EVENT_PROFILES.threshold_steady.hit : null;
    const accent = { types: accentForWeek(week, { goalType, sport: discipline, hit }), block_start: week.block ? week.block.start : null };
    const distribution = weekDistribution(prof.distributionModel, phase, goalType, isDeload,
      evProfile ? evProfile.distShift : null);

    // C5n: taper en raceweek rekenen vanaf het weekdoel van de laatste
    // belastingsweek (het normale volume vóór de taper, canon "Tapering: de
    // kunst van het aftapereren"), niet vanaf CTL × 7. Zonder eerdere
    // belastingsweek in deze reeks blijft CTL × 7 de basis.
    const taperBase = lastLoadTarget ?? ctlProj * 7;
    let aim;
    if (phase === 'race_week')      aim = taperBase * RACE_WEEK_LOAD_FACTOR;
    else if (phase === 'taper')     aim = taperBase * TAPER_LOAD_FACTOR;
    else if (isDeload)              aim = ctlProj * 7 * RECOVERY_LOAD_FACTOR;
    else {
      let rampCap = rampCapParam;
      // canon:PER-07 (beginner) en canon:PER-08 (masters)
      if (level === 'novice') rampCap = Math.min(rampCap, NOVICE_RAMP_CAP_CTL_PER_WEEK);
      if (masters) rampCap = Math.min(rampCap, MASTERS_RAMP_CAP_CTL_PER_WEEK);
      const ramp = Math.min(PHASE_RAMP_CTL[phase] ?? rampCap, rampCap) * profile.rampMultiplier;
      // canon:PER-06: ramp = CTL-stijging per week. Een week op dagbelasting L
      // trekt de CTL met factor 1-e^(-7/τ) naar L toe, dus L = CTL + ramp / die factor.
      aim = (ctlProj + ramp / (1 - Math.exp(-7 / tau))) * 7;
      if (profile.deficitVolumeFactor) aim *= profile.deficitVolumeFactor;
    }
    aim = Math.max(WEEK_TARGET_FLOOR_TSS, Math.round(aim));
    const cap = hoursTSSCap(weeklyHours, distribution);
    let target = cap != null ? Math.max(WEEK_TARGET_FLOOR_TSS, Math.min(aim, cap)) : aim;
    const cappedByHours = target < aim;
    // B-mini-taper: alleen in een gewone belastingsweek. In herstel, taper of
    // raceweek ligt het weekdoel al lager; de lagere van de twee wint. C8b: de
    // reductie volgt de vier mini-taperdagen, dus een B-doel op maandag
    // verlaagt de week ervoor (twee rustige dagen) en zijn eigen week elk half.
    const bReduced = bShare > 0 && !inTaper && !isDeload;
    const bFactor = bReduced ? 1 - (1 - B_EVENT_WEEK_FACTOR) * bShare : 1;
    if (bReduced) target = Math.max(WEEK_TARGET_FLOOR_TSS, Math.round(target * bFactor));
    if (!inTaper && !isDeload && !bReduced) lastLoadTarget = target;

    const eventDays = {};
    for (let d = 0; d < 7; d++) {
      const date = _addDaysISO(weekStart, d);
      const c = eventDayConstraintForDate(date, events);
      if (c.reason !== 'no_restriction') eventDays[date] = c;
    }

    rows.push({
      week_start: weekStart,
      phase,
      week_index: weekIndex,
      is_deload: isDeload,
      weeks_to_event: weeksToEvent,
      anchor_date: anchorDate,
      post_event_recovery: week.postEvent && !inTaper,
      // Laatste belastingsweek en vorige A-doel: maat voor de herstelweek
      // (canon:PER-04) en voor de stap terug na een doel (canon:PLA-02).
      last_load_week: week.lastLoadWeek,
      prev_event_date: week.prevEventDate,
      anchor_event: anchorEvent ? { date: anchorEvent.date, sport: anchorEvent.sport === 'running' ? 'running' : 'cycling', preset: anchorEvent.preset || null, duration_min: anchorEvent.duration_min || null } : null,
      goal_type: goalType,
      accent,
      events: weekEvents,
      event_days: eventDays,
      b_event_reduced: bReduced,
      b_event_factor: +bFactor.toFixed(3),
      endurance_tss_target: target,
      tss_aim: aim,
      capped_by_hours: cappedByHours,
      distribution_model: prof.distributionModel,
      distribution,
      time_budget: prof.timeBudget,
      level,
      // Fietsniveau voor de opbouwregels van het fietsen (canon:FIE-05, canon:FIE-06),
      // ook als het plan om een loopdoel draait.
      cycling_level: deriveLevel({ ctl: ctlProj, historyDays }, 'cycling'),
      discipline,
      rationale: prof.rationale,
      ...(derived ? { event_profile: { ...eventProfileForWeek(derived, phase, isDeload, prof.timeBudget), ...(isDeload ? {} : { hit_types: [...accent.types] }) } } : {}),
    });

    // CTL-projectie voor de volgende rij met het echte PMC-model (EWMA):
    // een week op dagbelasting target/7 trekt CTL met factor 1-e^(-7/τ) naar
    // die belasting toe. Zo loopt het weekdoel niet weg in de verre weken.
    ctlProj = ctlProj + (target / 7 - ctlProj) * (1 - Math.exp(-7 / tau));
  }

  return {
    cadence,
    eventDate: futureA[0] || null,
    events,
    warnings: goalEventWarnings(events.length ? events : futureA.map(date => ({ date, priority: 'A' })), todayISO),
    rows,
  };
}

// ─── Fietsplafond rond beendagen (C5l, C5m) ──────────────────────────────────
// Enige bron voor het fietszoneplafond na een beensessie; planner.js,
// server.js en app.js (via /api/data) lezen dit, niemand rekent het na.
// Canon docs/PeakForm_Trainingstheorie.md, secties "Concurrent training:
// fietsen en krachttraining combineren" en "Beenbelasting uit krachttraining
// en het fietsplafond".
//
// C5m: een sessie telt niet meer op naam of split, maar op een
// beenbelastingsscore uit de echte Hevy-oefeningen: werksets op beenspieren
// x spiergewicht x oefeningsklasse x RPE-factor. De score kiest een klasse en
// de klasse bepaalt in uren vanaf de start van de krachtsessie hoe lang alleen
// Z2 en daarna maximaal Z3 mag. Factoren en grenzen zijn expliciete
// schattingen (canon): de literatuur levert richting en hersteltijden.
//
// Tijden rekenen in "lokale wandklok-ms": de lokale datum en het lokale uur
// als UTC gecodeerd, dezelfde conventie als planner.slotStartMs.

const LEGS_TIMEZONE = 'Europe/Amsterdam';
const HOUR_MS = 3600000;

// Ondergrens score per klasse; z2Hours: tot dan alleen Z2; freeHours: tot dan max Z3 (canon:INT-07).
const LEG_LOAD_LABELS = { light: 'lichte beensessie', moderate: 'matige beensessie', heavy: 'zware beensessie', very_heavy: 'zeer zware beensessie' };
const LEG_LOAD_CLASSES = Object.freeze(['light', 'moderate', 'heavy', 'very_heavy']
  .map(key => Object.freeze({ key, label: LEG_LOAD_LABELS[key], ...CANON.LEG_LOAD_LIMITS[key] })));
// Een rit binnen zes uur vóór een beensessie (canon:INT-04).
const { LEGS_PRE_SEPARATION_HOURS } = CANON;
// Representatieve score voor een geplande sessie zonder eigen historie (canon:INT-06).
const PLANNED_LEGS_DEFAULT_SCORE = Object.freeze(CANON.PLANNED_LEGS_DEFAULT_SCORE);
const PLANNED_ESTIMATE_LOOKBACK_DAYS = 42;
const PLANNED_ESTIMATE_SAMPLES = 3;
// Uitgevoerde workouts die nog een plafond kunnen geven (zeer zwaar = 96 u).
const EXECUTED_LOOKBACK_DAYS = 5;

const NO_CYCLING_CEILING = Object.freeze({ maxZone: 5, reason: 'no_restriction' });

// Spiergewicht per Hevy-spiergroep als primaire spier; secundair telt de helft (canon:INT-06).
const LEG_MUSCLE_WEIGHT = Object.freeze(CANON.LEG_MUSCLE_WEIGHT);

// Oefeningsklasse op templatetitel. Volgorde telt: specifieke machines (B)
// vóór de brede squatregel (A), Nordic (A) vóór curls (C).
const LEG_EXERCISE_CLASSES = Object.freeze([
  Object.freeze({ key: 'D', factor: CANON.LEG_EXERCISE_FACTOR.D, re: /calf/i }),
  Object.freeze({ key: 'B', factor: CANON.LEG_EXERCISE_FACTOR.B, re: /leg press|hack squat|belt squat|pendulum|hip thrust|glute bridge|step[ -]?up/i }),
  Object.freeze({ key: 'A', factor: CANON.LEG_EXERCISE_FACTOR.A, re: /squat|deadlift|\brdl\b|romanian|stiff[ -]?leg|good ?morning|lunge|split squat|bulgarian|nordic/i }),
  Object.freeze({ key: 'C', factor: CANON.LEG_EXERCISE_FACTOR.C, re: /leg extension|leg curl|hamstring curl|lying curl|seated curl|adduct|abduct/i }),
]);
const LEG_EXERCISE_DEFAULT = Object.freeze({ key: 'B', factor: CANON.LEG_EXERCISE_FACTOR.B });

function legMuscleWeight(template) {
  if (!template) return 0;
  const p = LEG_MUSCLE_WEIGHT[template.primary] || 0;
  const secs = Array.isArray(template.secondary) ? template.secondary : [];
  const s = secs.reduce((m, g) => Math.max(m, (LEG_MUSCLE_WEIGHT[g] || 0) * SECONDARY_WEIGHT), 0);
  return Math.max(p * PRIMARY_WEIGHT, s);
}

function legExerciseClass(title) {
  const t = String(title || '');
  return LEG_EXERCISE_CLASSES.find(c => c.re.test(t)) || LEG_EXERCISE_DEFAULT;
}

// Lineair tussen de ankers RPE 6 → 0,5, 7 → 0,8, 8 → 1,0, 9 → 1,2, 10 → 1,4 (canon:INT-06).
function legRpeFactor(rpe) {
  const r = Math.max(6, Math.min(10, Number(rpe)));
  if (r <= 7) return 0.5 + (r - 6) * 0.3;
  return 0.8 + (r - 7) * 0.2;
}

function legLoadClass(score) {
  let cls = LEG_LOAD_CLASSES[0];
  for (const c of LEG_LOAD_CLASSES) if (score >= c.minScore) cls = c;
  return cls;
}

// Beenbelasting van één uitgevoerde Hevy-workout. Warming-ups (settype warmup)
// tellen nooit. Staat er op minstens de helft van de beensets een RPE, dan is
// een set zonder RPE een niet-gemarkeerde warming-up en telt hij niet; anders
// geldt RPE 8 en meldt lowRpeCoverage dat. Settype failure telt als RPE 10.
function computeLegLoad(workout, templatesById = {}) {
  const legSets = [];
  for (const ex of (workout?.exercises || [])) {
    const tpl = templatesById[ex.exercise_template_id];
    const cls = legExerciseClass(tpl?.title || ex.title);
    // Template nog niet gesynct: terugval op de oefeningstitel (alleen een
    // expliciete beenklasse telt; kuiten als kuitspier, rest als primair).
    const weight = tpl ? legMuscleWeight(tpl)
      : (LEG_EXERCISE_CLASSES.includes(cls) ? (cls.key === 'D' ? LEG_MUSCLE_WEIGHT.calves : PRIMARY_WEIGHT) : 0);
    if (!weight) continue;
    for (const s of (ex.sets || [])) {
      if (!WORKING_SET_TYPES.has(s.type)) continue;
      legSets.push({ weight, factor: cls.factor, rpe: s.rpe ?? null, failure: s.type === 'failure' });
    }
  }
  const withRpe = legSets.filter(s => s.rpe != null || s.failure).length;
  const rpeCoverage = legSets.length ? withRpe / legSets.length : 0;
  const lowRpeCoverage = legSets.length > 0 && rpeCoverage < LEG_RPE_COVERAGE_MIN;

  let score = 0, countedSets = 0, hardLegSets = 0;
  for (const s of legSets) {
    let f;
    if (s.failure) f = legRpeFactor(10);
    else if (s.rpe != null) f = legRpeFactor(s.rpe);
    else if (lowRpeCoverage) f = legRpeFactor(LEG_DEFAULT_RPE);
    else continue;
    score += s.weight * s.factor * f;
    countedSets++;
    if (s.failure || s.rpe == null || s.rpe >= 7) hardLegSets++;
  }
  score = Math.round(score * 10) / 10;
  return { score, loadClass: legLoadClass(score).key, countedSets, hardLegSets,
           rpeCoverage: Math.round(rpeCoverage * 100) / 100, lowRpeCoverage };
}

// UTC-ISO-tijdstip → lokale wandklok-ms (lokale datum + uur als UTC).
function _localWallMs(isoUtc, timeZone = LEGS_TIMEZONE) {
  const d = new Date(isoUtc);
  if (isNaN(d)) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map(p => [p.type, p.value]));
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
}

// Begintijd van een geplande sessie: de berekende tijd (startTimes.js), anders wat gekozen is.
function sessionTime(s) { return (s && (s.startTime || s.timeOfDay)) || null; }

function _wallMsForDate(dateISO, timeOfDay) {
  const [y, m, d] = String(dateISO).slice(0, 10).split('-').map(Number);
  let h = DEFAULT_RIDE_HOUR, min = 0;
  const match = typeof timeOfDay === 'string' && timeOfDay.match(/^(\d{1,2}):(\d{2})$/);
  if (match && +match[1] <= 23 && +match[2] <= 59) { h = +match[1]; min = +match[2]; }
  return Date.UTC(y, m - 1, d, h, min);
}
// Gelijk aan planner.DEFAULT_SLOT_HOUR: zonder tijd geldt 18:00.
const DEFAULT_RIDE_HOUR = 18;

function _wallIso(ms) { return new Date(ms).toISOString().slice(0, 16); }

function _isStrengthLike(s) {
  if (!s) return false;
  const t = s.type;
  return !(t === 'cycling' || t === 'running' || t === 'Run' || t === 'TrailRun' || t === 'other');
}

// Splitlabel van een geplande sessie of een Hevy-workouttitel.
function _splitKey(text) {
  const t = String(text || '').toLowerCase();
  if (/\blegs?\b|\bbenen\b|\bbeen|lower|onderlichaam/.test(t)) return 'legs';
  if (/full|volledig|total/.test(t)) return 'full';
  if (/push|pull|upper|bovenlichaam|chest|back|arms?\b/.test(t)) return 'upper';
  return null;
}

// Terugval voor handmatige sessies zonder split: titel of omschrijving noemt beenwerk.
function isLegsSession(s) {
  if (!_isStrengthLike(s)) return false;
  if (/legs/i.test(s.split || '')) return true;
  return /\bbeen|\bleg\b|squat|deadlift|lower/i.test(s.title || s.description || '');
}

// Uitgevoerde Hevy-workouts als beenbelastingsgebeurtenissen.
function legLoadHistory(hevyWorkouts, templatesById = {}, timeZone = LEGS_TIMEZONE) {
  const out = [];
  for (const w of (hevyWorkouts || [])) {
    const startMs = _localWallMs(w.start_time, timeZone);
    if (startMs == null) continue;
    const load = computeLegLoad(w, templatesById);
    out.push({ startMs, date: _wallIso(startMs).slice(0, 10), source: 'hevy',
               routineId: w.routine_id || null, split: _splitKey(w.title), title: w.title || '', ...load });
  }
  return out.sort((a, b) => a.startMs - b.startMs);
}

const _hevyName = t => String(t || '').trim().toLowerCase();
const _isHevyChoice = s => !!(s && (s.hevyRoutineId || s.hevyTitle));
// Gekozen workout (hevyRoutineId, hevyTitle) tegen een legLoadHistory-regel.
// Beide tellen: een hernoemde routine houdt zijn id, een kopie zijn naam.
const _matchesHevyChoice = (s, h) => (!!s.hevyRoutineId && h.routineId === s.hevyRoutineId)
  || (!!s.hevyTitle && _hevyName(h.title) === _hevyName(s.hevyTitle));

// Is dit de Hevy-workout (raw record) die de atleet voor deze sessie koos?
const isChosenWorkout = (s, w) => _isHevyChoice(s) && _matchesHevyChoice(s, { routineId: w.routine_id, title: w.title });

// Telt deze geplande sessie als beensessie? Een gekozen Hevy-workout telt op de
// echte beenbelasting, nooit op naam; de rest zoals isLegsSession.
function isPlannedLegsSession(s, history, atMs = Infinity) {
  if (_isStrengthLike(s) && Number.isFinite(s.legScore)) return legLoadClass(s.legScore).key !== 'light';
  if (!_isHevyChoice(s) || !_isStrengthLike(s)) return isLegsSession(s);
  return estimatePlannedLegLoad(s, history, atMs).loadClass !== 'light';
}

// Keuzelijst voor een krachtsessie: de eigen Hevy-workouts van het laatste half
// jaar, per naam één, laatst gedane eerst, met de geschatte beenbelasting.
const HEVY_OPTIONS_LOOKBACK_DAYS = 183;
function hevyWorkoutOptions(history, nowMs) {
  const byName = new Map();
  for (const h of (history || [])) { // oplopend in tijd: de laatste keer wint
    const key = _hevyName(h.title);
    if (!key || h.startMs < nowMs - HEVY_OPTIONS_LOOKBACK_DAYS * 86400000) continue;
    byName.set(key, { title: h.title.trim(), routineId: h.routineId, lastDate: h.date, count: (byName.get(key)?.count || 0) + 1 });
  }
  return [...byName.values()].reverse().sort((a, b) => b.lastDate.localeCompare(a.lastDate)).map(o => ({
    ...o, legLoadClass: estimatePlannedLegLoad({ type: 'strength', hevyTitle: o.title, hevyRoutineId: o.routineId }, history, Infinity).loadClass,
  }));
}

// Score voor een geplande krachtsessie: mediaan van de laatste drie uitgevoerde
// workouts met dezelfde Hevy-routine of workoutnaam, anders dezelfde split, uit
// de laatste zes weken vóór de sessie. Een gekozen Hevy-workout die langer
// geleden is, telt op zijn laatste keren: de naam (Posterior) zegt niets over
// beenwerk. Zonder historie: legs zwaar, full body matig, rest licht.
// Een sessie uit een krachtschema draagt zijn eigen score (legScore, strengthWeek.js).
function estimatePlannedLegLoad(session, history, atMs) {
  if (Number.isFinite(session?.legScore)) {
    return { score: session.legScore, loadClass: legLoadClass(session.legScore).key, source: 'plan_scheme', samples: 0 };
  }
  const split = _splitKey(session?.split) || _splitKey(session?.title) || (isLegsSession(session) ? 'legs' : null);
  const from = Number.isFinite(atMs) ? atMs - PLANNED_ESTIMATE_LOOKBACK_DAYS * 86400000 : -Infinity;
  const pool = (history || []).filter(h => h.startMs < atMs && h.startMs >= from);
  const own = _isHevyChoice(session) ? h => _matchesHevyChoice(session, h) : null;
  let matches = own ? pool.filter(own) : [];
  if (own && !matches.length) matches = (history || []).filter(h => h.startMs < atMs && own(h));
  if (!matches.length && split) matches = pool.filter(h => h.split === split);
  if (matches.length) {
    const scores = matches.slice(-PLANNED_ESTIMATE_SAMPLES).map(h => h.score).sort((a, b) => a - b);
    const mid = Math.floor(scores.length / 2);
    const score = scores.length % 2 ? scores[mid] : Math.round((scores[mid - 1] + scores[mid]) * 5) / 10;
    return { score, loadClass: legLoadClass(score).key, source: 'plan_estimate', samples: scores.length };
  }
  const score = PLANNED_LEGS_DEFAULT_SCORE[split] || 0;
  return { score, loadClass: legLoadClass(score).key, source: 'plan_default', samples: 0 };
}

// Alle beenbelastingsgebeurtenissen die een plafond kunnen geven: uitgevoerde
// Hevy-workouts van de laatste dagen plus geplande krachtsessies. Een geplande
// krachtsessie op een datum waarop al een Hevy-workout staat, is uitgevoerd en
// wordt door die workout vervangen. Lichte sessies vallen weg.
function legLoadEvents({ weekPlan = {}, hevyWorkouts = [], templatesById = {}, nowMs = Date.now(), timeZone = LEGS_TIMEZONE } = {}) {
  const history = legLoadHistory(hevyWorkouts, templatesById, timeZone);
  const nowWall = _localWallMs(new Date(nowMs).toISOString(), timeZone);
  const executedFrom = nowWall - EXECUTED_LOOKBACK_DAYS * 86400000;
  const events = history.filter(h => h.startMs >= executedFrom && h.startMs <= nowWall);
  const hevyDates = new Set(history.map(h => h.date));
  const todayISO = _wallIso(nowWall).slice(0, 10);
  for (const [date, sessions] of Object.entries(weekPlan || {})) {
    // Verleden data zonder Hevy-workout: de geplande sessie is niet uitgevoerd.
    if (!Array.isArray(sessions) || hevyDates.has(date) || date < todayISO) continue;
    for (const s of sessions) {
      if (!_isStrengthLike(s) || s.missed) continue;
      const startMs = _wallMsForDate(date, sessionTime(s));
      const est = estimatePlannedLegLoad(s, history, startMs);
      events.push({ startMs, date, title: s.title || s.split || '', ...est });
    }
  }
  return events.filter(e => e.loadClass !== 'light').sort((a, b) => a.startMs - b.startMs);
}

// Plafond voor één gebeurtenis op rideMs (wandklok-ms).
function cyclingCeilingFromEvent(event, rideMs) {
  const cls = LEG_LOAD_CLASSES.find(c => c.key === event?.loadClass);
  if (!cls || cls.key === 'light') return NO_CYCLING_CEILING;
  const h = (rideMs - event.startMs) / HOUR_MS;
  const base = { loadClass: cls.key, score: event.score, source: event.source,
                 legsAt: _wallIso(event.startMs),
                 z3From: _wallIso(event.startMs + cls.z2Hours * HOUR_MS),
                 freeFrom: _wallIso(event.startMs + cls.freeHours * HOUR_MS) };
  if (h < 0) {
    if (-h < LEGS_PRE_SEPARATION_HOURS) return { maxZone: 2, reason: 'legs_within_6h_before', ...base,
      label: `${cls.label} binnen 6 uur na deze rit` };
    return NO_CYCLING_CEILING;
  }
  if (h < cls.z2Hours) return { maxZone: 2, reason: 'legs_z2', ...base, label: `${cls.label}, Z3 vanaf ${_shortWall(base.z3From)}` };
  if (h < cls.freeHours) return { maxZone: 3, reason: 'legs_z3', ...base, label: `${cls.label}, vrij vanaf ${_shortWall(base.freeFrom)}` };
  return NO_CYCLING_CEILING;
}

const _NL_DAYS = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
function _shortWall(iso) {
  const d = new Date(iso + ':00Z');
  return `${_NL_DAYS[d.getUTCDay()]} ${iso.slice(11, 16)}`;
}

// Strengste plafond over alle gebeurtenissen op rideMs; bij gelijke zone de
// gebeurtenis waarvan het plafond het langst duurt.
function cyclingCeilingAt(rideMs, events) {
  let best = NO_CYCLING_CEILING;
  for (const ev of events || []) {
    const c = cyclingCeilingFromEvent(ev, rideMs);
    if (c.maxZone < best.maxZone || (c.maxZone === best.maxZone && c.freeFrom && (!best.freeFrom || c.freeFrom > best.freeFrom))) best = c;
  }
  return best;
}

// Plafond op een datum. rideTimeOfDay 'HH:MM' als de rit een tijd heeft,
// anders 18:00 (planner-conventie); z3From/freeFrom zeggen wanneer het opheft.
function cyclingCeilingForDate(dateISO, events, rideTimeOfDay = null) {
  return cyclingCeilingAt(_wallMsForDate(dateISO, rideTimeOfDay), events);
}

// Plafond per datum. Per datum geldt de tijd van de geplande fietssessie op
// die dag, als die er is. dates default: alle data in het plan.
// goalEvents (C8, optioneel): doelen; de strengste van beenbelasting en doel
// wint, en een wedstrijddag komt terug met blocked: true.
function cyclingCeilingsForPlan(weekPlan, { hevyWorkouts = [], templatesById = {}, nowMs = Date.now(), dates = null, timeZone = LEGS_TIMEZONE, goalEvents = null } = {}) {
  const events = legLoadEvents({ weekPlan, hevyWorkouts, templatesById, nowMs, timeZone });
  const evs = goalEvents ? normalizeGoalEvents(goalEvents) : [];
  const out = {};
  for (const date of dates || Object.keys(weekPlan || {})) {
    const ride = (weekPlan?.[date] || []).find(s => s && s.type === 'cycling' && sessionTime(s));
    const ceiling = cyclingCeilingForDate(date, events, sessionTime(ride));
    out[date] = evs.length ? mergeDayConstraint(ceiling, eventDayConstraintForDate(date, evs)) : ceiling;
  }
  return out;
}

// C8: doelenlijst voor de periodisering. data.goalEvents (goals-tabel, via
// server planInputs) wint zodra hij geladen is, ook als hij leeg is; anders
// telt het legacy-event in users.goals als A-doel.
function goalEventsFrom(data) {
  if (Array.isArray(data?.goalEvents)) return normalizeGoalEvents(data.goalEvents);
  const g = data?.goals || {};
  return g.eventDate ? normalizeGoalEvents([{ name: g.eventName || '', date: g.eventDate, priority: 'A' }]) : [];
}

// Puur. users.goals met eventDate/eventName vervangen door het eerstvolgende
// A-doel (of het laatste verlopen A-doel). Zo blijven deriveMode,
// goalsToGoalSet en de Planning-tab hetzelfde beslissen als vóór C8.
function effectiveGoals(goals, events, nowMs = Date.now()) {
  const todayISO = new Date(nowMs).toISOString().slice(0, 10);
  const a = normalizeGoalEvents(events).filter(e => e.priority === 'A');
  const pick = a.find(e => e.date >= todayISO) || a[a.length - 1] || null;
  return { ...(goals || {}), eventDate: pick ? pick.date : null, eventName: pick ? pick.name : '',
           eventSport: pick ? pick.sport : null };
}

// C5n (canon:PER-29): standaard urenbudget = gemiddelde fiets- en loopuren
// (moving_time) over de DEFAULT_BUDGET_WEEKS volle weken vóór deze maandag,
// maal DEFAULT_BUDGET_MARGIN, afgerond op een half uur. Kracht telt niet: het
// budget is het plafond voor duur-TSS (PER-11). Zonder duururen null.
const BUDGET_ACTIVITY_TYPES = new Set(['Ride', 'VirtualRide', 'Run', 'TrailRun']);
function defaultWeeklyHours(activities, nowMs = Date.now()) {
  const monday = _mondayOfISO(new Date(nowMs).toISOString().slice(0, 10));
  const from = _addDaysISO(monday, -7 * DEFAULT_BUDGET_WEEKS);
  let sec = 0;
  for (const a of (activities || [])) {
    if (!BUDGET_ACTIVITY_TYPES.has(a?.type)) continue;
    const d = String(a.start_date || '').slice(0, 10);
    if (d >= from && d < monday) sec += Number(a.moving_time) || 0;
  }
  if (!(sec > 0)) return null;
  return Math.round(sec / 3600 / DEFAULT_BUDGET_WEEKS * DEFAULT_BUDGET_MARGIN * 2) / 2 || null;
}

// Vat de periodisering samen voor computeFullState. data.goals levert event en
// modus; data.athleteParams (optioneel) de leerlaag-knoppen; data.planWeeklyHours
// het urenbudget uit de beschikbaarheid, als settings.weekCapacity.hours ontbreekt.
function computeTrainingPlan(data, state) {
  const goals = data?.goals || {};
  const settings = state?.settings || data?.settings || {};
  const nowMs = state?.nowMs ?? Date.now();
  const metrics = state?.metrics || state?.enduranceMetrics || {};
  const ctl = metrics.ctl || 0;
  const params = data?.athleteParams || {};

  // C8: doelen uit de goals-tabel (data.goalEvents) als die geladen is; anders
  // het legacy-event in users.goals als A-doel. effectiveGoals zet eventDate
  // op het eerstvolgende A-doel, zodat deriveMode hetzelfde blijft beslissen.
  const events = goalEventsFrom(data);
  const effGoals = effectiveGoals(goals, events, nowMs);
  const goalType = (goals.mode && goals.mode !== 'auto')
    ? goals.mode
    : deriveMode(effGoals, state?.currentWeight, nowMs);
  // Met een vast weekpatroon komen de uren uit dat patroon (planWeeklyHours); het
  // oude losse veld telt dan niet meer mee.
  const hasPattern = !!settings.weekPattern?.slots?.length;
  const capHours = !hasPattern && Number(settings.weekCapacity?.hours) > 0 ? Number(settings.weekCapacity.hours) : null;
  const availHours = typeof data?.planWeeklyHours === 'number' && data.planWeeklyHours > 0 ? data.planWeeklyHours : null;
  // C5n (canon:PER-29): zonder weekcapaciteit en beschikbaarheid geldt het
  // gemiddelde aan fiets- en loopuren van de laatste weken plus marge, zodat
  // de opbouw nooit onbegrensd doorloopt. Het budget telt alleen duurtraining.
  const recentHours = typeof state?.recentEnduranceHours === 'number' ? state.recentEnduranceHours : null;
  const weeklyHours = capHours ?? availHours ?? recentHours;
  const masters = !!params.masters || (settings.age || 0) >= 50;
  const macro = computeMacrocycle({
    events,
    nowMs, ctl, historyDays: historyDaysOf(metrics.history),
    runningCtl: typeof state?.runningCtl === 'number' ? state.runningCtl : null,
    weeklyHours, masters, goalType, params, mainSport: state?.mainSport,
    planStart: settings.planStart || null,
    recoveryWeeks: Array.isArray(settings.planRecoveryWeeks) ? settings.planRecoveryWeeks : [],
  });
  const now = macro.rows[0];
  const pcts = now.distribution;
  const tidMinutes = {
    low:   Math.round(now.endurance_tss_target * pcts.low),
    mid:   Math.round(now.endurance_tss_target * pcts.mid),
    high:  Math.round(now.endurance_tss_target * pcts.high),
    total: now.endurance_tss_target,
  };

  return {
    goalType,
    phase: now.phase,
    mesocycleWeek: now.week_index,
    isRecoveryWeek: now.is_deload,
    weeksToEvent: now.weeks_to_event,
    weeklyTSSTarget: now.endurance_tss_target,
    distributionModel: now.distribution_model,
    distribution: pcts,
    tidMinutes,
    eventDate: macro.eventDate,
    eventName: macro.eventDate ? ((events.find(e => e.priority === 'A' && e.date === macro.eventDate) || {}).name || '') : '',
    events: macro.events,
    goalWarnings: macro.warnings,
    weeklyHours,
    budgetSource: capHours ? 'weekCapacity' : (availHours != null ? (hasPattern ? 'weekPattern' : 'availability') : (recentHours != null ? 'recent' : null)),
    cadence: macro.cadence,
    macrocycle: macro.rows,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// POWER-DURATION CURVE (MMP) — O(n) sliding window per duratie
// ────────────────────────────────────────────────────────────────────────────
function computeMMP(powerTimeline, durations = [5,10,30,60,120,300,600,1200,1800,3600]) {
  if (!powerTimeline || powerTimeline.length < 60) return null;
  const n = powerTimeline.length;
  const result = {};
  for (const dur of durations) {
    if (dur > n) continue;
    let sum = 0, maxAvg = 0;
    for (let i = 0; i < n; i++) {
      sum += powerTimeline[i].w;
      if (i >= dur) sum -= powerTimeline[i - dur].w;
      if (i >= dur - 1) {
        const avg = sum / dur;
        if (avg > maxAvg) maxAvg = avg;
      }
    }
    if (maxAvg > 0) result[dur] = Math.round(maxAvg);
  }
  return Object.keys(result).length > 0 ? result : null;
}

// ────────────────────────────────────────────────────────────────────────────
// POWER PROFILE — Coggan-categorietabel (mannen) + niveau-interpolatie
// Bron: Allen & Coggan, Training and Racing with a Power Meter (power-profile chart).
// Getranscribeerd uit een open implementatie en kruisgecontroleerd: FTP-anchors
// 6.40 (top) / 1.86 (bodem) en de top-anchors 5s=24.04, 1min=11.50, 5min=7.60.
// Elke band is [low, high] W/kg; banden overlappen zoals in de originele tabel.
// Index 0..7 = Untrained, Fair(Cat5), Moderate(Cat4), Good(Cat3), Very Good(Cat2),
// Excellent(Cat1), Exceptional(Domestic Pro), World Class(Intl Pro).
// ────────────────────────────────────────────────────────────────────────────
const POWER_PROFILE_MALE = {
  '5s':    [[10.17,12.35],[11.80,13.98],[13.44,15.61],[15.07,17.24],[16.97,19.45],[18.60,20.78],[20.23,22.41],[21.86,24.04]],
  '1min':  [[5.64,6.56],[6.33,7.25],[7.02,7.94],[7.71,8.63],[8.51,9.43],[9.20,10.12],[9.89,10.81],[10.58,11.50]],
  '5min':  [[2.33,3.15],[2.95,3.77],[3.57,4.39],[4.19,5.01],[4.91,5.74],[5.53,6.36],[6.15,6.98],[6.77,7.60]],
  '20min': [[1.86,2.58],[2.40,3.11],[2.93,3.64],[3.47,4.18],[4.09,4.80],[4.62,5.33],[5.15,5.87],[5.69,6.40]],
};

const POWER_PROFILE_CATEGORIES = [
  'Untrained', 'Fair', 'Moderate', 'Good', 'Very Good', 'Excellent', 'Exceptional', 'World Class',
];

// Oplopende breekpunten: 8 ondergrenzen (niveaus 0..7) + world-class bovengrens (niveau 8).
function _ppBreakpoints(durationKey) {
  const bands = POWER_PROFILE_MALE[durationKey];
  if (!bands) return null;
  const bp = bands.map(b => b[0]);
  bp.push(bands[bands.length - 1][1]);
  return bp;
}

// Map W/kg → continu niveau 0..8 via stuksgewijs-lineaire interpolatie binnen de duur.
// Geeft { level, category } terug; category is de floor-band (geclamped).
function powerProfileLevel(wkg, durationKey) {
  const bp = _ppBreakpoints(durationKey);
  if (!bp || !(wkg > 0)) return { level: null, category: null };
  if (wkg <= bp[0]) return { level: 0, category: POWER_PROFILE_CATEGORIES[0] };
  if (wkg >= bp[8]) return { level: 8, category: POWER_PROFILE_CATEGORIES[7] };
  let i = 0;
  while (i < 8 && wkg >= bp[i + 1]) i++;
  const level = i + (wkg - bp[i]) / (bp[i + 1] - bp[i]);
  const catIdx = Math.min(7, Math.floor(level));
  return { level: +level.toFixed(3), category: POWER_PROFILE_CATEGORIES[catIdx] };
}

// ────────────────────────────────────────────────────────────────────────────
// RENNERSTYPE — deterministische classificatie uit de vier niveaus (0..8)
// Vergelijkt het korte spectrum (5s + 1min, neuromusculair/anaeroob) met het
// lange spectrum (5min + FTP, aeroob/drempel). Geen schatting, pure vorm-analyse.
// ────────────────────────────────────────────────────────────────────────────
function classifyRiderType(levels) {
  const s5 = levels && levels['5s'], m1 = levels && levels['1min'];
  const m5 = levels && levels['5min'], ft = levels && levels['20min'];
  if ([s5, m1, m5, ft].some(v => v == null)) {
    return { type: null, description: 'Onvolledig profiel: niet alle vier de duraties hebben gemeten data in dit venster.' };
  }
  const shortEnd = (s5 + m1) / 2;
  const longEnd  = (m5 + ft) / 2;
  const diff = longEnd - shortEnd;   // positief = duurtype, negatief = sprinttype
  const TH = 0.75;

  // Sterkste en zwakste as voor de omschrijving.
  const axes = [
    { k: 'sprint',  v: s5 }, { k: 'anaeroob', v: m1 },
    { k: 'VO₂max',  v: m5 }, { k: 'drempel',  v: ft },
  ];
  const strongest = axes.reduce((a, b) => b.v > a.v ? b : a);
  const weakest   = axes.reduce((a, b) => b.v < a.v ? b : a);

  let type, description;
  if (diff >= TH) {
    type = ft >= m5 ? 'Tijdritrenner' : 'Klimmer / VO₂-type';
    description = `Sterk op ${strongest.k}, zwakker op ${weakest.k}. Je profiel leunt naar duurvermogen: aeroob en drempel domineren over explosiviteit.`;
  } else if (diff <= -TH) {
    type = (s5 - m1) >= 0.5 ? 'Sprinter' : 'Puncheur';
    description = `Sterk op ${strongest.k}, zwakker op ${weakest.k}. Je profiel leunt naar korte, explosieve inspanningen boven langdurig drempelvermogen.`;
  } else {
    type = 'Allrounder';
    description = `Gebalanceerd over alle duraties (sterkste: ${strongest.k}, zwakste: ${weakest.k}). Geen uitgesproken specialisme.`;
  }
  return { type, description, diff: +diff.toFixed(2), shortEnd: +shortEnd.toFixed(2), longEnd: +longEnd.toFixed(2) };
}

// ────────────────────────────────────────────────────────────────────────────
// POWER-DURATION CURVE VOLLEDIG — één waarde per seconde (Int16Array)
// ────────────────────────────────────────────────────────────────────────────
function computeMMPFull(powerTimeline) {
  if (!powerTimeline || powerTimeline.length < 10) return null;
  const n = powerTimeline.length;
  const result = new Int16Array(n);
  // Cumulatieve som: beste gemiddelde over dur = grootste verschil / dur.
  const cum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) cum[i + 1] = cum[i] + powerTimeline[i].w;
  for (let dur = 1; dur <= n; dur++) {
    let best = 0;
    for (let i = dur; i <= n; i++) {
      const sum = cum[i] - cum[i - dur];
      if (sum > best) best = sum;
    }
    result[dur - 1] = Math.round(best / dur);
  }
  return result;
}

// ────────────────────────────────────────────────────────────────────────────
// CRITICAL POWER / W' MODEL
// ────────────────────────────────────────────────────────────────────────────
// Schat CP en W' uit een rollend venster van MMP-historie via het 2-parameter
// werk-tijd-model (Wj = CP * t + W'), met shrinkage naar een FTP-afgeleide prior
// zodat schattingen met weinig datapunten niet wegschieten.
function computeCriticalPower(mmpEntries, ftp, opts = {}) {
  if (!mmpEntries || !mmpEntries.length) return null;
  const now = opts.now !== undefined ? opts.now : Date.now();
  const windowDays = opts.windowDays !== undefined ? opts.windowDays : 90;
  const cutoff = now - windowDays * 24 * 60 * 60 * 1000;

  const filtered = mmpEntries.filter(mmp =>
    mmp && mmp.powerSource === 'measured' && mmp.v === 2 &&
    Array.isArray(mmp.mmpArray) && mmp.date &&
    new Date(mmp.date).getTime() >= cutoff &&
    new Date(mmp.date).getTime() <= now
  );
  if (!filtered.length) return null;

  const FIT_DURATIONS = [180, 300, 480, 720];
  const points = [];
  for (const t of FIT_DURATIONS) {
    let best = 0;
    for (const mmp of filtered) {
      const arr = mmp.mmpArray;
      if (arr.length < t) continue;
      const p = arr[t - 1];
      if (p > best) best = p;
    }
    if (best > 0) points.push({ t, p: best });
  }

  const n = points.length;
  // Zonder FTP is er geen prior: dan telt alleen een geldige fit.
  const cpPrior = ftp > 0 ? 0.94 * ftp : null;
  const wPrimePrior = 21000;

  let cpFit = null, wPrimeFit = null, wPrimeSE = null, fitQuality = null;
  if (n >= 2) {
    const xs = points.map(pt => pt.t);
    const ys = points.map(pt => pt.p * pt.t);
    const meanX = xs.reduce((a, b) => a + b, 0) / n;
    const meanY = ys.reduce((a, b) => a + b, 0) / n;
    let sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) {
      sxx += (xs[i] - meanX) * (xs[i] - meanX);
      sxy += (xs[i] - meanX) * (ys[i] - meanY);
    }
    if (sxx > 0) {
      cpFit = sxy / sxx;
      wPrimeFit = meanY - cpFit * meanX;
      let ssRes = 0, ssTot = 0;
      for (let i = 0; i < n; i++) {
        const pred = cpFit * xs[i] + wPrimeFit;
        ssRes += (ys[i] - pred) * (ys[i] - pred);
        ssTot += (ys[i] - meanY) * (ys[i] - meanY);
      }
      fitQuality = ssTot > 0 ? 1 - ssRes / ssTot : null;
      if (n > 2) {
        const mse = ssRes / (n - 2);
        wPrimeSE = Math.sqrt(mse * (1 / n + (meanX * meanX) / sxx));
      }
    }
  }

  const minT = n ? Math.min(...points.map(pt => pt.t)) : null;
  const maxT = n ? Math.max(...points.map(pt => pt.t)) : null;

  const validFit = n >= 3 && cpFit !== null && minT > 0 &&
    (maxT / minT) >= 3 && cpFit > 0 && wPrimeFit > 0 &&
    (cpPrior == null || (cpFit >= 0.70 * ftp && cpFit <= 1.10 * ftp));
  if (!validFit && cpPrior == null) return null;

  let cp, wPrime, wPrimeSEOut, source;
  if (validFit) {
    const w = cpPrior == null ? 1 : n / (n + 6);
    cp = cpFit * w + (cpPrior ?? 0) * (1 - w);
    wPrime = wPrimePrior + (wPrimeFit - wPrimePrior) * w;
    wPrimeSEOut = wPrimeSE;
    source = w < 1 ? 'blended' : 'fitted';
  } else {
    cp = cpPrior;
    wPrime = wPrimePrior;
    wPrimeSEOut = null;
    source = 'prior';
  }

  return {
    cp: Math.round(cp),
    wPrime: Math.round(wPrime),
    wPrimeSE: wPrimeSEOut != null ? Math.round(wPrimeSEOut) : null,
    ftp,
    nPoints: n,
    fitDurations: points.map(pt => pt.t),
    windowDays,
    fitQuality: validFit ? fitQuality : null,
    source,
    computedAt: now,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// W'BAL (SKIBA DIFFERENTIAALMODEL)
// ────────────────────────────────────────────────────────────────────────────
// Volgt de resterende anaerobe werkcapaciteit sample voor sample: depletie lineair
// boven CP, herstel exponentieel onder CP met een vermoeidheidsafhankelijke
// tijdconstante (Skiba 2014/2015). Gebruikt de echte dt uit de t-velden zodat
// onregelmatige sample-intervallen (gaten door pauzes) correct meewegen.
function computeWbal(powerTimeline, cp, wPrime) {
  if (!Array.isArray(powerTimeline) || !powerTimeline.length) return null;
  if (!Number.isFinite(cp) || !Number.isFinite(wPrime)) return null;

  const result = [];
  let wbal = wPrime;
  let prevT = null;

  for (let i = 0; i < powerTimeline.length; i++) {
    const { t, w } = powerTimeline[i];
    const dt = i === 0 ? 1 : t - prevT;
    prevT = t;

    if (dt > 0) {
      if (w > cp) {
        wbal = wbal - (w - cp) * dt;
      } else {
        const tauW = 546 * Math.exp(-0.01 * (cp - w)) + 316;
        wbal = wbal + (wPrime - wbal) * (1 - Math.exp(-dt / tauW));
      }
      wbal = Math.min(wPrime, Math.max(0, wbal));
    }

    result.push({ t, wbal: Math.round(wbal) });
  }

  return result;
}

// ────────────────────────────────────────────────────────────────────────────
// AEROBE EFFICIËNTIE TREND
// ────────────────────────────────────────────────────────────────────────────
function computeAerobicEfficiencyTrend(activities, settings) {
  const now = new Date();
  const cutoff = new Date(now); cutoff.setDate(now.getDate() - 180);

  const eligible = activities.filter(a => {
    if (a.type !== 'Ride' && a.type !== 'VirtualRide') return false;
    if ((a.moving_time || 0) < 2700) return false;
    if (!a.average_heartrate || a.average_heartrate <= 0) return false;
    if (!a.start_date) return false;
    const date = a.start_date.split('T')[0];
    if (isUnreliablePower(date, settings)) return false;
    return new Date(date) >= cutoff;
  });

  const powerPoints = [];
  const speedPoints = [];

  eligible.forEach(a => {
    const date = a.start_date.split('T')[0];
    const hr = a.average_heartrate;
    const name = a.name || '';
    if ((a.powerSource === 'measured' || a.powerSource === 'unknown') &&
        (a.weighted_average_watts || a.average_watts)) {
      const np = a.weighted_average_watts || a.average_watts;
      powerPoints.push({ date, ei: Math.round(np / hr * 100) / 100, basis: 'power', name });
    } else if (a.powerSource === 'estimated' && a.average_speed) {
      const speedKmh = a.average_speed * 3.6;
      powerPoints.length; // noop — keep series separate
      speedPoints.push({ date, ei: Math.round(speedKmh / hr * 1000) / 1000, basis: 'speed', name });
    }
  });

  powerPoints.sort((a, b) => a.date.localeCompare(b.date));
  speedPoints.sort((a, b) => a.date.localeCompare(b.date));

  if (!powerPoints.length && !speedPoints.length) return null;

  function addRolling(points) {
    return points.map(p => {
      const pDate = new Date(p.date);
      const win28 = new Date(pDate); win28.setDate(pDate.getDate() - 27);
      const inWin = points.filter(q => { const d = new Date(q.date); return d >= win28 && d <= pDate; });
      const rollingEI = Math.round(inWin.reduce((s, q) => s + q.ei, 0) / inWin.length * 100) / 100;
      return { date: p.date, ei: p.ei, rollingEI, name: p.name };
    });
  }

  function computeTrend(points) {
    const win56Start = new Date(now); win56Start.setDate(now.getDate() - 56);
    const win = points.filter(p => new Date(p.date) >= win56Start);
    if (win.length < 5) return { slope: 0, trendDirection: 'insufficient_data' };
    const origin = new Date(win[0].date);
    const n = win.length;
    let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
    win.forEach(p => {
      const x = Math.round((new Date(p.date) - origin) / 86400000);
      sumX += x; sumY += p.ei; sumXY += x * p.ei; sumX2 += x * x;
    });
    const denom = n * sumX2 - sumX * sumX;
    const slope = denom !== 0 ? Math.round((n * sumXY - sumX * sumY) / denom * 10000) / 10000 : 0;
    const trendDirection = slope > 0.001 ? 'improving' : slope < -0.001 ? 'declining' : 'stable';
    return { slope, trendDirection };
  }

  return {
    powerSeries: addRolling(powerPoints),
    speedSeries: addRolling(speedPoints),
    powerTrend: computeTrend(powerPoints),
    speedTrend: computeTrend(speedPoints)
  };
}

// ────────────────────────────────────────────────────────────────────────────
// LOOP-EF ALS TREND
// Canon: docs/PeakForm_Trainingstheorie.md, secties "Efficiency factor als trend"
// en "Hardloopbelasting: rTSS, NGP en decoupling".
// EF = gemiddelde snelheid in meter per minuut per slag, uit de samenvatting en
// dus zonder hellingcorrectie; dezelfde formule als _runEF op de activiteitpagina.
// Vergelijkbare duurlopen: weg (geen trail, geen loopband), minstens 20 minuten,
// gemiddelde hartslag onder de bovenkant van Friel-Z2 (90% loop-LTHR, zonder LTHR
// 83% HRmax) en hoogstens 15 m klim per km, omdat zonder NGP elke heuvel de EF drukt.
// Rollend gemiddelde en richting zijn gelijk aan de fietsreeks (28 dagen; richting
// over 56 dagen bij minstens vijf lopen).
// ────────────────────────────────────────────────────────────────────────────
// canon:LOP-10
const { RUN_EF_TREND } = CANON;

function computeRunningEfficiencyTrend(activities, settings, nowMs = Date.now()) {
  const C = RUN_EF_TREND;
  const lthr = lthrFor(settings, 'run');
  const hrCap = lthr ? lthr * C.maxLthrFrac : (settings?.hrMax || DEFAULT_HR_MAX) * C.maxHrMaxFrac;
  const DAY = 864e5;
  const dayMs = d => Date.parse(d + 'T00:00:00Z');
  const cutoff = nowMs - C.windowDays * DAY;

  const points = [];
  for (const a of activities || []) {
    if (!_isRoadRun(a) || !a.start_date) continue;
    const date = a.start_date.split('T')[0];
    if (dayMs(date) < cutoff || dayMs(date) > nowMs) continue;
    if ((a.moving_time || 0) < C.minMovingS) continue;
    const hr = a.average_heartrate, v = a.average_speed;
    if (!(hr > 0) || !(v > 0) || hr >= hrCap) continue;
    if (a.distance > 0 && (a.total_elevation_gain || 0) / (a.distance / 1000) > C.maxClimbMPerKm) continue;
    points.push({
      date, id: a.id != null ? String(a.id) : null, name: a.name || '',
      ef: Math.round(v * 60 / hr * 100) / 100,
      durationMin: Math.round(a.moving_time / 60), avgHR: Math.round(hr),
      paceSecKm: Math.round(1000 / v),
    });
  }
  points.sort((p, q) => p.date.localeCompare(q.date));
  if (!points.length) return null;

  const series = points.map(p => {
    const from = dayMs(p.date) - (C.rollingDays - 1) * DAY;
    const win = points.filter(q => dayMs(q.date) >= from && q.date <= p.date);
    return { ...p, rollingEF: Math.round(win.reduce((s, q) => s + q.ef, 0) / win.length * 100) / 100 };
  });

  // Richting: lineaire regressie over de laatste 56 dagen, drempel gelijk aan de fiets.
  const recent = points.filter(p => dayMs(p.date) >= nowMs - C.trendDays * DAY);
  let trend = { slope: 0, trendDirection: 'insufficient_data', n: recent.length };
  if (recent.length >= C.trendMinN) {
    const o = dayMs(recent[0].date), n = recent.length;
    let sx = 0, sy = 0, sxy = 0, sx2 = 0;
    recent.forEach(p => { const x = Math.round((dayMs(p.date) - o) / DAY); sx += x; sy += p.ef; sxy += x * p.ef; sx2 += x * x; });
    const den = n * sx2 - sx * sx;
    const slope = den !== 0 ? Math.round((n * sxy - sx * sy) / den * 10000) / 10000 : 0;
    trend = { slope, trendDirection: slope > 0.001 ? 'improving' : slope < -0.001 ? 'declining' : 'stable', n };
  }

  return {
    series: series.length >= C.minN ? series : [],
    n: series.length, trend,
    hrCap: Math.round(hrCap), hrBasis: lthr ? 'lthr' : 'hrmax',
    windowDays: C.windowDays, minN: C.minN,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// DREMPELSUGGESTIES — LTHR (fiets en loop) en drempeltempo uit trainingsdata
// Canon: docs/PeakForm_Trainingstheorie.md, sectie "Drempelsuggesties uit trainingsdata".
// ────────────────────────────────────────────────────────────────────────────
const THRESHOLD_PEAKS_VERSION = 1;
const THR = {
  windowDays: 60,
  hrMinValid: 40,
  hrJumpBpm: 20,          // sprong binnen 2 s: niet fysiologisch (cadanslock, contactverlies)
  hrRecoverBpm: 10,       // verdacht segment eindigt zodra HR terug is bij de basis
  hrSuspectMaxSec: 300,   // daarna wordt de hartslag weer geaccepteerd
  carryForwardSec: 5,     // smart recording: sample geldt maximaal 5 s door
  minCoverage: 0.95,
  maxHrGapSec: 30,
  minActivitySec: 1200,
  rideNpFrac: 0.90,       // fietsvenster telt bij NP >= 90% FTP
  runSpeedFrac: 0.95,     // loopvenster telt bij >= 95% drempelsnelheid
  paceMaxSpeed: 7,        // m/s; sneller = GPS-sprong
  paceMinSpeed: 0.5,      // m/s; langzamer = pauze
  paceMaxPauseSec: 60,
  paceMaxGainPerKm: 15,
  paceFirstHrFrac: 0.95,  // eerste tempo zonder anker: gem. HR >= 95% loop-LTHR
  lthrDeadBand: 2,
  paceDeadBand: 2,
};

function _thrIsRide(a) { return a?.type === 'Ride' || a?.type === 'VirtualRide'; }
function _isRoadRun(a) {
  return a?.type === 'Run' && a?.sport_type !== 'TrailRun' && !a?.trainer;
}

// LTHR per sport. Fiets en loop zijn niet uitwisselbaar (canon), dus geen terugval.
function lthrFor(settings, sport) {
  const v = sport === 'run' ? settings?.lthrRun : settings?.lthr;
  return v > 0 ? v : null;
}

// Streams (Strava key_by_type of array) naar per-seconde reeksen op verstreken tijd.
function _streamData(streams, key) {
  if (!streams) return null;
  if (Array.isArray(streams)) return streams.find(s => s?.type === key)?.data || null;
  const s = streams[key];
  return Array.isArray(s) ? s : (s?.data || null);
}

// Opschonen van hartslag: onmogelijke waarden en niet-fysiologische sprongen weg.
// Geeft per sample true (geldig) of false.
function _cleanHrMask(time, hr, hrMax) {
  const n = hr.length;
  const ok = new Array(n).fill(false);
  let lastT = null, lastHr = null, suspectBase = null, suspectStart = null;
  for (let i = 0; i < n; i++) {
    const h = hr[i], t = time[i];
    if (!(h >= THR.hrMinValid) || h > hrMax + 5) continue;
    if (suspectBase != null) {
      if (Math.abs(h - suspectBase) <= THR.hrRecoverBpm || t - suspectStart > THR.hrSuspectMaxSec) {
        suspectBase = null;
      } else continue;
    }
    if (lastHr != null && t - lastT <= 2 && h - lastHr > THR.hrJumpBpm) {
      suspectBase = lastHr; suspectStart = t;
      continue;
    }
    ok[i] = true; lastT = t; lastHr = h;
  }
  return ok;
}

function _prefix(arr) {
  const p = new Float64Array(arr.length + 1);
  for (let i = 0; i < arr.length; i++) p[i + 1] = p[i] + arr[i];
  return p;
}

// Beste aaneengesloten hartslagvenster van W seconden op een 1s-raster.
// Eisen: >= 95% geldige seconden, geen gat > 30 s. extras(i0, i1) levert
// aanvullende venstermaten (NP, snelheid) voor het gekozen venster.
function _bestHrWindow(hrSec, validSec, W, extras) {
  const n = hrSec.length;
  if (n < W) return null;
  const longGap = new Uint8Array(n);
  for (let i = 0; i < n;) {
    if (validSec[i]) { i++; continue; }
    let j = i; while (j < n && !validSec[j]) j++;
    if (j - i > THR.maxHrGapSec) for (let k = i; k < j; k++) longGap[k] = 1;
    i = j;
  }
  const pSum = _prefix(hrSec.map((h, i) => validSec[i] ? h : 0));
  const pCnt = _prefix(Array.from(validSec, v => v ? 1 : 0));
  const pGap = _prefix(Array.from(longGap));
  let best = null;
  for (let s = 0; s + W <= n; s++) {
    const e = s + W;
    const cnt = pCnt[e] - pCnt[s];
    if (cnt < THR.minCoverage * W || pGap[e] - pGap[s] > 0) continue;
    const avg = (pSum[e] - pSum[s]) / cnt;
    if (!best || avg > best.avg) best = { avg, s, e };
  }
  if (!best) return null;
  return { bpm: Math.round(best.avg * 10) / 10, startSec: best.s, durSec: W, ...(extras ? extras(best.s, best.e) : {}) };
}

// Per activiteit de piekvensters die de drempelsuggesties voeden. Puur en
// deterministisch; draait bij sync op de Strava-streams en wordt opgeslagen.
// ctx: { type, sport_type, trainer, hrMax }
function computeThresholdPeaks(streams, ctx = {}) {
  const time = _streamData(streams, 'time');
  if (!Array.isArray(time) || time.length < 2) return null;
  const hrRaw = _streamData(streams, 'heartrate');
  const watts = _streamData(streams, 'watts');
  const dist  = _streamData(streams, 'distance');
  const alt   = _streamData(streams, 'altitude');
  const grade = _streamData(streams, 'grade_smooth');
  const latlng = _streamData(streams, 'latlng');
  const hrMax = ctx.hrMax || DEFAULT_HR_MAX;
  const t0 = time[0];
  const n = Math.round(time[time.length - 1] - t0) + 1;
  if (n < THR.minActivitySec || n > 86400) return null;
  const isRide = _thrIsRide(ctx);
  const isRoadRun = _isRoadRun(ctx);

  // Per-seconde raster met carry-forward van maximaal 5 s.
  const hrSec = new Array(n).fill(0), hrValid = new Uint8Array(n);
  const wSec = new Float64Array(n);
  const gaSpeed = new Float64Array(n), rawSpeed = new Float64Array(n), moving = new Uint8Array(n), spdBad = new Uint8Array(n);
  const altSec = new Float64Array(n), altHas = new Uint8Array(n);
  const hrOk = hrRaw ? _cleanHrMask(time, hrRaw, hrMax) : null;

  for (let i = 0; i < time.length; i++) {
    const s = Math.round(time[i] - t0);
    const next = i + 1 < time.length ? Math.round(time[i + 1] - t0) : s + 1;
    const span = Math.min(next - s, THR.carryForwardSec);
    for (let k = s; k < s + span && k < n; k++) {
      if (hrOk && hrOk[i]) { hrSec[k] = hrRaw[i]; hrValid[k] = 1; }
      if (watts) wSec[k] = Math.max(0, watts[i] || 0);
      if (alt && alt[i] != null) { altSec[k] = alt[i]; altHas[k] = 1; }
    }
    // Snelheid uit afstandsverschil, verdeeld over het tijdsinterval.
    if (dist && i + 1 < time.length && next > s) {
      const dt = next - s;
      const v = (dist[i + 1] - dist[i]) / dt;
      const g = grade ? (grade[i] || 0) / 100 : 0;
      for (let k = s; k < next && k < n; k++) {
        if (dt > THR.carryForwardSec) continue; // gat in de opname = pauze
        if (v > THR.paceMaxSpeed) { spdBad[k] = 1; continue; }
        if (v >= THR.paceMinSpeed) { moving[k] = 1; rawSpeed[k] = v; gaSpeed[k] = v * gradeAdjustFactor(g); }
      }
    }
  }

  // Venstermaten per sport.
  let npOf = null;
  if (isRide && watts) {
    const r30 = new Float64Array(n);
    let sum = 0;
    for (let i = 0; i < n; i++) { sum += wSec[i]; if (i >= 30) sum -= wSec[i - 30]; r30[i] = sum / Math.min(i + 1, 30); }
    const p4 = _prefix(Array.from(r30, v => v ** 4));
    npOf = (s, e) => Math.round(((p4[e] - p4[s]) / (e - s)) ** 0.25);
  }
  const pGa = _prefix(Array.from(gaSpeed)), pMov = _prefix(Array.from(moving));
  const gaOf = (s, e) => { const m = pMov[e] - pMov[s]; return m > 0 ? Math.round((pGa[e] - pGa[s]) / m * 1000) / 1000 : null; };
  const extras = (s, e) => {
    const o = {};
    if (npOf) o.np = npOf(s, e);
    if (isRoadRun && dist) o.gaSpeed = gaOf(s, e);
    return o;
  };

  const out = { v: THRESHOLD_PEAKS_VERSION, hr20: null, hr60: null, pace45: null };
  if (hrRaw && (isRide || isRoadRun)) {
    out.hr20 = _bestHrWindow(hrSec, hrValid, 1200, extras);
    out.hr60 = _bestHrWindow(hrSec, hrValid, 3600, extras);
  }

  // Drempeltempo: alleen weg/baan met GPS, piek-45-min hellinggecorrigeerd.
  if (isRoadRun && dist && Array.isArray(latlng) && latlng.length && n >= 2700) {
    const W = 2700;
    const pBad = _prefix(Array.from(spdBad));
    const gain = new Float64Array(n);
    let lastAlt = null;
    for (let i = 0; i < n; i++) {
      if (!altHas[i]) continue;
      if (lastAlt != null && altSec[i] > lastAlt) gain[i] = altSec[i] - lastAlt;
      lastAlt = altSec[i];
    }
    const pGain = _prefix(Array.from(gain));
    const pRaw = _prefix(Array.from(rawSpeed));
    const pHr = _prefix(hrSec.map((h, i) => hrValid[i] ? h : 0)), pHrC = _prefix(Array.from(hrValid));
    let best = null;
    for (let s = 0; s + W <= n; s++) {
      const e = s + W;
      const mov = pMov[e] - pMov[s];
      const bad = pBad[e] - pBad[s];
      if (bad > (1 - THR.minCoverage) * W) continue;
      if (W - mov - bad > THR.paceMaxPauseSec) continue;
      const distKm = (pRaw[e] - pRaw[s]) / 1000;
      if (!(distKm > 0) || mov === 0) continue;
      const gainPerKm = (pGain[e] - pGain[s]) / distKm;
      if (gainPerKm > THR.paceMaxGainPerKm) continue;
      const sp = (pGa[e] - pGa[s]) / mov;
      if (!best || sp > best.sp) best = { sp, s, e, gainPerKm };
    }
    if (best) {
      const hc = pHrC[best.e] - pHrC[best.s];
      out.pace45 = {
        gaSpeed: Math.round(best.sp * 1000) / 1000,
        paceSecPerKm: Math.round(1000 / best.sp),
        startSec: best.s, durSec: W,
        gainPerKm: Math.round(best.gainPerKm * 10) / 10,
        avgHr: hc >= THR.minCoverage * W ? Math.round((pHr[best.e] - pHr[best.s]) / hc) : null,
      };
    }
  }
  return out;
}

function _dismissedAtLeast(dismissed, value) {
  return Number.isFinite(dismissed) && value <= dismissed;
}

// Suggesties voor de tegel Drempelsuggesties. Alleen omhoog (LTHR hoger,
// drempeltempo sneller), alleen uit inspanningen die de kwaliteitseisen halen.
// Retourneert { lthrRide, lthrRun, thresholdPace }, elk null of een voorstel.
function suggestThresholds(activities, settings, nowMs = Date.now()) {
  const s = settings || {};
  const end = new Date(nowMs);
  const start = new Date(nowMs - THR.windowDays * 86400000);
  const inWindow = a => {
    const d = a?.start_date ? new Date(a.start_date) : null;
    return d && d >= start && d <= end;
  };
  const acts = (activities || []).filter(a => inWindow(a) && a.thresholdPeaks?.v === THRESHOLD_PEAKS_VERSION);
  const src = (a, extra) => ({ activityId: a.id, date: a.start_date.split('T')[0], name: a.name || '', ...extra });

  // Fiets-LTHR: alleen gemeten vermogen, venster-NP >= 90% FTP.
  const ftp = rollingFtp(activities || [], s, end)?.ftp || s.ftp || null;
  let rideBest = null;
  if (ftp) {
    for (const a of acts) {
      if (!_thrIsRide(a) || a.powerSource !== 'measured') continue;
      if (isUnreliablePower(a.start_date.split('T')[0], s)) continue;
      const tp = a.thresholdPeaks;
      const cands = [];
      if (tp.hr60?.np >= THR.rideNpFrac * ftp) cands.push({ value: tp.hr60.bpm, basis: 'hr60', np: tp.hr60.np });
      if (tp.hr20?.np >= THR.rideNpFrac * ftp) cands.push({ value: tp.hr20.bpm * 0.95, basis: 'hr20x095', np: tp.hr20.np });
      for (const c of cands) if (!rideBest || c.value > rideBest.value) rideBest = { ...c, a };
    }
  }

  // Loop-LTHR: wedstrijd, of venster >= 95% drempelsnelheid.
  const thrSpeed = s.thresholdPace > 0 ? 1000 / s.thresholdPace : null;
  let runBest = null;
  for (const a of acts) {
    if (!_isRoadRun(a)) continue;
    const isRace = Number(a.workout_type) === 1;
    const tp = a.thresholdPeaks;
    const passes = w => w && (isRace || (thrSpeed && w.gaSpeed >= THR.runSpeedFrac * thrSpeed));
    const cands = [];
    if (passes(tp.hr60)) cands.push({ value: tp.hr60.bpm, basis: 'hr60' });
    if (passes(tp.hr20)) cands.push({ value: tp.hr20.bpm * 0.95, basis: 'hr20x095' });
    for (const c of cands) if (!runBest || c.value > runBest.value) runBest = { ...c, a, isRace };
  }

  // Drempeltempo: piek-45-min. Zonder bestaand anker alleen uit een wedstrijd
  // of uit een venster met gem. HR >= 95% loop-LTHR.
  const lthrRun = lthrFor(s, 'run');
  let paceBest = null;
  for (const a of acts) {
    if (!_isRoadRun(a) || !a.thresholdPeaks.pace45) continue;
    const p = a.thresholdPeaks.pace45;
    const isRace = Number(a.workout_type) === 1;
    if (!s.thresholdPace && !isRace && !(lthrRun && p.avgHr >= THR.paceFirstHrFrac * lthrRun)) continue;
    if (!paceBest || p.paceSecPerKm < paceBest.value) paceBest = { value: p.paceSecPerKm, a, p, isRace };
  }

  // canon:LOP-08. Een wedstrijd van 5 km tot en met de halve marathon geeft ook
  // onder de 45 minuten een drempeltempo. Zelfde drempels als hierboven.
  const todayISO = end.toISOString().slice(0, 10);
  for (const a of activities || []) {
    if (!inWindow(a) || !_isRoadRun(a) || Number(a.workout_type) !== 1) continue;
    const { value } = runPlan.thresholdPaceFromRace({ distanceKm: a.distance / 1000, timeSec: a.moving_time, date: a.start_date.slice(0, 10) }, todayISO);
    if (value && (!paceBest || value < paceBest.value)) paceBest = { value, a, p: { gainPerKm: Math.round((a.total_elevation_gain || 0) / (a.distance / 1000)) }, isRace: true, basis: 'race' };
  }

  const lthrOut = (best, current, dismissed) => {
    if (!best) return null;
    const value = Math.round(best.value);
    if (current && value < current + THR.lthrDeadBand) return null;
    if (_dismissedAtLeast(dismissed, value)) return null;
    return { value, current: current || null, basis: best.basis, ...src(best.a, best.np ? { np: best.np, ftp } : { race: !!best.isRace }) };
  };

  let thresholdPace = null;
  if (paceBest) {
    const cur = s.thresholdPace > 0 ? s.thresholdPace : null;
    const v = paceBest.value;
    const dis = s.thresholdPaceSuggestionDismissed;
    if ((!cur || v <= cur - THR.paceDeadBand) && !(Number.isFinite(dis) && v >= dis)) {
      thresholdPace = { value: v, current: cur, basis: paceBest.basis || 'pace45', gainPerKm: paceBest.p.gainPerKm, race: !!paceBest.isRace, ...src(paceBest.a) };
    }
  }

  return {
    lthrRide: lthrOut(rideBest, lthrFor(s, 'ride'), s.lthrSuggestionDismissed),
    lthrRun: lthrOut(runBest, lthrRun, s.lthrRunSuggestionDismissed),
    thresholdPace,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// COMPLETE STATE
// ────────────────────────────────────────────────────────────────────────────
function computeFullState(activities, hevyWorkouts, weight, nutrition, weekPlan, settings, data = null, nowMs = Date.now()) {
  const { enduranceDailyETL, strengthDailyETL, runningDailyETL, sources } = buildDailyETLSeries(activities, hevyWorkouts, settings);
  const enduranceMetrics = computeLoadMetrics(enduranceDailyETL);
  const strengthMetrics  = computeStrengthMetrics(hevyWorkouts, nowMs);
  const ftpInfo = rollingFtp(activities, settings);
  const thresholdSuggestions = suggestThresholds(activities, settings, nowMs);
  const zoneBreakdown = weeklyZoneBreakdown(activities, settings);
  const currentZoneModel = zoneBreakdown[zoneBreakdown.length - 1] || null;
  const perfTrends = performanceTrends(activities, hevyWorkouts, settings);
  const recentLoadSlope = computeLoadSlope(enduranceDailyETL);
  const plateaus = detectPlateau(perfTrends, recentLoadSlope >= 0, new Date(nowMs).toISOString().slice(0, 10));
  const overreaching = detectOverreaching(enduranceMetrics, enduranceMetrics.history, settings);

  const recentNutrition = nutritionWindow(nutrition, nowMs).entries;
  const nutrition7d = nutritionSummary(nutrition, weight, nowMs, settings?.targetKcalPerDay);
  const currentWeight = nutrition7d.weightUsed; // null zonder gewichtsinvoer, geen aanname

  const personalModel = buildPersonalResponseModel(activities, enduranceMetrics.history, settings);

  // Slaapdata — laatste 90 dagen, ontbrekende dagen als null
  let sleepMetrics = null;
  if (data?.sleep) {
    const now = new Date();
    const sleepArr = [];
    for (let i = 89; i >= 0; i--) {
      const d = new Date(now); d.setDate(now.getDate() - i);
      const key = d.toISOString().split('T')[0];
      sleepArr.push(data.sleep[key] ? { date: key, ...data.sleep[key] } : null);
    }
    sleepMetrics = computeSleepMetrics(sleepArr);
  }

  const trainingPlan = computeTrainingPlan(data, {
    metrics: enduranceMetrics, currentWeight, settings, nowMs,
    runningCtl: computeLoadMetrics(runningDailyETL).ctl,
    recentEnduranceHours: defaultWeeklyHours(activities, nowMs),
    mainSport: mainEnduranceSport(activities, new Date(nowMs).toISOString().slice(0, 10), MAIN_SPORT_WEEKS, settings?.mainSport),
  });

  const readiness = readinessScore(enduranceMetrics, strengthMetrics, recentNutrition, currentWeight, personalModel, settings, sleepMetrics);
  const adaptivePlan = adaptiveWeekAdjustments(weekPlan, readiness, overreaching, plateaus, currentZoneModel,
    legLoadHistory(hevyWorkouts, data?.templatesById || {}));

  return {
    enduranceDailyETL, strengthDailyETL, runningDailyETL, sources,
    enduranceMetrics,
    metrics: enduranceMetrics, // backward-compat alias
    strengthMetrics,
    ftpInfo, thresholdSuggestions, zoneBreakdown, currentZoneModel,
    perfTrends, plateaus, overreaching,
    readiness, personalModel, adaptivePlan,
    currentWeight,
    nutritionSummary: nutrition7d,
    sleepMetrics,
    aerobicEfficiencyTrend: computeAerobicEfficiencyTrend(activities, settings),
    runningEfficiencyTrend: computeRunningEfficiencyTrend(activities, settings, nowMs),
    trainingPlan,
    ctlProjection: projectCtl({ enduranceDailyETL, trainingPlan, weekPlan, nowMs }),
  };
}

function computeLoadSlope(dailyETL) {
  const dates = Object.keys(dailyETL).sort().slice(-28);
  if (dates.length < 14) return 0;
  const half = Math.floor(dates.length / 2);
  const firstHalf  = dates.slice(0, half).reduce((s, d) => s + (dailyETL[d] || 0), 0) / half;
  const secondHalf = dates.slice(half).reduce((s, d) => s + (dailyETL[d] || 0), 0) / (dates.length - half);
  return secondHalf - firstHalf;
}

// ────────────────────────────────────────────────────────────────────────────
// SESSIE-CLASSIFICATIE OP BASIS VAN HARTSLAG (voor estimated/niet-gemeten ritten)
// ────────────────────────────────────────────────────────────────────────────
function classifySessionFromHR(hrTimeline, settings) {
  const hrMax = settings?.hrMax || DEFAULT_HR_MAX;
  if (!hrTimeline || hrTimeline.length < 10) {
    return { sessionType: 'onbekend', basis: 'hr', boutCount: 0, boutDurationCV: null, polarizationIndex: null, dominantBinFraction: null };
  }
  let timeLow = 0, timeMid = 0, timeHigh = 0;
  for (const pt of hrTimeline) {
    const hrPct = pt.hr / hrMax;
    if (hrPct < 0.83) timeLow++;
    else if (hrPct < 0.90) timeMid++;
    else timeHigh++;
  }
  const total = timeLow + timeMid + timeHigh;
  if (total === 0) return { sessionType: 'onbekend', basis: 'hr', boutCount: 0, boutDurationCV: null, polarizationIndex: null, dominantBinFraction: null };
  const lowFrac = timeLow / total;
  const midFrac = timeMid / total;
  const highFrac = timeHigh / total;
  let sessionType;
  if (lowFrac >= 0.80 && highFrac < 0.10) sessionType = 'steady endurance';
  else if (midFrac >= 0.35) sessionType = 'tempo/sweetspot';
  else if (highFrac >= 0.15 && midFrac < 0.20) sessionType = 'gestructureerde intervals';
  else sessionType = 'variabel';
  const polarizationIndex = timeMid > 0 ? Math.round((timeLow + timeHigh) / timeMid * 100) / 100 : null;
  return {
    sessionType, basis: 'hr',
    boutCount: 0, boutDurationCV: null,
    polarizationIndex,
    dominantBinFraction: Math.round(Math.max(lowFrac, midFrac, highFrac) * 100) / 100,
    hrZoneBreakdown: { lowPct: Math.round(lowFrac * 100), midPct: Math.round(midFrac * 100), highPct: Math.round(highFrac * 100) }
  };
}

function classifySession(powerTimeline, ftp) {
  if (!powerTimeline || powerTimeline.length < 60 || !ftp) {
    return { sessionType: 'onbekend', boutCount: 0, boutDurationCV: null, polarizationIndex: null, dominantBinFraction: null };
  }

  // Stap 1: 30-seconden voortschrijdend gemiddelde
  const WIN = 30;
  const smoothed = powerTimeline.map((p, i) => {
    let sum = 0, cnt = 0, j = i;
    while (j >= 0 && p.t - powerTimeline[j].t < WIN) { sum += powerTimeline[j].w; cnt++; j--; }
    return { t: p.t, w: cnt ? sum / cnt : p.w };
  });

  // Stap 2: Bout detection op 88% FTP (sweetspot/drempel threshold)
  const workThreshold = ftp * 0.88;
  const MIN_BOUT = 20;    // seconden
  const GAP_MERGE = 10;   // seconden

  const runs = [];
  let inWork = false, startT = 0;
  for (let i = 0; i < smoothed.length; i++) {
    const above = smoothed[i].w >= workThreshold;
    if (above && !inWork)  { inWork = true; startT = smoothed[i].t; }
    if (!above && inWork)  { inWork = false; runs.push({ start: startT, end: smoothed[i].t, dur: smoothed[i].t - startT }); }
  }
  if (inWork) runs.push({ start: startT, end: smoothed[smoothed.length-1].t, dur: smoothed[smoothed.length-1].t - startT });

  // Gap merge
  const merged = [];
  for (const r of runs) {
    if (merged.length && r.start - merged[merged.length-1].end <= GAP_MERGE) {
      merged[merged.length-1].end = r.end;
      merged[merged.length-1].dur = merged[merged.length-1].end - merged[merged.length-1].start;
    } else {
      merged.push({ ...r });
    }
  }

  // Filter korte bouts
  const bouts = merged.filter(b => b.dur >= MIN_BOUT);
  const boutCount = bouts.length;

  // Bout duration CV (standaardafwijking / gemiddelde)
  let boutDurationCV = null;
  if (boutCount >= 2) {
    const mean = bouts.reduce((s, b) => s + b.dur, 0) / boutCount;
    const sd = Math.sqrt(bouts.reduce((s, b) => s + Math.pow(b.dur - mean, 2), 0) / boutCount);
    boutDurationCV = mean > 0 ? Math.round(sd / mean * 100) / 100 : null;
  }

  // Stap 3: Power distribution — polarization index
  // Bins: laag < 65% FTP, middenveld 75-88% FTP, hoog > 90% FTP
  let timeLow = 0, timeMid = 0, timeHigh = 0, timeTotal = 0;
  const binCounts = {};
  for (const p of powerTimeline) {
    if (p.w <= 0) continue;
    const pct = p.w / ftp;
    timeTotal++;
    if (pct < 0.65) timeLow++;
    else if (pct >= 0.75 && pct < 0.88) timeMid++;
    else if (pct >= 0.90) timeHigh++;
    const bin = Math.floor(pct * 20);  // 5% brede bins
    binCounts[bin] = (binCounts[bin] || 0) + 1;
  }
  const polarizationIndex = timeMid > 0
    ? Math.round((timeLow + timeHigh) / timeMid * 100) / 100
    : null;

  // Dominant bin fraction
  const maxBin = timeTotal > 0 ? Math.max(...Object.values(binCounts)) / timeTotal : 0;
  const dominantBinFraction = Math.round(maxBin * 100) / 100;

  // Stap 4: Classificatie
  const IF = powerTimeline.reduce((s, p) => s + Math.pow(p.w, 4), 0);  // proxy via NP
  let sessionType;
  if (boutCount >= 3 && boutDurationCV !== null && boutDurationCV < 0.40) {
    sessionType = 'gestructureerde intervals';
  } else if (boutCount >= 3 && boutDurationCV !== null && boutDurationCV >= 0.40) {
    sessionType = 'ongestructureerd of groepsrit';
  } else if (boutCount <= 1 && dominantBinFraction >= 0.50) {
    sessionType = 'steady endurance';
  } else if (boutCount === 1 || (boutCount === 2 && dominantBinFraction >= 0.40)) {
    sessionType = 'tempo of sweetspot';
  } else if (polarizationIndex !== null && polarizationIndex > 2.0) {
    sessionType = 'polarized';
  } else {
    sessionType = 'variabel';
  }

  return { sessionType, boutCount, boutDurationCV, polarizationIndex, dominantBinFraction };
}

// ────────────────────────────────────────────────────────────────────────────
// SPIER-VOLUME VERDELING — op basis van Hevy exercise templates
// ────────────────────────────────────────────────────────────────────────────
const WORKING_SET_TYPES = new Set(['normal', 'dropset', 'failure']);

function computeWorkoutMuscleVolume(workout, templatesById) {
  const distribution = {};
  const byMuscle     = {};
  const unmapped     = [];
  let   totalWorkingSets = 0;

  for (const ex of (workout.exercises || [])) {
    const templateId = ex.exercise_template_id;
    const template   = templateId ? templatesById[templateId] : null;

    const workingSets = (ex.sets || []).filter(s => WORKING_SET_TYPES.has(s.type));
    const setCount    = workingSets.length;
    if (setCount === 0) continue;

    if (!template) {
      const label = ex.title || templateId || 'unknown';
      if (!unmapped.includes(label)) unmapped.push(label);
      continue;
    }

    totalWorkingSets += setCount;

    const primary   = template.primary;
    const secondary = Array.isArray(template.secondary) ? template.secondary : [];
    const label     = ex.title || templateId;

    if (primary) {
      const contrib = PRIMARY_WEIGHT * setCount;
      distribution[primary] = (distribution[primary] || 0) + contrib;
      if (!byMuscle[primary]) byMuscle[primary] = [];
      byMuscle[primary].push({ exercise: label, role: 'primary', workingSets: setCount, contribution: contrib });
    }

    for (const sec of secondary) {
      const contrib = SECONDARY_WEIGHT * setCount;
      distribution[sec] = (distribution[sec] || 0) + contrib;
      if (!byMuscle[sec]) byMuscle[sec] = [];
      byMuscle[sec].push({ exercise: label, role: 'secondary', workingSets: setCount, contribution: contrib });
    }
  }

  return { distribution, byMuscle, unmapped, totalWorkingSets };
}

// ────────────────────────────────────────────────────────────────────────────
// KRACHTVOLUME PER SPIERGROEP — werksets van de lopende week
// ────────────────────────────────────────────────────────────────────────────
// Volume als aantal werksets per spiergroep, op de Hevy-spier van het
// oefeningstemplate (niet op naam): primair telt 1, secundair 0,5, zoals
// computeWorkoutMuscleVolume. Warming-ups tellen niet. Telt een oefening via
// primaire én secundaire spier in dezelfde regio, dan geldt het hoogste gewicht.
const MUSCLE_REGIONS = Object.freeze([
  Object.freeze({ key: 'chest',     label: 'Borst',     muscles: ['chest'] }),
  Object.freeze({ key: 'back',      label: 'Rug',       muscles: ['lats', 'upper_back', 'lower_back', 'traps'] }),
  Object.freeze({ key: 'shoulders', label: 'Schouders', muscles: ['shoulders'] }),
  Object.freeze({ key: 'arms',      label: 'Armen',     muscles: ['biceps', 'triceps', 'forearms'] }),
  Object.freeze({ key: 'legs',      label: 'Benen',     muscles: ['quadriceps', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors'] }),
  Object.freeze({ key: 'core',      label: 'Core',      muscles: ['abdominals', 'obliques'] }),
]);

function _amsterdamDate(msOrIso) {
  const d = new Date(msOrIso);
  if (isNaN(d)) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: LEGS_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

// Telt de werksets van één workout op in acc (per regio sets en oefeningen).
function _addWorkoutRegions(acc, unmapped, workout, templatesById, regionOf) {
  for (const ex of (workout.exercises || [])) {
    const setCount = (ex.sets || []).filter(st => WORKING_SET_TYPES.has(st.type)).length;
    if (!setCount) continue;
    const tpl = templatesById[ex.exercise_template_id];
    const title = ex.title || tpl?.title || 'Oefening';
    if (!tpl) { if (!unmapped.includes(title)) unmapped.push(title); continue; }
    const weightByRegion = {};
    const put = (m, wgt) => { const r = regionOf[m]; if (r) weightByRegion[r] = Math.max(weightByRegion[r] || 0, wgt); };
    put(tpl.primary, PRIMARY_WEIGHT);
    (Array.isArray(tpl.secondary) ? tpl.secondary : []).forEach(m => put(m, SECONDARY_WEIGHT));
    for (const [r, wgt] of Object.entries(weightByRegion)) {
      acc[r].sets += setCount * wgt;
      const e = acc[r].exercises[title] || (acc[r].exercises[title] = { title, workingSets: 0, contribution: 0, role: wgt === PRIMARY_WEIGHT ? 'primary' : 'secondary' });
      e.workingSets += setCount;
      e.contribution += setCount * wgt;
      if (wgt === PRIMARY_WEIGHT) e.role = 'primary';
    }
  }
}

function _muscleRegionVolume(workouts, templatesById) {
  const regionOf = {};
  MUSCLE_REGIONS.forEach(r => r.muscles.forEach(m => { regionOf[m] = r.key; }));
  const acc = Object.fromEntries(MUSCLE_REGIONS.map(r => [r.key, { sets: 0, exercises: {} }]));
  const unmapped = [];
  for (const w of workouts) _addWorkoutRegions(acc, unmapped, w, templatesById || {}, regionOf);
  return {
    unmapped,
    regions: MUSCLE_REGIONS.map(r => ({
      key: r.key, label: r.label, sets: acc[r.key].sets,
      exercises: Object.values(acc[r.key].exercises).sort((a, b) => b.contribution - a.contribution),
    })),
  };
}

function weeklyMuscleRegionVolume(workouts, templatesById = {}, nowMs = Date.now()) {
  const today = _amsterdamDate(nowMs);
  const t = new Date(today + 'T12:00:00Z');
  const monday = new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
  const inWeek = (workouts || []).filter(w => {
    const day = _amsterdamDate(w.start_time);
    return day && day >= monday && day <= today;
  });
  // Werksets per Hevy-spier (computeWorkoutMuscleVolume opgeteld) voor de
  // spierkaart op Vandaag; regio's hierboven blijven de telling voor de balken.
  const muscles = {};
  for (const w of inWeek) {
    for (const [m, v] of Object.entries(computeWorkoutMuscleVolume(w, templatesById || {}).distribution)) muscles[m] = (muscles[m] || 0) + v;
  }
  return { weekStart: monday, sessions: inWeek.length, muscles, ..._muscleRegionVolume(inWeek, templatesById) };
}

// Werksets per spiergroep per week over een periode (coachtool haal_krachtvolume).
// Zelfde telling als weeklyMuscleRegionVolume; weken beginnen op maandag, datum
// van de workout in Europe/Amsterdam. Weken zonder krachtsessie staan erin met
// 0 sets, zodat een gat zichtbaar is. Canon "Weekvolume per spiergroep en
// progressie per sessie": richtwaarde MUSCLE_SETS_WEEK_TARGET.
function muscleRegionVolumeByWeek(workouts, templatesById = {}, fromISO, toISO) {
  const mondayOf = iso => { const t = new Date(iso + 'T12:00:00Z'); return _addDaysISO(iso, -((t.getUTCDay() + 6) % 7)); };
  const weeks = [];
  for (let m = mondayOf(fromISO); m <= toISO; m = _addDaysISO(m, 7)) weeks.push(m);
  const unmapped = [];
  const rows = weeks.map(weekStart => {
    const weekEnd = _addDaysISO(weekStart, 6);
    const inWeek = (workouts || []).filter(w => {
      const day = _amsterdamDate(w.start_time);
      return day && day >= weekStart && day <= weekEnd && day >= fromISO && day <= toISO;
    });
    const vol = _muscleRegionVolume(inWeek, templatesById);
    vol.unmapped.forEach(u => { if (!unmapped.includes(u)) unmapped.push(u); });
    return {
      weekStart, sessions: inWeek.length,
      regions: Object.fromEntries(vol.regions.map(r => [r.key, Math.round(r.sets * 10) / 10])),
    };
  });
  return { target: MUSCLE_SETS_WEEK_TARGET, regions: MUSCLE_REGIONS.map(r => ({ key: r.key, label: r.label })), weeks: rows, unmapped };
}

// e1RM-verandering tussen twee waarden (coachtool haal_e1rm_trend). Canon
// "e1RM en krachtprogressie": een verschil kleiner dan 4,2% van de beginwaarde
// valt binnen de test-hertestvariatie.
function e1rmChange(fromKg, toKg) {
  const a = Number(fromKg), b = Number(toKg);
  if (!(a > 0) || !(b > 0)) return null;
  return {
    diffKg: Math.round((b - a) * 10) / 10,
    diffPct: Math.round((b - a) / a * 1000) / 10,
    withinNoise: Math.abs(b - a) < a * E1RM_NOISE_FRACTION,
  };
}

// Zelfde telling voor één workout (workoutdetailpagina).
function workoutMuscleRegionVolume(workout, templatesById = {}) {
  return _muscleRegionVolume(workout ? [workout] : [], templatesById);
}

// ────────────────────────────────────────────────────────────────────────────
// COACHKAART KRACHTWORKOUT — vorige keer, week, planning, advies
// ────────────────────────────────────────────────────────────────────────────
// Canon "Weekvolume per spiergroep en progressie per sessie": richtwaarde 10
// werksets per spiergroep per week (fractioneel geteld, primair 1, secundair
// 0,5), e1RM-verschil kleiner dan de test-hertest-CV van 4,2% is meetruis,
// drie keer dezelfde topset is stilstand, en progressie per sessie loopt via
// één herhaling meer of, vanaf 12 herhalingen, de kleinste gewichtsstap.
// canon:KRA-02 canon:KRA-07 canon:KRA-10
const { MUSCLE_SETS_WEEK_TARGET, E1RM_NOISE_FRACTION, STALL_SESSIONS, REP_CEILING_FOR_LOAD_STEP, LOAD_STEP_KG } = CANON;
const PLAN_LOOKAHEAD_DAYS = 7;

function _loadStep(weight) { return weight >= LOAD_STEP_KG.heavyFromKg ? LOAD_STEP_KG.heavy : LOAD_STEP_KG.light; }

// Beste werkset van een oefening op e1RM (Epley, zelfde als computeWorkoutStrengthSummary).
function _topSet(ex) {
  let best = null;
  for (const s of (ex?.sets || [])) {
    if (!WORKING_SET_TYPES.has(s.type || s.set_type || 'normal')) continue;
    const w = s.weight_kg || 0, r = s.reps || 0;
    if (!(w > 0 && r > 0)) continue;
    const e1rm = w * (1 + r / 30);
    if (!best || e1rm > best.e1rm) best = { weight: w, reps: r, rpe: s.rpe ?? null, e1rm };
  }
  return best ? { ...best, e1rm: Math.round(best.e1rm * 10) / 10 } : null;
}

const _exKey = ex => ex?.exercise_template_id || String(ex?.title || '').toLowerCase();
const _sameRoutine = (a, b) => (a.routine_id && b.routine_id)
  ? a.routine_id === b.routine_id
  : String(a.title || '').trim().toLowerCase() === String(b.title || '').trim().toLowerCase();

function workoutCoachContext(workout, allWorkouts = [], templatesById = {}, { weekPlan = {}, nowMs = Date.now() } = {}) {
  if (!workout) return null;
  const startMs = Date.parse(workout.start_time);
  const earlier = (allWorkouts || [])
    .filter(w => w && Date.parse(w.start_time) < startMs)
    .sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time));
  const sameRoutine = earlier.filter(w => _sameRoutine(w, workout));
  const prev = sameRoutine[sameRoutine.length - 1] || null;

  // 1. Per oefening tegen de vorige keer dezelfde routine.
  const exercises = [];
  for (const ex of (workout.exercises || [])) {
    const cur = _topSet(ex);
    if (!cur) continue;
    const key = _exKey(ex);
    const prevEx = prev ? (prev.exercises || []).find(e => _exKey(e) === key) : null;
    const before = prevEx ? _topSet(prevEx) : null;
    let allTimeBest = 0, history = 0;
    for (const w of earlier) for (const e of (w.exercises || [])) {
      if (_exKey(e) !== key) continue;
      const t = _topSet(e);
      if (t) { history++; if (t.e1rm > allTimeBest) allTimeBest = t.e1rm; }
    }
    // Zelfde topset (gewicht en herhalingen) in opeenvolgende sessies van deze routine, deze meegeteld.
    let sameTopSet = 1;
    for (let i = sameRoutine.length - 1; i >= 0; i--) {
      const e = (sameRoutine[i].exercises || []).find(x => _exKey(x) === key);
      const t = e ? _topSet(e) : null;
      if (!t || t.weight !== cur.weight || t.reps !== cur.reps) break;
      sameTopSet++;
    }
    const delta = before ? Math.round((cur.e1rm - before.e1rm) * 10) / 10 : null;
    exercises.push({
      name: ex.title, top: cur, previous: before,
      e1rmDelta: delta,
      status: !before ? 'nieuw' : delta > 0 ? 'omhoog' : delta < 0 ? 'omlaag' : 'gelijk',
      withinNoise: before ? Math.abs(cur.e1rm - before.e1rm) < before.e1rm * E1RM_NOISE_FRACTION : null,
      pr: history > 0 && cur.e1rm > allTimeBest,
      sameTopSet, stalled: sameTopSet >= STALL_SESSIONS,
    });
  }

  // 2. Werksets per spiergroep in de week van deze workout, tot en met deze workout.
  const day = _amsterdamDate(workout.start_time);
  let week = null;
  if (day) {
    const t = new Date(day + 'T12:00:00Z');
    const monday = new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
    const inWeek = [...earlier, workout].filter(w => { const d = _amsterdamDate(w.start_time); return d && d >= monday && d <= day; });
    const session = _muscleRegionVolume([workout], templatesById);
    const vol = _muscleRegionVolume(inWeek, templatesById);
    week = {
      weekStart: monday, sessions: inWeek.length, target: MUSCLE_SETS_WEEK_TARGET,
      regions: vol.regions.map((r, i) => ({
        key: r.key, label: r.label, sets: r.sets, sessionSets: session.regions[i].sets,
        remaining: Math.max(0, MUSCLE_SETS_WEEK_TARGET - r.sets),
      })),
    };
  }

  // 3. Volgende geplande krachtsessie binnen een week na deze workout.
  let nextStrength = null;
  const wallStart = _localWallMs(workout.start_time);
  if (day && wallStart != null && nowMs - startMs < PLAN_LOOKAHEAD_DAYS * 86400000) {
    const cands = [];
    for (const [date, sessions] of Object.entries(weekPlan || {})) {
      if (!Array.isArray(sessions) || date <= day) continue;
      for (const s of sessions) {
        if (!_isStrengthLike(s) || s.missed) continue;
        const atMs = _wallMsForDate(date, sessionTime(s));
        const hoursAfter = Math.round((atMs - wallStart) / HOUR_MS);
        if (hoursAfter > PLAN_LOOKAHEAD_DAYS * 24) continue;
        const title = s.title || s.split || 'Krachtsessie';
        const same = (s.hevyRoutineId && workout.routine_id) ? s.hevyRoutineId === workout.routine_id
          : _hevyName(s.hevyTitle || title) === _hevyName(workout.title);
        cands.push({ date, title, hoursAfter, sameRoutine: same });
      }
    }
    cands.sort((a, b) => a.hoursAfter - b.hoursAfter);
    nextStrength = cands[0] || null;
  }

  // 4. Eén advies voor de volgende keer: stilstand eerst, dan de oefening met de meeste herhalingen.
  let advice = null;
  const withLoad = exercises.filter(e => e.top.weight > 0);
  const pick = withLoad.find(e => e.stalled)
    || withLoad.filter(e => e.top.reps >= REP_CEILING_FOR_LOAD_STEP).sort((a, b) => b.top.reps - a.top.reps)[0]
    || withLoad[0];
  if (pick) {
    const t = pick.top;
    if (t.reps >= REP_CEILING_FOR_LOAD_STEP) {
      const step = _loadStep(t.weight);
      advice = { exercise: pick.name, kind: 'load', reason: pick.stalled ? 'stilstand' : 'herhalingen',
        weight: t.weight, reps: t.reps, targetWeight: Math.round((t.weight + step) * 10) / 10, targetReps: null, sameTopSet: pick.sameTopSet };
    } else {
      advice = { exercise: pick.name, kind: 'reps', reason: pick.stalled ? 'stilstand' : 'progressie',
        weight: t.weight, reps: t.reps, targetWeight: t.weight, targetReps: t.reps + 1, sameTopSet: pick.sameTopSet };
    }
  }

  // 5. RPE 10 op elke werkset: vraag of dat klopt, oordeel er niet over.
  const work = (workout.exercises || []).flatMap(ex => (ex.sets || []).filter(s => WORKING_SET_TYPES.has(s.type || s.set_type || 'normal')));
  const allRpe10 = work.length > 0 && work.every(s => s.rpe != null && s.rpe >= 10);

  return {
    previous: prev ? { date: _amsterdamDate(prev.start_time), title: prev.title || null } : null,
    exercises, week, nextStrength, advice, allRpe10,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// HARDLOPEN — grade-adjustment en NGP (Minetti 2002)
// ────────────────────────────────────────────────────────────────────────────

// Energiekost C(i) in J/kg/m via Minetti 2002 5e-graads polynoom.
// gradeFraction is de gradiënt als fractie (grade_smooth% / 100).
function gradeAdjustFactor(gradeFraction) {
  const i = Math.max(-0.45, Math.min(0.45, gradeFraction));
  const C = 155.4 * i**5 - 30.4 * i**4 - 43.3 * i**3 + 46.3 * i**2 + 19.5 * i + 3.6;
  return C / 3.6; // C(0) = 3.6
}

// Normalised Graded Pace — analogie aan Coggan NP maar voor hardlopen.
// samples: array van {t, v, g} op ~1s resolutie (t = cumulatieve seconden,
// v = m/s, g = gradiënt als fractie). Stilstand (v <= 0.5) wordt genegeerd.
function computeNGP(samples) {
  const n = samples.length;
  if (n < 30) return { ngpSpeed: null, ngpPaceSecPerKm: null, gapTimeline: [] };

  const vAdj = samples.map(s => s.v * gradeAdjustFactor(s.g));

  // 30s voortschrijdend gemiddelde via sliding window op tijdbasis
  const smoothed = new Array(n);
  let windowSum = 0, windowStart = 0;
  for (let i = 0; i < n; i++) {
    windowSum += vAdj[i];
    while (samples[i].t - samples[windowStart].t >= 30) {
      windowSum -= vAdj[windowStart];
      windowStart++;
    }
    smoothed[i] = windowSum / (i - windowStart + 1);
  }

  // 4e macht, gemiddelde, 4e wortel — alleen bewegende samples
  let sumFourth = 0, cntMoving = 0;
  for (let i = 0; i < n; i++) {
    if (samples[i].v <= 0.5) continue;
    sumFourth += smoothed[i] ** 4;
    cntMoving++;
  }

  if (cntMoving === 0) return { ngpSpeed: null, ngpPaceSecPerKm: null, gapTimeline: [] };

  const ngpSpeed = sumFourth === 0 ? 0 : (sumFourth / cntMoving) ** 0.25;
  const ngpPaceSecPerKm = ngpSpeed > 0 ? 1000 / ngpSpeed : null;

  // gapTimeline: grade-adjusted pace per 5s venster in sec/km
  const gapBuckets = {};
  for (let i = 0; i < n; i++) {
    if (samples[i].v <= 0.5) continue;
    const ws = Math.floor(samples[i].t / 5) * 5;
    if (!gapBuckets[ws]) gapBuckets[ws] = { sum: 0, cnt: 0 };
    gapBuckets[ws].sum += vAdj[i];
    gapBuckets[ws].cnt++;
  }
  const gapTimeline = Object.keys(gapBuckets)
    .map(Number).sort((a, b) => a - b)
    .map(ws => {
      const avg = gapBuckets[ws].sum / gapBuckets[ws].cnt;
      return { t: ws, pace: avg > 0 ? Math.round(1000 / avg) : null };
    })
    .filter(p => p.pace !== null);

  return { ngpSpeed, ngpPaceSecPerKm, gapTimeline };
}

// ────────────────────────────────────────────────────────────────────────────
// HARDLOOP-LOAD — rTSS (bij drempeltempo) of hrTSS/TRIMP-fallback. canon:LOP-01
// ────────────────────────────────────────────────────────────────────────────
const { RUN_TRIMP_FACTOR, RUN_FALLBACK_LOAD_PER_HOUR, RUN_DECOUPLING_GOOD, RUN_DECOUPLING_MIN_S } = CANON;
function computeRunningLoad(durationSec, ngpSpeed, activity, settings) {
  const lthr  = lthrFor(settings, 'run');
  const hrMax = settings?.hrMax || DEFAULT_HR_MAX;

  if (settings?.thresholdPace && ngpSpeed > 0) {
    const ftpSpeed = 1000 / settings.thresholdPace; // m/s
    const IF  = ngpSpeed / ftpSpeed;
    const rTSS = IF * IF * (durationSec / 3600) * 100;
    return { load: Math.min(Math.round(rTSS), 400), source: 'rtss', IF: Math.round(IF * 100) / 100 };
  }

  if (lthr && activity.average_heartrate) {
    const hrTss = computeHrTSS(activity, lthr);
    if (hrTss !== null) return { load: Math.min(hrTss, 400), source: 'hr', IF: null };
  }

  const durH = durationSec / 3600;
  if (activity.average_heartrate) {
    const hrR  = (activity.average_heartrate - 60) / (hrMax - 60);
    const trimp = durH * 60 * hrR * (0.64 * Math.exp(1.92 * hrR));
    return { load: Math.min(Math.round(trimp * RUN_TRIMP_FACTOR), 400), source: 'fallback', IF: null };
  }

  return { load: Math.round(durH * RUN_FALLBACK_LOAD_PER_HOUR * RUN_TRIMP_FACTOR), source: 'fallback', IF: null };
}

// ────────────────────────────────────────────────────────────────────────────
// HARDLOOP EF EN PACE:HR-KOPPELING
// ────────────────────────────────────────────────────────────────────────────
// EF = meter per minuut per hartslag
function computeRunningEF(ngpSpeed, avgHR) {
  if (!avgHR || !ngpSpeed) return null;
  return Math.round((ngpSpeed * 60) / avgHR * 100) / 100;
}

// Aerobe koppeling op basis van grade-adjusted snelheid vs hartslag. canon:LOP-10
// samples: [{t, v, g}] op 1s resolutie; hrSamples: HR-waarden per index.
function computeRunningDecoupling(samples, hrSamples) {
  if (!samples || !hrSamples || samples.length < 2) return null;
  const n = samples.length;
  const totalDuration = samples[n - 1].t - samples[0].t;
  if (totalDuration < RUN_DECOUPLING_MIN_S) return null;

  const halfTime = samples[0].t + totalDuration / 2;
  let sumVAdj1 = 0, sumHR1 = 0, cnt1 = 0;
  let sumVAdj2 = 0, sumHR2 = 0, cnt2 = 0;

  for (let i = 0; i < n; i++) {
    const hr = hrSamples[i];
    if (!hr || hr <= 0) continue;
    const vAdj = samples[i].v * gradeAdjustFactor(samples[i].g);
    if (samples[i].t < halfTime) {
      sumVAdj1 += vAdj; sumHR1 += hr; cnt1++;
    } else {
      sumVAdj2 += vAdj; sumHR2 += hr; cnt2++;
    }
  }

  if (cnt1 === 0 || cnt2 === 0 || sumHR1 === 0 || sumHR2 === 0) return null;

  const ef1 = (sumVAdj1 / cnt1) / (sumHR1 / cnt1);
  const ef2 = (sumVAdj2 / cnt2) / (sumHR2 / cnt2);
  const decoupling = (ef1 - ef2) / ef1;

  return {
    ef1: Math.round(ef1 * 10000) / 10000,
    ef2: Math.round(ef2 * 10000) / 10000,
    decoupling: Math.round(decoupling * 10000) / 10000,
    status: Math.abs(decoupling) < RUN_DECOUPLING_GOOD ? 'goed' : 'drift'
  };
}

// ────────────────────────────────────────────────────────────────────────────
// HARDLOOP HR-ZONEVERDELING — Friel (%LTHR) of %HRmax
// ────────────────────────────────────────────────────────────────────────────
// hrTimeline: [{t, hr}, ...] op 5s-resolutie (elk punt = 5 seconden)
function computeRunHrZones(hrTimeline, settings) {
  if (!hrTimeline || !hrTimeline.length) return null;

  const lthr  = lthrFor(settings, 'run');
  const hrMax = settings?.hrMax || DEFAULT_HR_MAX;

  let z1s = 0, z2s = 0, z3s = 0, z4s = 0, z5s = 0;

  for (const pt of hrTimeline) {
    const hr = pt.hr;
    if (!hr) continue;
    let zone;
    if (lthr) {
      const pct = hr / lthr;
      if      (pct < 0.85) zone = 1;
      else if (pct < 0.90) zone = 2;
      else if (pct < 0.95) zone = 3;
      else if (pct < 1.00) zone = 4;
      else                  zone = 5;
    } else {
      const pct = hr / hrMax;
      if      (pct < 0.68) zone = 1;
      else if (pct < 0.83) zone = 2;
      else if (pct < 0.90) zone = 3;   // zelfde %HRmax-grenzen als activityZoneClassification
      else if (pct < 0.95) zone = 4;
      else                  zone = 5;
    }
    if (zone === 1) z1s += 5;
    else if (zone === 2) z2s += 5;
    else if (zone === 3) z3s += 5;
    else if (zone === 4) z4s += 5;
    else                 z5s += 5;
  }

  const r = v => Math.round(v / 60 * 10) / 10;
  return {
    z1Min: r(z1s), z2Min: r(z2s), z3Min: r(z3s), z4Min: r(z4s), z5Min: r(z5s),
    basis: lthr ? 'lthr' : 'hrmax'
  };
}

// ────────────────────────────────────────────────────────────────────────────
// HARTSLAGZONES OP LTHR (fiets én loop) — Friel
// ────────────────────────────────────────────────────────────────────────────
// Canon: docs/PeakForm_Trainingstheorie.md, sectie "Hartslagzones op LTHR voor het fietsen".
// Bovengrenzen van zone 1..4 als fractie van LTHR; zone 5 is alles daarboven.
// Fiets: Friel 5a/5b/5c samengevoegd tot zone 5.
const HR_ZONE_LTHR_BOUNDS = {
  ride: [0.81, 0.90, 0.94, 1.00],
  run:  [0.85, 0.90, 0.95, 1.00],
};

// Bovengrenzen in bpm (afgerond), of null zonder LTHR.
function hrZoneBounds(lthr, sport = 'ride') {
  if (!(lthr > 0)) return null;
  const b = HR_ZONE_LTHR_BOUNDS[sport === 'run' ? 'run' : 'ride'];
  return b.map(f => Math.round(lthr * f));
}

// Zone 1..5 voor één hartslag, of null zonder LTHR/hartslag.
function hrZoneOf(hr, lthr, sport = 'ride') {
  if (!(hr > 0) || !(lthr > 0)) return null;
  const b = HR_ZONE_LTHR_BOUNDS[sport === 'run' ? 'run' : 'ride'];
  const pct = hr / lthr;
  for (let i = 0; i < b.length; i++) if (pct < b[i]) return i + 1;
  return 5;
}

// Fietshartslagzones. hrTimeline: [{t, hr}] op 5s-vensters. Zonder LTHR: null,
// bewust geen terugval op HRmax of een geschatte LTHR (zie canon).
function computeRideHrZones(hrTimeline, lthr) {
  if (!(lthr > 0) || !hrTimeline || !hrTimeline.length) return null;
  const sec = [0, 0, 0, 0, 0];
  for (const pt of hrTimeline) {
    const z = hrZoneOf(pt?.hr, lthr, 'ride');
    if (z) sec[z - 1] += 5;
  }
  if (!sec.some(v => v > 0)) return null;
  const r = v => Math.round(v / 60 * 10) / 10;
  return { z1Min: r(sec[0]), z2Min: r(sec[1]), z3Min: r(sec[2]), z4Min: r(sec[3]), z5Min: r(sec[4]), basis: 'lthr' };
}

// Canon: docs/PeakForm_Trainingstheorie.md, sectie "Trainingszones".
// Bovengrenzen van vermogenszone 1..4 als fractie van FTP (Coggan, vereenvoudigd
// tot vijf zones); zone 5 is alles daarboven. Zelfde grenzen als de zoneverdeling
// op de detailpagina (calcZoneBreakdown in server.js).
const POWER_ZONE_FTP_BOUNDS = [0.55, 0.75, 0.90, 1.05];

function powerZoneOf(watts, ftp) {
  if (!(watts >= 0) || !(ftp > 0)) return null;
  const pct = watts / ftp;
  for (let i = 0; i < POWER_ZONE_FTP_BOUNDS.length; i++) if (pct < POWER_ZONE_FTP_BOUNDS[i]) return i + 1;
  return 5;
}

// Routelijn per zone voor de tegel Laatste activiteit. gpsTrack: [{t, lat, lng}]
// op 5s-vensters; timeline: powerTimeline [{t, w}] of hrTimeline [{t, hr}].
// Elke GPS-positie krijgt de zone van het tijdgecentreerde gemiddelde over
// smoothSec seconden (weergavekeuze: zonder middeling wordt de lijn bij elke
// hartslagpiek of trapstop een losse kleurvlek). Opeenvolgende punten met dezelfde
// zone worden één segment; maxPoints begrenst de payload.
// Geeft { basis, segments: [{ zone, pts: [[lat, lng], ...] }] } of null.
function routeZoneTrack(gpsTrack, timeline, opts = {}) {
  const { basis, ftp, lthr, sport = 'ride', smoothSec = 30, maxPoints = 600 } = opts;
  if (!Array.isArray(gpsTrack) || gpsTrack.length < 2 || !Array.isArray(timeline) || !timeline.length) return null;
  const key = basis === 'power' ? 'w' : 'hr';
  const zoneOf = basis === 'power' ? v => powerZoneOf(v, ftp) : v => hrZoneOf(v, lthr, sport);
  if (basis === 'power' ? !(ftp > 0) : !(lthr > 0)) return null;
  const tl = timeline.filter(p => p && Number.isFinite(p.t) && Number.isFinite(p[key]) && (key === 'w' || p[key] > 0));
  if (!tl.length) return null;
  const half = smoothSec / 2;
  // Schuivend venster: lo/hi lopen mee omdat gpsTrack en timeline op t oplopen.
  let lo = 0, hi = 0, sum = 0;
  const step = Math.max(1, Math.ceil(gpsTrack.length / maxPoints));
  const segments = [];
  let cur = null, last = null;
  for (let i = 0; i < gpsTrack.length; i++) {
    const g = gpsTrack[i];
    if (!g || !Number.isFinite(g.lat) || !Number.isFinite(g.lng)) continue;
    while (hi < tl.length && tl[hi].t <= g.t + half) sum += tl[hi++][key];
    while (lo < hi && tl[lo].t < g.t - half) sum -= tl[lo++][key];
    const keep = i % step === 0 || i === gpsTrack.length - 1;
    const z = hi > lo ? zoneOf(sum / (hi - lo)) : null;
    if (!z) continue;
    if (!keep && cur && cur.zone === z) continue;
    const pt = [g.lat, g.lng];
    if (!cur || cur.zone !== z) {
      cur = { zone: z, pts: last ? [last] : [] };
      segments.push(cur);
    }
    cur.pts.push(pt);
    last = pt;
  }
  const out = segments.filter(s => s.pts.length >= 2);
  return out.length ? { basis, segments: out } : null;
}

// ────────────────────────────────────────────────────────────────────────────
// INTERVALLEN EN SPLITS
// ────────────────────────────────────────────────────────────────────────────
// Tijdgewogen gemiddelde en maximum van key over [start, end). Werkt op zowel
// vaste 5s-vensters als adaptief gesamplede reeksen: elk punt weegt tot het volgende.
function _rangeStats(timeline, key, start, end) {
  if (!timeline || !timeline.length) return null;
  let sum = 0, w = 0, max = null;
  for (let i = 0; i < timeline.length; i++) {
    const p = timeline[i];
    if (p.t < start) continue;
    if (p.t >= end) break;
    const v = p[key];
    if (v == null || !Number.isFinite(v)) continue;
    const next = i + 1 < timeline.length ? Math.min(timeline[i + 1].t, end) : end;
    const dt = Math.max(1, next - p.t);
    sum += v * dt; w += dt;
    if (max == null || v > max) max = v;
  }
  return w > 0 ? { avg: sum / w, max } : null;
}

function _valueAt(timeline, key, t) {
  if (!timeline || !timeline.length) return null;
  let best = null;
  for (const p of timeline) { if (p.t > t) break; best = p; }
  return best ? best[key] : timeline[0][key];
}

function _boutsAbove(series, threshold, { win, minBout, gapMerge }) {
  const smoothed = series.map((p, i) => {
    let sum = 0, cnt = 0, j = i;
    while (j >= 0 && p.t - series[j].t < win) { sum += series[j].v; cnt++; j--; }
    return { t: p.t, v: cnt ? sum / cnt : p.v };
  });
  const runs = [];
  let inWork = false, startT = 0;
  for (const p of smoothed) {
    const above = p.v >= threshold;
    if (above && !inWork) { inWork = true; startT = p.t; }
    if (!above && inWork) { inWork = false; runs.push({ start: startT, end: p.t }); }
  }
  if (inWork) runs.push({ start: startT, end: smoothed[smoothed.length - 1].t });
  const merged = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && r.start - last.end <= gapMerge) last.end = r.end;
    else merged.push({ ...r });
  }
  return merged.filter(b => b.end - b.start >= minBout);
}

function _segmentStats(seg, tl, { ftp, lthr }) {
  const r0 = v => (v == null ? null : Math.round(v));
  const r1 = v => (v == null ? null : Math.round(v * 10) / 10);
  const pw = _rangeStats(tl.powerTimeline, 'w', seg.start, seg.end);
  const hr = _rangeStats(tl.hrTimeline, 'hr', seg.start, seg.end);
  const sp = _rangeStats(tl.velocityTimeline, 'v', seg.start, seg.end);
  const cd = _rangeStats(tl.cadenceTimeline, 'c', seg.start, seg.end);
  const d0 = _valueAt(tl.distanceTimeline, 'd', seg.start);
  const d1 = _valueAt(tl.distanceTimeline, 'd', seg.end);
  const a0 = _valueAt(tl.altitudeTimeline, 'alt', seg.start);
  const a1 = _valueAt(tl.altitudeTimeline, 'alt', seg.end);
  const durS = Math.round(seg.end - seg.start);
  const distKm = d0 != null && d1 != null ? Math.round((d1 - d0) * 100) / 100 : null;
  return {
    start: Math.round(seg.start), end: Math.round(seg.end), durS,
    avgW: pw ? r0(pw.avg) : null, maxW: pw ? r0(pw.max) : null,
    pctFtp: pw && ftp ? Math.round(pw.avg / ftp * 100) : null,
    avgHR: hr ? r0(hr.avg) : null, maxHR: hr ? r0(hr.max) : null,
    pctLthr: hr && lthr ? Math.round(hr.avg / lthr * 100) : null,
    avgKmh: sp ? r1(sp.avg) : (distKm && durS ? r1(distKm / durS * 3600) : null),
    avgCad: cd ? r0(cd.avg) : null,
    distKm,
    elevDelta: a0 != null && a1 != null ? Math.round(a1 - a0) : null,
  };
}

// Werkblokken uit de timelines.
// Canon: docs/PeakForm_Trainingstheorie.md, sectie "Hartslagzones op LTHR voor het fietsen".
// Met gemeten vermogen en FTP hangt de ondergrens af van de blokduur (WORK_BOUT_FLOOR):
// hoe korter het blok, hoe hoger het gemiddelde vermogen moet zijn. Zonder vermogen en
// met LTHR: >= 90% LTHR op 30s-gemiddelde, min. 120s, gaten <= 30s (hartslagvertraging).
// Retour { basis, thresholdLabel, bouts[] } of null als er niets te detecteren valt.
// planFloorW: laagste wattMin van de geplande werkblokken. Ligt 95% daarvan onder
// 88% FTP (tempo, sweetspot), dan wordt dat de ondergrens vanaf 3 minuten, zodat
// geplande tempoblokken niet buiten de tabel vallen.

// Ankers [duur in s, fractie FTP]; ertussen lineair op log(duur), zodat een blok niet
// door een paar seconden verschil in of uit de tabel springt. 121% bij 30 s is de
// ondergrens en kortste duur van Coggans anaerobe zone; 88% vanaf 3 min is de onderkant
// van sweetspot; 200% bij 5 s en 150% bij 10 s zijn een keuze (Coggan geeft voor sprints geen
// percentage).
const WORK_BOUT_FLOOR = [[5, 2.00], [10, 1.50], [30, 1.21], [180, 0.88]];
// Kandidaten op meerdere drempels: een lang blok vraagt een breed venster, een sprint
// een smal venster, anders smeert het gemiddelde hem uit.
const WORK_BOUT_LEVELS = [
  { frac: null, win: 30, gapMerge: 10 }, // de ondergrens voor lange blokken
  { frac: 0.95, win: 10, gapMerge: 5 },
  { frac: 1.06, win: 10, gapMerge: 5 },
  { frac: 1.21, win: 6, gapMerge: 4 },
  { frac: 1.50, win: 6, gapMerge: 4 },
];

function workBoutFloor(durS, longFrac = 0.88) {
  const a = WORK_BOUT_FLOOR.map(([d, f], i) => [d, i === WORK_BOUT_FLOOR.length - 1 ? longFrac : f]);
  if (durS < a[0][0]) return Infinity;
  for (let i = 1; i < a.length; i++) {
    const [d0, f0] = a[i - 1], [d1, f1] = a[i];
    if (durS < d1) return f0 + (f1 - f0) * Math.log(durS / d0) / Math.log(d1 / d0);
  }
  return longFrac;
}

// Aaneengesloten stukken boven de drempel op een gecentreerd gemiddelde. Een
// terugkijkend gemiddelde schuift start en eind naar achteren, waardoor het getoonde
// vermogen bij een ander stuk hoort. Een gat in de samples (pauze) breekt een blok af.
function _centeredRuns(series, threshold, win, gapMerge) {
  const MAX_GAP = 10, half = win / 2, runs = [];
  let lo = 0, hi = 0, sum = 0, cur = null;
  for (let i = 0; i < series.length; i++) {
    const p = series[i];
    while (hi < series.length && series[hi].t - p.t <= half) sum += series[hi++].v;
    while (p.t - series[lo].t > half) sum -= series[lo++].v;
    const next = i + 1 < series.length ? series[i + 1].t : p.t;
    const end = next - p.t > MAX_GAP ? p.t + 1 : next;
    if (sum / (hi - lo) >= threshold) {
      if (cur && p.t - cur.end <= gapMerge) cur.end = end;
      else { cur = { start: p.t, end }; runs.push(cur); }
    }
  }
  // Randen op het punt waar het vermogen zelf de drempel passeert: het venster begint
  // te vroeg te tellen bij een sprint en te laat bij een blok net boven de drempel.
  const idx = new Map(series.map((p, i) => [p.t, i]));
  const up = i => i >= 0 && i < series.length && series[i].v >= threshold;
  return runs.map(r => {
    let a = idx.get(r.start), b = a;
    while (b + 1 < series.length && series[b + 1].t < r.end) b++;
    const a0 = a, b0 = b;
    while (a < b && !up(a)) a++;
    while (b > a && !up(b)) b--;
    if (a === a0) while (up(a - 1) && series[a].t - series[a - 1].t <= MAX_GAP && series[a0].t - series[a - 1].t <= half) a--;
    if (b === b0) while (up(b + 1) && series[b + 1].t - series[b].t <= MAX_GAP && series[b + 1].t - series[b0].t <= half) b++;
    const next = series[b + 1]?.t;
    return { start: series[a].t, end: next == null ? series[b].t : next - series[b].t > MAX_GAP ? series[b].t + 1 : next };
  });
}

function _powerBouts(powerTimeline, ftp, longFrac) {
  const series = powerTimeline.map(p => ({ t: p.t, v: p.w }));
  const cands = [];
  for (const { frac, win, gapMerge } of WORK_BOUT_LEVELS) {
    for (const r of _centeredRuns(series, ftp * (frac ?? longFrac), win, gapMerge)) {
      const st = _rangeStats(powerTimeline, 'w', r.start, r.end);
      if (st && st.avg >= ftp * workBoutFloor(r.end - r.start, longFrac)) cands.push(r);
    }
  }
  // Langste blok eerst; een deelstuk van een al gekozen blok telt niet apart.
  cands.sort((a, b) => (b.end - b.start) - (a.end - a.start));
  const kept = [];
  for (const c of cands) if (!kept.some(k => c.start < k.end && c.end > k.start)) kept.push(c);
  return kept.sort((a, b) => a.start - b.start);
}

function detectWorkIntervals(tl, { ftp = null, lthr = null, powerMeasured = false, planFloorW = null } = {}) {
  let runs, basis, thresholdLabel;
  if (powerMeasured && ftp > 0 && tl?.powerTimeline?.length >= 12) {
    const planFrac = planFloorW > 0 ? planFloorW * 0.95 / ftp : Infinity;
    const longFrac = Math.min(0.88, planFrac);
    runs = _powerBouts(tl.powerTimeline, ftp, longFrac);
    basis = 'power';
const w = f => Math.round(ftp * f);
    thresholdLabel = `vanaf ${w(longFrac)} W bij 3 min of langer (${longFrac < 0.88 ? '95% van de plan-ondergrens' : '88% FTP'}), ${w(workBoutFloor(60, longFrac))} W bij 1 min, ${w(1.21)} W bij 30 s en ${w(1.5)} W bij 10 s`;
  } else if (lthr > 0 && tl?.hrTimeline?.length >= 12) {
    const threshold = lthr * 0.90;
    runs = _boutsAbove(tl.hrTimeline.map(p => ({ t: p.t, v: p.hr })), threshold, { win: 30, minBout: 120, gapMerge: 30 });
    basis = 'hr';
    thresholdLabel = `vanaf ${Math.round(threshold)} bpm (90% LTHR)`;
  }
  if (!runs) return null;
  const bouts = runs.map((b, i) => ({ n: i + 1, ..._segmentStats(b, tl, { ftp, lthr }) }));
  return { basis, thresholdLabel, bouts };
}

// Splits per vaste afstand uit distanceTimeline ([{t, d}], d in km).
// Een laatste deelstuk korter dan 30% van de splitlengte wordt niet getoond.
function computeDistanceSplits(tl, splitKm, { ftp = null, lthr = null } = {}) {
  const dt = tl?.distanceTimeline;
  if (!dt || dt.length < 2 || !(splitKm > 0)) return null;
  const total = dt[dt.length - 1].d;
  if (!(total >= splitKm)) return null;
  const splits = [];
  let target = splitKm, segStart = dt[0].t;
  for (const p of dt) {
    if (p.d >= target) {
      splits.push({ start: segStart, end: p.t });
      segStart = p.t;
      target += splitKm;
    }
  }
  const lastEnd = dt[dt.length - 1].t;
  const restKm = total - (target - splitKm);
  if (restKm >= splitKm * 0.3 && lastEnd > segStart) splits.push({ start: segStart, end: lastEnd });
  return {
    splitKm,
    splits: splits.map((s, i) => ({ n: i + 1, ..._segmentStats(s, tl, { ftp, lthr }) })),
  };
}

// Continue mean-max-curve (hoogste gemiddelde per duur) uit een tijdreeks [{t, <key>}],
// voor hartslag (5s-vensters) en vermogen (1s, of uitgedund bij lange ritten).
// De reeks wordt aaneengesloten behandeld, zoals computeMMPFull: elke sample telt
// voor één stap (mediaan van de t-verschillen), pauzes tellen niet mee. Duren
// liggen log-verdeeld van één stap tot de hele activiteit; per duur geeft de curve
// ook het piekvenster (tStart/tEnd, in s) zodat de UI het stuk in grafiek en kaart
// kan tonen zonder zelf te rekenen.
function computeMeanMaxCurve(timeline, key, { maxPoints = 160 } = {}) {
  if (!timeline || timeline.length < 2) return null;
  const n = timeline.length;
  const vals = timeline.map(p => (Number.isFinite(p?.[key]) ? p[key] : 0));
  const dts = [];
  for (let i = 1; i < n; i++) {
    const dt = timeline[i].t - timeline[i - 1].t;
    if (dt > 0) dts.push(dt);
  }
  if (!dts.length) return null;
  dts.sort((a, b) => a - b);
  const stepS = dts[Math.floor(dts.length / 2)];
  const pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + vals[i];
  const lens = new Set([1, n]);
  const lnN = Math.log(n);
  for (let j = 1; j < maxPoints; j++) lens.add(Math.max(1, Math.min(n, Math.round(Math.exp(j * lnN / (maxPoints - 1))))));
  const out = [];
  for (const len of [...lens].sort((a, b) => a - b)) {
    let best = -Infinity, bi = 0;
    for (let i = 0; i + len <= n; i++) {
      const sum = pre[i + len] - pre[i];
      if (sum > best) { best = sum; bi = i; }
    }
    const value = Math.round(best / len);
    if (!(value > 0)) continue;
    out.push({ dur: len * stepS, value, tStart: timeline[bi].t, tEnd: timeline[bi + len - 1].t + stepS });
  }
  return out.length >= 2 ? out : null;
}

// ────────────────────────────────────────────────────────────────────────────
// TREND T.O.V. DE EIGEN 30 DAGEN
// ────────────────────────────────────────────────────────────────────────────
// Canon: docs/PeakForm_Trainingstheorie.md, sectie "Efficiency factor als trend".
function _median(arr) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const _isRideType = t => t === 'Ride' || t === 'VirtualRide';
const _isRunType  = t => t === 'Run' || t === 'TrailRun';

function _rideEF(a) {
  if (a.powerSource !== 'measured') return null;
  if ((a.moving_time || 0) < 1800) return null;
  const np = a.weighted_average_watts || a.average_watts;
  if (!np || !a.average_heartrate) return null;
  return np / a.average_heartrate;
}
// Loop-EF uit samenvattingen: gemiddelde snelheid (m/min) per slag, zonder
// hellingcorrectie. Alleen voor de trendvergelijking, aan beide kanten dezelfde formule.
function _runEF(a) {
  if ((a.moving_time || 0) < 1200) return null;
  if (!a.average_speed || !a.average_heartrate) return null;
  return a.average_speed * 60 / a.average_heartrate;
}

function activityTrendContext(activity, activities, settings, { windowDays = 30, minN = 3 } = {}) {
  if (!activity?.start_date) return null;
  const isRide = _isRideType(activity.type), isRun = _isRunType(activity.type);
  if (!isRide && !isRun) return null;
  const sameKind = a => (isRide ? _isRideType(a.type) : _isRunType(a.type));
  const t0 = new Date(activity.start_date).getTime();
  const from = t0 - windowDays * 864e5;
  const prior = (activities || []).filter(a => {
    if (!a?.start_date || String(a.id) === String(activity.id) || !sameKind(a)) return false;
    const t = new Date(a.start_date).getTime();
    return t < t0 && t >= from;
  });
  const r2 = v => (v == null ? null : Math.round(v * 100) / 100);

  const efFn = isRide ? _rideEF : _runEF;
  const efVal = efFn(activity);
  const efPrior = prior.map(efFn).filter(v => v != null);
  const efMed = efPrior.length >= minN ? _median(efPrior) : null;
  const ef = efVal != null && efMed != null
    ? { value: r2(efVal), median: r2(efMed), n: efPrior.length, deltaPct: Math.round((efVal / efMed - 1) * 1000) / 10,
        basis: isRide ? 'np_hr' : 'speed_hr' }
    : null;

  const etlOf = a => computeETLForActivity(a, settings, _ftpOn(activities, settings, a)).etl;
  const loadVal = etlOf(activity);
  const loadPrior = prior.map(etlOf).filter(v => v > 0);
  const loadMed = loadPrior.length >= minN ? _median(loadPrior) : null;
  const load = loadMed != null
    ? { value: loadVal, median: Math.round(loadMed), n: loadPrior.length, deltaPct: Math.round((loadVal / loadMed - 1) * 1000) / 10 }
    : null;

  const durPrior = prior.map(a => a.moving_time || 0).filter(v => v > 0);
  const durMed = durPrior.length >= minN ? _median(durPrior) : null;
  const duration = durMed != null ? { valueS: activity.moving_time || 0, medianS: Math.round(durMed), n: durPrior.length } : null;

  const hrPrior = prior.map(a => a.average_heartrate).filter(v => v > 0);
  const hrMed = hrPrior.length >= minN ? _median(hrPrior) : null;
  const avgHR = hrMed != null && activity.average_heartrate
    ? { value: Math.round(activity.average_heartrate), median: Math.round(hrMed), n: hrPrior.length }
    : null;

  return { windowDays, ef, load, duration, avgHR };
}

// Duurbelasting van maandag t/m de dag van de activiteit (inclusief).
// enduranceDailyETL: { 'YYYY-MM-DD': etl } uit buildDailyETLSeries.
function weekLoadSoFar(enduranceDailyETL, activityDateIso, activities) {
  if (!activityDateIso) return null;
  const day = activityDateIso.split('T')[0];
  const d = new Date(day + 'T12:00:00Z');
  const dow = (d.getUTCDay() + 6) % 7; // maandag = 0
  const monday = new Date(d.getTime() - dow * 864e5).toISOString().split('T')[0];
  let etl = 0;
  for (const [k, v] of Object.entries(enduranceDailyETL || {})) {
    if (k >= monday && k <= day) etl += v || 0;
  }
  const sessions = (activities || []).filter(a => {
    const k = a?.start_date?.split('T')[0];
    return k && k >= monday && k <= day && (_isRideType(a.type) || _isRunType(a.type));
  }).length;
  return { from: monday, to: day, etl: Math.round(etl), sessions };
}

// Vorige en volgende activiteit van dezelfde soort (fiets of loop), op starttijd.
function adjacentActivities(activity, activities) {
  if (!activity?.start_date) return { prevId: null, nextId: null };
  const isRide = _isRideType(activity.type);
  const isRun = _isRunType(activity.type);
  const list = (activities || [])
    .filter(a => a?.start_date && (isRide ? _isRideType(a.type) : isRun ? _isRunType(a.type) : a.type === activity.type))
    .sort((a, b) => new Date(a.start_date) - new Date(b.start_date));
  const i = list.findIndex(a => String(a.id) === String(activity.id));
  if (i < 0) return { prevId: null, nextId: null };
  return {
    prevId: i > 0 ? String(list[i - 1].id) : null,
    nextId: i < list.length - 1 ? String(list[i + 1].id) : null,
  };
}

// ── Coachcontext activiteitdetail (AI-blok: vergelijking, plaatsing, advies) ──
// Vergelijkbare sessies: zelfde sport, ongeveer dezelfde duur en dezelfde
// intensiteitsband. De band volgt uit de belasting per uur, omgerekend naar een
// equivalente IF (TSS/u = IF² × 100, canon "Training Stress Score en FTP") en
// ingedeeld op de zonegrenzen uit canon "Trainingszones" (onder 56% herstel, tot
// 76% duur, tot 91% tempo en sweetspot, daarboven drempel en hoger). Die grenzen
// op de IF van een hele sessie toepassen, en de toleranties (30% duur, 90 dagen,
// drie sessies), zijn een eigen keuze voor vergelijkbaarheid, geen canonregel.
const SIMILAR_WINDOW_DAYS = 90;
const SIMILAR_MAX = 3;
const SIMILAR_DURATION_TOLERANCE = 0.3;
const INTENSITY_BANDS = Object.freeze([
  Object.freeze({ key: 'herstel', label: 'herstel', maxIF: 0.56 }),
  Object.freeze({ key: 'duur',    label: 'duur',    maxIF: 0.76 }),
  Object.freeze({ key: 'tempo',   label: 'tempo en sweetspot', maxIF: 0.91 }),
  Object.freeze({ key: 'drempel', label: 'drempel en hoger', maxIF: Infinity }),
]);

// FTP op de datum van de activiteit, zoals buildDailyETLSeries: anders wijkt
// de belasting op de detailpagina af van die in de vormcurve.
function _ftpOn(activities, settings, activity) {
  return ftpForDate(activities || [], settings, (activity?.start_date || '').split('T')[0]);
}

// ftp: FTP op de ritdatum; zonder waarde geldt de ingestelde FTP.
function _equivalentIF(activity, settings, ftp = null) {
  const durH = (activity?.moving_time || 0) / 3600;
  if (durH < 0.25) return null;
  const etl = computeETLForActivity(activity, settings, ftp).etl;
  if (!(etl > 0)) return null;
  return Math.sqrt(etl / durH / 100);
}
function intensityBand(activity, settings, ftp = null) {
  const ifEq = _equivalentIF(activity, settings, ftp);
  if (ifEq == null) return null;
  return INTENSITY_BANDS.find(b => ifEq < b.maxIF) || INTENSITY_BANDS[INTENSITY_BANDS.length - 1];
}

// canon:PER-27. Rol van een vaste fiets- of loopsessie uit de echte
// activiteiten van die sport op die weekdag. fixed: { isoWeekday (0 = maandag
// ... 6 = zondag), duration (min), modality ('cycling' standaard, of
// 'running') }. Telt activiteiten in de FIXED_ROLE_WINDOW_DAYS dagen vóór
// todayISO op die weekdag (lokale startdatum), van minstens
// FIXED_ROLE_MIN_DURATION_FRAC van de geplande duur, per dag de langste.
// Activiteiten met een belastingschatting op duur, suffer score of TRIMP
// (tssSource 'fallback') zeggen niets over intensiteit en tellen niet mee.
// IF per activiteit uit de belasting per uur (TSS/u = IF² × 100): bij fietsen
// met de FTP die op die dag gold, bij lopen uit rTSS of hrTSS. Mediane IF op
// of boven de hardgrens (FIXED_HARD_MIN_IF fiets, FIXED_HARD_MIN_IF_RUNNING
// loop) = hard, mediane duur vanaf FIXED_LONG_MIN_CYCLING of
// FIXED_LONG_MIN_RUNNING = lang. Minder dan FIXED_ROLE_MIN_RIDES activiteiten:
// enough false, de planner valt terug op zone en duur.
function deriveFixedSessionRole(fixed, activities, settings, todayISO) {
  if (!fixed || !Number.isInteger(fixed.isoWeekday) || !todayISO) return null;
  const running = fixed.modality === 'running';
  const isKind = running ? _isRunType : _isRideType;
  const hardMinIF = running ? CANON.FIXED_HARD_MIN_IF_RUNNING : CANON.FIXED_HARD_MIN_IF;
  const longMinMin = running ? CANON.FIXED_LONG_MIN_RUNNING : CANON.FIXED_LONG_MIN_CYCLING;
  const windowDays = CANON.FIXED_ROLE_WINDOW_DAYS;
  const minRides = CANON.FIXED_ROLE_MIN_RIDES;
  const minSec = (fixed.duration || 0) * 60 * CANON.FIXED_ROLE_MIN_DURATION_FRAC;
  const t0 = Date.parse(todayISO + 'T00:00:00Z');
  const from = new Date(t0 - windowDays * 864e5).toISOString().slice(0, 10);
  const byDate = {};
  for (const a of activities || []) {
    if (!isKind(a?.type)) continue;
    const d = String(a.start_date_local || a.start_date || '').slice(0, 10);
    if (!d || d < from || d >= todayISO) continue;
    if (((new Date(d + 'T00:00:00Z').getUTCDay()) + 6) % 7 !== fixed.isoWeekday) continue;
    if ((a.moving_time || 0) < minSec) continue;
    if (!byDate[d] || a.moving_time > byDate[d].moving_time) byDate[d] = a;
  }
  const ftpMemo = {};
  const rides = [];
  for (const [d, a] of Object.entries(byDate)) {
    const { etl, tssSource } = running
      ? computeETLForActivity(a, settings)
      : computeETLForActivity({ ...a, _unreliablePower: isUnreliablePower(d, settings) }, settings,
                              (ftpMemo[d] ??= ftpForDate(activities, settings, d)));
    if (tssSource === 'fallback' || !(etl > 0)) continue;
    const durH = a.moving_time / 3600;
    rides.push({ date: d, min: Math.round(a.moving_time / 60), tss: etl, IF: Math.sqrt(etl / durH / 100) });
  }
  rides.sort((x, y) => x.date.localeCompare(y.date));
  const median = xs => {
    const v = [...xs].sort((p, q) => p - q), m = Math.floor(v.length / 2);
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  };
  const base = { modality: running ? 'running' : 'cycling', rides: rides.length, minRides, windowDays,
                 dates: rides.map(r => r.date), hardMinIF, longMinMin };
  if (rides.length < minRides) return { enough: false, ...base };
  const medianIF = Math.round(median(rides.map(r => r.IF)) * 100) / 100;
  const medianMin = Math.round(median(rides.map(r => r.min)));
  return {
    enough: true, ...base,
    hard: medianIF >= hardMinIF,
    long: medianMin >= longMinMin,
    medianIF, medianMin, medianTSS: Math.round(median(rides.map(r => r.tss))),
  };
}
// Oude naam (alleen fietsen), blijft voor bestaande aanroepen.
const deriveFixedRideRole = (fixed, activities, settings, todayISO) =>
  deriveFixedSessionRole(fixed && { ...fixed, modality: 'cycling' }, activities, settings, todayISO);

// Werkblokken samengevat: aantal, totale werktijd en duurgewogen vermogen/hartslag.
function workBoutSummary(intervals) {
  const bouts = intervals?.bouts || [];
  if (!bouts.length) return null;
  const tot = bouts.reduce((s, b) => s + (b.durS || 0), 0);
  const wavg = key => {
    const xs = bouts.filter(b => b[key] != null && b.durS > 0);
    const d = xs.reduce((s, b) => s + b.durS, 0);
    return d > 0 ? Math.round(xs.reduce((s, b) => s + b[key] * b.durS, 0) / d) : null;
  };
  return { basis: intervals.basis, count: bouts.length, workMin: Math.round(tot / 60), avgW: wavg('avgW'), avgHR: wavg('avgHR') };
}

// De laatste (max. drie) vergelijkbare sessies vóór deze activiteit, met de
// verschillen ten opzichte van hun gemiddelde. boutsById: optionele
// werkblok-samenvattingen (workBoutSummary) per activiteit-id, uit de streamcache.
function similarActivities(activity, activities, settings, { boutsById = {}, currentBouts = null } = {}) {
  if (!activity?.start_date) return null;
  const isRide = _isRideType(activity.type), isRun = _isRunType(activity.type);
  if (!isRide && !isRun) return null;
  const ftpMemo = {};
  const ftpOn = a => (ftpMemo[(a.start_date || '').split('T')[0]] ??= _ftpOn(activities, settings, a));
  const band = intensityBand(activity, settings, ftpOn(activity));
  if (!band) return { band: null, sessions: [], delta: null };
  const t0 = new Date(activity.start_date).getTime();
  const dur = activity.moving_time || 0;
  const r2 = v => (v == null ? null : Math.round(v * 100) / 100);
  const sameKind = a => (isRide ? _isRideType(a.type) : _isRunType(a.type));
  const efFn = isRide ? _rideEF : _runEF;

  const sessions = (activities || [])
    .filter(a => {
      if (!a?.start_date || String(a.id) === String(activity.id) || !sameKind(a)) return false;
      const t = new Date(a.start_date).getTime();
      if (!(t < t0 && t >= t0 - SIMILAR_WINDOW_DAYS * 864e5)) return false;
      if (Math.abs((a.moving_time || 0) - dur) > dur * SIMILAR_DURATION_TOLERANCE) return false;
      return intensityBand(a, settings, ftpOn(a))?.key === band.key;
    })
    .sort((a, b) => new Date(b.start_date) - new Date(a.start_date))
    .slice(0, SIMILAR_MAX)
    .map(a => ({
      id: String(a.id), date: a.start_date.split('T')[0], name: a.name || null,
      durationMin: Math.round((a.moving_time || 0) / 60),
      ifEq: r2(_equivalentIF(a, settings, ftpOn(a))),
      ef: r2(efFn(a)),
      avgHR: a.average_heartrate ? Math.round(a.average_heartrate) : null,
      load: computeETLForActivity(a, settings, ftpOn(a)).etl,
      bouts: boutsById[String(a.id)] || null,
    }));
  if (!sessions.length) return { band: band.label, sessions, delta: null };

  const mean = xs => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);
  const efNow = efFn(activity);
  const efPrior = mean(sessions.map(s => s.ef).filter(v => v != null));
  const hrPrior = mean(sessions.map(s => s.avgHR).filter(v => v != null));
  const ifPrior = mean(sessions.map(s => s.ifEq).filter(v => v != null));
  const ifNow = _equivalentIF(activity, settings, ftpOn(activity));
  const lastWithBouts = sessions.find(s => s.bouts);
  const delta = {
    efPct: efNow != null && efPrior ? Math.round((efNow / efPrior - 1) * 1000) / 10 : null,
    avgHRBpm: activity.average_heartrate && hrPrior ? Math.round(activity.average_heartrate - hrPrior) : null,
    ifEq: ifNow != null && ifPrior != null ? r2(ifNow - ifPrior) : null,
    bouts: currentBouts && lastWithBouts && currentBouts.basis === lastWithBouts.bouts.basis ? {
      vs: lastWithBouts.date, basis: currentBouts.basis,
      countNow: currentBouts.count, countThen: lastWithBouts.bouts.count,
      workMinThen: lastWithBouts.bouts.workMin,
      avgWDelta: currentBouts.avgW != null && lastWithBouts.bouts.avgW != null ? currentBouts.avgW - lastWithBouts.bouts.avgW : null,
      avgHRDelta: currentBouts.avgHR != null && lastWithBouts.bouts.avgHR != null ? currentBouts.avgHR - lastWithBouts.bouts.avgHR : null,
    } : null,
  };
  return { band: band.label, sessions, delta };
}

// Plaatsing van een activiteit in het weekplan: geplande sessies in de twee
// dagen erna (met beendag-markering) en wat er van de geplande duurbelasting
// van die week resteert. Alleen voor activiteiten van de afgelopen week; voor
// oudere ritten zegt het huidige plan niets.
function activityPlacement(activity, weekPlan = {}, { enduranceDailyETL = {}, activities = [], legHistory = [], nowMs = Date.now() } = {}) {
  if (!activity?.start_date) return null;
  const t0 = new Date(activity.start_date).getTime();
  if (nowMs - t0 > PLAN_LOOKAHEAD_DAYS * 864e5) return { recent: false };
  const day = _amsterdamDate(activity.start_date) || activity.start_date.split('T')[0];
  const addDays = (iso, n) => new Date(new Date(iso + 'T12:00:00Z').getTime() + n * 864e5).toISOString().slice(0, 10);
  const end48 = addDays(day, 2);
  const t = new Date(day + 'T12:00:00Z');
  const monday = addDays(day, -((t.getUTCDay() + 6) % 7));
  const sunday = addDays(monday, 6);
  const isEndurance = s => s && (s.type === 'cycling' || s.type === 'running');
  const sid = String(activity.id);

  const next48 = [];
  let plannedWeek = 0, hasWeekPlan = false, remainingSessions = 0, remainingPlanned = 0;
  for (const [date, list] of Object.entries(weekPlan || {})) {
    if (!Array.isArray(list)) continue;
    for (const s of list) {
      if (!s || s.missed) continue;
      if (date >= monday && date <= sunday && isEndurance(s)) {
        hasWeekPlan = true;
        plannedWeek += Number(s.targetTSS) || 0;
      }
      if (String(s.matchedActivityId) === sid) continue;
      if (date > day && date <= sunday && isEndurance(s)) { remainingSessions++; remainingPlanned += Number(s.targetTSS) || 0; }
      if (date > day && date <= end48) {
        next48.push({
          date, dayOffset: date === addDays(day, 1) ? 1 : 2,
          type: s.type, title: s.title || s.split || null, timeOfDay: sessionTime(s),
          targetTSS: isEndurance(s) ? (Number(s.targetTSS) || null) : null,
          durationMin: Number(s.duration) || null, legs: isPlannedLegsSession(s, legHistory),
        });
      }
    }
  }
  next48.sort((a, b) => a.date.localeCompare(b.date) || String(a.timeOfDay || '').localeCompare(String(b.timeOfDay || '')));
  const done = weekLoadSoFar(enduranceDailyETL, activity.start_date, activities);
  return {
    recent: true, next48,
    week: hasWeekPlan ? {
      plannedTSS: Math.round(plannedWeek), doneTSS: done?.etl ?? null,
      remainingPlannedTSS: Math.round(remainingPlanned), remainingSessions,
    } : null,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// VANDAAG-COACHKAART (AI-blok): vorige keer dezelfde sessiesoort en plaatsing
// ────────────────────────────────────────────────────────────────────────────
// Rang van de werkzone; SS (sweetspot) ligt tussen Z3 en Z4.
const _KIND_RANK = { Z1: 1, Z2: 2, Z3: 3, SS: 3.5, Z4: 4, Z5: 5, Z6: 6 };
const _KIND_LABEL = { Z1: 'herstel', Z2: 'duur', Z3: 'tempo', SS: 'sweetspot', Z4: 'drempel', Z5: 'VO2max', Z6: 'herhaling' };

// Soort van een geplande sessie: sport plus de zwaarste werkzone. Kracht op
// routine of split. Geen soort voor rust, ongeplande sessies of sessies zonder blokken.
function plannedSessionKind(s) {
  if (!s || s.unplanned || s.type === 'rest') return null;
  if (_isStrengthLike(s)) {
    const k = s.hevyRoutineId || s.hevyTitle || s.split || s.title;
    return k ? { key: 'kracht:' + k, sport: 'kracht', label: 'kracht' + (s.hevyTitle || s.split ? ' ' + (s.hevyTitle || s.split) : ''), rank: null, plannedReps: null } : null;
  }
  if (s.type !== 'cycling' && s.type !== 'running') return null;
  const work = (s.blokken || []).filter(b => b && b.type === 'work');
  if (!work.length) return null;
  const zk = b => (b._tssZone && _KIND_RANK[b._tssZone] ? b._tssZone : b.zone);
  const main = work.reduce((a, b) => ((_KIND_RANK[zk(b)] || 0) > (_KIND_RANK[zk(a)] || 0) ? b : a), work[0]);
  const z = zk(main);
  if (!_KIND_RANK[z]) return null;
  const rank = _KIND_RANK[z];
  const plannedReps = rank >= 3 ? work.filter(b => (_KIND_RANK[zk(b)] || 0) >= 3).reduce((n, b) => n + (b.herhalingen > 1 ? b.herhalingen : 1), 0) : null;
  const sport = s.type === 'cycling' ? 'fietsen' : 'hardlopen';
  return { key: s.type + ':' + z, sport, label: _KIND_LABEL[z] + (s.type === 'cycling' ? 'rit' : 'loop'), rank, plannedReps };
}

// De laatste keer vóór beforeISO dat dezelfde sessiesoort op het plan stond en
// beoordeeld is (uitgevoerd of gemist). Naleving volgt uit wat de matcher al
// in week_plan schreef; hier wordt niets opnieuw gescoord.
function previousPlannedSessionOfKind(session, weekPlan, beforeISO, { lookbackDays = 56 } = {}) {
  const kind = plannedSessionKind(session);
  if (!kind) return null;
  const from = _addDaysISO(beforeISO, -lookbackDays);
  const dates = Object.keys(weekPlan || {}).filter(d => d < beforeISO && d >= from).sort().reverse();
  let count = 0, prev = null;
  for (const date of dates) {
    for (const s of (weekPlan[date] || [])) {
      if (plannedSessionKind(s)?.key !== kind.key) continue;
      if (!s.missed && s.completionScore === undefined) continue;
      count++;
      if (!prev) prev = { date, s };
    }
  }
  if (!prev) return { kind, previous: null, countInWindow: 0, lookbackDays };
  const { date, s } = prev;
  const planned = Number(s.targetTSS || s.tss) || null;
  const actual = Number(s.actualTSS) || null;
  return {
    kind, lookbackDays, countInWindow: count,
    previous: {
      date, missed: !!s.missed,
      plannedTSS: planned, actualTSS: s.missed ? null : actual,
      tssPct: !s.missed && planned && actual ? Math.round(actual / planned * 100) : null,
      plannedMin: Number(s.duration) || null, actualMin: s.missed ? null : (Number(s.actualDuration) || null),
      completionScore: s.missed ? null : (s.completionScore ?? null),
      activityId: s.matchedActivityId ?? null, workoutId: s.matchedWorkoutId ?? null,
    },
  };
}

// Uitvoering van de werkblokken van één rit of loop (uit detectWorkIntervals):
// aantal tegenover gepland en hoe het laatste blok zich verhoudt tot de
// eerdere. Bij vermogen is een negatief getal terugval; bij hartslag is een
// positief getal oplopende hartslag (drift) bij hetzelfde werk.
function boutExecution(intervals, plannedReps = null) {
  const bouts = intervals?.bouts || [];
  if (!bouts.length) return null;
  const key = intervals.basis === 'power' ? 'avgW' : 'avgHR';
  const earlier = bouts.slice(0, -1).map(b => b[key]).filter(v => v != null);
  const last = bouts[bouts.length - 1][key];
  const mean = earlier.length ? earlier.reduce((a, v) => a + v, 0) / earlier.length : null;
  return {
    basis: intervals.basis, detected: bouts.length, planned: plannedReps || null,
    allDone: plannedReps ? bouts.length >= plannedReps : null,
    lastVsEarlierPct: mean && last != null ? Math.round((last / mean - 1) * 1000) / 10 : null,
  };
}

// Geplande resterende duurbelasting deze week voor de TSB-projectie. Alleen
// fietsen en alleen nog niet uitgevoerde sessies (zelfde regel als de
// projectie in /api/state/full). skipDate: die dag niet meetellen.
// Fietsen en lopen: de TSB-reeks (enduranceDailyETL) telt beide.
function _isOpenEnduranceSession(s) {
  return !!s && (s.type === 'cycling' || s.type === 'running') && !s.unplanned && !s.missed
    && !s.matchedActivityId && s.completionScore === undefined;
}
function plannedRemainingLoads(weekPlan, fromISO, toISO, { skipDate = null } = {}) {
  const out = {};
  for (const [date, sessions] of Object.entries(weekPlan || {})) {
    if (date < fromISO || date > toISO || date === skipDate) continue;
    for (const s of (sessions || [])) {
      if (!_isOpenEnduranceSession(s)) continue;
      const tss = s.targetTSS || s.tss;
      if (tss) out[date] = (out[date] || 0) + tss;
    }
  }
  return out;
}

// Plaatsing van vandaag in week en plan: TSB aan het eind van de week met en
// zonder de geplande rit van vandaag, de eerstvolgende beendag met het
// fietsplafond op de eerstvolgende rit daarna, en de eerstvolgende
// sleutelsessie (tempo of zwaarder) met het plafond op die dag.
function todayPlacement(weekPlan, todayISO, { enduranceDailyETL = {}, legEvents = [], horizonDays = 7 } = {}) {
  const t = new Date(todayISO + 'T12:00:00Z');
  const sunday = _addDaysISO(todayISO, 6 - ((t.getUTCDay() + 6) % 7));
  const withPlan = projectWeekEndTSB(enduranceDailyETL, plannedRemainingLoads(weekPlan, todayISO, sunday), sunday);
  const todayRide = (weekPlan?.[todayISO] || []).some(s => _isOpenEnduranceSession(s) && (s.targetTSS || s.tss));
  const without = todayRide ? projectWeekEndTSB(enduranceDailyETL, plannedRemainingLoads(weekPlan, todayISO, sunday, { skipDate: todayISO }), sunday) : null;
  const r1 = v => (v == null ? null : Math.round(v * 10) / 10);

  const upcoming = [];
  for (let i = 0; i <= horizonDays; i++) {
    const date = _addDaysISO(todayISO, i);
    (weekPlan?.[date] || []).forEach(s => { if (s && !s.missed && s.completionScore === undefined) upcoming.push({ date, dayOffset: i, s }); });
  }
  const ceilingOn = (date, s) => cyclingCeilingForDate(date, legEvents, sessionTime(s));

  // Beendag die nog een plafond geeft of nog komt, en de eerste rit erna. Een
  // beendag van vóór vandaag telt alleen als hij die rit nog begrenst.
  const rideAfter = ev => upcoming.find(u => u.s.type === 'cycling' && _wallMsForDate(u.date, sessionTime(u.s)) > ev.startMs);
  const legsEv = (legEvents || []).find(e => {
    if (e.date >= todayISO) return true;
    const r = rideAfter(e);
    return r && cyclingCeilingFromEvent(e, _wallMsForDate(r.date, sessionTime(r.s))).maxZone < 5;
  });
  let legs = null;
  if (legsEv) {
    const ride = rideAfter(legsEv);
    const c = ride ? ceilingOn(ride.date, ride.s) : null;
    const k = ride ? plannedSessionKind(ride.s) : null;
    legs = {
      date: legsEv.date, dayOffset: Math.round((new Date(legsEv.date + 'T12:00:00Z') - t) / 864e5),
      loadClass: legsEv.loadClass, executed: legsEv.source === 'hevy',
      nextRide: ride ? {
        date: ride.date, dayOffset: ride.dayOffset, kind: k?.label || null,
        maxZone: c.maxZone < 5 ? c.maxZone : null,
        conflict: c.maxZone < 5 && k?.rank != null && Math.floor(k.rank) > c.maxZone,
      } : null,
    };
  }

  const key = upcoming.find(u => u.dayOffset > 0 && (u.s.type === 'cycling' || u.s.type === 'running') && (plannedSessionKind(u.s)?.rank || 0) >= 3);
  let keySession = null;
  if (key) {
    const k = plannedSessionKind(key.s);
    const c = key.s.type === 'cycling' ? ceilingOn(key.date, key.s) : null;
    keySession = {
      date: key.date, dayOffset: key.dayOffset, kind: k.label,
      maxZone: c && c.maxZone < 5 ? c.maxZone : null,
      conflict: !!(c && c.maxZone < 5 && Math.floor(k.rank) > c.maxZone),
    };
  }
  return {
    weekEnd: sunday,
    tsbWeekEnd: r1(withPlan),
    tsbWeekEndWithoutToday: r1(without),
    todayEffect: withPlan != null && without != null ? r1(withPlan - without) : null,
    legs, keySession,
  };
}


// HARDLOOP-PACEZONES — verankerd op drempelsnelheid
// ────────────────────────────────────────────────────────────────────────────
// Twee tabellen met verschillende rollen; nooit door elkaar gebruiken.
//
// RUN_ZONE_BOUNDS is descriptief: bovengrenzen als fractie van drempelsnelheid,
// voor classificatie van werkelijk gelopen tempo. Fysiologisch anker uit
// veldstudie endurance-lopers (n=1411): LT1/VT1 ≈ 73.9% ± 5.5% en LT2/VT2 ≈
// 87.6% ± 3.9% van snelheid bij VO2peak, met drempel als 100%-anker.
//
// RUN_ZONE_IF is prescriptief: één representatieve IF per zone waarmee de
// planner geplande rTSS berekent als er nog geen data is. Afgeleid uit Daniels'
// %vVO2max-banden (E 59-74, M 75-84, T 83-88, I 95-100, R 105-115), omgerekend
// naar %drempelsnelheid met drempel ≈ 88% vVO2max, gekruist met de Friel/
// TrainingPeaks IF-bandbreedtes. Dit is een afgeleide synthese, geen
// gepubliceerde tabel: het gekozen drempelanker (86 vs 88% vVO2max) verschuift
// Z5 en Z6 enkele procenten.
//
// Waarom niet ZONE_IF uit planner.js (Z1=0.50 ... Z5=1.12): daar is IF een
// fractie van drempelVERMOGEN, hier van drempelSNELHEID. Snelheidsratio's
// comprimeren veel minder (rustig lopen ≈ 0.72 van drempel, rustig fietsen
// ≈ 0.50 van FTP). Kopiëren onderschat loop-rTSS structureel.
//
// Gebruik RUN_ZONE_IF nooit om de load van een werkelijke loop te schatten:
// computeRunningLoad rekent IF deterministisch uit NGP en drempeltempo.
const RUN_ZONE_BOUNDS = { z1: 0.72, z2: 0.83, z3: 0.95, z4: 1.02, z5: 1.14 };
const RUN_ZONE_IF     = { Z1: 0.70, Z2: 0.78, Z3: 0.90, Z4: 1.00, Z5: 1.10, Z6: 1.20 };
const RUN_ZONE_NAMES  = { 1: 'Herstel', 2: 'Duur', 3: 'Tempo', 4: 'Drempel', 5: 'VO2max', 6: 'Herhaling' };

// ratio = gradient-gecorrigeerde snelheid / drempelsnelheid. Retour: 1..6.
function runZoneFromSpeedRatio(ratio) {
  if (!(ratio > 0)) return null;
  if (ratio < RUN_ZONE_BOUNDS.z1) return 1;
  if (ratio < RUN_ZONE_BOUNDS.z2) return 2;
  if (ratio < RUN_ZONE_BOUNDS.z3) return 3;
  if (ratio < RUN_ZONE_BOUNDS.z4) return 4;
  if (ratio < RUN_ZONE_BOUNDS.z5) return 5;
  return 6;
}

// gapTimeline: [{t, pace}, ...] uit computeNGP, pace in sec/km per 5s-venster,
// uitsluitend bewegende samples. De som van de zoneminuten is daarom korter dan
// de bruto duur; dat is bedoeld, stilstand is geen trainingstijd.
// Zonder settings.thresholdPace is er geen anker en dus geen zoneverdeling:
// retour null, zodat de aanroeper terugvalt op computeRunHrZones.
function computeRunPaceZones(gapTimeline, settings) {
  const tp = settings?.thresholdPace;
  if (!tp || !gapTimeline || !gapTimeline.length) return null;

  const sec = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  let counted = 0;
  for (const pt of gapTimeline) {
    if (!pt || !(pt.pace > 0)) continue;
    const zone = runZoneFromSpeedRatio(tp / pt.pace); // snelheidsratio = tempoverhouding omgekeerd
    if (!zone) continue;
    sec[zone] += 5;
    counted++;
  }
  if (!counted) return null;

  const r = v => Math.round(v / 60 * 10) / 10;
  return {
    z1Min: r(sec[1]), z2Min: r(sec[2]), z3Min: r(sec[3]),
    z4Min: r(sec[4]), z5Min: r(sec[5]), z6Min: r(sec[6]),
    totalMin: r(sec[1] + sec[2] + sec[3] + sec[4] + sec[5] + sec[6]),
    basis: 'pace'
  };
}

// ────────────────────────────────────────────────────────────────────────────
// ECCENTRISCHE BELASTING — interferentie-flag voor krachttraining
// canon:INT-10. Bron: Bontemps e.a. 2020; de twee grenzen zijn eigen schattingen.
// ────────────────────────────────────────────────────────────────────────────
const { ECCENTRIC_DESCENT_M, ECCENTRIC_HIGH_FRACTION } = CANON;

// altitudeTimeline: [{t, alt}, ...] op 5s-resolutie
function computeEccentricLoad(altitudeTimeline, runHrZones) {
  let descentM = 0;
  if (altitudeTimeline && altitudeTimeline.length > 1) {
    for (let i = 1; i < altitudeTimeline.length; i++) {
      const diff = altitudeTimeline[i].alt - altitudeTimeline[i - 1].alt;
      if (diff < 0) descentM += -diff;
    }
  }

  let eccentricFlag = false;
  let reason = 'Geen verhoogde eccentrische belasting';

  if (descentM > ECCENTRIC_DESCENT_M) {
    eccentricFlag = true;
    reason = `Substantiële afdaling (${Math.round(descentM)}m dalingsmeters)`;
  } else if (runHrZones) {
    const total = (runHrZones.z1Min || 0) + (runHrZones.z2Min || 0) +
                  (runHrZones.z3Min || 0) + (runHrZones.z4Min || 0) + (runHrZones.z5Min || 0);
    if (total > 0) {
      const highFrac = ((runHrZones.z4Min || 0) + (runHrZones.z5Min || 0)) / total;
      if (highFrac > ECCENTRIC_HIGH_FRACTION) {
        eccentricFlag = true;
        reason = `Hoge intensiteit: ${Math.round(highFrac * 100)}% tijd in Z4/Z5`;
      }
    }
  }

  return { descentM: Math.round(descentM), eccentricFlag, reason };
}

// ────────────────────────────────────────────────────────────────────────────
// BLESSURE-GUARDRAILS HARDLOPEN — sprong per loop (canon:LOP-04) en ACWR (canon:LOP-05)
// ────────────────────────────────────────────────────────────────────────────
const { RUN_ACWR_BAND, RUN_SPIKE_BAND, RUN_SPIKE_WINDOW_DAYS, RUN_SPIKE_MIN_RUNS, RUN_ACWR_MIN_CTL } = CANON;

// ACWR op de hardloop-only ETL-reeks (Gabbett 2016). asOfISO wordt door de
// aanroeper meegegeven: deze functie erft geen klok en mag nooit "vandaag" raden.
function computeRunAcwr(runningDailyETL, asOfISO, { historyStartISO = null } = {}) {
  if (!asOfISO || !runningDailyETL || !Object.keys(runningDailyETL).length) {
    return { acwr: null, atl: null, ctl: null, status: 'insufficient', reliability: 'insufficient', reason: 'Geen loopdata of geen peildatum om ACWR op te ankeren' };
  }
  const m = computeLoadMetrics(runningDailyETL, asOfISO, { historyStartISO });
  if (m.reliability === 'insufficient') {
    return { acwr: null, atl: m.atl, ctl: m.ctl, status: 'insufficient', reliability: 'insufficient', reason: `Minder dan ${LOAD_MIN_HISTORY_DAYS} dagen historie: nog geen chronische belasting om een ratio op te ankeren` };
  }
  if (m.ctl < RUN_ACWR_MIN_CTL) {
    return { acwr: m.acwr, atl: m.atl, ctl: m.ctl, status: 'insufficient', reliability: 'insufficient', reason: 'Te weinig chronische loopbelasting om een ratio op te ankeren: ACWR is een ratio en een kleine noemer maakt hem betekenisloos' };
  }
  let status;
  if (m.acwr > RUN_ACWR_BAND.crit) status = 'high';
  else if (m.acwr > RUN_ACWR_BAND.high) status = 'warn';
  else if (m.acwr < RUN_ACWR_BAND.low) status = 'detraining';
  else status = 'ok';
  return { acwr: m.acwr, atl: m.atl, ctl: m.ctl, status, reliability: 'ok', band: RUN_ACWR_BAND };
}

// Langste run in het venster vóór asOfISO (Frandsen 2025 gebruikt afstand als
// referentie, niet rTSS: het onderzoek mat afstandsverhoudingen). Het venster
// sluit asOfISO zelf strikt uit, zodat de te beoordelen run nooit zijn eigen
// baseline is. UTC-rekenkunde op de datumcomponenten, geen lokale-tijd-deling.
function longestRunDistance(activities, asOfISO, windowDays = RUN_SPIKE_WINDOW_DAYS) {
  const DAY_MS = 86400000;
  const [y, mo, da] = asOfISO.split('-').map(Number);
  const asOfMs = Date.UTC(y, mo - 1, da);
  const fromMs = asOfMs - windowDays * DAY_MS;
  const fromISO = new Date(fromMs).toISOString().split('T')[0];
  const toISO   = asOfISO;

  let longestM = 0;
  let runCount = 0;
  (activities || []).forEach(a => {
    if (!RUN_TYPES.has(a.type)) return;
    if (!(a.distance > 0)) return;
    const d = a.start_date?.split('T')[0];
    if (!d) return;
    const [dy, dmo, dda] = d.split('-').map(Number);
    const dMs = Date.UTC(dy, dmo - 1, dda);
    if (dMs < fromMs || dMs >= asOfMs) return;
    runCount += 1;
    if (a.distance > longestM) longestM = a.distance;
  });

  return { longestM, runCount, fromISO, toISO, windowDays };
}

// Single-run-spike t.o.v. de langste run uit de lopende trainingsgeschiedenis
// (Frandsen 2025). In deze studie voorspelde ACWR géén blessurerisico, maar
// single-run-spikes wél: de spike is hier de primaire guard, ACWR de secundaire.
function classifyRunSpike(candidateDistanceM, baseline) {
  if (!baseline || baseline.runCount < RUN_SPIKE_MIN_RUNS || baseline.longestM <= 0) {
    return { ratio: null, severity: 'none', reliability: 'insufficient', reason: 'Minder dan drie runs in het venster: geen trainingsgeschiedenis om een spike tegen af te zetten' };
  }
  const ratio = candidateDistanceM / baseline.longestM;
  const excess = ratio - 1;
  let severity;
  if (excess > RUN_SPIKE_BAND.large) severity = 'large';         // HRR 2.28
  else if (excess > RUN_SPIKE_BAND.moderate) severity = 'moderate'; // +52%
  else if (excess > RUN_SPIKE_BAND.small) severity = 'small';       // +64%, hoogste gemeten risicoband
  else severity = 'none';
  return {
    ratio: Math.round(ratio * 100) / 100,
    excessPct: Math.round(excess * 100),
    severity,
    reliability: 'ok',
    longestM: baseline.longestM,
    band: RUN_SPIKE_BAND,
  };
}

// Som van moving_time (in minuten) over loopactiviteiten in
// [weekStartISO, weekStartISO + 6 dagen]. UTC-rekenkunde op de
// datumcomponenten, geen lokale-tijd-Date-objecten, geen klok.
function runMinutesInWeek(activities, weekStartISO) {
  const DAY_MS = 86400000;
  const [y, mo, da] = weekStartISO.split('-').map(Number);
  const fromMs = Date.UTC(y, mo - 1, da);
  const toMs = fromMs + 6 * DAY_MS;
  let minutes = 0;
  (activities || []).forEach(a => {
    if (!RUN_TYPES.has(a.type)) return;
    const d = a.start_date?.split('T')[0];
    if (!d) return;
    const [dy, dmo, dda] = d.split('-').map(Number);
    const dMs = Date.UTC(dy, dmo - 1, dda);
    if (dMs < fromMs || dMs > toMs) return;
    minutes += (a.moving_time || 0) / 60;
  });
  return minutes;
}

// ═══════════════════════════════════════════════════════════════════════════
// KRACHTCONTEXT VOOR EEN ACTIVITEIT
// Uren sinds de laatste Hevy-sessie vóór de start van een endurance-activiteit,
// en of dat een beensessie was (PPL-split: titel bevat "leg"). Puur, geen I/O.
// Canon: docs/PeakForm_Trainingstheorie.md, sectie "Concurrent training: fietsen
// en krachttraining combineren" (6 uur ondergrens, 24 uur voorkeur).
// ═══════════════════════════════════════════════════════════════════════════
const STRENGTH_CONTEXT_WINDOW_H = 7 * 24;

// lastStrengthWasLegs volgt computeLegLoad (oefeningen, sets en RPE, C5m), niet
// de titel: 'Full body' met zware squats telt, 'Leg day' met alleen kuiten niet.
function strengthContextForActivity(hevyWorkouts, activityStartIso, templatesById = {}) {
  if (!Array.isArray(hevyWorkouts) || !hevyWorkouts.length || !activityStartIso) return null;
  const startMs = new Date(activityStartIso).getTime();
  if (!isFinite(startMs)) return null;
  let last = null, lastMs = -Infinity;
  for (const w of hevyWorkouts) {
    const ms = new Date(w?.start_time).getTime();
    if (!isFinite(ms) || ms >= startMs) continue;
    if (ms > lastMs) { lastMs = ms; last = w; }
  }
  if (!last) return null;
  const hours = Math.round((startMs - lastMs) / 3600000);
  if (hours > STRENGTH_CONTEXT_WINDOW_H) return null;
  const title = last.title || '';
  return {
    hoursSinceStrength: hours,
    lastStrengthWasLegs: computeLegLoad(last, templatesById).loadClass !== 'light',
    lastStrengthTitle: title || null,
  };
}

// ── Fietsanalyse voor de detailpagina: vermogen tegen hartslag, EF-verloop, cadans ──
// Alles op een raster van 5 s. Gaten (stilstand, geen samples) blijven gaten.
const RA_STEP = 5;

function _bucket5(timeline, key, { positiveOnly = false } = {}) {
  const m = new Map();
  for (const p of timeline || []) {
    const v = p?.[key];
    if (!Number.isFinite(p?.t) || !Number.isFinite(v)) continue;
    if (positiveOnly && !(v > 0)) continue;
    const b = Math.floor(p.t / RA_STEP);
    const cur = m.get(b) || { s: 0, n: 0 };
    cur.s += v; cur.n++;
    m.set(b, cur);
  }
  const out = new Map();
  for (const [b, { s, n }] of m) out.set(b, s / n);
  return out;
}

function _pct(sorted, q) {
  if (!sorted.length) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))));
  return sorted[i];
}

function _niceStep(range, target) {
  const raw = range / target;
  for (const s of [5, 10, 20, 25, 50, 100]) if (raw <= s) return s;
  return 100;
}

// Vermogen tegen hartslag als dichtheid (30 s gemiddelden, alleen trappend),
// assen op P2–P98 zodat sprints en stilstand de schaal niet oprekken, met de
// mediane hartslag per vermogensband als trendlijn.
function _powerHrDensity(pw, hr) {
  const WIN = 30 / RA_STEP;
  const keys = [...pw.keys()].sort((a, b) => a - b);
  const pts = [];
  for (let i = WIN - 1; i < keys.length; i++) {
    const k0 = keys[i - WIN + 1], k1 = keys[i];
    if (k1 - k0 !== WIN - 1) continue;           // gat in het venster
    let sw = 0, sh = 0, pedal = 0, ok = true;
    for (let k = k0; k <= k1; k++) {
      const h = hr.get(k);
      if (!(h > 0)) { ok = false; break; }
      const w = pw.get(k);
      sw += w; sh += h; if (w > 0) pedal++;
    }
    if (!ok || pedal < WIN / 2) continue;
    pts.push([sw / WIN, sh / WIN]);
  }
  if (pts.length < 60) return null;
  const xs = pts.map(p => p[0]).sort((a, b) => a - b);
  const ys = pts.map(p => p[1]).sort((a, b) => a - b);
  const x0 = Math.floor(_pct(xs, 0.02) / 10) * 10, x1 = Math.ceil(_pct(xs, 0.98) / 10) * 10;
  const y0 = Math.floor(_pct(ys, 0.02) / 5) * 5, y1 = Math.ceil(_pct(ys, 0.98) / 5) * 5;
  if (!(x1 > x0) || !(y1 > y0)) return null;
  const NX = 24, NY = 16;
  const grid = new Map();
  let inside = 0;
  for (const [x, y] of pts) {
    if (x < x0 || x > x1 || y < y0 || y > y1) continue;
    const ix = Math.min(NX - 1, Math.floor((x - x0) / (x1 - x0) * NX));
    const iy = Math.min(NY - 1, Math.floor((y - y0) / (y1 - y0) * NY));
    const key = ix * NY + iy;
    grid.set(key, (grid.get(key) || 0) + 1);
    inside++;
  }
  const maxN = Math.max(...grid.values());
  const cells = [...grid].map(([key, n]) => ({ ix: Math.floor(key / NY), iy: key % NY, share: Math.round(n / maxN * 1000) / 1000 }));
  const band = _niceStep(x1 - x0, 8);
  const minN = Math.max(12, Math.round(pts.length * 0.02));
  const trend = [];
  for (let b = x0; b < x1; b += band) {
    const hs = pts.filter(([x]) => x >= b && x < b + band).map(p => p[1]).sort((a, c) => a - c);
    if (hs.length >= minN) trend.push({ w: b + band / 2, hr: Math.round(_pct(hs, 0.5)) });
  }
  return {
    xDomain: [x0, x1], yDomain: [y0, y1], nx: NX, ny: NY, cells,
    trend: trend.length >= 2 ? trend : null,
    outsidePct: Math.round((1 - inside / pts.length) * 100),
  };
}

// EF (gem. vermogen / gem. hartslag, dezelfde definitie als de aerobe koppeling)
// in vensters van 5 min, elke minuut een punt. Een venster telt alleen bij
// minstens 80% dekking; zo geeft een korte stop met lage hartslag geen piek.
function _efCourse(pw, hr) {
  const WIN = 300 / RA_STEP, STEP = 60 / RA_STEP;
  const keys = [...pw.keys()];
  if (!keys.length) return null;
  const kMin = Math.min(...keys), kMax = Math.max(...keys);
  const out = [];
  for (let s = kMin; s + WIN - 1 <= kMax; s += STEP) {
    let sw = 0, sh = 0, n = 0;
    for (let k = s; k < s + WIN; k++) {
      const w = pw.get(k), h = hr.get(k);
      if (w == null || !(h > 0)) continue;
      sw += w; sh += h; n++;
    }
    const tMid = (s + WIN / 2) * RA_STEP;
    out.push({ t: tMid, ef: n >= WIN * 0.8 && sh > 0 ? Math.round(sw / sh * 1000) / 1000 : null });
  }
  return out.filter(p => p.ef != null).length >= 5 ? out : null;
}

const CADENCE_BANDS_RPM = [
  { label: 'onder 70', lo: 0, hi: 70 },
  { label: '70–80', lo: 70, hi: 80 },
  { label: '80–90', lo: 80, hi: 90 },
  { label: '90–100', lo: 90, hi: 100 },
  { label: '100 en hoger', lo: 100, hi: Infinity },
];

// Tijd per cadansband, alleen trappend (cadans > 0).
function _cadenceBands(cad) {
  if (cad.size < 12) return null;
  const mins = CADENCE_BANDS_RPM.map(() => 0);
  for (const c of cad.values()) {
    const i = CADENCE_BANDS_RPM.findIndex(b => c >= b.lo && c < b.hi);
    if (i >= 0) mins[i] += RA_STEP / 60;
  }
  const total = mins.reduce((a, b) => a + b, 0);
  return CADENCE_BANDS_RPM.map((b, i) => ({
    label: b.label, min: Math.round(mins[i] * 10) / 10, pct: total ? Math.round(mins[i] / total * 100) : 0,
  }));
}

function computeRideAnalysis({ powerTimeline, hrTimeline, cadenceTimeline } = {}) {
  const pw = powerTimeline?.length ? _bucket5(powerTimeline, 'w') : null;
  const hr = hrTimeline?.length ? _bucket5(hrTimeline, 'hr', { positiveOnly: true }) : null;
  const cad = cadenceTimeline?.length ? _bucket5(cadenceTimeline, 'c', { positiveOnly: true }) : null;
  const res = {
    powerHr: pw && hr ? _powerHrDensity(pw, hr) : null,
    efCourse: pw && hr ? _efCourse(pw, hr) : null,
    cadenceBands: cad ? _cadenceBands(cad) : null,
  };
  return res.powerHr || res.efCourse || res.cadenceBands ? res : null;
}

// ────────────────────────────────────────────────────────────────────────────
// PATROON ACTIVITEITEN (AI-blok Activiteiten, AI3)
// ────────────────────────────────────────────────────────────────────────────
// Vergelijkt de laatste vier volle weken (maandag tot en met zondag, de lopende
// week telt niet mee) met de vier weken daarvoor: intensiteitsverdeling in tijd
// en trainingsmodel (weeklyZoneBreakdown, classifyTrainingModel, canon
// Trainingsintensiteitsverdeling), sessies per sport en naleving van het plan
// (compliance.js, dezelfde banden als de Week-tab). planDistribution (optioneel,
// fracties low/mid/high uit trainingPlan.distribution) geeft per band het verschil
// in procentpunten tussen de recente vier weken en de streefverdeling van de fase.
const { sessionCompliance: _sessionCompliance } = require('./public/js/compliance.js');

function _patternPeriod(weeks, fromISO, toISO, activities, hevyWorkouts, weekPlan) {
  const inRange = d => d && d >= fromISO && d <= toISO;
  const zw = weeks.filter(w => inRange(w.week));
  const low = zw.reduce((t, w) => t + w.lowMin, 0), mid = zw.reduce((t, w) => t + w.midMin, 0), high = zw.reduce((t, w) => t + w.highMin, 0);
  const tot = low + mid + high;
  const pct = v => (tot ? Math.round(v / tot * 100) : null);
  let rides = 0, runs = 0;
  for (const a of activities || []) {
    if (!inRange(a.start_date?.slice(0, 10))) continue;
    if (a.type === 'Ride' || a.type === 'VirtualRide') rides++;
    else if (RUN_TYPES.has(a.type)) runs++;
  }
  const strength = (hevyWorkouts || []).filter(w => inRange(String(w.start_time || '').slice(0, 10))).length;
  const plan = { gepland: 0, uitgevoerd: 0, gemist: 0, opPlan: 0, afwijkend: 0, sterkAfwijkend: 0 };
  for (const [date, list] of Object.entries(weekPlan || {})) {
    if (!inRange(date)) continue;
    for (const s of list || []) {
      if (!s || s.unplanned || s.type === 'rest') continue;
      plan.gepland++;
      const tone = _sessionCompliance(s).tone;
      if (tone === 'plan') continue;
      if (s.missed) plan.gemist++; else plan.uitgevoerd++;
      if (tone === 'ok') plan.opPlan++;
      else if (tone === 'warn') plan.afwijkend++;
      else if (tone === 'bad' && !s.missed) plan.sterkAfwijkend++;
    }
  }
  plan.nalevingPct = plan.uitgevoerd + plan.gemist ? Math.round(plan.uitgevoerd / (plan.uitgevoerd + plan.gemist) * 100) : null;
  return {
    van: fromISO, tot: toISO,
    verdeling: tot ? { lowPct: pct(low), midPct: pct(mid), highPct: pct(high) } : null,
    model: tot ? classifyTrainingModel(low / tot, mid / tot, high / tot) : null,
    sessies: { fietsen: rides, hardlopen: runs, kracht: strength },
    plan,
  };
}

function activityPattern(activities, hevyWorkouts, weekPlan, settings, todayISO, { planDistribution = null } = {}) {
  const d = new Date(todayISO + 'T12:00:00Z');
  const thisMon = _addDaysISO(todayISO, -((d.getUTCDay() + 6) % 7));
  const recentFrom = _addDaysISO(thisMon, -28), recentTo = _addDaysISO(thisMon, -1);
  const prevFrom = _addDaysISO(thisMon, -56), prevTo = _addDaysISO(thisMon, -29);
  const weeks = weeklyZoneBreakdown(activities || [], settings || {}, { fromISO: prevFrom });
  const recent = _patternPeriod(weeks, recentFrom, recentTo, activities, hevyWorkouts, weekPlan);
  const previous = _patternPeriod(weeks, prevFrom, prevTo, activities, hevyWorkouts, weekPlan);
  let vsPlan = null;
  if (planDistribution && recent.verdeling) {
    const pp = (k, f) => (planDistribution[f] != null ? recent.verdeling[k] - Math.round(planDistribution[f] * 100) : null);
    vsPlan = {
      streefLowPct: planDistribution.low != null ? Math.round(planDistribution.low * 100) : null,
      streefMidPct: planDistribution.mid != null ? Math.round(planDistribution.mid * 100) : null,
      streefHighPct: planDistribution.high != null ? Math.round(planDistribution.high * 100) : null,
      verschilLowPp: pp('lowPct', 'low'), verschilMidPp: pp('midPct', 'mid'), verschilHighPp: pp('highPct', 'high'),
    };
  }
  return { recent, previous, vsPlan };
}

// ────────────────────────────────────────────────────────────────────────────
// VOORTGANG PER KWARTAAL (AI-blok Voortgang, AI4)
// ────────────────────────────────────────────────────────────────────────────
// Vergelijkt de laatste 90 dagen (tot en met vandaag) met de 90 dagen daarvoor.
// Geeft bewust verschillen in procent en geen absolute waarden voor vermogen,
// EF en e1RM, omdat de absolute waarden al in de kerncijfers, het
// vermogensprofiel en de grafieken van Voortgang staan. Bronnen:
// - beste 5 en 20 min: mmpArray (v2, gemeten vermogen), zelfde als mmp-curve;
// - FTP: rollingFtp op begin en eind van de vorige periode (canon Training
//   Stress Score en FTP); de verandering van de laatste 90 dagen staat al in de
//   kop en kerncijfers en gaat alleen als richting mee;
// - EF: NP/HR van ritten van minstens 45 min met gemeten vermogen, zelfde
//   selectie als computeAerobicEfficiencyTrend (canon Efficiency factor als
//   trend), minimaal drie ritten per periode;
// - e1RM: computeStrengthTrends (Epley, beste set per sessie, compound-liften),
//   beste waarde per periode, minimaal twee sessies per periode;
// - gewicht: gemiddelde van de wegingen per periode.
function _progressPeriod(activities, hevyWorkouts, weightMap, settings, fromISO, toISO) {
  const inRange = d => d && d >= fromISO && d <= toISO;
  const weeks = 90 / 7;
  let best5 = 0, best20 = 0, powerRides = 0, rideSec = 0, runSec = 0;
  const efs = [];
  for (const a of activities || []) {
    const d = a.start_date?.slice(0, 10);
    if (!inRange(d)) continue;
    const isRide = a.type === 'Ride' || a.type === 'VirtualRide';
    if (isRide) rideSec += a.moving_time || 0;
    else if (RUN_TYPES.has(a.type)) runSec += a.moving_time || 0;
    if (!isRide || isUnreliablePower(d, settings)) continue;
    const m = a.mmp;
    if (m && m.v === 2 && m.powerSource === 'measured' && Array.isArray(m.mmpArray)) {
      powerRides++;
      if (m.mmpArray[299] > best5) best5 = m.mmpArray[299];
      if (m.mmpArray[1199] > best20) best20 = m.mmpArray[1199];
    }
    const np = a.weighted_average_watts || a.average_watts;
    if ((a.moving_time || 0) >= 2700 && a.average_heartrate > 0 && np &&
        (a.powerSource === 'measured' || a.powerSource === 'unknown')) efs.push(np / a.average_heartrate);
  }
  const strength = (hevyWorkouts || []).filter(w => inRange(String(w.start_time || '').slice(0, 10))).length;
  const kg = Object.entries(weightMap || {}).filter(([d, v]) => inRange(d) && v > 0).map(([, v]) => Number(v));
  return {
    van: fromISO, tot: toISO,
    rittenMetVermogen: powerRides,
    beste5min: best5 > 0 ? best5 : null,
    beste20min: best20 > 0 ? best20 : null,
    ef: efs.length >= 3 ? efs.reduce((t, v) => t + v, 0) / efs.length : null,
    efRitten: efs.length,
    fietsUrenPerWeek: Math.round(rideSec / 3600 / weeks * 10) / 10,
    loopUrenPerWeek: Math.round(runSec / 3600 / weeks * 10) / 10,
    krachtSessiesPerWeek: Math.round(strength / weeks * 10) / 10,
    gewichtGemKg: kg.length >= 2 ? Math.round(kg.reduce((t, v) => t + v, 0) / kg.length * 10) / 10 : null,
  };
}

function progressComparison(activities, hevyWorkouts, weightMap, settings, todayISO, { strengthTrends = null } = {}) {
  const recentFrom = _addDaysISO(todayISO, -89), prevTo = _addDaysISO(todayISO, -90), prevFrom = _addDaysISO(todayISO, -179);
  const recent = _progressPeriod(activities, hevyWorkouts, weightMap, settings, recentFrom, todayISO);
  const previous = _progressPeriod(activities, hevyWorkouts, weightMap, settings, prevFrom, prevTo);
  const pct = (a, b) => (a != null && b != null && b > 0 ? Math.round((a - b) / b * 1000) / 10 : null);

  const ftpAt = iso => rollingFtp(activities || [], settings || {}, iso + 'T23:59:59Z')?.ftp ?? null;
  const fPrevStart = ftpAt(prevFrom), fPrevEnd = ftpAt(prevTo), fNow = ftpAt(todayISO);
  const dPrev = fPrevStart != null && fPrevEnd != null ? fPrevEnd - fPrevStart : null;
  const dRecent = fPrevEnd != null && fNow != null ? fNow - fPrevEnd : null;
  let ftpTempo = null;
  if (dPrev != null && dRecent != null) ftpTempo = Math.abs(dRecent - dPrev) <= 2 ? 'gelijk' : dRecent > dPrev ? 'sneller' : 'trager';

  const st = strengthTrends || computeStrengthTrends(hevyWorkouts || [], { weeks: 27 });
  const lifts = [];
  for (const s of st.e1rmSeries || []) {
    if (!s.compound) continue;
    const r = s.sessions.filter(x => x.date >= recentFrom && x.date <= todayISO);
    const p = s.sessions.filter(x => x.date >= prevFrom && x.date <= prevTo);
    if (r.length < 2 || p.length < 2) continue;
    const br = Math.max(...r.map(x => x.e1rm)), bp = Math.max(...p.map(x => x.e1rm));
    lifts.push({ oefening: s.exercise, sessiesRecent: r.length, verschilPct: pct(br, bp) });
  }
  lifts.sort((a, b) => b.sessiesRecent - a.sessiesRecent || a.oefening.localeCompare(b.oefening));

  return {
    recent, previous,
    fiets: {
      beste5minVerschilPct: pct(recent.beste5min, previous.beste5min),
      beste20minVerschilPct: pct(recent.beste20min, previous.beste20min),
      efVerschilPct: pct(recent.ef, previous.ef),
      ftpVeranderingVorigePeriodeW: dPrev,
      ftpTempo,
    },
    kracht: lifts.slice(0, 4),
    gewichtVerschilKg: recent.gewichtGemKg != null && previous.gewichtGemKg != null ? Math.round((recent.gewichtGemKg - previous.gewichtGemKg) * 10) / 10 : null,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// TERUGBLIK WEEKRAPPORT (Coach-weekrapport, AI5)
// ────────────────────────────────────────────────────────────────────────────
// Zet de laatste volle week (maandag tot en met zondag) tegen de week daarvoor
// en geeft de stand van de lopende week tot en met vandaag. Hergebruikt
// _patternPeriod (verdeling, model, sessies per sport, naleving via
// compliance.js) zodat Activiteiten en het weekrapport dezelfde telling hebben.
// Belasting gaat alleen als verschil in procent mee, omdat de weektotalen al als
// staven in de grafiek op Coach staan. Gewicht: gemiddelde van de wegingen per
// week; het verschil staat naast het doeltempo, het oordeel daarover laat de
// engine aan de lezer. Canon: "Wat dit betekent voor je dagelijkse training".
const _WEEKDAY_NL = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];

function _reviewWeek(weeks, fromISO, toISO, activities, hevyWorkouts, weekPlan, dailyETL, weightMap) {
  const base = _patternPeriod(weeks, fromISO, toISO, activities, hevyWorkouts, weekPlan);
  let rideSec = 0, runSec = 0;
  for (const a of activities || []) {
    const d = a.start_date?.slice(0, 10);
    if (!d || d < fromISO || d > toISO) continue;
    if (a.type === 'Ride' || a.type === 'VirtualRide') rideSec += a.moving_time || 0;
    else if (RUN_TYPES.has(a.type)) runSec += a.moving_time || 0;
  }
  let load = 0;
  for (let d = fromISO; d <= toISO; d = _addDaysISO(d, 1)) load += Number(dailyETL?.[d]) || 0;
  const kg = Object.entries(weightMap || {}).filter(([d, v]) => d >= fromISO && d <= toISO && Number(v) > 0).map(([, v]) => Number(v));
  return {
    ...base,
    fietsUren: Math.round(rideSec / 360) / 10,
    loopUren: Math.round(runSec / 360) / 10,
    _belasting: load,
    _gewicht: kg.length ? kg.reduce((t, v) => t + v, 0) / kg.length : null,
    wegingen: kg.length,
  };
}

// Gewicht per week over een periode (coachtool haal_gewicht): gemiddelde van de
// wegingen per maandag-week, zelfde regel als _reviewWeek. Weken zonder weging
// staan erin met gemKg null; diffKg = verschil met de vorige week met wegingen.
function weightByWeek(weightMap, fromISO, toISO) {
  const t = new Date(fromISO + 'T12:00:00Z');
  const rows = [];
  let prev = null;
  for (let m = _addDaysISO(fromISO, -((t.getUTCDay() + 6) % 7)); m <= toISO; m = _addDaysISO(m, 7)) {
    const end = _addDaysISO(m, 6);
    const kg = Object.entries(weightMap || {})
      .filter(([d, v]) => d >= m && d <= end && d >= fromISO && d <= toISO && Number(v) > 0).map(([, v]) => Number(v));
    const avg = kg.length ? kg.reduce((s, v) => s + v, 0) / kg.length : null;
    rows.push({
      weekStart: m, weighIns: kg.length, avgKg: avg != null ? Math.round(avg * 10) / 10 : null,
      diffKg: avg != null && prev != null ? Math.round((avg - prev) * 10) / 10 : null,
    });
    if (avg != null) prev = avg;
  }
  return rows;
}

function weekReview(activities, hevyWorkouts, weekPlan, weightMap, settings, todayISO, { dailyETL = null, targetLossPerWeek = null } = {}) {
  const d = new Date(todayISO + 'T12:00:00Z');
  const thisMon = _addDaysISO(todayISO, -((d.getUTCDay() + 6) % 7));
  const lastFrom = _addDaysISO(thisMon, -7), lastTo = _addDaysISO(thisMon, -1);
  const prevFrom = _addDaysISO(thisMon, -14), prevTo = _addDaysISO(thisMon, -8);
  const weeks = weeklyZoneBreakdown(activities || [], settings || {}, { fromISO: prevFrom });
  const last = _reviewWeek(weeks, lastFrom, lastTo, activities, hevyWorkouts, weekPlan, dailyETL, weightMap);
  const prev = _reviewWeek(weeks, prevFrom, prevTo, activities, hevyWorkouts, weekPlan, dailyETL, weightMap);
  const current = _patternPeriod(weeks, thisMon, todayISO, activities, hevyWorkouts, weekPlan);

  const belastingVerschilPct = prev._belasting > 0 ? Math.round((last._belasting - prev._belasting) / prev._belasting * 100) : null;
  const gewichtVerschilKg = last._gewicht != null && prev._gewicht != null ? Math.round((last._gewicht - prev._gewicht) * 10) / 10 : null;
  const strip = ({ _belasting, _gewicht, ...rest }) => rest;

  const resterend = [];
  for (const [date, list] of Object.entries(weekPlan || {}).sort((a, b) => a[0].localeCompare(b[0]))) {
    if (date <= todayISO || date > _addDaysISO(thisMon, 6)) continue;
    for (const s of list || []) {
      if (!s || s.unplanned || s.type === 'rest') continue;
      resterend.push({ dag: _WEEKDAY_NL[new Date(date + 'T12:00:00Z').getUTCDay()], soort: s.type || null, split: s.split || null, titel: s.title || s.description || null });
    }
  }

  return {
    vorigeWeek: strip(last),
    weekDaarvoor: strip(prev),
    verschil: {
      belastingPct: belastingVerschilPct,
      fietsUren: Math.round((last.fietsUren - prev.fietsUren) * 10) / 10,
      loopUren: Math.round((last.loopUren - prev.loopUren) * 10) / 10,
      krachtSessies: last.sessies.kracht - prev.sessies.kracht,
      gewichtKg: gewichtVerschilKg,
    },
    doeltempoGewichtKgPerWeek: targetLossPerWeek != null ? -Math.abs(Number(targetLossPerWeek)) : null,
    dezeWeek: { van: thisMon, tot: todayISO, plan: current.plan, sessies: current.sessies, resterend },
  };
}

module.exports = {
  computeETLForActivity,
  computeETLForHevyWorkout,
  buildDailyETLSeries,
  computeLoadMetrics,
  projectWeekEndTSB, projectCtl, RACE_DAY_TSB_BAND, defaultWeeklyHours,
  computeStrengthMetrics,
  computeStrengthTrends,
  computeCalibrationFactor,
  rollingFtp, ftpForDate, ftpStatus, parseFtpTest, resolveFtpSettings, indoorFtp,
  activityZoneClassification, zoneToCategory,
  weeklyZoneBreakdown, classifyTrainingModel,
  performanceTrends,
  detectPlateau, detectOverreaching, STRENGTH_PLATEAU_REL,
  readinessScore, READINESS_PART_MAX,
  nutritionReadiness, NUTRITION_READINESS, nutritionWindow, nutritionDayComplete, NUTRITION_COMPLETE_DAY_KCAL,
  nutritionSummary, summarizeNutrition,
  macroTargets,
  sessionEnergyKcal, fuelClass, sessionFueling, dayFueling, FUEL_DAY_CARB_G_PER_KG, FUEL_DURING_BANDS,
  foodEntryNutrients, foodLogDayTotals, nutritionWithFoodLog,
  buildPersonalResponseModel,
  adaptiveWeekAdjustments,
  LEG_LOAD_CLASSES, NO_CYCLING_CEILING, isLegsSession, isPlannedLegsSession, isChosenWorkout, hevyWorkoutOptions, computeLegLoad, legLoadClass,
  legExerciseClass, legRpeFactor, legLoadHistory, estimatePlannedLegLoad, sessionTime, legLoadEvents,
  cyclingCeilingFromEvent, cyclingCeilingAt, cyclingCeilingForDate, cyclingCeilingsForPlan,
  computeTrainingPlan, computeMacrocycle, weekSchedule, accentForWeek, phaseForWeeksToEvent, weekDistribution, hoursTSSCap,
  EVENT_PRIORITIES, B_EVENT_WEEK_FACTOR, A_EVENT_MIN_SPACING_WEEKS, NO_EVENT_CONSTRAINT,
  normalizeGoalEvents, validateEventProfile, deriveEventProfile, eventProfileForWeek, eventWorkForWeek, EVENT_PROFILES, EVENT_PROFILE_BOUNDS, EVENT_PROFILE_FIELDS, EVENT_PROFILE_PRESETS, EVENT_PROFILE_SURFACES, EVENT_EFFORT_PATTERNS, eventDayConstraintForDate, postEventRecovery, mergeDayConstraint, goalEventWarnings, raceDayTSS, bTaperShareForWeek, RACE_IF_BANDS, EVENT_DAY_TSS_FALLBACK,
  goalEventsFrom, effectiveGoals,
  ZONE_IF, GOAL_PROFILES, DIST_BASE, LEVEL_CTL_BOUNDS, LEVEL_MIN_HISTORY_DAYS,
  deriveLevel, historyDaysOf, clampProfileParams, selectPeriodizationProfile, deriveMode,
  PLAN_ORIGIN_MONDAY, ROLLING_BLOCK_WEEKS,
  PHASE_RAMP_CTL, RECOVERY_LOAD_FACTOR, PYRAMIDAL_PHASE_DIST,
  computeFullState,
  isUnreliablePower,
  classifySession,
  classifySessionFromHR,
  computeHrTSS,
  strengthContextForActivity,
  DEFAULT_HR_MAX, HR_ZONE_LTHR_BOUNDS, hrZoneBounds, hrZoneOf, computeRideHrZones,
  POWER_ZONE_FTP_BOUNDS, powerZoneOf, routeZoneTrack,
  detectWorkIntervals, workBoutFloor, computeDistanceSplits, computeMeanMaxCurve, computeRideAnalysis,
  activityTrendContext, weekLoadSoFar, adjacentActivities,
  similarActivities, activityPlacement, intensityBand, workBoutSummary, INTENSITY_BANDS, deriveFixedRideRole, deriveFixedSessionRole,
  plannedSessionKind, previousPlannedSessionOfKind, boutExecution, plannedRemainingLoads, todayPlacement,
  activityPattern, progressComparison, weekReview,
  THRESHOLD_PEAKS_VERSION, lthrFor, computeThresholdPeaks, suggestThresholds,
  computeSleepMetrics,
  computeAerobicEfficiencyTrend, computeRunningEfficiencyTrend, RUN_EF_TREND,
  computeMMP,
  computeMMPFull,
  computeCriticalPower,
  computeWbal,
  powerProfileLevel, POWER_PROFILE_MALE, POWER_PROFILE_CATEGORIES, classifyRiderType,
  ENDURANCE_TYPES, STRENGTH_TYPES,
  computeWorkoutMuscleVolume, PRIMARY_WEIGHT, SECONDARY_WEIGHT, weeklyMuscleRegionVolume, workoutMuscleRegionVolume, MUSCLE_REGIONS,
  workoutCoachContext, isMultiJointLift, MUSCLE_SETS_WEEK_TARGET, muscleRegionVolumeByWeek, e1rmChange, weightByWeek,
  computeWorkoutStrengthSummary,
  gradeAdjustFactor, computeNGP,
  computeRunningLoad, computeRunningEF, computeRunningDecoupling,
  computeRunHrZones, computeEccentricLoad, knownFtpForDate, judgedTsb, preActivityForm,
  LOAD_MIN_HISTORY_DAYS, LOAD_STARTUP_DAYS,
  RUN_ZONE_BOUNDS, RUN_ZONE_IF, RUN_ZONE_NAMES,
  runZoneFromSpeedRatio, computeRunPaceZones, runZoneFromActivity,
  RUN_TYPES, RUN_ACWR_BAND, RUN_SPIKE_BAND,
  computeRunAcwr, longestRunDistance, classifyRunSpike,
  runMinutesInWeek,
  // Loopweek volgens de hardloopcanon (runPlan.js).
  ...runPlan,
  ...ridePlan,
  TAPER_LOAD_FACTOR, RACE_WEEK_LOAD_FACTOR,
};
