#!/usr/bin/env node
'use strict';
// Maak een PeakForm-gebruiker aan in de users-tabel (MU1), of zet een nieuw
// wachtwoord voor een bestaande gebruiker.
//
// Gebruik (tegen de database van een Railway-omgeving):
//   railway run node scripts/maak-gebruiker.js <gebruikersnaam>
//   railway run node scripts/maak-gebruiker.js <gebruikersnaam> --reset-wachtwoord
// Het wachtwoord komt uit env PEAKFORM_WACHTWOORD of wordt gevraagd.
//
// Let op: zolang MU2 niet live staat kan een nieuwe gebruiker niet inloggen
// (de server weigert iedereen behalve de eigenaar zonder MULTI_USER_LOGIN=1).

const bcrypt = require('bcryptjs');

const MIN_WACHTWOORD = 10;
const USERNAME_RE = /^[A-Za-z0-9._@-]{3,60}$/;

async function maakGebruiker(query, { username, password, reset = false }) {
  const naam = String(username || '').trim();
  if (!USERNAME_RE.test(naam)) {
    throw new Error('Gebruikersnaam: 3 tot 60 tekens, alleen letters, cijfers, punt, @, streepje of underscore');
  }
  if (typeof password !== 'string' || password.length < MIN_WACHTWOORD) {
    throw new Error(`Wachtwoord moet minstens ${MIN_WACHTWOORD} tekens hebben`);
  }
  const hash = bcrypt.hashSync(password, 12);
  const { rows: bestaand } = await query('SELECT id, username FROM users WHERE lower(username) = lower($1) ORDER BY (username = $1) DESC', [naam]);
  if (bestaand[0]) {
    if (!reset) throw new Error(`Gebruiker ${naam} bestaat al (id ${bestaand[0].id}); gebruik --reset-wachtwoord`);
    await query('UPDATE users SET password_hash = $1, session_version = session_version + 1 WHERE id = $2', [hash, bestaand[0].id]);
    return { id: bestaand[0].id, username: bestaand[0].username, created: false };
  }
  if (reset) throw new Error(`Gebruiker ${naam} bestaat niet`);
  const { rows } = await query(
    'INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id',
    [naam, hash]
  );
  return { id: rows[0].id, username: naam, created: true };
}

function vraagWachtwoord(prompt) {
  return new Promise((resolve) => {
    const readline = require('readline');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.startsWith(prompt)) rl.output.write(prompt); };
    rl.question(prompt, (antwoord) => { rl.close(); process.stdout.write('\n'); resolve(antwoord); });
  });
}

async function main() {
  const args = process.argv.slice(2);
  const reset = args.includes('--reset-wachtwoord');
  const username = args.find(a => !a.startsWith('--'));
  if (!username) {
    console.error('Gebruik: node scripts/maak-gebruiker.js <gebruikersnaam> [--reset-wachtwoord]');
    process.exit(2);
  }
  require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL ontbreekt; draai via `railway run` of zet hem in .env');
    process.exit(2);
  }
  const db = require('../db');
  let password = process.env.PEAKFORM_WACHTWOORD;
  if (!password) {
    password = await vraagWachtwoord('Wachtwoord: ');
    const herhaal = await vraagWachtwoord('Nogmaals: ');
    if (password !== herhaal) { console.error('Wachtwoorden verschillen'); process.exit(1); }
  }
  try {
    const r = await maakGebruiker(db.query, { username, password, reset });
    console.log(r.created
      ? `Gebruiker ${r.username} aangemaakt met id ${r.id}`
      : `Wachtwoord van ${r.username} (id ${r.id}) vervangen`);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  } finally {
    await db.pool?.end();
  }
}

if (require.main === module) main();

module.exports = { maakGebruiker, USERNAME_RE, MIN_WACHTWOORD };
