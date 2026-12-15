import { useRef } from 'react'
import s from './AdDistributions.module.css'
import { useChartTip } from './chartTip.js'

// Zelfde kleuren als de lanes in Verloop; de modale klasse krijgt de volle kleur,
// de rest dezelfde kleur getint, zodat de vorm leest en niet de vlakken.
const COLOR_MAP = {
  accent: 'var(--accent)',
  red:    'var(--chart-hr)',
  blue:   'var(--chart-cad)',
  green:  'var(--chart-speed)',
}

function Histogram({ bins, colorKey, label, unit, w = 320, h = 100 }) {
  const svgRef = useRef(null)
  const color = COLOR_MAP[colorKey] || colorKey
  const max = Math.max(...bins.map((b) => b.c), 1)
  const bw = (w - 8) / bins.length
  useChartTip(svgRef, {
    slot: bw, y0: -12, y1: h + 2,
    points: bins.map((b, i) => ({ x: 4 + i * bw + bw / 2, title: `${label} ${b.l}${unit ? ' ' + unit : ''}`,
      rows: [{ label: 'Tijd in deze klasse', value: `${b.c}%`, color }] })),
  })

  return (
    <svg
      ref={svgRef}
      width="100%"
      viewBox={`0 -16 ${w} ${h + 38}`}
      style={{ display: 'block' }}
      role="img"
      aria-label={bins.map((b) => `${b.l}: ${b.c}%`).join(', ')}
    >
      {bins.map((b, i) => {
        const bh = Math.max((b.c / max) * h, b.c > 0 ? 2 : 0)
        const isMode = b.c === max
        const x = 4 + i * bw + bw * 0.16
        const showLabel = bins.length <= 6 || i % 2 === 0
        return (
          <g key={i}>
            <rect
              x={x}
              y={h - bh}
              width={bw * 0.56}
              height={bh}
              fill={color}
              rx={4}
              opacity={isMode ? 0.9 : 0.32}
            />
            {isMode && (
              <text x={x + bw * 0.28} y={h - bh - 6} textAnchor="middle" fontSize="11" fontWeight="600"
                fill="var(--text)" fontFamily="var(--font-body)">{b.c}%</text>
            )}
            {showLabel && (
              <text
                x={x + bw * 0.28}
                y={h + 14}
                textAnchor="middle"
                fontSize="11"
                fill="var(--muted)"
                fontFamily="var(--font-body)"
              >
                {b.l}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function AdDistributions({ dist, kind = 'ride' }) {
  const panels = kind === 'run' ? [
    { label: 'Snelheid (km/u)', key: 'speed', colorKey: 'green' },
    { label: 'Hartslag (bpm)',  key: 'hr',    colorKey: 'red' },
    { label: 'Cadans (spm)',    key: 'cad',   colorKey: 'blue' },
  ] : [
    { label: 'Vermogen (W)',    key: 'power', colorKey: 'accent' },
    { label: 'Hartslag (bpm)', key: 'hr',    colorKey: 'red' },
    { label: 'Cadans (rpm)',   key: 'cad',   colorKey: 'blue' },
    { label: 'Snelheid (km/u)',key: 'speed', colorKey: 'green' },
  ]

  const visible = panels.filter(({ key }) => Array.isArray(dist?.[key]) && dist[key].length > 0)
  if (!visible.length) return null

  return (
    <div className={s.grid}>
      {visible.map(({ label, key, colorKey }) => (
        <div key={key}>
          <div className={s.panelLabel}>{label.replace(/ \(.*/, '')}<span className={s.panelUnit}>{(label.match(/\((.*)\)/) || [])[1]}</span></div>
          <Histogram bins={dist[key]} colorKey={colorKey} label={label.replace(/ \(.*/, '')} unit={(label.match(/\((.*)\)/) || [])[1]} />
        </div>
      ))}
    </div>
  )
}
