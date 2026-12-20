'use strict';
// P4 coachprofiel: één extractie over een volledig eerder gesprek.
const test = require('node:test');
const assert = require('node:assert');
const coachMemory = require('../coachMemory');

test('transcriptinvoer bevat het hele gesprek en het huidige geheugen', () => {
  const input = coachMemory.transcriptExtractionInput(
    [{ id: 4, category: 'voorkeur', fact: 'Traint liever \'s ochtends.' }],
    [
      { role: 'user', content: 'Ik ben 1,86 m.' },
      { role: 'assistant', content: 'Genoteerd.' },
      { role: 'user', content: '  ' },
      { role: 'user', content: 'Ik fiets sinds 2019.' },
    ],
  );
  assert.match(input, /HUIDIG GEHEUGEN\n\[4\] \(voorkeur\)/);
  assert.match(input, /VOLLEDIG GESPREK\nAtleet: Ik ben 1,86 m\.\n\nCoach: Genoteerd\.\n\nAtleet: Ik fiets sinds 2019\./);
  assert.doesNotMatch(input, /LAATSTE BEURT/);
});

test('systeemprompt nalopen staat meer operaties toe dan per beurt', () => {
  assert.ok(coachMemory.EXTRACTION_SYSTEM_TRANSCRIPT.includes(`Hoogstens ${coachMemory.MAX_OPS_TRANSCRIPT} operaties.`));
  assert.ok(coachMemory.EXTRACTION_SYSTEM_TRANSCRIPT.includes('volledig eerder gesprek'));
});

test('validateOps begrenst op maxOps', () => {
  const raw = Array.from({ length: 12 }, (_, i) => ({ op: 'toevoegen', feit: `Feit nummer ${i + 1} over de atleet.`, categorie: 'achtergrond' }));
  assert.strictEqual(coachMemory.validateOps(raw, []).ops.length, coachMemory.MAX_OPS);
  assert.strictEqual(coachMemory.validateOps(raw, [], { maxOps: coachMemory.MAX_OPS_TRANSCRIPT }).ops.length, coachMemory.MAX_OPS_TRANSCRIPT);
});
