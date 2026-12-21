'use strict';
// Koppelingen per gebruiker (MU3). Elke gebruiker heeft eigen sleutels voor
// Strava (refresh token via OAuth), Hevy, kookboek en Garmin. Ze staan
// versleuteld in user_integrations (AES-256-GCM, sleutel uit env
// INTEGRATIONS_KEY). De associated data is "<userId>:<provider>": een
// versleutelde sleutel die naar de rij van een andere gebruiker of bron is
// gekopieerd, valt bij het ontsleutelen af in plaats van stil te werken.
// Sleutels en tokens worden nooit gelogd en nooit naar de browser gestuurd.

const crypto = require('crypto');

const PROVIDERS = Object.freeze(['strava', 'hevy', 'kookboek', 'garmin']);
// Bronnen waarvoor de gebruiker zelf een sleutel plakt; Strava loopt via OAuth.
const KEY_PROVIDERS = Object.freeze(['hevy', 'kookboek', 'garmin']);

// Terugval voor de eigenaar: zijn sleutels stonden al in env voor MU3.
const OWNER_ENV = Object.freeze({ hevy: 'HEVY_API_KEY', kookboek: 'KOOKBOEK_API_KEY', garmin: 'GARMIN_API_KEY' });

// 32 bytes, als 64 hex-tekens of als base64. Geen sleutel: null (dan kan
// alleen de eigenaar op zijn env-sleutels draaien).
function keyFromEnv(env = process.env) {
  const raw = (env.INTEGRATIONS_KEY || '').trim();
  if (!raw) return null;
  const buf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (buf.length !== 32) throw new Error('INTEGRATIONS_KEY moet 32 bytes zijn (64 hex-tekens of base64)');
  return buf;
}

function aad(userId, provider) {
  return Buffer.from(`${String(userId)}:${provider}`, 'utf8');
}

function encrypt(plain, key, userId, provider) {
  if (!key) throw new Error('INTEGRATIONS_KEY ontbreekt op de server');
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(aad(userId, provider));
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}

function decrypt(blob, key, userId, provider) {
  if (!key) throw new Error('INTEGRATIONS_KEY ontbreekt op de server');
  const parts = String(blob || '').split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('onbekend sleutelformaat');
  const [, iv, tag, ct] = parts;
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  d.setAAD(aad(userId, provider));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
}

// OAuth-state voor de Strava-koppeling: gebonden aan de gebruiker die de
// koppeling start en 15 minuten geldig. HMAC met het sessiegeheim.
const STATE_TTL_MS = 15 * 60 * 1000;

function signState(userId, secret, nowMs = Date.now()) {
  const body = `${String(userId)}.${nowMs}.${crypto.randomBytes(8).toString('hex')}`;
  const mac = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${mac}`;
}

// → userId (string) of null als de state niet klopt of verlopen is.
function verifyState(state, secret, nowMs = Date.now()) {
  const parts = String(state || '').split('.');
  if (parts.length !== 4) return null;
  const [uid, ts, nonce, mac] = parts;
  const expect = crypto.createHmac('sha256', secret).update(`${uid}.${ts}.${nonce}`).digest('base64url');
  const a = Buffer.from(mac); const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const age = nowMs - Number(ts);
  if (!Number.isFinite(age) || age < 0 || age > STATE_TTL_MS) return null;
  return uid;
}

// Strava geeft de toegekende scopes komma-gescheiden terug in de callback.
// Zonder activity:read_all mist PeakForm privé-ritten; zonder activity:read
// helemaal niets.
function stravaScopeOk(scope) {
  const s = String(scope || '').split(',').map(x => x.trim());
  return s.includes('activity:read_all') || s.includes('activity:read');
}

module.exports = {
  PROVIDERS, KEY_PROVIDERS, OWNER_ENV, keyFromEnv, encrypt, decrypt,
  signState, verifyState, STATE_TTL_MS, stravaScopeOk,
};
