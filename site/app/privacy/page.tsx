import type { Metadata } from 'next'

import { PrivacyDesign } from '@/components/pages/Privacy'

export const metadata: Metadata = { title: 'Privacy', description: 'What Pontra keeps on your computer, and the little it sends us.' }

export default function Privacy() {
  return <PrivacyDesign />
}
