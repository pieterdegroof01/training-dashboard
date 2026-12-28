'use strict';
// Eigen account (MU5): wachtwoord en gebruikersnaam wijzigen vanuit
// Instellingen. Beide vragen het huidige wachtwoord; de controle loopt via
// auth.checkLogin, zodat dezelfde regels gelden als bij inloggen.
//
// De eigenaar kan zijn gebruikersnaam hier niet wijzigen: hij wordt herkend aan
// AUTH_USERNAME in de omgeving (db.getDefaultUser). Zijn wachtwoord wel; het
// wachtwoord uit AUTH_PASSWORD_HASH blijft daarnaast werken zolang die env-var
// staat (auth.js).
//
// Herstel per e-mail (INL1). Een adres telt pas na bevestiging via een link; tot dan
// staat het in account_tokens. Codes zijn 256 willekeurige bits, 24 uur geldig en
// eenmalig, en alleen hun sha256 staat in de database. Openen van een link verbruikt
// niets: mailscanners openen links vanzelf. De code vervalt bij het opslaan.

const crypto = require('crypto');
const { USERNAME_RE, MIN_WACHTWOORD } = require('./scripts/maak-gebruiker');

const MAX_WACHTWOORD = 200;
const EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;
const CODE_GELDIG_MS = 24 * 60 * 60 * 1000;

function fout(status, error) {
  const err = new Error(error);
  err.status = status;
  return err;
}

function toetsNieuwWachtwoord(nieuw) {
  if (typeof nieuw !== 'string' || nieuw.length < MIN_WACHTWOORD) {
    throw fout(400, `Nieuw wachtwoord moet minstens ${MIN_WACHTWOORD} tekens hebben`);
  }
  if (nieuw.length > MAX_WACHTWOORD) throw fout(400, `Nieuw wachtwoord mag hooguit ${MAX_WACHTWOORD} tekens hebben`);
}

async function controleerHuidig(auth, { userId, username, wachtwoord }) {
  if (typeof wachtwoord !== 'string' || !wachtwoord) throw fout(400, 'Vul je huidige wachtwoord in');
  const r = await auth.checkLogin(username, wachtwoord);
  if (!r.ok || String(r.userId) !== String(userId)) throw fout(403, 'Huidig wachtwoord klopt niet');
}

// Nieuw wachtwoord: oude sessies vervallen en openstaande links ook. Dat laatste
// omdat wie het oude wachtwoord had, al een eigen e-mailadres kan hebben aangevraagd.
async function zetWachtwoord({ query, bcrypt, userId, nieuw }) {
  const hash = await bcrypt.hash(nieuw, 12);
  const { rows } = await query('UPDATE users SET password_hash = $1, session_version = session_version + 1 WHERE id = $2 RETURNING session_version', [hash, userId]);
  await query('DELETE FROM account_tokens WHERE user_id = $1', [userId]);
  return rows[0].session_version;
}

async function wijzigWachtwoord({ query, auth, bcrypt, userId, username, huidig, nieuw }) {
  if (userId == null) throw fout(400, 'Geen account in de database');
  await controleerHuidig(auth, { userId, username, wachtwoord: huidig });
  toetsNieuwWachtwoord(nieuw);
  if (nieuw === huidig) throw fout(400, 'Nieuw wachtwoord is gelijk aan het huidige');
  return { ok: true, sessionVersion: await zetWachtwoord({ query, bcrypt, userId, nieuw }) };
}

async function wijzigGebruikersnaam({ query, auth, userId, username, isOwner, wachtwoord, nieuw }) {
  if (userId == null) throw fout(400, 'Geen account in de database');
  if (isOwner) throw fout(400, 'De gebruikersnaam van de eigenaar staat in de serverinstellingen en wijzig je daar');
  const naam = typeof nieuw === 'string' ? nieuw.trim() : '';
  if (!USERNAME_RE.test(naam)) {
    throw fout(400, 'Gebruikersnaam: 3 tot 60 tekens, alleen letters, cijfers, punt, @, streepje of underscore');
  }
  if (naam === username) throw fout(400, 'Dit is al je gebruikersnaam');
  await controleerHuidig(auth, { userId, username, wachtwoord });
  const { rows } = await query('SELECT id FROM users WHERE lower(username) = lower($1) AND id <> $2', [naam, userId]);
  if (rows[0]) throw fout(409, 'Deze gebruikersnaam is al in gebruik');
  const upd = await query('UPDATE users SET username = $1 WHERE id = $2 RETURNING session_version', [naam, userId]);
  return { ok: true, username: naam, sessionVersion: upd.rows[0].session_version };
}

// ── Herstel per e-mail ──────────────────────────────────────────────────────

const hashCode = code => crypto.createHash('sha256').update(String(code)).digest('hex');

async function maakCode(query, { userId, kind, email, nowMs = Date.now() }) {
  const code = crypto.randomBytes(32).toString('base64url');
  await query(`INSERT INTO account_tokens (user_id, kind, token_hash, email, expires_at) VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (user_id, kind) DO UPDATE SET token_hash = EXCLUDED.token_hash, email = EXCLUDED.email, expires_at = EXCLUDED.expires_at`,
  [userId, kind, hashCode(code), email, new Date(nowMs + CODE_GELDIG_MS)]);
  return code;
}

const normEmail = v => (typeof v === 'string' ? v.trim().toLowerCase() : '');
const geldigEmail = v => v.length <= 254 && EMAIL_RE.test(v);

// → { email, wacht }: het bevestigde adres en het adres dat nog op bevestiging wacht.
async function leesEmail({ query, userId }) {
  const { rows } = await query('SELECT email FROM users WHERE id = $1', [userId]);
  const open = await query("SELECT email FROM account_tokens WHERE user_id = $1 AND kind = 'email'", [userId]);
  return { email: rows[0]?.email || null, wacht: open.rows[0]?.email || null };
}

// Bewaart een nieuw adres als wachtend → { email, code }. Leeg = adres weghalen → {}.
// Of een ander account het adres al heeft blijkt pas bij het bevestigen, en dus
// alleen aan wie de mailbox kan lezen.
async function vraagEmail({ query, auth, userId, username, wachtwoord, email, nowMs }) {
  if (userId == null) throw fout(400, 'Geen account in de database');
  const adres = normEmail(email);
  if (adres && !geldigEmail(adres)) throw fout(400, 'Dit is geen geldig e-mailadres');
  await controleerHuidig(auth, { userId, username, wachtwoord });
  if (!adres) {
    await query('UPDATE users SET email = NULL WHERE id = $1', [userId]);
    await query('DELETE FROM account_tokens WHERE user_id = $1', [userId]);
    return {};
  }
  const nu = await leesEmail({ query, userId });
  if (nu.email === adres) throw fout(400, 'Dit adres is al bevestigd');
  return { email: adres, code: await maakCode(query, { userId, kind: 'email', email: adres, nowMs }) };
}

async function opnieuwEmail({ query, userId, nowMs }) {
  const { wacht } = await leesEmail({ query, userId });
  if (!wacht) throw fout(400, 'Er staat geen adres open om te bevestigen');
  return { email: wacht, code: await maakCode(query, { userId, kind: 'email', email: wacht, nowMs }) };
}

const VERLOPEN = 'Deze link is verlopen of al gebruikt.';

// Leest een geldige code zonder hem te verbruiken.
async function leesCode(query, { code, kind, nowMs = Date.now() }) {
  const { rows } = typeof code === 'string' && code
    ? await query(`SELECT t.user_id, t.email, u.username, u.email AS oud FROM account_tokens t JOIN users u ON u.id = t.user_id
        WHERE t.token_hash = $1 AND t.kind = $2 AND t.expires_at > $3`, [hashCode(code), kind, new Date(nowMs)])
    : { rows: [] };
  if (!rows[0]) throw fout(400, VERLOPEN);
  return rows[0];
}

// Verbruikt de code; van twee gelijktijdige pogingen slaagt er één.
async function verbruikCode(query, code) {
  const { rows } = await query('DELETE FROM account_tokens WHERE token_hash = $1 RETURNING user_id', [hashCode(code)]);
  if (!rows[0]) throw fout(400, VERLOPEN);
}

// → { username, email, oud } (oud = het vorige adres, dat een melding krijgt)
async function bevestigEmail({ query, code, nowMs }) {
  const t = await leesCode(query, { code, kind: 'email', nowMs });
  const { rows } = await query('SELECT id FROM users WHERE email = $1 AND id <> $2', [t.email, t.user_id]);
  if (rows[0]) throw fout(409, 'Dit adres hoort al bij een ander account. Kies in Instellingen een ander adres.');
  await verbruikCode(query, code);
  await query('UPDATE users SET email = $1 WHERE id = $2', [t.email, t.user_id]);
  // Een herstellink die nog naar het oude adres ging, geldt niet meer.
  await query("DELETE FROM account_tokens WHERE user_id = $1 AND kind = 'herstel'", [t.user_id]);
  return { username: t.username, email: t.email, oud: t.oud };
}

// → { username, email, code } of null als geen account dit adres heeft bevestigd.
async function vraagHerstel({ query, email, nowMs }) {
  const adres = normEmail(email);
  if (!geldigEmail(adres)) return null;
  const { rows } = await query('SELECT id, username, email FROM users WHERE email = $1', [adres]);
  if (!rows[0]) return null;
  return { username: rows[0].username, email: adres, code: await maakCode(query, { userId: rows[0].id, kind: 'herstel', email: adres, nowMs }) };
}

// → { username, email }
async function herstelWachtwoord({ query, bcrypt, code, nieuw, nowMs }) {
  const t = await leesCode(query, { code, kind: 'herstel', nowMs });
  toetsNieuwWachtwoord(nieuw); // vóór het verbruiken: een te kort wachtwoord kost de link niet
  await verbruikCode(query, code);
  await zetWachtwoord({ query, bcrypt, userId: t.user_id, nieuw });
  return { username: t.username, email: t.email };
}

module.exports = {
  wijzigWachtwoord, wijzigGebruikersnaam, MAX_WACHTWOORD,
  leesEmail, vraagEmail, opnieuwEmail, bevestigEmail, vraagHerstel, leesCode, herstelWachtwoord,
};
