// Pure labelhelpers voor de detailpagina. Geen berekeningen: alleen de vertaling
// van wat server en engine leveren naar wat de UI toont. Getest in
// test/activityLabels.unit.test.js.

// Belastingbron uit engine.computeETLForActivity().tssSource
export function loadLabel(tssSource) {
  switch (tssSource) {
    case 'power':            return { l: 'TSS', flag: null }
    case 'power_unverified': return { l: 'TSS', flag: 'onbevestigd' }
    case 'hr':               return { l: 'hrTSS', flag: null }
    case 'fallback':         return { l: 'Belasting', flag: 'schatting' }
    default:                 return { l: 'TSS', flag: null }
  }
}

// Vermogensbron uit server.assignPowerSource (Strava device_watts)
export function powerFlag(powerSource) {
  if (powerSource === 'measured') return null
  if (powerSource === 'estimated') return 'Strava-schatting'
  return 'bron onbekend'
}

// Compliance-drempels op completionScore (0-10, planner.scoreEnduranceSession).
// Coachingconventie van PeakForm, geen literatuurgrens.
export const COMPLIANCE_THRESHOLDS = { ok: 8, warn: 5 }

export function complianceFromScore(score) {
  if (score == null || !isFinite(score)) return null
  if (score >= COMPLIANCE_THRESHOLDS.ok)   return { tone: 'ok',   label: 'Volgens plan' }
  if (score >= COMPLIANCE_THRESHOLDS.warn) return { tone: 'warn', label: 'Deels volgens plan' }
  return { tone: 'bad', label: 'Afwijking van plan' }
}

// Weergavelabel in zinsvorm voor de interne sleutels van dataTransform (AFSTAND,
// GEM. W). Afkortingen (TSS, NP, IF, VI, EF, GAP) blijven zoals ze zijn.
const DISPLAY_LABELS = {
  AFSTAND: 'Afstand', TIJD: 'Duur', TEMPO: 'Tempo', 'GEM. HR': 'Gem. hartslag',
  STIJGING: 'Stijging', CADANS: 'Cadans', 'GEM. W': 'Gem. vermogen',
  SNELHEID: 'Snelheid', KOPPELING: 'Aerobe koppeling',
}
export function displayLabel(l) {
  return DISPLAY_LABELS[l] ?? l
}
