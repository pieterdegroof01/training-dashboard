'use strict';
const test = require('node:test');
const assert = require('node:assert');

function laad(env) {
  const oud = { a: process.env.STRAVA_API_BASE, t: process.env.STRAVA_OAUTH_TOKEN_URL };
  for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  delete require.cache[require.resolve('../stravaApi')];
  const mod = require('../stravaApi');
  if (oud.a === undefined) delete process.env.STRAVA_API_BASE; else process.env.STRAVA_API_BASE = oud.a;
  if (oud.t === undefined) delete process.env.STRAVA_OAUTH_TOKEN_URL; else process.env.STRAVA_OAUTH_TOKEN_URL = oud.t;
  delete require.cache[require.resolve('../stravaApi')];
  return mod;
}

test('zonder env: huidige Strava-adressen', () => {
  const m = laad({ STRAVA_API_BASE: undefined, STRAVA_OAUTH_TOKEN_URL: undefined });
  assert.strictEqual(m.STRAVA_API_BASE, 'https://www.strava.com/api/v3');
  assert.strictEqual(m.STRAVA_OAUTH_TOKEN_URL, 'https://www.strava.com/oauth/token');
});

test('env zet basisadres om, slash aan het eind valt weg', () => {
  const m = laad({ STRAVA_API_BASE: ' https://api-v3.strava.com/ ', STRAVA_OAUTH_TOKEN_URL: '' });
  assert.strictEqual(m.STRAVA_API_BASE, 'https://api-v3.strava.com');
  assert.strictEqual(m.STRAVA_OAUTH_TOKEN_URL, 'https://www.strava.com/oauth/token');
});

test('tokenbeheer gebruikt de opgegeven token-URL', async () => {
  const { createStravaTokenManager } = require('../stravaToken');
  let url = null;
  const mgr = createStravaTokenManager({
    post: async (u) => { url = u; return { data: { access_token: 'a', expires_at: 9e9, refresh_token: 'r' } }; },
    tokenUrl: 'https://voorbeeld.test/oauth/token',
    loadToken: async () => 'r', saveToken: async () => {}, envToken: () => null,
    clientId: () => '1', clientSecret: () => 's',
  });
  await mgr.getToken();
  assert.strictEqual(url, 'https://voorbeeld.test/oauth/token');
});
