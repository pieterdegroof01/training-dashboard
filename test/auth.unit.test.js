'use strict';
// MU1: inloggen tegen de users-tabel, userId in het sessiecookie, poort voor
// andere gebruikers dan de eigenaar zolang MU2 niet live staat.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { newDb } = require('pg-mem');

const { createAuth } = require('../auth');
const { maakGebruiker } = require('../scripts/maak-gebruiker');
const { nepWachtwoord } = require('./nepwachtwoord');

const SECRET = nepWachtwoord('jwt');
const HASH_PIETER_DB = bcrypt.hashSync(nepWachtwoord('oud'), 4);
const HASH_PIETER_ENV = bcrypt.hashSync(nepWachtwoord('nieuw'), 4);
const HASH_ANNA = bcrypt.hashSync(nepWachtwoord('anna'), 4);

function setup({ multiUser = false, users } = {}) {
  const rows = users || [
    { id: 7, username: 'pieter', password_hash: HASH_PIETER_DB },
    { id: 9, username: 'anna', password_hash: HASH_ANNA },
  ];
  const calls = { byId: 0, byName: 0 };
  const auth = createAuth({
    findUserByUsername: async (u) => { calls.byName++; return rows.find(r => r.username === u) || null; },
    findUserById: async (id) => { calls.byId++; return rows.find(r => String(r.id) === String(id)) || null; },
    getDefaultUserId: async () => 7,
    envUsername: 'pieter',
    envPasswordHash: HASH_PIETER_ENV,
    jwtSecret: SECRET,
    multiUser,
    bcrypt,
    jwt,
  });
  return { auth, rows, calls };
}

describe('auth.checkLogin', () => {
  test('eigenaar logt in met het wachtwoord uit de database en houdt zijn id', async () => {
    const { auth } = setup();
    assert.deepEqual(await auth.checkLogin('pieter', nepWachtwoord('oud')), { ok: true, userId: 7, username: 'pieter', sessionVersion: 0 });
  });

  test('eigenaar logt ook in met AUTH_PASSWORD_HASH uit de omgeving, id uit de users-rij', async () => {
    const { auth } = setup();
    assert.deepEqual(await auth.checkLogin('pieter', nepWachtwoord('nieuw')), { ok: true, userId: 7, username: 'pieter', sessionVersion: 0 });
  });

  test('het omgevingswachtwoord geldt niet voor een andere gebruikersnaam', async () => {
    const { auth } = setup({ multiUser: true });
    assert.equal((await auth.checkLogin('anna', nepWachtwoord('nieuw'))).ok, false);
  });

  test('fout wachtwoord en onbekende gebruiker geven 401', async () => {
    const { auth } = setup();
    assert.deepEqual(await auth.checkLogin('pieter', 'fout'), { ok: false, status: 401 });
    assert.deepEqual(await auth.checkLogin('niemand', 'x'), { ok: false, status: 401 });
    assert.deepEqual(await auth.checkLogin('pieter', ''), { ok: false, status: 401 });
  });

  test('andere gebruiker wordt geweigerd zolang MULTI_USER_LOGIN uit staat', async () => {
    const { auth } = setup();
    const r = await auth.checkLogin('anna', nepWachtwoord('anna'));
    assert.equal(r.ok, false);
    assert.equal(r.status, 403);
  });

  test('andere gebruiker logt in met eigen id als MULTI_USER_LOGIN aan staat', async () => {
    const { auth } = setup({ multiUser: true });
    assert.deepEqual(await auth.checkLogin('anna', nepWachtwoord('anna')), { ok: true, userId: 9, username: 'anna', sessionVersion: 0 });
  });

  test('zonder database logt alleen de eigenaar in, zonder id', async () => {
    const auth = createAuth({
      findUserByUsername: async () => { throw new Error('geen db'); },
      findUserById: async () => null,
      getDefaultUserId: async () => null,
      envUsername: 'pieter', envPasswordHash: HASH_PIETER_ENV, jwtSecret: SECRET, bcrypt, jwt,
    });
    assert.deepEqual(await auth.checkLogin('pieter', nepWachtwoord('nieuw')), { ok: true, userId: null, username: 'pieter', sessionVersion: 0 });
    const token = auth.signSession({ userId: null, username: 'pieter' });
    assert.deepEqual(await auth.resolveToken(token), { userId: null, username: 'pieter' });
  });
});

describe('auth.resolveToken', () => {
  test('nieuw cookie draagt uid en levert userId op', async () => {
    const { auth } = setup();
    const token = auth.signSession({ userId: 7, username: 'pieter' });
    assert.equal(jwt.verify(token, SECRET).uid, 7);
    assert.deepEqual(await auth.resolveToken(token), { userId: 7, username: 'pieter' });
  });

  test('oud cookie met alleen username blijft geldig en krijgt het id uit de users-tabel', async () => {
    const { auth } = setup();
    const oud = jwt.sign({ username: 'pieter' }, SECRET, { expiresIn: '30d' });
    assert.deepEqual(await auth.resolveToken(oud), { userId: 7, username: 'pieter' });
  });

  test('cookie van een andere gebruiker is ongeldig zolang de poort dicht is', async () => {
    const { auth } = setup();
    const token = jwt.sign({ uid: 9, username: 'anna' }, SECRET);
    assert.equal(await auth.resolveToken(token), null);
    const { auth: open } = setup({ multiUser: true });
    assert.deepEqual(await open.resolveToken(token), { userId: 9, username: 'anna' });
  });

  test('uid en username die niet bij elkaar horen worden geweigerd', async () => {
    const { auth } = setup({ multiUser: true });
    assert.equal(await auth.resolveToken(jwt.sign({ uid: 9, username: 'pieter' }, SECRET)), null);
  });

  test('verwijderde gebruiker, verkeerde sleutel, verlopen of leeg cookie zijn ongeldig', async () => {
    const { auth } = setup({ multiUser: true });
    assert.equal(await auth.resolveToken(jwt.sign({ uid: 99, username: 'weg' }, SECRET)), null);
    assert.equal(await auth.resolveToken(jwt.sign({ uid: 7, username: 'pieter' }, 'ander')), null);
    assert.equal(await auth.resolveToken(jwt.sign({ uid: 7, username: 'pieter', exp: 1 }, SECRET)), null);
    assert.equal(await auth.resolveToken(undefined), null);
  });

  test('gebruikersopzoeking wordt kort gecachet', async () => {
    const { auth, calls } = setup();
    const token = auth.signSession({ userId: 7, username: 'pieter' });
    await auth.resolveToken(token);
    await auth.resolveToken(token);
    assert.equal(calls.byId, 1);
  });
});

describe('scripts/maak-gebruiker', () => {
  function memDb() {
    const mem = newDb();
    mem.public.none(`CREATE TABLE users (id BIGSERIAL PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT, session_version INTEGER NOT NULL DEFAULT 0)`);
    mem.public.none(`INSERT INTO users (username, password_hash) VALUES ('pieter', 'x')`);
    const { Pool } = mem.adapters.createPg();
    const pool = new Pool();
    return (text, params) => pool.query(text, params);
  }

  test('maakt een nieuwe gebruiker met bcrypt-hash; bestaand id blijft gelijk', async () => {
    const query = memDb();
    const r = await maakGebruiker(query, { username: 'anna', password: nepWachtwoord('lang1') });
    assert.equal(r.created, true);
    const { rows } = await query('SELECT id, username, password_hash FROM users ORDER BY id');
    assert.equal(rows.length, 2);
    assert.equal(Number(rows[0].id), 1);
    assert.equal(rows[0].username, 'pieter');
    assert.equal(rows[1].username, 'anna');
    assert.ok(bcrypt.compareSync(nepWachtwoord('lang1'), rows[1].password_hash));
  });

  test('weigert een bestaande naam zonder --reset-wachtwoord, en reset met de vlag', async () => {
    const query = memDb();
    await assert.rejects(maakGebruiker(query, { username: 'pieter', password: nepWachtwoord('lang1') }), /bestaat al/);
    const r = await maakGebruiker(query, { username: 'pieter', password: nepWachtwoord('lang2'), reset: true });
    assert.equal(r.created, false);
    const { rows } = await query("SELECT password_hash FROM users WHERE username = 'pieter'");
    assert.ok(bcrypt.compareSync(nepWachtwoord('lang2'), rows[0].password_hash));
  });

  test('weigert een kort wachtwoord en een ongeldige naam', async () => {
    const query = memDb();
    await assert.rejects(maakGebruiker(query, { username: 'anna', password: 'kort' }), /minstens/);
    await assert.rejects(maakGebruiker(query, { username: 'a b', password: nepWachtwoord('lang1') }), /Gebruikersnaam/);
  });
});
