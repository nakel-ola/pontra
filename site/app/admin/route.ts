import { ADMIN_PAGE } from '@/lib/server/admin-page'
import { adminToken } from '@/lib/server/config'

export const dynamic = 'force-dynamic'

export function GET() {
  if (!adminToken()) return new Response('Not found', { status: 404 })
  return new Response(ADMIN_PAGE, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
      'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
    },
  })
}
