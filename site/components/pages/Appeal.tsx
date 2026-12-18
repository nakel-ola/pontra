'use client'

import { useEffect, useState } from 'react'

import { Arrow, Check, Done, StatusPill } from '@/components/icons'
import { REVIEW_DAYS, formatDate } from '@/lib/site'

type Block = { reasonLabel: string; summary: string; since: number }
type Appeal = { id: string; token: string; domain: string; value: string; block: Block | null; verified: string | null }

async function api<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || 'Something went wrong. Please try again.')
  return json as T
}

const step = (on: boolean) => ({ display: 'flex', gap: 16, opacity: on ? 1 : 0.55 })
const body = { flex: 1, display: 'flex', flexDirection: 'column' as const, gap: 14, minWidth: 0 }
const heading = { fontSize: 18, fontWeight: 700 }

function Num({ n, done }: { n: number; done: boolean }) {
  return done ? <Done /> : <span className="num">{n}</span>
}

function Copy({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="chip"
      style={{ height: 30 }}
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }}
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  )
}

export function AppealForm() {
  const [domain, setDomain] = useState('')
  const [appeal, setAppeal] = useState<Appeal | null>(null)
  const [busy, setBusy] = useState<'' | 'start' | 'check' | 'send'>('')
  const [error, setError] = useState<{ step: number; text: string } | null>(null)

  // Come back to an appeal in progress (?id=&token=), or start from a website (?domain=).
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const id = params.get('id')
    const token = params.get('token')
    if (id && token) {
      fetch(`/v1/appeals/${encodeURIComponent(id)}?token=${encodeURIComponent(token)}`)
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((a) => {
          if (a.status !== 'draft') return location.replace(`/appeals/${a.id}?token=${token}`)
          setDomain(a.domain)
          setAppeal({ id: a.id, token, domain: a.domain, value: a.verify.value, block: a.block, verified: a.verify.method })
        })
        .catch(() => setError({ step: 1, text: "We couldn't find that appeal. Start a new one below." }))
    } else if (params.get('domain')) {
      setDomain(params.get('domain')!)
    }
  }, [])

  async function start(e: React.FormEvent) {
    e.preventDefault()
    setBusy('start')
    setError(null)
    try {
      const a = await api<{ id: string; token: string; domain: string; block: Block; verify: { value: string } }>('/v1/appeals', { domain })
      setAppeal({ id: a.id, token: a.token, domain: a.domain, value: a.verify.value, block: a.block, verified: null })
      setDomain(a.domain)
      // Keep it in the address bar, so a reload doesn't lose the value they published.
      history.replaceState(null, '', `/appeal?id=${a.id}&token=${a.token}`)
    } catch (err) {
      setError({ step: 1, text: (err as Error).message })
    }
    setBusy('')
  }

  async function check() {
    if (!appeal) return
    setBusy('check')
    setError(null)
    try {
      const a = await api<{ verify: { method: string } }>(`/v1/appeals/${appeal.id}/verify`, { token: appeal.token })
      setAppeal({ ...appeal, verified: a.verify.method })
    } catch (err) {
      setError({ step: 2, text: (err as Error).message })
    }
    setBusy('')
  }

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!appeal) return
    const form = new FormData(e.currentTarget)
    setBusy('send')
    setError(null)
    try {
      await api(`/v1/appeals/${appeal.id}/submit`, { token: appeal.token, message: form.get('message'), email: form.get('email') })
      location.assign(`/appeals/${appeal.id}?token=${appeal.token}`)
      return
    } catch (err) {
      setError({ step: 3, text: (err as Error).message })
    }
    setBusy('')
  }

  const verified = Boolean(appeal?.verified)

  return (
    <>
      <section className="wrap" style={{ paddingTop: 72, paddingBottom: 40, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <span className="eyebrow">For website owners</span>
        <h1 style={{ margin: 0, fontSize: 52, lineHeight: 1.05, fontWeight: 800, letterSpacing: '-.04em', maxWidth: 760 }}>Appeal a block</h1>
        <p className="lead" style={{ maxWidth: 640 }}>Tell us what changed. First, prove the website is yours, so nobody can appeal for a site they don't run.</p>
      </section>

      <section className="wrap" style={{ paddingBottom: 96, display: 'flex', flexWrap: 'wrap', gap: 48, alignItems: 'flex-start' }}>
        <div className="card" style={{ flex: '2 1 560px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 32, padding: 32 }}>
          {/* 1. The website */}
          <form onSubmit={start} style={step(true)}>
            <Num n={1} done={Boolean(appeal)} />
            <div style={{ ...body, gap: 12 }}>
              <span style={heading}>Your website</span>
              <div className="field">
                <label htmlFor="site">Website address</label>
                <input id="site" value={domain} onChange={(e) => setDomain(e.target.value)} readOnly={Boolean(appeal)} required placeholder="example.com" autoComplete="url" />
              </div>
              {appeal?.block ? (
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 14, color: '#9aa4a1' }}>
                  <StatusPill status="blocked" /> since {formatDate(appeal.block.since)} · {appeal.block.reasonLabel}
                </span>
              ) : (
                <button type="submit" className="ghost" disabled={busy === 'start'} style={{ height: 40, cursor: 'pointer', background: 'none', fontFamily: 'inherit', alignSelf: 'flex-start' }}>
                  {busy === 'start' ? 'Looking it up…' : 'Continue'}
                </button>
              )}
              {appeal?.block && <span style={{ fontSize: 14, color: '#9aa4a1' }}>Why: {appeal.block.summary}</span>}
              {error?.step === 1 && <p className="err" role="alert">{error.text}</p>}
            </div>
          </form>

          {/* 2. Prove it's yours */}
          <div style={step(Boolean(appeal))} aria-disabled={!appeal}>
            <Num n={2} done={verified} />
            <div style={body}>
              <span style={heading}>Prove it's yours</span>
              {appeal && !verified && (
                <>
                  <span style={{ fontSize: 15, lineHeight: 1.6, color: '#9aa4a1' }}>Do one of these, then click Check. You can remove it once your appeal is decided.</span>
                  <div className="dash" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 8, borderRadius: 14 }}>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>Add a DNS record</span>
                    <span style={{ fontSize: 14, color: '#9aa4a1' }}>A TXT record on <span className="mono">{appeal.domain}</span> with this value:</span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#1a201f', border: '1px solid rgba(255,255,255,.12)', borderRadius: 10, padding: '10px 12px' }}>
                      <span className="mono" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{appeal.value}</span>
                      <Copy text={appeal.value} />
                    </span>
                  </div>
                  <div className="dash" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 8, borderRadius: 14 }}>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>Or upload a file</span>
                    <span style={{ fontSize: 14, color: '#9aa4a1' }}>
                      Put the same value in <span className="mono">https://{appeal.domain}/.well-known/pontra-verify.txt</span>
                    </span>
                  </div>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <button type="button" className="ghost" onClick={check} disabled={busy === 'check'} style={{ height: 40, cursor: 'pointer', background: 'none', fontFamily: 'inherit' }}>
                      {busy === 'check' ? 'Checking…' : 'Check'}
                    </button>
                    {error?.step === 2 ? <p className="err" role="alert">{error.text}</p> : <span style={{ fontSize: 14, color: '#7f8a87' }}>DNS changes can take a few minutes.</span>}
                  </span>
                </>
              )}
              {verified && (
                <span className="chk"><Check /><span>Found it {appeal?.verified === 'dns' ? 'in your DNS' : 'on your website'}. You can remove it once your appeal is decided.</span></span>
              )}
            </div>
          </div>

          {/* 3. What changed */}
          <form onSubmit={send} style={step(verified)}>
            <Num n={3} done={false} />
            <fieldset disabled={!verified || busy === 'send'} style={{ ...body, border: 0, margin: 0, padding: 0 }}>
              <span style={heading}>What changed</span>
              <div className="field">
                <label htmlFor="what">Tell us what you fixed, or why the block is wrong</label>
                <textarea id="what" name="message" rows={4} required minLength={10} maxLength={4000} placeholder="For example: we removed the 'send email on its own' ability. Our app now only asks to read and write notes." />
              </div>
              <div className="field">
                <label htmlFor="mail">Email for our reply</label>
                <input id="mail" name="email" type="email" required placeholder={appeal ? `you@${appeal.domain}` : 'you@example.com'} />
              </div>
              {error?.step === 3 && <p className="err" role="alert">{error.text}</p>}
              <button type="submit" className="pri" style={{ border: 0, cursor: 'pointer', alignSelf: 'flex-start', fontFamily: 'inherit' }}>
                <Arrow />
                {busy === 'send' ? 'Sending…' : 'Send appeal'}
              </button>
            </fieldset>
          </form>
        </div>

        <div style={{ flex: '1 1 300px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="dash" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <span style={{ fontSize: 16, fontWeight: 700 }}>What happens next</span>
            <span className="chk"><Check /><span>The public list shows "Appeal under review" right away.</span></span>
            <span className="chk"><Check /><span>A person reviews it within {REVIEW_DAYS} days. The website stays blocked meanwhile.</span></span>
            <span className="chk"><Check /><span>We email you the decision and the reason. If it's lifted, Pontra apps pick it up within a few hours.</span></span>
            <span className="chk"><Check /><span>Turned down? You can appeal again after you change something.</span></span>
          </div>
          <a href="/blocked" style={{ fontSize: 14, fontWeight: 600, padding: '0 4px' }}>See all blocked websites</a>
        </div>
      </section>
    </>
  )
}
