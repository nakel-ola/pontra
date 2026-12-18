#!/usr/bin/env node
// After a release build, writes the files Pontra reads to find updates:
//   site/public/updates/<target>-<arch>.json   served by the website at https://pontra.dev/updates/
//   dist/updates/<the signed bundle>          upload it so it's reachable at --base (e.g. a GitHub release)
// and bumps the version, date and notes on pontra.dev/download (site/lib/release.json).
// Commit the site changes and deploy; Pontra apps pick the update up from there.
//
//   node scripts/release-updates.mjs --base https://github.com/<org>/pontra/releases/download/v0.2.0 [--notes "What changed"] [--version 0.2.0]
//
// The build signs each bundle with the update key (see app:build in
// package.json); the app refuses any update not signed with that key.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback }
const base = arg('base', 'https://pontra.dev/updates')
const notes = arg('notes', '')
const version = arg('version') ?? JSON.parse(readFileSync(join(root, 'crates/pontra-app/tauri.conf.json'), 'utf8')).version
const host = execFileSync('rustc', ['-vV'], { encoding: 'utf8' }).match(/host: (\S+)/)[1]
const rustTarget = arg('target', host)

// Rust target → the {{target}}-{{arch}} the app asks for.
const [arch] = rustTarget.split('-')
const os = rustTarget.includes('darwin') ? 'darwin' : rustTarget.includes('windows') ? 'windows' : 'linux'
const platform = `${os}-${arch}`

// Where the signed bundle is, per system.
const bundleRoot = join(root, 'target', arg('target') ? rustTarget : '', 'release/bundle')
const candidates = { darwin: ['macos', /\.app\.tar\.gz$/], windows: ['nsis', /-setup\.exe$/], linux: ['appimage', /\.AppImage$/] }[os]
const dir = join(bundleRoot, candidates[0])
const file = existsSync(dir) && readdirSync(dir).find((f) => candidates[1].test(f))
if (!file) throw new Error(`No signed bundle in ${dir}. Run pnpm app:build first.`)
const sigPath = join(dir, `${file}.sig`)
if (!existsSync(sigPath)) throw new Error(`${file} isn't signed. Build with the update key (pnpm app:build).`)

const out = join(root, 'dist/updates')
mkdirSync(out, { recursive: true })
const published = `Pontra_${version}_${platform}${file.replace(/^.*?(\.app\.tar\.gz|-setup\.exe|\.AppImage)$/, '$1')}`
copyFileSync(join(dir, file), join(out, published))
const pubDate = new Date().toISOString()
const manifests = join(root, 'site/public/updates')
mkdirSync(manifests, { recursive: true })
writeFileSync(
  join(manifests, `${platform}.json`),
  JSON.stringify({ version, notes, pub_date: pubDate, url: `${base}/${published}`, signature: readFileSync(sigPath, 'utf8').trim() }, null, 2) + '\n',
)

// The download page shows the latest version. Download links stay as they are: set them once per release.
const releasePath = join(root, 'site/lib/release.json')
const release = JSON.parse(readFileSync(releasePath, 'utf8'))
writeFileSync(releasePath, JSON.stringify({ ...release, version, date: pubDate.slice(0, 10), notes: arg('notes-url', release.notes) }, null, 2) + '\n')

console.log(`wrote site/public/updates/${platform}.json and site/lib/release.json.`)
console.log(`Upload dist/updates/${published} so it's at ${base}/${published}, then deploy the site.`)
