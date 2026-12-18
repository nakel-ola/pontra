import { sign as edSign, type KeyObject } from 'node:crypto'

import type { db } from './db'
import { getSigningKey } from './config'
import { now } from './util'

export type SignedList = { version: number; domains: string[]; signature: string }

type Sql = Awaited<ReturnType<typeof db>>

/** What the signature covers. Must match `pontra_core::blocklist::signed_bytes`. */
export function signedBytes(version: number, domains: string[]) {
  return Buffer.from(`pontra-blocklist\n${version}\n${domains.map((d) => `${d}\n`).join('')}`)
}

export function signList(key: KeyObject, version: number, domains: string[]): SignedList {
  const signature = edSign(null, signedBytes(version, domains), key).toString('base64')
  return { version, domains, signature }
}

/**
 * Signs the current blocks as a new version and stores it. The version is the
 * time in seconds and always above the last one, so apps never skip it. Call
 * inside a transaction; the lock keeps two reviewers from racing.
 */
export async function publish(tx: Sql): Promise<SignedList> {
  await tx`SELECT pg_advisory_xact_lock(4242)`
  const rows = await tx<{ domain: string }[]>`SELECT domain FROM blocks WHERE status = 'blocked' ORDER BY domain COLLATE "C"`
  const [last] = await tx<{ version: number }[]>`SELECT version FROM list WHERE id = 1`
  const version = Math.max(Math.floor(now() / 1000), (last?.version ?? 0) + 1)
  const list = signList(getSigningKey(), version, rows.map((r) => r.domain))
  const body = JSON.stringify(list)
  await tx`INSERT INTO list (id, version, body) VALUES (1, ${version}, ${body})
           ON CONFLICT (id) DO UPDATE SET version = ${version}, body = ${body}`
  return list
}

/** The stored list as the app downloads it; signs an empty one the first time. */
export async function current(sql: Sql): Promise<string> {
  const [row] = await sql<{ body: string }[]>`SELECT body FROM list WHERE id = 1`
  if (row) return row.body
  return JSON.stringify(await sql.begin((tx) => publish(tx as unknown as Sql)))
}
