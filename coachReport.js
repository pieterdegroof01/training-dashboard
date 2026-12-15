'use strict';
// Pure helpers voor de Coach-tab (M6): GET /api/coach en POST /api/coach/report.
// Geen I/O en geen eigen klok: datum en invoer komen van de aanroeper.
// Hier wordt niets trainingswetenschappelijks berekend; alles komt uit
// computeFullState. Deze module ordent, aggregeert en bepaalt of het bewaarde
// weekrapport nog klopt bij de huidige staat (de vingerafdruk).

const { addDaysISO } = require('./planOverview');
const aiBlock = require('./aiBlock');

// Versie van het rapportformaat; hoger nummer = bewaarde rapporten verlopen.
const REPORT_VERSION = 2;

const SECTION_TITLES = ['Vorige week', 'Samenhang', 'Duurtraining', 'Kracht', 'Voeding en gewicht', 'Sessies deze week', 'Rode vlaggen'];

// ACWR-status met dezelfde drempels als detectOverreaching (settings.alerts).
function acwrStatus(acwr, alerts) {
  const a = Number(acwr);
  if (!Number.isFinite(a) || a <= 0) return null;
  const warn = alerts?.acwrWarn ?? 1.3, crit = alerts?.acwrCrit ?? 1.5;
  if (a > crit) return 'spike';
  if (a > warn) return 'verhoogd';
  if (a < 0.8) return 'laag';
  return 'normaal';
}

// Intensiteitsverdeling over de laatste `weeks` weken van zoneBreakdown,
// gewogen op minuten; het model komt uit de classificatie van de engine.
function distributionOverWeeks(zoneBreakdown, classify, weeks = 8) {
  const rows = (zoneBreakdown || []).slice(-weeks).filter(r => r && r.totalMin > 0);
  const low = rows.reduce((t, r) => t + (r.lowMin || 0), 0);
  const mid = rows.reduce((t, r) => t + (r.midMin || 0), 0);
  const high = rows.reduce((t, r) => t + (r.highMin || 0), 0);
  const total = low + mid + high;
  if (!total) return null;
  return {
    weeks: rows.length,
    lowPct: Math.round(low / total * 100), midPct: Math.round(mid / total * 100), highPct: Math.round(high / total * 100),
    model: classify(low / total, mid / total, high / total),
  };
}

// Dagelijkse TSB van de laatste `days` dagen t/m todayISO uit enduranceMetrics.history.
function tsbSeries(history, todayISO, days = 56) {
  const h = history || {};
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = addDaysISO(todayISO, -i);
    const v = h[d]?.tsb;
    out.push({ date: d, tsb: Number.isFinite(Number(v)) && v !== null ? Number(v) : null });
  }
  return out;
}

// Voorstellen van adaptiveWeekAdjustments voor vandaag t/m zondag.
function weekAdjustments(adaptivePlan, todayISO, sundayISO) {
  const out = [];
  for (const [date, sessions] of Object.entries(adaptivePlan || {}).sort((a, b) => a[0].localeCompare(b[0]))) {
    if (date < todayISO || date > sundayISO) continue;
    for (const s of sessions || []) {
      if (!s || !s.suggestion) continue;
      out.push({ date, type: s.type || null, split: s.split || null, title: s.title || s.description || null, suggestion: s.suggestion, reason: s.reason || null });
    }
  }
  return out;
}

const band = (v, size) => (Number.isFinite(Number(v)) ? Math.floor(Number(v) / size) * size : null);

// De vingerafdruk: alles waardoor het weekrapport iets anders zou moeten zeggen.
// Banden in plaats van ruwe getallen, zodat een TSB van -14 naar -13 geen nieuw
// rapport oplevert, maar een nieuwe rit, een ander overreaching-niveau of een
// gewijzigd weekplan wel.
function coachFingerprint(input) {
  const { state, mondayISO, todayISO, sundayISO, weekPlan, lastActivity, lastHevyDate, alerts } = input;
  const em = state?.enduranceMetrics || {};
  const planKey = Object.entries(weekPlan || {})
    .filter(([d]) => d >= mondayISO && d <= sundayISO)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([d, ss]) => d + ':' + (ss || []).map(s => [s.type, s.split, s.duration, s.title].join('/')).join(','))
    .join(';');
  const parts = {
    v: REPORT_VERSION,
    week: mondayISO,
    readiness: band(state?.readiness?.total, 10),
    tsb: band(em.tsb, 5),
    acwr: acwrStatus(em.acwr, alerts),
    overreaching: state?.overreaching?.level || 'none',
    plateaus: (state?.plateaus || []).map(p => p.domain + (p.exercise ? ':' + p.exercise : '')).sort().join('|'),
    adjustments: weekAdjustments(state?.adaptivePlan, todayISO, sundayISO).map(a => a.date + ':' + a.suggestion).join('|'),
    plan: planKey,
    activity: lastActivity ? String(lastActivity.id) : '',
    hevy: lastHevyDate || '',
  };
  return { parts, key: JSON.stringify(parts) };
}

const DAY = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
const MON = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
function shortDate(iso) {
  const d = new Date(iso + 'T12:00:00Z');
  return DAY[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MON[d.getUTCMonth()];
}
const ACT_NOUN = { Ride: 'rit', VirtualRide: 'rit', GravelRide: 'rit', MountainBikeRide: 'rit', Run: 'loop', TrailRun: 'loop', VirtualRun: 'loop' };

// Waarom er een nieuw rapport is: de eerste wijziging in volgorde van gewicht.
function refreshReason(prev, next, lastActivity) {
  if (!prev) return 'eerste rapport van deze week';
  if (prev.week !== next.week) return 'nieuwe week';
  if (prev.v !== next.v) return 'nieuwe opzet van het rapport';
  if (prev.activity !== next.activity && lastActivity) {
    const noun = ACT_NOUN[lastActivity.type] || 'activiteit';
    return 'na je ' + noun + ' van ' + shortDate(String(lastActivity.start_date).slice(0, 10));
  }
  if (prev.hevy !== next.hevy) return 'na je krachtsessie';
  if (prev.overreaching !== next.overreaching) return 'overreaching-niveau veranderd';
  if (prev.plan !== next.plan) return 'weekplan aangepast';
  if (prev.acwr !== next.acwr) return 'ACWR-status veranderd';
  if (prev.tsb !== next.tsb) return 'vorm veranderd';
  if (prev.readiness !== next.readiness) return 'readiness veranderd';
  if (prev.plateaus !== next.plateaus) return 'plateau veranderd';
  if (prev.adjustments !== next.adjustments) return 'nieuwe aanpassing van de engine';
  return 'bijgewerkt';
}

// JSON-antwoord van het model naar {prioriteit, secties[6]}; null als het niet klopt.
function parseCoachReport(text) {
  if (!text) return null;
  const s = String(text).replace(/```(?:json)?/gi, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  let obj;
  try { obj = JSON.parse(s.slice(a, b + 1)); } catch { return null; }
  const prio = typeof obj.prioriteit === 'string' ? obj.prioriteit.trim() : '';
  if (!prio || !Array.isArray(obj.secties)) return null;
  const secties = SECTION_TITLES.map((titel, i) => {
    const src = obj.secties.find(x => x && String(x.titel || '').toLowerCase() === titel.toLowerCase()) || obj.secties[i] || {};
    return {
      titel,
      samenvatting: String(src.samenvatting || '').trim(),
      tekst: String(src.tekst || '').trim(),
      actie: String(src.actie || '').trim(),
    };
  });
  if (secties.some(x => !x.samenvatting)) return null;
  return { prioriteit: prio, secties };
}

// Controleert elk tekstveld zin voor zin met de gedeelde cijfercontrole van
// aiBlock: een getal moet tussen [[ ]] staan, in het contextobject voorkomen en
// niet al in een tegel op Coach staan (shown), anders valt de zin weg. Een
// samenvatting die helemaal wegvalt, wordt de eerste goede zin van de tekst.
// De prioriteit mag geen getal bevatten. null als er niets bruikbaars overblijft.
function verifyCoachReport(report, context, shown = []) {
  if (!report) return null;
  const allowed = aiBlock.collectNumbers(context);
  const shownSet = new Set(shown.map(aiBlock.canonNumber).filter(v => v != null));
  const dropped = [];
  const check = t => { const v = aiBlock.verifyText(t, allowed, shownSet); dropped.push(...v.dropped); return v.text; };
  let prioriteit = String(report.prioriteit || '').trim();
  if (/\d/.test(prioriteit.replace(/\p{L}\d/gu, '').replace(/\[\[|\]\]/g, ''))) prioriteit = '';
  prioriteit = aiBlock.stripMarks(prioriteit);
  const secties = report.secties.map(s => {
    const tekst = String(s.tekst || '').split(/\n\s*\n/).map(p => check(p)).filter(Boolean).join('\n\n');
    let samenvatting = check(s.samenvatting);
    if (!samenvatting && tekst) samenvatting = tekst.split(/(?<=[.!?])\s+/)[0];
    return { titel: s.titel, samenvatting, tekst, actie: check(s.actie) };
  }).filter(s => s.samenvatting);
  if (!prioriteit || !secties.length) return null;
  return { report: { prioriteit, secties }, dropped };
}

// Het rapport van een eerdere week waar het nieuwe rapport op terugkijkt: het
// bewaarde rapport als dat van een eerdere week is, anders het eerder apart
// bewaarde vorige rapport. Alleen prioriteit en acties gaan mee.
function previousWeekReport(saved, savedPrev, mondayISO) {
  const pick = e => (e && e.report && e.parts?.week && e.parts.week < mondayISO ? e : null);
  const e = pick(saved) || pick(savedPrev);
  if (!e) return null;
  return {
    week: e.parts.week,
    prioriteit: aiBlock.stripMarks(e.report.prioriteit),
    acties: (e.report.secties || []).filter(s => s.actie).map(s => ({ onderdeel: s.titel, actie: aiBlock.stripMarks(s.actie) })),
  };
}

module.exports = {
  REPORT_VERSION, verifyCoachReport, previousWeekReport,
  SECTION_TITLES, acwrStatus, distributionOverWeeks, tsbSeries, weekAdjustments,
  coachFingerprint, refreshReason, parseCoachReport, shortDate,
};
