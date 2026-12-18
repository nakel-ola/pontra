import { body, handle, json, requireReviewer } from '@/lib/server/http'
import { reviewAppeals } from '@/lib/server/service'

export const dynamic = 'force-dynamic'

export const GET = handle(async (req) => {
  requireReviewer(req)
  return json(await reviewAppeals(new URL(req.url).searchParams.get('status') ?? 'review'))
})
