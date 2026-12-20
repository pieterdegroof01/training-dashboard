'use strict';
// Kaart van het coachgeheugen (M6m): public/js/memory-map.js is puur en deterministisch.
const test = require('node:test');
const assert = require('node:assert');
const { layout, MAX_TARGETS } = require('../public/js/memory-map.js');

const mem = (id, category, links = [], extra = {}) => ({ id, category, links, fact: 'feit ' + id, source_conversation_id: null, ...extra });

test('vijf categorieën, ook zonder punten, met aantallen', () => {
  const l = layout([mem(1, 'blessure'), mem(2, 'blessure'), mem(3, 'doel')]);
  assert.deepStrictEqual(l.cats.map(c => [c.key, c.count]), [['blessure', 2], ['voorkeur', 0], ['afspraak', 0], ['gevoel', 0], ['doel', 1]]);
  assert.strictEqual(l.points.length, 3);
});

test('elk punt hangt aan zijn categorie en blijft binnen het vlak', () => {
  const items = Array.from({ length: 60 }, (_, i) => mem(i + 1, ['blessure', 'voorkeur', 'afspraak', 'gevoel', 'doel'][i % 5]));
  const l = layout(items);
  assert.strictEqual(l.edges.filter(e => e.type === 'cat').length, 60);
  for (const p of l.points) {
    assert.ok(p.x >= 0 && p.x <= l.W && p.y >= 0 && p.y <= l.H, 'punt ' + p.id + ' buiten beeld');
  }
});

test('koppeldoel is gedeeld tussen punten; bron telt als gesprek, niet dubbel', () => {
  const items = [
    mem(1, 'blessure', [{ kind: 'oefening', target: 'sq', label: 'Squat' }, { kind: 'gesprek', target: '7', label: 'Knie' }], { source_conversation_id: 7 }),
    mem(2, 'afspraak', [{ kind: 'oefening', target: 'sq', label: 'Squat' }], { source_conversation_id: 7 }),
  ];
  const l = layout(items, { convLabel: id => 'Gesprek ' + id });
  const squat = l.targets.find(t => t.key === 'oefening|sq');
  assert.deepStrictEqual(squat.ids, [1, 2]);
  const conv = l.targets.filter(t => t.kind === 'gesprek');
  assert.strictEqual(conv.length, 1);
  assert.deepStrictEqual(conv[0].ids, [1, 2]);
  assert.strictEqual(l.edges.find(e => e.from === 'pt:1' && e.to === 'tg:gesprek|7').type, 'link');
  assert.strictEqual(l.edges.find(e => e.from === 'pt:2' && e.to === 'tg:gesprek|7').type, 'bron');
});

test('punt-naar-punt wordt een lijn tussen punten, geen koppeldoel', () => {
  const l = layout([mem(1, 'blessure', [{ kind: 'punt', target: '2' }]), mem(2, 'afspraak')]);
  assert.strictEqual(l.targets.length, 0);
  assert.ok(l.edges.some(e => e.type === 'punt' && e.from === 'pt:1' && e.to === 'pt:2'));
});

test('hoogstens MAX_TARGETS koppeldoelen, de rest telt als verborgen', () => {
  const links = Array.from({ length: MAX_TARGETS + 5 }, (_, i) => ({ kind: 'oefening', target: 't' + i, label: 'Oefening ' + i }));
  const l = layout([mem(1, 'voorkeur', links.slice(0, 12)), mem(2, 'voorkeur', links.slice(12))]);
  assert.strictEqual(l.targets.length, MAX_TARGETS);
  assert.strictEqual(l.hidden, 5);
  for (const t of l.targets) assert.ok(t.x - t.w / 2 >= 0 && t.x + t.w / 2 <= l.W);
});

test('zelfde invoer geeft dezelfde kaart', () => {
  const items = [mem(3, 'gevoel', [{ kind: 'weekdag', target: 'ma', label: 'Maandag' }]), mem(4, 'doel', [{ kind: 'sport', target: 'cycling', label: 'Fietsen' }])];
  assert.deepStrictEqual(layout(items), layout(items));
});

test('verlopen punt houdt zijn vlag', () => {
  const l = layout([mem(1, 'gevoel', [], { expired: true })]);
  assert.strictEqual(l.points[0].expired, true);
});

test('smalle kaart: hoger vlak, hoogstens 12 koppeldoelen, alles binnen beeld', () => {
  const links = Array.from({ length: 20 }, (_, i) => ({ kind: 'oefening', target: 't' + i, label: 'Een lange oefeningnaam ' + i }));
  const l = layout([mem(1, 'voorkeur', links.slice(0, 10)), mem(2, 'blessure', links.slice(10))], { size: 'narrow' });
  assert.ok(l.H > l.W);
  assert.strictEqual(l.targets.length, 12);
  assert.strictEqual(l.hidden, 8);
  for (const t of l.targets) assert.ok(t.x - t.w / 2 >= 0 && t.x + t.w / 2 <= l.W && t.y >= 0 && t.y <= l.H);
});

test('labels van koppeldoelen overlappen niet bij een gewone hoeveelheid', () => {
  const items = [
    mem(1, 'blessure', [{ kind: 'oefening', target: 'sq', label: 'Squat (Barbell)' }, { kind: 'oefening', target: 'lu', label: 'Lunge (Dumbbell)' }, { kind: 'sessietype', target: 'strength:legs', label: 'Kracht benen' }], { source_conversation_id: 1 }),
    mem(2, 'blessure', [{ kind: 'oefening', target: 'dl', label: 'Romanian Deadlift (Barbell)' }, { kind: 'spiergroep', target: 'lower_back', label: 'Onderrug' }], { source_conversation_id: 3 }),
    mem(3, 'afspraak', [{ kind: 'weekdag', target: 'za', label: 'Zaterdag' }, { kind: 'sport', target: 'cycling', label: 'Fietsen' }], { source_conversation_id: 2 }),
  ];
  for (const size of ['wide', 'narrow']) {
    const t = layout(items, { size }).targets;
    for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) {
      const overlap = Math.abs(t[i].x - t[j].x) < (t[i].w + t[j].w) / 2 && Math.abs(t[i].y - t[j].y) < 26;
      assert.ok(!overlap, size + ': ' + t[i].label + ' raakt ' + t[j].label);
    }
  }
});

// Coachprofiel P2: site-regels als eigen punten op de kaart, acht knopen.
const { labelLines } = require('../public/js/memory-map.js');
const NODES8 = ['doel', 'lichaam', 'beschikbaarheid', 'voorkeur', 'achtergrond', 'blessure', 'gevoel', 'afspraak'];

test('site-regels worden punten met vlag, tellen mee per knoop, zonder koppelingen', () => {
  const items = [
    { id: 's0', category: 'doel', site: true, links: [] },
    { id: 's1', category: 'doel', site: true, links: [] },
    mem(5, 'doel'),
  ];
  const l = layout(items, { categories: NODES8 });
  const doel = l.cats.find(c => c.key === 'doel');
  assert.strictEqual(doel.count, 3);
  assert.strictEqual(doel.siteCount, 2);
  assert.deepStrictEqual(l.points.filter(p => p.site).map(p => p.id), ['s0', 's1']);
  assert.strictEqual(l.targets.length, 0);
  assert.strictEqual(l.cats.length, 8);
});

test('veel site-regels in acht knopen blijven binnen beeld, breed en smal', () => {
  const items = NODES8.flatMap(k => Array.from({ length: 9 }, (_, i) => ({ id: 's' + k + i, category: k, site: true, links: [] })));
  for (const size of ['wide', 'narrow']) {
    const l = layout(items, { categories: NODES8, size });
    for (const p of l.points) assert.ok(p.x >= 0 && p.x <= l.W && p.y >= 0 && p.y <= l.H);
  }
});

test('knooplabel in hoogstens twee regels', () => {
  assert.deepStrictEqual(labelLines('Doel'), ['Doel']);
  assert.deepStrictEqual(labelLines('Lichaam en drempels'), ['Lichaam en', 'drempels']);
  assert.deepStrictEqual(labelLines('Beschikbaarheid'), ['Beschik-', 'baarheid']);
  assert.ok(labelLines('Supercalifragilistisch').length === 2);
});
