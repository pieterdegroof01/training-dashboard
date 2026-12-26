// Mapt de /api/activity/:id/detail respons naar exact de datavorm die de
// componenten verwachten (zie src/data.js voor het contract).

import { loadLabel, powerFlag, complianceFromScore } from './labels.js'

const CONV = {
  if:  'IF-zones zijn coaching-conventies (Coggan/TrainingPeaks), niet peer-reviewed gevalideerd. NP, IF en TSS zijn eigendomsalgoritmes van TrainingPeaks.',
  vi:  'VI-banden zijn coaching-conventies (TrainingPeaks), niet peer-reviewed gevalideerd.',
  dec: 'De 5%-grens voor aerobe decoupling is een coaching-conventie (TrainingPeaks), niet peer-reviewed gevalideerd. Minder valide bij VI > 1.10 of duur < 20 min.',
}

// De engine geeft 'onbekend' als er te weinig data is voor een sessietype (loop zonder LTHR);
// dan het soort activiteit tonen in plaats van dat woord.
const knownType = c => (c?.sessionType && c.sessionType !== 'onbekend' ? c.sessionType : null)
const TYPE_NL = {
  Ride: 'Buitenrit', VirtualRide: 'Virtuele rit', GravelRide: 'Gravelrit',
  MountainBikeRide: 'MTB-rit', Run: 'Hardloop', Walk: 'Wandeling',
}

function classifyVI(vi) {
  if (vi == null) return ''
  return vi <= 1.05 ? 'Stabiel tempo' : vi <= 1.10 ? 'Licht variabel' : 'Variabel'
}

function formatDate(iso) {
  if (!iso) return ''
  const months = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  return `${d} ${months[m - 1]} ${y}`
}

function formatDur(sec) {
  if (sec < 60) return `${sec}s`
  if (sec < 3600) return `${Math.round(sec / 60)}m`
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60)
  return m ? `${h}u${String(m).padStart(2, '0')}` : `${h}u`
}

function timeLabels(durationMin) {
  // 5 gelijkmatig verdeelde tijd-labels: 0 … totaal
  return [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const min = Math.round(durationMin * f)
    if (min === 0) return '0'
    if (min < 60) return `${min}m`
    const h = Math.floor(min / 60), m = min % 60
    return m ? `${h}u${String(m).padStart(2, '0')}` : `${h}u`
  })
}

function zoneIdx(z) {
  if (typeof z === 'number') return Math.max(0, Math.min(4, z - 1))
  const n = parseInt(String(z).replace(/[^\d]/g, ''), 10)
  return isNaN(n) ? 0 : Math.max(0, Math.min(4, n - 1))
}

// Projecteer GPS-spoor naar het 400×200 viewBox van AdRouteMap
function projectGps(gpsTrack) {
  if (!gpsTrack || gpsTrack.length < 2) return null
  const lats = gpsTrack.map((p) => p.lat)
  const lngs = gpsTrack.map((p) => p.lng)
  const latMin = Math.min(...lats), latMax = Math.max(...lats)
  const lngMin = Math.min(...lngs), lngMax = Math.max(...lngs)
  const latMid = (latMin + latMax) / 2
  const cosLat = Math.cos((latMid * Math.PI) / 180) || 1

  const spanLat = (latMax - latMin) || 1e-6
  const spanLng = ((lngMax - lngMin) * cosLat) || 1e-6
  const M = 16, W = 400 - 2 * M, H = 200 - 2 * M
  const scale = Math.min(W / spanLng, H / spanLat)
  const drawW = spanLng * scale, drawH = spanLat * scale
  const offX = M + (W - drawW) / 2, offY = M + (H - drawH) / 2

  return gpsTrack.map((p) => {
    const x = offX + ((p.lng - lngMin) * cosLat) * scale
    const y = offY + (latMax - p.lat) * scale // noord boven
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10]
  })
}

function bucketize(values, edges, labels) {
  const counts = new Array(labels.length).fill(0)
  for (const v of values) {
    let placed = false
    for (let i = 0; i < edges.length; i++) {
      if (v < edges[i]) { counts[i]++; placed = true; break }
    }
    if (!placed) counts[counts.length - 1]++
  }
  const total = values.length || 1
  return labels.map((l, i) => ({ l, c: Math.round((counts[i] / total) * 100) }))
}

// ── Pace helpers ──────────────────────────────────────────────────────────────

function secToPace(sec) {
  if (sec == null || !isFinite(sec) || sec <= 0) return '–'
  const m = Math.floor(sec / 60)
  const ss = Math.round(sec % 60)
  return `${m}:${String(ss).padStart(2, '0')}`
}

function paceFromKmh(v) {
  if (!v || v <= 0) return null
  return 3600 / v
}

// ── Ronde 2: afgeleide analyses uit de engine (LTHR, intervallen, trend) ─────
// De UI rekent hier niets uit; alles komt kant-en-klaar uit de detail-API.
// Nederlandse decimaalkomma voor weergavewaarden.
const nlFix = (v, d) => Number(v).toFixed(d).replace('.', ',')

const HR_ZONE_NAMES = ['Herstel', 'Duur', 'Tempo', 'Sub-drempel', 'Drempel+']

function hrZonesFrom(z) {
  if (!z) return null
  return [z.z1Min, z.z2Min, z.z3Min, z.z4Min, z.z5Min].map((m, i) => ({
    z: `Z${i + 1}`, name: HR_ZONE_NAMES[i], min: Math.round(m || 0), cssVar: `--z${i + 1}`,
  }))
}

function pickExtras(api) {
  return {
    lthr: api.lthr ?? null,
    hrPctLthr: api.hrPctLthr ?? null,
    hrZoneBounds: api.hrZoneBounds ?? null,
    hrZones: hrZonesFrom(api.rideHrZones),
    intervals: api.intervals?.bouts?.length ? api.intervals : null,
    splits: api.splits?.splits?.length ? api.splits : null,
    hrMeanMax: api.hrMeanMax?.length >= 2 ? api.hrMeanMax : null,
    rideAnalysis: api.rideAnalysis ?? null,
    trend: api.trend ?? null,
    weekSoFar: api.context?.weekSoFar ?? null,
    prevId: api.prevId ?? null,
    nextId: api.nextId ?? null,
  }
}

// ── Run transform ─────────────────────────────────────────────────────────────

function transformRunResponse(api) {
  const {
    activity: a,
    ngp, gapTimeline, runLoad, runningEF, runningDecoupling,
    runHrZones, eccentric, runCadence,
    velocityTimeline, hrTimeline, distanceTimeline, gpsTrack,
    hrSummary, sessionClassification,
  } = api

  const sessionType = knownType(sessionClassification) || TYPE_NL[a.type] || 'Duurloop'
  const durationMin = a.duration_min || 1

  const avgPaceSec = a.distance_km && durationMin ? (durationMin * 60) / a.distance_km : null

  const metrics = [
    a.distance_km != null && { l: 'AFSTAND', v: nlFix(a.distance_km, 1), u: 'km' },
    { l: 'TIJD', v: a.duration_str, u: '' },
    avgPaceSec != null && { l: 'TEMPO', v: secToPace(avgPaceSec), u: '/km' },
    ngp?.ngpPaceSecPerKm != null && { l: 'GAP', v: secToPace(ngp.ngpPaceSecPerKm), u: '/km' },
    hrSummary?.avgHR != null && { l: 'GEM. HR', v: String(hrSummary.avgHR), u: 'bpm' },
    a.elevation_m != null && { l: 'STIJGING', v: String(a.elevation_m), u: 'm' },
    runCadence?.avgSpm != null && { l: 'CADANS', v: String(runCadence.avgSpm), u: 'spm' },
    runLoad?.load != null && {
      l: runLoad.source === 'rtss' ? 'rTSS' : 'hrTSS',
      v: String(runLoad.load),
      u: '',
      accent: true,
    },
  ].filter(Boolean)

  const derived = []
  if (runLoad?.source === 'rtss' && runLoad.IF != null) {
    derived.push({
      v: nlFix(runLoad.IF, 2), l: 'IF', sub: sessionType,
      convention: true, conventionNote: CONV.if,
    })
  }
  if (runningEF != null) {
    derived.push({ v: nlFix(Number(runningEF), 2), l: 'EF', sub: 'NGP / gem. HR' })
  }
  if (runningDecoupling) {
    const ok  = runningDecoupling.status === 'goed'
    const pct = Math.round(Math.abs(runningDecoupling.decoupling) * 1000) / 10
    derived.push({
      v: `${pct}%`, l: 'KOPPELING',
      sub: ok ? 'Goed (onder 5%)' : 'Drift (boven 5%)',
      good: ok, convention: true, conventionNote: CONV.dec,
    })
  }

  const route = projectGps(gpsTrack)

  const zones = runHrZones ? [
    { z: 'Z1', name: 'Herstel',   min: Math.round(runHrZones.z1Min || 0), cssVar: '--z1' },
    { z: 'Z2', name: 'Endurance', min: Math.round(runHrZones.z2Min || 0), cssVar: '--z2' },
    { z: 'Z3', name: 'Tempo',     min: Math.round(runHrZones.z3Min || 0), cssVar: '--z3' },
    { z: 'Z4', name: 'Threshold', min: Math.round(runHrZones.z4Min || 0), cssVar: '--z4' },
    { z: 'Z5', name: 'VO2max',    min: Math.round(runHrZones.z5Min || 0), cssVar: '--z5' },
  ] : null

  const decoupling = runningDecoupling ? {
    ef1: runningDecoupling.ef1,
    ef2: runningDecoupling.ef2,
    pct: Math.round(Math.abs(runningDecoupling.decoupling) * 1000) / 10,
    status: runningDecoupling.status,
  } : null

  const cadence = runCadence?.avgSpm ? {
    avg: runCadence.avgSpm,
    max: runCadence.max ?? runCadence.avgSpm,
  } : null

  const dist = (velocityTimeline?.length || hrTimeline?.length || runCadence?.timelineSpm?.length) ? {
    speed: velocityTimeline?.length
      ? bucketize(velocityTimeline.map(p => p.v),
          [8, 10, 12, 14, 16, 18, 20],
          ['<8', '8–10', '10–12', '12–14', '14–16', '16–18', '18–20', '>20'])
      : null,
    hr: hrTimeline?.length
      ? bucketize(hrTimeline.map(p => p.hr),
          [120, 130, 140, 150, 160, 170, 180],
          ['<120', '120–130', '130–140', '140–150', '150–160', '160–170', '170–180', '>180'])
      : null,
    cad: runCadence?.timelineSpm?.length
      ? bucketize(runCadence.timelineSpm.map(p => p.c),
          [150, 160, 170, 180, 190],
          ['<150', '150–160', '160–170', '170–180', '180–190', '>190'])
      : null,
  } : null

  const impact = {
    descentM:        eccentric?.descentM    ?? 0,
    eccentricFlag:   eccentric?.eccentricFlag ?? false,
    reason:          eccentric?.reason      ?? '',
    loadSource:      runLoad?.source,
    hasThresholdPace: runLoad?.source === 'rtss',
  }

  return {
    id: a.id,
    kind: 'run',
    name: a.name,
    when: formatDate(a.date),
    where: TYPE_NL[a.type] || 'Hardloop',
    source: 'Strava',
    sessionType,
    durationMin,
    maxHr: hrSummary?.maxHR ?? null,
    ftp: null,
    metrics,
    derived,
    route,
    speedRaw:    velocityTimeline ?? null,
    gapRaw:      gapTimeline      ?? null,
    hrRaw:       hrTimeline       ?? null,
    distanceRaw: distanceTimeline ?? null,
    cadenceRaw:  runCadence?.timelineSpm ?? null,
    gpsTrackRaw: gpsTrack         ?? null,
    powerRaw:    null,
    mmpCurveFull: null,
    mmpBestFull:  null,
    zones,
    zonesBasis: runHrZones?.basis ?? null,
    decoupling,
    cadence,
    dist,
    impact,
    ai: null,
    aiLoading: false,
    series: null, mmp: null, wbal: null, planned: null, context: api.context ?? null,
    ...pickExtras(api),
  }
}

// ── Ride transform ────────────────────────────────────────────────────────────

export function transformApiResponse(api) {
  const { activity: a } = api
  if (a.type === 'Run' || a.type === 'TrailRun') return transformRunResponse(api)

  const {
    ftp: FTP = null,
    zoneBreakdown, powerTimeline, hrTimeline,
    cadenceTimeline, velocityTimeline, altitudeTimeline, gradientTimeline, distanceTimeline, gpsTrack,
    hrSummary, avgCadence, aerobicDecoupling, vi, ef,
    plannedSession, sessionClassification, activityMmpCurve, bestMmpCurve,
    wbalTimeline, wbalModel,
  } = api

  const sessionType = knownType(sessionClassification) || TYPE_NL[a.type] || 'Rit'
  const durationMin = a.duration_min || 1
  const durationSec = durationMin * 60

  // ── Metrics (labels exact zoals componenten ze opzoeken) ──────────────────
  const avgSpeed = a.distance_km && durationMin
    ? Math.round((a.distance_km / durationMin) * 60 * 10) / 10
    : null

  const load = loadLabel(a.tss_source)
  // Zonder bronveld (oude cache) behandelen we vermogen als gemeten, zoals voorheen.
  const wattsMeasured = a.power_source == null || a.power_source === 'measured'
  const pFlag = a.power_source ? powerFlag(a.power_source) : null
  const secondary = []
  if (!wattsMeasured && a.avg_watts != null) {
    secondary.push({ l: 'GEM. W', v: String(a.avg_watts), u: 'W', flag: pFlag })
  }

  const metrics = [
    a.distance_km != null && { l: 'AFSTAND', v: nlFix(a.distance_km, 1), u: 'km' },
    { l: 'TIJD', v: a.duration_str, u: '' },
    a.tss != null && { l: load.l, v: String(a.tss), u: '', accent: true, flag: load.flag },
    a.np != null && wattsMeasured && { l: 'NP', v: String(a.np), u: 'W' },
    a.avg_watts != null && wattsMeasured && { l: 'GEM. W', v: String(a.avg_watts), u: 'W' },
    hrSummary?.avgHR && { l: 'GEM. HR', v: String(hrSummary.avgHR), u: 'bpm' },
    a.elevation_m != null && { l: 'STIJGING', v: String(a.elevation_m), u: 'm' },
    avgSpeed && { l: 'SNELHEID', v: nlFix(avgSpeed, 1), u: 'km/u' },
  ].filter(Boolean)

  // ── Derived rij ───────────────────────────────────────────────────────────
  const derived = []
  if (a.IF != null) {
    derived.push({
      v: nlFix(a.IF, 2), l: 'IF', sub: sessionType,
      convention: true, conventionNote: CONV.if,
    })
  }
  if (vi != null) {
    derived.push({
      v: nlFix(Number(vi), 2), l: 'VI', sub: classifyVI(vi),
      convention: true, conventionNote: CONV.vi,
    })
  }
  if (ef != null) {
    derived.push({ v: nlFix(Number(ef), 2), l: 'EF', sub: 'NP / gem. HR' })
  }
  if (aerobicDecoupling) {
    const ok = aerobicDecoupling.status === 'goed'
    const pct = Math.round(Math.abs(aerobicDecoupling.decoupling) * 1000) / 10
    derived.push({
      v: `${pct}%`, l: 'KOPPELING',
      sub: ok ? 'Goed (onder 5%)' : 'Drift (boven 5%)',
      good: ok, convention: true, conventionNote: CONV.dec,
    })
  }

  // ── Route (geprojecteerd GPS-spoor) ───────────────────────────────────────
  const route = projectGps(gpsTrack)

  // ── Series (vermogen + hartslag) ──────────────────────────────────────────
  const powerValues = powerTimeline ? powerTimeline.map((p) => p.w) : []
  const hrValues = hrTimeline ? hrTimeline.map((p) => p.hr) : []
  let series = null
  if (powerValues.length) {
    series = {
      primary: { label: 'Vermogen', unit: 'W', colorKey: 'accent', values: powerValues, fill: true },
      secondary: hrValues.length
        ? { label: 'Hartslag', unit: 'bpm', colorKey: 'red', values: hrValues }
        : null,
      xLabels: timeLabels(durationMin),
    }
  } else if (hrValues.length) {
    series = {
      primary: { label: 'Hartslag', unit: 'bpm', colorKey: 'red', values: hrValues, fill: true },
      secondary: null,
      xLabels: timeLabels(durationMin),
    }
  }

  // ── Zones ─────────────────────────────────────────────────────────────────
  const zones = zoneBreakdown && !zoneBreakdown.estimated ? [
    { z: 'Z1', name: 'Herstel',   min: Math.round(zoneBreakdown.z1Min || 0), cssVar: '--z1' },
    { z: 'Z2', name: 'Endurance', min: Math.round(zoneBreakdown.z2Min || 0), cssVar: '--z2' },
    { z: 'Z3', name: 'Tempo',     min: Math.round(zoneBreakdown.z3Min || 0), cssVar: '--z3' },
    { z: 'Z4', name: 'Threshold', min: Math.round(zoneBreakdown.z4Min || 0), cssVar: '--z4' },
    { z: 'Z5', name: 'VO2max',    min: Math.round(zoneBreakdown.z5Min || 0), cssVar: '--z5' },
  ] : null

  // ── Aerobe koppeling ──────────────────────────────────────────────────────
  const decoupling = aerobicDecoupling ? {
    ef1: aerobicDecoupling.ef1,
    ef2: aerobicDecoupling.ef2,
    pct: Math.round(Math.abs(aerobicDecoupling.decoupling) * 1000) / 10,
    status: aerobicDecoupling.status,
  } : null

  // ── MMP (6 representatieve duren) ─────────────────────────────────────────
  let mmp = null
  if (activityMmpCurve?.length && bestMmpCurve?.length) {
    const maxDur = activityMmpCurve[activityMmpCurve.length - 1].dur
    const targets = [5, 30, 60, 300, 1200, 3600].filter((d) => d <= maxDur)
    const at = (curve, dur) => {
      let best = curve[0], dist = Infinity
      for (const p of curve) {
        const dd = Math.abs(p.dur - dur)
        if (dd < dist && p.watts != null) { dist = dd; best = p }
      }
      return best?.watts ?? null
    }
    mmp = targets.map((dur) => {
      const ride = at(activityMmpCurve, dur)
      const best = at(bestMmpCurve, dur)
      const bestVal = best != null ? Math.max(best, ride ?? 0) : ride
      return { t: formatDur(dur), ride, best: bestVal, isPr: ride != null && bestVal != null && ride >= bestVal * 0.999 }
    }).filter((p) => p.ride != null && p.best != null)
    if (mmp.length < 2) mmp = null
  }

  // ── Distributies (alle 4 sleutels gegarandeerd) ───────────────────────────
  let dist = null
  if (powerTimeline?.length || hrTimeline?.length || cadenceTimeline?.length || velocityTimeline?.length) {
    dist = {
      power: powerTimeline?.length
        ? bucketize(powerTimeline.map((p) => p.w),
            [80, 120, 160, 200, 240, 280, 320],
            ['<80', '80–120', '120–160', '160–200', '200–240', '240–280', '280–320', '>320'])
        : null,
      hr: hrTimeline?.length
        ? bucketize(hrTimeline.map((p) => p.hr),
            [120, 130, 140, 150, 160, 170, 180],
            ['<120', '120–130', '130–140', '140–150', '150–160', '160–170', '170–180', '>180'])
        : null,
      cad: cadenceTimeline?.length
        ? bucketize(cadenceTimeline.map((p) => p.c).filter((c) => c > 0),
            [60, 70, 80, 90, 100, 110],
            ['<60', '60–70', '70–80', '80–90', '90–100', '100–110', '>110'])
        : null,
      speed: velocityTimeline?.length
        ? bucketize(velocityTimeline.map((p) => p.v),
            [10, 15, 20, 25, 30, 35, 40],
            ['<10', '10–15', '15–20', '20–25', '25–30', '30–35', '35–40', '>40'])
        : null,
    }
  }

  // ── Cadans ────────────────────────────────────────────────────────────────
  let cadence = null
  if (avgCadence) {
    const maxCad = cadenceTimeline?.length
      ? Math.max(...cadenceTimeline.map((p) => p.c))
      : null
    cadence = { avg: avgCadence, max: maxCad ?? avgCadence }
  }

  // ── W'bal ─────────────────────────────────────────────────────────────────
  const wbal = (wbalModel && wbalTimeline) ? { ...wbalModel, series: wbalTimeline } : null

  // ── Gepland ───────────────────────────────────────────────────────────────
  let planned = null
  if (plannedSession && Array.isArray(plannedSession.blokken)) {
    const zoneMin = [0, 0, 0, 0, 0]
    const blocks = plannedSession.blokken.map((b) => {
      const zi = zoneIdx(b.zone)
      const reps = b.herhalingen > 1 ? b.herhalingen : 1
      const dur = b.duration || b.duur || 0
      zoneMin[zi] += dur * reps
      if (b.herstelBlok) {
        zoneMin[zoneIdx(b.herstelBlok.zone)] += (b.herstelBlok.duration || 0) * Math.max(0, reps - 1)
      }
      const label = b.type === 'warmup' ? 'Warm-up'
        : b.type === 'cooldown' ? 'Cooldown'
        : b.wattMin && b.wattMax ? `${b.wattMin}–${b.wattMax} W`
        : `Blok ${b.zone || ''}`.trim()
      const rec = b.herstelBlok?.duration || 0
      return { t: label, d: dur, z: zi, rep: reps, rec, kind: b.type || 'work' }
    })
    planned = {
      title: plannedSession.title || 'Geplande sessie',
      tss: plannedSession.targetTSS ?? null,
      completionScore: plannedSession.completionScore ?? null,
      missed: !!plannedSession.missed,
      compliance: complianceFromScore(plannedSession.completionScore),
      durationMin: plannedSession.duration ?? null,
      zoneMin: zoneMin.map((m) => Math.round(m)),
      blocks,
    }
  }

  const extras = pickExtras(api)
  // Zonder vermogenszones tonen we de fietshartslagzones op LTHR als hoofdverdeling.
  const zonesFinal = zones || extras.hrZones
  const zonesBasis = zones ? 'power' : (extras.hrZones ? 'lthr' : null)

  return {
    ...extras,
    id: a.id,
    name: a.name,
    kind: a.type === 'Run' ? 'run' : 'ride',
    when: formatDate(a.date),
    where: TYPE_NL[a.type] || a.type,
    source: 'Strava',
    sessionType,
    ftp: FTP,
    maxHr: hrSummary?.maxHR ?? null,
    durationMin,
    metrics, secondary, derived, route, series, zones: zonesFinal, zonesBasis, decoupling,
    loadSource: a.tss_source ?? null,
    powerSource: a.power_source ?? null,
    context: api.context ?? null,
    mmp, dist, cadence, wbal, planned,
    ai: null,
    // Raw timelines for interactive components
    gpsTrackRaw: gpsTrack ?? null,
    powerRaw: powerTimeline ?? null,
    hrRaw: hrTimeline ?? null,
    speedRaw: velocityTimeline ?? null,
    cadenceRaw: cadenceTimeline ?? null,
    altitudeRaw: altitudeTimeline ?? null,
    gradientRaw: gradientTimeline ?? null,
    distanceRaw: distanceTimeline ?? null,
    mmpCurveFull: activityMmpCurve ?? null,
    mmpBestFull: bestMmpCurve ?? null,
  }
}

