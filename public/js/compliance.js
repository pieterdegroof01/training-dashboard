// Compliance per geplande sessie (M3, Week-tab), zelfde codering als
// TrainingPeaks: binnen 20% van de geplande TSS is op plan, 21 tot 50%
// afwijking is een waarschuwing, meer dan 50% of gemist is rood.
// Eén bron: de browser leest window.PFCompliance, de tests require() dit
// bestand. Geen eigen klok: "gemist" komt alleen uit session.missed, dat de
// server na de matchgrens zet (matchPlannedToActual).
(function (root) {
  'use strict';

  const COMPLIANCE_TSS_BANDS = Object.freeze({ ok: 0.20, warn: 0.50 });

  function isDone(s) {
    return !s.missed && (s.completionScore !== undefined || !!s.matchedActivityId || !!s.matchedWorkoutId);
  }

  // tone: ok | warn | bad | plan | extra | rest
  // ratio: actualTSS / geplande TSS, alleen als beide bestaan.
  function sessionCompliance(s) {
    if (!s) return { tone: 'plan', ratio: null };
    if (s.type === 'rest') return { tone: 'rest', ratio: null };
    if (s.unplanned) return { tone: 'extra', ratio: null };
    if (s.missed) return { tone: 'bad', ratio: null };
    if (!isDone(s)) return { tone: 'plan', ratio: null };
    const plan = Number(s.targetTSS || s.tss) || 0;
    const actual = Number(s.actualTSS) || 0;
    // Kracht heeft geen TSS-kanaal: uitgevoerd is uitgevoerd.
    if (!(plan > 0) || !(actual > 0)) return { tone: 'ok', ratio: null };
    const ratio = actual / plan;
    const dev = Math.abs(ratio - 1);
    const tone = dev <= COMPLIANCE_TSS_BANDS.ok + 1e-9 ? 'ok'
      : dev <= COMPLIANCE_TSS_BANDS.warn + 1e-9 ? 'warn' : 'bad';
    return { tone, ratio };
  }

  const api = { COMPLIANCE_TSS_BANDS, sessionCompliance, isDone };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PFCompliance = api;
})(typeof window !== 'undefined' ? window : this);
