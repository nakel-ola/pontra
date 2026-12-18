import type { Metadata } from 'next'

import { AppealNotFound, AppealStatusView } from '@/components/pages/AppealStatus'
import { ApiError } from '@/lib/server/http'
import { appealStatus } from '@/lib/server/service'

export const dynamic = 'force-dynamic'

// The link holds the appeal's secret: keep it out of search engines and other sites' logs.
export const metadata: Metadata = { title: 'Appeal status', robots: { index: false, follow: false }, referrer: 'no-referrer' }

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ token?: string }> }

export default async function AppealStatus({ params, searchParams }: Props) {
  const [{ id }, { token }] = await Promise.all([params, searchParams])
  try {
    return <AppealStatusView appeal={await appealStatus(id, token)} token={token!} />
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return <AppealNotFound />
    throw error
  }
}
