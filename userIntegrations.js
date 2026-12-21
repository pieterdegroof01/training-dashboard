'use strict';
// Koppelingen per gebruiker (MU3): welke sleutel of welk Strava-token hoort bij
// welke gebruiker. Volgorde per bron:
//   1. eigen koppeling in user_integrations (versleuteld, integrations.js);
//   2. alleen voor de eigenaar: de oude plek (env-sleutels, voor Strava het
//      token in integration_tokens en daarna env STRAVA_REFRESH_TOKEN).
// Een andere gebruiker valt dus nooit terug op Pieters sleutels.
// server.js geeft de afhankelijkheden mee, zodat dit los te testen is.

const integrations = require('./integrations');
const { createStravaTokenManager } = require('./stravaToken');
const { STRAVA_OAUTH_TOKEN_URL } = require('./stravaApi');

function createUserIntegrations({
  db,                 // { getUserIntegration, listUserIntegrations, saveUserIntegration, deleteUserIntegration, findUserIdByStravaAthlete, listUserIdsWithIntegration, getIntegrationToken, saveIntegrationToken }
  isOwnerId,          // async (userId) => bool
  getOwnerId,         // async () => id | null
  post,               // (url, body) => Promise<{ data }>
  get,                // (url, opts) => Promise<{ data }>
  createGarminClient, // (apiKeyFn) => client
  env = process.env,
  stravaApiBase,
  warn = console.warn,
}) {
  const key = () => integrations.keyFromEnv(env);

  // ── Sleutels (Hevy, kookboek, Garmin) ──────────────────────────────────────

  async function ownSecret(userId, provider) {
    const k = key();
    if (!k) return null;
    const row = await db.getUserIntegration(userId, provider);
    if (!row?.secret_enc) return null;
    try { return integrations.decrypt(row.secret_enc, k, userId, provider); }
    catch (e) { warn(`Koppeling ${provider} van gebruiker ${userId} niet te ontsleutelen: ${e.message}`); return null; }
  }

  // → { secret, bron: 'eigen' | 'server' } of null.
  async function resolve(userId, provider) {
    if (userId === null || userId === undefined) return null;
    const own = await ownSecret(userId, provider);
    if (own) return { secret: own, bron: 'eigen' };
    const envName = integrations.OWNER_ENV[provider];
    if (envName && (env[envName] || '').trim() && await isOwnerId(userId)) {
      return { secret: env[envName].trim(), bron: 'server' };
    }
    return null;
  }

  async function secret(userId, provider) {
    return (await resolve(userId, provider))?.secret || null;
  }

  async function saveKey(userId, provider, plain) {
    if (!integrations.KEY_PROVIDERS.includes(provider)) throw new Error('onbekende bron');
    const k = key();
    if (!k) throw new Error('INTEGRATIONS_KEY ontbreekt op de server');
    await db.saveUserIntegration(userId, provider, { secretEnc: integrations.encrypt(plain, k, userId, provider), meta: {} });
    if (provider === 'garmin') garminClients.delete(String(userId));
  }

  async function removeKey(userId, provider) {
    if (provider === 'garmin') garminClients.delete(String(userId));
    if (provider === 'strava') stravaManagers.delete(String(userId));
    return db.deleteUserIntegration(userId, provider);
  }

  // Kookboek: kookboek.js leest sleutel en adres uit een env-object.
  async function kookboekEnv(userId) {
    const s = await secret(userId, 'kookboek');
    return s ? { KOOKBOEK_API_KEY: s, KOOKBOEK_API_URL: env.KOOKBOEK_API_URL } : null;
  }

  // Garmin: één client per gebruiker (het bearer-token zit in de client).
  const garminClients = new Map();
  async function garminClient(userId) {
    const s = await secret(userId, 'garmin');
    if (!s) return null;
    const id = String(userId);
    const hit = garminClients.get(id);
    if (hit && hit.secret === s) return hit.client;
    const client = createGarminClient(() => s);
    garminClients.set(id, { secret: s, client });
    return client;
  }

  // Gebruikers met een Garmin-sleutel (eigen, of de eigenaar via env).
  async function garminUserIds() {
    const ids = new Set();
    if (key()) for (const id of await db.listUserIdsWithIntegration('garmin')) ids.add(String(id));
    if ((env.GARMIN_API_KEY || '').trim()) {
      const owner = await getOwnerId();
      if (owner != null) ids.add(String(owner));
    }
    return [...ids];
  }

  // ── Strava ────────────────────────────────────────────────────────────────

  async function loadStravaRefresh(userId, owner) {
    const own = await ownSecret(userId, 'strava');
    if (own) return own;
    return owner ? db.getIntegrationToken('strava') : null;
  }

  async function saveStravaRefresh(userId, owner, token) {
    if (key()) {
      const row = await db.getUserIntegration(userId, 'strava');
      // De eigenaar zonder eigen koppeling: zijn token verhuist nu versleuteld.
      if (row?.secret_enc || owner) {
        await db.saveUserIntegration(userId, 'strava', { secretEnc: integrations.encrypt(token, key(), userId, 'strava') });
        return;
      }
    }
    if (owner) await db.saveIntegrationToken('strava', token);
  }

  const stravaManagers = new Map();
  async function stravaManager(userId) {
    const id = String(userId);
    const hit = stravaManagers.get(id);
    if (hit) return hit;
    const owner = await isOwnerId(userId);
    const m = createStravaTokenManager({
      post,
      loadToken: () => loadStravaRefresh(userId, owner),
      saveToken: (t) => saveStravaRefresh(userId, owner, t),
      envToken: () => (owner ? env.STRAVA_REFRESH_TOKEN : null),
      clientId: () => env.STRAVA_CLIENT_ID,
      clientSecret: () => env.STRAVA_CLIENT_SECRET,
      warn,
    });
    stravaManagers.set(id, m);
    return m;
  }

  async function getStravaToken(userId) {
    if (userId === null || userId === undefined) throw new Error('Geen gebruiker voor Strava');
    return (await stravaManager(userId)).getToken();
  }

  // Is de toegang bij Strava echt ingetrokken? Alleen een afwijzing door Strava
  // zelf (400/401) telt; een storing of limiet laat de koppeling staan.
  async function stravaRevoked(userId) {
    try {
      const token = await getStravaToken(userId);
      await get(`${stravaApiBase}/athlete`, { headers: { Authorization: `Bearer ${token}` } });
      return false;
    } catch (e) {
      return [400, 401].includes(e.response?.status);
    }
  }

  // → 'eigen' | 'server' | null, zonder externe call.
  async function stravaBron(userId) {
    if (userId === null || userId === undefined) return null;
    if (await ownSecret(userId, 'strava')) return 'eigen';
    if (await isOwnerId(userId)) {
      const legacy = await db.getIntegrationToken('strava').catch(() => null);
      if (legacy || env.STRAVA_REFRESH_TOKEN) return 'server';
    }
    return null;
  }

  async function stravaConnected(userId) {
    return !!(await stravaBron(userId));
  }

  // Geheugencache van de tokenmanager (admin-overzicht), zonder refresh.
  function stravaCache(userId) {
    return stravaManagers.get(String(userId))?.cache || { accessToken: null, expiresAt: 0 };
  }

  // OAuth-callback: code inwisselen en het token versleuteld bewaren.
  // Gooit { code: 'al_gekoppeld' } als de atleet al bij een ander hoort.
  async function connectStrava(userId, code, scope) {
    const k = key();
    if (!k) throw Object.assign(new Error('INTEGRATIONS_KEY ontbreekt op de server'), { code: 'geen_sleutel' });
    const resp = await post(STRAVA_OAUTH_TOKEN_URL, {
      client_id: env.STRAVA_CLIENT_ID,
      client_secret: env.STRAVA_CLIENT_SECRET,
      code,
      grant_type: 'authorization_code',
    });
    const data = resp.data || {};
    const athleteId = data.athlete?.id;
    if (!data.refresh_token || athleteId == null) throw new Error('Strava gaf geen token of atleet terug');
    const other = await db.findUserIdByStravaAthlete(athleteId);
    if (other != null && String(other) !== String(userId)) {
      throw Object.assign(new Error('Dit Strava-account is al aan een andere gebruiker gekoppeld'), { code: 'al_gekoppeld' });
    }
    const naam = [data.athlete.firstname, data.athlete.lastname].filter(Boolean).join(' ').trim() || null;
    await db.saveUserIntegration(userId, 'strava', {
      secretEnc: integrations.encrypt(data.refresh_token, k, userId, 'strava'),
      meta: { athleteId: String(athleteId), naam, scope: String(scope || '') },
    });
    stravaManagers.delete(String(userId));
    const m = await stravaManager(userId);
    Object.assign(m.cache, { accessToken: data.access_token, expiresAt: data.expires_at, refreshToken: data.refresh_token });
    return { athleteId: String(athleteId), naam };
  }

  // Webhook: owner_id → userId. Een eigenaar die nog op het oude token draait
  // heeft geen atleet-id: die halen we één keer op met zijn eigen token en
  // bewaren we (alleen meta, geen geheim). Onbekende atleet → null: dan wordt
  // de rit nergens neergezet.
  let ownerAthleteChecked = false;
  async function resolveWebhookUser(ownerAthleteId) {
    if (ownerAthleteId === null || ownerAthleteId === undefined) return null;
    const found = await db.findUserIdByStravaAthlete(ownerAthleteId);
    if (found != null) return found;
    if (ownerAthleteChecked) return null;
    const ownerId = await getOwnerId();
    if (ownerId == null || !(await stravaConnected(ownerId))) return null;
    const row = await db.getUserIntegration(ownerId, 'strava');
    if (row?.meta?.athleteId) { ownerAthleteChecked = true; return null; }
    const token = await getStravaToken(ownerId);
    const { data } = await get(`${stravaApiBase}/athlete`, { headers: { Authorization: `Bearer ${token}` } });
    if (data?.id == null) return null;
    const naam = [data.firstname, data.lastname].filter(Boolean).join(' ').trim() || null;
    await db.saveUserIntegration(ownerId, 'strava', { meta: { athleteId: String(data.id), naam } });
    ownerAthleteChecked = true;
    return String(data.id) === String(ownerAthleteId) ? ownerId : null;
  }

  // Overzicht voor Instellingen: nooit het geheim zelf.
  async function status(userId) {
    const rows = await db.listUserIntegrations(userId);
    const byProv = Object.fromEntries(rows.map(r => [r.provider, r]));
    const out = { sleutelOpslag: !!key(), stravaKoppelbaar: !!(env.STRAVA_CLIENT_ID && env.STRAVA_CLIENT_SECRET) };
    const sb = await stravaBron(userId);
    out.strava = {
      gekoppeld: !!sb, bron: sb,
      naam: byProv.strava?.meta?.naam || null,
      volledig: sb === 'eigen' ? String(byProv.strava?.meta?.scope || '').includes('activity:read_all') : null,
      bijgewerkt: byProv.strava?.updated_at || null,
    };
    for (const p of integrations.KEY_PROVIDERS) {
      const r = await resolve(userId, p);
      out[p] = { gekoppeld: !!r, bron: r?.bron || null, bijgewerkt: r?.bron === 'eigen' ? byProv[p]?.updated_at || null : null };
    }
    return out;
  }

  return {
    secret, resolve, saveKey, removeKey, kookboekEnv, garminClient, garminUserIds,
    getStravaToken, stravaConnected, stravaRevoked, stravaBron, stravaCache, connectStrava, resolveWebhookUser, status,
  };
}

module.exports = { createUserIntegrations };
