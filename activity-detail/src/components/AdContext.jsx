import s from './AdContext.module.css'

// Drempels uit docs/PeakForm_Trainingstheorie.md, sectie "Concurrent training:
// fietsen en krachttraining combineren": 6 uur ondergrens, 24 uur voorkeur tussen
// een zware beensessie en duurtraining.
const MIN_GAP_H = 6
const PREF_GAP_H = 24

function fmtTsb(v) {
  const r = Math.round(v * 10) / 10
  return (r > 0 ? '+' : '') + String(r).replace('.', ',')
}

export function AdContext({ context, kind = 'ride' }) {
  if (!context) return null
  const { hoursSinceStrength, lastStrengthWasLegs, lastStrengthTitle, tsbPre, tsbPreJudge, sessionOrder, weekSoFar } = context

  const hasStrength = hoursSinceStrength != null
  const legStatus = !hasStrength || !lastStrengthWasLegs ? 'ok'
    : hoursSinceStrength < MIN_GAP_H ? 'bad'
    : hoursSinceStrength < PREF_GAP_H ? 'warn' : 'ok'

  const rows = []
  if (tsbPre != null) {
    rows.push({
      label: 'Vorm (TSB) vóór de activiteit',
      value: fmtTsb(tsbPre),
      tone: tsbPreJudge != null && tsbPreJudge <= -10 ? 'warn' : 'neutral',
      note: 'Fiets- en loopbelasting, los van kracht (fysiologisch niet optelbaar).',
    })
  }
  if (weekSoFar) {
    rows.push({
      label: 'Week tot nu',
      value: String(weekSoFar.etl),
      tone: 'neutral',
      note: `Duurbelasting van maandag tot en met deze dag, ${weekSoFar.sessions} ${weekSoFar.sessions === 1 ? 'sessie' : 'sessies'}.`,
    })
  }
  if (hasStrength) {
    rows.push({
      label: lastStrengthTitle ? `Sinds ${lastStrengthTitle}` : 'Sinds laatste krachtsessie',
      value: `${hoursSinceStrength} u`,
      tone: legStatus,
      note: lastStrengthWasLegs
        ? (legStatus === 'ok' ? 'Meer dan 24 uur na benen: interferentie geklaard.'
          : legStatus === 'warn' ? 'Tussen 6 en 24 uur na benen: gedeeltelijk hersteld.'
          : 'Binnen 6 uur na benen: hoge interferentie.')
        : 'Geen beensessie: weinig effect op deze activiteit.',
    })
  }
  rows.push({
    label: 'Interferentie met krachtwinst',
    value: kind === 'run' ? 'hoger' : 'laag',
    tone: kind === 'run' ? 'warn' : 'ok',
    note: kind === 'run'
      ? 'Hardlopen geeft meer excentrische schade dan fietsen.'
      : 'Fietsen interfereert nauwelijks met krachtwinst.',
  })
  if (sessionOrder) {
    rows.push({
      label: 'Volgorde vandaag',
      value: sessionOrder,
      tone: sessionOrder.startsWith('kracht') ? 'ok' : 'neutral',
      note: 'Bij krachtprioriteit: kracht eerst, duurtraining daarna.',
    })
  }

  return (
    <dl className={s.rows}>
      {rows.map((r) => (
        <div key={r.label} className={s.row}>
          <dt className={s.label}>{r.label}</dt>
          <dd className={`${s.value} ${s[r.tone] || ''}`}>{r.value}</dd>
          <dd className={s.note}>{r.note}</dd>
        </div>
      ))}
    </dl>
  )
}
