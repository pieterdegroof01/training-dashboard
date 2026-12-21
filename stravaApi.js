'use strict';
// Eén plek voor de Strava-adressen. Strava kondigde (changelog 2026-06-01,
// developerprogramma "Effective June 1, 2027") een nieuw API-basisadres aan:
// https://api-v3.strava.com, beschikbaar vanaf 4 januari 2027. Of het oude
// adres daarna blijft werken en of het pad /api/v3 meegaat, zegt Strava niet.
// Daarom blijft de default het huidige adres en zet je om met de env-var
// STRAVA_API_BASE, zonder codewijziging en per omgeving apart te testen.
// OAuth (token-refresh) staat los van het API-basisadres: Strava noemt voor
// /oauth/token geen verhuizing, dus een eigen env-var STRAVA_OAUTH_TOKEN_URL.

const DEFAULT_API_BASE = 'https://www.strava.com/api/v3';
const DEFAULT_OAUTH_TOKEN_URL = 'https://www.strava.com/oauth/token';

function clean(value, fallback) {
  const v = String(value || '').trim().replace(/\/+$/, '');
  return v || fallback;
}

const STRAVA_API_BASE = clean(process.env.STRAVA_API_BASE, DEFAULT_API_BASE);
const STRAVA_OAUTH_TOKEN_URL = clean(process.env.STRAVA_OAUTH_TOKEN_URL, DEFAULT_OAUTH_TOKEN_URL);

module.exports = { STRAVA_API_BASE, STRAVA_OAUTH_TOKEN_URL, DEFAULT_API_BASE, DEFAULT_OAUTH_TOKEN_URL, clean };
