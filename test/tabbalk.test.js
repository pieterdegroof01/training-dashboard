'use strict';
// Tabbalk op telefoon (G8): showTab() zet .active op de knop van de geopende tab.
// Stond de tabbalk ná app.js, dan vond showTab() bij het laden geen knoppen en
// bleef de hardgecodeerde Vandaag-knop oplichten op elke andere tab.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

test('tabbalk staat vóór app.js, zodat showTab() hem bij het laden vindt', () => {
  const nav = HTML.indexOf('<nav class="bottom-nav">');
  const app = HTML.indexOf('<script src="/js/app.js">');
  assert.ok(nav > 0 && app > 0);
  assert.ok(nav < app);
});

test('geen tabbalkknop is vooraf actief; dat bepaalt showTab()', () => {
  const nav = HTML.slice(HTML.indexOf('<nav class="bottom-nav">'), HTML.indexOf('</nav>', HTML.indexOf('<nav class="bottom-nav">')));
  assert.doesNotMatch(nav, /class="bn-item active"/);
  assert.equal((nav.match(/class="bn-item"/g) || []).length, 6);
});
