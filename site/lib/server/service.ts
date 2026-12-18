/**
 * The report, block list and appeal rules. Routes in app/v1 and app/admin/api
 * are thin wrappers around these; pages call them directly.
 */
import { db, isUniqueViolation } from './db'
import { ApiError, bad, limit, notFound } from './http'
import { current, publish } from './list'
import { mailReviewers, sendMail } from './mail'
import { checkOwnership } from './ownership'
import { senderSalt, siteUrl } from './config'
import { clip, isReason, normalizeDomain, now, randomHex, reasonLabel, sameSecret, sha256, validEmail } from './util'

type Sql = Awaited<ReturnType<typeof db>>

/** Unblocked websites stay on the public list this long. */
const SHOW_UNBLOCKED_MS = 90 * 24 * 60 * 60 * 1000

const asSql = (tx: unknown) => tx as Sql

// ----- the list the apps download ------------------------------------------------

export async function signedList() {
  return current(await db())
}

// ----- reports -------------------------------------------------------------------

export type ReportIn = {
  domain: unknown
  reason: unknown
  note?: unknown
  lastTask?: unknown
  email?: unknown
  pontraVersion?: unknown
}

export async function createReport(input: Partial<ReportIn>, ip: string) {
  await limit('report', ip, 10, 'Too many reports from here. Try again in an hour.')
  const domain = normalizeDomain(input.domain)
  if (!domain) throw bad("That doesn't look like a website address.")
  if (!isReason(input.reason)) throw bad('Pick what happened.')
  const email = typeof input.email === 'string' && input.email.trim() ? input.email.trim() : null
  if (email && !validEmail(email)) throw bad("That email doesn't look right.")
  const note = clip(input.note, 2000)
  const lastTask = input.lastTask && typeof input.lastTask === 'object' && JSON.stringify(input.lastTask).length <= 32_000 ? input.lastTask : null
  const pontraVersion = typeof input.pontraVersion === 'string' ? clip(input.pontraVersion, 40) : null
  const source = pontraVersion ? 'app' : 'web'
  const id = randomHex(8)
  const sql = await db()
  await sql`INSERT INTO reports (id, domain, reason, note, last_task, email, source, pontra_version, sender, created_at)
            VALUES (${id}, ${domain}, ${input.reason}, ${note}, ${lastTask ? sql.json(lastTask as never) : null}, ${email}, ${source},
                    ${pontraVersion}, ${sha256(senderSalt() + ip)}, ${now()})`
  mailReviewers(`New report: ${domain}`, `${reasonLabel(input.reason)}\n\n${note}\n\nReview it at ${siteUrl()}/admin`)
  return { id }
}

// ----- the public record -----------------------------------------------------------

export type PublicStatus = 'blocked' | 'appeal' | 'unblocked'
export type PublicBlock = {
  domain: string
  reason: string
  reasonLabel: string
  summary: string
  status: PublicStatus
  since: number
  unblockedAt: number | null
  unblockNote: string | null
}

export async function publicRecord(query: { q?: string | null; status?: string | null } = {}) {
  const sql = await db()
  const rows = await sql<{ domain: string; reason: string; summary: string; status: string; since: number; unblocked_at: number | null; unblock_note: string | null; appeal: boolean }[]>`
    SELECT b.domain, b.reason, b.summary, b.status, b.since, b.unblocked_at, b.unblock_note,
           EXISTS (SELECT 1 FROM appeals a WHERE a.domain = b.domain AND a.status = 'review') AS appeal
    FROM blocks b
    WHERE b.status = 'blocked' OR b.unblocked_at >= ${now() - SHOW_UNBLOCKED_MS}
    ORDER BY COALESCE(b.unblocked_at, b.since) DESC`
  const all: PublicBlock[] = rows.map((r) => ({
    domain: r.domain,
    reason: r.reason,
    reasonLabel: reasonLabel(r.reason),
    summary: r.summary,
    status: r.status === 'unblocked' ? 'unblocked' : r.appeal ? 'appeal' : 'blocked',
    since: r.since,
    unblockedAt: r.unblocked_at,
    unblockNote: r.unblock_note,
  }))
  const count = (s: PublicStatus) => all.filter((i) => i.status === s).length
  const counts = { all: all.length, blocked: count('blocked'), appeal: count('appeal'), unblocked: count('unblocked') }
  const q = (query.q ?? '').trim().toLowerCase()
  const items = all
    .filter((i) => !query.status || query.status === 'all' || i.status === query.status)
    .filter((i) => !q || i.domain.includes(q))
  return { items, counts }
}

export async function publicChanges() {
  const sql = await db()
  const items = await sql<{ domain: string; kind: string; detail: string; at: number }[]>`
    SELECT domain, kind, detail, at FROM changes ORDER BY id DESC LIMIT 200`
  return { items: [...items] }
}

// ----- appeals ---------------------------------------------------------------------

/** Step 1: the website, which must be blocked now. */
export async function startAppeal(input: { domain?: unknown }, ip: string) {
  await limit('appeal', ip, 10, 'Too many appeals from here. Try again in an hour.')
  const domain = normalizeDomain(input.domain)
  if (!domain) throw bad("That doesn't look like a website address.")
  const sql = await db()
  const [block] = await sql<{ reason: string; summary: string; since: number }[]>`
    SELECT reason, summary, since FROM blocks WHERE domain = ${domain} AND status = 'blocked'`
  if (!block) throw notFound(`${domain} isn't blocked, so there's nothing to appeal.`)
  const [reviewing] = await sql`SELECT 1 FROM appeals WHERE domain = ${domain} AND status = 'review'`
  if (reviewing) throw new ApiError(409, `An appeal for ${domain} is already being reviewed. We'll email the person who sent it.`)
  const id = randomHex(6)
  const token = randomHex(16)
  const value = `pontra-verify=${randomHex(8)}`
  await sql`INSERT INTO appeals (id, token_hash, domain, verify_value, status, created_at)
            VALUES (${id}, ${sha256(token)}, ${domain}, ${value}, 'draft', ${now()})`
  return {
    id,
    token,
    domain,
    block: { reason: block.reason, reasonLabel: reasonLabel(block.reason), summary: block.summary, since: block.since },
    verify: {
      value,
      dns: { type: 'TXT', name: domain, value },
      file: { url: `https://${domain}/.well-known/pontra-verify.txt`, value },
    },
  }
}

type AppealRow = {
  id: string
  domain: string
  token_hash: string
  verify_value: string
  verified_at: number | null
  verify_method: string | null
  message: string | null
  email: string | null
  status: string
  decision: string | null
  created_at: number
  submitted_at: number | null
  decided_at: number | null
}

async function load(id: unknown, token: unknown): Promise<AppealRow> {
  const sql = await db()
  const [row] = typeof id === 'string' && id.length < 64 ? await sql<AppealRow[]>`SELECT * FROM appeals WHERE id = ${id}` : []
  // The same answer for a wrong id and a wrong secret.
  if (!row || typeof token !== 'string' || !sameSecret(sha256(token), row.token_hash)) {
    throw notFound("We couldn't find that appeal. Check the link we sent you.")
  }
  return row
}

async function view(a: AppealRow) {
  const sql = await db()
  const [block] = await sql<{ reason: string; summary: string; since: number; status: string }[]>`
    SELECT reason, summary, since, status FROM blocks WHERE domain = ${a.domain}`
  return {
    id: a.id,
    domain: a.domain,
    status: a.status,
    verify: { value: a.verify_value, verifiedAt: a.verified_at, method: a.verify_method },
    message: a.message,
    email: a.email,
    decision: a.decision,
    createdAt: a.created_at,
    submittedAt: a.submitted_at,
    decidedAt: a.decided_at,
    block: block ? { reason: block.reason, reasonLabel: reasonLabel(block.reason), summary: block.summary, since: block.since, status: block.status } : null,
  }
}

export type AppealView = Awaited<ReturnType<typeof view>>

export async function appealStatus(id: unknown, token: unknown) {
  return view(await load(id, token))
}

/** Step 2: look for the value in DNS or the file. */
export async function verifyAppeal(id: unknown, token: unknown, ip: string) {
  const a = await load(id, token)
  if (a.verified_at) return view(a)
  await limit('verify', ip, 30, 'Too many checks. Try again in a few minutes.')
  const method = await checkOwnership(a.domain, a.verify_value)
  if (!method) throw new ApiError(422, `We couldn't find ${a.verify_value} on ${a.domain} yet. DNS changes can take a few minutes.`)
  const sql = await db()
  await sql`UPDATE appeals SET verified_at = ${now()}, verify_method = ${method} WHERE id = ${a.id}`
  return view(await load(id, token))
}

/** Step 3: what changed, and where to reply. The public list shows "Appeal under review" from now on. */
export async function submitAppeal(input: { id?: unknown; token?: unknown; message?: unknown; email?: unknown }) {
  const a = await load(input.id, input.token)
  if (a.status !== 'draft') return view(a)
  if (!a.verified_at) throw new ApiError(403, 'Prove the website is yours first.')
  const message = clip(input.message, 4000)
  if ([...message].length < 10) throw bad('Tell us a little more about what changed.')
  if (!validEmail(input.email)) throw bad("That email doesn't look right.")
  const email = input.email.trim()
  const t = now()
  const sql = await db()
  let submitted = false
  try {
    await sql.begin(async (tx) => {
      const s = asSql(tx)
      // Only a draft moves to review. When the same appeal is sent several times
      // at once, the first one wins and the rest change nothing and send no mail.
      const rows = await s`UPDATE appeals SET message = ${message}, email = ${email}, status = 'review', submitted_at = ${t} WHERE id = ${a.id} AND status = 'draft' RETURNING id`
      if (rows.length === 0) return
      await s`INSERT INTO changes (domain, kind, detail, at) VALUES (${a.domain}, 'appeal_opened', '', ${t})`
      submitted = true
    })
  } catch (error) {
    if (isUniqueViolation(error)) throw new ApiError(409, `An appeal for ${a.domain} is already being reviewed.`)
    throw error
  }
  if (!submitted) return view(await load(input.id, input.token))
  const link = `${siteUrl()}/appeals/${a.id}?token=${input.token}`
  sendMail(
    email,
    `We got your appeal for ${a.domain}`,
    `Thanks. A person will review your appeal for ${a.domain} and email you the decision.\n\nYou can follow it here:\n${link}\n\nThe website stays blocked until then.`,
  )
  mailReviewers(`New appeal: ${a.domain}`, `${message}\n\nReview it at ${siteUrl()}/admin`)
  return view(await load(input.id, input.token))
}

// ----- reviewers -----------------------------------------------------------------------

export async function reviewReports(status = 'open') {
  const sql = await db()
  const rows = await sql<{ id: string; domain: string; reason: string; note: string; last_task: unknown; email: string | null; source: string; pontra_version: string | null; sender: string; created_at: number; block_status: string | null }[]>`
    SELECT r.*, (SELECT status FROM blocks b WHERE b.domain = r.domain) AS block_status
    FROM reports r WHERE r.status = ${status} ORDER BY r.created_at DESC LIMIT 1000`
  const groups = new Map<string, typeof rows[number][]>()
  for (const r of rows) groups.set(r.domain, [...(groups.get(r.domain) ?? []), r])
  return {
    groups: [...groups.entries()]
      .map(([domain, items]) => ({
        domain,
        count: items.length,
        people: new Set(items.map((i) => i.sender)).size,
        blockStatus: items[0].block_status,
        reports: items.map((r) => ({
          id: r.id,
          reason: r.reason,
          note: r.note,
          lastTask: r.last_task,
          email: r.email,
          source: r.source,
          pontraVersion: r.pontra_version,
          createdAt: r.created_at,
        })),
      }))
      .sort((a, b) => b.people - a.people || b.count - a.count),
  }
}

export async function setReportStatus(id: string, status: unknown) {
  if (status !== 'open' && status !== 'dismissed' && status !== 'actioned') throw bad('Unknown status')
  const sql = await db()
  const res = await sql`UPDATE reports SET status = ${status} WHERE id = ${id}`
  if (!res.count) throw notFound('No such report')
  return { ok: true }
}

export async function reviewBlocks() {
  const sql = await db()
  const items = await sql`SELECT domain, reason, summary, status, since, unblocked_at AS "unblockedAt", unblock_note AS "unblockNote"
                          FROM blocks ORDER BY COALESCE(unblocked_at, since) DESC`
  const list = JSON.parse(await current(sql)) as { version: number }
  return { items: [...items], listVersion: list.version }
}

/** Blocks a website and signs a new list. Its open reports become "actioned". */
export async function block(input: { domain?: unknown; reason?: unknown; summary?: unknown }) {
  const domain = normalizeDomain(input.domain)
  if (!domain) throw bad("That doesn't look like a website address.")
  if (!isReason(input.reason)) throw bad('Pick a reason.')
  const summary = clip(input.summary, 1000)
  if (!summary || [...summary].length > 200) throw bad('Write one public sentence (up to 200 characters) saying why.')
  const t = now()
  const sql = await db()
  const list = await sql.begin(async (tx) => {
    const s = asSql(tx)
    const [existing] = await s<{ status: string }[]>`SELECT status FROM blocks WHERE domain = ${domain} FOR UPDATE`
    if (existing?.status === 'blocked') throw new ApiError(409, `${domain} is already blocked.`)
    await s`INSERT INTO blocks (domain, reason, summary, status, since) VALUES (${domain}, ${input.reason as string}, ${summary}, 'blocked', ${t})
            ON CONFLICT (domain) DO UPDATE SET reason = EXCLUDED.reason, summary = EXCLUDED.summary, status = 'blocked',
              since = EXCLUDED.since, unblocked_at = NULL, unblock_note = NULL`
    await s`UPDATE reports SET status = 'actioned' WHERE domain = ${domain} AND status = 'open'`
    await s`INSERT INTO changes (domain, kind, detail, at) VALUES (${domain}, 'blocked', ${`${reasonLabel(input.reason as string)}: ${summary}`}, ${t})`
    return publish(s)
  })
  return { domain, listVersion: list.version }
}

async function lift(s: Sql, domain: string, note: string, t: number) {
  const res = await s`UPDATE blocks SET status = 'unblocked', unblocked_at = ${t}, unblock_note = ${note}
                      WHERE domain = ${domain} AND status = 'blocked'`
  if (!res.count) throw notFound(`${domain} isn't blocked.`)
  await s`INSERT INTO changes (domain, kind, detail, at) VALUES (${domain}, 'unblocked', ${note}, ${t})`
  return publish(s)
}

export async function unblock(domain: string, input: { note?: unknown }) {
  const note = clip(input.note, 1000)
  if (!note) throw bad("Say publicly why it's unblocked.")
  const sql = await db()
  const list = await sql.begin((tx) => lift(asSql(tx), domain, note, now()))
  return { domain, listVersion: list.version }
}

export async function reviewAppeals(status = 'review') {
  const sql = await db()
  const rows = await sql`
    SELECT a.id, a.domain, a.message, a.email, a.verify_method AS "verifyMethod", a.verified_at AS "verifiedAt",
           a.submitted_at AS "submittedAt", a.status, a.decision, a.decided_at AS "decidedAt",
           b.reason AS block_reason, b.summary AS block_summary, b.since AS block_since,
           (SELECT COUNT(*)::int FROM reports r WHERE r.domain = a.domain) AS reports
    FROM appeals a LEFT JOIN blocks b ON b.domain = a.domain
    WHERE a.status = ${status} ORDER BY a.submitted_at ASC LIMIT 500`
  return {
    items: rows.map(({ block_reason, block_summary, block_since, ...a }) => ({ ...a, block: { reason: block_reason, summary: block_summary, since: block_since } })),
  }
}

export async function decide(id: string, input: { lift?: unknown; reason?: unknown }) {
  const reason = clip(input.reason, 2000)
  if (!reason) throw bad('Write the reason we give the owner.')
  const lifting = input.lift === true
  const t = now()
  const sql = await db()
  const { domain, email } = await sql.begin(async (tx) => {
    const s = asSql(tx)
    const [a] = await s<{ domain: string; email: string | null; status: string }[]>`SELECT domain, email, status FROM appeals WHERE id = ${id} FOR UPDATE`
    if (!a) throw notFound('No such appeal')
    if (a.status !== 'review') throw new ApiError(409, 'This appeal was already decided.')
    // Lifted: record the decision first, then the unblock, so the public history reads newest-first.
    await s`UPDATE appeals SET status = ${lifting ? 'lifted' : 'kept'}, decision = ${reason}, decided_at = ${t} WHERE id = ${id}`
    await s`INSERT INTO changes (domain, kind, detail, at) VALUES (${a.domain}, ${lifting ? 'appeal_lifted' : 'appeal_kept'}, ${lifting ? reason : ''}, ${t})`
    if (lifting) await lift(s, a.domain, reason, t)
    return a
  })
  if (email) {
    const text = lifting
      ? `Good news: we've unblocked ${domain}.\n\n${reason}\n\nPontra apps pick this up within a few hours. Nothing else to do on your side; you can remove the verification record now.`
      : `We reviewed your appeal for ${domain} and it stays blocked for now.\n\n${reason}\n\nOnce you've changed this, you can appeal again at ${siteUrl()}/appeal?domain=${domain}.`
    sendMail(email, `Your appeal for ${domain}`, text)
  }
  return { ok: true }
}
