import type { Metadata } from 'next'

import { DocsDesign } from '@/components/pages/Docs'

export const metadata: Metadata = { title: 'Developer docs', description: 'Add Pontra to your website with @pontra/web or @pontra/react.' }

export default function Docs() {
  return <DocsDesign />
}
