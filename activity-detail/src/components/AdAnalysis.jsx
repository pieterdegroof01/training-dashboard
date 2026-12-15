import { useRef, useState } from 'react'
import s from './AdAnalysis.module.css'

// Cadans en efficiëntie (fiets). Alle getallen komen uit engine.computeRideAnalysis;
// hier alleen tekenen. Het koppelingspercentage zelf staat bij de kerncijfers.

const AX = { fontSize: 11, fill: 'var(--muted)', fontFamily: 'var(--font-body)' }

function Tag({ x, minX, maxX, label }) {
  const tw = label.length * 6.6 + 14
  const tx = Math.min(Math.max(x - tw / 2, minX), maxX - tw)
  return (
    <g pointerEvents="none">
      <rect x={tx} y={2} width={tw} height={20} rx={6} fill="var(--text)" opacity="0.9" />
      <text x={tx + tw / 2} y={16} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="var(--surface)" fontFamily="var(--font-body)">{label}</text>
    </g>
  )
}

const fmtMin = (t) => `${Math.round(t / 60)} min`
const nl2 = (v) => v.toFixed(2).replace('.', ',')

/* EF-verloop: vermogen per hartslag in vensters van 5 minuten */
function EfCourse({ course, dc, w = 320, h = 190 }) {
  const svgRef = useRef(null)
  const [hi, setHi] = useState(null)
  const pad = { l: 36, r: 10, t: 30, b: 24 }
  const cw = w - pad.l - pad.r, ch = h - pad.t - pad.b
  const vals = course.filter((p) => p.ef != null).map((p) => p.ef)
  const refs = dc ? [dc.ef1, dc.ef2] : []
  const lo0 = Math.min(...vals, ...refs), hi0 = Math.max(...vals, ...refs)
  const span = Math.max(hi0 - lo0, 0.2)
  const lo = lo0 - span * 0.12, top = hi0 + span * 0.12
  const t0 = course[0].t, t1 = course[course.length - 1].t
  const x = (t) => pad.l + ((t - t0) / ((t1 - t0) || 1)) * cw
  const y = (v) => pad.t + (1 - (v - lo) / (top - lo)) * ch

  // Lijn met onderbrekingen waar een venster te weinig dekking had
  const runs = []
  let cur = []
  for (const p of course) {
    if (p.ef == null) { if (cur.length) runs.push(cur); cur = [] } else cur.push(p)
  }
  if (cur.length) runs.push(cur)
  const line = (r) => r.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.ef).toFixed(1)}`).join(' ')
  const area = (r) => `${line(r)} L${x(r[r.length - 1].t).toFixed(1)},${pad.t + ch} L${x(r[0].t).toFixed(1)},${pad.t + ch} Z`

  const step = span > 0.6 ? 0.2 : 0.1
  const ticks = []
  for (let v = Math.ceil(lo / step) * step; v < top; v += step) ticks.push(Math.round(v * 100) / 100)
  const tStep = (t1 - t0) > 5400 ? 1800 : (t1 - t0) > 2400 ? 900 : 600
  const xTicks = []
  for (let t = Math.ceil(t0 / tStep) * tStep; t <= t1; t += tStep) xTicks.push(t)
  const mid = (t0 + t1) / 2

  const onMove = (e) => {
    const r = svgRef.current.getBoundingClientRect()
    const sx = ((e.clientX - r.left) / r.width) * w
    let best = null, bd = Infinity
    for (const p of course) {
      if (p.ef == null) continue
      const d = Math.abs(x(p.t) - sx)
      if (d < bd) { bd = d; best = p }
    }
    setHi(best)
  }

  return (
    <svg ref={svgRef} width="100%" viewBox={`0 0 ${w} ${h}`} className={s.svg} role="img"
      onPointerMove={onMove} onPointerLeave={() => setHi(null)} style={{ touchAction: 'pan-y' }}
      aria-label={`Vermogen per hartslag over de rit, van ${vals[0]?.toFixed(2)} naar ${vals[vals.length - 1]?.toFixed(2)} watt per slag`}>
      <defs>
        <linearGradient id="ef-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--accent)" stopOpacity="0.2" />
          <stop offset="1" stopColor="var(--accent)" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={pad.l} x2={pad.l + cw} y1={y(v)} y2={y(v)} stroke="var(--divider)" strokeWidth="1" />
          <text x={pad.l - 6} y={y(v) + 3.5} textAnchor="end" {...AX}>{v.toFixed(1).replace('.', ',')}</text>
        </g>
      ))}
      {runs.map((r, i) => <path key={`a${i}`} d={area(r)} fill="url(#ef-fill)" />)}
      {runs.map((r, i) => <path key={`l${i}`} d={line(r)} fill="none" stroke="var(--accent)" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />)}
      {dc && (
        <g pointerEvents="none">
          <line x1={pad.l} x2={x(mid)} y1={y(dc.ef1)} y2={y(dc.ef1)} stroke="var(--text)" strokeWidth="1" strokeDasharray="4,4" opacity="0.55" />
          <line x1={x(mid)} x2={pad.l + cw} y1={y(dc.ef2)} y2={y(dc.ef2)} stroke="var(--text)" strokeWidth="1" strokeDasharray="4,4" opacity="0.55" />
          <line x1={x(mid)} x2={x(mid)} y1={pad.t} y2={pad.t + ch} stroke="var(--divider)" strokeWidth="1" />
          <text x={pad.l + 4} y={pad.t - 6} {...AX}>1e helft gem. {nl2(dc.ef1)}</text>
          <text x={x(mid) + 4} y={pad.t - 6} {...AX}>2e helft gem. {nl2(dc.ef2)}</text>
        </g>
      )}
      {xTicks.map((t) => (
        <text key={t} x={x(t)} y={h - 6} textAnchor="middle" {...AX}>{fmtMin(t)}</text>
      ))}
      {hi && (
        <g pointerEvents="none">
          <line x1={x(hi.t)} x2={x(hi.t)} y1={pad.t} y2={pad.t + ch} stroke="var(--accent)" strokeWidth="1" strokeDasharray="3,3" />
          <circle cx={x(hi.t)} cy={y(hi.ef)} r="4.5" fill="var(--accent)" stroke="var(--surface)" strokeWidth="1.5" />
          <Tag x={x(hi.t)} minX={pad.l} maxX={pad.l + cw} label={`${fmtMin(hi.t)} · ${nl2(hi.ef)} W per slag`} />
        </g>
      )}
    </svg>
  )
}

/* Vermogen tegen hartslag als dichtheid, assen op P2–P98 */
function PowerHrDensity({ d, w = 320, h = 190 }) {
  const pad = { l: 36, r: 10, t: 12, b: 24 }
  const cw = w - pad.l - pad.r, ch = h - pad.t - pad.b
  const [x0, x1] = d.xDomain, [y0, y1] = d.yDomain
  const x = (v) => pad.l + ((v - x0) / (x1 - x0)) * cw
  const y = (v) => pad.t + (1 - (v - y0) / (y1 - y0)) * ch
  const cwCell = cw / d.nx, chCell = ch / d.ny
  const tick = (lo, hi, n) => {
    const raw = (hi - lo) / n
    const st = [5, 10, 20, 25, 50, 100].find((v) => v >= raw) || 100
    const out = []
    for (let v = Math.ceil(lo / st) * st; v <= hi; v += st) out.push(v)
    return out
  }
  const trend = d.trend?.map((p, i) => `${i ? 'L' : 'M'}${x(p.w).toFixed(1)},${y(p.hr).toFixed(1)}`).join(' ')

  return (
    <svg width="100%" viewBox={`0 0 ${w} ${h}`} className={s.svg} role="img"
      aria-label={`Vermogen tegen hartslag, ${x0} tot ${x1} watt en ${y0} tot ${y1} slagen per minuut`}>
      {tick(y0, y1, 4).map((v) => (
        <g key={v}>
          <line x1={pad.l} x2={pad.l + cw} y1={y(v)} y2={y(v)} stroke="var(--divider)" strokeWidth="1" />
          <text x={pad.l - 6} y={y(v) + 3.5} textAnchor="end" {...AX}>{v}</text>
        </g>
      ))}
      {d.cells.map((c) => (
        <rect key={`${c.ix}-${c.iy}`} x={pad.l + c.ix * cwCell + 0.5} y={pad.t + (d.ny - 1 - c.iy) * chCell + 0.5}
          width={cwCell - 1} height={chCell - 1} rx="1.5"
          fill="var(--accent)" opacity={(0.12 + 0.78 * Math.sqrt(c.share)).toFixed(2)} />
      ))}
      {trend && <path d={trend} fill="none" stroke="var(--chart-hr)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
      {trend && d.trend.map((p) => <circle key={p.w} cx={x(p.w)} cy={y(p.hr)} r="2.6" fill="var(--chart-hr)" stroke="var(--surface)" strokeWidth="1" />)}
      {tick(x0, x1, 4).map((v) => (
        <text key={v} x={x(v)} y={h - 6} textAnchor="middle" {...AX}>{v} W</text>
      ))}
    </svg>
  )
}

/* Tijd per cadansband */
function CadenceBands({ bands }) {
  const max = Math.max(...bands.map((b) => b.min)) || 1
  return (
    <div className={s.bands} role="list" aria-label="Tijd per cadansband">
      {bands.map((b) => (
        <div key={b.label} className={s.bandRow} role="listitem" aria-label={`${b.label} rpm: ${Math.round(b.min)} minuten`}>
          <span className={s.bandLabel}>{b.label}</span>
          <span className={s.bandTrack}>
            <span className={s.bandFill} style={{ width: `${(b.min / max) * 100}%` }} />
          </span>
          <span className={s.bandVal}>{Math.round(b.min)} min<span className={s.bandPct}>{b.pct}%</span></span>
        </div>
      ))}
    </div>
  )
}

export function AdAnalysis({ ra, decoupling, avgCadence, layout = 'desktop' }) {
  const isDesktop = layout === 'desktop'
  const { powerHr, efCourse, cadenceBands } = ra || {}
  return (
    <div className={s.wrap}>
      {(efCourse || powerHr) && (
        <div className={`${s.grid} ${isDesktop ? s.two : ''}`}>
          {efCourse && (
            <figure className={s.fig}>
              <figcaption className={s.title}>Vermogen per hartslag</figcaption>
              <EfCourse course={efCourse} dc={decoupling} />
              <p className={s.note}>
                Gemiddeld vermogen gedeeld door gemiddelde hartslag, per 5 minuten. Zakt de lijn bij gelijk vermogen, dan loopt je hartslag op. Het verschil tussen de gemiddelden van beide helften is de aerobe koppeling bovenaan.
              </p>
            </figure>
          )}
          {powerHr && (
            <figure className={s.fig}>
              <figcaption className={s.title}>Hartslag bij elk vermogen</figcaption>
              <PowerHrDensity d={powerHr} />
              <p className={s.note}>
                Donkerder is meer tijd, in blokken van 30 seconden. De lijn is je mediane hartslag per vermogensband. Sprints en stilstand vallen buiten de assen.
              </p>
            </figure>
          )}
        </div>
      )}
      {cadenceBands && (
        <figure className={s.fig}>
          <figcaption className={s.title}>
            Cadans{avgCadence ? <span className={s.sub}>gemiddeld {avgCadence} rpm tijdens trappen</span> : null}
          </figcaption>
          <CadenceBands bands={cadenceBands} />
        </figure>
      )}
    </div>
  )
}
