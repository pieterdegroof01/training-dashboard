'use strict';
// coachApply.js — Toepassen en ongedaan maken van coachvoorstellen (M6c).
// Puur: geen I/O en geen eigen klok. De server laadt de verse user, geeft het
// weekplan, de beschikbaarheid en de ankers (FTP, drempeltempo) mee, en
// schrijft het resultaat zelf weg.
//
// De AI levert alleen de actie en de duur die de atleet vroeg; blokken, TSS,
// zones en titels komen hier uit de plannerbouwers (planner.buildSession en
// buildRunSession), het fietsplafond uit engine.legLoadEvents en
// cyclingCeilingForDate (C5m: beenbelasting uit Hevy en geplande sessies).
// Uitgevoerde sessies raakt Toepassen nooit aan; vaste sessies (M4b) alleen via
// vaste_sessie_overslaan en vaste_sessie_wijzigen, die de vaste sessie zelf
// (users.patterns) aanpassen en de instanties met de planner opnieuw zetten.

const engine = require('./engine');
const planner = require('./planner');
const { snapshot, sessionLabel } = require('./coachChat');
const { sameDay } = require('./planAdjust');

const COACH_SOURCE = 'coach';
const REBUILD_SOURCES = new Set(['planner', COACH_SOURCE]);
const FILL_TSS = 10000;          // vult de opgegeven duur volledig; de duur is de grens
const MIN_SESSION_MIN = 15;
const SNAPSHOT_KEYS = ['type', 'split', 'title', 'duration', 'targetTSS'];
const DAY = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
const dayLabel = iso => DAY[new Date(iso + 'T12:00:00Z').getUTCDay()] + ' ' + Number(iso.slice(8, 10));

const isDone = s => !!s && (s.completionScore !== undefined || !!s.matchedActivityId || !!s.missed || !!s.unplanned);
const isFixed = s => !!s && s.source === 'fixed';
const isRebuildable = s => !!s && REBUILD_SOURCES.has(s.source) && !isDone(s);
const FIXED_ACTIONS = new Set(['vaste_sessie_overslaan', 'vaste_sessie_wijzigen']);
const FIXED_WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

function sameSnapshot(s, snap) {
  if (!s || !snap) return false;
  const cur = snapshot(s);
  return SNAPSHOT_KEYS.every(k => (cur[k] ?? null) === (snap[k] ?? null));
}

// Zone als getal voor het plafond. Sweetspot rekent als Z3 (canon, sectie
// "Concurrent training: fietsen en krachttraining combineren": sweetspot kan
// vanaf 48 uur, net als het Z3-plafond van engine.cyclingCeilingForDays).
function blockZoneNum(b) {
  if (!b) return 0;
  if (b._tssZone === 'SS') return 3;
  return Number(String(b._tssZone || b.zone || '').replace(/\D/g, '')) || 0;
}
function sessionZoneNum(s) {
  const bl = Array.isArray(s?.blokken) ? s.blokken : [];
  return bl.length ? Math.max(...bl.map(blockZoneNum)) : null;
}

// Sessietype voor de plannerbouwers, afgeleid uit het zwaarste werkblok.
function inferSessionType(s) {
  const work = (s.blokken || []).filter(b => b.type === 'work');
  if (!work.length) return 'endurance';
  const top = work.reduce((a, b) => (blockZoneNum(b) > blockZoneNum(a) ? b : a));
  if (top._tssZone === 'SS') return 'sweetspot';
  const z = blockZoneNum(top);
  if (z <= 1) return 'recovery';
  if (z === 2) return 'endurance';
  if (z === 3) return 'tempo';
  if (z === 4) return 'threshold';
  if (z === 5) return 'vo2max';
  return planner.sessionModality(s) === 'running' ? 'repetition' : 'vo2max';
}

function sessionDuration(s) {
  if (Array.isArray(s.blokken) && s.blokken.length) return planner.calcSessionDuration(s.blokken);
  return Number(s.duration) || 0;
}

function coachMeta(s, ctx, actie) {
  const base = { ...s };
  delete base.tss; delete base.duur_min;
  if (REBUILD_SOURCES.has(s.source)) base.source = COACH_SOURCE;
  base.coach = { messageId: ctx.messageId ?? null, actie };
  return base;
}

// Waarom een loop niet opnieuw te bouwen is. canon:LOP-12: een training van het
// beginnersschema ligt vast; herhalen of overslaan kan, inkorten niet.
const noRebuildReason = s => (s.runWalk
  ? 'Een training uit het beginnersschema ligt vast en is al rustig. Verplaats hem of sla hem over.'
  : 'Zonder drempeltempo kan de planner deze loop niet opnieuw opbouwen. Vul het drempeltempo in onder Instellingen.');

// Bouwt een duursessie opnieuw met de plannerbouwers. Geeft null als dat niet
// kan (tempowerk zonder drempeltempo, beginnersschema).
function rebuildEndurance(s, date, sessionType, targetTSS, maxDur, ctx, actie) {
  const mod = planner.sessionModality(s);
  if (s.runWalk) return null;
  if (sessionType === 'strides') sessionType = 'recovery';
  if (s.sessionType === 'first_interval') sessionType = 'endurance'; // canon:FIE-07: past het blok niet, dan rustig
  const build = type => (mod === 'running'
    ? planner.buildRunSession(date, type, targetTSS, maxDur, ctx.thresholdPace)
    : planner.buildSession(date, type, targetTSS, maxDur, ctx.ftp));
  let built = build(sessionType);
  if (built && built.duration > maxDur && sessionType !== 'endurance' && sessionType !== 'recovery') built = build('endurance');
  if (!built) return null;
  // De bouwer zet source 'planner' en aiGenerated; de herkomst blijft herkenbaar.
  const out = { ...coachMeta(s, ctx, actie), ...built, date };
  if (built.sessionType !== s.sessionType) delete out.runQuality;
  // canon:PLA-04: een ingekorte harde sessie telt als deels gedaan, zodat de volgende
  // keer dezelfde stap terugkomt. Wordt hij rustig, dan is de stap niet gemaakt.
  if (out.planStep && built.sessionType === s.sessionType && !s.recoveryHit) out.planStep = { ...s.planStep, ingekort: true };
  else delete out.planStep;
  if (built.sessionType !== s.sessionType) { delete out.workout; delete out.selectie; }
  delete out.recoveryHit;
  if (REBUILD_SOURCES.has(s.source)) out.source = COACH_SOURCE;
  else if (s.source === undefined) delete out.source;
  else out.source = s.source;
  if (!s.aiGenerated && !REBUILD_SOURCES.has(s.source)) delete out.aiGenerated;
  return out;
}

function shorten(s, date, minutes, ctx, actie) {
  const mod = planner.sessionModality(s);
  if (mod === 'cycling' || mod === 'running') {
    const tss = Number(s.targetTSS) > 0 ? Number(s.targetTSS) : FILL_TSS;
    return rebuildEndurance(s, date, inferSessionType(s), tss, minutes, ctx, actie);
  }
  return { ...coachMeta(s, ctx, actie), date, duration: minutes };
}

// Zoekt de sessie van een wijziging. Eerst op index; staat daar iets anders,
// dan de enige sessie op die dag met dezelfde momentopname (index verschoven
// doordat een andere sessie weg is). Anders: conflict.
function locate(plan, w) {
  const day = plan[w.datum] || [];
  if (sameSnapshot(day[w.sessie], w.momentopname)) return day[w.sessie];
  const hits = day.filter(s => sameSnapshot(s, w.momentopname));
  return hits.length === 1 ? hits[0] : null;
}

// Controleert of het voorstel nog op het huidige weekplan past. Retourneert
// een lijst conflicten in woorden; leeg betekent toepasbaar.
function checkProposal(weekPlan, proposal, { todayISO, patterns = null }) {
  const fixedIds = new Set(planner.normalizeFixedSessions(patterns || []).map(f => f.id));
  const conflicts = [];
  for (const w of proposal?.wijzigingen || []) {
    const c = reden => conflicts.push({ id: w.id, reden });
    if (w.datum < todayISO) { c(dayLabel(w.datum) + ' ligt inmiddels in het verleden.'); continue; }
    if (w.actie === 'beschikbaarheid') continue;
    const s = locate(weekPlan, w);
    if (!s) { c('De sessie ' + (w.van ? '"' + w.van + '" ' : '') + 'op ' + dayLabel(w.datum) + ' is sinds het voorstel veranderd of verwijderd.'); continue; }
    if (isDone(s)) { c((w.van || 'De sessie') + ' op ' + dayLabel(w.datum) + ' is al uitgevoerd of afgesloten.'); continue; }
    if (FIXED_ACTIONS.has(w.actie)) {
      if (!isFixed(s) || !fixedIds.has(s.fixedId)) c('De vaste sessie op ' + dayLabel(w.datum) + ' bestaat niet meer.');
      continue;
    }
    if (isFixed(s)) { c((w.van || 'De sessie') + ' op ' + dayLabel(w.datum) + ' is een vaste sessie; die pas je aan onder Planning.'); continue; }
    if (w.actie === 'verplaatsen' && w.naar_datum < todayISO) c('De nieuwe dag ' + dayLabel(w.naar_datum) + ' ligt inmiddels in het verleden.');
  }
  return conflicts;
}

// Beschikbaarheid van één dag naar de gevraagde minuten. Bestaande slots
// houden hun modaliteiten en tijd; zonder slot wordt het één fietsslot, zoals
// de Week-tab een nieuw slot begint.
function availabilitySlots(current, minutes) {
  if (minutes <= 0) return [];
  const slots = (current || []).map(s => ({ minutes: Number(s.minutes) || 0, modalities: s.modalities || ['cycling'], time_of_day: s.time_of_day ?? null }));
  if (!slots.length) return [{ minutes, modalities: ['cycling'], time_of_day: null }];
  let total = slots.reduce((t, s) => t + s.minutes, 0);
  if (total < minutes) { slots[0].minutes += minutes - total; return slots; }
  for (let i = slots.length - 1; i >= 0 && total > minutes; i--) {
    const cut = Math.min(slots[i].minutes, total - minutes);
    slots[i].minutes -= cut; total -= cut;
  }
  return slots.filter(s => s.minutes > 0);
}

/**
 * Past een voorstel toe op een kopie van het weekplan.
 * ctx: { todayISO, nowMs, ftp, thresholdPace, messageId, slotsByDate: { date: slots[] },
 *        progression,  (WB5: workoutniveaus voor een nieuw format bij omgeving)
 *        hevyWorkouts, templatesById,  (die twee voeden het fietsplafond)
 *        patterns, fixedCtx,  (vaste sessies en hun weekcontext)
 *        activities, settings }  (optioneel: rol van een gewijzigde vaste sessie opnieuw afleiden)
 * Retourneert { conflicts } of { weekPlan, slots: { date: slots[] }, notes, before, after,
 *   environment?: { date: 'binnen'|'buiten' } }.
 * before/after bevatten alleen de dagen die echt veranderden (voor Ongedaan maken).
 */
function applyProposal(weekPlan, proposal, ctx) {
  const conflicts = checkProposal(weekPlan, proposal, ctx);
  if (conflicts.length) return { conflicts };

  const original = weekPlan || {};
  let plan = JSON.parse(JSON.stringify(original));
  const patternsBefore = planner.normalizeFixedSessions(ctx.patterns || []);
  let patterns = patternsBefore.map(f => ({ ...f }));
  const notes = [];
  const touched = new Set();
  const slotsOut = {};
  const environment = {};
  const changes = proposal.wijzigingen || [];

  // Referenties vastleggen vóór de eerste mutatie: indexen schuiven daarna.
  const refs = new Map(changes.filter(w => w.actie !== 'beschikbaarheid').map(w => [w.id, locate(plan, w)]));
  const replace = (date, oldRef, neu) => {
    const day = plan[date] || [];
    const i = day.indexOf(oldRef);
    if (i >= 0) day[i] = neu;
    touched.add(neu);
  };
  const remove = (date, ref) => {
    plan[date] = (plan[date] || []).filter(x => x !== ref);
  };

  for (const w of changes) {
    if (w.actie === 'beschikbaarheid') continue;
    const s = refs.get(w.id);
    if (w.actie === 'vaste_sessie_overslaan') {
      patterns = patterns.map(f => (f.id === s.fixedId ? { ...f, skipDates: [...(f.skipDates || []), w.datum] } : f));
      continue;
    }
    if (w.actie === 'vaste_sessie_wijzigen') {
      patterns = patterns.map(f => {
        if (f.id !== s.fixedId) return f;
        const neu = { ...f };
        if (w.zone && f.modality !== 'strength') { neu.zone = w.zone; delete neu.reviewZone; }
        if (w.duur_min) neu.duration = w.duur_min;
        if (w.dag) {
          // normalizeFixedSession zet de Nederlandse dagnaam om. Overgeslagen
          // data hoorden bij de oude weekdag en vervallen.
          neu.day = w.dag;
          delete neu.skipDates;
        }
        if (w.tijd === 'geen') delete neu.timeOfDay;
        else if (w.tijd) neu.timeOfDay = w.tijd;
        return neu;
      });
      continue;
    }
    if (w.actie === 'schrappen') { remove(w.datum, s); continue; }
    if (w.actie === 'verplaatsen') {
      remove(w.datum, s);
      const moved = { ...coachMeta(s, ctx, w.actie), date: w.naar_datum };
      plan[w.naar_datum] = [...(plan[w.naar_datum] || []), moved];
      touched.add(moved);
      continue;
    }
    if (w.actie === 'inkorten') {
      const neu = shorten(s, w.datum, w.duur_min, ctx, w.actie);
      if (!neu) return { conflicts: [{ id: w.id, reden: noRebuildReason(s) }] };
      replace(w.datum, s, neu);
      continue;
    }
    if (w.actie === 'omgeving') {
      // WB5: zelfde sessie, format opnieuw gekozen; de keuze per dag gaat mee
      // naar users.workout_environment zodat een nieuwe planning hem houdt.
      const rebuilt = planner.rebuildForEnvironment(s, w.omgeving, {
        ftp: (w.omgeving === 'binnen' && ctx.ftpIndoor) || ctx.ftp, progression: ctx.progression || null });
      const neu = { ...coachMeta(s, ctx, w.actie), ...(rebuilt || {}), omgeving: w.omgeving };
      if (rebuilt && rebuilt.source !== undefined && REBUILD_SOURCES.has(s.source)) neu.source = COACH_SOURCE;
      replace(w.datum, s, neu);
      environment[w.datum] = w.omgeving;
      continue;
    }
    if (w.actie === 'intensiteit_verlagen') {
      const type = w.intensiteit === 'herstel' ? 'recovery' : 'endurance';
      const neu = rebuildEndurance(s, w.datum, type, FILL_TSS, Math.max(MIN_SESSION_MIN, Math.round(sessionDuration(s))), ctx, w.actie);
      if (!neu) return { conflicts: [{ id: w.id, reden: noRebuildReason(s) }] };
      replace(w.datum, s, neu);
    }
  }

  // Vaste sessies: de planner zet de open instanties opnieuw met de nieuwe
  // versie (weektype stuurt bij, canon:PER-27) en haalt overgeslagen weg.
  const countBefore = patterns.length;
  patterns = planner.normalizeFixedSessions(patterns);
  if (patterns.length < countBefore) {
    const w = changes.find(x => x.actie === 'vaste_sessie_wijzigen');
    return { conflicts: [{ id: w ? w.id : null, reden: 'Op die dag en tijd staat al precies zo\'n vaste sessie.' }] };
  }
  const patternsChanged = JSON.stringify(patterns) !== JSON.stringify(patternsBefore);
  if (patternsChanged) {
    // De rol volgt uit de activiteiten op de weekdag en de duur (canon:PER-27):
    // na een andere dag of duur opnieuw afleiden, als de activiteiten er zijn.
    let fixedCtx = ctx.fixedCtx || null;
    if (fixedCtx && Array.isArray(ctx.activities)) {
      fixedCtx = { ...fixedCtx, derivedRoles: planner.fixedDerivedRoles(patterns, ctx.activities, ctx.settings || {}, ctx.todayISO) };
    }
    plan = planner.refreshFixedInstances(plan, patterns, ctx.todayISO, fixedCtx);
    // Een andere dag: refreshFixedInstances haalt de oude instantie weg; zet
    // hem op de nieuwe weekdag in deze week en in elke week die al in het plan
    // staat, vanaf vandaag. De rest van die dagen blijft zoals hij was.
    const moved = new Set(changes.filter(w => w.actie === 'vaste_sessie_wijzigen' && w.dag).map(w => refs.get(w.id).fixedId));
    if (moved.size) {
      const mondays = new Set([planner.getMondayOf(ctx.todayISO)]);
      for (const d of Object.keys(plan)) if (d >= ctx.todayISO) mondays.add(planner.getMondayOf(d));
      for (const f of patterns.filter(x => moved.has(x.id))) {
        for (const m of mondays) {
          const date = new Date(Date.parse(m + 'T00:00:00Z') + FIXED_WEEKDAYS.indexOf(f.day) * 864e5).toISOString().slice(0, 10);
          if (date < ctx.todayISO || (plan[date] || []).some(x => x && x.fixedId === f.id)) continue;
          const inst = planner.fixedInstanceFor(date, f, fixedCtx);
          if (!inst.session) continue;
          plan[date] = [...(plan[date] || []), inst.session];
          touched.add(inst.session);
        }
      }
    }
  }

  // Beschikbaarheid: slots van die dag en de open plannersessies erbinnen.
  // Vaste en zelf ingevoerde sessies blijven staan en gaan eerst van het budget af.
  for (const w of changes) {
    if (w.actie !== 'beschikbaarheid') continue;
    slotsOut[w.datum] = availabilitySlots((ctx.slotsByDate || {})[w.datum], w.minuten);
    let budget = w.minuten;
    const day = plan[w.datum] || [];
    for (const s of day) if (!isRebuildable(s)) budget -= sessionDuration(s);
    for (const s of [...day]) {
      if (!isRebuildable(s)) continue;
      const dur = sessionDuration(s);
      if (budget < MIN_SESSION_MIN) { remove(w.datum, s); notes.push(sessionLabel(s) + ' op ' + dayLabel(w.datum) + ' vervalt: geen tijd meer op die dag.'); continue; }
      if (dur > budget) {
        const neu = shorten(s, w.datum, budget, ctx, 'beschikbaarheid');
        if (!neu) { remove(w.datum, s); notes.push(sessionLabel(s) + ' op ' + dayLabel(w.datum) + ' vervalt: past niet meer en kan niet korter.'); continue; }
        replace(w.datum, s, neu);
        notes.push(sessionLabel(s) + ' op ' + dayLabel(w.datum) + ' wordt ' + sessionLabel(neu) + ' om in de tijd te passen.');
        budget -= sessionDuration(neu);
      } else budget -= dur;
    }
  }

  // Fietsplafond (C5m): een verplaatste kracht- of fietssessie mag geen rit
  // boven het plafond laten staan. Alleen sessies die dit voorstel raakte en
  // ritten waarvan het plafond strenger werd; de rest van de week blijft zoals
  // de planner hem zette. Vaste sessies blijven staan (Planning waarschuwt al).
  const evOpts = { hevyWorkouts: ctx.hevyWorkouts || [], templatesById: ctx.templatesById || {}, nowMs: ctx.nowMs };
  const eventsBefore = engine.legLoadEvents({ weekPlan: original, ...evOpts });
  const eventsAfter = engine.legLoadEvents({ weekPlan: plan, ...evOpts });
  for (const [date, day] of Object.entries(plan)) {
    if (date < ctx.todayISO || !Array.isArray(day)) continue;
    for (const s of [...day]) {
      if (planner.sessionModality(s) !== 'cycling' || isDone(s) || isFixed(s)) continue;
      const ceil = engine.cyclingCeilingForDate(date, eventsAfter, engine.sessionTime(s));
      const stricter = ceil.maxZone < engine.cyclingCeilingForDate(date, eventsBefore, engine.sessionTime(s)).maxZone;
      if (!touched.has(s) && !(stricter && isRebuildable(s))) continue;
      const z = sessionZoneNum(s);
      if (z === null || z <= ceil.maxZone) continue;
      const type = ceil.maxZone >= 3 && z > 3 ? 'tempo' : 'endurance';
      const neu = rebuildEndurance(s, date, type, Number(s.targetTSS) > 0 ? Number(s.targetTSS) : FILL_TSS,
        Math.max(MIN_SESSION_MIN, Math.round(sessionDuration(s))), ctx, s.coach?.actie || 'fietsplafond');
      if (!neu) continue;
      replace(date, s, neu);
      notes.push(sessionLabel(s) + ' op ' + dayLabel(date) + ' wordt ' + sessionLabel(neu) +
        ' (fietsplafond Z' + ceil.maxZone + (ceil.label ? ': ' + ceil.label : ' rond de beentraining') + ').');
    }
  }

  for (const d of Object.keys(plan)) if (Array.isArray(plan[d]) && !plan[d].length) delete plan[d];

  const beforeDays = {}, afterDays = {};
  for (const d of new Set([...Object.keys(original), ...Object.keys(plan)])) {
    const a = original[d] ?? null, b = plan[d] ?? null;
    if (JSON.stringify(a) !== JSON.stringify(b)) { beforeDays[d] = a; afterDays[d] = b; }
  }
  const out = { weekPlan: plan, slots: slotsOut, notes, before: beforeDays, after: afterDays };
  if (Object.keys(environment).length) out.environment = environment;
  if (patternsChanged) { out.patterns = patterns; out.patternsBefore = patternsBefore; }
  return out;
}

// Ongedaan maken: alleen als de geraakte dagen nog zo zijn als na het toepassen.
// Anders weigeren, want dan zou een latere wijziging verdwijnen. Afgeleide velden
// zoals de begintijd tellen niet mee: elke opslag bepaalt ze opnieuw (planAdjust.js).
function undoApplication(weekPlan, record, { todayISO, patterns = null }) {
  const after = record?.na || {}, before = record?.voor || {};
  const dates = Object.keys(after);
  const conflicts = [];
  for (const d of dates) {
    if (!sameDay((weekPlan || {})[d], after[d])) {
      conflicts.push({ datum: d, reden: dayLabel(d) + ' is na het toepassen nog veranderd.' });
    }
  }
  const past = dates.filter(d => d < todayISO && JSON.stringify(before[d] ?? null) !== JSON.stringify(after[d] ?? null));
  if (past.length) conflicts.push({ datum: past[0], reden: dayLabel(past[0]) + ' ligt inmiddels in het verleden.' });
  // Vaste sessies: alleen terugzetten als ze sinds het toepassen niet meer veranderden.
  const fixedChanged = Array.isArray(record?.patterns_na);
  if (fixedChanged && JSON.stringify(planner.normalizeFixedSessions(patterns || [])) !== JSON.stringify(record.patterns_na)) {
    conflicts.push({ datum: null, reden: 'De vaste sessies zijn na het toepassen nog veranderd.' });
  }
  if (conflicts.length) return { conflicts };
  const plan = { ...(weekPlan || {}) };
  for (const d of dates) {
    if (before[d] == null) delete plan[d]; else plan[d] = before[d];
  }
  return fixedChanged ? { weekPlan: plan, patterns: record.patterns_voor || [] } : { weekPlan: plan };
}

module.exports = {
  COACH_SOURCE, checkProposal, applyProposal, undoApplication,
  availabilitySlots, inferSessionType, sessionZoneNum, sameSnapshot,
};
