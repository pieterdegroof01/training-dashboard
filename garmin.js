'use strict';
// Garmin Connect Personal API (B4). Alleen eigen data, alleen lezen, alleen
// ophalen (geen push). Endpoints en authenticatie volgen Garmins eigen client
// github.com/garmin/connect-personal-api-python (constants.py, auth.py,
// client.py) en de OpenAPI-beschrijving op developer.garmin.com
// (gc-developer-program/personal/swagger-docs), geverifieerd 2026-12-20.
//
// Authenticatie: de API-key (env GARMIN_API_KEY, aangemaakt in Garmin Connect
// web) wordt met POST .../personal-api-key/token en header "Authorization:
// ApiKey <key>" geruild voor een bearer-JWT (antwoord is de kale tokentekst,
// geldig ~24 uur, geen refresh token). Het token leeft alleen in het geheugen:
// na een herstart haalt de eerste ophaling een nieuw token. Keys en tokens
// worden nooit gelogd; foutmeldingen dragen alleen de HTTP-status.
//
// Wat PeakForm ophaalt: slaap (uren + Garmin-slaapscore), gewicht, HRV
// (nachtgemiddelde, 7-daags gemiddelde, status) en rusthartslag. HRV en
// rusthartslag worden alleen opgeslagen; ze tellen niet mee in readiness
// zolang de canon er geen sectie voor heeft. Activiteiten blijven via Strava.

const BASE_URL = 'https://personal.connectapi.garmin.com';
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';
const REFRESH_WINDOW_SEC = 60 * 60; // zelfde venster als Garmins client
const TIMEOUT_MS = 30000;

// Datum (YYYY-MM-DD) n dagen voor of na een datum.
function shiftDate(date, days) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// exp-claim van een JWT, zonder handtekeningcontrole (zoals Garmins client).
function jwtExpiration(token) {
  try {
    const payload = token.split('.')[1];
    const json = JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    const exp = Number(json.exp);
    if (!Number.isFinite(exp)) throw new Error('geen exp');
    return exp;
  } catch {
    throw new Error('Garmin gaf geen geldig token terug (JWT zonder exp)');
  }
}

// Foutmelding zonder key, token of headers: alleen status en pad.
function describeError(e, what) {
  const status = e?.response?.status;
  if (status === 401 || status === 403) {
    return `${what}: Garmin weigert de toegang (HTTP ${status}); API-key verlopen of ingetrokken?`;
  }
  if (status === 429) return `${what}: Garmin beperkt het aantal verzoeken (HTTP 429)`;
  if (status) return `${what}: HTTP ${status}`;
  return `${what}: ${e?.code || e?.message || 'onbekende fout'}`;
}

function createGarminClient({ get, post, apiKey, nowSec = () => Math.floor(Date.now() / 1000), baseUrl = BASE_URL }) {
  const cache = { token: null, expiresAt: 0, key: null };

  async function getToken() {
    const key = (apiKey() || '').trim();
    if (!key) throw new Error('GARMIN_API_KEY ontbreekt');
    if (cache.token && cache.key === key && cache.expiresAt - nowSec() > REFRESH_WINDOW_SEC) return cache.token;
    let resp;
    try {
      resp = await post(baseUrl + TOKEN_PATH, null, {
        headers: { Accept: '*/*', Authorization: `ApiKey ${key}` },
        responseType: 'text',
        transformResponse: [d => d],
        timeout: TIMEOUT_MS,
      });
    } catch (e) {
      throw new Error(describeError(e, 'Token ophalen'));
    }
    const token = String(resp.data ?? '').trim();
    const exp = jwtExpiration(token);
    Object.assign(cache, { token, expiresAt: exp, key });
    return token;
  }

  async function getJson(path, params) {
    const token = await getToken();
    try {
      const resp = await get(baseUrl + path, {
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
        params,
        timeout: TIMEOUT_MS,
      });
      // 204 of lege body: geen data voor die periode.
      return resp.status === 204 || resp.data === '' ? null : resp.data;
    } catch (e) {
      // Een geweigerd token (ingetrokken key) mag de volgende poging niet blokkeren.
      if (e?.response?.status === 401) Object.assign(cache, { token: null, expiresAt: 0 });
      throw new Error(describeError(e, path.split('/')[1] || path));
    }
  }

  // Inclusieve datumbereiken. Limieten per call volgens de API-beschrijving:
  // slaap 31 dagen, gewicht en HRV ruim (tot een jaar), dagsamenvatting 1 jaar.
  return {
    cache,
    getToken,
    sleepSummaries: (start, end) => getJson('/sleep-service/sleep/dailySleepSummariesByDate', { startDate: start, endDate: end }),
    weightRange: (start, end) => getJson(`/weight-service/weight/range/${start}/${end}`, { includeAll: 'false' }),
    hrvSummaries: (start, end) => getJson(`/hrv-service/hrv/daily/${start}/${end}`),
    dailySummaries: (start, end) => getJson('/usersummary-service/v2/dailysummaries', { startDate: start, endDate: end }),
  };
}

// ── Pure omzetting van Garmin-antwoorden ─────────────────────────────────────

const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const num = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// DailySleepDTO[]: calendarDate is de ochtend waarop de nacht eindigt, net als
// de datum in de PeakForm-tabel sleep. Uren = sleepTimeSeconds (zonder dutjes),
// score = sleepScores.overall.value (0-100). Nachten zonder meting vallen weg.
function parseSleep(list) {
  const out = [];
  for (const d of Array.isArray(list) ? list : []) {
    if (!d || !isDate(d.calendarDate)) continue;
    const sec = num(d.sleepTimeSeconds);
    if (!sec || sec <= 0) continue;
    const score = num(d.sleepScores?.overall?.value);
    out.push({
      date: d.calendarDate,
      hours: Math.round((sec / 3600) * 100) / 100,
      score: score !== null && score >= 0 && score <= 100 ? Math.round(score) : null,
    });
  }
  return out;
}

// WeightRangeDTO.dailyWeightSummaries[].latestWeight. De beschrijving noemt
// kilogram; de oudere Connect-API gaf gram. Boven 1000 is het dus gram.
function parseWeights(range) {
  const out = [];
  for (const s of Array.isArray(range?.dailyWeightSummaries) ? range.dailyWeightSummaries : []) {
    const date = isDate(s?.summaryDate) ? s.summaryDate : s?.latestWeight?.calendarDate;
    let kg = num(s?.latestWeight?.weight);
    if (!isDate(date) || kg === null || kg <= 0) continue;
    if (kg > 1000) kg = kg / 1000;
    if (kg < 20 || kg > 300) continue;
    out.push({ date, kg: Math.round(kg * 10) / 10 });
  }
  return out;
}

// HrvDailySummaryDTO.hrvSummaries[]: alleen opslaan, nog niet in readiness.
function parseHrv(dto) {
  const out = [];
  for (const h of Array.isArray(dto?.hrvSummaries) ? dto.hrvSummaries : []) {
    if (!h || !isDate(h.calendarDate)) continue;
    const lastNight = num(h.lastNightAvg);
    const weekly = num(h.weeklyAvg);
    if (lastNight === null && weekly === null) continue;
    out.push({ date: h.calendarDate, hrvLastNight: lastNight, hrvWeeklyAvg: weekly, hrvStatus: typeof h.status === 'string' ? h.status : null });
  }
  return out;
}

// ApiDocumentListUserDailySummaryV2DTO.data[].heartRate.restingValue.
function parseRestingHr(doc) {
  const out = [];
  for (const d of Array.isArray(doc?.data) ? doc.data : []) {
    const rhr = num(d?.heartRate?.restingValue);
    if (!d || !isDate(d.calendarDate) || rhr === null || rhr <= 0) continue;
    out.push({ date: d.calendarDate, restingHr: Math.round(rhr) });
  }
  return out;
}

// HRV en rusthartslag per dag samenvoegen tot rijen voor garmin_daily.
function mergeDaily(hrv, rhr) {
  const byDate = new Map();
  const row = date => {
    if (!byDate.has(date)) byDate.set(date, { date, hrvLastNight: null, hrvWeeklyAvg: null, hrvStatus: null, restingHr: null });
    return byDate.get(date);
  };
  for (const h of hrv) Object.assign(row(h.date), { hrvLastNight: h.hrvLastNight, hrvWeeklyAvg: h.hrvWeeklyAvg, hrvStatus: h.hrvStatus });
  for (const r of rhr) row(r.date).restingHr = r.restingHr;
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

// ── Ophalen ──────────────────────────────────────────────────────────────────

// Venster: de laatste SYNC_DAYS dagen tot en met vandaag, zodat een gemiste
// dag (app uit, Garmin nog niet gesynchroniseerd) bij de volgende keer
// alsnog binnenkomt. Binnen de slaaplimiet van 31 dagen.
const SYNC_DAYS = 14;

// Haalt alles op; één mislukt onderdeel (bv. geen weegschaal) laat de rest
// doorgaan. Gooit alleen als niets lukte, met de eerste fout.
async function fetchGarminWindow(client, today, days = SYNC_DAYS) {
  const start = shiftDate(today, -(days - 1));
  const parts = await Promise.allSettled([
    client.sleepSummaries(start, today),
    client.weightRange(start, today),
    client.hrvSummaries(start, today),
    client.dailySummaries(start, today),
  ]);
  const errors = parts.filter(p => p.status === 'rejected').map(p => p.reason?.message || String(p.reason));
  if (errors.length === parts.length) throw new Error(errors[0]);
  const val = i => (parts[i].status === 'fulfilled' ? parts[i].value : null);
  return {
    start,
    end: today,
    sleep: parseSleep(val(0)),
    weights: parseWeights(val(1)),
    daily: mergeDaily(parseHrv(val(2)), parseRestingHr(val(3))),
    errors,
  };
}

// Eenmalige terugvulling van gewicht, HRV en rusthartslag (B4b, B4c), in vaste
// vensters van 365 dagen terug in de tijd (de limiet per call). Slaap zit er
// niet in: 31 dagen per call en zonder horloge is er geen slaaphistorie. Een
// leeg venster is geen einde: previousDateWeight ontbreekt ook als er vóór een
// lang gat nog metingen staan, dus alle vensters worden afgelopen. Een mislukt
// gewichtsvenster telt in gewichtFouten; na twee op rij stopt de lus (sleutel
// geweigerd of afgeknepen). apply(win) schrijft weg.
const BACKFILL_DAYS = 365;
async function backfillGarmin(client, today, { apply, maxWindows = 15, pauseMs = 1000, sleepFn = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let end = today;
  let mislukt = 0;
  const totaal = { vensters: 0, gewicht: 0, dagwaarden: 0, oudsteGewicht: null, gewichtFouten: 0, fouten: [] };
  for (let i = 0; i < maxWindows; i++) {
    if (i > 0) await sleepFn(pauseMs);
    const start = shiftDate(end, -(BACKFILL_DAYS - 1));
    const parts = await Promise.allSettled([
      client.weightRange(start, end),
      client.hrvSummaries(start, end),
      client.dailySummaries(start, end),
    ]);
    totaal.vensters++;
    for (const p of parts) if (p.status === 'rejected') totaal.fouten.push(`${start}..${end}: ${p.reason?.message || p.reason}`);
    const val = j => (parts[j].status === 'fulfilled' ? parts[j].value : null);
    const weights = parseWeights(val(0));
    const daily = mergeDaily(parseHrv(val(1)), parseRestingHr(val(2)));
    const res = await apply({ start, end, sleep: [], weights, daily });
    totaal.gewicht += res.weights;
    totaal.dagwaarden += res.daily;
    if (weights.length) totaal.oudsteGewicht = weights.map(w => w.date).sort()[0];
    if (parts[0].status === 'rejected') {
      totaal.gewichtFouten++;
      if (++mislukt >= 2) break;
    } else mislukt = 0;
    end = shiftDate(start, -1);
  }
  return totaal;
}

// Hoe vaak de paginalading en de uurtimer Garmin mogen ophalen: Garmin
// publiceert geen limieten maar mag afknijpen, en slaap en gewicht komen één
// keer per dag binnen. Nu synchroniseren voor Garmin negeert deze grens.
const MIN_INTERVAL_MS = 3 * 60 * 60 * 1000;

function garminDue(lastOkIso, nowMs = Date.now(), minIntervalMs = MIN_INTERVAL_MS) {
  if (!lastOkIso) return true;
  const t = Date.parse(lastOkIso);
  return !Number.isFinite(t) || nowMs - t >= minIntervalMs;
}

module.exports = {
  BASE_URL, TOKEN_PATH, SYNC_DAYS, MIN_INTERVAL_MS,
  createGarminClient, fetchGarminWindow, backfillGarmin, garminDue,
  parseSleep, parseWeights, parseHrv, parseRestingHr, mergeDaily, jwtExpiration, shiftDate,
};
