// Weergave van een ingezoomd stuk op de activiteitgrafieken (fiets en loop).
// Pure functies: geen React, geen DOM. Alleen tekenwerk; gemiddelden komen uit
// selectionStats.js en blijven op de ruwe reeks gebaseerd.

// Vensterbreedte in seconden voor het vermogen in een ingezoomd stuk. Schaalt mee
// met wat er in beeld is: tot 5 min de ruwe reeks, 20 min 4 s, een uur 12 s.
export function zoomSmoothingSec(rangeSec) {
  const sec = Math.round(rangeSec / 300)
  return sec > 1 ? sec : 0
}

// Gecentreerd voortschrijdend gemiddelde op tijd in plaats van op aantal punten,
// zodat een reeks met één punt per 2 s niet dubbel zo sterk wordt gladgestreken.
export function smoothByTime(pts, key, windowSec) {
  if (!pts?.length || !(windowSec > 0)) return pts || []
  const half = windowSec / 2
  let lo = 0, hi = 0, sum = 0
  return pts.map((p) => {
    while (hi < pts.length && pts[hi].t <= p.t + half) sum += pts[hi++][key]
    while (pts[lo].t < p.t - half) sum -= pts[lo++][key]
    return { ...p, [key]: sum / (hi - lo) }
  })
}

// Selectie voor een rij uit de intervaltabel: het blok zelf plus een aanloop en
// uitloop (15%, 8 tot 60 s), zodat begin en eind van het blok te zien zijn.
export function intervalSelection(row, durationSec) {
  const pad = Math.min(60, Math.max(8, (row.end - row.start) * 0.15))
  const max = Math.max(row.end, durationSec || row.end + pad)
  return {
    tStart: row.start, tEnd: row.end,
    viewStart: Math.max(0, row.start - pad),
    viewEnd: Math.min(max, row.end + pad),
  }
}

// Afstand tussen de streepjes op de km-as.
export function distanceTickStep(spanKm) {
  const steps = [[100, 20], [50, 10], [20, 5], [8, 2], [3, 1], [1.2, 0.5], [0.5, 0.2]]
  return (steps.find(([min]) => spanKm > min) || [0, 0.1])[1]
}

// Punten in beeld plus één buur aan elke kant, zodat de lijn tot de rand doorloopt
// (hartslag heeft één punt per 5 s). Wat buiten beeld valt knipt de grafiek af.
export function pointsInView(pts, tMin, tMax) {
  if (!pts?.length) return []
  let from = pts.findIndex(p => p.t >= tMin)
  if (from < 0) return []
  let to = from
  while (to < pts.length && pts[to].t <= tMax) to++
  return pts.slice(Math.max(0, from - 1), to + 1)
}
