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

module.exports = { addDaysISO, weeklyLoadTotals, resolveModeInfo };
