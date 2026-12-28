'use strict';
// Statische assertions op de tokenextractie (U2b): leest enkel van schijf,
// requiret server.js niet (die start bij require een luisterende poort).

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

const TOKENS_CSS = read('public', 'css', 'tokens.css');
const STYLE_CSS = read('public', 'css', 'style.css');
const LANDING_CSS = read('public', 'css', 'landing.css');

// Een custom property is gedefinieerd als declaratie (--x: ...) of als registratie
// met @property --x { initial-value: ... } (geregistreerd, dus animeerbaar).
function tokenNames(css) {
  return [
    ...[...css.matchAll(/^\s*(--[a-z0-9-]+):/gm)].map(m => m[1]),
    ...[...css.matchAll(/@property\s+(--[a-z0-9-]+)\s*\{/g)].map(m => m[1]),
  ];
}

function topLevelBlock(css, selectorRegex) {
  const match = css.match(selectorRegex);
  return match ? match[1] : null;
}

describe('public/css/tokens.css', () => {
  test('bestaat en bevat zowel een :root- als een [data-theme="dark"]-blok', () => {
    assert.match(TOKENS_CSS, /:root\s*\{/);
    assert.match(TOKENS_CSS, /\[data-theme="dark"\]\s*\{/);
  });

  test('bevat minstens de kerntokens die style.css en landing.css delen', () => {
    for (const name of ['--bg', '--surface', '--text', '--muted', '--accent', '--accent2', '--border']) {
      assert.ok(tokenNames(TOKENS_CSS).includes(name), `${name} ontbreekt in tokens.css`);
    }
  });
});

describe('style.css bevat geen custom-property-definities meer', () => {
  test('geen enkele --naam: declaratie', () => {
    assert.strictEqual(tokenNames(STYLE_CSS).length, 0, `nog gevonden: ${tokenNames(STYLE_CSS).join(', ')}`);
  });
});

describe('landing.css herdefinieert geen enkel token dat al in tokens.css staat', () => {
  test('het :root, [data-theme="light"]-blok bevat geen tokens.css-namen', () => {
    const block = topLevelBlock(LANDING_CSS, /:root,\s*\[data-theme="light"\]\s*\{([^}]*)\}/);
    assert.ok(block, 'het gedeelde :root-blok is niet gevonden in landing.css');
    const tokensCssNames = new Set(tokenNames(TOKENS_CSS));
    for (const name of tokenNames(block)) {
      assert.ok(!tokensCssNames.has(name), `--${name.slice(2)} staat zowel in tokens.css als in landing.css's :root-blok`);
    }
  });

  test('het [data-theme="dark"]-blok bevat geen tokens.css-namen', () => {
    const block = topLevelBlock(LANDING_CSS, /\[data-theme="dark"\]\s*\{([^}]*)\}/);
    assert.ok(block, 'het dark-blok is niet gevonden in landing.css');
    const tokensCssNames = new Set(tokenNames(TOKENS_CSS));
    for (const name of tokenNames(block)) {
      assert.ok(!tokensCssNames.has(name), `--${name.slice(2)} staat zowel in tokens.css als in landing.css's dark-blok`);
    }
  });
});

describe('elke var(--x)-referentie is ergens gedefinieerd', () => {
  // --pill-color wordt per element runtime gezet via style="--pill-color:..."
  // in app.js, nooit in CSS — geen tokenreferentie; --we-fill idem in
  // week-editor.js (vulling van de schuif). --fg is een pre-existing
  // dode referentie (public/css/style.css, .pf-info-tip), buiten scope van
  // de U2b-tokenextractie; gerapporteerd, niet hier stilzwijgend "opgelost".
  const KNOWN_UNRESOLVED = new Set(['--pill-color', '--fg', '--we-fill']);

  function assertNoUndefinedVars(label, css) {
    const defined = new Set([...tokenNames(TOKENS_CSS), ...tokenNames(css)]);
    const used = new Set([...css.matchAll(/var\((--[a-z0-9-]+)[,)]/g)].map(m => m[1]));
    for (const name of used) {
      if (KNOWN_UNRESOLVED.has(name)) continue;
      assert.ok(defined.has(name), `${label}: var(${name}) verwijst naar een token dat nergens gedefinieerd is`);
    }
  }

  test('landing.css', () => assertNoUndefinedVars('landing.css', LANDING_CSS));
  test('style.css', () => assertNoUndefinedVars('style.css', STYLE_CSS));
});

describe('cascade-volgorde: tokens.css laadt vóór de andere stylesheet', () => {
  const cases = [
    { file: 'public/index.html', other: /\/css\/style\.css/ },
    { file: 'public/404.html', other: /\/css\/style\.css/ },
    { file: 'views/landing.html', other: /\/css\/landing\.css/ },
    { file: 'views/aanmelden.html', other: /\/css\/landing\.css/ },
    { file: 'views/herstel.html', other: /href="\/css\/landing\.css/ },
    { file: 'public/login.html', other: /href="\/css\/landing\.css/ },
  ];

  for (const { file, other } of cases) {
    test(file, () => {
      const html = read(...file.split('/'));
      const tokensIdx = html.search(/\/css\/tokens\.css/);
      const otherIdx = html.search(other);
      assert.ok(tokensIdx !== -1, `${file}: geen link naar /css/tokens.css gevonden`);
      assert.ok(otherIdx !== -1, `${file}: andere stylesheet-referentie niet gevonden`);
      assert.ok(tokensIdx < otherIdx, `${file}: tokens.css laadt niet vóór de andere stylesheet`);
    });
  }
});

describe('U2c: activity-detail gebruikt tokens.css als enige bron', () => {
  const THEME_CSS = read('activity-detail', 'src', 'theme.css');
  const MAIN_JSX = read('activity-detail', 'src', 'main.jsx');

  test('tokens.css bevat de tokens die de subapp nodig heeft', () => {
    const names = tokenNames(TOKENS_CSS);
    for (const name of ['--z1', '--z2', '--z3', '--z4', '--z5', '--font-serif', '--font-mono', '--fs-label', '--radius-card', '--accent-border', '--fill-opacity']) {
      assert.ok(names.includes(name), `${name} ontbreekt in tokens.css`);
    }
  });

  test('theme.css definieert geen custom properties meer', () => {
    assert.strictEqual(tokenNames(THEME_CSS).length, 0, `nog gevonden: ${tokenNames(THEME_CSS).join(', ')}`);
  });

  test('main.jsx importeert tokens.css en components.css', () => {
    assert.match(MAIN_JSX, /public\/css\/tokens\.css/);
    assert.match(MAIN_JSX, /public\/css\/components\.css/);
  });

  test('elke var(--x) in de subapp is gedefinieerd in tokens.css', () => {
    const defined = new Set(tokenNames(TOKENS_CSS));
    const srcDir = path.join(ROOT, 'activity-detail', 'src');
    const files = [];
    (function walk(dir) {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(css|jsx|js)$/.test(e.name)) files.push(p);
      }
    })(srcDir);
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/var\((--[a-z0-9-]+)[,)]/g)) {
        assert.ok(defined.has(m[1]), `${path.relative(ROOT, f)}: var(${m[1]}) staat niet in tokens.css`);
      }
    }
  });
});

describe('public/css/components.css', () => {
  const COMPONENTS_CSS = read('public', 'css', 'components.css');
  test('definieert de gedeelde basisklassen', () => {
    for (const cls of ['.pf-card', '.pf-eyebrow', '.pf-chip', '.pf-kpi', '.pf-h2']) {
      assert.ok(COMPONENTS_CSS.includes(cls + ' ') || COMPONENTS_CSS.includes(cls + '{') || COMPONENTS_CSS.includes(cls + ','), `${cls} ontbreekt`);
    }
  });
  test('gebruikt geen tokens die niet in tokens.css staan', () => {
    const defined = new Set(tokenNames(TOKENS_CSS));
    for (const m of COMPONENTS_CSS.matchAll(/var\((--[a-z0-9-]+)[,)]/g)) {
      assert.ok(defined.has(m[1]), `components.css: var(${m[1]}) ontbreekt in tokens.css`);
    }
  });
  test('public/index.html laadt components.css na tokens.css en vóór style.css', () => {
    const html = read('public', 'index.html');
    const t = html.search(/\/css\/tokens\.css/), c = html.search(/\/css\/components\.css/), s = html.search(/\/css\/style\.css/);
    assert.ok(t !== -1 && c !== -1 && s !== -1 && t < c && c < s);
  });
});
