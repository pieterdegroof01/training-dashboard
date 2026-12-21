// Woorden bij vorm (TSB) en ACWR. De engine bepaalt of er genoeg historie is voor
// een oordeel (computeLoadMetrics): reliability 'insufficient' onder 28 dagen, daarna
// 'startup' met tsbJudge als gecorrigeerde vorm. Het getoonde getal blijft de gewone
// TSB; alleen het woord erbij rust op tsbJudge. null = geen oordeel mogelijk.
(function (root) {
  'use strict';

  const judgedTsb = m => (m && m.tsbJudge !== undefined ? m.tsbJudge : m?.tsb) ?? null;
  const tooShort = m => m?.reliability === 'insufficient';

  function tsbLabel(m, warn = -20) {
    const v = judgedTsb(m);
    if (v == null) return tooShort(m) ? 'nog geen oordeel' : '';
    return v < warn ? 'vermoeid' : v > 10 ? 'uitgerust' : 'optimaal';
  }

  function acwrLabel(m, warn = 1.3, crit = 1.5) {
    const v = m?.acwr;
    if (v == null) return tooShort(m) ? 'vanaf 28 dagen' : '';
    return v < 0.8 ? 'weinig prikkel' : v <= warn ? 'optimaal' : v <= crit ? 'verhoogd' : 'spike';
  }

  // De projectie voor zondag heeft geen gecorrigeerde variant: tijdens de opstart
  // lijkt elke belasting vermoeidheid, dus dan alleen het getal.
  function projectedTsbBand(m, tsb) {
    if (tsb == null || (m?.reliability && m.reliability !== 'ok')) return '';
    return tsb >= 5 ? 'fris' : tsb >= -10 ? 'productief' : tsb >= -25 ? 'opbouw' : 'overbelast';
  }

  const api = { judgedTsb, tooShort, tsbLabel, acwrLabel, projectedTsbBand };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PFLoadVerdict = api;
})(typeof window !== 'undefined' ? window : this);
