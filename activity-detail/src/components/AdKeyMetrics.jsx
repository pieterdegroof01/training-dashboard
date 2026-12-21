import { ConventionDot } from './ConventionDot.jsx'
import { displayLabel } from '../labels.js'
import s from './AdKeyMetrics.module.css'

// Vier kerncijfers, elk met een referentie. Bron: knowledge/Scientific Foundation
// for Cycling, Strength, and Running Detail Pages, sectie Overkoepelende
// informatiearchitectuur: 4 tot 6 kerncijfers prominent, elk gekoppeld aan een
// referentie (plan, drempel, trend); compliance en fysiologische respons eerst.
// De UI rekent hier niets uit: alle waarden komen uit dataTransform.

// Labels met uitleg in de gedeelde woordenlijst (public/js/glossary.js).
const TERMS = { TSS: 'tss', hrTSS: 'tss', rTSS: 'rtss', IF: 'if', VI: 'vi', EF: 'ef', NP: 'normalized_power', GAP: 'ngp', 'Aerobe koppeling': 'decoupling' }
function Label({ text }) {
  const key = TERMS[text]
  return key
    ? <button type="button" className="pf-term" data-term={key} aria-expanded="false">{text}</button>
    : text
}

const DEC_NOTE = 'De 5%-grens voor aerobe decoupling is een coaching-conventie (TrainingPeaks), niet peer-reviewed gevalideerd.'

function Kpi({ label, value, unit, sub, flag, children }) {
  return (
    <div className="pf-kpi" role="listitem">
      <div className={s.top}>
        <span className="pf-label"><Label text={label} /></span>
        {flag && <span className="pf-chip pf-chip--sm pf-chip--warn">{flag}</span>}
      </div>
      <div className={`pf-kpi__value ${s.value}`}>
        {value}{unit && <span className="pf-kpi__unit">{unit}</span>}
      </div>
      {(sub || children) && <div className="pf-kpi__sub">{sub}{children}</div>}
    </div>
  )
}

const nl = (v) => String(v).replace('.', ',')
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${nl(Math.abs(v))}`

// Belastingsbalk: waarde tegen plan en de mediaan van de eigen 30 dagen.
// Schaal tot 115% van het grootste van de drie, zodat de markers niet tegen de rand staan.
function LoadBar({ value, plan, median }) {
  const v = Number(value)
  const max = Math.max(v, plan || 0, median || 0) * 1.15 || 1
  const pct = (x) => `${Math.min(100, (x / max) * 100)}%`
  const label = [`belasting ${v}`, plan != null && `plan ${plan}`, median != null && `mediaan 30 dagen ${median}`].filter(Boolean).join(', ')
  return (
    <div className={s.loadBar} role="img" aria-label={label}>
      <div className={s.loadFill} style={{ width: pct(v) }} />
      {plan != null && <span className={s.markPlan} style={{ left: pct(plan) }} title={`Plan ${plan}`} />}
      {median != null && <span className={s.markMed} style={{ left: pct(median) }} title={`Mediaan 30 dagen ${median}`} />}
    </div>
  )
}

export function AdKeyMetrics({ activity, layout = 'desktop' }) {
  const { metrics = [], secondary = [], derived = [], decoupling, maxHr, sessionType, planned, kind, trend, hrPctLthr } = activity
  const by = (l) => metrics.find((m) => m.l === l)
  const load = metrics.find((m) => m.accent)
  const time = by('TIJD')
  const dist = by('AFSTAND')
  const speed = by('SNELHEID')
  const pace = by('TEMPO')
  const hr = by('GEM. HR')
  const ifD = derived.find((x) => x.l === 'IF')
  // Decoupling is minder valide bij wisselend vermogen (VI boven 1,10), zie conventie.
  const viD = kind !== 'run' ? derived.find((x) => x.l === 'VI') : null
  const viHigh = viD && Number(String(viD.v).replace(',', '.')) > 1.10

  const cards = []
  if (load) {
    const med = trend?.load?.median ?? null
    const subParts = [
      planned?.tss != null && `plan ${planned.tss}`,
      med != null && `30 dagen ${med}`,
    ].filter(Boolean)
    cards.push(
      <Kpi key="load" label={load.l} value={load.v} flag={load.flag}
        sub={subParts.length ? null : (load.flag ? 'geen vermogensmeter' : null)}>
        {subParts.length > 0 && (
          <>
            <LoadBar value={load.v} plan={planned?.tss ?? null} median={med} />
            <span className={s.legend}>
              {planned?.tss != null && <span><i className={s.keyPlan} aria-hidden="true" />plan {planned.tss}</span>}
              {med != null && <span><i className={s.keyMed} aria-hidden="true" />mediaan 30 d. {med}</span>}
            </span>
          </>
        )}
      </Kpi>
    )
  }
  if (time) {
    const parts = [dist && `${dist.v} km`, kind === 'run' ? (pace && `${pace.v} /km`) : (speed && `gem. ${speed.v} km/u`)].filter(Boolean)
    cards.push(<Kpi key="time" label="Duur" value={time.v} sub={parts.join(' · ') || null} />)
  }
  if (hr) {
    const hrSub = [
      hrPctLthr?.avg != null && `${hrPctLthr.avg}% LTHR`,
      maxHr && `max ${maxHr}`,
      trend?.avgHR && `30 d. ${trend.avgHR.median}`,
    ].filter(Boolean).join(' · ')
    cards.push(<Kpi key="hr" label="Hartslag" value={hr.v} unit="bpm" sub={hrSub || null} />)
  }
  if (decoupling) {
    cards.push(
      <Kpi key="dec" label="Aerobe koppeling" value={String(decoupling.pct).replace('.', ',')} unit="%"
        sub={`${decoupling.status === 'goed' ? 'stabiel, onder 5%' : 'drift, boven 5%'}${viHigh ? `, minder valide bij VI ${nl(viD.v)}` : ''} `}>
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
    ...derived.filter((x) => x.l !== 'KOPPELING' && !(ifD && !decoupling && x === ifD)).map((x) => (
      x.l === 'EF' && trend?.ef
        ? { l: 'EF', v: x.v, u: '', trend: `${signed(trend.ef.deltaPct)}% vs 30 d.`, trendTone: trend.ef.deltaPct >= 0 ? 'ok' : 'warn' }
        : { l: x.l, v: x.v, u: '' })),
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
              <dt className="pf-label"><Label text={displayLabel(m.l)} /></dt>
              <dd className={s.secValue}>
                {m.v}{m.u && <span className={s.secUnit}>{m.u}</span>}
                {m.flag && <span className="pf-chip pf-chip--sm pf-chip--warn">{m.flag}</span>}
                {m.trend && <span className={`pf-chip pf-chip--sm pf-chip--${m.trendTone}`}>{m.trend}</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
