import { body, handle, json } from '@/lib/server/http'
import { verifyAppeal } from '@/lib/server/service'
import { clientIp } from '@/lib/server/util'

type Ctx = { params: Promise<{ id: string }> }

/** Step 2: look for the DNS record or file. */
export const POST = handle(async (req, { params }: Ctx) => {
  const { id } = await params
  const { token } = await body<{ token: string }>(req)
  return json(await verifyAppeal(id, token, clientIp(req)))
})
