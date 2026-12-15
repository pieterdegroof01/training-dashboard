import { useEffect } from 'react'

// React-adapter voor de gedeelde grafiek-tooltip (public/js/pf-charttip.js,
// opmaak .pf-ctip in components.css). Alleen weergave: de waarden komen van
// de aanroeper, zoals engine.js ze levert.

const api = () => (typeof window !== 'undefined' ? window.PFChartTip : null)

// Volledige afhandeling (hover, tik, crosshair) voor een SVG zonder eigen hover.
export function useChartTip(svgRef, cfg) {
  useEffect(() => {
    const svg = svgRef.current
    if (svg && api()) api().attach(svg, { ...cfg, keepTitles: true })
  })
  useEffect(() => () => { const svg = svgRef.current; if (svg && api()) api().hide(svg) }, [])
}

const pt = (e) => e.pointerType || e.nativeEvent?.pointerType || 'mouse'

// Voor grafieken met een eigen crosshair: alleen het tooltipvenster tonen.
export function showChartTip(svg, vbX, e, content) {
  if (api()) api().showAt(svg, vbX, e.clientY, content, pt(e) !== 'mouse')
}
export function hideChartTip(svg) {
  if (svg && api()) api().hide(svg)
}
