import { handle, json } from '@/lib/server/http'
import { publicChanges } from '@/lib/server/service'

export const dynamic = 'force-dynamic'

/** The public history: every block, unblock and appeal decision. */
export const GET = handle(async () => json(await publicChanges(), 200, { 'Cache-Control': 'public, max-age=30, s-maxage=60' }))
