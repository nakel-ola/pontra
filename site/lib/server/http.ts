import { db } from './db'
import { adminToken } from './config'
import { now, sameSecret, sha256 } from './util'

/** An error the caller sees: a status and one plain sentence. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

export const bad = (message: string) => new ApiError(400, message)
export const notFound = (message: string) => new ApiError(404, message)

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } })
}

type Handler<C> = (req: Request, ctx: C) => Promise<Response>

/** Turns thrown ApiErrors into answers and hides everything else. */
export function handle<C>(fn: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      return await fn(req, ctx)
    } catch (error) {
      if (error instanceof ApiError) return json({ error: error.message }, error.status)
      console.error(error)
      return json({ error: 'Something went wrong on our side. Please try again.' }, 500)
    }
  }
}

/** The JSON body, at most 64 KB. */
export async function body<T = Record<string, unknown>>(req: Request): Promise<Partial<T>> {
  const text = await req.text()
  if (text.length > 64 * 1024) throw new ApiError(413, 'That is too long.')
  try {
    const value = JSON.parse(text || '{}')
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error()
    return value
  } catch {
    throw bad('Send JSON.')
  }
}

/** At most `max` requests per hour from one address, per kind of request. */
export async function limit(kind: string, ip: string, max: number, message: string) {
  const sql = await db()
  const key = `${kind}:${sha256(ip)}`
  const t = now()
  const hourAgo = t - 3_600_000
  const [row] = await sql<{ count: number }[]>`
    INSERT INTO limits (key, window_start, count) VALUES (${key}, ${t}, 1)
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN limits.window_start < ${hourAgo} THEN 1 ELSE limits.count + 1 END,
      window_start = CASE WHEN limits.window_start < ${hourAgo} THEN ${t} ELSE limits.window_start END
    RETURNING count`
  if (Math.random() < 0.01) await sql`DELETE FROM limits WHERE window_start < ${hourAgo}`
  if (row.count > max) throw new ApiError(429, message)
}

/** Reviewer calls need `Authorization: Bearer <PONTRA_ADMIN_TOKEN>`. */
export function requireReviewer(req: Request) {
  const token = adminToken()
  if (!token) throw new ApiError(404, 'Not found')
  const given = req.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
  if (!given || !sameSecret(given, token)) throw new ApiError(401, 'Wrong admin token.')
}
