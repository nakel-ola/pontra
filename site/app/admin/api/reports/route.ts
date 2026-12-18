import { body, handle, json, requireReviewer } from '@/lib/server/http'
import { reviewReports } from '@/lib/server/service'

export const dynamic = 'force-dynamic'

export const GET = handle(async (req) => {
  requireReviewer(req)
  return json(await reviewReports(new URL(req.url).searchParams.get('status') ?? 'open'))
})
