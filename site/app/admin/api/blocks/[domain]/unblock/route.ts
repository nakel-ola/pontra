import { body, handle, json, requireReviewer } from '@/lib/server/http'
import { unblock } from '@/lib/server/service'

type Ctx = { params: Promise<{ domain: string }> }

export const POST = handle(async (req, { params }: Ctx) => {
  requireReviewer(req)
  const { domain } = await params
  return json(await unblock(decodeURIComponent(domain), await body(req)))
})
