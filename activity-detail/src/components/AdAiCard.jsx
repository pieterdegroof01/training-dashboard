// Coachblok (aiBlock.js op de server): vergelijking met vergelijkbare sessies,
// plaatsing in de week en één advies. Getallen staan als [[...]] in de tekst;
// die komen letterlijk uit de engine en worden hier licht benadrukt.
// "Verdiep in Coach" opent de Coach-tab met deze activiteit als onderwerp van
// het gesprek (M6b); de Coach-tab leest ?activiteit= en toont de chip "Over: ...".
function withFacts(text) {
  return String(text || '').split(/(\[\[.+?\]\])/g).map((part, i) => {
    const m = part.match(/^\[\[(.+)\]\]$/)
    return m ? <strong key={i} style={{ fontWeight: 600 }}>{m[1]}</strong> : part
  })
}

export function AdAiCard({ text, sections, loading, activityId }) {
  const hasSections = Array.isArray(sections) && sections.length > 0
  return (
    <section id="coach" className="pf-tile pf-card--ink" aria-label="Coach-analyse" style={{ display: 'flex', flexDirection: 'column', gap: 10, scrollMarginTop: 16 }}>
      <div className="pf-label">Coach-analyse</div>
      {hasSections ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {sections.map(sec => (
            <div key={sec.key}>
              <div style={{ fontSize: 13, opacity: 0.7, marginBottom: 2 }}>{sec.label}</div>
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6 }}>{withFacts(sec.text)}</p>
            </div>
          ))}
        </div>
      ) : (
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6, opacity: loading && !text ? 0.7 : 1 }}>
          {text ? withFacts(text) : (loading ? 'Coach-analyse wordt gegenereerd…' : 'Geen analyse beschikbaar.')}
        </p>
      )}
      {activityId != null && (
        <a
          href={`/coach?activiteit=${encodeURIComponent(activityId)}`}
          className="pf-btn-soft"
          style={{ alignSelf: 'flex-start', textDecoration: 'none', background: 'rgba(255,255,255,.12)', color: 'var(--ink-card-text)' }}
        >
          Verdiep in Coach
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M9 18l6-6-6-6" /></svg>
        </a>
      )}
    </section>
  )
}
