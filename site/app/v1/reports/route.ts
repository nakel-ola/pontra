import { body, handle, json } from '@/lib/server/http'
import { createReport, type ReportIn } from '@/lib/server/service'
import { clientIp } from '@/lib/server/util'

/** Reports from the app's "Report this website" and from pontra.dev/report. */
export const POST = handle(async (req) => json(await createReport(await body<ReportIn>(req), clientIp(req)), 202))
