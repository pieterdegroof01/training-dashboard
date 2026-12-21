'use strict';
// Voedingsfase (coach-gaten punt 1): geen vaste cut meer in coachprompts.
const test = require('node:test');
const assert = require('node:assert');
const np = require('../nutritionPhase');
const coachChat = require('../coachChat');
const coachData = require('../coachData');
const coachProfile = require('../coachProfile');

const TODAY = '2026-12-21';

test('nutritionPhase: leest fase en startdatum, onbekend = null', () => {
  assert.strictEqual(np.nutritionPhase({}, TODAY), null);
  assert.strictEqual(np.nutritionPhase({ nutritionPhase: 'bulk' }, TODAY), null);
  assert.deepStrictEqual(np.nutritionPhase({ nutritionPhase: 'onderhoud', nutritionPhaseSince: '2026-11-30' }, TODAY),
    { fase: 'onderhoud', sinds: '2026-11-30', wekenSinds: 3 });
  assert.strictEqual(np.parseSince('2026-02-30'), null);
});

test('kader: Helms alleen tijdens een cut', () => {
  assert.match(np.phaseKader({ fase: 'cut' }), /Helms/);
  assert.doesNotMatch(np.phaseKader({ fase: 'onderhoud' }), /Helms/);
  assert.doesNotMatch(np.phaseKader(null), /Helms/);
  assert.match(np.phaseKader(null), /neem geen cut/);
});

test('chatGuide: geen cut zonder fase, wel de ingestelde fase', () => {
  assert.doesNotMatch(coachChat.chatGuide('Pieter'), /cut/);
  assert.match(coachChat.chatGuide('Pieter', { fase: 'onderhoud' }), /op onderhoud eet/);
  assert.match(coachChat.chatGuide('Pieter', { fase: 'cut' }), /in een cut zit/);
});

test('voorstel voedingsfase: startdatum vandaag erbij, toekomst afgewezen', () => {
  const { proposal } = coachData.validateSettingsProposal({ wijzigingen: [{ veld: 'nutritionPhase', waarde: 'onderhoud' }] },
    { settings: { nutritionPhase: 'cut' }, goals: {}, todayISO: TODAY });
  assert.deepStrictEqual(proposal.wijzigingen.map(w => [w.veld, w.nieuw]), [['nutritionPhase', 'onderhoud'], ['nutritionPhaseSince', TODAY]]);
  const r = coachData.validateSettingsProposal({ wijzigingen: [{ veld: 'nutritionPhaseSince', waarde: '2027-01-05' }] },
    { settings: {}, goals: {}, todayISO: TODAY });
  assert.strictEqual(r.proposal, null);
});

test('profiel: fase-regel, afvaltempo alleen bij cut', () => {
  const lines = s => coachProfile.doelLines({ settings: s, goals: {}, today: TODAY }).map(l => l.text || l.tekst || JSON.stringify(l)).join('\n');
  const onderhoud = lines({ nutritionPhase: 'onderhoud', nutritionPhaseSince: '2026-12-21', targetWeightLossPerWeek: 0.5 });
  assert.match(onderhoud, /Voedingsfase: onderhoud sinds 2026-12-21/);
  assert.doesNotMatch(onderhoud, /afvaltempo/);
  assert.match(lines({ nutritionPhase: 'cut', targetWeightLossPerWeek: 0.5 }), /afvaltempo/);
});
