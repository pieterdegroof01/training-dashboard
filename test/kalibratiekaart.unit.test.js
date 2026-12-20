'use strict';
// Kalibratie-kaart op Instellingen: zonder data een nette lege staat in plaats
// van "Mediaan over undefined ritten".
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
const start = src.indexOf('function calibrationInfoHtml(r) {');
const end = src.indexOf('\n}\n', start) + 2;
const calibrationInfoHtml = new Function(src.slice(start, end) + '\nreturn calibrationInfoHtml;')();

test('zonder kalibratiedata: lege staat, geen undefined', () => {
  for (const r of [{}, { factor: 1.0 }, { factor: 1.0, count: 0, reliable: false }, { count: null }]) {
    const html = calibrationInfoHtml(r);
    assert.ok(html.includes('pl-empty'), JSON.stringify(r));
    assert.ok(!/undefined|NaN|null/.test(html), html);
    assert.ok(!html.includes('Mediaan'), html);
  }
});

test('1-2 ritten: standaardfactor met telling, geen mediaan', () => {
  const html = calibrationInfoHtml({ factor: 1.0, count: 2, reliable: false });
  assert.ok(html.includes('1,00'));
  assert.ok(html.includes('2 van minimaal 3'));
  assert.ok(!html.includes('Mediaan'));
});

test('genoeg ritten: mediaan en betrouwbaar-chip', () => {
  const html = calibrationInfoHtml({ factor: 0.873, count: 7, reliable: true });
  assert.ok(html.includes('0,87'));
  assert.ok(html.includes('Mediaan over 7 ritten'));
  assert.ok(html.includes('pf-chip--ok'));
});
