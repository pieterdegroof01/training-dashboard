'use strict';
// MU5: eigen wachtwoord en gebruikersnaam wijzigen (account.js), met de echte
// auth.checkLogin en een pg-mem users-tabel.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { newDb } = require('pg-mem');

const { createAuth } = require('../auth');
const { wijzigWachtwoord, wijzigGebruikersnaam } = require('../account');

async function setup() {
  const mem = newDb();
  mem.public.none(`CREATE TABLE users (id BIGSERIAL PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT)`);
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  const query = (text, params) => pool.query(text, params);
  await query('INSERT INTO users (username, password_hash) VALUES ($1, $2), ($3, $4)', [
    'pieter', bcrypt.hashSync('pieter-oud-ww', 4), 'test', bcrypt.hashSync('tijdelijk-ww-1', 4),
  ]);
  const auth = createAuth({
    findUserByUsername: async (u) => (await query('SELECT id, username, password_hash FROM users WHERE username = $1', [u])).rows[0] || null,
    findUserById: async (id) => (await query('SELECT id, username FROM users WHERE id = $1', [id])).rows[0] || null,
    getDefaultUserId: async () => 1,
    envUsername: 'pieter',
    envPasswordHash: bcrypt.hashSync('pieter-env-ww', 4),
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
    await wijzigWachtwoord({ query, auth, bcrypt, userId: 2, username: 'test', huidig: 'tijdelijk-ww-1', nieuw: 'haar-eigen-ww' });
    assert.equal((await auth.checkLogin('test', 'tijdelijk-ww-1')).ok, false);
    const r = await auth.checkLogin('test', 'haar-eigen-ww');
    assert.equal(r.ok, true);
    assert.equal(String(r.userId), '2');
    assert.equal((await auth.checkLogin('pieter', 'pieter-oud-ww')).ok, true, 'ander account onaangeroerd');
  });

  test('fout huidig wachtwoord: 403 en niets gewijzigd', async () => {
    const { query, auth } = await setup();
    await assert.rejects(
      wijzigWachtwoord({ query, auth, bcrypt, userId: 2, username: 'test', huidig: 'fout', nieuw: 'haar-eigen-ww' }),
      e => e.status === 403
    );
    assert.equal((await auth.checkLogin('test', 'tijdelijk-ww-1')).ok, true);
  });

  test('wachtwoord van een ander account geeft geen toegang tot dit account', async () => {
    const { query, auth } = await setup();
    // sessie van test, maar met Pieters naam/wachtwoord geprobeerd: userId klopt niet
    await assert.rejects(
      wijzigWachtwoord({ query, auth, bcrypt, userId: 2, username: 'pieter', huidig: 'pieter-oud-ww', nieuw: 'haar-eigen-ww' }),
      e => e.status === 403
    );
  });

  test('te kort of gelijk aan huidig: 400', async () => {
    const { query, auth } = await setup();
    await assert.rejects(wijzigWachtwoord({ query, auth, bcrypt, userId: 2, username: 'test', huidig: 'tijdelijk-ww-1', nieuw: 'kort' }), e => e.status === 400);
    await assert.rejects(wijzigWachtwoord({ query, auth, bcrypt, userId: 2, username: 'test', huidig: 'tijdelijk-ww-1', nieuw: 'tijdelijk-ww-1' }), e => e.status === 400);
  });

  test('eigenaar: nieuw wachtwoord werkt, env-wachtwoord blijft werken', async () => {
    const { query, auth } = await setup();
    await wijzigWachtwoord({ query, auth, bcrypt, userId: 1, username: 'pieter', huidig: 'pieter-env-ww', nieuw: 'pieter-nieuw-ww' });
    assert.equal((await auth.checkLogin('pieter', 'pieter-nieuw-ww')).ok, true);
    assert.equal((await auth.checkLogin('pieter', 'pieter-env-ww')).ok, true);
  });
});

describe('wijzigGebruikersnaam', () => {
  test('wijzigt naam; inloggen met nieuwe naam werkt, oude niet', async () => {
    const { query, auth } = await setup();
    const r = await wijzigGebruikersnaam({ query, auth, userId: 2, username: 'test', isOwner: false, wachtwoord: 'tijdelijk-ww-1', nieuw: ' anna ' });
    assert.equal(r.username, 'anna');
    assert.equal((await auth.checkLogin('anna', 'tijdelijk-ww-1')).ok, true);
    assert.equal((await auth.checkLogin('test', 'tijdelijk-ww-1')).ok, false);
  });

  test('eigenaar mag niet, bezette naam (ook andere hoofdletters) 409, ongeldige naam 400, fout wachtwoord 403', async () => {
    const { query, auth } = await setup();
    await assert.rejects(wijzigGebruikersnaam({ query, auth, userId: 1, username: 'pieter', isOwner: true, wachtwoord: 'pieter-oud-ww', nieuw: 'piet' }), e => e.status === 400);
    await assert.rejects(wijzigGebruikersnaam({ query, auth, userId: 2, username: 'test', isOwner: false, wachtwoord: 'tijdelijk-ww-1', nieuw: 'Pieter' }), e => e.status === 409);
    await assert.rejects(wijzigGebruikersnaam({ query, auth, userId: 2, username: 'test', isOwner: false, wachtwoord: 'tijdelijk-ww-1', nieuw: 'a b' }), e => e.status === 400);
    await assert.rejects(wijzigGebruikersnaam({ query, auth, userId: 2, username: 'test', isOwner: false, wachtwoord: 'fout', nieuw: 'anna' }), e => e.status === 403);
    const { rows } = await query('SELECT username FROM users ORDER BY id');
    assert.deepEqual(rows.map(r => r.username), ['pieter', 'test']);
  });
});
