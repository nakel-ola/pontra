export function Check() {
  return (
    <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="var(--a)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', marginTop: '3px' }} aria-hidden="true">
      <path d="M3 8.5l3 3 7-7.5" />
    </svg>
  )
}

export function Arrow() {
  return (
    <span className="arr">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 12h14M13 6l6 6-6 6" />
      </svg>
    </span>
  )
}

export function Done() {
  return (
    <span style={{ width: 28, height: 28, borderRadius: '50%', background: 'var(--a)', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 8.5l3 3 7-7.5" />
      </svg>
    </span>
  )
}

const PILLS = {
  blocked: { bg: 'rgba(220,38,38,.14)', fg: '#f87171', label: 'Blocked' },
  appeal: { bg: 'rgba(245,158,11,.14)', fg: '#fbbf24', label: 'Appeal under review' },
  unblocked: { bg: 'rgba(47,179,166,.14)', fg: '#5fd0c4', label: 'Unblocked' },
} as const

export function StatusPill({ status }: { status: keyof typeof PILLS }) {
  const p = PILLS[status]
  return (
    <span className="pill" style={{ background: p.bg, color: p.fg }}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: p.fg }} />
      {p.label}
    </span>
  )
}

/** Page title block shared by the inner pages. */
export function Intro({ eyebrow, title, lead }: { eyebrow: string; title: string; lead: React.ReactNode }) {
  return (
    <section className="wrap" style={{ paddingTop: 72, paddingBottom: 40, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <span className="eyebrow">{eyebrow}</span>
      <h1 style={{ margin: 0, fontSize: 52, lineHeight: 1.05, fontWeight: 800, letterSpacing: '-.04em', maxWidth: 760 }}>{title}</h1>
      <p className="lead" style={{ maxWidth: 640 }}>{lead}</p>
    </section>
  )
}
