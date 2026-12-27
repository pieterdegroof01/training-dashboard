'use strict';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { validateProposal } = require('../coachChat');
const { applyProposal, undoApplication, checkProposal, availabilitySlots, inferSessionType, COACH_SOURCE } = require('../coachApply');
const { buildSession, buildRunSession, buildFixedSession, calcSessionTSS } = require('../planner');
const { start, account } = require('./plan-server');

const today = '2026-12-15'; // dinsdag
const FTP = 280;
const ctxBase = { todayISO: today, nowMs: Date.parse('2026-12-15T08:00:00Z'), ftp: FTP, thresholdPace: 270, messageId: 7, slotsByDate: {} };

function plan() {
  return {
    '2026-12-14': [{ type: 'strength', split: 'push', title: 'Kracht push', duration: 60, completionScore: 90 }],
    '2026-12-16': [{ ...buildSession('2026-12-16', 'threshold', 95, 90, FTP), timeOfDay: '18:00' }],
    '2026-12-17': [{ type: 'strength', split: 'legs', title: 'Kracht benen', duration: 60, source: 'planner', aiGenerated: true }],
    '2026-12-19': [buildSession('2026-12-19', 'endurance', 150, 180, FTP)],
    '2026-12-20': [buildFixedSession('2026-12-20', { id: 'fx-sun', modality: 'cycling', zone: 'Z2', duration: 90 })],
    '2026-12-21': [buildRunSession('2026-12-21', 'endurance', 60, 50, 270)],
  };
}

function propose(wp, wijzigingen) {
  const { proposal, rejected } = validateProposal({ samenvatting: 's', wijzigingen }, { weekPlan: wp, todayISO: today });
  assert.deepStrictEqual(rejected, []);
  return proposal;
}

describe('applyProposal', () => {
  test('inkorten bouwt blokken en TSS opnieuw via de planner; AI levert alleen de duur', () => {
    const wp = plan();
    const p = propose(wp, [{ actie: 'inkorten', datum: '2026-12-19', sessie: 0, duur_min: 90, reden: 'minder tijd' }]);
    const r = applyProposal(wp, p, ctxBase);
    assert.ok(!r.conflicts);
    const s = r.weekPlan['2026-12-19'][0];
    assert.equal(s.duration, 90);
    assert.equal(s.targetTSS, Math.round(calcSessionTSS(s.blokken)));
    assert.ok(s.targetTSS < wp['2026-12-19'][0].targetTSS);
    assert.equal(s.source, COACH_SOURCE);
    assert.deepStrictEqual(s.coach, { messageId: 7, actie: 'inkorten' });
    assert.deepStrictEqual(Object.keys(r.after), ['2026-12-19']);
    assert.deepStrictEqual(r.before['2026-12-19'], wp['2026-12-19']);
    assert.ok(wp['2026-12-19'][0].duration > 90, 'invoer blijft ongemoeid');
  });

  test('intensiteit verlagen maakt van drempel een duurrit van dezelfde lengte en behoudt het tijdstip', () => {
    const wp = plan();
    const p = propose(wp, [{ actie: 'intensiteit_verlagen', datum: '2026-12-16', sessie: 0, intensiteit: 'duur', reden: 'moe' }]);
    const s = applyProposal(wp, p, ctxBase).weekPlan['2026-12-16'][0];
    assert.equal(inferSessionType(s), 'endurance');
    assert.equal(s.duration, wp['2026-12-16'][0].duration);
    assert.ok(s.targetTSS < wp['2026-12-16'][0].targetTSS);
    assert.equal(s.timeOfDay, '18:00');
    assert.ok(s.blokken.every(b => ['Z1', 'Z2'].includes(b.zone)));
  });

  test('herstel bij lopen gebruikt het drempeltempo; zonder drempeltempo een rustige loop op gevoel', () => {
    const wp = plan();
    const p = propose(wp, [{ actie: 'intensiteit_verlagen', datum: '2026-12-21', sessie: 0, intensiteit: 'herstel', reden: 'r' }]);
    const s = applyProposal(wp, p, ctxBase).weekPlan['2026-12-21'][0];
    assert.equal(s.type, 'running');
    assert.ok(s.blokken.every(b => b.zone === 'Z1' && b.paceMinSec > 0));
    const r = applyProposal(wp, p, { ...ctxBase, thresholdPace: null });
    const g = r.weekPlan['2026-12-21'][0];
    assert.ok(g.blokken.every(b => b.opGevoel && b.paceMinSec === undefined)); // canon:LOP-07
  });

  test('verplaatsen naar de dag na benen: fietsplafond uit de engine maakt er Z2 van', () => {
    const wp = plan();
    const p = propose(wp, [{ actie: 'verplaatsen', datum: '2026-12-16', sessie: 0, naar_datum: '2026-12-18', reden: 'r' }]);
    const r = applyProposal(wp, p, ctxBase);
    assert.equal(r.weekPlan['2026-12-16'], undefined);
    const moved = r.weekPlan['2026-12-18'][0];
    assert.equal(moved.date, '2026-12-18');
    assert.equal(inferSessionType(moved), 'endurance');
    assert.ok(r.notes.some(n => /fietsplafond Z2/.test(n)));
  });

  test('beensessie verplaatsen naar de dag voor een drempelrit verlaagt die rit; vaste sessie blijft staan', () => {
    const wp = plan();
    wp['2026-12-20'].push(buildSession('2026-12-20', 'threshold', 80, 75, FTP));
    const p = propose(wp, [{ actie: 'verplaatsen', datum: '2026-12-17', sessie: 0, naar_datum: '2026-12-19', reden: 'r' }]);
    const r = applyProposal(wp, p, ctxBase);
    const sun = r.weekPlan['2026-12-20'];
    assert.deepStrictEqual(sun[0], wp['2026-12-20'][0], 'vaste sessie ongewijzigd');
    assert.equal(inferSessionType(sun[1]), 'endurance');
    assert.equal(inferSessionType(r.weekPlan['2026-12-19'][0]), 'endurance', 'Z2-rit op de beendag zelf mag blijven');
    assert.equal(r.weekPlan['2026-12-19'][0].source, 'planner', 'niet geraakte rit houdt zijn herkomst');
  });

  test('schrappen haalt de sessie weg; indexen elders kloppen ook bij meerdere wijzigingen op één dag', () => {
    const wp = plan();
    wp['2026-12-19'].push(buildSession('2026-12-19', 'recovery', 20, 40, FTP));
    const p = propose(wp, [
      { actie: 'schrappen', datum: '2026-12-19', sessie: 0, reden: 'r' },
      { actie: 'inkorten', datum: '2026-12-19', sessie: 1, duur_min: 25, reden: 'r' },
    ]);
    const day = applyProposal(wp, p, ctxBase).weekPlan['2026-12-19'];
    assert.equal(day.length, 1);
    assert.equal(day[0].duration, 25);
  });

  test('beschikbaarheid 0 haalt plannersessies weg, laat vaste staan en zet de slots leeg', () => {
    const wp = plan();
    wp['2026-12-20'].push(buildSession('2026-12-20', 'endurance', 60, 60, FTP));
    const p = propose(wp, [{ actie: 'beschikbaarheid', datum: '2026-12-20', duur_min: 0, reden: 'familie' }]);
    const r = applyProposal(wp, p, { ...ctxBase, slotsByDate: { '2026-12-20': [{ minutes: 120, modalities: ['cycling'], time_of_day: null }] } });
    assert.deepStrictEqual(r.slots['2026-12-20'], []);
    assert.equal(r.weekPlan['2026-12-20'].length, 1);
    assert.equal(r.weekPlan['2026-12-20'][0].source, 'fixed');
    assert.ok(r.notes.some(n => /vervalt/.test(n)));
  });

  test('minder beschikbaarheid kort een plannerrit in tot binnen de tijd', () => {
    const wp = plan();
    const p = propose(wp, [{ actie: 'beschikbaarheid', datum: '2026-12-19', duur_min: 60, reden: 'r' }]);
    const r = applyProposal(wp, p, ctxBase);
    assert.ok(r.weekPlan['2026-12-19'][0].duration <= 60);
    assert.deepStrictEqual(r.slots['2026-12-19'], [{ minutes: 60, modalities: ['cycling'], time_of_day: null }]);
  });
});

describe('conflicten', () => {
  test('afwijkende momentopname weigert het hele voorstel', () => {
    const wp = plan();
    const p = propose(wp, [
      { actie: 'inkorten', datum: '2026-12-19', sessie: 0, duur_min: 90, reden: 'r' },
      { actie: 'schrappen', datum: '2026-12-16', sessie: 0, reden: 'r' },
    ]);
    wp['2026-12-16'][0] = { ...wp['2026-12-16'][0], title: 'Zelf aangepast' };
    const r = applyProposal(wp, p, ctxBase);
    assert.equal(r.conflicts.length, 1);
    assert.match(r.conflicts[0].reden, /veranderd of verwijderd/);
    assert.equal(r.weekPlan, undefined);
  });

  test('verschoven index met dezelfde sessie is geen conflict', () => {
    const wp = plan();
    const p = propose(wp, [{ actie: 'schrappen', datum: '2026-12-19', sessie: 0, reden: 'r' }]);
    wp['2026-12-19'].unshift({ type: 'strength', split: 'pull', title: 'Kracht pull', duration: 45 });
    const r = applyProposal(wp, p, ctxBase);
    assert.ok(!r.conflicts);
    assert.deepStrictEqual(r.weekPlan['2026-12-19'].map(s => s.split), ['pull']);
  });

  test('voorstel van gisteren of een inmiddels vaste/uitgevoerde sessie wordt geweigerd', () => {
    const wp = plan();
    const p = propose(wp, [{ actie: 'schrappen', datum: '2026-12-16', sessie: 0, reden: 'r' }]);
    assert.match(checkProposal(wp, p, { todayISO: '2026-12-17' })[0].reden, /verleden/);
    wp['2026-12-16'][0].completionScore = 80;
    assert.match(checkProposal(wp, p, { todayISO: today })[0].reden, /uitgevoerd/);
  });

  test('validateProposal laat vaste en uitgevoerde sessies niet toe', () => {
    const wp = plan();
    const { proposal, rejected } = validateProposal({ samenvatting: 's', wijzigingen: [
      { actie: 'schrappen', datum: '2026-12-20', sessie: 0, reden: 'r' },
    ] }, { weekPlan: wp, todayISO: today });
    assert.equal(proposal, null);
    assert.match(rejected[0].reden, /vaste sessie/);
  });
});

describe('undoApplication', () => {
  test('zet de geraakte dagen terug zolang ze niet veranderden', () => {
    const wp = plan();
    const p = propose(wp, [{ actie: 'verplaatsen', datum: '2026-12-16', sessie: 0, naar_datum: '2026-12-18', reden: 'r' }]);
    const r = applyProposal(wp, p, ctxBase);
    const rec = { voor: r.before, na: r.after };
    const u = undoApplication(r.weekPlan, rec, { todayISO: today });
    assert.deepStrictEqual(u.weekPlan, wp);
    const changed = JSON.parse(JSON.stringify(r.weekPlan));
    changed['2026-12-18'][0].duration = 30;
    assert.ok(undoApplication(changed, rec, { todayISO: today }).conflicts.length);
  });

  test('een later berekende begintijd is geen wijziging, een andere duur of verwijderde sessie wel', () => {
    const wp = plan();
    const p = propose(wp, [{ actie: 'verplaatsen', datum: '2026-12-16', sessie: 0, naar_datum: '2026-12-18', reden: 'r' }]);
    const r = applyProposal(wp, p, ctxBase);
    const rec = { voor: r.before, na: r.after };
    const saved = { ...r.weekPlan, '2026-12-18': r.weekPlan['2026-12-18'].map(s => ({ ...s, startTime: '18:00', startReason: 'eigen' })) };
    assert.deepStrictEqual(undoApplication(saved, rec, { todayISO: today }).weekPlan, wp);
    const later = { ...saved, '2026-12-18': saved['2026-12-18'].map(s => ({ ...s, duration: 30 })) };
    assert.match(undoApplication(later, rec, { todayISO: today }).conflicts[0].reden, /vr 18 is na het toepassen/);
    assert.ok(undoApplication({ ...saved, '2026-12-18': [] }, rec, { todayISO: today }).conflicts.length);
  });
});

// Langs de echte route: de opslag van het weekplan zet na het toepassen begintijden.
describe('Ongedaan via de server', () => {
  const van = '2026-12-16', naar = '2026-12-18';
  let s;
  before(async () => { s = await start({ now: ctxBase.nowMs, env: { AUTO_WEEKPLAN: '' }, users: { 1: account(1, 'eigenaar'), 2: account(2, 'u2') } }); });
  after(() => s && s.stop());
  const besluit = b => s.api(2, 'POST', '/api/coach/proposal/7', { besluit: b });
  const weekPlan = async () => (await s.state()).users[2].week_plan;
  const toegepast = async () => {
    const wp = plan();
    const proposal = { ...propose(wp, [{ actie: 'verplaatsen', datum: van, sessie: 0, naar_datum: naar, reden: 'r' }]), status: 'open' };
    await s.set({ users: { 2: { week_plan: wp, settings: { ...account(2, 'u2').settings } } }, coach: { 2: [{ id: 7, role: 'assistant', content: 'c', proposal }] } });
    const r = await besluit('toepassen');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const na = await weekPlan();
    assert.ok(na[naar][0].startTime, 'de opslag zette een begintijd');
    return na;
  };

  test('lukt direct na het toepassen', async () => {
    await toegepast();
    const r = await besluit('ongedaan');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const terug = await weekPlan();
    assert.equal(terug[naar], undefined);
    assert.equal(terug[van][0].title, plan()[van][0].title);
    assert.ok(terug[van][0].startTime);
  });

  test('lukt ook als de atleet daarna alleen de begintijd wijzigde', async () => {
    const na = await toegepast();
    const t = await s.api(2, 'PUT', `/api/weekplan/${naar}/0/tijd`, { time: '10:15', every: false, title: na[naar][0].title });
    assert.equal(t.status, 200, JSON.stringify(t.body));
    assert.equal((await weekPlan())[naar][0].startTime, '10:15');
    assert.equal((await besluit('ongedaan')).status, 200);
  });

  test('weigert als de sessie daarna echt veranderde', async () => {
    const na = await toegepast();
    const anders = { ...na, [naar]: [{ ...na[naar][0], duration: 30 }] };
    await s.set({ users: { 2: { week_plan: anders } } });
    const r = await besluit('ongedaan');
    assert.equal(r.status, 409);
    assert.match(r.body.error, /vr 18 is na het toepassen nog veranderd/);
    assert.equal((await weekPlan())[naar][0].duration, 30);
  });
});

test('availabilitySlots houdt modaliteiten en tijd en kapt van achteren af', () => {
  const cur = [{ minutes: 60, modalities: ['cycling'], time_of_day: '07:00' }, { minutes: 60, modalities: ['running'], time_of_day: '19:00' }];
  assert.deepStrictEqual(availabilitySlots(cur, 90), [{ minutes: 60, modalities: ['cycling'], time_of_day: '07:00' }, { minutes: 30, modalities: ['running'], time_of_day: '19:00' }]);
  assert.deepStrictEqual(availabilitySlots(cur, 150)[0].minutes, 90);
  assert.deepStrictEqual(availabilitySlots([], 45), [{ minutes: 45, modalities: ['cycling'], time_of_day: null }]);
});

// Vaste sessies v2: de coach mag een vaste sessie één week overslaan of voor
// elke week wijzigen; de vaste sessie zelf (patterns) verandert, de planner zet
// de instanties opnieuw, en Ongedaan maken zet beide terug.
describe('vaste sessie via de coach', () => {
  const patterns = [{ id: 'fx-sun', day: 'sunday', modality: 'cycling', zone: 'Z2', duration: 90 }];
  const ctx = { ...ctxBase, patterns };

  test('validateProposal: vaste acties alleen op een vaste sessie, gewone acties niet op een vaste', () => {
    const wp = plan();
    const { rejected } = validateProposal({ samenvatting: 's', wijzigingen: [
      { actie: 'vaste_sessie_overslaan', datum: '2026-12-19', sessie: 0, reden: 'r' },
      { actie: 'vaste_sessie_wijzigen', datum: '2026-12-20', sessie: 0, reden: 'r' },
      { actie: 'vaste_sessie_wijzigen', datum: '2026-12-20', sessie: 0, zone: 'Z9', reden: 'r' },
    ] }, { weekPlan: wp, todayISO: today });
    assert.deepStrictEqual(rejected.map(r => r.index), [0, 1, 2]);
    const p = propose(wp, [{ actie: 'vaste_sessie_wijzigen', datum: '2026-12-20', sessie: 0, zone: 'Z3', duur_min: 150, reden: 'clubrit is langer' }]);
    assert.equal(p.wijzigingen[0].fixedId, 'fx-sun');
    assert.equal(p.wijzigingen[0].naar, 'voortaan elke week Z3 · 150 min');
  });

  test('overslaan: instantie weg, skipDate in patterns, ongedaan maken zet alles terug', () => {
    const wp = plan();
    const p = propose(wp, [{ actie: 'vaste_sessie_overslaan', datum: '2026-12-20', sessie: 0, reden: 'weekend weg' }]);
    const r = applyProposal(wp, p, ctx);
    assert.ok(!r.conflicts);
    assert.equal(r.weekPlan['2026-12-20'], undefined);
    assert.deepStrictEqual(r.patterns[0].skipDates, ['2026-12-20']);
    const rec = { voor: r.before, na: r.after, patterns_voor: r.patternsBefore, patterns_na: r.patterns };
    const u = undoApplication(r.weekPlan, rec, { todayISO: today, patterns: r.patterns });
    assert.deepStrictEqual(u.weekPlan, wp);
    assert.equal(u.patterns[0].skipDates, undefined);
    assert.ok(undoApplication(r.weekPlan, rec, { todayISO: today, patterns }).conflicts.length, 'patterns intussen veranderd');
  });

  test('wijzigen: vaste sessie voortaan anders, instantie opnieuw gebouwd; zonder vaste sessie een conflict', () => {
    const wp = plan();
    const p = propose(wp, [{ actie: 'vaste_sessie_wijzigen', datum: '2026-12-20', sessie: 0, zone: 'Z3', duur_min: 150, reden: 'r' }]);
    const r = applyProposal(wp, p, ctx);
    assert.equal(r.patterns[0].zone, 'Z3');
    assert.equal(r.patterns[0].duration, 150);
    const s = r.weekPlan['2026-12-20'][0];
    assert.equal(s.source, 'fixed');
    assert.equal(s.duration, 150);
    assert.equal(s.blokken[0].zone, 'Z3');
    assert.match(applyProposal(wp, p, { ...ctxBase, patterns: [] }).conflicts[0].reden, /bestaat niet meer/);
  });
});
