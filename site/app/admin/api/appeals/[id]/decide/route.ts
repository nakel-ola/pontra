import { body, handle, json, requireReviewer } from '@/lib/server/http'
import { decide } from '@/lib/server/service'

type Ctx = { params: Promise<{ id: string }> }

export const POST = handle(async (req, { params }: Ctx) => {
  requireReviewer(req)
  const { id } = await params
  return json(await decide(id, await body(req)))
})
