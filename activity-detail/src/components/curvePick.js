import { useState } from 'react'
import { showChartTip, hideChartTip } from './chartTip.js'

// Gedeelde interactie voor mean-max-curves (vermogen en hartslag): de curve komt
// uit engine.computeMeanMaxCurve met per punt het piekvenster (tStart/tEnd).
// Hier alleen het punt onder de cursor zoeken en het venster als selectie
// doorgeven aan grafiek en kaart.

export const CURVE_TICKS = [5, 30, 60, 300, 1200, 3600, 7200, 14400]

export function fmtDur(sec) {
  if (sec < 60) return `${Math.round(sec)} s`
  if (sec < 3600) {
    const m = Math.floor(sec / 60), s = Math.round(sec % 60)
    return s && m < 10 ? `${m}:${String(s).padStart(2, '0')} min` : `${Math.round(sec / 60)} min`
  }
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60)
  return m ? `${h}u${String(m).padStart(2, '0')}` : `${h} u`
}

export function tickLabel(sec) {
  if (sec < 60) return `${sec}s`
  if (sec < 3600) return `${sec / 60}m`
  return `${sec / 3600}u`
}

// Punt met de dichtstbijzijnde duur op de log-as (curve oplopend gesorteerd op dur).
export function nearestOnLog(curve, dur) {
  if (!curve?.length) return null
  let lo = 0, hi = curve.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (curve[mid].dur < dur) lo = mid; else hi = mid
  }
  const ld = Math.log(dur)
  return Math.abs(Math.log(curve[lo].dur) - ld) <= Math.abs(Math.log(curve[hi].dur) - ld) ? curve[lo] : curve[hi]
}

// Selectie voor grafiek en kaart. Korte pieken krijgen een breder kijkvenster
// (90 s) als context; het piekvenster zelf blijft tStart/tEnd.
export function selectionFor(point, curve) {
  if (point?.tStart == null || point?.tEnd == null) return null
  const full = curve[curve.length - 1]
  const tFirst = full.tStart ?? point.tStart
  const tLast = full.tEnd ?? point.tEnd
  const sel = { tStart: point.tStart, tEnd: point.tEnd }
  const minView = 90
  if (point.tEnd - point.tStart >= minView) return sel
  const center = (point.tStart + point.tEnd) / 2
  let vStart = center - minView / 2, vEnd = center + minView / 2
  if (vStart < tFirst) { vEnd += tFirst - vStart; vStart = tFirst }
  if (vEnd > tLast) { vStart = Math.max(tFirst, vStart - (vEnd - tLast)); vEnd = tLast }
  return { ...sel, viewStart: vStart, viewEnd: vEnd }
}

// Hover- en klikafhandeling op een SVG met log-x-as. Hover geeft het piekvenster
// live door (onPreview), een klik zet het vast als selectie (onSelect).
// tip(p) levert { x, title, rows } voor de gedeelde grafiek-tooltip.
export function useCurvePointer({ svgRef, curve, w, x0, cw, logMin, logRange, onSelect, onPreview, tip }) {
  const [hover, setHover] = useState(null)
  const [picked, setPicked] = useState(null)

  function pointAt(e) {
    const svg = svgRef.current
    if (!svg || !curve?.length) return null
    const r = svg.getBoundingClientRect()
    const mx = (e.clientX - r.left) * (w / r.width)
    if (mx < x0 - 8 || mx > x0 + cw + 8) return null
    const dur = Math.exp(logMin + (Math.min(Math.max(mx, x0), x0 + cw) - x0) / cw * logRange)
    return nearestOnLog(curve, dur)
  }

  return {
    hover, picked,
    handlers: {
      onPointerMove: (e) => {
        const p = pointAt(e)
        if (tip) { if (p) { const c = tip(p); showChartTip(svgRef.current, c.x, e, c) } else hideChartTip(svgRef.current) }
        if (p === hover) return
        setHover(p)
        onPreview?.(p ? selectionFor(p, curve) : null)
      },
      onPointerLeave: (e) => { setHover(null); onPreview?.(null); if (tip && e.pointerType === 'mouse') hideChartTip(svgRef.current) },
      onClick: (e) => {
        const p = pointAt(e)
        if (!p) return
        if (tip && (e.nativeEvent?.pointerType || e.pointerType) !== 'mouse') { const c = tip(p); showChartTip(svgRef.current, c.x, e, c) }
        setPicked(p)
        const sel = selectionFor(p, curve)
        if (sel) onSelect?.(sel)
      },
    },
  }
}
