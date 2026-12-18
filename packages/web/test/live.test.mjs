// End to end: @pontra/web against a real Pontra (pontra-dev) and the real
// Claude Code you are signed in to. Uses a few hundred tokens on Haiku.
//
//   cargo build -p pontra-cli && pnpm --filter @pontra/web build && PONTRA_LIVE=1 node --test test/live.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createPontra, tool, PontraError, ToolRefused } from '../dist/index.js'

const PORT = 47299
const ORIGIN = 'http://localhost:5173'
const live = process.env.PONTRA_LIVE === '1'

// Node is not a browser: add the Origin header a browser would send, and a recent click.
const realFetch = globalThis.fetch
globalThis.fetch = (url, init = {}) => realFetch(url, { ...init, headers: { ...(init.headers ?? {}), Origin: ORIGIN } })
const RealWebSocket = globalThis.WebSocket
globalThis.WebSocket = class extends RealWebSocket {
  constructor(url) {
    super(url, { headers: { Origin: ORIGIN } })
  }
}
Object.defineProperty(globalThis.navigator, 'userActivation', { value: { isActive: true }, configurable: true })

function startPontra() {
  const data = mkdtempSync(join(tmpdir(), 'pontra-live-'))
  const bin = new URL('../../../target/debug/pontra-dev', import.meta.url).pathname
  const child = spawn(bin, ['--dev-mode', '--auto-approve', '--data', data], { env: { ...process.env, PONTRA_PORT: String(PORT), RUST_LOG: process.env.RUST_LOG ?? 'warn' }, stdio: ['ignore', 'pipe', 'inherit'] })
  return new Promise((resolve, reject) => {
    child.stdout.on('data', (chunk) => {
      process.stdout.write(`[pontra] ${chunk}`)
      if (String(chunk).includes('listening')) resolve(child)
    })
    child.on('exit', (code) => reject(new Error(`pontra-dev exited with ${code}`)))
  })
}

test('detects, pairs, lists models and runs a task with a tool', { skip: !live, timeout: 180_000 }, async () => {
  const child = await startPontra()
  let pontra
  try {
    pontra = createPontra({
      app: { name: 'Fabrikam Desk' },
      abilities: [
        { id: 'read_ticket', label: 'Read the ticket you have open' },
        { id: 'draft_reply', label: 'Draft replies for you to check' },
        { id: 'send_reply', label: 'Send replies on its own', optional: true },
      ],
      ports: [PORT],
      storage: new Map() && { m: new Map(), getItem(k) { return this.m.get(k) ?? null }, setItem(k, v) { this.m.set(k, v) }, removeItem(k) { this.m.delete(k) } },
    })
    const states = []
    pontra.on('state', ({ state }) => states.push(state))

    const info = await pontra.detect()
    assert.equal(info.state, 'not-connected')
    assert.equal(info.protocol, 1)

    const pairing = await pontra.connect()
    assert.match(pairing.code, /^\d{6}$/)
    await pairing.done
    assert.equal(pontra.state, 'connected')
    assert.deepEqual(pontra.allowed, ['read_ticket', 'draft_reply'])

    const models = await pontra.models()
    assert.ok(models.length > 0)
    const wantTool = process.env.PONTRA_LIVE_TOOL ?? 'claude'
    const pick = wantTool === 'codex'
      ? models.find((m) => m.tool === 'codex')
      : models.find((m) => m.tool === 'claude' && (/haiku/i.test(m.model) || /haiku/i.test(m.label)))
    console.log('models', models.map((m) => `${m.tool}:${m.model}`).join(', '), '→', pick && `${pick.tool}:${pick.model}`)
    if (pick) await pontra.selectModel({ account: pick.account, model: pick.model })

    let drafted = null
    let refusals = 0
    const tools = [
      tool({
        name: 'get_ticket',
        ability: 'read_ticket',
        description: 'The open support ticket',
        inputSchema: { type: 'object', properties: {} },
        readOnly: true,
        run: () => ({ id: 4821, customer: 'Dana', subject: 'Order arrived late', body: 'My order #A-1009 came a week late.' }),
      }),
      tool({
        name: 'draft_reply',
        ability: 'draft_reply',
        description: 'Put a reply draft in the editor. Needs body and orderId.',
        inputSchema: { type: 'object', properties: { body: { type: 'string' }, orderId: { type: 'string' } }, required: ['body', 'orderId'] },
        run: ({ body, orderId }) => {
          if (!orderId) {
            refusals++
            throw new ToolRefused('Missing field: orderId')
          }
          drafted = { body, orderId }
          return 'Draft saved'
        },
      }),
      tool({
        name: 'send_reply',
        ability: 'send_reply',
        description: 'Send the reply',
        inputSchema: { type: 'object', properties: {} },
        run: () => assert.fail('send_reply is off and must never be called'),
      }),
    ]

    const task = pontra.run({ prompt: 'Read the open ticket and draft a one-sentence apology reply. Use the tools.', tools })
    const steps = []
    let text = ''
    for await (const event of task) {
      if (event.type === 'step') steps.push(`${event.tool}:${event.status}`)
      if (event.type === 'text') text += event.delta
    }
    const result = await task.result
    console.log('steps', steps, 'refusals', refusals, 'tokens', result.tokens, 'model', result.model, 'text', result.text)
    assert.ok(steps.includes('get_ticket:done'))
    assert.ok(drafted, 'the AI drafted a reply through the tool')
    assert.equal(drafted.orderId.replace('#', ''), 'A-1009')
    assert.ok(result.tokens > 0)
    assert.equal(text, result.text)

    // A second task while one runs is busy.
    const slow = pontra.run({ prompt: 'Say hi.', tools: [] })
    const second = pontra.run({ prompt: 'Say hi again.', tools: [] })
    await assert.rejects(second.result, (e) => e instanceof PontraError && e.code === 'busy')
    slow.stop()
    await assert.rejects(slow.result, (e) => e.code === 'stopped')

    await pontra.disconnect()
    assert.equal(pontra.state, 'not-connected')
    pontra.close()
  } finally {
    pontra?.close()
    child.kill()
  }
})
