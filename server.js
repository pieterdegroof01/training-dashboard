require('dotenv').config();
const express = require('express');
const axios = require('axios');
const fs = require('fs').promises;
const path = require('path');
const multer = require('multer');
const bcrypt = require('bcryptjs'); // bcryptjs i.p.v. bcrypt: pure-JS, geen native compilatie nodig op Railway
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const compression = require('compression');
const crypto = require('crypto');
const engine = require('./engine');
const foodLog = require('./foodLog');
const { activityLoads, strengthRows } = require('./activityFeed');
const { normalizeFixedSessions, applyFixedSessions, fixedSessionConflicts, describeFixedSessions, buildMacrocycle, goalsToGoalSet, solveWeek, summarizeWeek, sessionModality, getMondayOf, computePlanWindow, stravaModality, scoreEnduranceSession, scoreStrengthSession, matchSourceForSession, recomputeSessionLoad } = require('./planner');
const { getAthleteParams } = require('./athleteParams');
const { classifySession, classifySessionFromHR, computeWorkoutMuscleVolume, computeWorkoutStrengthSummary } = require('./engine');
const { initSchema, migrateFixedSessions, migrateGoalEvents, getGoalEvents, insertGoalEvent, updateGoalEvent, deleteGoalEvent, pool, query, getDefaultUser, saveUserFields, getActivities, getActivitiesLite, getLatestActivityStartDate, upsertActivity, upsertActivityMMP, upsertActivityThresholdPeaks, getHevyWorkouts, upsertHevyWorkout, getWeightMap, getNutrition, getSleep, upsertNutrition, deleteNutrition, getFoodLogEntries, getFoodLogEntry, insertFoodLogEntry, updateFoodLogEntry, deleteFoodLogEntry, getRecentFoods, searchFoods, upsertSleep, upsertWeight, deleteWeight, getActivityStream, upsertActivityStream, insertPrescription, replaceActivePrescriptions, getActivePrescriptions, upsertSessionOutcome, setPrescriptionStatus, getOutcomeHistory, upsertExerciseTemplate, getExerciseTemplates, getCoachMessages, insertCoachMessage, getCoachMessage, setCoachProposalStatus, updateCoachProposal, getAvailabilitySlots, replaceAvailabilitySlotsForDate, addToWaitlist, listWaitlist, waitlistStats, integrationStats } = require('./db');
const { toCsv } = require('./csv');
const { legacyToSlots, slotsToLegacyDay, mergeAvailabilityView } = require('./availability');
const { addDaysISO, weeklyLoadTotals, resolveModeInfo, weightGoalInfo, ceilingDatesForPlan } = require('./planOverview');
const coachReport = require('./coachReport');
const coachChat = require('./coachChat');
const coachApply = require('./coachApply');

// ── Cache-busted index HTML ───────────────────────────────────────────────────
const _fss = require('fs');
const _tokensHash = crypto.createHash('sha1').update(_fss.readFileSync(path.join(__dirname, 'public', 'css', 'tokens.css'))).digest('hex').slice(0, 10);
const _styleHash = crypto.createHash('sha1').update(_fss.readFileSync(path.join(__dirname, 'public', 'css', 'style.css'))).digest('hex').slice(0, 10);
const _appHash   = crypto.createHash('sha1').update(_fss.readFileSync(path.join(__dirname, 'public', 'js', 'app.js'))).digest('hex').slice(0, 10);
const INDEX_HTML = _fss.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8')
  .replace(/\/css\/tokens\.css(\?[^"]*)?/g, `/css/tokens.css?v=${_tokensHash}`)
  .replace(/\/css\/style\.css(\?[^"]*)?/g, `/css/style.css?v=${_styleHash}`)
  .replace(/\/js\/app\.js(\?[^"]*)?/g,     `/js/app.js?v=${_appHash}`);
const NOT_FOUND_HTML = _fss.readFileSync(path.join(__dirname, 'public', '404.html'), 'utf8')
  .replace(/\/css\/tokens\.css(\?[^"]*)?/g, `/css/tokens.css?v=${_tokensHash}`)
  .replace(/\/css\/style\.css(\?[^"]*)?/g, `/css/style.css?v=${_styleHash}`);
const _landingCssHash = crypto.createHash('sha1').update(_fss.readFileSync(path.join(__dirname, 'public', 'css', 'landing.css'))).digest('hex').slice(0, 10);
const _landingJsHash  = crypto.createHash('sha1').update(_fss.readFileSync(path.join(__dirname, 'public', 'js', 'landing.js'))).digest('hex').slice(0, 10);
const LANDING_HTML = _fss.readFileSync(path.join(__dirname, 'views', 'landing.html'), 'utf8')
  .replace(/\/css\/tokens\.css(\?[^"]*)?/g, `/css/tokens.css?v=${_tokensHash}`)
  .replace(/\/css\/landing\.css(\?[^"]*)?/g, `/css/landing.css?v=${_landingCssHash}`)
  .replace(/\/js\/landing\.js(\?[^"]*)?/g,   `/js/landing.js?v=${_landingJsHash}`);
const SIGNUP_HTML = _fss.readFileSync(path.join(__dirname, 'views', 'aanmelden.html'), 'utf8')
  .replace(/\/css\/tokens\.css(\?[^"]*)?/g, `/css/tokens.css?v=${_tokensHash}`)
  .replace(/\/css\/landing\.css(\?[^"]*)?/g, `/css/landing.css?v=${_landingCssHash}`)
  .replace(/\/js\/landing\.js(\?[^"]*)?/g,   `/js/landing.js?v=${_landingJsHash}`);

const SCHEMA_VERSION = 1;

// ── Anthropic-model (centraal) ───────────────────────────────────────────────
// Eén plek voor het model: bij een volgende deprecation alleen ANTHROPIC_MODEL
// (env) of deze default aanpassen. claude-sonnet-4-5 is per 2026-11-30 uitgefaseerd.
const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
// Sonnet 5.5 denkt standaard adaptief; dat denken telt mee in max_tokens en zou de
// korte coachteksten (200-500 tokens) afkappen. between_tools zet denken uit (gedrag
// gelijk aan sonnet-4-5) en wordt alleen door claude-sonnet-5-5 geaccepteerd.
const ANTHROPIC_THINKING = ANTHROPIC_MODEL === 'claude-sonnet-5-5' ? { thinking: { type: 'between_tools' } } : {};
function anthropicText(data) {
  return (data?.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
}

const BYPASS_IPS = process.env.AUTH_BYPASS_IPS
  ? process.env.AUTH_BYPASS_IPS.split(',').map(ip => ip.trim()).filter(Boolean)
  : [];

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = process.env.DATA_PATH || path.join(__dirname, 'data.json');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

app.use(compression());
app.use(express.json({ limit: '50mb' }));
app.use(cookieParser());
app.use((req, res, next) => {
  if (req.path.endsWith('.html') || req.path === '/') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
  next();
});

// ── Sessie-auth (JWT cookie) ──────────────────────────────────────────────────
// Hash genereren (eenmalig, lokaal):
//   node -e "console.log(require('bcryptjs').hashSync('jouwwachtwoord', 12))"
// Zet de output als AUTH_PASSWORD_HASH in je environment variables.

const AUTH_USERNAME     = process.env.AUTH_USERNAME;
const AUTH_PASSWORD_HASH = process.env.AUTH_PASSWORD_HASH;
const JWT_SECRET        = process.env.JWT_SECRET;

const AUTH_EXCLUDED = [
  '/auth/strava', '/auth/strava/callback', '/webhook/strava',
  '/api/login', '/login.html', '/welkom', '/aanmelden', '/api/waitlist',
];

function hasValidSession(req) {
  const clientIp = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip;
  if (BYPASS_IPS.length && BYPASS_IPS.includes(clientIp)) return true;
  const token = req.cookies?.peakform_session;
  if (!token) return false;
  try {
    jwt.verify(token, JWT_SECRET);
    return true;
  } catch {
    return false;
  }
}

app.use((req, res, next) => {
  // Alleen HTML-pagina's en API-aanroepen vereisen een sessie; statische
  // assets (CSS, JS, afbeeldingen) mogen altijd door. De rootroute regelt
  // haar eigen sessiecheck (zie app.get('/', ...)), want die redirect naar
  // /welkom in plaats van /login.html.
  const needsAuth = req.path.endsWith('.html') || req.path.startsWith('/api/');
  if (!needsAuth) return next();
  if (AUTH_EXCLUDED.includes(req.path)) return next();
  if (hasValidSession(req)) return next();
  if (req.path.endsWith('.html')) return res.redirect('/login.html');
  const hadToken = !!req.cookies?.peakform_session;
  return res.status(401).json({ error: hadToken ? 'Sessie verlopen' : 'Niet ingelogd' });
});

app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!AUTH_USERNAME || !AUTH_PASSWORD_HASH || !JWT_SECRET) {
      return res.status(500).json({ ok: false, error: 'Auth niet geconfigureerd' });
    }
    const valid = username === AUTH_USERNAME && !!password &&
      await bcrypt.compare(password, AUTH_PASSWORD_HASH);
    if (!valid) return res.status(401).json({ ok: false });
    const token = jwt.sign({ username }, JWT_SECRET, { expiresIn: '30d' });
    res.cookie('peakform_session', token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/logout', (req, res) => {
  res.clearCookie('peakform_session');
  res.json({ ok: true });
});

app.get('/', (req, res) => {
  if (!hasValidSession(req)) return res.redirect(302, '/welkom');
  res.type('html').send(INDEX_HTML);
});
app.get('/welkom', (req, res) => {
  res.type('html').send(LANDING_HTML);
});
app.get('/aanmelden', (req, res) => {
  res.type('html').send(SIGNUP_HTML);
});

const WAITLIST_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const WAITLIST_RATE_LIMIT = 5;
const WAITLIST_RATE_WINDOW_MS = 60 * 60 * 1000;
const _waitlistRequests = new Map();

function isWaitlistRateLimited(ip) {
  const now = Date.now();
  for (const [key, timestamps] of _waitlistRequests) {
    const fresh = timestamps.filter(t => now - t < WAITLIST_RATE_WINDOW_MS);
    if (fresh.length === 0) _waitlistRequests.delete(key);
    else _waitlistRequests.set(key, fresh);
  }
  const timestamps = _waitlistRequests.get(ip) || [];
  if (timestamps.length >= WAITLIST_RATE_LIMIT) return true;
  timestamps.push(now);
  _waitlistRequests.set(ip, timestamps);
  return false;
}

app.post('/api/waitlist', async (req, res) => {
  try {
    const { email, sport, note, hp } = req.body || {};
    if (hp) return res.json({ ok: true }); // honeypot gevuld: doe alsof het gelukt is, verstuur niets

    const clientIp = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip;
    if (isWaitlistRateLimited(clientIp)) return res.json({ ok: true });

    if (typeof email !== 'string' || email.length > 254 || !WAITLIST_EMAIL_RE.test(email)) {
      return res.json({ ok: true });
    }

    const secret = process.env.SESSION_SECRET || JWT_SECRET;
    const ipHash = secret ? crypto.createHash('sha256').update(clientIp + secret).digest('hex') : null;

    await addToWaitlist({
      email: email.trim().toLowerCase(),
      sport: typeof sport === 'string' && sport ? sport.slice(0, 100) : null,
      note: typeof note === 'string' ? note.slice(0, 500) : null,
      source: 'aanmelden',
      ipHash,
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Waitlist-opname mislukt:', err.message);
    res.json({ ok: true });
  }
});
const TAB_ROUTES = ['week', 'activiteiten', 'voeding', 'coach', 'doelen', 'voortgang', 'trends', 'instellingen'];
TAB_ROUTES.forEach(slug => {
  app.get('/' + slug, (req, res) => res.type('html').send(INDEX_HTML));
});
app.use(express.static('public'));
app.use('/activity-ui', express.static(path.join(__dirname, 'activity-detail', 'dist')));

// ── Data persistence ──────────────────────────────────────────────────────────

async function loadData() {
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    return JSON.parse(raw);
  } catch {
    return {
      goals: { primary: '', weightTarget: '90-92', timeline: '', notes: '' },
      patterns: [],
      nutrition: {},
      weight: {},
      weekPlan: {},
      activityCache: { lastSync: null, activities: [] },
      settings: { unreliablePowerStart: '2020-01-01', unreliablePowerEnd: '2020-12-31', ftp: 280, lthr: null },
      aiInsights: {},
      weekAvailability: {}
    };
  }
}

async function saveData(data) {
  await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2));
}

function migrateData(data) {
  if ((data.schemaVersion ?? -1) < SCHEMA_VERSION) {
    console.info(`Migratie uitgevoerd: schema ${data.schemaVersion ?? 'onbekend'} → ${SCHEMA_VERSION}`);
    data.aiInsights = {};
    data.schemaVersion = SCHEMA_VERSION;
  }
  return data;
}

function simpleHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = Math.imul(31, h) + str.charCodeAt(i) | 0;
  return Math.abs(h).toString(36);
}

function parseBriefingJSON(raw) {
  if (!raw) return null;
  let s = raw.trim();
  // strip eventuele codeblok-fences
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  // pak het eerste { tot het laatste }
  const first = s.indexOf('{'), last = s.lastIndexOf('}');
  if (first === -1 || last === -1 || last <= first) return null;
  let obj;
  try { obj = JSON.parse(s.slice(first, last + 1)); } catch { return null; }
  if (!obj || typeof obj.kop !== 'string' || typeof obj.kopAccent !== 'string' || typeof obj.body !== 'string') return null;
  const accents = Array.isArray(obj.accents) ? obj.accents.filter(a => typeof a === 'string' && a.length && obj.body.includes(a)).slice(0, 4) : [];
  return { kop: obj.kop.trim(), kopAccent: obj.kopAccent.trim(), body: obj.body.trim(), accents };
}

function assignPowerSource(activity) {
  if (!activity.average_watts) {
    activity.powerSource = null;
  } else if (activity.device_watts === true) {
    activity.powerSource = 'measured';
  } else if (activity.device_watts === false) {
    activity.powerSource = 'estimated';
  } else {
    // device_watts ontbreekt in cache (oudere Strava-export)
    activity.powerSource = 'unknown';
  }
}

function getMealTimings(settings) {
  const mt = settings?.mealTimes || {};
  return {
    weekday: {
      breakfast: mt.weekdayBreakfast || '07:30',
      lunch:     mt.weekdayLunch     || '12:30',
      dinner:    mt.weekdayDinner    || '18:30',
      snack:     mt.weekdaySnack     || '10:00',
      bedtime:   mt.weekdayBedtime   || '22:00',
    },
    weekend: {
      breakfast: mt.weekendBreakfast || '09:00',
      lunch:     mt.weekendLunch     || '13:00',
      dinner:    mt.weekendDinner    || '19:00',
      snack:     mt.weekendSnack     || '11:00',
      bedtime:   mt.weekendBedtime   || '22:00',
    }
  };
}

// ── Strava token management ───────────────────────────────────────────────────

let stravaCache = { accessToken: null, expiresAt: 0 };

async function getStravaToken() {
  const nowSec = Math.floor(Date.now() / 1000);
  if (stravaCache.accessToken && nowSec < stravaCache.expiresAt - 300) return stravaCache.accessToken;
  const resp = await axios.post('https://www.strava.com/oauth/token', {
    client_id: process.env.STRAVA_CLIENT_ID,
    client_secret: process.env.STRAVA_CLIENT_SECRET,
    refresh_token: process.env.STRAVA_REFRESH_TOKEN,
    grant_type: 'refresh_token'
  });
  stravaCache.accessToken = resp.data.access_token;
  stravaCache.expiresAt = resp.data.expires_at;
  if (resp.data.refresh_token) process.env.STRAVA_REFRESH_TOKEN = resp.data.refresh_token;
  return stravaCache.accessToken;
}

// ── Full history fetch with pagination ───────────────────────────────────────

async function fetchActivitiesFromStrava(token, afterTimestamp = null) {
  const all = [];
  let page = 1;
  while (true) {
    const params = { per_page: 200, page };
    if (afterTimestamp) params.after = afterTimestamp;
    const resp = await axios.get('https://www.strava.com/api/v3/athlete/activities', {
      headers: { Authorization: `Bearer ${token}` }, params
    });
    if (!resp.data?.length) break;
    all.push(...resp.data);
    if (resp.data.length < 200) break;
    page++;
    await new Promise(r => setTimeout(r, 200));
  }
  return all;
}

// ── ATL / CTL / TSB (duurtraining only — voor history-summary en charts) ─────

const ENDURANCE_TYPES = engine.ENDURANCE_TYPES;

// ── In-memory analytics-memo (ephemeral, per container) ──────────────────────
// De trends-endpoints herberekenen zware reeksen: rollingFtp wekelijks over de
// hele historie en CP-fits maandelijks. Die uitkomst verandert alleen als
// activiteiten, gewicht of instellingen wijzigen. We cachen de JSON-respons per
// data-fingerprint in het geheugen: eerste opening na een sync of redeploy rekent
// koud, elke volgende opening is instant. Bewust géén Postgres-cache; dit is
// afgeleide, herbouwbare data en verlies bij redeploy is prima (Volume-Mount-
// blocker speelt hier niet). Met ?force=1 omzeil je de memo, voor het enige geval
// dat de fingerprint niet detecteert: een historische mmp-herberekening zonder
// nieuwe activiteit.
const _analyticsMemo = new Map(); // key: `${fp}::${endpoint}` → value
const _ANALYTICS_MEMO_MAX = 16;
function _settingsHash(s) {
  const str = JSON.stringify(s || {});
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return h >>> 0;
}
function analyticsFingerprint(activities, weightMap, settings) {
  const n = activities.length;
  const last = n ? (activities[n - 1].start_date || '') : '';
  const wCount = weightMap ? Object.keys(weightMap).length : 0;
  return `${n}|${last}|${wCount}|${_settingsHash(settings)}`;
}
function memoGet(fp, endpoint) {
  return _analyticsMemo.get(`${fp}::${endpoint}`);
}
function memoSet(fp, endpoint, value) {
  _analyticsMemo.set(`${fp}::${endpoint}`, value);
  if (_analyticsMemo.size > _ANALYTICS_MEMO_MAX) {
    _analyticsMemo.delete(_analyticsMemo.keys().next().value);
  }
}

function calcMetrics(activities, settings) {
  const dailyLoad = {};
  const _m = {};
  const ftpAsOf = (d) => (_m[d] ??= engine.ftpForDate(activities, settings, d, 60));
  activities.filter(a => ENDURANCE_TYPES.has(a.type)).forEach(a => {
    const d = a.start_date?.split('T')[0];
    if (d) dailyLoad[d] = (dailyLoad[d] || 0) + engine.computeETLForActivity(a, settings, ftpAsOf(d)).etl;
  });

  const dates = Object.keys(dailyLoad).sort();
  if (!dates.length) return { atl: 0, ctl: 0, tsb: 0 };

  const k7 = 1 - Math.exp(-1 / 7);
  const k42 = 1 - Math.exp(-1 / 42);
  let atl = 0, ctl = 0;

  const start = new Date(dates[0]);
  for (let d = new Date(start); d <= new Date(); d.setDate(d.getDate() + 1)) {
    const key = d.toISOString().split('T')[0];
    const load = dailyLoad[key] || 0;
    atl = atl + k7 * (load - atl);
    ctl = ctl + k42 * (load - ctl);
  }

  return {
    atl: Math.round(atl * 10) / 10,
    ctl: Math.round(ctl * 10) / 10,
    tsb: Math.round((ctl - atl) * 10) / 10
  };
}

function buildHistorySummary(activities, settings) {
  const monthly = {};
  activities.forEach(a => {
    const month = a.start_date?.substring(0, 7);
    if (!month) return;
    if (!monthly[month]) monthly[month] = { count: 0, min: 0, km: 0, watts: [], types: {}, disc: { fiets: 0, loop: 0, kracht: 0, overig: 0 } };
    const m = monthly[month];
    m.count++;
    m.min += Math.round((a.moving_time || 0) / 60);
    // Zelfde indeling als het volume per discipline in /api/charts/data.
    const disc = (a.type === 'Ride' || a.type === 'VirtualRide') ? 'fiets'
      : (a.type === 'Run' || a.type === 'TrailRun') ? 'loop'
      : (a.type === 'WeightTraining' || a.type === 'Workout') ? 'kracht' : 'overig';
    m.disc[disc] += (a.moving_time || 0) / 3600;
    m.km += (a.distance || 0) / 1000;
    m.types[a.type] = (m.types[a.type] || 0) + 1;
    const date = a.start_date?.split('T')[0] || '';
    const reliable = !(date >= settings.unreliablePowerStart && date <= settings.unreliablePowerEnd);
    if (a.average_watts && reliable) m.watts.push(a.average_watts);
  });

  const summary = Object.entries(monthly).sort().map(([month, m]) => ({
    month,
    activiteiten: m.count,
    totaal_uur: Math.round(m.min / 60 * 10) / 10,
    totaal_km: Math.round(m.km),
    gem_watt: m.watts.length ? Math.round(m.watts.reduce((a, b) => a + b) / m.watts.length) : null,
    typen: m.types,
    uur_per_discipline: Object.fromEntries(Object.entries(m.disc).map(([k, v]) => [k, Math.round(v * 10) / 10]))
  }));

  const topWatt = activities
    .filter(a => a.average_watts && a.moving_time > 1800)
    .filter(a => { const d = a.start_date?.split('T')[0] || ''; return !(d >= settings.unreliablePowerStart && d <= settings.unreliablePowerEnd); })
    .sort((a, b) => b.average_watts - a.average_watts)
    .slice(0, 5)
    .map(a => ({ datum: a.start_date?.split('T')[0], naam: a.name, watt: Math.round(a.average_watts), duur_min: Math.round(a.moving_time / 60) }));

  return { maandelijks: summary.slice(-24), topVermogen: topWatt };
}

// ── Session completion matching ───────────────────────────────────────────────

function getISOWeekBounds() {
  const now = new Date();
  const dow = now.getDay(); // 0=Sun
  const monday = new Date(now);
  monday.setDate(now.getDate() - (dow === 0 ? 6 : dow - 1));
  monday.setHours(12, 0, 0, 0);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return {
    monday: monday.toISOString().split('T')[0],
    sunday: sunday.toISOString().split('T')[0],
    today:  now.toISOString().split('T')[0]
  };
}

// C5j: de periodisering in de engine (computeTrainingPlan) rekent met het
// urenbudget en de leerlaag-knoppen. Eén helper zodat elke computeFullState-
// aanroep die een trainingPlan nodig heeft hetzelfde weekdoel, dezelfde fase
// en dezelfde verdeling krijgt als de planner. Urenbudget uit de
// beschikbaarheid van deze week geldt alleen als settings.weekCapacity.hours
// ontbreekt; die keuze maakt de engine.
async function planInputs(user, dbSlots = null) {
  const { monday, sunday } = getISOWeekBounds();
  const rawSlots = dbSlots ?? await getAvailabilitySlots(user.id, monday, sunday);
  const slots = mergeAvailabilityView(rawSlots, user.week_availability || {}, monday, sunday);
  const athleteParams = await getAthleteParams(user.id);
  const templatesById = await getExerciseTemplates(user.id);
  // C8: doelen met A/B/C-prioriteit uit de goals-tabel; de engine leest ze als
  // data.goalEvents (fase, taper, dagplafonds rond B- en C-doelen).
  const goalEvents = await getGoalEvents(user.id);
  return { athleteParams, templatesById, goalEvents, planWeeklyHours: slots.reduce((t, sl) => t + sl.minutes, 0) / 60 };
}

// C5m: fietsplafond en vaste-sessieconflicten uit beenbelasting (Hevy-oefeningen,
// RPE, starttijd). Eén plek die de invoer ophaalt; de engine rekent.
async function legCeilingOutputs(userId, weekPlan, fixedSessions, hevyWorkouts = null) {
  const [workouts, templatesById, goalEvents] = await Promise.all([
    hevyWorkouts ? Promise.resolve(hevyWorkouts) : getHevyWorkouts(userId),
    getExerciseTemplates(userId),
    getGoalEvents(userId),
  ]);
  const nowMs = Date.now();
  return {
    // C8: dagplafonds rond doelen tellen mee (strengste wint).
    cyclingCeilings: engine.cyclingCeilingsForPlan(weekPlan || {}, { hevyWorkouts: workouts, templatesById, nowMs, goalEvents,
      dates: ceilingDatesForPlan(weekPlan, getMondayOf(new Date(nowMs).toISOString().split('T')[0])) }),
    fixedConflicts:  fixedSessionConflicts(fixedSessions, engine.legLoadHistory(workouts, templatesById), nowMs),
  };
}

function calcZoneBreakdown(timeArr, wattsArr, ftp) {
  let z1Sec = 0, z2Sec = 0, z3Sec = 0, z4Sec = 0, z5Sec = 0;
  for (let i = 0; i < timeArr.length - 1; i++) {
    const dur = timeArr[i + 1] - timeArr[i];
    if (dur <= 0) continue;
    const IF = wattsArr[i] / ftp;
    if      (IF < 0.55) z1Sec += dur;
    else if (IF < 0.75) z2Sec += dur;
    else if (IF < 0.90) z3Sec += dur;
    else if (IF < 1.05) z4Sec += dur;
    else                z5Sec += dur;
  }
  const totalSec = z1Sec + z2Sec + z3Sec + z4Sec + z5Sec;
  const toMin = s => Math.round(s / 60 * 10) / 10;
  return {
    z1Min: toMin(z1Sec), z2Min: toMin(z2Sec), z3Min: toMin(z3Sec),
    z4Min: toMin(z4Sec), z5Min: toMin(z5Sec),
    lowPct:  totalSec > 0 ? Math.round((z1Sec + z2Sec) / totalSec * 100) / 100 : 0,
    midPct:  totalSec > 0 ? Math.round(z3Sec             / totalSec * 100) / 100 : 0,
    highPct: totalSec > 0 ? Math.round((z4Sec + z5Sec)  / totalSec * 100) / 100 : 0
  };
}

async function matchPlannedToActual(data) {
  const activities = data.activityCache?.activities || [];
  const settings   = data.settings || {};
  const ftp        = settings.ftp || 280;
  const now        = Date.now();
  const cutoffDate = new Date(now - 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const { monday, today } = getISOWeekBounds();

  // Index activiteiten per (datum, modaliteit); 'other' (Swim/Hike/Walk) wordt
  // hier overgeslagen want die matchen nooit tegen een weekPlan-voorschrift.
  const actsByDateByModality = {};
  activities.forEach(a => {
    const mod = stravaModality(a.type);
    if (mod === 'other') return;
    const d = a.start_date?.split('T')[0];
    if (!d) return;
    if (!actsByDateByModality[d]) actsByDateByModality[d] = {};
    if (!actsByDateByModality[d][mod]) actsByDateByModality[d][mod] = [];
    actsByDateByModality[d][mod].push(a);
  });

  // Hevy-workouts per datum; ontbreekt hevyWorkouts, dan slaat de krachttak
  // hieronder stil over.
  const hevyByDate = {};
  (data.hevyWorkouts || []).forEach(w => {
    const d = w.start_time?.split('T')[0];
    if (!d) return;
    if (!hevyByDate[d]) hevyByDate[d] = [];
    hevyByDate[d].push(w);
  });

  let changed = false;

  // ── Match planned to actual ──────────────────────────────────────────────────
  for (const [date, sessions] of Object.entries(data.weekPlan || {})) {
    if (date < cutoffDate) continue;
    for (const session of sessions) {
      const src = matchSourceForSession(session);
      if (!src) continue;
      if (session.completionScore !== undefined || session.missed) continue;

      if (src === 'hevy') {
        const workouts = hevyByDate[date] || [];
        if (workouts.length > 0) {
          const workout = workouts.reduce((best, w) => {
            const dur     = w.end_time    ? new Date(w.end_time)    - new Date(w.start_time)    : 0;
            const bestDur = best.end_time ? new Date(best.end_time) - new Date(best.start_time) : 0;
            return dur > bestDur ? w : best;
          });
          // Coggan-TSS en het Foster sRPE-krachtkanaal zijn incommensurabel; de
          // krachtbelasting staat al in strengthDailyETL en wordt in de
          // weekgrafiek apart gestapeld. Geen actualTSS hier.
          session.completionScore  = scoreStrengthSession(session, workout);
          session.actualDuration   = workout.end_time
            ? Math.round((new Date(workout.end_time) - new Date(workout.start_time)) / 60000)
            : null;
          session.matchedWorkoutId = workout.id;
          changed = true;
        } else {
          // End of day (UTC midnight next day) + 2 h grace period
          const endOfDay = new Date(date).getTime() + 24 * 60 * 60 * 1000;
          if (now - endOfDay > 2 * 60 * 60 * 1000) {
            session.missed = true;
            changed = true;
          }
        }
        continue;
      }

      const mod = src === 'strava-cycling' ? 'cycling' : 'running';
      const candidates = (actsByDateByModality[date] || {})[mod] || [];
      if (candidates.length > 0) {
        const actual = candidates.reduce((best, a) => (a.moving_time || 0) > (best.moving_time || 0) ? a : best);
        session.completionScore   = scoreEnduranceSession(session, actual, settings);
        session.actualTSS         = engine.computeETLForActivity(actual, settings,
          engine.ftpForDate(activities, settings, actual.start_date?.split('T')[0] || '')).etl;
        session.actualDuration    = Math.round((actual.moving_time || 0) / 60);
        session.matchedActivityId = session.matchedActivityId || actual.id;
        changed = true;
      } else {
        // End of day (UTC midnight next day) + 2 h grace period
        const endOfDay = new Date(date).getTime() + 24 * 60 * 60 * 1000;
        if (now - endOfDay > 2 * 60 * 60 * 1000) {
          session.missed = true;
          changed = true;
        }
      }
    }
  }

  // ── Stream fetch & unplanned detection (current ISO week only) ───────────────
  let token = null;
  try { token = await getStravaToken(); } catch(e) {
    console.warn('matchPlannedToActual: geen Strava token:', e.message);
  }

  if (token) {
    // Zone fetch for matched planned sessions in current week
    // Fiets-only, bewust ongewijzigd: Strava zet op loopjes een geschat
    // hardloopvermogen, en dat door FTP delen is de R2-bug. Die hoort niet
    // opnieuw in week_plan.
    for (const [date, sessions] of Object.entries(data.weekPlan || {})) {
      if (date < monday || date > today) continue;
      for (const session of sessions) {
        if (session.type !== 'cycling' || session.unplanned) continue;
        if (session.completionScore === undefined || session.missed) continue;
        if (session.actualZoneFetched || session.actualZoneEstimated) continue;

        const actId = session.matchedActivityId;
        if (!actId) continue;
        const inUnreliable = date >= (settings.unreliablePowerStart || '2020-01-01') &&
                             date <= (settings.unreliablePowerEnd   || '2020-12-31');
        try {
          const streamResp = await axios.get(
            `https://www.strava.com/api/v3/activities/${actId}/streams?keys=watts,time&series_type=time`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          const wattsStream = streamResp.data.find(s => s.type === 'watts');
          const timeStream  = streamResp.data.find(s => s.type === 'time');
          if (wattsStream && timeStream && !inUnreliable) {
            session.actualZoneBreakdown = calcZoneBreakdown(timeStream.data, wattsStream.data, ftp);
            session.actualZoneFetched   = true;
          } else {
            const act = activities.find(a => a.id === actId);
            const avgW = act ? (act.weighted_average_watts || act.average_watts || 0) : 0;
            const IF   = avgW > 0 ? avgW / ftp : 0;
            session.actualZoneBreakdown = { estimated: true, dominantZone: IF < 0.75 ? 'low' : IF < 0.90 ? 'mid' : 'high' };
            session.actualZoneEstimated = true;
          }
          changed = true;
        } catch(e) {
          console.warn(`Stream fetch mislukt voor activiteit ${actId}:`, e.message);
        }
      }
    }

    // Unplanned session detection
    const weekEnduranceActs = activities.filter(a => {
      if (!ENDURANCE_TYPES.has(a.type)) return false;
      const d = a.start_date?.split('T')[0];
      return d && d >= monday && d <= today;
    });

    // Ongeplande krachtsessies uit Hevy vallen buiten C5g (Hevy levert geen
    // Strava-activiteit en zit dus nooit in weekEnduranceActs); niet toegevoegd.
    for (const act of weekEnduranceActs) {
      const date = act.start_date?.split('T')[0];
      if (!date) continue;
      const mod = stravaModality(act.type);
      const daySessions = data.weekPlan[date] || [];
      const hasPlannedSameModality = daySessions.some(s => sessionModality(s) === mod && !s.unplanned);
      if (hasPlannedSameModality) continue;
      const alreadyTracked = daySessions.some(s => s.unplanned && s.stravaId === act.id);
      if (alreadyTracked) continue;

      const unplanned = {
        type: mod, unplanned: true, stravaId: act.id,
        actualTSS: engine.computeETLForActivity(act, settings,
          engine.ftpForDate(activities, settings, act.start_date?.split('T')[0] || '')).etl,
        duration: Math.round((act.moving_time || 0) / 60),
        title: act.name, date
      };
      if (!data.weekPlan[date]) data.weekPlan[date] = [];
      data.weekPlan[date].push(unplanned);
      changed = true;

      if (mod === 'cycling') {
        const inUnreliable = date >= (settings.unreliablePowerStart || '2020-01-01') &&
                             date <= (settings.unreliablePowerEnd   || '2020-12-31');
        try {
          const streamResp = await axios.get(
            `https://www.strava.com/api/v3/activities/${act.id}/streams?keys=watts,time&series_type=time`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          const wattsStream = streamResp.data.find(s => s.type === 'watts');
          const timeStream  = streamResp.data.find(s => s.type === 'time');
          if (wattsStream && timeStream && !inUnreliable) {
            unplanned.actualZoneBreakdown = calcZoneBreakdown(timeStream.data, wattsStream.data, ftp);
            unplanned.actualZoneFetched   = true;
          } else {
            const avgW = act.weighted_average_watts || act.average_watts || 0;
            const IF   = avgW > 0 ? avgW / ftp : 0;
            unplanned.actualZoneBreakdown = { estimated: true, dominantZone: IF < 0.75 ? 'low' : IF < 0.90 ? 'mid' : 'high' };
            unplanned.actualZoneEstimated = true;
          }
        } catch(e) {
          console.warn(`Stream fetch mislukt voor unplanned activiteit ${act.id}:`, e.message);
        }
      } else if (mod === 'running') {
        // Strava zet op loopjes een geschat hardloopvermogen; dat door FTP delen
        // is de R2-bug en die hoort niet opnieuw in week_plan. Geen streamfetch,
        // classificatie via de pace-/HR-tak van activityZoneClassification.
        unplanned.actualZoneBreakdown = {
          estimated: true,
          dominantZone: engine.zoneToCategory(
            engine.activityZoneClassification(act, ftp, settings.hrMax || 197, settings).zone)
        };
        unplanned.actualZoneEstimated = true;
      }
      // 'other' (Swim/Hike/Walk): geen zonebreakdown.
    }
  }

  return data.weekPlan;
}

function computePlannedHighPct(session) {
  if (!session.blokken?.length) return null;
  let totalMin = 0;
  let highMin  = 0;
  for (const b of session.blokken) {
    const reps = b.herhalingen || 1;
    const dur  = b.duration || 0;
    totalMin += dur * reps;
    if (b.zone === 'Z4' || b.zone === 'Z5') highMin += dur * reps;
    if (b.herstelBlok) totalMin += (b.herstelBlok.duration || 0) * reps;
  }
  return totalMin > 0 ? highMin / totalMin : null;
}

async function reconcilePrescriptions(data, state, userId) {
  try {
    const today    = new Date().toISOString().split('T')[0];
    const fromDate = new Date(Date.now() - 21 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const prescriptions = await getActivePrescriptions(userId, fromDate, today);
    if (!prescriptions.length) return;

    const ftp        = (data.settings || {}).ftp || 280;
    const activities = data.activityCache?.activities || [];
    const actById    = {};
    for (const a of activities) actById[a.id] = a;

    // Flat list of cycling sessions in window, indexed by date
    const cyclingByDate = {};
    for (const [date, sessions] of Object.entries(data.weekPlan || {})) {
      if (date < fromDate || date > today) continue;
      for (const session of sessions) {
        if (session.type !== 'cycling') continue;
        if (!cyclingByDate[date]) cyclingByDate[date] = [];
        cyclingByDate[date].push(session);
      }
    }

    // Pre-session state snapshot from engine output
    const em = state.enduranceMetrics || {};
    const preState = {
      ctl:       em.ctl  ?? null,
      atl:       em.atl  ?? null,
      tsb:       em.tsb  ?? null,
      acwr:      em.acwr ?? null,
      readiness: state.readiness?.total ?? null,
    };

    // Group prescriptions by date
    const prescByDate = {};
    for (const p of prescriptions) {
      const d = new Date(p.prescribed_date).toISOString().split('T')[0];
      if (!prescByDate[d]) prescByDate[d] = [];
      prescByDate[d].push(p);
    }

    // Match prescriptions to completed/missed sessions
    for (const [date, datePrescs] of Object.entries(prescByDate)) {
      const dateSessions = cyclingByDate[date] || [];
      const completedSessions = dateSessions.filter(
        s => s.completionScore !== undefined && !s.missed && !s.unplanned
      );

      for (const presc of datePrescs) {
        if (completedSessions.length > 0) {
          // Pick closest actualTSS to target_tss
          const session = completedSessions.reduce((best, s) => {
            const dBest = Math.abs((best.actualTSS || 0) - (presc.target_tss || 0));
            const dS    = Math.abs((s.actualTSS    || 0) - (presc.target_tss || 0));
            return dS < dBest ? s : best;
          });

          const act  = actById[session.matchedActivityId] ?? null;
          const np   = act?.weighted_average_watts;
          const avg  = act?.average_watts;
          const actualIF       = np  > 0 ? Math.round(np  / ftp * 1000) / 1000
                               : avg > 0 ? Math.round(avg / ftp * 1000) / 1000
                               : null;
          const actualAvgPower = (act?.device_watts && avg) ? Math.round(avg) : null;
          const execQuality    = Math.round(session.completionScore / 10 * 1000) / 1000;

          const zb = session.actualZoneBreakdown;
          const deltas = {};
          if (session.actualTSS != null && presc.target_tss != null)
            deltas.tss = Math.round((session.actualTSS - presc.target_tss) * 10) / 10;
          if (actualIF != null && presc.target_if != null)
            deltas.if = Math.round((actualIF - presc.target_if) * 1000) / 1000;
          if (session.actualDuration != null && presc.target_duration_min != null)
            deltas.duration = session.actualDuration - presc.target_duration_min;
          if (zb && !zb.estimated) {
            const plannedHigh = computePlannedHighPct(session);
            if (plannedHigh != null)
              deltas.highPct = Math.round((zb.highPct - plannedHigh) * 1000) / 1000;
          }

          await upsertSessionOutcome(userId, {
            prescription_id:     presc.id,
            strava_id:           session.stravaId ?? null,
            outcome_date:        date,
            match_type:          'completed',
            actual_tss:          session.actualTSS          ?? null,
            actual_duration_min: session.actualDuration      ?? null,
            actual_if:           actualIF,
            actual_avg_power:    actualAvgPower,
            execution_quality:   execQuality,
            match_confidence:    execQuality,
            deltas:              Object.keys(deltas).length ? deltas : null,
            pre_session_state:   preState,
            response_markers:    null,
          });
          await setPrescriptionStatus(presc.id, 'completed');

        } else if (date < today) {
          const deltas = presc.target_tss != null ? { tss: -presc.target_tss } : null;
          await upsertSessionOutcome(userId, {
            prescription_id:     presc.id,
            strava_id:           null,
            outcome_date:        date,
            match_type:          'missed',
            actual_tss:          null,
            actual_duration_min: null,
            actual_if:           null,
            actual_avg_power:    null,
            execution_quality:   0,
            match_confidence:    null,
            deltas,
            pre_session_state:   null,
            response_markers:    null,
          });
          await setPrescriptionStatus(presc.id, 'missed');
        }
      }
    }

    // Unplanned rides
    for (const [date, sessions] of Object.entries(cyclingByDate)) {
      for (const session of sessions) {
        if (!session.unplanned) continue;
        const actId = session.stravaId;
        const act   = actId ? (actById[actId] ?? null) : null;
        const np    = act?.weighted_average_watts;
        const avg   = act?.average_watts;
        const actualIF       = np  > 0 ? Math.round(np  / ftp * 1000) / 1000
                             : avg > 0 ? Math.round(avg / ftp * 1000) / 1000
                             : null;
        const actualAvgPower = (act?.device_watts && avg) ? Math.round(avg) : null;
        const actualDurMin   = session.duration ?? (act ? Math.round((act.moving_time || 0) / 60) : null);

        await upsertSessionOutcome(userId, {
          prescription_id:     null,
          strava_id:           actId ?? null,
          outcome_date:        date,
          match_type:          'unplanned',
          actual_tss:          session.actualTSS ?? null,
          actual_duration_min: actualDurMin,
          actual_if:           actualIF,
          actual_avg_power:    actualAvgPower,
          execution_quality:   null,
          match_confidence:    null,
          deltas:              null,
          pre_session_state:   null,
          response_markers:    null,
        });
      }
    }
  } catch (e) {
    console.error('reconcilePrescriptions fout:', e.message, 'code:', e.code, 'constraint:', e.constraint, e.stack);
  }
}

async function adjustCurrentWeek(data, state) {
  if (!process.env.ANTHROPIC_API_KEY) return data.weekPlan;

  const { monday, sunday, today } = getISOWeekBounds();
  const settings         = data.settings || {};
  const ftp              = settings.ftp || 280;
  const weekAvailability = data.weekAvailability || {};

  const weekSessions = Object.entries(data.weekPlan || {})
    .filter(([date]) => date >= monday && date <= sunday)
    .flatMap(([date, sessions]) => (sessions || []).map(s => ({ ...s, date })));

  const completedTSS = weekSessions
    .filter(s => s.type === 'cycling' && !s.unplanned && s.completionScore !== undefined && !s.missed)
    .reduce((sum, s) => sum + (s.actualTSS || 0), 0);
  const unplannedTSS = weekSessions
    .filter(s => s.unplanned)
    .reduce((sum, s) => sum + (s.actualTSS || 0), 0);
  const missedTSS = weekSessions
    .filter(s => s.type === 'cycling' && s.missed)
    .reduce((sum, s) => sum + (s.targetTSS || 0), 0);
  const totalActualTSS = completedTSS + unplannedTSS;

  const em          = state.enduranceMetrics || {};
  const currentCTL  = em.ctl  || 0;
  const currentTSB  = em.tsb  || 0;
  const currentACWR = em.acwr || 0;

  const weeklyTSSTarget = state.trainingPlan?.weeklyTSSTarget || Math.round(currentCTL * 7);
  const tssDeviation    = weeklyTSSTarget > 0 ? (totalActualTSS - weeklyTSSTarget) / weeklyTSSTarget : 0;

  // Remaining days: future cycling-available days this week
  const goalEventsForAI = engine.normalizeGoalEvents(data.goalEvents || []);
  const remainingDays = [];
  const cursor = new Date(today + 'T12:00:00');
  cursor.setDate(cursor.getDate() + 1);
  while (true) {
    const ds = cursor.toISOString().split('T')[0];
    if (ds > sunday) break;
    // C8: op een wedstrijddag stuurt de AI niets bij; de race is de sessie.
    if (weekAvailability[ds]?.cycling && !engine.eventDayConstraintForDate(ds, goalEventsForAI).blocked) remainingDays.push(ds);
    cursor.setDate(cursor.getDate() + 1);
  }

  const remainingPlannedTSS = weekSessions
    .filter(s => s.type === 'cycling' && !s.unplanned && !s.missed &&
                 s.completionScore === undefined && s.date > today)
    .reduce((sum, s) => sum + (s.targetTSS || 0), 0);

  const avgDailyRemaining = remainingDays.length > 0 ? remainingPlannedTSS / remainingDays.length : 0;
  const projectedATL      = currentACWR * currentCTL + avgDailyRemaining;
  const projectedACWR     = currentCTL > 0 ? projectedATL / currentCTL : 0;

  // TID deviation — only sessions with exact stream data
  const completedWithZones = weekSessions.filter(s =>
    s.type === 'cycling' && !s.unplanned && s.completionScore !== undefined && !s.missed && s.actualZoneFetched
  );
  let weekHighPct = 0;
  if (completedWithZones.length > 0) {
    let totalHighSec = 0, totalSec = 0;
    for (const s of completedWithZones) {
      const bd = s.actualZoneBreakdown;
      if (!bd) continue;
      const sessTotalSec = (bd.z1Min + bd.z2Min + bd.z3Min + bd.z4Min + bd.z5Min) * 60;
      totalSec     += sessTotalSec;
      totalHighSec += (bd.z4Min + bd.z5Min) * 60;
    }
    weekHighPct = totalSec > 0 ? totalHighSec / totalSec : 0;
  }

  const tid            = state.trainingPlan?.tidMinutes || { low: 0, mid: 0, high: 0 };
  const totalTidMin    = (tid.low || 0) + (tid.mid || 0) + (tid.high || 0);
  const plannedHighPct = totalTidMin > 0 ? (tid.high || 0) / totalTidMin : 0;

  const tssDeficit  = tssDeviation < -0.15;
  const tssSurplus  = tssDeviation > 0.15;
  const acwrRisk    = projectedACWR > 1.30;
  const tsbOverride = currentTSB < -20;
  const tidRisk     = completedWithZones.length >= 2 && weekHighPct > plannedHighPct + 0.10;

  if (!tssDeficit && !tssSurplus && !acwrRisk && !tsbOverride && !tidRisk) return data.weekPlan;
  if (remainingDays.length === 0) return data.weekPlan;

  const tp        = state.trainingPlan;
  const readiness = state.readiness || {};

  const activeSignals = [];
  if (tsbOverride) activeSignals.push(`tsbOverride: "TSB ${currentTSB}: verdere intensieve belasting vertraagt adaptatie (Coggan PMC)"`);
  if (acwrRisk)    activeSignals.push(`acwrRisk: "Geprojecteerde ACWR ${projectedACWR.toFixed(2)}: blessurerisico neemt toe boven 1.3 (Gabbett 2016)"`);
  if (tssDeficit)  activeSignals.push(`tssDeficit: "Weekload ${Math.round(tssDeviation * 100)}% onder target: CTL-opbouw stagneert"`);
  if (tssSurplus)  activeSignals.push(`tssSurplus: "Weekload +${Math.round(tssDeviation * 100)}% boven target: surplus zonder herstel geeft geen extra adaptatie"`);
  if (tidRisk)     activeSignals.push(`tidRisk: "High-zone ${Math.round(weekHighPct * 100)}% vs gepland ${Math.round(plannedHighPct * 100)}%: herstelcapaciteit aangetast"`);

  const ceilings = engine.cyclingCeilingsForPlan(data.weekPlan, {
    hevyWorkouts: data.hevyWorkouts || [], templatesById: data.templatesById || {}, dates: remainingDays,
    goalEvents: goalEventsForAI });
  const remainingDaysInfo = remainingDays.map(date => {
    const avail    = weekAvailability[date] || {};
    return { date, maxDuration: avail.maxDuration || 90, maxZone: ceilings[date].maxZone };
  });

  const userPrompt = `Fase: ${tp?.phase || 'onbekend'}, Mesocycle week: ${tp?.mesocycleWeek || '?'}, weeklyTSSTarget: ${weeklyTSSTarget}, FTP: ${ftp}W

Wattage-zones: Z1 0-${Math.round(0.55*ftp)}W, Z2 ${Math.round(0.56*ftp)}-${Math.round(0.75*ftp)}W, Z3 ${Math.round(0.76*ftp)}-${Math.round(0.90*ftp)}W, Z4 ${Math.round(0.91*ftp)}-${Math.round(1.05*ftp)}W, Z5 >${Math.round(1.05*ftp)}W

Gerealiseerde belasting:
- completedTSS: ${completedTSS}
- unplannedTSS: ${unplannedTSS}
- missedTSS: ${missedTSS}
- totalActualTSS: ${totalActualTSS}
- tssDeviation: ${tssDeviation > 0 ? '+' : ''}${Math.round(tssDeviation * 100)}%

TID: werkelijk ${Math.round(weekHighPct * 100)}% high-zone vs gepland ${Math.round(plannedHighPct * 100)}%
TSB: ${currentTSB}, ACWR huidig: ${currentACWR}, ACWR geprojecteerd: ${projectedACWR.toFixed(2)}

Actieve signalen:
${activeSignals.join('\n')}

Resterende beschikbare dagen:
${JSON.stringify(remainingDaysInfo)}

Readiness: ${readiness.total ?? '?'}/100

Genereer bijgestuurde sessies ALLEEN voor remainingDays. Raak voltooide sessies niet aan.

Prioriteitsregels in volgorde (hogere prioriteit overschrijft lagere):
1. tsbOverride actief: forceer Z1-Z2 voor alle sessies, reduceer duur met 30%. Geen uitzonderingen.
2. acwrRisk actief: reduceer totale resterende TSS totdat projectedACWR onder 1.25 valt.
3. tidRisk actief: verlaag zone van alle resterende sessies één niveau naar beneden.
4. tssDeficit actief (en tsbOverride niet): herverdeel ontbrekende TSS over remainingDays, respecteer maxZone en maxDuration per dag. Voeg alleen TSS toe die fysiologisch zinvol is (niet meer dan 20% van weeklyTSSTarget per dag).
5. tssSurplus actief: verkort werkblokken in resterende sessies proportioneel, behoud wattages.

Retourneer JSON array. Per sessie exact dit formaat:
{"date":"YYYY-MM-DD","type":"cycling","aiGenerated":true,"adjustedAt":"ISO-timestamp","adjustedReason":"string max 100 tekens","title":"string","targetTSS":integer,"duration":integer,"blokken":[{"type":"string","duration":integer,"zone":"Z1"|"Z2"|"Z3"|"Z4"|"Z5","wattMin":integer,"wattMax":integer,"herhalingen":integer(optioneel),"herstelBlok":{"duration":integer,"zone":"Z1"|"Z2"|"Z3"|"Z4"|"Z5","wattMin":integer,"wattMax":integer}(optioneel)}]}`;

  try {
    const aiResp = await axios.post('https://api.anthropic.com/v1/messages', {
      model: ANTHROPIC_MODEL, ...ANTHROPIC_THINKING, max_tokens: 1000,
      system: 'Je bent een evidence-based trainingssysteem. Retourneer uitsluitend valide JSON zonder markdown.',
      messages: [{ role: 'user', content: userPrompt }]
    }, { headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' } });

    let rawText = anthropicText(aiResp.data) || '[]';
    rawText = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();

    let sessions;
    try { sessions = JSON.parse(rawText); }
    catch(e) { console.error('adjustCurrentWeek parse error:', e.message); return data.weekPlan; }
    if (!Array.isArray(sessions)) return data.weekPlan;

    const remainingSet = new Set(remainingDays);
    const adjustedAt   = new Date().toISOString();

    if (!data.weekPlan) data.weekPlan = {};

    sessions.forEach(s => {
      if (!s.date || !remainingSet.has(s.date)) return;
      // Normalize integer zones to 'Z1'-'Z5' for frontend compatibility
      (s.blokken || []).forEach(b => {
        if (typeof b.zone === 'number') b.zone = `Z${b.zone}`;
        if (b.herstelBlok && typeof b.herstelBlok.zone === 'number') b.herstelBlok.zone = `Z${b.herstelBlok.zone}`;
      });
      const existing = data.weekPlan[s.date] || [];
      const kept     = existing.filter(x =>
        x.type !== 'cycling' || x.unplanned || x.completionScore !== undefined || x.missed
      );
      data.weekPlan[s.date] = [...kept, { ...s, adjustedAt }];
    });

    return data.weekPlan;
  } catch(e) {
    console.error('adjustCurrentWeek API error:', e.message);
  }
  return data.weekPlan;
}

// ── Exercise template sync ────────────────────────────────────────────────────

async function syncExerciseTemplates(userId, workouts) {
  const knownIds = new Set(Object.keys(await getExerciseTemplates(userId)));

  const neededIds = new Set();
  for (const w of workouts) {
    for (const ex of (w.exercises || [])) {
      if (ex.exercise_template_id) neededIds.add(ex.exercise_template_id);
    }
  }

  const missingIds = [...neededIds].filter(id => !knownIds.has(id));
  if (!missingIds.length) return;

  for (let i = 0; i < missingIds.length; i++) {
    const id = missingIds[i];
    try {
      const resp = await axios.get(`https://api.hevyapp.com/v1/exercise_templates/${id}`, {
        headers: { 'api-key': process.env.HEVY_API_KEY },
      });
      await upsertExerciseTemplate(userId, resp.data);
    } catch (e) {
      if (e.response?.status === 404) {
        console.warn(`syncExerciseTemplates: template ${id} niet gevonden (404), overgeslagen`);
      } else {
        console.warn(`syncExerciseTemplates: fout bij template ${id}:`, e.message);
      }
    }
    if (i < missingIds.length - 1) await new Promise(r => setTimeout(r, 150));
  }
}

// ── API Routes ────────────────────────────────────────────────────────────────

app.get('/api/strava/athlete', async (req, res) => {
  try {
    const token = await getStravaToken();
    const resp = await axios.get('https://www.strava.com/api/v3/athlete', { headers: { Authorization: `Bearer ${token}` } });
    res.json(resp.data);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/strava/activities', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const userId = user.id;

    const latestStart = await getLatestActivityStartDate(userId);

    // Lichte incrementele sync vanaf de laatste bekende activiteit, identiek aan het Hevy-patroon.
    // De DB is de bron van waarheid (gevuld door sync-all en webhooks). De live listing-endpoint
    // van Strava respecteert scopes anders en mist soms prive of handmatige activiteiten, daarom DB-read.
    // Faalt de Strava-call, dan vallen we terug op wat al in de DB staat.
    try {
      const token = await getStravaToken();
      const lastTs = latestStart ? Math.floor(new Date(latestStart).getTime() / 1000) : null;
      const fresh = await fetchActivitiesFromStrava(token, lastTs);
      for (const a of fresh) {
        if (a.powerSource === undefined) assignPowerSource(a);
        await upsertActivity(userId, a);
      }
    } catch (e) {
      console.warn('Strava incrementele sync mislukt, val terug op DB:', e.message);
    }

    // Volledige set uit de DB; het tijdvenster (21d/90d/alles) wordt client-side gekozen en
    // symmetrisch over Strava en Hevy toegepast. Streams gaan niet mee: de feed gebruikt ze niet
    // en het houdt de payload klein. De detailpagina laadt streams apart via /api/activity/:id/detail.
    // Belasting per activiteit (etl + tssSource) voor de feed, dezelfde rekenweg als de PMC.
    const light = await getActivitiesLite(userId);
    const loads = activityLoads(light, user.settings || {});
    res.json(light.map(a => {
      const l = loads.get(a.id);
      return l ? { ...a, etl: l.etl, tssSource: l.tssSource } : a;
    }));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/strava/sync-all', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const userId = user.id;
    const token = await getStravaToken();
    const force = req.body?.force === true;

    const existingActivities = await getActivities(userId);
    const lastSync = user.settings?.lastSync || null;

    let newActs;
    if (!force && lastSync && existingActivities.length > 0) {
      const afterTs = Math.floor(new Date(lastSync).getTime() / 1000);
      newActs = await fetchActivitiesFromStrava(token, afterTs);
    } else {
      newActs = await fetchActivitiesFromStrava(token);
    }

    for (const a of newActs) {
      if (a.powerSource === undefined) assignPowerSource(a);
      await upsertActivity(userId, a);
    }

    const allActivities = await getActivities(userId);
    const calibration = engine.computeCalibrationFactor(allActivities, user.settings || {});
    const newSettings = { ...(user.settings || {}), sufferToTSSFactor: calibration.factor, lastSync: new Date().toISOString() };
    await saveUserFields(userId, { settings: newSettings, calibration });

    // Naweeën — verse user na cache-invalidatie door saveUserFields
    const freshUser = await getDefaultUser();
    const [hevyWorkouts, weight, nutrition, sleep] = await Promise.all([
      getHevyWorkouts(userId),
      getWeightMap(userId),
      getNutrition(userId),
      getSleep(userId),
    ]);
    const data = {
      activityCache: { lastSync: newSettings.lastSync, activities: allActivities },
      hevyWorkouts,
      weight,
      nutrition,
      sleep,
      weekPlan:         freshUser.week_plan         || {},
      settings:         freshUser.settings          || {},
      calibration:      freshUser.calibration        || { factor: 1.0, count: 0, reliable: false },
      goals:            freshUser.goals              || {},
      patterns:         freshUser.patterns           || [],
      aiInsights:       freshUser.ai_insights        || {},
      weekAvailability: freshUser.week_availability  || {},
    };
    try { Object.assign(data, await planInputs(freshUser)); } catch (e) { console.warn('planInputs (sync):', e.message); }

    const wp1 = await matchPlannedToActual(data);
    data.weekPlan = wp1;

    let syncState = {};
    let finalWeekPlan = wp1;
    try {
      syncState = engine.computeFullState(allActivities, data.hevyWorkouts, data.weight, data.nutrition, data.weekPlan, data.settings, data);
      finalWeekPlan = await adjustCurrentWeek(data, syncState);
    } catch(e) { console.warn('adjustCurrentWeek (sync):', e.message); }

    await saveUserFields(userId, { week_plan: finalWeekPlan });
    try { await reconcilePrescriptions(data, syncState, userId); } catch(e) { console.warn('reconcile (sync):', e.message); }

    res.json({ total: allActivities.length, new: newActs?.length || 0, lastSync: newSettings.lastSync, calibration });
    processThresholdPeaksBacklog().catch(e => console.warn('Drempelpieken (sync):', e.message));
  } catch (err) {
    console.error('Sync-all fout:', err.message, err.stack);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/strava/history-summary', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const activities = await getActivitiesLite(user.id);
    const settings = user.settings || {};
    const summary = buildHistorySummary(activities, settings);
    res.json({ total: activities.length, lastSync: user.settings?.lastSync || null, summary });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── MMP helper + endpoints ────────────────────────────────────────────────────

async function computeMMPForActivity(userId, activityObj, token) {
  const id = String(activityObj.id);
  const ps = activityObj.powerSource;
  if (ps !== 'measured' && ps !== 'unknown') return false;
  if (!activityObj.average_watts) return false;
  try {
    const resp = await axios.get(
      `https://www.strava.com/api/v3/activities/${id}/streams?keys=watts&key_by_type=true`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const wattsData = resp.data?.watts?.data;
    if (!wattsData?.length) return false;
    const powerTimeline = wattsData.map(w => ({ w: Math.max(0, w || 0) }));
    const mmpFull = engine.computeMMPFull(powerTimeline);
    if (!mmpFull) return false;
    const date = activityObj.start_date?.split('T')[0] || '';
    const name = activityObj.name || '';
    const mmpEntry = { date, powerSource: ps, name, dur: powerTimeline.length, mmpArray: Array.from(mmpFull), v: 2 };
    await upsertActivityMMP(userId, id, mmpEntry);
    return true;
  } catch(e) {
    if (e.response?.status === 429) {
      const rl = new Error('Strava rate limit bereikt');
      rl.rateLimited = true;
      throw rl;
    }
    console.warn(`MMP stream mislukt (${id}):`, e.message);
    return false;
  }
}

async function recomputeCpModel(userId) {
  try {
    const user = await getDefaultUser();
    const allActivities = await getActivities(userId);
    const mmpEntries = allActivities.map(a => a.mmp).filter(Boolean);
    const ftp = (user.settings || {}).ftp || 280;
    const cpModel = engine.computeCriticalPower(mmpEntries, ftp, {
      now: Date.now(), windowDays: 90,
    });
    if (cpModel) await saveUserFields(userId, { cp_model: cpModel });
    return cpModel;
  } catch (e) {
    console.warn('recomputeCpModel:', e.message);
    return null;
  }
}

app.post('/api/strava/mmp-batch', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.body?.limit) || 25, 50);
    const days  = parseInt(req.body?.days) || 3650;
    const user  = await getDefaultUser();
    const userId = user.id;
    const token = await getStravaToken();
    const activities = await getActivities(userId);
    const settings = user.settings || {};
    const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - days);

    const candidates = activities.filter(a => {
      if (a.type !== 'Ride' && a.type !== 'VirtualRide') return false;
      if (a.powerSource !== 'measured' && a.powerSource !== 'unknown') return false;
      if (!a.average_watts) return false;
      const date = a.start_date?.split('T')[0] || '';
      if (engine.isUnreliablePower(date, settings)) return false;
      if (new Date(date) < cutoff) return false;
      return !(a.mmp && a.mmp.v === 2);
    });

    let processed = 0;
    let rateLimited = false;
    const batch = candidates.slice(0, limit);

    for (let i = 0; i < batch.length; i++) {
      try {
        const ok = await computeMMPForActivity(userId, batch[i], token);
        if (ok) processed++;
      } catch(e) {
        if (e.rateLimited) { rateLimited = true; break; }
      }
      if (i < batch.length - 1) await new Promise(r => setTimeout(r, 150));
    }

    const remaining = candidates.length - processed;

    await recomputeCpModel(userId);

    res.json({ processed, remaining, total: candidates.length, rateLimited });
  } catch(err) {
    console.error('MMP batch fout:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Drempelpieken (LTHR/drempeltempo) ────────────────────────────────────────
// Per activiteit één Strava-streamcall; engine.computeThresholdPeaks rekent de
// piekvensters uit en die worden opgeslagen in activities.threshold_peaks.
// Canon: docs/PeakForm_Trainingstheorie.md, "Drempelsuggesties uit trainingsdata".
const THRESHOLD_BACKFILL_DAYS = 60;
let thresholdBacklogRunning = false;

function needsThresholdPeaks(a, cutoff) {
  const isRide = a.type === 'Ride' || a.type === 'VirtualRide';
  const isRoadRun = a.type === 'Run' && a.sport_type !== 'TrailRun' && !a.trainer;
  if (!isRide && !isRoadRun) return false;
  if ((a.moving_time || 0) < 1200) return false;
  if (isRide && !a.has_heartrate) return false;
  if (!a.start_date || new Date(a.start_date) < cutoff) return false;
  return !(a.thresholdPeaks && a.thresholdPeaks.v === engine.THRESHOLD_PEAKS_VERSION);
}

async function computeThresholdPeaksForActivity(userId, act, token, hrMax) {
  const id = String(act.id);
  try {
    const resp = await axios.get(
      `https://www.strava.com/api/v3/activities/${id}/streams?keys=time,heartrate,watts,distance,altitude,grade_smooth,latlng&key_by_type=true&series_type=time`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const peaks = engine.computeThresholdPeaks(resp.data || {}, {
      type: act.type, sport_type: act.sport_type, trainer: act.trainer, hrMax,
    }) || { v: engine.THRESHOLD_PEAKS_VERSION, hr20: null, hr60: null, pace45: null };
    await upsertActivityThresholdPeaks(userId, id, peaks);
    return true;
  } catch (e) {
    if (e.response?.status === 429) {
      const rl = new Error('Strava rate limit bereikt');
      rl.rateLimited = true;
      throw rl;
    }
    if (e.response?.status === 404) {
      await upsertActivityThresholdPeaks(userId, id, { v: engine.THRESHOLD_PEAKS_VERSION, hr20: null, hr60: null, pace45: null });
      return false;
    }
    console.warn(`Drempelpieken mislukt (${id}):`, e.message);
    return false;
  }
}

// Verwerkt openstaande activiteiten uit de laatste 60 dagen, nieuwste eerst.
// Stopt bij een rate limit; de volgende sync gaat verder.
async function processThresholdPeaksBacklog(limit = 60) {
  if (thresholdBacklogRunning) return { processed: 0, remaining: null, busy: true };
  thresholdBacklogRunning = true;
  try {
    const user = await getDefaultUser();
    const userId = user.id;
    const hrMax = user.settings?.hrMax || engine.DEFAULT_HR_MAX;
    const cutoff = new Date(Date.now() - THRESHOLD_BACKFILL_DAYS * 86400000);
    const acts = await getActivitiesLite(userId);
    const todo = acts.filter(a => needsThresholdPeaks(a, cutoff))
      .sort((a, b) => new Date(b.start_date) - new Date(a.start_date));
    if (!todo.length) return { processed: 0, remaining: 0, rateLimited: false };
    const token = await getStravaToken();
    let processed = 0, rateLimited = false;
    const batch = todo.slice(0, limit);
    for (let i = 0; i < batch.length; i++) {
      try {
        if (await computeThresholdPeaksForActivity(userId, batch[i], token, hrMax)) processed++;
      } catch (e) {
        if (e.rateLimited) { rateLimited = true; break; }
      }
      if (i < batch.length - 1) await new Promise(r => setTimeout(r, 150));
    }
    return { processed, remaining: todo.length - processed, rateLimited };
  } finally {
    thresholdBacklogRunning = false;
  }
}

app.post('/api/strava/threshold-batch', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.body?.limit) || 30, 60);
    res.json(await processThresholdPeaksBacklog(limit));
  } catch (err) {
    console.error('Drempelpieken batch fout:', err.message);
    res.status(500).json({ error: err.message });
  }
});

const MMP_DURATIONS = [5,10,30,60,120,300,600,1200,1800,3600];

app.get('/api/charts/power-trends', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const settings = user.settings || {};
    const ftp = settings.ftp || 280;
    const activities = await getActivitiesLite(user.id);
    const weightMap = await getWeightMap(user.id);
    const _fp = analyticsFingerprint(activities, weightMap, settings);
    if (req.query.force !== '1') { const hit = memoGet(_fp, 'power-trends'); if (hit) return res.json(hit); }

    const DAY = 86400000;
    const now = Date.now();

    // Vroegste activiteitsdatum bepaalt de start van de reeks.
    let minMs = null;
    for (const a of activities) {
      const d = a.start_date ? new Date(a.start_date).getTime() : null;
      if (d && (minMs === null || d < minMs)) minMs = d;
    }

    // FTP-verloop: wekelijks sampelen van de rolling FTP over hetzelfde 60-daagse
    // venster als ftpInfo en ftpForDate, zodat het laatste punt van de lijn gelijk
    // is aan de FTP in de kerncijfers (Voortgang, Instellingen). rollingFtp levert naast de FTP ook de
    // bepalende rit (best), zodat de grafiek naar die activiteit kan navigeren.
    // W/kg = FTP gedeeld door het gewicht op (of dichtst bij) de sampledatum,
    // pure lookup met 120-daagse tolerantie, identiek aan het power-profiel-endpoint.
    const wEntries = Object.entries(weightMap)
      .sort((a, b) => a[0].localeCompare(b[0]));
    const WEIGHT_TOL = 120 * DAY;
    const weightAt = (dateStr) => {
      if (!wEntries.length || !dateStr) return null;
      const t = new Date(dateStr).getTime();
      let best = null, bestDiff = Infinity;
      for (const [d, kg] of wEntries) {
        const diff = Math.abs(new Date(d).getTime() - t);
        if (diff < bestDiff) { bestDiff = diff; best = kg; }
      }
      return bestDiff <= WEIGHT_TOL ? best : null;
    };

    const ftpSeries = [];
    const pushFtp = (dateStr) => {
      const r = engine.rollingFtp(activities, settings, dateStr, 60);
      const w = weightAt(dateStr);
      const ftpVal = r?.ftp || ftp;
      ftpSeries.push({
        date: dateStr,
        ftp: ftpVal,
        wkg: w ? +(ftpVal / w).toFixed(2) : null,
        activityId: r?.best?.id || null,
        activityName: r?.best?.name || null,
      });
    };
    if (minMs !== null) {
      for (let t = minMs; t <= now; t += 7 * DAY) {
        pushFtp(new Date(t).toISOString().split('T')[0]);
      }
      const lastDate = new Date(now).toISOString().split('T')[0];
      if (!ftpSeries.length || ftpSeries[ftpSeries.length - 1].date !== lastDate) {
        pushFtp(lastDate);
      }
    }

    // CP/W'-evolutie: maandelijks een 90-daags venster verschuiven. Prior-only
    // punten (geen echte fit) worden als null verstuurd zodat de lijn een gat
    // toont in plaats van de constante 0.94*ftp / 21000J prior te suggereren.
    const mmpEntries = activities.map(a => a.mmp).filter(Boolean);
    const cpSeries = [];
    if (minMs !== null && mmpEntries.length) {
      const pushCp = (t) => {
        const model = engine.computeCriticalPower(mmpEntries, ftp, { now: t, windowDays: 90 });
        const real = model && model.source !== 'prior';
        cpSeries.push({
          date: new Date(t).toISOString().split('T')[0],
          cp: real ? model.cp : null,
          wPrime: real ? model.wPrime : null,
          source: model ? model.source : 'none',
          nPoints: model ? model.nPoints : 0,
        });
      };
      let lastT = null;
      for (let t = minMs; t <= now; t += 30 * DAY) { pushCp(t); lastT = t; }
      // Laatste punt op vandaag, zodat de actuele CP niet tot 30 dagen oud is.
      if (lastT !== null && now - lastT >= DAY) pushCp(now);
    }

    const _payload = { ftpSeries, cpSeries };
    memoSet(_fp, 'power-trends', _payload);
    res.json(_payload);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/state/mmp-curve', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const settings = user.settings || {};
    const activities = await getActivitiesLite(user.id);
    const weightMap = await getWeightMap(user.id);
    const _fp = analyticsFingerprint(activities, weightMap, settings);
    if (req.query.force !== '1') { const hit = memoGet(_fp, 'mmp-curve'); if (hit) return res.json(hit); }
    const cache = {};
    for (const a of activities) {
      if (a.mmp) cache[String(a.id)] = a.mmp;
    }
    const now = new Date();
    const cut30 = new Date(now); cut30.setDate(now.getDate() - 30);
    const cut90 = new Date(now); cut90.setDate(now.getDate() - 90);

    const recentEntries = [], prevEntries = [];
    for (const [id, entry] of Object.entries(cache)) {
      if (entry.v !== 2) continue;
      const d = new Date(entry.date);
      if (d >= cut30)      recentEntries.push([id, entry]);
      else if (d >= cut90) prevEntries.push([id, entry]);
    }
    const recentCount = recentEntries.length;
    const previousCount = prevEntries.length;

    function buildCurve(entries) {
      if (!entries.length) return { maxDur: 0, maxCurve: [], attribution: [] };
      const maxDur = Math.max(...entries.map(([, e]) => e.dur));
      const maxCurve = new Array(maxDur).fill(0);
      const attribution = new Array(maxDur).fill(null);
      for (const [id, entry] of entries) {
        const arr = entry.mmpArray, len = Math.min(arr.length, maxDur);
        for (let i = 0; i < len; i++) {
          if (arr[i] > maxCurve[i]) { maxCurve[i] = arr[i]; attribution[i] = id; }
        }
      }
      return { maxDur, maxCurve, attribution };
    }

    const { maxDur: rDur, maxCurve: rCurve, attribution: rAttr } = buildCurve(recentEntries);
    const { maxDur: pDur, maxCurve: pCurve, attribution: pAttr } = buildCurve(prevEntries);
    const basisDur = rDur || pDur;

    let sampledIndices = [0];
    if (basisDur > 1) {
      const sampledSet = new Set([0, basisDur - 1]);
      const lnDur = Math.log(basisDur);
      for (let j = 0; j <= 400; j++) {
        const idx = Math.min(Math.round(Math.exp(j * lnDur / 400)) - 1, basisDur - 1);
        if (idx >= 0) sampledSet.add(idx);
      }
      sampledIndices = [...sampledSet].sort((a, b) => a - b);
    }

    function buildSampled(maxCurve, attribution, maxDur) {
      return sampledIndices.map(i => {
        if (i >= maxDur) return { dur: i + 1, watts: null, activityId: null, name: null, date: null };
        const actId = attribution[i];
        const entry = actId ? cache[actId] : null;
        return { dur: i + 1, watts: maxCurve[i] || null, activityId: actId || null, name: entry?.name || null, date: entry?.date || null };
      });
    }

    // All-time PR-lijst: beste gemeten vermogen per standaardduur over de volledige historie.
    const _DAY = 86400000, _WTOL = 120 * _DAY;
    const _wEntries = Object.entries(weightMap).sort((a, b) => a[0].localeCompare(b[0]));
    const weightAt = (dateStr) => {
      if (!_wEntries.length || !dateStr) return null;
      const t = new Date(dateStr).getTime();
      let best = null, bestDiff = Infinity;
      for (const [d, kg] of _wEntries) {
        const diff = Math.abs(new Date(d).getTime() - t);
        if (diff < bestDiff) { bestDiff = diff; best = kg; }
      }
      return bestDiff <= _WTOL ? best : null;
    };
    const PR_DURATIONS = [
      { key: '5s', idx: 4 }, { key: '15s', idx: 14 }, { key: '30s', idx: 29 },
      { key: '1min', idx: 59 }, { key: '5min', idx: 299 }, { key: '20min', idx: 1199 },
      { key: '60min', idx: 3599 },
    ];
    const allTimePRs = PR_DURATIONS.map(({ key, idx }) => {
      let best = null;
      for (const [id, entry] of Object.entries(cache)) {
        if (entry.v !== 2 || entry.powerSource !== 'measured' || !Array.isArray(entry.mmpArray)) continue;
        if (entry.mmpArray.length <= idx) continue;
        const w = entry.mmpArray[idx];
        if (!(w > 0)) continue;
        if (best === null || w > best.watts) {
          best = { watts: Math.round(w), activityId: id, name: entry.name || null, date: entry.date || null };
        }
      }
      if (best) {
        const kg = weightAt(best.date);
        best.wkg = kg ? +(best.watts / kg).toFixed(2) : null;
      }
      return { key, best };
    });

    const _payload = {
      recent:   buildSampled(rCurve, rAttr, rDur),
      previous: buildSampled(pCurve, pAttr, pDur),
      recentCount, previousCount,
      allTimePRs,
      totalActivities: Object.keys(cache).length
    };
    memoSet(_fp, 'mmp-curve', _payload);
    res.json(_payload);
  } catch(err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/state/power-profile', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const settings = user.settings || {};
    const acts = await getActivitiesLite(user.id);
    const weightMap = await getWeightMap(user.id);
    const _fp = analyticsFingerprint(acts, weightMap, settings);
    if (req.query.force !== '1') { const hit = memoGet(_fp, 'power-profile'); if (hit) return res.json(hit); }

    // Gewichtsinvoer gesorteerd op datum; nodig voor gewicht-op-datum lookup.
    const wEntries = Object.entries(weightMap)
      .map(([d, kg]) => [d, kg])
      .sort((a, b) => a[0].localeCompare(b[0]));
    const weightDataFrom = wEntries.length ? wEntries[0][0] : null;
    const DAY = 86400000;
    const WEIGHT_TOLERANCE_DAYS = 120;

    // Gewicht op (of dichtst bij) een datum. null als geen invoer binnen tolerantie ligt.
    function weightAt(dateStr) {
      if (!wEntries.length || !dateStr) return null;
      const t = new Date(dateStr).getTime();
      let best = null, bestDiff = Infinity;
      for (const [d, kg] of wEntries) {
        const diff = Math.abs(new Date(d).getTime() - t);
        if (diff < bestDiff) { bestDiff = diff; best = kg; }
      }
      return bestDiff <= WEIGHT_TOLERANCE_DAYS * DAY ? best : null;
    }

    const measured = acts.filter(a =>
      a.mmp && a.mmp.powerSource === 'measured' && a.mmp.v === 2 && Array.isArray(a.mmp.mmpArray));

    const DURATIONS = [
      { key: '5s',    idx: 4,    factor: 1    },
      { key: '1min',  idx: 59,   factor: 1    },
      { key: '5min',  idx: 299,  factor: 1    },
      { key: '20min', idx: 1199, factor: 0.95 },
    ];

    const now = Date.now();
    const cut90  = now - 90 * DAY;
    const cut365 = now - 365 * DAY;

    // Beste W/kg-inspanning in een venster, met gewicht-op-datum. Rangschikt op W/kg,
    // niet op watts: een lichtere dag met iets minder watt kan een hoger W/kg geven.
    function bestInWindow(idx, factor, key, lo, hi) {
      let best = null;
      for (const a of measured) {
        const d = a.mmp.date;
        if (!d) continue;
        const t = new Date(d).getTime();
        if (t < lo || t >= hi) continue;
        const arr = a.mmp.mmpArray;
        if (arr.length <= idx) continue;
        const raw = arr[idx];
        if (!(raw > 0)) continue;
        const w = weightAt(d);
        if (!w) continue;
        const wkg = +((raw * factor) / w).toFixed(2);
        if (best === null || wkg > best.wkg) {
          best = {
            wkg,
            watts: raw,
            ftpWatts: factor < 1 ? Math.round(raw * factor) : null,
            date: d,
            name: a.mmp.name || null,
            weight: w,
          };
        }
      }
      if (best) {
        const lvl = engine.powerProfileLevel(best.wkg, key);
        best.level = lvl.level;
        best.category = lvl.category;
      }
      return best;
    }

    const durations = DURATIONS.map(({ key, idx, factor }) => {
      const recent   = bestInWindow(idx, factor, key, cut90, now);
      const previous = bestInWindow(idx, factor, key, cut365, cut90);
      return { key, recent, previous };
    });

    // Envelope (beste van beide vensters per duur) voor de typebepaling.
    const envelopeLevels = {};
    for (const dur of durations) {
      const r = dur.recent?.level, p = dur.previous?.level;
      envelopeLevels[dur.key] = (r != null || p != null)
        ? Math.max(r ?? -Infinity, p ?? -Infinity)
        : null;
    }
    const riderType = engine.classifyRiderType(envelopeLevels);

    const _payload = {
      durations,
      riderType,
      weightDataFrom,
      measuredCount: measured.length,
    };
    memoSet(_fp, 'power-profile', _payload);
    res.json(_payload);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Activity detail helper ────────────────────────────────────────────────────

async function getActivityDetail(stravaId, userId, activities, weekPlan, settings, cpModel) {
  const sid  = String(stravaId);
  const acts = activities || [];
  const activity = acts.find(a => String(a.id) === sid);
  const actDate  = activity?.start_date?.split('T')[0] || '';
  const FTP  = actDate
    ? engine.ftpForDate(acts, settings, actDate)
    : (settings.ftp || 280);
  const isRun    = activity?.type === 'Run' || activity?.type === 'TrailRun';

  function buildMeta(act) {
    const load = engine.computeETLForActivity(act, settings, FTP);
    const duration_min = Math.round((act.moving_time || 0) / 60);
    const _h = Math.floor(duration_min / 60);
    const _m = duration_min % 60;
    return {
      id: act.id, name: act.name, date: actDate, type: act.type,
      distance_km:  act.distance ? +(act.distance / 1000).toFixed(1) : null,
      duration_min,
      duration_str: _h > 0 ? _h + 'u' + (_m > 0 ? String(_m).padStart(2,'0') : '') : _m + 'min',
      elevation_m:  Math.round(act.total_elevation_gain || 0),
      avg_watts:    act.average_watts          ? Math.round(act.average_watts)          : null,
      np:           act.weighted_average_watts ? Math.round(act.weighted_average_watts) : null,
      IF:           act.weighted_average_watts ? +((act.weighted_average_watts / FTP).toFixed(2)) : null,
      tss:          Math.round(load.etl),
      tss_source:   load.tssSource || null,
      power_source: act.powerSource ?? null,
      suffer_score: act.suffer_score || null
    };
  }

  function findPlanned(date) {
    const dayPlan = weekPlan?.[date] || [];
    const planType = isRun ? 'running' : 'cycling';
    const s = dayPlan.find(s =>
      s.type === planType && (
        String(s.matchedActivityId) === sid ||
        (s.completionScore !== undefined && !s.missed)
      )
    );
    return s ? { targetTSS: s.targetTSS, duration: s.duration, blokken: s.blokken, title: s.title, completionScore: s.completionScore ?? null, missed: !!s.missed } : null;
  }

  function buildActivityMmpCurves(powerTl, actPs) {
    try {
      if ((actPs !== 'measured' && actPs !== 'unknown') || !powerTl) return { activityMmpCurve: null, bestMmpCurve: null };
      // Continue curve met piekvensters uit engine.js; de 90-dagen-best volgt dezelfde duren.
      const curve = engine.computeMeanMaxCurve(powerTl, 'w');
      if (!curve) return { activityMmpCurve: null, bestMmpCurve: null };
      const actCurve = curve.map(p => ({ dur: p.dur, watts: p.value, tStart: p.tStart, tEnd: p.tEnd }));
      const actDur = curve[curve.length - 1].dur;
      const sampledIndices = curve.map(p => p.dur - 1);
      const cut90 = new Date(); cut90.setDate(cut90.getDate() - 90);
      const best90 = new Array(actDur).fill(0);
      const bestAttr90 = new Array(actDur).fill(null);
      const mmpById = {};
      for (const act of acts) {
        const entry = act.mmp;
        if (!entry || entry.v !== 2 || new Date(entry.date) < cut90) continue;
        const entryId = String(act.id);
        mmpById[entryId] = entry;
        const arr = entry.mmpArray, len = Math.min(arr.length, actDur);
        for (let i = 0; i < len; i++) {
          if (arr[i] > best90[i]) { best90[i] = arr[i]; bestAttr90[i] = entryId; }
        }
      }
      const bestCurve = sampledIndices.map(i => {
        const actId = bestAttr90[i];
        const entry = actId ? mmpById[actId] : null;
        return { dur: i + 1, watts: best90[i] || null, activityId: actId || null, name: entry?.name || null, date: entry?.date || null };
      });
      return { activityMmpCurve: actCurve, bestMmpCurve: bestCurve };
    } catch(e) { console.warn('buildActivityMmpCurves:', e.message); return { activityMmpCurve: null, bestMmpCurve: null }; }
  }

  const cached = await getActivityStream(userId, sid);
  // Voor runs met schema < 2 ontbreken de NGP-velden; forceer een herberekening.
  if (cached && cached.schemaV != null && cached.schemaV >= 3) {
    // Lazy W'bal-backfill: caches die vóór de W'bal-feature zijn weggeschreven bevatten
    // wel een powerTimeline maar geen wbalModel. De schemaV >= 3 gate herberekent nooit,
    // waardoor die null permanent blijft hangen. Herbereken hier eenmalig zonder Strava-
    // refetch (de powerTimeline zit al in cache) en persisteer terug.
    if (!isRun && !cached.wbalModel && Array.isArray(cached.powerTimeline) && cached.powerTimeline.length) {
      try {
        const inUnrel = actDate >= (settings.unreliablePowerStart || '2020-01-01') &&
                        actDate <= (settings.unreliablePowerEnd   || '2020-12-31');
        const actDateMs = activity?.start_date ? new Date(activity.start_date).getTime() : null;
        if (!inUnrel && actDateMs) {
          const mmpEntriesForFit = acts.map(a => a.mmp).filter(Boolean);
          const cpFit = engine.computeCriticalPower(mmpEntriesForFit, FTP, { now: actDateMs, windowDays: 90 });
          if (cpFit && Number.isFinite(cpFit.cp) && Number.isFinite(cpFit.wPrime)) {
            const wbalFull = engine.computeWbal(cached.powerTimeline, cpFit.cp, cpFit.wPrime);
            if (wbalFull) {
              cached.wbalTimeline = wbalFull;
              cached.wbalModel = {
                cp: cpFit.cp, wPrime: cpFit.wPrime,
                wPrimeSE: cpFit.wPrimeSE ?? null,
                source: cpFit.source ?? null,
                fitQuality: cpFit.fitQuality ?? null,
                ftpAsOf: FTP, fitAsOf: activity.start_date,
              };
              await upsertActivityStream(userId, sid, { ...cached, wbalTimeline: cached.wbalTimeline, wbalModel: cached.wbalModel, cachedAt: new Date().toISOString() });
            }
          }
        }
      } catch (e) { console.warn('W\'bal-backfill:', e.message); }
    }
    const { activityMmpCurve, bestMmpCurve } = buildActivityMmpCurves(cached.powerTimeline, activity?.powerSource);
    return {
      activity:          activity ? buildMeta(activity) : null,
      zoneBreakdown:     cached.zoneBreakdown,
      powerTimeline:     cached.powerTimeline,
      hrSummary:         cached.hrSummary,
      avgCadence:        cached.avgCadence || null,
      hrTimeline:        cached.hrTimeline,
      altitudeTimeline:  cached.altitudeTimeline,
      mmpCurve:          cached.mmpCurve,
      aerobicDecoupling: cached.aerobicDecoupling,
      vi:                cached.vi,
      ef:                cached.ef,
      velocityTimeline:  cached.velocityTimeline,
      cadenceTimeline:   cached.cadenceTimeline,
      gradientTimeline:  cached.gradientTimeline,
      distanceTimeline:  cached.distanceTimeline,
      gpsTrack:          cached.gpsTrack,
      ftp:               FTP,
      plannedSession:    activity ? findPlanned(actDate) : null,
      sessionClassification: cached.sessionClassification,
      activityMmpCurve, bestMmpCurve,
      wbalTimeline:      cached.wbalTimeline || null,
      wbalModel:         cached.wbalModel    || null,
      ngp:               cached.ngp               ?? null,
      gapTimeline:       cached.gapTimeline        ?? null,
      runLoad:           cached.runLoad            ?? null,
      runningEF:         cached.runningEF          ?? null,
      runningDecoupling: cached.runningDecoupling  ?? null,
      runHrZones:        cached.runHrZones         ?? null,
      eccentric:         cached.eccentric          ?? null,
      runCadence:        cached.runCadence         ?? null,
    };
  }

  const inUnreliable = actDate >= (settings.unreliablePowerStart || '2020-01-01') &&
                       actDate <= (settings.unreliablePowerEnd   || '2020-12-31');

  let streams = [];
  try {
    const token = await getStravaToken();
    const resp  = await axios.get(
      `https://www.strava.com/api/v3/activities/${sid}/streams?keys=watts,time,heartrate,cadence,altitude,distance,velocity_smooth,grade_smooth,latlng&series_type=time`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    streams = resp.data || [];
  } catch(e) { console.warn(`Stream ophalen mislukt (${sid}):`, e.message); }

  const wattsS   = streams.find(s => s.type === 'watts');
  const timeS    = streams.find(s => s.type === 'time');
  const hrS      = streams.find(s => s.type === 'heartrate');
  const cadS     = streams.find(s => s.type === 'cadence');
  const altS     = streams.find(s => s.type === 'altitude');
  const velS     = streams.find(s => s.type === 'velocity_smooth');
  const distS    = streams.find(s => s.type === 'distance');
  const gradeS   = streams.find(s => s.type === 'grade_smooth');
  const latlngS  = streams.find(s => s.type === 'latlng');

  let zoneBreakdown = null;
  try {
    if (wattsS && timeS && !inUnreliable)
      zoneBreakdown = calcZoneBreakdown(timeS.data, wattsS.data, FTP);
  } catch(e) { console.warn('Zone breakdown:', e.message); }

  const MAX_POINTS = 7200;
  function adaptiveSample(arr) {
    if (arr.length <= MAX_POINTS) return arr;
    const step = Math.ceil(arr.length / MAX_POINTS);
    return arr.filter((_, i) => i % step === 0);
  }

  let powerTimeline = null;
  let wbalTimeline = null, wbalModel = null;
  try {
    if (wattsS && timeS && !inUnreliable) {
      const wattsArr = wattsS.data;
      const raw = timeS.data.map((t, i) => ({ t, w: Math.max(0, wattsArr[i] || 0) }));
      powerTimeline = adaptiveSample(raw);
      const mmpEntriesForFit = acts.map(a => a.mmp).filter(Boolean);
      const actDateMs = activity?.start_date ? new Date(activity.start_date).getTime() : null;
      const cpFit = actDateMs
        ? engine.computeCriticalPower(mmpEntriesForFit, FTP, { now: actDateMs, windowDays: 90 })
        : null;
      if (cpFit && Number.isFinite(cpFit.cp) && Number.isFinite(cpFit.wPrime)) {
        const wbalFull = engine.computeWbal(raw, cpFit.cp, cpFit.wPrime);
        if (wbalFull) {
          wbalTimeline = adaptiveSample(wbalFull);
          wbalModel = {
            cp: cpFit.cp, wPrime: cpFit.wPrime,
            wPrimeSE: cpFit.wPrimeSE ?? null,
            source: cpFit.source ?? null,
            fitQuality: cpFit.fitQuality ?? null,
            ftpAsOf: FTP, fitAsOf: activity.start_date,
          };
        }
      }
    }
  } catch(e) { console.warn('Power timeline:', e.message); }

  // MMP vergelijkingscurve: deze rit vs 90-dagen-best
  const { activityMmpCurve, bestMmpCurve } = buildActivityMmpCurves(powerTimeline, activity?.powerSource);

  let hrSummary = null;
  try {
    if (hrS?.data?.length) {
      const hrArr = hrS.data;
      hrSummary = {
        avgHR: Math.round(hrArr.reduce((a, b) => a + b, 0) / hrArr.length),
        maxHR: Math.max(...hrArr)
      };
    }
  } catch(e) { console.warn('HR summary:', e.message); }

  let avgCadence = null;
  try {
    if (cadS?.data?.length) {
      const nz = cadS.data.filter(c => c > 0);
      if (nz.length) avgCadence = Math.round(nz.reduce((a, b) => a + b, 0) / nz.length);
    }
  } catch(e) { console.warn('Cadence:', e.message); }

  let hrTimeline = null;
  try {
    if (hrS && timeS) {
      const tArr = timeS.data, hrArr = hrS.data;
      const maxT = tArr[tArr.length - 1];
      const raw = [];
      let j = 0;
      for (let ws = 0; ws < maxT; ws += 5) {
        const we = ws + 5;
        let sum = 0, cnt = 0;
        while (j < tArr.length && tArr[j] < ws) j++;
        let k = j;
        while (k < tArr.length && tArr[k] < we) { if (hrArr[k] > 0) { sum += hrArr[k]; cnt++; } k++; }
        if (cnt > 0) raw.push({ t: ws, hr: Math.round(sum / cnt) });
      }
      if (raw.length > 1) hrTimeline = raw;
    }
  } catch(e) { console.warn('HR timeline:', e.message); }

  // Sessie-classificatie: alleen power-based voor measured ritten, anders HR-based
  const isMeasured = activity?.powerSource === 'measured';
  const sessionClassification = (isMeasured && powerTimeline)
    ? classifySession(powerTimeline, FTP)
    : classifySessionFromHR(hrTimeline, settings);

  let altitudeTimeline = null;
  try {
    if (altS && timeS) {
      const tArr = timeS.data, altArr = altS.data;
      const maxT = tArr[tArr.length - 1];
      const raw = [];
      let j = 0;
      for (let ws = 0; ws < maxT; ws += 5) {
        const we = ws + 5;
        let sum = 0, cnt = 0;
        while (j < tArr.length && tArr[j] < ws) j++;
        let k = j;
        while (k < tArr.length && tArr[k] < we) { sum += altArr[k]; cnt++; k++; }
        if (cnt > 0) raw.push({ t: ws, alt: Math.round(sum / cnt) });
      }
      if (raw.length > 1) altitudeTimeline = raw;
    }
  } catch(e) { console.warn('Altitude timeline:', e.message); }

  let mmpCurve = null;
  try {
    if (wattsS && timeS && !inUnreliable) {
      const watts = wattsS.data, time = timeS.data;
      const n = watts.length;
      const maxTime = time[n - 1];
      const durations = [5, 10, 30, 60, 120, 300, 600, 1200];
      const prefixSum = new Array(n + 1);
      prefixSum[0] = 0;
      for (let i = 0; i < n; i++) prefixSum[i + 1] = prefixSum[i] + watts[i];
      const curve = [];
      for (const d of durations) {
        if (d > maxTime) break;
        let maxAvg = 0;
        for (let i = 0; i + d <= n; i++) {
          const avg = (prefixSum[i + d] - prefixSum[i]) / d;
          if (avg > maxAvg) maxAvg = avg;
        }
        if (maxAvg > 0) curve.push({ duration: d, power: Math.round(maxAvg) });
      }
      if (curve.length > 1) mmpCurve = curve;
    }
  } catch(e) { console.warn('MMP curve:', e.message); }

  let distanceTimeline = null;
  try {
    if (distS && timeS) {
      const tArr = timeS.data, dArr = distS.data;
      const maxT = tArr[tArr.length - 1];
      const raw = [];
      let j = 0;
      for (let ws = 0; ws < maxT; ws += 5) {
        while (j + 1 < tArr.length &&
               Math.abs(tArr[j+1] - ws) <= Math.abs(tArr[j] - ws)) j++;
        raw.push({ t: ws, d: Math.round(dArr[j] / 10) / 100 });
      }
      if (raw.length > 1) distanceTimeline = raw;
    }
  } catch(e) { console.warn('Distance timeline:', e.message); }

  let gpsTrack = null;
  try {
    if (latlngS && timeS) {
      const tArr = timeS.data;
      const maxT = tArr[tArr.length - 1];
      const raw = [];
      let j = 0;
      for (let ws = 0; ws < maxT; ws += 5) {
        while (j + 1 < tArr.length &&
               Math.abs(tArr[j+1] - ws) <= Math.abs(tArr[j] - ws)) j++;
        raw.push({ t: ws, lat: latlngS.data[j][0], lng: latlngS.data[j][1] });
      }
      if (raw.length > 1) gpsTrack = raw;
    }
  } catch(e) { console.warn('GPS track:', e.message); }

  let aerobicDecoupling = null;
  try {
    if (wattsS && hrS && timeS) {
      const time = timeS.data, watts = wattsS.data, hr = hrS.data;
      const totalTime = time[time.length - 1];
      if (totalTime >= 1800) {
        const halfTime = totalTime / 2;
        let sumW1 = 0, sumHR1 = 0, cnt1 = 0;
        let sumW2 = 0, sumHR2 = 0, cnt2 = 0;
        for (let i = 0; i < time.length; i++) {
          if (time[i] < halfTime) { sumW1 += watts[i]; sumHR1 += hr[i]; cnt1++; }
          else                    { sumW2 += watts[i]; sumHR2 += hr[i]; cnt2++; }
        }
        if (cnt1 > 0 && cnt2 > 0 && sumHR1 > 0 && sumHR2 > 0) {
          const ef1 = (sumW1 / cnt1) / (sumHR1 / cnt1);
          const ef2 = (sumW2 / cnt2) / (sumHR2 / cnt2);
          const decoupling = (ef1 - ef2) / ef1;
          aerobicDecoupling = {
            ef1: Math.round(ef1 * 100) / 100,
            ef2: Math.round(ef2 * 100) / 100,
            decoupling: Math.round(decoupling * 10000) / 10000,
            status: Math.abs(decoupling) < 0.05 ? 'goed' : 'drift'
          };
        }
      }
    }
  } catch(e) { console.warn('Aerobic decoupling:', e.message); }

  let vi = null;
  try {
    if (activity?.weighted_average_watts && activity?.average_watts) {
      const np   = Math.round(activity.weighted_average_watts);
      const avgW = Math.round(activity.average_watts);
      if (avgW > 0) vi = Math.round((np / avgW) * 100) / 100;
    }
  } catch(e) { console.warn('VI:', e.message); }

  let ef = null;
  try {
    if (activity?.weighted_average_watts && hrSummary?.avgHR) {
      const np = Math.round(activity.weighted_average_watts);
      ef = Math.round((np / hrSummary.avgHR) * 100) / 100;
    }
  } catch(e) { console.warn('EF:', e.message); }

  let velocityTimeline = null;
  try {
    if (velS && timeS) {
      const raw = timeS.data.map((t, i) => ({ t, v: Math.round(velS.data[i] * 3.6 * 10) / 10 }));
      velocityTimeline = adaptiveSample(raw);
    } else if (distS && timeS) {
      const result = [];
      for (let i = 1; i < timeS.data.length; i++) {
        const dt = timeS.data[i] - timeS.data[i - 1];
        const dd = distS.data[i] - distS.data[i - 1];
        result.push({ t: timeS.data[i], v: dt > 0 ? Math.round(dd / dt * 3.6 * 10) / 10 : 0 });
      }
      if (result.length > 1) velocityTimeline = adaptiveSample(result);
    }
  } catch(e) { console.warn('Velocity timeline:', e.message); }

  let cadenceTimeline = null;
  try {
    if (cadS && timeS) {
      const tArr = timeS.data, cArr = cadS.data;
      const maxT = tArr[tArr.length - 1];
      const raw = [];
      let j = 0;
      for (let ws = 0; ws < maxT; ws += 5) {
        const we = ws + 5;
        let sum = 0, cnt = 0;
        while (j < tArr.length && tArr[j] < ws) j++;
        let k = j;
        while (k < tArr.length && tArr[k] < we) {
          if (cArr[k] > 0) { sum += cArr[k]; cnt++; }
          k++;
        }
        if (cnt > 0) raw.push({ t: ws, c: Math.round(sum / cnt) });
      }
      if (raw.length > 1) cadenceTimeline = raw;
    }
  } catch(e) { console.warn('Cadence timeline:', e.message); }

  let gradientTimeline = null;
  try {
    if (gradeS && timeS) {
      const tArr = timeS.data, gArr = gradeS.data;
      const maxT = tArr[tArr.length - 1];
      const raw = [];
      let j = 0;
      for (let ws = 0; ws < maxT; ws += 5) {
        const we = ws + 5;
        let sum = 0, cnt = 0;
        while (j < tArr.length && tArr[j] < ws) j++;
        let k = j;
        while (k < tArr.length && tArr[k] < we) { sum += gArr[k]; cnt++; k++; }
        if (cnt > 0) raw.push({ t: ws, g: Math.round(sum / cnt * 10) / 10 });
      }
      if (raw.length > 1) gradientTimeline = raw;
    }
  } catch(e) { console.warn('Gradient timeline:', e.message); }

  // ── Hardloop-specifieke berekeningen ─────────────────────────────────────
  let ngp = null, gapTimeline = null, runLoad = null, runningEF = null;
  let runningDecoupling = null, runHrZones = null, eccentric = null, runCadence = null;

  if (isRun) {
    try {
      if (timeS && velS && gradeS) {
        const samples = timeS.data.map((t, i) => ({
          t,
          v: velS.data[i] || 0,
          g: (gradeS.data[i] || 0) / 100
        }));
        const hrRaw = hrS ? hrS.data : null;

        ngp = engine.computeNGP(samples);
        gapTimeline = ngp?.gapTimeline ?? null;

        if (hrRaw) {
          runningDecoupling = engine.computeRunningDecoupling(samples, hrRaw);
        }
      }

      if (ngp?.ngpSpeed && ngp.ngpSpeed > 0) {
        runLoad    = engine.computeRunningLoad(activity.moving_time || 0, ngp.ngpSpeed, activity, settings);
        runningEF  = engine.computeRunningEF(ngp.ngpSpeed, hrSummary?.avgHR);
      } else {
        runLoad = engine.computeRunningLoad(activity.moving_time || 0, 0, activity, settings);
      }

      runHrZones = hrTimeline ? engine.computeRunHrZones(hrTimeline, settings) : null;
      eccentric  = engine.computeEccentricLoad(altitudeTimeline, runHrZones);

      runCadence = {
        avgSpm: avgCadence ? avgCadence * 2 : null,
        max: cadenceTimeline && cadenceTimeline.length > 0
          ? Math.max(...cadenceTimeline.map(p => p.c)) * 2
          : null,
        timelineSpm: cadenceTimeline ? cadenceTimeline.map(p => ({ t: p.t, c: p.c * 2 })) : null
      };
    } catch(e) { console.warn('Running metrics:', e.message); }
  }

  // Persist cache
  try {
    await upsertActivityStream(userId, sid, {
      schemaV: 3,
      cachedAt: new Date().toISOString(),
      zoneBreakdown, powerTimeline, hrSummary, avgCadence: avgCadence || null,
      hrTimeline, altitudeTimeline, mmpCurve,
      aerobicDecoupling, vi, ef,
      velocityTimeline, cadenceTimeline, gradientTimeline,
      distanceTimeline, gpsTrack, sessionClassification,
      ngp, gapTimeline, runLoad, runningEF, runningDecoupling,
      runHrZones, eccentric, runCadence,
      wbalTimeline, wbalModel,
    });
  } catch(e) { console.warn('Cache opslaan mislukt:', e.message); }

  return {
    activity:          activity ? buildMeta(activity) : null,
    zoneBreakdown,     powerTimeline, hrSummary,
    avgCadence:        avgCadence || null,
    hrTimeline,        altitudeTimeline, mmpCurve,
    aerobicDecoupling, vi, ef,
    velocityTimeline,  cadenceTimeline, gradientTimeline,
    distanceTimeline,  gpsTrack,
    ftp:               FTP,
    plannedSession:    activity ? findPlanned(actDate) : null,
    sessionClassification,
    activityMmpCurve, bestMmpCurve,
    wbalTimeline, wbalModel,
    ngp, gapTimeline, runLoad, runningEF, runningDecoupling,
    runHrZones, eccentric, runCadence
  };
}

// Context van een activiteit voor de detailpagina: krachtsessie ervoor (engine),
// TSB aan het eind van de dag vóór de activiteit, en sessievolgorde op dezelfde dag.
// Dezelfde ETL-reeks als computeFullState, zonder de rest van de state.
async function buildActivityContext(stravaId, userId, activities, settings) {
  const act = (activities || []).find(a => String(a.id) === String(stravaId));
  if (!act?.start_date) return null;
  const hevyWorkouts = await getHevyWorkouts(userId);
  const strength = engine.strengthContextForActivity(hevyWorkouts, act.start_date);

  const { enduranceDailyETL } = engine.buildDailyETLSeries(activities, hevyWorkouts, settings);
  const history = engine.computeLoadMetrics(enduranceDailyETL).history || {};
  const day = act.start_date.split('T')[0];
  const dayBefore = new Date(new Date(day + 'T12:00:00Z').getTime() - 864e5).toISOString().split('T')[0];
  const tsbPre = history[dayBefore]?.tsb ?? null;

  let sessionOrder = null;
  const sameDay = (hevyWorkouts || []).filter(w => w?.start_time?.split('T')[0] === day);
  if (sameDay.length) {
    const actMs = new Date(act.start_date).getTime();
    const before = sameDay.some(w => new Date(w.start_time).getTime() < actMs);
    const isRun = act.type === 'Run' || act.type === 'TrailRun';
    const endurance = isRun ? 'hardlopen' : 'fiets';
    sessionOrder = before ? `kracht → ${endurance}` : `${endurance} → kracht`;
  }

  return {
    hoursSinceStrength: strength?.hoursSinceStrength ?? null,
    lastStrengthWasLegs: strength?.lastStrengthWasLegs ?? null,
    lastStrengthTitle: strength?.lastStrengthTitle ?? null,
    tsbPre,
    sessionOrder,
    weekSoFar: engine.weekLoadSoFar(enduranceDailyETL, act.start_date, activities),
  };
}

// Afgeleide analyses voor de detailpagina die niet in de stream-cache staan:
// LTHR-hartslagzones, intervallen, splits, trend t.o.v. 30 dagen en buren.
// Alles deterministisch uit engine.js; de cache (schemaV 3) blijft ongewijzigd.
function buildActivityExtras(result, stravaId, activities, settings) {
  const act = (activities || []).find(a => String(a.id) === String(stravaId));
  if (!act) return {};
  const isRun = act.type === 'Run' || act.type === 'TrailRun';
  const sport = isRun ? 'run' : 'ride';
  const lthr = engine.lthrFor(settings, sport);
  const ftp = result.ftp || settings?.ftp || null;
  const tl = {
    powerTimeline: result.powerTimeline, hrTimeline: result.hrTimeline,
    velocityTimeline: result.velocityTimeline, cadenceTimeline: result.cadenceTimeline,
    distanceTimeline: result.distanceTimeline, altitudeTimeline: result.altitudeTimeline,
  };
  const powerMeasured = !isRun && act.powerSource === 'measured' && !!result.powerTimeline;
  const workMins = (result.plannedSession?.blokken || [])
    .filter(b => b && b.type !== 'warmup' && b.type !== 'cooldown' && b.wattMin > 0)
    .map(b => b.wattMin);
  const planFloorW = workMins.length ? Math.min(...workMins) : null;
  const avgHR = result.hrSummary?.avgHR || act.average_heartrate || null;
  const maxHR = result.hrSummary?.maxHR || act.max_heartrate || null;
  return {
    lthr,
    hrPctLthr: lthr && avgHR ? { avg: Math.round(avgHR / lthr * 100), max: maxHR ? Math.round(maxHR / lthr * 100) : null } : null,
    hrZoneBounds: engine.hrZoneBounds(lthr, sport),
    rideHrZones: isRun ? null : engine.computeRideHrZones(result.hrTimeline, lthr),
    intervals: engine.detectWorkIntervals(tl, { ftp, lthr, powerMeasured, planFloorW }),
    // Km-splits alleen voor hardlopen; op de fiets zeggen vaste afstanden niets
    // (wind, helling, groep). Daar telt alleen de werkblokdetectie.
    splits: isRun ? engine.computeDistanceSplits(tl, 1, { lthr }) : null,
    hrMeanMax: powerMeasured ? null : engine.computeMeanMaxCurve(result.hrTimeline, 'hr'),
    // Vermogen tegen hartslag en EF-verloop alleen met gemeten vermogen (canon: geen EF zonder vermogensmeter).
    rideAnalysis: isRun ? null : engine.computeRideAnalysis({
      powerTimeline: powerMeasured ? result.powerTimeline : null,
      hrTimeline: powerMeasured ? result.hrTimeline : null,
      cadenceTimeline: result.cadenceTimeline,
    }),
    trend: engine.activityTrendContext(act, activities, settings),
    ...engine.adjacentActivities(act, activities),
  };
}

app.get('/api/activity/:stravaId/detail', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const activities = await getActivities(user.id);
    const settings = user.settings || {};
    const result = await getActivityDetail(req.params.stravaId, user.id, activities, user.week_plan || {}, settings, user.cp_model || null);
    if (!result.activity) return res.status(404).json({ error: 'Activiteit niet gevonden in cache' });
    try {
      result.context = await buildActivityContext(req.params.stravaId, user.id, activities, settings);
    } catch (e) {
      console.warn('Activity context:', e.message);
      result.context = null;
    }
    try {
      Object.assign(result, buildActivityExtras(result, req.params.stravaId, activities, settings));
    } catch (e) {
      console.warn('Activity extras:', e.message);
    }
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Splitst "Kop: ..." van de coachtekst. Zonder kopregel: verdict null, tekst ongewijzigd.
function splitCoachVerdict(raw) {
  const txt = String(raw || '').trim();
  const m = txt.match(/^\s*\**\s*kop\s*:\s*(.+?)\s*\**\s*(?:\n|$)([\s\S]*)$/i);
  if (!m) return { verdict: null, text: txt };
  const verdict = m[1].replace(/[.\s]+$/, '').split(/\s+/).slice(0, 12).join(' ');
  return { verdict: verdict || null, text: m[2].trim() || txt };
}

app.post('/api/activity/:stravaId/analyse', async (req, res) => {
  try {
    if (!process.env.ANTHROPIC_API_KEY) return res.status(400).json({ error: 'Anthropic API key niet ingesteld' });
    const { stravaId } = req.params;
    const computed  = req.body?.computed || {};
    const user      = await getDefaultUser();
    const settings  = user.settings || {};

    // 7-day cache
    const cacheKey = 'activity_v9_' + stravaId;
    const cached   = user.ai_insights?.[cacheKey];
    if (cached?.ts && (Date.now() - cached.ts) < 7 * 24 * 60 * 60 * 1000) {
      return res.json({ text: cached.text, verdict: cached.verdict || null });
    }

    const [activities, hevyWkts, weight, nutrition] = await Promise.all([
      getActivities(user.id),
      getHevyWorkouts(user.id),
      getWeightMap(user.id),
      getNutrition(user.id),
    ]);

    const detail = await getActivityDetail(stravaId, user.id, activities, user.week_plan || {}, settings, user.cp_model || null);
    if (!detail.activity) return res.status(404).json({ error: 'Activiteit niet gevonden in cache' });

    const state = engine.computeFullState(
      activities,
      hevyWkts,
      weight,
      nutrition,
      user.week_plan || {},
      settings,
      { goals: user.goals || {}, patterns: user.patterns || [], ...(await planInputs(user).catch(e => { console.warn('planInputs:', e.message); return {}; })) }
    );

    const a  = detail.activity;
    const zb = detail.zoneBreakdown;
    const extras = buildActivityExtras(detail, stravaId, activities, settings);
    const fmtDur = sec => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    const extraLines = [
      extras.lthr ? `LTHR: ${extras.lthr} bpm${extras.hrPctLthr ? `, gem. hartslag ${extras.hrPctLthr.avg}% LTHR` : ''}` : 'LTHR: niet ingesteld',
      extras.rideHrZones ? `Hartslagzones (Friel, %LTHR): Z1 ${extras.rideHrZones.z1Min}min | Z2 ${extras.rideHrZones.z2Min}min | Z3 ${extras.rideHrZones.z3Min}min | Z4 ${extras.rideHrZones.z4Min}min | Z5 ${extras.rideHrZones.z5Min}min` : null,
      extras.intervals?.bouts?.length
        ? `Werkblokken (${extras.intervals.thresholdLabel}): ` + extras.intervals.bouts.slice(0, 8).map(b =>
            `${fmtDur(b.durS)}${b.avgW != null ? ` ${b.avgW}W` : ''}${b.avgHR != null ? ` ${b.avgHR}bpm` : ''}`).join('; ')
        : null,
      extras.trend?.ef ? `EF ${extras.trend.ef.value} vs mediaan 30 dagen ${extras.trend.ef.median} (${extras.trend.ef.deltaPct > 0 ? '+' : ''}${extras.trend.ef.deltaPct}%, n=${extras.trend.ef.n})` : null,
      extras.trend?.load ? `Belasting vs mediaan 30 dagen: ${extras.trend.load.value} vs ${extras.trend.load.median} (n=${extras.trend.load.n})` : null,
    ].filter(Boolean);
    // TSB op de dag vóór de rit (uit de engine-historie); de huidige TSB zegt niets
    // over de toestand waarin deze rit gereden werd.
    const _dayBefore = a.date ? new Date(new Date(a.date + 'T12:00:00Z').getTime() - 864e5).toISOString().split('T')[0] : null;
    const tsbPre = _dayBefore ? state.enduranceMetrics?.history?.[_dayBefore]?.tsb : undefined;
    const tsbLine = tsbPre != null
      ? `TSB op de dag vóór deze activiteit: ${Math.round(tsbPre * 10) / 10}`
      : `Huidige TSB: ${state.enduranceMetrics?.tsb ?? '–'}`;
    const ps = detail.plannedSession;
    const isRunActivity = (a.type === 'Run' || a.type === 'TrailRun');

    let lines, systemPrompt;

    if (isRunActivity) {
      const runNgp    = detail.ngp;
      const runLoad   = detail.runLoad;
      const runZones  = detail.runHrZones;
      const runDec    = detail.runningDecoupling;
      const eccentric = detail.eccentric;

      const ngpPaceMinKm = runNgp?.ngpPaceSecPerKm
        ? +(runNgp.ngpPaceSecPerKm / 60).toFixed(2) : null;
      const actualPaceMinKm = (a.distance_km && a.duration_min)
        ? +(a.duration_min / a.distance_km).toFixed(2) : null;

      lines = [
        `Activiteit: ${a.name}, ${a.date}, ${a.duration_min} min, ${a.distance_km || '–'} km, ${a.elevation_m} hm`,
        actualPaceMinKm ? `Werkelijk tempo: ${actualPaceMinKm} min/km` : null,
        ngpPaceMinKm    ? `NGP (grade-gecorrigeerd): ${ngpPaceMinKm} min/km` : null,
        runLoad ? `Hardloopbelasting: ${runLoad.load} (bron: ${runLoad.source}${runLoad.IF ? ', IF: ' + runLoad.IF : ''})` : null,
        runZones ? `Hartslagzones: Z1 ${runZones.z1Min}min | Z2 ${runZones.z2Min}min | Z3 ${runZones.z3Min}min | Z4 ${runZones.z4Min}min | Z5 ${runZones.z5Min}min (basis: ${runZones.basis})` : null,
        runDec ? `Aerobe koppeling: EF1=${runDec.ef1}, EF2=${runDec.ef2}, drift=${(runDec.decoupling * 100).toFixed(1)}%, status: ${runDec.status}` : null,
        eccentric ? `Eccentrische belasting: ${eccentric.descentM}m daling, flag: ${eccentric.eccentricFlag} — ${eccentric.reason}` : null,
        ...extraLines,
        tsbLine,
        `Fase: ${state.trainingPlan?.phase || 'onbekend'}`
      ].filter(l => l !== null);

      systemPrompt = 'Je bent een persoonlijke hardloopcoach. Schrijf exact 3 zinnen, niet meer. Zin 1: beoordeel of de run aeroob bleef op basis van de aerobe koppeling en de hartslagzoneverdeling. Zin 2: geef aan of de eccentrische belasting (dalingsmeters of hoge intensiteit) de komende krachttraining kan verstoren. Zin 3: één concrete aanbeveling voor de komende 48 uur. Gebruik uitsluitend platte tekst: geen markdown, geen sterretjes, geen nummers, geen vet, geen bullets.';
    } else {
      const sc = detail.sessionClassification ||
        classifySession(detail.powerTimeline, detail.ftp);

      lines = [
        `Activiteit: ${a.name}, ${a.date}, ${a.duration_min} min, ${a.distance_km || '–'} km, ${a.elevation_m} hm`,
        a.avg_watts
          ? `Vermogen: gem. ${a.avg_watts}W, NP ${a.np || '–'}W, IF ${a.IF || '–'}`
          : 'Geen vermogensdata beschikbaar',
        `Vermogensbron: ${a.power_source || 'geen'}`,
        `Belasting: ${a.tss} (bron: ${a.tss_source || 'onbekend'})`,
        a.suffer_score ? `Suffer score: ${a.suffer_score}` : null,
        zb && !zb.estimated
          ? `Zone-verdeling: Z1 ${zb.z1Min}min | Z2 ${zb.z2Min}min | Z3 ${zb.z3Min}min | Z4 ${zb.z4Min}min | Z5 ${zb.z5Min}min — Low ${Math.round(zb.lowPct*100)}% Mid ${Math.round(zb.midPct*100)}% High ${Math.round(zb.highPct*100)}%`
          : null,
        `Sessieclassificatie: ${sc.sessionType} (bouts: ${sc.boutCount}, CV: ${sc.boutDurationCV ?? '–'}, polarisatie: ${sc.polarizationIndex ?? '–'}, dominanteBin: ${sc.dominantBinFraction ?? '–'})`,
        ps ? `Gepland: ${ps.title || '–'}, target TSS ${ps.targetTSS}, ${ps.duration} min` : null,
        ps ? `Geplande blokken: ${JSON.stringify(ps.blokken)}` : null,
        ps ? `Werkelijke TSS: ${a.tss} (afwijking: ${a.tss - (ps.targetTSS || 0)})` : null,
        computed.maxRolling30 ? `Max 30s gem. vermogen: ${computed.maxRolling30}W`    : null,
        computed.maxPower     ? `Max momentaan vermogen: ${computed.maxPower}W`        : null,
        computed.maxHR        ? `Max hartslag: ${computed.maxHR} bpm`                 : null,
        ...extraLines,
        tsbLine,
        `Fase: ${state.trainingPlan?.phase || 'onbekend'}`
      ].filter(l => l !== null);

      systemPrompt = 'Je bent een persoonlijke wielrencoach. Schrijf exact 3 zinnen, niet meer. Het sessionType veld vertelt je wat voor rit dit was op basis van vermogensanalyse — gebruik dit als vertrekpunt, niet VI. Zin 1: wat valt op aan de cijfers (watt, TSS, zones, IF) en wat voor type rit was dit. Zin 2: wat verklaart dit in context van de belastingsstatus. Zin 3: één concrete aanbeveling voor de komende 48 uur. Is de vermogensbron estimated of geen, dan is het vermogen een Strava-schatting of afwezig: interpreteer het niet als gemeten vermogen. Is de belastingbron hr of fallback, noem de belasting dan een schatting. Gebruik uitsluitend platte tekst: geen markdown, geen sterretjes, geen nummers, geen vet, geen bullets.';
    }

    // Kop voor de hero: één regel vooraf, los van de drie zinnen.
    systemPrompt += ' Begin met één regel "Kop: " gevolgd door een oordeel van maximaal 10 woorden zonder punt aan het eind, daarna een witregel en dan de 3 zinnen. Noem in de kop geen getallen die niet in de gegevens staan.';

    const aiResp = await axios.post('https://api.anthropic.com/v1/messages', {
      model: ANTHROPIC_MODEL, ...ANTHROPIC_THINKING, max_tokens: 600,
      system: systemPrompt,
      messages: [{ role: 'user', content: lines.join('\n') }]
    }, { headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' } });

    const { verdict, text: responseText } = splitCoachVerdict(anthropicText(aiResp.data));

    const freshUser = await getDefaultUser();
    const updatedInsights = { ...(freshUser.ai_insights || {}) };
    updatedInsights[cacheKey] = { text: responseText, verdict, ts: Date.now() };
    await saveUserFields(freshUser.id, { ai_insights: updatedInsights });

    res.json({ text: responseText, verdict });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/calibration', async (req, res) => {
  try {
    const user = await getDefaultUser();
    res.json(user.calibration || { factor: 1.0, count: 0, reliable: false });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/calibration/recompute', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const activities = await getActivities(user.id);
    const calibration = engine.computeCalibrationFactor(activities, user.settings || {});
    await saveUserFields(user.id, {
      settings:    { ...(user.settings || {}), sufferToTSSFactor: calibration.factor },
      calibration: calibration,
    });
    res.json(calibration);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/cp-model/recompute', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const userId = user.id;
    const cpModel = await recomputeCpModel(userId);
    res.json(cpModel || { source: 'none' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/charts/compliance', async (req, res) => {
  try {
    const weeks = parseInt(req.query.weeks) || 26;
    const user = await getDefaultUser();
    const rows = await getOutcomeHistory(user.id);
    // UTC-maandag als weekanker, DST-veilig en consistent met reconcilePrescriptions.
    const weekKey = (dateVal) => {
      const d = new Date(dateVal);
      const u = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
      const dow = (u.getUTCDay() + 6) % 7;
      u.setUTCDate(u.getUTCDate() - dow);
      return u.toISOString().split('T')[0];
    };
    const map = {};
    for (const r of rows) {
      const wk = weekKey(r.outcome_date);
      if (!map[wk]) map[wk] = { week: wk, completed: 0, missed: 0, unplanned: 0, tssDeltas: [] };
      if (r.match_type === 'completed') {
        map[wk].completed++;
        const target = r.presc_target_tss != null ? Number(r.presc_target_tss) : null;
        if (target != null && r.actual_tss != null) map[wk].tssDeltas.push(Number(r.actual_tss) - target);
      } else if (r.match_type === 'missed') {
        map[wk].missed++;
      } else if (r.match_type === 'unplanned') {
        map[wk].unplanned++;
      }
    }
    const cut = new Date(); cut.setDate(cut.getDate() - weeks * 7);
    const series = Object.values(map)
      .filter(w => new Date(w.week) >= cut)
      .sort((a, b) => a.week.localeCompare(b.week))
      .map(w => {
        const planned = w.completed + w.missed;
        const compliancePct = planned > 0 ? Math.round((w.completed / planned) * 100) : null;
        const avgTssDelta = w.tssDeltas.length ? Math.round((w.tssDeltas.reduce((a, b) => a + b, 0) / w.tssDeltas.length) * 10) / 10 : null;
        return { week: w.week, completed: w.completed, missed: w.missed, unplanned: w.unplanned, compliancePct, avgTssDelta };
      });
    const totalPlanned = series.reduce((s, w) => s + w.completed + w.missed, 0);
    res.json({ series, totalPlanned, sufficient: totalPlanned >= 8 });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/charts/sleep-trend', async (req, res) => {
  try {
    const days = parseInt(req.query.days) || 180;
    const user = await getDefaultUser();
    const sleep = await getSleep(user.id);
    const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - days);
    const series = Object.entries(sleep || {})
      .filter(([d]) => new Date(d) >= cutoff)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, v]) => ({ date, hours: v.hours != null ? +Number(v.hours).toFixed(2) : null, quality: v.quality ?? null }));
    res.json({ series, count: series.length });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/charts/data', async (req, res) => {
  try {
    const days = parseInt(req.query.days) || 365;
    const user = await getDefaultUser();
    const userId = user.id;
    const [activities, weightMap, nutrition] = await Promise.all([
      getActivitiesLite(userId),
      getWeightMap(userId),
      getNutrition(userId),
    ]);
    const settings = user.settings || {};
    const cfg = { ftp: settings.ftp || 280, unreliablePowerStart: settings.unreliablePowerStart || '2020-01-01', unreliablePowerEnd: settings.unreliablePowerEnd || '2020-12-31', sufferToTSSFactor: settings.sufferToTSSFactor || 1.0 };

    const weightSeries = Object.entries(weightMap || {})
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, kg]) => ({ date, kg: parseFloat(kg) }));

    // ATL/CTL/TSB — alleen duurtraining
    const dailyLoad = {};
    const _mt = {};
    const ftpAsOf = (d) => (_mt[d] ??= engine.ftpForDate(activities, settings, d, 60));
    activities.filter(a => ENDURANCE_TYPES.has(a.type)).forEach(a => {
      const d = a.start_date?.split('T')[0];
      if (d) dailyLoad[d] = (dailyLoad[d] || 0) + engine.computeETLForActivity(a, settings, ftpAsOf(d)).etl;
    });

    const k7 = 1 - Math.exp(-1 / 7);
    const k42 = 1 - Math.exp(-1 / 42);
    const allDates = Object.keys(dailyLoad).sort();
    if (allDates.length) {
      let atl = 0, ctl = 0;
      const start = new Date(allDates[0]);
      const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - days);
      const loadSeries = [];
      for (let d = new Date(start); d <= new Date(); d.setDate(d.getDate() + 1)) {
        const key = d.toISOString().split('T')[0];
        const load = dailyLoad[key] || 0;
        atl = atl + k7 * (load - atl);
        ctl = ctl + k42 * (load - ctl);
        if (d >= cutoff) {
          loadSeries.push({ date: key, atl: Math.round(atl * 10) / 10, ctl: Math.round(ctl * 10) / 10, tsb: Math.round((ctl - atl) * 10) / 10 });
        }
      }
      res.locals.loadSeries = loadSeries;
    }

    const DISCIPLINE_OF = (t) =>
      (t === 'Ride' || t === 'VirtualRide')          ? 'cycling'
      : (t === 'Run' || t === 'TrailRun')            ? 'running'
      : (t === 'WeightTraining' || t === 'Workout')  ? 'strength'
      : 'other';
    const weeklyMap = {};
    activities.forEach(a => {
      const d = new Date(a.start_date);
      const dow = (d.getDay() + 6) % 7;
      const mon = new Date(d); mon.setDate(d.getDate() - dow);
      const wk = mon.toISOString().split('T')[0];
      if (!weeklyMap[wk]) weeklyMap[wk] = { sessions: 0, hours: 0, km: 0, gym: 0, cycling: 0, running: 0, strength: 0, other: 0 };
      weeklyMap[wk].sessions++;
      weeklyMap[wk].hours += (a.moving_time || 0) / 3600;
      weeklyMap[wk].km += (a.distance || 0) / 1000;
      if (a.type === 'WeightTraining') weeklyMap[wk].gym++;
      weeklyMap[wk][DISCIPLINE_OF(a.type)] += (a.moving_time || 0) / 3600;
    });
    const weekCutoff = new Date(); weekCutoff.setDate(weekCutoff.getDate() - 52 * 7);
    const weeklyVolume = Object.entries(weeklyMap)
      .filter(([wk]) => new Date(wk) >= weekCutoff)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([wk, v]) => ({ week: wk, sessions: v.sessions, hours: Math.round(v.hours * 10) / 10, km: Math.round(v.km), gym: v.gym,
        cycling: Math.round(v.cycling * 10) / 10, running: Math.round(v.running * 10) / 10, strength: Math.round(v.strength * 10) / 10, other: Math.round(v.other * 10) / 10 }));

    const nutrCutoff = new Date(); nutrCutoff.setDate(nutrCutoff.getDate() - 60);
    const nutritionSeries = Object.entries(nutrition || {})
      .filter(([d]) => new Date(d) >= nutrCutoff)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, v]) => ({ date, kcal: parseInt(v.kcal) || 0, protein: parseInt(v.protein) || 0, carbs: parseInt(v.carbs) || 0, fat: parseInt(v.fat) || 0 }))
      .filter(v => v.kcal > 0);

    const monthlyPower = {};
    activities
      .filter(a => a.average_watts && a.moving_time > 1800 && (a.type === 'Ride' || a.type === 'VirtualRide'))
      .forEach(a => {
        const date = a.start_date?.split('T')[0] || '';
        if (date >= cfg.unreliablePowerStart && date <= cfg.unreliablePowerEnd) return;
        const month = date.substring(0, 7);
        if (!monthlyPower[month]) monthlyPower[month] = [];
        monthlyPower[month].push(a.average_watts);
      });
    const powerTrend = Object.entries(monthlyPower)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([month, watts]) => ({ month, avgWatt: Math.round(watts.reduce((a, b) => a + b) / watts.length), rides: watts.length }));

    const monthlyWeight = {};
    weightSeries.forEach(({ date, kg }) => {
      const month = date.substring(0, 7);
      if (!monthlyWeight[month]) monthlyWeight[month] = [];
      monthlyWeight[month].push(kg);
    });
    const weightMonthly = Object.entries(monthlyWeight)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([month, vals]) => ({ month, avg: Math.round(vals.reduce((a, b) => a + b) / vals.length * 10) / 10 }));

    res.json({
      weightSeries: weightSeries.slice(-365),
      weightMonthly,
      loadSeries: res.locals.loadSeries || [],
      weeklyVolume,
      nutritionSeries,
      powerTrend,
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/charts/strength-trends', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const hevyWorkouts = await getHevyWorkouts(user.id);
    const fp = `strength|${hevyWorkouts.length}|${hevyWorkouts.reduce((mx, w) => (w.start_time > mx ? w.start_time : mx), '')}`;
    if (req.query.force !== '1') { const hit = memoGet(fp, 'strength-trends'); if (hit) return res.json(hit); }
    const payload = engine.computeStrengthTrends(hevyWorkouts, { weeks: 26, minSessions: 3 });
    memoSet(fp, 'strength-trends', payload);
    res.json(payload);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Krachtkolommen voor de Activiteiten-feed (M2): werksets, volume, RPE en
// beenbelastingsklasse per workout uit de engine, als los veld naast de Hevy-data.
async function withStrengthRows(userId, workouts) {
  let templatesById = {};
  try { templatesById = await getExerciseTemplates(userId); } catch (e) { console.warn('templates voor feed:', e.message); }
  const rows = strengthRows(workouts, templatesById);
  return workouts.map(w => rows.has(w.id) ? { ...w, feed: rows.get(w.id) } : w);
}

app.get('/api/hevy/workouts', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const userId = user.id;
    const existing = await getHevyWorkouts(userId);

    if (!process.env.HEVY_API_KEY) {
      return res.json(await withStrengthRows(userId, existing));
    }

    const cutoff = existing.length > 0
      ? existing.reduce((max, w) => (w.start_time > max ? w.start_time : max), existing[0].start_time)
      : null;

    const fetched = [];
    let page = 1;
    let done = false;
    while (!done) {
      let resp;
      try {
        resp = await axios.get('https://api.hevyapp.com/v1/workouts', {
          headers: { 'api-key': process.env.HEVY_API_KEY },
          params: { page, pageSize: 10 }
        });
      } catch (e) {
        if (e.response?.status === 404) break;
        throw e;
      }
      const batch = resp.data.workouts || [];
      if (batch.length === 0) break;
      for (const w of batch) {
        if (cutoff && w.start_time <= cutoff) { done = true; break; }
        fetched.push(w);
      }
      page++;
    }

    for (const w of fetched) {
      await upsertHevyWorkout(userId, w);
    }

    const merged = await getHevyWorkouts(userId);
    merged.sort((a, b) => b.start_time.localeCompare(a.start_time));

    if (process.env.HEVY_API_KEY) {
      try { await syncExerciseTemplates(userId, merged); }
      catch (e) { console.warn('syncExerciseTemplates fout:', e.message); }
    }

    res.json(await withStrengthRows(userId, merged));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/hevy/workout/:hevyId/muscles', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const userId = user.id;
    const { rows } = await query(
      'SELECT raw FROM hevy_workouts WHERE user_id = $1 AND hevy_id = $2',
      [userId, req.params.hevyId]
    );
    if (!rows.length) return res.status(404).json({ error: 'Workout niet gevonden' });
    const workout = rows[0].raw;
    const templatesById = await getExerciseTemplates(userId);
    const result = computeWorkoutMuscleVolume(workout, templatesById);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/hevy/workout/:hevyId/summary', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const { rows } = await query(
      'SELECT raw FROM hevy_workouts WHERE user_id = $1 AND hevy_id = $2',
      [user.id, req.params.hevyId]
    );
    if (!rows.length) return res.status(404).json({ error: 'Workout niet gevonden' });
    const workout = rows[0].raw;
    const summary = computeWorkoutStrengthSummary(workout);
    let templatesById = {};
    try { templatesById = await getExerciseTemplates(user.id); } catch (e) { console.warn('templates voor workout:', e.message); }
    // Beenbelasting en spiergroepvolume uit de engine, zelfde functies als feed, planner en Vandaag
    const leg = engine.computeLegLoad(workout, templatesById);
    const cls = engine.LEG_LOAD_CLASSES.find(c => c.key === leg.loadClass) || null;
    res.json({
      ...summary,
      // Hevy levert de routinenaam als title; name bestaat alleen bij oude records
      workoutName: workout.title || workout.name || 'Workout',
      workoutDate: workout.start_time || null,
      workoutEnd: workout.end_time || null,
      workoutDescription: workout.description || null,
      legLoad: { ...leg, label: cls?.label || null, z2Hours: cls?.z2Hours ?? null, freeHours: cls?.freeHours ?? null },
      muscleRegions: engine.workoutMuscleRegionVolume(workout, templatesById),
      muscleVolume: computeWorkoutMuscleVolume(workout, templatesById),
      coach: await workoutCoachFor(user, workout, templatesById),
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Coachkaart: vergelijking met de vorige keer dezelfde routine, weekvolume per
// spiergroep, volgende krachtsessie en één advies, allemaal uit de engine.
async function workoutCoachFor(user, workout, templatesById) {
  try {
    const all = await getHevyWorkouts(user.id);
    return engine.workoutCoachContext(workout, all, templatesById, { weekPlan: user.week_plan || {} });
  } catch (e) { console.warn('coachcontext workout:', e.message); return null; }
}

// Feiten voor de AI-duiding. Alleen wat niet al in de kerncijfers staat.
function workoutCoachLines(workout, coach) {
  const lines = [`Routine: ${workout.title || workout.name || 'Onbekend'}`];
  if (!coach) return lines;
  if (coach.previous) {
    lines.push(`Vorige keer dezelfde routine: ${coach.previous.date}.`);
    for (const e of coach.exercises) {
      if (e.status === 'nieuw') { lines.push(`- ${e.name}: niet in de vorige sessie van deze routine.`); continue; }
      lines.push(`- ${e.name}: e1RM ${e.status}${e.withinNoise ? ' (binnen meetruis van 4,2%)' : ''}${e.pr ? ', persoonlijk record' : ''}${e.stalled ? `, ${e.sameTopSet} sessies op rij dezelfde topset` : ''}.`);
    }
  } else lines.push('Eerste keer deze routine, geen vergelijking.');
  if (coach.week) {
    const hit = coach.week.regions.filter(r => r.sessionSets > 0);
    lines.push(`Weekvolume tot en met deze sessie, richtwaarde ${coach.week.target} werksets per spiergroep: ` +
      hit.map(r => `${r.label} ${r.remaining > 0 ? 'onder de richtwaarde' : 'richtwaarde gehaald'}`).join(', ') + '.');
    const open = coach.week.regions.filter(r => r.sessionSets === 0 && r.sets < coach.week.target).map(r => r.label);
    if (open.length) lines.push(`Deze week nog onder de richtwaarde en niet getraind in deze sessie: ${open.join(', ')}.`);
  }
  if (coach.nextStrength) {
    lines.push(`Volgende geplande krachtsessie: ${coach.nextStrength.title} op ${coach.nextStrength.date}, ${coach.nextStrength.hoursAfter} uur later${coach.nextStrength.sameRoutine ? ', dezelfde routine' : ''}.`);
  }
  if (coach.advice) {
    const a = coach.advice;
    lines.push(`Advies volgende keer (vast, staat al op de kaart): ${a.exercise}, ${a.kind === 'load' ? 'gewicht omhoog' : 'één herhaling meer op de topset'}${a.reason === 'stilstand' ? ' om stilstand te doorbreken' : ''}.`);
  }
  if (coach.allRpe10) lines.push('Alle werksets zijn gelogd als RPE 10. Het is niet bekend of dat echt falen was of "zwaar".');
  return lines;
}

app.post('/api/hevy/workout/:hevyId/analyse', async (req, res) => {
  try {
    if (!process.env.ANTHROPIC_API_KEY) return res.status(400).json({ error: 'Anthropic API key niet ingesteld' });
    const { hevyId } = req.params;
    const user = await getDefaultUser();

    const cacheKey = 'workout_v2_' + hevyId;
    const cached   = user.ai_insights?.[cacheKey];
    if (cached?.ts && (Date.now() - cached.ts) < 7 * 24 * 60 * 60 * 1000) {
      return res.json({ text: cached.text });
    }

    const { rows } = await query(
      'SELECT raw FROM hevy_workouts WHERE user_id = $1 AND hevy_id = $2',
      [user.id, hevyId]
    );
    if (!rows.length) return res.status(404).json({ error: 'Workout niet gevonden' });
    const workout = rows[0].raw;

    const templatesById = await getExerciseTemplates(user.id);
    const coach = await workoutCoachFor(user, workout, templatesById);
    const lines = workoutCoachLines(workout, coach);

    const aiResp = await axios.post('https://api.anthropic.com/v1/messages', {
      model: ANTHROPIC_MODEL, ...ANTHROPIC_THINKING, max_tokens: 250,
      system: 'Je bent een persoonlijke krachttrainingscoach voor een fietser die ook krachttraint. Onder je tekst staan al de kerncijfers (duur, werksets, volume, gemiddelde RPE, beenbelasting), de sets per oefening, de e1RM per oefening, de werksets per spiergroep en het advies voor de volgende keer. Herhaal die niet en noem geen getallen. Schrijf maximaal 2 korte zinnen duiding: wat betekent deze sessie, gezien de vergelijking met de vorige keer dezelfde routine, het weekvolume en de volgende geplande sessie. Een e1RM-verschil binnen meetruis is geen vooruitgang of achteruitgang. Oordeel niet over RPE 10 als feit. Platte tekst: geen markdown, geen opsommingen, geen gedachtestreepjes.',
      messages: [{ role: 'user', content: lines.join('\n') }]
    }, { headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' } });

    const responseText = anthropicText(aiResp.data);
    const freshUser = await getDefaultUser();
    const updatedInsights = { ...(freshUser.ai_insights || {}) };
    updatedInsights[cacheKey] = { text: responseText, ts: Date.now() };
    await saveUserFields(freshUser.id, { ai_insights: updatedInsights });

    res.json({ text: responseText });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Slaap ─────────────────────────────────────────────────────────────────────

app.post('/api/sleep', async (req, res) => {
  try {
    const { date, hours, quality } = req.body || {};
    if (!date || typeof hours !== 'number' || isNaN(hours)) return res.status(400).json({ error: 'date en hours vereist' });
    const user = await getDefaultUser();
    await upsertSleep(user.id, date, { hours, quality, source: 'manual' });
    res.json({ ok: true });
  } catch(err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/sleep/today', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const sleep = await getSleep(user.id);
    const today = new Date().toISOString().split('T')[0];
    res.json(sleep[today] || null);
  } catch(err) { res.status(500).json({ error: err.message }); }
});

// Handmatige dagtotalen (POST /api/nutrition) en de screenshot-parser zijn weg
// (M7): voedingswaarden komen alleen uit voedingsregels, product maal hoeveelheid.

// ── Gedeelde gewicht CSV-parser (Garmin Connect NL + platte formaten) ─────────

const _NL_EN_MONTHS = {
  januari:1, jan:1, january:1,
  februari:2, feb:2, february:2,
  maart:3, mrt:3, march:3, mar:3,
  april:4, apr:4,
  mei:5, may:5,
  juni:6, jun:6, june:6,
  juli:7, jul:7, july:7,
  augustus:8, aug:8, august:8,
  september:9, sep:9,
  oktober:10, okt:10, october:10, oct:10,
  november:11, nov:11,
  december:12, dec:12
};

function parseWeightCsv(buffer) {
  const raw = buffer.toString('utf8').replace(/^﻿/, ''); // strip UTF-8 BOM
  const allLines = raw.split(/\r?\n/);
  const nonEmpty = allLines.filter(l => l.trim());
  if (nonEmpty.length < 2) return { error: 'Bestand is leeg of bevat te weinig regels' };

  const firstLine = nonEmpty[0];
  const delim = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const headerCols = firstLine.split(delim).map(h => h.replace(/"/g, '').trim().toLowerCase());

  const weightIdx = headerCols.findIndex(h =>
    h === 'weight' || h === 'gewicht' || h === 'weight (kg)' || h === 'weight (lbs)' || h === 'gewicht (kg)' ||
    (h.includes('weight') && !h.includes('body') && !h.includes('bone') && !h.includes('muscle'))
  );
  if (weightIdx === -1) return { error: `Gewichtskolom niet gevonden. Kolommen: ${headerCols.join(', ')}` };

  // Date column for flat-format support (may be absent in Garmin multi-row format)
  const dateIdx = headerCols.findIndex(h =>
    h.includes('date') || h === 'datum' || h.includes('time') || h.includes('tijd')
  );

  function parseMonthName(str) {
    const m = str.trim().match(/^(\d{1,2})\s+([a-zA-ZÀ-ÿ]+)\.?\s+(\d{4})$/);
    if (!m) return null;
    const monthNum = _NL_EN_MONTHS[m[2].toLowerCase()];
    if (!monthNum) return null;
    return `${m[3]}-${String(monthNum).padStart(2,'0')}-${m[1].padStart(2,'0')}`;
  }

  function parseDateStr(raw) {
    const s = raw.replace(/"/g, '').trim();
    const byMonth = parseMonthName(s);
    if (byMonth) return byMonth;
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
    const eu = s.match(/^(\d{2})-(\d{2})-(\d{4})/);
    if (eu) return `${eu[3]}-${eu[2]}-${eu[1]}`;
    const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (us) return `${us[3]}-${us[1].padStart(2,'0')}-${us[2].padStart(2,'0')}`;
    const p = new Date(s);
    if (!isNaN(p.getTime()) && s.length >= 8) return p.toISOString().split('T')[0];
    return null;
  }

  function parseWeightVal(raw) {
    if (!raw || raw.trim() === '' || raw.trim() === '--') return null;
    const cleaned = raw.trim().replace(/\s*(kg|lbs)\s*$/i, '').replace(',', '.').trim();
    const w = parseFloat(cleaned);
    return (isNaN(w) || w <= 0) ? null : w;
  }

  function isTimeCell(cell) {
    return /^\d{1,2}:\d{2}(:\d{2})?$/.test(cell.trim());
  }

  const entries = [];
  const weightSamples = [];
  let currentDate = null;
  let dateRowsFound = 0, measureRowsFound = 0, invalidMeasures = 0;

  for (let i = 0; i < allLines.length; i++) {
    const line = allLines[i];
    if (!line.trim()) continue;
    // Skip header row
    if (i === 0 || line.split(delim).map(c => c.replace(/"/g,'').trim().toLowerCase()).join(',') === headerCols.join(',')) continue;

    const cols = line.split(delim).map(c => c.replace(/"/g, '').trim());
    const firstCell = cols[0];

    // 1. Date row: first cell matches Dutch/English month name or numeric date
    const byMonthDate = parseMonthName(firstCell);
    const isNumericDateRow = !byMonthDate && (
      /^\d{4}-\d{2}-\d{2}$/.test(firstCell) ||
      /^\d{2}-\d{2}-\d{4}$/.test(firstCell) ||
      /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(firstCell)
    );

    if (byMonthDate || isNumericDateRow) {
      const parsed = byMonthDate || parseDateStr(firstCell);
      if (parsed) {
        currentDate = parsed;
        dateRowsFound++;
        // Flat row: same line also has a weight (e.g. standard flat CSV)
        if (weightIdx < cols.length) {
          const w = parseWeightVal(cols[weightIdx]);
          if (w !== null && w > 1 && w < 700) {
            entries.push({ date: currentDate, weight: w });
            weightSamples.push(w);
            measureRowsFound++;
          }
        }
      }
      continue;
    }

    // 2. Timestamp row: first cell is HH:MM — use currentDate context
    if (isTimeCell(firstCell)) {
      if (!currentDate) continue;
      measureRowsFound++;
      if (weightIdx < cols.length) {
        const w = parseWeightVal(cols[weightIdx]);
        if (w !== null && w > 1 && w < 700) {
          entries.push({ date: currentDate, weight: w });
          weightSamples.push(w);
        } else { invalidMeasures++; }
      } else { invalidMeasures++; }
      continue;
    }

    // 3. Flat format: row with date in dedicated dateIdx column
    if (dateIdx !== -1 && dateIdx < cols.length) {
      const parsed = parseDateStr(cols[dateIdx]);
      if (parsed && weightIdx < cols.length) {
        const w = parseWeightVal(cols[weightIdx]);
        if (w !== null && w > 1 && w < 700) {
          entries.push({ date: parsed, weight: w });
          weightSamples.push(w);
          measureRowsFound++;
        }
      }
    }
  }

  let isLbs = false;
  if (weightSamples.length > 0) {
    const sorted = [...weightSamples].sort((a, b) => a - b);
    isLbs = sorted[Math.floor(sorted.length / 2)] > 150;
  }

  return { entries, isLbs, dateRowsFound, measureRowsFound, invalidMeasures, weightColName: headerCols[weightIdx] };
}

function weightImportErrorMsg(parsed) {
  const { dateRowsFound, measureRowsFound, invalidMeasures, weightColName } = parsed;
  if (dateRowsFound > 0 && measureRowsFound === 0)
    return `Wel ${dateRowsFound} datumregel(s) gevonden maar geen geldige gewichtswaarden in kolom '${weightColName}'.`;
  if (dateRowsFound === 0 && measureRowsFound === 0)
    return `Geen datum- of meetrijen herkend — controleer het bestandsformaat.`;
  return `${measureRowsFound} meetregel(s) verwerkt maar alle waarden ongeldig (${invalidMeasures} ontbrekend/onleesbaar).`;
}

app.post('/api/weight/import', upload.single('csvfile'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Geen bestand ontvangen' });

    const parsed = parseWeightCsv(req.file.buffer);
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    const { entries, isLbs } = parsed;
    const imported = {};
    for (const { date, weight } of entries) {
      const w = isLbs ? Math.round(weight * 0.453592 * 10) / 10 : Math.round(weight * 10) / 10;
      if (!imported[date]) imported[date] = String(w);
    }

    const count = Object.keys(imported).length;
    if (count === 0) return res.status(400).json({ error: `Geen geldige metingen gevonden. ${weightImportErrorMsg(parsed)}` });

    const user = await getDefaultUser();
    const existing = await getWeightMap(user.id);
    for (const [date, wStr] of Object.entries(imported)) {
      if (existing[date] != null) continue; // bestaande invoer wint, niet overschrijven
      await upsertWeight(user.id, date, parseFloat(wStr), 'import');
    }

    const sorted = Object.keys(imported).sort();
    const skipped = parsed.measureRowsFound - count;
    const totalAfter = Object.keys({ ...existing, ...imported }).length;
    res.json({ imported: count, skipped: Math.max(0, skipped), total: totalAfter, oldest: sorted[0], newest: sorted[sorted.length - 1], unit: isLbs ? 'lbs omgezet naar kg' : 'kg' });
  } catch (err) { res.status(500).json({ error: 'Import mislukt: ' + err.message }); }
});

// ── Coach-tab (M6): bewaard weekrapport met vingerafdruk ────────────────────
// De engine levert alle cijfers; de AI schrijft alleen de tekst. Het rapport
// wordt bewaard in users.ai_insights.coach_report en pas opnieuw gemaakt als de
// vingerafdruk (coachReport.coachFingerprint) verandert of als Pieter een
// notitie meegeeft.
async function loadCoachContext() {
  const user = await getDefaultUser();
  const userId = user.id;
  const [activities, hevyWorkouts, weight, nutrition, sleep, templatesById, goalEvents] = await Promise.all([
    getActivitiesLite(userId), getHevyWorkouts(userId), getWeightMap(userId), getNutrition(userId), getSleep(userId),
    getExerciseTemplates(userId), getGoalEvents(userId),
  ]);
  const settings = user.settings || {};
  const weekPlan = user.week_plan || {};
  const data = {
    activityCache: { lastSync: null, activities }, hevyWorkouts, weight, nutrition, sleep, weekPlan, settings,
    calibration: user.calibration || { factor: 1.0, count: 0, reliable: false }, cpModel: user.cp_model || null,
    goals: user.goals || {}, patterns: user.patterns || [], weekAvailability: user.week_availability || {},
    goalEvents,
  };
  const state = engine.computeFullState(activities, hevyWorkouts, weight || {}, nutrition || {}, weekPlan, settings, data);
  const { monday, sunday, today } = getISOWeekBounds();
  const lastActivity = activities.reduce((m, a) => (!m || String(a.start_date) > String(m.start_date) ? a : m), null);
  const lastHevyDate = (hevyWorkouts || []).map(w => String(w.start_time || '').slice(0, 10)).sort().pop() || '';
  const fp = coachReport.coachFingerprint({
    state, mondayISO: monday, todayISO: today, sundayISO: sunday, weekPlan,
    lastActivity: lastActivity ? { id: lastActivity.id, type: lastActivity.type, start_date: lastActivity.start_date } : null,
    lastHevyDate, alerts: settings.alerts,
  });
  return { user, activities, hevyWorkouts, templatesById, goalEvents, weight, nutrition, settings, weekPlan, state, monday, sunday, today, lastActivity, fp };
}

function buildCoachPrompt(ctx, note, athlete) {
  const { user, activities, hevyWorkouts, settings, weekPlan, state, today } = ctx;
  const goals = user.goals || {}, patterns = user.patterns || [];
  const calibration = user.calibration || { factor: 1.0, count: 0, reliable: false };
  const literature = user.literature || [];
  const ninetyAgo = new Date(); ninetyAgo.setDate(ninetyAgo.getDate() - 90);
  const recent90 = activities
    .filter(a => new Date(a.start_date) >= ninetyAgo)
    .map(a => {
      const date = a.start_date?.split('T')[0] || '';
      const inUnreliable = engine.isUnreliablePower(date, settings);
      const ftp = engine.ftpForDate(activities, settings, date);
      const hrMax = settings.hrMax || 197;
      const zone = engine.activityZoneClassification({ ...a, _unreliablePower: inUnreliable }, ftp, hrMax, settings);
      const actEtl = engine.computeETLForActivity({ ...a, _unreliablePower: inUnreliable }, settings).etl;
      return {
        datum: date, type: a.type, naam: a.name,
        afstand_km: a.distance ? +(a.distance / 1000).toFixed(1) : null,
        duur_min: a.moving_time ? Math.round(a.moving_time / 60) : null,
        hoogtemeters: a.total_elevation_gain || null,
        watt: a.average_watts ? (inUnreliable ? 'ONBETROUWBAAR' : Math.round(a.average_watts)) : null,
        NP: a.weighted_average_watts && !inUnreliable ? Math.round(a.weighted_average_watts) : null,
        hr: a.average_heartrate ? Math.round(a.average_heartrate) : null,
        zone: zone.zone, IF: zone.IF || null,
        etl: actEtl ? Math.round(actEtl) : null
      };
    });
  const weekPlanFormatted = Object.entries(weekPlan || {}).sort()
    .filter(([datum]) => datum >= ctx.monday && datum <= ctx.sunday)
    .map(([datum, sessies]) => ({
      datum, dag: new Date(datum + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'long' }),
      sessies, adaptive: state.adaptivePlan[datum] || sessies
    }));
  const wLast90 = Object.entries(ctx.weight || {}).sort().reverse().slice(0, 90).map(([d, v]) => ({ datum: d, gewicht: parseFloat(v) }));
  let weightTrend4w = null;
  if (wLast90.length >= 28) {
    const recent = wLast90.slice(0, 7).reduce((s, w) => s + w.gewicht, 0) / 7;
    const old = wLast90.slice(21, 28).reduce((s, w) => s + w.gewicht, 0) / 7;
    weightTrend4w = +((recent - old) / 4).toFixed(2);
  }
  const ns = state.nutritionSummary || {};
  const em = state.enduranceMetrics, sm = state.strengthMetrics;
  const targetWtLoss = settings.targetWeightLossPerWeek || 0.7;
  const dist = coachReport.distributionOverWeeks(state.zoneBreakdown, engine.classifyTrainingModel, 8);
  const literatureContext = literature.length ? literature.map(l => `--- ${l.title} ---\n${l.content}`).join('\n\n') : 'Geen literatuur toegevoegd door gebruiker.';
  const titles = coachReport.SECTION_TITLES;

  return `Je bent een sport- en voedingswetenschappelijk onderlegde coach. Je werkt met een geïntegreerd datasysteem. Een deterministische rekenmodule heeft alle metrics reeds berekend. Schat deze waarden NIET zelf opnieuw en verzin geen getallen — gebruik ze direct als feiten.

Redeneer altijd: OBSERVATIE → MECHANISME → IMPACT → ACTIE.

WETENSCHAPPELIJK KADER
Banister-impulsresponsmodel: TSB = CTL − ATL. ACWR optimaal 0,8–1,3 (Gabbett 2016); >1,5 verhoogt blessurerisico. Monotony >2,0 = onvoldoende variatie (Foster 1998). Polarized model (Seiler 2010): ~80% laag, <5% mid, 15-20% hoog; grey zone geeft vermoeidheid zonder proportionele adaptatie. Concurrent training: AMPK remt mTORC1; duurvolume is sterkere moderator dan intensiteit (Wilson 2012); kracht vóór duur, ≥6u herstel. Cut: eiwit 2,3–3,1 g/kg (Helms 2014), max ${targetWtLoss} kg/week, energy availability >30 kcal/kg LBM.

DOOR GEBRUIKER AANGELEVERDE LITERATUUR
${literatureContext}

ATLETENPROFIEL
${athlete?.firstname || 'Pieter'} ${athlete?.lastname || ''} | 23 jaar | 188cm | huidig: ${state.currentWeight ?? 'onbekend'}kg | doel: ${goals?.weightTarget || 'geen'}kg
Achtergrond: ex-competitief wielrenner (FTP-piek 373W/70kg = 5,33 W/kg). PPL gym ~1 jaar. Actieve cut. Gewichtsverlies doel: ${targetWtLoss} kg/week.
DOELEN: ${JSON.stringify(goals)}
VASTE SESSIES: ${describeFixedSessions(patterns) || 'geen'}

BEREKENDE METRICS — DUURTRAINING (ATL/CTL/TSB exclusief kracht)
• ETL duur 7 dagen: ${em.weeklyLoad} | ATL ${em.atl} | CTL ${em.ctl} | TSB ${em.tsb} | ACWR ${em.acwr} (${coachReport.acwrStatus(em.acwr, settings.alerts) || 'onbekend'}) | Monotony ${em.monotony} | Strain ${em.strain}
• Readiness ${state.readiness.total}/100 (${state.readiness.interpretation}); verdeling TSB ${state.readiness.breakdown.tsb}/35 · ACWR ${state.readiness.breakdown.acwr}/20 · Monotony ${state.readiness.breakdown.monotony}/15 · Load slope ${state.readiness.breakdown.loadSlope}/10 · Voeding ${state.readiness.breakdown.nutrition}/10 · Krachtherstel ${state.readiness.breakdown.strengthFatigue}/10
• ETL-kalibratie: factor ${calibration.factor} op ${calibration.count} ritten
• Overreaching: ${state.overreaching.level}${state.overreaching.flags.length ? ' — ' + state.overreaching.flags.join(' | ') : ''}
• Plateaus: ${state.plateaus.length ? state.plateaus.map(p => `${p.domain}${p.exercise ? ' (' + p.exercise + ')' : ''}: ${p.detail}`).join(' | ') : 'geen'}
• Rolling FTP: ${state.ftpInfo ? state.ftpInfo.ftp + 'W (' + state.ftpInfo.method + ')' : 'onvoldoende data'}
• Persoonlijk optimum TSB: ${state.personalModel.optimalTSB.min} tot ${state.personalModel.optimalTSB.max}${state.personalModel.note ? ' (' + state.personalModel.note + ')' : ''}
• Intensiteitsverdeling 8 weken: ${dist ? `${dist.lowPct}% laag / ${dist.midPct}% mid / ${dist.highPct}% hoog — ${dist.model}` : 'onvoldoende data'}

BEREKENDE METRICS — KRACHT (apart beoordeeld)
${sm ? `Volume load week tot nu (ma t/m ${sm.weekToDate?.through}) ${sm.weeklyLoad}, dezelfde dagen van de 3 vorige weken gem. ${sm.avgSameDays3w} (${sm.trend}); volle vorige weken gem. ${sm.avgWeeklyLoad4w}, alleen als context, de lopende week is niet af; dagen sinds laatste sessie ${sm.daysSinceLastSession}
${Object.entries(sm.muscleGroups).map(([g, v]) => `  ${g}: ${v.weeklyLoad} load · trend ${v.trend} · ${v.daysSinceLastSession === 999 ? 'geen data' : v.daysSinceLastSession + 'd geleden'}`).join('\n')}
e1RM (Epley): ${sm.e1RMTrends.slice(0, 8).map(e => { const s = e.sessions; return `${e.exercise} ${s[0].e1rm}→${s[s.length - 1].e1rm} kg`; }).join('; ') || 'onvoldoende data'}` : 'Geen Hevy-data.'}

DETAIL
Activiteiten 90 dagen: ${JSON.stringify(recent90)}
Hevy recent: ${JSON.stringify((hevyWorkouts || []).slice().sort((a, b) => String(b.start_time).localeCompare(String(a.start_time))).slice(0, 5).map(w => ({ datum: w.start_time?.split('T')[0], naam: w.title || w.name, oefeningen: (w.exercises || []).map(e => ({ naam: e.title, sets: (e.sets || []).map(s => ({ reps: s.reps, kg: s.weight_kg, rpe: s.rpe })) })) })))}
Voeding 7 dagen (engine): ${ns.daysLogged ? `${ns.avgKcal} kcal/dag · ${ns.avgProtein} g eiwit (${ns.proteinPerKg ?? '–'} g/kg) · ${ns.daysLogged} dagen gelogd` : 'geen data'}
Gewichtstrend 4 weken: ${weightTrend4w !== null ? weightTrend4w + ' kg/week' : 'onvoldoende data'} (doel ${targetWtLoss} kg/week)
Geplande week (met engine-aanpassingen): ${weekPlanFormatted.length ? JSON.stringify(weekPlanFormatted) : 'geen week gepland'}
Notitie van de atleet: ${note || 'geen'}
Vandaag: ${today}

OPDRACHT
Schrijf het weekrapport als ÉÉN JSON-object, zonder tekst eromheen:
{"prioriteit": "...", "secties": [{"titel": "...", "samenvatting": "...", "tekst": "...", "actie": "..."}]}
- prioriteit: de ene absolute weekprioriteit, één zin van maximaal 10 woorden.
- secties: precies zes, in deze volgorde en met deze titels: ${titles.map(t => '"' + t + '"').join(', ')}.
- samenvatting: één korte zin die zonder de rest leesbaar is.
- tekst: twee of drie korte alinea's (gescheiden door een lege regel), Nederlands, mechanistisch en concreet. Maximaal ~90 woorden per sectie.
- actie: één concrete handeling, of een lege string als er niets te doen is.
- Herhaal TSB, ACWR, de weekbelasting en de intensiteitsverdeling NIET als getal: die staan al in tegels naast je tekst. Beschrijf ze in woorden (bijv. "onder je optimum").
- Andere getallen die je letterlijk uit de berekende metrics overneemt zet je tussen [[ en ]], bijv. [[2,1 g/kg]]. Verzin nooit een getal.
- ATL/CTL/TSB gaan alleen over duurtraining; kracht beoordeel je apart.`;
}

app.get('/api/coach', async (req, res) => {
  try {
    const ctx = await loadCoachContext();
    const { state, settings, monday, sunday, today, fp, user } = ctx;
    const em = state.enduranceMetrics || {};
    const saved = user.ai_insights?.coach_report || null;
    const fresh = !!(saved && saved.key === fp.key && saved.report);
    res.json({
      today, monday, sunday,
      load: weeklyLoadTotals(state.enduranceDailyETL, monday, today, 8),
      tsbSeries: coachReport.tsbSeries(em.history, today, 56),
      tsb: em.tsb ?? null, acwr: em.acwr ?? null,
      acwrStatus: coachReport.acwrStatus(em.acwr, settings.alerts),
      acwrBand: { warn: settings.alerts?.acwrWarn ?? 1.3, crit: settings.alerts?.acwrCrit ?? 1.5 },
      optimalTSB: state.personalModel?.optimalTSB || { min: -10, max: 5 },
      optimalIsDefault: !!state.personalModel?.note,
      distribution: coachReport.distributionOverWeeks(state.zoneBreakdown, engine.classifyTrainingModel, 8),
      overreaching: state.overreaching || { level: 'none', flags: [] },
      plateaus: state.plateaus || [],
      adjustments: coachReport.weekAdjustments(state.adaptivePlan, today, sunday),
      sources: {
        activities90: ctx.activities.filter(a => Date.parse(a.start_date) >= Date.now() - 90 * 86400000).length,
        hevyRecent: Math.min(5, (ctx.hevyWorkouts || []).length),
        nutritionDays: state.nutritionSummary?.daysLogged ?? 0,
        literature: (user.literature || []).length,
      },
      hasApiKey: !!process.env.ANTHROPIC_API_KEY,
      report: saved?.report || null,
      reportTs: saved?.ts || null,
      reportReason: saved?.reason || null,
      fresh,
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/coach/report', async (req, res) => {
  try {
    if (!process.env.ANTHROPIC_API_KEY) return res.status(400).json({ error: 'Anthropic API key niet ingesteld' });
    const note = String(req.body?.note || '').trim().slice(0, 1000);
    const ctx = await loadCoachContext();
    const saved = ctx.user.ai_insights?.coach_report || null;
    if (!note && saved && saved.key === ctx.fp.key && saved.report) {
      return res.json({ report: saved.report, reportTs: saved.ts, reportReason: saved.reason, fresh: true, cached: true });
    }
    const prompt = buildCoachPrompt(ctx, note, req.body?.athlete);
    const resp = await axios.post('https://api.anthropic.com/v1/messages', {
      model: ANTHROPIC_MODEL, ...ANTHROPIC_THINKING, max_tokens: 3500,
      messages: [{ role: 'user', content: prompt }]
    }, { headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' } });
    const report = coachReport.parseCoachReport(anthropicText(resp.data));
    if (!report) return res.status(502).json({ error: 'De coach gaf geen leesbaar rapport terug. Probeer het opnieuw.' });
    const reason = note ? 'met je notitie' : coachReport.refreshReason(saved?.parts || null, ctx.fp.parts,
      ctx.lastActivity ? { type: ctx.lastActivity.type, start_date: ctx.lastActivity.start_date } : null);
    const entry = { key: ctx.fp.key, parts: ctx.fp.parts, report, reason, note: note || null, ts: Date.now() };
    const freshUser = await getDefaultUser();
    await saveUserFields(freshUser.id, { ai_insights: { ...(freshUser.ai_insights || {}), coach_report: entry } });
    res.json({ report, reportTs: entry.ts, reportReason: reason, fresh: true, cached: false });
  } catch (err) {
    console.error('coach report error:', err.response?.data || err.message);
    res.status(500).json({ error: 'Rapport maken mislukt: ' + (err.response?.data?.error?.message || err.message) });
  }
});

// ── Coachgesprek (M6b) ───────────────────────────────────────────────────────
// Een gesprek onder het weekrapport. De coach krijgt de engine-staat als
// context, optioneel een activiteit als onderwerp, en kan via één tool een
// schemawijziging voorstellen uit een vaste actielijst (coachChat.PROPOSAL_TOOL).
// De server valideert dat voorstel tegen het weekplan; toepassen is M6c.

// Berekende feiten van één activiteit, uit de engine (geen AI-schatting).
function coachActivityFacts(a, activities, settings, aiInsights) {
  const date = String(a.start_date || '').slice(0, 10);
  const unreliable = engine.isUnreliablePower(date, settings);
  const ftp = engine.ftpForDate(activities, settings, date);
  const zone = engine.activityZoneClassification({ ...a, _unreliablePower: unreliable }, ftp, settings.hrMax || 197, settings);
  const etl = engine.computeETLForActivity({ ...a, _unreliablePower: unreliable }, settings).etl;
  const facts = {
    datum: date, type: a.type, naam: a.name || null,
    afstand_km: a.distance ? +(a.distance / 1000).toFixed(1) : null,
    duur_min: a.moving_time ? Math.round(a.moving_time / 60) : null,
    hoogtemeters: a.total_elevation_gain || null,
    gem_watt: a.average_watts && !unreliable ? Math.round(a.average_watts) : null,
    NP: a.weighted_average_watts && !unreliable ? Math.round(a.weighted_average_watts) : null,
    vermogen_betrouwbaar: !unreliable,
    gem_hr: a.average_heartrate ? Math.round(a.average_heartrate) : null,
    max_hr: a.max_heartrate ? Math.round(a.max_heartrate) : null,
    zone: zone.zone || null, IF: zone.IF || null, ftp_op_die_dag: ftp || null,
    belasting_etl: etl ? Math.round(etl) : null,
  };
  const analysis = aiInsights?.['activity_v9_' + a.id];
  return { facts, analysis: analysis?.text || null };
}

function buildCoachChatSystem(ctx, topic, topicFacts, athlete) {
  const { user, settings, weekPlan, state, today } = ctx;
  const em = state.enduranceMetrics || {}, sm = state.strengthMetrics;
  const goals = user.goals || {};
  const ns = state.nutritionSummary || {};
  const dist = coachReport.distributionOverWeeks(state.zoneBreakdown, engine.classifyTrainingModel, 8);
  const adj = coachReport.weekAdjustments(state.adaptivePlan, today, ctx.sunday);
  const end = addDaysISO(today, coachChat.HORIZON_DAYS);
  const ceilings = engine.cyclingCeilingsForPlan(weekPlan, { hevyWorkouts: ctx.hevyWorkouts || [], templatesById: ctx.templatesById || {},
    goalEvents: ctx.goalEvents || [], dates: Object.keys(weekPlan).filter(d => d >= today && d <= end).sort() });
  const ceilingTxt = Object.entries(ceilings).filter(([, c]) => c.maxZone < 5).map(([d, c]) => `${d}: max Z${c.maxZone} (${c.label})`).join(', ');
  const report = user.ai_insights?.coach_report?.report;
  const opt = state.personalModel?.optimalTSB || { min: -10, max: 5 };
  const dn = new Date(today + 'T12:00:00Z').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

  return `Je bent de vaste personal trainer van ${athlete?.firstname || 'Pieter'}, een time-crunched hybride atleet (fietsen, hardlopen, kracht) in een cut. Je kent de atleet en de data. Je schrijft zoals een goede trainer in een berichtje: warm maar direct, in je-vorm, Nederlands.

HOE JE ANTWOORDT
- Kort: twee tot vijf zinnen. Begin met het antwoord of je oordeel, daarna in één zin het waarom (mechanisme). Geen opsommingen, kopjes, markdown of emoji.
- Gebruik alleen getallen uit de context hieronder; zet ze tussen [[ en ]], bijv. [[TSB −14]]. Reken of schat niets zelf (geen TSS, watt, zones, CTL). Staat iets niet in de context, zeg dat eerlijk.
- Mis je subjectieve informatie die je antwoord verandert (hoe voelden de benen, slaap, pijn, tijd), stel dan precies één gerichte vraag terug in plaats van te gokken.
- Meldt de atleet pijn of een blessure: neem het serieus, vraag waar en hoe erg, en verwijs bij scherpe of aanhoudende pijn naar een fysiotherapeut of arts.
- Raakt de vraag of situatie het schema (minder tijd, moe, ziek, pijn, een sessie zwaarder of lichter), stel dan een concrete wijziging voor met de tool ${coachChat.PROPOSAL_TOOL.name} en zeg in je tekst kort wat je voorstelt; de atleet beslist zelf met Toepassen of Niet doen. Doe niet alsof iets al is aangepast.
- Kies alleen uit de acties van de tool: verplaatsen, inkorten, intensiteit_verlagen, schrappen, beschikbaarheid. Verwijs naar sessies met datum en het nummer tussen [ ] uit het weekplan. Plan niets zwaarders dan het fietsplafond na een beendag en zet kracht vóór duur op dezelfde dag.
- ATL, CTL en TSB gaan alleen over duurtraining; kracht beoordeel je apart.
- Begint een bericht met [Citaat uit ...], dan reageert de atleet op die tekst uit de app. Ga in op wat de atleet erover vraagt. Getallen in het citaat komen uit de engine of het rapport: neem ze over zoals ze er staan en reken ze niet opnieuw uit.

WETENSCHAPPELIJK KADER (canon: docs/PeakForm_Trainingstheorie.md)
Banister: TSB = CTL − ATL. ACWR optimaal 0,8–1,3 (Gabbett 2016), boven 1,5 verhoogd blessurerisico. Monotony boven 2,0 = te weinig variatie (Foster 1998). Gepolariseerd ~80% laag (Seiler 2010). Concurrent training: duurvolume is de sterkste interferentiebron (Wilson 2012), kracht vóór duur met minimaal 6 uur herstel. Cut: eiwit 2,3–3,1 g/kg (Helms 2014).

VANDAAG: ${dn} (${today})

BEREKEND DOOR DE ENGINE
- Readiness ${state.readiness?.total ?? '–'}/100 (${state.readiness?.interpretation || '–'})
- Duur: ATL ${em.atl ?? '–'} · CTL ${em.ctl ?? '–'} · TSB ${em.tsb ?? '–'} (persoonlijk optimum ${opt.min} tot ${opt.max}) · ACWR ${em.acwr ?? '–'} (${coachReport.acwrStatus(em.acwr, settings.alerts) || 'onbekend'}) · monotony ${em.monotony ?? '–'} · ETL 7 dagen ${em.weeklyLoad ?? '–'}
- Overreaching: ${state.overreaching?.level || 'none'}${state.overreaching?.flags?.length ? ' (' + state.overreaching.flags.join('; ') + ')' : ''}
- Plateaus: ${(state.plateaus || []).length ? state.plateaus.map(p => p.domain + (p.exercise ? ' ' + p.exercise : '') + ': ' + p.detail).join('; ') : 'geen'}
- Verdeling 8 weken: ${dist ? `${dist.lowPct}% laag / ${dist.midPct}% midden / ${dist.highPct}% hoog (${dist.model})` : 'onvoldoende data'}
- Rolling FTP: ${state.ftpInfo ? state.ftpInfo.ftp + ' W' : 'onbekend'}
- Kracht: ${sm ? `volume load week tot nu (ma t/m ${sm.weekToDate?.through}) ${sm.weeklyLoad} tegenover gem. ${sm.avgSameDays3w} op dezelfde dagen van de 3 vorige weken (${sm.trend}); vergelijk de lopende week nooit met volle weken. ${sm.daysSinceLastSession} dagen sinds laatste sessie` : 'geen Hevy-data'}
- Voeding 7 dagen: ${ns.daysLogged ? `${ns.avgKcal} kcal/dag, ${ns.avgProtein} g eiwit (${ns.proteinPerKg ?? '–'} g/kg), ${ns.daysLogged} dagen gelogd` : 'niet gelogd'}
- Gewicht: ${state.currentWeight ?? 'onbekend'} kg, doel ${goals.weightTarget || 'geen'}
- Doel: ${goals.primary || 'geen'}${goals.timeline ? ' (' + goals.timeline + ')' : ''}

WEEKPLAN (vandaag t/m ${end}, sessienummers tussen [ ])
${coachChat.planForPrompt(weekPlan, today) || 'Geen sessies gepland.'}
Fietsplafond na beendag (engine): ${ceilingTxt || 'geen beperking'}
Aanpassingen van de engine deze week: ${adj.length ? adj.map(a => `${a.date} ${a.title || a.type}: ${a.suggestion}`).join('; ') : 'geen'}

WEEKRAPPORT DAT DE ATLEET AL HEEFT GELEZEN
${report ? report.prioriteit + '\n' + report.secties.map(x => x.titel + ': ' + x.samenvatting).join('\n') : 'Nog geen rapport.'}
${topic ? `
ONDERWERP VAN HET GESPREK: ${topic.label}
Berekende waarden van deze activiteit: ${JSON.stringify(topicFacts?.facts || {})}
${topicFacts?.analysis ? 'Eerdere korte analyse op de activiteitpagina: ' + topicFacts.analysis : ''}
Begin bij deze activiteit, tenzij de atleet iets anders vraagt.` : ''}`;
}

function coachTopicFor(ctx, activityId) {
  const id = Number(activityId);
  if (!Number.isFinite(id) || id <= 0) return { topic: null, facts: null };
  const a = ctx.activities.find(x => Number(x.id) === id);
  if (!a) return { topic: null, facts: null };
  const facts = coachActivityFacts(a, ctx.activities, ctx.settings, ctx.user.ai_insights);
  const before = ctx.state.enduranceMetrics?.history?.[addDaysISO(facts.facts.datum, -1)]?.tsb;
  facts.facts.tsb_dag_ervoor = Number.isFinite(Number(before)) && before !== null ? Number(before) : null;
  return { topic: coachChat.activityTopic(a), facts };
}

function coachWeekStartTs(mondayISO) {
  return new Date(mondayISO + 'T00:00:00').toISOString();
}

app.get('/api/coach/chat', async (req, res) => {
  try {
    const ctx = await loadCoachContext();
    const { topic } = coachTopicFor(ctx, req.query.activity);
    const messages = await getCoachMessages(ctx.user.id, { since: coachWeekStartTs(ctx.monday), limit: 100 });
    res.json({
      messages, topic,
      starters: coachChat.buildStarters({
        state: ctx.state, activity: topic,
        adjustments: coachReport.weekAdjustments(ctx.state.adaptivePlan, ctx.today, ctx.sunday),
        acwrStatus: coachReport.acwrStatus(ctx.state.enduranceMetrics?.acwr, ctx.settings.alerts),
      }),
      actions: coachChat.ACTIONS,
      hasApiKey: !!process.env.ANTHROPIC_API_KEY,
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/coach/chat', async (req, res) => {
  try {
    if (!process.env.ANTHROPIC_API_KEY) return res.status(400).json({ error: 'Anthropic API key niet ingesteld' });
    const message = String(req.body?.message || '').trim().slice(0, 2000);
    if (!message) return res.status(400).json({ error: 'Leeg bericht' });
    const ctx = await loadCoachContext();
    const { topic, facts } = coachTopicFor(ctx, req.body?.activityId);
    const quote = coachChat.normalizeQuote(req.body?.quote);
    const history = await getCoachMessages(ctx.user.id, { limit: 20 });
    const userMsg = await insertCoachMessage(ctx.user.id, {
      role: 'user', content: message, activity_id: topic?.id ?? null, activity_label: topic?.label ?? null, quote,
    });
    const messages = coachChat.historyToMessages([...history, userMsg], 21);
    const resp = await axios.post('https://api.anthropic.com/v1/messages', {
      model: ANTHROPIC_MODEL, ...ANTHROPIC_THINKING, max_tokens: 1200,
      system: buildCoachChatSystem(ctx, topic, facts, req.body?.athlete),
      tools: [coachChat.PROPOSAL_TOOL],
      messages,
    }, { headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' } });
    const { text, toolInput } = coachChat.parseChatResponse(resp.data);
    let proposal = null, rejected = [];
    if (toolInput) ({ proposal, rejected } = coachChat.validateProposal(toolInput, { weekPlan: ctx.weekPlan, todayISO: ctx.today }));
    if (rejected.length) console.warn('coach chat: voorstel deels afgewezen', JSON.stringify(rejected));
    let content = text;
    if (!content) content = proposal ? 'Dit stel ik voor:' : 'Daar heb ik geen goed antwoord op. Kun je je vraag anders stellen?';
    if (toolInput && !proposal) content += (content ? '\n\n' : '') + 'Mijn voorstel paste niet op je huidige weekplan, dus ik laat je schema zoals het is.';
    const coachMsg = await insertCoachMessage(ctx.user.id, { role: 'assistant', content, proposal });
    res.json({ messages: [userMsg, coachMsg], rejected });
  } catch (err) {
    console.error('coach chat error:', err.response?.data || err.message);
    res.status(500).json({ error: 'De coach kon niet antwoorden: ' + (err.response?.data?.error?.message || err.message) });
  }
});

// Besluit op een voorstelkaart (M6c). "afwijzen" zet de status op afgewezen.
// "toepassen" laadt de verse user, toetst elke wijziging tegen de momentopname
// (wijkt die af, dan 409 met uitleg en verandert er niets), laat coachApply de
// sessies met de plannerbouwers opnieuw opbouwen en het fietsplafond uit de
// engine bewaken, en schrijft weekplan en beschikbaarheid weg. "ongedaan"
// zet de geraakte dagen terug zolang ze sinds het toepassen niet veranderden.
const COACH_PLAN_PAGES = ['vandaag', 'integratie', 'activiteiten', 'voeding', 'week', 'weekplanning', 'trends', 'voorspelling'];

async function saveAvailabilityDay(userId, date, slots) {
  const toStore = slots.map(s => ({ ...s, source: 'concrete' }));
  await replaceAvailabilitySlotsForDate(userId, date, toStore);
  // Zelfde dubbelschrijf-brug als POST /api/availability-slots.
  const fresh = await getDefaultUser();
  const wa = { ...(fresh.week_availability || {}) };
  const mirror = slotsToLegacyDay(toStore);
  if (mirror !== null) wa[date] = mirror; else delete wa[date];
  await saveUserFields(userId, { week_availability: wa });
}

async function availabilityByDate(user, dates) {
  if (!dates.length) return {};
  const sorted = [...dates].sort();
  const from = sorted[0], to = sorted[sorted.length - 1];
  const view = mergeAvailabilityView(await getAvailabilitySlots(user.id, from, to), user.week_availability || {}, from, to);
  const out = {};
  for (const d of dates) out[d] = view.filter(s => s.slot_date === d).map(s => ({ minutes: s.minutes, modalities: s.modalities, time_of_day: s.time_of_day ?? null }));
  return out;
}

async function writeCoachPlan(userId, weekPlan) {
  const fresh = await getDefaultUser();
  const insights = { ...(fresh.ai_insights || {}) };
  COACH_PLAN_PAGES.forEach(k => { delete insights[k]; });
  await saveUserFields(userId, { week_plan: weekPlan, ai_insights: insights });
}

app.post('/api/coach/proposal/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'ongeldig id' });
    const besluit = req.body?.besluit;
    if (!['toepassen', 'afwijzen', 'ongedaan'].includes(besluit)) return res.status(400).json({ error: 'besluit moet toepassen, afwijzen of ongedaan zijn' });
    const user = await getDefaultUser();
    const msg = await getCoachMessage(user.id, id);
    if (!msg || !msg.proposal) return res.status(404).json({ error: 'voorstel niet gevonden' });
    const p = msg.proposal;
    const todayISO = getISOWeekBounds().today;

    if (besluit === 'ongedaan') {
      if (p.status !== 'toegepast' || !p.toepassing) return res.status(409).json({ error: 'Alleen een toegepast voorstel kan ongedaan worden gemaakt.', message: msg });
      const fresh = await getDefaultUser();
      const undo = coachApply.undoApplication(fresh.week_plan || {}, p.toepassing, { todayISO });
      if (undo.conflicts) {
        return res.status(409).json({ error: 'Ongedaan maken kan niet meer: ' + undo.conflicts.map(c => c.reden).join(' ') + ' Pas het zo nodig aan in Week.', conflicts: undo.conflicts, message: msg });
      }
      const updated = await updateCoachProposal(user.id, id, 'toegepast', { ...p, status: 'teruggedraaid', teruggedraaid_op: new Date().toISOString() });
      if (!updated) return res.status(409).json({ error: 'Voorstel is intussen al gewijzigd.' });
      await writeCoachPlan(user.id, undo.weekPlan);
      for (const [date, slots] of Object.entries(p.toepassing.beschikbaarheid_voor || {})) {
        if (date >= todayISO) await saveAvailabilityDay(user.id, date, slots);
      }
      const legs = await legCeilingOutputs(user.id, undo.weekPlan, fresh.patterns || []);
      return res.json({ message: updated, weekPlan: undo.weekPlan, cyclingCeilings: legs.cyclingCeilings });
    }

    if (p.status !== 'open') return res.status(409).json({ error: 'voorstel is al ' + p.status, message: msg });

    if (besluit === 'afwijzen') {
      const updated = await setCoachProposalStatus(user.id, id, 'afgewezen');
      if (!updated) return res.status(409).json({ error: 'voorstel is al beslist' });
      return res.json({ message: updated });
    }

    // Toepassen. Ankers zoals runWeekplanGeneration ze leest; de verse user
    // direct ervoor levert het weekplan waartegen getoetst wordt.
    const ctx = await loadCoachContext();
    const fresh = await getDefaultUser();
    const availDates = p.wijzigingen.filter(w => w.actie === 'beschikbaarheid').map(w => w.datum);
    const slotsByDate = await availabilityByDate(fresh, availDates);
    const result = coachApply.applyProposal(fresh.week_plan || {}, p, {
      todayISO,
      ftp: ctx.state.ftpInfo?.ftp || ctx.settings.ftp || 280,
      thresholdPace: ctx.settings.thresholdPace,
      messageId: id,
      slotsByDate,
      nowMs: Date.now(),
      hevyWorkouts: ctx.hevyWorkouts,
      templatesById: ctx.templatesById,
    });
    if (result.conflicts) {
      return res.status(409).json({
        error: 'Toepassen kan niet: ' + result.conflicts.map(c => c.reden).join(' ') + ' Vraag de coach om een nieuw voorstel.',
        conflicts: result.conflicts, message: msg,
      });
    }
    const toepassing = {
      op: new Date().toISOString(),
      voor: result.before, na: result.after, notities: result.notes,
      beschikbaarheid_voor: Object.fromEntries(Object.keys(result.slots).map(d => [d, slotsByDate[d] || []])),
    };
    const updated = await updateCoachProposal(user.id, id, 'open', { ...p, status: 'toegepast', toepassing });
    if (!updated) return res.status(409).json({ error: 'voorstel is al beslist' });
    try {
      await writeCoachPlan(user.id, result.weekPlan);
      for (const [date, slots] of Object.entries(result.slots)) await saveAvailabilityDay(user.id, date, slots);
    } catch (e) {
      await updateCoachProposal(user.id, id, 'toegepast', p).catch(() => {});
      throw e;
    }
    const legs = await legCeilingOutputs(user.id, result.weekPlan, fresh.patterns || [], ctx.hevyWorkouts);
    res.json({ message: updated, notes: result.notes, weekPlan: result.weekPlan, cyclingCeilings: legs.cyclingCeilings });
  } catch (err) { console.error('coach proposal error:', err.message); res.status(500).json({ error: err.message }); }
});

// ── State endpoints ───────────────────────────────────────────────────────────

app.get('/api/state/full', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const userId = user.id;
    const [activities, hevyWorkouts, weight, nutrition, sleep, templatesById] = await Promise.all([
      getActivitiesLite(userId),
      getHevyWorkouts(userId),
      getWeightMap(userId),
      getNutrition(userId),
      getSleep(userId),
      getExerciseTemplates(userId).catch(e => { console.warn('templates voor state/full:', e.message); return {}; }),
    ]);
    const data = {
      activityCache: { lastSync: null, activities },
      hevyWorkouts,
      weight,
      nutrition,
      sleep,
      weekPlan: user.week_plan || {},
      settings: user.settings || {},
      calibration: user.calibration || { factor: 1.0, count: 0, reliable: false },
      cpModel: user.cp_model || null,
      goals: user.goals || {},
      patterns: user.patterns || [],
      aiInsights: user.ai_insights || {},
      weekAvailability: user.week_availability || {},
      ...(await planInputs(user).catch(e => { console.warn('planInputs:', e.message); return {}; })),
    };
    const allActivities = activities;
    const settings = data.settings;
    const state = engine.computeFullState(allActivities, hevyWorkouts, data.weight || {}, data.nutrition || {}, data.weekPlan || {}, settings, data);
    const { enduranceDailyETL, strengthDailyETL, sources, ...rest } = state;
    // Geprojecteerde TSB aan het einde van de huidige ISO-week (endurance-only,
    // consistent met de live TSB). Datumvergelijking op ISO-strings = UTC-safe.
    const { monday: wkMon, sunday: wkSun, today: wkToday } = getISOWeekBounds();
    const plannedRemainingLoads = {};
    for (const [date, sessions] of Object.entries(data.weekPlan || {})) {
      if (date < wkToday || date > wkSun) continue;
      for (const s of (sessions || [])) {
        if (s.type !== 'cycling') continue;            // TSB is endurance-only
        if (s.matchedActivityId || s.completionScore !== undefined) continue; // al voltooid, zit al in actuals
        const tss = s.targetTSS || s.tss;
        if (tss) plannedRemainingLoads[date] = (plannedRemainingLoads[date] || 0) + tss;
      }
    }
    const projectedWeekEndTSB = engine.projectWeekEndTSB(enduranceDailyETL, plannedRemainingLoads, wkSun);
    rest.enduranceMetrics = { ...rest.enduranceMetrics, history: undefined, projectedWeekEndTSB, projectedWeekEndDate: wkSun };
    rest.metrics = rest.enduranceMetrics;
    // Slaapdata laatste 14 dagen (ontbrekende dagen = null)
    const sleepData14 = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const key = d.toISOString().split('T')[0];
      sleepData14.push(sleep[key] ? { date: key, ...sleep[key] } : null);
    }
    res.json({
      ...rest,
      strengthDailyETL,
      hasETLData: (Object.keys(enduranceDailyETL).length + Object.keys(strengthDailyETL).length) > 0,
      calibration: data.calibration || { factor: 1.0, count: 0, reliable: false },
      alertThresholds: settings.alerts || {},
      // Drempels voor de Instellingen-tab: hartslagzonegrenzen (bpm) op LTHR per
      // sport en de max hartslag waarmee de engine terugvalt. De frontend rekent
      // ze niet zelf uit.
      thresholds: {
        hrZoneBounds: { ride: engine.hrZoneBounds(settings.lthr, 'ride'), run: engine.hrZoneBounds(settings.lthrRun, 'run') },
        hrMax: settings.hrMax || engine.DEFAULT_HR_MAX,
        hrMaxIsDefault: !settings.hrMax,
      },
      sleepData: sleepData14,
      // Vandaag-tab: werksets per spiergroep deze week, op de Hevy-spier van het template
      strengthRegions: engine.weeklyMuscleRegionVolume(hevyWorkouts, templatesById),
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/state/load-series', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const userId = user.id;
    const [allActivities, hevyWorkouts] = await Promise.all([
      getActivities(userId),
      getHevyWorkouts(userId),
    ]);
    const settings = user.settings || {};
    const { enduranceDailyETL } = engine.buildDailyETLSeries(allActivities, hevyWorkouts, settings);
    const m = engine.computeLoadMetrics(enduranceDailyETL);
    const days = Math.min(Math.max(parseInt(req.query.days) || 180, 7), 9999);
    const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - days);
    const series = Object.entries(m.history)
      .filter(([d]) => new Date(d) >= cutoff)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, v]) => ({ date, ...v }));
    res.json({ series, current: { atl: m.atl, ctl: m.ctl, tsb: m.tsb, acwr: m.acwr, monotony: m.monotony, strain: m.strain } });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/state/zones', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const userId = user.id;
    const allActivities = await getActivities(userId);
    const settings = user.settings || {};
    const breakdown = engine.weeklyZoneBreakdown(allActivities, settings);
    const ftpInfo = engine.rollingFtp(allActivities, settings);
    res.json({ weekly: breakdown.slice(-26), currentFtp: ftpInfo });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/data', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const userId = user.id;
    const [nutrition, weight, sleep, hevyWorkouts, goalEvents] = await Promise.all([
      getNutrition(userId),
      getWeightMap(userId),
      getSleep(userId),
      getHevyWorkouts(userId),
      getGoalEvents(userId),
    ]);
    const legs = await legCeilingOutputs(userId, user.week_plan || {}, user.patterns, hevyWorkouts);
    res.json({
      goals:            user.goals            || {},
      goalEvents,
      patterns:         normalizeFixedSessions(user.patterns),
      fixedConflicts:   legs.fixedConflicts,
      settings:         user.settings         || {},
      weekPlan:         user.week_plan         || {},
      cyclingCeilings:  legs.cyclingCeilings,
      aiInsights:       user.ai_insights       || {},
      weekAvailability: user.week_availability || {},
      calibration:      user.calibration       || { factor: 1.0, count: 0, reliable: false },
      literature:       user.literature        || [],
      nutrition,
      weight,
      sleep,
      hevyWorkouts,
    });
  } catch(err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/data', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const body = req.body || {};
    const fields = {};
    if (body.goals     !== undefined) fields.goals     = { ...(user.goals     || {}), ...body.goals };
    // thresholdPace voedt rTSS in engine.computeRunningLoad; de merge hieronder is
    // spread-based en laat alles door, dus valideer hier voordat het persistent wordt.
    if (body.settings && Object.prototype.hasOwnProperty.call(body.settings, 'thresholdPace')) {
      const tp = body.settings.thresholdPace;
      if (tp === null || tp === '') {
        body.settings.thresholdPace = null;
      } else {
        const n = Number(tp);
        if (!Number.isInteger(n) || n < 150 || n > 600) {
          return res.status(400).json({ error: 'thresholdPace moet null zijn of een geheel aantal seconden per kilometer tussen 150 en 600' });
        }
        body.settings.thresholdPace = n;
      }
    }
    // LTHR fiets (lthr) en loop (lthrRun) zijn aparte ankers (canon: niet uitwisselbaar).
    for (const key of ['lthr', 'lthrRun']) {
      if (!body.settings || !Object.prototype.hasOwnProperty.call(body.settings, key)) continue;
      const v = body.settings[key];
      if (v === null || v === '') { body.settings[key] = null; continue; }
      const n = Number(v);
      if (!Number.isInteger(n) || n < 100 || n > 220) {
        return res.status(400).json({ error: `${key} moet null zijn of een geheel aantal bpm tussen 100 en 220` });
      }
      body.settings[key] = n;
    }
    if (body.settings  !== undefined) fields.settings  = { ...(user.settings  || {}), ...body.settings };
    if (body.patterns  !== undefined) fields.patterns  = normalizeFixedSessions(body.patterns);
    if (body.weekPlan  !== undefined) {
      const wp = {};
      for (const [date, sessions] of Object.entries(body.weekPlan || {})) {
        wp[date] = Array.isArray(sessions) ? sessions.map(s => recomputeSessionLoad(s)) : sessions;
      }
      fields.week_plan = wp;
    }
    if (Object.keys(fields).length > 0) await saveUserFields(user.id, fields);

    // Gewicht woont in de aparte weights-tabel, niet als JSONB op de user-rij.
    // De frontend stuurt de volledige weight-map (datum -> waarde, waarden als string);
    // upsert elke entry afzonderlijk. ON CONFLICT maakt dit idempotent.
    if (body.weight !== undefined && body.weight && typeof body.weight === 'object') {
      for (const [date, val] of Object.entries(body.weight)) {
        const kg = parseFloat(val);
        if (!isNaN(kg) && date) await upsertWeight(user.id, date, kg, 'manual');
      }
    }

    const out = { ok: true };
    if (fields.week_plan) {
      out.weekPlan = fields.week_plan;
      out.cyclingCeilings = (await legCeilingOutputs(user.id, fields.week_plan, user.patterns)).cyclingCeilings;
    }
    res.json(out);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Literatuur ────────────────────────────────────────────────────────────────

app.get('/api/literature', async (req, res) => {
  try {
    const user = await getDefaultUser();
    res.json(user.literature || []);
  } catch(err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/literature', async (req, res) => {
  try {
    const { title, content } = req.body;
    if (!title || !content) return res.status(400).json({ error: 'Titel en inhoud zijn verplicht' });
    const user = await getDefaultUser();
    const entry = { id: Date.now().toString(), title, content, addedDate: new Date().toISOString().split('T')[0] };
    const literature = [...(user.literature || []), entry];
    await saveUserFields(user.id, { literature });
    res.json(entry);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/literature/:id', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const literature = (user.literature || []).filter(l => l.id !== req.params.id);
    await saveUserFields(user.id, { literature });
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/weight/:date', async (req, res) => {
  try {
    const user = await getDefaultUser();
    await deleteWeight(user.id, req.params.date);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/nutrition/:date', async (req, res) => {
  try {
    const user = await getDefaultUser();
    await deleteNutrition(user.id, req.params.date);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// M4b: vaste sessies opslaan. Strikte validatie (alles of niets), daarna
// direct in het weekplan van deze week vanaf vandaag, zodat Week-tab en
// fietsplafond ze meteen zien zonder opnieuw te genereren.
app.put('/api/fixed-sessions', async (req, res) => {
  try {
    const list = req.body?.fixedSessions;
    if (!Array.isArray(list) || list.length > 21) return res.status(400).json({ error: 'fixedSessions moet een lijst van maximaal 21 vaste sessies zijn' });
    const normalized = normalizeFixedSessions(list);
    if (normalized.length !== list.length) return res.status(400).json({ error: 'Ongeldige of dubbele vaste sessie: kies dag, sport, split of zone en duur' });
    const user = await getDefaultUser(); // vers, net als elke andere write
    const nowMs = Date.now();
    const todayISO = new Date(nowMs).toISOString().split('T')[0];
    const monday = getMondayOf(todayISO);
    const weekPlan = applyFixedSessions(user.week_plan || {}, normalized, monday, todayISO);
    await saveUserFields(user.id, { patterns: normalized, week_plan: weekPlan });
    const legs = await legCeilingOutputs(user.id, weekPlan, normalized);
    res.json({
      patterns: normalized,
      fixedConflicts: legs.fixedConflicts,
      weekPlan,
      cyclingCeilings: legs.cyclingCeilings,
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Voedingsregels (M7 stap 2) ──────────────────────────────────────────────
// Waarden van een regel zijn altijd product maal hoeveelheid (engine); er is
// geen route om kcal of macro's van een regel zelf te zetten. Kookboekregels
// komen via de synchronisatie binnen en zijn hier read-only.
function foodLogEntryView(e) {
  return { ...e, nutrients: engine.foodEntryNutrients(e), editable: e.source === 'peakform' };
}

function parseFoodLogId(raw) {
  return /^\d+$/.test(String(raw)) ? Number(raw) : null;
}

app.get('/api/food-log/recent', async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 50);
    const user = await getDefaultUser();
    res.json({ products: await getRecentFoods(user.id, limit) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Zoeken in eigen producten. Bron wordt later de kookboekcatalogus (K3); de
// respons heeft dan dezelfde vorm.
app.get('/api/food-log/products', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json({ products: [] });
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 50);
    const user = await getDefaultUser();
    res.json({ products: await searchFoods(user.id, q.slice(0, 100), limit) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Voeding-tab: 7-dagenoordeel, voedingsdeel van readiness en het verloop van
// 60 dagen, alles uit de engine; dagtotalen via getNutrition (regels > historie).
app.get('/api/nutrition/overview', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const [nutrition, weight] = await Promise.all([getNutrition(user.id), getWeightMap(user.id)]);
    const nowMs = Date.now();
    const summary = engine.nutritionSummary(nutrition, weight, nowMs, user.settings?.targetKcalPerDay);
    const readiness = engine.nutritionReadiness(engine.nutritionWindow(nutrition, nowMs).entries, summary.weightUsed);
    const today = new Date(nowMs).toISOString().split('T')[0];
    const num = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) ? null : Math.round(Number(v));
    const series = [];
    for (let i = 59; i >= 0; i--) {
      const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - i);
      const date = d.toISOString().split('T')[0];
      const v = nutrition[date];
      const kcal = v ? num(v.kcal) : null;
      series.push(kcal ? { date, kcal, protein: num(v.protein), carbs: num(v.carbs), fat: num(v.fat), fromLog: v.source === 'voedingsregels' }
                       : { date, kcal: null });
    }
    res.json({ today, summary, readiness, thresholds: engine.NUTRITION_READINESS, series });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/food-log', async (req, res) => {
  try {
    const date = req.query.date;
    if (!foodLog.isValidDate(date)) return res.status(400).json({ error: 'date (YYYY-MM-DD) vereist' });
    const user = await getDefaultUser();
    const entries = await getFoodLogEntries(user.id, { date });
    const settings = user.settings || {};
    const isWeekend = [0, 6].includes(new Date(date + 'T12:00:00Z').getUTCDay());
    const times = getMealTimings(settings)[isWeekend ? 'weekend' : 'weekday'];
    res.json({
      date,
      meals: foodLog.MEAL_MOMENTS.map(m => ({ ...m, time: times[m.key] || null })),
      entries: entries.map(foodLogEntryView),
      totals: engine.foodLogDayTotals(entries),
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/food-log', async (req, res) => {
  try {
    const { entry, error } = foodLog.validateNewEntry(req.body);
    if (error) return res.status(400).json({ error });
    const user = await getDefaultUser();
    const saved = await insertFoodLogEntry(user.id, entry);
    res.status(201).json({ entry: foodLogEntryView(saved) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.patch('/api/food-log/:id', async (req, res) => {
  try {
    const id = parseFoodLogId(req.params.id);
    if (id == null) return res.status(400).json({ error: 'ongeldig id' });
    const user = await getDefaultUser();
    const existing = await getFoodLogEntry(user.id, id);
    if (!existing) return res.status(404).json({ error: 'regel niet gevonden' });
    if (existing.source !== 'peakform') return res.status(403).json({ error: 'kookboekregels pas je aan in het kookboek' });
    const { patch, error } = foodLog.validateEntryPatch(req.body, existing);
    if (error) return res.status(400).json({ error });
    const saved = await updateFoodLogEntry(user.id, id, patch);
    if (!saved) return res.status(404).json({ error: 'regel niet gevonden' });
    res.json({ entry: foodLogEntryView(saved) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/food-log/:id', async (req, res) => {
  try {
    const id = parseFoodLogId(req.params.id);
    if (id == null) return res.status(400).json({ error: 'ongeldig id' });
    const user = await getDefaultUser();
    const existing = await getFoodLogEntry(user.id, id);
    if (!existing) return res.status(404).json({ error: 'regel niet gevonden' });
    if (existing.source !== 'peakform') return res.status(403).json({ error: 'kookboekregels verwijder je in het kookboek' });
    await deleteFoodLogEntry(user.id, id);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/weekplan/:date/:index', async (req, res) => {
  try {
    // Vers laden om stale-snapshot race te voorkomen.
    // De gekoppelde training_prescription wordt hier bewust niet aangeraakt;
    // prescription-status (cancelled) is een aparte commit na inspectie van reconcilePrescriptions.
    const user = await getDefaultUser();
    const wp  = { ...(user.week_plan || {}) };
    const { date } = req.params;
    const idx = parseInt(req.params.index, 10);
    const day = wp[date];
    if (!day || idx < 0 || idx >= day.length) return res.status(404).json({ error: 'Sessie niet gevonden' });
    wp[date] = day.filter((_, i) => i !== idx);
    if (!wp[date].length) delete wp[date];
    await saveUserFields(user.id, { week_plan: wp });
    res.json({ ok: true, removed: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/literature/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Geen bestand ontvangen' });
    const { title } = req.body;
    if (!title) return res.status(400).json({ error: 'Geef een titel op' });

    let content = '';
    const mime = req.file.mimetype;

    if (mime === 'application/pdf') {
      if (!process.env.ANTHROPIC_API_KEY) return res.status(400).json({ error: 'Anthropic API key vereist voor PDF-verwerking' });
      const base64 = req.file.buffer.toString('base64');
      const resp = await axios.post('https://api.anthropic.com/v1/messages', {
        model: ANTHROPIC_MODEL, ...ANTHROPIC_THINKING, max_tokens: 800,
        messages: [{ role: 'user', content: [
          { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } },
          { type: 'text', text: 'Extraheer de kernbevindingen van dit wetenschappelijk artikel relevant voor sporttraining, krachttraining, duurtraining, concurrent training, voeding of periodisering. Geef een gestructureerde samenvatting van maximaal 400 woorden: studieopzet, belangrijkste bevindingen, praktische implicaties. Schrijf in het Nederlands.' }
        ]}]
      }, { headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' } });
      content = anthropicText(resp.data);
    } else {
      content = req.file.buffer.toString('utf8').substring(0, 4000);
    }

    const user = await getDefaultUser();
    const entry = { id: Date.now().toString(), title, content, addedDate: new Date().toISOString().split('T')[0], source: req.file.originalname };
    const literature = [...(user.literature || []), entry];
    await saveUserFields(user.id, { literature });
    res.json(entry);
  } catch (err) { res.status(500).json({ error: 'Upload mislukt: ' + err.message }); }
});

// ── Week availability ─────────────────────────────────────────────────────────

app.get('/api/week-availability', async (req, res) => {
  try {
    const user = await getDefaultUser();
    res.json(user.week_availability || {});
  } catch(err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/week-availability', async (req, res) => {
  try {
    const user = await getDefaultUser();
    await saveUserFields(user.id, { week_availability: req.body });
    res.json(req.body);
  } catch(err) { res.status(500).json({ error: err.message }); }
});

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

app.get('/api/availability-slots', async (req, res) => {
  try {
    const { from, to } = req.query;
    if (!DATE_RE.test(from || '') || !DATE_RE.test(to || '')) {
      return res.status(400).json({ error: 'from en to (YYYY-MM-DD) zijn verplicht' });
    }
    const user = await getDefaultUser();
    const slots = await getAvailabilitySlots(user.id, from, to);

    // Leesadapter-union: dagen die nog niet in availability_slots staan maar wel
    // in het oude week_availability-JSONB blijven leesbaar via de legacy-spiegel.
    // Slots uit availability_slots winnen per dag van de legacy-spiegel.
    const view = mergeAvailabilityView(slots, user.week_availability || {}, from, to);
    res.json(view);
  } catch(err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/availability-slots', async (req, res) => {
  try {
    const { date, slots } = req.body;
    if (!DATE_RE.test(date || '') || !Array.isArray(slots)) {
      return res.status(400).json({ error: 'date (YYYY-MM-DD) en slots (array) zijn verplicht' });
    }
    const user = await getDefaultUser();
    const toStore = slots.map(s => ({ ...s, source: 'concrete' }));
    await replaceAvailabilitySlotsForDate(user.id, date, toStore);

    // Dubbelschrijf-brug: spiegel naar week_availability zodat adjustCurrentWeek
    // en mergeAvailabilityView gevoed blijven; blijft bestaan tot C5f de
    // spiegel opruimt (C5b-besluitlog: vervalt niet zoals C4a aannam).
    const freshUser = await getDefaultUser();
    const wa = { ...(freshUser.week_availability || {}) };
    const mirror = slotsToLegacyDay(toStore);
    if (mirror !== null) wa[date] = mirror;
    else delete wa[date];
    await saveUserFields(user.id, { week_availability: wa });

    res.json(toStore);
  } catch(err) { res.status(500).json({ error: err.message }); }
});

// ── AI Insights (cached per page) ────────────────────────────────────────────

const PLAN_PREAMBLE = 'Onder PLAN krijg je het deterministisch berekende trainingsplan voor vandaag en deze week. Dat plan is leidend: herbereken het niet, spreek het niet tegen en verzin geen andere sessie of andere getallen. Vertaal vanuit je paginafocus uitsluitend het relevante deel ervan naar concreet advies, en verwijs expliciet naar de voorgeschreven sessie van vandaag waar dat past.';

const PLAN_PAGE_TASKS = {
  vandaag:      'Neem de voorgeschreven sessie van vandaag uit het PLAN letterlijk over in het body-veld: noem de exacte duur, het doel-TSS en het wattagebereik. Noem geen andere sessie dan die in het PLAN staat. De accents-eis blijft gelden: kies exacte tekstfragmenten die letterlijk in body voorkomen.',
  voeding:      'Richt je advies primair op de voorgeschreven sessie van vandaag uit het PLAN: hoeveel koolhydraten ervoor, of er tijdens de sessie bijgevoed moet worden (bij hoge TSS of lange duur), en herstel (eiwit plus koolhydraten) erna, afgestemd op de duur en intensiteit van die sessie. Houd de bredere macro-analyse kort.',
  activiteiten: 'Benoem expliciet welke van de recente activiteiten het dichtst bij de voorgeschreven sessie van vandaag uit het PLAN liggen qua duur, intensiteit en zoneverdeling, en wat die historie zegt over hoe de atleet die sessie waarschijnlijk uitvoert.',
  integratie:   'Betrek de voorgeschreven sessie van vandaag uit het PLAN in de geïntegreerde analyse: hoe past die bij de actuele kracht- en voedingsstaat en het herstel.',
  week:         'Gebruik het week-skelet uit het PLAN (doelmodus, fase, weekdoel-TSS, verdeling) als kader voor je weekanalyse, in plaats van een eigen weekstructuur te bedenken.',
  weekplanning: 'Plan de PPL-gymsessies rond de voorgeschreven fietssessies uit het PLAN: vermijd Legs op de dag vóór een zware fietssessie (threshold, VO2max of de lange rit) en benoem concreet welke gymdag je waarheen zou schuiven gezien die sessies.',
  voorspelling: 'Laat je prognose aansluiten op de doelmodus en fase uit het PLAN.',
};

function summarizeBlokken(blokken) {
  if (!Array.isArray(blokken) || !blokken.length) return '';
  return blokken.map(b => {
    const reps = b.herhalingen && b.herhalingen > 1 ? `${b.herhalingen}×` : '';
    const w = (b.wattMin != null && b.wattMax != null) ? ` @${b.wattMin}-${b.wattMax}W` : '';
    let s = `${reps}${b.duration}min ${b.zone}${w}`;
    if (b.herstelBlok) s += ` (herstel ${b.herstelBlok.duration}min ${b.herstelBlok.zone})`;
    return s;
  }).join(', ');
}

// Fase, blokweek, herstelweek, weekdoel en verdeling komen uit de engine
// (trainingPlan, C5j); plan_skeleton levert alleen wat de planner deze week
// werkelijk heeft neergezet (gerealiseerde verdeling, geplande TSS).
function buildPrescriptionBlock(weekPlan, planSkeleton, trainingPlan, todayStr) {
  const sk = (planSkeleton && planSkeleton.weekStart === getMondayOf(todayStr)) ? planSkeleton : {};
  const tp = trainingPlan || null;
  const todaySessions = (weekPlan[todayStr] || []).filter(s => s.type === 'cycling' && !s.unplanned);
  const lines = [];
  if (tp && tp.weeklyTSSTarget) {
    const rd = sk.realizedDistribution || tp.distribution || {};
    const pct = v => (v != null ? Math.round(v * 100) : '–');
    const rec = tp.isRecoveryWeek ? ', HERSTELWEEK' : '';
    const blok = tp.mesocycleWeek ? `, blokweek ${tp.mesocycleWeek} van ${tp.cadence}` : '';
    const gepland = sk.plannedTSS ? ` (gepland ${sk.plannedTSS})` : '';
    lines.push(`Week: doelmodus ${tp.goalType || '–'}, fase ${tp.phase || '–'}${blok}${rec}, weekdoel ${tp.weeklyTSSTarget} TSS${gepland}, verdeling ${tp.distributionModel || '–'} (laag ${pct(rd.low)}% / mid ${pct(rd.mid)}% / hoog ${pct(rd.high)}%).`);
  }
  if (todaySessions.length) {
    todaySessions.forEach(s => {
      const dur = s.duration || s.duur_min || '–';
      const tss = s.targetTSS || s.tss || '–';
      const bl  = summarizeBlokken(s.blokken);
      lines.push(`Vandaag (${todayStr}): ${s.title || s.titel || 'Fietssessie'} — ${dur}min, doel ${tss} TSS${bl ? `. Blokken: ${bl}` : ''}.`);
    });
  } else {
    lines.push(`Vandaag (${todayStr}): geen fietssessie gepland (rustdag).`);
  }
  const active = !!((tp && tp.weeklyTSSTarget) || todaySessions.length);
  const seed = `${tp?.weeklyTSSTarget || ''}|${tp?.phase || ''}|${tp?.mesocycleWeek || ''}|${todaySessions.map(s => `${s.title || s.titel}:${s.targetTSS || s.tss}`).join(',')}`;
  return { active, text: 'PLAN (deterministisch berekend, leidend):\n' + lines.join('\n'), seed };
}

app.post('/api/insights/:page', async (req, res) => {
  try {
    const { page } = req.params;
    const force = req.body?.force === true;
    const user = await getDefaultUser();
    const [nutrition, weight, hevyWkts, acts] = await Promise.all([
      getNutrition(user.id),
      getWeightMap(user.id),
      getHevyWorkouts(user.id),
      getActivitiesLite(user.id),
    ]);
    const data = {
      goals:            user.goals            || {},
      patterns:         user.patterns         || [],
      settings:         user.settings         || {},
      weekPlan:         user.week_plan         || {},
      aiInsights:       user.ai_insights       || {},
      weekAvailability: user.week_availability || {},
      calibration:      user.calibration       || { factor: 1.0, count: 0, reliable: false },
      literature:       user.literature        || [],
      planSkeleton:     user.plan_skeleton     || {},
      ...(await planInputs(user).catch(e => { console.warn('planInputs:', e.message); return {}; })),
      nutrition,
      weight,
      hevyWorkouts:     hevyWkts,
      activityCache:    { lastSync: null, activities: acts },
    };
    if (!data.aiInsights) data.aiInsights = {};

    const weekPlan   = data.weekPlan || {};
    const settings   = data.settings || {};
    const mealTimings = getMealTimings(settings);
    const todayStr   = new Date().toISOString().split('T')[0];

    let fullState = null;
    try { fullState = engine.computeFullState(acts, hevyWkts, weight, nutrition, weekPlan, settings, data); }
    catch(e) { console.warn('computeFullState in insights:', e.message); }

    const recentActs  = [...acts].sort((a,b) => new Date(b.start_date)-new Date(a.start_date)).slice(0, 21);
    const recentNutr  = Object.entries(nutrition).sort((a,b) => b[0].localeCompare(a[0])).slice(0, 14);
    const recentWt    = Object.entries(weight).sort((a,b) => b[0].localeCompare(a[0])).slice(0, 14);

    const m  = fullState?.enduranceMetrics || fullState?.metrics || {};
    const sm = fullState?.strengthMetrics;
    const canonicalWeight       = fullState?.currentWeight ?? recentWt[0]?.[1];
    const canonicalWeightTarget = data.goals?.weightTarget || '90-92';

    let systemPrompt = 'Je bent een persoonlijke sport- en voedingscoach die evidence-based, gepersonaliseerd advies geeft in het Nederlands. Wees concreet, bondig en bruikbaar.';
    let context = '';
    let dataForHash = '';
    let ttlHours = 6;
    let maxTokens = 300;
    let emptyMsg = null;

    if (page === 'vandaag') {
      if (!fullState && !recentActs.length)
        return res.json({ text: 'Sync eerst je trainingsdata om dagcoaching te activeren.', cached: false, empty: true });
      const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
      const dayAfter  = new Date(); dayAfter.setDate(dayAfter.getDate() + 2);
      const tomorrowStr  = tomorrow.toISOString().split('T')[0];
      const dayAfterStr  = dayAfter.toISOString().split('T')[0];
      const compactState = {
        datum: todayStr,
        readiness: fullState?.readiness ? { total: fullState.readiness.total, interpretation: fullState.readiness.interpretation, breakdown: fullState.readiness.breakdown } : null,
        endurance: { atl: m.atl, ctl: m.ctl, tsb: m.tsb, acwr: m.acwr, monotony: m.monotony, strain: m.strain, weeklyLoad: m.weeklyLoad },
        overreaching: fullState?.overreaching ? { level: fullState.overreaching.level, flags: fullState.overreaching.flags } : null,
        ftp: fullState?.ftpInfo?.ftp || settings.ftp || null,
        zoneModel: fullState?.currentZoneModel ? { model: fullState.currentZoneModel.model, lowPct: fullState.currentZoneModel.lowPct, midPct: fullState.currentZoneModel.midPct, highPct: fullState.currentZoneModel.highPct } : null,
        strength: fullState?.strengthMetrics ? {
          daysSinceLastSession: fullState.strengthMetrics.daysSinceLastSession,
          weeklyLoad: fullState.strengthMetrics.weeklyLoad,
          weekToDate: fullState.strengthMetrics.weekToDate,
          avgSameDays3w: fullState.strengthMetrics.avgSameDays3w,
          trend: fullState.strengthMetrics.trend,
          muscleGroups: {
            lower_body: fullState.strengthMetrics.muscleGroups?.lower_body ? { daysSinceLastSession: fullState.strengthMetrics.muscleGroups.lower_body.daysSinceLastSession, trend: fullState.strengthMetrics.muscleGroups.lower_body.trend } : null,
            push: fullState.strengthMetrics.muscleGroups?.push ? { daysSinceLastSession: fullState.strengthMetrics.muscleGroups.push.daysSinceLastSession, trend: fullState.strengthMetrics.muscleGroups.push.trend } : null,
            pull: fullState.strengthMetrics.muscleGroups?.pull ? { daysSinceLastSession: fullState.strengthMetrics.muscleGroups.pull.daysSinceLastSession, trend: fullState.strengthMetrics.muscleGroups.pull.trend } : null
          },
          e1RMTrends: (fullState.strengthMetrics.e1RMTrends || []).slice(0,5).map(e => ({ exercise: e.exercise, recent: e.sessions?.slice(-2).map(s => ({ date: s.date, e1rm: s.e1rm })) || [] }))
        } : null,
        gewicht: { huidig: canonicalWeight ?? null, doel: canonicalWeightTarget },
        primairDoel: data.goals?.primary || null,
        weekplan: { vandaag: weekPlan[todayStr] || [], morgen: weekPlan[tomorrowStr] || [], overmorgen: weekPlan[dayAfterStr] || [] },
        recenteActiviteiten: recentActs.slice(0,3).map(a => ({ naam: a.name, type: a.type, datum: a.start_date?.split('T')[0], duur_min: Math.round((a.moving_time||0)/60), avg_watts: a.average_watts ? Math.round(a.average_watts) : null, tss: a.suffer_score || null })),
        notitie: data.quickNote || null
      };
      dataForHash = JSON.stringify(compactState);
      context = JSON.stringify(compactState);
      systemPrompt = `Je bent een persoonlijke, evidence-based wielercoach die in het Nederlands een korte dagbriefing schrijft voor de atleet. Je krijgt de actuele trainingsstaat als JSON. Antwoord UITSLUITEND met geldig JSON, zonder enige tekst eromheen, zonder markdown, zonder codeblok-backticks. Het JSON-object heeft exact deze velden:
{
  "kop": "een korte koptekst van 4 tot 8 woorden die de dag karakteriseert, zonder het accentwoord",
  "kopAccent": "één enkel woord dat het thema van de dag vat (bijvoorbeeld kwaliteit, herstel, volume, scherpte), dit woord wordt cursief benadrukt en mag NIET in het kop-veld voorkomen",
  "body": "twee tot drie zinnen met concrete getallen uit de data en precies één concrete aanbeveling voor vandaag. Gewone lopende tekst, geen opsomming.",
  "accents": ["een lijst van 2 tot 4 exacte tekstfragmenten die LETTERLIJK in body voorkomen en die visueel benadrukt moeten worden, bijvoorbeeld een wattage zoals 254W, een getal met eenheid zoals 60g carbs, of een metriek zoals TSB +4. Elk fragment moet een exacte substring van body zijn."]
}
De kop en kopAccent vormen samen een lopende zin: kop gevolgd door kopAccent. Voorbeeld: kop "Vandaag is een dag voor", kopAccent "kwaliteit". Gebruik concrete getallen uit de meegegeven staat in body. Verzin geen data die niet in de JSON staat.`;
      maxTokens = 400;
    }
    else if (page === 'integratie') {
      if (!fullState) return res.json({ text: 'Sync je data voor geïntegreerde analyse.', cached: false, empty: true });
      dataForHash = JSON.stringify({ m, sm: sm?.daysSinceLastSession, nutrToday: nutrition[todayStr], todayStr });
      context = `Datum: ${todayStr}
Duurtraining: ATL ${m.atl||'–'}, CTL ${m.ctl||'–'}, TSB ${m.tsb||'–'}, ACWR ${m.acwr||'–'}
Kracht (Hevy): ${sm?`${sm.daysSinceLastSession} dagen geleden, weekbelasting ${sm.weeklyLoad}`:'geen data'}
Voeding vandaag: ${nutrition[todayStr]?`${nutrition[todayStr].kcal||'–'} kcal, ${nutrition[todayStr].protein||'–'}g eiwit, ${nutrition[todayStr].carbs||'–'}g koolhydraten`:'niet gelogd'}
Gewicht: ${canonicalWeight||'–'} kg | Doel: ${canonicalWeightTarget} kg
Doel: ${data.goals?.primary||'–'}
Maaltijdtijden weekdag: ${JSON.stringify(mealTimings.weekday)}`;
      maxTokens = 400;
      systemPrompt += ' Geef een geïntegreerde daganalyse: hoe verhouden duur- en krachtbelasting zich, implicaties voor herstel, en hoe voeding de training optimaliseert. Antwoord in maximaal 200 woorden. Geen inleiding, geen afsluiting, direct to the point.';
    }
    else if (page === 'activiteiten') {
      if (!recentActs.length) return res.json({ text: 'Geen activiteitendata beschikbaar voor analyse.', cached: false, empty: true });
      dataForHash = JSON.stringify({ acts: recentActs.slice(0,10).map(a=>a.id) });
      context = `Laatste 10 activiteiten:\n${recentActs.slice(0,10).map(a=>`${new Date(a.start_date).toLocaleDateString('nl-NL')}: ${a.type}, ${Math.round((a.moving_time||0)/60)}min, ${a.distance?(a.distance/1000).toFixed(1)+'km':'–'}, ${a.average_watts?Math.round(a.average_watts)+'W':'–'}, suffer=${a.suffer_score||'–'}`).join('\n')}
FTP: ${fullState?.ftpInfo?.ftp||settings.ftp||'–'}W | Doel: ${data.goals?.primary||'–'}`;
      systemPrompt += ' Analyseer de trainingsdistributie van de laatste 3 weken: intensiteitsverdeling (laag/middel/hoog), herstelpatronen, en concrete aanbevelingen voor de volgende sessie. Antwoord in maximaal 80 woorden. Geen inleiding, geen afsluiting, direct to the point.';
    }
    else if (page === 'voeding') {
      if (!recentNutr.length) return res.json({ text: 'Log eerst voedingsdata om voedingsadvies te activeren.', cached: false, empty: true });
      dataForHash = JSON.stringify({ nutr: recentNutr.slice(0,7).map(([d])=>d) });
      const nutrLines = recentNutr.slice(0,7).map(([d,v])=>`${d}: ${v.kcal||'–'} kcal, ${v.protein||'–'}g eiwit, ${v.carbs||'–'}g koolhydraten, ${v.fat||'–'}g vet`).join('\n');
      const n7 = recentNutr.slice(0,7);
      const avgKcal = n7.length ? Math.round(n7.reduce((s,[,v])=>s+(v.kcal||0),0)/n7.length) : '–';
      const avgProt = n7.length ? Math.round(n7.reduce((s,[,v])=>s+(v.protein||0),0)/n7.length) : '–';
      context = `Voeding laatste 7 dagen:\n${nutrLines}\nGemiddeld: ${avgKcal} kcal/dag, ${avgProt}g eiwit/dag
Huidig gewicht: ${canonicalWeight||'–'} kg | Doel: ${canonicalWeightTarget} kg
Maaltijdtijden: ontbijt ${mealTimings.weekday.breakfast}, lunch ${mealTimings.weekday.lunch}, diner ${mealTimings.weekday.dinner}
CTL (activiteitenniveau): ${m.ctl||'–'}`;
      systemPrompt += ' Analyseer de voeding van de afgelopen week: eiwitinname vs. lichaamsgewicht, caloriebalans tov het doel, en geef concrete aanbevelingen voor timing en macroverdeling. Antwoord in maximaal 80 woorden. Geen inleiding, geen afsluiting, direct to the point.';
    }
    else if (page === 'week') {
      if (!fullState) return res.json({ text: 'Sync trainingsdata om weekanalyse te genereren.', cached: false, empty: true });
      dataForHash = JSON.stringify({ m, todayStr });
      const n7 = recentNutr.slice(0,7);
      const avgKcalWk = n7.length ? Math.round(n7.reduce((s,[,v])=>s+(v.kcal||0),0)/n7.length) : '–';
      context = `Weekoverzicht — ${todayStr}:
ATL: ${m.atl||'–'} | CTL: ${m.ctl||'–'} | TSB: ${m.tsb||'–'} | ACWR: ${m.acwr||'–'} | Monotony: ${m.monotony||'–'}
Wekelijkse load: ${m.weeklyLoad||'–'} ETL | Overreaching: ${fullState?.overreaching?.level||'geen'}
Voeding deze week gem.: ${avgKcalWk} kcal/dag
Gewicht: ${canonicalWeight||'–'} kg | Doel: ${canonicalWeightTarget} kg
Vaste sessies: ${describeFixedSessions(data.patterns)||'–'}
Doel: ${data.goals?.primary||'–'}`;
      systemPrompt += ' Geef een weekanalyse: belasting deze week tov chronische, ACWR acceptabel, sterkste en zwakste punten, en optimale focus voor de komende 7 dagen. Antwoord in maximaal 80 woorden. Geen inleiding, geen afsluiting, direct to the point.';
    }
    else if (page === 'weekplanning') {
      maxTokens = 400;

      if (req.body?.generateSessions === true) {
        const result = await runWeekplanGeneration();
        return res.json(result);
      }
      // ── end generateSessions ───────────────────────────────────────────────

      const upcomingGym = Object.entries(weekPlan)
        .filter(([d]) => { const diff = (new Date(d)-new Date(todayStr))/86400000; return diff >= -1 && diff <= 7; })
        .sort(([a],[b]) => a.localeCompare(b))
        .flatMap(([d,ss]) => (ss||[]).filter(s=>s.type==='gym').map(s=>`${d}: gym ${s.split||'?'} ${s.duration}min`));
      const fourWeeksAgo = new Date(todayStr); fourWeeksAgo.setDate(fourWeeksAgo.getDate()-28);
      const recentHevy = (hevyWkts||[])
        .filter(w => new Date(w.start_time) >= fourWeeksAgo)
        .sort((a,b) => new Date(b.start_time)-new Date(a.start_time))
        .slice(0, 20)
        .map(w => `${w.start_time?.split('T')[0]||'–'}: ${w.title||w.name||'Workout'} ${w.duration_seconds?Math.round(w.duration_seconds/60)+'min':''}`);
      dataForHash = JSON.stringify({ weekPlan: Object.keys(weekPlan).sort().slice(-7), m, todayStr, hevyCount: recentHevy.length });
      context = `Datum: ${todayStr}
ATL: ${m.atl||'–'} | CTL: ${m.ctl||'–'} | TSB: ${m.tsb||'–'} | Overreaching: ${fullState?.overreaching?.level||'geen'}
Geplande gymsessies komende week:\n${upcomingGym.join('\n')||'Geen gymsessies gepland'}
Hevy workouts afgelopen 4 weken:\n${recentHevy.join('\n')||'Geen data'}
Vaste sessies: ${describeFixedSessions(data.patterns)||'–'}
Doel: ${data.goals?.primary||'–'}`;
      systemPrompt = 'Je bent een periodiseringsexpert. De atleet volgt een vaste PPL-split (Push/Pull/Legs). Je mag de volgorde van gymdagen onderling aanpassen als dat beter uitkomt met de fietstrainingen (bijv. Legs niet de dag voor een zware fietsrit), maar plan altijd exact de gymsessies die al ingepland staan — nooit een andere split dan Push, Pull of Legs, nooit een extra gymsessie toevoegen of verwijderen. Je mag alleen fietstrainingen inplannen op dagen waar cycling=true staat in de beschikbaarheid. Houd rekening met het interferentierisico: plan geen zware fietstraining op de dag na een Legs-sessie, en verschuif bij voorkeur Legs naar na een rustdag of lichte fietsdag. Antwoord in maximaal 150 woorden. Geen inleiding, direct beginnen met de analyse.';
    }
    else if (page === 'trends') {
      if (acts.length < 10) return res.json({ text: 'Sync de volledige trainingshistory voor trendanalyse.', cached: false, empty: true });
      dataForHash = JSON.stringify({ ctl: m.ctl, atl: m.atl, todayStr, actsCount: acts.length });
      const n7 = recentNutr.slice(0,7);
      const avgKcal7 = n7.length ? Math.round(n7.reduce((s,[,v])=>s+(v.kcal||0),0)/n7.length) : '–';
      context = `Trainingsdata: ${acts.length} activiteiten totaal
ATL: ${m.atl||'–'} | CTL: ${m.ctl||'–'} | TSB: ${m.tsb||'–'}
Weekbelasting nu: ${m.weeklyLoad||'–'} ETL
FTP (rolling): ${fullState?.ftpInfo?.ftp||settings.ftp||'–'}W
Gewicht trend: ${recentWt.slice(0,4).map(([d,v])=>`${d}: ${v}kg`).join(', ')||'–'}
Voeding gem. (7d): ${avgKcal7} kcal/dag
Doel: ${data.goals?.primary||'–'}`;
      systemPrompt += ' Geef een trendanalyse: is fitheid (CTL) stijgend of dalend, wat zegt TSB over recente belasting, welke aanpassingen zijn aanbevolen voor het komende kwartaal? Antwoord in maximaal 80 woorden. Geen inleiding, geen afsluiting, direct to the point.';
    }
    else if (page === 'voorspelling') {
      ttlHours = 24;
      if (acts.length < 30) return res.json({ text: 'Minimaal 30 activiteiten nodig voor betrouwbare prognose.', cached: false, empty: true });
      dataForHash = JSON.stringify({ ctl: m.ctl, actsCount: acts.length, todayStr, goals: data.goals });
      context = `Trainingsdata: ${acts.length} activiteiten
Huidige status: CTL ${m.ctl||'–'}, ATL ${m.atl||'–'}, TSB ${m.tsb||'–'}
FTP: ${fullState?.ftpInfo?.ftp||settings.ftp||'–'}W
Gewicht: ${canonicalWeight||'–'} kg | Doel: ${canonicalWeightTarget} kg
Tijdlijn: ${data.goals?.timeline||'–'} | Doel: ${data.goals?.primary||'–'}`;
      maxTokens = 500;
      systemPrompt += ' Geef een 12-weken prognose: verwachte CTL-groei bij consistent trainen, wanneer bereikt de atleet de doelen, welke risico\'s (overtraining, blessure) verwacht je? Geef streefwaarden (CTL, gewicht, FTP) per maand. Antwoord in maximaal 200 woorden. Geen inleiding, geen afsluiting, direct to the point.';
    }
    else {
      return res.status(400).json({ error: 'Onbekende pagina: ' + page });
    }

    // ── Gedeelde plan-context: injecteer het deterministische plan als vaste input ──
    const PLAN_INJECT_PAGES = new Set(['vandaag', 'integratie', 'activiteiten', 'voeding', 'week', 'weekplanning', 'trends', 'voorspelling']);
    if (PLAN_INJECT_PAGES.has(page)) {
      const planInfo = buildPrescriptionBlock(weekPlan, data.planSkeleton, fullState?.trainingPlan, todayStr);
      if (planInfo.active) {
        context      = planInfo.text + '\n\n' + context;
        systemPrompt = PLAN_PREAMBLE + '\n' + systemPrompt + (PLAN_PAGE_TASKS[page] ? '\n' + PLAN_PAGE_TASKS[page] : '');
        dataForHash += '|plan:' + planInfo.seed;
        dataForHash += '|w:' + (canonicalWeight || '');
        maxTokens    = Math.max(maxTokens, 220);
      }
    }

    // Cache check
    const hash = simpleHash(dataForHash);
    const cached = data.aiInsights[page];
    if (!force && cached && cached.hash === hash && (Date.now() - cached.ts) < ttlHours * 3600000) {
      const hit = cached.briefing ? { briefing: cached.briefing, text: cached.text } : { text: cached.text };
      return res.json({ ...hit, cached: true, cachedAt: cached.ts });
    }

    // Check API key
    if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY.includes('jouw')) {
      return res.json({ text: 'ANTHROPIC_API_KEY niet ingesteld in .env.', cached: false, empty: true });
    }

    // Call Claude
    const resp = await axios.post('https://api.anthropic.com/v1/messages', {
      model: ANTHROPIC_MODEL, ...ANTHROPIC_THINKING,
      max_tokens: maxTokens,
      system: systemPrompt,
      messages: [{ role: 'user', content: context }]
    }, {
      headers: {
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json'
      }
    });

    const text = anthropicText(resp.data) || 'Geen inzicht gegenereerd.';

    let payload = { text };
    if (page === 'vandaag') {
      const parsed = parseBriefingJSON(text);
      if (parsed) payload = { briefing: parsed, text: parsed.body };
    }

    const freshUser = await getDefaultUser();
    const updatedInsights = { ...(freshUser.ai_insights || {}) };
    updatedInsights[page] = { ...payload, hash, ts: Date.now() };
    await saveUserFields(freshUser.id, { ai_insights: updatedInsights });

    res.json({ ...payload, cached: false });
  } catch(err) {
    console.error('insights error:', err.response?.data || err.message);
    res.status(500).json({ error: 'Inzicht genereren mislukt: ' + (err.response?.data?.error?.message || err.message) });
  }
});

// ── Goals endpoint ────────────────────────────────────────────────────────────

app.post('/api/goals', async (req, res) => {
  try {
    const user = await getDefaultUser();
    const goals = { ...(user.goals || {}), ...req.body };
    await saveUserFields(user.id, { goals });
    res.json({ ok: true });
  } catch(err) { res.status(500).json({ error: err.message }); }
});

// ── Doelen met A/B/C-prioriteit (C8) ─────────────────────────────────────────
// Opslag in de goals-tabel. Validatie via engine.normalizeGoalEvents, zodat
// server en engine dezelfde regels hanteren. Elk antwoord geeft de hele lijst
// plus de waarschuwingen (A-doelen dichter dan 12 weken op elkaar).
async function goalEventsResponse(userId) {
  const events = await getGoalEvents(userId);
  const todayISO = new Date().toISOString().split('T')[0];
  return { goalEvents: events, goalWarnings: engine.goalEventWarnings(events, todayISO) };
}
function parseGoalEvent(body) {
  const [e] = engine.normalizeGoalEvents([body || {}]);
  return e || null;
}

app.get('/api/goal-events', async (req, res) => {
  try {
    const user = await getDefaultUser();
    res.json(await goalEventsResponse(user.id));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/goal-events', async (req, res) => {
  try {
    const e = parseGoalEvent(req.body);
    if (!e) return res.status(400).json({ error: 'Kies een datum en een prioriteit A, B of C' });
    const user = await getDefaultUser();
    await insertGoalEvent(user.id, e);
    res.json(await goalEventsResponse(user.id));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put('/api/goal-events/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const e = parseGoalEvent(req.body);
    if (!Number.isInteger(id) || !e) return res.status(400).json({ error: 'Kies een datum en een prioriteit A, B of C' });
    const user = await getDefaultUser();
    if (!(await updateGoalEvent(user.id, id, e))) return res.status(404).json({ error: 'Doel niet gevonden' });
    res.json(await goalEventsResponse(user.id));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/goal-events/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Ongeldig doel' });
    const user = await getDefaultUser();
    if (!(await deleteGoalEvent(user.id, id))) return res.status(404).json({ error: 'Doel niet gevonden' });
    res.json(await goalEventsResponse(user.id));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Planning-tab: read-only overzicht van de macrocyclus (M4) ────────────────
// Rekent met dezelfde invoer als runWeekplanGeneration (goalsToGoalSet,
// weekCapacity of slots als urenbudget, athlete params) maar schrijft niets.
app.get('/api/plan/overview', async (req, res) => {
  try {
    const nowMs    = Date.now();
    const todayISO = new Date(nowMs).toISOString().split('T')[0];
    const monday   = getMondayOf(todayISO);
    const sunday   = addDaysISO(monday, 6);

    const user = await getDefaultUser();
    const [activities, hevyWorkouts, weight, nutrition, sleep, dbSlots] = await Promise.all([
      getActivitiesLite(user.id),
      getHevyWorkouts(user.id),
      getWeightMap(user.id),
      getNutrition(user.id),
      getSleep(user.id),
      getAvailabilitySlots(user.id, monday, sunday),
    ]);
    const settings = user.settings || {};
    const goals    = user.goals    || {};
    const inputs   = await planInputs(user, dbSlots);
    const engineData = { sleep, goals, settings, patterns: user.patterns || [], weekAvailability: user.week_availability || {},
                         athleteParams: inputs.athleteParams, planWeeklyHours: inputs.planWeeklyHours, goalEvents: inputs.goalEvents };
    const state = engine.computeFullState(activities, hevyWorkouts, weight, nutrition,
                                          user.week_plan || {}, settings, engineData, nowMs);
    const tp = state.trainingPlan;
    const ctl = state.enduranceMetrics?.ctl ?? 0;
    // C8: eventDate = het eerstvolgende A-doel (of het laatste verlopen).
    const effGoals = engine.effectiveGoals(goals, inputs.goalEvents, nowMs);
    const goalSet = goalsToGoalSet(effGoals, state.currentWeight, nowMs, inputs.goalEvents);
    const macrocycle = buildMacrocycle(goalSet, tp, nowMs);

    res.json({
      today: todayISO,
      monday,
      mode: resolveModeInfo(effGoals, state.currentWeight, nowMs),
      event: effGoals.eventDate ? { name: effGoals.eventName || '', date: effGoals.eventDate } : null,
      goalEvents: tp.events || [],
      goalWarnings: tp.goalWarnings || [],
      weightTarget: goals.weightTarget || null,
      weightGoal: weightGoalInfo(goals, state.currentWeight, todayISO),
      currentWeight: state.currentWeight ?? null,
      macroTargets: state.nutritionSummary?.macroTargets ?? null,
      ctl: Math.round(ctl),
      weeklyHours: tp.weeklyHours != null ? Math.round(tp.weeklyHours * 10) / 10 : null,
      budgetSource: tp.budgetSource,
      cadence: tp.cadence,
      weeksToEvent: tp.weeksToEvent,
      macrocycle,
      load: weeklyLoadTotals(state.enduranceDailyETL, monday, todayISO, 8),
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Week plan generation ──────────────────────────────────────────────────────

  // Een sessie is vervangbaar door een nieuwe generate-run als hij door de
  // planner is gezet, nog niet uitgevoerd of overgeslagen is, en binnen het
  // vooruitkijkende venster valt. Alles daarbuiten (verleden, handmatig,
  // uitgevoerd, unplanned) blijft ongewijzigd bezetting en interferentiebron
  // — dat is de reden dat solveWeek zijn eigen output nooit als bestaand
  // terugkrijgt en opnieuw genereren geen no-op wordt.
  function isReplaceableSession(s, date, monday, sunday, todayISO) {
    return s.source === 'planner' && s.aiGenerated && s.completionScore === undefined &&
      !s.missed && !s.unplanned && date >= monday && date <= sunday && date >= todayISO;
  }

  async function runWeekplanGeneration() {
    const nowMs    = Date.now(); // enige klok-aanroep; alles eronder krijgt nowMs door
    const todayISO = new Date(nowMs).toISOString().split('T')[0];
    const monday   = getMondayOf(todayISO);
    const sunday   = new Date(new Date(monday + 'T00:00:00Z').getTime() + 6 * 86400000).toISOString().split('T')[0];

    const user = await getDefaultUser();
    const [allActivities, hevyWorkouts, weight, nutrition, sleep, dbSlots] = await Promise.all([
      getActivities(user.id),
      getHevyWorkouts(user.id),
      getWeightMap(user.id),
      getNutrition(user.id),
      getSleep(user.id),
      getAvailabilitySlots(user.id, monday, sunday),
    ]);
    const settings  = user.settings  || {};
    const goals     = user.goals     || {};
    const patterns  = user.patterns  || [];

    // Beschikbaarheid: dezelfde adapter als GET /api/availability-slots, geen
    // tweede adapter bouwen (C5b-besluitlog).
    const slots = mergeAvailabilityView(dbSlots, user.week_availability || {}, monday, sunday);
    if (!slots.length) return { sessions: [], message: 'Geen beschikbare slots ingesteld.' };

    const inputs = await planInputs(user, dbSlots);
    const engineData = { sleep, goals, settings, patterns, weekAvailability: user.week_availability || {},
                         athleteParams: inputs.athleteParams, planWeeklyHours: inputs.planWeeklyHours, goalEvents: inputs.goalEvents };
    const state = engine.computeFullState(allActivities, hevyWorkouts, weight, nutrition,
                                          user.week_plan || {}, settings, engineData, nowMs);

    const ftp    = state.ftpInfo?.ftp || settings.ftp || 280;
    const params = inputs.athleteParams;

    // Weekrij: fase, blokweek, herstel, taper, weekdoel en verdeling uit de
    // engine (C5j); buildMacrocycle voegt alleen de sessieverdeling toe.
    const goalSet = goalsToGoalSet(engine.effectiveGoals(goals, inputs.goalEvents, nowMs), state.currentWeight, nowMs, inputs.goalEvents);
    const mesoRows = buildMacrocycle(goalSet, state.trainingPlan, nowMs);
    const meso = mesoRows[0];
    if (!meso || meso.week_start !== monday) return { sessions: [], message: 'Geen macrocyclus kon worden opgebouwd.' };

    // Solverstate: eerste consumenten van longestRunDistance, computeRunAcwr
    // en runMinutesInWeek — die functies bestaan sinds R5 en hadden tot nu
    // toe nul aanroepers.
    const vorigeMaandag = new Date(new Date(monday + 'T00:00:00Z').getTime() - 7 * 86400000).toISOString().split('T')[0];
    const solverState = {
      ftp,
      thresholdPace: settings.thresholdPace,
      runBaseline: engine.longestRunDistance(allActivities, todayISO),
      runAcwr: engine.computeRunAcwr(state.runningDailyETL, todayISO),
      lastWeekRunMinutes: engine.runMinutesInWeek(allActivities, vorigeMaandag),
      // C5m: beenbelasting uit Hevy voor het fietsplafond.
      hevyWorkouts,
      templatesById: inputs.templatesById,
    };

    // M4b: vaste sessies eerst in het weekplan, zodat solveWeek ze als
    // bestaande sessies krijgt en eromheen plant.
    const wpWithFixed = applyFixedSessions(user.week_plan || {}, patterns, monday, todayISO);
    const existingSessions = {};
    for (const [date, sessOnDate] of Object.entries(wpWithFixed)) {
      const kept = (sessOnDate || []).filter(s => !isReplaceableSession(s, date, monday, sunday, todayISO));
      if (kept.length) existingSessions[date] = kept;
    }

    const plan = solveWeek(meso, slots, solverState, existingSessions, params, nowMs);

    // Defensieve write: verse user vlak voor de merge.
    const freshUser = await getDefaultUser();
    const updatedWp = applyFixedSessions(freshUser.week_plan || {}, freshUser.patterns || [], monday, todayISO);
    for (const [date, sessOnDate] of Object.entries(updatedWp)) {
      updatedWp[date] = (sessOnDate || []).filter(s => !isReplaceableSession(s, date, monday, sunday, todayISO));
    }
    Object.entries(plan.sessions).forEach(([date, newSessions]) => {
      updatedWp[date] = [...(updatedWp[date] || []), ...newSessions];
    });

    const summary = summarizeWeek(plan.prescriptions);
    // Alleen wat de planner deze week werkelijk neerzette; fase, blokweek,
    // weekdoel en verdeling leest iedereen uit engine trainingPlan (C5j).
    const skeleton = {
      weekStart: monday,
      plannedTSS: summary.weeklyTSSTarget,
      realizedDistribution: summary.realizedDistribution,
      tidMinutes: summary.tidMinutes,
      diagnostics: plan.diagnostics,
    };

    const planInvalidatePages = ['vandaag', 'integratie', 'activiteiten', 'voeding', 'week', 'weekplanning', 'trends', 'voorspelling'];
    const wipedInsights = { ...(freshUser.ai_insights || {}) };
    planInvalidatePages.forEach(k => { delete wipedInsights[k]; });
    await saveUserFields(freshUser.id, { week_plan: updatedWp, plan_skeleton: skeleton, ai_insights: wipedInsights });

    // Prescriptions verrijken met run-id en belief-state, dan wegschrijven.
    const runId = crypto.randomUUID();
    const plannerParams = {
      athleteParams: params,
      metricsAtPlan: state.enduranceMetrics
        ? { ctl: state.enduranceMetrics.ctl, atl: state.enduranceMetrics.atl,
            tsb: state.enduranceMetrics.tsb, acwr: state.enduranceMetrics.acwr }
        : null,
      skeleton,
    };
    if (plan.prescriptions.length) {
      // Venster begint bij VANDAAG, niet bij de maandag van de week: het plan
      // schrijft alleen vanaf vandaag voor, en verstreken voorschriften moeten
      // actief blijven zodat reconcilePrescriptions ze nog kan matchen of als
      // missed markeren. Het einde is wel de zondag van de planweek.
      const dates = plan.prescriptions.map(p => p.prescribed_date);
      const { windowStart, windowEnd } = computePlanWindow(dates, nowMs);
      if (windowStart > windowEnd) {
        console.warn(`replaceActivePrescriptions overgeslagen: leeg venster (${windowStart}..${windowEnd})`);
      } else {
        try {
          const r = await replaceActivePrescriptions(
            freshUser.id, plan.prescriptions, windowStart, windowEnd,
            { plan_run_id: runId, planner_params: plannerParams }
          );
          console.log(`prescriptions: ${r.inserted} nieuw, ${r.superseded} superseded (${windowStart}..${windowEnd})`);
        } catch (e) {
          console.error('replaceActivePrescriptions mislukt:', e.message);
          throw e;   // niet stilzwijgend doorlopen: het plan is dan inconsistent
        }
      }
    }

    const sessions = Object.values(plan.sessions).flat();
    const modalityCounts = sessions.reduce((acc, s) => {
      const m = sessionModality(s);
      acc[m] = (acc[m] || 0) + 1;
      return acc;
    }, {});
    console.log(`weekplan sessies per modaliteit: ${JSON.stringify(modalityCounts)}`);

    return { sessions, skeleton };
  }

app.post('/api/weekplan/generate', async (req, res) => {
    try {
      const result = await runWeekplanGeneration();
      res.json(result);
    } catch (err) {
      console.error('/api/weekplan/generate:', err.message, err.stack);
      res.status(500).json({ error: err.message });
    }
  });

// ── Strava Webhooks ───────────────────────────────────────────────────────────

app.get('/webhook/strava', (req, res) => {
  const verifyToken = process.env.STRAVA_VERIFY_TOKEN;
  if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === verifyToken) {
    return res.status(200).json({ 'hub.challenge': req.query['hub.challenge'] });
  }
  res.sendStatus(403);
});

app.post('/webhook/strava', (req, res) => {
  res.status(200).send('OK');

  const { object_type, aspect_type, object_id } = req.body || {};
  if (object_type !== 'activity' || (aspect_type !== 'create' && aspect_type !== 'update')) return;

  (async () => {
    try {
      if (aspect_type === 'create') {
        const user = await getDefaultUser();
        const userId = user.id;
        const token = await getStravaToken();
        const { data: activity } = await axios.get(
          `https://www.strava.com/api/v3/activities/${object_id}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );

        const existingActivities = await getActivities(userId);
        if (!existingActivities.some(a => a.id === activity.id)) {
          assignPowerSource(activity);
          await upsertActivity(userId, activity);

          const allActivities = await getActivities(userId);
          const calibration = engine.computeCalibrationFactor(allActivities, user.settings || {});
          await saveUserFields(userId, {
            settings:    { ...(user.settings || {}), sufferToTSSFactor: calibration.factor, lastSync: new Date().toISOString() },
            calibration,
          });

          // Naweeën — verse user na cache-invalidatie door saveUserFields
          const freshUser = await getDefaultUser();
          const [hevyWorkouts, weight, nutrition, sleep] = await Promise.all([
            getHevyWorkouts(userId),
            getWeightMap(userId),
            getNutrition(userId),
            getSleep(userId),
          ]);
          const data = {
            activityCache: { lastSync: freshUser.settings?.lastSync, activities: allActivities },
            hevyWorkouts,
            weight,
            nutrition,
            sleep,
            weekPlan:         freshUser.week_plan         || {},
            settings:         freshUser.settings          || {},
            calibration:      freshUser.calibration        || { factor: 1.0, count: 0, reliable: false },
            goals:            freshUser.goals              || {},
            patterns:         freshUser.patterns           || [],
            aiInsights:       freshUser.ai_insights        || {},
            weekAvailability: freshUser.week_availability  || {},
          };
          try { Object.assign(data, await planInputs(freshUser)); } catch (e) { console.warn('planInputs (webhook):', e.message); }

          const wp1 = await matchPlannedToActual(data);
          data.weekPlan = wp1;

          let wbState = {};
          let finalWeekPlan = wp1;
          try {
            wbState = engine.computeFullState(allActivities, data.hevyWorkouts, data.weight, data.nutrition, data.weekPlan, data.settings, data);
            finalWeekPlan = await adjustCurrentWeek(data, wbState);
          } catch(e) { console.warn('adjustCurrentWeek (webhook):', e.message); }

          await saveUserFields(userId, { week_plan: finalWeekPlan });
          try { await reconcilePrescriptions(data, wbState, userId); } catch(e) { console.warn('reconcile (webhook):', e.message); }
          processThresholdPeaksBacklog().catch(e => console.warn('Drempelpieken (webhook):', e.message));
        }
      }
    } catch (err) {
      console.error('Webhook verwerking mislukt:', err.message);
    }
  })();
});

app.get('/activity/:id', (req, res) => {
  res.sendFile(path.join(__dirname, 'activity-detail', 'dist', 'index.html'));
});

app.get('/workout/:id', (req, res) => {
  res.type('html').send(INDEX_HTML);
});

// ── Beheerscherm: leesendpoints ─────────────────────────────────────────────
app.get('/api/admin/waitlist', async (req, res) => {
  try {
    const limit = Number(req.query.limit);
    const offset = Number(req.query.offset);
    const [stats, rows] = await Promise.all([
      waitlistStats(),
      listWaitlist({
        limit: Number.isNaN(limit) ? undefined : limit,
        offset: Number.isNaN(offset) ? undefined : offset,
      }),
    ]);
    res.json({ stats, rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/waitlist.csv', async (req, res) => {
  try {
    const rows = await listWaitlist({ limit: 2000 });
    const csv = toCsv(rows, [
      { key: 'created_at', label: 'created_at' },
      { key: 'email', label: 'email' },
      { key: 'sport', label: 'sport' },
      { key: 'note', label: 'note' },
      { key: 'source', label: 'source' },
    ]);
    const filename = `peakform-wachtlijst-${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send('﻿' + csv);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/integraties', async (req, res) => {
  try {
    // Leest alleen de bestaande cache en env; lokt bewust geen tokenrefresh
    // (externe call) uit zoals de Strava-tokenfunctie verderop in dit bestand.
    const nowSec = Math.floor(Date.now() / 1000);
    const tokenInCache = !!stravaCache.accessToken;
    const strava = {
      tokenInCache,
      expiresAt: tokenInCache ? new Date(stravaCache.expiresAt * 1000).toISOString() : null,
      secondsRemaining: tokenInCache ? stravaCache.expiresAt - nowSec : null,
      refreshTokenConfigured: !!process.env.STRAVA_REFRESH_TOKEN,
      clientIdConfigured: !!process.env.STRAVA_CLIENT_ID,
      verifyTokenConfigured: !!process.env.STRAVA_VERIFY_TOKEN,
    };

    const user = await getDefaultUser();
    const lastSyncValue = user.settings?.lastSync || null;
    const lastSync = {
      value: lastSyncValue,
      secondsAgo: lastSyncValue ? Math.floor((Date.now() - new Date(lastSyncValue).getTime()) / 1000) : null,
    };

    const stats = await integrationStats(user.id);

    res.json({
      strava,
      lastSync,
      activiteiten: stats.activiteiten,
      hevy: {
        ...stats.hevy,
        pageSize: 10, // De Hevy-API kapt boven pageSize 10 stilzwijgend af; dit veld maakt die invariant zichtbaar.
        apiKeyConfigured: !!process.env.HEVY_API_KEY,
      },
      streams: stats.streams,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Eenmalige migratie: data.json → Postgres ──────────────────────────────────
app.post('/api/admin/migrate-to-postgres', async (req, res) => {
  if (!pool) return res.status(500).json({ error: 'Geen database geconfigureerd' });
  if (req.body?.confirm !== 'MIGRATE') return res.status(400).json({ error: 'Bevestiging vereist' });
  if (!process.env.AUTH_USERNAME || !process.env.AUTH_PASSWORD_HASH) {
    return res.status(500).json({ error: 'AUTH_USERNAME of AUTH_PASSWORD_HASH niet geconfigureerd' });
  }

  const data = await loadData();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Stap A: gebruiker seeden
    const userResult = await client.query(
      `INSERT INTO users (username, password_hash, goals, patterns, settings, week_plan, ai_insights, week_availability, calibration)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (username) DO UPDATE SET
         goals             = EXCLUDED.goals,
         patterns          = EXCLUDED.patterns,
         settings          = EXCLUDED.settings,
         week_plan         = EXCLUDED.week_plan,
         ai_insights       = EXCLUDED.ai_insights,
         week_availability = EXCLUDED.week_availability,
         calibration       = EXCLUDED.calibration
       RETURNING id`,
      [
        process.env.AUTH_USERNAME,
        process.env.AUTH_PASSWORD_HASH,
        JSON.stringify(data.goals            || {}),
        JSON.stringify(data.patterns         || []),
        JSON.stringify(data.settings         || {}),
        JSON.stringify(data.weekPlan         || {}),
        JSON.stringify(data.aiInsights       || {}),
        JSON.stringify(data.weekAvailability || {}),
        JSON.stringify(data.calibration      || {}),
      ]
    );
    const userId = userResult.rows[0].id;

    // Stap B: activiteiten
    let activities = 0;
    for (const a of (data.activityCache?.activities || [])) {
      const mmpVal = data.mmpCache?.[String(a.id)] ? JSON.stringify(data.mmpCache[String(a.id)]) : null;
      await client.query(
        `INSERT INTO activities
           (user_id, strava_id, start_date, type, moving_time, average_watts,
            weighted_average_watts, suffer_score, device_watts, power_source,
            tss, tss_source, raw, mmp, streams)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         ON CONFLICT (user_id, strava_id) DO UPDATE SET
           start_date             = EXCLUDED.start_date,
           type                   = EXCLUDED.type,
           moving_time            = EXCLUDED.moving_time,
           average_watts          = EXCLUDED.average_watts,
           weighted_average_watts = EXCLUDED.weighted_average_watts,
           suffer_score           = EXCLUDED.suffer_score,
           device_watts           = EXCLUDED.device_watts,
           power_source           = EXCLUDED.power_source,
           tss                    = EXCLUDED.tss,
           tss_source             = EXCLUDED.tss_source,
           raw                    = EXCLUDED.raw,
           mmp                    = EXCLUDED.mmp,
           streams                = EXCLUDED.streams`,
        [
          userId, a.id, a.start_date, a.type, a.moving_time,
          a.average_watts, a.weighted_average_watts, a.suffer_score,
          a.device_watts, a.powerSource,
          a.tss ?? null, a.tss_source ?? null,
          JSON.stringify(a), mmpVal, null,
        ]
      );
      activities++;
    }

    // Stap C: gewicht
    let weights = 0;
    for (const [date, value] of Object.entries(data.weight || {})) {
      const kg = parseFloat(value);
      if (isNaN(kg)) continue;
      await client.query(
        `INSERT INTO weights (user_id, date, weight_kg, source)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (user_id, date) DO UPDATE SET weight_kg = EXCLUDED.weight_kg, source = EXCLUDED.source`,
        [userId, date, kg, null]
      );
      weights++;
    }

    // Stap D: slaap
    let sleep = 0;
    for (const [date, obj] of Object.entries(data.sleep || {})) {
      await client.query(
        `INSERT INTO sleep (user_id, date, hours, quality, source)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (user_id, date) DO UPDATE SET hours = EXCLUDED.hours, quality = EXCLUDED.quality, source = EXCLUDED.source`,
        [userId, date, obj.hours, obj.quality ?? null, obj.source ?? null]
      );
      sleep++;
    }

    // Stap E: voeding
    let nutrition = 0;
    for (const [date, obj] of Object.entries(data.nutrition || {})) {
      await client.query(
        `INSERT INTO nutrition (user_id, date, kcal, protein_g, carbs_g, fat_g, raw)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (user_id, date) DO UPDATE SET
           kcal      = EXCLUDED.kcal,
           protein_g = EXCLUDED.protein_g,
           carbs_g   = EXCLUDED.carbs_g,
           fat_g     = EXCLUDED.fat_g,
           raw       = EXCLUDED.raw`,
        [userId, date, obj.kcal ?? null, obj.protein ?? null, obj.carbs ?? null, obj.fat ?? null, JSON.stringify(obj)]
      );
      nutrition++;
    }

    // Stap F: Hevy workouts
    let hevy = 0;
    for (const w of (data.hevyWorkouts || [])) {
      await client.query(
        `INSERT INTO hevy_workouts (user_id, hevy_id, start_date, raw)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (user_id, hevy_id) DO UPDATE SET start_date = EXCLUDED.start_date, raw = EXCLUDED.raw`,
        [userId, w.id, w.start_time, JSON.stringify(w)]
      );
      hevy++;
    }

    await client.query('COMMIT');
    res.json({ ok: true, user_id: userId, activities, weights, sleep, nutrition, hevy });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('migrate-to-postgres mislukt:', err.message);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

(async () => {
  try {
    const data = await loadData();
    const versionBefore = data.schemaVersion;
    migrateData(data);

    // Eenmalige backfill powerSource voor gecachte activiteiten
    let backfilled = 0;
    (data.activityCache?.activities || []).forEach(a => {
      if (a.powerSource !== undefined) return;
      assignPowerSource(a);
      backfilled++;
    });
    if (backfilled > 0) console.info(`Startup backfill: powerSource gezet voor ${backfilled} activiteiten`);

    if (data.schemaVersion !== versionBefore || backfilled > 0) await saveData(data);
  } catch(e) { console.error('Startup migratie mislukt:', e.message); }
})();

app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Endpoint niet gevonden' });
  res.status(404).type('html').send(NOT_FOUND_HTML);
});

app.listen(PORT, () => {
  console.log(`\n⚡ Training Dashboard draait op http://localhost:${PORT}\n`);
  if (!process.env.STRAVA_CLIENT_SECRET || process.env.STRAVA_CLIENT_SECRET.includes('jouw')) console.warn('⚠️  Strava credentials niet ingesteld');
  if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY.includes('jouw')) console.warn('⚠️  Anthropic API key niet ingesteld');
  if (!AUTH_USERNAME || !AUTH_PASSWORD_HASH || !JWT_SECRET) console.warn('⚠️  AUTH_USERNAME / AUTH_PASSWORD_HASH / JWT_SECRET niet volledig ingesteld — auth uitgeschakeld');
  console.info(`Auth bypass: ${BYPASS_IPS.length} IP('s) geconfigureerd`);
  console.info(`Database: ${process.env.DATABASE_URL ? 'DATABASE_URL geconfigureerd' : 'geen DATABASE_URL — JSON-bestand is enige bron van waarheid'}`);
  initSchema()
    .then(() => migrateFixedSessions(normalizeFixedSessions))
    .then(n => { if (n) console.info(`Vaste sessies: patronen van ${n} gebruiker(s) gemigreerd`); })
    .then(() => migrateGoalEvents())
    .then(n => { if (n) console.info(`Doelen: legacy-event van ${n} gebruiker(s) omgezet naar een A-doel`); })
    .catch(err => console.error('DB schema-initialisatie mislukt:', err.message));
});
