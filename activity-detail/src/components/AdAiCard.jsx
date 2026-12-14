export function AdAiCard({ text, loading }) {
  return (
    <section id="coach" className="pf-card pf-card--ink" aria-label="Coach-analyse" style={{ display: 'flex', flexDirection: 'column', gap: 10, scrollMarginTop: 16 }}>
      <div className="pf-eyebrow">Coach-analyse</div>
      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6, opacity: loading && !text ? 0.7 : 1 }}>
        {text || (loading ? 'Coach-analyse wordt gegenereerd…' : 'Geen analyse beschikbaar.')}
      </p>
    </section>
  )
}
