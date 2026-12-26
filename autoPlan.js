'use strict';
// autoPlan.js — Wekelijkse automatische plannerrun (PM2). De beslissing is puur;
// server.js levert de gebruikers en de plannerrun en roept tick() elk uur aan.

const { addDaysISO } = require('./planOverview');
const { hasWeekPattern } = require('./availability');
const { getMondayOf } = require('./planner');
const { skeletonForWeek } = require('./planWeek');
const { CANON_REGELS } = require('./canonConstants.generated');

// 18:00 in Nederland in de winter, 19:00 in de zomer: de zondag is dan
// grotendeels gedaan en de nieuwe week staat klaar voor maandagochtend.
const SUNDAY_HOUR_UTC = 17;

// Volgt de planner de hardloop- en fietscanon (domeinen LOP en FIE) al helemaal?
// Een regel die de engine nog niet uitvoert draagt engine_volgt in het register.
// Tot die tijd kan solveWeek een beginner te veel en te hard laten trainen.
function runRulesReady(rules = CANON_REGELS) {
  const of = domein => Object.entries(rules).filter(([id]) => id.startsWith(domein + '-'));
  return ['LOP', 'FIE'].every(d => of(d).length > 0 && !of(d).some(([, r]) => r.engine_volgt));
}

// De week die nu automatisch gepland mag worden: zondagavond de volgende week;
// maandag de lopende week, als vangnet voor een gemiste zondag. Andere dagen
// null, zodat een patroon dat halverwege de week wordt ingevuld die week niet
// ongevraagd vult.
function autoPlanTarget(nowMs) {
  const now = new Date(nowMs);
  const monday = getMondayOf(now.toISOString().slice(0, 10));
  if (now.getUTCDay() === 0 && now.getUTCHours() >= SUNDAY_HOUR_UTC) return addDaysISO(monday, 7);
  return now.getUTCDay() === 1 ? monday : null;
}

// Maandag van de week die voor deze gebruiker nog gepland moet worden, of null.
// De eigenaar plant altijd zelf. Een week die al gepland is (met de hand of
// automatisch) blijft staan; wie bewust volgende maandag begint, krijgt de
// lopende week er niet bij.
function weekToAutoPlan(user, isOwner, nowMs) {
  const monday = autoPlanTarget(nowMs);
  const pattern = user && user.settings && user.settings.weekPattern;
  if (!monday || isOwner || !hasWeekPattern(pattern) || (pattern.from && pattern.from > monday)) return null;
  if ([monday, addDaysISO(monday, 7)].some(m => skeletonForWeek(user.plan_skeleton, m))) return null;
  return monday;
}

// Is dit account de eigenaar? Gooit een fout als de eigenaar niet zeker vaststaat
// (databasefout, of AUTH_USERNAME hoort bij geen account en getDefaultUser viel
// terug op het eerste). tick() slaat het account dan over: liever geen plan dan
// het plan van de eigenaar overschrijven.
async function isOwnerStrict(userId, getDefaultUser, ownerUsername) {
  const owner = await getDefaultUser();
  if (!ownerUsername || owner.username !== ownerUsername) throw new Error('eigenaar niet vast te stellen via AUTH_USERNAME');
  return String(owner.id) === String(userId);
}

// deps: { enabled, runRulesReady, listUserIds, getUser, isOwnerId, generate, log }
// Twee sloten, allebei nodig: enabled is de schakelaar per omgeving
// (AUTO_WEEKPLAN=1), runRulesReady volgt uit het canonregister en is met geen
// enkele instelling te omzeilen.
function createAutoPlan(deps) {
  const log = deps.log || console;
  let busy = false;
  const blockedBy = !deps.runRulesReady ? 'de planner volgt nog niet alle hardloopregels uit de canon (LOP, engine_volgt)'
    : !deps.enabled ? 'AUTO_WEEKPLAN staat niet op 1' : null;

  async function tick(nowMs = Date.now()) {
    if (blockedBy || busy || !autoPlanTarget(nowMs)) return [];
    busy = true;
    const planned = [];
    try {
      for (const id of await deps.listUserIds()) {
        try {
          const monday = weekToAutoPlan(await deps.getUser(id), await deps.isOwnerId(id), nowMs);
          if (!monday) continue;
          const r = await deps.generate(id, monday);
          if (r && r.skeleton) planned.push({ id, monday });
        } catch (e) { log.warn(`Automatisch weekplan gebruiker ${id}:`, e.message); }
      }
    } finally { busy = false; }
    if (planned.length) log.info(`Automatisch weekplan: ${planned.length} gebruiker(s) gepland`);
    return planned;
  }
  // Eén regel voor het log bij het opstarten: wie de run zou overslaan of plannen.
  async function describe() {
    const parts = [];
    for (const id of await deps.listUserIds()) {
      let who;
      try { who = await deps.isOwnerId(id) ? 'eigenaar, overgeslagen' : 'doet mee'; }
      catch (e) { who = `overgeslagen: ${e.message}`; }
      parts.push(`gebruiker ${id} ${who}`);
    }
    return `Automatisch weekplan ${blockedBy ? `uit (${blockedBy})` : 'aan'}; accounts met weekpatroon: ${parts.join(', ') || 'geen'}`;
  }
  return { tick, describe, blockedBy };
}

module.exports = { runRulesReady, isOwnerStrict, autoPlanTarget, weekToAutoPlan, createAutoPlan, SUNDAY_HOUR_UTC };
