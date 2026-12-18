import type { Metadata } from 'next'

import { BlockedDesign } from '@/components/pages/Blocked'

export const metadata: Metadata = { title: 'Why websites get blocked', description: 'How Pontra keeps websites from misusing your AI, and how blocks and appeals work.' }

export default function Safety() {
  return <BlockedDesign />
}
