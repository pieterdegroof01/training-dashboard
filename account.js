'use strict';
// Eigen account (MU5): wachtwoord en gebruikersnaam wijzigen vanuit
// Instellingen. Beide vragen het huidige wachtwoord; de controle loopt via
// auth.checkLogin, zodat dezelfde regels gelden als bij inloggen.
//
// De eigenaar kan zijn gebruikersnaam hier niet wijzigen: hij wordt herkend aan
// AUTH_USERNAME in de omgeving (db.getDefaultUser). Zijn wachtwoord wel; het
// wachtwoord uit AUTH_PASSWORD_HASH blijft daarnaast werken zolang die env-var
// staat (auth.js).

const { USERNAME_RE, MIN_WACHTWOORD } = require('./scripts/maak-gebruiker');

const MAX_WACHTWOORD = 200;

function fout(status, error) {
  const err = new Error(error);
  err.status = status;
  return err;
}

async function controleerHuidig(auth, { userId, username, wachtwoord }) {
  if (typeof wachtwoord !== 'string' || !wachtwoord) throw fout(400, 'Vul je huidige wachtwoord in');
  const r = await auth.checkLogin(username, wachtwoord);
  if (!r.ok || String(r.userId) !== String(userId)) throw fout(403, 'Huidig wachtwoord klopt niet');
}

async function wijzigWachtwoord({ query, auth, bcrypt, userId, username, huidig, nieuw }) {
  if (userId == null) throw fout(400, 'Geen account in de database');
  await controleerHuidig(auth, { userId, username, wachtwoord: huidig });
  if (typeof nieuw !== 'string' || nieuw.length < MIN_WACHTWOORD) {
    throw fout(400, `Nieuw wachtwoord moet minstens ${MIN_WACHTWOORD} tekens hebben`);
  }
  if (nieuw.length > MAX_WACHTWOORD) throw fout(400, `Nieuw wachtwoord mag hooguit ${MAX_WACHTWOORD} tekens hebben`);
  if (nieuw === huidig) throw fout(400, 'Nieuw wachtwoord is gelijk aan het huidige');
  const hash = await bcrypt.hash(nieuw, 12);
  await query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, userId]);
  return { ok: true };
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
  await query('UPDATE users SET username = $1 WHERE id = $2', [naam, userId]);
  return { ok: true, username: naam };
}

module.exports = { wijzigWachtwoord, wijzigGebruikersnaam, MAX_WACHTWOORD };
