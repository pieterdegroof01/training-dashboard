'use strict';
// Eén naam per training op Doelen, Week, Vandaag en Maak je plan (public/js/session-name.js),
// en de doelnaam die meegaat bij een andere afstand (goal-form.nameForPreset).
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { name, effort, lower } = require('../public/js/session-name');
const { nameForPreset } = require('../public/js/goal-form');
const planGoal = require('../public/js/plan-goal');
const { invoer, SITUATIES } = require('./plan-scenarios');
const { planToGoal } = require('../planWeek');

const lees = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const n = (title, type = 'cycling', x = {}) => name({ title, type, ...x });

describe('naam van een training', () => {
  test('plannertitels worden gewone woorden, zonder duur en zone', () => {
    const gevallen = [
      ['Duur Z2 70min', 'cycling', 'Rustige duurrit'], ['Duur Z2 45min', 'running', 'Rustige duurloop'],
      ['Herstel Z1 42min', 'cycling', 'Herstelrit'], ['Back-to-back: Duur Z2 180min', 'cycling', 'Back-to-back: Rustige duurrit'],
      ['Drempel Z4 4×8min', 'cycling', 'Drempel 4 × 8 min'], ['Kort: VO2max Z5 2×4min', 'cycling', 'Kort: VO2max 2 × 4 min'],
      ['Lange rit Z2 180min met tempo', 'cycling', 'Lange rit met tempo'], ['Opener 40min met 3×1min', 'cycling', 'Opener met 3 × 1 min'],
      ['VO2max 30/15 3×8min', 'cycling', 'VO2max 30/15 3 × 8 min'], ['Maximaal 6×0.5min + starts', 'cycling', 'Maximaal 6 × 0,5 min + starts'],
      ['Drempel 4:44-5:05/km 4×6min + 6 min Z2', 'running', 'Drempel 4 × 6 min + 6 min rustig'],
      ['Rustige loop 40min op gevoel', 'running', 'Rustige loop'], ['Rustige loop 20min aaneen', 'running', 'Rustige loop 20 min aaneen'],
      ['Lopen en wandelen 6×1,5min', 'running', 'Lopen en wandelen 6 × 1,5 min'],
      ['Fietsen duur Z2', 'cycling', 'Rustige duurrit'], ['Hardlopen herstel Z1', 'running', 'Herstelloop'], ['Fietsen drempel Z4', 'cycling', 'Drempel'],
    ];
    for (const [titel, type, verwacht] of gevallen) assert.equal(n(titel, type), verwacht, titel);
  });
  test('eigen namen blijven letterlijk staan', () => {
    assert.equal(n('Kracht Benen Z2 3×10min', 'strength'), 'Kracht Benen Z2 3×10min');
    assert.equal(n('Morning Ride Z2 60min'), 'Morning Ride Z2 60min');
    assert.equal(n('Tempo run Z3 40min', 'running', { unplanned: true }), 'Tempo run Z3 40min');
  });
  test('zonder titel', () => {
    assert.equal(name({ type: 'gym', split: 'Legs' }), 'Kracht benen');
    assert.equal(name({ type: 'custom', description: 'Yoga' }), 'Yoga');
    assert.equal(name({ type: 'running' }), 'Hardlopen');
    assert.equal(name({ type: 'Rest' }), 'Rust');
  });
  test('midden in een zin', () => {
    assert.equal(lower('Rustige duurrit'), 'rustige duurrit');
    assert.equal(lower('VO2max 5 × 4 min'), 'VO2max 5 × 4 min');
  });
  test('zone staat ernaast', () => {
    const blok = (zone, x) => ({ type: 'work', zone, duration: 10, ...x });
    assert.equal(effort({ type: 'cycling', title: 'Duur Z2 70min', blokken: [blok('Z2')] }), 'zone 2');
    assert.equal(effort({ type: 'running', title: 'Drempel 4×6min + 6 min Z2', blokken: [blok('Z4', { herhalingen: 4 }), blok('Z2')] }), 'zone 4');
    assert.equal(effort({ type: 'cycling', title: 'Duur Z2 70min', blokken: [blok('Z2', { opGevoel: true })] }), 'zone 2, op gevoel');
    assert.equal(effort({ type: 'running', title: 'Rustige loop 40min op gevoel', blokken: [blok('Z1', { opGevoel: true })] }), 'op gevoel');
    assert.equal(effort({ type: 'cycling', title: 'Duur Z2 70min' }), 'zone 2');
    assert.equal(effort({ type: 'strength', split: 'legs' }), '');
  });
  test('elk echt plan: geen zonecode, geen minuten zonder spatie, en korte vorm en volle training gelijk', () => {
    let aantal = 0;
    for (const naam of Object.keys(SITUATIES)) {
      const v = invoer(naam);
      if (!v.rows.length) continue;
      const { weekPlan } = planToGoal({ ...v.input, rows: v.rows, from: v.rows[0].week_start, slotsFor: v.slotsFor, weekPlan: {} });
      for (const s of Object.values(weekPlan).flat()) {
        if (s.type === 'strength') continue;
        aantal++;
        const uit = name(s);
        assert.doesNotMatch(uit, /\bZ\d|\dmin|\/km|\s{2}/, s.title + ' werd ' + uit);
        assert.ok(effort(s), 'geen zone of gevoel bij ' + s.title);
        assert.equal(name({ type: s.type, title: s.title, duration: s.duration, session_type: s.sessionType }), uit);
      }
    }
    assert.ok(aantal > 200, String(aantal));
  });
  test('alle schermen gebruiken dezelfde functie', () => {
    assert.equal(planGoal.name, name);
    const app = lees('public/js/app.js'), html = lees('public/index.html');
    assert.ok(html.indexOf('/js/goal-form.js') < html.indexOf('/js/plan-goal.js'));
    assert.ok(html.indexOf('/js/session-name.js') > 0 && html.indexOf('/js/session-name.js') < html.indexOf('/js/plan-goal.js'));
    for (const fn of ['vdRenderSession', '_wkSession', 'openWeekSession']) {
      const van = app.indexOf('function ' + fn + '('), code = app.slice(van, app.indexOf('\n}\n', van));
      assert.match(code, /sesName/, fn);
      assert.doesNotMatch(code, /\b(s|ses|x)\.(title|titel)\b/, fn);
    }
  });
});

describe('doelnaam bij een andere afstand', () => {
  test('een naam die alleen de afstand noemt gaat mee', () => {
    for (const oud of ['10 km', '10km', '10K', '12 km', '10 kilometer']) assert.equal(nameForPreset(oud, '5k'), '5 km', oud);
    assert.equal(nameForPreset('Marathon', 'half_marathon'), 'Halve marathon');
    assert.equal(nameForPreset('halve marathon', '10k'), '10 km');
  });
  test('een eigen naam blijft', () => {
    for (const eigen of ['Singelloop', '10 km Rotterdam', 'Marathon Berlijn', '', null]) assert.equal(nameForPreset(eigen, '5k'), eigen);
    assert.equal(nameForPreset('10 km', 'trail'), '10 km');
    assert.equal(nameForPreset('40 km', 'time_trial'), '40 km');
  });
});
