import s from './AdHero.module.css'

// Oordeelkop zonder AI (.pf-verdict, G10): zwaar = plan tegen uitvoering uit de
// compliance-score van de engine, licht = hoe je aan de start stond. Geen getallen,
// die staan in de kerncijfers en de rail. De AI-duiding staat alleen in de coachkaart.
export function verdictParts({ planned, sessionType, context, kind }) {
  const compliance = planned?.compliance
  const noun = kind === 'run' ? 'Loop' : 'Rit'
  let heavy
  if (planned && compliance?.tone === 'ok') heavy = `${planned.title} gereden zoals gepland.`
  else if (planned && compliance?.tone === 'warn') heavy = `${planned.title} deels volgens plan.`
  else if (planned && compliance?.tone === 'bad') heavy = sessionType && sessionType !== planned.title
    ? `${sessionType} in plaats van ${planned.title}.`
    : `Afwijking van ${planned.title}.`
  else if (planned) heavy = `Gepland: ${planned.title}.`
  else heavy = `${sessionType || noun} zonder plan.`
  heavy = heavy.charAt(0).toUpperCase() + heavy.slice(1)
  const tsbPre = context?.tsbPreJudge // oordeel; null bij te weinig historie. Grens als 'vermoeid' op Vandaag (load-verdict.js)
  const light = tsbPre != null && tsbPre < -20 ? 'Vermoeid gestart.' : null
  return { heavy, light }
}

export function AdHero({ activity, layout = 'desktop', onBack, homeHref }) {
  const { name, when, where, source, prevId, nextId, kind } = activity
  const isPhone = layout === 'phone'
  const noun = kind === 'run' ? 'loop' : 'rit'
  const { heavy, light } = verdictParts(activity)

  return (
    <div className={`${s.hero} ${isPhone ? s.phone : ''}`}>
      {(onBack || prevId || nextId) && (
        <nav className={s.nav} aria-label="Navigatie">
          {!isPhone && homeHref && (
            <a href={homeHref} className={s.homeLogo} aria-label="Naar Vandaag" title="Vandaag">
              <img src="/assets/logo.svg" alt="" width="44" height="44" />
            </a>
          )}
          {!isPhone && onBack && (
            <button type="button" className="pf-pill-btn" onClick={onBack}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
              Activiteiten
            </button>
          )}
          <span className={s.navSpacer} />
          {prevId && <a className={s.navLink} href={`/activity/${prevId}`}>Vorige {noun}</a>}
          {nextId && <a className={s.navLink} href={`/activity/${nextId}`}>Volgende {noun}</a>}
        </nav>
      )}

      <div className={s.meta}>
        <span className={s.name}>{name}</span>
        <span className="pf-label">{[when, where, source && `via ${source}`].filter(Boolean).join(' · ')}</span>
      </div>
      <h1 className="pf-verdict">
        {heavy}{light && <> <span className="pf-verdict__light">{light}</span></>}
      </h1>
    </div>
  )
}
