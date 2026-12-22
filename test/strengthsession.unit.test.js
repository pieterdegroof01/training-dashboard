'use strict';
// Sessietegel op een krachtdag: beste werkset van de vorige training van dezelfde split.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../public/js/strength-session');

const TODAY = Date.parse('2026-12-17T00:00:00Z');
const w = (title, start_time, sets) => ({ title, start_time, exercises: [{ title: 'Oefening', sets }] });

test('kiest de laatste workout van dezelfde split, niet die van vandaag', () => {
  const r = P.previous({ type: 'strength', split: 'legs' }, [
    w('Legs', '2026-12-17T08:00:00Z', [{ weight_kg: 200, reps: 1 }]),
    w('Legs', '2026-12-03T08:00:00Z', [{ weight_kg: 100, reps: 8 }]),
    w('Push', '2026-12-14T08:00:00Z', [{ weight_kg: 80, reps: 8 }]),
    w('Legs', '2026-12-10T08:00:00Z', [{ weight_kg: 110, reps: 8 }]),
  ], TODAY);
  assert.equal(r.date, '2026-12-10');
  assert.equal(r.exercises[0].best, '110 kg × 8');
  assert.equal(r.label, 'beendag');
});

test('push en pull zijn verschillende dagen', () => {
  const r = P.previous({ split: 'push' }, [w('Pull', '2026-12-10T08:00:00Z', [{ weight_kg: 60, reps: 8 }])], TODAY);
  assert.deepEqual(r.exercises, []);
  assert.equal(r.label, 'pushdag');
});

test('warming-ups tellen niet mee; bij gelijk gewicht wint de set met meer herhalingen', () => {
  const r = P.previous({ title: 'Kracht benen' }, [w('Leg day', '2026-12-10T08:00:00Z', [
    { type: 'warmup', weight_kg: 180, reps: 3 }, { type: 'normal', weight_kg: 172.5, reps: 6 },
    { type: 'normal', weight_kg: 172.5, reps: 8 }, { type: 'normal', weight_kg: 160, reps: 12 }])], TODAY);
  assert.deepEqual(r.exercises[0], { name: 'Oefening', sets: 3, best: '172,5 kg × 8' });
});

test('lichaamsgewicht en tijd krijgen geen kilo', () => {
  assert.equal(P.setLabel(P.bestSet([{ weight_kg: null, reps: 9 }, { weight_kg: null, reps: 12 }])), '12 herh.');
  assert.equal(P.setLabel({ weight_kg: 0, reps: null, duration_seconds: 45 }), '45 s');
});

test('onbekende split geeft niets', () => {
  assert.equal(P.previous({ type: 'strength', title: 'Kracht' }, [], TODAY), null);
});

test('beendag met een eigen naam telt op de beenbelasting uit de engine', () => {
  const sets = [{ weight_kg: 100, reps: 8 }];
  const r = P.previous({ split: 'legs' }, [
    { ...w('Anterior', '2026-12-15T08:00:00Z', sets), feed: { legLoadClass: 'light' } },
    { ...w('Posterior', '2026-12-13T08:00:00Z', sets), feed: { legLoadClass: 'very_heavy' } },
    w('Legs', '2026-12-01T08:00:00Z', sets),
  ], TODAY);
  assert.equal(r.via, 'Posterior');
  assert.equal(r.date, '2026-12-13');
});
