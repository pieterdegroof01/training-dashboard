import s from './AdHrMeanMax.module.css'

// Mean-max-curve op hartslag voor activiteiten zonder gemeten vermogen.
// Waarden komen uit engine.computeMeanMaxCurve; hier alleen tekenen en het
// bijbehorende piekvenster zoeken voor de selectie in grafiek en kaart.

function label(dur) {
  return dur < 3600 ? `${Math.round(dur / 60)} min` : `${dur / 3600} u`
}

function peakWindow(hr, durS) {
  if (!hr?.length) return null
  const n = Math.max(1, Math.round(durS / 5))
  if (n >= hr.length) return { tStart: hr[0].t, tEnd: hr[hr.length - 1].t }
  let sum = 0
  for (let i = 0; i < n; i++) sum += hr[i].hr
  let best = sum, bi = 0
  for (let i = n; i < hr.length; i++) {
    sum += hr[i].hr - hr[i - n].hr
    if (sum > best) { best = sum; bi = i - n + 1 }
  }
  return { tStart: hr[bi].t, tEnd: hr[bi + n - 1].t }
}

export function AdHrMeanMax({ curve, hr, lthr, onSelect, w = 620, h = 170 }) {
  if (!curve?.length) return null
  const pad = { left: 40, right: 20, top: 26, bottom: 28 }
  const cw = w - pad.left - pad.right, ch = h - pad.top - pad.bottom
  const vals = curve.map((p) => p.value)
  const lo = Math.min(...vals, lthr || Infinity) - 6
  const hi = Math.max(...vals, lthr || 0) + 4
  const lx = (d) => Math.log(d)
  const x = (d) => pad.left + ((lx(d) - lx(curve[0].dur)) / ((lx(curve[curve.length - 1].dur) - lx(curve[0].dur)) || 1)) * cw
  const y = (v) => pad.top + (1 - (v - lo) / (hi - lo)) * ch
  const line = curve.map((p, i) => `${i ? 'L' : 'M'}${x(p.dur).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')
  const area = `${line} L${x(curve[curve.length - 1].dur).toFixed(1)},${pad.top + ch} L${x(curve[0].dur).toFixed(1)},${pad.top + ch} Z`

  return (
    <div className={s.wrap}>
      <svg width="100%" viewBox={`0 0 ${w} ${h}`} className={s.svg} role="img"
        aria-label={`Hoogste gemiddelde hartslag: ${curve.map((p) => `${label(p.dur)} ${p.value} bpm`).join(', ')}`}>
        <defs>
          <linearGradient id="hrmm-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--chart-hr)" stopOpacity="0.22" />
            <stop offset="1" stopColor="var(--chart-hr)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {lthr && lthr > lo && lthr < hi && (
          <g>
            <line x1={pad.left} x2={pad.left + cw} y1={y(lthr)} y2={y(lthr)} stroke="var(--muted)" strokeDasharray="3,4" strokeWidth="1" opacity="0.6" />
            <text x={pad.left + cw} y={y(lthr) - 5} textAnchor="end" fontSize="11" fill="var(--muted)" fontFamily="var(--font-body)">LTHR {lthr}</text>
          </g>
        )}
        <path d={area} fill="url(#hrmm-fill)" />
        <path d={line} fill="none" stroke="var(--chart-hr)" strokeWidth="1.8" strokeLinejoin="round" />
        {curve.map((p) => (
          <g key={p.dur} className={s.pt} onClick={() => onSelect?.(peakWindow(hr, p.dur))}>
            <circle cx={x(p.dur)} cy={y(p.value)} r="12" fill="transparent" />
            <circle cx={x(p.dur)} cy={y(p.value)} r="4" fill="var(--surface)" stroke="var(--chart-hr)" strokeWidth="2" />
            <text x={x(p.dur)} y={y(p.value) - 10} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--text)" fontFamily="var(--font-body)">{p.value}</text>
            <text x={x(p.dur)} y={h - 8} textAnchor="middle" fontSize="11" fill="var(--muted)" fontFamily="var(--font-body)">{label(p.dur)}</text>
          </g>
        ))}
      </svg>
      <p className={s.note}>
        Hoogste gemiddelde hartslag per duur in deze rit. Klik een punt om dat stuk in grafiek en kaart te tonen.
        {!lthr && ' Met een ingestelde LTHR zie je hoe dicht je bij je drempel kwam.'}
      </p>
    </div>
  )
}
