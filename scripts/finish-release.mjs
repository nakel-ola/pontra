#!/usr/bin/env node
// Once the Mac, Windows and Linux installers are all on the GitHub release,
// writes what pontra.dev serves:
//   site/public/updates/<system>-<chip>.json   where installed apps look for updates
//   site/lib/release.json                       the version and links on /download
// Commit and push them; the site deploys and apps update from there.
//
//   node scripts/finish-release.mjs [--notes "What changed"]     # pnpm release:finish
//
// Downloads use github.com/<repo>/releases, so the release must be published
// and the repo public before other people can download.

import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined }
const version = JSON.parse(readFileSync(join(root, 'crates/pontra-app/tauri.conf.json'), 'utf8')).version
const tag = `v${version}`
const gh = (...args) => execFileSync('gh', args, { cwd: root, encoding: 'utf8' })

const repo = JSON.parse(gh('repo', 'view', '--json', 'nameWithOwner')).nameWithOwner
const assets = JSON.parse(gh('release', 'view', tag, '--json', 'assets')).assets.map((a) => a.name)
const base = `https://github.com/${repo}/releases/download/${tag}`
const find = (pattern, what) => {
  const name = assets.find((a) => pattern.test(a))
  if (!name) throw new Error(`The ${tag} release has no ${what} yet.`)
  return name
}
const signature = (name) => gh('release', 'download', tag, '--pattern', `${name}.sig`, '--output', '-').trim()

// What each installed app asks for → the signed file it updates itself from.
const macUpdate = find(/_universal\.app\.tar\.gz$/, 'Mac update')
const updates = {
  'darwin-aarch64': macUpdate,
  'darwin-x86_64': macUpdate,
  'windows-x86_64': find(/_x64-setup\.exe$/, 'Windows installer'),
  'linux-x86_64': find(/_amd64\.AppImage$/, 'Linux AppImage'),
}
const notes = arg('notes') ?? ''
const pubDate = new Date().toISOString()
const dir = join(root, 'site/public/updates')
mkdirSync(dir, { recursive: true })
for (const [platform, name] of Object.entries(updates)) {
  const manifest = { version, notes, pub_date: pubDate, url: `${base}/${name}`, signature: signature(name) }
  writeFileSync(join(dir, `${platform}.json`), JSON.stringify(manifest, null, 2) + '\n')
}

// Linux has three kinds of install. The updater looks for
// `linux-x86_64-<kind>` first, then `linux-x86_64`, so each one updates from
// its own kind of file: .deb and .rpm installs with dpkg or rpm (it asks for
// the person's password), AppImages by replacing the file.
const linux = { appimage: updates['linux-x86_64'] }
for (const [kind, pattern] of [['deb', /_amd64\.deb$/], ['rpm', /\.x86_64\.rpm$/]]) {
  const name = assets.find((a) => pattern.test(a))
  if (name && assets.includes(`${name}.sig`)) linux[kind] = name
}
const platforms = { 'linux-x86_64': { url: `${base}/${linux.appimage}`, signature: signature(linux.appimage) } }
for (const [kind, name] of Object.entries(linux)) platforms[`linux-x86_64-${kind}`] = { url: `${base}/${name}`, signature: signature(name) }
writeFileSync(join(dir, 'linux-x86_64.json'), JSON.stringify({ version, notes, pub_date: pubDate, platforms }, null, 2) + '\n')

const releasePath = join(root, 'site/lib/release.json')
const release = JSON.parse(readFileSync(releasePath, 'utf8'))
writeFileSync(releasePath, JSON.stringify({
  ...release,
  version,
  date: pubDate.slice(0, 10),
  notes: `https://github.com/${repo}/releases/tag/${tag}`,
  // The download page shows the apt and dnf steps once a release carries them.
  linuxRepos: assets.includes('apt-InRelease') && assets.includes('rpm-repodata-repomd.xml.asc'),
  downloads: {
    mac: `${base}/${find(/_universal\.dmg$/, 'Mac DMG')}`,
    windows: `${base}/${updates['windows-x86_64']}`,
    appImage: `${base}/${updates['linux-x86_64']}`,
    deb: `${base}/${find(/_amd64\.deb$/, '.deb')}`,
    rpm: `${base}/${find(/\.x86_64\.rpm$/, '.rpm')}`,
  },
}, null, 2) + '\n')
console.log(`wrote site/public/updates/*.json and site/lib/release.json for ${tag}. Publish the release, then commit and push.`)
