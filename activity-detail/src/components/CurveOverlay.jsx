// Cursorlijn voor de mean-max-curves (vermogen en hartslag). Het waardelabel is
// de gedeelde grafiek-tooltip (chartTip.js).

export function CurveCursor({ p, x, y, top, bottom, color, dim }) {
  return (
    <g opacity={dim ? 0.55 : 1} pointerEvents="none">
      <line x1={x(p.dur)} x2={x(p.dur)} y1={top} y2={bottom} stroke={color} strokeWidth="1" strokeDasharray="3,3" />
      <circle cx={x(p.dur)} cy={y(p.value)} r="4.5" fill={color} stroke="var(--surface)" strokeWidth="1.5" />
    </g>
  )
}

