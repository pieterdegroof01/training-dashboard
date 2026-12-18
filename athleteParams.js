// athleteParams.js
// Leeskant van de learning-ready planner. Geeft de atleet-variabele knoppen terug die
// de planner consumeert. Vandaag: populatie-priors uit de spec. Zodra de leerlaag (Laag 4)
// athlete_model_params vult, mengt deze module geleerde waarden eroverheen met shrinkage
// richting de prior op basis van sample_size. Geen knop wordt in de planner gehardcodeerd.
// db wordt pas in getAthleteParams geladen: engine.js leest POPULATION_PRIORS
// als defaults voor de periodisering (C5j) en blijft zo vrij van I/O.

// Atleet-variabele scalars die de leerlaag personaliseert. Universele constanten
// (zoneverdelingen, taperpercentages) horen NIET hier maar in de planner zelf.
// Periodiseringspriors komen uit het regelregister (docs/canon/regels/PER.json):
// canon:PER-02 canon:PER-06 canon:PER-14 canon:PER-23
const CANON = require('./canonConstants.generated');

const POPULATION_PRIORS = {
  rampCapCtlPerWeek: CANON.RAMP_CAP_CTL_PER_WEEK,
  loadWeeksBeforeRecovery: CANON.LOAD_WEEKS_BEFORE_RECOVERY,
  ctlTimeConstantDays: 42,
  atlTimeConstantDays: 7,
  minTsbForQuality: -25,
  // Interferentie kracht-duur bij lopen. Wilson et al. 2012 (meta-analyse):
  // hardlopen na/voor krachttraining geeft wél significante krachtdecrementen,
  // fietsen niet. De 1.5-2x-weging is semi-kwantitatief, geen gepubliceerde
  // multiplier — vandaar een band i.p.v. één vaste waarde. De 6-uursondergrens
  // is de harde fysiologische bodem uit dezelfde literatuur; 24u is de voorkeur
  // waarbinnen het effect grotendeels weg is; EIMD (spierschade door
  // excentrische belasting, bv. downhill) verlengt dat tot 48u.
  runInterferenceWeight:   1.75,   // band 1.5-2.0, relatief aan fietsen = 1.0
  minHoursRunToLegs:          6,   // harde fysiologische ondergrens
  preferredHoursRunToLegs:   24,
  eimdRecoveryHours:         48,   // na loop met eccentricFlag, vóór zware legs
  maxHitSessionsPerWeek: CANON.MAX_HIT_SESSIONS_PER_WEEK,
  minHoursBetweenHit: CANON.MIN_HOURS_BETWEEN_HIT,
  timeBudgetHighMinHours: CANON.TIME_BUDGET_HIGH_MIN_HOURS,
  timeBudgetModerateMinHours: CANON.TIME_BUDGET_MODERATE_MIN_HOURS,
};

// Shrinkage: blended = prior + (learned - prior) * w, met w = n / (n + K).
// Bij n = 0 -> w = 0 -> exact de prior. K conservatief gekozen.
const SHRINKAGE_K = 10;

async function getAthleteParams(userId) {
  const priors = { ...POPULATION_PRIORS };
  let learned = null;
  try { learned = await require('./db').getLearnedParams(userId); } catch (e) { learned = null; }
  if (!learned || !learned.params || learned.sample_size <= 0) {
    return { ...priors, paramSource: 'population_prior' };
  }
  const n = learned.sample_size;
  const w = n / (n + SHRINKAGE_K);
  const out = { ...priors };
  for (const key of Object.keys(priors)) {
    const lv = learned.params[key];
    if (typeof lv === 'number' && typeof priors[key] === 'number') {
      out[key] = priors[key] + (lv - priors[key]) * w;
    }
  }
  out.paramSource = 'learned';
  out.shrinkageWeight = w;
  return out;
}

module.exports = { getAthleteParams, POPULATION_PRIORS };
