'use strict';

// Laadtijd maatregel 3 (LT3): gelezen data en engine-uitkomsten in het geheugen
// van de app. Kan omdat de app altijd aan staat en per omgeving één replica
// heeft. Eén lading van Vandaag las de activiteitentabel zes keer volledig over
// de oceaan; nu één keer, en daarna niet meer zolang er niets verandert.
//
// Geldigheid rust op twee dingen tegelijk:
//  1. Generatie: elke schrijvende query van deze app op een invoertabel
//     (INSERT/UPDATE/DELETE, het COMMIT daarna, DDL) hoogt de teller op, bij
//     de start en bij de afronding.
//     Een entry geldt alleen in de generatie waarin hij begon te lezen.
//  2. Invoerstempel: de vingerafdruk van de invoertabellen die Postgres zelf
//     rekent (db.getInputFingerprint, LT2). Die vangt schrijfacties van buiten
//     dit proces (de oude container tijdens een deploy, handwerk in psql). De
//     stempel wordt hooguit TRUST_MS hergebruikt zolang de generatie gelijk is.
//
// Waarden gaan als kopie (structuredClone) naar buiten, zodat een aanroeper die
// een array sorteert of een object aanvult de cache niet beschadigt.
// Bewust geen Postgres-cache: afgeleide, herbouwbare data. Na een herstart is
// alles één keer koud.

const READ_RE = /^\s*(select|with|show|explain|values|table)\b/i;
const QUIET_RE = /^\s*(begin|start\s+transaction|set|savepoint|release)\b/i;
const MODIFY_RE = /\b(insert|update|delete|merge|truncate|copy|alter|create|drop|grant|revoke|vacuum|refresh|nextval|setval|pg_advisory)\b/i;

function stripComments(text) {
  return String(text || '').replace(/^(\s*(--[^\n]*\n|\/\*[\s\S]*?\*\/))+/, '');
}

// true = deze query verandert geen data. Bij twijfel false (dan wordt de cache
// ongeldig, wat alleen tijd kost).
function isReadOnlySql(text) {
  const t = stripComments(text);
  if (QUIET_RE.test(t)) return true;
  return READ_RE.test(t) && !MODIFY_RE.test(t);
}

const TX_END_RE = /^\s*(commit|end|rollback|prepare\s+transaction|commit\s+prepared)\b/i;
const DML_RE = /^\s*(insert|update|delete|merge|truncate|copy|with)\b/i;

// Raakt deze schrijvende query een invoertabel? DDL (ALTER, CREATE, DROP) en
// alles wat geen gewone DML is telt altijd: liever een keer te veel opnieuw
// lezen. Zonder tabellenlijst telt elke schrijfactie.
function touchesInputTables(text, tableRe) {
  if (!tableRe) return true;
  const t = stripComments(text);
  if (!DML_RE.test(t)) return true;
  return tableRe.test(t);
}

function createDataCache({ fingerprint, inputTables = null, trustMs = 10000, maxEntries = 64, clone = structuredClone, now = Date.now, enabled = true } = {}) {
  const tableRe = inputTables && inputTables.length ? new RegExp('\\b(' + inputTables.join('|') + ')\\b', 'i') : null;
  let gen = 0;
  let on = enabled;
  const stamps = new Map();  // userId -> { gen, at, promise }
  const entries = new Map(); // naam -> { key, at, promise }

  function bump() { gen++; }

  function setEnabled(v) { on = !!v; if (!on) clear(); }
  function clear() { stamps.clear(); entries.clear(); }

  // Sleutel van de huidige datastand: generatie + invoerstempel. null = geen
  // cache (stempel mislukt of cache uit); de aanroeper leest dan gewoon.
  function dataKey(userId) {
    if (!on || !fingerprint) return Promise.resolve(null);
    const g = gen;
    const s = stamps.get(userId);
    if (s && s.gen === g && now() - s.at < trustMs) return s.promise;
    const entry = { gen: g, at: now(), promise: null };
    entry.promise = Promise.resolve()
      .then(() => fingerprint(userId))
      .then(fp => (fp ? g + ':' + fp : null))
      .catch(e => {
        if (stamps.get(userId) === entry) stamps.delete(userId);
        console.warn('dataCache: invoerstempel mislukt:', e.message);
        return null;
      });
    entry.promise.then(k => { if (k === null && stamps.get(userId) === entry) stamps.delete(userId); });
    stamps.set(userId, entry);
    return entry.promise;
  }

  function keyGen(key) { return Number(String(key).split(':', 1)[0]); }

  function remember(name, key, promise) {
    const entry = { key, at: now(), promise };
    entries.delete(name);
    entries.set(name, entry);
    while (entries.size > maxEntries) entries.delete(entries.keys().next().value);
    promise.catch(() => { if (entries.get(name) === entry) entries.delete(name); });
    return entry;
  }

  // Eén waarde per (naam, datastand). Gelijktijdige aanvragen delen dezelfde
  // lezing. ttlMs: extra maximale leeftijd (voor uitkomsten die van de klok
  // afhangen); leeg = alleen de datastand telt.
  // copy: false voor een waarde die alleen nog geserialiseerd wordt (res.json).
  async function cached(name, userId, compute, { ttlMs = null, extraKey = '', copy = true } = {}) {
    const dk = await dataKey(userId);
    if (dk === null || keyGen(dk) !== gen) return compute();
    const key = dk + '|' + extraKey;
    let e = entries.get(name);
    const fresh = e && e.key === key && (ttlMs == null || now() - e.at < ttlMs);
    if (!fresh) e = remember(name, key, Promise.resolve().then(compute));
    const v = await e.promise;
    return copy ? clone(v) : v;
  }

  // pg-client volgen: elke schrijvende query op een invoertabel hoogt de
  // generatie op bij start en bij afronding (een lezing die tijdens het
  // schrijven liep, telt zo nooit als vers). Schrijven naar andere tabellen
  // (synclog, AI-cache in de userrij, coachgesprekken) laat de cache staan.
  // Binnen een transactie telt het einde (COMMIT/ROLLBACK) ook: pas dan ziet
  // een andere verbinding de data.
  function trackClient(client) {
    if (!client || client.__pfDataCache) return client;
    client.__pfDataCache = true;
    let dirty = false; // deze verbinding schreef een invoertabel sinds het laatste transactie-einde
    const orig = client.query;
    client.query = function trackedQuery(cfg, ...rest) {
      const text = typeof cfg === 'string' ? cfg : cfg && cfg.text;
      if (isReadOnlySql(text)) return orig.call(this, cfg, ...rest);
      if (TX_END_RE.test(stripComments(text))) {
        if (!dirty) return orig.call(this, cfg, ...rest);
        dirty = false;
      } else if (touchesInputTables(text, tableRe)) {
        dirty = true;
      } else {
        return orig.call(this, cfg, ...rest);
      }
      bump();
      const cbIdx = rest.findIndex(a => typeof a === 'function');
      if (cbIdx >= 0) {
        const cb = rest[cbIdx];
        rest[cbIdx] = function (...args) { bump(); return cb.apply(this, args); };
        return orig.call(this, cfg, ...rest);
      }
      const r = orig.call(this, cfg, ...rest);
      if (r && typeof r.then === 'function') r.then(bump, bump);
      return r;
    };
    return client;
  }

  return {
    bump, clear, setEnabled, dataKey, cached, trackClient,
    get generation() { return gen; },
    get size() { return entries.size; },
  };
}

module.exports = { createDataCache, isReadOnlySql, touchesInputTables };
