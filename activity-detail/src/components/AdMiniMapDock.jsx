import { useEffect, useLayoutEffect, useRef, useState } from 'react'

// Mini-kaart in de rail: rustig infaden met een kleine verschuiving, en langs dezelfde
// weg uitfaden. Eén Web Animation die bij een omkering halverwege vanaf de huidige
// stand terugloopt, zodat er nooit een sprong is. Geen schaling.
const MS = 200

function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

function dockAnimation(el) {
  el.dataset.moving = ''
  const frames = reducedMotion()
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }]
  return el.animate(frames, { duration: MS, easing: 'ease-out', fill: 'both' })
}

export function AdMiniMapDock({ show, className, children }) {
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
    if (!a) a = animRef.current = dockAnimation(el)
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
    if (!a) { a = animRef.current = dockAnimation(el); a.finish() }
    el.dataset.moving = ''
    a.onfinish = () => { animRef.current = null; setMounted(false) }
    a.playbackRate = -1
    a.play()
  }, [show, mounted]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!mounted) return null
  return <div ref={ref} className={className} style={{ willChange: 'transform, opacity' }}>{children}</div>
}
