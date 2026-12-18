import type { Metadata, Viewport } from 'next'
import { Inter, JetBrains_Mono } from 'next/font/google'

import { Footer } from '@/components/Footer'
import { Header } from '@/components/Header'
import './styles.css'

const inter = Inter({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800'], variable: '--font-inter' })
const mono = JetBrains_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-mono' })

export const metadata: Metadata = {
  metadataBase: new URL(process.env.PONTRA_SITE_URL || 'https://pontra.dev'),
  title: { default: 'Pontra: use your own AI on any website', template: '%s · Pontra' },
  description: 'Pontra is a free desktop app that lets websites use the Claude or ChatGPT plan you already have, with your permission.',
  icons: { icon: '/icon.svg' },
}

export const viewport: Viewport = { themeColor: '#0e1110', colorScheme: 'dark' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`}>
      <body>
        <div className="page">
          <Header />
          <main id="top">{children}</main>
          <Footer />
        </div>
      </body>
    </html>
  )
}
