import { useState, useEffect } from 'react'
import { ActivityDetailView } from './ActivityDetailView.jsx'
import { transformApiResponse } from './dataTransform.js'
import { AdLoadingSkeleton } from './components/AdLoadingSkeleton.jsx'
import s from './App.module.css'

// Terug naar de Activiteiten-tab. history.back() alleen als de vorige pagina
// die tab binnen PeakForm was (behoudt scroll en filters); bij een directe link
// (Google, bladwijzer) of komend van een andere pagina altijd naar /activiteiten.
function goToActivities() {
  let fromActivities = false
  try {
    const ref = document.referrer && new URL(document.referrer)
    fromActivities = !!ref && ref.origin === window.location.origin && ref.pathname.replace(/\/+$/, '') === '/activiteiten'
  } catch { /* ongeldige referrer: behandelen als extern */ }
  if (fromActivities && window.history.length > 1) window.history.back()
  else window.location.href = '/activiteiten'
}

function extractActivityId() {
  const m = window.location.pathname.match(/\/activity\/(\d+)/)
  return m ? m[1] : null
}

export default function App() {
  const [theme, setTheme]   = useState(() => localStorage.getItem('pf-theme') || 'light')
  const [layout, setLayout] = useState(() => window.innerWidth < 768 ? 'phone' : 'desktop')
  const [activity, setActivity] = useState(null)
  const [error, setError]   = useState(null)
  const [aiText, setAiText] = useState(null)
  const [aiLoading, setAiLoading] = useState(true)
  const [aiSections, setAiSections] = useState(null)

  const id = extractActivityId()
  const demo    = import.meta.env.DEV && new URLSearchParams(window.location.search).has('demo')
  const demoRun = import.meta.env.DEV && new URLSearchParams(window.location.search).has('demo-run')
  const demoNoPower = import.meta.env.DEV && new URLSearchParams(window.location.search).has('demo-nopower')

  useEffect(() => {
    const handleResize = () => setLayout(window.innerWidth < 768 ? 'phone' : 'desktop')
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  useEffect(() => {
    if (demoNoPower) {
      import('./_demoData.js')
        .then(async ({ demoNoPowerApi }) => {
          const { demoExtras } = await import('./_demoExtras.js')
          setActivity(transformApiResponse({ ...demoNoPowerApi, ...demoExtras.nopower }))
          setAiSections([
            { key: 'vergelijking', label: 'Vergelijking', text: 'Tegenover je drie vorige duurritten van vergelijkbare lengte lag je hartslag [[6 bpm]] hoger bij een vergelijkbare intensiteit.' },
            { key: 'plaatsing', label: 'Plaatsing in je week', text: 'Morgen staat een beendag gepland en overmorgen de sweet spot die je vandaag oversloeg, dus de week schuift naar achteren.' },
            { key: 'advies', label: 'Advies', text: 'Houd de beendag licht en rij de sweet spot pas als de benen weer fris voelen.' },
          ])
          setAiText('Tegenover je drie vorige duurritten van vergelijkbare lengte lag je hartslag 6 bpm hoger bij een vergelijkbare intensiteit.')
          setAiLoading(false)
        })
        .catch(e => setError(e.message))
      return
    }
    if (demo) {
      import('./_demoData.js')
        .then(async ({ demoApi }) => {
          const { demoExtras } = await import('./_demoExtras.js')
          setActivity(transformApiResponse({ ...demoApi, ...demoExtras.ride }))
          setAiText('Demo-modus: dit is synthetische data om de render te controleren. De coach-analyse komt in productie van de Anthropic-API.')
          setAiLoading(false)
        })
        .catch(e => setError(e.message))
      return
    }
    if (demoRun) {
      import('./_demoRunData.js')
        .then(async ({ demoRunApi }) => {
          const { demoExtras } = await import('./_demoExtras.js')
          setActivity(transformApiResponse({ ...demoRunApi, ...demoExtras.run }))
          setAiText(null)
          setAiLoading(false)
        })
        .catch(e => setError(e.message))
      return
    }

    if (!id) { setError('Geen activiteit-ID gevonden in de URL.'); return }

    fetch(`/api/activity/${id}/detail`)
      .then(r => {
        if (!r.ok) throw new Error(`API fout: ${r.status}`)
        return r.json()
      })
      .then(data => {
        if (!data.activity) throw new Error('Activiteit niet gevonden.')
        setActivity(transformApiResponse(data))
      })
      .catch(e => setError(e.message))
  }, [id, demo])

  useEffect(() => {
    if (!id || !activity) return
    setAiLoading(true)
    fetch(`/api/activity/${id}/analyse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ computed: {} }),
    })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data?.text) setAiText(data.text)
        if (Array.isArray(data?.sections)) setAiSections(data.sections)
      })
      .catch(() => {})
      .finally(() => setAiLoading(false))
  }, [id, activity?.id])

  const activityWithAi = activity ? { ...activity, ai: aiText, aiSections, aiLoading } : null

  // De bergscène (body.pf-scene) leest de thematokens van <html>.
  useEffect(() => {
    if (theme === 'dark') document.documentElement.setAttribute('data-theme', 'dark')
    else document.documentElement.removeAttribute('data-theme')
  }, [theme])

  useEffect(() => {
    if (activity?.name) document.title = `${activity.name} · PeakForm`
  }, [activity?.name])

  return (
    <div data-theme={theme} className={s.root}>
      <div className={`${s.page} ${layout === 'phone' ? s.phoneWrap : ''}`}>
        {error && (
          <div style={{ padding: '40px', color: 'var(--red)', fontFamily: 'var(--font-body)' }}>
            {error}
          </div>
        )}
        {!activity && !error && <AdLoadingSkeleton layout={layout} />}
        {activityWithAi && (
          <ActivityDetailView
            activity={activityWithAi}
            onBack={goToActivities}
            homeHref="/"
            layout={layout}
            theme={theme}
          />
        )}
      </div>
    </div>
  )
}
