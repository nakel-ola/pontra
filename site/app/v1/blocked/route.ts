import { handle, json } from '@/lib/server/http'
import { publicRecord } from '@/lib/server/service'

export const dynamic = 'force-dynamic'

/** Every blocked website, why, and its status. ?q=search&status=all|blocked|appeal|unblocked */
export const GET = handle(async (req) => {
  const url = new URL(req.url)
  const record = await publicRecord({ q: url.searchParams.get('q'), status: url.searchParams.get('status') })
  return json(record, 200, { 'Cache-Control': 'public, max-age=30, s-maxage=60' })
})
