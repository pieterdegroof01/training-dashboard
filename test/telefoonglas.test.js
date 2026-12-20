'use strict';
// G12: op de telefoon is het glas echt glas (kleinere blur, sterkere tint),
// met terugval zonder backdrop-filter en bij verminderde transparantie.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
const TOKENS = read('public', 'css', 'tokens.css');
const COMP = read('public', 'css', 'components.css');

test('tokens: telefoontint in beide thema\'s en één telefoonblur', () => {
  assert.equal((TOKENS.match(/--glass-bg-phone:/g) || []).length, 2);
  assert.equal((TOKENS.match(/--chrome-bg-phone:/g) || []).length, 2);
  assert.match(TOKENS, /--glass-blur-phone:\s*blur\(\d+px\)/);
});

test('components: telefoonglas alleen binnen @supports backdrop-filter, met blur', () => {
  const i = COMP.indexOf('@supports (backdrop-filter: blur(1px))');
  assert.ok(i > -1, 'positieve @supports-blok ontbreekt');
  const block = COMP.slice(i, COMP.indexOf('@media (prefers-reduced-transparency', i));
  assert.match(block, /@media \(max-width: 768px\)/);
  assert.match(block, /backdrop-filter: var\(--glass-blur-phone\)/);
  assert.match(block, /background: var\(--glass-bg-phone\)/);
  assert.doesNotMatch(block, /--glass-bg-solid/);
});

test('components: verminderde transparantie maakt het glas na het telefoonblok dicht', () => {
  const phone = COMP.indexOf('var(--glass-blur-phone)');
  const reduced = COMP.indexOf('@media (prefers-reduced-transparency: reduce)');
  assert.ok(reduced > phone, 'reduced-transparency moet na het telefoonblok komen');
});
