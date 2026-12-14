import s from './AdPlanCompare.module.css'

export function AdPlanCompare({ activity }) {
  const { planned, zones, metrics, sessionType, durationMin } = activity
  if (!planned) return null

  const tot = (arr) => arr.reduce((a, b) => a + b, 0) || 1
  const actual = zones ? zones.map((z) => z.min) : null

  const planTotal  = tot(planned.zoneMin)
  const actTotal   = actual ? tot(actual) : Math.round(durationMin || 0)
  const sharedMax  = Math.max(planTotal, actTotal) || 1

  const planMin    = planned.durationMin || planTotal
  const loadMetric = metrics.find((m) => m.accent)
  const loadLabel  = loadMetric?.l || 'TSS'
  const loadActual = loadMetric?.v || '–'

  const rows = actual ? [
    { label: 'Gepland',   vals: planned.zoneMin, total: planTotal },
    { label: 'Werkelijk', vals: actual,           total: actTotal  },
  ] : []

  return (
    <div>
      <div className={s.planHead}>
        <div className={s.planTitle}>{planned.title}</div>
        {planned.compliance && (
          <span className={`pf-chip pf-chip--sm pf-chip--${planned.compliance.tone}`}>
            {planned.compliance.label}
          </span>
        )}
      </div>

      {!actual && (
        <div className={s.textRows}>
          <div className={s.textRow}><span className={s.barLabel}>Gepland</span><span>{planned.title}{planned.durationMin ? ` · ${planned.durationMin} min` : ''}</span></div>
          <div className={s.textRow}><span className={s.barLabel}>Gereden</span><span>{sessionType}{durationMin ? ` · ${Math.round(durationMin)} min` : ''}</span></div>
          <p className={s.note}>Zonder vermogensmeter is geen zonevergelijking op vermogen mogelijk.</p>
        </div>
      )}

      {rows.map(({ label, vals, total }) => (
        <div key={label} className={s.barRow} aria-label={`${label} zoneverdeling`}>
          <span className={s.barLabel}>{label}</span>
          <div className={s.barTrack}>
            <div
              className={s.bar}
              style={{ width: `${(total / sharedMax) * 100}%` }}
              role="img"
              aria-label={vals.map((m, i) => `Z${i + 1}: ${m}min`).join(', ')}
            >
              {vals.map((m, i) => (
                <div
                  key={i}
                  className={s.segment}
                  style={{
                    width: `${(m / tot(vals)) * 100}%`,
                    background: `var(${zones[i].cssVar})`,
                    minWidth: m > 0 ? 2 : 0,
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      ))}

      <div className={s.totals}>
        <MiniStat label="Doel-TSS"     value={planned.tss ?? '–'} />
        <MiniStat label={loadLabel}    value={loadActual} />
        <MiniStat label="Plan-tijd"    value={`${planMin}m`} />
        <MiniStat label="Rit-tijd"     value={`${actTotal}m`} good={actTotal >= planMin * 0.9} />
      </div>
    </div>
  )
}

function MiniStat({ label, value, good }) {
  return (
    <div>
      <div className={s.miniLabel}>{label}</div>
      <div
        className={s.miniValue}
        style={{ color: good ? 'var(--green)' : 'var(--text)' }}
      >
        {value}
      </div>
    </div>
  )
}
