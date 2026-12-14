import { fmtDur } from './curvePick.js'

// Cursorlijn en waardelabel voor de mean-max-curves (vermogen en hartslag).

export function CurveCursor({ p, x, y, top, bottom, color, dim }) {
  return (
    <g opacity={dim ? 0.55 : 1} pointerEvents="none">
      <line x1={x(p.dur)} x2={x(p.dur)} y1={top} y2={bottom} stroke={color} strokeWidth="1" strokeDasharray="3,3" />
      <circle cx={x(p.dur)} cy={y(p.value)} r="4.5" fill={color} stroke="var(--surface)" strokeWidth="1.5" />
    </g>
  )
}

export function CurveTag({ p, x, minX, maxX, unit }) {
  const label = `${fmtDur(p.dur)} · ${p.value} ${unit}`
  const tw = label.length * 6.6 + 14
  const tx = Math.min(Math.max(x - tw / 2, minX), maxX - tw)
  return (
    <g pointerEvents="none">
      <rect x={tx} y={2} width={tw} height={20} rx={6} fill="var(--text)" opacity="0.9" />
      <text x={tx + tw / 2} y={16} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="var(--surface)" fontFamily="var(--font-body)">{label}</text>
    </g>
  )
}
