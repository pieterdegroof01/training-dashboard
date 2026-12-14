import s from './AdSection.module.css'

export function AdSection({ title, sub, children, style = {}, id, bare = false }) {
  return (
    <section id={id} className={bare ? s.bare : 'pf-card'} style={style} aria-label={title}>
      <div className={s.heading}>
        <h2 className={s.title}>{title}</h2>
        {sub && <span className={s.sub}>{sub}</span>}
      </div>
      {children}
    </section>
  )
}
