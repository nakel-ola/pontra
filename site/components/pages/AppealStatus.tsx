import { Done } from '@/components/icons'
import type { AppealView } from '@/lib/server/service'
import { REVIEW_DAYS, formatDate } from '@/lib/site'

type State = 'done' | 'now' | 'todo'

function Step({ state, title, text, last }: { state: State; title: string; text: React.ReactNode; last?: boolean }) {
  const dot =
    state === 'done' ? (
      <Done />
    ) : state === 'now' ? (
      <span style={{ width: 28, height: 28, borderRadius: '50%', border: '2px solid var(--a)', boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
        <span className="pulse" style={{ width: 10, height: 10, borderRadius: '50%', background: 'var(--a)' }} />
      </span>
    ) : (
      <span style={{ width: 28, height: 28, borderRadius: '50%', border: '2px dashed rgba(255,255,255,.25)', boxSizing: 'border-box', flex: 'none' }} />
    )
  return (
    <li style={{ display: 'flex', gap: 16 }}>
      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
        {dot}
        {!last && <span style={{ width: 2, flex: 1, minHeight: 28, background: 'rgba(255,255,255,.14)' }} />}
      </span>
      <span style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingBottom: last ? 0 : 22, opacity: state === 'todo' ? 0.6 : 1 }}>
        <span style={{ fontSize: 16, fontWeight: 700 }}>{title}</span>
        <span style={{ fontSize: 14.5, lineHeight: 1.55, color: '#9aa4a1' }}>{text}</span>
      </span>
    </li>
  )
}

function Header({ eyebrow, title, lead }: { eyebrow: string; title: string; lead: React.ReactNode }) {
  return (
    <section className="wrap" style={{ paddingTop: 72, paddingBottom: 40, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <span className="eyebrow">{eyebrow}</span>
      <h1 style={{ margin: 0, fontSize: 52, lineHeight: 1.05, fontWeight: 800, letterSpacing: '-.04em', maxWidth: 760 }}>{title}</h1>
      <p className="lead" style={{ maxWidth: 640 }}>{lead}</p>
    </section>
  )
}

export function AppealNotFound() {
  return (
    <>
      <Header eyebrow="Appeal" title="We couldn't find that appeal" lead="Check the link in the email we sent you. The whole link is needed: it works like a password for your appeal." />
      <section className="wrap" style={{ paddingBottom: 96 }}>
        <a href="/appeal" style={{ fontSize: 15, fontWeight: 600 }}>Start a new appeal</a>
      </section>
    </>
  )
}

export function AppealStatusView({ appeal: a, token }: { appeal: AppealView; token: string }) {
  const sent = a.status !== 'draft'
  const decided = a.status === 'lifted' || a.status === 'kept'
  const title = a.status === 'lifted' ? `${a.domain} is unblocked` : a.status === 'kept' ? `${a.domain} stays blocked` : sent ? 'We got your appeal' : 'Your appeal isn’t sent yet'
  const lead = sent
    ? `${a.domain} · sent ${formatDate(a.submittedAt)}. Keep this page: it updates as we go, and we'll email you too.`
    : `${a.domain} · started ${formatDate(a.createdAt)}. Finish it to put it in front of a reviewer.`

  return (
    <>
      <Header eyebrow={`Appeal ${a.id}`} title={title} lead={lead} />
      <section className="wrap" style={{ paddingBottom: 96, display: 'flex', flexWrap: 'wrap', gap: 48, alignItems: 'flex-start' }}>
        <div className="card" style={{ flex: '2 1 520px', minWidth: 0, padding: 32 }}>
          <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            <Step state={a.verify.verifiedAt ? 'done' : 'now'} title="Ownership checked" text={a.verify.verifiedAt ? `The ${a.verify.method === 'dns' ? 'DNS record' : 'file'} on ${a.domain} matched.` : 'Waiting for the DNS record or file.'} />
            <Step
              state={sent ? 'done' : a.verify.verifiedAt ? 'now' : 'todo'}
              title="Appeal sent"
              text={sent ? `${formatDate(a.submittedAt)} · We emailed a copy to ${a.email}.` : <a href={`/appeal?id=${a.id}&token=${token}`}>Finish your appeal</a>}
            />
            <Step state={decided ? 'done' : sent ? 'now' : 'todo'} title="A person is reviewing it" text={`Usually within ${REVIEW_DAYS} days. The public list shows "Appeal under review".`} />
            <Step
              state={decided ? 'done' : 'todo'}
              title={a.status === 'lifted' ? 'Unblocked' : a.status === 'kept' ? 'Kept blocked' : 'Decision'}
              text={
                decided ? (
                  <>
                    {formatDate(a.decidedAt)} · {a.decision}
                    {a.status === 'lifted' ? ' People’s Pontra apps stop blocking the website within a few hours.' : ' Once you’ve changed this, you can appeal again.'}
                  </>
                ) : (
                  "Lifted, or kept with a reason. If it's lifted, people's Pontra apps stop blocking the website within a few hours."
                )
              }
              last
            />
          </ol>
        </div>
        <div style={{ flex: '1 1 300px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {a.message && (
            <div className="dash" style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: '#7f8a87' }}>What you told us</span>
              <span style={{ fontSize: 15, lineHeight: 1.6, color: '#c9cfcd', whiteSpace: 'pre-wrap' }}>{a.message}</span>
            </div>
          )}
          {a.status === 'kept' && <a href={`/appeal?domain=${a.domain}`} style={{ fontSize: 14, fontWeight: 600, padding: '0 4px' }}>Appeal again</a>}
          <a href="/blocked" style={{ fontSize: 14, fontWeight: 600, padding: '0 4px' }}>See the public list</a>
        </div>
      </section>
    </>
  )
}
