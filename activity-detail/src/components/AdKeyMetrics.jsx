import { ConventionDot } from './ConventionDot.jsx'
import s from './AdKeyMetrics.module.css'

// Vier kerncijfers, elk met een referentie. Bron: knowledge/Scientific Foundation
// for Cycling, Strength, and Running Detail Pages, sectie Overkoepelende
// informatiearchitectuur: 4 tot 6 kerncijfers prominent, elk gekoppeld aan een
// referentie (plan, drempel, trend); compliance en fysiologische respons eerst.
// De UI rekent hier niets uit: alle waarden komen uit dataTransform.

const DEC_NOTE = 'De 5%-grens voor aerobe decoupling is een coaching-conventie (TrainingPeaks), niet peer-reviewed gevalideerd.'

function Kpi({ label, value, unit, sub, flag, children }) {
  return (
    <div className="pf-kpi" role="listitem">
      <div className={s.top}>
        <span className="pf-eyebrow">{label}</span>
        {flag && <span className="pf-chip pf-chip--sm pf-chip--warn">{flag}</span>}
      </div>
      <div className={`pf-kpi__value ${s.value}`}>
        {value}{unit && <span className="pf-kpi__unit">{unit}</span>}
      </div>
      {(sub || children) && <div className="pf-kpi__sub">{sub}{children}</div>}
    </div>
  )
}

export function AdKeyMetrics({ activity, layout = 'desktop' }) {
  const { metrics = [], secondary = [], derived = [], decoupling, maxHr, sessionType, planned, kind } = activity
  const by = (l) => metrics.find((m) => m.l === l)
  const load = metrics.find((m) => m.accent)
  const time = by('TIJD')
  const dist = by('AFSTAND')
  const speed = by('SNELHEID')
  const pace = by('TEMPO')
  const hr = by('GEM. HR')
  const ifD = derived.find((x) => x.l === 'IF')

  const cards = []
  if (load) {
    cards.push(<Kpi key="load" label={load.l} value={load.v} flag={load.flag}
      sub={planned?.tss != null ? `Plan: ${planned.tss}` : (load.flag ? 'geen vermogensmeter' : null)} />)
  }
  if (time) {
    const parts = [dist && `${dist.v} km`, kind === 'run' ? (pace && `${pace.v} /km`) : (speed && `gem. ${speed.v} km/u`)].filter(Boolean)
    cards.push(<Kpi key="time" label="Duur" value={time.v} sub={parts.join(' · ') || null} />)
  }
  if (hr) {
    cards.push(<Kpi key="hr" label="Hartslag" value={hr.v} unit="bpm" sub={maxHr ? `max ${maxHr}` : null} />)
  }
  if (decoupling) {
    cards.push(
      <Kpi key="dec" label="Aerobe koppeling" value={String(decoupling.pct).replace('.', ',')} unit="%"
        sub={decoupling.status === 'goed' ? 'stabiel, onder 5% ' : 'drift, boven 5% '}>
        <ConventionDot note={DEC_NOTE} />
      </Kpi>
    )
  } else if (ifD) {
    cards.push(<Kpi key="if" label="IF" value={ifD.v} sub={ifD.sub || null} />)
  } else if (sessionType) {
    cards.push(<Kpi key="type" label="Sessietype" value={<span className={s.typeValue}>{sessionType}</span>} sub="op basis van hartslag" />)
  }

  const used = new Set(['TIJD', 'AFSTAND', 'SNELHEID', 'TEMPO', 'GEM. HR', load?.l])
  const rest = [
    ...metrics.filter((m) => !m.accent && !used.has(m.l)),
    ...derived.filter((x) => x.l !== 'KOPPELING' && !(ifD && !decoupling && x === ifD)).map((x) => ({ l: x.l, v: x.v, u: '' })),
    ...secondary,
  ]

  return (
    <div className={s.wrap}>
      <div className={`${s.grid} ${layout === 'phone' ? s.phone : ''}`} role="list" aria-label="Kerncijfers">
        {cards}
      </div>
      {rest.length > 0 && (
        <dl className={s.secondary} aria-label="Overige cijfers">
          {rest.map((m) => (
            <div key={m.l} className={s.secItem}>
              <dt className="pf-eyebrow">{m.l}</dt>
              <dd className={s.secValue}>
                {m.v}{m.u && <span className={s.secUnit}>{m.u}</span>}
                {m.flag && <span className="pf-chip pf-chip--sm pf-chip--warn">{m.flag}</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
