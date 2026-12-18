import type { Metadata } from 'next'

import { DownloadDesign } from '@/components/pages/Download'
import { RELEASE } from '@/lib/release'

export const metadata: Metadata = { title: 'Download', description: 'Get Pontra for Mac, Windows or Linux. Free.' }

export default function Download() {
  return <DownloadDesign release={RELEASE} />
}
