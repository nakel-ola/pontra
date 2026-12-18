import { createPrivateKey, verify } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

process.env.DATABASE_URL ??= 'postgres://localhost/pontra_site_test'
process.env.PONTRA_ADMIN_TOKEN = 'test-admin-token-0123456789abcdef'

import { closeDb, sql } from '@/lib/server/db'
import { publicKeyBytes, setSigningKey } from '@/lib/server/config'
import { signList, signedBytes } from '@/lib/server/list'
import { isPublic, setChecker } from '@/lib/server/ownership'
import { normalizeDomain } from '@/lib/server/util'

import * as blocklistRoute from '@/app/v1/blocklist/route'
import * as reportsRoute from '@/app/v1/reports/route'
import * as blockedRoute from '@/app/v1/blocked/route'
import * as changesRoute from '@/app/v1/changes/route'
import * as appealsRoute from '@/app/v1/appeals/route'
import * as appealRoute from '@/app/v1/appeals/[id]/route'
import * as verifyRoute from '@/app/v1/appeals/[id]/verify/route'
import * as submitRoute from '@/app/v1/appeals/[id]/submit/route'
import * as adminReports from '@/app/admin/api/reports/route'
import * as adminBlocks from '@/app/admin/api/blocks/route'
import * as adminAppeals from '@/app/admin/api/appeals/route'
import * as adminDecide from '@/app/admin/api/appeals/[id]/decide/route'
import * as adminPage from '@/app/admin/route'

const TOKEN = process.env.PONTRA_ADMIN_TOKEN
const seed = (byte: number) => createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.alloc(32, byte)]), format: 'der', type: 'pkcs8' })
const KEY = seed(9)

let ip = 1
type Route = (req: Request, ctx: never) => Promise<Response>

async function call(route: Route, path: string, opts: { body?: unknown; admin?: boolean; params?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { 'x-forwarded-for': `203.0.113.${ip}` }
  if (opts.admin) headers.authorization = `Bearer ${TOKEN}`
  if (opts.body !== undefined) headers['content-type'] = 'application/json'
  const req = new Request(`https://pontra.dev${path}`, { method: opts.body !== undefined ? 'POST' : 'GET', headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined })
  const res = await route(req, { params: Promise.resolve(opts.params ?? {}) } as never)
  const text = await res.text()
  let json: any = null
  try {
    json = JSON.parse(text)
  } catch {}
  return { status: res.status, json, text }
}

/** The list as the app sees it: it must verify with the list's key. */
async function appList() {
  const { status, json } = await call(blocklistRoute.GET as Route, '/v1/blocklist')
  expect(status).toBe(200)
  const ok = verify(null, signedBytes(json.version, json.domains), KEY, Buffer.from(json.signature, 'base64'))
  expect(ok, 'the app would refuse this list').toBe(true)
  return json as { version: number; domains: string[] }
}

beforeAll(async () => {
  setSigningKey(KEY)
})

beforeEach(async () => {
  ip++
  setChecker(async () => 'dns')
  await sql().unsafe('DROP TABLE IF EXISTS reports, blocks, appeals, changes, list, limits CASCADE')
  await closeDb()
})

afterAll(async () => {
  await closeDb()
})

describe('signing', () => {
  it('matches the app (pontra-core shared_signature_vector)', () => {
    expect(publicKeyBytes(KEY).toString('hex')).toBe('fd1724385aa0c75b64fb78cd602fa1d991fdebf76b13c58ed702eac835e9f618')
    expect(signList(KEY, 5, ['a.example', 'b.example']).signature).toBe('qpXZpfTSLD7NyXzLDWJmk8T6uX1agM6aRgm8bGIjb/KTNEoIFjj9YuvF8sXx+kcsnI2QFPgG7u/847zhFBUqCg==')
  })
})

describe('checks', () => {
  it('normalizes domains', () => {
    expect(normalizeDomain('https://App.Example.com:443/x?y')).toBe('app.example.com')
    expect(normalizeDomain('www.example.com')).toBe('example.com')
    expect(normalizeDomain('example.com.')).toBe('example.com')
    expect(normalizeDomain('user@evil.com/x')).toBe('evil.com')
    for (const bad of ['localhost', '10.0.0.1', 'exa mple.com', '-bad.com', 42]) expect(normalizeDomain(bad)).toBeNull()
  })

  it('refuses private addresses', () => {
    for (const a of ['10.0.0.1', '127.0.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', '::ffff:127.0.0.1', 'nonsense']) expect(isPublic(a), a).toBe(false)
    expect(isPublic('1.1.1.1')).toBe(true)
  })

  it('judges IPv6 addresses that carry an IPv4 address by that address', () => {
    const refused = [
      '::ffff:7f00:1', '::ffff:10.0.0.1', '::127.0.0.1', '::a00:1', '::',
      '64:ff9b::10.0.0.1', '64:ff9b::a9fe:a9fe', '64:ff9b::7f00:1', '64:ff9b:1::1',
      '2002:a00:1::', '2002:c0a8:101::1', '2002:7f00:1::1',
      '2001:0:4136:e378:8000:63bf:3fff:fdd2', '2001:db8::1', 'fe80::1', 'fec0::1', 'ff02::1', '100::1',
    ]
    for (const a of refused) expect(isPublic(a), a).toBe(false)
    for (const a of ['64:ff9b::1.1.1.1', '2002:101:101::1', '::ffff:1.1.1.1', '2606:4700:4700::1111', '2a00:1450:4001:80b::200e']) expect(isPublic(a), a).toBe(true)
  })
})

describe('the whole journey', () => {
  it('report → block → appeal → lift', async () => {
    const empty = await appList()
    expect(empty.domains).toEqual([])

    // Two people report the same website, once from the app.
    let r = await call(reportsRoute.POST as Route, '/v1/reports', { body: { domain: 'https://notes-sync.example.com/app', reason: 'overreach', note: 'Wants to send email', lastTask: { prompt: 'hi' }, pontraVersion: '0.1.0' } })
    expect(r.status).toBe(202)
    ip++
    r = await call(reportsRoute.POST as Route, '/v1/reports', { body: { domain: 'notes-sync.example.com', reason: 'overreach' } })
    expect(r.status).toBe(202)

    r = await call(adminReports.GET as Route, '/admin/api/reports', { admin: true })
    expect(r.json.groups[0]).toMatchObject({ domain: 'notes-sync.example.com', count: 2, people: 2 })
    expect(r.json.groups[0].reports[1].lastTask).toEqual({ prompt: 'hi' })

    // A reviewer blocks it: a new signed list goes out.
    r = await call(adminBlocks.POST as Route, '/admin/api/blocks', { admin: true, body: { domain: 'notes-sync.example.com', reason: 'overreach', summary: 'A notes app asking to send email on its own.' } })
    expect(r.status).toBe(200)
    const list = await appList()
    expect(list.domains).toEqual(['notes-sync.example.com'])
    expect(list.version).toBeGreaterThan(empty.version)
    r = await call(adminReports.GET as Route, '/admin/api/reports', { admin: true })
    expect(r.json.groups).toEqual([])

    // Anyone can see it, with the reason, but not who reported it.
    r = await call(blockedRoute.GET as Route, '/v1/blocked')
    expect(r.json.items[0]).toMatchObject({ status: 'blocked', reasonLabel: 'Asking for more than it needs' })
    expect(r.text).not.toContain('Wants to send email')

    // The owner appeals.
    const started = await call(appealsRoute.POST as Route, '/v1/appeals', { body: { domain: 'https://www.notes-sync.example.com' } })
    expect(started.status).toBe(201)
    const { id, token } = started.json
    expect(started.json.verify.value).toMatch(/^pontra-verify=[0-9a-f]{16}$/)

    const submit = { token, message: 'We removed the send-email ability.', email: 'owner@notes-sync.example.com' }
    r = await call(submitRoute.POST as Route, `/v1/appeals/${id}/submit`, { body: submit, params: { id } })
    expect(r.status, 'must prove ownership first').toBe(403)

    r = await call(verifyRoute.POST as Route, `/v1/appeals/${id}/verify`, { body: { token }, params: { id } })
    expect(r.status).toBe(200)
    expect(r.json.verify.method).toBe('dns')

    // Sent several times at once, it opens one appeal and sends one email.
    const mails = vi.spyOn(console, 'info').mockImplementation(() => {})
    const all = await Promise.all(
      [1, 2, 3, 4, 5].map((n) => call(submitRoute.POST as Route, `/v1/appeals/${id}/submit`, { body: { ...submit, email: `owner${n}@notes-sync.example.com` }, params: { id } })),
    )
    for (const one of all) expect(one.json.status).toBe('review')
    expect(mails.mock.calls.filter(([m]) => String(m).includes('We got your appeal')).length).toBe(1)
    mails.mockRestore()
    const opened = await sql()`SELECT count(*)::int AS n FROM changes WHERE domain = 'notes-sync.example.com' AND kind = 'appeal_opened'`
    expect(opened[0].n).toBe(1)

    r = await call(blockedRoute.GET as Route, '/v1/blocked?status=appeal')
    expect(r.json.items.map((i: any) => i.domain)).toEqual(['notes-sync.example.com'])
    expect(r.json.counts.appeal).toBe(1)

    // A second appeal waits for the first.
    r = await call(appealsRoute.POST as Route, '/v1/appeals', { body: { domain: 'notes-sync.example.com' } })
    expect(r.status).toBe(409)

    // The reviewer lifts it.
    r = await call(adminAppeals.GET as Route, '/admin/api/appeals', { admin: true })
    expect(r.json.items[0].reports).toBe(2)
    r = await call(adminDecide.POST as Route, `/admin/api/appeals/${id}/decide`, { admin: true, body: { lift: true, reason: 'The extra ability is gone.' }, params: { id } })
    expect(r.status).toBe(200)

    expect((await appList()).domains).toEqual([])
    r = await call(appealRoute.GET as Route, `/v1/appeals/${id}?token=${token}`, { params: { id } })
    expect(r.json).toMatchObject({ status: 'lifted', decision: 'The extra ability is gone.' })
    r = await call(blockedRoute.GET as Route, '/v1/blocked')
    expect(r.json.items[0].status).toBe('unblocked')

    r = await call(changesRoute.GET as Route, '/v1/changes')
    expect(r.json.items.map((c: any) => c.kind)).toEqual(['unblocked', 'appeal_lifted', 'appeal_opened', 'blocked'])
  })
})

describe('guards', () => {
  it('only blocked websites can be appealed, and ownership must be found', async () => {
    let r = await call(appealsRoute.POST as Route, '/v1/appeals', { body: { domain: 'fine.example.com' } })
    expect(r.status).toBe(404)

    await call(adminBlocks.POST as Route, '/admin/api/blocks', { admin: true, body: { domain: 'bad.example.com', reason: 'misuse', summary: 'Ran tasks nobody asked for.' } })
    const started = await call(appealsRoute.POST as Route, '/v1/appeals', { body: { domain: 'bad.example.com' } })
    const { id, token } = started.json

    setChecker(async () => null)
    r = await call(verifyRoute.POST as Route, `/v1/appeals/${id}/verify`, { body: { token }, params: { id } })
    expect(r.status).toBe(422)
    expect(r.json.error).toContain("couldn't find")

    // A wrong secret looks the same as a wrong id.
    const wrong = await call(appealRoute.GET as Route, `/v1/appeals/${id}?token=nope`, { params: { id } })
    const missing = await call(appealRoute.GET as Route, `/v1/appeals/nope?token=${token}`, { params: { id: 'nope' } })
    expect(wrong.status).toBe(404)
    expect(wrong.json).toEqual(missing.json)
  })

  it('reviewer calls need the token', async () => {
    let r = await call(adminReports.GET as Route, '/admin/api/reports')
    expect(r.status).toBe(401)
    r = await call(adminBlocks.POST as Route, '/admin/api/blocks', { body: { domain: 'x.example.com', reason: 'misuse', summary: 'x' } })
    expect(r.status).toBe(401)
    expect((await appList()).domains).toEqual([])

    const saved = process.env.PONTRA_ADMIN_TOKEN
    delete process.env.PONTRA_ADMIN_TOKEN
    r = await call(adminReports.GET as Route, '/admin/api/reports', { admin: true })
    expect(r.status).toBe(404)
    expect((await adminPage.GET()).status).toBe(404)
    process.env.PONTRA_ADMIN_TOKEN = saved
    expect((await adminPage.GET()).headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
  })

  it('checks reports and limits senders', async () => {
    for (const body of [
      { domain: 'localhost', reason: 'misuse' },
      { domain: 'ok.example.com', reason: 'dunno' },
      { domain: 'ok.example.com', reason: 'misuse', email: 'nope' },
    ]) {
      expect((await call(reportsRoute.POST as Route, '/v1/reports', { body })).status).toBe(400)
    }
    expect((await call(reportsRoute.POST as Route, '/v1/reports', { body: [] })).status).toBe(400)
    let last = 0
    for (let i = 0; i < 11; i++) last = (await call(reportsRoute.POST as Route, '/v1/reports', { body: { domain: 'ok.example.com', reason: 'misuse' } })).status
    expect(last).toBe(429)
  })
})
