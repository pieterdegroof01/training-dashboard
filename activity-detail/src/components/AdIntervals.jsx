import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import { intervalSelection } from './chartZoom.js'
import s from './AdIntervals.module.css'

// Intervaltabel met twee weergaven: werkblokken (engine.detectWorkIntervals) en
// splits per vaste afstand (engine.computeDistanceSplits). Alle waarden komen uit
// de detail-API; deze component formatteert alleen. Een rij aanklikken selecteert
// dat tijdvenster in Verloop en kaart, en klapt onder de rij dezelfde grafiek open,
// zodat je niet terug hoeft te scrollen.

function fmtDur(sec) {
  if (sec == null) return '–'
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), ss = Math.round(sec % 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`
}

function fmtPace(kmh) {
  if (!(kmh > 0)) return '–'
  const sec = 3600 / kmh
  return `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`
}

const nl = (v, d = 1) => (v == null ? '–' : Number(v).toFixed(d).replace('.', ','))

function columns(rows, kind) {
  const has = (k) => rows.some((r) => r[k] != null)
  const cols = [{ key: 'durS', label: 'Duur', fmt: (r) => fmtDur(r.durS) }]
  if (has('distKm')) cols.push({ key: 'distKm', label: 'Afstand', fmt: (r) => `${nl(r.distKm, 2)} km` })
  if (has('avgW')) cols.push({ key: 'avgW', label: 'Vermogen', fmt: (r) => r.avgW != null ? `${r.avgW} W` : '–', sub: (r) => r.pctFtp != null ? `${r.pctFtp}% FTP` : null })
  if (has('avgHR')) cols.push({ key: 'avgHR', label: 'Hartslag', fmt: (r) => r.avgHR != null ? `${r.avgHR}` : '–', sub: (r) => r.pctLthr != null ? `${r.pctLthr}% LTHR` : (r.maxHR != null ? `max ${r.maxHR}` : null) })
  if (has('avgKmh')) {
    cols.push(kind === 'run'
      ? { key: 'avgKmh', label: 'Tempo', fmt: (r) => `${fmtPace(r.avgKmh)} /km` }
      : { key: 'avgKmh', label: 'Snelheid', fmt: (r) => `${nl(r.avgKmh)} km/u` })
  }
  if (has('avgCad')) cols.push({ key: 'avgCad', label: 'Cadans', fmt: (r) => r.avgCad != null ? `${kind === 'run' ? r.avgCad * 2 : r.avgCad}` : '–' })
  if (has('elevDelta')) cols.push({ key: 'elevDelta', label: 'Hoogte', fmt: (r) => r.elevDelta != null ? `${r.elevDelta > 0 ? '+' : ''}${r.elevDelta} m` : '–' })
  return cols
}

export function AdIntervals({ intervals, splits, kind = 'ride', selection, onSelect, durationSec, renderChart }) {
  const tabs = [
    intervals && { id: 'int', label: `Intervallen (${intervals.bouts.length})` },
    splits && { id: 'spl', label: `Splits per ${splits.splitKm} km` },
  ].filter(Boolean)
  const [tab, setTab] = useState(tabs[0]?.id)
  const panelRef = useRef(null)
  const anchorRef = useRef(null)

  // De aangeklikte rij blijft op zijn plek als de grafiek van een andere rij erboven
  // dichtklapt; daarna schuift de pagina alleen zover dat de nieuwe grafiek in beeld is.
  useLayoutEffect(() => {
    const a = anchorRef.current
    anchorRef.current = null
    if (!a) return
    const root = document.documentElement
    root.style.overflowAnchor = 'none'
    window.scrollBy({ top: a.row.getBoundingClientRect().top - a.top, behavior: 'instant' })
    if (panelRef.current) {
      const box = panelRef.current.getBoundingClientRect()
      const rowTop = a.row.getBoundingClientRect().top
      const need = Math.min(box.bottom + 16 - window.innerHeight, rowTop - 16)
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (need > 0) window.scrollBy({ top: need, behavior: calm ? 'instant' : 'smooth' })
    }
    requestAnimationFrame(() => { root.style.overflowAnchor = '' })
  }, [selection])

  if (!tabs.length) return null
  const active = tabs.find((t) => t.id === tab) ? tab : tabs[0].id
  const rows = active === 'int' ? intervals.bouts : splits.splits
  const cols = columns(rows, kind)
  const isSel = (r) => selection && selection.tStart === r.start && selection.tEnd === r.end

  const pick = (r, e) => {
    const row = e.currentTarget.closest('tr')
    anchorRef.current = { row, top: row.getBoundingClientRect().top }
    onSelect?.(isSel(r) ? null : intervalSelection(r, durationSec))
  }

  return (
    <div className={s.wrap}>
      {tabs.length > 1 && (
        <div className={s.tabs} role="tablist" aria-label="Weergave">
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={active === t.id}
              className={`${s.tab} ${active === t.id ? s.tabOn : ''}`} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      )}
      <div className={s.scroll}>
        <table className={s.table}>
          <thead>
            <tr>
              <th scope="col" className={s.num}>#</th>
              {cols.map((c) => <th key={c.key} scope="col">{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <Fragment key={r.n}>
              <tr className={isSel(r) ? s.sel : ''}>
                <td className={s.num}>
                  <button type="button" className={s.rowBtn} onClick={(e) => pick(r, e)}
                    aria-expanded={!!isSel(r)} aria-label={`${active === 'int' ? 'Interval' : 'Split'} ${r.n} tonen in grafiek en kaart`}>
                    {r.n}
                  </button>
                </td>
                {cols.map((c) => (
                  <td key={c.key} onClick={(e) => pick(r, e)}>
                    <span className={s.val}>{c.fmt(r)}</span>
                    {c.sub && c.sub(r) && <span className={s.sub}>{c.sub(r)}</span>}
                  </td>
                ))}
              </tr>
              {isSel(r) && renderChart && (
                <tr className={s.chartRow}>
                  <td colSpan={cols.length + 1}>
                    <div ref={panelRef} className={s.chartPanel}>{renderChart(selection)}</div>
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className={s.note}>
        {active === 'int'
          ? <>Werkblok: {intervals.thresholdLabel}.{intervals.basis === 'hr' ? ' Hartslag reageert traag, dus begin en eind zijn bij benadering.' : ''} Klik een rij voor de grafiek van dat blok.</>
          : <>Klik een rij voor de grafiek van die split.</>}
      </p>
    </div>
  )
}
