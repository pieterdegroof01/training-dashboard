'use strict';
// goalPlan.js — Het plan tot het doel bewaren en bijhouden (PLA3). De regels staan
// in planAdjust.js (puur); dit bestand regelt de volgorde, het slot per gebruiker en
// het opslaan. server.js levert de gegevens en de planner via deps.
//
// goal_plans.plan (één rij per gebruiker):
//   { v, madeAt, until, accepted (planBasis waarop het plan rust), thresholds, knownWarnings,
//     weeks: [weekrij], sessions: { datum: [...] } (weken die nog niet vaststaan),
//     changes, proposals, handled, poorDays, poorSince, removed, autoWrites, fixedKey }
// De vaste weken (canon:PLA-07) staan in users.week_plan, zoals altijd.

const A = require('./planAdjust');
const { addDaysISO } = require('./planOverview');
const { getMondayOf, sessionModality } = require('./planner');
const { withStartTimes } = require('./startTimes');
const { isStrengthGoal } = require('./strengthWeek');
const { mergeWeek, planToGoal, skeletonForWeek, storeSkeleton, trainingGap, weekSessions } = require('./planWeek');
const { nameForPreset } = require('./public/js/goal-form.js');

const isoDay = nowMs => new Date(nowMs).toISOString().slice(0, 10);
const isDoc = d => !!d && typeof d === 'object' && !Array.isArray(d);
const KEEP_RECOVERY_WEEKS_DAYS = 84;

// deps: {
//   getUser(id), saveUserFields(id, velden), getPlan(id), savePlan(id, plan), allowed(id) → bool,
//   compute(id, opties) → uitkomst van server.computeWeekPlan of { message },
//   slotsForWeeks(user, van, tot) → (maandag → tijdvakken of null),
//   savePrescriptions(id, datums, weekPlan), warnings(ctx) → goalWarnings, updateGoal(id, doel),
//   timing(id, tot) → { slotsOn, times } voor de begintijden (startTimes.js),
//   goalEvents(id), wipeInsights(insights) → insights, log }
function createGoalPlan(deps) {
  const log = deps.log || console;
  const queue = new Map();

  // Eén bewerking tegelijk per gebruiker.
  function locked(userId, fn) {
    const key = String(userId);
    const run = (queue.get(key) || Promise.resolve()).then(fn, fn);
    const tail = run.catch(() => {});
    queue.set(key, tail);
    tail.then(() => { if (queue.get(key) === tail) queue.delete(key); });
    return run;
  }
  const idle = userId => queue.get(String(userId)) || Promise.resolve();
  const load = async userId => { const d = await deps.getPlan(userId); return isDoc(d) ? d : null; };

  const plannedWeeks = (user, monday) => [monday, addDaysISO(monday, 7)].filter(m => skeletonForWeek(user.plan_skeleton, m));
  const targetsOf = ctx => ctx.targets;
  const fixedKey = (weekPlan, monday) => JSON.stringify(Object.entries(weekPlan || {}).filter(([d]) => d >= monday).sort()
    .map(([d, l]) => [d, (l || []).map(s => [sessionModality(s), s.sessionType || s.split || s.title, s.duration, (s.workout || {}).id || null, !!s.missed])]));

  // canon:PLA-01, canon:PLA-02: de weken na de vaste weken, tot en met het laatste doel.
  // Zonder tijdvakken voor een week staat er wel een weekrij, maar geen training.
  async function laterWeeks(ctx, weekPlan, skeletons, monday) {
    const fixed = [monday, addDaysISO(monday, 7)].filter(m => skeletonForWeek(skeletons, m));
    const from = fixed.length ? addDaysISO(fixed[fixed.length - 1], 7) : monday;
    const rows = ctx.rows.filter(r => r.week_start >= from);
    const end = ctx.rows[ctx.rows.length - 1].week_start;
    const slotsFor = await deps.slotsForWeeks(ctx.user, from, addDaysISO(end, 6));
    const base = Object.fromEntries(Object.entries(weekPlan || {}).filter(([d]) => d < from));
    const r = rows.length ? planToGoal({ ...ctx.input, rows, from, slotsFor, weekPlan: base }) : { weekPlan: {}, weeks: [] };
    const sessions = Object.fromEntries(Object.entries(r.weekPlan).filter(([d, l]) => d >= from && l.length)
      .map(([d, l]) => [d, l.map(({ selectie, ...s }) => s)]));
    const weekRow = (meso, minutes) => ({ week_start: meso.week_start, phase: meso.phase, is_deload: !!meso.is_deload, weeks_to_event: meso.weeks_to_event ?? null,
      events: (meso.events || []).map(e => ({ name: e.name || '', date: e.date, priority: e.priority, sport: e.sport })), accent: (meso.accent || {}).types || [], minutes,
      ...(isStrengthGoal(meso.dominant_type) ? { strength_first: true } : {}) }); // voor de begintijden (canon:INT-05)
    const later = new Map(r.weeks.map(w => [w.meso.week_start, weekRow(w.meso, w.minutes)]));
    return { sessions, until: addDaysISO(end, 6), weeks: ctx.rows.map(row => later.get(row.week_start) || weekRow(row, null)) };
  }

  // Wat er al gebeurd was toen het plan ontstond, is al verwerkt of hoort er niet bij.
  function baseline(ctx, today) {
    const monday = getMondayOf(today), handled = { ['herstel:' + today]: today };
    for (const [date, list] of Object.entries(ctx.user.week_plan || {})) {
      if (date < monday || date > today) continue;
      for (const s of list || []) if (s && s.missed) handled[`gemist:${date}:${s.sessionType}`] = today;
    }
    for (const e of A.extraHard({ activities: ctx.input.state.activities, weekPlan: ctx.user.week_plan, settings: ctx.input.state.settings, from: monday, today })) handled['extra:' + e.id] = today;
    const gap = trainingGap(ctx.input.state.activities, today);
    if (gap) handled['week:' + gap.from] = today;
    return { handled, gap };
  }

  // Na Plan maken of de automatische weekrun: het hele plan opnieuw bewaren.
  //   ctx: uitkomst van compute, user met het nieuwe weekplan en skelet
  //   mode: 'zelf' (de atleet vroeg erom: huidige doelen en week gelden), 'auto' of 'voorstel'
  async function store(ctx, { doc, mode, week, before, nowMs }) {
    const today = isoDay(nowMs), monday = getMondayOf(today);
    const { user } = ctx;
    const own = mode !== 'auto' || !doc || !doc.madeAt;
    const { handled, gap } = baseline(ctx, today);
    let next = { changes: [], proposals: [], poorDays: [], poorSince: null, removed: [], ...(doc || {}), v: A.VERSION, madeAt: new Date(nowMs).toISOString(), thresholds: targetsOf(ctx) };
    if (own) {
      next.accepted = A.planBasis({ goalEvents: ctx.goalEvents, goals: user.goals, settings: user.settings, patterns: user.patterns });
      next.knownWarnings = deps.warnings(ctx).map(A.warningKey);
      next.proposals = next.proposals.map(p => (p.status === 'open' ? { ...p, status: 'vervallen' } : p));
      // Een herstart waar het nieuwe plan al rekening mee houdt, vragen we niet meer.
      if (gap && gap.long) next.proposals.push({ id: 'v' + nowMs.toString(36) + 'h', kind: 'herstart', key: 'herstart:' + gap.from, status: 'verwerkt', at: next.madeAt });
      next.handled = { ...A.pruneHandled(next.handled, today), ...handled };
    }
    if (mode === 'zelf') next.removed = (next.removed || []).filter(r => r.date < week || r.date > addDaysISO(week, 6));
    const days = A.diffDays(before, user.week_plan, today);
    if (mode === 'auto') {
      const old = Object.fromEntries(Object.entries((doc || {}).sessions || {}).filter(([d]) => d >= week && d <= addDaysISO(week, 6)));
      const now = Object.fromEntries(Object.entries(user.week_plan).filter(([d]) => d >= week && d <= addDaysISO(week, 6)));
      const shape = l => JSON.stringify((l || []).map(s => [sessionModality(s), s.sessionType || s.split, s.duration, (s.workout || {}).id || null]));
      const moved = Object.keys({ ...old, ...now }).filter(d => d >= today && shape(old[d]) !== shape(now[d]));
      if (Object.keys(old).length && moved.length) {
        next = A.addChanges(next, [{ regel: 'PLA-07', kind: 'week_vast', reden: 'Deze week staat nu vast en is bijgewerkt met wat je de afgelopen weken echt deed.',
          days: Object.fromEntries(moved.map(d => [d, { voor: old[d] || null, na: now[d] || null }])) }], nowMs);
      }
      next = A.noteAutoWrite(next, days, nowMs);
    }
    Object.assign(next, await laterWeeks(ctx, user.week_plan, user.plan_skeleton, monday), { fixedKey: fixedKey(user.week_plan, monday) });
    await deps.savePlan(user.id, next);
    return next;
  }

  // Plant een vaste week opnieuw binnen het bijsturen, op het weekplan van dat moment.
  async function replan(work, week, options = {}) {
    const r = await deps.compute(work.user.id, { weekStart: week, nowMs: work.nowMs, basis: work.doc.accepted, removed: work.doc.removed,
      user: { ...work.user, week_plan: work.weekPlan, settings: work.settings }, ...options });
    if (r.message) return false;
    work.weekPlan = mergeWeek(work.weekPlan, r.user.patterns || [], r.plan.sessions, week, work.today, r.fixedCtx);
    work.skeleton = storeSkeleton(work.skeleton, r.skeleton, work.monday);
    return true;
  }

  // Bijsturen: kijkt wat er veranderd is en past het plan aan. Dezelfde gegevens geven
  // dezelfde uitkomst, en twee keer achter elkaar verandert de tweede keer niets.
  async function adjust(userId, nowMs) {
    if (!(await deps.allowed(userId))) return null;
    const today = isoDay(nowMs), monday = getMondayOf(today);
    let doc = await load(userId);
    const user = await deps.getUser(userId);
    const weeks = plannedWeeks(user, monday);
    if (!weeks.length) return null; // nog geen plan: dat maakt de weekrun of de atleet
    const ctx = await deps.compute(userId, { weekStart: monday, nowMs, basis: doc && doc.madeAt ? doc.accepted : null, user, contextOnly: true });
    if (ctx.message) return null;
    if (!doc || !doc.madeAt) {
      // Bestaand account met een lopende week: het plan bewaren, de week blijft zoals hij is.
      await store(ctx, { doc, mode: 'voorstel', week: monday, before: user.week_plan, nowMs });
      return { changes: [], proposals: [] };
    }

    const settings0 = user.settings || {};
    const work = { user, doc, today, monday, nowMs, weekPlan: user.week_plan || {}, settings: settings0, skeleton: user.plan_skeleton };
    const { activities } = ctx.input.state;
    const changes = [];
    const handled = { ...A.pruneHandled(doc.handled, today) };
    const note = (regel, kind, reden, before, extra = {}) => {
      const days = A.diffDays(before, work.weekPlan, today);
      if (Object.keys(days).length || extra.herstelweek) changes.push({ regel, kind, reden, days, ...extra });
    };

    // canon:PLA-08: nieuwe drempel, alleen de doelwaarden.
    const targets = targetsOf(ctx), old = doc.thresholds || targets;
    let later = doc.sessions || {};
    const merged = Object.fromEntries(Object.keys({ ...old, ...targets }).map(k => [k, targets[k] || old[k] || null]));
    if (JSON.stringify(old) !== JSON.stringify(merged)) {
      const before = work.weekPlan;
      work.weekPlan = A.retargetPlan(before, old, merged, today);
      later = A.retargetPlan(later, old, merged, today);
      const wat = [old.ftp !== merged.ftp && merged.ftp && `FTP ${merged.ftp} watt`, old.thresholdPace !== merged.thresholdPace && merged.thresholdPace
        && `drempeltempo ${Math.floor(merged.thresholdPace / 60)}:${String(Math.round(merged.thresholdPace % 60)).padStart(2, '0')} per kilometer`].filter(Boolean).join(' en ');
      note('PLA-08', 'drempel', `Nieuwe ${wat || 'drempel'}: de doelwaarden zijn aangepast. Dagen, duur en stappen blijven gelijk.`, before);
    }

    // canon:PLA-05: een week of langer niet getraind.
    const gap = trainingGap(activities, today);
    let replanned = false;
    if (gap && gap.open && !gap.long && !handled['week:' + gap.from]) {
      handled['week:' + gap.from] = today;
      const before = work.weekPlan;
      for (const week of weeks) replanned = await replan(work, week) || replanned;
      note('PLA-05', 'week_weg', `Je trainde ${gap.days} dagen niet. Je pakt het rustiger op: de harde training een stap lager en de lange training een kwart korter.`, before);
    }

    // canon:PLA-06: dagen met slecht herstel, en eventueel eerder een herstelweek. Een dag
    // telt alleen als er nog niet getraind is, anders meten we de training van vandaag zelf.
    const trainedToday = (activities || []).some(a => String(a.start_date || '').slice(0, 10) === today);
    const poor = ctx.poor && !trainedToday ? ctx.poor : null;
    let poorDays = (doc.poorDays || []).filter(d => d >= addDaysISO(today, -28));
    if (poor && !poorDays.includes(today)) poorDays = [...poorDays, today];
    let { poorSince = null, removed = [] } = doc;
    let dropShort = false;
    const early = A.earlyRecovery({ poorDays, since: poorSince, today, rows: ctx.rows });
    if (early && early.week && !(work.settings.planRecoveryWeeks || []).includes(early.week)) {
      poorSince = early.week; // pas na de herstelweek tellen slechte dagen opnieuw
      work.settings = { ...work.settings, planRecoveryWeeks: [...(work.settings.planRecoveryWeeks || []).filter(w => w >= addDaysISO(today, -KEEP_RECOVERY_WEEKS_DAYS)), early.week] };
      const before = work.weekPlan;
      if (weeks.includes(early.week)) replanned = await replan(work, early.week, { poorRecovery: true }) || replanned;
      note('PLA-06', 'herstelweek', 'Je herstel was drie dagen in een week laag. De herstelweek begint daarom komende maandag; je doeldatum blijft staan.', before, { herstelweek: early.week });
    } else if (early && early.dropShort) dropShort = true;

    // canon:PLA-04 en de training van vandaag (canon:PLA-06).
    const { weekPlan, changes: events, handled: done } = A.adjustEvents({ weekPlan: work.weekPlan, handled, today, activities, settings: work.settings, targets: merged,
      minHoursBetweenHit: ctx.input.params.minHoursBetweenHit, slotsFor: ctx.slotsOn, ceilingsFor: ctx.ceilingsFor, poor, schedule: ctx.rows, dropShort, skipMissed: !!(gap && gap.open) });
    work.weekPlan = weekPlan;
    changes.push(...events);

    // canon:PLA-09: grote wijzigingen zijn een voorstel.
    const current = A.planBasis({ goalEvents: ctx.goalEvents, goals: user.goals, settings: user.settings, patterns: user.patterns });
    const { proposals, fresh } = A.syncProposals(doc.proposals, A.wantedProposals({ accepted: doc.accepted, current, warnings: deps.warnings(ctx), knownWarnings: doc.knownWarnings, gap, today }), nowMs);
    for (const p of fresh.filter(x => x.kind !== 'doel_in_gevaar')) {
      const trial = { ...work, doc: { ...doc, accepted: current } };
      for (const week of weeks) await replan(trial, week);
      p.days = A.diffDays(work.weekPlan, trial.weekPlan, today);
    }

    let next = { ...doc, thresholds: merged, handled: done, poorDays, poorSince, removed: removed.filter(r => r.date >= today), proposals, sessions: later };
    if (changes.length) {
      next = A.addChanges(next, changes, nowMs);
      next = A.noteAutoWrite(next, A.diffDays(user.week_plan, work.weekPlan, today), nowMs);
    }
    // De latere weken volgen op wat nu vaststaat.
    const key = fixedKey(work.weekPlan, monday);
    if (key !== doc.fixedKey || replanned || work.settings !== settings0 || !(doc.weeks || []).some(w => w.week_start === monday)) {
      const after = work.settings === settings0 ? ctx
        : await deps.compute(userId, { weekStart: monday, nowMs, basis: doc.accepted, user: { ...user, week_plan: work.weekPlan, settings: work.settings }, contextOnly: true });
      Object.assign(next, await laterWeeks(after, work.weekPlan, work.skeleton, monday), { fixedKey: key });
    }

    // Intussen iets gewijzigd door de atleet of een sync? Dan opnieuw, niet overschrijven.
    const fresh2 = await deps.getUser(userId);
    if (['week_plan', 'settings', 'plan_skeleton', 'patterns'].some(k => !A.same(fresh2[k] ?? null, user[k] ?? null))) return 'opnieuw';
    if (changes.length) {
      await deps.saveUserFields(userId, { week_plan: work.weekPlan, plan_skeleton: work.skeleton, ai_insights: deps.wipeInsights(fresh2.ai_insights),
        ...(work.settings !== settings0 ? { settings: work.settings } : {}) });
      await deps.savePrescriptions(userId, Object.keys(A.diffDays(user.week_plan, work.weekPlan, today)), work.weekPlan);
      log.info(`Plan bijgestuurd, gebruiker ${userId}: ${changes.map(c => `${c.regel} ${c.kind}`).join(', ')}`);
    }
    if (!A.same(next, doc)) await deps.savePlan(userId, next);
    return { changes, proposals: fresh };
  }

  function run(userId, nowMs = Date.now()) {
    return locked(userId, async () => {
      for (let i = 0; i < 3; i++) {
        const r = await adjust(userId, nowMs);
        if (r !== 'opnieuw') return r;
      }
      log.warn(`Plan bijsturen gebruiker ${userId}: het plan veranderde steeds, volgende keer opnieuw`);
      return null;
    });
  }
  // Na een wijziging op de achtergrond; een fout hier mag die wijziging niet raken.
  const refreshSoon = userId => { refreshTimes(userId).catch(e => log.warn(`Begintijden gebruiker ${userId}:`, e.message)); };
  const soon = userId => { run(userId).catch(e => log.warn(`Plan bijsturen gebruiker ${userId}:`, e.message)); refreshSoon(userId); };

  // Weken met kracht als hoofddoel, voor de begintijden.
  const strengthFirstOf = doc => { const weeks = new Set(((doc || {}).weeks || []).filter(w => w.strength_first).map(w => w.week_start)); return m => weeks.has(m); };

  // Begintijden gelijkzetten met de dagdeeltijden, de vaste week en de vaste sessies van
  // nu, in de vaste weken en in de weken erna. Verandert geen enkele training.
  function refreshTimes(userId, nowMs = Date.now()) {
    return locked(userId, async () => {
      const doc = await load(userId);
      const last = Object.keys((doc || {}).sessions || {}).sort().pop();
      const timing = await deps.timing(userId, last);
      const user = await deps.getUser(userId), today = isoDay(nowMs);
      const args = { ...timing, from: today, strengthFirst: strengthFirstOf(doc) };
      const weekPlan = withStartTimes(user.week_plan || {}, args);
      if (weekPlan !== user.week_plan && Object.keys(weekPlan).length) await deps.saveUserFields(userId, { week_plan: weekPlan });
      if (!doc || !doc.sessions) return;
      const sessions = withStartTimes(doc.sessions, args);
      if (sessions !== doc.sessions) await deps.savePlan(userId, { ...doc, sessions });
    });
  }

  // Een wijziging van de atleet in het weekplan: vastzetten en onthouden wat weg is.
  async function ownEdit(user, weekPlan, nowMs = Date.now()) {
    const doc = await load(user.id);
    const today = isoDay(nowMs);
    const own = A.ownChoices({ before: user.week_plan || {}, after: weekPlan, today, autoWrites: (doc || {}).autoWrites || [] });
    if (own.removed.length || (own.added.length && ((doc || {}).removed || []).length)) {
      await locked(user.id, async () => {
        const d = (await load(user.id)) || {};
        await deps.savePlan(user.id, { ...d, v: A.VERSION, removed: A.mergeRemoved(d.removed, own, today) });
      });
    }
    return own.weekPlan;
  }

  function undo(userId, changeId, nowMs = Date.now()) {
    return locked(userId, async () => {
      const [doc, user] = [await load(userId), await deps.getUser(userId)];
      const change = ((doc || {}).changes || []).find(c => c.id === changeId);
      if (!change) return { status: 404, error: 'Wijziging niet gevonden' };
      const today = isoDay(nowMs);
      const r = A.undoChange(change, user.week_plan || {}, today);
      if (r.error) return { status: 409, error: 'Terugzetten kan niet: ' + r.error };
      const settings = change.herstelweek ? { ...(user.settings || {}), planRecoveryWeeks: ((user.settings || {}).planRecoveryWeeks || []).filter(w => w !== change.herstelweek) } : null;
      // Vaste sessies in die week sturen niet langer bij op herstel (canon:PER-27).
      const unRecover = s => (s && s.weekStart === change.herstelweek ? { ...s, weekContext: { weeks: { [s.weekStart]: { recovery: false, taper: false } } } } : s);
      const skeleton = settings && user.plan_skeleton ? { ...unRecover(user.plan_skeleton), ...(user.plan_skeleton.next ? { next: unRecover(user.plan_skeleton.next) } : {}) } : null;
      await deps.saveUserFields(userId, { week_plan: r.weekPlan, ai_insights: deps.wipeInsights(user.ai_insights), ...(settings ? { settings } : {}), ...(skeleton ? { plan_skeleton: skeleton } : {}) });
      const next = { ...doc, fixedKey: null, changes: doc.changes.map(c => (c === change ? { ...c, status: 'teruggezet', teruggezet_op: new Date(nowMs).toISOString() } : c)) };
      await deps.savePlan(userId, A.noteAutoWrite(next, A.diffDays(user.week_plan, r.weekPlan, today), nowMs));
      await deps.savePrescriptions(userId, Object.keys(change.days).filter(d => d >= today), r.weekPlan);
      return { weekPlan: r.weekPlan };
    });
  }

  // Besluit op een voorstel. keuze: een van de options van het voorstel.
  function decide(userId, proposalId, keuze, nowMs = Date.now()) {
    return locked(userId, async () => {
      const doc = await load(userId);
      const p = ((doc || {}).proposals || []).find(x => x.id === proposalId);
      if (!p) return { status: 404, error: 'Voorstel niet gevonden' };
      if (p.status !== 'open') return { status: 409, error: 'Dit voorstel is al beslist of speelt niet meer' };
      const option = p.options.find(o => o.id === keuze);
      if (!option) return { status: 400, error: `keuze moet een van ${p.options.map(o => o.id).join(', ')} zijn` };
      const settle = (d, status) => ({ ...d, proposals: d.proposals.map(x => (x.id === p.id ? { ...x, status, keuze, besloten_op: new Date(nowMs).toISOString() } : x)) });
      if (keuze === 'houden') { await deps.savePlan(userId, settle(doc, 'afgewezen')); return { weekPlan: null }; }
      if (keuze === 'doorgaan') {
        const known = [...(doc.knownWarnings || []), p.key.replace(/^gevaar:/, '')];
        await deps.savePlan(userId, { ...settle(doc, 'geaccepteerd'), knownWarnings: [...new Set(known)] });
        return { weekPlan: null };
      }
      if (option.date || option.preset) {
        const goal = (await deps.goalEvents(userId)).find(g => g.date === p.doel.date && g.sport === p.doel.sport && (g.name || null) === (p.doel.name || null));
        if (!goal) return { status: 409, error: 'Dit doel bestaat niet meer' };
        await deps.updateGoal(userId, { ...goal, ...(option.date ? { date: option.date } : { preset: option.preset, duration_min: null, name: nameForPreset(goal.name, option.preset) }) });
      }
      // De vaste weken opnieuw plannen op de nieuwe doelen en week; gedaan werk, eigen
      // keuzes en weggehaalde trainingen blijven staan.
      const today = isoDay(nowMs), monday = getMondayOf(today);
      const user = await deps.getUser(userId);
      const work = { user, doc: { ...doc, accepted: null }, today, monday, nowMs, weekPlan: user.week_plan || {}, settings: user.settings || {}, skeleton: user.plan_skeleton };
      for (const week of plannedWeeks(user, monday)) await replan(work, week);
      await deps.saveUserFields(userId, { week_plan: work.weekPlan, plan_skeleton: work.skeleton, ai_insights: deps.wipeInsights(user.ai_insights) });
      const days = A.diffDays(user.week_plan, work.weekPlan, today);
      await deps.savePrescriptions(userId, Object.keys(days), work.weekPlan);
      const saved = await deps.getUser(userId);
      const ctx = await deps.compute(userId, { weekStart: monday, nowMs, user: saved, contextOnly: true });
      let next = settle(doc, 'geaccepteerd');
      if (Object.keys(days).length) next = A.addChanges(next, [{ regel: 'PLA-09', kind: p.kind, reden: p.reden, days }], nowMs);
      if (ctx.message) await deps.savePlan(userId, next);
      else await store(ctx, { doc: next, mode: 'voorstel', week: monday, before: user.week_plan, nowMs });
      return { weekPlan: work.weekPlan };
    });
  }

  // Het hele plan voor de schermen: vaste weken uit het weekplan, latere uit het plan.
  function view(doc, user, { nowMs = Date.now(), automatic = false } = {}) {
    if (!doc || !doc.madeAt) return { plan: null, automatic };
    const today = isoDay(nowMs), monday = getMondayOf(today);
    const wp = user.week_plan || {};
    const fixed = new Set(plannedWeeks(user, monday));
    const short = list => (list || []).map(s => weekSessions({ [monday]: [s] }, monday)[0]).filter(Boolean).map(({ date, ...s }) => s);
    const shortDays = days => Object.fromEntries(Object.entries(days || {}).sort().map(([d, x]) => [d, { voor: short(x.voor), na: short(x.na) }]));
    return {
      automatic,
      plan: {
        made_at: doc.madeAt, until: doc.until,
        weeks: (doc.weeks || []).filter(w => w.week_start >= monday).map(w => {
          const isFixed = fixed.has(w.week_start);
          const sessions = weekSessions(isFixed ? wp : doc.sessions || {}, w.week_start);
          const minutes = isFixed ? sessions.reduce((t, s) => ({ ...t, [s.type]: (t[s.type] || 0) + s.duration, total: t.total + s.duration }), { cycling: 0, running: 0, strength: 0, total: 0 }) : w.minutes;
          return { ...w, status: isFixed ? 'vast' : 'gepland', minutes, sessions };
        }),
      },
      changes: [...(doc.changes || [])].reverse().map(c => {
        const u = A.undoState(c, wp, today);
        return { id: c.id, at: c.at, regel: c.regel, kind: c.kind, reden: c.reden, status: c.status, days: shortDays(c.days), can_undo: u.ok, undo_reden: u.ok ? null : u.reden };
      }),
      proposals: (doc.proposals || []).filter(p => p.status === 'open').map(({ key, doel, days, ...p }) => ({ ...p, doel: doel || null, days: shortDays(days) })),
    };
  }

  return { adjust: run, soon, refreshTimes, refreshSoon, strengthFirstOf, idle, load, locked, store, ownEdit, undo, decide, view };
}

module.exports = { createGoalPlan };
