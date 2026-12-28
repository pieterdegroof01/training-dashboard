'use strict';
// Inloggen per gebruiker (MU1).
//
// Login controleert tegen de users-tabel (username + password_hash). De
// eigenaar (AUTH_USERNAME) mag daarnaast nog met AUTH_PASSWORD_HASH uit de
// omgeving inloggen, zodat zijn bestaande wachtwoord blijft werken ook als de
// hash in de database van een oudere waarde stamt. Zijn user-id verandert niet:
// het id komt altijd uit de bestaande users-rij.
//
// Het sessiecookie draagt { uid, username }. Oude cookies met alleen
// { username } worden via de users-tabel naar een id vertaald, zodat niemand
// bij deze deploy wordt uitgelogd.
//
// Sinds MU2 lezen de routes req.userId. Login en sessie van andere gebruikers
// dan de eigenaar blijven geweigerd tot MULTI_USER_LOGIN=1 staat; die gaat pas
// aan als haar Strava-koppeling er is (MU3).
//
// Het cookie draagt ook v, de sessieversie uit users.session_version. Een nieuw
// wachtwoord hoogt die op, waarna oudere cookies niet meer gelden (INL1). Een
// cookie zonder v telt als versie 0, zodat de invoering niemand uitlogde.
//
// Hoofdletters in de naam tellen niet mee: findUserByUsername zoekt ongeacht
// hoofdletters, en de sessie krijgt altijd de naam zoals die in de rij staat.

const USER_CACHE_MS = 60 * 1000;

function createAuth({
  findUserByUsername,   // async (username) => row | null
  findUserById,         // async (id) => row | null
  getDefaultUserId,     // async () => id | null
  envUsername,
  envPasswordHash,
  jwtSecret,
  multiUser = false,
  bcrypt,
  jwt,
  now = () => Date.now(),
}) {
  const userCache = new Map(); // sleutel 'id:<id>' of 'name:<username>' → { row, at }

  async function cachedLookup(key, fn) {
    const hit = userCache.get(key);
    if (hit && now() - hit.at < USER_CACHE_MS) return hit.row;
    const row = (await fn()) || null;
    userCache.set(key, { row, at: now() });
    return row;
  }

  async function isAllowedUserId(userId) {
    if (multiUser) return true;
    const defaultId = await getDefaultUserId();
    return defaultId != null && String(defaultId) === String(userId);
  }

  // → { ok: true, userId, username } | { ok: false, status, error }
  async function checkLogin(username, password) {
    if (!jwtSecret) return { ok: false, status: 500, error: 'Auth niet geconfigureerd' };
    if (typeof username !== 'string' || !username || typeof password !== 'string' || !password) {
      return { ok: false, status: 401 };
    }
    let row = null;
    try { row = await findUserByUsername(username); } catch { row = null; }

    // Bestaat de rij, dan telt haar eigen naam: alleen de eigenaar zelf mag het env-wachtwoord gebruiken.
    const isEnvUser = !!envUsername && (row ? row.username === envUsername : username.toLowerCase() === envUsername.toLowerCase());
    let valid = false;
    if (row?.password_hash) valid = await bcrypt.compare(password, row.password_hash);
    if (!valid && envPasswordHash && isEnvUser) {
      valid = await bcrypt.compare(password, envPasswordHash);
    }
    if (!valid) return { ok: false, status: 401 };

    // Eigenaar zonder database (lokaal zonder DATABASE_URL): geen id.
    const userId = row ? row.id : null;
    if (userId == null && !isEnvUser) return { ok: false, status: 401 };
    if (userId != null && !(await isAllowedUserId(userId))) {
      return { ok: false, status: 403, error: 'Dit account is nog niet actief' };
    }
    return { ok: true, userId, username: row ? row.username : envUsername, sessionVersion: Number(row?.session_version) || 0 };
  }

  function signSession({ userId, username, sessionVersion = 0 }) {
    return jwt.sign({ uid: userId, username, v: Number(sessionVersion) || 0 }, jwtSecret, { expiresIn: '30d' });
  }

  // → { userId, username } | null
  async function resolveToken(token) {
    if (!token || !jwtSecret) return null;
    let payload;
    try { payload = jwt.verify(token, jwtSecret); } catch { return null; }
    let row = null;
    try {
      if (payload.uid != null) {
        row = await cachedLookup('id:' + payload.uid, () => findUserById(payload.uid));
      } else if (payload.username) {
        row = await cachedLookup('name:' + payload.username, () => findUserByUsername(payload.username));
      }
    } catch {
      row = null;
    }
    if (!row) {
      // Zonder database: alleen de eigenaar heeft een geldige sessie, zonder id.
      if (payload.uid == null && payload.username && payload.username === envUsername) {
        const defaultId = await getDefaultUserId().catch(() => null);
        if (defaultId == null) return { userId: null, username: payload.username };
      }
      return null;
    }
    if (payload.uid != null && payload.username && row.username !== payload.username) return null;
    if ((Number(row.session_version) || 0) !== (payload.v || 0)) return null;
    if (!(await isAllowedUserId(row.id))) return null;
    return { userId: row.id, username: row.username };
  }

  function clearCache() { userCache.clear(); }

  return { checkLogin, signSession, resolveToken, clearCache };
}

module.exports = { createAuth, USER_CACHE_MS };
