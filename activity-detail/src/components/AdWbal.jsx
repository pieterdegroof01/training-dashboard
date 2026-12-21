// W'bal — Skiba differentiaalmodel (2014/2015)
// Bron: Skiba et al. 2014 "Modeling the expenditure and reconstitution of work capacity above
// critical power" en Skiba et al. 2015 update van tau_w.
//
// Depletion:        W'(t) = W'(t-1) − [P(t) − CP] · dt        (wanneer P(t) > CP)
// Reconstitution:   W'(t) = W'(t-1) + [W'0 − W'(t-1)] · (1 − e^(−dt/τ_w))
//                   τ_w = 546 · e^(−0.01·(CP−P(t))) + 316     (Skiba 2015)

import { useRef } from 'react'
import s from './AdWbal.module.css'
import { useChartTip } from './chartTip.js'

export function AdWbal({ wbalData, powerSeries, xLabels: xLabelsProp, w = 620, h = 140 }) {
  const { cp, wPrime, wPrimeSE, source, series: wbalSeries } = wbalData
  const pad = { l: 44, r: 12, t: 12, b: 22 }
  const cw = w - pad.l - pad.r
  const ch = h - pad.t - pad.b

  const series = wbalSeries.map((p) => p.wbal)

  const EXHAUSTION_THRESHOLD = 1500 // 1.5 kJ = praktische uitputting

  const minWbal = Math.min(...series)
  const maxY = wPrime * 1.02
  const minY = Math.min(0, minWbal * 0.9)
  const rangeY = maxY - minY

  const pts = series.map((v, i) => [
    pad.l + (i / (series.length - 1)) * cw,
    pad.t + (1 - (v - minY) / rangeY) * ch,
  ])

  const path = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x},${y}`).join(' ')
  const fillPath = `${path} L${pts[pts.length - 1][0]},${pad.t + ch} L${pad.l},${pad.t + ch} Z`

  // Y-as: W'0, halverwege en uitputtingsdrempel
  const yLines = [wPrime, wPrime / 2, EXHAUSTION_THRESHOLD].filter(v => v >= minY && v <= maxY)

  const yPos = (v) => pad.t + (1 - (v - minY) / rangeY) * ch
  const formatKj = (v) => `${(v / 1000).toFixed(0)} kJ`

  // Status hangt af van hoe vol W'bal aan het eind is
  const finalWbal = series[series.length - 1]
  const pctFull = Math.round((finalWbal / wPrime) * 100)
  const statusGood = finalWbal > wPrime * 0.7
  const maxPower = Math.max(...powerSeries)
  const aboveCP = maxPower > cp

  const xLabels = xLabelsProp || ['0', '30m', '1u', '1u30', '2u']
  const svgRef = useRef(null)
  const tipStep = Math.max(1, Math.ceil(series.length / 600))
  const clock = (t) => { const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = Math.round(t % 60); return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}` }
  const tipPoints = []
  for (let i = 0; i < pts.length; i += tipStep) {
    tipPoints.push({ x: pts[i][0], title: wbalSeries[i].t != null ? clock(wbalSeries[i].t) : null,
      rows: [{ label: "W'bal", value: `${(series[i] / 1000).toFixed(1).replace('.', ',')} kJ`, color: '--accent', y: pts[i][1] }] })
  }
  useChartTip(svgRef, { points: tipPoints, y0: pad.t, y1: pad.t + ch })

  return (
    <div>
      <div className={s.header}>
        <div className={s.stats}>
          <Stat label="CP" value={`${cp} W`} />
          <Stat label="W'" value={`${(wPrime / 1000).toFixed(1).replace('.', ',')} kJ${wPrimeSE ? ` ±${(wPrimeSE/1000).toFixed(1).replace('.', ',')}` : ''}`} />
          <Stat label="Eind W'bal" value={`${(finalWbal / 1000).toFixed(1).replace('.', ',')} kJ`} color={statusGood ? 'var(--green)' : 'var(--yellow)'} />
          <Stat label="% Vol" value={`${pctFull}%`} color={statusGood ? 'var(--green)' : 'var(--yellow)'} />
        </div>
        <div
          className={s.statusPill}
          style={{ color: statusGood ? 'var(--green)' : 'var(--yellow)', borderColor: statusGood ? 'var(--green)' : 'var(--yellow)' }}
        >
          {statusGood ? 'Onder de drempel, W\'bal vrijwel vol' : 'W\'bal flink aangesproken'}
        </div>
      </div>

      <svg
        ref={svgRef}
        width="100%"
        viewBox={`0 0 ${w} ${h}`}
        className={s.svg}
        role="img"
        aria-label={`W'bal curve: eindstand ${(finalWbal / 1000).toFixed(1).replace('.', ',')} kJ van ${(wPrime / 1000).toFixed(0)} kJ (${pctFull}% vol)`}
      >
        {/* Horizontale referentielijnen */}
        {yLines.map((v) => {
          const y = yPos(v)
          const isExhaustion = v === EXHAUSTION_THRESHOLD
          return (
            <g key={v}>
              <line
                x1={pad.l} x2={w - pad.r}
                y1={y} y2={y}
                stroke={isExhaustion ? 'var(--chart-hr)' : 'var(--divider)'}
                strokeWidth={isExhaustion ? 1.5 : 1}
                strokeDasharray={isExhaustion ? '4 3' : undefined}
              />
              <text
                x={pad.l - 5}
                y={y + 3.5}
                textAnchor="end"
                fontSize="11"
                fill={isExhaustion ? 'var(--chart-hr)' : 'var(--muted)'}
                fontFamily="var(--font-body)"
              >
                {formatKj(v)}
              </text>
              {isExhaustion && (
                <text
                  x={w - pad.r - 2}
                  y={y - 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="var(--chart-hr)"
                  fontFamily="var(--font-body)"
                >
                  uitputting
                </text>
              )}
            </g>
          )
        })}

        {/* Fill */}
        <path
          d={fillPath}
          fill="var(--accent)"
          style={{ opacity: 'var(--fill-opacity)' }}
        />

        {/* W'bal lijn */}
        <path
          d={path}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* X-as labels */}
        {xLabels.map((l, i) => (
          <text
            key={i}
            x={pad.l + (i / (xLabels.length - 1)) * cw}
            y={h - 5}
            textAnchor={i === 0 ? 'start' : i === xLabels.length - 1 ? 'end' : 'middle'}
            fontSize="11"
            fill="var(--muted)"
            fontFamily="var(--font-body)"
          >
            {l}
          </text>
        ))}
      </svg>

      <p className={s.note}>
        Skiba 2014/2015 differentiaalmodel · CP en W' gefit op 90 dagen, FTP op 60 dagen, tot de ritdatum (bron: {source || 'onbekend'}) ·
        Drempel 1,5 kJ = praktische uitputting ·{' '}
        {aboveCP ? (
          <>
            Pieken tot <strong>{maxPower}W</strong> lagen boven CP ({cp}W); W'bal daalde naar{' '}
            <strong>{pctFull}%</strong> ({(finalWbal / 1000).toFixed(1).replace('.', ',')} kJ).{' '}
            {statusGood
              ? 'De reserve bleef ruim: de inspanningen boven CP waren kort genoeg om tussendoor te herstellen.'
              : 'Substantieel verbruik van de anaerobe reserve: de inspanningen boven CP waren intensief of lang.'}
          </>
        ) : (
          <>
            Alle inspanningen (<strong>{maxPower}W max</strong>) bleven onder CP ({cp}W):
            W'bal bleef vrijwel vol. Dat bevestigt dat de blokken correct sub-threshold gedoseerd waren.
          </>
        )}
      </p>
    </div>
  )
}

function Stat({ label, value, color }) {
  return (
    <div className={s.stat}>
      <div className={s.statLabel}>{label}</div>
      <div className={s.statValue} style={{ color: color || 'var(--text)' }}>{value}</div>
    </div>
  )
}
