'use strict';
// MU3: versleuteling, OAuth-state en de volgorde van koppelingen per gebruiker.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const integrations = require('../integrations');
const { createUserIntegrations } = require('../userIntegrations');

const KEY = Buffer.alloc(32, 7);

describe('integrations.js', () => {
  test('versleutelen en ontsleutelen, gebonden aan gebruiker en bron', () => {
    const blob = integrations.encrypt('geheim-123', KEY, 5, 'hevy');
    assert.ok(blob.startsWith('v1:') && !blob.includes('geheim'));
    assert.equal(integrations.decrypt(blob, KEY, 5, 'hevy'), 'geheim-123');
    assert.throws(() => integrations.decrypt(blob, KEY, 6, 'hevy'));
    assert.throws(() => integrations.decrypt(blob, KEY, 5, 'kookboek'));
    assert.throws(() => integrations.decrypt(blob, Buffer.alloc(32, 8), 5, 'hevy'));
  });

  test('INTEGRATIONS_KEY: hex of base64, precies 32 bytes', () => {
    assert.equal(integrations.keyFromEnv({}), null);
    assert.equal(integrations.keyFromEnv({ INTEGRATIONS_KEY: 'ab'.repeat(32) }).length, 32);
    assert.equal(integrations.keyFromEnv({ INTEGRATIONS_KEY: KEY.toString('base64') }).length, 32);
    assert.throws(() => integrations.keyFromEnv({ INTEGRATIONS_KEY: 'kort' }));
  });

  test('OAuth-state: alleen geldig voor dezelfde gebruiker, binnen 15 minuten', () => {
    const now = 1_700_000_000_000;
    const st = integrations.signState(42, 's', now);
    assert.equal(integrations.verifyState(st, 's', now + 1000), '42');
    assert.equal(integrations.verifyState(st, 'ander', now), null);
    assert.equal(integrations.verifyState(st, 's', now + integrations.STATE_TTL_MS + 1), null);
    assert.equal(integrations.verifyState(st.replace(/^42\./, '43.'), 's', now), null);
  });

  test('Strava-scope moet activiteiten bevatten', () => {
    assert.ok(integrations.stravaScopeOk('read,activity:read_all'));
    assert.ok(!integrations.stravaScopeOk('read'));
  });
});

function fakeDb(rows = []) {
  const db = {
    rows,
    legacy: null,
    async getUserIntegration(u, p) { return rows.find(r => String(r.user_id) === String(u) && r.provider === p) || null; },
    async listUserIntegrations(u) { return rows.filter(r => String(r.user_id) === String(u)).map(r => ({ ...r, has_secret: !!r.secret_enc })); },
    async saveUserIntegration(u, p, { secretEnc, meta }) {
      let r = rows.find(x => String(x.user_id) === String(u) && x.provider === p);
      if (!r) { r = { user_id: u, provider: p, secret_enc: null, meta: {} }; rows.push(r); }
      if (secretEnc !== undefined) r.secret_enc = secretEnc;
      r.meta = { ...r.meta, ...(meta || {}) };
    },
    async deleteUserIntegration(u, p) { const i = rows.findIndex(r => String(r.user_id) === String(u) && r.provider === p); if (i >= 0) rows.splice(i, 1); return i >= 0; },
    async findUserIdByStravaAthlete(a) { return rows.find(r => r.provider === 'strava' && r.meta?.athleteId === String(a))?.user_id ?? null; },
    async listUserIdsWithIntegration(p) { return rows.filter(r => r.provider === p && r.secret_enc).map(r => r.user_id); },
    async getIntegrationToken() { return db.legacy; },
    async saveIntegrationToken(_p, t) { db.legacy = t; },
  };
  return db;
}

function service(db, env, extra = {}) {
  return createUserIntegrations({
    db, env,
    isOwnerId: async (id) => String(id) === '1',
    getOwnerId: async () => 1,
    post: extra.post || (async () => { throw new Error('geen netwerk'); }),
    get: extra.get || (async () => { throw new Error('geen netwerk'); }),
    createGarminClient: (k) => ({ key: k }),
    stravaApiBase: 'https://strava.test/api/v3',
    warn: () => {},
  });
}

describe('userIntegrations.js', () => {
  const env = { INTEGRATIONS_KEY: KEY.toString('hex'), HEVY_API_KEY: 'hevy-pieter', STRAVA_REFRESH_TOKEN: 'rt-pieter' };

  test('eigen sleutel gaat voor, alleen de eigenaar valt terug op env', async () => {
    const svc = service(fakeDb(), env);
    assert.deepEqual(await svc.resolve(1, 'hevy'), { secret: 'hevy-pieter', bron: 'server' });
    assert.equal(await svc.resolve(2, 'hevy'), null);
    await svc.saveKey(2, 'hevy', 'hevy-zij');
    assert.deepEqual(await svc.resolve(2, 'hevy'), { secret: 'hevy-zij', bron: 'eigen' });
    assert.equal(await svc.stravaBron(2), null);
    assert.equal(await svc.stravaBron(1), 'server');
    await assert.rejects(svc.getStravaToken(2), /Geen Strava refresh token/);
  });

  test('zonder INTEGRATIONS_KEY: opslaan weigert, eigenaar werkt door op env', async () => {
    const svc = service(fakeDb(), { HEVY_API_KEY: 'hevy-pieter' });
    await assert.rejects(svc.saveKey(2, 'hevy', 'x'.repeat(10)), /INTEGRATIONS_KEY/);
    assert.equal(await svc.secret(1, 'hevy'), 'hevy-pieter');
  });

  test('webhook: onbekende atleet nergens neergezet, eigenaar één keer via /athlete herkend', async () => {
    const db = fakeDb();
    let athleteCalls = 0;
    const svc = service(db, env, {
      post: async () => ({ data: { access_token: 'at', expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'rt-pieter' } }),
      get: async () => { athleteCalls++; return { data: { id: 111, firstname: 'P' } }; },
    });
    assert.equal(await svc.resolveWebhookUser(999), null); // atleet van iemand anders
    assert.equal(String(await svc.resolveWebhookUser(111)), '1'); // nu via meta
    assert.equal(athleteCalls, 1);
    assert.equal(db.rows.find(r => r.provider === 'strava').meta.athleteId, '111');
  });

  test('Strava koppelen: atleet al bij een ander → geweigerd', async () => {
    const db = fakeDb([{ user_id: 1, provider: 'strava', secret_enc: null, meta: { athleteId: '111' } }]);
    const svc = service(db, env, {
      post: async () => ({ data: { access_token: 'at', expires_at: 0, refresh_token: 'rt', athlete: { id: 111 } } }),
    });
    await assert.rejects(svc.connectStrava(2, 'code', 'read,activity:read_all'), e => e.code === 'al_gekoppeld');
  });

  test('Strava koppelen: token versleuteld, atleet in meta', async () => {
    const db = fakeDb();
    const svc = service(db, env, {
      post: async () => ({ data: { access_token: 'at', expires_at: 9e9, refresh_token: 'rt-zij', athlete: { id: 222, firstname: 'Z' } } }),
    });
    const r = await svc.connectStrava(2, 'code', 'read,activity:read_all');
    assert.equal(r.athleteId, '222');
    const row = db.rows.find(x => x.user_id === 2);
    assert.ok(!row.secret_enc.includes('rt-zij'));
    assert.equal(await svc.getStravaToken(2), 'at');
    assert.equal(await svc.stravaBron(2), 'eigen');
  });

  test('intrekking telt alleen als Strava het token zelf afwijst', async () => {
    const httpError = status => Object.assign(new Error('HTTP ' + status), { response: { status } });
    const token = async () => ({ data: { access_token: 'at', expires_at: 9e9, refresh_token: 'rt', athlete: { id: 222 } } });
    const revoked = async (get) => {
      const svc = service(fakeDb(), env, { post: token, get });
      await svc.connectStrava(2, 'code', 'read,activity:read_all');
      return svc.stravaRevoked(2);
    };
    assert.equal(await revoked(async () => ({ data: { id: 222 } })), false, 'vervalste melding: token werkt nog');
    assert.equal(await revoked(async () => { throw httpError(401); }), true);
    assert.equal(await revoked(async () => { throw httpError(429); }), false);
    assert.equal(await revoked(async () => { throw new Error('timeout'); }), false);
  });
});
