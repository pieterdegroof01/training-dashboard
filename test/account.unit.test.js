'use strict';
// MU5: eigen wachtwoord en gebruikersnaam wijzigen (account.js), met de echte
// auth.checkLogin en een pg-mem users-tabel.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { newDb } = require('pg-mem');

const { createAuth } = require('../auth');
const { ACCOUNT_RECOVERY_SQL } = require('../db');
const { wijzigWachtwoord, wijzigGebruikersnaam } = require('../account');
const { nepWachtwoord } = require('./nepwachtwoord');

async function setup() {
  const mem = newDb();
  mem.public.none(`CREATE TABLE users (id BIGSERIAL PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT)`);
  mem.public.none(ACCOUNT_RECOVERY_SQL);
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  const query = (text, params) => pool.query(text, params);
  await query('INSERT INTO users (username, password_hash) VALUES ($1, $2), ($3, $4)', [
    'pieter', bcrypt.hashSync(nepWachtwoord('pieter-oud'), 4), 'test', bcrypt.hashSync(nepWachtwoord('tijdelijk'), 4),
  ]);
  const auth = createAuth({
    findUserByUsername: async (u) => (await query('SELECT id, username, password_hash FROM users WHERE username = $1', [u])).rows[0] || null,
    findUserById: async (id) => (await query('SELECT id, username FROM users WHERE id = $1', [id])).rows[0] || null,
    getDefaultUserId: async () => 1,
    envUsername: 'pieter',
    envPasswordHash: bcrypt.hashSync(nepWachtwoord('pieter-env'), 4),
    jwtSecret: 's',
    multiUser: true,
    bcrypt,
    jwt,
  });
  return { query, auth };
}

describe('wijzigWachtwoord', () => {
  test('wijzigt met juist huidig wachtwoord; oud werkt niet meer, nieuw wel', async () => {
    const { query, auth } = await setup();
    await wijzigWachtwoord({ query, auth, bcrypt, userId: 2, username: 'test', huidig: nepWachtwoord('tijdelijk'), nieuw: nepWachtwoord('eigen') });
    assert.equal((await auth.checkLogin('test', nepWachtwoord('tijdelijk'))).ok, false);
    const r = await auth.checkLogin('test', nepWachtwoord('eigen'));
    assert.equal(r.ok, true);
    assert.equal(String(r.userId), '2');
    assert.equal((await auth.checkLogin('pieter', nepWachtwoord('pieter-oud'))).ok, true, 'ander account onaangeroerd');
  });

  test('fout huidig wachtwoord: 403 en niets gewijzigd', async () => {
    const { query, auth } = await setup();
    await assert.rejects(
      wijzigWachtwoord({ query, auth, bcrypt, userId: 2, username: 'test', huidig: 'fout', nieuw: nepWachtwoord('eigen') }),
      e => e.status === 403
    );
    assert.equal((await auth.checkLogin('test', nepWachtwoord('tijdelijk'))).ok, true);
  });

  test('wachtwoord van een ander account geeft geen toegang tot dit account', async () => {
    const { query, auth } = await setup();
    // sessie van test, maar met Pieters naam/wachtwoord geprobeerd: userId klopt niet
    await assert.rejects(
      wijzigWachtwoord({ query, auth, bcrypt, userId: 2, username: 'pieter', huidig: nepWachtwoord('pieter-oud'), nieuw: nepWachtwoord('eigen') }),
      e => e.status === 403
    );
  });

  test('te kort of gelijk aan huidig: 400', async () => {
    const { query, auth } = await setup();
    await assert.rejects(wijzigWachtwoord({ query, auth, bcrypt, userId: 2, username: 'test', huidig: nepWachtwoord('tijdelijk'), nieuw: 'kort' }), e => e.status === 400);
    await assert.rejects(wijzigWachtwoord({ query, auth, bcrypt, userId: 2, username: 'test', huidig: nepWachtwoord('tijdelijk'), nieuw: nepWachtwoord('tijdelijk') }), e => e.status === 400);
  });

  test('eigenaar: nieuw wachtwoord werkt, env-wachtwoord blijft werken', async () => {
    const { query, auth } = await setup();
    await wijzigWachtwoord({ query, auth, bcrypt, userId: 1, username: 'pieter', huidig: nepWachtwoord('pieter-env'), nieuw: nepWachtwoord('pieter-nieuw') });
    assert.equal((await auth.checkLogin('pieter', nepWachtwoord('pieter-nieuw'))).ok, true);
    assert.equal((await auth.checkLogin('pieter', nepWachtwoord('pieter-env'))).ok, true);
  });
});

describe('wijzigGebruikersnaam', () => {
  test('wijzigt naam; inloggen met nieuwe naam werkt, oude niet', async () => {
    const { query, auth } = await setup();
    const r = await wijzigGebruikersnaam({ query, auth, userId: 2, username: 'test', isOwner: false, wachtwoord: nepWachtwoord('tijdelijk'), nieuw: ' anna ' });
    assert.equal(r.username, 'anna');
    assert.equal((await auth.checkLogin('anna', nepWachtwoord('tijdelijk'))).ok, true);
    assert.equal((await auth.checkLogin('test', nepWachtwoord('tijdelijk'))).ok, false);
  });

  test('eigenaar mag niet, bezette naam (ook andere hoofdletters) 409, ongeldige naam 400, fout wachtwoord 403', async () => {
    const { query, auth } = await setup();
    await assert.rejects(wijzigGebruikersnaam({ query, auth, userId: 1, username: 'pieter', isOwner: true, wachtwoord: nepWachtwoord('pieter-oud'), nieuw: 'piet' }), e => e.status === 400);
    await assert.rejects(wijzigGebruikersnaam({ query, auth, userId: 2, username: 'test', isOwner: false, wachtwoord: nepWachtwoord('tijdelijk'), nieuw: 'Pieter' }), e => e.status === 409);
    await assert.rejects(wijzigGebruikersnaam({ query, auth, userId: 2, username: 'test', isOwner: false, wachtwoord: nepWachtwoord('tijdelijk'), nieuw: 'a b' }), e => e.status === 400);
    await assert.rejects(wijzigGebruikersnaam({ query, auth, userId: 2, username: 'test', isOwner: false, wachtwoord: 'fout', nieuw: 'anna' }), e => e.status === 403);
    const { rows } = await query('SELECT username FROM users ORDER BY id');
    assert.deepEqual(rows.map(r => r.username), ['pieter', 'test']);
  });
});
