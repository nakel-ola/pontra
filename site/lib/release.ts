import release from './release.json'

/**
 * The latest desktop app release. scripts/release-updates.mjs rewrites
 * release.json; a download that's null shows as "Coming soon".
 */
export type Release = {
  version: string
  date: string | null
  notes: string | null
  downloads: { mac: string | null; windows: string | null; appImage: string | null; deb: string | null; rpm: string | null }
}

export const RELEASE = release as Release
