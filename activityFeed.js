'use strict';
// Belasting per activiteit voor de Activiteiten-feed (M2). Rekent niets zelf:
// dezelfde aanroep als engine.buildDailyETLSeries (computeETLForActivity met
// ftpForDate over 60 dagen), zodat het getal per rij optelt tot de dagbelasting
// in de PMC. Geen kopie van de activiteit: de velden komen er los naast.
const engine = require('./engine');

function activityLoads(activities, settings) {
  const s = settings || {};
  const memo = {};
  const out = new Map();
  for (const a of activities || []) {
    const d = a.start_date?.split('T')[0];
    if (!d) continue;
    const ftp = (memo[d] ??= engine.ftpForDate(activities, s, d, 60));
    const r = engine.computeETLForActivity(a, s, ftp);
    out.set(a.id, { etl: r.etl, tssSource: r.tssSource || null });
  }
  return out;
}

// Krachtkolommen voor de feed (werksets, volume, RPE, beenbelasting): alleen engine-uitkomsten per workout
// (computeWorkoutStrengthSummary en computeLegLoad), niets nieuw gerekend.
function strengthRows(workouts, templatesById) {
  const out = new Map();
  for (const w of workouts || []) {
    if (w?.id == null) continue;
    const sum = engine.computeWorkoutStrengthSummary(w);
    const leg = engine.computeLegLoad(w, templatesById || {});
    out.set(w.id, {
      workingSets: sum.workingSets,
      tonnage: sum.tonnage,
      avgRPE: sum.avgRPE,
      legLoadClass: leg.countedSets > 0 ? leg.loadClass : null,
    });
  }
  return out;
}

// Velden die de frontend uit /api/strava/activities leest (Vandaag: laatste/recente activiteit en
// routesticker; Activiteiten: logboek, volume per week, filters). De ruwe Strava-detailrij en de
// MMP-curve gaan niet mee: MMP alleen al was ~78% van 15,7 MB. Leest de frontend een nieuw veld uit
// de feed, voeg het hier toe. Detail en MMP-curve hebben eigen endpoints.
const FEED_FIELDS = [
  'id', 'name', 'type', 'sport_type', 'start_date', 'start_date_local',
  'distance', 'moving_time', 'elapsed_time', 'total_elevation_gain', 'average_speed',
  'average_heartrate', 'max_heartrate', 'has_heartrate',
  'average_watts', 'weighted_average_watts', 'device_watts', 'device_name', 'trainer',
  'etl', 'tssSource',
];

// De route (summary_polyline) gebruikt alleen de Vandaag-tegel voor de laatste Strava-activiteit;
// hij gaat daarom alleen mee voor de nieuwste FEED_ROUTE_RECENT activiteiten (ruim boven de 1 à 3
// rijen die pickLatest toont). Over alle ~1450 ritten was het ~1,3 MB.
const FEED_ROUTE_RECENT = 10;

function feedRow(a, { withRoute = true } = {}) {
  const out = {};
  for (const k of FEED_FIELDS) if (a[k] !== undefined) out[k] = a[k];
  const poly = withRoute && a.map && a.map.summary_polyline;
  if (poly) out.map = { summary_polyline: poly };
  return out;
}

// Feedrijen voor een oplopend op start_date gesorteerde lijst: route alleen bij de nieuwste.
function feedRows(activities) {
  const list = activities || [];
  const routeFrom = list.length - FEED_ROUTE_RECENT;
  return list.map((a, i) => feedRow(a, { withRoute: i >= routeFrom }));
}

module.exports = { activityLoads, strengthRows, feedRow, feedRows, FEED_FIELDS, FEED_ROUTE_RECENT };
