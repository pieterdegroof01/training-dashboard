'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { computeThresholdPeaks, suggestThresholds, lthrFor, THRESHOLD_PEAKS_VERSION, computeRunningLoad } = require('../engine');

// Synthetische streams op 1 Hz. segs: [{sec, hr, w, v}]
function makeStreams(segs, { latlng = true } = {}) {
  const time = [], heartrate = [], watts = [], distance = [], altitude = [], grade_smooth = [], ll = [];
  let t = 0, d = 0;
  for (const s of segs) {
    for (let i = 0; i < s.sec; i++) {
      time.push(t); heartrate.push(s.hr); watts.push(s.w || 0);
      distance.push(d); altitude.push(10); grade_smooth.push(0); ll.push([52, 5]);
      d += s.v || 0; t++;
    }
  }
  const o = { time, heartrate, watts, distance, altitude, grade_smooth };
  if (latlng) o.latlng = ll;
  return o;
}

const NOW = Date.parse('2026-12-15T12:00:00Z');
const day = n => new Date(NOW - n * 86400000).toISOString();

describe('computeThresholdPeaks', () => {
  test('rit: hr20 en hr60 met NP van het venster', () => {
    const st = makeStreams([{ sec: 900, hr: 130, w: 180 }, { sec: 1800, hr: 168, w: 280 }, { sec: 2700, hr: 150, w: 220 }]);
    const p = computeThresholdPeaks(st, { type: 'Ride' });
    assert.equal(p.v, THRESHOLD_PEAKS_VERSION);
    assert.equal(Math.round(p.hr20.bpm), 168);
    assert.ok(p.hr20.np >= 275 && p.hr20.np <= 281, `np ${p.hr20.np}`);
    assert.ok(p.hr60.bpm > 155 && p.hr60.bpm < 168);
    assert.equal(p.pace45, null);
  });

  test('cadanslock: sprong van 40 bpm wordt genegeerd', () => {
    const st = makeStreams([{ sec: 1500, hr: 140, w: 200 }, { sec: 200, hr: 185, w: 200 }, { sec: 1500, hr: 140, w: 200 }]);
    const p = computeThresholdPeaks(st, { type: 'Ride' });
    assert.ok(p.hr20.bpm < 150, `hr20 ${p.hr20.bpm}`);
  });

  test('gat > 30 s maakt venster ongeldig', () => {
    const st = makeStreams([{ sec: 1300, hr: 160, w: 250 }]);
    st.heartrate = st.heartrate.map((h, i) => (i >= 600 && i < 640 ? 0 : h));
    const p = computeThresholdPeaks(st, { type: 'Ride' });
    assert.equal(p.hr20, null);
  });

  test('loop: pace45 uit weg-run, niet uit trail of loopband', () => {
    const segs = [{ sec: 600, hr: 160, v: 3 }, { sec: 2700, hr: 170, v: 4 }, { sec: 300, hr: 160, v: 3 }];
    const p = computeThresholdPeaks(makeStreams(segs), { type: 'Run' });
    assert.equal(p.pace45.paceSecPerKm, 250);
    assert.equal(p.pace45.avgHr, 170);
    assert.ok(Math.abs(p.hr20.gaSpeed - 4) < 0.01);
    assert.equal(computeThresholdPeaks(makeStreams(segs), { type: 'Run', sport_type: 'TrailRun' }).pace45, null);
    assert.equal(computeThresholdPeaks(makeStreams(segs, { latlng: false }), { type: 'Run' }).pace45, null);
  });

  test('GPS-sprongen tellen niet als snelheid', () => {
    const segs = [{ sec: 2800, hr: 150, v: 3 }];
    const st = makeStreams(segs);
    for (let i = 1000; i < 1010; i++) st.distance[i] += 200; // sprong
    for (let i = 1010; i < st.distance.length; i++) st.distance[i] += 200;
    const p = computeThresholdPeaks(st, { type: 'Run' });
    assert.ok(p.pace45.paceSecPerKm >= 330, `pace ${p.pace45.paceSecPerKm}`);
  });
});

describe('suggestThresholds', () => {
  const ride = (id, n, peaks, extra = {}) => ({ id, type: 'Ride', start_date: day(n), name: 'r' + id, powerSource: 'measured', average_watts: 300, moving_time: 4000, thresholdPeaks: { v: THRESHOLD_PEAKS_VERSION, ...peaks }, ...extra });
  const run = (id, n, peaks, extra = {}) => ({ id, type: 'Run', start_date: day(n), name: 'l' + id, moving_time: 3600, thresholdPeaks: { v: THRESHOLD_PEAKS_VERSION, hr20: null, hr60: null, pace45: null, ...peaks }, ...extra });

  test('fiets: alleen vensters met NP >= 90% FTP', () => {
    const acts = [
      ride(1, 5, { hr20: { bpm: 175, np: 200 }, hr60: { bpm: 160, np: 190 } }), // te licht
      ride(2, 10, { hr20: { bpm: 170, np: 270 }, hr60: { bpm: 158, np: 240 } }),
    ];
    const s = suggestThresholds(acts, { ftp: 280, lthr: 155 }, NOW);
    assert.equal(s.lthrRide.value, 162); // 170 * 0.95 = 161.5
    assert.equal(s.lthrRide.basis, 'hr20x095');
    assert.equal(s.lthrRide.activityId, 2);
  });

  test('fiets: geen suggestie zonder gemeten vermogen of binnen dode band', () => {
    const acts = [ride(1, 5, { hr20: { bpm: 170, np: 270 }, hr60: null }, { powerSource: 'estimated' })];
    assert.equal(suggestThresholds(acts, { ftp: 280 }, NOW).lthrRide, null);
    const acts2 = [ride(1, 5, { hr20: { bpm: 170, np: 270 }, hr60: null })];
    assert.equal(suggestThresholds(acts2, { ftp: 280, lthr: 161 }, NOW).lthrRide, null);
  });

  test('fiets: negeren onderdrukt tot een hogere waarde', () => {
    const acts = [ride(1, 5, { hr20: { bpm: 170, np: 270 }, hr60: null })];
    assert.equal(suggestThresholds(acts, { ftp: 280, lthrSuggestionDismissed: 162 }, NOW).lthrRide, null);
    assert.equal(suggestThresholds(acts, { ftp: 280, lthrSuggestionDismissed: 160 }, NOW).lthrRide.value, 162);
  });

  test('buiten 60 dagen telt niet', () => {
    const acts = [ride(1, 70, { hr20: { bpm: 170, np: 270 }, hr60: null })];
    assert.equal(suggestThresholds(acts, { ftp: 280 }, NOW).lthrRide, null);
  });

  test('loop-LTHR: wedstrijd of >= 95% drempelsnelheid, fiets-LTHR telt niet mee', () => {
    const easy = run(1, 3, { hr60: { bpm: 165, gaSpeed: 3.0 } });
    const race = run(2, 8, { hr60: { bpm: 172, gaSpeed: 3.9 } }, { workout_type: 1 });
    assert.equal(suggestThresholds([easy], { thresholdPace: 250 }, NOW).lthrRun, null);
    assert.equal(suggestThresholds([easy, race], { lthr: 150 }, NOW).lthrRun.value, 172);
    const tempo = run(3, 4, { hr20: { bpm: 180, gaSpeed: 3.85 } }); // 3.85 >= 0.95*4.0
    assert.equal(suggestThresholds([tempo], { thresholdPace: 250 }, NOW).lthrRun.value, 171);
  });

  test('drempeltempo: alleen sneller dan huidig, eerste waarde alleen met anker', () => {
    const r = run(1, 3, { pace45: { paceSecPerKm: 245, gaSpeed: 4.08, avgHr: 168, gainPerKm: 3 } });
    assert.equal(suggestThresholds([r], { thresholdPace: 250 }, NOW).thresholdPace.value, 245);
    assert.equal(suggestThresholds([r], { thresholdPace: 246 }, NOW).thresholdPace, null);
    assert.equal(suggestThresholds([r], {}, NOW).thresholdPace, null);
    assert.equal(suggestThresholds([r], { lthrRun: 175 }, NOW).thresholdPace.value, 245);
    assert.equal(suggestThresholds([r], { lthrRun: 180 }, NOW).thresholdPace, null);
    assert.equal(suggestThresholds([r], { thresholdPace: 250, thresholdPaceSuggestionDismissed: 245 }, NOW).thresholdPace, null);
  });
});

describe('lthrFor', () => {
  test('geen terugval tussen fiets en loop', () => {
    assert.equal(lthrFor({ lthr: 160 }, 'run'), null);
    assert.equal(lthrFor({ lthrRun: 168 }, 'ride'), null);
    assert.equal(lthrFor({ lthr: 160, lthrRun: 168 }, 'run'), 168);
  });
  test('hardloopbelasting gebruikt loop-LTHR', () => {
    const act = { average_heartrate: 160, moving_time: 3600 };
    assert.equal(computeRunningLoad(3600, 0, act, { lthr: 160 }).source !== 'hr', true);
    assert.equal(computeRunningLoad(3600, 0, act, { lthrRun: 160 }).source, 'hr');
  });
});
