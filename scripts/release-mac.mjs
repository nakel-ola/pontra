#!/usr/bin/env node
// Builds the Mac app for both chips, signs it with your Developer ID,
// notarizes it with Apple, and uploads it to the GitHub release for this version.
//
//   node scripts/release-mac.mjs            # pnpm release:mac
//
// Needs, on this Mac:
//   - a "Developer ID Application" certificate in the keychain
//   - the notary login saved once:  security add-generic-password -s pontra-notary -a "<apple id>" -w
//     (the password is an app-specific password from account.apple.com)
//   - the update key at ~/Documents/Development/pontra-keys/updater.key (or PONTRA_UPDATER_KEY)
// Nothing secret is printed.

import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const app = join(root, 'crates/pontra-app')
const version = JSON.parse(readFileSync(join(app, 'tauri.conf.json'), 'utf8')).version
const tag = `v${version}`
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', ...opts })

const identity = run('security', ['find-identity', '-v', '-p', 'codesigning']).match(/"(Developer ID Application: [^"]+\(([A-Z0-9]{10})\))"/)
if (!identity) throw new Error('No "Developer ID Application" certificate in the keychain.')
let account, password
try {
  account = run('security', ['find-generic-password', '-s', 'pontra-notary']).match(/"acct"<blob>="([^"]+)"/)[1]
  password = run('security', ['find-generic-password', '-s', 'pontra-notary', '-w']).trim()
} catch {
  throw new Error('No notary login saved. Run: security add-generic-password -s pontra-notary -a "<apple id>" -w')
}
const updaterKey = process.env.PONTRA_UPDATER_KEY ?? join(homedir(), 'Documents/Development/pontra-keys/updater.key')

run(process.execPath, [join(root, 'scripts/build-adapter.mjs'), 'universal-apple-darwin'], { stdio: 'inherit' })
console.log(`building Pontra ${version} for Mac, signed as ${identity[1]}…`)
run('pnpm', ['exec', 'tauri', 'build', '--target', 'universal-apple-darwin', '--bundles', 'app,dmg'], {
  cwd: app,
  stdio: 'inherit',
  env: {
    ...process.env,
    CI: 'true', // skips the Finder window styling of the DMG, which needs extra permissions
    APPLE_SIGNING_IDENTITY: identity[1],
    APPLE_ID: account,
    APPLE_PASSWORD: password,
    APPLE_TEAM_ID: identity[2],
    TAURI_SIGNING_PRIVATE_KEY: readFileSync(updaterKey, 'utf8'),
    TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '',
  },
})

// Give every file a name with the version and system in it.
const bundle = join(root, 'target/universal-apple-darwin/release/bundle')
const out = join(root, 'dist', tag)
mkdirSync(out, { recursive: true })
const dmg = readdirSync(join(bundle, 'dmg')).find((f) => f.endsWith('.dmg'))
const files = [
  [join(bundle, 'dmg', dmg), `Pontra_${version}_universal.dmg`],
  [join(bundle, 'macos/Pontra.app.tar.gz'), `Pontra_${version}_universal.app.tar.gz`],
  [join(bundle, 'macos/Pontra.app.tar.gz.sig'), `Pontra_${version}_universal.app.tar.gz.sig`],
]
for (const [from, name] of files) copyFileSync(from, join(out, name))

// Check Apple accepted it before uploading.
run('xcrun', ['stapler', 'validate', join(out, files[0][1])], { stdio: 'inherit' })
run('spctl', ['--assess', '--type', 'execute', '-v', join(bundle, 'macos/Pontra.app')], { stdio: 'inherit' })

const exists = (() => { try { run('gh', ['release', 'view', tag], { stdio: 'ignore' }); return true } catch { return false } })()
if (!exists) run('gh', ['release', 'create', tag, '--draft', '--title', `Pontra ${version}`, '--notes', ''], { cwd: root, stdio: 'inherit' })
run('gh', ['release', 'upload', tag, '--clobber', ...files.map(([, name]) => join(out, name))], { cwd: root, stdio: 'inherit' })
console.log(`uploaded the Mac app to the ${tag} release. When Windows and Linux are there too: pnpm release:finish`)
