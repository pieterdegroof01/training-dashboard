'use strict';
// Korte historie: een nieuwe gebruiker krijgt geen vals overbelastingsalarm, en
// zonder FTP rekent niets met de serverdefault van 280 W. Voor wie genoeg
// historie heeft verandert er niets.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../engine');
const { constantDailyETL, impulseDailyETL } = require('./helpers');
const { computeLoadMetrics, detectOverreaching, readinessScore, computeRunAcwr, weeklyZoneBreakdown,
        plannedRemainingLoads, todayPlacement, activityPattern, computeRunHrZones,
        LOAD_MIN_HISTORY_DAYS, LOAD_STARTUP_DAYS } = engine;

const last = etl => Object.keys(etl).sort().at(-1);
const metrics = (days, load) => { const e = constantDailyETL('2026-01-01', days, load); return computeLoadMetrics(e, last(e)); };
const score = m => readinessScore(m, null, [], null, null, {});

describe('belastingsoordeel bij korte historie', () => {
  test('gemeld geval: twee loopjes in een week geven geen ACWR, vlag of aftrek', () => {
    const m = computeLoadMetrics({ '2026-12-13': 30, '2026-12-16': 30 }, '2026-12-21');
    assert.equal(m.reliability, 'insufficient');
    assert.equal(m.acwr, null);
    assert.equal(detectOverreaching(m, m.history, {}).level, 'none');
    const b = score(m).breakdown;
    assert.equal(b.acwr, 16);
    assert.equal(b.loadSlope, 8);
    assert.equal(b.tsb, 28);
  });

  test('gelijke belasting vanaf dag 0 is nooit een spike', () => {
    for (const days of [8, 14, 27, 28, 35, 42, 56, 84, 126, 209, 210]) {
      const m = metrics(days, 80);
      if (days < LOAD_MIN_HISTORY_DAYS) assert.equal(m.acwr, null, `dag ${days}`);
      else assert.ok(Math.abs(m.acwr - 1) < 0.02, `dag ${days}: ACWR ${m.acwr}`);
      const flags = detectOverreaching(m, m.history, {}).flags.filter(f => /ACWR|TSB/.test(f));
      assert.deepEqual(flags, [], `dag ${days}`);
    }
  });

  test('een echte spike na 28 dagen wordt wel gemeld', () => {
    const e = impulseDailyETL('2026-01-01', 60, 59, 30, 400);
    const m = computeLoadMetrics(e, last(e));
    assert.ok(m.acwr > 1.5, `ACWR ${m.acwr}`);
    assert.ok(detectOverreaching(m, m.history, {}).flags.some(f => f.includes('ACWR')));
  });

  test('atl, ctl en tsb blijven de gewone PMC-waarden; lange historie is ongewijzigd', () => {
    const m = metrics(40, 50);
    assert.equal(m.ctl, Math.round(50 * (1 - Math.exp(-40 / 42)) * 10) / 10);
    const lang = metrics(LOAD_STARTUP_DAYS + 5, 50);
    assert.equal(lang.reliability, 'ok');
    assert.equal('tsbJudge' in lang, false);
    assert.equal('tsbJudge' in lang.history[last(lang.history)], false);
    const raw = (1 - Math.exp(-(LOAD_STARTUP_DAYS + 5) / 7)) / (1 - Math.exp(-(LOAD_STARTUP_DAYS + 5) / 42));
    assert.equal(lang.acwr, +raw.toFixed(2));
  });

  test('computeRunAcwr: nieuwe gebruiker blokkeert geen loopbudget; bekende nulhistorie wel een spike', () => {
    const runs = constantDailyETL('2026-06-01', 20, 60);
    assert.equal(computeRunAcwr(runs, last(runs)).status, 'insufficient');
    // Al een jaar aan het fietsen, dan ineens elke dag lopen: echte opbouw.
    const r = computeRunAcwr(runs, last(runs), { historyStartISO: '2025-06-01' });
    assert.equal(r.status, 'high');
  });
});

describe('zonder FTP geen 280 W', () => {
  const ride = (day, extra = {}) => ({ id: day, type: 'Ride', start_date: `2026-12-${day}T08:00:00Z`, moving_time: 3600,
    average_watts: 150, weighted_average_watts: 160, powerSource: 'estimated', average_heartrate: 165, ...extra });
  test('geschat vermogen zonder FTP: zone uit de hartslag', () => {
    assert.equal(engine.knownFtpForDate([ride('10')], {}, '2026-12-10'), null);
    const [w] = weeklyZoneBreakdown([ride('10')], { hrMax: 180 }); // 92% HRmax = Z4
    assert.equal(w.highPct, 100);
    // Met een ingestelde FTP verandert er niets: 160 / 280 = Z2.
    assert.equal(weeklyZoneBreakdown([ride('10')], { hrMax: 180, ftp: 280 })[0].lowPct, 100);
  });
});

describe('zelfde cijfers op elke pagina', () => {
  test('activityPattern gebruikt de FTP van de ritdatum, ook als die rit vóór het venster ligt', () => {
    // Gemeten FTP 285 uit een rit van 20 oktober; het venster begint op 26 oktober.
    const base = { type: 'Ride', moving_time: 3600, powerSource: 'measured', average_heartrate: 140 };
    const acts = [
      { ...base, id: 1, start_date: '2026-10-20T08:00:00Z', average_watts: 300, weighted_average_watts: 300,
        mmp: { powerSource: 'measured', mmpArray: Array(1200).fill(300) } },
      { ...base, id: 2, start_date: '2026-12-01T08:00:00Z', average_watts: 200, weighted_average_watts: 200, powerSource: 'estimated' },
    ];
    const settings = { ftp: 200 };
    const week = weeklyZoneBreakdown(acts, settings).find(w => w.week === '2026-11-30');
    const p = activityPattern(acts, [], {}, settings, '2026-12-21').recent.verdeling;
    assert.equal(week.lowPct, 100);
    assert.equal(p.lowPct ?? p.laag ?? p.low, 100, JSON.stringify(p));
  });

  test('TSB-projectie telt geplande loopjes mee, net als de TSB zelf', () => {
    const plan = { '2026-12-22': [{ type: 'running', targetTSS: 50 }, { type: 'cycling', targetTSS: 40 }, { type: 'strength' }],
                   '2026-12-23': [{ type: 'running', targetTSS: 50, missed: true }, { type: 'running', targetTSS: 60, completionScore: 8 }] };
    assert.deepEqual(plannedRemainingLoads(plan, '2026-12-21', '2026-12-27'), { '2026-12-22': 90 });
    const etl = constantDailyETL('2026-01-01', 355, 40);
    const r = todayPlacement({ '2026-12-22': [{ type: 'running', targetTSS: 80, duration: 60 }] }, '2026-12-22', { enduranceDailyETL: etl });
    assert.ok(JSON.stringify(r).match(/-?\d/), 'geen projectie');
  });

  test('loop-hartslagzones zonder LTHR: Z5 is bereikbaar op %HRmax', () => {
    const tl = bpm => Array.from({ length: 12 }, (_, i) => ({ t: i * 5, hr: bpm }));
    const z = computeRunHrZones(tl(194), { hrMax: 200 }); // 97% HRmax
    assert.equal(z.z5Min, 1, JSON.stringify(z));
  });
});

describe('vorm vóór een activiteit', () => {
  const { preActivityForm } = engine;
  test('nieuwe gebruiker: wel het getal, geen oordeel "vermoeid gestart"', () => {
    const m = metrics(20, 80); // 1 t/m 20 januari
    const f = preActivityForm(m.history, '2026-01-20T08:00:00Z');
    assert.ok(f.tsbPre <= -10, `ruwe TSB ${f.tsbPre}`);
    assert.equal(f.tsbPreJudge, null);
  });
  test('opstart: gelijke belasting is geen vermoeidheid', () => {
    const f = preActivityForm(metrics(40, 80).history, '2026-02-09T08:00:00Z');
    assert.ok(f.tsbPre <= -10 && Math.abs(f.tsbPreJudge) < 1, JSON.stringify(f));
  });
  test('lange historie: oordeel en getal zijn gelijk; onbekende dag geeft null', () => {
    const e = impulseDailyETL('2026-01-01', LOAD_STARTUP_DAYS + 30, LOAD_STARTUP_DAYS + 20, 50, 300);
    const f = preActivityForm(computeLoadMetrics(e, last(e)).history, last(e));
    assert.equal(f.tsbPreJudge, f.tsbPre);
    assert.deepEqual(preActivityForm({}, '2026-01-01'), { tsbPre: null, tsbPreJudge: null });
  });
  test('coach stelt geen startvraag over lage vorm bij korte historie', () => {
    const { buildStarters } = require('../coachChat');
    const vraag = em => buildStarters({ state: { enduranceMetrics: em, personalModel: { optimalTSB: { min: -10, max: 5 } } } }).includes('Waarom is mijn vorm zo laag?');
    assert.equal(vraag({ tsb: -20, tsbJudge: null }), false);
    assert.equal(vraag({ tsb: -20 }), true);
  });
});
