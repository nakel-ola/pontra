#!/usr/bin/env node
// After a release build, writes the files Pontra reads to find updates:
//   dist/updates/<target>-<arch>.json   (upload to https://pontra.dev/updates/)
//   dist/updates/<the signed bundle>   (upload next to it, at the URL below)
//
//   node scripts/release-updates.mjs [--notes "What changed"] [--base https://pontra.dev/updates] [--version 0.2.0]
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
writeFileSync(
  join(out, `${platform}.json`),
  JSON.stringify({ version, notes, pub_date: new Date().toISOString(), url: `${base}/${published}`, signature: readFileSync(sigPath, 'utf8').trim() }, null, 2) + '\n',
)
console.log(`wrote dist/updates/${platform}.json and ${published}. Upload both to ${base}/`)
