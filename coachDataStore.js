'use strict';
// Opslagkant van gegevens uit het coachgesprek (M6j). Regels en teksten staan
// in coachData.js (puur); hier alleen lezen en schrijven via de bestaande
// db-functies (weights, sleep, food_log, users.settings/goals). db wordt
// meegegeven zodat tests tegen pg-mem draaien met dezelfde functies.

const coachData = require('./coachData');
const foodLog = require('./foodLog');
const { resolveFtpSettings } = require('./engine');

async function loadSettingsAndGoals(db, userId) {
  const { rows } = await db.query('SELECT settings, goals FROM users WHERE id = $1', [userId]);
  return { settings: rows[0]?.settings || {}, goals: rows[0]?.goals || {} };
}

// Recorder voor één coachbeurt. run(name, input) is de actie-callback van
// coachTools.runToolLoop; entries en settingsProposal gaan daarna op het
// coachbericht. Dubbele vastlegging van gewicht of slaap op dezelfde dag in één
// beurt overschrijft de waarde maar houdt de oorspronkelijke oude waarde, zodat
// Ongedaan maken terugzet naar wat er vóór het gesprek stond.
// onRecorded(soort) wordt na elke geslaagde vastlegging aangeroepen (synclog,
// B2); een fout daarin laat de vastlegging niet falen.
function createRecorder({ db, userId, todayISO, onRecorded = null }) {
  const entries = [];
  let settingsProposal = null;
  const nextId = () => 'd' + (entries.length + 1);
  const logged = async (soort) => {
    if (typeof onRecorded !== 'function') return;
    try { await onRecorded(soort); } catch (e) { console.warn('synclog coach:', e.message); }
  };

  async function record(input) {
    const v = coachData.validateMeasurement(input, { todayISO });
    if (v.fout) return { fout: v.fout };
    const m = v.meting;

    if (m.soort === 'gewicht' || m.soort === 'slaap') {
      const prev = entries.find(e => e.soort === m.soort && e.datum === m.datum && e.status === 'vastgelegd');
      const oud = prev ? prev.oud : (m.soort === 'gewicht' ? await db.getWeightOn(userId, m.datum) : await db.getSleepOn(userId, m.datum));
      let nieuw;
      if (m.soort === 'gewicht') {
        nieuw = { kg: m.kg };
        await db.upsertWeight(userId, m.datum, m.kg, 'coach');
      } else {
        nieuw = { hours: m.uren, quality: m.kwaliteit };
        await db.upsertSleep(userId, m.datum, { hours: m.uren, quality: m.kwaliteit, source: 'coach' });
      }
      const e = coachData.makeEntry(prev ? prev.id : nextId(), m.soort, m.datum, nieuw, oud);
      if (prev) entries[entries.indexOf(prev)] = e; else entries.push(e);
      await logged(m.soort);
      return coachData.toolResultFor(e);
    }

    // voeding: product uit wat PeakForm al kent, waarden nooit van de AI.
    const pick = coachData.pickFood(await db.searchFoods(userId, m.product, 10), m.product);
    if (pick.fout) return { fout: pick.fout };
    const { entry, error } = foodLog.validateNewEntry(coachData.foodEntryBody(m, pick.product));
    if (error) return { fout: error };
    const dup = entries.find(e => e.soort === 'voeding' && e.status === 'vastgelegd' && e.datum === entry.date &&
      e.nieuw.meal === entry.meal && e.nieuw.product.key === entry.product.key && e.nieuw.quantity === entry.quantity);
    if (dup) return { ...coachData.toolResultFor(dup), opmerking: 'Stond al vastgelegd in deze beurt.' };
    const saved = await db.insertFoodLogEntry(userId, entry);
    const e = coachData.makeEntry(nextId(), 'voeding', entry.date,
      { product: { name: entry.product.name, brand: entry.product.brand, key: entry.product.key, portionLabel: entry.product.portionLabel }, quantity: entry.quantity, unit: entry.unit, meal: entry.meal },
      null, { food_log_id: saved.id });
    entries.push(e);
    await logged('voeding');
    return coachData.toolResultFor(e);
  }

  async function propose(input) {
    const { settings, goals } = await loadSettingsAndGoals(db, userId);
    const { proposal, rejected } = coachData.validateSettingsProposal(input, { settings, goals, todayISO });
    if (!proposal) return { fout: 'Geen geldige wijziging: ' + rejected.map(r => (r.veld || 'veld') + ': ' + r.reden).join('; ') };
    settingsProposal = proposal;
    return {
      kaart_klaar: proposal.wijzigingen.map(w => w.label + ': ' + w.van + ' → ' + w.naar),
      ...(rejected.length ? { niet_opgenomen: rejected.map(r => (r.veld || 'veld') + ': ' + r.reden) } : {}),
      opmerking: 'De atleet beslist met Toepassen of Niet doen. Doe niet alsof het al is aangepast.',
    };
  }

  return {
    names: new Set([coachData.DATA_TOOL.name, coachData.SETTINGS_TOOL.name]),
    run: (name, input) => (name === coachData.DATA_TOOL.name ? record(input) : propose(input)),
    get entries() { return entries; },
    get settingsProposal() { return settingsProposal; },
  };
}

class Conflict extends Error {
  constructor(message) { super(message); this.status = 409; }
}

// Ongedaan maken van één bonregel. Lukt alleen als de waarde sinds het
// vastleggen niet veranderde; anders Conflict en verandert er niets.
async function undoEntry({ db, userId, message, entryId }) {
  const log = Array.isArray(message?.data_log) ? message.data_log : [];
  const e = log.find(x => x.id === entryId);
  if (!e) { const err = new Error('vastlegging niet gevonden'); err.status = 404; throw err; }
  if (e.status !== 'vastgelegd') throw new Conflict('Dit is al ongedaan gemaakt.');

  if (e.soort === 'gewicht') {
    const cur = await db.getWeightOn(userId, e.datum);
    if (!cur || cur.kg !== e.nieuw.kg) throw new Conflict('Je gewicht van die dag is intussen aangepast. Pas het zo nodig aan in Voortgang.');
    if (e.oud) await db.upsertWeight(userId, e.datum, e.oud.kg, e.oud.source || 'manual');
    else await db.deleteWeight(userId, e.datum);
  } else if (e.soort === 'slaap') {
    const cur = await db.getSleepOn(userId, e.datum);
    if (!cur || cur.hours !== e.nieuw.hours || (cur.quality ?? null) !== (e.nieuw.quality ?? null)) {
      throw new Conflict('Je slaap van die nacht is intussen aangepast.');
    }
    if (e.oud) await db.upsertSleep(userId, e.datum, { hours: e.oud.hours, quality: e.oud.quality, source: e.oud.source || 'manual' });
    else await db.deleteSleep(userId, e.datum);
  } else {
    const cur = await db.getFoodLogEntry(userId, e.food_log_id);
    if (!cur) throw new Conflict('Deze voedingsregel bestaat niet meer.');
    await db.deleteFoodLogEntry(userId, e.food_log_id);
  }
  const next = log.map(x => (x.id === entryId ? { ...x, status: 'ongedaan', ongedaan_op: new Date().toISOString() } : x));
  return db.updateCoachDataLog(userId, message.id, next);
}

// Besluit op een gegevenskaart: toepassen, afwijzen of ongedaan.
async function decideSettings({ db, userId, message, besluit }) {
  const p = message?.settings_proposal;
  if (!p) { const err = new Error('voorstel niet gevonden'); err.status = 404; throw err; }

  if (besluit === 'afwijzen') {
    if (p.status !== 'open') throw new Conflict('Voorstel is al ' + p.status + '.');
    const u = await db.updateCoachSettingsProposal(userId, message.id, 'open', { ...p, status: 'afgewezen' });
    if (!u) throw new Conflict('Voorstel is al beslist.');
    return u;
  }

  const cur = await loadSettingsAndGoals(db, userId);
  if (besluit === 'toepassen') {
    if (p.status !== 'open') throw new Conflict('Voorstel is al ' + p.status + '.');
    const r = coachData.applySettingsProposal(p, cur);
    if (r.conflicts) throw new Conflict('Toepassen kan niet: ' + r.conflicts.map(c => c.reden).join(' ') + ' Vraag de coach om een nieuw voorstel.');
    // Een andere FTP krijgt de datum van vandaag (canon:FIE-04); de oude datum
    // gaat mee voor ongedaan maken.
    const todayISO = new Date().toISOString().slice(0, 10);
    if (r.settings) r.settings = { ...cur.settings, ...resolveFtpSettings(cur.settings, r.settings, todayISO).patch };
    const { ftpDate = null, ftpTest = null } = cur.settings || {};
    const u = await db.updateCoachSettingsProposal(userId, message.id, 'open', { ...p, status: 'toegepast', toegepast_op: new Date().toISOString(), ftp_oud: { ftpDate, ftpTest } });
    if (!u) throw new Conflict('Voorstel is al beslist.');
    try { await db.saveUserFields(userId, r); } catch (e) { await db.updateCoachSettingsProposal(userId, message.id, 'toegepast', p).catch(() => {}); throw e; }
    return u;
  }

  if (besluit === 'ongedaan') {
    if (p.status !== 'toegepast') throw new Conflict('Alleen een toegepast voorstel kan ongedaan worden gemaakt.');
    const r = coachData.undoSettingsProposal(p, cur);
    if (r.conflicts) throw new Conflict('Ongedaan maken kan niet meer: ' + r.conflicts.map(c => c.reden).join(' ') + ' Pas het zo nodig aan in Instellingen.');
    if (r.settings && p.wijzigingen.some(w => w.veld === 'ftp')) Object.assign(r.settings, p.ftp_oud || { ftpDate: null, ftpTest: null });
    const u = await db.updateCoachSettingsProposal(userId, message.id, 'toegepast', { ...p, status: 'teruggedraaid', teruggedraaid_op: new Date().toISOString() });
    if (!u) throw new Conflict('Voorstel is intussen al gewijzigd.');
    try { await db.saveUserFields(userId, r); } catch (e) { await db.updateCoachSettingsProposal(userId, message.id, 'teruggedraaid', p).catch(() => {}); throw e; }
    return u;
  }
  const err = new Error('besluit moet toepassen, afwijzen of ongedaan zijn'); err.status = 400; throw err;
}

module.exports = { createRecorder, undoEntry, decideSettings, Conflict };
