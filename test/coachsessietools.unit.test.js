'use strict';
// Coach-gaten §4: sessie-inhoud, uitvoering, progressie en canon als alleen-lezen tools.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { runReadTool, executionCore, canonSections } = require('../coachTools');
const { computeProgressionLevels } = require('../planner');

const today = '2026-12-21';
const overUnder = {
  type: 'cycling', source: 'planner', title: 'Over-unders', sessionType: 'threshold', targetTSS: 82, duration: 70,
  workout: { id: 'fiets-ou-3x9', naam: 'Over-unders 3x9', familie: 'over_under', niveau: 4, energiesysteem: 'drempel', doelniveau: 4 },
  blokken: [
    { type: 'warmup', zone: 'Z1', duration: 15, wattMin: 100, wattMax: 150 },
    { type: 'work', zone: 'Z4', duration: 9, wattMin: 250, wattMax: 270, herhalingen: 3,
      herstelBlok: { duration: 4, zone: 'Z1', wattMin: 100, wattMax: 150 }, structuur: '2 min boven de drempel, direct 3 min net onder de drempel' },
    { type: 'cooldown', zone: 'Z1', duration: 10, wattMin: 100, wattMax: 150 },
  ],
  completionScore: 4, actualDuration: 72, actualTSS: 85, matchedActivityId: 99, stravaRpe: 7, rpe: 8,
  execution: { uitkomst: 'gehaald', bron: 'stream', gehaald: 3, totaal: 3,
    herhalingen: [{ doel: [250, 270], gemiddeld: 262.4, status: 'binnen' }, { doel: [250, 270], gemiddeld: 258, status: 'binnen' }, { doel: [250, 270], gemiddeld: 251, status: 'binnen' }] },
};
const run = {
  type: 'running', source: 'planner', title: 'Drempelloop', duration: 45, targetTSS: 55,
  workout: { id: 'loop-cruise', naam: 'Cruise-intervallen', familie: 'cruise', niveau: 3, energiesysteem: 'drempel', sport: 'loop' },
  blokken: [{ type: 'work', zone: 'Z4', duration: 6, paceMinSec: 255, paceMaxSec: 270, herhalingen: 4, herstelBlok: { duration: 2, zone: 'Z1', paceMinSec: 360, paceMaxSec: 420 } }],
  completionScore: 3, matchedActivityId: 100,
  execution: { uitkomst: 'deels', bron: 'stream', gehaald: 2, totaal: 4, herhalingen: [{ doel: [1000 / 270, 1000 / 255], gemiddeld: 1000 / 262, status: 'binnen' }] },
};
const weekPlan = {
  '2026-12-16': [overUnder],
  '2026-12-18': [{ type: 'gym', split: 'Push', duration: 60, missed: true }, run],
  '2026-12-22': [{ type: 'cycling', source: 'fixed', title: 'Clubrit', duration: 150, targetTSS: 120, blokken: [] }],
};
const progressionLog = [
  { datum: '2026-11-20', workoutId: 'fiets-ou-2x8', familie: 'over_under', systeem: 'fiets:drempel', niveau: 3, basis: 3, uitkomst: 'gehaald', rpe: 7 },
  { datum: '2026-12-16', workoutId: 'fiets-ou-3x9', familie: 'over_under', systeem: 'fiets:drempel', niveau: 4, basis: 4, uitkomst: 'gehaald', rpe: 8 },
  { datum: '2026-12-18', workoutId: 'loop-cruise', familie: 'cruise', systeem: 'loop:drempel', niveau: 3, basis: 3, uitkomst: 'deels', rpe: null },
];
const data = { weekPlan, progressionLog, todayISO: today, canonText: fs.readFileSync(path.join(__dirname, '..', 'docs', 'PeakForm_Trainingstheorie.md'), 'utf8') };

describe('haal_sessie_inhoud', () => {
  test('blokken, workout en uitvoering van een uitgevoerde fietssessie', () => {
    const r = runReadTool('haal_sessie_inhoud', { van: '2026-12-16' }, data);
    assert.equal(r.aantal, 1);
    const s = r.sessies[0];
    assert.equal(s.sessie, 0);
    assert.deepEqual(s.workout, { naam: 'Over-unders 3x9', familie: 'over_under', niveau: 4, energiesysteem: 'drempel', doelniveau: 4 });
    assert.deepEqual(s.blokken[1], { soort: 'work', zone: 'Z4', duur_min: 9, watt: [250, 270], herhalingen: 3,
      herstel: { duur_min: 4, zone: 'Z1', watt: [100, 150] }, structuur: '2 min boven de drempel, direct 3 min net onder de drempel' });
    assert.equal(s.status, 'uitgevoerd');
    assert.equal(s.uitvoering.rpe, 8);            // tik in PeakForm wint van Strava
    assert.equal(s.uitvoering.rpe_bron, 'PeakForm');
    assert.equal(s.uitvoering.herhalingen_oordeel.uitkomst, 'gehaald');
    assert.equal(s.uitvoering.herhalingen_oordeel.eenheid, 'watt');
    assert.equal(s.uitvoering.herhalingen_oordeel.herhalingen[0].gemiddeld, 262.4);
  });
  test('loopsessie: tempo als m:ss per km, gemist en één sessie per nummer', () => {
    const r = runReadTool('haal_sessie_inhoud', { van: '2026-12-18' }, data);
    assert.equal(r.sessies[0].status, 'gemist');
    assert.equal(r.sessies[0].uitvoering, undefined);
    const loop = r.sessies[1];
    assert.deepEqual(loop.blokken[0].tempo_per_km, ['4:15', '4:30']);
    assert.deepEqual(loop.blokken[0].herstel.tempo_per_km, ['6:00', '7:00']);
    assert.equal(loop.uitvoering.herhalingen_oordeel.eenheid, 'tempo per km');
    assert.deepEqual(loop.uitvoering.herhalingen_oordeel.herhalingen[0], { doel: ['4:30', '4:15'], gemiddeld: '4:22', status: 'binnen' });
    const een = runReadTool('haal_sessie_inhoud', { van: '2026-12-18', sessie: 1 }, data);
    assert.equal(een.aantal, 1);
    assert.equal(een.sessies[0].titel, 'Drempelloop');
  });
  test('periode, vaste sessie en fouten', () => {
    const r = runReadTool('haal_sessie_inhoud', { van: '2026-12-15', tot: '2026-12-22' }, data);
    assert.deepEqual(r.sessies.map(s => s.datum), ['2026-12-16', '2026-12-18', '2026-12-18', '2026-12-22']);
    assert.equal(r.sessies[3].vast, true);
    assert.equal(r.sessies[3].status, 'gepland');
    assert.match(runReadTool('haal_sessie_inhoud', { van: '2026-12-01', tot: '2026-12-31' }, data).fout, /langer dan 14/);
    assert.match(runReadTool('haal_sessie_inhoud', { van: '2026-12-16', tot: '2026-12-18', sessie: 0 }, data).fout, /één dag/);
    assert.match(runReadTool('haal_sessie_inhoud', { van: '2026-12-16', sessie: 5 }, data).fout, /geen sessie/);
  });
});

describe('haal_progressie en vaste regel', () => {
  test('niveaus zoals de planner ze rekent, log nieuwste eerst met workoutnaam', () => {
    const r = runReadTool('haal_progressie', {}, data);
    const ref = computeProgressionLevels(progressionLog, today);
    assert.equal(r.niveaus['fiets:drempel'].niveau, ref['fiets:drempel'].niveau);
    assert.equal(r.niveaus['loop:drempel'].herhaal_workout, 'loop-cruise');
    assert.deepEqual(r.log.map(e => e.datum), ['2026-12-18', '2026-12-16', '2026-11-20']);
    assert.equal(r.log[1].workout, 'Over-unders 3x9');
    assert.equal(r.log[2].workout, 'fiets-ou-2x8');   // niet meer in het weekplan: id
    const f = runReadTool('haal_progressie', { systeem: 'fiets:drempel', aantal: 1 }, data);
    assert.deepEqual(Object.keys(f.niveaus), ['fiets:drempel']);
    assert.equal(f.log.length, 1);
    assert.ok(runReadTool('haal_progressie', { systeem: 'zwem' }, data).systemen.includes('loop:drempel'));
    assert.match(runReadTool('haal_progressie', {}, { ...data, progressionLog: [] }).fout, /nog geen/);
  });
  test('executionCore: laatste 14 dagen, hooguit drie', () => {
    const c = executionCore(progressionLog, weekPlan, today);
    assert.deepEqual(c.map(e => e.datum), ['2026-12-18', '2026-12-16']);
    assert.deepEqual(c[1], { datum: '2026-12-16', workout: 'Over-unders 3x9', familie: 'over_under', systeem: 'fiets:drempel', niveau: 4, uitkomst: 'gehaald', rpe: 8 });
    assert.deepEqual(executionCore([], {}, today), []);
  });
});

describe('haal_canon', () => {
  test('zonder sectie de koppen, met (deel van) kop de sectietekst', () => {
    const koppen = runReadTool('haal_canon', {}, data).secties;
    assert.ok(koppen.includes('Readiness Score'));
    assert.equal(koppen.length, canonSections(data.canonText).length);
    const r = runReadTool('haal_canon', { sectie: 'intervalformats' }, data);
    assert.equal(r.sectie, 'Intervalformats in de workoutbibliotheek');
    assert.ok(r.inhoud.startsWith('## Intervalformats'));
    assert.ok(!r.inhoud.includes('## Concurrent training'));
    assert.match(runReadTool('haal_canon', { sectie: 'banaan' }, data).fout, /geen sectie/);
    assert.match(runReadTool('haal_canon', { sectie: 'e' }, data).fout, /meerdere/);
    assert.match(runReadTool('haal_canon', {}, { canonText: '' }).fout, /niet beschikbaar/);
  });
});
