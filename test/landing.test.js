'use strict';
// Statische assertions op de landingspagina en het aanmeldscherm — leest
// enkel van schijf, requiret server.js niet (die start bij require een
// luisterende poort).

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const LANDING_HTML = fs.readFileSync(path.join(__dirname, '..', 'views', 'landing.html'), 'utf8');
const SIGNUP_HTML = fs.readFileSync(path.join(__dirname, '..', 'views', 'aanmelden.html'), 'utf8');

const LANDING_JS = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'landing.js'), 'utf8');
const LANDING_CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'landing.css'), 'utf8');
const SERVER_JS = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const engine = require('../engine');

const H1_COPY = 'Je deadlift telt mee. <span class="pf-verdict__light">PeakForm leest je ritten en je sets, en zegt wat je vandaag aankunt.</span>';

function countH1(html) {
  const matches = html.match(/<h1[\s>]/g);
  return matches ? matches.length : 0;
}

describe('views/landing.html', () => {
  test('precies één <h1>, met de vastgestelde copy', () => {
    assert.strictEqual(countH1(LANDING_HTML), 1);
    assert.ok(LANDING_HTML.includes(H1_COPY));
  });

  test('lang="nl" aanwezig', () => {
    assert.match(LANDING_HTML, /<html[^>]*\blang="nl"/);
  });

  test('de drie secties hebben een anker', () => {
    for (const id of ['duur-en-kracht', 'readiness', 'vragen']) {
      assert.match(LANDING_HTML, new RegExp(`id="${id}"`));
    }
  });

  test('geen verwijzing naar css/style.css', () => {
    assert.ok(!LANDING_HTML.includes('css/style.css'));
  });

  test('stylesheets in cascadevolgorde: tokens, components, landing', () => {
    const [t, c, l] = ['tokens', 'components', 'landing'].map(n => LANDING_HTML.indexOf(`/css/${n}.css`));
    assert.ok(t !== -1 && t < c && c < l);
  });

  test('geen <script src="http', () => {
    assert.ok(!LANDING_HTML.includes('<script src="http'));
  });

  test('koppenvolgorde bevat geen overgeslagen niveau', () => {
    const headings = [...LANDING_HTML.matchAll(/<h([1-6])[\s>]/g)].map(m => Number(m[1]));
    let maxSeen = 0;
    for (const level of headings) {
      assert.ok(level <= maxSeen + 1, `h${level} slaat een niveau over (hoogste tot dan: h${maxSeen})`);
      if (level > maxSeen) maxSeen = level;
    }
  });

  test('geen href="#" en geen lege href', () => {
    assert.ok(!/href="#"/.test(LANDING_HTML), 'href="#" komt voor');
    assert.ok(!/href=""/.test(LANDING_HTML), 'lege href komt voor');
  });

  test('elke href="#..." verwijst naar een id dat in het bestand bestaat', () => {
    const ids = new Set([...LANDING_HTML.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
    const anchors = [...LANDING_HTML.matchAll(/href="#([^"]+)"/g)].map(m => m[1]);
    assert.ok(anchors.length > 0, 'geen enkele href="#..." gevonden');
    for (const anchor of anchors) {
      assert.ok(ids.has(anchor), `href="#${anchor}" verwijst naar een niet-bestaand id`);
    }
  });

  test('aanmelden en inloggen zijn bereikbaar', () => {
    assert.strictEqual([...LANDING_HTML.matchAll(/href="\/aanmelden"/g)].length, 2);
    assert.match(LANDING_HTML, /href="\/login\.html"/);
  });

  test('vier vragen, precies één open', () => {
    const vragen = [...LANDING_HTML.matchAll(/<details( open)?>/g)];
    assert.strictEqual(vragen.length, 4);
    assert.strictEqual(vragen.filter(m => m[1]).length, 1);
  });

  test('robots-meta noindex, nofollow aanwezig', () => {
    assert.match(LANDING_HTML, /<meta name="robots" content="noindex, nofollow">/);
  });

  test('hallo@peakform.me komt niet voor', () => {
    assert.ok(!LANDING_HTML.includes('hallo@peakform.me'));
  });

  test('voorbeeldcijfers zijn als voorbeeld gemarkeerd', () => {
    assert.ok(LANDING_HTML.includes('De cijfers op deze pagina zijn niet van een echte atleet.'));
  });

  test('geen claim dat kracht meetelt in de vormcurve (TSB rekent alleen met duur)', () => {
    assert.doesNotMatch(LANDING_HTML, /vormcurve/i);
  });
});

describe('landing: readiness-voorbeeld volgt engine.js', () => {
  // De landing rekent in de browser met een kopie van de krachtpunten. Deze tests
  // vallen om zodra readinessScore wijzigt en de landing niet meeverandert.
  const KEYS = { Vorm: 'tsb', Slaap: 'sleep', ACWR: 'acwr', Monotonie: 'monotony', Opbouw: 'loadSlope', Voeding: 'nutrition', Kracht: 'strengthFatigue' };
  const rijen = [...LANDING_HTML.matchAll(/<dt>([^<]+)<\/dt>.*?class="part-value">(\d+)\/(\d+)</g)]
    .map(m => ({ naam: m[1], score: Number(m[2]), max: Number(m[3]) }));
  const getal = re => Number(LANDING_JS.match(re)[1]);
  const punten = Object.fromEntries([...LANDING_JS.match(/KRACHT_PUNTEN = \{([^}]+)\}/)[1].matchAll(/(\d+): (\d+)/g)].map(m => [m[1], Number(m[2])]));

  test('zeven onderdelen met dezelfde maxima als READINESS_PART_MAX', () => {
    assert.strictEqual(rijen.length, 7);
    for (const r of rijen) assert.strictEqual(r.max, engine.READINESS_PART_MAX[KEYS[r.naam]], r.naam);
  });

  test('de statische stand telt op tot het getoonde totaal', () => {
    const totaal = rijen.reduce((s, r) => s + r.score, 0);
    assert.match(LANDING_HTML, new RegExp(`id="score-totaal">${totaal}<`));
    assert.strictEqual(totaal - rijen.find(r => r.naam === 'Kracht').score, getal(/OVERIG = (\d+)/));
    assert.strictEqual(getal(/KRACHT_MAX = (\d+)/), engine.READINESS_PART_MAX.strengthFatigue);
  });

  test('krachtpunten per dag sinds de laatste beensessie', () => {
    for (const [dagen, verwacht] of Object.entries(punten)) {
      const strength = { muscleGroups: { lower_body: { daysSinceLastSession: Number(dagen) } }, weeklyLoad: 0, avgSameDays3w: 0 };
      const r = engine.readinessScore({ tsb: 0, acwr: 1, monotony: 1 }, strength, [], 80, null, {}, null);
      assert.strictEqual(r.breakdown.strengthFatigue, verwacht, `${dagen} dagen`);
    }
    const knoppen = [...LANDING_HTML.matchAll(/data-dagen="(\d+)"/g)].map(m => m[1]);
    assert.deepStrictEqual(knoppen, Object.keys(punten));
  });
});

describe('landing en aanmelden volgen de app', () => {
  test('thema uit pf-theme, net als login en dashboard', () => {
    for (const html of [LANDING_HTML, SIGNUP_HTML]) assert.match(html, /localStorage\.getItem\('pf-theme'\)/);
  });
  test('coachkaart en koppen zijn de gedeelde componenten', () => {
    assert.match(LANDING_HTML, /class="pf-tile pf-card--ink card-coach"/);
    for (const [, cls] of LANDING_HTML.matchAll(/<h[12] class="([^"]*)"/g)) assert.match(cls, /\bpf-verdict\b/);
  });
  test('geen belofte over exporteren zolang die functie niet bestaat', () => {
    assert.doesNotMatch(LANDING_HTML, /exporteren/i);
  });
});

describe('landing: cachebusting', () => {
  test('server.js hasht alle lokale assets van de landing via bustLocalAssets', () => {
    assert.match(SERVER_JS, /const LANDING_HTML = bustLocalAssets\(/);
  });
  test('landing.css gebruikt geen gespatieerde kapitalen', () => {
    assert.doesNotMatch(LANDING_CSS, /text-transform:\s*uppercase/);
  });
});

describe('views/aanmelden.html', () => {
  test('precies één <h1>', () => {
    assert.strictEqual(countH1(SIGNUP_HTML), 1);
  });

  test('lang="nl" aanwezig', () => {
    assert.match(SIGNUP_HTML, /<html[^>]*\blang="nl"/);
  });

  test('geen verwijzing naar css/style.css', () => {
    assert.ok(!SIGNUP_HTML.includes('css/style.css'));
  });

  test('geen <script src="http', () => {
    assert.ok(!SIGNUP_HTML.includes('<script src="http'));
  });

  test('geen robots-meta noindex, nofollow (pagina moet vindbaar zijn)', () => {
    assert.doesNotMatch(SIGNUP_HTML, /<meta name="robots" content="noindex, nofollow">/);
  });

  test('hallo@peakform.me komt niet voor', () => {
    assert.ok(!SIGNUP_HTML.includes('hallo@peakform.me'));
  });

  test('geen mailto-link', () => {
    assert.ok(!SIGNUP_HTML.includes('mailto:'));
  });
});

describe('aanmelden.html deelt de glasstijl', () => {
  test('bergscène en glaskaart uit components.css', () => {
    assert.match(SIGNUP_HTML, /<body class="pf-scene">/);
    assert.match(SIGNUP_HTML, /class="signup-card pf-glass"/);
    assert.ok(SIGNUP_HTML.indexOf('/css/components.css') < SIGNUP_HTML.indexOf('/css/landing.css'));
  });
});

describe('aanmelden: sportkeuze als aanvinklijst', () => {
  test('drie sporten plus anders, met vrij tekstveld', () => {
    const waarden = [...SIGNUP_HTML.matchAll(/type="checkbox" value="([^"]+)"/g)].map(m => m[1]);
    assert.deepStrictEqual(waarden, ['fietsen', 'hardlopen', 'kracht', 'anders']);
    assert.match(SIGNUP_HTML, /id="sport-anders-tekst"[^>]*maxlength="60"[^>]*hidden/);
    assert.ok(!SIGNUP_HTML.includes('<select'));
  });
  test('langste combinatie past binnen de 100 tekens van /api/waitlist', () => {
    assert.ok(('Fietsen, hardlopen, kracht en anders: ' + 'x'.repeat(60)).length <= 100);
    assert.match(SERVER_JS, /sport\.slice\(0, 100\)/);
  });
});

describe('opstartscherm deelt de bergscène', () => {
  test('achtergrond is gelijk aan body.pf-scene::before', () => {
    const lees = f => fs.readFileSync(path.join(__dirname, '..', 'public', 'css', f), 'utf8');
    const achtergrond = (css, kop) => css.slice(css.indexOf(kop)).match(/background: ([^;]+);/)[1];
    assert.strictEqual(
      achtergrond(lees('style.css'), 'html.pf-splash-on .pf-splash {'),
      achtergrond(lees('components.css'), 'body.pf-scene::before {'));
  });
});

describe('public/login.html deelt de glasstijl', () => {
  const LOGIN_HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'login.html'), 'utf8');
  test('bergscène, glaskaart en gedeelde stylesheets, geen eigen stijlblok', () => {
    assert.match(LOGIN_HTML, /<body class="pf-scene">/);
    assert.match(LOGIN_HTML, /class="signup-card signup-card--login pf-glass"/);
    assert.match(LOGIN_HTML, /\/css\/landing\.css/);
    assert.ok(!LOGIN_HTML.includes('<style'));
    assert.strictEqual(countH1(LOGIN_HTML), 1);
  });
  test('volgt pf-theme en houdt de velden voor wachtwoordbeheerders', () => {
    assert.match(LOGIN_HTML, /localStorage\.getItem\('pf-theme'\)/);
    assert.match(LOGIN_HTML, /autocomplete="username"/);
    assert.match(LOGIN_HTML, /autocomplete="current-password"/);
  });
  test('server.js geeft de pagina met cachehash uit, vóór express.static', () => {
    assert.match(SERVER_JS, /const LOGIN_HTML = bustLocalAssets\(/);
    const route = SERVER_JS.indexOf("app.get('/login.html'");
    assert.ok(route !== -1 && route < SERVER_JS.indexOf("app.use(express.static('public'))"));
  });
});
