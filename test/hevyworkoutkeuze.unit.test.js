'use strict';
// M4e: eigen Hevy-workout als keuze bij een krachtsessie. Beenwerk telt op de
// echte sets, nooit op de naam (Anterior en Posterior zeggen niets over benen).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../engine');
const P = require('../public/js/strength-session');
const { normalizeFixedSessions, applyFixedSessions, fixedSessionConflicts, describeFixedSessions, solveWeek } = require('../planner');
const { slot, mesoRow, planParams } = require('./helpers');

const T = {
  rdl: { title: 'Romanian Deadlift (Barbell)', primary: 'hamstrings', secondary: ['glutes'] },
  bench: { title: 'Bench Press (Barbell)', primary: 'chest', secondary: ['triceps'] },
};
const w = (title, routine_id, start_time, id, n = 8) => ({ title, routine_id, start_time,
  exercises: [{ exercise_template_id: id, title: T[id].title, sets: Array.from({ length: n }, () => ({ type: 'normal', reps: 8, weight_kg: 80, rpe: 8 })) }] });
const NOW = Date.UTC(2026, 6, 13); // maandag
const MONDAY = '2026-07-13';
const WORKOUTS = [
  w('Posterior', 'r1', '2026-04-20T16:00:00Z', 'rdl'), // ouder dan zes weken
  w('Push', 'r2', '2026-07-01T16:00:00Z', 'bench'),
  w('push ', 'r3', '2026-07-08T16:00:00Z', 'bench'),
  w('Oud', 'r9', '2025-10-01T16:00:00Z', 'bench'),
];
const history = engine.legLoadHistory(WORKOUTS, T);
const POSTERIOR = { day: 'monday', modality: 'strength', hevyTitle: 'Posterior', hevyRoutineId: 'r1', duration: 70 };

test('keuzelijst: één per naam, laatste eerst, ouder dan een half jaar weg, met beenbelasting', () => {
  const o = engine.hevyWorkoutOptions(history, NOW);
  assert.deepEqual(o.map(x => [x.title, x.routineId, x.count, x.legLoadClass]),
    [['push', 'r3', 2, 'light'], ['Posterior', 'r1', 1, 'heavy']]);
});

test('vaste sessie bewaart de workout, zonder split, met een bruikbaar id', () => {
  const [f] = normalizeFixedSessions([POSTERIOR]);
  assert.deepEqual(f, { id: 'fx-monday-strength-hevy-posterior', day: 'monday', modality: 'strength', duration: 70, hevyTitle: 'Posterior', hevyRoutineId: 'r1' });
  assert.deepEqual(normalizeFixedSessions([f]), [f]);
  assert.equal(normalizeFixedSessions([POSTERIOR, { ...POSTERIOR, hevyTitle: 'Anterior' }, POSTERIOR]).length, 2);
  assert.equal(describeFixedSessions([f]), 'ma: kracht posterior 70 min');
  const s = applyFixedSessions({}, [f], MONDAY, MONDAY)[MONDAY][0];
  assert.deepEqual([s.title, s.hevyTitle, s.hevyRoutineId, s.split], ['Kracht Posterior', 'Posterior', 'r1', undefined]);
});

test('beenbelasting volgt de workout, ook als die langer dan zes weken geleden is', () => {
  const ride = { day: 'tuesday', modality: 'cycling', zone: 'Z4', duration: 60 };
  assert.equal(Object.values(fixedSessionConflicts([POSTERIOR, ride], history, NOW))[0].maxZone, 2);
  assert.deepEqual(fixedSessionConflicts([{ ...POSTERIOR, hevyTitle: 'Push', hevyRoutineId: 'r2' }, ride], history, NOW), {});
  // De naam wint nooit: een workout "Leg day" zonder beensets is geen beensessie.
  const h = engine.legLoadHistory([w('Leg day', null, '2026-07-08T16:00:00Z', 'bench')], T);
  assert.equal(engine.isPlannedLegsSession({ type: 'strength', hevyTitle: 'Leg day', title: 'Kracht Leg day' }, h), false);
  assert.equal(engine.isPlannedLegsSession({ type: 'strength', split: 'legs' }, h), true);
});

test('solveWeek: Posterior gebruikt het legsbudget en stuurt het fietsplafond', () => {
  const existing = applyFixedSessions({}, [POSTERIOR], MONDAY, MONDAY);
  const meso = mesoRow({ phase: 'build', dominant_type: 'ftp', dominant_modality: 'cycling', strength_sessions: 2, running_minutes_cap: 0, endurance_tss_target: 300 });
  const slots = [
    slot({ date: '2026-07-14', modalities: ['cycling'], minutes: 90, hour: '18:00' }),
    slot({ date: '2026-07-17', modalities: ['strength'], minutes: 90, hour: '18:00' }),
  ];
  const state = { ftp: 250, thresholdPace: null, runBaseline: null, runAcwr: null, lastWeekRunMinutes: 0, hevyWorkouts: WORKOUTS, templatesById: T };
  const r = solveWeek(meso, slots, state, existing, planParams(), NOW);
  const strength = Object.values(r.sessions).flat().filter(s => s.type === 'strength');
  assert.equal(strength.length, 1);
  assert.notEqual(strength[0].split, 'legs');
  assert.equal(r.diagnostics.zoneCeilings['2026-07-14'], 2);
});

test('Vandaag toont de vorige keer van precies die workout', () => {
  const r = P.previous({ type: 'strength', hevyTitle: 'Posterior' }, WORKOUTS, NOW);
  assert.deepEqual([r.label, r.date, r.exercises.length], ['Posterior', '2026-04-20', 1]);
});
