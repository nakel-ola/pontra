import { handle } from '@/lib/server/http'
import { signedList } from '@/lib/server/service'

export const dynamic = 'force-dynamic'

/** The signed list every Pontra app downloads. */
export const GET = handle(async () => {
  return new Response(await signedList(), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=600' },
  })
})
