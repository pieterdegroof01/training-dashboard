import { useEffect, useLayoutEffect, useRef, useState } from 'react'

// Gedeelde-elementovergang (FLIP) voor de mini-kaart in de rail: hij komt groot en
// half doorzichtig van de plek waar de hero-kaart net uit beeld schoof, krimpt naar
// zijn plek, en gaat langs dezelfde weg terug. Eén Web Animation die bij een
// omkering halverwege vanaf de huidige stand terugloopt, zodat er nooit een sprong is.
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)' // kritisch gedempt gevoel, geen doorschot
const MS = 460

function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

// Keyframes van "in de vorm van de hero-kaart" naar de eigen plek; rect zonder transform gemeten.
function dockAnimation(el, fromRef) {
  const reduce = reducedMotion()
  const to = el.getBoundingClientRect()
  const from = fromRef.current?.getBoundingClientRect()
  let frames = [{ opacity: 0 }, { opacity: 1 }]
  if (!reduce && from && to.width) {
    const k = from.width / to.width
    const dx = from.left - to.left
    const dy = from.bottom - to.height * k - to.top
    frames = [
      { transform: `translate(${dx}px, ${dy}px) scale(${k})`, opacity: 0 },
      { opacity: 0.85, offset: 0.45 },
      { transform: 'none', opacity: 1 },
    ]
  }
  // Tijdens de vlucht geen afdekrand: die zou over de grafieken heen vallen.
  el.dataset.moving = ''
  return el.animate(frames, { duration: reduce ? 180 : MS, easing: EASE, fill: 'both' })
}

export function AdMiniMapDock({ show, fromRef, className, children }) {
  const [mounted, setMounted] = useState(show)
  const ref = useRef(null)
  const animRef = useRef(null)

  useEffect(() => { if (show) setMounted(true) }, [show])

  const settle = () => { animRef.current?.cancel(); animRef.current = null; if (ref.current) delete ref.current.dataset.moving }

  // Binnenkomen, of een lopend vertrek vanaf de huidige stand omkeren.
  useLayoutEffect(() => {
    const el = ref.current
    if (!mounted || !show || !el?.animate) return
    let a = animRef.current
    if (!a) a = animRef.current = dockAnimation(el, fromRef)
    el.dataset.moving = ''
    a.onfinish = settle
    a.playbackRate = 1
    a.play()
  }, [mounted, show]) // eslint-disable-line react-hooks/exhaustive-deps

  // Vertrekken: dezelfde weg terug, daarna pas uit de DOM.
  useEffect(() => {
    const el = ref.current
    if (show || !mounted) return
    if (!el?.animate) { setMounted(false); return }
    let a = animRef.current
    if (!a) { a = animRef.current = dockAnimation(el, fromRef); a.finish() }
    el.dataset.moving = ''
    a.onfinish = () => { animRef.current = null; setMounted(false) }
    a.playbackRate = -1
    a.play()
  }, [show, mounted]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!mounted) return null
  return <div ref={ref} className={className} style={{ transformOrigin: '0 0', willChange: 'transform, opacity' }}>{children}</div>
}
