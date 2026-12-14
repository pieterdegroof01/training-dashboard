import s from './AdZoneBar.module.css'

// Zoneverdeling als balk plus een rustige legenda: één regel per zone met naam,
// eventueel het hartslagbereik (bounds = bovengrenzen Z1..Z4 in bpm uit de engine),
// minuten en aandeel. Zones zonder tijd worden gedimd, niet weggelaten.
function range(bounds, i) {
  if (!bounds) return null
  if (i === 0) return `< ${bounds[0]}`
  if (i === 4) return `≥ ${bounds[3]}`
  return `${bounds[i - 1]}–${bounds[i] - 1}`
}

export function AdZoneBar({ zones, bounds = null, compact = false }) {
  const tot = zones.reduce((sum, z) => sum + z.min, 0) || 1

  return (
    <div>
      <div
        className={`${s.bar} ${compact ? s.barCompact : ''}`}
        role="img"
        aria-label={`Zoneverdeling: ${zones.map(z => `${z.z} ${z.min} minuten`).join(', ')}`}
      >
        {zones.map((z) => (
          <div
            key={z.z}
            className={s.segment}
            title={`${z.z} ${z.name} · ${z.min} min`}
            style={{
              width: `${(z.min / tot) * 100}%`,
              background: `var(${z.cssVar})`,
              minWidth: z.min > 0 ? 2 : 0,
            }}
          />
        ))}
      </div>

      <ul className={s.legend} aria-label="Zone-legenda">
        {zones.map((z, i) => (
          <li key={z.z} className={`${s.row} ${z.min === 0 ? s.empty : ''}`}>
            <span className={s.dot} style={{ background: `var(${z.cssVar})` }} aria-hidden="true" />
            <span className={s.name}><b>{z.z}</b> {z.name}</span>
            {bounds && <span className={s.range}>{range(bounds, i)} bpm</span>}
            <span className={s.min}>{z.min}<span className={s.unit}> min</span></span>
            <span className={s.pct}>{Math.round((z.min / tot) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
