import type { Metadata } from 'next'

import { BlocklistView } from '@/components/pages/Blocklist'
import { publicChanges, publicRecord } from '@/lib/server/service'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'Blocked websites', description: 'Every website Pontra has blocked, why, and its status. The same signed list the app downloads.' }

export default async function Blocked() {
  const [{ items }, { items: changes }] = await Promise.all([publicRecord(), publicChanges()])
  return <BlocklistView items={items} changes={changes} />
}
