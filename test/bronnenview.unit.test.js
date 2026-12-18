'use strict';
// B3: teksten van de bronnenpagina (public/js/bronnen-view.js). Status en
// versheid komen uit bronnen.js; hier alleen de omzetting naar zinnen.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const V = require('../public/js/bronnen-view.js');
const bronnen = require('../bronnen');

const now = Date.parse('2026-12-18T14:00:00Z'); // 15:00 in Amsterdam

describe('wanneer', () => {
  test('vandaag en gisteren met klokuur in Amsterdamse tijd', () => {
    assert.equal(V.wanneer('2026-12-18T06:12:00Z', now), 'Vandaag 07:12');
    assert.equal(V.wanneer('2026-12-17T20:14:00Z', now), 'Gisteren 21:14');
  });
  test('kale datum zonder klokuur, oudere dag als weekdag en datum', () => {
    assert.equal(V.wanneer('2026-12-18', now), 'Vandaag');
    assert.match(V.wanneer('2026-12-06', now), /^zo 6 dec$/);
    assert.equal(V.wanneer(null, now), null);
  });
  test('ander jaar krijgt het jaartal', () => {
    assert.match(V.wanneer('2025-12-06', now), /2025/);
  });
});

describe('oordeel en status op Vandaag', () => {
  const alles = (latest, events = []) => bronnen.evaluateBronnen({ nowMs: now, latest, events });
  const vers = { strava: '2026-12-18T06:00:00Z', hevy: '2026-12-17T06:00:00Z', gewicht: '2026-12-15', slaap: '2026-12-18', voedingVandaag: 2, voedingLaatst: '2026-12-18T11:00:00Z' };

  test('alles bij: rustige status zonder probleem', () => {
    const b = alles(vers);
    assert.equal(V.oordeel(b).toon, 'ok');
    assert.deepEqual(V.vandaagStatus(b), { probleem: false, tekst: 'Bronnen bijgewerkt' });
  });
  test('oud gewicht: probleem, met de tabs uit de server', () => {
    const b = alles({ ...vers, gewicht: '2026-12-06' });
    const o = V.oordeel(b);
    assert.equal(o.titel, 'Gewicht vraagt aandacht.');
    assert.match(o.sub, /Minder betrouwbaar: Voeding, Voortgang, Planning en Coach/);
    const st = V.vandaagStatus(b);
    assert.equal(st.probleem, true);
    assert.equal(st.tekst, 'Gewicht: verouderd');
  });
  test('mislukte Hevy-poging is rood en heet zo', () => {
    const b = alles(vers, [{ occurred_at: '2026-12-18T08:02:00Z', source: 'hevy', kind: 'ophalen', ok: false, error: '429' }]);
    const h = b.find(x => x.id === 'hevy');
    assert.deepEqual(V.chip(h), { tekst: 'Laatste poging mislukt', toon: 'bad' });
    assert.equal(V.vandaagStatus(b).toon, 'bad');
  });
  test('twee bronnen: telling in de kop', () => {
    const b = alles({ ...vers, gewicht: '2026-12-06', slaap: '2026-12-15' });
    assert.equal(V.oordeel(b).titel, '2 bronnen vragen aandacht.');
    assert.equal(V.vandaagStatus(b).tekst, 'Gewicht en Slaap lopen achter');
  });
  test('geen overzicht: geen status', () => {
    assert.equal(V.vandaagStatus(undefined), null);
  });
});

describe('gebeurtenissen', () => {
  test('lege ophaling valt weg, fouten en nieuwe data blijven', () => {
    const evs = [
      { kind: 'ophalen', source: 'hevy', ok: true, item_count: 0 },
      { kind: 'ophalen', source: 'hevy', ok: false, error: '429' },
      { kind: 'webhook', source: 'strava', ok: true, item_count: 1 },
    ];
    assert.deepEqual(V.relevant(evs).map(V.gebeurtenis), ['Ophalen mislukt: 429', 'Webhook: 1 nieuw']);
  });
  test('handmatig en coach heten ingevoerd', () => {
    assert.equal(V.gebeurtenis({ kind: 'coach', ok: true, item_count: 1 }), 'Via de coach, ingevoerd');
    assert.equal(V.gebeurtenis({ kind: 'import', ok: true, item_count: 31 }), 'CSV-import: 31 nieuw');
  });
});
