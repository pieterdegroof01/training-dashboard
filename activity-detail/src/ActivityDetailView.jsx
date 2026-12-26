import { useState, useEffect, useRef } from 'react'
import { AdHero } from './components/AdHero.jsx'
import { AdKeyMetrics } from './components/AdKeyMetrics.jsx'
import { AdSection } from './components/AdSection.jsx'
import { AdRouteMap } from './components/AdRouteMap.jsx'
import { AdMiniMapDock } from './components/AdMiniMapDock.jsx'
import { AdDualChart } from './components/AdDualChart.jsx'
import { AdRunChart } from './components/AdRunChart.jsx'
import { AdZoneBar } from './components/AdZoneBar.jsx'
import { AdPlanCompare } from './components/AdPlanCompare.jsx'
import { AdPlannedBlocks } from './components/AdPlannedBlocks.jsx'
import { AdAiCard } from './components/AdAiCard.jsx'
import { AdMmpChart } from './components/AdMmpChart.jsx'
import { AdAnalysis } from './components/AdAnalysis.jsx'
import { AdWbal } from './components/AdWbal.jsx'
import { AdContext } from './components/AdContext.jsx'
import { AdRunImpact } from './components/AdRunImpact.jsx'
import { AdPlanTrack } from './components/AdPlanTrack.jsx'
import { AdElevationStrip } from './components/AdElevationStrip.jsx'
import { AdIntervalChart } from './components/AdIntervalChart.jsx'
import { AdIntervals } from './components/AdIntervals.jsx'
import { AdHrMeanMax } from './components/AdHrMeanMax.jsx'
import s from './ActivityDetailView.module.css'

export function ActivityDetailView({ activity, onBack, homeHref, layout = 'desktop', theme = 'light' }) {
  const d = activity
  const isRun = d.kind === 'run'
  const isPhone = layout !== 'desktop'

  // Gedeelde interactiestatus: grafiek, kaart en hoogteprofiel volgen dezelfde positie
  const [hoverT, setHoverT] = useState(null)
  const [selection, setSelection] = useState(null)
  const handleHover = (t) => setHoverT(t)
  // Live voorbeeld bij hover over een mean-max-curve; een klik maakt het een selectie.
  const [preview, setPreview] = useState(null)
  const handleSelect = (sel) => { setSelection(sel); setPreview(null) }

  // Mini-kaart in de rail zodra de hero-kaart boven uit beeld is, zodat het oplichten
  // vanuit Verloop en de curves zichtbaar blijft. Alleen als de rail naast de grafieken staat.
  const heroMapRef = useRef(null)
  const mainRef = useRef(null)
  const railRef = useRef(null)
  const [miniMap, setMiniMap] = useState(false)
  useEffect(() => {
    const el = heroMapRef.current
    if (isPhone || !el || typeof IntersectionObserver === 'undefined') { setMiniMap(false); return }
    const io = new IntersectionObserver(([e]) => {
      const beside = mainRef.current && railRef.current && mainRef.current.offsetTop === railRef.current.offsetTop
      setMiniMap(!e.isIntersecting && e.boundingClientRect.top < 0 && !!beside)
    })
    io.observe(el)
    return () => io.disconnect()
  }, [isPhone, !!d.gpsTrackRaw])

  const chartW = isPhone ? 360 : 680
  const distLabel = d.metrics.find((m) => m.l === 'AFSTAND')

  // ── Kaart-hero ──────────────────────────────────────────────────────────────
  const mapHero = d.gpsTrackRaw && (
    <div className={isPhone ? s.mapPhone : `pf-tile ${s.mapCard}`}>
      <div className={s.mapInner}>
        <AdRouteMap gpsTrack={d.gpsTrackRaw} hoverT={hoverT} selection={selection} preview={preview} theme={theme}
          height={isPhone ? 300 : 330} flush kind={d.kind}
          hr={d.hrRaw} hrZoneBounds={d.hrZoneBounds} distance={d.distanceRaw}
          power={d.zonesBasis === 'power' ? d.powerRaw : null} speed={d.speedRaw} />
        {distLabel && !isPhone && <span className={s.mapLabel}>{distLabel.v} km</span>}
        {isPhone && onBack && (
          <button type="button" className={s.mapBack} onClick={onBack} aria-label="Terug naar activiteiten">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
          </button>
        )}
        {isPhone && homeHref && (
          <a href={homeHref} className={s.mapHome} aria-label="Naar Vandaag">
            <img src="/assets/logo.svg" alt="" width="44" height="44" />
          </a>
        )}
      </div>
      {!isPhone && <AdElevationStrip altitude={d.altitudeRaw} hoverT={hoverT} />}
    </div>
  )

  // ── Verloop ────────────────────────────────────────────────────────────────
  const renderChart = (props) => isRun
    ? <AdRunChart speed={d.speedRaw} gap={d.gapRaw} hr={d.hrRaw} durationMin={d.durationMin}
        hoverT={hoverT} onHover={handleHover} w={chartW} {...props} />
    : <AdDualChart power={d.powerRaw} hr={d.hrRaw} distance={d.distanceRaw} speed={d.speedRaw}
        cadence={d.cadenceRaw} altitude={d.altitudeRaw} gradient={d.gradientRaw} ftp={d.ftp}
        durationMin={d.durationMin} hoverT={hoverT} onHover={handleHover} w={chartW} {...props} />
  const chartSub = selection ? undefined : 'over de hele activiteit'
  const chartCard = isRun
    ? (d.speedRaw || d.hrRaw) && (
      <AdSection title="Verloop" sub={chartSub}>
        <AdPlanTrack planned={d.planned} durationMin={d.durationMin} />
        {renderChart({ selection, preview, onSelect: handleSelect })}
      </AdSection>
    )
    : (d.powerRaw || d.hrRaw) && (
      <AdSection title="Verloop" sub={chartSub}>
        <AdPlanTrack planned={d.planned} durationMin={d.durationMin} />
        {renderChart({ selection, preview, onSelect: handleSelect })}
      </AdSection>
    )

  const intervalsCard = (d.intervals || d.splits) && (
    <AdSection title={d.intervals ? 'Intervallen' : 'Splits'}
      sub={d.intervals ? (d.intervals.basis === 'power' ? 'op vermogen' : 'op hartslag') : undefined}>
      <AdIntervals intervals={d.intervals} splits={d.splits} kind={d.kind}
        selection={selection} onSelect={handleSelect} durationSec={(d.powerRaw || d.hrRaw || d.speedRaw)?.at(-1)?.t}
        renderChart={(d.powerRaw || d.hrRaw || d.speedRaw)
          ? (sel) => <AdIntervalChart key={sel.tStart} selection={sel} render={renderChart} /> : undefined} />
    </AdSection>
  )

  const mmpCard = !isRun && d.mmpCurveFull && (
    <AdSection title="Vermogenscurve" sub="hoogste gemiddelde per duur">
      <AdMmpChart mmpCurveFull={d.mmpCurveFull} mmpBestFull={d.mmpBestFull} onSelect={handleSelect} onPreview={setPreview} w={chartW} />
    </AdSection>
  )

  const hrMmCard = !d.mmpCurveFull && d.hrMeanMax && (
    <AdSection title="Hartslagcurve" sub="hoogste gemiddelde per duur">
      <AdHrMeanMax curve={d.hrMeanMax} lthr={d.lthr} onSelect={handleSelect} onPreview={setPreview} w={chartW} />
    </AdSection>
  )

  const wbalCard = !isRun && d.wbal && d.series && (
    <AdSection title="W'bal" sub="Skiba 2014/2015 model">
      <AdWbal wbalData={d.wbal} powerSeries={d.series.primary.values} xLabels={d.series.xLabels} w={chartW} />
    </AdSection>
  )

  // ── Rail ───────────────────────────────────────────────────────────────────
  // Zones: vermogen voorop; hartslag op LTHR (Friel) eronder of als enige verdeling.
  const zoneSub = isRun
    ? (d.zonesBasis === 'lthr' || /lthr/i.test(d.zonesBasis || '') ? '% LTHR' : '% HRmax')
    : d.zonesBasis === 'power' ? 'op vermogen' : '% LTHR'
  const showHrSecond = !isRun && d.zonesBasis === 'power' && d.hrZones
  const lthrHint = !d.lthr && (
    <p className={s.hint}>Stel je LTHR in onder Instellingen, Fysiologie, voor hartslagzones op je drempel in plaats van op HRmax.</p>
  )
  const zoneCard = (d.zones || lthrHint) && (
    <AdSection bare={!isPhone} title={d.zones ? (isRun || d.zonesBasis === 'lthr' ? 'Hartslagzones' : 'Zoneverdeling') : 'Hartslagzones'} sub={d.zones ? zoneSub : undefined}>
      {d.zones && <AdZoneBar zones={d.zones} bounds={d.zonesBasis !== 'power' ? d.hrZoneBounds : null} />}
      {showHrSecond && (
        <div className={s.zoneSecond}>
          <div className="pf-label">Hartslag · % LTHR {d.lthr}</div>
          <AdZoneBar zones={d.hrZones} bounds={d.hrZoneBounds} compact />
        </div>
      )}
      {(isRun || !d.zones || d.zonesBasis !== 'power') && lthrHint}
    </AdSection>
  )

  // Aerobe koppeling staat als kerncijfer bovenaan; de helften zijn te zien in
  // Vermogen per hartslag onder Cadans en efficiëntie. Geen tweede kaart in de rail.

  const planCard = d.planned && (
    <AdSection bare={!isPhone} title="Gepland vs werkelijk">
      <AdPlanCompare activity={d} />
    </AdSection>
  )

  const contextCard = d.context && (
    <AdSection bare={!isPhone} title="Context" sub="kracht en vorm">
      <AdContext context={d.context} kind={d.kind} />
    </AdSection>
  )

  const runImpactCard = isRun && d.impact && (
    <AdSection bare={!isPhone} title="Excentrische belasting">
      <AdRunImpact impact={d.impact} />
    </AdSection>
  )

  const aiCard = <AdAiCard text={d.ai} sections={d.aiSections} loading={d.aiLoading} activityId={d.id} />

  // ── Inklapbare details ─────────────────────────────────────────────────────
  const blocks = d.planned?.blocks?.length > 0 && d.zones && (
    <div className={s.detailBlock}>
      <h3 className={s.detailTitle}>Geplande sessie</h3>
      <AdPlannedBlocks planned={d.planned} zones={d.zones} />
    </div>
  )
  // Fiets: cadansbanden en efficiëntie uit engine.computeRideAnalysis, één blok zonder
  // eigen kop (de uitklapregel is de kop). Gem./max HR staan al bij de kerncijfers.
  const ra = !isRun ? d.rideAnalysis : null
  const hasEff = !!(ra?.efCourse || ra?.powerHr)
  const analyse = ra && (hasEff || ra.cadenceBands) && (
    <AdAnalysis ra={ra} decoupling={d.decoupling} avgCadence={d.cadence?.avg} layout={layout} />
  )
  // Loopcadans staat al bij de overige kerncijfers.
  const cadence = null
  // Histogrammen op ruwe bpm en km/u zijn vervallen: de tijd per zone staat in de
  // rail, en snelheidsverdeling zegt op de fiets niets.
  const hasDetails = blocks || cadence || analyse
  const detailsCard = hasDetails && (
    <details className={`pf-tile ${s.details}`}>
      <summary className={s.summary}>
        <span>{(() => {
          const parts = [blocks && 'geplande sessie', (cadence || ra?.cadenceBands) && 'cadans', hasEff && analyse && 'efficiëntie'].filter(Boolean)
          const txt = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} en ${parts[parts.length - 1]}` : parts[0]
          return txt.replace(/^./, (c) => c.toUpperCase())
        })()}</span>
        <svg className={s.chev} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </summary>
      <div className={s.detailBody}>
        {blocks}{cadence}{analyse}
      </div>
    </details>
  )

  // ── Telefoon ───────────────────────────────────────────────────────────────
  if (isPhone) {
    return (
      <div className={s.phone}>
        {mapHero}
        <div className={`${s.sheet} ${mapHero ? s.sheetOverMap : ''}`}>
          <AdHero activity={d} onBack={mapHero ? undefined : onBack} homeHref={mapHero ? undefined : homeHref} layout="phone" />
          <AdKeyMetrics activity={d} layout="phone" />
        </div>
        <div className={s.phoneFeed}>
          {chartCard}
          {intervalsCard}
          {zoneCard}
          {planCard}
          {contextCard}
          {runImpactCard}
          {mmpCard}
          {hrMmCard}
          {wbalCard}
          {detailsCard}
          {aiCard}
        </div>
      </div>
    )
  }

  // ── Desktop ────────────────────────────────────────────────────────────────
  return (
    <div className={s.desktop}>
      <div className={s.heroRow}>
        <div className={s.heroText}><AdHero activity={d} onBack={onBack} homeHref={homeHref} layout="desktop" /></div>
        {mapHero && <div ref={heroMapRef} className={s.heroMap}>{mapHero}</div>}
      </div>
      <AdKeyMetrics activity={d} layout="desktop" />
      <div className={s.body}>
        <div ref={mainRef} className={s.main}>
          {chartCard}
          {intervalsCard}
          {mmpCard}
          {hrMmCard}
          {wbalCard}
          {detailsCard}
        </div>
        <aside ref={railRef} className={s.rail} aria-label="Samenvatting">
          {mapHero && (
            <AdMiniMapDock show={miniMap} className={`pf-tile ${s.miniMap}`}>
              <AdRouteMap gpsTrack={d.gpsTrackRaw} hoverT={hoverT} selection={selection} preview={preview} theme={theme}
                height={240} flush compact kind={d.kind}
                hr={d.hrRaw} hrZoneBounds={d.hrZoneBounds} distance={d.distanceRaw}
                power={d.zonesBasis === 'power' ? d.powerRaw : null} speed={d.speedRaw} />
            </AdMiniMapDock>
          )}
          {(zoneCard || planCard || contextCard || runImpactCard) && (
            <div className={`pf-tile ${s.railCard}`}>
              {zoneCard}
              {planCard}
                  {contextCard}
              {runImpactCard}
            </div>
          )}
          {aiCard}
        </aside>
      </div>
    </div>
  )
}
