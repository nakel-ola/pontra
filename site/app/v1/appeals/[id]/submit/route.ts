import { body, handle, json } from '@/lib/server/http'
import { submitAppeal } from '@/lib/server/service'

type Ctx = { params: Promise<{ id: string }> }

/** Step 3: what changed, and the email for our reply. */
export const POST = handle(async (req, { params }: Ctx) => {
  const { id } = await params
  return json(await submitAppeal({ ...(await body(req)), id }))
})
