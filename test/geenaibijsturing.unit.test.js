'use strict';
// Na een Strava-sync of webhook schrijft geen AI meer sessies in week_plan.
// server.js wordt niet gerequired (start bij require een poort); de
// broncontroles lezen het bestand van schijf. isReplaceableSession is puur en
// staat in planner.js.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { isReplaceableSession } = require('../planner');

const SERVER_JS = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function routeBody(src, startMarker, endMarker) {
  const a = src.indexOf(startMarker);
  assert.ok(a >= 0, 'marker niet gevonden: ' + startMarker);
  const b = src.indexOf(endMarker, a + startMarker.length);
  assert.ok(b > a, 'eindmarker niet gevonden: ' + endMarker);
  return src.slice(a, b);
}

describe('server.js: geen AI-schrijfweg naar week_plan bij sync', () => {
  test('adjustCurrentWeek bestaat niet meer', () => {
    assert.ok(!/adjustCurrentWeek/.test(SERVER_JS));
  });

  test('geen prompt meer die AI om sessies met wattMin/wattMax vraagt', () => {
    assert.ok(!SERVER_JS.includes('"aiGenerated":true'));
    assert.ok(!SERVER_JS.includes('Genereer bijgestuurde sessies'));
  });

  test('sync-all roept geen Anthropic aan en schrijft het gematchte plan terug', () => {
    const body = routeBody(SERVER_JS, "app.post('/api/strava/sync-all'", "app.get('/api/strava/history-summary'");
    assert.ok(!body.includes('api.anthropic.com') && !body.includes('anthropicMessages('));
    assert.ok(body.includes('matchPlannedToActual(data, userId)'));
    assert.ok(/saveUserFields\(userId, \{ week_plan: wp1 \}\)/.test(body));
  });

  test('webhook roept geen Anthropic aan en schrijft het gematchte plan terug', () => {
    const body = routeBody(SERVER_JS, "app.post('/webhook/strava'", "app.get('/activity/:id'");
    assert.ok(!body.includes('api.anthropic.com') && !body.includes('anthropicMessages('));
    assert.ok(/saveUserFields\(userId, \{ week_plan: wp1 \}\)/.test(body));
  });

  test('elke Anthropic-aanroep staat los van een week_plan-write in dezelfde route', () => {
    // Splits op routegrenzen; een route die Anthropic aanroept mag week_plan
    // niet wegschrijven. Coachwijzigingen lopen via de voorstelkaart
    // (POST /api/coach/proposal/:id), die zelf geen AI aanroept.
    const routes = SERVER_JS.split(/\napp\.(?:get|post|put|patch|delete)\(/);
    for (const seg of routes) {
      const end = seg.indexOf('\n});\n');
      const r = end >= 0 ? seg.slice(0, end) : seg;   // alleen de handler zelf
      if (!r.includes('api.anthropic.com') && !r.includes('anthropicMessages(') && !r.includes('runUserAiBlock(')) continue;
      assert.ok(!/week_plan\s*:/.test(r), 'route met AI-aanroep schrijft week_plan: ' + r.slice(0, 60));
    }
  });

  test('geen hardgecodeerde FTP-fallback meer in een AI-prompt', () => {
    assert.ok(!/FTP: \$\{ftp\}W/.test(SERVER_JS));
  });

  test('dode insight-routes week, weekplanning en voorspelling zijn weg', () => {
    for (const page of ['week', 'weekplanning', 'voorspelling']) {
      assert.ok(!SERVER_JS.includes(`page === '${page}'`), page);
    }
  });
});

describe('planner.isReplaceableSession', () => {
  const monday = '2026-12-14', sunday = '2026-12-20', today = '2026-12-15';

  test('plannersessie vanaf vandaag is vervangbaar', () => {
    const s = { type: 'cycling', source: 'planner', aiGenerated: true };
    assert.equal(isReplaceableSession(s, '2026-12-16', monday, sunday, today), true);
  });

  test('restant van de oude AI-bijsturing (adjustedAt, geen source) is vervangbaar', () => {
    const s = { type: 'cycling', aiGenerated: true, adjustedAt: '2026-12-14T10:00:00Z', targetTSS: 80 };
    assert.equal(isReplaceableSession(s, '2026-12-17', monday, sunday, today), true);
  });

  test('uitgevoerde of gemiste AI-restant blijft staan', () => {
    const base = { type: 'cycling', aiGenerated: true, adjustedAt: '2026-12-14T10:00:00Z' };
    assert.equal(isReplaceableSession({ ...base, completionScore: 90 }, '2026-12-15', monday, sunday, today), false);
    assert.equal(isReplaceableSession({ ...base, missed: true }, '2026-12-15', monday, sunday, today), false);
  });

  test('verleden, vaste, coach- en handmatige sessies blijven staan', () => {
    const ai = { type: 'cycling', aiGenerated: true, adjustedAt: 'x' };
    assert.equal(isReplaceableSession(ai, '2026-12-14', monday, sunday, today), false);
    assert.equal(isReplaceableSession({ type: 'cycling', source: 'fixed', aiGenerated: true }, '2026-12-16', monday, sunday, today), false);
    assert.equal(isReplaceableSession({ type: 'cycling', source: 'coach', aiGenerated: true, adjustedAt: 'x' }, '2026-12-16', monday, sunday, today), false);
    assert.equal(isReplaceableSession({ type: 'cycling' }, '2026-12-16', monday, sunday, today), false);
  });

  test('buiten de planweek nooit vervangbaar', () => {
    const s = { type: 'cycling', source: 'planner', aiGenerated: true };
    assert.equal(isReplaceableSession(s, '2026-12-21', monday, sunday, today), false);
  });
});
