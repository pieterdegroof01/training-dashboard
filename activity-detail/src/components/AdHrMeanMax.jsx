import { useRef } from 'react'
import s from './AdHrMeanMax.module.css'
import { CURVE_TICKS, fmtDur, tickLabel, nearestOnLog, useCurvePointer } from './curvePick.js'
import { CurveCursor } from './CurveOverlay.jsx'

// Continue mean-max-curve op hartslag voor activiteiten zonder gemeten vermogen.
// Punten en piekvensters komen uit engine.computeMeanMaxCurve; hier alleen
// tekenen, hover-label en klik naar het stuk in Verloop en op de kaart.

const MARKS = [60, 300, 1200, 3600]

export function AdHrMeanMax({ curve, lthr, onSelect, onPreview, w = 620, h = 190 }) {
  const svgRef = useRef(null)
  const ok = curve?.length >= 2
  const pad = { left: 40, right: 20, top: 30, bottom: 28 }
  const cw = w - pad.left - pad.right, ch = h - pad.top - pad.bottom
  const dMin = ok ? curve[0].dur : 1, dMax = ok ? curve[curve.length - 1].dur : 2
  const logMin = Math.log(dMin), logRange = (Math.log(dMax) - logMin) || 1
  const tip = (p) => ({
    x: pad.left + ((Math.log(p.dur) - logMin) / logRange) * cw,
    title: fmtDur(p.dur),
    rows: [{ label: 'Hoogste gemiddelde hartslag', value: `${p.value} bpm`, color: '--chart-hr' }],
    note: lthr ? `LTHR ${lthr} bpm` : null,
  })
  const { hover, picked, handlers } = useCurvePointer({ svgRef, curve, w, x0: pad.left, cw, logMin, logRange, onSelect, onPreview, tip })
  if (!ok) return null

  const vals = curve.map((p) => p.value)
  const lo = Math.min(...vals, lthr || Infinity) - 6
  const hi = Math.max(...vals, lthr || 0) + 4
  const x = (d) => pad.left + ((Math.log(d) - logMin) / logRange) * cw
  const y = (v) => pad.top + (1 - (v - lo) / (hi - lo)) * ch
  const line = curve.map((p, i) => `${i ? 'L' : 'M'}${x(p.dur).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')
  const area = `${line} L${x(dMax).toFixed(1)},${pad.top + ch} L${x(dMin).toFixed(1)},${pad.top + ch} Z`
  const ticks = CURVE_TICKS.filter((d) => d >= dMin && d <= dMax)
  const marks = MARKS.filter((d) => d >= dMin && d <= dMax).map((d) => nearestOnLog(curve, d))
  const ySteps = (() => {
    const step = (hi - lo) > 40 ? 20 : 10
    const out = []
    for (let v = Math.ceil(lo / step) * step; v < hi; v += step) out.push(v)
    return out
  })()
  const active = hover || picked

  return (
    <div className={s.wrap}>
      <svg ref={svgRef} width="100%" viewBox={`0 0 ${w} ${h}`} className={s.svg} style={{ cursor: 'crosshair', touchAction: 'pan-y' }}
        role="img" {...handlers}
        aria-label={`Hoogste gemiddelde hartslag: ${marks.map((p) => `${fmtDur(p.dur)} ${p.value} bpm`).join(', ')}`}>
        <defs>
          <linearGradient id="hrmm-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--chart-hr)" stopOpacity="0.22" />
            <stop offset="1" stopColor="var(--chart-hr)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {ySteps.map((v) => (
          <g key={v}>
            <line x1={pad.left} x2={pad.left + cw} y1={y(v)} y2={y(v)} stroke="var(--divider)" strokeWidth="1" />
            <text x={pad.left - 6} y={y(v) + 3.5} textAnchor="end" fontSize="11" fill="var(--muted)" fontFamily="var(--font-body)">{v}</text>
          </g>
        ))}
        {lthr && lthr > lo && lthr < hi && (
          <g>
            <line x1={pad.left} x2={pad.left + cw} y1={y(lthr)} y2={y(lthr)} stroke="var(--muted)" strokeDasharray="3,4" strokeWidth="1" opacity="0.6" />
            <text x={pad.left + cw} y={y(lthr) - 5} textAnchor="end" fontSize="11" fill="var(--muted)" fontFamily="var(--font-body)">LTHR {lthr}</text>
          </g>
        )}
        <path d={area} fill="url(#hrmm-fill)" />
        <path d={line} fill="none" stroke="var(--chart-hr)" strokeWidth="1.8" strokeLinejoin="round" />
        {!active && marks.map((p) => (
          <g key={p.dur}>
            <circle cx={x(p.dur)} cy={y(p.value)} r="3.5" fill="var(--surface)" stroke="var(--chart-hr)" strokeWidth="1.8" />
            <text x={x(p.dur)} y={y(p.value) - 9} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="var(--text)" fontFamily="var(--font-body)">{p.value}</text>
          </g>
        ))}
        {picked && hover && picked !== hover && <CurveCursor p={picked} x={x} y={y} top={pad.top} bottom={pad.top + ch} color="var(--chart-hr)" dim />}
        {active && <CurveCursor p={active} x={x} y={y} top={pad.top} bottom={pad.top + ch} color="var(--chart-hr)" />}
        {ticks.map((d) => (
          <text key={d} x={x(d)} y={h - 8} textAnchor="middle" fontSize="11" fill="var(--muted)" fontFamily="var(--font-body)">{tickLabel(d)}</text>
        ))}
      </svg>
      <p className={s.note}>
        Hoogste gemiddelde hartslag per duur in deze rit. Beweeg over de curve voor de waarde, klik om dat stuk in Verloop en op de kaart te tonen.
        {!lthr && ' Met een ingestelde LTHR zie je hoe dicht je bij je drempel kwam.'}
      </p>
    </div>
  )
}
