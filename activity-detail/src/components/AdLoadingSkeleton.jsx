import { useEffect, useRef } from 'react'
import '../../../public/js/pf-mark.js'
import s from './AdLoadingSkeleton.module.css'

// Laadstaat in de vorm van de pagina: hero, kaart, vier kerncijfers en de kaartvlakken
// eronder als shimmer-blokken, met de PeakForm-mark als loader (zelfde loop als de sync-loader).
function Mark() {
  const ref = useRef(null)
  useEffect(() => {
    const svg = ref.current
    window.PFMark?.loop(svg)
    return () => { window.PFMark?.stop(svg) }
  }, [])
  return (
    <svg ref={ref} className={s.mark} width="40" height="40" viewBox="0 0 96 96" fill="none" aria-hidden="true">
      <rect className="pf-mark-tile" x="2" y="2" width="92" height="92" rx="22" fill="var(--accent)" style={{ transformBox: 'view-box', transformOrigin: '48px 48px' }} />
      <path className="pf-mark-base" d="M18 64 L 48 28 L 78 64" stroke="var(--surface)" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <g className="pf-mark-trace" fill="none" stroke="var(--surface)" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
        <path className="pf-mark-l" d="M18 64 L 48 28" strokeDasharray="47.5 200" strokeDashoffset="48" />
        <path className="pf-mark-r" d="M48 28 L 78 64" strokeDasharray="47.5 200" strokeDashoffset="48" />
      </g>
      <circle className="pf-mark-dot" cx="48" cy="74" r="5" fill="var(--surface)" style={{ transformBox: 'view-box', transformOrigin: '48px 74px' }} />
    </svg>
  )
}

const Bar = ({ w, h = 14, r }) => (
  <span className="pf-skel" style={{ width: w, height: h, borderRadius: r }} />
)

function Kpis({ phone }) {
  return (
    <div className={`${s.kpis} ${phone ? s.kpisPhone : ''}`}>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className={s.kpi}>
          <Bar w="44%" h={11} />
          <Bar w="62%" h={34} r={8} />
          <Bar w="70%" h={12} />
        </div>
      ))}
    </div>
  )
}

function ChartCard({ h = 260, title = '30%' }) {
  return (
    <div className={`pf-card ${s.card}`}>
      <div className={s.cardHead}><Bar w={title} h={18} /><Bar w="22%" h={12} /></div>
      <span className="pf-skel" style={{ height: h, borderRadius: 12 }} />
    </div>
  )
}

function RailCard() {
  return (
    <div className={`pf-card ${s.card}`}>
      {[0, 1, 2].map((i) => (
        <div key={i} className={s.railBlock}>
          <Bar w="48%" h={18} />
          <Bar w="100%" h={12} />
          <Bar w="86%" h={12} />
          <Bar w="64%" h={12} />
        </div>
      ))}
    </div>
  )
}

export function AdLoadingSkeleton({ layout = 'desktop' }) {
  const phone = layout !== 'desktop'
  const status = (
    <div className={s.status}>
      <Mark />
      <span>Activiteit laden</span>
    </div>
  )

  if (phone) {
    return (
      <div className={s.phone} role="status" aria-busy="true" aria-label="Activiteit laden">
        <span className={`pf-skel ${s.mapPhone}`} />
        <div className={s.phoneBody}>
          {status}
          <Bar w="80%" h={30} r={8} />
          <Bar w="55%" h={14} />
          <Kpis phone />
          <ChartCard h={200} title="40%" />
        </div>
      </div>
    )
  }

  return (
    <div className={s.desktop} role="status" aria-busy="true" aria-label="Activiteit laden">
      <div className={s.heroRow}>
        <div className={s.heroText}>
          {status}
          <Bar w="38%" h={11} />
          <Bar w="88%" h={48} r={10} />
          <Bar w="60%" h={48} r={10} />
          <Bar w="70%" h={14} />
          <Bar w="92%" h={14} />
        </div>
        <div className={`pf-card ${s.heroMap}`}><span className="pf-skel" /></div>
      </div>
      <Kpis />
      <div className={s.body}>
        <div className={s.main}>
          <ChartCard />
          <ChartCard h={200} title="38%" />
        </div>
        <div className={s.rail}><RailCard /></div>
      </div>
    </div>
  )
}
