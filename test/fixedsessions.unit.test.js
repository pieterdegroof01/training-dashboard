'use strict';
// M4b: vaste sessies. Normalisatie (incl. migratie van PPL-vinkjes en het oude
// patronenformulier), materialisatie in het weekplan, botsingen met het
// fietsplafond en de doorwerking in solveWeek als bestaande sessies.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeFixedSessions, applyFixedSessions, fixedSessionConflicts,
        describeFixedSessions, solveWeek } = require('../planner');
const { slot, mesoRow, planParams } = require('./helpers');

const NOW_MS = Date.UTC(2026, 6, 13); // maandag 2026-07-13
const MONDAY = '2026-07-13';

describe('normalizeFixedSessions', () => {
  test('migreert PPL-vinkjes en oude patronen, dedupliceert, laat onplanbare weg', () => {
    const legacy = [
      { day: 'monday', type: 'gym', split: 'push' },
      { day: 'Maandag', type: 'Krachttraining (Push)', description: 'PPL Push', duration: 60 },
      { day: 'wednesday', type: 'gym', split: 'legs' },
      { day: 'Donderdag', type: 'Wielrennen (buiten)', description: 'Wielrenclub — maximale blokken', duration: 90 },
      { day: 'Zaterdag', type: 'Zwemmen', duration: 45 },
      { day: 'Vrijdag', type: 'Overig', duration: 30 },
    ];
    const out = normalizeFixedSessions(legacy);
    assert.deepEqual(out.map(f => [f.day, f.modality, f.split || f.zone, f.duration]), [
      ['monday', 'strength', 'push', 60],
      ['wednesday', 'strength', 'legs', 60],
      ['thursday', 'cycling', 'Z2', 90],
    ]);
    // Uit vrije tekst wordt niets gelezen: de clubrit krijgt Z2 met reviewvlag.
    assert.equal(out[2].reviewZone, true);
    assert.ok(out.every(f => typeof f.id === 'string' && f.id.length));
  });

  test('idempotent: genormaliseerde lijst blijft gelijk', () => {
    const once = normalizeFixedSessions([{ day: 'monday', type: 'gym', split: 'Legs' },
      { day: 'friday', modality: 'running', zone: 'Z3', duration: 45, timeOfDay: '7:30' }]);
    assert.deepEqual(normalizeFixedSessions(once), once);
    assert.equal(once[1].timeOfDay, '07:30');
  });

  test('ongeldige nieuwe invoer valt weg (kracht zonder split, duur zonder zone, onbekende dag)', () => {
    assert.equal(normalizeFixedSessions([
      { day: 'monday', modality: 'strength' },
      { day: 'monday', modality: 'cycling', zone: 'Z9' },
      { day: 'someday', modality: 'cycling', zone: 'Z2' },
    ]).length, 0);
  });
});

describe('applyFixedSessions', () => {
  const fixed = normalizeFixedSessions([
    { day: 'monday', modality: 'strength', split: 'push', duration: 60 },
    { day: 'wednesday', modality: 'strength', split: 'legs', duration: 60, timeOfDay: '18:00' },
    { day: 'thursday', modality: 'cycling', zone: 'Z3', duration: 90 },
  ]);

  test('zet ze vanaf vandaag in de week, met TSS uit de IF-tabel voor duursessies', () => {
    const wp = applyFixedSessions({}, fixed, MONDAY, '2026-07-14');
    assert.equal(wp['2026-07-13'], undefined, 'maandag ligt vóór vandaag');
    assert.equal(wp['2026-07-15'][0].split, 'legs');
    assert.equal(wp['2026-07-15'][0].timeOfDay, '18:00');
    const ride = wp['2026-07-16'][0];
    assert.equal(ride.source, 'fixed');
    assert.equal(ride.type, 'cycling');
    assert.equal(ride.targetTSS, Math.round(1.5 * 0.83 * 0.83 * 100)); // ZONE_IF.Z3
  });

  test('opnieuw toepassen verdubbelt niet; gewijzigde sjabloon vervangt open instantie; uitgevoerde blijft', () => {
    let wp = applyFixedSessions({}, fixed, MONDAY, MONDAY);
    wp = applyFixedSessions(wp, fixed, MONDAY, MONDAY);
    assert.equal(wp['2026-07-16'].length, 1);

    const changed = fixed.map(f => f.modality === 'cycling' ? { ...f, duration: 120 } : f);
    wp = applyFixedSessions(wp, changed, MONDAY, MONDAY);
    assert.equal(wp['2026-07-16'][0].duration, 120);

    wp['2026-07-13'][0].completionScore = 90;
    wp = applyFixedSessions(wp, fixed, MONDAY, MONDAY);
    assert.equal(wp['2026-07-13'].length, 1);
    assert.equal(wp['2026-07-13'][0].completionScore, 90);
  });

  test('verwijderde vaste sessie verdwijnt, handmatige en plannersessies blijven', () => {
    const manual = { type: 'gym', split: 'Pull', duration: 45 };
    let wp = applyFixedSessions({ '2026-07-16': [manual] }, fixed, MONDAY, MONDAY);
    assert.equal(wp['2026-07-16'].length, 2);
    wp = applyFixedSessions(wp, [], MONDAY, MONDAY);
    assert.deepEqual(wp['2026-07-16'], [manual]);
    assert.equal(wp['2026-07-15'], undefined);
  });
});

describe('fixedSessionConflicts', () => {
  test('clubrit Z3 op de dag na vaste legs botst (plafond Z2); Z2 niet; twee dagen later Z3 mag', () => {
    const base = [{ day: 'wednesday', modality: 'strength', split: 'legs' }];
    const z3 = normalizeFixedSessions([...base, { day: 'thursday', modality: 'cycling', zone: 'Z3', duration: 90 }]);
    const c = fixedSessionConflicts(z3);
    const rideId = z3.find(f => f.modality === 'cycling').id;
    assert.equal(c[rideId].maxZone, 2);
    assert.equal(c[rideId].reason, 'legs_z2', 'vaste legs zonder Hevy-historie gelden als zware beensessie (C5m)');
    assert.deepEqual(fixedSessionConflicts([...base, { day: 'thursday', modality: 'cycling', zone: 'Z2', duration: 90 }]), {});
    assert.deepEqual(fixedSessionConflicts([...base, { day: 'friday', modality: 'cycling', zone: 'Z3', duration: 90 }]), {});
  });

  test('legs op zondag raakt maandag van de volgende week', () => {
    const list = normalizeFixedSessions([
      { day: 'sunday', modality: 'strength', split: 'legs' },
      { day: 'monday', modality: 'cycling', zone: 'Z4', duration: 60 },
    ]);
    const rideId = list.find(f => f.modality === 'cycling').id;
    assert.equal(fixedSessionConflicts(list)[rideId].maxZone, 2);
  });
});

describe('solveWeek met vaste sessies als bestaande sessies', () => {
  test('vaste legs tellen als kracht- en legsbudget, sturen het plafond, vaste rit telt af van het TSS-doel', () => {
    const fixed = normalizeFixedSessions([
      { day: 'monday', modality: 'strength', split: 'legs', duration: 60 },
      { day: 'thursday', modality: 'cycling', zone: 'Z3', duration: 90 },
    ]);
    const existing = applyFixedSessions({}, fixed, MONDAY, MONDAY);
    const meso = mesoRow({
      phase: 'build', dominant_type: 'ftp', dominant_modality: 'cycling',
      strength_sessions: 2, running_minutes_cap: 0, endurance_tss_target: 300,
    });
    const slots = [
      slot({ date: '2026-07-14', modalities: ['cycling', 'strength'], minutes: 90, hour: '18:00' }),
      slot({ date: '2026-07-15', modalities: ['cycling'], minutes: 90, hour: '18:00' }),
      slot({ date: '2026-07-16', modalities: ['cycling'], minutes: 90, hour: '18:00' }),
      slot({ date: '2026-07-17', modalities: ['strength', 'cycling'], minutes: 90, hour: '18:00' }),
    ];
    const state = { ftp: 250, thresholdPace: null, runBaseline: null, runAcwr: null };
    const r = solveWeek(meso, slots, state, existing, planParams(), NOW_MS);

    const placed = Object.values(r.sessions).flat();
    const strength = placed.filter(s => s.type === 'strength');
    assert.equal(strength.length, 1, 'één vaste kracht + één geplande = doel 2');
    assert.notEqual(strength[0].split, 'legs', 'legsbudget is al op door de vaste legs');
    // Sinds KR2 kiest de planner het dinsdagvak voor kracht (die rit mocht toch
    // alleen Z2, canon:INT-13); woensdag toont het plafond van de vaste legs.
    assert.equal(strength[0].split, 'upper');
    assert.equal(r.diagnostics.zoneCeilings['2026-07-15'], 3, 'twee dagen na vaste legs: Z3');
    assert.equal(r.sessions['2026-07-16'], undefined, 'donderdag is al bezet door de vaste rit');
    const plannedTSS = placed.filter(s => s.type === 'cycling').reduce((a, s) => a + (s.targetTSS || 0), 0);
    assert.ok(plannedTSS <= 300 - existing['2026-07-16'][0].targetTSS + 5, `geplande TSS ${plannedTSS} houdt rekening met de vaste rit`);
  });
});

test('describeFixedSessions geeft een leesbare regel zonder vrije tekst', () => {
  assert.equal(describeFixedSessions([{ day: 'Donderdag', type: 'Wielrennen (buiten)', description: 'geheim', duration: 90 }]),
    'do: fietsen duur z2 90 min');
});
