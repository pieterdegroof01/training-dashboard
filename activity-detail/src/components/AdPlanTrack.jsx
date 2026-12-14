import s from './AdPlanTrack.module.css'

// Geplande structuur als één strook, op een as van 0 tot max(geplande duur,
// werkelijke duur), zodat geplande en gereden duur direct vergelijkbaar zijn.
// Tekent alleen wat het plan zegt; vergelijkt niets met de uitvoering.
export function AdPlanTrack({ planned, durationMin }) {
  if (!planned?.blocks?.length) return null

  const segs = []
  let t = 0
  for (const b of planned.blocks) {
    for (let r = 0; r < (b.rep || 1); r++) {
      segs.push({ start: t, d: b.d, work: b.kind !== 'warmup' && b.kind !== 'cooldown', label: b.t })
      t += b.d
      if (b.rec && r < (b.rep || 1) - 1) t += b.rec
    }
  }
  const planMin = planned.durationMin || t
  const axis = Math.max(planMin, durationMin || 0, t) || 1
  const pct = (m) => `${(m / axis) * 100}%`
  const workCount = segs.filter((x) => x.work).length

  return (
    <div className={s.track}>
      <span className="pf-eyebrow">Gepland</span>
      <div className={s.lane} role="img"
        aria-label={`Gepland: ${planned.title}, ${planMin} minuten${workCount ? `, ${workCount} werkblokken` : ''}; gereden ${Math.round(durationMin || 0)} minuten`}>
        <div className={s.base} style={{ width: pct(planMin) }} />
        {segs.map((x, i) => (
          <div key={i} className={x.work ? s.work : s.easy} style={{ left: pct(x.start), width: pct(x.d) }} title={`${x.label} · ${x.d} min`} />
        ))}
        {durationMin > 0 && <div className={s.end} style={{ left: pct(durationMin) }} title={`Gereden: ${Math.round(durationMin)} min`} />}
      </div>
      <span className={s.meta}>{planMin}′ gepland · {Math.round(durationMin || 0)}′ gereden</span>
    </div>
  )
}
