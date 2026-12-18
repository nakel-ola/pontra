import { body, handle, json, requireReviewer } from '@/lib/server/http'
import { block, reviewBlocks } from '@/lib/server/service'

export const dynamic = 'force-dynamic'

export const GET = handle(async (req) => {
  requireReviewer(req)
  return json(await reviewBlocks())
})

export const POST = handle(async (req) => {
  requireReviewer(req)
  return json(await block(await body(req)))
})
