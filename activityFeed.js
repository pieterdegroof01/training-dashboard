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

module.exports = { activityLoads };
