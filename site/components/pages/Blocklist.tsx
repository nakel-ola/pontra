'use client'

import { useMemo, useState } from 'react'

import { Arrow, Check, StatusPill } from '@/components/icons'
import { formatDate } from '@/lib/site'
import type { PublicBlock, PublicStatus } from '@/lib/server/service'

type Change = { domain: string; kind: string; detail: string; at: number }
type Filter = 'all' | PublicStatus

const FILTERS: [Filter, string][] = [
  ['all', 'All'],
  ['blocked', 'Blocked'],
  ['appeal', 'Under appeal'],
  ['unblocked', 'Unblocked'],
]

const KIND: Record<string, string> = {
  blocked: 'Blocked',
  unblocked: 'Unblocked',
  appeal_opened: 'Appeal opened',
  appeal_kept: 'Appeal turned down',
  appeal_lifted: 'Appeal accepted',
}

export function BlocklistView({ items, changes }: { items: PublicBlock[]; changes: Change[] }) {
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: items.length, blocked: 0, appeal: 0, unblocked: 0 }
    for (const i of items) c[i.status]++
    return c
  }, [items])
  const query = q.trim().toLowerCase()
  const shown = items.filter((i) => (filter === 'all' || i.status === filter) && (!query || i.domain.includes(query)))

  return (
    <>
      <section className="wrap" style={{ paddingTop: 72, paddingBottom: 40, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <span className="eyebrow">Safety</span>
        <h1 style={{ margin: 0, fontSize: 52, lineHeight: 1.05, fontWeight: 800, letterSpacing: '-.04em', maxWidth: 760 }}>Blocked websites</h1>
        <p className="lead" style={{ maxWidth: 640 }}>Every website Pontra has blocked, and why. This is the same list the app downloads, so anyone can check it.</p>
      </section>

      <section className="wrap" style={{ paddingBottom: 40, display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
        <label htmlFor="q" className="sr">Search websites</label>
        <input
          id="q"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search a website address"
          style={{ flex: '1 1 320px', maxWidth: 420, height: 44, boxSizing: 'border-box', font: 'inherit', fontSize: 15, color: '#f2f4f3', background: '#1a201f', border: '1px solid rgba(255,255,255,0.21)', borderRadius: 22, padding: '0 18px' }}
        />
        <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} role="group" aria-label="Show">
          {FILTERS.map(([key, label]) => (
            <button key={key} type="button" className={`chip${filter === key ? ' on' : ''}`} aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {label} · {counts[key]}
            </button>
          ))}
        </span>
        <a href="/v1/blocklist" style={{ marginLeft: 'auto', fontSize: 14, fontWeight: 600 }}>Download the list (JSON)</a>
      </section>

      <section className="wrap" style={{ paddingBottom: 32, overflowX: 'auto' }}>
        <table className="bl" style={{ minWidth: 760 }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: '26%' }}>Website</th>
              <th scope="col" style={{ width: '44%' }}>Why</th>
              <th scope="col" style={{ width: '14%' }}>Since</th>
              <th scope="col" style={{ width: '16%' }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((i) => (
              <tr key={i.domain}>
                <td><span className="mono" style={{ color: '#f2f4f3', fontSize: 14 }}>{i.domain}</span></td>
                <td>
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <span style={{ fontWeight: 600, color: '#f2f4f3' }}>{i.reasonLabel}</span>
                    <span style={{ fontSize: 13.5, color: '#9aa4a1' }}>{i.status === 'unblocked' && i.unblockNote ? `Unblocked: ${i.unblockNote}` : i.summary}</span>
                  </span>
                </td>
                <td><span style={{ whiteSpace: 'nowrap' }}>{formatDate(i.since)}</span></td>
                <td><StatusPill status={i.status} /></td>
              </tr>
            ))}
            {!shown.length && (
              <tr>
                <td style={{ color: '#7f8a87' }}>{items.length ? 'No websites match.' : 'No websites are blocked right now.'}</td>
                <td />
                <td />
                <td />
              </tr>
            )}
          </tbody>
        </table>
        <p style={{ margin: '14px 0 0', fontSize: 13, color: '#7f8a87' }}>Unblocked websites stay listed for 90 days, so people can see what changed.</p>
      </section>

      <section className="wrap" style={{ paddingTop: 32, paddingBottom: 48, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20 }}>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <span style={{ fontSize: 17, fontWeight: 700 }}>How you can check this list</span>
          <span className="chk"><Check /><span>It's signed with Pontra's key, and the app refuses a list that isn't.</span></span>
          <span className="chk"><Check /><span>Every change is public, with the date and the reason.</span></span>
          <span className="chk"><Check /><span>Pontra is open source: anyone can read the code that checks the list.</span></span>
        </div>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <span style={{ fontSize: 17, fontWeight: 700 }}>Run one of these websites?</span>
          <span style={{ fontSize: 15, lineHeight: 1.6, color: '#9aa4a1' }}>If you fixed the problem, or think we got it wrong, ask us to look again. A person reviews every appeal.</span>
          <a className="pri" href="/appeal" style={{ alignSelf: 'flex-start', marginTop: 6 }}><Arrow />Appeal a block</a>
        </div>
      </section>

      {changes.length > 0 && (
        <section className="wrap" style={{ paddingBottom: 96, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <h2 className="h2" style={{ fontSize: 26 }}>Recent changes</h2>
          <ol style={{ listStyle: 'none', margin: 0, padding: 0, borderTop: '1px solid rgba(255,255,255,.08)' }}>
            {changes.slice(0, 20).map((c, n) => (
              <li key={n} style={{ display: 'flex', gap: 16, flexWrap: 'wrap', padding: '12px 0', borderBottom: '1px solid rgba(255,255,255,.08)', fontSize: 14.5 }}>
                <span style={{ color: '#7f8a87', minWidth: 110 }}>{formatDate(c.at)}</span>
                <span style={{ fontWeight: 600, minWidth: 150 }}>{KIND[c.kind] ?? c.kind}</span>
                <span className="mono" style={{ color: '#f2f4f3' }}>{c.domain}</span>
                {c.detail && <span style={{ color: '#9aa4a1', flex: '1 1 300px' }}>{c.detail}</span>}
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  )
}
