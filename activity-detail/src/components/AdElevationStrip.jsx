import { useRef } from 'react'
import { useChartTip } from './chartTip.js'

// Hoogteprofiel onder de kaart, gesynchroniseerd met de hoverpositie van de
// grafiek. Alleen tekenwerk: de waarden komen uit altitudeTimeline.
export function AdElevationStrip({ altitude, hoverT, height = 56 }) {
  const svgRef = useRef(null)
  const ok = altitude && altitude.length >= 2
  const tEnd = ok ? (altitude[altitude.length - 1].t || 1) : 1
  const tipStep = ok ? Math.max(1, Math.ceil(altitude.length / 500)) : 1
  const clock = (t) => { const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = Math.round(t % 60); return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}` }
  const tipPoints = []
  if (ok) for (let i = 0; i < altitude.length; i += tipStep) {
    const p = altitude[i]
    tipPoints.push({ x: (p.t / tEnd) * 1000, title: clock(p.t), rows: [{ label: 'Hoogte', value: `${Math.round(p.alt)} m`, color: '--accent' }] })
  }
  useChartTip(svgRef, { points: tipPoints, maxDist: 1000 })
  if (!ok) return null
  const W = 1000
  const tMax = altitude[altitude.length - 1].t || 1
  const vals = altitude.map((p) => p.alt)
  const lo = Math.min(...vals), hi = Math.max(...vals)
  const span = hi - lo || 1
  const step = Math.max(1, Math.floor(altitude.length / 400))
  const pts = []
  for (let i = 0; i < altitude.length; i += step) {
    const p = altitude[i]
    pts.push(`${((p.t / tMax) * W).toFixed(1)} ${(height - 3 - ((p.alt - lo) / span) * (height - 8)).toFixed(1)}`)
  }
  const line = 'M' + pts.join(' L')
  const area = `${line} L${W} ${height} L0 ${height} Z`
  const hx = hoverT != null ? (hoverT / tMax) * W : null

  return (
    <div style={{ padding: '10px 16px 12px', borderTop: '1px solid var(--divider)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
        <span className="pf-label">Hoogteprofiel</span>
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>{Math.round(lo)} tot {Math.round(hi)} m</span>
      </div>
      <svg ref={svgRef} width="100%" height={height} viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" role="img" aria-label={`Hoogteprofiel van ${Math.round(lo)} tot ${Math.round(hi)} meter`}>
        <path d={area} fill="var(--accent-soft)" />
        <path d={line} fill="none" stroke="var(--accent)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
        {hx != null && <line x1={hx} x2={hx} y1="0" y2={height} stroke="var(--text)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
      </svg>
    </div>
  )
}
