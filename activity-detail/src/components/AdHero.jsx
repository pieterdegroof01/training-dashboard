import s from './AdHero.module.css'

// Eerste zin van de coachtekst: het oordeel in één regel. De volledige tekst
// staat in de coach-kaart (id="coach").
function firstSentence(text) {
  if (!text) return null
  const m = text.match(/^(.+?[.!?])(\s|$)/)
  return (m ? m[1] : text).trim()
}

function fmtTsb(v) {
  const r = Math.round(v * 10) / 10
  return String(r).replace('.', ',').replace('-', '−')
}

export function AdHero({ activity, layout = 'desktop', onBack }) {
  const { name, when, where, source, sessionType, planned, context, ai, aiLoading } = activity
  const isPhone = layout === 'phone'
  const compliance = planned?.compliance
  const struck = compliance?.tone === 'bad'
  const verdict = firstSentence(ai)
  const tsbPre = context?.tsbPre

  const toCoach = () => {
    document.getElementById('coach')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className={`${s.hero} ${isPhone ? s.phone : ''}`}>
      {!isPhone && onBack && (
        <button type="button" className="pf-pill-btn" onClick={onBack}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
          Activiteiten
        </button>
      )}

      <div className="pf-eyebrow">{[when, where, source && `via ${source}`].filter(Boolean).join(' · ')}</div>
      <h1 className={s.title}>{name}</h1>

      {planned && (
        <div className={s.planLine}>
          <span className={s.planLabel}>Gepland</span>
          <span className={struck ? s.planStruck : s.planTitle}>{planned.title}</span>
          {struck && sessionType && (
            <>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className={s.arrow}><path d="M5 12h14M13 6l6 6-6 6" /></svg>
              <span className={s.actual}>gereden als {sessionType}</span>
            </>
          )}
        </div>
      )}
      {!planned && sessionType && (
        <div className={s.planLine}><span className={s.actual}>{sessionType}</span></div>
      )}

      {(compliance || (tsbPre != null && tsbPre <= -10)) && (
        <div className={s.chips}>
          {compliance && (
            <span className={`pf-chip pf-chip--${compliance.tone}`}>
              <span className={s.dot} aria-hidden="true" />{compliance.label}
            </span>
          )}
          {tsbPre != null && tsbPre <= -10 && (
            <span className="pf-chip pf-chip--warn">Vermoeid gestart · TSB {fmtTsb(tsbPre)}</span>
          )}
        </div>
      )}

      {(verdict || aiLoading) && (
        <div className={`pf-card ${s.coach}`}>
          <div className="pf-eyebrow" style={{ color: 'var(--accent)' }}>Coach</div>
          {aiLoading && !verdict ? (
            <div className={s.skeleton} aria-label="Coach-analyse wordt gegenereerd">
              <span /><span />
            </div>
          ) : (
            <p className={s.verdict}>{verdict}</p>
          )}
          {verdict && ai && ai.trim() !== verdict && (
            <button type="button" className={s.more} onClick={toCoach}>Volledige analyse lezen</button>
          )}
        </div>
      )}
    </div>
  )
}
