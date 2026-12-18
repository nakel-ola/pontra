#!/usr/bin/env node
// Builds the Mac app for both chips, signs it with your Developer ID,
// notarizes it with Apple, and uploads it to the GitHub release for this version.
//
//   node scripts/release-mac.mjs            # pnpm release:mac
//   node scripts/release-mac.mjs --no-build # reuse the last build, redo the rest
//
// Needs, on this Mac:
//   - a "Developer ID Application" certificate in the keychain
//   - an App Store Connect API key for notarizing, described in
//     ~/Documents/Development/pontra-keys/notary.json (or PONTRA_NOTARY):
//       { "keyPath": "~/.private_keys/AuthKey_XXXX.p8", "keyId": "XXXX", "issuer": "<issuer id>" }
//     Make one at appstoreconnect.apple.com › Users and Access › Integrations (Developer role).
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
const notaryPath = process.env.PONTRA_NOTARY ?? join(homedir(), 'Documents/Development/pontra-keys/notary.json')
if (!existsSync(notaryPath)) throw new Error(`No notary key described at ${notaryPath}.`)
const notary = JSON.parse(readFileSync(notaryPath, 'utf8'))
const notaryKey = notary.keyPath.replace(/^~(?=\/)/, homedir())
if (!existsSync(notaryKey)) throw new Error(`The notary key file ${notaryKey} is missing.`)
const updaterKey = process.env.PONTRA_UPDATER_KEY ?? join(homedir(), 'Documents/Development/pontra-keys/updater.key')

if (!process.argv.includes('--no-build')) {
run(process.execPath, [join(root, 'scripts/build-adapter.mjs'), 'universal-apple-darwin'], { stdio: 'inherit' })
console.log(`building Pontra ${version} for Mac, signed as ${identity[1]}…`)
run('pnpm', ['exec', 'tauri', 'build', '--target', 'universal-apple-darwin', '--bundles', 'app,dmg'], {
  cwd: app,
  stdio: 'inherit',
  env: {
    ...process.env,
    CI: 'true', // skips the Finder window styling of the DMG, which needs extra permissions
    APPLE_SIGNING_IDENTITY: identity[1],
    APPLE_API_KEY: notary.keyId,
    APPLE_API_ISSUER: notary.issuer,
    APPLE_API_KEY_PATH: notaryKey,
    TAURI_SIGNING_PRIVATE_KEY: readFileSync(updaterKey, 'utf8'),
    TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '',
  },
})
}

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

// Tauri notarizes the app inside; the DMG people download is signed and notarized too.
const dmgOut = join(out, files[0][1])
run('codesign', ['--force', '--sign', identity[1], '--timestamp', dmgOut], { stdio: 'inherit' })
console.log('notarizing the DMG…')
run('xcrun', ['notarytool', 'submit', dmgOut, '--key', notaryKey, '--key-id', notary.keyId, '--issuer', notary.issuer, '--wait'], { stdio: 'inherit' })
run('xcrun', ['stapler', 'staple', dmgOut], { stdio: 'inherit' })

// Check Apple accepted it before uploading.
run('xcrun', ['stapler', 'validate', join(out, files[0][1])], { stdio: 'inherit' })
run('spctl', ['--assess', '--type', 'execute', '-v', join(bundle, 'macos/Pontra.app')], { stdio: 'inherit' })

const exists = (() => { try { run('gh', ['release', 'view', tag], { stdio: 'ignore' }); return true } catch { return false } })()
if (!exists) run('gh', ['release', 'create', tag, '--draft', '--title', `Pontra ${version}`, '--notes', ''], { cwd: root, stdio: 'inherit' })
run('gh', ['release', 'upload', tag, '--clobber', ...files.map(([, name]) => join(out, name))], { cwd: root, stdio: 'inherit' })
console.log(`uploaded the Mac app to the ${tag} release. When Windows and Linux are there too: pnpm release:finish`)
