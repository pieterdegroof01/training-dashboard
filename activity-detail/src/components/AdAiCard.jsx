// "Verdiep in Coach" opent de Coach-tab met deze activiteit als onderwerp van
// het gesprek (M6b); de Coach-tab leest ?activiteit= en toont de chip "Over: ...".
export function AdAiCard({ text, loading, activityId }) {
  return (
    <section id="coach" className="pf-card pf-card--ink" aria-label="Coach-analyse" style={{ display: 'flex', flexDirection: 'column', gap: 10, scrollMarginTop: 16 }}>
      <div className="pf-eyebrow">Coach-analyse</div>
      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6, opacity: loading && !text ? 0.7 : 1 }}>
        {text || (loading ? 'Coach-analyse wordt gegenereerd…' : 'Geen analyse beschikbaar.')}
      </p>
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
