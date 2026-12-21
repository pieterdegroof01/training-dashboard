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
    assert.deepStrictEqual(ACTIONS, ['verplaatsen', 'inkorten', 'intensiteit_verlagen', 'schrappen', 'beschikbaarheid',
      'vaste_sessie_overslaan', 'vaste_sessie_wijzigen', 'omgeving']);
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

describe('tooltrace (natuurlijk gesprek)', () => {
  const { traceForStorage, verifyChatReply, chatGuide, CHAT_EXAMPLES, TRACE_TURNS } = require('../coachChat');
  const trace = [
    { role: 'assistant', content: [
      { type: 'thinking', thinking: 'even kijken', signature: 'sig' },
      { type: 'text', text: 'Ik haal je bench op.' },
      { type: 'tool_use', id: 'tu1', name: 'haal_krachtoefening', input: { oefening: 'Bench' }, extra: 'weg' },
    ] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: '{"sessies":[{"kg":82.5,"reps":6,"rpe":9}]}' }] },
  ];

  test('traceForStorage houdt tool_use en tool_result, laat thinking weg', () => {
    const t = traceForStorage(trace);
    assert.equal(t.length, 2);
    assert.deepStrictEqual(t[0].content.map(b => b.type), ['text', 'tool_use']);
    assert.deepStrictEqual(t[0].content[1], { type: 'tool_use', id: 'tu1', name: 'haal_krachtoefening', input: { oefening: 'Bench' } });
    assert.equal(t[1].content[0].tool_use_id, 'tu1');
    assert.equal(traceForStorage([]), null);
    assert.equal(traceForStorage(null), null);
    // eindigt een trace op een assistent zonder resultaat, dan valt die weg
    assert.equal(traceForStorage([trace[0]]), null);
  });

  test('historyToMessages speelt de tooltrace terug vóór het antwoord', () => {
    const msgs = historyToMessages([
      { role: 'user', content: 'Hoe gaat bench?' },
      { role: 'assistant', content: 'Je zit op [[82,5 kg × 6]].', tool_trace: traceForStorage(trace) },
      { role: 'user', content: 'ok' },
    ]);
    assert.deepStrictEqual(msgs.map(m => m.role), ['user', 'assistant', 'user', 'assistant', 'user']);
    assert.equal(msgs[1].content.find(b => b.type === 'tool_use').id, 'tu1');
    assert.equal(msgs[2].content[0].type, 'tool_result');
    assert.equal(msgs[2].content[0].tool_use_id, 'tu1');
    assert.equal(msgs[3].content, 'Je zit op [[82,5 kg × 6]].');
    assert.equal(msgs[4].content, 'ok');
    assert.ok(!JSON.stringify(msgs).includes('thinking'));
  });

  test('alleen de laatste coachantwoorden krijgen hun trace; nooit beginnen met een tool_result', () => {
    const rows = [];
    for (let i = 0; i < TRACE_TURNS + 2; i++) {
      rows.push({ role: 'user', content: 'vraag ' + i });
      rows.push({ role: 'assistant', content: 'antwoord ' + i, tool_trace: traceForStorage(trace) });
    }
    const msgs = historyToMessages(rows, 100);
    assert.equal(msgs.filter(m => Array.isArray(m.content) && m.content[0].type === 'tool_result').length, TRACE_TURNS);
    // afgekapte geschiedenis die midden in een trace zou beginnen
    const cut = historyToMessages([{ role: 'assistant', content: 'x', tool_trace: traceForStorage(trace) }, { role: 'user', content: 'en nu?' }]);
    assert.equal(cut.length, 1);
    assert.equal(cut[0].content, 'en nu?');
  });

  test('verifyChatReply: getallen uit context, toolresultaat of voorstel blijven, verzonnen getal valt weg', () => {
    const system = 'Duur: ATL 61 · CTL 58 · TSB -14';
    const messages = historyToMessages([{ role: 'user', content: 'Ik heb maar 45 minuten' }]);
    const text = 'Je vorm staat op [[TSB -14]] en je bench op [[82,5 kg × 6]]. Ik kort de rit in naar 50 min. Je FTP is [[301 W]].';
    const r = verifyChatReply(text, [system, messages, trace, { wijzigingen: [{ duur_min: 50 }] }]);
    assert.deepStrictEqual(r.dropped, ['Je FTP is [[301 W]].']);
    assert.ok(r.text.includes('[[82,5 kg × 6]]'));
    assert.ok(r.text.includes('50 min'));
    // los getal buiten [[ ]] wordt ook getoetst
    assert.equal(verifyChatReply('Doe 7 sets.', [system]).dropped.length, 1);
    assert.equal(verifyChatReply('Je zat op 45 minuten.', [messages]).dropped.length, 0);
    // zonder weggevallen zinnen blijft de tekst inclusief alinea's ongewijzigd
    assert.equal(verifyChatReply('Goed.\n\nRust morgen.', []).text, 'Goed.\n\nRust morgen.');
  });

  test('systeemprompt: voorbeelden, geen meta-praat, geen ongevraagde sets', () => {
    const g = chatGuide('Pieter');
    assert.ok(g.includes(CHAT_EXAMPLES));
    assert.equal((CHAT_EXAMPLES.match(/^Atleet:/gm) || []).length, 5);
    assert.ok(/zeg nooit dat je iets opzoekt/.test(g));
    assert.ok(/Herhaal niets/.test(g));
    assert.ok(!/ook als de atleet er niet om vroeg/.test(g));
    assert.ok(!g.includes('—'));
  });
});

// ── Gepland tegenover gedaan deze week (coach-gaten 3) ──────────────────────
test('planVsDone: maandag t/m gisteren met compliance-status, vandaag niet', () => {
  const { planVsDone } = require('../coachChat');
  const plan = {
    '2026-12-13': [{ type: 'cycling', title: 'Vorige week', targetTSS: 50, matchedActivityId: 1, actualTSS: 50 }],
    '2026-12-15': [{ type: 'cycling', title: 'Drempel', targetTSS: 80, matchedActivityId: 2, actualTSS: 84 }],
    '2026-12-16': [{ type: 'cycling', title: 'Over-under', targetTSS: 90, missed: true }, { type: 'rest' }],
    '2026-12-17': [{ type: 'cycling', title: 'Duur', targetTSS: 100, matchedActivityId: 3, actualTSS: 135 },
      { type: 'strength', split: 'upper', matchedWorkoutId: 'w', completionScore: 1 }],
    '2026-12-18': [{ type: 'running', title: 'Loop', targetTSS: 40 }, { type: 'cycling', title: 'Extra rit', unplanned: true, actualTSS: 30, matchedActivityId: 4 }],
    '2026-12-19': [{ type: 'cycling', title: 'Vandaag', targetTSS: 60 }],
  };
  const rows = planVsDone(plan, '2026-12-19');
  assert.deepEqual(rows.map(r => [r.datum, r.status]), [
    ['2026-12-15', 'op plan'], ['2026-12-16', 'gemist'], ['2026-12-17', 'afwijking'], ['2026-12-17', 'op plan'],
    ['2026-12-18', 'niet gekoppeld aan een activiteit'], ['2026-12-18', 'extra, niet gepland'],
  ]);
  assert.equal(rows[0].afwijking_pct, 5);
  assert.equal(rows[1].gedaan_tss, undefined);
  assert.equal(rows[2].afwijking_pct, 35);
  assert.equal(rows[5].plan_tss, undefined);
  assert.deepEqual(planVsDone(plan, '2026-12-14'), []);
});
