import { handle, json } from '@/lib/server/http'
import { appealStatus } from '@/lib/server/service'

type Ctx = { params: Promise<{ id: string }> }

export const GET = handle(async (req, { params }: Ctx) => {
  const { id } = await params
  return json(await appealStatus(id, new URL(req.url).searchParams.get('token')))
})
