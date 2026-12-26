'use strict';
// Geen FTP = geen wattdoel. Planner en het toepassen van coachvoorstellen
// vallen niet terug op een aangenomen FTP (vroeger 280 W); sessies dragen dan
// alleen zone, duur en TSS. TSS komt uit ZONE_IF en is gelijk met of zonder FTP.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { zoneWatts, buildSession, calcSessionTSS } = require('../planner');
const { validateProposal } = require('../coachChat');
const { applyProposal } = require('../coachApply');

const SERVER_JS = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function allWatts(blokken) {
  return blokken.flatMap(b => [b.wattMin, b.wattMax, b.herstelBlok?.wattMin, b.herstelBlok?.wattMax])
    .filter(v => v !== undefined);
}

describe('zoneWatts zonder FTP', () => {
  for (const ftp of [null, undefined, 0, NaN, -1]) {
    test(`ftp=${ftp} geeft geen wattbereik`, () => {
      const z = zoneWatts(ftp);
      for (const k of ['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'SS']) assert.deepStrictEqual(z[k], [null, null], k);
    });
  }
  test('met FTP ongewijzigd', () => {
    assert.deepStrictEqual(zoneWatts(300).Z2, [168, 225]);
  });
});

describe('buildSession zonder FTP', () => {
  for (const type of ['recovery', 'endurance', 'tempo', 'sweetspot', 'threshold', 'vo2max']) {
    test(`${type}: geen watt, zelfde zones/duur/TSS als met FTP`, () => {
      const zonder = buildSession('2026-12-16', type, 90, 90, null);
      const met    = buildSession('2026-12-16', type, 90, 90, 280);
      assert.ok(allWatts(zonder.blokken).every(v => v === null));
      assert.deepStrictEqual(zonder.blokken.map(b => b.zone), met.blokken.map(b => b.zone));
      assert.equal(zonder.duration, met.duration);
      assert.equal(zonder.targetTSS, met.targetTSS);
      assert.equal(zonder.targetTSS, Math.round(calcSessionTSS(zonder.blokken)));
    });
  }
});

describe('coachvoorstel toepassen zonder FTP', () => {
  test('inkorten bouwt de sessie opnieuw zonder wattdoel', () => {
    const today = '2026-12-15';
    const wp = { '2026-12-19': [buildSession('2026-12-19', 'endurance', 150, 180, null)] };
    const { proposal } = validateProposal({ samenvatting: 's', wijzigingen: [
      { actie: 'inkorten', datum: '2026-12-19', sessie: 0, duur_min: 90, reden: 'minder tijd' }] },
      { weekPlan: wp, todayISO: today });
    const r = applyProposal(wp, proposal, { todayISO: today, nowMs: Date.parse('2026-12-15T08:00:00Z'),
      ftp: null, thresholdPace: 270, messageId: 1, slotsByDate: {} });
    assert.ok(!r.conflicts);
    const s = r.weekPlan['2026-12-19'][0];
    assert.equal(s.duration, 90);
    assert.ok(s.targetTSS > 0);
    assert.ok(allWatts(s.blokken).every(v => v === null));
  });
});

describe('server.js: geen FTP-terugval op 280 W bij wattdoelen', () => {
  test('weekplangeneratie en coachvoorstel vallen terug op null', () => {
    assert.ok(SERVER_JS.includes('...planFtp(ctx),'));
    assert.ok(!/ftp[^\n]*\|\| 280/i.test(SERVER_JS), 'nergens een aangenomen FTP (canon:FIE-03)');
  });
});

describe('frontend: geen FTP-terugval op 280 W', () => {
  const lees = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  const APP_JS = lees('public/js/app.js');
  const suggestie = new Function(APP_JS.slice(APP_JS.indexOf('function ftpSuggestion('), APP_JS.indexOf('async function _saveFtpSuggestion')) + '\nreturn ftpSuggestion;')();

  test('geen aangenomen FTP in app.js, index.html en de detailpagina', () => {
    assert.ok(!/ftp[^\n]*(\|\||\?\?|:|=)\s*280\b/i.test(APP_JS));
    assert.ok(!/id="sFtp"[^>]*280/.test(lees('public/index.html')));
    assert.ok(!/ftp[^\n]*=\s*280\b/i.test(lees('activity-detail/src/dataTransform.js')));
  });
  test('FTP-suggestie: verschil met de ingevulde waarde, zonder waarde geen verschil', () => {
    assert.deepEqual(suggestie({ ftp: 290 }, { ftp: 280 }), { ftp: 290, diff: 10 });
    assert.equal(suggestie({ ftp: 270 }, { ftp: 280 }), null);
    assert.deepEqual(suggestie({ ftp: 230 }, {}), { ftp: 230, diff: null });
    assert.equal(suggestie({ ftp: 230 }, { ftpSuggestionDismissed: 230 }), null);
    assert.equal(suggestie(null, {}), null);
  });
});
