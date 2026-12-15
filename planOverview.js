'use strict';
// Pure helpers voor GET /api/plan/overview (M4, Planning-tab).
// Geen I/O en geen eigen klok: datum en nowMs komen van de aanroeper.

const { deriveMode } = require('./planner');

function addDaysISO(iso, n) {
  return new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
}

// Weektotalen van een dagreeks {YYYY-MM-DD: load}.
//   past:    de `weeksBack` volle weken vóór mondayISO, oudste eerst
//   current: maandag t/m todayISO van de lopende week
function weeklyLoadTotals(dailyETL, mondayISO, todayISO, weeksBack = 8) {
  const daily = dailyETL || {};
  const sum = (from, to) => {
    let t = 0;
    for (let d = from; d <= to; d = addDaysISO(d, 1)) t += Number(daily[d]) || 0;
    return Math.round(t);
  };
  const past = [];
  for (let w = weeksBack; w >= 1; w--) {
    const start = addDaysISO(mondayISO, -7 * w);
    past.push({ week_start: start, tss: sum(start, addDaysISO(start, 6)) });
  }
  return { past, current: { week_start: mondayISO, through: todayISO, tss: sum(mondayISO, todayISO) } };
}

// Welk doeltype de planner volgt en waarom. Spiegelt de mode-resolutie van
// goalsToGoalSet: een expliciete mode wint, anders deriveMode.
function resolveModeInfo(goals, currentWeight, nowMs) {
  const g = goals || {};
  if (g.mode && g.mode !== 'auto') return { mode: g.mode, source: 'manual', reason: 'zelf ingesteld' };
  const mode = deriveMode(g, currentWeight, nowMs);
  const reason = mode === 'event' ? 'er staat een event in de toekomst'
    : mode === 'fatloss' ? 'je zit meer dan 1 kg boven je doelgewicht'
    : 'geen event in de toekomst en geen gewichtsdoel onder je huidige gewicht';
  return { mode, source: 'auto', reason };
}

// Datums waarvoor de Week-tab een fietsplafond nodig heeft: elke plandag plus
// de twee kalenderdagen erna, en vier weken rond de lopende week (mondayISO).
// Zonder die aanvulling krijgt een rustdag na een beendag (geen sleutel in het
// weekplan, of een beensessie die alleen in Hevy staat) geen plafond.
function ceilingDatesForPlan(weekPlan, mondayISO = null) {
  const set = new Set();
  for (const d of Object.keys(weekPlan || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    set.add(d); set.add(addDaysISO(d, 1)); set.add(addDaysISO(d, 2));
  }
  if (mondayISO) for (let i = -28; i < 28; i++) set.add(addDaysISO(mondayISO, i));
  return [...set].sort();
}

// C8: gewichtsdoel met een eigen datum, los van de prestatiedoelen. Puur
// rekenwerk: kg per week die nodig is om op de doeldatum te zijn, en of dat
// sneller is dan 0,7% lichaamsgewicht per week (Garthe et al. 2011, canon
// "Macrodoelen bij concurrent training"). Geen datum of geen gewicht: null.
function weightGoalInfo(goals, currentWeight, todayISO) {
  const g = goals || {};
  const m = g.weightTarget ? String(g.weightTarget).match(/[\d.]+/) : null;
  const target = m ? parseFloat(m[0]) : null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(g.weightTargetDate || '')) ? g.weightTargetDate : null;
  if (target == null || isNaN(target)) return null;
  const out = { target, date, requiredPerWeek: null, aboveGuideline: false };
  if (date && currentWeight > 0 && date > todayISO) {
    const weeks = (Date.parse(date) - Date.parse(todayISO)) / (7 * 86400000);
    const perWeek = (currentWeight - target) / weeks;
    if (perWeek > 0) {
      out.requiredPerWeek = Math.round(perWeek * 100) / 100;
      out.aboveGuideline = perWeek > currentWeight * 0.007;
    }
  }
  return out;
}

module.exports = { addDaysISO, weeklyLoadTotals, resolveModeInfo, weightGoalInfo, ceilingDatesForPlan };
