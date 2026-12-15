'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const {
  ACTIONS, PROPOSAL_TOOL, validateProposal, planForPrompt, buildStarters,
  activityTopic, historyToMessages, parseChatResponse, sessionLabel, normalizeQuote,
} = require('../coachChat');

const today = '2026-12-15';
const weekPlan = {
  '2026-12-14': [{ type: 'strength', split: 'legs', title: 'Kracht benen', duration: 60 }],
  '2026-12-17': [
    { type: 'strength', split: 'push', title: 'Kracht push', duration: 60 },
    { type: 'cycling', title: 'Drempel 3×12min', duration: 90, targetTSS: 95 },
  ],
  '2026-12-19': [{ type: 'cycling', title: 'Duur Z2 180min', duration: 180, targetTSS: 150 }],
  '2027-01-10': [{ type: 'running', title: 'Duur Z2 40min', duration: 40 }],
};

describe('PROPOSAL_TOOL', () => {
  test('vaste actielijst en geen TSS-veld in het schema', () => {
    const item = PROPOSAL_TOOL.input_schema.properties.wijzigingen.items;
    assert.deepStrictEqual(item.properties.actie.enum, ACTIONS);
    assert.deepStrictEqual(ACTIONS, ['verplaatsen', 'inkorten', 'intensiteit_verlagen', 'schrappen', 'beschikbaarheid']);
    assert.ok(!JSON.stringify(PROPOSAL_TOOL.input_schema).toLowerCase().includes('tss"'));
  });
});

describe('validateProposal', () => {
  test('geldige acties krijgen momentopname en deterministische kaarttekst', () => {
    const { proposal, rejected } = validateProposal({
      samenvatting: 'Donderdag rustiger, intervallen naar zaterdag.',
      wijzigingen: [
        { actie: 'intensiteit_verlagen', datum: '2026-12-17', sessie: 1, intensiteit: 'duur', reden: 'vorm onder optimum' },
        { actie: 'inkorten', datum: '2026-12-19', sessie: 0, duur_min: 120, reden: 'minder tijd' },
        { actie: 'beschikbaarheid', datum: '2026-12-20', duur_min: 0, reden: 'familiedag' },
      ],
    }, { weekPlan, todayISO: today });
    assert.deepStrictEqual(rejected, []);
    assert.equal(proposal.status, 'open');
    assert.equal(proposal.wijzigingen.length, 3);
    const [a, b, c] = proposal.wijzigingen;
    assert.equal(a.van, 'Drempel 3×12min · 90 min');
    assert.equal(a.naar, 'duur (Z2)');
    assert.deepStrictEqual(a.momentopname, { type: 'cycling', split: null, title: 'Drempel 3×12min', duration: 90, targetTSS: 95 });
    assert.equal(b.naar, '120 min');
    assert.equal(c.van, null);
    assert.equal(c.naar, 'Geen tijd om te trainen');
    assert.deepStrictEqual(proposal.wijzigingen.map(w => w.id), ['w1', 'w2', 'w3']);
  });

  test('verplaatsen binnen de horizon met leesbare doeldag', () => {
    const { proposal } = validateProposal({ samenvatting: 'x', wijzigingen: [
      { actie: 'verplaatsen', datum: '2026-12-17', sessie: 1, naar_datum: '2026-12-19', reden: 'r' },
    ] }, { weekPlan, todayISO: today });
    assert.equal(proposal.wijzigingen[0].naar, 'naar za 19');
  });

  test('ongeldige wijzigingen vallen af met reden; niets geldig geeft geen voorstel', () => {
    const bad = [
      { actie: 'verdubbelen', datum: '2026-12-17', sessie: 0, reden: 'r' },
      { actie: 'schrappen', datum: '2026-12-14', sessie: 0, reden: 'verleden' },
      { actie: 'schrappen', datum: '2027-01-10', sessie: 0, reden: 'te ver' },
      { actie: 'schrappen', datum: '2026-12-17', sessie: 5, reden: 'bestaat niet' },
      { actie: 'inkorten', datum: '2026-12-19', sessie: 0, duur_min: 200, reden: 'langer' },
      { actie: 'intensiteit_verlagen', datum: '2026-12-17', sessie: 0, intensiteit: 'herstel', reden: 'kracht' },
      { actie: 'verplaatsen', datum: '2026-12-19', sessie: 0, naar_datum: '2026-12-19', reden: 'zelfde dag' },
      { actie: 'beschikbaarheid', datum: '2026-12-20', duur_min: 900, reden: 'te veel' },
    ];
    for (const w of bad) {
      const { proposal, rejected } = validateProposal({ samenvatting: 'x', wijzigingen: [w] }, { weekPlan, todayISO: today });
      assert.equal(proposal, null, w.reden);
      assert.equal(rejected.length, 1, w.reden);
    }
  });

  test('dezelfde sessie twee keer telt één keer; maximaal vier wijzigingen', () => {
    const w = { actie: 'schrappen', datum: '2026-12-19', sessie: 0, reden: 'r' };
    const { proposal, rejected } = validateProposal({ samenvatting: 'x', wijzigingen: [w, w, w, w, w, w] }, { weekPlan, todayISO: today });
    assert.equal(proposal.wijzigingen.length, 1);
    assert.equal(rejected.length, 5);
    assert.equal(rejected.filter(r => /meer dan 4/.test(r.reden)).length, 2);
  });
});

describe('planForPrompt', () => {
  test('alleen vandaag t/m de horizon, genummerd per dag', () => {
    const txt = planForPrompt(weekPlan, today);
    assert.ok(!txt.includes('2026-12-14'));
    assert.ok(!txt.includes('2027-01-10'));
    assert.ok(txt.includes('2026-12-17 (do): [0] Kracht push · 60 min | [1] Drempel 3×12min · 90 min · plan-TSS 95'));
  });
});

describe('buildStarters', () => {
  test('signalen van de engine bepalen de startvragen, maximaal drie', () => {
    const s = buildStarters({
      state: { overreaching: { level: 'mild' }, plateaus: [{ domain: 'kracht', exercise: 'RDL' }] },
      acwrStatus: 'verhoogd', activity: { noun: 'rit' },
    });
    assert.deepStrictEqual(s, ['Wat valt je op aan deze rit?', 'Moet ik deze week gas terugnemen?', 'Bouw ik te snel op?']);
  });
  test('zonder signalen algemene vragen', () => {
    assert.deepStrictEqual(buildStarters({ state: {} }), ['Ik heb minder tijd deze week', 'Hoe staat mijn week ervoor?']);
  });
});

describe('activityTopic', () => {
  test('label voor de chip', () => {
    const t = activityTopic({ id: 123, type: 'Ride', start_date: '2026-12-13T08:00:00Z', moving_time: 8040, name: 'Zondagrit' });
    assert.deepStrictEqual(t, { id: 123, noun: 'rit', date: '2026-12-13', name: 'Zondagrit', label: 'Rit · zo 13 dec · 2:14 u' });
    assert.equal(activityTopic(null), null);
  });
});

describe('historyToMessages', () => {
  test('alternerend, begint bij user, voorstel en onderwerp als tekst', () => {
    const msgs = historyToMessages([
      { role: 'assistant', content: 'oud antwoord zonder vraag' },
      { role: 'user', content: 'Waarom zwaar?', activity_label: 'Rit · zo 13 dec' },
      { role: 'user', content: 'En donderdag?' },
      { role: 'assistant', content: 'Rustiger.', proposal: { status: 'afgewezen', samenvatting: 'Do rustig', wijzigingen: [{ actie: 'schrappen', datum: '2026-12-17', van: 'Drempel', naar: 'geschrapt' }] } },
    ]);
    assert.equal(msgs.length, 2);
    assert.equal(msgs[0].role, 'user');
    assert.ok(msgs[0].content.startsWith('[Over: Rit · zo 13 dec]'));
    assert.ok(msgs[0].content.includes('En donderdag?'));
    assert.ok(msgs[1].content.includes('afgewezen door de atleet'));
  });
});

describe('citaat (Reageer op coach)', () => {
  test('normalizeQuote schoont op, begrenst en weigert te kort of ongeldig', () => {
    assert.deepStrictEqual(normalizeQuote({ text: '  je gewichtstrend  is\n\n -1,73 kg/week ', source: ' Coach-rapport ' }),
      { text: 'je gewichtstrend is\n-1,73 kg/week', source: 'Coach-rapport' });
    assert.equal(normalizeQuote({ text: 'ab' }), null);
    assert.equal(normalizeQuote('tekst'), null);
    assert.equal(normalizeQuote(null), null);
    assert.equal(normalizeQuote({ text: 'x'.repeat(5000) }).text.length, 1500);
    assert.equal(normalizeQuote({ text: 'genoeg tekst' }).source, 'PeakForm');
  });
  test('historyToMessages zet het citaat letterlijk vóór de vraag', () => {
    const msgs = historyToMessages([
      { role: 'user', content: 'Is dat erg?', quote: { text: 'gewichtstrend -1,73 kg/week', source: 'Coach-rapport' }, activity_label: null },
    ]);
    assert.equal(msgs.length, 1);
    assert.ok(msgs[0].content.startsWith('[Citaat uit Coach-rapport waarop de atleet reageert]'));
    assert.ok(msgs[0].content.includes('gewichtstrend -1,73 kg/week'));
    assert.ok(msgs[0].content.endsWith('Is dat erg?'));
  });
});

describe('parseChatResponse en sessionLabel', () => {
  test('tekst en tool-input uit de content-blokken', () => {
    const r = parseChatResponse({ content: [
      { type: 'text', text: 'Ik stel voor ' }, { type: 'text', text: 'om te schuiven.' },
      { type: 'tool_use', name: 'stel_schemawijziging_voor', input: { samenvatting: 's', wijzigingen: [] } },
    ] });
    assert.equal(r.text, 'Ik stel voor om te schuiven.');
    assert.deepStrictEqual(r.toolInput, { samenvatting: 's', wijzigingen: [] });
    assert.deepStrictEqual(parseChatResponse({}), { text: '', toolInput: null });
  });
  test('label zonder titel valt terug op type en split', () => {
    assert.equal(sessionLabel({ type: 'gym', split: 'Legs', duration: 75 }), 'Kracht Legs · 75 min');
  });
});
