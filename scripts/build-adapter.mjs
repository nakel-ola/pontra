#!/usr/bin/env node
// Builds the Claude adapter (claude-agent-acp) into one standalone program
// that ships inside Pontra, so nothing is downloaded when a task first runs.
//
//   node scripts/build-adapter.mjs                 # for this computer
//   node scripts/build-adapter.mjs x86_64-pc-windows-msvc
//
// Needs Bun (https://bun.sh) to build. The result goes to
// crates/pontra-app/binaries/claude-agent-acp-<target>, where Tauri picks it up.
// Its own copy of Claude Code is left out: Pontra runs the `claude` the person
// already installed.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Keep in step with CLAUDE_AGENT_ACP_VERSION in crates/pontra-core/src/agent_command.rs.
const VERSION = '0.118.1'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const host = execFileSync('rustc', ['-vV'], { encoding: 'utf8' }).match(/host: (\S+)/)[1]
const target = process.argv[2] ?? host

// Rust target → Bun's compile target.
const BUN_TARGETS = {
  'aarch64-apple-darwin': 'bun-darwin-arm64',
  'x86_64-apple-darwin': 'bun-darwin-x64',
  'x86_64-pc-windows-msvc': 'bun-windows-x64',
  'aarch64-pc-windows-msvc': 'bun-windows-arm64',
  'x86_64-unknown-linux-gnu': 'bun-linux-x64',
  'aarch64-unknown-linux-gnu': 'bun-linux-arm64',
}
const bunTarget = BUN_TARGETS[target]
if (!bunTarget) throw new Error(`No adapter build for ${target}`)

const outDir = join(root, 'crates/pontra-app/binaries')
const out = join(outDir, `claude-agent-acp-${target}${target.includes('windows') ? '.exe' : ''}`)
const stamp = `${out}.version`
if (existsSync(out) && existsSync(stamp) && (await import('node:fs')).readFileSync(stamp, 'utf8') === VERSION) {
  console.log(`adapter ${VERSION} for ${target} is already built`)
  process.exit(0)
}

const work = mkdtempSync(join(tmpdir(), 'pontra-adapter-'))
try {
  writeFileSync(join(work, 'package.json'), JSON.stringify({ private: true }))
  // --omit=optional leaves out the bundled copy of Claude Code (about 300 MB).
  execFileSync('npm', ['install', '--omit=optional', '--no-audit', '--no-fund', '--ignore-scripts', `@agentclientprotocol/claude-agent-acp@${VERSION}`], { cwd: work, stdio: 'inherit' })
  mkdirSync(outDir, { recursive: true })
  execFileSync('bun', ['build', 'node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js', '--compile', '--minify', `--target=${bunTarget}`, '--outfile', out], { cwd: work, stdio: 'inherit' })
  writeFileSync(stamp, VERSION)
  console.log(`built ${out} (${(statSync(out).size / 1e6).toFixed(1)} MB)`)
} finally {
  rmSync(work, { recursive: true, force: true })
}
