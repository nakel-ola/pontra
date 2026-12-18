import type { Metadata } from 'next'

import { ReportDesign } from '@/components/pages/Report'

export const metadata: Metadata = { title: 'Report a website', description: 'Tell us about a website that misused Pontra. A person reads every report.' }

export default function Report() {
  return <ReportDesign />
}
