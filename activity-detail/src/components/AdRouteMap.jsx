import { useEffect, useRef } from 'react'
import L from 'leaflet'
import s from './AdRouteMap.module.css'

function nearestGpsPoint(gpsTrack, tCurrent) {
  if (!gpsTrack?.length) return null
  let best = gpsTrack[0], bestDiff = Math.abs(gpsTrack[0].t - tCurrent)
  for (const p of gpsTrack) {
    const diff = Math.abs(p.t - tCurrent)
    if (diff < bestDiff) { best = p; bestDiff = diff }
    if (p.t > tCurrent + 10) break
  }
  return best
}

// Keyless OSM-standaardtegels, via een CSS-filter gedempt naar de stijl van de app.
// CARTO (light_all/dark_all) eist sinds najaar 2026 een API-key en toonde zonder
// geldige key een "API KEY REQUIRED"-watermerk; daarom geen CARTO meer.
function tileLayer(theme) {
  return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    className: theme === 'dark' ? s.tilesDark : s.tilesLight,
  })
}

// Vloeiend naar nieuwe bounds: Leaflet-vlucht (zoom en pan samen, uitlopend) in plaats van
// een sprong; bij prefers-reduced-motion direct.
function glideTo(map, bounds, padding, duration = 0.6) {
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (reduce) { map.fitBounds(bounds, { padding, animate: false }); return }
  map.flyToBounds(bounds, { padding, duration, easeLinearity: 0.2 })
}

// Waarde van een timeline op tijd t (laatste punt <= t).
function valueAt(tl, key, t) {
  if (!tl?.length) return null
  let best = null
  for (const p of tl) { if (p.t > t) break; best = p }
  return best ? best[key] : null
}

// Zone 1..5 uit de bovengrenzen die de engine levert (hrZoneBounds); geen eigen drempels.
function zoneFromBounds(hr, bounds) {
  if (hr == null || !bounds) return null
  for (let i = 0; i < bounds.length; i++) if (hr < bounds[i]) return i + 1
  return 5
}

// Route opgeknipt in stukken met dezelfde hartslagzone, gemeten over 30s-vensters
// zodat korte pieken het spoor niet in confetti veranderen.
function zoneSegments(gpsTrack, hr, bounds) {
  if (!hr?.length || !bounds) return null
  const segs = []
  let cur = null
  for (const p of gpsTrack) {
    let sum = 0, n = 0
    for (const h of hr) { if (h.t > p.t) break; if (h.t > p.t - 30) { sum += h.hr; n++ } }
    const z = n ? zoneFromBounds(sum / n, bounds) : (cur?.z ?? 1)
    if (!cur || cur.z !== z) {
      const start = cur ? [cur.pts[cur.pts.length - 1]] : []
      cur = { z, pts: [...start, [p.lat, p.lng]] }
      segs.push(cur)
    } else cur.pts.push([p.lat, p.lng])
  }
  return segs
}

// Afstandsmarkers: stap zo gekozen dat er hooguit ongeveer tien op de kaart staan.
function kmMarkers(gpsTrack, distance) {
  if (!distance?.length) return []
  const total = distance[distance.length - 1].d
  const step = [1, 2, 5, 10, 20, 50].find((st) => total / st <= 10) || 100
  const out = []
  let next = step
  for (const p of distance) {
    if (p.d >= next) {
      let g = gpsTrack[0]
      for (const q of gpsTrack) { if (q.t > p.t) break; g = q }
      out.push({ km: next, lat: g.lat, lng: g.lng })
      next += step
    }
  }
  return out
}

export function AdRouteMap({ gpsTrack, hoverT, selection, preview, theme = 'light', height = 220, flush = false, compact = false,
  hr = null, hrZoneBounds = null, distance = null, power = null, speed = null, kind = 'ride' }) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const routeLayerRef = useRef(null)
  const segmentLayerRef = useRef(null)
  const previewLayerRef = useRef(null)
  const cursorMarkerRef = useRef(null)
  const tileLayerRef = useRef(null)

  // Colours resolved once from CSS, updated on theme change
  const colorsRef = useRef({ accent: '#5b80ff', yellow: '#f4c95d' })

  // Init map (runs once per gpsTrack identity; cleanup handles StrictMode double-mount)
  useEffect(() => {
    const container = containerRef.current
    if (!container || !gpsTrack?.length) return

    const accent = getComputedStyle(container).getPropertyValue('--accent').trim() || '#5b80ff'
    const yellow = getComputedStyle(container).getPropertyValue('--text').trim() || '#06112e'
    colorsRef.current = { accent, yellow }

    const map = L.map(container, { zoomControl: false })
    if (!compact) L.control.zoom({ position: 'topright' }).addTo(map)
    mapRef.current = map

    tileLayerRef.current = tileLayer(theme).addTo(map)

    const latlngs = gpsTrack.map(p => [p.lat, p.lng])
    const segs = zoneSegments(gpsTrack, hr, hrZoneBounds)
    // Onzichtbare basislijn voor de bounds; zichtbaar spoor per zone of in accentkleur.
    routeLayerRef.current = L.polyline(latlngs, { color: accent, weight: segs ? 7 : 3, opacity: segs ? 0.18 : 0.85 }).addTo(map)
    if (segs) {
      const cs = getComputedStyle(container)
      const zc = [1, 2, 3, 4, 5].map(z => cs.getPropertyValue(`--z${z}`).trim() || accent)
      for (const sg of segs) {
        if (sg.pts.length > 1) L.polyline(sg.pts, { color: zc[sg.z - 1], weight: 4, opacity: 0.95, lineCap: 'round' }).addTo(map)
      }
    }
    for (const m of kmMarkers(gpsTrack, distance)) {
      L.marker([m.lat, m.lng], {
        interactive: false, keyboard: false,
        icon: L.divIcon({ className: s.kmIcon, html: `<span>${m.km}</span>`, iconSize: [26, 20], iconAnchor: [13, 10] }),
      }).addTo(map)
    }
    map.fitBounds(routeLayerRef.current.getBounds(), { padding: [24, 24] })

    requestAnimationFrame(() => { if (mapRef.current) mapRef.current.invalidateSize() })

    return () => {
      map.remove()
      mapRef.current = null
      routeLayerRef.current = null
      segmentLayerRef.current = null
      cursorMarkerRef.current = null
      tileLayerRef.current = null
    }
  }, [gpsTrack]) // eslint-disable-line react-hooks/exhaustive-deps

  // Theme change → swap tile layer + update polyline colour
  useEffect(() => {
    const map = mapRef.current
    const container = containerRef.current
    if (!map || !container) return

    const accent = getComputedStyle(container).getPropertyValue('--accent').trim() || '#5b80ff'
    colorsRef.current.accent = accent

    if (tileLayerRef.current) map.removeLayer(tileLayerRef.current)
    tileLayerRef.current = tileLayer(theme).addTo(map)

    routeLayerRef.current?.setStyle({ color: accent })
  }, [theme])

  // hoverT → move cursor marker
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (hoverT == null) {
      if (cursorMarkerRef.current) { map.removeLayer(cursorMarkerRef.current); cursorMarkerRef.current = null }
      return
    }
    const pt = nearestGpsPoint(gpsTrack, hoverT)
    if (!pt) return
    const d = valueAt(distance, 'd', hoverT)
    const h = valueAt(hr, 'hr', hoverT)
    const w = valueAt(power, 'w', hoverT)
    const v = valueAt(speed, 'v', hoverT)
    const pace = v > 0 ? `${Math.floor(60 / v)}:${String(Math.round((60 / v % 1) * 60)).padStart(2, '0')} /km` : null
    const label = [
      d != null && `${d.toFixed(1).replace('.', ',')} km`,
      h != null && `${Math.round(h)} bpm`,
      w != null && `${Math.round(w)} W`,
      w == null && kind === 'run' && pace,
      w == null && kind !== 'run' && v != null && `${v.toFixed(1).replace('.', ',')} km/u`,
    ].filter(Boolean).join(' · ')
    if (!cursorMarkerRef.current) {
      cursorMarkerRef.current = L.circleMarker([pt.lat, pt.lng], {
        radius: 7, color: '#ffffff', fillColor: colorsRef.current.accent, fillOpacity: 1, weight: 3,
      }).addTo(map)
    } else {
      cursorMarkerRef.current.setLatLng([pt.lat, pt.lng])
    }
    if (label) {
      cursorMarkerRef.current.unbindTooltip()
      cursorMarkerRef.current.bindTooltip(label, { permanent: true, direction: 'top', offset: [0, -10], className: s.cursorTip }).openTooltip()
    }
  }, [hoverT, gpsTrack, hr, distance, power, speed, kind])

  // selection → segment highlight + fitBounds
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (segmentLayerRef.current) { map.removeLayer(segmentLayerRef.current); segmentLayerRef.current = null }
    if (!selection) {
      if (routeLayerRef.current) glideTo(map, routeLayerRef.current.getBounds(), [20, 20])
      return
    }
    const { tStart, tEnd } = selection
    const seg = gpsTrack?.filter(p => p.t >= tStart && p.t <= tEnd)
    if (!seg || seg.length < 2) return
    const yellow = colorsRef.current.yellow
    segmentLayerRef.current = L.polyline(seg.map(p => [p.lat, p.lng]), {
      color: yellow, weight: 6, opacity: 0.95,
    }).addTo(map)
    glideTo(map, segmentLayerRef.current.getBounds(), [30, 30])
  }, [selection, gpsTrack])

  // preview (hover over een mean-max-curve) → segment oplichten zonder te zoomen;
  // alleen meeschuiven als het segment buiten beeld valt.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (previewLayerRef.current) { map.removeLayer(previewLayerRef.current); previewLayerRef.current = null }
    if (!preview) return
    const seg = gpsTrack?.filter(p => p.t >= preview.tStart && p.t <= preview.tEnd)
    if (!seg || seg.length < 2) return
    previewLayerRef.current = L.polyline(seg.map(p => [p.lat, p.lng]), {
      color: colorsRef.current.yellow, weight: 7, opacity: 0.9, interactive: false,
    }).addTo(map)
    const b = previewLayerRef.current.getBounds()
    if (!map.getBounds().contains(b)) glideTo(map, map.getBounds().extend(b), [20, 20], 0.45)
  }, [preview, gpsTrack])

  if (!gpsTrack?.length) return null

  const zoned = !!(hr?.length && hrZoneBounds)
  return (
    <div className={`${s.wrap} ${flush ? s.flush : ''}`}>
      <div ref={containerRef} className={s.mapContainer} style={{ height }} role="img"
        aria-label={zoned ? 'Routekaart, spoor gekleurd per hartslagzone' : 'Routekaart'} />
      {zoned && !compact && (
        <div className={s.zoneKey} aria-hidden="true">
          <span className={s.zoneKeyLabel}>Hartslagzone</span>
          {[1, 2, 3, 4, 5].map(z => <span key={z} className={s.zoneKeyDot} style={{ background: `var(--z${z})` }}>{z}</span>)}
        </div>
      )}
    </div>
  )
}
