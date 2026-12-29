require('dotenv').config();
const express = require('express');
const axios = require('axios');
const fs = require('fs').promises;
const path = require('path');
const multer = require('multer');
const bcrypt = require('bcryptjs'); // bcryptjs i.p.v. bcrypt: pure-JS, geen native compilatie nodig op Railway
const jwt = require('jsonwebtoken');
const { createAuth } = require('./auth');
const cookieParser = require('cookie-parser');
const compression = require('compression');
const crypto = require('crypto');
const engine = require('./engine');
const foodLog = require('./foodLog');
const kookboek = require('./kookboek');
const { activityLoads, strengthRows, feedRows } = require('./activityFeed');
const { READINESS_LIGHTER_BELOW } = require('./canonConstants.generated');
const { scoreWorkoutExecution, computeProgressionLevels, mergeProgressionLog, zoneWatts,
        WORKOUT_ENVIRONMENTS, rebuildForEnvironment } = require('./planner');
const { normalizeFixedSessions, applyFixedSessions, fixedRoleDetail, fixedDerivedRoles, fixedSkipNotes, refreshFixedInstances, fixedSessionConflicts, describeFixedSessions, buildMacrocycle, goalsToGoalSet, sessionModality, getMondayOf, computePlanWindow, stravaModality, linkSessionsToActual, sessionForPrescription, recomputeSessionLoad } = require('./planner');
const { getAthleteParams } = require('./athleteParams');
const { classifySession, classifySessionFromHR, computeWorkoutMuscleVolume, computeWorkoutStrengthSummary } = require('./engine');
const { initSchema, migrateFixedSessions, migrateGoalEvents, getGoalEvents, insertGoalEvent, updateGoalEvent, deleteGoalEvent, pool, query, getDefaultUser, getUserById, saveUserFields: saveUserFieldsRaw, saveUserSetting, getActivities, getActivitiesLite, getLatestActivityStartDate, upsertActivity, upsertActivityMMP, upsertActivityThresholdPeaks, getHevyWorkouts, upsertHevyWorkout, getWeightMap, getNutrition, getSleep, upsertNutrition, deleteNutrition, getFoodLogEntries, getFoodLogEntry, insertFoodLogEntry, updateFoodLogEntry, deleteFoodLogEntry, getRecentFoods, searchFoods, upsertSleep, upsertWeight, deleteWeight, getActivityStream, upsertActivityStream, insertPrescription, replaceActivePrescriptions, getActivePrescriptions, upsertSessionOutcome, setPrescriptionStatus, getOutcomeHistory, upsertExerciseTemplate, getExerciseTemplates, getCoachMessages, insertCoachMessage, getCoachMessage, getAskedProfileNodes, createCoachConversation, getCoachConversation, listCoachConversations, migrateCoachConversations, setCoachProposalStatus, updateCoachProposal, listCoachMemory, addCoachMemory, updateCoachMemory, deleteCoachMemory, applyCoachMemoryOps, setCoachMemoryLinks, setCoachMemoryExpiry, getAvailabilitySlots, replaceAvailabilitySlotsForDate, addToWaitlist, listWaitlist, waitlistStats, integrationStats, recordSourceEvent, listSourceEvents, getSourceLatest, applyGarminSync, getGarminDaily, getInputFingerprint, getIntegrationToken, saveIntegrationToken, getUserIntegration, listUserIntegrations, saveUserIntegration, deleteUserIntegration, findUserIdByStravaAthlete, listUserIdsWithIntegration, listUserIdsWithWeekPattern, getGoalPlan, saveGoalPlan, getCalendarFeed, findCalendarFeedUser, saveCalendarFeed, touchCalendarFeed, deleteCalendarFeed, dataCache } = require('./db');
const bronnen = require('./bronnen');
const garmin = require('./garmin');
const { createUserIntegrations } = require('./userIntegrations');
const integrations = require('./integrations');
const { STRAVA_API_BASE, STRAVA_OAUTH_TOKEN_URL } = require('./stravaApi');
const { buildFeed, emptyFeed, feedState, feedLag } = require('./calendarFeed');
const agendaProef = require('./agendaProef');
const { toCsv } = require('./csv');
const { suggestWeekPattern } = require('./weekSuggestion');
const { weeklyEnduranceHours, mergeAvailabilityView, parseWeekPattern, hasWeekPattern, dayFollowsPattern, mirrorDay } = require('./availability');
const { addDaysISO, weeklyLoadTotals, resolveModeInfo, weightGoalInfo, ceilingDatesForPlan, planDiagnostics } = require('./planOverview');
const planStart = require('./planStart');
const { skeletonForWeek, storeSkeleton, mergeWeek, planWeek, forecastWeeks } = require('./planWeek');
const { createAutoPlan, runRulesReady, isOwnerStrict } = require('./autoPlan');
const { createGoalPlan } = require('./goalPlan');
const { chooseTime, dayEffect, deriveDayTimes, forgetDate, parseDayTimes, withStartTimes } = require('./startTimes');
const { withoutRemoved } = require('./planAdjust');
const strengthPlan = require('./strengthPlan');
const strengthStart = require('./strengthStart');
const strengthWeek = require('./strengthWeek');
const { strengthLevel } = require('./strengthLibrary');
const { createHevyRoutines } = require('./hevyRoutines');
const coachReport = require('./coachReport');
const aiBlock = require('./aiBlock');
const aiUsageLib = require('./aiUsage');
const athleteProfileLib = require('./athleteProfile');
const { sessionCompliance } = require('./public/js/compliance.js');
const nutritionPhase = require('./nutritionPhase');
const coachChat = require('./coachChat');
const coachTools = require('./coachTools');
const coachMemory = require('./coachMemory');
const coachProfile = require('./coachProfile');
const coachIntake = require('./coachIntake');
const coachApply = require('./coachApply');
const coachData = require('./coachData');
const coachDataStore = require('./coachDataStore');
const dbModule = require('./db');
const account = require('./account');
const mailer = require('./mailer');
const { createLimiter } = require('./rateLimit');
const { maakGebruiker } = require('./scripts/maak-gebruiker');

// ── Cache-busted index HTML ───────────────────────────────────────────────────
const _fss = require('fs');
const _tokensHash = crypto.createHash('sha1').update(_fss.readFileSync(path.join(__dirname, 'public', 'css', 'tokens.css'))).digest('hex').slice(0, 10);
const _styleHash = crypto.createHash('sha1').update(_fss.readFileSync(path.join(__dirname, 'public', 'css', 'style.css'))).digest('hex').slice(0, 10);
// Elke lokale /css/ en /js/ in index.html krijgt een inhoudshash: zonder ?v=
// hield iOS Safari een oude components.css vast (geen glas, geen bergscène).
function bustLocalAssets(html) {
  return html.replace(/(href|src)="\/(css|js)\/([\w.-]+\.(?:css|js))(\?[^"]*)?"/g, (m, attr, dir, file) => {
    const fp = path.join(__dirname, 'public', dir, file);
    if (!_fss.existsSync(fp)) return m;
    const h = crypto.createHash('sha1').update(_fss.readFileSync(fp)).digest('hex').slice(0, 10);
    return `${attr}="/${dir}/${file}?v=${h}"`;
  });
}
const INDEX_HTML = bustLocalAssets(_fss.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8'));
const NOT_FOUND_HTML = _fss.readFileSync(path.join(__dirname, 'public', '404.html'), 'utf8')
  .replace(/\/css\/tokens\.css(\?[^"]*)?/g, `/css/tokens.css?v=${_tokensHash}`)
  .replace(/\/css\/style\.css(\?[^"]*)?/g, `/css/style.css?v=${_styleHash}`);
const LANDING_HTML = bustLocalAssets(_fss.readFileSync(path.join(__dirname, 'views', 'landing.html'), 'utf8'));
const LOGIN_HTML = bustLocalAssets(_fss.readFileSync(path.join(__dirname, 'public', 'login.html'), 'utf8'));
const SIGNUP_HTML = bustLocalAssets(_fss.readFileSync(path.join(__dirname, 'views', 'aanmelden.html'), 'utf8'));

const RECOVERY_HTML = bustLocalAssets(_fss.readFileSync(path.join(__dirname, 'views', 'herstel.html'), 'utf8'));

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
// MU4: de enige weg naar de Anthropic-API. Controleert eerst het maandbudget
// van de gebruiker (eigenaar onbegrensd), zet model en denkinstelling uit de
// centrale configuratie erin en registreert daarna tokens en kosten in ai_usage.
// purpose = korte naam van de functie, voor het overzicht in Instellingen.
const aiUsage = aiUsageLib.createAiUsage({ query: (...a) => query(...a) });
async function anthropicMessages(userId, purpose, body) {
  if (userId === null || userId === undefined) throw new Error('AI-aanroep zonder gebruiker');
  await aiUsage.assertBudget(userId, { isOwner: await isOwnerId(userId) });
  const r = await axios.post('https://api.anthropic.com/v1/messages', {
    model: ANTHROPIC_MODEL, ...ANTHROPIC_THINKING, ...body,
  }, { headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' } });
  try { await aiUsage.record(userId, purpose, r.data?.model || ANTHROPIC_MODEL, r.data?.usage); }
  catch (err) { console.warn('AI-gebruik registreren mislukt:', err.message); }
  return r.data;
}
async function callClaude({ userId, purpose, system, user, maxTokens = 600 }) {
  const data = await anthropicMessages(userId, purpose, { max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] });
  return anthropicText(data);
}
// Foutantwoord voor AI-routes: budget op = 429 met eigen melding.
function sendAiError(res, err, prefix = '') {
  if (err?.code === 'AI_BUDGET') return res.status(429).json({ error: err.message, aiBudget: true });
  return res.status(500).json({ error: prefix + (err.response?.data?.error?.message || err.message) });
}
// Naam voor in een prompt als Strava geen voornaam meegeeft.
function displayName(user) {
  const n = String(user?.username || '').trim();
  return n ? n[0].toUpperCase() + n.slice(1) : 'de atleet';
}
// Beschrijving van de atleet uit de eigen data (athleteProfile.js).
function athleteOf(activities, hevyWorkouts) {
  return athleteProfileLib.athleteProfile(activities, hevyWorkouts, new Date().toISOString().slice(0, 10));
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
  '/api/inlog-vergeten', '/api/herstel', '/api/herstel/controle', '/api/email-bevestigen',
];

const auth = createAuth({
  findUserByUsername: async (username) => {
    if (!pool) return null;
    const { rows } = await query('SELECT id, username, password_hash, session_version FROM users WHERE lower(username) = lower($1) ORDER BY (username = $1) DESC LIMIT 1', [username]);
    return rows[0] || null;
  },
  findUserById: async (id) => {
    if (!pool) return null;
    const { rows } = await query('SELECT id, username, session_version FROM users WHERE id = $1', [id]);
    return rows[0] || null;
  },
  getDefaultUserId: async () => {
    if (!pool) return null;
    try { return (await getDefaultUser()).id; } catch { return null; }
  },
  envUsername: AUTH_USERNAME,
  envPasswordHash: AUTH_PASSWORD_HASH,
  jwtSecret: JWT_SECRET,
  multiUser: process.env.MULTI_USER_LOGIN === '1',
  bcrypt,
  jwt,
});

function isBypassIp(req) {
  const clientIp = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip;
  return BYPASS_IPS.length > 0 && BYPASS_IPS.includes(clientIp);
}

// MU1: zet req.userId en req.username bij een geldige sessie. Een geldige
// login gaat altijd voor (AUD6): wie vanaf een bypass-IP als een ander is
// ingelogd, krijgt haar eigen gegevens. Zonder login is een bypass-IP de
// eigenaar (default user). → true bij een geldige sessie.
async function attachSession(req) {
  if (req.userId !== undefined) return true;
  const session = await auth.resolveToken(req.cookies?.peakform_session);
  if (!session) {
    if (!isBypassIp(req)) return false;
    req.userId = pool ? await getDefaultUser().then(u => u.id).catch(() => null) : null;
    req.username = AUTH_USERNAME || null;
    return true;
  }
  req.userId = session.userId;
  req.username = session.username;
  return true;
}

// MU2: de userrij van de ingelogde gebruiker. Routes lezen nooit
// getDefaultUser(); die is alleen nog voor de eigenaar (bypass-IP, webhook,
// achtergrondtimers en integraties met sleutels uit env).
function reqUser(req) {
  return getUserById(req.userId);
}

// De eigenaar is de default user (AUTH_USERNAME). Alleen hij valt terug op de
// env-sleutels en het oude Strava-token (userIntegrations.js); een andere
// gebruiker heeft uitsluitend haar eigen koppelingen.
async function isOwnerId(userId) {
  if (userId === null || userId === undefined) return false;
  try { return String((await getDefaultUser()).id) === String(userId); }
  catch { return false; }
}

async function requireOwner(req, res, next) {
  try {
    if (await isOwnerId(req.userId)) return next();
    return res.status(403).json({ error: 'Alleen voor de eigenaar' });
  } catch (err) { return next(err); }
}

app.use(async (req, res, next) => {
  // Alleen HTML-pagina's en API-aanroepen vereisen een sessie; statische
  // assets (CSS, JS, afbeeldingen) mogen altijd door. De rootroute regelt
  // haar eigen sessiecheck (zie app.get('/', ...)), want die redirect naar
  // /welkom in plaats van /login.html.
  const needsAuth = req.path.endsWith('.html') || req.path.startsWith('/api/');
  if (!needsAuth) return next();
  if (AUTH_EXCLUDED.includes(req.path)) return next();
  try {
    if (await attachSession(req)) return next();
  } catch (err) {
    return next(err);
  }
  if (req.path.endsWith('.html')) return res.redirect('/login.html');
  const hadToken = !!req.cookies?.peakform_session;
  return res.status(401).json({ error: hadToken ? 'Sessie verlopen' : 'Niet ingelogd' });
});

// Beheer en integraties die alleen Pieters env-sleutels kennen (MU2).
app.use('/api/admin', requireOwner);
// MU3: Strava- en Garmin-routes werken per gebruiker op diens eigen koppeling.

// INL1: limiet op mislukte pogingen. Per naam én adres is krap, per naam alleen ruim:
// anders kan een vreemde iemand buitensluiten door diens naam te blijven proberen.
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const loginPerNameIp = createLimiter(10, LOGIN_WINDOW_MS);
const loginPerIp = createLimiter(30, LOGIN_WINDOW_MS);
const loginPerName = createLimiter(100, LOGIN_WINDOW_MS);
// X-Real-IP zet Railway zelf; X-Forwarded-For kan de aanvrager meesturen.
const limiterIp = req => String(req.headers['x-real-ip'] || req.ip || '').trim();

app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    const ip = limiterIp(req);
    const naam = typeof username === 'string' ? username.toLowerCase().slice(0, 60) : '';
    const naamIp = `${ip} ${naam}`;
    if (loginPerNameIp.isFull(naamIp) || loginPerIp.isFull(ip) || loginPerName.isFull(naam)) {
      return res.status(429).json({ ok: false, error: 'Te veel mislukte pogingen. Probeer het over een kwartier opnieuw of herstel je inloggegevens.' });
    }
    // Vooraf tellen: gelijktijdige pogingen wachten op bcrypt en zouden anders allemaal door de controle glippen.
    loginPerNameIp.add(naamIp); loginPerIp.add(ip); loginPerName.add(naam);
    const result = await auth.checkLogin(username, password);
    if (result.ok) loginPerNameIp.reset(naamIp);
    if (result.status !== 401) { loginPerIp.undo(ip); loginPerName.undo(naam); }
    if (!result.ok) {
      return res.status(result.status).json(result.error ? { ok: false, error: result.error } : { ok: false });
    }
    setSessionCookie(res, result);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/logout', (req, res) => {
  res.clearCookie('peakform_session');
  res.json({ ok: true });
});

// MU5: eigen account. Wachtwoord en gebruikersnaam wijzigen vragen het huidige
// wachtwoord (account.js). Na een naamwijziging krijgt de sessie een nieuw
// cookie, want resolveToken toetst de naam in het cookie tegen de users-rij. Na een
// nieuw wachtwoord ook: de sessieversie gaat omhoog en alle oude cookies vervallen.
function setSessionCookie(res, session) {
  res.cookie('peakform_session', auth.signSession(session), {
    httpOnly: true,
    sameSite: 'lax',
    secure: true,
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

app.get('/api/account', async (req, res) => {
  try {
    const isOwner = await isOwnerId(req.userId);
    // Onboarding (/start): de eigenaar slaat hem over, andere gebruikers tot
    // settings.onboardingDone gezet is (de laatste welkomstap schrijft hem).
    let onboardingKlaar = isOwner || req.userId == null;
    if (!onboardingKlaar) onboardingKlaar = !!(await reqUser(req))?.settings?.onboardingDone;
    const mail = req.userId == null ? { email: null, wacht: null } : await account.leesEmail({ query, userId: req.userId });
    res.json({ username: req.username, isOwner, naamWijzigbaar: !isOwner && req.userId != null, onboardingKlaar, email: mail.email, emailWacht: mail.wacht, mailAan: mailer.configured() });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put('/api/account/wachtwoord', async (req, res) => {
  try {
    const { huidig, nieuw } = req.body || {};
    const r = await account.wijzigWachtwoord({ query, auth, bcrypt, userId: req.userId, username: req.username, huidig, nieuw });
    dbModule.resetUserCache();
    auth.clearCache();
    setSessionCookie(res, { userId: req.userId, username: req.username, sessionVersion: r.sessionVersion });
    res.json({ ok: true });
  } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});

app.put('/api/account/gebruikersnaam', async (req, res) => {
  try {
    const { wachtwoord, nieuw } = req.body || {};
    const isOwner = await isOwnerId(req.userId);
    const r = await account.wijzigGebruikersnaam({ query, auth, userId: req.userId, username: req.username, isOwner, wachtwoord, nieuw });
    dbModule.resetUserCache();
    auth.clearCache();
    setSessionCookie(res, { userId: req.userId, username: r.username, sessionVersion: r.sessionVersion });
    res.json({ ok: true, username: r.username });
  } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});

// ── Inloggegevens herstellen per e-mail (INL1, account.js en mailer.js) ──────
// De code staat achter # in de link: dat deel gaat niet naar de server en komt dus
// niet in logs of in een Referer terecht. De pagina stuurt hem zelf in een POST.
const HOUR_MS = 60 * 60 * 1000;
const confirmPerUser = createLimiter(5, HOUR_MS);
const recoverPerIp = createLimiter(10, HOUR_MS);
const recoverPerEmail = createLimiter(3, HOUR_MS);
const accountError = (res, err) => {
  if (!err.status) console.error('Accountroute mislukt:', err.message);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Er ging iets mis. Probeer het later opnieuw.' });
};
// Meldingen achteraf: een mislukte mail draait de wijziging niet terug.
const notify = (to, mail) => mailer.send(to, mail).catch(err => console.error('Mail mislukt:', err.message));

// → 'verstuurd' | 'uit' (geen sleutel) | 'mislukt'. Het adres staat dan al als wachtend klaar.
async function sendConfirmation({ email, code }) {
  try {
    return await mailer.send(email, mailer.bevestigMail({ url: `${mailer.appUrl()}/email-bevestigen#${code}` })) ? 'verstuurd' : 'uit';
  } catch (err) { console.error('Mail mislukt:', err.message); return 'mislukt'; }
}
const confirmLimit = (req, res, next) => (confirmPerUser.hit(String(req.userId))
  ? res.status(429).json({ error: 'Te vaak geprobeerd. Probeer het over een uur opnieuw.' }) : next());

app.put('/api/account/email', confirmLimit, async (req, res) => {
  try {
    const { email, wachtwoord } = req.body || {};
    const r = await account.vraagEmail({ query, auth, userId: req.userId, username: req.username, wachtwoord, email });
    dbModule.resetUserCache();
    res.json({ ok: true, emailWacht: r.email || null, mail: r.code ? await sendConfirmation(r) : null });
  } catch (err) { accountError(res, err); }
});

app.post('/api/account/email/opnieuw', confirmLimit, async (req, res) => {
  try {
    const r = await account.opnieuwEmail({ query, userId: req.userId });
    res.json({ ok: true, emailWacht: r.email, mail: await sendConfirmation(r) });
  } catch (err) { accountError(res, err); }
});

app.post('/api/email-bevestigen', async (req, res) => {
  try {
    const r = await account.bevestigEmail({ query, code: req.body?.code });
    dbModule.resetUserCache();
    if (r.oud) notify(r.oud, mailer.adresGewijzigdMail(r));
    res.json({ ok: true });
  } catch (err) { accountError(res, err); }
});

// Antwoordt altijd hetzelfde en vóór het opzoeken, zodat ook de duur niet verraadt
// of het adres bekend is. Alleen of versturen aanstaat is zichtbaar; dat geldt voor iedereen.
app.post('/api/inlog-vergeten', (req, res) => {
  if (!mailer.configured()) return res.status(503).json({ error: 'Herstellen per e-mail staat nog niet aan. Vraag de beheerder om hulp.' });
  res.json({ ok: true });
  const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 254);
  if (recoverPerIp.hit(limiterIp(req)) || recoverPerEmail.hit(email)) return;
  account.vraagHerstel({ query, email })
    .then(r => r && mailer.send(r.email, mailer.herstelMail({ username: r.username, url: `${mailer.appUrl()}/herstel#${r.code}` })))
    .catch(err => console.error('Herstelmail mislukt:', err.message));
});

app.post('/api/herstel/controle', async (req, res) => {
  try { res.json({ username: (await account.leesCode(query, { code: req.body?.code, kind: 'herstel' })).username }); }
  catch (err) { accountError(res, err); }
});

app.post('/api/herstel', async (req, res) => {
  try {
    const { code, nieuw } = req.body || {};
    const r = await account.herstelWachtwoord({ query, bcrypt, code, nieuw });
    dbModule.resetUserCache();
    auth.clearCache();
    loginPerNameIp.reset(`${limiterIp(req)} ${r.username.toLowerCase()}`);
    notify(r.email, mailer.wachtwoordGewijzigdMail(r));
    res.json({ ok: true, username: r.username });
  } catch (err) { accountError(res, err); }
});

app.get(['/inlog-vergeten', '/herstel', '/email-bevestigen'], (req, res) => {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  res.type('html').send(RECOVERY_HTML);
});

app.get('/', async (req, res) => {
  if (!(await attachSession(req).catch(() => false))) return res.redirect(302, '/welkom');
  res.type('html').send(INDEX_HTML);
});
app.get('/welkom', (req, res) => {
  res.type('html').send(LANDING_HTML);
});
app.get('/aanmelden', (req, res) => {
  res.type('html').send(SIGNUP_HTML);
});

const WAITLIST_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const waitlistLimiter = createLimiter(5, 60 * 60 * 1000);

app.post('/api/waitlist', async (req, res) => {
  try {
    const { email, sport, note, hp } = req.body || {};
    if (hp) return res.json({ ok: true }); // honeypot gevuld: doe alsof het gelukt is, verstuur niets

    const clientIp = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip;
    if (waitlistLimiter.hit(clientIp)) return res.json({ ok: true });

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
const TAB_ROUTES = ['week', 'activiteiten', 'voeding', 'coach', 'coach/geheugen', 'doelen', 'voortgang', 'trends', 'instellingen', 'start', 'plan'];
TAB_ROUTES.forEach(slug => {
  app.get('/' + slug, (req, res) => res.type('html').send(INDEX_HTML));
});
// AGN4a: proef met slepen in Apple Agenda, alleen op staging (agendaProef.js).
if (agendaProef.aan(process.env)) {
  agendaProef.koppel(app, { db: dbModule.caldavProef, requireOwner, attachSession,
    pagina: bustLocalAssets(_fss.readFileSync(path.join(__dirname, 'views', 'agendaproef.html'), 'utf8')) });
}
// Vóór express.static: anders gaat login.html zonder ?v=-hash op de css de deur uit (G13)
app.get('/login.html', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.type('html').send(LOGIN_HTML);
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
      settings: { unreliablePowerStart: '2020-01-01', unreliablePowerEnd: '2020-12-31', ftp: null, lthr: null },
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

// MU3: koppelingen per gebruiker (userIntegrations.js). Strava-token, Hevy-,
// kookboek- en Garmin-sleutel komen per gebruiker uit user_integrations
// (versleuteld); alleen de eigenaar valt terug op de env-sleutels en het oude
// token in integration_tokens.
const koppelingen = createUserIntegrations({
  db: { getUserIntegration, listUserIntegrations, saveUserIntegration, deleteUserIntegration,
    findUserIdByStravaAthlete, listUserIdsWithIntegration, getIntegrationToken, saveIntegrationToken },
  isOwnerId: (id) => isOwnerId(id),
  getOwnerId: () => getDefaultUser().then(u => u.id).catch(() => null),
  post: (url, body) => axios.post(url, body),
  get: (url, opts) => axios.get(url, opts),
  createGarminClient: (apiKey) => garmin.createGarminClient({
    get: (url, opts) => axios.get(url, opts),
    post: (url, body, opts) => axios.post(url, body, opts),
    apiKey,
  }),
  stravaApiBase: STRAVA_API_BASE,
});

async function getStravaToken(userId) {
  return koppelingen.getStravaToken(userId);
}

// Synclog (B1): één regel per poging. Mag de hoofdactie nooit laten falen.
async function logSourceEvent(userId, ev) {
  try { await recordSourceEvent(userId, ev); }
  catch (e) { console.warn(`synclog ${ev.source}/${ev.kind}:`, e.message); }
}

// ── Garmin Personal API (B4) ─────────────────────────────────────────────────
// Slaap (uren + score), gewicht, HRV en rusthartslag; zie garmin.js. Sleutel
// per gebruiker (MU3, eigenaar valt terug op env GARMIN_API_KEY), bearer-token
// alleen in het geheugen.

// Eén ophaling van het venster (laatste 14 dagen). Logt in de synclog en geeft
// het aantal nieuwe of gewijzigde slaap- en gewichtsrijen terug. Zonder
// Garmin-koppeling: 0.
const garminBusy = new Map();
async function syncGarmin(userId) {
  const client = await koppelingen.garminClient(userId);
  if (!client) return 0;
  const id = String(userId);
  if (garminBusy.has(id)) return garminBusy.get(id);
  const run = (async () => {
    try {
      const { date: today } = bronnen.localParts(Date.now());
      const win = await garmin.fetchGarminWindow(client, today);
      if (win.errors.length) console.warn('Garmin: deels mislukt:', win.errors.join(' | '));
      const res = await applyGarminSync(userId, win);
      const nieuw = res.sleep + res.weights;
      await logSourceEvent(userId, { source: 'garmin', kind: 'ophalen', ok: true, count: nieuw });
      return nieuw;
    } catch (e) {
      await logSourceEvent(userId, { source: 'garmin', kind: 'ophalen', ok: false, error: e.message });
      throw e;
    }
  })().finally(() => { garminBusy.delete(id); });
  garminBusy.set(id, run);
  return run;
}

// Paginalading en uurtimer: alleen als er een sleutel is en de laatste gelukte
// ophaling minstens garmin.MIN_INTERVAL_MS geleden is. Geeft null als hij
// niet aan de beurt was.
async function syncGarminIfDue(userId) {
  if (!(await koppelingen.secret(userId, 'garmin'))) return null;
  const events = await listSourceEvents(userId, { since: new Date(Date.now() - 2 * 86400000).toISOString(), limit: 500 });
  const lastOk = events.find(e => e.source === 'garmin' && e.ok);
  const lastOkIso = lastOk ? new Date(lastOk.occurred_at).toISOString() : null;
  if (!garmin.garminDue(lastOkIso)) return null;
  return syncGarmin(userId);
}

// ── Full history fetch with pagination ───────────────────────────────────────

async function fetchActivitiesFromStrava(token, afterTimestamp = null) {
  const all = [];
  let page = 1;
  while (true) {
    const params = { per_page: 200, page };
    if (afterTimestamp) params.after = afterTimestamp;
    const resp = await axios.get(`${STRAVA_API_BASE}/athlete/activities`, {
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
// MU2: de sleutel draagt de user-id, want twee gebruikers kunnen dezelfde
// vingerafdruk hebben (bijvoorbeeld allebei nul workouts).
function memoGet(userId, fp, endpoint) {
  return _analyticsMemo.get(`${userId}::${fp}::${endpoint}`);
}
function memoSet(userId, fp, endpoint, value) {
  _analyticsMemo.set(`${userId}::${fp}::${endpoint}`, value);
  if (_analyticsMemo.size > _ANALYTICS_MEMO_MAX) {
    _analyticsMemo.delete(_analyticsMemo.keys().next().value);
  }
}

// ── Engine-uitkomsten in het geheugen (laadtijd maatregel 3, LT3) ────────────
// Antwoorden van de zware GET-endpoints per datastand (dataCache.js: generatie
// van schrijfacties + invoerstempel uit Postgres), de userrij en de datum.
// Gelijktijdige aanvragen delen één berekening. De engine rekent ook met de
// klok (uren sinds een beensessie, slaap van de laatste 14 dagen), daarom
// hooguit ENGINE_MEMO_TTL_MS oud; nieuwe data maakt hem direct ongeldig.
const ENGINE_MEMO_TTL_MS = 5 * 60e3;
function engineMemo(name, user, extraKey, compute) {
  const userHash = crypto.createHash('md5').update(JSON.stringify(user)).digest('hex');
  const today = new Date().toISOString().split('T')[0];
  return dataCache.cached('engine:' + name + ':' + user.id, user.id, compute,
    { ttlMs: ENGINE_MEMO_TTL_MS, extraKey: [userHash, today, extraKey].join('|'), copy: false });
}

function calcMetrics(activities, settings) {
  const dailyLoad = {};
  const _m = {};
  const ftpAsOf = (d) => (_m[d] ??= engine.ftpForDate(activities, settings, d));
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
// weekStart (PM2): de week die gepland wordt; standaard de lopende.
async function planInputs(user, dbSlots = null, weekStart = null) {
  const monday = weekStart || getISOWeekBounds().monday;
  const sunday = addDaysISO(monday, 6);
  const rawSlots = dbSlots ?? await getAvailabilitySlots(user.id, monday, sunday);
  const slots = mergeAvailabilityView(rawSlots, user.week_availability || {}, monday, sunday, user.settings?.weekPattern);
  const athleteParams = await getAthleteParams(user.id);
  const templatesById = await getExerciseTemplates(user.id);
  // C8: doelen met A/B/C-prioriteit uit de goals-tabel; de engine leest ze als
  // data.goalEvents (fase, taper, dagplafonds rond B- en C-doelen).
  const goalEvents = await getGoalEvents(user.id);
  // Het urenbudget is het plafond voor duur-TSS (canon:PER-11).
  const planWeeklyHours = weeklyEnduranceHours({
    pattern: user.settings?.weekPattern, fixedSessions: normalizeFixedSessions(user.patterns), view: slots, monday,
  });
  return { athleteParams, templatesById, goalEvents, planWeeklyHours };
}

// C5m: fietsplafond en vaste-sessieconflicten uit beenbelasting (Hevy-oefeningen,
// RPE, starttijd). Eén plek die de invoer ophaalt; de engine rekent.
async function legCeilingOutputs(userId, weekPlan, fixedSessions, hevyWorkouts = null) {
  const [workouts, templatesById, goalEvents, derivedRoles] = await Promise.all([
    hevyWorkouts ? Promise.resolve(hevyWorkouts) : getHevyWorkouts(userId),
    getExerciseTemplates(userId),
    getGoalEvents(userId),
    loadFixedDerivedRoles(userId, fixedSessions),
  ]);
  const nowMs = Date.now();
  const legHistory = engine.legLoadHistory(workouts, templatesById);
  return {
    // Eigen Hevy-workouts als keuze bij een krachtsessie (vast of los).
    hevyWorkoutOptions: engine.hevyWorkoutOptions(legHistory, nowMs),
    // C8: dagplafonds rond doelen tellen mee (strengste wint).
    cyclingCeilings: engine.cyclingCeilingsForPlan(weekPlan || {}, { hevyWorkouts: workouts, templatesById, nowMs, goalEvents,
      dates: ceilingDatesForPlan(weekPlan, getMondayOf(new Date(nowMs).toISOString().split('T')[0])) }),
    fixedConflicts:  fixedSessionConflicts(fixedSessions, legHistory, nowMs),
    // Vaste sessies v2: rol per vaste fietssessie (canon:PER-27), met per veld de
    // bron (zelf, ritten, regel) en de afleiding uit de ritten, zodat het formulier hem toont.
    fixedRoles:      Object.fromEntries(normalizeFixedSessions(fixedSessions).filter(f => f.modality === 'cycling' || f.modality === 'running').map(f => [f.id, fixedRoleDetail(f, derivedRoles[f.id])])),
  };
}

// canon:PER-27: rol van de vaste fiets- en loopsessies uit de echte
// activiteiten op die weekdag (engine.deriveFixedSessionRole). Leest de
// activiteiten zonder streams.
async function loadFixedDerivedRoles(userId, fixedSessions, todayISO = null) {
  const endurance = normalizeFixedSessions(fixedSessions).some(f => f.modality === 'cycling' || f.modality === 'running');
  if (!endurance) return {};
  const [activities, user] = await Promise.all([getActivitiesLite(userId), getUserById(userId)]);
  return fixedDerivedRoles(fixedSessions, activities, user.settings || {},
    todayISO || new Date().toISOString().split('T')[0]);
}

// Vaste sessies v2 (canon:PER-27): weekcontext waarmee planner.applyFixedSessions
// een vaste rit bijstuurt. Wedstrijddagen en B/C-plafonds komen uit de doelen
// (engine.eventDayConstraintForDate) voor deze en volgende week; herstel en
// taper uit de engine-weekrij die de laatste plannerrun van deze week opsloeg
// (plan_skeleton.weekContext). Zonder run deze week: alleen de doelen. De rol
// van een vaste fietsrit volgt uit de echte ritten (derivedRoles).
async function fixedWeekContext(user, goalEvents, monday, fixedSessions = null) {
  const events = engine.normalizeGoalEvents(goalEvents || []);
  const eventDays = {};
  for (let d = 0; d < 14; d++) {
    const date = addDaysISO(monday, d);
    const c = engine.eventDayConstraintForDate(date, events);
    if (c.reason !== 'no_restriction') eventDays[date] = c;
  }
  // Deze en, als die al gepland is, volgende week (PM2).
  const weeks = Object.assign({}, ...[monday, addDaysISO(monday, 7)]
    .map(m => skeletonForWeek(user.plan_skeleton, m)?.weekContext?.weeks || {}));
  const derivedRoles = await loadFixedDerivedRoles(user.id, fixedSessions || user.patterns || []);
  return { eventDays, weeks, derivedRoles };
}

// Overgeslagen data ouder dan deze week hebben geen betekenis meer.
function pruneFixedSkips(list, monday) {
  return (list || []).map(f => {
    if (!f.skipDates) return f;
    const keep = f.skipDates.filter(d => d >= monday);
    const out = { ...f };
    if (keep.length) out.skipDates = keep; else delete out.skipDates;
    return out;
  });
}

function calcZoneBreakdown(timeArr, wattsArr, ftp) {
  let z1Sec = 0, z2Sec = 0, z3Sec = 0, z4Sec = 0, z5Sec = 0;
  for (let i = 0; i < timeArr.length - 1; i++) {
    const dur = timeArr[i + 1] - timeArr[i];
    if (dur <= 0) continue;
    const IF = wattsArr[i] / ftp;
    const [b1, b2, b3, b4] = engine.POWER_ZONE_FTP_BOUNDS;
    if      (IF < b1) z1Sec += dur;
    else if (IF < b2) z2Sec += dur;
    else if (IF < b3) z3Sec += dur;
    else if (IF < b4) z4Sec += dur;
    else              z5Sec += dur;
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

// Koppelt sessies die net in het plan kwamen aan trainingen die al binnen zijn
// (M4f). Zonder netwerk en zonder 'gemist': dat oordeel blijft bij de sync.
async function linkPlan(user, weekPlan) {
  const [activities, hevyWorkouts] = await Promise.all([getActivitiesLite(user.id), getHevyWorkouts(user.id)]);
  return linkSessionsToActual(weekPlan, { activities, hevyWorkouts, settings: user.settings || {}, nowMs: Date.now() });
}

// ── Begintijden (startTimes.js) ──────────────────────────────────────────────
// Dagdeeltijden van dit account: ingesteld, anders uit de laatste acht weken. Met keep
// bewaart hij die laatste zodra er genoeg historie is, zodat ze daarna vaststaan.
async function dayTimesOf(user, { keep = false } = {}) {
  if (user.settings?.dayTimes) return user.settings.dayTimes;
  const [activities, hevyWorkouts] = await Promise.all([getActivitiesLite(user.id), getHevyWorkouts(user.id)]);
  const derived = deriveDayTimes({ activities, hevyWorkouts, today: new Date().toISOString().slice(0, 10) });
  if (keep && derived.keep) await saveUserSetting(user.id, 'dayTimes', derived.dayTimes);
  return derived.dayTimes;
}

// Wat withStartTimes nodig heeft, van vandaag tot en met `until`.
async function startTiming(user, until) {
  const from = new Date().toISOString().slice(0, 10), to = until > from ? until : from;
  const [times, dbSlots] = await Promise.all([dayTimesOf(user), getAvailabilitySlots(user.id, from, to)]);
  const byDate = new Map();
  for (const s of mergeAvailabilityView(dbSlots, user.week_availability || {}, from, to, user.settings?.weekPattern)) byDate.set(s.slot_date, [...(byDate.get(s.slot_date) || []), s]);
  return { times, own: user.settings?.ownTimes, slotsOn: date => byDate.get(date) || [] };
}

// Elke opslag van het weekplan loopt hierlangs, zodat elke training een begintijd heeft,
// ook na verplaatsen, toevoegen, bijsturen of een wijziging door de coach.
async function saveUserFields(userId, fields) {
  if (!fields.week_plan) return saveUserFieldsRaw(userId, fields);
  let weekPlan = fields.week_plan;
  try {
    const user = { ...(await getUserById(userId)), ...fields };
    const timing = await startTiming(user, Object.keys(weekPlan).sort().pop());
    weekPlan = withStartTimes(weekPlan, { ...timing, from: new Date().toISOString().slice(0, 10), strengthFirst: goalPlans.strengthFirstOf(await getGoalPlan(userId)) });
  } catch (e) { console.warn('begintijden bepalen mislukt:', e.message); }
  return saveUserFieldsRaw(userId, { ...fields, week_plan: weekPlan });
}

// Zelfde, op het opgeslagen plan: na elke ophaling, ook als er niets nieuws was.
async function linkSavedPlan(userId) {
  const user = await getUserById(userId);
  const linked = await linkPlan(user, user.week_plan || {});
  if (linked.changed) await saveUserFields(userId, { week_plan: linked.weekPlan });
  return linked;
}

async function matchPlannedToActual(data, userId) {
  const activities = data.activityCache?.activities || [];
  const settings   = data.settings || {};
  // Zelfde FTP als waarmee het plan de wattdoelen zet: gemeten, anders ingesteld.
  const ftp        = engine.ftpForDate(activities, settings, new Date().toISOString().split('T')[0]);
  const now        = Date.now();
  const cutoffDate = new Date(now - 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const { monday, today } = getISOWeekBounds();

  const linked = linkSessionsToActual(data.weekPlan || {}, { activities, hevyWorkouts: data.hevyWorkouts || [], settings, nowMs: now, markMissed: true });
  data.weekPlan = linked.weekPlan;
  let changed = linked.changed;

  // ── Stream fetch & unplanned detection (current ISO week only) ───────────────
  let token = null;
  if (await koppelingen.stravaConnected(userId)) {
    try { token = await getStravaToken(userId); } catch(e) {
      console.warn('matchPlannedToActual: geen Strava token:', e.message);
    }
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
            `${STRAVA_API_BASE}/activities/${actId}/streams?keys=watts,time&series_type=time`,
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
            `${STRAVA_API_BASE}/activities/${act.id}/streams?keys=watts,time&series_type=time`,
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

  // ── WB2a: uitvoering per herhaling (canon:PER-28) ───────────────────────────
  // Alleen sessies met een workout uit de bibliotheek. Stream eerst uit de
  // cache (activity_streams), anders één Strava-fetch. Zonder stream oordeelt
  // planner.scoreWorkoutExecution hooguit 'deels'.
  const execUserId = userId ?? data.userId;
  for (const [date, sessions] of Object.entries(data.weekPlan || {})) {
    if (date < cutoffDate || date > today) continue;
    for (const session of sessions) {
      if (!session.workout || session.execution || session.missed || session.completionScore === undefined) continue;
      const actId = session.matchedActivityId;
      const act = actId != null ? activities.find(a => String(a.id) === String(actId)) : null;
      if (!act) continue;
      const isRun = sessionModality(session) === 'running';
      const inUnreliable = !isRun && date >= (settings.unreliablePowerStart || '2020-01-01') &&
                           date <= (settings.unreliablePowerEnd   || '2020-12-31');
      let samples = null;
      if (!inUnreliable) {
        try {
          const cached = await getActivityStream(execUserId, String(actId));
          if (isRun && Array.isArray(cached?.velocityTimeline)) samples = cached.velocityTimeline.map(p => ({ t: p.t, v: p.v / 3.6 }));
          else if (!isRun && Array.isArray(cached?.powerTimeline) && cached.powerTimeline.length && cached.powerTimeline[0].t != null) {
            samples = cached.powerTimeline.map(p => ({ t: p.t, v: p.w }));
          }
          if (!samples && token) {
            const key = isRun ? 'velocity_smooth' : 'watts';
            const resp = await axios.get(
              `${STRAVA_API_BASE}/activities/${actId}/streams?keys=${key},time&series_type=time`,
              { headers: { Authorization: `Bearer ${token}` } }
            );
            const vS = (resp.data || []).find(x => x.type === key);
            const tS = (resp.data || []).find(x => x.type === 'time');
            if (vS && tS) samples = tS.data.map((t, i) => ({ t, v: vS.data[i] || 0 }));
          }
        } catch (e) { console.warn(`Uitvoering: stream ${actId} niet beschikbaar:`, e.message); }
      }
      session.execution = scoreWorkoutExecution(session, samples, {
        zones: isRun ? null : zoneWatts(engine.ftpForDate(activities, settings, date)),
        movingMin: (act.moving_time || 0) / 60,
        fallbackScore: session.completionScore,
      });
      changed = true;
    }
  }

  return data.weekPlan;
}

// Koppelen, gemist markeren en progressie op het opgeslagen plan, na een ophaling zonder
// pagina (goalPlanTick). Zelfde stappen als sync-all en de webhook.
async function matchSavedPlan(userId) {
  const user = await getUserById(userId);
  const [activities, hevyWorkouts, weight, nutrition, sleep] = await Promise.all([
    getActivities(userId), getHevyWorkouts(userId), getWeightMap(userId), getNutrition(userId), getSleep(userId)]);
  const data = { activityCache: { activities }, hevyWorkouts, weight, nutrition, sleep, weekPlan: user.week_plan || {}, settings: user.settings || {},
    calibration: user.calibration || {}, goals: user.goals || {}, patterns: user.patterns || [], weekAvailability: user.week_availability || {} };
  try { Object.assign(data, await planInputs(user)); } catch (e) { console.warn('planInputs (tick):', e.message); }
  const before = JSON.stringify(user.week_plan || {});
  const weekPlan = await matchPlannedToActual(data, userId);
  // Intussen door de atleet gewijzigd: niet overschrijven, morgen weer.
  if (JSON.stringify((await getUserById(userId)).week_plan || {}) !== before) return;
  if (JSON.stringify(weekPlan) !== before) await saveUserFields(userId, { week_plan: weekPlan });
  await refreshProgression(userId, weekPlan);
  await reconcilePrescriptions(data, engine.computeFullState(activities, hevyWorkouts, weight, nutrition, weekPlan, data.settings, data), userId);
}

// WB2a: progressielog bijwerken uit het weekplan en de niveaus per
// energiesysteem herrekenen (planner.computeProgressionLevels). Na elke
// matchronde en na een RPE-tik. Geen AI, geen schatting.
async function refreshProgression(userId, weekPlan) {
  const user = await getUserById(userId);
  const prev = user.progression_levels || {};
  const log = mergeProgressionLog(prev.log || [], weekPlan || user.week_plan || {});
  const todayISO = new Date().toISOString().split('T')[0];
  const niveaus = computeProgressionLevels(log, todayISO);
  if (JSON.stringify(log) === JSON.stringify(prev.log || []) && JSON.stringify(niveaus) === JSON.stringify(prev.niveaus || {})) return niveaus;
  await saveUserFields(userId, { progression_levels: { log, niveaus, bijgewerkt: todayISO } });
  return niveaus;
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

    const activities = data.activityCache?.activities || [];
    const ftp        = engine.ftpForDate(activities, data.settings || {}, today);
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
      for (const presc of datePrescs) {
        const session = sessionForPrescription(presc, (data.weekPlan || {})[date]);
        if (session) {
          // Wattages alleen bij fietsen: loopvermogen is een schatting van Strava.
          const act  = session.type === 'cycling' ? (actById[session.matchedActivityId] ?? null) : null;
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

// ── Exercise template sync ────────────────────────────────────────────────────

async function syncExerciseTemplates(userId, workouts) {
  const hevyKey = await koppelingen.secret(userId, 'hevy');
  if (!hevyKey) return;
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
        headers: { 'api-key': hevyKey },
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
    const token = await getStravaToken(req.userId);
    const resp = await axios.get(`${STRAVA_API_BASE}/athlete`, { headers: { Authorization: `Bearer ${token}` } });
    res.json(resp.data);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Lichte incrementele sync vanaf de laatste bekende activiteit, identiek aan het Hevy-patroon.
// De DB is de bron van waarheid (gevuld door sync-all en webhooks). De live listing-endpoint
// van Strava respecteert scopes anders en mist soms prive of handmatige activiteiten, daarom DB-read.
// Logt elke poging in de synclog; gooit bij een fout door naar de aanroeper.
async function syncStravaIncremental(userId) {
  if (!(await koppelingen.stravaConnected(userId))) return 0;
  try {
    const latestStart = await getLatestActivityStartDate(userId);
    const token = await getStravaToken(userId);
    const lastTs = latestStart ? Math.floor(new Date(latestStart).getTime() / 1000) : null;
    const fresh = await fetchActivitiesFromStrava(token, lastTs);
    for (const a of fresh) {
      if (a.powerSource === undefined) assignPowerSource(a);
      await upsertActivity(userId, a);
    }
    await logSourceEvent(userId, { source: 'strava', kind: 'ophalen', ok: true, count: fresh.length });
    return fresh.length;
  } catch (e) {
    await logSourceEvent(userId, { source: 'strava', kind: 'ophalen', ok: false, error: e.message });
    throw e;
  }
}

app.get('/api/strava/activities', async (req, res) => {
  try {
    const user = await reqUser(req);
    const userId = user.id;

    // ?sync=0: alleen de DB lezen (paginalading, LT4); de sync loopt dan op de achtergrond
    // via POST /api/bronnen/sync. Faalt de Strava-call, dan vallen we terug op wat al in de DB staat.
    if (req.query.sync !== '0') {
      try { await syncStravaIncremental(userId); }
      catch (e) { console.warn('Strava incrementele sync mislukt, val terug op DB:', e.message); }
    }

    // Volledige set uit de DB; het tijdvenster (21d/90d/alles) wordt client-side gekozen en
    // symmetrisch over Strava en Hevy toegepast. Streams, MMP en ruwe Strava-details gaan niet mee:
    // de feed gebruikt ze niet en het houdt de payload klein. De detailpagina laadt streams apart via /api/activity/:id/detail.
    // Belasting per activiteit (etl + tssSource) voor de feed, dezelfde rekenweg als de PMC.
    res.json(await engineMemo('activityFeed', user, '', async () => {
      const light = await getActivitiesLite(userId);
      const loads = activityLoads(light, user.settings || {});
      // Alleen de velden die de frontend leest (feedRows); MMP en ruwe Strava-details blijven
      // server-side, de route gaat alleen mee voor de nieuwste activiteiten.
      return feedRows(light.map(a => {
        const l = loads.get(a.id);
        return l ? { ...a, etl: l.etl, tssSource: l.tssSource } : a;
      }));
    }));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/strava/sync-all', async (req, res) => {
  let userId = null;
  let fetched = false; // ophalen gelukt: een latere fout is nabewerking, geen bronfout
  try {
    const user = await reqUser(req);
    userId = user.id;
    const token = await getStravaToken(userId);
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
    fetched = true;
    await logSourceEvent(userId, { source: 'strava', kind: 'sync', ok: true, count: newActs.length });

    const allActivities = await getActivities(userId);
    const calibration = engine.computeCalibrationFactor(allActivities, user.settings || {});
    const newSettings = { ...(user.settings || {}), sufferToTSSFactor: calibration.factor, lastSync: new Date().toISOString() };
    await saveUserFields(userId, { settings: newSettings, calibration });

    // Naweeën — verse user na cache-invalidatie door saveUserFields
    const freshUser = await reqUser(req);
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

    const wp1 = await matchPlannedToActual(data, userId);
    data.weekPlan = wp1;

    // Na een sync markeert matchPlannedToActual alleen wat gedaan en gemist is.
    // Het plan zelf verandert hier niet: geen AI die sessies schrijft, geen
    // stille herplanning. Bijsturen gaat via Plan opnieuw maken (planner) of
    // een voorstelkaart van de coach.
    let syncState = {};
    try {
      syncState = engine.computeFullState(allActivities, data.hevyWorkouts, data.weight, data.nutrition, data.weekPlan, data.settings, data);
    } catch(e) { console.warn('computeFullState (sync):', e.message); }

    await saveUserFields(userId, { week_plan: wp1 });
    try { await refreshProgression(userId, wp1); } catch(e) { console.warn('progressie (sync):', e.message); }
    try { await reconcilePrescriptions(data, syncState, userId); } catch(e) { console.warn('reconcile (sync):', e.message); }
    // canon:PLA-04: het bewaarde plan volgt wat er gedaan is, met reden en terug te zetten.
    try { await goalPlans.adjust(userId); } catch(e) { console.warn('plan bijsturen (sync):', e.message); }

    res.json({ total: allActivities.length, new: newActs?.length || 0, lastSync: newSettings.lastSync, calibration });
    processThresholdPeaksBacklog(userId).catch(e => console.warn('Drempelpieken (sync):', e.message));
  } catch (err) {
    console.error('Sync-all fout:', err.message, err.stack);
    if (userId != null && !fetched) await logSourceEvent(userId, { source: 'strava', kind: 'sync', ok: false, error: err.message });
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/strava/history-summary', async (req, res) => {
  try {
    const user = await reqUser(req);
    res.json(await engineMemo('historySummary', user, '', async () => {
      const activities = await getActivitiesLite(user.id);
      const settings = user.settings || {};
      const summary = buildHistorySummary(activities, settings);
      return { total: activities.length, lastSync: user.settings?.lastSync || null, summary };
    }));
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
      `${STRAVA_API_BASE}/activities/${id}/streams?keys=watts&key_by_type=true`,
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
    const user = await getUserById(userId);
    const allActivities = await getActivities(userId);
    const mmpEntries = allActivities.map(a => a.mmp).filter(Boolean);
    const ftp = (user.settings || {}).ftp || null;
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
    const user  = await reqUser(req);
    const userId = user.id;
    const token = await getStravaToken(userId);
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
const thresholdBacklogRunning = new Set();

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
      `${STRAVA_API_BASE}/activities/${id}/streams?keys=time,heartrate,watts,distance,altitude,grade_smooth,latlng&key_by_type=true&series_type=time`,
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
// Per gebruiker op diens eigen Strava-koppeling (MU3); één run per gebruiker.
async function processThresholdPeaksBacklog(forUserId, limit = 60) {
  const runKey = String(forUserId);
  if (thresholdBacklogRunning.has(runKey)) return { processed: 0, remaining: null, busy: true };
  if (!(await koppelingen.stravaConnected(forUserId))) return { processed: 0, remaining: null, rateLimited: false, gekoppeld: false };
  thresholdBacklogRunning.add(runKey);
  try {
    const user = await getUserById(forUserId);
    const userId = user.id;
    const hrMax = user.settings?.hrMax || engine.DEFAULT_HR_MAX;
    const cutoff = new Date(Date.now() - THRESHOLD_BACKFILL_DAYS * 86400000);
    const acts = await getActivitiesLite(userId);
    const todo = acts.filter(a => needsThresholdPeaks(a, cutoff))
      .sort((a, b) => new Date(b.start_date) - new Date(a.start_date));
    if (!todo.length) return { processed: 0, remaining: 0, rateLimited: false };
    const token = await getStravaToken(userId);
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
    thresholdBacklogRunning.delete(runKey);
  }
}

app.post('/api/strava/threshold-batch', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.body?.limit) || 30, 60);
    res.json(await processThresholdPeaksBacklog(req.userId, limit));
  } catch (err) {
    console.error('Drempelpieken batch fout:', err.message);
    res.status(500).json({ error: err.message });
  }
});

const MMP_DURATIONS = [5,10,30,60,120,300,600,1200,1800,3600];

app.get('/api/charts/power-trends', async (req, res) => {
  try {
    const user = await reqUser(req);
    const settings = user.settings || {};
    const ftp = settings.ftp || null;
    const activities = await getActivitiesLite(user.id);
    const weightMap = await getWeightMap(user.id);
    const _fp = analyticsFingerprint(activities, weightMap, settings);
    if (req.query.force !== '1') { const hit = memoGet(req.userId, _fp, 'power-trends'); if (hit) return res.json(hit); }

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
      // Geen meting en geen ingestelde FTP: geen punt, geen vlakke lijn op 280 W.
      const ftpVal = r?.ftp || settings.ftp || null;
      if (!ftpVal) return;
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
    memoSet(req.userId, _fp, 'power-trends', _payload);
    res.json(_payload);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/state/mmp-curve', async (req, res) => {
  try {
    const user = await reqUser(req);
    const settings = user.settings || {};
    const activities = await getActivitiesLite(user.id);
    const weightMap = await getWeightMap(user.id);
    const _fp = analyticsFingerprint(activities, weightMap, settings);
    if (req.query.force !== '1') { const hit = memoGet(req.userId, _fp, 'mmp-curve'); if (hit) return res.json(hit); }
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

    const _payload = {
      recent:   buildSampled(rCurve, rAttr, rDur),
      previous: buildSampled(pCurve, pAttr, pDur),
      recentCount, previousCount,
      totalActivities: Object.keys(cache).length
    };
    memoSet(req.userId, _fp, 'mmp-curve', _payload);
    res.json(_payload);
  } catch(err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/state/power-profile', async (req, res) => {
  try {
    const user = await reqUser(req);
    const settings = user.settings || {};
    const acts = await getActivitiesLite(user.id);
    const weightMap = await getWeightMap(user.id);
    const _fp = analyticsFingerprint(acts, weightMap, settings);
    if (req.query.force !== '1') { const hit = memoGet(req.userId, _fp, 'power-profile'); if (hit) return res.json(hit); }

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
            watts: Math.round(raw),
            wattsPerKg: +(raw / w).toFixed(2),
            ftpWatts: factor < 1 ? Math.round(raw * factor) : null,
            activityId: a.id != null ? String(a.id) : null,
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

    // G20: watt, W/kg, datum en niveau komen uit dezelfde inspanning van de laatste
    // 12 maanden, dus het scherm kan ze naast elkaar zetten.
    const durations = DURATIONS.map(({ key, idx, factor }) => ({
      key, best: bestInWindow(idx, factor, key, cut365, now),
    }));

    const envelopeLevels = Object.fromEntries(durations.map(d => [d.key, d.best?.level ?? null]));
    const riderType = engine.classifyRiderType(envelopeLevels);

    const _payload = {
      durations,
      riderType,
      weightDataFrom,
      measuredCount: measured.length,
    };
    memoSet(req.userId, _fp, 'power-profile', _payload);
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
  // MU2: alleen activiteiten van deze gebruiker; nooit een Strava-fetch voor een
  // id buiten zijn eigen lijst.
  if (!activity) return { activity: null };
  const actDate  = activity?.start_date?.split('T')[0] || '';
  const FTP  = actDate
    ? engine.ftpForDate(acts, settings, actDate)
    : (settings.ftp || null);
  // Zonder gemeten of ingestelde FTP tonen we geen IF, vermogenszones of FTP-lijn.
  const knownFTP = actDate ? engine.knownFtpForDate(acts, settings, actDate) : (settings.ftp || null);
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
      IF:           act.weighted_average_watts && knownFTP ? +((act.weighted_average_watts / knownFTP).toFixed(2)) : null,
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
      ftp:               knownFTP,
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
  if (await koppelingen.stravaConnected(userId)) try {
    const token = await getStravaToken(userId);
    const resp  = await axios.get(
      `${STRAVA_API_BASE}/activities/${sid}/streams?keys=watts,time,heartrate,cadence,altitude,distance,velocity_smooth,grade_smooth,latlng&series_type=time`,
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
    if (wattsS && timeS && !inUnreliable && knownFTP)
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
    ftp:               knownFTP,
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
  const [hevyWorkouts, templatesById] = await Promise.all([getHevyWorkouts(userId), getExerciseTemplates(userId)]);
  const strength = engine.strengthContextForActivity(hevyWorkouts, act.start_date, templatesById);

  const { enduranceDailyETL } = engine.buildDailyETLSeries(activities, hevyWorkouts, settings);
  const history = engine.computeLoadMetrics(enduranceDailyETL).history || {};
  const day = act.start_date.split('T')[0];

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
    ...engine.preActivityForm(history, act.start_date),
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
    const user = await reqUser(req);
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

// Tegel Laatste activiteit op Vandaag: routelijn per zone en tijd per zone voor één
// activiteit. Zelfde bron en dezelfde zoneverdeling als de detailpagina
// (getActivityDetail, streamcache; alleen bij een lege cache één Strava-call).
// Vermogenszones bij gemeten vermogen, anders hartslagzones op LTHR; zonder
// GPS-spoor of zonegrens { zones: null } en valt de tegel terug op één kleur.
app.get('/api/activity/:stravaId/route-zones', async (req, res) => {
  try {
    const user = await reqUser(req);
    const activities = await getActivities(user.id);
    const settings = user.settings || {};
    const act = activities.find(a => String(a.id) === String(req.params.stravaId));
    if (!act) return res.status(404).json({ error: 'Activiteit niet gevonden in cache' });
    const detail = await getActivityDetail(req.params.stravaId, user.id, activities, user.week_plan || {}, settings, user.cp_model || null);
    const isRun = act.type === 'Run' || act.type === 'TrailRun';
    const sport = isRun ? 'run' : 'ride';
    const power = !isRun && act.powerSource === 'measured' && Array.isArray(detail.powerTimeline) && detail.powerTimeline.length && detail.zoneBreakdown;
    const lthr = engine.lthrFor(settings, sport);
    const track = power
      ? engine.routeZoneTrack(detail.gpsTrack, detail.powerTimeline, { basis: 'power', ftp: detail.ftp })
      : engine.routeZoneTrack(detail.gpsTrack, detail.hrTimeline, { basis: 'hr', lthr, sport });
    if (!track) return res.json({ zones: null });
    const zb = power ? detail.zoneBreakdown
      : isRun ? engine.computeRunHrZones(detail.hrTimeline, settings)
      : engine.computeRideHrZones(detail.hrTimeline, lthr);
    if (!zb || (!power && zb.basis !== 'lthr')) return res.json({ zones: null });
    res.json({ zones: { basis: track.basis, minutes: [zb.z1Min, zb.z2Min, zb.z3Min, zb.z4Min, zb.z5Min], segments: track.segments } });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// AI-blok via aiBlock.js: cache in users.ai_insights, model uit ANTHROPIC_MODEL.
function runUserAiBlock(userId, opts) {
  const purpose = String(opts.cacheKey || 'ai-blok').replace(/_v?\d+.*$/, '');
  return aiBlock.runAiBlock(opts, {
    callModel: args => callClaude({ ...args, userId, purpose }),
    readCache: async key => (await getUserById(userId)).ai_insights?.[key] || null,
    writeCache: async (key, entry) => {
      const fresh = await getUserById(userId);
      await saveUserFields(fresh.id, { ai_insights: { ...(fresh.ai_insights || {}), [key]: entry } });
    },
  });
}

// Coachcontext voor de activiteitdetailpagina. Bevat geen cijfers die al in de
// kerncijfers, verdeling of het contextblok staan: alleen de vergelijking met
// vergelijkbare sessies (engine.similarActivities), de plaatsing in het weekplan
// (engine.activityPlacement) en de labels die de duiding nodig heeft.
async function buildActivityCoachContext(user, stravaId, activities, settings) {
  const detail = await getActivityDetail(stravaId, user.id, activities, user.week_plan || {}, settings, user.cp_model || null);
  if (!detail.activity) return null;
  const act = activities.find(a => String(a.id) === String(stravaId));
  const isRun = act.type === 'Run' || act.type === 'TrailRun';
  const extras = buildActivityExtras(detail, stravaId, activities, settings);
  const currentBouts = engine.workBoutSummary(extras.intervals);

  // Werkblokken van de kandidaten alleen uit de streamcache, nooit via Strava.
  let similar = engine.similarActivities(act, activities, settings, { currentBouts });
  if (currentBouts && similar?.sessions?.length) {
    const lthr = engine.lthrFor(settings, isRun ? 'run' : 'ride');
    const boutsById = {};
    for (const sim of similar.sessions) {
      const prev = activities.find(a => String(a.id) === sim.id);
      const cached = await getActivityStream(user.id, sim.id).catch(() => null);
      if (!prev || !cached) continue;
      const powerMeasured = !isRun && prev.powerSource === 'measured' && !!cached.powerTimeline;
      const iv = engine.detectWorkIntervals({
        powerTimeline: cached.powerTimeline, hrTimeline: cached.hrTimeline, velocityTimeline: cached.velocityTimeline,
        cadenceTimeline: cached.cadenceTimeline, distanceTimeline: cached.distanceTimeline, altitudeTimeline: cached.altitudeTimeline,
      }, { ftp: engine.ftpForDate(activities, settings, sim.date), lthr, powerMeasured, planFloorW: null });
      const sum = engine.workBoutSummary(iv);
      if (sum) boutsById[sim.id] = sum;
    }
    similar = engine.similarActivities(act, activities, settings, { boutsById, currentBouts });
  }

  const [hevyWkts, weight, nutrition] = await Promise.all([getHevyWorkouts(user.id), getWeightMap(user.id), getNutrition(user.id)]);
  const state = engine.computeFullState(activities, hevyWkts, weight, nutrition, user.week_plan || {}, settings,
    { goals: user.goals || {}, patterns: user.patterns || [], ...(await planInputs(user).catch(e => { console.warn('planInputs:', e.message); return {}; })) });
  const placement = engine.activityPlacement(act, user.week_plan || {}, {
    enduranceDailyETL: state.enduranceDailyETL, activities,
    legHistory: engine.legLoadHistory(hevyWkts, await getExerciseTemplates(user.id)),
  });

  const a = detail.activity;
  const ps = detail.plannedSession;
  const sc = isRun ? null : (detail.sessionClassification || classifySession(detail.powerTimeline, detail.ftp));
  return {
    sport: isRun ? 'hardlopen' : 'fietsen',
    sessie: {
      naam: a.name,
      soort: sc?.sessionType || null,
      intensiteitsband: similar?.band || null,
      gepland: ps ? { titel: ps.title || null, gemist: !!ps.missed } : null,
      vermogenGemeten: isRun ? null : a.power_source === 'measured',
      belastingGeschat: a.tss_source === 'hr' || a.tss_source === 'fallback',
      excentrischeBelasting: isRun ? (detail.eccentric?.eccentricFlag ?? null) : null,
      werkblokken: currentBouts ? { aantal: currentBouts.count, basis: currentBouts.basis === 'power' ? 'vermogen' : 'hartslag' } : null,
    },
    vergelijking: similar ? {
      vergelijkbareSessies: similar.sessions.map(x => ({
        datum: x.date, naam: x.name, duurMin: x.durationMin, IFequivalent: x.ifEq, EF: x.ef, gemHartslag: x.avgHR, belasting: x.load,
        werkblokken: x.bouts ? { aantal: x.bouts.count, werkMin: x.bouts.workMin, gemW: x.bouts.avgW, gemHartslag: x.bouts.avgHR } : null,
      })),
      verschilMetGemiddelde: similar.delta ? {
        EFprocent: similar.delta.efPct, gemHartslagBpm: similar.delta.avgHRBpm, IFequivalent: similar.delta.ifEq,
      } : null,
      werkblokkenTegenVorigeKeer: similar.delta?.bouts ? {
        vorigeKeer: similar.delta.bouts.vs, aantalNu: similar.delta.bouts.countNow, aantalToen: similar.delta.bouts.countThen,
        verschilGemW: similar.delta.bouts.avgWDelta, verschilGemHartslag: similar.delta.bouts.avgHRDelta,
      } : null,
    } : null,
    plaatsing: placement?.recent === false ? { opmerking: 'activiteit ouder dan een week: geen plaatsing in het huidige plan' } : {
      komendeTweeDagen: (placement?.next48 || []).map(n => ({
        dag: n.dayOffset === 1 ? 'dag erna' : 'twee dagen erna', type: n.type, titel: n.title, dagdeel: n.timeOfDay,
        doelTSS: n.targetTSS, duurMin: n.durationMin, beendag: n.legs,
      })),
      week: placement?.week ? {
        geplandeDuurbelastingResterend: placement.week.remainingPlannedTSS, geplandeSessiesResterend: placement.week.remainingSessions,
        weekdoelDuurbelasting: placement.week.plannedTSS,
      } : null,
      fase: state.trainingPlan?.phase || null,
    },
  };
}

const ACTIVITY_SHOWN_TEXT = 'duur, afstand, hoogtemeters, vermogen (gem., NP), IF, belasting (TSS), hartslag (gem., max, % LTHR), zoneverdeling, de werkblokken van deze sessie, EF en belasting tegen de 30-daagse mediaan, TSB vóór de activiteit, belasting van de week tot nu en uren sinds de laatste krachtsessie';

app.post('/api/activity/:stravaId/analyse', async (req, res) => {
  try {
    if (!process.env.ANTHROPIC_API_KEY) return res.status(400).json({ error: 'Anthropic API key niet ingesteld' });
    const { stravaId } = req.params;
    const user = await reqUser(req);
    const cacheKey = 'activity_v10_' + stravaId;
    const hit = user.ai_insights?.[cacheKey];
    if (hit?.ts && Date.now() - hit.ts < 7 * 864e5 && hit.sections) {
      return res.json({ verdict: hit.verdict || null, sections: hit.sections, text: hit.text });
    }
    const activities = await getActivities(user.id);
    const settings = user.settings || {};
    const context = await buildActivityCoachContext(user, stravaId, activities, settings);
    if (!context) return res.status(404).json({ error: 'Activiteit niet gevonden in cache' });
    const isRun = context.sport === 'hardlopen';
    const athlete = athleteOf(activities, await getHevyWorkouts(user.id));
    const out = await runUserAiBlock(req.userId, {
      cacheKey, context, force: true,
      role: `Je bent een persoonlijke ${isRun ? 'hardloop' : 'wielren'}coach van een ${athlete.description}. Je schrijft het coachblok onder de cijfers van één ${isRun ? 'loop' : 'rit'}.`,
      shownText: ACTIVITY_SHOWN_TEXT,
      instructions: {
        vergelijking: 'hoe deze sessie zich verhoudt tot de vergelijkbare sessies in de CONTEXT. Bij werkblokken het verschil met de vorige keer, anders EF en hartslag. Een verschil in EF of hartslag onder ongeveer drie procent is ruis. Is vermogenGemeten false of belastingGeschat true, wees dan voorzichtig. Zijn er geen vergelijkbare sessies, zeg dat.',
        plaatsing: 'wat deze sessie betekent voor de komende twee dagen en het resterende weekdoel, met name een beendag of een harde sessie erna. Staat er een opmerking dat de activiteit oud is, zeg dan alleen dat.',
        advies: 'één concreet advies voor de komende twee dagen.',
      },
    });
    if (!out) return res.status(502).json({ error: 'Geen bruikbare coachtekst ontvangen' });
    res.json({ verdict: out.verdict, sections: out.sections, text: out.text });
  } catch (err) { sendAiError(res, err); }
});

// MU4: AI-gebruik deze maand. De eigenaar ziet iedereen en zet de limieten;
// een andere gebruiker ziet alleen haar eigen regel.
app.get('/api/ai-usage', async (req, res) => {
  try {
    const isOwner = await isOwnerId(req.userId);
    const { rows } = isOwner
      ? await query('SELECT id, username FROM users ORDER BY id')
      : await query('SELECT id, username FROM users WHERE id = $1', [req.userId]);
    res.json({ isOwner, month: aiUsageLib.monthKey(), defaultLimitUsd: aiUsageLib.defaultLimitUsd(), users: await aiUsage.overview(rows, isOwnerId) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Body { limitUsd: getal >= 0, of null voor de standaardlimiet }.
app.put('/api/ai-usage/:userId/limit', requireOwner, async (req, res) => {
  try {
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId <= 0) return res.status(400).json({ error: 'ongeldig id' });
    if (await isOwnerId(userId)) return res.status(400).json({ error: 'De eigenaar heeft geen limiet' });
    const raw = req.body?.limitUsd;
    const limit = raw === null || raw === '' || raw === undefined ? null : Number(raw);
    if (limit !== null && (!Number.isFinite(limit) || limit < 0 || limit > 1000)) return res.status(400).json({ error: 'Limiet moet tussen 0 en 1000 dollar liggen' });
    const target = await getUserById(userId).catch(() => null);
    if (!target) return res.status(404).json({ error: 'Gebruiker niet gevonden' });
    await aiUsage.setLimit(userId, limit === null ? null : Math.round(limit * 100) / 100);
    res.json((await aiUsage.overview([{ id: userId, username: target.username }], isOwnerId))[0]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/calibration', async (req, res) => {
  try {
    const user = await reqUser(req);
    res.json(user.calibration || { factor: 1.0, count: 0, reliable: false });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/calibration/recompute', async (req, res) => {
  try {
    const user = await reqUser(req);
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
    const user = await reqUser(req);
    const userId = user.id;
    const cpModel = await recomputeCpModel(userId);
    res.json(cpModel || { source: 'none' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/charts/compliance', async (req, res) => {
  try {
    const weeks = parseInt(req.query.weeks) || 26;
    const user = await reqUser(req);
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
    const user = await reqUser(req);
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
    const user = await reqUser(req);
    const userId = user.id;
    const [activities, weightMap, nutrition] = await Promise.all([
      getActivitiesLite(userId),
      getWeightMap(userId),
      getNutrition(userId),
    ]);
    const settings = user.settings || {};
    const cfg = { ftp: settings.ftp || null, unreliablePowerStart: settings.unreliablePowerStart || '2020-01-01', unreliablePowerEnd: settings.unreliablePowerEnd || '2020-12-31', sufferToTSSFactor: settings.sufferToTSSFactor || 1.0 };

    const weightSeries = Object.entries(weightMap || {})
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, kg]) => ({ date, kg: parseFloat(kg) }));

    // ATL/CTL/TSB — alleen duurtraining
    const dailyLoad = {};
    const _mt = {};
    const ftpAsOf = (d) => (_mt[d] ??= engine.ftpForDate(activities, settings, d));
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
    const user = await reqUser(req);
    const hevyWorkouts = await getHevyWorkouts(user.id);
    const fp = `strength|${hevyWorkouts.length}|${hevyWorkouts.reduce((mx, w) => (w.start_time > mx ? w.start_time : mx), '')}`;
    if (req.query.force !== '1') { const hit = memoGet(req.userId, fp, 'strength-trends'); if (hit) return res.json(hit); }
    const payload = engine.computeStrengthTrends(hevyWorkouts, { weeks: 26, minSessions: 3 });
    memoSet(req.userId, fp, 'strength-trends', payload);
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
    const user = await reqUser(req);
    const userId = user.id;
    if (!(await koppelingen.secret(userId, 'hevy'))) {
      return res.json(await withStrengthRows(userId, await getHevyWorkouts(userId)));
    }
    // ?sync=0: alleen de DB lezen (paginalading, LT4); de sync loopt op de achtergrond
    // via POST /api/bronnen/sync. Zelfde volgorde als na een sync: nieuwste eerst.
    if (req.query.sync === '0') {
      const stored = await getHevyWorkouts(userId);
      stored.sort((a, b) => b.start_time.localeCompare(a.start_time));
      return res.json(await withStrengthRows(userId, stored));
    }

    await syncHevy(userId);

    const merged = await getHevyWorkouts(userId);
    merged.sort((a, b) => b.start_time.localeCompare(a.start_time));

    try { await syncExerciseTemplates(userId, merged); }
    catch (e) { console.warn('syncExerciseTemplates fout:', e.message); }

    res.json(await withStrengthRows(userId, merged));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Nieuwe Hevy-workouts ophalen tot de nieuwste bekende. Logt elke poging in de
// synclog; gooit bij een fout door. Sleutel per gebruiker (MU3); zonder
// Hevy-koppeling: 0.
async function syncHevy(userId) {
  const hevyKey = await koppelingen.secret(userId, 'hevy');
  if (!hevyKey) return 0;
  const existing = await getHevyWorkouts(userId);
  const cutoff = existing.length > 0
    ? existing.reduce((max, w) => (w.start_time > max ? w.start_time : max), existing[0].start_time)
    : null;

  // Hevy weigert pageSize boven 10: nooit verhogen.
  const fetched = [];
  try {
    let page = 1;
    let done = false;
    while (!done) {
      let resp;
      try {
        resp = await axios.get('https://api.hevyapp.com/v1/workouts', {
          headers: { 'api-key': hevyKey },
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
  } catch (e) {
    await logSourceEvent(userId, { source: 'hevy', kind: 'ophalen', ok: false, error: e.message });
    throw e;
  }
  await logSourceEvent(userId, { source: 'hevy', kind: 'ophalen', ok: true, count: fetched.length });
  return fetched.length;
}

// ── Eigen krachtschema (KR3) ────────────────────────────────────────────────

// Alle Hevy-routines, ook nooit uitgevoerde. null zonder Hevy-koppeling.
// Hevy weigert pageSize boven 10: nooit verhogen.
async function fetchHevyRoutines(userId) {
  const hevyKey = await koppelingen.secret(userId, 'hevy');
  if (!hevyKey) return null;
  const routines = [];
  for (let page = 1, pages = 1; page <= pages; page++) {
    let resp;
    try {
      resp = await axios.get('https://api.hevyapp.com/v1/routines', {
        headers: { 'api-key': hevyKey }, params: { page, pageSize: 10 }, timeout: 15000,
      });
    } catch (e) {
      if (e.response?.status === 404) break; // geen (verdere) pagina's
      if (e.response?.status === 401 || e.response?.status === 403) throw new Error('Hevy weigert de sleutel (Instellingen, Koppelingen)');
      throw new Error('Hevy is niet bereikbaar: ' + e.message);
    }
    routines.push(...(resp.data?.routines || []));
    pages = Number(resp.data?.page_count) || 1;
  }
  return routines;
}

// Routines voor "Maak je plan": elke tik op Verder leest ze opnieuw, dus tien minuten
// onthouden. GET /api/hevy/routines haalt altijd vers op.
const ROUTINES_TTL_MS = 10 * 60000;
const routinesByUser = new Map();
async function rememberedRoutines(userId, { fresh = false } = {}) {
  const key = String(userId), hit = routinesByUser.get(key);
  if (!fresh && hit && Date.now() - hit.at < ROUTINES_TTL_MS) return hit.routines;
  const routines = await fetchHevyRoutines(userId);
  if (routines) routinesByUser.set(key, { at: Date.now(), routines }); else routinesByUser.delete(key);
  return routines;
}

// Wijzigingen in Hevy overnemen in het bewaarde schema, na een Hevy-sync. Doet
// niets zonder schema met Hevy-routines. Leest het schema opnieuw na het ophalen,
// zodat een wijziging van de gebruiker in de tussentijd blijft staan.
async function refreshStrengthPlan(user) {
  if (!user.settings?.strengthPlan?.trainings?.some(t => t.hevyRoutineId)) return;
  const routines = await fetchHevyRoutines(user.id);
  if (!routines) return;
  const current = (await getUserById(user.id)).settings?.strengthPlan;
  const plan = strengthPlan.refreshFromRoutines(current, routines, new Date().toISOString());
  if (!plan) return;
  await saveUserSetting(user.id, 'strengthPlan', plan);
  await syncExerciseTemplates(user.id, strengthPlan.templateSource(plan));
}

// Routines om uit te kiezen. Beenbelasting volgt pas na bewaren: die vraagt per
// onbekende oefening een losse Hevy-aanroep.
app.get('/api/hevy/routines', async (req, res) => {
  try {
    const user = await reqUser(req);
    let routines;
    try { routines = await rememberedRoutines(user.id, { fresh: true }); }
    catch (e) { return res.status(502).json({ error: e.message }); }
    res.json({ connected: routines !== null, routines: (routines || []).map(strengthPlan.trainingFromRoutine) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/strength-plan', async (req, res) => {
  try {
    const user = await reqUser(req);
    res.json({ strengthPlan: strengthPlan.strengthPlanView(user.settings?.strengthPlan, await getExerciseTemplates(user.id)) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Wat de krachtvragen al weten (KR5): koppeling, niveau uit Hevy en de bewaarde keuze.
async function strengthContext(user, hevyWorkouts, today) {
  const s = user.settings || {}, choice = strengthWeek.strengthChoice(s);
  const level = strengthLevel(hevyWorkouts.map(w => w.start_time).filter(Boolean), today);
  const synced = Object.values(s.strengthHevy?.routines || {}).map(l => l.syncedAt).filter(Boolean).sort().pop() || null;
  return {
    hevy: !!(await koppelingen.secret(user.id, 'hevy')), known: level !== null, level: level || choice.level, synced, limits: strengthStart.LIMITS,
    choice: choice.source ? { source: choice.source, equipment: choice.equipment, swaps: choice.swaps } : null,
    trainings: (s.strengthPlan?.trainings || []).map(({ id, name, hevyRoutineId, exercises }) => ({ id, name, hevyRoutineId: hevyRoutineId || null, exercises })),
  };
}

// Leest de krachtvragen (strengthStart.parseStrengthAnswer), met routines uit Hevy als
// het schema daaruit komt. → { settings, unknown } of { error, status }
async function readStrengthAnswer(user, answer, { nowMs, withEndurance }) {
  const hevyWorkouts = await getHevyWorkouts(user.id);
  let routines = null, hevyError = null;
  if (answer?.source === 'eigen' && Array.isArray(answer.trainings) && answer.trainings.some(t => t?.hevyRoutineId != null)) {
    try { routines = await rememberedRoutines(user.id); } catch (e) { hevyError = e.message; }
  }
  const nowIso = new Date(nowMs).toISOString();
  const { settings, error, missingRoutine } = strengthStart.parseStrengthAnswer(answer, { todayISO: nowIso.slice(0, 10), nowIso,
    history: hevyWorkouts.some(w => w.start_time), withEndurance, routines: routines || [], current: user.settings?.strengthPlan });
  if (missingRoutine && hevyError) return { error: hevyError, status: 502 };
  if (error) return { error, status: 400 };
  if (routines) await syncExerciseTemplates(user.id, strengthPlan.templateSource(settings.strengthPlan));
  return { settings, unknown: strengthStart.unknownExercises(settings.strengthPlan, await getExerciseTemplates(user.id)) };
}

// Kracht na het plannen (KR5): wat de krachtvragen al weten, en de uitleg bij de
// krachttrainingen in de week van ?date= (standaard vandaag).
app.get('/api/strength-choice', async (req, res) => {
  try {
    const user = await reqUser(req);
    const today = new Date().toISOString().slice(0, 10);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : today;
    const monday = getMondayOf(date), hevyWorkouts = await getHevyWorkouts(user.id);
    const days = Object.fromEntries(Object.entries(user.week_plan || {}).filter(([d, l]) => d >= monday && d <= addDaysISO(monday, 6) && Array.isArray(l)));
    res.json({
      context: await strengthContext(user, hevyWorkouts, today),
      details: strengthStart.strengthDetails({ days, settings: user.settings || {}, weekPlan: user.week_plan, hevyWorkouts, today,
        asOf: monday > today ? monday : today, goal: strengthWeek.canonGoal({ dominant_type: user.goals?.mode }) }),
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Kracht aanpassen als het plan al loopt (KR5). Body { answer } = de krachtvragen
// opnieuw; de weken die er al staan worden daarna opnieuw gepland. Of
// { swap: { from, to } } = één oefening wisselen; de week zelf blijft staan.
app.put('/api/strength-choice', async (req, res) => {
  try {
    const user = await reqUser(req), nowMs = Date.now(), today = new Date(nowMs).toISOString().slice(0, 10);
    const { answer, swap } = req.body || {};
    if (swap) {
      const { state } = strengthWeek.strengthStand({ settings: user.settings, weekPlan: user.week_plan, hevyWorkouts: await getHevyWorkouts(user.id), today, asOf: today });
      const r = strengthStart.swapExercise({ settings: user.settings, weekPlan: user.week_plan, from: swap.from, to: swap.to, today, level: state.level });
      if (r.error) return res.status(400).json({ error: r.error });
      await saveUserSetting(user.id, 'strengthChoice', r.strengthChoice);
      if (r.changed) await saveUserFields(user.id, { week_plan: r.weekPlan });
      return res.json({ changed: r.changed });
    }
    const withEndurance = user.settings?.strengthChoice?.enduranceSessions !== 0;
    const { settings, unknown, error, status } = await readStrengthAnswer(user, answer, { nowMs, withEndurance });
    if (error) return res.status(status).json({ error });
    if (unknown.length) return res.status(400).json({ error: 'Kies nog een spiergroep', unknown });
    for (const [key, value] of Object.entries(settings)) await saveUserSetting(user.id, key, value);
    const monday = planWeekStart('deze', nowMs);
    const weeks = [monday, addDaysISO(monday, 7)].filter(m => Object.entries(user.week_plan || {})
      .some(([d, l]) => d >= m && d <= addDaysISO(m, 6) && (l || []).some(x => x.source === 'planner')));
    for (const m of weeks) await runWeekplanGeneration(user.id, m);
    res.json({ weeks });
  } catch (err) {
    console.error('/api/strength-choice:', err.message, err.stack);
    res.status(500).json({ error: err.message });
  }
});

// Hele schema opslaan, op volgorde A, B, C. Body { trainings: [{ hevyRoutineId } |
// { id?, name, exercises: [{ title, muscle?, sets }] }] }; een lege lijst zet het
// schema uit. Plant zelf niets.
app.put('/api/strength-plan', async (req, res) => {
  try {
    const user = await reqUser(req);
    const trainings = req.body?.trainings;
    let routines = null, hevyError = null;
    if (Array.isArray(trainings) && trainings.some(t => t?.hevyRoutineId != null)) {
      try { routines = await fetchHevyRoutines(user.id); }
      catch (e) { hevyError = e.message; }
    }
    const { plan, error, missingRoutine } = strengthPlan.parseStrengthPlan(trainings, {
      routines: routines || [], current: user.settings?.strengthPlan, nowIso: new Date().toISOString(),
    });
    if (missingRoutine && hevyError) return res.status(502).json({ error: hevyError });
    if (missingRoutine && !routines) return res.status(400).json({ error: 'Hevy niet gekoppeld (Instellingen, Koppelingen)' });
    if (error) return res.status(400).json({ error });
    await saveUserSetting(user.id, 'strengthPlan', plan);
    if (routines) await syncExerciseTemplates(user.id, strengthPlan.templateSource(plan));
    res.json({ strengthPlan: strengthPlan.strengthPlanView(plan, await getExerciseTemplates(user.id)) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// KR6: het schema van PeakForm als routines in de Hevy van de gebruiker. Alleen op
// een klik; niets anders in de app roept dit aan. Body leeg: de trainingen uit het
// weekplan. Anders de keuzes van
// strengthLibrary.buildStrengthPlan ({ goal, equipment, level?, sessions?, minutes?,
// withEndurance?, phase?, age?, swaps? }) en overwrite: true om een routine die de
// gebruiker in Hevy aanpaste toch te vervangen.
const hevyRoutines = createHevyRoutines({
  http: axios,
  db: { getUserById, saveUserSetting, getHevyWorkouts, getExerciseTemplates, upsertExerciseTemplate },
  getSecret: userId => koppelingen.secret(userId, 'hevy'),
  listRoutines: fetchHevyRoutines,
});
app.post('/api/strength-plan/hevy', async (req, res) => {
  try {
    const user = await reqUser(req);
    const { overwrite, ...choice } = req.body || {};
    res.json(await hevyRoutines.send(user.id, choice, { overwrite: overwrite === true }));
  } catch (err) { res.status(err.status || 500).json({ error: err.message, ...(err.result || {}) }); }
});

app.get('/api/hevy/workout/:hevyId/muscles', async (req, res) => {
  try {
    const user = await reqUser(req);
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
    const user = await reqUser(req);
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
    const user = await reqUser(req);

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

    const athlete = athleteOf(await getActivitiesLite(user.id), await getHevyWorkouts(user.id));
    const aiData = await anthropicMessages(user.id, 'workout', {
      max_tokens: 250,
      system: `Je bent een persoonlijke krachttrainingscoach van een ${athlete.description}.` + ' Onder je tekst staan al de kerncijfers (duur, werksets, volume, gemiddelde RPE, beenbelasting), de sets per oefening, de e1RM per oefening, de werksets per spiergroep en het advies voor de volgende keer. Herhaal die niet en noem geen getallen. Schrijf maximaal 2 korte zinnen duiding: wat betekent deze sessie, gezien de vergelijking met de vorige keer dezelfde routine, het weekvolume en de volgende geplande sessie. Een e1RM-verschil binnen meetruis is geen vooruitgang of achteruitgang. Oordeel niet over RPE 10 als feit. Platte tekst: geen markdown, geen opsommingen, geen gedachtestreepjes.',
      messages: [{ role: 'user', content: lines.join('\n') }]
    });

    const responseText = anthropicText(aiData);
    const freshUser = await reqUser(req);
    const updatedInsights = { ...(freshUser.ai_insights || {}) };
    updatedInsights[cacheKey] = { text: responseText, ts: Date.now() };
    await saveUserFields(freshUser.id, { ai_insights: updatedInsights });

    res.json({ text: responseText });
  } catch (err) { sendAiError(res, err); }
});

// ── Slaap ─────────────────────────────────────────────────────────────────────

app.post('/api/sleep', async (req, res) => {
  try {
    const { date, hours, quality } = req.body || {};
    if (!date || typeof hours !== 'number' || isNaN(hours)) return res.status(400).json({ error: 'date en hours vereist' });
    const user = await reqUser(req);
    await upsertSleep(user.id, date, { hours, quality, source: 'manual' });
    await logSourceEvent(user.id, { source: 'slaap', kind: 'handmatig', ok: true, count: 1 });
    res.json({ ok: true });
  } catch(err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/sleep/today', async (req, res) => {
  try {
    const user = await reqUser(req);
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
  let userId = null;
  const fail = async (status, error) => {
    if (userId != null) await logSourceEvent(userId, { source: 'gewicht', kind: 'import', ok: false, error });
    return res.status(status).json({ error });
  };
  try {
    userId = (await reqUser(req)).id;
    if (!req.file) return fail(400, 'Geen bestand ontvangen');

    const parsed = parseWeightCsv(req.file.buffer);
    if (parsed.error) return fail(400, parsed.error);

    const { entries, isLbs } = parsed;
    const imported = {};
    for (const { date, weight } of entries) {
      const w = isLbs ? Math.round(weight * 0.453592 * 10) / 10 : Math.round(weight * 10) / 10;
      if (!imported[date]) imported[date] = String(w);
    }

    const count = Object.keys(imported).length;
    if (count === 0) return fail(400, `Geen geldige metingen gevonden. ${weightImportErrorMsg(parsed)}`);

    const existing = await getWeightMap(userId);
    let added = 0;
    for (const [date, wStr] of Object.entries(imported)) {
      if (existing[date] != null) continue; // bestaande invoer wint, niet overschrijven
      await upsertWeight(userId, date, parseFloat(wStr), 'import');
      added++;
    }
    await logSourceEvent(userId, { source: 'gewicht', kind: 'import', ok: true, count: added });

    const sorted = Object.keys(imported).sort();
    const skipped = parsed.measureRowsFound - count;
    const totalAfter = Object.keys({ ...existing, ...imported }).length;
    res.json({ imported: count, skipped: Math.max(0, skipped), total: totalAfter, oldest: sorted[0], newest: sorted[sorted.length - 1], unit: isLbs ? 'lbs omgezet naar kg' : 'kg' });
  } catch (err) { await fail(500, 'Import mislukt: ' + err.message); }
});

// ── Coach-tab (M6): bewaard weekrapport met vingerafdruk ────────────────────
// De engine levert alle cijfers; de AI schrijft alleen de tekst. Het rapport
// wordt bewaard in users.ai_insights.coach_report en pas opnieuw gemaakt als de
// vingerafdruk (coachReport.coachFingerprint) verandert of als Pieter een
// notitie meegeeft.
// De FTP waarmee het plan rekent, met de regels van canon:FIE-04, canon:FIE-11
// en canon:FIE-13; dezelfde die planWeek gebruikt.
function planFtp({ activities, weekPlan, settings, monday, today }) {
  const profile = engine.computeRideProfile(activities, weekPlan, settings, monday, today);
  const status = engine.ftpStatus(activities, settings, today, { beginner: profile.mode === 'beginner', pauseBefore: profile.pauseBefore });
  return { ftp: status.ftp, ftpIndoor: engine.indoorFtp(status, profile) };
}

async function loadCoachContext(userId) {
  const user = await getUserById(userId);
  // planInputs (C5j): zelfde urenbudget en leerlaag als de planner, zodat de
  // fase, het weekdoel en de herstelweek in de coach gelijk zijn aan Week/Planning.
  const [activities, hevyWorkouts, weight, nutrition, sleep, inputs] = await Promise.all([
    getActivitiesLite(userId), getHevyWorkouts(userId), getWeightMap(userId), getNutrition(userId), getSleep(userId),
    planInputs(user),
  ]);
  const { templatesById, goalEvents } = inputs;
  const settings = user.settings || {};
  const weekPlan = user.week_plan || {};
  const data = {
    activityCache: { lastSync: null, activities }, hevyWorkouts, weight, nutrition, sleep, weekPlan, settings,
    calibration: user.calibration || { factor: 1.0, count: 0, reliable: false }, cpModel: user.cp_model || null,
    goals: user.goals || {}, patterns: user.patterns || [], weekAvailability: user.week_availability || {},
    ...inputs,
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
  return { user, activities, hevyWorkouts, templatesById, goalEvents, weight, nutrition, sleep, settings, weekPlan, state, monday, sunday, today, lastActivity, fp };
}

// Contextobject voor het weekrapport (AI5): alleen engine-uitkomsten. Wat al in
// de tegels op Coach staat (TSB, ACWR, belasting deze week, verdeling 8 weken)
// gaat alleen in woorden mee; coachShownNumbers levert die getallen voor de
// controle. Geen ruwe activiteitenlijst meer: de terugblik komt uit
// engine.weekReview, de rest uit computeFullState.
function buildCoachContext(ctx, note, prevReport) {
  const { user, activities, hevyWorkouts, settings, weekPlan, state, today, sunday, weight } = ctx;
  const goals = user.goals || {};
  const em = state.enduranceMetrics || {}, sm = state.strengthMetrics, ns = state.nutritionSummary || {};
  const opt = state.personalModel?.optimalTSB || { min: -10, max: 5 };
  // Afvaltempo alleen toetsen tijdens een cut (coach-gaten punt 1); daarbuiten geen doeltempo.
  const phase = nutritionPhase.nutritionPhase(settings, today);
  const targetLoss = nutritionPhase.isCut(phase) ? (settings.targetWeightLossPerWeek || 0.7) : null;
  const review = engine.weekReview(activities, hevyWorkouts, weekPlan, weight || {}, settings, today,
    { dailyETL: state.enduranceDailyETL, targetLossPerWeek: targetLoss });
  const form = engine.judgedTsb(em); // null bij te weinig historie
  const tsbWord = form == null ? 'onbekend' : form < opt.min ? 'onder je optimum' : form > opt.max ? 'boven je optimum' : 'binnen je optimum';
  return {
    vandaag: today,
    vorigRapport: prevReport,
    terugblik: { vorigeWeek: review.vorigeWeek, weekDaarvoor: review.weekDaarvoor, verschil: review.verschil },
    dezeWeek: {
      ...review.dezeWeek,
      aanpassingenEngine: coachReport.weekAdjustments(state.adaptivePlan, today, sunday).map(a => ({ dag: a.date, sessie: a.title || a.type, voorstel: a.suggestion, reden: a.reason })),
      vasteSessies: describeFixedSessions(user.patterns || []) || null,
    },
    duur: {
      vormTovOptimum: tsbWord,
      acwrStatus: coachReport.acwrStatus(em.acwr, settings.alerts) || 'onbekend',
      monotony: em.monotony ?? null,
      readiness: state.readiness ? { score: state.readiness.total, oordeel: state.readiness.interpretation } : null,
      overreaching: { niveau: state.overreaching?.level || 'none', signalen: state.overreaching?.flags || [] },
      ftp: state.ftpInfo ? { watt: state.ftpInfo.ftp, methode: state.ftpInfo.method } : null,
    },
    kracht: sm ? {
      trend: sm.trend, dagenSindsLaatsteSessie: sm.daysSinceLastSession,
      spiergroepen: Object.fromEntries(Object.entries(sm.muscleGroups || {}).map(([g, v]) => [g, { trend: v.trend, dagenGeleden: v.daysSinceLastSession === 999 ? null : v.daysSinceLastSession }])),
      e1rm: (sm.e1RMTrends || []).slice(0, 6).map(e => ({ oefening: e.exercise, vanKg: e.sessions[0]?.e1rm ?? null, naarKg: e.sessions[e.sessions.length - 1]?.e1rm ?? null })),
    } : null,
    plateaus: (state.plateaus || []).map(p => ({ domein: p.domain, oefening: p.exercise || null, detail: p.detail })),
    voeding: {
      fase: phase ? { fase: phase.fase, sinds: phase.sinds, wekenSinds: phase.wekenSinds } : null,
      doelEngine: ns.macroTargets ? { kcal: ns.macroTargets.kcal, eiwitG: ns.macroTargets.proteinG, eiwitGPerKg: ns.macroTargets.proteinGPerKg, khG: ns.macroTargets.carbsG, vetG: ns.macroTargets.fatG } : null,
      inname7d: ns.daysLogged ? { gemKcal: ns.avgKcal, gemEiwitG: ns.avgProtein, eiwitGPerKg: ns.proteinPerKg ?? null, dagenVolledigGelogd: ns.daysLogged } : null,
      dagenOnvolledigGelogd: ns.daysPartial || 0, // tellen niet mee in inname7d en zeggen niets over ondervoeding
    },
    gewicht: { huidigKg: state.currentWeight ?? null, doelKg: goals.weightTarget || null, doeltempoKgPerWeek: review.doeltempoGewichtKgPerWeek },
    doelen: { primair: goals.primary || goals.primaryGoal || null, tijdlijn: goals.timeline || null, context: goals.context || null },
    notitie: note || null,
  };
}

// Getallen die al als tegel op Coach staan; het rapport mag ze niet herhalen.
function coachShownNumbers(ctx) {
  const em = ctx.state.enduranceMetrics || {};
  const load = weeklyLoadTotals(ctx.state.enduranceDailyETL, ctx.monday, ctx.today, 8);
  const dist = coachReport.distributionOverWeeks(ctx.state.zoneBreakdown, engine.classifyTrainingModel, 8);
  return [
    em.tsb != null ? Math.round(em.tsb) : null,
    em.acwr != null ? Number(em.acwr).toFixed(2) : null,
    load?.current?.tss ?? null,
    ...(dist ? [dist.lowPct, dist.midPct, dist.highPct] : []),
  ].filter(v => v != null).map(String);
}

function buildCoachSystemPrompt(ctx, athlete) {
  const literature = ctx.user.literature || [];
  const literatureContext = literature.length ? literature.map(l => `--- ${l.title} ---\n${l.content}`).join('\n\n') : 'Geen literatuur toegevoegd door gebruiker.';
  const titles = coachReport.SECTION_TITLES;
  const phase = nutritionPhase.nutritionPhase(ctx.settings, ctx.today);
  const phaseRole = !phase ? '' : phase.fase === 'cut' ? ' in een cut' : phase.fase === 'onderhoud' ? ' die op onderhoud eet' : ' in een opbouwfase';
  const profile = athleteOf(ctx.activities, ctx.hevyWorkouts);
  const sports = profile.sports ? ` (${profile.sports})` : '';
  return `Je bent een sport- en voedingswetenschappelijk onderlegde coach van ${athlete?.firstname || displayName(ctx.user)}, een ${profile.description}${sports}${phaseRole}. Je schrijft het weekrapport op de Coach-tab. Een deterministische engine heeft alles berekend en levert een CONTEXT als JSON. Reken of schat niets zelf.

Je rapport voegt duiding toe aan de tegels en de grafiek op dezelfde pagina. Die tonen al de vorm (TSB) met optimumband, de ACWR, de belasting van deze week met de vorige weken en de intensiteitsverdeling over acht weken. Noem die nooit als getal; beschrijf ze in woorden (bijvoorbeeld "onder je optimum").

Kader: Banister-impulsresponsmodel; ACWR optimaal 0,8 tot 1,3 (Gabbett 2016); monotony boven 2 is te weinig variatie (Foster 1998); gepolariseerde verdeling (Seiler 2010); concurrent training: duurvolume remt krachtadaptatie meer dan intensiteit (Wilson 2012), kracht vóór duur met voldoende herstel. ${nutritionPhase.phaseKader(phase)} De voedingsfase staat in CONTEXT.voeding.fase. ATL, CTL en TSB gaan alleen over duurtraining; kracht beoordeel je apart.

DOOR GEBRUIKER AANGELEVERDE LITERATUUR (alleen als inhoudelijke bron, niet als bron van getallen)
${literatureContext}

OPDRACHT
Antwoord met ÉÉN JSON-object zonder tekst eromheen:
{"prioriteit": "...", "secties": [{"titel": "...", "samenvatting": "...", "tekst": "...", "actie": "..."}]}
- prioriteit: de ene weekprioriteit, maximaal 10 woorden, zonder getallen.
- secties: precies ${titles.length}, in deze volgorde en met deze titels: ${titles.map(t => '"' + t + '"').join(', ')}.
- "Vorige week": vergelijk terugblik.vorigeWeek met terugblik.weekDaarvoor (belasting, uren, sessies, naleving, verdeling) en zeg bij vorigRapport of de acties zijn uitgevoerd en wat dat deed, afgeleid uit de naleving en de verschillen. Zonder vorigRapport alleen de vergelijking.
- "Samenhang": hoe duur, kracht en voeding elkaar deze week beïnvloeden.
- "Sessies deze week": plaats dezeWeek.resterend en de aanpassingen van de engine, met de gevolgen voor de rest van de week.
- "Rode vlaggen": alleen overreaching, plateaus of signalen uit de CONTEXT; anders zeg je dat er geen zijn.
- samenvatting: één korte zin die zonder de rest leesbaar is.
- tekst: één of twee korte alinea's (gescheiden door een lege regel), maximaal ~70 woorden. Vergelijk en plaats; herhaal geen kale cijfers.
- actie: één concrete handeling, of een lege string als er niets te doen is. Over de hele week hooguit drie acties.
- Getallen: alleen letterlijk uit de CONTEXT en altijd tussen [[ en ]], bijvoorbeeld [[2,1 g/kg]]. Een zin met een ander of een los getal wordt weggelaten. Schrijf dagen en tijdsduren in woorden.
- Nederlands, platte tekst, geen markdown, geen opsommingen, geen gedachtestreepjes.`;
}

app.get('/api/coach', async (req, res) => {
  try {
    const ctx = await loadCoachContext(req.userId);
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
    const ctx = await loadCoachContext(req.userId);
    const saved = ctx.user.ai_insights?.coach_report || null;
    if (!note && saved && saved.key === ctx.fp.key && saved.report) {
      return res.json({ report: saved.report, reportTs: saved.ts, reportReason: saved.reason, fresh: true, cached: true });
    }
    const prevReport = coachReport.previousWeekReport(saved, ctx.user.ai_insights?.coach_report_prev || null, ctx.monday);
    const context = buildCoachContext(ctx, note, prevReport);
    const respData = await anthropicMessages(ctx.user.id, 'weekrapport', {
      max_tokens: 3500,
      system: buildCoachSystemPrompt(ctx, req.body?.athlete),
      messages: [{ role: 'user', content: 'CONTEXT\n' + JSON.stringify(context) }]
    });
    const checked = coachReport.verifyCoachReport(coachReport.parseCoachReport(anthropicText(respData)), context, coachShownNumbers(ctx));
    if (!checked) return res.status(502).json({ error: 'De coach gaf geen leesbaar rapport terug. Probeer het opnieuw.' });
    if (checked.dropped.length) console.warn(`Weekrapport: ${checked.dropped.length} zin(nen) weggelaten wegens onbekende of al getoonde getallen`);
    const report = checked.report;
    const reason = note ? 'met je notitie' : coachReport.refreshReason(saved?.parts || null, ctx.fp.parts,
      ctx.lastActivity ? { type: ctx.lastActivity.type, start_date: ctx.lastActivity.start_date } : null);
    const entry = { key: ctx.fp.key, parts: ctx.fp.parts, report, reason, note: note || null, ts: Date.now() };
    const freshUser = await reqUser(req);
    const insights = { ...(freshUser.ai_insights || {}), coach_report: entry };
    // Het rapport van een eerdere week blijft bewaard voor de terugblik.
    if (saved?.report && saved.parts?.week && saved.parts.week < ctx.monday) insights.coach_report_prev = saved;
    await saveUserFields(freshUser.id, { ai_insights: insights });
    res.json({ report, reportTs: entry.ts, reportReason: reason, fresh: true, cached: false });
  } catch (err) {
    console.error('coach report error:', err.response?.data || err.message);
    sendAiError(res, err, 'Rapport maken mislukt: ');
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
  const zone = engine.activityZoneClassification({ ...a, _unreliablePower: unreliable }, engine.knownFtpForDate(activities, settings, date), settings.hrMax || 197, settings);
  const etl = engine.computeETLForActivity({ ...a, _unreliablePower: unreliable }, settings, ftp).etl;
  const facts = {
    datum: date, ...coachTools.clockFields(coachTools.stravaWindow(a)), type: a.type, naam: a.name || null,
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
  const analysis = aiInsights?.['activity_v10_' + a.id];
  return { facts, analysis: analysis?.text || null };
}

// profileText: coachProfile.profileForPrompt (P1), vervangt de losse geheugenlijst.
// intakeText: coachIntake.intakeForPrompt (P5), leeg als er niets te vragen is.
function buildCoachChatSystem(ctx, topic, topicFacts, athlete, profileText = '', intakeText = '') {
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
  // CG6: gemiddeld gewicht van de laatste twee volle weken (engine.weightByWeek), voor de check na een faseswitch.
  const thisMon = addDaysISO(today, -((new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const wWeeks = engine.weightByWeek(ctx.weight || {}, addDaysISO(thisMon, -14), addDaysISO(thisMon, -1));
  const weightWeeksTxt = wWeeks.some(w => w.avgKg != null)
    ? 'weekgemiddelde vorige volle weken (engine): ' + wWeeks.map(w => `week vanaf ${w.weekStart} ${w.avgKg ?? 'geen weging'}${w.avgKg != null ? ' kg (' + w.weighIns + ' wegingen)' : ''}`).join(', ') + (wWeeks[1].diffKg != null ? `, verschil ${wWeeks[1].diffKg} kg` : '') + '; langer verloop: haal_gewicht'
    : 'geen wegingen in de vorige twee volle weken; verloop: haal_gewicht';
  const strengthCore = coachTools.strengthCore(ctx.hevyWorkouts || [], today);
  const sleepCore = coachTools.sleepCore(ctx.sleep || {}, state.sleepMetrics, today);
  const sessionsCore = coachTools.sessionsCore(ctx.activities || [], ctx.hevyWorkouts || [], today);
  const execCore = coachTools.executionCore((ctx.user.progression_levels || {}).log || [], weekPlan, today);
  const monday = getMondayOf(today);
  const plannedWeekTSS = Object.entries(weekPlan || {}).filter(([d]) => d >= monday && d <= addDaysISO(monday, 6))
    .reduce((t, [, ss]) => t + (ss || []).reduce((u, x) => u + (x && !x.unplanned && x.type !== 'rest' ? Number(x.targetTSS || x.tss) || 0 : 0), 0), 0);
  const periodization = coachTools.phaseCore(state.trainingPlan, today, {
    doneTSS: engine.weekLoadSoFar(state.enduranceDailyETL, today, ctx.activities || [])?.etl ?? null,
    plannedTSS: plannedWeekTSS ? Math.round(plannedWeekTSS) : null,
  });
  const readinessCore = coachTools.readinessCore(state.readiness);
  const planDone = coachChat.planVsDone(weekPlan, today);

  const phase = nutritionPhase.nutritionPhase(settings, today);
  const mt = ns.macroTargets;
  const macroTxt = !mt ? 'geen kcal-doel ingesteld, dus geen macrodoelen'
    : `${mt.kcal} kcal/dag; ` + (mt.proteinG != null
      ? `eiwit ${mt.proteinG} g (${mt.proteinGPerKg} g/kg), koolhydraten ${mt.carbsG} g, vet ${mt.fatG} g${mt.feasible === false ? ' (eiwit en vet passen niet binnen het kcal-doel)' : ''}`
      : `vet ${mt.fatG} g; eiwit en koolhydraten pas na een weging`);

  return `${coachChat.chatGuide(athlete?.firstname || displayName(ctx.user), phase, athleteOf(ctx.activities, ctx.hevyWorkouts).description)}

WETENSCHAPPELIJK KADER (canon: docs/PeakForm_Trainingstheorie.md)
Banister: TSB = CTL − ATL. ACWR optimaal 0,8–1,3 (Gabbett 2016), boven 1,5 verhoogd blessurerisico. Monotony boven 2,0 = te weinig variatie (Foster 1998). Gepolariseerd ~80% laag (Seiler 2010). Concurrent training: duurvolume is de sterkste interferentiebron (Wilson 2012), kracht vóór duur met minimaal 6 uur herstel. ${nutritionPhase.phaseKader(phase)}
Meer uit de canon (per sectiekop, citeer op sectiekop): haal_canon.

VANDAAG: ${dn} (${today})

BEREKEND DOOR DE ENGINE
- Readiness ${readinessCore ? JSON.stringify(readinessCore) : 'onbekend'} (onderdelen als score/max; totaal is hun som)
- Periodisering (engine trainingPlan; duur_tss_tot_nu = duur-TSS ma t/m vandaag): ${periodization ? JSON.stringify(periodization) : 'geen actief trainingsplan'}. Herstelweek = minder belasting, geen extra sessies voorstellen om het weekdoel te halen.
- Duur: ATL ${em.atl ?? '–'} · CTL ${em.ctl ?? '–'} · TSB ${em.tsb ?? '–'} (persoonlijk optimum ${opt.min} tot ${opt.max}) · ACWR ${em.acwr ?? '–'} (${coachReport.acwrStatus(em.acwr, settings.alerts) || 'onbekend'}) · monotony ${em.monotony ?? '–'} · ETL 7 dagen ${em.weeklyLoad ?? '–'}
${em.reliability && em.reliability !== 'ok' ? `- Let op: korte trainingshistorie (${em.historyDays} dagen). ATL, CTL en TSB beginnen op 0, dus een lage TSB is hier geen teken van vermoeidheid. Vorm voor een oordeel: ${engine.judgedTsb(em) ?? 'nog niet te beoordelen (vanaf 28 dagen)'}\n` : ''}- Overreaching: ${state.overreaching?.level || 'none'}${state.overreaching?.flags?.length ? ' (' + state.overreaching.flags.join('; ') + ')' : ''}
- Plateaus: ${(state.plateaus || []).length ? state.plateaus.map(p => p.domain + (p.exercise ? ' ' + p.exercise : '') + ': ' + p.detail).join('; ') : 'geen'}
- Verdeling 8 weken: ${dist ? `${dist.lowPct}% laag / ${dist.midPct}% midden / ${dist.highPct}% hoog (${dist.model})` : 'onvoldoende data'}
- Rolling FTP: ${state.ftpInfo ? state.ftpInfo.ftp + ' W' : 'onbekend'}
- Kracht: ${sm ? `volume load week tot nu (ma t/m ${sm.weekToDate?.through}) ${sm.weeklyLoad} tegenover gem. ${sm.avgSameDays3w} op dezelfde dagen van de 3 vorige weken (${sm.trend}); vergelijk de lopende week nooit met volle weken. ${sm.daysSinceLastSession} dagen sinds laatste sessie` : 'geen Hevy-data'}
- Voedingsfase: ${nutritionPhase.phaseLine(phase)}
- Voedingsdoel (engine): ${macroTxt}
- Voeding 7 dagen: ${ns.daysLogged ? `${ns.avgKcal} kcal/dag, ${ns.avgProtein} g eiwit (${ns.proteinPerKg ?? '–'} g/kg), ${ns.daysLogged} dagen volledig gelogd` : 'geen volledig gelogde dagen, inname onbekend'}${ns.daysPartial ? `; ${ns.daysPartial} dagen onvolledig gelogd, die tellen niet mee en zeggen niets over ondervoeding` : ''}
- Gewicht: ${state.currentWeight ?? 'onbekend'} kg (doelen, streefgewicht en drempels staan in het coachprofiel); ${weightWeeksTxt}
- Laatste uitvoeringen intervalworkouts (planner, 14 dagen; inhoud en uitvoering per herhaling: haal_sessie_inhoud, niveaus: haal_progressie): ${execCore.length ? JSON.stringify(execCore) : 'geen'}

KRACHT: WERKSETS LAATSTE 2 SESSIES PER OEFENING (Hevy, laatste 4 weken; e1rm = engine, Epley op de beste werkset)
${strengthCore.length ? JSON.stringify(strengthCore) : 'Geen krachtsessies in de laatste 4 weken.'}

SESSIES LAATSTE 7 DAGEN (lokale kloktijd, chronologisch; kracht uit Hevy, rest uit Strava; uur_na_vorige = uren tussen einde vorige sessie en start van deze, berekend door de server)
Gebruik start, eind en uur_na_vorige voor volgorde en herstel tussen sessies op dezelfde dag (kracht vóór duur, minimaal 6 uur ertussen). Reken die tussentijd niet zelf na. Voor oudere sessies: haal_activiteiten geeft ook start en eind.
${sessionsCore.length ? JSON.stringify(sessionsCore) : 'Geen sessies in de laatste 7 dagen.'}

SLAAP LAATSTE 7 DAGEN (uren, kwaliteit 1-5; engine = behoefte, schuld, nachtscore)
${sleepCore.nachten.length || sleepCore.engine ? JSON.stringify(sleepCore) : 'Geen slaap gelogd.'}

GEPLAND TEGENOVER GEDAAN DEZE WEEK (maandag t/m gisteren; status uit dezelfde regel als de Week-tab: binnen 20% van plan-TSS op plan, 21-50% afwijking, meer dan 50% of gemist ver naast plan)
${planDone.length ? JSON.stringify(planDone) : (today === monday ? 'Vandaag is maandag: nog geen eerdere dagen deze week.' : 'Geen sessies gepland op eerdere dagen deze week.')}

WEEKPLAN (vandaag t/m ${end}, sessienummers tussen [ ])
${coachChat.planForPrompt(weekPlan, today) || 'Geen sessies gepland.'}
Fietsplafond na beendag (engine): ${ceilingTxt || 'geen beperking'}
Aanpassingen van de engine deze week: ${adj.length ? adj.map(a => `${a.date} ${a.title || a.type}: ${a.suggestion}`).join('; ') : 'geen'}

WEEKRAPPORT DAT DE ATLEET AL HEEFT GELEZEN
${report ? report.prioriteit + '\n' + report.secties.map(x => x.titel + ': ' + x.samenvatting).join('\n') : 'Nog geen rapport.'}
${profileText ? '\n' + profileText + '\n' : ''}${intakeText ? '\n' + intakeText + '\n' : ''}${topic ? `
ONDERWERP VAN HET GESPREK: ${topic.label}
Berekende waarden van deze activiteit: ${JSON.stringify(topicFacts?.facts || {})}
${topicFacts?.analysis ? 'Eerdere korte analyse op de activiteitpagina: ' + topicFacts.analysis : ''}
Begin bij deze activiteit, tenzij de atleet iets anders vraagt.` : ''}`;
}

// Coachprofiel (P1): live sitebronnen per knoop plus het geheugen. Leest
// beschikbaarheid (vandaag + 13 dagen) en de bronstatus erbij; de rest komt uit
// loadCoachContext. Geeft het profiel (coachProfile.buildProfile).
async function loadCoachProfile(ctx, memories, keys = null) {
  const end = addDaysISO(ctx.today, coachProfile.AVAILABILITY_DAYS - 1);
  const [slots, bron] = await Promise.all([
    getAvailabilitySlots(ctx.user.id, ctx.today, end),
    bronnenOverzicht(ctx.user).catch(err => { console.warn('coachprofiel: bronstatus niet beschikbaar', err.message); return null; }),
  ]);
  return coachProfile.buildProfile({
    user: ctx.user, settings: ctx.settings, goalEvents: ctx.goalEvents || [], weight: ctx.weight || {},
    availabilitySlots: mergeAvailabilityView(slots, ctx.user.week_availability || {}, ctx.today, end, ctx.user.settings?.weekPattern),
    bronStatus: bron?.bronnen || null, memories, today: ctx.today, keys,
  });
}

// Koppeldoelen van het onderwerp (M6l): activiteit (sport, weekdag, Hevy-oefeningen
// en spiergroepen van die dag, geplande krachtsplit) en het gesprek zelf.
function coachMemoryTopicKeys(ctx, activityId, conversationId) {
  const id = Number(activityId);
  const activity = Number.isFinite(id) && id > 0 ? (ctx.activities || []).find(x => Number(x.id) === id) || null : null;
  return coachMemory.topicKeys({ activity, hevyWorkouts: ctx.hevyWorkouts, templatesById: ctx.templatesById, weekPlan: ctx.weekPlan, conversationId });
}

// Trainingscanon voor haal_canon: één keer lezen, daarna uit het geheugen.
let _canonText = null;
function canonText() {
  if (_canonText === null) {
    try { _canonText = _fss.readFileSync(path.join(__dirname, 'docs', 'PeakForm_Trainingstheorie.md'), 'utf8'); }
    catch (e) { console.warn('haal_canon: canon niet leesbaar', e.message); _canonText = ''; }
  }
  return _canonText;
}

// Data voor de alleen-lezen coachtools: alles uit loadCoachContext (DB), activiteitfeiten via de engine.
function coachToolData(ctx) {
  return {
    hevyWorkouts: ctx.hevyWorkouts || [], activities: ctx.activities || [], sleepMap: ctx.sleep || {},
    nutrition: ctx.nutrition || {}, weightKg: ctx.state.currentWeight ?? null, todayISO: ctx.today,
    literature: ctx.user.literature || [], weightMap: ctx.weight || {}, templatesById: ctx.templatesById || {},
    garminDaily: ctx.garminDaily || [],
    weekPlan: ctx.weekPlan || {}, progressionLog: (ctx.user.progression_levels || {}).log || [], canonText: canonText(),
    activityFacts: a => coachActivityFacts(a, ctx.activities, ctx.settings, null).facts,
  };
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

// Gesprekken (M6h). Zonder ?conversation opent de tab het laatst actieve
// gesprek; met ?new=1 of met een activiteit als onderwerp een leeg nieuw
// gesprek. Een nieuw gesprek bestaat pas in de DB na het eerste bericht.
app.get('/api/coach/chat', async (req, res) => {
  try {
    const ctx = await loadCoachContext(req.userId);
    const { topic } = coachTopicFor(ctx, req.query.activity);
    const convId = Number(req.query.conversation);
    let conversation = null;
    if (Number.isInteger(convId) && convId > 0) {
      conversation = await getCoachConversation(ctx.user.id, convId);
      if (!conversation) return res.status(404).json({ error: 'Gesprek niet gevonden' });
    } else if (!topic && req.query.new !== '1') {
      conversation = (await listCoachConversations(ctx.user.id, { limit: 1 }))[0] || null;
    }
    const messages = conversation ? await getCoachMessages(ctx.user.id, { conversationId: conversation.id, limit: 200 }) : [];
    res.json({
      conversation, messages, topic,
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

// Coachprofiel (P1): precies wat de coach over de atleet leest, per knoop.
// Site-regels live met href naar de bronpagina, geheugenregels met id.
app.get('/api/coach/profile', async (req, res) => {
  try {
    const ctx = await loadCoachContext(req.userId);
    const profile = await loadCoachProfile(ctx, await listCoachMemory(ctx.user.id));
    res.json({ ...profile, today: ctx.today });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Archief: eerdere gesprekken, laatst actief eerst (alleen met berichten).
app.get('/api/coach/conversations', async (req, res) => {
  try {
    const user = await reqUser(req);
    res.json({ conversations: await listCoachConversations(user.id, { limit: 100 }) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/coach/chat', async (req, res) => {
  let conversation = null, recorder = null;
  try {
    if (!process.env.ANTHROPIC_API_KEY) return res.status(400).json({ error: 'Anthropic API key niet ingesteld' });
    const message = String(req.body?.message || '').trim().slice(0, 2000);
    if (!message) return res.status(400).json({ error: 'Leeg bericht' });
    const ctx = await loadCoachContext(req.userId);
    const { topic, facts } = coachTopicFor(ctx, req.body?.activityId);
    const quote = coachChat.normalizeQuote(req.body?.quote);
    // Alleen het huidige gesprek gaat mee; zonder conversationId begint hier een nieuw.
    const convId = Number(req.body?.conversationId);
    if (Number.isInteger(convId) && convId > 0) {
      conversation = await getCoachConversation(ctx.user.id, convId);
      if (!conversation) return res.status(404).json({ error: 'Gesprek niet gevonden' });
    } else {
      conversation = await createCoachConversation(ctx.user.id, coachChat.conversationTitle(message));
    }
    const history = await getCoachMessages(ctx.user.id, { conversationId: conversation.id, limit: 20, withTrace: true });
    const userMsg = await insertCoachMessage(ctx.user.id, {
      conversation_id: conversation.id, role: 'user', content: message, activity_id: topic?.id ?? null, activity_label: topic?.label ?? null, quote,
    });
    const messages = coachChat.historyToMessages([...history, userMsg], 21);
    const memories = await listCoachMemory(ctx.user.id);
    // M6l: punten gekoppeld aan het onderwerp eerst. Zonder meegestuurd
    // onderwerp telt de laatste activiteit uit dit gesprek (alleen voor het geheugen).
    const topicActivityId = topic?.id ?? [...history].reverse().find(m => m.activity_id)?.activity_id ?? null;
    const memoryKeys = coachMemoryTopicKeys(ctx, topicActivityId, conversation.id);
    const profile = await loadCoachProfile(ctx, memories, memoryKeys);
    // P5: hoogstens één lege profielknoop aanbieden; per knoop één keer ooit,
    // per gesprek hoogstens één vraag (eerdere berichten uit dit gesprek).
    const intake = coachIntake.nextIntake(profile, {
      askedNodes: await getAskedProfileNodes(ctx.user.id),
      conversationAsked: history.some(m => m.profile_question),
    });
    const system = buildCoachChatSystem(ctx, topic, facts, req.body?.athlete, coachProfile.profileForPrompt(profile), coachIntake.intakeForPrompt(intake));
    const tools = [coachChat.PROPOSAL_TOOL, coachData.DATA_TOOL, coachData.SETTINGS_TOOL, ...coachTools.READ_TOOLS];
    // M6j: metingen die de atleet noemt direct vastleggen (bon met Ongedaan
    // maken), instellingen en doelen als kaart met Toepassen/Niet doen.
    recorder = coachDataStore.createRecorder({
      db: dbModule, userId: ctx.user.id, todayISO: ctx.today,
      // B2: invoer via de coach in de synclog (bron = soort, kanaal coach).
      onRecorded: (soort) => logSourceEvent(ctx.user.id, { source: soort, kind: 'coach', ok: true, count: 1 }),
    });
    // Garmin HRV/rusthartslag alleen voor haal_hrv_rusthartslag (ruwe waarden, niet in de engine).
    ctx.garminDaily = await getGarminDaily(ctx.user.id, { since: addDaysISO(ctx.today, -400) }).catch(() => []);
    // Tool-loop (M6f): alleen-lezen tools lezen uit de DB-context, nooit uit de Hevy-API.
    const { text: rawText, toolInput, calls, trace } = await coachTools.runToolLoop({
      messages, proposalToolName: coachChat.PROPOSAL_TOOL.name,
      data: coachToolData(ctx), actions: recorder,
      callModel: (convo, { final }) => anthropicMessages(ctx.user.id, 'coachchat', {
        max_tokens: 500,
        system, tools, ...(final ? { tool_choice: { type: 'none' } } : {}),
        messages: convo,
      }),
    });
    // P5: markering weg vóór cijfercontrole en opslag; alleen de aangeboden knoop telt.
    const { text, node: profileQuestion } = coachIntake.takeMarker(rawText, intake?.node || null);
    if (calls.length) console.log('coach chat: opgevraagd', calls.map(c => c.name + (c.fout ? ' (fout: ' + c.fout + ')' : '')).join(', '));
    let proposal = null, rejected = [];
    if (toolInput) ({ proposal, rejected } = coachChat.validateProposal(toolInput, { weekPlan: ctx.weekPlan, todayISO: ctx.today }));
    if (rejected.length) console.warn('coach chat: voorstel deels afgewezen', JSON.stringify(rejected));
    // Cijfercontrole zoals bij de AI-blokken: elk getal moet uit de engine-context,
    // het gesprek (incl. toolresultaten van nu en eerder) of het voorstel komen.
    const checked = coachChat.verifyChatReply(text, [system.replace(coachChat.CHAT_EXAMPLES, ''), messages, trace, toolInput]);
    if (checked.dropped.length) console.warn(`coach chat: ${checked.dropped.length} zin(nen) weggelaten wegens onbekende getallen`, JSON.stringify(checked.dropped));
    let content = checked.text;
    if (!content && text) content = 'Daar wil ik je geen verkeerd getal op geven. Kun je je vraag iets specifieker stellen?';
    if (!content) content = proposal ? 'Dit stel ik voor:' : 'Daar heb ik geen goed antwoord op. Kun je je vraag anders stellen?';
    if (toolInput && !proposal) content += (content ? '\n\n' : '') + 'Mijn voorstel paste niet op je huidige weekplan, dus ik laat je schema zoals het is.';
    if (!checked.text && !text && (recorder.entries.length || recorder.settingsProposal)) content = recorder.entries.length ? 'Genoteerd.' : 'Dit stel ik voor:';
    const coachMsg = await insertCoachMessage(ctx.user.id, {
      conversation_id: conversation.id, role: 'assistant', content, proposal, tool_trace: coachChat.traceForStorage(trace),
      data_log: recorder.entries, settings_proposal: recorder.settingsProposal,
      // Alleen als de vraag de cijfercontrole overleefde en echt in het antwoord staat.
      profile_question: profileQuestion && checked.text && !checked.dropped.some(d => JSON.stringify(d).includes('?')) ? profileQuestion : null,
    });
    recorder = null;
    res.json({ conversation, messages: [userMsg, coachMsg], rejected });
  } catch (err) {
    console.error('coach chat error:', err.response?.data || err.message);
    // Al vastgelegde metingen krijgen toch een bon, zodat Ongedaan maken kan.
    if (recorder && conversation && recorder.entries.length) {
      try {
        const coachMsg = await insertCoachMessage((await reqUser(req)).id, {
          conversation_id: conversation.id, role: 'assistant', content: 'Dit heb ik vastgelegd, maar verder antwoorden lukte niet. Probeer je vraag zo nog eens.',
          data_log: recorder.entries,
        });
        return res.status(500).json({ error: 'De coach kon niet antwoorden: ' + (err.response?.data?.error?.message || err.message), conversation, messages: [coachMsg] });
      } catch (e) { console.error('coach chat: bon bewaren mislukt', e.message); }
    }
    // Het atletenbericht staat al in het gesprek; de frontend blijft daarin.
    if (err?.code === 'AI_BUDGET') return res.status(429).json({ error: err.message, aiBudget: true, conversation });
    res.status(500).json({ error: 'De coach kon niet antwoorden: ' + (err.response?.data?.error?.message || err.message), conversation });
  }
});

// Geheugen (M6i). Na een coachantwoord vraagt de frontend dit aan, zodat het
// antwoord zelf niet op de extractie wacht. Eén korte AI-aanroep met
// structured output bepaalt toevoegen/bijwerken/schrappen; coachMemory toetst
// elke operatie en de melding komt op het bericht (memory_notes). Al verwerkt
// = de bewaarde melding terug, zonder nieuwe aanroep.
async function extractCoachMemory(userId, { memories, userText, coachText, links = null }) {
  const data = await anthropicMessages(userId, 'coachgeheugen', {
    max_tokens: 400,
    system: coachMemory.EXTRACTION_SYSTEM,
    output_config: { format: { type: 'json_schema', schema: coachMemory.EXTRACTION_SCHEMA } },
    messages: [{ role: 'user', content: coachMemory.extractionInput(memories, userText, coachText, links) }],
  });
  return coachMemory.parseExtraction(anthropicText(data));
}

app.post('/api/coach/chat/:id/memory', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'ongeldig id' });
    if (!process.env.ANTHROPIC_API_KEY) return res.status(400).json({ error: 'Anthropic API key niet ingesteld' });
    const user = await reqUser(req);
    const msg = await getCoachMessage(user.id, id);
    if (!msg || msg.role !== 'assistant') return res.status(404).json({ error: 'coachbericht niet gevonden' });
    if (Array.isArray(msg.memory_notes)) return res.json({ notes: msg.memory_notes, memory: await listCoachMemory(user.id) });
    const convo = msg.conversation_id ? await getCoachMessages(user.id, { conversationId: msg.conversation_id, limit: 200 }) : [];
    const idx = convo.findIndex(m => m.id === id);
    const userMsg = idx > 0 ? [...convo.slice(0, idx)].reverse().find(m => m.role === 'user') : null;
    // Verlopen punten (M6k) doen niet mee: niet in de extractie, niet bijwerken.
    const today = getISOWeekBounds().today;
    const all = await listCoachMemory(user.id);
    const memories = coachMemory.activeMemories(all, today);
    // M6l: koppelingen voorstellen uit de geldige doelen; het onderwerp
    // (activiteit van het atletenbericht) als hint.
    const targets = await coachMemoryLinkTargets(user.id, all);
    let topicKeys = coachMemory.topicKeys({ conversationId: msg.conversation_id });
    if (userMsg?.activity_id) {
      const [activities, hevyWorkouts, templatesById] = await Promise.all([getActivitiesLite(user.id), getHevyWorkouts(user.id), getExerciseTemplates(user.id)]);
      topicKeys = coachMemoryTopicKeys({ activities, hevyWorkouts, templatesById, weekPlan: user.week_plan || {} }, userMsg.activity_id, msg.conversation_id);
    }
    const links = { targets, conversationId: msg.conversation_id, topicKeys, todayISO: today };
    const raw = await extractCoachMemory(user.id, { memories, userText: userMsg?.content || '', coachText: msg.content, links });
    const { ops, rejected } = coachMemory.validateOps(raw, memories, { targets, todayISO: today });
    if (rejected.length) console.warn('coach geheugen: operaties geweigerd', JSON.stringify(rejected));
    const notes = await applyCoachMemoryOps(user.id, ops, { conversationId: msg.conversation_id, messageId: id, notesFrom: coachMemory.notesFromOps });
    res.json({ notes, memory: await listCoachMemory(user.id) });
  } catch (err) {
    console.error('coach geheugen error:', err.response?.data || err.message);
    sendAiError(res, err, 'Onthouden mislukt: ');
  }
});

// P4 coachprofiel: een eerder gesprek één keer nalopen. Eén extractie over het
// hele transcript, getoetst met validateOps (max MAX_OPS_TRANSCRIPT); de
// melding komt bij de bestaande meldingen op het laatste coachbericht.
// ?dry=1 geeft de getoetste operaties terug zonder iets op te slaan.
app.post('/api/coach/conversations/:id/memory-review', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'ongeldig id' });
    if (!process.env.ANTHROPIC_API_KEY) return res.status(400).json({ error: 'Anthropic API key niet ingesteld' });
    const dry = req.query.dry === '1';
    const user = await reqUser(req);
    const convo = await getCoachMessages(user.id, { conversationId: id, limit: 200 });
    const lastCoach = [...convo].reverse().find(m => m.role === 'assistant');
    if (!lastCoach) return res.status(404).json({ error: 'gesprek zonder coachbericht' });
    const today = getISOWeekBounds().today;
    const all = await listCoachMemory(user.id);
    const memories = coachMemory.activeMemories(all, today);
    const targets = await coachMemoryLinkTargets(user.id, all);
    const links = { targets, conversationId: id, topicKeys: coachMemory.topicKeys({ conversationId: id }), todayISO: today };
    const data = await anthropicMessages(user.id, 'coachgeheugen', {
      max_tokens: 1500,
      system: coachMemory.EXTRACTION_SYSTEM_TRANSCRIPT,
      output_config: { format: { type: 'json_schema', schema: coachMemory.EXTRACTION_SCHEMA } },
      messages: [{ role: 'user', content: coachMemory.transcriptExtractionInput(memories, convo, links) }],
    });
    const raw = coachMemory.parseExtraction(anthropicText(data));
    const { ops, rejected } = coachMemory.validateOps(raw, memories, { targets, todayISO: today, maxOps: coachMemory.MAX_OPS_TRANSCRIPT });
    if (rejected.length) console.warn('coach geheugen nalopen: operaties geweigerd', JSON.stringify(rejected));
    if (dry) return res.json({ dry: true, ops, rejected, messages: convo.length });
    const notes = await applyCoachMemoryOps(user.id, ops, { conversationId: id, messageId: lastCoach.id, notesFrom: coachMemory.notesFromOps, appendNotes: true });
    res.json({ notes, rejected, messages: convo.length });
  } catch (err) {
    console.error('coach geheugen nalopen error:', err.response?.data || err.message);
    sendAiError(res, err, 'Nalopen mislukt: ');
  }
});

// Geldige koppeldoelen (M6k) uit de database: Hevy-oefeningen, actieve
// doelen, gesprekken en de punten zelf; vaste lijsten komen uit coachMemory.
async function coachMemoryLinkTargets(userId, memories) {
  const [templatesById, goalEvents, conversations] = await Promise.all([
    getExerciseTemplates(userId), getGoalEvents(userId), listCoachConversations(userId, { limit: 500 }),
  ]);
  return coachMemory.linkTargets({ templatesById, goalEvents, conversations, memories });
}

// Lijst voor de frontend: koppelingen met label, verlopen punten gemarkeerd.
function presentCoachMemory(memories, targets, todayISO) {
  return memories.map(m => ({
    ...m,
    expired: coachMemory.isExpired(m, todayISO),
    links: (m.links || []).map(l => ({ ...l, label: targets[l.kind]?.get(l.target) ?? null })),
  }));
}

// De lijst "Wat de coach onthoudt": lezen, aanpassen, verwijderen.
app.get('/api/coach/memory', async (req, res) => {
  try {
    const user = await reqUser(req);
    const memories = await listCoachMemory(user.id);
    const targets = await coachMemoryLinkTargets(user.id, memories);
    res.json({ memory: presentCoachMemory(memories, targets, getISOWeekBounds().today), categories: coachMemory.CATEGORIES, link_kinds: coachMemory.LINK_KINDS });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Alle geldige koppeldoelen per soort, als [{ target, label }].
app.get('/api/coach/memory/targets', async (req, res) => {
  try {
    const user = await reqUser(req);
    const targets = await coachMemoryLinkTargets(user.id, await listCoachMemory(user.id));
    res.json({ targets: Object.fromEntries(Object.entries(targets).map(([k, map]) => [k, [...map].map(([target, label]) => ({ target, label }))])) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Zelf een punt toevoegen (P3 coachprofiel) vanuit Coach › Geheugen. Body
// { fact, category, links?, expires_at? }; coachMemory.validateNewFact toetst
// alles, bij een fout komt er niets in de database.
app.post('/api/coach/memory', async (req, res) => {
  try {
    const user = await reqUser(req);
    const memories = await listCoachMemory(user.id);
    const targets = req.body?.links != null ? await coachMemoryLinkTargets(user.id, memories) : null;
    const v = coachMemory.validateNewFact(req.body, { memories, targets, todayISO: getISOWeekBounds().today });
    if (v.error) return res.status(v.status || 400).json({ error: v.error });
    let row = await addCoachMemory(user.id, { fact: v.fact, category: v.category, addedBy: 'atleet' });
    if (v.expires_at) row = await setCoachMemoryExpiry(user.id, row.id, v.expires_at);
    const links = v.links.length ? await setCoachMemoryLinks(user.id, row.id, v.links) : [];
    const [fact] = presentCoachMemory([{ ...row, links }], targets || {}, getISOWeekBounds().today);
    res.status(201).json({ fact });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Feit en categorie (samen) en/of vervaldatum (M6k: expires_at, null wist).
app.patch('/api/coach/memory/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'ongeldig id' });
    const body = req.body || {};
    const hasFact = body.fact !== undefined || body.category !== undefined;
    const hasExpiry = Object.prototype.hasOwnProperty.call(body, 'expires_at');
    if (!hasFact && !hasExpiry) return res.status(400).json({ error: 'niets om aan te passen' });
    const v = hasFact ? coachMemory.validateFact(body.fact, body.category) : null;
    if (v?.error) return res.status(400).json({ error: v.error });
    const e = hasExpiry ? coachMemory.validateExpiry(body.expires_at, getISOWeekBounds().today) : null;
    if (e?.error) return res.status(400).json({ error: e.error });
    const user = await reqUser(req);
    let row = null;
    if (v) row = await updateCoachMemory(user.id, id, { fact: v.fact, category: v.category });
    if (e && (!v || row)) row = await setCoachMemoryExpiry(user.id, id, e.expires_at);
    if (!row) return res.status(404).json({ error: 'feit niet gevonden' });
    res.json({ fact: row });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Koppelingen van één punt vervangen (M6k). Body { links: [{ kind, target }] };
// elk doel moet bestaan, anders 400 en blijft alles zoals het was.
app.put('/api/coach/memory/:id/links', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'ongeldig id' });
    const user = await reqUser(req);
    const memories = await listCoachMemory(user.id);
    if (!memories.some(m => m.id === id)) return res.status(404).json({ error: 'feit niet gevonden' });
    const targets = await coachMemoryLinkTargets(user.id, memories);
    const v = coachMemory.validateLinks(req.body?.links, targets, id);
    if (v.error) return res.status(400).json({ error: v.error });
    const saved = await setCoachMemoryLinks(user.id, id, v.links);
    if (!saved) return res.status(404).json({ error: 'feit niet gevonden' });
    res.json({ links: saved.map(l => ({ ...l, label: targets[l.kind]?.get(l.target) ?? null })) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/coach/memory/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'ongeldig id' });
    const user = await reqUser(req);
    if (!(await deleteCoachMemory(user.id, id))) return res.status(404).json({ error: 'feit niet gevonden' });
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Gegevens uit het gesprek (M6j). Ongedaan maken van één bonregel, en het
// besluit op een gegevenskaart (instellingen en doelen). Na een wijziging
// leest de frontend gebruikersdata en engine-staat opnieuw.
app.post('/api/coach/data/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'ongeldig id' });
    const entryId = String(req.body?.entry || '');
    if (!/^d\d+$/.test(entryId)) return res.status(400).json({ error: 'entry vereist' });
    const user = await reqUser(req);
    const message = await getCoachMessage(user.id, id);
    if (!message || message.role !== 'assistant') return res.status(404).json({ error: 'coachbericht niet gevonden' });
    const updated = await coachDataStore.undoEntry({ db: dbModule, userId: user.id, message, entryId });
    res.json({ message: updated });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('coach data undo error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/coach/settings-proposal/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'ongeldig id' });
    const besluit = req.body?.besluit;
    if (!['toepassen', 'afwijzen', 'ongedaan'].includes(besluit)) return res.status(400).json({ error: 'besluit moet toepassen, afwijzen of ongedaan zijn' });
    const user = await reqUser(req);
    const message = await getCoachMessage(user.id, id);
    if (!message || !message.settings_proposal) return res.status(404).json({ error: 'voorstel niet gevonden' });
    const updated = await coachDataStore.decideSettings({ db: dbModule, userId: user.id, message, besluit });
    goalPlans.soon(user.id);
    res.json({ message: updated });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('coach settings proposal error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Besluit op een voorstelkaart (M6c). "afwijzen" zet de status op afgewezen.
// "toepassen" laadt de verse user, toetst elke wijziging tegen de momentopname
// (wijkt die af, dan 409 met uitleg en verandert er niets), laat coachApply de
// sessies met de plannerbouwers opnieuw opbouwen en het fietsplafond uit de
// engine bewaken, en schrijft weekplan en beschikbaarheid weg. "ongedaan"
// zet de geraakte dagen terug zolang ze sinds het toepassen niet veranderden.
const COACH_PLAN_PAGES = ['vandaag_ai', 'vandaag', 'integratie', 'activiteiten', 'voeding', 'week', 'weekplanning', 'trends', 'voortgang_ai', 'voorspelling'];
function wipePlanInsights(insights) {
  const out = { ...(insights || {}) };
  COACH_PLAN_PAGES.forEach(k => { delete out[k]; });
  return out;
}

// Eén dag beschikbaarheid opslaan (Week-tab en Coach). Een dag die gelijk is
// aan het vaste weekpatroon wordt niet los bewaard en blijft het patroon volgen.
async function saveAvailabilityDay(userId, date, slots) {
  const user = await getUserById(userId), pattern = user.settings?.weekPattern;
  // Een ander dagdeel op deze dag gaat voor een eerder gekozen begintijd.
  const parts = list => JSON.stringify(list.map(s => s.time_of_day || null).sort());
  if (user.settings?.ownTimes && parts((await availabilityByDate(user, [date]))[date]) !== parts(slots)) {
    const own = forgetDate(user.settings.ownTimes, date);
    if (own !== user.settings.ownTimes) await saveUserSetting(userId, 'ownTimes', own);
  }
  const follows = dayFollowsPattern(slots, pattern, date);
  const toStore = follows ? [] : slots.map(s => ({ ...s, source: 'concrete' }));
  await replaceAvailabilitySlotsForDate(userId, date, toStore);
  // Dubbelschrijf-brug: spiegel naar week_availability zodat
  // mergeAvailabilityView gevoed blijft; blijft bestaan tot C5f de
  // spiegel opruimt (C5b-besluitlog: vervalt niet zoals C4a aannam).
  const fresh = await getUserById(userId);
  await saveUserFields(userId, { week_availability: mirrorDay(fresh.week_availability, date, slots, pattern) });
  goalPlans.refreshSoon(userId);
  return follows ? slots.map(s => ({ ...s, source: 'pattern' })) : toStore;
}

async function availabilityByDate(user, dates) {
  if (!dates.length) return {};
  const sorted = [...dates].sort();
  const from = sorted[0], to = sorted[sorted.length - 1];
  const view = mergeAvailabilityView(await getAvailabilitySlots(user.id, from, to), user.week_availability || {}, from, to, user.settings?.weekPattern);
  const out = {};
  for (const d of dates) out[d] = view.filter(s => s.slot_date === d).map(s => ({ minutes: s.minutes, modalities: s.modalities, time_of_day: s.time_of_day ?? null }));
  return out;
}

// WB5: omgeving per dag voor fietssessies wegschrijven ({ date: 'binnen'|'buiten'|null }).
async function saveEnvironmentDays(userId, days) {
  const fresh = await getUserById(userId);
  let env = fresh.workout_environment || {};
  for (const [date, omgeving] of Object.entries(days)) env = setEnvironment(env, date, 'cycling', omgeving || 'buiten');
  await saveUserFields(userId, { workout_environment: env });
}

async function writeCoachPlan(userId, weekPlan) {
  const fresh = await getUserById(userId);
  await goalPlans.ownEdit(fresh, weekPlan); // onthoudt wat weg is (canon:PLA-07)
  await saveUserFields(userId, { week_plan: weekPlan, ai_insights: wipePlanInsights(fresh.ai_insights) });
  goalPlans.soon(userId);
}

app.post('/api/coach/proposal/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'ongeldig id' });
    const besluit = req.body?.besluit;
    if (!['toepassen', 'afwijzen', 'ongedaan'].includes(besluit)) return res.status(400).json({ error: 'besluit moet toepassen, afwijzen of ongedaan zijn' });
    const user = await reqUser(req);
    const msg = await getCoachMessage(user.id, id);
    if (!msg || !msg.proposal) return res.status(404).json({ error: 'voorstel niet gevonden' });
    const p = msg.proposal;
    const todayISO = getISOWeekBounds().today;

    if (besluit === 'ongedaan') {
      if (p.status !== 'toegepast' || !p.toepassing) return res.status(409).json({ error: 'Alleen een toegepast voorstel kan ongedaan worden gemaakt.', message: msg });
      const fresh = await reqUser(req);
      const undo = coachApply.undoApplication(fresh.week_plan || {}, p.toepassing, { todayISO, patterns: fresh.patterns || [] });
      if (undo.conflicts) {
        return res.status(409).json({ error: 'Ongedaan maken kan niet meer: ' + undo.conflicts.map(c => c.reden).join(' ') + ' Pas het zo nodig aan in Week.', conflicts: undo.conflicts, message: msg });
      }
      const updated = await updateCoachProposal(user.id, id, 'toegepast', { ...p, status: 'teruggedraaid', teruggedraaid_op: new Date().toISOString() });
      if (!updated) return res.status(409).json({ error: 'Voorstel is intussen al gewijzigd.' });
      await writeCoachPlan(user.id, undo.weekPlan);
      if (undo.patterns) await saveUserFields(user.id, { patterns: undo.patterns });
      if (p.toepassing.omgeving_voor) await saveEnvironmentDays(user.id, p.toepassing.omgeving_voor);
      for (const [date, slots] of Object.entries(p.toepassing.beschikbaarheid_voor || {})) {
        if (date >= todayISO) await saveAvailabilityDay(user.id, date, slots);
      }
      const legs = await legCeilingOutputs(user.id, undo.weekPlan, undo.patterns || fresh.patterns || []);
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
    const ctx = await loadCoachContext(req.userId);
    const fresh = await reqUser(req);
    const availDates = p.wijzigingen.filter(w => w.actie === 'beschikbaarheid').map(w => w.datum);
    const slotsByDate = await availabilityByDate(fresh, availDates);
    const result = coachApply.applyProposal(fresh.week_plan || {}, p, {
      todayISO,
      ...planFtp(ctx),   // geen FTP = geen wattdoel
      thresholdPace: ctx.settings.thresholdPace,
      messageId: id,
      slotsByDate,
      // WB5: niveaus voor een nieuw format bij de actie omgeving.
      progression: computeProgressionLevels((fresh.progression_levels || {}).log || [], todayISO),
      nowMs: Date.now(),
      hevyWorkouts: ctx.hevyWorkouts,
      templatesById: ctx.templatesById,
      // Vaste sessies v2: de coach mag een vaste sessie overslaan of wijzigen.
      patterns: fresh.patterns || [],
      fixedCtx: await fixedWeekContext(fresh, await getGoalEvents(user.id), getMondayOf(todayISO)),
      // canon:PER-27: na een andere dag of duur leidt coachApply de rol opnieuw af.
      ...(p.wijzigingen.some(w => w.actie === 'vaste_sessie_wijzigen' && (w.dag || w.duur_min))
        ? { activities: await getActivitiesLite(user.id), settings: fresh.settings || {} } : {}),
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
      ...(result.patterns ? { patterns_voor: result.patternsBefore, patterns_na: result.patterns } : {}),
      // WB5: omgeving per dag vóór het toepassen (null = buiten), voor Ongedaan.
      ...(result.environment ? { omgeving_voor: Object.fromEntries(Object.keys(result.environment)
        .map(d => [d, ((fresh.workout_environment || {})[d] || {}).cycling || null])) } : {}),
    };
    const updated = await updateCoachProposal(user.id, id, 'open', { ...p, status: 'toegepast', toepassing });
    if (!updated) return res.status(409).json({ error: 'voorstel is al beslist' });
    try {
      await writeCoachPlan(user.id, result.weekPlan);
      if (result.patterns) await saveUserFields(user.id, { patterns: result.patterns });
      for (const [date, slots] of Object.entries(result.slots)) await saveAvailabilityDay(user.id, date, slots);
      if (result.environment) await saveEnvironmentDays(user.id, result.environment);
    } catch (e) {
      await updateCoachProposal(user.id, id, 'toegepast', p).catch(() => {});
      throw e;
    }
    const legs = await legCeilingOutputs(user.id, result.weekPlan, result.patterns || fresh.patterns || [], ctx.hevyWorkouts);
    res.json({ message: updated, notes: result.notes, weekPlan: result.weekPlan, cyclingCeilings: legs.cyclingCeilings,
               ...(result.patterns ? { patterns: result.patterns, fixedConflicts: legs.fixedConflicts, fixedRoles: legs.fixedRoles } : {}) });
  } catch (err) { console.error('coach proposal error:', err.message); res.status(500).json({ error: err.message }); }
});

// ── State endpoints ───────────────────────────────────────────────────────────

app.get('/api/state/full', async (req, res) => {
  try {
    const user = await reqUser(req);
    res.json(await engineMemo('stateFull', user, '', () => computeStateFull(user)));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

async function computeStateFull(user) {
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
  const plannedRemainingLoads = engine.plannedRemainingLoads(data.weekPlan, wkToday, wkSun);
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
  return {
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
  };
}

app.get('/api/state/load-series', async (req, res) => {
  try {
    const user = await reqUser(req);
    const userId = user.id;
    const days = Math.min(Math.max(parseInt(req.query.days) || 180, 7), 9999);
    res.json(await engineMemo('loadSeries', user, String(days), async () => {
      const [allActivities, hevyWorkouts] = await Promise.all([
        getActivities(userId),
        getHevyWorkouts(userId),
      ]);
      const settings = user.settings || {};
      const { enduranceDailyETL } = engine.buildDailyETLSeries(allActivities, hevyWorkouts, settings);
      const m = engine.computeLoadMetrics(enduranceDailyETL);
      const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - days);
      const series = Object.entries(m.history)
        .filter(([d]) => new Date(d) >= cutoff)
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([date, v]) => ({ date, ...v }));
      return { series, current: { atl: m.atl, ctl: m.ctl, tsb: m.tsb, acwr: m.acwr, monotony: m.monotony, strain: m.strain } };
    }));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/state/zones', async (req, res) => {
  try {
    const user = await reqUser(req);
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
    const user = await reqUser(req);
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
      fixedRoles:       legs.fixedRoles,
      hevyWorkoutOptions: legs.hevyWorkoutOptions,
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
    const user = await reqUser(req);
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
    // Hoofdsport volgens eigen opgave, uit "Maak je plan"; gesporte uren gaan voor (canon:PER-24).
    if (body.settings && Object.prototype.hasOwnProperty.call(body.settings, 'mainSport')) {
      const v = body.settings.mainSport;
      if (v === null || v === '') body.settings.mainSport = null;
      else if (!['running', 'cycling'].includes(v)) {
        return res.status(400).json({ error: "mainSport moet null, 'running' of 'cycling' zijn" });
      }
    }
    // Gekozen intensiteit (canon:PER-31); null = het aantal harde sessies uit PER-23.
    if (body.settings && Object.prototype.hasOwnProperty.call(body.settings, 'intensity')) {
      const v = body.settings.intensity;
      if (v === null || v === '') body.settings.intensity = null;
      else if (!planStart.INTENSITIES.includes(v)) return res.status(400).json({ error: `intensity moet null of een van ${planStart.INTENSITIES.join(', ')} zijn` });
    }
    // Loopniveau en loopblessure volgens eigen opgave (canon:LOP-11, canon:LOP-21).
    if (body.settings && Object.prototype.hasOwnProperty.call(body.settings, 'runStart')) {
      const v = body.settings.runStart;
      if (v === null || v === '') body.settings.runStart = null;
      else if (!(body.settings.runStart = engine.parseRunStart(v))) {
        return res.status(400).json({ error: 'runStart moet null zijn of { date, runsPerWeek 0-7, minutesPerRun 1-300, ranLastYear }' });
      }
    }
    if (body.settings && Object.prototype.hasOwnProperty.call(body.settings, 'runInjuryDate')) {
      const v = body.settings.runInjuryDate;
      if (v === null || v === '') body.settings.runInjuryDate = null;
      else if (!(body.settings.runInjuryDate = nutritionPhase.parseSince(v))) {
        return res.status(400).json({ error: 'runInjuryDate moet null zijn of een datum YYYY-MM-DD' });
      }
    }
    // Fietsniveau en klachten volgens eigen opgave (canon:FIE-01, canon:FIE-14).
    if (body.settings && Object.prototype.hasOwnProperty.call(body.settings, 'rideStart')) {
      const v = body.settings.rideStart;
      if (v === null || v === '') body.settings.rideStart = null;
      else if (!(body.settings.rideStart = engine.parseRideStart(v))) {
        return res.status(400).json({ error: 'rideStart moet null zijn of { date, ridesPerWeek 0-7, minutesPerRide 1-600, longestRide, rodeLastYear, weeksOff }' });
      }
    }
    if (body.settings && Object.prototype.hasOwnProperty.call(body.settings, 'rideComplaintSince')) {
      const v = body.settings.rideComplaintSince;
      if (v === null || v === '') body.settings.rideComplaintSince = null;
      else if (!(body.settings.rideComplaintSince = nutritionPhase.parseSince(v))) {
        return res.status(400).json({ error: 'rideComplaintSince moet null zijn of een datum YYYY-MM-DD' });
      }
    }
    // FTP met datum (canon:FIE-04): de server zet de datum, nooit het formulier.
    // ftpConfirmed staat los van settings, zodat het niet bewaard en later opnieuw meegestuurd wordt.
    if (body.settings) {
      const { patch, error } = engine.resolveFtpSettings(user.settings, body.settings, new Date().toISOString().slice(0, 10),
        { confirmed: body.ftpConfirmed === true });
      if (error) return res.status(400).json({ error });
      body.settings = patch;
    }
    // Voedingsfase (cut/onderhoud/opbouw) en startdatum: leeg = niet ingesteld.
    if (body.settings && Object.prototype.hasOwnProperty.call(body.settings, 'nutritionPhase')) {
      const v = body.settings.nutritionPhase;
      if (v === null || v === '') body.settings.nutritionPhase = null;
      else if (!(body.settings.nutritionPhase = nutritionPhase.parsePhase(v))) {
        return res.status(400).json({ error: 'nutritionPhase moet null zijn of een van: ' + nutritionPhase.PHASES.join(', ') });
      }
    }
    if (body.settings && Object.prototype.hasOwnProperty.call(body.settings, 'nutritionPhaseSince')) {
      const v = body.settings.nutritionPhaseSince;
      if (v === null || v === '') body.settings.nutritionPhaseSince = null;
      else if (!(body.settings.nutritionPhaseSince = nutritionPhase.parseSince(v))) {
        return res.status(400).json({ error: 'nutritionPhaseSince moet null zijn of een datum YYYY-MM-DD' });
      }
    }
    // Het vaste weekpatroon heeft een eigen route met validatie (PUT /api/week-pattern).
    // Formulieren sturen hun hele kopie van settings mee; een oude kopie mag het niet terugzetten.
    // Voor het eigen krachtschema (PUT /api/strength-plan), de krachtkeuze (KR5), de routines die PeakForm
    // in Hevy zette (POST /api/strength-plan/hevy) en de start van het plan
    // (POST /api/plan/start) en vervroegde herstelweken (canon:PLA-06) en de dagdeeltijden (PUT /api/day-times) en eigen tijden (PUT /api/weekplan/:date/:index/tijd) geldt hetzelfde.
    if (body.settings) { for (const k of ['weekPattern', 'strengthPlan', 'strengthChoice', 'strengthHevy', 'planStart', 'planRecoveryWeeks', 'dayTimes', 'ownTimes']) delete body.settings[k]; }
    if (body.settings  !== undefined) fields.settings  = { ...(user.settings  || {}), ...body.settings };
    if (body.patterns  !== undefined) fields.patterns  = normalizeFixedSessions(body.patterns);
    if (body.weekPlan  !== undefined) {
      const wp = {};
      for (const [date, sessions] of Object.entries(body.weekPlan || {})) {
        wp[date] = Array.isArray(sessions) ? sessions.map(s => recomputeSessionLoad(s)) : sessions;
      }
      fields.week_plan = wp;
    }
    // canon:PLA-07: wat de atleet zelf wijzigt of weghaalt, blijft zo.
    if (fields.week_plan) fields.week_plan = await goalPlans.ownEdit(user, fields.week_plan);
    if (fields.week_plan) fields.week_plan = (await linkPlan(user, fields.week_plan)).weekPlan;
    if (Object.keys(fields).length > 0) await saveUserFields(user.id, fields);
    if (fields.week_plan || fields.settings || fields.goals || fields.patterns) goalPlans.soon(user.id);

    // Gewicht woont in de aparte weights-tabel, niet als JSONB op de user-rij.
    // De frontend stuurt de volledige weight-map (datum -> waarde, waarden als string);
    // upsert elke entry afzonderlijk. ON CONFLICT maakt dit idempotent.
    // Synclog: alleen nieuwe of gewijzigde waarden tellen als handmatige invoer,
    // want de frontend stuurt bij elke save de hele map mee.
    if (body.weight !== undefined && body.weight && typeof body.weight === 'object') {
      const before = await getWeightMap(user.id);
      let changed = 0;
      for (const [date, val] of Object.entries(body.weight)) {
        const kg = parseFloat(val);
        if (!isNaN(kg) && date) {
          if (before[date] == null || parseFloat(before[date]) !== Math.round(kg * 10) / 10) changed++;
          await upsertWeight(user.id, date, kg, 'manual');
        }
      }
      if (changed > 0) await logSourceEvent(user.id, { source: 'gewicht', kind: 'handmatig', ok: true, count: changed });
    }

    const out = { ok: true };
    // Terug naar de pagina: haar kopie van settings kent de nieuwe datum niet en
    // zou een oude ftpTest bij de volgende keer opslaan weer terugzetten.
    if (fields.settings) {
      const { ftp = null, ftpDate = null, ftpTest = null } = fields.settings;
      out.ftpSettings = { ftp, ftpDate, ftpTest };
    }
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
    const user = await reqUser(req);
    res.json(user.literature || []);
  } catch(err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/literature', async (req, res) => {
  try {
    const { title, content } = req.body;
    if (!title || !content) return res.status(400).json({ error: 'Titel en inhoud zijn verplicht' });
    const user = await reqUser(req);
    const entry = { id: Date.now().toString(), title, content, addedDate: new Date().toISOString().split('T')[0] };
    const literature = [...(user.literature || []), entry];
    await saveUserFields(user.id, { literature });
    res.json(entry);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/literature/:id', async (req, res) => {
  try {
    const user = await reqUser(req);
    const literature = (user.literature || []).filter(l => l.id !== req.params.id);
    await saveUserFields(user.id, { literature });
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/weight/:date', async (req, res) => {
  try {
    const user = await reqUser(req);
    await deleteWeight(user.id, req.params.date);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/nutrition/:date', async (req, res) => {
  try {
    const user = await reqUser(req);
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
    const user = await reqUser(req); // vers, net als elke andere write
    const nowMs = Date.now();
    const todayISO = new Date(nowMs).toISOString().split('T')[0];
    const monday = getMondayOf(todayISO);
    // Het formulier stuurt geen skipDates mee: een bewaarde week overslaan blijft staan.
    const prevById = new Map(normalizeFixedSessions(user.patterns).map(f => [f.id, f]));
    const withSkips = list.map(f => (f && f.id && f.skipDates === undefined && prevById.get(f.id)?.skipDates)
      ? { ...f, skipDates: prevById.get(f.id).skipDates } : f);
    const normalized = pruneFixedSkips(normalizeFixedSessions(withSkips), monday);
    if (normalized.length !== list.length) return res.status(400).json({ error: 'Ongeldige of dubbele vaste sessie: kies dag, sport, workout of zone en duur' });
    const ctx = await fixedWeekContext(user, await getGoalEvents(user.id), monday, normalized);
    const { weekPlan } = await linkPlan(user, applyFixedSessions(user.week_plan || {}, normalized, monday, todayISO, ctx));
    await saveUserFields(user.id, { patterns: normalized, week_plan: weekPlan });
    goalPlans.soon(user.id);
    const legs = await legCeilingOutputs(user.id, weekPlan, normalized);
    res.json({
      patterns: normalized,
      fixedConflicts: legs.fixedConflicts,
      fixedRoles: legs.fixedRoles,
      weekPlan,
      cyclingCeilings: legs.cyclingCeilings,
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Vaste sessies v2: één week overslaan of terugzetten. Alleen de instantie op
// die datum verandert; de vaste sessie zelf blijft.
app.post('/api/fixed-sessions/:id/skip', async (req, res) => {
  try {
    const date = String(req.body?.date || '');
    const skip = req.body?.skip !== false;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'date moet YYYY-MM-DD zijn' });
    const user = await reqUser(req);
    const nowMs = Date.now();
    const todayISO = new Date(nowMs).toISOString().split('T')[0];
    const monday = getMondayOf(todayISO);
    if (date < todayISO) return res.status(400).json({ error: 'Die dag ligt in het verleden' });
    const result = skipFixedOnDate(user, req.params.id, date, skip, monday);
    if (result.error) return res.status(result.status).json({ error: result.error });
    const ctx = await fixedWeekContext(user, await getGoalEvents(user.id), monday, result.patterns);
    const { weekPlan } = await linkPlan(user, refreshFixedInstances(applyFixedSessions(user.week_plan || {}, result.patterns, monday, todayISO, ctx),
      result.patterns, todayISO, ctx));
    await saveUserFields(user.id, { patterns: result.patterns, week_plan: weekPlan });
    const legs = await legCeilingOutputs(user.id, weekPlan, result.patterns);
    res.json({ patterns: result.patterns, fixedConflicts: legs.fixedConflicts, fixedRoles: legs.fixedRoles, weekPlan, cyclingCeilings: legs.cyclingCeilings });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Puur: patterns met date toegevoegd aan (of weg uit) skipDates van vaste sessie id.
function skipFixedOnDate(user, id, date, skip, monday) {
  const list = normalizeFixedSessions(user.patterns);
  const f = list.find(x => x.id === id);
  if (!f) return { status: 404, error: 'Vaste sessie niet gevonden' };
  const set = new Set(f.skipDates || []);
  if (skip) set.add(date); else set.delete(date);
  const next = list.map(x => (x.id === id ? { ...x, skipDates: [...set] } : x));
  return { patterns: pruneFixedSkips(normalizeFixedSessions(next), monday) };
}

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
    const user = await reqUser(req);
    res.json({ products: await getRecentFoods(user.id, limit) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Zoeken: eerst eigen producten (eerder gelogd, met laatste hoeveelheid),
// daarna de kookboekcatalogus (K2). Kookboek onbereikbaar of niet gekoppeld:
// alleen eigen producten, catalog zegt waarom.
app.get('/api/food-log/products', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const kbOpts = await kookboekOpts(req.userId);
    const catalogOn = !!kbOpts;
    if (q.length < 2) return res.json({ products: [], catalog: catalogOn ? 'ok' : 'niet_gekoppeld' });
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 50);
    const user = await reqUser(req);
    const [own, cat] = await Promise.all([
      searchFoods(user.id, q.slice(0, 100), limit),
      catalogOn
        ? kookboek.searchProducts(q.slice(0, 100), limit, kbOpts).then(list => ({ list, status: 'ok' }), err => ({ list: [], status: err.status === 401 ? 'sleutel_ongeldig' : 'onbereikbaar' }))
        : Promise.resolve({ list: [], status: 'niet_gekoppeld' }),
    ]);
    const seen = new Set(own.map(r => r.product.key));
    const fromCatalog = cat.list.filter(p => !seen.has(p.key)).map(p => ({ product: p, source: 'catalogus' }));
    res.json({ products: [...own, ...fromCatalog].slice(0, limit), catalog: cat.status });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Barcode in de kookboekcatalogus (zelfde productvorm als zoeken). Eerder
// gelogd product met die barcode heeft voorrang voor de laatste hoeveelheid.
app.get('/api/food-log/products/barcode/:ean', async (req, res) => {
  try {
    const ean = String(req.params.ean || '');
    if (!kookboek.BARCODE_RE.test(ean)) return res.status(400).json({ error: 'barcode moet 8 tot en met 14 cijfers zijn' });
    const kbOpts = await kookboekOpts(req.userId);
    if (!kbOpts) return res.status(503).json({ error: 'kookboek niet gekoppeld', catalog: 'niet_gekoppeld' });
    let r;
    try { r = await kookboek.productByBarcode(ean, kbOpts); }
    catch (err) { return res.status(502).json({ error: err.message, catalog: err.status === 401 ? 'sleutel_ongeldig' : 'onbereikbaar' }); }
    if (!r.product) return res.status(404).json({ product: null, reden: r.reden, toelichting: r.toelichting || null });
    const user = await reqUser(req);
    const recent = (await getRecentFoods(user.id, 50)).find(x => x.product.key === r.product.key);
    res.json({ product: r.product, lastQuantity: recent?.lastQuantity || null, lastUnit: recent?.lastUnit || null });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Kookboekmaaltijden van van..tot in food_log zetten (hooguit eens per
// minuut per periode, nooit een fout naar buiten: de status zegt hoe het ging).
async function syncKookboek(userId, van, tot) {
  const env = await koppelingen.kookboekEnv(userId);
  if (!env) return { status: 'niet_gekoppeld' };
  return kookboek.syncMeals(userId, van, tot, dbModule, { env });
}

// Kookboekcatalogus (zoeken, barcode) op de kb_-sleutel van de gebruiker (MU3).
// → { env } voor kookboek.js, of null als de gebruiker niet gekoppeld is.
async function kookboekOpts(userId) {
  const env = await koppelingen.kookboekEnv(userId);
  return env ? { env } : null;
}

// Voeding-tab: 7-dagenoordeel, voedingsdeel van readiness en het verloop van
// 60 dagen, alles uit de engine; dagtotalen via getNutrition (regels > historie).
app.get('/api/nutrition/overview', async (req, res) => {
  try {
    const user = await reqUser(req);
    const nowMs = Date.now();
    const todayIso = new Date(nowMs).toISOString().split('T')[0];
    const kb = await syncKookboek(user.id, kookboek.addDays(todayIso, -13), todayIso);
    const [nutrition, weight] = await Promise.all([getNutrition(user.id), getWeightMap(user.id)]);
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
      series.push(kcal ? { date, kcal, protein: num(v.protein), carbs: num(v.carbs), fat: num(v.fat), fromLog: v.source === 'voedingsregels', complete: engine.nutritionDayComplete(v) }
                       : { date, kcal: null });
    }
    res.json({ today, summary, readiness, thresholds: engine.NUTRITION_READINESS, series, kookboek: kb.status });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Fueling F1 (canon VOE): engine.dayFueling op het weekplan van die dag en de
// volgende (snel bijvullen kijkt 8 uur vooruit), met de weging op of voor de
// datum en de FTP per datum. De engine rekent; hier wordt alleen verzameld.
async function foodLogFueling(user, date, mealTimings) {
  const settings = user.settings || {};
  const weekPlan = user.week_plan || {};
  const [weightMap, ftp] = await Promise.all([
    getWeightMap(user.id),
    engineMemo('knownFtpForDate', user, date, async () => engine.knownFtpForDate(await getActivitiesLite(user.id), settings, date)),
  ]);
  const weighDate = Object.keys(weightMap).filter(d => d <= date).sort().pop();
  return engine.dayFueling(date, weekPlan, {
    weightKg: weighDate ? weightMap[weighDate] : null,
    ftp, thresholdPace: settings.thresholdPace || null,
    mealTimings, targetKcal: settings.targetKcalPerDay ?? null,
  });
}

// Maaltijdmomenten van een dag. Tijdens training (canon:VOE-12) alleen als de
// engine het moment opent of als er al iets op staat, op de tijd van de sessie
// en daarmee op zijn plek tussen de vaste momenten.
function foodLogMeals(times, fueling, entries) {
  const fixed = foodLog.MEAL_MOMENTS.filter(m => m.key !== 'during').map(m => ({ ...m, time: times[m.key] || null }));
  const open = fueling?.tijdensMoment?.open || entries.some(e => e.meal === 'during');
  if (!open) return fixed;
  const during = { ...foodLog.MEAL_MOMENTS.find(m => m.key === 'during'), time: fueling?.tijdensMoment?.tijd || null };
  const at = during.time ? fixed.findIndex(m => m.time && m.time > during.time) : -1;
  if (at < 0) fixed.push(during); else fixed.splice(at, 0, during);
  return fixed;
}

app.get('/api/food-log', async (req, res) => {
  try {
    const date = req.query.date;
    if (!foodLog.isValidDate(date)) return res.status(400).json({ error: 'date (YYYY-MM-DD) vereist' });
    const user = await reqUser(req);
    const kb = await syncKookboek(user.id, date, date);
    const entries = await getFoodLogEntries(user.id, { date });
    const settings = user.settings || {};
    const isWeekend = [0, 6].includes(new Date(date + 'T12:00:00Z').getUTCDay());
    const mealTimings = getMealTimings(settings);
    const times = mealTimings[isWeekend ? 'weekend' : 'weekday'];
    const fueling = await foodLogFueling(user, date, mealTimings);
    res.json({
      date,
      meals: foodLogMeals(times, fueling, entries),
      entries: entries.map(foodLogEntryView),
      totals: engine.foodLogDayTotals(entries),
      fueling,
      kookboek: { status: kb.status, skipped: kb.skipped || [] },
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/food-log', async (req, res) => {
  try {
    const { entry, error } = foodLog.validateNewEntry(req.body);
    if (error) return res.status(400).json({ error });
    const user = await reqUser(req);
    const saved = await insertFoodLogEntry(user.id, entry);
    await logSourceEvent(user.id, { source: 'voeding', kind: 'handmatig', ok: true, count: 1 });
    res.status(201).json({ entry: foodLogEntryView(saved) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.patch('/api/food-log/:id', async (req, res) => {
  try {
    const id = parseFoodLogId(req.params.id);
    if (id == null) return res.status(400).json({ error: 'ongeldig id' });
    const user = await reqUser(req);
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
    const user = await reqUser(req);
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
    const user = await reqUser(req);
    const wp  = { ...(user.week_plan || {}) };
    const { date } = req.params;
    const idx = parseInt(req.params.index, 10);
    const day = wp[date];
    if (!day || idx < 0 || idx >= day.length) return res.status(404).json({ error: 'Sessie niet gevonden' });
    const target = day[idx];
    wp[date] = day.filter((_, i) => i !== idx);
    if (!wp[date].length) delete wp[date];
    // Vaste sessies v2: een open vaste instantie verwijderen = die week overslaan,
    // anders zet de volgende generatie hem terug.
    const fields = { week_plan: wp };
    let skipped = false;
    if (target && target.source === 'fixed' && target.fixedId && target.completionScore === undefined && !target.missed) {
      const r = skipFixedOnDate(user, target.fixedId, date, true, getMondayOf(new Date().toISOString().split('T')[0]));
      if (r.patterns) { fields.patterns = r.patterns; skipped = true; }
    }
    await goalPlans.ownEdit(user, wp);
    await saveUserFields(user.id, fields);
    goalPlans.soon(user.id);
    res.json({ ok: true, removed: true, skipped });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// WB2a: optionele RPE-tik (1-10) na een uitgevoerde sessie; null wist hem.
// Stuurt het workoutniveau bij (canon:PER-28): gehaald met een RPE boven de
// verwachting voor dat energiesysteem houdt het niveau gelijk.
app.post('/api/weekplan/:date/:index/rpe', async (req, res) => {
  try {
    const raw = req.body ? req.body.rpe : undefined;
    const rpe = raw === null ? null : Number(raw);
    if (rpe !== null && !(Number.isInteger(rpe) && rpe >= 1 && rpe <= 10)) {
      return res.status(400).json({ error: 'RPE moet een heel getal van 1 tot en met 10 zijn' });
    }
    const user = await reqUser(req);
    const wp = { ...(user.week_plan || {}) };
    const { date } = req.params;
    const idx = parseInt(req.params.index, 10);
    const day = wp[date];
    if (!day || !(idx >= 0 && idx < day.length)) return res.status(404).json({ error: 'Sessie niet gevonden' });
    const s = day[idx];
    if (s.missed || (s.completionScore === undefined && !s.unplanned)) {
      return res.status(409).json({ error: 'RPE kan pas na een uitgevoerde sessie' });
    }
    const next = { ...s };
    if (rpe === null) delete next.rpe; else next.rpe = rpe;
    wp[date] = day.map((x, i) => (i === idx ? next : x));
    await saveUserFields(user.id, { week_plan: wp });
    const niveaus = await refreshProgression(user.id, wp);
    goalPlans.soon(user.id); // te zwaar: de volgende keer dezelfde stap (canon:PLA-04)
    res.json({ ok: true, session: next, niveaus });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Koppelen na de Sync-knop: die haalt Hevy en Strava op via hun eigen GET-routes.
app.post('/api/weekplan/koppelen', async (req, res) => {
  try {
    const user = await reqUser(req);
    res.json({ weekPlan: (await linkSavedPlan(user.id)).weekPlan });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// WB5: "ik doe het binnen" per geplande fietssessie. Bewaart de keuze per dag
// in users.workout_environment (zodat een nieuwe planning hem houdt) en kiest
// het format meteen opnieuw met de selectie die de planner op de sessie zette.
app.post('/api/weekplan/:date/:index/omgeving', async (req, res) => {
  try {
    const omgeving = req.body ? req.body.omgeving : undefined;
    if (!WORKOUT_ENVIRONMENTS.includes(omgeving)) return res.status(400).json({ error: 'omgeving moet binnen of buiten zijn' });
    const user = await reqUser(req);
    const { date } = req.params;
    const idx = parseInt(req.params.index, 10);
    const day = (user.week_plan || {})[date];
    if (!day || !(idx >= 0 && idx < day.length)) return res.status(404).json({ error: 'Sessie niet gevonden' });
    const s = day[idx];
    const todayISO = getISOWeekBounds().today;
    if (date < todayISO) return res.status(409).json({ error: 'Deze dag ligt in het verleden' });
    if (s.completionScore !== undefined || s.matchedActivityId || s.missed || s.unplanned) return res.status(409).json({ error: 'Sessie is al uitgevoerd of afgesloten' });
    if (s.source === 'fixed') return res.status(409).json({ error: 'Een vaste sessie pas je aan onder Planning' });
    if (!s.omgeving || sessionModality(s) !== 'cycling') return res.status(409).json({ error: 'Voor deze sessie maakt binnen of buiten geen verschil' });

    const ctx = await loadCoachContext(req.userId);
    const fresh = await reqUser(req);
    const freshDay = (fresh.week_plan || {})[date] || [];
    if (JSON.stringify(freshDay[idx]) !== JSON.stringify(s)) return res.status(409).json({ error: 'De sessie is intussen veranderd; probeer het opnieuw' });
    const planned = planFtp(ctx);
    const rebuilt = rebuildForEnvironment(s, omgeving, {
      ftp: (omgeving === 'binnen' && planned.ftpIndoor) || planned.ftp,
      progression: computeProgressionLevels((fresh.progression_levels || {}).log || [], todayISO),
    });
    const next = rebuilt || { ...s, omgeving };
    const wp = { ...(fresh.week_plan || {}), [date]: freshDay.map((x, i) => (i === idx ? next : x)) };
    const env = setEnvironment(fresh.workout_environment, date, 'cycling', omgeving);
    await saveUserFields(user.id, { workout_environment: env });
    await writeCoachPlan(user.id, wp);
    res.json({ ok: true, session: next, herkozen: !!rebuilt });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// WB5: keuze per dag en modaliteit bijwerken; buiten is de standaard en wordt
// niet opgeslagen.
function setEnvironment(store, date, modality, omgeving) {
  const out = { ...(store || {}) };
  const day = { ...(out[date] || {}) };
  if (omgeving === 'binnen') day[modality] = 'binnen'; else delete day[modality];
  if (Object.keys(day).length) out[date] = day; else delete out[date];
  return out;
}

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
      const respData = await anthropicMessages(req.userId, 'literatuur', {
        max_tokens: 800,
        messages: [{ role: 'user', content: [
          { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } },
          { type: 'text', text: 'Extraheer de kernbevindingen van dit wetenschappelijk artikel relevant voor sporttraining, krachttraining, duurtraining, concurrent training, voeding of periodisering. Geef een gestructureerde samenvatting van maximaal 400 woorden: studieopzet, belangrijkste bevindingen, praktische implicaties. Schrijf in het Nederlands.' }
        ]}]
      });
      content = anthropicText(respData);
    } else {
      content = req.file.buffer.toString('utf8').substring(0, 4000);
    }

    const user = await reqUser(req);
    const entry = { id: Date.now().toString(), title, content, addedDate: new Date().toISOString().split('T')[0], source: req.file.originalname };
    const literature = [...(user.literature || []), entry];
    await saveUserFields(user.id, { literature });
    res.json(entry);
  } catch (err) { sendAiError(res, err, 'Upload mislukt: '); }
});

// ── Week availability ─────────────────────────────────────────────────────────

app.get('/api/week-availability', async (req, res) => {
  try {
    const user = await reqUser(req);
    res.json(user.week_availability || {});
  } catch(err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/week-availability', async (req, res) => {
  try {
    const user = await reqUser(req);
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
    const user = await reqUser(req);
    const slots = await getAvailabilitySlots(user.id, from, to);

    // Leesadapter-union: dagen die nog niet in availability_slots staan maar wel
    // in het oude week_availability-JSONB blijven leesbaar via de legacy-spiegel.
    // Slots uit availability_slots winnen per dag van de legacy-spiegel.
    const view = mergeAvailabilityView(slots, user.week_availability || {}, from, to, user.settings?.weekPattern);
    res.json(view);
  } catch(err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/availability-slots', async (req, res) => {
  try {
    const { date, slots } = req.body;
    if (!DATE_RE.test(date || '') || !Array.isArray(slots)) {
      return res.status(400).json({ error: 'date (YYYY-MM-DD) en slots (array) zijn verplicht' });
    }
    const user = await reqUser(req);
    res.json(await saveAvailabilityDay(user.id, date, slots));
  } catch(err) { res.status(500).json({ error: err.message }); }
});

// PM1: vast weekpatroon (dag, sport, minuten). Vult vanaf de maandag van deze
// week elke dag die niet los is ingevuld; een lege lijst zet het patroon uit.
// Plant zelf niets opnieuw: dat blijft POST /api/weekplan/generate.
app.put('/api/week-pattern', async (req, res) => {
  try {
    const { pattern, error } = parseWeekPattern(req.body?.slots, getISOWeekBounds().monday);
    if (error) return res.status(400).json({ error });
    const user = await reqUser(req);
    const settings = { ...(user.settings || {}) };
    if (pattern) settings.weekPattern = pattern; else delete settings.weekPattern;
    await saveUserFields(user.id, { settings });
    goalPlans.soon(user.id);
    res.json({ weekPattern: pattern });
  } catch(err) { res.status(500).json({ error: err.message }); }
});

// Voorstel voor het patroon uit de laatste weken Strava en Hevy; slaat niets op.
app.get('/api/week-pattern/suggestion', async (req, res) => {
  try {
    const user = await reqUser(req);
    const [activities, hevyWorkouts] = await Promise.all([getActivitiesLite(user.id), getHevyWorkouts(user.id)]);
    res.json(suggestWeekPattern({ activities, hevyWorkouts, fixedSessions: normalizeFixedSessions(user.patterns), monday: getISOWeekBounds().monday }));
  } catch(err) { res.status(500).json({ error: err.message }); }
});

// Hoe laat ochtend, middag en avond zijn voor dit account, op werkdagen en in het
// weekend, en het gewone dagdeel. auto: vooraf ingevuld, nog niet zelf ingesteld.
app.get('/api/day-times', async (req, res) => {
  try { res.json({ dayTimes: await dayTimesOf(await reqUser(req)) }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// Verandert alleen begintijden, geen trainingen; ook in de weken die nog komen.
app.put('/api/day-times', async (req, res) => {
  try {
    const { dayTimes, error } = parseDayTimes(req.body);
    if (error) return res.status(400).json({ error });
    await saveUserSetting(req.userId, 'dayTimes', dayTimes);
    await goalPlans.refreshTimes(req.userId);
    res.json({ dayTimes, weekPlan: (await getUserById(req.userId)).week_plan || {} });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// AGN3: begintijd van één training, alleen deze keer of elke week op die dag. Body
// { time: 'HH:MM' of null (terugzetten), every?, title? }; title is de training zoals de
// pagina hem kent, want het plan kan intussen zijn bijgestuurd. Verandert geen training.
app.put('/api/weekplan/:date/:index/tijd', async (req, res) => {
  try {
    const { date } = req.params, index = Number(req.params.index), { time = null, every = false, title } = req.body || {};
    const today = getISOWeekBounds().today;
    if (time !== null && typeof time !== 'string') return res.status(400).json({ error: 'Een tijd moet HH:MM zijn' });
    const r = await goalPlans.locked(req.userId, async () => {
      const user = await reqUser(req), day = (user.week_plan || {})[date] || [], session = Number.isInteger(index) ? day[index] : null;
      if (!session) return { status: 404, error: 'Training niet gevonden' };
      if (title !== undefined && title !== (session.title ?? null)) return { status: 409, error: 'Je plan is intussen veranderd. Kijk opnieuw en kies dan je tijd.' };
      if (date < today) return { status: 409, error: 'Deze dag is voorbij' };
      if (session.completionScore !== undefined || session.matchedActivityId || session.matchedWorkoutId || session.missed || session.unplanned) return { status: 409, error: 'Deze training is al gedaan of afgesloten' };
      const { own, error } = chooseTime(user.settings?.ownTimes, { date, sessions: day, session, slots: (await startTiming(user, date)).slotsOn(date), time, every: every === true, today });
      if (error) return { status: 400, error };
      await saveUserSetting(user.id, 'ownTimes', own);
      return { day };
    });
    if (r.error) return res.status(r.status).json({ error: r.error });
    await goalPlans.refreshTimes(req.userId);
    const weekPlan = (await getUserById(req.userId)).week_plan || {};
    res.json({ weekPlan, ...dayEffect(r.day, weekPlan[date] || [], index) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Agendalink (AGN2, calendarFeed.js) ───────────────────────────────────────
// Een agenda logt niet in: wie de link kent, leest het plan. Daarom 192 willekeurige bits
// en altijd in te trekken. Hij staat bewust niet onder /api/, dat een sessie vraagt.
async function calendarFeedResponse(userId) {
  const feed = await getCalendarFeed(userId);
  if (!feed) return { feed: null };
  const nowMs = Date.now();
  // lag: wat de agenda bij de laatste ophaling nog anders kreeg.
  const lag = feed.served ? feedLag(feed.served, feedState(await calendarFeedInput(userId, nowMs)), new Date(nowMs).toISOString().slice(0, 10)) : [];
  return { feed: { path: `/agenda/${feed.token}.ics`, createdAt: feed.created_at, fetchedAt: feed.fetched_at, lag } };
}
async function calendarFeedInput(userId, nowMs) {
  const [user, goalPlan, goalEvents] = await Promise.all([getUserById(userId), getGoalPlan(userId), getGoalEvents(userId)]);
  return { weekPlan: user.week_plan, goalPlan, skeleton: user.plan_skeleton, goalEvents, nowMs };
}
app.get('/api/calendar-feed', async (req, res) => {
  try { res.json(await calendarFeedResponse(req.userId)); }
  catch (err) { res.status(500).json({ error: err.message }); }
});
// Maakt de link; met { replace: true } een nieuwe, waarna de oude een lege agenda geeft.
app.post('/api/calendar-feed', async (req, res) => {
  try {
    await saveCalendarFeed(req.userId, crypto.randomBytes(24).toString('base64url'), { replace: req.body?.replace === true });
    res.json(await calendarFeedResponse(req.userId));
  } catch (err) { res.status(500).json({ error: err.message }); }
});
app.delete('/api/calendar-feed', async (req, res) => {
  try { await deleteCalendarFeed(req.userId); res.json({ feed: null }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/agenda/:file', async (req, res) => {
  const token = /^([\w-]{32})\.ics$/.exec(req.params.file)?.[1];
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
  try {
    const userId = token ? await findCalendarFeedUser(token) : null;
    // Ingetrokken of onbekend: een lege agenda. Bij een 404 laat Apple de oude trainingen
    // staan en blijft hij proberen.
    let body = emptyFeed(Date.now());
    if (userId != null) {
      // Ook een plan van voor de begintijden krijgt ze zo; lukt dat niet, dan zonder.
      await goalPlans.refreshTimes(userId).catch(e => console.warn('Agenda, begintijden:', e.message));
      const input = await calendarFeedInput(userId, Date.now());
      body = buildFeed({ ...input, base: publicBase(req) });
      if (req.method === 'GET') await touchCalendarFeed(token, feedState(input));
    }
    res.type('text/calendar').send(body);
  } catch (err) {
    // Nooit een lege agenda bij een storing: dan zouden alle trainingen verdwijnen.
    console.error('Agendalink:', err.message);
    res.status(503).type('text').send('Agenda tijdelijk niet beschikbaar');
  }
});

// ── AI Insights (cached per page) ────────────────────────────────────────────

const PLAN_PREAMBLE = 'Onder PLAN krijg je het deterministisch berekende trainingsplan voor vandaag en deze week. Dat plan is leidend: herbereken het niet, spreek het niet tegen en verzin geen andere sessie of andere getallen. Vertaal vanuit je paginafocus uitsluitend het relevante deel ervan naar concreet advies, en verwijs expliciet naar de voorgeschreven sessie van vandaag waar dat past.';

const PLAN_PAGE_TASKS = {
  voeding:      'Richt je advies primair op de voorgeschreven sessie van vandaag uit het PLAN: hoeveel koolhydraten ervoor, of er tijdens de sessie bijgevoed moet worden (bij hoge TSS of lange duur), en herstel (eiwit plus koolhydraten) erna, afgestemd op de duur en intensiteit van die sessie. Houd de bredere macro-analyse kort.',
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
  const sk = skeletonForWeek(planSkeleton, getMondayOf(todayStr)) || {};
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

// ── Vandaag-coachkaart (AI-blok via aiBlock.js) ─────────────────────────────
// Eén aanroep: vergelijking met de vorige keer dat dezelfde sessiesoort op het
// plan stond (engine.previousPlannedSessionOfKind, werkblokken uit de
// streamcache), plaatsing in week en plan (engine.todayPlacement) en één
// advies. Geen cijfers die al in de tegels van Vandaag staan.
const NL_WEEKDAYS = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
const nlWeekday = iso => NL_WEEKDAYS[new Date(iso + 'T12:00:00Z').getUTCDay()];
const nlWhen = (offset, iso) => offset === 0 ? 'vandaag' : offset === 1 ? 'morgen' : offset === 2 ? 'overmorgen' : nlWeekday(iso);
const COMPLIANCE_WORDS = { ok: 'op plan', warn: 'afwijking', bad: 'ver naast plan' };
const LOAD_CLASS_WORDS = { heavy: 'zwaar', moderate: 'matig', light: 'licht' };

const VANDAAG_SHOWN_TEXT = 'belasting van de week tot nu en het weekdoel in TSS, TSB (vorm), CTL (fitness) en de verandering in 28 dagen, ATL, ACWR, de readinessscore en zijn zeven onderdelen, de sessie van vandaag (doelvermogen, TSS, duur, werkminuten, blokken, FTP), de volgende twee geplande sessies met duur en TSS, slaap van zeven nachten, werksets per spiergroep en dagen sinds de laatste krachtsessie, dagen tot het doel en gewicht';

async function buildVandaagCoachContext(user, { acts, hevyWkts, weekPlan, settings, fullState, templatesById, todayStr }) {
  // Doelsessie: de eerste sessie van vandaag met een soort, anders de eerstvolgende in zeven dagen.
  let target = null;
  for (let i = 0; i <= 7 && !target; i++) {
    const date = new Date(Date.parse(todayStr + 'T12:00:00Z') + i * 864e5).toISOString().slice(0, 10);
    const s = (weekPlan[date] || []).find(x => !x.missed && x.completionScore === undefined && engine.plannedSessionKind(x));
    if (s) target = { date, offset: i, s };
  }
  const nowMs = Date.now();
  const legEvents = engine.legLoadEvents({ weekPlan, hevyWorkouts: hevyWkts, templatesById: templatesById || {}, nowMs });
  const placement = engine.todayPlacement(weekPlan, todayStr, { enduranceDailyETL: fullState?.enduranceDailyETL || {}, legEvents });

  let vorigeKeer = null;
  if (target) {
    const prev = engine.previousPlannedSessionOfKind(target.s, weekPlan, todayStr);
    const p = prev?.previous;
    if (p) {
      const raw = (weekPlan[p.date] || []).find(x => engine.plannedSessionKind(x)?.key === prev.kind.key && (x.missed || x.completionScore !== undefined));
      const tone = raw ? sessionCompliance(raw).tone : null;
      let werkblokken = null, efVsVergelijkbaar = null;
      const act = p.activityId ? acts.find(a => String(a.id) === String(p.activityId)) : null;
      if (act && prev.kind.rank >= 3) {
        const isRun = prev.kind.sport === 'hardlopen';
        const cached = await getActivityStream(user.id, String(act.id)).catch(() => null);
        if (cached) {
          const iv = engine.detectWorkIntervals({
            powerTimeline: cached.powerTimeline, hrTimeline: cached.hrTimeline, velocityTimeline: cached.velocityTimeline,
            cadenceTimeline: cached.cadenceTimeline, distanceTimeline: cached.distanceTimeline, altitudeTimeline: cached.altitudeTimeline,
          }, { ftp: engine.ftpForDate(acts, settings, p.date), lthr: engine.lthrFor(settings, isRun ? 'run' : 'ride'),
               powerMeasured: !isRun && act.powerSource === 'measured' && !!cached.powerTimeline, planFloorW: null });
          const ex = engine.boutExecution(iv, prev.kind.plannedReps);
          if (ex) werkblokken = {
            basis: ex.basis === 'power' ? 'vermogen' : 'hartslag', gepland: ex.planned, gedaan: ex.detected, allesGedaan: ex.allDone,
            laatsteBlokTegenEerdereProcent: ex.lastVsEarlierPct,
          };
        }
      }
      if (act) {
        const sim = engine.similarActivities(act, acts, settings);
        efVsVergelijkbaar = sim?.delta?.efPct ?? null;
      }
      const ago = Math.round((Date.parse(todayStr + 'T12:00:00Z') - Date.parse(p.date + 'T12:00:00Z')) / 864e5);
      vorigeKeer = {
        dag: nlWeekday(p.date), dagenGeleden: ago,
        status: p.missed ? 'gemist' : 'uitgevoerd',
        naleving: p.missed ? 'gemist' : (COMPLIANCE_WORDS[tone] || null),
        belastingProcentVanGepland: p.tssPct,
        duurGeplandMin: p.plannedMin, duurGedaanMin: p.actualMin,
        werkblokken,
        EFtegenVergelijkbareSessiesProcent: efVsVergelijkbaar,
        keerInLaatsteAchtWeken: prev.countInWindow,
      };
    }
  }

  const tAdj = ((fullState?.adaptivePlan || {})[todayStr] || [])[0];
  const reliability = fullState?.enduranceMetrics?.reliability;
  const shortHistory = !!reliability && reliability !== 'ok';
  return {
    sessie: target ? {
      wanneer: nlWhen(target.offset, target.date),
      soort: engine.plannedSessionKind(target.s).label,
      engineHeeftVandaagAangepast: target.offset === 0 ? !!tAdj?.suggestion : null,
    } : { opmerking: 'geen sessie met een vaste soort in de komende zeven dagen' },
    readinessOordeel: fullState?.readiness?.interpretation || null,
    overbelasting: fullState?.overreaching?.level && fullState.overreaching.level !== 'none' ? fullState.overreaching.level : null,
    vorigeKeer: target ? (vorigeKeer || { opmerking: 'deze sessiesoort stond de afgelopen acht weken niet beoordeeld op het plan' }) : null,
    plaatsing: {
      fase: fullState?.trainingPlan?.phase || null,
      // Tijdens de opstart van de PMC lijkt elke belasting vermoeidheid; dan alleen het effect van vandaag.
      TSBeindeWeek: shortHistory ? null : placement.tsbWeekEnd,
      TSBeindeWeekZonderRitVandaag: shortHistory ? null : placement.tsbWeekEndWithoutToday,
      effectRitVandaagOpTSBeindeWeek: placement.todayEffect,
      beendag: placement.legs ? {
        wanneer: nlWhen(placement.legs.dayOffset, placement.legs.date), belasting: LOAD_CLASS_WORDS[placement.legs.loadClass] || placement.legs.loadClass,
        alUitgevoerd: placement.legs.executed,
        eersteRitErna: placement.legs.nextRide ? {
          wanneer: nlWhen(placement.legs.nextRide.dayOffset, placement.legs.nextRide.date), soort: placement.legs.nextRide.kind,
          plafond: placement.legs.nextRide.maxZone ? 'Z' + placement.legs.nextRide.maxZone : 'geen', botstMetPlafond: placement.legs.nextRide.conflict,
        } : null,
      } : null,
      volgendeSleutelsessie: placement.keySession ? {
        wanneer: nlWhen(placement.keySession.dayOffset, placement.keySession.date), soort: placement.keySession.kind,
        plafond: placement.keySession.maxZone ? 'Z' + placement.keySession.maxZone : 'geen', botstMetPlafond: placement.keySession.conflict,
      } : null,
    },
  };
}

// Laadtijd maatregel 2: de cachesleutel (tag) is een hash over de hele context,
// en die kost alle data lezen plus de engine (seconden). De stempel is een
// goedkope vingerafdruk van dezelfde invoer: één hash-query in Postgres plus
// de userrij uit het geheugen, de datum en de serverstart (nieuwe code na een
// deploy telt zo als nieuwe invoer). Gelijke stempel binnen de ttl = cachehit
// zonder context. Anders de oude route; blijkt de tag gelijk, dan krijgt de
// entry de nieuwe stempel en is de volgende lading weer direct.
const VANDAAG_AI_TTL_MS = 6 * 3600e3;
const AI_STAMP_BOOT = Date.now().toString(36);
async function aiInputStamp(user, todayStr) {
  try {
    const fp = await getInputFingerprint(user.id);
    if (!fp) return null;
    const userPart = crypto.createHash('md5')
      .update(JSON.stringify([user.week_plan, user.settings, user.goals, user.patterns, user.week_availability]))
      .digest('hex');
    return [AI_STAMP_BOOT, todayStr, userPart, fp].join(':');
  } catch (e) {
    console.warn('aiInputStamp:', e.message);
    return null;
  }
}

async function saveAiStamp(userId, cacheKey, cacheTag, stamp) {
  const fresh = await getUserById(userId);
  const entry = fresh.ai_insights?.[cacheKey];
  if (!entry || entry.tag !== cacheTag || entry.stamp === stamp) return;
  await saveUserFields(fresh.id, { ai_insights: { ...(fresh.ai_insights || {}), [cacheKey]: { ...entry, stamp } } });
}

async function vandaagCoachCard(req, res) {
  const force = req.body?.force === true;
  const user = await reqUser(req);
  const todayStr = new Date().toISOString().split('T')[0];
  const stamp = await aiInputStamp(user, todayStr);
  const hit = user.ai_insights?.vandaag_ai;
  if (!force && aiBlock.stampHit(hit, stamp, VANDAAG_AI_TTL_MS)) {
    return res.json({ verdict: hit.verdict || null, sections: hit.sections, text: hit.text, cached: true, cachedAt: hit.ts });
  }
  const [nutrition, weight, hevyWkts, acts, inputs] = await Promise.all([
    getNutrition(user.id), getWeightMap(user.id), getHevyWorkouts(user.id), getActivitiesLite(user.id),
    planInputs(user).catch(e => { console.warn('planInputs:', e.message); return {}; }),
  ]);
  if (!acts.length) return res.json({ text: 'Sync eerst je trainingsdata om dagcoaching te activeren.', cached: false, empty: true });
  const weekPlan = user.week_plan || {};
  const settings = user.settings || {};
  const fullState = engine.computeFullState(acts, hevyWkts, weight, nutrition, weekPlan, settings,
    { goals: user.goals || {}, patterns: user.patterns || [], ...inputs });
  const context = await buildVandaagCoachContext(user, { acts, hevyWkts, weekPlan, settings, fullState, templatesById: inputs.templatesById, todayStr });
  const cacheTag = todayStr + ':' + simpleHash(JSON.stringify(context));
  const fresh = hit?.ts && Date.now() - hit.ts < VANDAAG_AI_TTL_MS && hit.sections && hit.tag === cacheTag;
  if (!force && fresh) {
    if (stamp) await saveAiStamp(req.userId, 'vandaag_ai', cacheTag, stamp).catch(e => console.warn('saveAiStamp:', e.message));
    return res.json({ verdict: hit.verdict || null, sections: hit.sections, text: hit.text, cached: true, cachedAt: hit.ts });
  }
  if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY.includes('jouw')) {
    return res.json({ text: 'ANTHROPIC_API_KEY niet ingesteld in .env.', cached: false, empty: true });
  }
  const out = await runUserAiBlock(req.userId, {
    cacheKey: 'vandaag_ai', cacheTag, cacheStamp: stamp, ttlMs: VANDAAG_AI_TTL_MS, context, force: true,
    role: `Je bent de persoonlijke coach van een ${athleteOf(acts, hevyWkts).description}.` + ' Je schrijft de coachkaart bovenaan de pagina Vandaag, naast tegels met de cijfers van vandaag. Het plan van de planner is leidend: spreek het niet tegen en verzin geen andere sessie.',
    shownText: VANDAAG_SHOWN_TEXT,
    instructions: {
      vergelijking: 'hoe de vorige keer ging dat deze sessiesoort op het plan stond: gemist of uitgevoerd, naleving, werkblokken (gepland tegenover gedaan, terugval of hartslagdrift in het laatste blok) en EF tegenover vergelijkbare sessies. Een verschil onder ongeveer drie procent is ruis. Is er geen vorige keer, zeg dat.',
      plaatsing: 'wat de sessie betekent voor de rest van de week: het effect op de TSB aan het eind van de week, een beendag en het fietsplafond op de rit erna, en de volgende sleutelsessie. Noem een botsing met het plafond expliciet. Heeft de engine de sessie van vandaag aangepast, ga daarvan uit.',
      advies: 'één concreet advies voor vandaag dat volgt uit de vergelijking en de plaatsing.',
    },
  });
  if (!out) return res.status(502).json({ error: 'Geen bruikbare coachtekst ontvangen' });
  res.json({ verdict: out.verdict, sections: out.sections, text: out.text, cached: false });
}

// Activiteiten-coachkaart (AI3): patroonkaart boven het logboek. Alle getallen
// uit engine.activityPattern (laatste vier volle weken tegenover de vier
// daarvoor) en trainingPlan; niets uit de tegels of de weekgrafiek.
const ACTIVITEITEN_SHOWN_TEXT = 'belasting van de laatste zeven dagen in TSS, ACWR, TSB, per sport (fietsen, kracht, lopen) de duur, het aantal sessies, de kilometers en werksets van de laatste zeven dagen, de uren per sport en de duurbelasting per week over twaalf weken, en de beste waarden van negentig dagen';
const MODEL_WORDS = { polarized: 'gepolariseerd', pyramidal: 'piramidaal', 'threshold-heavy': 'drempelzwaar', 'volume-only': 'alleen volume', gemengd: 'gemengd', 'mixed/onbekend': 'onbekend (te weinig laag)', sweetspot: 'sweetspot' };
const PHASE_WORDS = { base: 'basis', build: 'opbouw', peak: 'piek', taper: 'taper', race_week: 'wedstrijdweek', transition: 'overgang' };

function buildActiviteitenCoachContext({ acts, hevyWkts, weekPlan, settings, fullState, todayStr }) {
  const tp = fullState?.trainingPlan || null;
  const pat = engine.activityPattern(acts, hevyWkts, weekPlan, settings, todayStr, { planDistribution: tp?.distribution || null });
  const per = p => ({
    verdelingInTijdProcent: p.verdeling ? { laag: p.verdeling.lowPct, matig: p.verdeling.midPct, hoog: p.verdeling.highPct } : null,
    trainingsmodel: p.model ? (MODEL_WORDS[p.model] || p.model) : null,
    sessies: p.sessies,
    plan: { gepland: p.plan.gepland, uitgevoerd: p.plan.uitgevoerd, gemist: p.plan.gemist, opPlan: p.plan.opPlan, afwijking: p.plan.afwijkend, verNaastPlan: p.plan.sterkAfwijkend, nalevingProcent: p.plan.nalevingPct },
  });
  return {
    laatsteVierVolleWeken: per(pat.recent),
    vierWekenDaarvoor: per(pat.previous),
    plan: tp ? {
      fase: PHASE_WORDS[tp.phase] || tp.phase || null,
      verdelingsmodel: tp.distributionModel ? (MODEL_WORDS[tp.distributionModel] || tp.distributionModel) : null,
      herstelweekNu: !!tp.isRecoveryWeek,
      streefverdelingProcent: pat.vsPlan ? { laag: pat.vsPlan.streefLowPct, matig: pat.vsPlan.streefMidPct, hoog: pat.vsPlan.streefHighPct } : null,
      verschilRecentTegenStreefProcentpunt: pat.vsPlan ? { laag: pat.vsPlan.verschilLowPp, matig: pat.vsPlan.verschilMidPp, hoog: pat.vsPlan.verschilHighPp } : null,
    } : { opmerking: 'geen actief trainingsplan' },
    overbelasting: fullState?.overreaching?.level && fullState.overreaching.level !== 'none' ? fullState.overreaching.level : null,
  };
}

// Stempelcache (laadtijd maatregel 2) zoals Vandaag; ttl ongewijzigd.
const ACTIVITEITEN_AI_TTL_MS = 24 * 3600e3;
async function activiteitenCoachCard(req, res) {
  const force = req.body?.force === true;
  const user = await reqUser(req);
  const todayStr = new Date().toISOString().split('T')[0];
  const stamp = await aiInputStamp(user, todayStr);
  const hit = user.ai_insights?.activiteiten;
  if (!force && aiBlock.stampHit(hit, stamp, ACTIVITEITEN_AI_TTL_MS)) {
    return res.json({ verdict: hit.verdict || null, sections: hit.sections, text: hit.text, cached: true, cachedAt: hit.ts });
  }
  const [nutrition, weight, hevyWkts, acts, inputs] = await Promise.all([
    getNutrition(user.id), getWeightMap(user.id), getHevyWorkouts(user.id), getActivitiesLite(user.id),
    planInputs(user).catch(e => { console.warn('planInputs:', e.message); return {}; }),
  ]);
  if (!acts.length) return res.json({ text: 'Geen activiteitendata beschikbaar voor analyse.', cached: false, empty: true });
  const weekPlan = user.week_plan || {};
  const settings = user.settings || {};
  const fullState = engine.computeFullState(acts, hevyWkts, weight, nutrition, weekPlan, settings,
    { goals: user.goals || {}, patterns: user.patterns || [], ...inputs });
  const context = buildActiviteitenCoachContext({ acts, hevyWkts, weekPlan, settings, fullState, todayStr });
  const cacheTag = simpleHash(JSON.stringify(context));
  if (!force && hit?.sections && hit.tag === cacheTag && hit.ts && Date.now() - hit.ts < ACTIVITEITEN_AI_TTL_MS) {
    if (stamp) await saveAiStamp(req.userId, 'activiteiten', cacheTag, stamp).catch(e => console.warn('saveAiStamp:', e.message));
    return res.json({ verdict: hit.verdict || null, sections: hit.sections, text: hit.text, cached: true, cachedAt: hit.ts });
  }
  if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY.includes('jouw')) {
    return res.json({ text: 'ANTHROPIC_API_KEY niet ingesteld in .env.', cached: false, empty: true });
  }
  const out = await runUserAiBlock(req.userId, {
    cacheKey: 'activiteiten', cacheTag, cacheStamp: stamp, ttlMs: ACTIVITEITEN_AI_TTL_MS, context, force: true,
    role: `Je bent de persoonlijke coach van een ${athleteOf(acts, hevyWkts).description}.` + ' Je schrijft de coachkaart boven het activiteitenlogboek, naast tegels met de cijfers van de laatste zeven dagen en een grafiek met het volume per week. Je duidt het trainingspatroon van de laatste weken; het plan van de planner is leidend en je verzint geen sessies.',
    shownText: ACTIVITEITEN_SHOWN_TEXT,
    instructions: {
      vergelijking: 'hoe de laatste vier volle weken verschillen van de vier weken daarvoor: trainingsmodel en verdeling in tijd over laag, matig en hoog, sessies per sport en naleving van het plan. Een verschil van een paar procentpunt is ruis. Ontbreekt een periode, zeg dat.',
      plaatsing: 'waar dat patroon wringt of klopt met de fase en de streefverdeling van het plan; noem de grootste afwijking in procentpunt. Is het nu een herstelweek of is er overbelasting, betrek dat erbij.',
      advies: 'één concreet advies voor de komende week dat volgt uit de vergelijking en de plaatsing, zonder nieuwe sessies of getallen te verzinnen.',
    },
  });
  if (!out) return res.status(502).json({ error: 'Geen bruikbare coachtekst ontvangen' });
  res.json({ verdict: out.verdict, sections: out.sections, text: out.text, cached: false });
}

// Voortgang-coachkaart (AI4): trendkaart in de rail van Voortgang. Alle getallen
// uit engine.progressComparison (laatste 90 dagen tegenover de 90 daarvoor) en
// trainingPlan. Vermogen, EF en e1RM gaan als verschil in procent mee, niet als
// absolute waarde: die staan al in kerncijfers, profiel en grafieken. De
// FTP-verandering van de laatste 90 dagen staat in kop en kerncijfers en gaat
// alleen als richting (sneller, trager, gelijk tegenover de periode ervoor) mee.
// Geen doelplaatsing zolang de engine geen CTL-prognose levert.
const VOORTGANG_SHOWN_TEXT = 'de huidige FTP in watt en W/kg en de FTP-verandering van de laatste 90 dagen, critical power en W′, CTL en de verandering in zes weken, TSB, het vermogensprofiel met de beste watt en W/kg per duur van de laatste 12 maanden en het Coggan-niveau, de vermogenscurve van de laatste 30 dagen tegen 31 tot 90 dagen geleden, de aerobe efficiëntie als 28-daags gemiddelde, het actuele gewicht en de gewichtsverandering in 90 dagen, de e1RM-grafiek per hoofdlift en de plateaus';

const VOORTGANG_SECTIONS = Object.freeze([
  Object.freeze({ key: 'vergelijking', label: 'Tegenover het kwartaal ervoor' }),
  Object.freeze({ key: 'advies', label: 'Advies voor het volgende blok' }),
]);

function buildVoortgangCoachContext({ acts, hevyWkts, weight, settings, fullState, todayStr }) {
  const cmp = engine.progressComparison(acts, hevyWkts, weight, settings, todayStr);
  const tp = fullState?.trainingPlan || null;
  const per = p => ({
    rittenMetVermogen: p.rittenMetVermogen, rittenVoorEF: p.efRitten,
    fietsUrenPerWeek: p.fietsUrenPerWeek, loopUrenPerWeek: p.loopUrenPerWeek, krachtSessiesPerWeek: p.krachtSessiesPerWeek,
    gemiddeldGewichtKg: p.gewichtGemKg,
  });
  let volgendeFase = null;
  if (tp?.macrocycle?.length) {
    const i = tp.macrocycle.findIndex(r => r.phase !== tp.phase);
    if (i > 0) volgendeFase = { fase: PHASE_WORDS[tp.macrocycle[i].phase] || tp.macrocycle[i].phase, overWeken: i };
  }
  return {
    laatste90Dagen: per(cmp.recent),
    de90DagenDaarvoor: per(cmp.previous),
    verschilLaatsteTegenVorige: {
      beste5MinVermogenProcent: cmp.fiets.beste5minVerschilPct,
      beste20MinVermogenProcent: cmp.fiets.beste20minVerschilPct,
      gemiddeldeEFProcent: cmp.fiets.efVerschilPct,
      gemiddeldGewichtKg: cmp.gewichtVerschilKg,
      e1rmProcentPerLift: cmp.kracht.map(l => ({ oefening: l.oefening, procent: l.verschilPct })),
      // canon e1RM en krachtprogressie: test-hertestvariatie 1RM (Grgic e.a. 2020)
      e1rmRuisgrensProcent: 4.2,
    },
    ftp: {
      veranderingInDe90DagenDaarvoorW: cmp.fiets.ftpVeranderingVorigePeriodeW,
      tempoLaatste90DagenTegenDaarvoor: cmp.fiets.ftpTempo,
    },
    plan: tp ? {
      doeltype: tp.goalType || null,
      fase: PHASE_WORDS[tp.phase] || tp.phase || null,
      herstelweekNu: !!tp.isRecoveryWeek,
      wekenTotADoel: tp.weeksToEvent ?? null,
      volgendeFase,
      verdelingsmodel: tp.distributionModel ? (MODEL_WORDS[tp.distributionModel] || tp.distributionModel) : null,
    } : { opmerking: 'geen actief trainingsplan' },
    overbelasting: fullState?.overreaching?.level && fullState.overreaching.level !== 'none' ? fullState.overreaching.level : null,
  };
}

const VOORTGANG_AI_TTL_MS = 24 * 3600e3;
async function voortgangCoachCard(req, res) {
  const force = req.body?.force === true;
  const user = await reqUser(req);
  const todayStr = new Date().toISOString().split('T')[0];
  const stamp = await aiInputStamp(user, todayStr);
  const hit = user.ai_insights?.voortgang_ai;
  if (!force && aiBlock.stampHit(hit, stamp, VOORTGANG_AI_TTL_MS)) {
    return res.json({ verdict: hit.verdict || null, sections: hit.sections, text: hit.text, cached: true, cachedAt: hit.ts });
  }
  const [nutrition, weight, hevyWkts, acts, inputs] = await Promise.all([
    getNutrition(user.id), getWeightMap(user.id), getHevyWorkouts(user.id), getActivitiesLite(user.id),
    planInputs(user).catch(e => { console.warn('planInputs:', e.message); return {}; }),
  ]);
  if (acts.length < 10) return res.json({ text: 'Sync de volledige trainingshistorie voor een trendanalyse.', cached: false, empty: true });
  const weekPlan = user.week_plan || {};
  const settings = user.settings || {};
  const fullState = engine.computeFullState(acts, hevyWkts, weight, nutrition, weekPlan, settings,
    { goals: user.goals || {}, patterns: user.patterns || [], ...inputs });
  const context = buildVoortgangCoachContext({ acts, hevyWkts, weight, settings, fullState, todayStr });
  const cacheTag = simpleHash(JSON.stringify(context));
  if (!force && hit?.sections && hit.tag === cacheTag && hit.ts && Date.now() - hit.ts < VOORTGANG_AI_TTL_MS) {
    if (stamp) await saveAiStamp(req.userId, 'voortgang_ai', cacheTag, stamp).catch(e => console.warn('saveAiStamp:', e.message));
    return res.json({ verdict: hit.verdict || null, sections: hit.sections, text: hit.text, cached: true, cachedAt: hit.ts });
  }
  if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY.includes('jouw')) {
    return res.json({ text: 'ANTHROPIC_API_KEY niet ingesteld in .env.', cached: false, empty: true });
  }
  const out = await runUserAiBlock(req.userId, {
    cacheKey: 'voortgang_ai', cacheTag, cacheStamp: stamp, ttlMs: VOORTGANG_AI_TTL_MS, context, force: true,
    sections: VOORTGANG_SECTIONS,
    role: `Je bent de persoonlijke coach van een ${athleteOf(acts, hevyWkts).description}.` + ' Je schrijft de trendkaart op de pagina Voortgang, naast kerncijfers, een vermogensprofiel en grafieken met de absolute waarden. Je duidt of de atleet fitter wordt door het laatste kwartaal met het kwartaal ervoor te vergelijken; het plan van de planner is leidend en je verzint geen sessies.',
    shownText: VOORTGANG_SHOWN_TEXT,
    instructions: {
      vergelijking: 'hoe de laatste 90 dagen zich verhouden tot de 90 dagen daarvoor: beste 5- en 20-minutenvermogen, EF, het tempo van de FTP-ontwikkeling, e1RM per lift en gewicht, en welk verschil in trainingsvolume per sport dat verklaart. Een e1RM-verschil onder de ruisgrens uit de CONTEXT is ruis; noem bij te weinig ritten dat de vergelijking ontbreekt.',
      advies: 'één concreet advies voor het volgende trainingsblok dat volgt uit de vergelijking en past bij de fase en de volgende fase van het plan, zonder nieuwe sessies of getallen te verzinnen.',
    },
  });
  if (!out) return res.status(502).json({ error: 'Geen bruikbare coachtekst ontvangen' });
  res.json({ verdict: out.verdict, sections: out.sections, text: out.text, cached: false });
}
app.post('/api/insights/:page', async (req, res) => {
  if (req.params.page === 'vandaag') {
    try { return await vandaagCoachCard(req, res); }
    catch (err) { console.error('vandaag-coach error:', err.response?.data || err.message); return sendAiError(res, err, 'Inzicht genereren mislukt: '); }
  }
  if (req.params.page === 'trends') {
    try { return await voortgangCoachCard(req, res); }
    catch (err) { console.error('voortgang-coach error:', err.response?.data || err.message); return sendAiError(res, err, 'Inzicht genereren mislukt: '); }
  }
  if (req.params.page === 'activiteiten') {
    try { return await activiteitenCoachCard(req, res); }
    catch (err) { console.error('activiteiten-coach error:', err.response?.data || err.message); return sendAiError(res, err, 'Inzicht genereren mislukt: '); }
  }
  try {
    const { page } = req.params;
    const force = req.body?.force === true;
    const user = await reqUser(req);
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

    if (page === 'voeding') {
      if (!recentNutr.length) return res.json({ text: 'Log eerst voedingsdata om voedingsadvies te activeren.', cached: false, empty: true });
      dataForHash = JSON.stringify({ nutr: recentNutr.slice(0,7).map(([d,v])=>[d, engine.nutritionDayComplete(v)]) });
      const nutrLines = recentNutr.slice(0,7).map(([d,v])=>`${d}: ${v.kcal||'–'} kcal, ${v.protein||'–'}g eiwit, ${v.carbs||'–'}g koolhydraten, ${v.fat||'–'}g vet${engine.nutritionDayComplete(v) ? '' : ' (onvolledig gelogd)'}`).join('\n');
      const ns = engine.nutritionSummary(nutrition, weight, Date.now(), settings.targetKcalPerDay);
      const avgTxt = ns.daysLogged
        ? `${ns.avgKcal ?? '–'} kcal/dag, ${ns.avgProtein ?? '–'}g eiwit/dag over ${ns.daysLogged} volledig gelogde dagen van de laatste 7 kalenderdagen`
        : 'onbekend, geen volledig gelogde dag in de laatste 7 kalenderdagen';
      context = `Laatst gelogde dagen:\n${nutrLines}\nGemiddeld: ${avgTxt}
Huidig gewicht: ${canonicalWeight||'–'} kg | Doel: ${canonicalWeightTarget} kg
Maaltijdtijden: ontbijt ${mealTimings.weekday.breakfast}, lunch ${mealTimings.weekday.lunch}, diner ${mealTimings.weekday.dinner}
CTL (activiteitenniveau): ${m.ctl||'–'}`;
      systemPrompt += ' Analyseer de voeding van de afgelopen week: eiwitinname vs. lichaamsgewicht, caloriebalans tov het doel, en geef concrete aanbevelingen voor timing en macroverdeling. Antwoord in maximaal 80 woorden. Geen inleiding, geen afsluiting, direct to the point. Een dag met (onvolledig gelogd) is geen ondervoeding: trek daar geen conclusie over inname uit. Is het gemiddelde onbekend, zeg dat dan en beoordeel de inname niet.';
    }
    else {
      return res.status(400).json({ error: 'Onbekende pagina: ' + page });
    }

    // ── Gedeelde plan-context: injecteer het deterministische plan als vaste input ──
    const PLAN_INJECT_PAGES = new Set(['voeding']);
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
      return res.json({ text: cached.text, cached: true, cachedAt: cached.ts });
    }

    // Check API key
    if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY.includes('jouw')) {
      return res.json({ text: 'ANTHROPIC_API_KEY niet ingesteld in .env.', cached: false, empty: true });
    }

    // Call Claude
    const respData = await anthropicMessages(req.userId, 'inzicht-' + page, {
      max_tokens: maxTokens,
      system: systemPrompt,
      messages: [{ role: 'user', content: context }]
    });

    const text = anthropicText(respData) || 'Geen inzicht gegenereerd.';

    const payload = { text };

    const freshUser = await reqUser(req);
    const updatedInsights = { ...(freshUser.ai_insights || {}) };
    updatedInsights[page] = { ...payload, hash, ts: Date.now() };
    await saveUserFields(freshUser.id, { ai_insights: updatedInsights });

    res.json({ ...payload, cached: false });
  } catch(err) {
    console.error('insights error:', err.response?.data || err.message);
    sendAiError(res, err, 'Inzicht genereren mislukt: ');
  }
});

// ── Goals endpoint ────────────────────────────────────────────────────────────

app.post('/api/goals', async (req, res) => {
  try {
    const user = await reqUser(req);
    const goals = { ...(user.goals || {}), ...req.body };
    await saveUserFields(user.id, { goals });
    res.json({ ok: true });
  } catch(err) { res.status(500).json({ error: err.message }); }
});

// ── Doelen met A/B/C-prioriteit (C8) ─────────────────────────────────────────
// Opslag in de goals-tabel. Validatie via engine.normalizeGoalEvents, zodat
// server en engine dezelfde regels hanteren. Elk antwoord geeft de hele lijst
// plus de waarschuwingen (A-doelen dichter dan 12 weken op elkaar).
// canon:LOP-20: loopdoelen die krapper zijn dan de opbouw van de lange loop vraagt.
// Rustig tempo: het midden van Z2 bij een bekend drempeltempo.
function runGoalWarnings(events, activities, user, todayISO) {
  const settings = user.settings || {};
  const profile = engine.computeRunProfile(activities, user.week_plan || {}, settings, getMondayOf(todayISO), todayISO);
  return engine.runGoalWarnings(events, profile, settings.thresholdPace > 0 ? settings.thresholdPace / engine.RUN_ZONE_IF.Z2 : null);
}
// canon:FIE-12: tochten die krapper zijn dan de opbouw van de lange rit vraagt.
function rideGoalWarnings(events, activities, user, todayISO) {
  return engine.rideGoalWarnings(events, engine.computeRideProfile(activities, user.week_plan || {}, user.settings || {}, getMondayOf(todayISO), todayISO));
}
async function goalEventsResponse(userId) {
  const events = await getGoalEvents(userId);
  const todayISO = new Date().toISOString().split('T')[0];
  const user = await getUserById(userId);
  const activities = await getActivitiesLite(userId);
  return { goalEvents: events, goalWarnings: [...engine.goalEventWarnings(events, todayISO),
    ...runGoalWarnings(events, activities, user, todayISO), ...rideGoalWarnings(events, activities, user, todayISO)] };
}
function parseGoalEvent(body) {
  const [e] = engine.normalizeGoalEvents([body || {}]);
  return e || null;
}
// Eventprofiel: ongeldige waarden geven een 400 in plaats van stil te verdwijnen.
function goalEventProfileErrors(body) {
  const sport = body && body.sport === 'running' ? 'running' : 'cycling';
  return engine.validateEventProfile(body || {}, sport).errors;
}

app.get('/api/goal-events', async (req, res) => {
  try {
    const user = await reqUser(req);
    res.json(await goalEventsResponse(user.id));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/goal-events', async (req, res) => {
  try {
    const e = parseGoalEvent(req.body);
    if (!e) return res.status(400).json({ error: 'Kies een datum en een prioriteit A, B of C' });
    const profileErrors = goalEventProfileErrors(req.body);
    if (profileErrors.length) return res.status(400).json({ error: 'Ongeldig eventprofiel: ' + profileErrors.join('; ') });
    const user = await reqUser(req);
    await insertGoalEvent(user.id, e);
    goalPlans.soon(user.id);
    res.json(await goalEventsResponse(user.id));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put('/api/goal-events/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const e = parseGoalEvent(req.body);
    if (!Number.isInteger(id) || !e) return res.status(400).json({ error: 'Kies een datum en een prioriteit A, B of C' });
    const profileErrors = goalEventProfileErrors(req.body);
    if (profileErrors.length) return res.status(400).json({ error: 'Ongeldig eventprofiel: ' + profileErrors.join('; ') });
    const user = await reqUser(req);
    const profileKeys = engine.EVENT_PROFILE_FIELDS.filter(k => req.body && Object.prototype.hasOwnProperty.call(req.body, k));
    if (!(await updateGoalEvent(user.id, id, e, profileKeys))) return res.status(404).json({ error: 'Doel niet gevonden' });
    goalPlans.soon(user.id);
    res.json(await goalEventsResponse(user.id));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/goal-events/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Ongeldig doel' });
    const user = await reqUser(req);
    if (!(await deleteGoalEvent(user.id, id))) return res.status(404).json({ error: 'Doel niet gevonden' });
    goalPlans.soon(user.id);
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

    const user = await reqUser(req);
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
    const macrocycle = buildMacrocycle(goalSet, tp, nowMs, { settings, hevyWorkouts });

    res.json({
      today: todayISO,
      monday,
      mode: resolveModeInfo(effGoals, state.currentWeight, nowMs),
      event: effGoals.eventDate ? { name: effGoals.eventName || '', date: effGoals.eventDate } : null,
      goalEvents: tp.events || [],
      goalWarnings: [...(tp.goalWarnings || []), ...runGoalWarnings(tp.events, activities, user, todayISO),
        ...rideGoalWarnings(tp.events, activities, user, todayISO)],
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
      // G7: knelpunten uit de laatste plannerrun van deze week (null = nog niet gepland).
      diagnostics: planDiagnostics(skeletonForWeek(user.plan_skeleton, monday), monday),
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Week plan generation ──────────────────────────────────────────────────────

  // WB2a (canon:PER-28): reden voor een lichter format vandaag, of null.
  // Readinessgrens uit het register; TSB-drempel = waarschuwingsdrempel uit
  // de instellingen (zelfde default als engine.detectOverreaching).
  function lighterTodayReason(state, settings) {
    const r = state.readiness && Number.isFinite(state.readiness.total) ? state.readiness.total : null;
    const judged = engine.judgedTsb(state.enduranceMetrics); // null bij te weinig historie
    const tsb = Number.isFinite(judged) ? judged : null;
    const tsbWarn = settings?.alerts?.tsbWarn ?? -20;
    if (r != null && r < READINESS_LIGHTER_BELOW) return { reden: `readiness ${Math.round(r)}/100`, readiness: r, tsb };
    if (tsb != null && tsb < tsbWarn) return { reden: `TSB ${Math.round(tsb)} onder ${tsbWarn}`, readiness: r, tsb };
    return null;
  }

  // PM2: maandag van de te plannen week uit { week: 'deze' | 'volgende' }.
  function planWeekStart(week, nowMs) {
    const monday = getMondayOf(new Date(nowMs).toISOString().split('T')[0]);
    if (week === undefined || week === null || week === 'deze') return monday;
    return week === 'volgende' ? addDaysISO(monday, 7) : null;
  }

  // Berekent het plan voor de week van weekStart (deze of een latere) zonder
  // iets op te slaan. Gedeeld door Plan opnieuw maken, het voorbeeldplan en de
  // automatische run. draft (alleen voorbeeld): { weekPattern, goalEvent, settings,
  // goals } die de gebruiker nog niet heeft opgeslagen.
  // Voor het bijsturen (goalPlan.js):
  //   user: rekent met dit weekplan en deze instellingen in plaats van de opgeslagen
  //   basis: doelen en vaste week waar het plan op rust, zolang een wijziging daarvan
  //     nog op akkoord wacht (canon:PLA-09); vaste sessies gelden altijd meteen
  //   removed: trainingen die de atleet weghaalde; die plant niemand terug (canon:PLA-07)
  //   contextOnly: alleen de gegevens, zonder een week te plannen
  async function computeWeekPlan(userId, { weekStart, nowMs, draft = null, user: given = null, basis = null, removed = null, poorRecovery = false, contextOnly = false }) {
    const todayISO = new Date(nowMs).toISOString().split('T')[0];
    let saved = given || await getUserById(userId);
    if (basis) {
      const { weekPattern, ...rest } = saved.settings || {};
      saved = { ...saved, goals: { ...(saved.goals || {}), mode: basis.goals?.mode || undefined },
        settings: { ...rest, ...(basis.weekPattern ? { weekPattern: basis.weekPattern } : {}) } };
    }
    if (draft?.settings) draft = { ...draft, settings: { ...draft.settings, planStart: planStart.planStartFor(saved.settings, saved.week_plan, weekStart) } };
    const user  = draft ? { ...saved,
      settings: { ...(saved.settings || {}), ...(draft.settings || {}), ...(draft.weekPattern ? { weekPattern: draft.weekPattern } : {}) },
      goals: { ...(saved.goals || {}), ...(draft.goals || {}) } } : saved;
    const [allActivities, hevyWorkouts, weight, nutrition, sleep, dbSlots] = await Promise.all([
      getActivities(user.id),
      getHevyWorkouts(user.id),
      getWeightMap(user.id),
      getNutrition(user.id),
      getSleep(user.id),
      getAvailabilitySlots(user.id, weekStart, addDaysISO(weekStart, contextOnly ? 13 : 6)),
    ]);
    const settings  = user.settings  || {};
    const goals     = user.goals     || {};
    const patterns  = user.patterns  || [];

    // Beschikbaarheid: dezelfde adapter als GET /api/availability-slots, geen
    // tweede adapter bouwen (C5b-besluitlog).
    const view = to => mergeAvailabilityView(dbSlots, user.week_availability || {}, weekStart, to, settings.weekPattern);
    const slots = withoutRemoved(view(addDaysISO(weekStart, 6)), removed);
    if (!slots.length && !contextOnly) return { message: 'Geen beschikbare slots ingesteld.' };

    const inputs = await planInputs(user, dbSlots, weekStart);
    const goalEvents = basis ? basis.goalEvents : draft?.goalEvent ? engine.normalizeGoalEvents([...inputs.goalEvents, draft.goalEvent]) : inputs.goalEvents;
    const engineData = { sleep, goals, settings, patterns, weekAvailability: user.week_availability || {},
                         athleteParams: inputs.athleteParams, planWeeklyHours: inputs.planWeeklyHours, goalEvents };
    const state = engine.computeFullState(allActivities, hevyWorkouts, weight, nutrition,
                                          user.week_plan || {}, settings, engineData, nowMs);

    // Weekrij: fase, blokweek, herstel, taper, weekdoel en verdeling uit de
    // engine (C5j); buildMacrocycle voegt alleen de sessieverdeling toe.
    const goalSet = goalsToGoalSet(engine.effectiveGoals(goals, goalEvents, nowMs), state.currentWeight, nowMs, goalEvents);
    const rows = buildMacrocycle(goalSet, state.trainingPlan, nowMs, { settings, hevyWorkouts });
    const meso = rows.find(r => r.week_start === weekStart);
    if (!meso) return { message: 'Geen macrocyclus kon worden opgebouwd.' };

    const input = {
      fixedSessions: patterns,
      derivedRoles: fixedDerivedRoles(patterns, allActivities, settings, todayISO),
      state: {
        thresholdPace: settings.thresholdPace,
        settings,   // hieruit bepaalt planWeek de geldige FTP (canon:FIE-04)
        activities: allActivities,
        runningDailyETL: state.runningDailyETL,
        historyStartISO: Object.keys(state.enduranceDailyETL || {}).sort()[0] || null,
        hevyWorkouts,
        templatesById: inputs.templatesById,
        progression: computeProgressionLevels((user.progression_levels || {}).log || [], todayISO),
        lighterToday: lighterTodayReason(state, settings),
        poorRecovery,
        workoutEnvironment: user.workout_environment || {},
      },
      params: inputs.athleteParams,
      dayTimes: settings.dayTimes || deriveDayTimes({ activities: allActivities, hevyWorkouts, today: todayISO }).dayTimes,
      nowMs,
    };
    // De drempels waar de doelwaarden van dit plan uit volgen (canon:PLA-08).
    const rideProfile = engine.computeRideProfile(allActivities, user.week_plan || {}, settings, weekStart, todayISO);
    const ftpStatus = engine.ftpStatus(allActivities, settings, todayISO, { beginner: rideProfile.mode === 'beginner', pauseBefore: rideProfile.pauseBefore });
    const context = { user, state, rows, input, goalEvents: inputs.goalEvents, planEvents: goalEvents,
      targets: { ftp: ftpStatus.ftp || null, ftpIndoor: engine.indoorFtp(ftpStatus, rideProfile) || null, thresholdPace: settings.thresholdPace || null } };
    if (contextOnly) {
      const days = view(addDaysISO(weekStart, 13));
      return { ...context, poor: input.state.lighterToday, slotsOn: date => days.filter(x => x.slot_date === date),
        ceilingsFor: wp => engine.cyclingCeilingsForPlan(wp, { hevyWorkouts, templatesById: inputs.templatesById, nowMs, goalEvents }) };
    }
    const result = planWeek({ ...input, meso, slots, weekPlan: user.week_plan || {} });
    return { ...result, ...context };
  }

  // auto: de wekelijkse run. Die houdt zich aan de doelen en week waar het plan op
  // rust; wie zelf op Plan maken drukt, krijgt een plan op de huidige.
  function runWeekplanGeneration(userId, week, { auto = false } = {}) {
    return goalPlans.locked(userId, () => generateWeekplan(userId, week, auto));
  }
  async function generateWeekplan(userId, week, auto) {
    const nowMs    = Date.now(); // enige klok-aanroep; alles eronder krijgt nowMs door
    const todayISO = new Date(nowMs).toISOString().split('T')[0];
    const thisMonday = getMondayOf(todayISO);
    const monday   = week || thisMonday;

    const doc = await goalPlans.load(userId);
    await dayTimesOf(await getUserById(userId), { keep: true });
    const computed = await computeWeekPlan(userId, { weekStart: monday, nowMs, ...(auto && doc ? { basis: doc.accepted || null, removed: doc.removed || null } : {}) });
    if (computed.message) return { sessions: [], message: computed.message };
    const { plan, skeleton, fixedCtx, state, input } = computed;

    // Defensieve write: verse user vlak voor de merge.
    const freshUser = await getUserById(userId);
    const updatedWp = mergeWeek(freshUser.week_plan, freshUser.patterns || [], plan.sessions, monday, todayISO, fixedCtx);

    await saveUserFields(freshUser.id, {
      week_plan: (await linkPlan(freshUser, updatedWp)).weekPlan,
      plan_skeleton: storeSkeleton(freshUser.plan_skeleton, skeleton, thisMonday),
      ai_insights: wipePlanInsights(freshUser.ai_insights),
    });

    // Prescriptions verrijken met run-id en belief-state, dan wegschrijven.
    const runId = crypto.randomUUID();
    const plannerParams = {
      athleteParams: input.params,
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
      // missed markeren. Het einde is wel de zondag van de planweek. Voor een
      // latere week begint het op die maandag, anders vervallen de
      // voorschriften van de lopende week (PM2).
      const dates = plan.prescriptions.map(p => p.prescribed_date);
      const window = computePlanWindow(dates, nowMs);
      const windowStart = monday > window.windowStart ? monday : window.windowStart;
      const { windowEnd } = window;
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

    // Het hele plan tot het doel meebewaren (PLA3). Mislukt dat, dan staat de week er wel.
    try {
      const saved = await getUserById(userId);
      const ctx = { ...computed, user: auto ? { ...saved, settings: { ...computed.user.settings }, goals: computed.user.goals } : saved };
      await goalPlans.store(ctx, { doc, mode: auto ? 'auto' : 'zelf', week: monday, before: freshUser.week_plan || {}, nowMs });
    } catch (e) { console.error('plan tot het doel bewaren mislukt:', e.message); }

    return { sessions, skeleton };
  }

// Body { week: 'deze' (standaard) | 'volgende' }.
app.post('/api/weekplan/generate', async (req, res) => {
    try {
      const monday = planWeekStart(req.body?.week, Date.now());
      if (!monday) return res.status(400).json({ error: "week moet 'deze' of 'volgende' zijn" });
      const result = await runWeekplanGeneration(req.userId, monday);
      res.json(result);
    } catch (err) {
      console.error('/api/weekplan/generate:', err.message, err.stack);
      res.status(500).json({ error: err.message });
    }
  });

// PM2: voorbeeldplan plus prognose van de weekminuten tot het doel. Slaat niets
// op. Body { week, slots?, goal? }: slots (als PUT /api/week-pattern) en goal
// (als POST /api/goal-events) zijn antwoorden die nog niet bewaard zijn, net als
// answers uit "Maak je plan" (planStart.parsePlanAnswers).
async function parsePlanDraft(body, nowMs, user) {
  const draft = {};
  if (body.slots !== undefined) {
    const { pattern, error } = parseWeekPattern(body.slots, planWeekStart('deze', nowMs));
    if (error) return { error };
    draft.weekPattern = pattern || { slots: [] };
  }
  if (body.goal) {
    draft.goalEvent = parseGoalEvent(body.goal);
    if (!draft.goalEvent) return { error: 'Kies een datum en een prioriteit A, B of C' };
    const errors = goalEventProfileErrors(body.goal);
    if (errors.length) return { error: 'Ongeldig eventprofiel: ' + errors.join('; ') };
  }
  if (body.answers) {
    const { settings, goals, error } = planStart.parsePlanAnswers(body.answers, new Date(nowMs).toISOString().slice(0, 10));
    if (error) return { error };
    Object.assign(draft, { settings: { ...settings, strengthChoice: null }, goals });
    const { mainSport, strength, endurance } = body.answers;
    if (strength || mainSport === 'strength') {
      const r = await readStrengthAnswer(user, strength, { nowMs, withEndurance: mainSport !== 'strength' || !!endurance?.length });
      if (r.error) return r;
      Object.assign(draft.settings, r.settings);
      draft.unknownExercises = r.unknown;
    }
  }
  return { draft };
}

app.post('/api/weekplan/preview', async (req, res) => {
  try {
    const nowMs = Date.now();
    const body = req.body || {};
    const monday = planWeekStart(body.week, nowMs);
    if (!monday) return res.status(400).json({ error: "week moet 'deze' of 'volgende' zijn" });
    const { draft, error, status } = await parsePlanDraft(body, nowMs, await reqUser(req));
    if (error) return res.status(status || 400).json({ error });
    const r = await computeWeekPlan(req.userId, { weekStart: monday, nowMs, draft });
    if (r.message) return res.json({ week_start: monday, days: {}, forecast: [], message: r.message });

    // Tijdvakken van alle weken in de prognose in één keer ophalen.
    const end = addDaysISO(r.rows[r.rows.length - 1].week_start, 6);
    const dbSlots = await getAvailabilitySlots(r.user.id, monday, end);
    const view = mergeAvailabilityView(dbSlots, r.user.week_availability || {}, monday, end, r.user.settings?.weekPattern);
    const hasPattern = hasWeekPattern(r.user.settings?.weekPattern);
    const slotsFor = m => {
      const list = view.filter(s => s.slot_date >= m && s.slot_date <= addDaysISO(m, 6));
      return list.length || hasPattern ? list : null;
    };
    const days = Object.fromEntries(Object.entries(r.weekPlan)
      .filter(([d, list]) => d >= monday && d <= addDaysISO(monday, 6) && list.length).sort());
    // Wie in de route geen kracht koos, hoort ook niet dat er een krachtvak mist.
    const noStrength = body.answers && !body.answers.strength;
    const today = new Date(nowMs).toISOString().slice(0, 10), row = r.rows.find(x => x.week_start === monday);
    const diagnostics = (planDiagnostics(r.skeleton, monday) || []).filter(n => !(noStrength && n.kind.startsWith('strength_')));
    const strength = strengthStart.strengthDetails({ days, settings: r.user.settings || {}, weekPlan: r.weekPlan, hevyWorkouts: r.input.state.hevyWorkouts,
      today, asOf: monday > today ? monday : today, goal: strengthWeek.canonGoal(row), phase: row.phase });
    if (strength) strength.notices = strength.notices.filter(n => !diagnostics.some(d => d.text === n.text));
    res.json({
      week_start: monday,
      days,
      strength,
      diagnostics,
      forecast: forecastWeeks({ ...r.input, rows: r.rows, from: monday, slotsFor, weekPlan: r.weekPlan }),
    });
  } catch (err) {
    console.error('/api/weekplan/preview:', err.message, err.stack);
    res.status(500).json({ error: err.message });
  }
});

// PM4, route "Maak je plan". Wat we al weten uit de activiteiten, zodat iemand
// alleen bevestigt; niveau en duur komen uit dezelfde profielen als de planner.
async function planStartProfiles(user, settings, nowMs) {
  const today = new Date(nowMs).toISOString().slice(0, 10), monday = getMondayOf(today);
  const activities = await getActivitiesLite(user.id);
  const wp = user.week_plan || {};
  const level = (p, types) => ({
    known: activities.some(a => types.includes(a.type) && String(a.start_date).slice(0, 10) >= addDaysISO(today, -28)),
    mode: p.mode, perWeek: p.referenceDays || 0, weekMin: Math.round(p.referenceMinutes || 0), usualMin: Math.round(p.usualMin || 0) || null, longestMin: Math.round(p.longestMin || 0) || null,
  });
  const raw = { running: engine.computeRunProfile(activities, wp, settings, monday, today), cycling: engine.computeRideProfile(activities, wp, settings, monday, today) };
  return { activities, today, monday, raw,
    running: level(raw.running, ['Run', 'TrailRun']), cycling: level(raw.cycling, ['Ride', 'VirtualRide']) };
}

app.get('/api/plan/start', async (req, res) => {
  try {
    const nowMs = Date.now(), user = await reqUser(req), settings = user.settings || {};
    const p = await planStartProfiles(user, settings, nowMs);
    const full = await getActivities(user.id); // drempelvoorstel en FTP lezen de piekwaarden
    const pace = settings.thresholdPace || engine.suggestThresholds(full, settings, nowMs).thresholdPace?.value || null;
    const ftp = engine.rollingFtp(full, settings, p.today);
    // Zelf ingevulde dagen van deze en volgende week gaan voor het vaste patroon.
    const end = addDaysISO(p.monday, 13);
    const filled = mergeAvailabilityView(await getAvailabilitySlots(user.id, p.monday, end), user.week_availability || {}, p.monday, end).map(s => s.slot_date);
    const empty = Object.entries(user.week_availability || {}).filter(([d, v]) => v?.leeg && d >= p.monday && d <= end).map(([d]) => d);
    res.json({
      today: p.today, monday: p.monday, activities: p.activities.length,
      running: { ...p.running, ...planStart.thresholdNotes({ thresholdPace: pace }) },
      cycling: { ...p.cycling, ftp: ftp?.ftp || null },
      injuryDate: settings.runInjuryDate || null,
      ownDays: [...new Set([...filled, ...empty])].sort(),
      weekPattern: hasWeekPattern(settings.weekPattern) ? settings.weekPattern.slots : null,
      goal: (await getGoalEvents(user.id)).filter(e => e.priority === 'A' && e.date >= p.today).sort((a, b) => a.date.localeCompare(b.date))[0] || null,
      autoPlan: await autoPlansFor(user.id),
      strength: await strengthContext(user, await getHevyWorkouts(user.id), p.today),
      limits: planStart.LIMITS,
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Rekent mee tijdens het invullen: tempo bij de tijd, de weken die een doel vraagt
// (target, zie planStart.goalTiming) en de eerste invulling van de week. Schrijft niets.
app.post('/api/plan/check', async (req, res) => {
  try {
    const nowMs = Date.now(), body = req.body || {};
    const user = await reqUser(req);
    const { draft, error, status } = await parsePlanDraft(body, nowMs, user);
    if (error || !draft.settings) return res.status(status || 400).json({ error: error || 'answers ontbreekt' });
    const settings = { ...(user.settings || {}), ...draft.settings };
    const p = await planStartProfiles(user, settings, nowMs);
    const notes = planStart.thresholdNotes(settings);
    const { mainSport, second, goalType, strength } = body.answers;
    const other = second === true ? [settings.mainSport === 'running' ? 'cycling' : 'running'] : [];
    const startMonday = planWeekStart(body.week || 'volgende', nowMs);
    if (!startMonday) return res.status(400).json({ error: "week moet 'deze' of 'volgende' zijn" });
    const target = body.target ? planStart.goalTiming({ ...body.target, sport: mainSport }, p.raw, { thresholdPace: notes.thresholdPace, startMonday }) : null;
    // Eerste invulling, of de meegestuurde week met krachtdagen erbij als die er nog niet in staan.
    const strengthMain = mainSport === 'strength';
    let slots = draft.weekPattern?.slots.length ? draft.weekPattern.slots : null;
    if (strength || strengthMain) {
      const level = strengthLevel((await getHevyWorkouts(user.id)).map(w => w.start_time).filter(Boolean), p.today) || settings.strengthChoice.level;
      const count = strengthStart.strengthDays(strengthMain ? goalType : 'base', level);
      if (!slots && strengthMain) slots = strengthStart.goalWeek(planStart.enduranceBeside(body.answers), count, sport => planStart.usualMinutes(sport, p[sport]));
      slots = strengthStart.addStrengthDays(slots || planStart.defaultWeek([mainSport, ...other], p, draft.goalEvent || null, notes.easyPace), { count, goalFirst: strengthMain });
    }
    res.json({ ...notes, target: target && { ...target, startMonday }, unknownExercises: draft.unknownExercises || [],
      slots: slots || planStart.defaultWeek([mainSport, ...other], p, draft.goalEvent || null, notes.easyPace) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Bewaart de antwoorden in één keer en plant de gekozen week. Alles is
// gecontroleerd voordat er iets wordt geschreven; opnieuw versturen na een fout
// zet het doel geen tweede keer neer.
app.post('/api/plan/start', async (req, res) => {
  try {
    const nowMs = Date.now(), body = req.body || {};
    const monday = planWeekStart(body.week, nowMs);
    if (!monday) return res.status(400).json({ error: "week moet 'deze' of 'volgende' zijn" });
    const user = await reqUser(req);
    const { draft, error, status } = await parsePlanDraft(body, nowMs, user);
    if (error) return res.status(status || 400).json({ error });
    if (!draft.settings) return res.status(400).json({ error: 'answers ontbreekt' });
    if (!hasWeekPattern(draft.weekPattern)) return res.status(400).json({ error: 'Kies minstens één dag' });
    const goal = draft.goalEvent;
    if (goal && !(await getGoalEvents(user.id)).some(e => e.date === goal.date && e.sport === goal.sport && e.priority === goal.priority && e.name === goal.name)) {
      await insertGoalEvent(user.id, goal);
    }
    await saveUserFields(user.id, {
      goals: { ...(user.goals || {}), ...draft.goals },
      settings: { ...(user.settings || {}), ...draft.settings, weekPattern: draft.weekPattern,
        planStart: planStart.planStartFor(user.settings, user.week_plan, monday),
        onboardingDone: user.settings?.onboardingDone || new Date(nowMs).toISOString() },
    });
    const { sessions, message } = await runWeekplanGeneration(user.id, monday);
    res.json({ week_start: monday, sessions: sessions.length, message: message || null, autoPlan: await autoPlansFor(user.id) });
  } catch (err) {
    console.error('/api/plan/start:', err.message, err.stack);
    res.status(500).json({ error: err.message });
  }
});

// Zet de automatische run (hieronder) straks elke week klaar voor deze gebruiker?
async function autoPlansFor(userId) {
  if (autoPlan.blockedBy) return false;
  try { return process.env.AUTO_WEEKPLAN_OWNER === '1' || !(await isOwnerStrict(userId, getDefaultUser, AUTH_USERNAME)); } catch { return false; }
}

// PM2: elke zondagavond de volgende week klaar voor accounts met een vast
// weekpatroon. Zie autoPlan.js voor de sloten. De eigenaar doet alleen mee met
// AUTO_WEEKPLAN_OWNER=1; op productie pas na zijn akkoord.
const autoPlan = createAutoPlan({
  enabled: process.env.AUTO_WEEKPLAN === '1',
  ownerEnabled: process.env.AUTO_WEEKPLAN_OWNER === '1',
  runRulesReady: runRulesReady(),
  listUserIds: listUserIdsWithWeekPattern,
  getUser: getUserById,
  isOwnerId: id => isOwnerStrict(id, getDefaultUser, AUTH_USERNAME),
  generate: (id, week) => runWeekplanGeneration(id, week, { auto: true }),
});

// ── Plan tot het doel: bewaren en bijsturen (PLA3, canon:PLA-04 t/m canon:PLA-09) ─────
// Bijsturen gebeurt alleen op accounts waar ook de automatische weekrun mag.
const goalPlans = createGoalPlan({
  getUser: getUserById, saveUserFields,
  getPlan: getGoalPlan, savePlan: saveGoalPlan,
  allowed: autoPlan.allowed,
  compute: computeWeekPlan,
  slotsForWeeks: async (user, from, to) => {
    const view = mergeAvailabilityView(await getAvailabilitySlots(user.id, from, to), user.week_availability || {}, from, to, user.settings?.weekPattern);
    const pattern = hasWeekPattern(user.settings?.weekPattern);
    return m => {
      const list = view.filter(x => x.slot_date >= m && x.slot_date <= addDaysISO(m, 6));
      return list.length || pattern ? list : null;
    };
  },
  warnings: ctx => {
    const today = new Date(ctx.input.nowMs).toISOString().slice(0, 10);
    return [...runGoalWarnings(ctx.planEvents, ctx.input.state.activities, ctx.user, today), ...rideGoalWarnings(ctx.planEvents, ctx.input.state.activities, ctx.user, today)];
  },
  timing: async (userId, until) => {
    await dayTimesOf(await getUserById(userId), { keep: true });
    const user = await getUserById(userId);
    return startTiming(user, [until || '', ...Object.keys(user.week_plan || {})].sort().pop());
  },
  goalEvents: getGoalEvents,
  updateGoal: (userId, goal) => updateGoalEvent(userId, goal.id, goal),
  wipeInsights: wipePlanInsights,
  // De voorschriften van de gewijzigde dagen gelijk met het plan, zodat de
  // evaluatie achteraf naar de juiste training kijkt.
  savePrescriptions: async (userId, dates, weekPlan) => {
    for (const date of dates) {
      const list = (weekPlan[date] || []).filter(x => x.source === 'planner' && !x.missed && x.completionScore === undefined).map(x => ({
        prescribed_date: date, session_type: x.sessionType || x.split || null, target_duration_min: x.duration, target_tss: x.targetTSS ?? null,
        target_if: x.duration > 0 && x.targetTSS > 0 ? +Math.sqrt(x.targetTSS / (x.duration / 60 * 100)).toFixed(3) : 0,
        blocks: x.blokken || null, rationale: 'bijgestuurd plan', modality: sessionModality(x),
      }));
      await replaceActivePrescriptions(userId, list, date, date, { plan_run_id: crypto.randomUUID(), planner_params: null });
    }
  },
});

// Het hele plan met wijzigingen en open voorstellen. Wacht op een lopende bijsturing,
// zodat een net gewijzigd doel zijn voorstel meteen toont.
async function goalPlanResponse(userId) {
  await goalPlans.idle(userId);
  const [doc, user, automatic] = await Promise.all([goalPlans.load(userId), getUserById(userId), autoPlan.allowed(userId)]);
  return goalPlans.view(doc, user, { nowMs: Date.now(), automatic });
}
app.get('/api/plan/goal', async (req, res) => {
  try { res.json(await goalPlanResponse(req.userId)); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// De trainingen van één week met al hun blokken.
app.get('/api/plan/goal/week/:monday', async (req, res) => {
  try {
    const { monday } = req.params;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(monday) || getMondayOf(monday) !== monday) return res.status(400).json({ error: 'Geef de maandag van de week (YYYY-MM-DD)' });
    const [doc, user] = await Promise.all([goalPlans.load(req.userId), getUserById(req.userId)]);
    const fixed = !!skeletonForWeek(user.plan_skeleton, monday);
    const source = fixed ? user.week_plan || {} : doc?.sessions || {};
    res.json({ week_start: monday, status: fixed ? 'vast' : 'gepland', days: Object.fromEntries(Object.entries(source).filter(([d]) => d >= monday && d <= addDaysISO(monday, 6)).sort()) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Een automatische wijziging terugzetten; body leeg.
app.post('/api/plan/goal/changes/:id/undo', async (req, res) => {
  try {
    const r = await goalPlans.undo(req.userId, req.params.id);
    if (r.error) return res.status(r.status).json({ error: r.error });
    res.json({ ...(await goalPlanResponse(req.userId)), weekPlan: r.weekPlan });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Besluit op een voorstel. Body { keuze }: de id van een van de options.
app.post('/api/plan/goal/proposals/:id', async (req, res) => {
  try {
    const r = await goalPlans.decide(req.userId, req.params.id, req.body?.keuze);
    if (r.error) return res.status(r.status).json({ error: r.error });
    res.json({ ...(await goalPlanResponse(req.userId)), ...(r.weekPlan ? { weekPlan: r.weekPlan } : {}) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Eén keer per dag per account: nieuwe trainingen ophalen en markeren wat gedaan of
// gemist is, ook als niemand de app opent, en daarna bijsturen. Vanaf 5 uur UTC, dan is
// gisteren voorbij en is de slaap van vannacht meestal binnen. Elk uur daarna alleen
// bijsturen; verandert er niets, dan schrijft dat niets.
const planSyncDay = new Map();
async function goalPlanTick(nowMs = Date.now()) {
  const now = new Date(nowMs), day = now.toISOString().slice(0, 10);
  if (now.getUTCHours() < 5) return;
  for (const id of await listUserIdsWithWeekPattern()) {
    try {
      if (!(await autoPlan.allowed(id))) continue;
      if (planSyncDay.get(String(id)) !== day) {
        planSyncDay.set(String(id), day);
        try {
          if (await koppelingen.stravaConnected(id)) { await syncStravaIncremental(id); await matchSavedPlan(id); }
        } catch (e) { console.warn(`Plan bijwerken gebruiker ${id}, ophalen:`, e.message); }
      }
      await goalPlans.adjust(id, nowMs);
      await goalPlans.refreshTimes(id, nowMs); // begintijden, ook in een plan van voor deze functie
    } catch (e) { console.warn(`Plan bijsturen gebruiker ${id}:`, e.message); }
  }
}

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

  const { object_type, aspect_type, object_id, owner_id, updates } = req.body || {};

  // Atleet trok de toegang in (Strava-instellingen): koppeling weg, ritten
  // blijven. De webhook is openbaar en ongetekend, dus eerst bij Strava
  // nagaan of het token echt is afgewezen (AUD6).
  if (object_type === 'athlete' && aspect_type === 'update' && String(updates?.authorized) === 'false') {
    (async () => {
      const uid = await findUserIdByStravaAthlete(owner_id);
      if (uid != null && await koppelingen.stravaRevoked(uid)) await koppelingen.removeKey(uid, 'strava');
    })().catch(e => console.warn('Strava-deautorisatie verwerken mislukt:', e.message));
    return;
  }
  if (object_type !== 'activity' || (aspect_type !== 'create' && aspect_type !== 'update')) return;

  (async () => {
    let userId = null;
    let fetched = false; // activiteit binnen: een latere fout is nabewerking, geen bronfout
    try {
      if (aspect_type === 'create') {
        // MU3: de rit hoort bij de gebruiker van wie de Strava-atleet is
        // (owner_id). Onbekende atleet: niets opslaan.
        userId = await koppelingen.resolveWebhookUser(owner_id);
        if (userId == null) { console.warn('Strava-webhook: onbekende atleet, genegeerd'); return; }
        const user = await getUserById(userId);
        const token = await getStravaToken(userId);
        const { data: activity } = await axios.get(
          `${STRAVA_API_BASE}/activities/${object_id}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );

        const existingActivities = await getActivities(userId);
        const isNew = !existingActivities.some(a => a.id === activity.id);
        fetched = true;
        await logSourceEvent(userId, { source: 'strava', kind: 'webhook', ok: true, count: isNew ? 1 : 0 });
        if (isNew) {
          assignPowerSource(activity);
          await upsertActivity(userId, activity);

          const allActivities = await getActivities(userId);
          const calibration = engine.computeCalibrationFactor(allActivities, user.settings || {});
          // Opnieuw lezen: tijdens de Strava-aanroep kunnen instellingen gewijzigd zijn.
          const current = await getUserById(userId);
          await saveUserFields(userId, {
            settings:    { ...(current.settings || {}), sufferToTSSFactor: calibration.factor, lastSync: new Date().toISOString() },
            calibration,
          });

          // Naweeën — verse user na cache-invalidatie door saveUserFields
          const freshUser = await getUserById(userId);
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

          const wp1 = await matchPlannedToActual(data, userId);
          data.weekPlan = wp1;

          // Zelfde regel als sync-all: alleen gedaan/gemist markeren, het plan
          // zelf blijft ongemoeid.
          let wbState = {};
          try {
            wbState = engine.computeFullState(allActivities, data.hevyWorkouts, data.weight, data.nutrition, data.weekPlan, data.settings, data);
          } catch(e) { console.warn('computeFullState (webhook):', e.message); }

          await saveUserFields(userId, { week_plan: wp1 });
          try { await refreshProgression(userId, wp1); } catch(e) { console.warn('progressie (webhook):', e.message); }
          try { await reconcilePrescriptions(data, wbState, userId); } catch(e) { console.warn('reconcile (webhook):', e.message); }
          try { await goalPlans.adjust(userId); } catch(e) { console.warn('plan bijsturen (webhook):', e.message); }
          processThresholdPeaksBacklog(userId).catch(e => console.warn('Drempelpieken (webhook):', e.message));
        }
      }
    } catch (err) {
      console.error('Webhook verwerking mislukt:', err.message);
      if (userId != null && !fetched) await logSourceEvent(userId, { source: 'strava', kind: 'webhook', ok: false, error: err.message });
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
// MU5: gebruiker aanmaken of wachtwoord resetten zonder databasetoegang
// (zelfde regels als scripts/maak-gebruiker.js). Alleen eigenaar via
// requireOwner op /api/admin. Body { username, password, reset? }.
app.post('/api/admin/gebruikers', async (req, res) => {
  try {
    const { username, password, reset } = req.body || {};
    const r = await maakGebruiker(query, { username, password, reset: reset === true });
    dbModule.resetUserCache();
    auth.clearCache();
    res.json(r);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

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

// ── Koppelingen per gebruiker (MU3) ─────────────────────────────────────────
// Instellingen › Koppelingen. Geeft nooit een sleutel of token terug, alleen
// of een bron gekoppeld is en waarvandaan (eigen koppeling of serversleutel
// van de eigenaar).
app.get('/api/koppelingen', async (req, res) => {
  try { res.json(await koppelingen.status(req.userId)); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// Controleert een geplakte sleutel bij de bron zelf. → 'ok', 'ongeldig' of
// 'onbekend' (bron onbereikbaar: dan bewaren we hem wel).
async function checkSourceKey(provider, key) {
  try {
    if (provider === 'hevy') {
      await axios.get('https://api.hevyapp.com/v1/workouts', { headers: { 'api-key': key }, params: { page: 1, pageSize: 1 }, timeout: 6000 });
    } else if (provider === 'kookboek') {
      await kookboek.searchProducts('melk', 1, { env: { KOOKBOEK_API_KEY: key, KOOKBOEK_API_URL: process.env.KOOKBOEK_API_URL } });
    } else if (provider === 'garmin') {
      const c = garmin.createGarminClient({ get: (u, o) => axios.get(u, o), post: (u, b, o) => axios.post(u, b, o), apiKey: () => key });
      await c.getToken();
    }
    return 'ok';
  } catch (e) {
    const st = e.response?.status || e.status || (/HTTP (\d{3})/.exec(e.message || '') || [])[1];
    return String(st) === '401' || String(st) === '403' ? 'ongeldig' : 'onbekend';
  }
}

app.put('/api/koppelingen/:bron', async (req, res) => {
  try {
    const bron = req.params.bron;
    if (!integrations.KEY_PROVIDERS.includes(bron)) return res.status(400).json({ error: `bron moet een van ${integrations.KEY_PROVIDERS.join(', ')} zijn` });
    const sleutel = String(req.body?.sleutel || '').trim();
    if (sleutel.length < 8 || sleutel.length > 4000 || /\s/.test(sleutel)) return res.status(400).json({ error: 'Dat lijkt geen geldige sleutel' });
    if (!process.env.INTEGRATIONS_KEY) return res.status(503).json({ error: 'Sleutels opslaan kan nog niet: INTEGRATIONS_KEY ontbreekt op de server' });
    const check = await checkSourceKey(bron, sleutel);
    if (check === 'ongeldig') return res.status(400).json({ error: 'De bron weigert deze sleutel. Controleer of hij volledig en nog geldig is.' });
    await koppelingen.saveKey(req.userId, bron, sleutel);
    res.json({ gecontroleerd: check === 'ok', ...(await koppelingen.status(req.userId)) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/koppelingen/:bron', async (req, res) => {
  try {
    const bron = req.params.bron;
    if (!integrations.PROVIDERS.includes(bron)) return res.status(400).json({ error: 'onbekende bron' });
    // Strava: eerst de toegang bij Strava intrekken (best effort), zodat de
    // plek in de atletenlimiet van de app vrijkomt.
    if (bron === 'strava' && (await koppelingen.stravaBron(req.userId)) === 'eigen') {
      try {
        const token = await getStravaToken(req.userId);
        await axios.post(STRAVA_OAUTH_TOKEN_URL.replace(/\/token$/, '/deauthorize'), null, { headers: { Authorization: `Bearer ${token}` }, timeout: 6000 });
      } catch (e) { console.warn('Strava-deautorisatie mislukt:', e.response?.status || e.message); }
    }
    await koppelingen.removeKey(req.userId, bron);
    res.json(await koppelingen.status(req.userId));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Strava koppelen (OAuth). Scope read + activity:read_all, zodat ook privé-
// ritten meekomen. De redirect gaat naar hetzelfde domein als de aanvraag;
// dat domein moet in de Strava-app als Authorization Callback Domain staan.
function publicBase(req) {
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  return `${proto}://${req.get('host')}`;
}

// ?terug=welkom: na Strava terug naar de onboarding (/start) in plaats van Instellingen.
// Strava geeft alleen state terug, dus het doel reist mee in een korte cookie.
const KOPPEL_TERUG = { welkom: '/start?stap=koppelingen&' };
function koppelTerug(req, uitkomst) {
  const basis = KOPPEL_TERUG[req.cookies?.pf_koppel_terug] || '/instellingen?';
  return `${basis}koppeling=${encodeURIComponent(uitkomst)}#koppelingen`;
}

app.get('/api/strava/koppel', (req, res) => {
  if (KOPPEL_TERUG[req.query.terug]) res.cookie('pf_koppel_terug', req.query.terug, { httpOnly: true, sameSite: 'lax', secure: req.secure || req.headers['x-forwarded-proto'] === 'https', maxAge: 15 * 60 * 1000 });
  else res.clearCookie('pf_koppel_terug');
  if (!process.env.STRAVA_CLIENT_ID || !JWT_SECRET) return res.redirect(koppelTerug({ cookies: { pf_koppel_terug: req.query.terug } }, 'strava_niet_ingesteld'));
  const params = new URLSearchParams({
    client_id: process.env.STRAVA_CLIENT_ID,
    redirect_uri: `${publicBase(req)}/api/strava/callback`,
    response_type: 'code',
    approval_prompt: 'auto',
    scope: 'read,activity:read_all',
    state: integrations.signState(req.userId, JWT_SECRET),
  });
  res.redirect(`https://www.strava.com/oauth/authorize?${params}`);
});

app.get('/api/strava/callback', async (req, res) => {
  const terug = (uitkomst) => { const url = koppelTerug(req, uitkomst); res.clearCookie('pf_koppel_terug'); res.redirect(url); };
  try {
    if (req.query.error) return terug('strava_geweigerd');
    const uid = integrations.verifyState(req.query.state, JWT_SECRET || '');
    if (uid == null || String(uid) !== String(req.userId)) return terug('strava_verlopen');
    if (!integrations.stravaScopeOk(req.query.scope)) return terug('strava_geen_activiteiten');
    await koppelingen.connectStrava(req.userId, String(req.query.code || ''), req.query.scope);
    return terug('strava_ok');
  } catch (err) {
    if (err.code === 'al_gekoppeld') return terug('strava_al_gekoppeld');
    if (err.code === 'geen_sleutel') return terug('strava_geen_opslag');
    console.warn('Strava koppelen mislukt:', err.response?.status || err.message);
    return terug('strava_fout');
  }
});

// ── Bronnenoverzicht (B2) ────────────────────────────────────────────────────
// Per bron status, laatst binnen, laatste fout, wat hij levert en welke tabs
// minder betrouwbaar worden. Versheidsregels deterministisch in bronnen.js.
async function bronnenOverzicht(user, nowMs = Date.now()) {
  const { date: today } = bronnen.localParts(nowMs);
  const since = new Date(nowMs - 30 * 86400000).toISOString();
  const [events, latest] = await Promise.all([
    listSourceEvents(user.id, { since, limit: 2000 }),
    getSourceLatest(user.id, today),
  ]);
  return {
    bronnen: bronnen.evaluateBronnen({ nowMs, events, latest, lastSync: user.settings?.lastSync || null }),
    gebeurtenissen: events.slice(0, 200),
    berekendOp: new Date(nowMs).toISOString(),
  };
}

app.get('/api/bronnen', async (req, res) => {
  try {
    res.json(await bronnenOverzicht(await reqUser(req)));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Nu synchroniseren: haalt Strava, Hevy en Garmin (of één ervan via body.bron)
// op en geeft het bijgewerkte overzicht terug. Garmin alleen als hij aan de
// beurt is, tenzij body.bron 'garmin' is. Gewicht en slaap komen via Garmin
// binnen; voeding heeft geen koppeling om op te halen. Een mislukte bron staat in de synclog
// en dus in het overzicht; het verzoek zelf slaagt.
app.post('/api/bronnen/sync', async (req, res) => {
  try {
    const user = await reqUser(req);
    const gevraagd = req.body?.bron;
    const syncbaar = bronnen.BRONNEN.filter(b => b.synchroniseerbaar).map(b => b.id);
    if (gevraagd != null && !syncbaar.includes(gevraagd)) {
      return res.status(400).json({ error: `bron moet een van ${syncbaar.join(', ')} zijn` });
    }
    const doel = gevraagd ? [gevraagd] : syncbaar;
    const resultaat = {};
    for (const id of doel) {
      try {
        if (id === 'strava') {
          if (!(await koppelingen.stravaConnected(user.id))) resultaat.strava = { ok: false, fout: 'Strava niet gekoppeld (Instellingen, Koppelingen)' };
          else resultaat.strava = { ok: true, nieuw: await syncStravaIncremental(user.id) };
        }
        else if (id === 'garmin') {
          // Expliciet gevraagd (Nu synchroniseren bij Garmin): altijd ophalen.
          // Alle bronnen (paginalading, Sync-knop): alleen als hij aan de beurt is.
          if (gevraagd === 'garmin') {
            if (!(await koppelingen.secret(user.id, 'garmin'))) resultaat.garmin = { ok: false, fout: 'Garmin niet gekoppeld (Instellingen, Koppelingen)' };
            else resultaat.garmin = { ok: true, nieuw: await syncGarmin(user.id) };
          } else {
            const nieuw = await syncGarminIfDue(user.id);
            resultaat.garmin = nieuw === null ? { ok: true, nieuw: 0, overgeslagen: true } : { ok: true, nieuw };
          }
        }
        else if (!(await koppelingen.secret(user.id, 'hevy'))) resultaat.hevy = { ok: false, fout: 'Hevy niet gekoppeld (Instellingen, Koppelingen)' };
        else {
          resultaat.hevy = { ok: true, nieuw: await syncHevy(user.id) };
          try { await syncExerciseTemplates(user.id, await getHevyWorkouts(user.id)); }
          catch (e) { console.warn('syncExerciseTemplates fout:', e.message); }
          try { await refreshStrengthPlan(user); }
          catch (e) { console.warn('krachtschema verversen:', e.message); }
        }
      } catch (e) {
        resultaat[id] = { ok: false, fout: e.message };
      }
    }
    // Een Hevy-workout komt zonder Strava-sync binnen, dus koppel ook hier. De
    // app krijgt het plan alleen terug als er iets gekoppeld is.
    let weekPlan;
    try {
      const linked = await linkSavedPlan(user.id);
      if (linked.changed) weekPlan = linked.weekPlan;
    } catch (e) { console.warn('koppelen na bronnensync:', e.message); }
    // Nieuwe ritten of slaapgegevens kunnen het plan bijsturen (PLA3).
    try { if ((await goalPlans.adjust(user.id))?.changes.length) weekPlan = (await getUserById(user.id)).week_plan; }
    catch (e) { console.warn('plan bijsturen na bronnensync:', e.message); }
    res.json({ resultaat, ...(weekPlan ? { weekPlan } : {}), ...(await bronnenOverzicht(await reqUser(req))) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// B4: diagnose van de Garmin-koppeling. Geeft per endpoint alleen de vorm
// terug (type, sleutels, aantal, sleutels van het eerste element), geen
// waarden, zodat een afwijkend antwoord zichtbaar wordt zonder data te lekken.
app.get('/api/garmin/diagnose', async (req, res) => {
  const shape = (v, depth = 0) => {
    if (v === null || v === undefined) return v === null ? 'null' : 'undefined';
    if (Array.isArray(v)) return { array: v.length, eerste: v.length && depth < 2 ? shape(v[0], depth + 1) : null };
    if (typeof v === 'object') {
      const out = {};
      for (const k of Object.keys(v).slice(0, 60)) out[k] = depth < 2 && v[k] && typeof v[k] === 'object' ? shape(v[k], depth + 1) : typeof v[k];
      return out;
    }
    return typeof v;
  };
  try {
    const garminClient = await koppelingen.garminClient(req.userId);
    if (!garminClient) return res.status(400).json({ error: 'Garmin niet gekoppeld' });
    const { date: today } = bronnen.localParts(Date.now());
    const start = garmin.shiftDate(today, -6);
    const calls = {
      sleep: () => garminClient.sleepSummaries(start, today),
      weight: () => garminClient.weightRange(start, today),
      hrv: () => garminClient.hrvSummaries(start, today),
      daily: () => garminClient.dailySummaries(start, today),
    };
    const out = { start, end: today };
    for (const [k, fn] of Object.entries(calls)) {
      try { out[k] = shape(await fn()); } catch (e) { out[k] = { fout: e.message }; }
    }
    res.json(out);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// B4b: eenmalige terugvulling van de Garmin-gewichtshistorie (plus HRV en
// rusthartslag waar die bestaan), 365 dagen per call, rustig tempo.
app.post('/api/garmin/backfill', async (req, res) => {
  try {
    const garminClient = await koppelingen.garminClient(req.userId);
    if (!garminClient) return res.status(400).json({ error: 'Garmin niet gekoppeld' });
    const user = await reqUser(req);
    const { date: today } = bronnen.localParts(Date.now());
    let totaal;
    try {
      totaal = await garmin.backfillGarmin(garminClient, today, { apply: win => applyGarminSync(user.id, win) });
    } catch (e) {
      await logSourceEvent(user.id, { source: 'garmin', kind: 'import', ok: false, error: e.message });
      throw e;
    }
    await logSourceEvent(user.id, totaal.gewichtFouten
      ? { source: 'garmin', kind: 'import', ok: false, count: totaal.gewicht, error: `Terugvulling onvolledig: ${totaal.fouten[0]}` }
      : { source: 'garmin', kind: 'import', ok: true, count: totaal.gewicht });
    res.json(totaal);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/admin/integraties', async (req, res) => {
  try {
    // Leest alleen de bestaande cache en env; lokt bewust geen tokenrefresh
    // (externe call) uit zoals de Strava-tokenfunctie verderop in dit bestand.
    const nowSec = Math.floor(Date.now() / 1000);
    const stravaCache = koppelingen.stravaCache(req.userId);
    const tokenInCache = !!stravaCache.accessToken;
    const strava = {
      tokenInCache,
      expiresAt: tokenInCache ? new Date(stravaCache.expiresAt * 1000).toISOString() : null,
      secondsRemaining: tokenInCache ? stravaCache.expiresAt - nowSec : null,
      refreshTokenConfigured: !!process.env.STRAVA_REFRESH_TOKEN,
      refreshTokenInDb: !!(await getIntegrationToken('strava').catch(() => null)),
      clientIdConfigured: !!process.env.STRAVA_CLIENT_ID,
      verifyTokenConfigured: !!process.env.STRAVA_VERIFY_TOKEN,
    };

    const user = await reqUser(req);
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
        apiKeyConfigured: !!(await koppelingen.secret(req.userId, 'hevy')),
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
    .then(() => migrateCoachConversations(coachChat.groupLegacyByWeek))
    .then(n => { if (n) console.info(`Coachgesprek: ${n} weekgesprek(ken) aangemaakt voor bestaande berichten`); })
    .then(() => (agendaProef.aan(process.env) && process.env.DATABASE_URL ? dbModule.caldavProef.init() : null))
    .catch(err => console.error('DB schema-initialisatie mislukt:', err.message));
  // B4: dagelijkse Garmin-ophaling ook zonder paginalading (de app draait
  // altijd aan). Elk uur kijken; syncGarminIfDue haalt hooguit elke 3 uur op.
  // MU3: voor elke gebruiker met een Garmin-koppeling, na elkaar.
  try { integrations.keyFromEnv(); } catch (e) { console.warn('⚠️ ', e.message); }
  if (!process.env.INTEGRATIONS_KEY) console.warn('⚠️  INTEGRATIONS_KEY niet ingesteld: alleen de eigenaar kan bronnen koppelen (env-sleutels)');
  if (process.env.DATABASE_URL) {
    const tick = async () => {
      try {
        for (const uid of await koppelingen.garminUserIds()) {
          try { await syncGarminIfDue(uid); } catch (e) { console.warn('Garmin-timer:', e.message); }
        }
      } catch (e) { console.warn('Garmin-timer:', e.message); }
    };
    setTimeout(tick, 60 * 1000).unref();
    setInterval(tick, 60 * 60 * 1000).unref();
    setTimeout(async () => {
      try {
        const owner = await getDefaultUser();
        console.info(`${await autoPlan.describe()}; eigenaar is gebruiker ${owner.id}${owner.username === AUTH_USERNAME ? '' : ' (niet via AUTH_USERNAME)'}`);
      } catch (e) { console.warn('Automatisch weekplan:', e.message); }
    }, 15 * 1000).unref();
    if (!autoPlan.blockedBy) {
      // Eerst bijwerken met wat er gedaan is, dan pas een volgende week vastzetten.
      const plan = () => goalPlanTick().then(() => autoPlan.tick()).catch(e => console.warn('Automatisch weekplan:', e.message));
      setTimeout(plan, 2 * 60 * 1000).unref();
      setInterval(plan, 60 * 60 * 1000).unref();
    }
  }
});
