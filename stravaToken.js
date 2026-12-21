'use strict';
const { STRAVA_OAUTH_TOKEN_URL } = require('./stravaApi');
// Strava-tokenbeheer (B1). Strava roteert het refresh token: elke refresh kan
// een nieuw token teruggeven en het oude vervalt dan. Het nieuwste token staat
// daarom in de database (integration_tokens) en overleeft zo een redeploy.
// Volgorde van het refresh token: geheugen, database, env (eerste terugval,
// alleen zolang de database nog leeg is). Wijst Strava het databasetoken af en
// is het env-token een ander token, dan volgt één poging met env: zo werkt een
// handmatig vernieuwd token in Railway zonder dat iemand de database leegt.
// Tokens worden nooit gelogd; foutmeldingen bevatten alleen de HTTP-status.

function createStravaTokenManager({ post, tokenUrl = STRAVA_OAUTH_TOKEN_URL, loadToken, saveToken, envToken, clientId, clientSecret, nowSec = () => Math.floor(Date.now() / 1000), warn = console.warn }) {
  const cache = { accessToken: null, expiresAt: 0, refreshToken: null };

  async function refreshWith(refreshToken) {
    const resp = await post(tokenUrl, {
      client_id: clientId(),
      client_secret: clientSecret(),
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });
    return resp.data || {};
  }

  async function getToken() {
    if (cache.accessToken && nowSec() < cache.expiresAt - 300) return cache.accessToken;

    let stored = null;
    try { stored = await loadToken(); } catch (e) { warn('Strava-token uit DB lezen mislukt:', e.message); }
    const env = envToken() || null;
    const current = cache.refreshToken || stored || env;
    if (!current) throw new Error('Geen Strava refresh token beschikbaar');

    let data;
    let used = current;
    try {
      data = await refreshWith(current);
    } catch (e) {
      const status = e.response?.status;
      const rejected = status === 400 || status === 401;
      if (!(rejected && env && env !== current)) throw e;
      warn(`Strava wees het bewaarde refresh token af (HTTP ${status}); terugval op env-token`);
      used = env;
      data = await refreshWith(env);
    }

    cache.accessToken = data.access_token;
    cache.expiresAt = data.expires_at;
    const next = data.refresh_token || used;
    cache.refreshToken = next;
    if (next !== stored) {
      try { await saveToken(next); } catch (e) { warn('Strava-token in DB bewaren mislukt:', e.message); }
    }
    return cache.accessToken;
  }

  return { getToken, cache };
}

module.exports = { createStravaTokenManager };
