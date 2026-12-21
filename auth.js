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
// Zolang de getDefaultUser-aanroepen niet vervangen zijn (MU2) leest elke route
// de data van de eigenaar. Een tweede gebruiker zou dan Pieters data zien.
// Daarom weigert login en sessie voor elke andere gebruiker dan de eigenaar,
// tenzij MULTI_USER_LOGIN=1 staat. MU2 zet die poort open.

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

    let valid = false;
    if (row?.password_hash) valid = await bcrypt.compare(password, row.password_hash);
    if (!valid && envUsername && envPasswordHash && username === envUsername) {
      valid = await bcrypt.compare(password, envPasswordHash);
    }
    if (!valid) return { ok: false, status: 401 };

    // Eigenaar zonder database (lokaal zonder DATABASE_URL): geen id.
    const userId = row ? row.id : null;
    if (userId == null && username !== envUsername) return { ok: false, status: 401 };
    if (userId != null && !(await isAllowedUserId(userId))) {
      return { ok: false, status: 403, error: 'Dit account is nog niet actief' };
    }
    return { ok: true, userId, username };
  }

  function signSession({ userId, username }) {
    return jwt.sign({ uid: userId, username }, jwtSecret, { expiresIn: '30d' });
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
    if (!(await isAllowedUserId(row.id))) return null;
    return { userId: row.id, username: row.username };
  }

  function clearCache() { userCache.clear(); }

  return { checkLogin, signSession, resolveToken, clearCache };
}

module.exports = { createAuth, USER_CACHE_MS };
