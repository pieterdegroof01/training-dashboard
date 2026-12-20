'use strict';
// P5 coachprofiel: de coach vraagt terloops één keer naar een lege profielknoop.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const coachProfile = require('../coachProfile');
const coachIntake = require('../coachIntake');

const TODAY = '2026-12-20';
const mem = (id, category, fact, extra = {}) => ({ id, category, fact, links: [], added_by: 'coach', ...extra });

function profile({ settings = {}, memories = [] } = {}) {
  return coachProfile.buildProfile({ user: {}, settings, memories, today: TODAY });
}

test('lege profielknopen in prioriteitsvolgorde', () => {
  assert.deepStrictEqual(coachIntake.emptyNodes(profile()), ['blessure', 'achtergrond', 'lichaam', 'beschikbaarheid', 'voorkeur']);
});

test('een geheugenregel (gesprek of zelf) vult de knoop', () => {
  const p = profile({ memories: [mem(1, 'blessure', 'Linkerknie protesteert bij diepe lunges'), mem(2, 'achtergrond', 'Fietst sinds 2019', { added_by: 'atleet' })] });
  assert.deepStrictEqual(coachIntake.emptyNodes(p), ['lichaam', 'beschikbaarheid', 'voorkeur']);
});

test('site-regels vullen een knoop niet, behalve lengte bij Lichaam', () => {
  const metLeeftijd = profile({ settings: { age: 34, lthr: 170, weekCapacity: { hours: 8 } } });
  assert.ok(coachIntake.emptyNodes(metLeeftijd).includes('lichaam'));
  assert.ok(coachIntake.emptyNodes(metLeeftijd).includes('beschikbaarheid'));
  const metLengte = profile({ settings: { height: 184 } });
  assert.ok(!coachIntake.emptyNodes(metLengte).includes('lichaam'));
});

test('verlopen geheugenpunt telt niet, de knoop is weer leeg', () => {
  const p = profile({ memories: [mem(1, 'blessure', 'Kuit gespannen deze week', { expires_at: '2026-12-01' })] });
  assert.strictEqual(coachIntake.emptyNodes(p)[0], 'blessure');
});

test('nextIntake: eerste lege knoop waarnaar nog nooit gevraagd is', () => {
  const p = profile();
  assert.strictEqual(coachIntake.nextIntake(p).node, 'blessure');
  assert.strictEqual(coachIntake.nextIntake(p, { askedNodes: ['blessure'] }).node, 'achtergrond');
  assert.strictEqual(coachIntake.nextIntake(p, { askedNodes: ['blessure', 'achtergrond', 'lichaam'] }).node, 'beschikbaarheid');
});

test('nextIntake: overgeslagen knoop komt nooit terug, ook niet als hij leeg blijft', () => {
  const p = profile();
  assert.strictEqual(coachIntake.nextIntake(p, { askedNodes: coachIntake.NODE_KEYS }), null);
});

test('nextIntake: hoogstens één profielvraag per gesprek', () => {
  assert.strictEqual(coachIntake.nextIntake(profile(), { conversationAsked: true }), null);
});

test('nextIntake: niets te vragen als alles gevuld is', () => {
  const p = profile({ settings: { height: 184 }, memories: ['blessure', 'achtergrond', 'beschikbaarheid', 'voorkeur'].map((c, i) => mem(i + 1, c, 'Iets over ' + c)) });
  assert.strictEqual(coachIntake.nextIntake(p), null);
});

test('promptblok: één knoop, markering, niet opdringerig, leeg zonder knoop', () => {
  assert.strictEqual(coachIntake.intakeForPrompt(null), '');
  const t = coachIntake.intakeForPrompt(coachIntake.INTAKE.find(i => i.node === 'lichaam'));
  assert.match(t, /\[profielvraag:lichaam\]/);
  assert.match(t, /lengte/);
  assert.match(t, /terloops/);
  assert.match(t, /vraag dan niets/);
  assert.match(t, /kom er niet op terug/);
  assert.ok(!/blessure/i.test(t), 'noemt geen andere knopen');
});

test('takeMarker: haalt de markering weg en herkent alleen de aangeboden knoop', () => {
  const r = coachIntake.takeMarker('Goed gereden. Trouwens, hoe lang ben je eigenlijk?\n[profielvraag:lichaam]', 'lichaam');
  assert.deepStrictEqual(r, { text: 'Goed gereden. Trouwens, hoe lang ben je eigenlijk?', node: 'lichaam' });
  const ander = coachIntake.takeMarker('Prima. [profielvraag:blessure]', 'lichaam');
  assert.deepStrictEqual(ander, { text: 'Prima.', node: null });
  const zonder = coachIntake.takeMarker('Prima. [ Profielvraag : lichaam ]', null);
  assert.deepStrictEqual(zonder, { text: 'Prima.', node: null });
  assert.deepStrictEqual(coachIntake.takeMarker('Gewoon een antwoord.', 'lichaam'), { text: 'Gewoon een antwoord.', node: null });
});

test('takeMarker laat de [[getal]]-opmaak staan', () => {
  assert.strictEqual(coachIntake.takeMarker('Je TSB is [[TSB -14]].\n[profielvraag:voorkeur]', 'voorkeur').text, 'Je TSB is [[TSB -14]].');
});

test('elke intakeknoop is een geheugencategorie, zodat een antwoord de knoop vult', () => {
  const keys = coachProfile.NODES.map(n => n.key);
  for (const k of coachIntake.NODE_KEYS) assert.ok(keys.includes(k), k);
});

test('server: profielvraag in de prompt, markering weg vóór cijfercontrole, knoop op het coachbericht', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /coachIntake\.nextIntake\(profile, \{\s*askedNodes: await getAskedProfileNodes\(ctx\.user\.id\),\s*conversationAsked: history\.some\(m => m\.profile_question\)/);
  const take = src.indexOf('coachIntake.takeMarker(rawText');
  const verify = src.indexOf('coachChat.verifyChatReply(text');
  assert.ok(take > 0 && verify > take, 'markering weg vóór de cijfercontrole');
  assert.match(src, /profile_question: profileQuestion && checked\.text/);
  const db = fs.readFileSync(path.join(__dirname, '..', 'db.js'), 'utf8');
  assert.match(db, /ADD COLUMN IF NOT EXISTS profile_question TEXT/);
});
