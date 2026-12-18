import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'

export const now = () => Date.now()

export const randomHex = (bytes: number) => randomBytes(bytes).toString('hex')

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

/** Compares two secrets without leaking how much of them matched. */
export function sameSecret(a: string, b: string) {
  return timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)))
}

/**
 * "https://App.Example.com:443/page" → "app.example.com". Only real, public
 * looking domains pass: letters, digits, dashes and dots, with at least one dot.
 */
export function normalizeDomain(input: unknown): string | null {
  if (typeof input !== 'string') return null
  let s = input.trim().toLowerCase()
  const scheme = s.indexOf('://')
  if (scheme >= 0) s = s.slice(scheme + 3)
  s = s.split(/[/?#]/)[0]
  s = s.slice(s.lastIndexOf('@') + 1)
  s = s.split(':')[0].replace(/\.+$/, '')
  if (s.startsWith('www.')) s = s.slice(4)
  const labels = s.split('.')
  const ok =
    s.length > 0 &&
    s.length <= 253 &&
    labels.length > 1 &&
    labels.every((l) => l.length > 0 && l.length <= 63 && !l.startsWith('-') && !l.endsWith('-')) &&
    /^[a-z0-9.-]+$/.test(s) &&
    !/^\d+$/.test(labels[labels.length - 1]) &&
    !isIP(s)
  return ok ? s : null
}

export function validEmail(email: unknown): email is string {
  if (typeof email !== 'string') return false
  const e = email.trim()
  const at = e.indexOf('@')
  return e.length <= 254 && at > 0 && e.slice(at + 1).includes('.') && !/\s/.test(e)
}

export const REASONS = ['impersonation', 'misuse', 'overreach', 'other'] as const
export type Reason = (typeof REASONS)[number]
export const isReason = (r: unknown): r is Reason => REASONS.includes(r as Reason)

export function reasonLabel(reason: string) {
  switch (reason) {
    case 'impersonation':
      return 'Pretending to be someone else'
    case 'misuse':
      return "Misusing people's AI"
    case 'overreach':
      return 'Asking for more than it needs'
    default:
      return 'Breaking the rules another way'
  }
}

/** The sender's address. On Vercel the platform sets these headers itself. */
export function clientIp(req: Request) {
  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded || req.headers.get('x-real-ip') || '127.0.0.1'
}

export function clip(text: unknown, max: number) {
  return typeof text === 'string' ? [...text.trim()].slice(0, max).join('') : ''
}
