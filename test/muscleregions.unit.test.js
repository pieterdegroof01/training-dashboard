'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { weeklyMuscleRegionVolume } = require('../engine');

const tpl = {
  bench: { title: 'Bench Press', primary: 'chest', secondary: ['triceps', 'shoulders'] },
  squat: { title: 'Squat', primary: 'quadriceps', secondary: ['glutes', 'hamstrings'] },
};
const NOW = Date.parse('2026-12-16T10:00:00Z'); // woensdag
const set = type => ({ type, weight_kg: 50, reps: 8 });

test('werksets per spiergroep op template-spier, warming-ups tellen niet', () => {
  const w = [{ start_time: '2026-12-15T17:00:00Z', exercises: [
    { title: 'Bench Press', exercise_template_id: 'bench', sets: [set('warmup'), set('normal'), set('normal'), set('failure')] },
    { title: 'Squat', exercise_template_id: 'squat', sets: [set('normal'), set('normal')] },
  ] }];
  const r = weeklyMuscleRegionVolume(w, tpl, NOW);
  const by = Object.fromEntries(r.regions.map(x => [x.key, x]));
  assert.equal(r.sessions, 1);
  assert.equal(by.chest.sets, 3);
  assert.equal(by.arms.sets, 1.5);
  assert.equal(by.shoulders.sets, 1.5);
  // quads primair + glutes/hamstrings secundair in dezelfde regio: hoogste gewicht, niet opgeteld
  assert.equal(by.legs.sets, 2);
  assert.equal(by.arms.exercises[0].role, 'secondary');
});

test('alleen de lopende week (ma t/m vandaag, Amsterdam) en onbekende templates apart', () => {
  const w = [
    { start_time: '2026-12-13T17:00:00Z', exercises: [{ title: 'Squat', exercise_template_id: 'squat', sets: [set('normal')] }] },
    { start_time: '2026-12-14T08:00:00Z', exercises: [{ title: 'Kabel X', exercise_template_id: 'onbekend', sets: [set('normal')] }] },
  ];
  const r = weeklyMuscleRegionVolume(w, tpl, NOW);
  assert.equal(r.weekStart, '2026-12-14');
  assert.equal(r.sessions, 1);
  assert.deepEqual(r.unmapped, ['Kabel X']);
  assert.equal(r.regions.find(x => x.key === 'legs').sets, 0);
});
