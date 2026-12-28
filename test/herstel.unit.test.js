'use strict';
// INL1: inloggegevens herstellen per e-mail. Draait de echte server.js in een
// kindproces met pg-mem; mails aan Resend worden opgevangen in plaats van verstuurd.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { fork } = require('child_process');
const bcrypt = require('bcryptjs');
const { nepWachtwoord } = require('./nepwachtwoord');
const { createLimiter } = require('../rateLimit');
const mailer = require('../mailer');

const ROOT = path.join(__dirname, '..');
const W = { oud: nepWachtwoord('oud'), nieuw: nepWachtwoord('nieuw'), derde: nepWachtwoord('derde'), eigenaar: nepWachtwoord('eigenaar') };

const BOOT = `
  const real = require(process.env.TEST_ROOT + '/db');
  const mem = require('pg-mem').newDb();
  mem.public.none("CREATE TABLE users (id BIGSERIAL PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT, settings JSONB NOT NULL DEFAULT '{}')");
  mem.public.none(real.ACCOUNT_RECOVERY_SQL);
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  const query = (t, p) => pool.query(t, p);
  const byId = async id => (await query('SELECT * FROM users WHERE id = $1', [id])).rows[0];
  require.cache[require.resolve(process.env.TEST_ROOT + '/db')].exports = { ...real, pool, query,
    initSchema: async () => {}, getUserById: byId, getDefaultUser: () => byId(1), resetUserCache() {} };
  const axios = require('axios'), post = axios.post;
  axios.post = async (url, body, opts) => {
    if (!url.startsWith('https://api.resend.com/')) return post(url, body, opts);
    process.send({ mail: { ...body, auth: opts.headers.Authorization } });
    return { data: { id: 'x' } };
  };
  process.on('message', async m => {
    try { process.send({ id: m.id, rows: (await query(m.sql, m.params)).rows }); } catch (e) { process.send({ id: m.id, error: e.message }); }
  });
  query("INSERT INTO users (username, password_hash) VALUES ('eigenaar', $1), ('Robin', $2)", [process.env.HASH_A, process.env.HASH_B]).then(() => require(process.env.TEST_ROOT + '/server.js'));
`;

async function startServer(env = {}) {
  const port = await new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
  const base = `http://localhost:${port}`;
  const mails = [];
  const wacht = new Map();
  let log = '', n = 0;
  const boot = path.join(require('os').tmpdir(), `inl1-boot-${process.pid}-${port}.js`);
  fs.writeFileSync(boot, BOOT);
  const child = fork(boot, [], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: { PATH: process.env.PATH, NODE_PATH: path.join(ROOT, 'node_modules'), TEST_ROOT: ROOT, PORT: String(port), DATA_PATH: path.join(require('os').tmpdir(), 'inl1-geen.json'),
      JWT_SECRET: 'inl1-test', AUTH_USERNAME: 'eigenaar', AUTH_PASSWORD_HASH: bcrypt.hashSync(W.eigenaar, 4), MULTI_USER_LOGIN: '1',
      HASH_A: bcrypt.hashSync(W.eigenaar, 4), HASH_B: bcrypt.hashSync(W.oud, 4), ...env },
  });
  child.stdout.on('data', d => { log += d; });
  child.stderr.on('data', d => { log += d; });
  child.on('message', m => { if (m.mail) mails.push(m.mail); else { wacht.get(m.id)(m); wacht.delete(m.id); } });
  for (let i = 0; ; i++) {
    try { await fetch(base + '/welkom'); break; } catch { if (i > 150) throw new Error('server startte niet:\n' + log); await new Promise(r => setTimeout(r, 100)); }
  }
  let ip = 0;
  const srv = {
    mails, log: () => log,
    stop: () => { child.kill(); fs.rmSync(boot, { force: true }); },
    sql: (sql, params = []) => new Promise((res, rej) => { const id = ++n; wacht.set(id, m => (m.error ? rej(new Error(m.error)) : res(m.rows))); child.send({ id, sql, params }); }),
    // Elk verzoek komt standaard van een ander adres, zodat limieten alleen tellen waar de test dat wil.
    async req(method, url, { cookie = '', body, from } = {}) {
      const r = await fetch(base + url, { method, redirect: 'manual', headers: { cookie, 'x-real-ip': from || `10.0.0.${++ip}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const text = await r.text();
      let data; try { data = JSON.parse(text); } catch { data = null; }
      return { status: r.status, data, text, headers: r.headers, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
    },
    login: (username, password, from) => srv.req('POST', '/api/login', { body: { username, password }, from }),
    async mail(count) { for (let i = 0; i < 50 && mails.length < count; i++) await new Promise(r => setTimeout(r, 20)); assert.equal(mails.length, count); return mails[count - 1]; },
  };
  return srv;
}
const codeUit = mail => mail.text.match(/#([\w-]{43})/)[1];

describe('INL1 herstel per e-mail, langs de echte routes', () => {
  let s, robin, tablet;
  before(async () => { s = await startServer({ RESEND_API_KEY: 'nep' }); });
  after(() => s?.stop());

  test('gebruikersnaam is niet hoofdlettergevoelig; de sessie krijgt de echte naam', async () => {
    const r = await s.login('rObIn', W.oud);
    assert.equal(r.status, 200);
    robin = r.cookie;
    tablet = (await s.login('robin', W.oud)).cookie;
    assert.equal((await s.req('GET', '/api/account', { cookie: robin })).data.username, 'Robin');
    assert.equal((await s.login('EIGENAAR', W.eigenaar)).status, 200);
    assert.equal((await s.login('robin', W.eigenaar)).status, 401, 'env-wachtwoord alleen voor de eigenaar');
  });

  test('adres opslaan vraagt het wachtwoord en telt pas na bevestigen', async () => {
    const put = (email, wachtwoord) => s.req('PUT', '/api/account/email', { cookie: robin, body: { email, wachtwoord } });
    assert.equal((await put('robin@example.com', 'fout')).status, 403);
    assert.equal((await put('geen adres', W.oud)).status, 400);
    assert.equal(s.mails.length, 0);
    const r = await put(' Robin@Example.com ', W.oud);
    assert.deepEqual(r.data, { ok: true, emailWacht: 'robin@example.com', mail: 'verstuurd' });
    const mail = await s.mail(1);
    assert.deepEqual(mail.to, ['robin@example.com']);
    assert.match(mail.text, /https:\/\/peakform\.me\/email-bevestigen#/);
    assert.doesNotMatch(mail.text, /Robin/, 'geen naam: het adres kan een tikfout zijn');

    // Nog niet bevestigd: geen herstel mogelijk.
    assert.deepEqual((await s.req('POST', '/api/inlog-vergeten', { body: { email: 'robin@example.com' } })).data, { ok: true });
    let acc = (await s.req('GET', '/api/account', { cookie: robin })).data;
    assert.deepEqual([acc.email, acc.emailWacht, acc.mailAan], [null, 'robin@example.com', true]);

    // Opnieuw sturen maakt de eerste link ongeldig.
    assert.equal((await s.req('POST', '/api/account/email/opnieuw', { cookie: robin })).data.mail, 'verstuurd');
    const tweede = await s.mail(2);
    assert.equal((await s.req('POST', '/api/email-bevestigen', { body: { code: codeUit(mail) } })).status, 400);
    assert.equal((await s.req('POST', '/api/email-bevestigen', { body: { code: codeUit(tweede) } })).status, 200);
    assert.equal((await s.req('POST', '/api/email-bevestigen', { body: { code: codeUit(tweede) } })).status, 400, 'eenmalig');
    acc = (await s.req('GET', '/api/account', { cookie: robin })).data;
    assert.deepEqual([acc.email, acc.emailWacht], ['robin@example.com', null]);
  });

  test('een adres van een ander account wordt pas bij het bevestigen geweigerd', async () => {
    const eig = (await s.login('eigenaar', W.eigenaar)).cookie;
    const r = await s.req('PUT', '/api/account/email', { cookie: eig, body: { email: 'robin@example.com', wachtwoord: W.eigenaar } });
    assert.equal(r.data.mail, 'verstuurd');
    assert.equal((await s.req('POST', '/api/email-bevestigen', { body: { code: codeUit(await s.mail(3)) } })).status, 409);
  });

  test('zelfde antwoord voor bekend, onbekend en ongeldig adres', async () => {
    const uit = [];
    for (const email of ['robin@example.com', 'niemand@example.com', 'onzin', { a: 1 }]) {
      const r = await s.req('POST', '/api/inlog-vergeten', { body: { email } });
      uit.push([r.status, r.text]);
    }
    assert.ok(uit.every(u => u[0] === 200 && u[1] === uit[0][1]));
    const mail = await s.mail(4);
    assert.deepEqual(mail.to, ['robin@example.com']);
    assert.match(mail.text, /Je gebruikersnaam is Robin\./);
  });

  test('herstellink: gehasht opgeslagen, bekijken verbruikt niets, eenmalig, sessies vervallen', async () => {
    const code = codeUit(s.mails[3]);
    const rijen = JSON.stringify(await s.sql('SELECT * FROM account_tokens'));
    assert.ok(!rijen.includes(code));
    for (let i = 0; i < 2; i++) assert.deepEqual((await s.req('POST', '/api/herstel/controle', { body: { code } })).data, { username: 'Robin' });
    assert.equal((await s.req('POST', '/api/email-bevestigen', { body: { code } })).status, 400, 'andere soort code');
    assert.equal((await s.req('POST', '/api/herstel', { body: { code, nieuw: 'kort' } })).status, 400);
    const beide = await Promise.all([1, 2].map(() => s.req('POST', '/api/herstel', { body: { code, nieuw: W.nieuw } })));
    assert.deepEqual(beide.map(r => r.status).sort(), [200, 400]);
    assert.ok(beide.every(r => !r.cookie), 'geen automatische login');
    assert.match((await s.mail(5)).subject, /gewijzigd/);
    for (const cookie of [robin, tablet]) assert.equal((await s.req('GET', '/api/account', { cookie })).status, 401);
    assert.equal((await s.login('robin', W.oud)).status, 401);
    robin = (await s.login('robin', W.nieuw)).cookie;
    assert.equal((await s.req('GET', '/api/account', { cookie: robin })).status, 200);
  });

  test('een verlopen link werkt niet', async () => {
    await s.req('POST', '/api/inlog-vergeten', { body: { email: 'robin@example.com' } });
    const code = codeUit(await s.mail(6));
    await s.sql("UPDATE account_tokens SET expires_at = $1 WHERE kind = 'herstel'", [new Date(Date.now() - 1000)]);
    assert.equal((await s.req('POST', '/api/herstel', { body: { code, nieuw: W.derde } })).status, 400);
    assert.equal((await s.req('POST', '/api/herstel', { body: {} })).status, 400);
  });

  test('limiet per adres: na drie aanvragen in een uur gaat er geen mail meer uit', async () => {
    for (let i = 0; i < 3; i++) assert.equal((await s.req('POST', '/api/inlog-vergeten', { body: { email: 'robin@example.com' } })).status, 200);
    await new Promise(r => setTimeout(r, 200));
    assert.equal(s.mails.length, 6);
  });

  test('wachtwoord wijzigen in Instellingen houdt dit apparaat ingelogd en andere niet', async () => {
    const ander = (await s.login('robin', W.nieuw)).cookie;
    const r = await s.req('PUT', '/api/account/wachtwoord', { cookie: robin, body: { huidig: W.nieuw, nieuw: W.derde } });
    assert.equal(r.status, 200);
    assert.equal((await s.req('GET', '/api/account', { cookie: r.cookie })).status, 200);
    assert.equal((await s.req('GET', '/api/account', { cookie: ander })).status, 401);
    const naam = await s.req('PUT', '/api/account/gebruikersnaam', { cookie: r.cookie, body: { wachtwoord: W.derde, nieuw: 'robin2' } });
    assert.equal((await s.req('GET', '/api/account', { cookie: naam.cookie })).data.username, 'robin2');
    robin = naam.cookie;
  });

  test('nieuw adres: het oude krijgt een melding; na vijf keer in een uur is het even op', async () => {
    const put = email => s.req('PUT', '/api/account/email', { cookie: robin, body: { email, wachtwoord: W.derde } });
    await put('nieuw@example.com');
    await s.req('POST', '/api/email-bevestigen', { body: { code: codeUit(await s.mail(7)) } });
    assert.deepEqual((await s.mail(8)).to, ['robin@example.com']);
    // De limiet per account (vijf per uur) is hier bereikt.
    assert.equal((await put('')).status, 429);
  });

  test('inloglimiet: tien missers blokkeren deze naam vanaf dit adres, ook gelijktijdig', async () => {
    const r = await Promise.all(Array.from({ length: 14 }, () => s.login('robin2', 'fout', '9.9.9.9')));
    assert.equal(r.filter(x => x.status === 401).length, 10);
    const dicht = await s.login('robin2', W.derde, '9.9.9.9');
    assert.equal(dicht.status, 429);
    assert.match(dicht.data.error, /kwartier/);
    assert.equal((await s.login('robin2', W.derde, '8.8.8.8')).status, 200, 'vanaf een ander adres kan zij er gewoon in');
  });

  test('paginas zijn open, worden niet bewaard en lekken geen Referer; log bevat geen codes', async () => {
    for (const p of ['/inlog-vergeten', '/herstel', '/email-bevestigen']) {
      const r = await s.req('GET', p);
      assert.equal(r.status, 200);
      assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
      assert.equal(r.headers.get('cache-control'), 'no-store');
    }
    for (const m of s.mails) { const c = m.text.match(/#([\w-]{43})/); if (c) assert.ok(!s.log().includes(c[1])); }
  });
});

describe('INL1 zonder RESEND_API_KEY', () => {
  let s;
  before(async () => { s = await startServer(); });
  after(() => s?.stop());

  test('adres blijft bewaard, er gaat niets uit en de rest werkt', async () => {
    const cookie = (await s.login('Robin', W.oud)).cookie;
    const put = email => s.req('PUT', '/api/account/email', { cookie, body: { email, wachtwoord: W.oud } });
    assert.deepEqual((await put('robin@example.com')).data, { ok: true, emailWacht: 'robin@example.com', mail: 'uit' });
    const acc = (await s.req('GET', '/api/account', { cookie })).data;
    assert.deepEqual([acc.emailWacht, acc.mailAan], ['robin@example.com', false]);
    assert.equal((await s.req('POST', '/api/inlog-vergeten', { body: { email: 'robin@example.com' } })).status, 503);
    assert.equal((await put('')).data.emailWacht, null);
    assert.equal((await s.req('GET', '/api/account', { cookie })).data.emailWacht, null);
    assert.equal(s.mails.length, 0);
  });
});

describe('mailer en rateLimit', () => {
  test('appUrl volgt nooit de aanvraag: APP_URL, staging-domein of peakform.me', () => {
    assert.equal(mailer.appUrl({}), 'https://peakform.me');
    assert.equal(mailer.appUrl({ RAILWAY_ENVIRONMENT_NAME: 'Staging', RAILWAY_PUBLIC_DOMAIN: 'x.up.railway.app' }), 'https://x.up.railway.app');
    assert.equal(mailer.appUrl({ RAILWAY_ENVIRONMENT_NAME: 'production', RAILWAY_PUBLIC_DOMAIN: 'x.up.railway.app' }), 'https://peakform.me');
    assert.equal(mailer.appUrl({ APP_URL: 'https://a.nl/' }), 'https://a.nl');
  });
  test('fout van Resend bevat geen sleutel of link', async () => {
    const http = { post: async () => { throw Object.assign(new Error('x'), { response: { status: 403, data: { message: 'domain not verified' } } }); } };
    await assert.rejects(mailer.send('a@b.nl', { text: 'geheim' }, { env: { RESEND_API_KEY: 'sleutel' }, http }),
      e => /403 domain not verified/.test(e.message) && !/geheim|sleutel/.test(JSON.stringify(e) + e.message));
  });
  test('namen worden in de html veilig gemaakt', () => {
    assert.ok(!mailer.herstelMail({ username: '<b>', url: 'https://x' }).html.includes('<b>'));
  });
  test('limiter: venster loopt af, undo en reset geven ruimte', () => {
    let t = 0;
    const l = createLimiter(2, 100, () => t);
    assert.deepEqual([l.hit('a'), l.hit('a'), l.hit('a'), l.hit('b')], [false, false, true, false]);
    l.undo('a'); assert.equal(l.isFull('a'), false);
    l.add('a'); t = 100; assert.equal(l.isFull('a'), false);
  });
});
