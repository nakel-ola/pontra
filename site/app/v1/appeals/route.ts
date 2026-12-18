import { body, handle, json } from '@/lib/server/http'
import { startAppeal } from '@/lib/server/service'
import { clientIp } from '@/lib/server/util'

/** Step 1 of an appeal: which website. Returns the appeal's secret and the value to publish. */
export const POST = handle(async (req) => json(await startAppeal(await body(req), clientIp(req)), 201))
