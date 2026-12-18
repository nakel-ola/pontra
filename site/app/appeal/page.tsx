import type { Metadata } from 'next'

import { AppealForm } from '@/components/pages/Appeal'

export const metadata: Metadata = { title: 'Appeal a block', description: 'Run a website Pontra blocked? Prove it is yours and tell us what changed.' }

export default function Appeal() {
  return <AppealForm />
}
