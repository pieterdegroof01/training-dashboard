'use strict';
// MU4: wie de atleet is, afgeleid uit de eigen trainingsdata in plaats van een
// vaste zin in de prompts ("fietst, hardloopt en krachttraint"). De volgorde
// van de sporten volgt de trainingsuren van de laatste twaalf weken; zonder
// data noemt de beschrijving geen sporten.

const RIDE_TYPES = new Set(['Ride', 'VirtualRide', 'GravelRide', 'MountainBikeRide', 'EBikeRide']);
const RUN_TYPES = new Set(['Run', 'TrailRun', 'VirtualRun']);
const STRENGTH_TYPES = new Set(['WeightTraining', 'Workout']);

const VERB = { ride: 'fietst', run: 'hardloopt', strength: 'krachttraint' };
const NOUN = { ride: 'fietsen', run: 'hardlopen', strength: 'kracht' };

// Uren per sport in het venster [today - weeks*7, today]. Kracht uit Hevy als
// daar workouts staan, anders uit Strava-krachtsessies (geen dubbeltelling).
function sportHours(activities, hevyWorkouts, todayISO, weeks = 12) {
  const end = new Date(todayISO + 'T23:59:59Z').getTime();
  const start = end - weeks * 7 * 864e5;
  const inWindow = iso => {
    const t = new Date(iso).getTime();
    return Number.isFinite(t) && t >= start && t <= end;
  };
  const h = { ride: 0, run: 0, strength: 0 };
  let stravaStrength = 0;
  for (const a of activities || []) {
    if (!a || !inWindow(a.start_date)) continue;
    const hours = (Number(a.moving_time) || 0) / 3600;
    const type = a.sport_type && (RIDE_TYPES.has(a.sport_type) || RUN_TYPES.has(a.sport_type)) ? a.sport_type : a.type;
    if (RIDE_TYPES.has(type)) h.ride += hours;
    else if (RUN_TYPES.has(type)) h.run += hours;
    else if (STRENGTH_TYPES.has(type)) stravaStrength += hours;
  }
  let hevy = 0, hevyCount = 0;
  for (const w of hevyWorkouts || []) {
    if (!w || !inWindow(w.start_time)) continue;
    const dur = (new Date(w.end_time).getTime() - new Date(w.start_time).getTime()) / 3600e3;
    hevy += Number.isFinite(dur) && dur > 0 ? dur : 0;
    hevyCount++;
  }
  h.strength = hevyCount ? hevy : stravaStrength;
  return h;
}

// Hoofdsport van de duurtraining voor de planner (canon:PER-24): de sport met
// de meeste uren in het venster. Te weinig loopuren of gelijke stand: fietsen.
// ownChoice (settings.mainSport): eigen opgave, telt alleen zonder gesporte uren.
function mainEnduranceSport(activities, todayISO, weeks, ownChoice = null) {
  const { ride, run } = sportHours(activities, [], todayISO, weeks);
  if (!(ride > 0) && !(run > 0)) return ownChoice === 'running' ? 'running' : 'cycling';
  return run >= 0.5 && run > ride ? 'running' : 'cycling';
}

// Sporten met minstens een half uur in het venster, aflopend op uren.
function sportOrder(hours) {
  return Object.keys(hours).filter(k => hours[k] >= 0.5).sort((a, b) => hours[b] - hours[a]);
}

function joinNl(words) {
  if (words.length <= 1) return words.join('');
  return words.slice(0, -1).join(', ') + ' en ' + words[words.length - 1];
}

// Bijzin na "een ... atleet", bijvoorbeeld
// "hybride atleet die vooral hardloopt en daarnaast fietst en krachttraint".
// "vooral" alleen als de grootste sport ruim (≥ 1,5 x) boven de tweede ligt.
function describeAthlete(hours) {
  const order = sportOrder(hours);
  if (!order.length) return 'atleet die nog weinig trainingsdata heeft';
  const kind = order.length > 1 ? 'hybride atleet' : 'atleet';
  if (order.length === 1) return `${kind} die ${VERB[order[0]]}`;
  const [first, ...rest] = order;
  if (hours[first] >= 1.5 * hours[rest[0]]) {
    return `${kind} die vooral ${VERB[first]} en daarnaast ${joinNl(rest.map(s => VERB[s]))}`;
  }
  return `${kind} die ${joinNl(order.map(s => VERB[s]))}`;
}

// Korte vorm voor tussen haakjes: "(hardlopen, fietsen, kracht)".
function sportList(hours) {
  return sportOrder(hours).map(s => NOUN[s]).join(', ');
}

function athleteProfile(activities, hevyWorkouts, todayISO) {
  const hours = sportHours(activities, hevyWorkouts, todayISO);
  return { hours, order: sportOrder(hours), description: describeAthlete(hours), sports: sportList(hours) };
}

module.exports = { sportHours, mainEnduranceSport, sportOrder, describeAthlete, sportList, athleteProfile };
