import { after } from 'next/server'
import { CONTACT_EMAIL } from '@/lib/site'

/**
 * Emails go through Resend when RESEND_API_KEY is set; otherwise they're
 * only logged. They're sent after the response, so a slow or failed email
 * never holds up or fails the request.
 */
export function sendMail(to: string, subject: string, text: string) {
  const key = process.env.RESEND_API_KEY
  if (!key) {
    console.info(`email not sent (no RESEND_API_KEY): ${subject}`)
    return
  }
  const from = process.env.PONTRA_MAIL_FROM || 'Pontra <safety@mail.pontra.dev>'
  // mail.pontra.dev only sends; replies go to the address Cloudflare receives.
  const replyTo = process.env.PONTRA_REPLY_TO || CONTACT_EMAIL
  const send = async () => {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], reply_to: replyTo, subject, text }),
      })
      if (!res.ok) console.warn(`email failed: ${res.status}`)
    } catch (error) {
      console.warn(`email failed: ${error}`)
    }
  }
  try {
    after(send)
  } catch {
    // Outside a request (tests, scripts).
    void send()
  }
}

export function mailReviewers(subject: string, text: string) {
  const to = process.env.PONTRA_REVIEWERS_EMAIL
  if (to) sendMail(to, subject, text)
}
