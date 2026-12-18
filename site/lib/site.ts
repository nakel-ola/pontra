/** Where the source code lives. Until the repo is public, the footer hides the link. */
export const SOURCE: string | undefined = process.env.NEXT_PUBLIC_SOURCE_URL || undefined

/** Where questions about privacy and safety go. */
export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL || 'safety@pontra.dev'

/** How long we promise to take to look at a report or an appeal. */
export const REVIEW_DAYS = 5

export function formatDate(ms: number | null | undefined) {
  if (!ms) return ''
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}
