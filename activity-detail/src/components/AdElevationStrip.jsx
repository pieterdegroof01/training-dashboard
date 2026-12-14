// Hoogteprofiel onder de kaart, gesynchroniseerd met de hoverpositie van de
// grafiek. Alleen tekenwerk: de waarden komen uit altitudeTimeline.
export function AdElevationStrip({ altitude, hoverT, height = 56 }) {
  if (!altitude || altitude.length < 2) return null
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
        <span className="pf-eyebrow">Hoogteprofiel</span>
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>{Math.round(lo)} tot {Math.round(hi)} m</span>
      </div>
      <svg width="100%" height={height} viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" role="img" aria-label={`Hoogteprofiel van ${Math.round(lo)} tot ${Math.round(hi)} meter`}>
        <path d={area} fill="var(--accent-soft)" />
        <path d={line} fill="none" stroke="var(--accent)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
        {hx != null && <line x1={hx} x2={hx} y1="0" y2={height} stroke="var(--text)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
      </svg>
    </div>
  )
}
