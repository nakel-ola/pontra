/**
 * @pontra/web: run AI tasks on the visitor's own Claude Code or Codex, through
 * the Pontra app on their computer.
 *
 * The package is headless. It reports state and streams results; the website
 * draws every screen itself.
 */

export const PACKAGE_VERSION = '0.1.0'
/** The lowest Pontra protocol this package needs. */
export const PROTOCOL = 1
const PORTS = [47213, 47214, 47215]
const TOKEN_KEY = 'pontra.token'
const STATE_KEY = 'pontra.lastState'
const HELLO_TIMEOUT_MS = 1500

export type State =
  | 'not-installed'
  | 'not-connected'
  | 'browser-blocked'
  | 'pairing'
  | 'awaiting-approval'
  | 'connected'
  | 'running'
  | 'offline'
  | 'limit'
  | 'revoked'

export type Reason = 'disconnected' | 'expired' | 'blocked' | 'paused'

export interface Ability {
  id: string
  label: string
  /** Optional abilities start off; the person turns them on in Pontra. */
  optional?: boolean
}

export interface PontraOptions {
  /** The name and icon Pontra shows. The domain comes from the browser. */
  app: { name: string; icon?: string }
  abilities: Ability[]
  /** Set if the website starts tasks without a click. */
  runOnItsOwn?: boolean
  /** Ports to try, for tests. */
  ports?: number[]
  /** Where to keep the token. Defaults to `localStorage`. */
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
}

export interface ModelChoice {
  account: string
  tool: 'claude' | 'codex'
  model: string
  label: string
  note?: string
  selected?: boolean
}

export type TaskEvent =
  | { type: 'text'; delta: string }
  | { type: 'step'; tool: string; status: 'running' | 'done' | 'failed' | 'waiting' }
  | { type: 'usage'; tokens: number }
  | { type: 'account'; account: string }

export interface TaskResult {
  text: string
  tokens: number
  durationMs: number
  model: string
  account: string
}

export interface Task extends AsyncIterable<TaskEvent> {
  readonly id: string
  readonly result: Promise<TaskResult>
  stop(): void
}

export interface Pairing {
  /** Six digits. Show them next to your UI. */
  code: string
  expiresAt: Date
  cancel(): void
  /** Resolves when approved; rejects on reject, expiry or cancel. */
  done: Promise<void>
}

export interface DetectInfo {
  state: State
  reason?: Reason
  pontraVersion?: string
  protocol?: number
}

export interface LimitInfo {
  account: string
  resetsAt?: Date
  ownAiAllowed: boolean
}

export type ErrorCode =
  | 'not_installed'
  | 'browser_blocked'
  | 'insecure_origin'
  | 'not_connected'
  | 'pairing_expired'
  | 'pairing_rejected'
  | 'busy'
  | 'limit'
  | 'budget_reached'
  | 'not_allowed'
  | 'tool_refused'
  | 'stopped'
  | 'revoked'
  | 'blocked'
  | 'ai_unavailable'
  | 'incompatible'
  | 'offline'
  | 'invalid'
  | 'failed'

/** Every failure, with a stable `code`. The message is for logs, not people. */
export class PontraError extends Error {
  readonly code: ErrorCode
  readonly reason?: Reason
  readonly resetsAt?: Date
  readonly ownAiAllowed?: boolean
  readonly updateUrl?: string
  constructor(code: ErrorCode, message?: string, extra: { reason?: Reason; resetsAt?: number | Date; ownAiAllowed?: boolean; updateUrl?: string } = {}) {
    super(message ?? code)
    this.name = 'PontraError'
    this.code = code
    this.reason = extra.reason
    this.resetsAt = extra.resetsAt == null ? undefined : new Date(extra.resetsAt)
    this.ownAiAllowed = extra.ownAiAllowed
    this.updateUrl = extra.updateUrl
  }
}

/** Throw from a tool's `run` to refuse the AI's input; the AI sees the message and may try again. */
export class ToolRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ToolRefused'
  }
}

// ----- tools ------------------------------------------------------------------

/** The Standard Schema interface (zod, valibot, arktype and others). */
export interface StandardSchema<Input = unknown, Output = Input> {
  readonly '~standard': {
    readonly version: 1
    readonly vendor: string
    readonly validate: (value: unknown) => StandardResult<Output> | Promise<StandardResult<Output>>
    readonly types?: { readonly input: Input; readonly output: Output }
    readonly jsonSchema?: { readonly input?: (options: { target: string }) => Record<string, unknown> }
  }
}
type StandardResult<Output> = { readonly value: Output; readonly issues?: undefined } | { readonly issues: ReadonlyArray<{ readonly message: string; readonly path?: ReadonlyArray<PropertyKey | { key: PropertyKey }> }> }

export interface ToolDefinition<Input = any, Output = unknown> {
  name: string
  /** The ability this tool needs. A tool whose ability is off is never shown to the AI. */
  ability: string
  description: string
  /** Any Standard Schema (zod, valibot…). Its JSON Schema is sent to the AI when the library provides one. */
  input?: StandardSchema<unknown, Input>
  /** A JSON Schema for the AI, when `input` can't provide one. */
  inputSchema?: Record<string, unknown>
  /** Reads only: skips "Ask me before it does anything". */
  readOnly?: boolean
  run: (input: Input) => Output | Promise<Output>
}

export function tool<Input, Output>(definition: ToolDefinition<Input, Output>): ToolDefinition<Input, Output> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(definition.name)) throw new TypeError(`Bad tool name: ${definition.name}`)
  return definition
}

function jsonSchemaOf(def: ToolDefinition): Record<string, unknown> {
  if (def.inputSchema) return def.inputSchema
  const std = def.input?.['~standard']
  try {
    const schema = std?.jsonSchema?.input?.({ target: 'draft-07' })
    if (schema) return schema
  } catch {
    // Fall through to the next source.
  }
  const zodLike = def.input as unknown as { toJSONSchema?: () => Record<string, unknown> }
  try {
    if (typeof zodLike?.toJSONSchema === 'function') return zodLike.toJSONSchema()
  } catch {
    // Fall through.
  }
  return { type: 'object', properties: {} }
}

function describeIssues(issues: ReadonlyArray<{ message: string; path?: ReadonlyArray<PropertyKey | { key: PropertyKey }> }>): string {
  return issues
    .map((issue) => {
      const path = (issue.path ?? []).map((p) => String(typeof p === 'object' && p !== null ? (p as { key: PropertyKey }).key : p)).join('.')
      return path ? `${path}: ${issue.message}` : issue.message
    })
    .join('; ')
}

// ----- events ---------------------------------------------------------------------

type Events = {
  state: { state: State; reason?: Reason }
  models: ModelChoice[]
  abilities: { allowed: string[] }
  limit: LimitInfo
}

type Listener<T> = (value: T) => void

// ----- the client --------------------------------------------------------------

export interface Pontra {
  readonly state: State
  readonly reason?: Reason
  /** How long this website stays trusted. `until: null` means Always. */
  readonly trust: { until: Date | null }
  /** Abilities the person has on. */
  readonly allowed: string[]
  /** Checks for Pontra. Contacts it only after a click, or if this browser paired before. */
  detect(): Promise<DetectInfo>
  /** Starts pairing. Call from a click. */
  connect(): Promise<Pairing>
  /** After trust ran out: one approve in Pontra, no new code. */
  reconnect(): Promise<void>
  /** Forgets this website on both sides. */
  disconnect(): Promise<void>
  models(): Promise<ModelChoice[]>
  selectModel(choice: { account: string; model: string }): Promise<ModelChoice[]>
  run(options: { prompt: string; context?: unknown; tools?: ToolDefinition[]; signal?: AbortSignal }): Task
  on<K extends keyof Events>(event: K, listener: Listener<Events[K]>): () => void
  /** Closes the connection. */
  close(): void
}

interface Pending {
  resolve: (value: any) => void
  reject: (error: PontraError) => void
}

interface RunningTask {
  tools: Map<string, ToolDefinition>
  push: (event: TaskEvent) => void
  end: (result: TaskResult | null, error: PontraError | null) => void
}

const memoryStorage = (): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> => {
  const map = new Map<string, string>()
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) }
}

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  try {
    if (typeof localStorage !== 'undefined') return localStorage
  } catch {
    // Storage can throw in sandboxed frames.
  }
  return memoryStorage()
}

function recentClick(): boolean {
  const activation = (globalThis.navigator as Navigator & { userActivation?: { isActive: boolean } } | undefined)?.userActivation
  return activation ? activation.isActive : false
}

async function permissionDenied(): Promise<boolean> {
  const permissions = (globalThis.navigator as Navigator | undefined)?.permissions
  if (!permissions?.query) return false
  for (const name of ['local-network-access', 'loopback-network', 'local-network']) {
    try {
      const status = await permissions.query({ name } as unknown as PermissionDescriptor)
      if (status.state === 'denied') return true
      if (status.state === 'granted' || status.state === 'prompt') return false
    } catch {
      // Unknown permission name in this browser: try the next.
    }
  }
  return false
}

async function fetchHello(port: number): Promise<any | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), HELLO_TIMEOUT_MS)
  try {
    const response = await fetch(`http://127.0.0.1:${port}/v1/hello`, {
      signal: controller.signal,
      cache: 'no-store',
      // Chrome's local network access: say up front that this goes to this computer.
      ...({ targetAddressSpace: 'loopback' } as RequestInit),
    })
    if (!response.ok) return null
    const body = await response.json()
    return body?.app === 'pontra' ? body : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export function createPontra(options: PontraOptions): Pontra {
  const storage = options.storage ?? defaultStorage()
  const ports = options.ports ?? PORTS
  const listeners = new Map<keyof Events, Set<Listener<any>>>()
  let state: State = (storage.getItem(STATE_KEY) as State | null) ?? 'not-connected'
  if (state === 'running' || state === 'pairing' || state === 'awaiting-approval') state = 'connected'
  if (!storage.getItem(TOKEN_KEY)) state = state === 'not-installed' ? 'not-installed' : 'not-connected'
  let reason: Reason | undefined
  let trustUntil: Date | null = null
  let allowed: string[] = []
  let socket: WebSocket | null = null
  let opening: Promise<WebSocket> | null = null
  let nextId = 1
  let wasConnected = false
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let retryDelay = 1000
  let closed = false
  let info: { pontraVersion?: string; protocol?: number } = {}
  const pending = new Map<number, Pending>()
  const tasks = new Map<string, RunningTask>()
  let pairing: { resolve: () => void; reject: (e: PontraError) => void } | null = null

  function emit<K extends keyof Events>(event: K, value: Events[K]) {
    for (const listener of listeners.get(event) ?? []) {
      try {
        ;(listener as Listener<Events[K]>)(value)
      } catch (error) {
        console.error('[pontra] listener failed', error)
      }
    }
  }

  function setState(next: State, nextReason?: Reason) {
    if (next === state && nextReason === reason) return
    state = next
    reason = nextReason
    if (next === 'connected' || next === 'running' || next === 'limit') wasConnected = true
    try {
      storage.setItem(STATE_KEY, next)
    } catch {
      // Ignore quota errors.
    }
    emit('state', { state, reason })
  }

  function send(message: Record<string, unknown>) {
    if (!socket || socket.readyState !== 1) throw new PontraError(state === 'not-installed' ? 'not_installed' : 'offline', 'Not connected to Pontra')
    socket.send(JSON.stringify(message))
  }

  function call<T>(message: Record<string, unknown>): Promise<T> {
    const id = nextId++
    return new Promise<T>((resolve, reject) => {
      pending.set(id, { resolve, reject })
      try {
        send({ ...message, id })
      } catch (error) {
        pending.delete(id)
        reject(error)
      }
    })
  }

  function failAll(error: PontraError) {
    for (const p of pending.values()) p.reject(error)
    pending.clear()
    for (const t of tasks.values()) t.end(null, error)
    tasks.clear()
    if (pairing) {
      pairing.reject(error)
      pairing = null
    }
  }

  function wireError(error: any): PontraError {
    return new PontraError(error?.code ?? 'failed', error?.message, {
      reason: error?.reason,
      resetsAt: error?.resetsAt,
      ownAiAllowed: error?.ownAiAllowed,
      updateUrl: error?.updateUrl,
    })
  }

  async function handleToolCall(message: any) {
    const task = tasks.get(message.task)
    const reply = (ok: boolean, output: unknown, error?: string) => {
      try {
        send({ t: 'tool.result', task: message.task, call: message.call, ok, output: output ?? null, error })
      } catch {
        // The connection is gone; Pontra times the call out.
      }
    }
    const def = task?.tools.get(message.name)
    if (!def) return reply(false, null, `Unknown tool: ${message.name}`)
    let input = message.input ?? {}
    const std = def.input?.['~standard']
    if (std) {
      const checked = await std.validate(input)
      if (checked.issues) return reply(false, null, `Invalid input: ${describeIssues(checked.issues)}`)
      input = checked.value
    }
    try {
      const output = await def.run(input)
      reply(true, output === undefined ? null : output)
    } catch (error) {
      if (error instanceof ToolRefused) reply(false, null, error.message)
      else reply(false, null, `The tool failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  function onMessage(message: any) {
    switch (message.t) {
      case 'welcome':
        info = { pontraVersion: message.pontraVersion, protocol: message.protocol }
        trustUntil = message.trustUntil ? new Date(message.trustUntil) : null
        allowed = message.allowed ?? []
        setState(message.state, message.reason ?? undefined)
        break
      case 'state':
        setState(message.state, message.reason ?? undefined)
        if (message.state === 'revoked' && message.reason === 'disconnected') storage.removeItem(TOKEN_KEY)
        break
      case 'reply': {
        const p = pending.get(message.id)
        if (!p) break
        pending.delete(message.id)
        if (message.ok) p.resolve(message.result)
        else p.reject(wireError(message.error))
        break
      }
      case 'paired':
        if (message.token) storage.setItem(TOKEN_KEY, message.token)
        trustUntil = message.trustUntil ? new Date(message.trustUntil) : null
        allowed = message.allowed ?? []
        // Paired means connected: settle the state before `done` resolves.
        setState('connected')
        pairing?.resolve()
        pairing = null
        break
      case 'pair.failed':
        pairing?.reject(new PontraError(message.code))
        pairing = null
        break
      case 'models':
        emit('models', message.list)
        break
      case 'abilities':
        allowed = message.allowed ?? []
        emit('abilities', { allowed })
        break
      case 'limit':
        emit('limit', { account: message.account, resetsAt: message.resetsAt ? new Date(message.resetsAt) : undefined, ownAiAllowed: !!message.ownAiAllowed })
        break
      case 'task':
        tasks.get(message.task)?.push(message.event)
        break
      case 'task.end': {
        const t = tasks.get(message.task)
        tasks.delete(message.task)
        t?.end(message.ok ? message.result : null, message.ok ? null : wireError(message.error))
        break
      }
      case 'tool.call':
        void handleToolCall(message)
        break
      case 'error':
        if (message.code === 'insecure_origin' || message.code === 'incompatible' || message.code === 'invalid_origin') {
          const error = new PontraError(message.code === 'invalid_origin' ? 'insecure_origin' : message.code, message.message, { updateUrl: message.updateUrl })
          failAll(error)
          lastFatal = error
        }
        break
    }
  }

  let lastFatal: PontraError | null = null

  async function findPontra(): Promise<{ port: number; hello: any }> {
    for (const port of ports) {
      const hello = await fetchHello(port)
      if (hello) return { port, hello }
    }
    if (await permissionDenied()) {
      setState('browser-blocked')
      throw new PontraError('browser_blocked', 'The browser blocked this website from reaching Pontra')
    }
    setState('not-installed')
    throw new PontraError('not_installed', 'Pontra did not answer')
  }

  function open(): Promise<WebSocket> {
    if (socket && socket.readyState === 1) return Promise.resolve(socket)
    if (opening) return opening
    opening = (async () => {
      const { port, hello } = await findPontra()
      if (hello.protocol < PROTOCOL) throw new PontraError('incompatible', 'Pontra is older than this website needs', { updateUrl: hello.updateUrl })
      if (hello.refused === 'insecure_origin' || hello.refused === 'invalid_origin') throw new PontraError('insecure_origin', 'Pontra accepts only https websites (or localhost in Developer mode)')
      if (hello.refused === 'blocked') {
        setState('revoked', 'blocked')
        throw new PontraError('blocked', 'This website is blocked by Pontra')
      }
      lastFatal = null
      const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/ws`)
      await new Promise<void>((resolve, reject) => {
        let welcomed = false
        ws.onmessage = (event) => {
          let message: any
          try {
            message = JSON.parse(String(event.data))
          } catch {
            return
          }
          onMessage(message)
          if (message.t === 'welcome' && !welcomed) {
            welcomed = true
            resolve()
          }
          if (message.t === 'error' && !welcomed && lastFatal) reject(lastFatal)
        }
        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              t: 'hello',
              protocol: PROTOCOL,
              package: PACKAGE_VERSION,
              token: storage.getItem(TOKEN_KEY),
              app: options.app,
              abilities: options.abilities,
              runOnItsOwn: !!options.runOnItsOwn,
            }),
          )
        }
        ws.onerror = () => {
          if (!welcomed) reject(new PontraError('not_installed', 'Could not open a connection to Pontra'))
        }
        ws.onclose = () => {
          if (!welcomed) reject(lastFatal ?? new PontraError('not_installed', 'Pontra closed the connection'))
          if (socket === ws) onClosed()
        }
      })
      socket = ws
      retryDelay = 1000
      return ws
    })()
    opening.finally(() => {
      opening = null
    }).catch(() => {})
    return opening
  }

  function onClosed() {
    socket = null
    const error = lastFatal ?? new PontraError('offline', 'Lost the connection to Pontra')
    failAll(error)
    if (lastFatal?.code === 'insecure_origin') {
      setState('not-connected')
      return
    }
    if (wasConnected && !closed) {
      setState('offline')
      scheduleRetry()
    } else if (!closed) {
      setState(storage.getItem(TOKEN_KEY) ? 'offline' : 'not-connected')
    }
  }

  function scheduleRetry() {
    if (retryTimer || closed) return
    retryTimer = setTimeout(async () => {
      retryTimer = null
      try {
        await open()
      } catch {
        if (state === 'not-installed') setState('offline')
        retryDelay = Math.min(retryDelay * 2, 15000)
        scheduleRetry()
      }
    }, retryDelay)
  }

  // A browser that paired before already allowed the connection: reconnect quietly.
  if (storage.getItem(TOKEN_KEY) && typeof WebSocket !== 'undefined') {
    queueMicrotask(() => {
      open().catch(() => {
        if (state !== 'browser-blocked' && state !== 'revoked') {
          setState('offline')
          wasConnected = true
          scheduleRetry()
        }
      })
    })
  }

  const api: Pontra = {
    get state() {
      return state
    },
    get reason() {
      return reason
    },
    get trust() {
      return { until: trustUntil }
    },
    get allowed() {
      return [...allowed]
    },

    async detect() {
      const mayContact = recentClick() || !!storage.getItem(TOKEN_KEY) || (socket?.readyState === 1)
      if (!mayContact) return { state, reason }
      try {
        await open()
      } catch (error) {
        if (error instanceof PontraError && (error.code === 'incompatible' || error.code === 'insecure_origin')) throw error
      }
      return { state, reason, ...info }
    },

    async connect() {
      await open()
      if (state === 'connected' || state === 'running') throw new PontraError('busy', 'Already connected')
      if (pairing) pairing.reject(new PontraError('pairing_rejected', 'Replaced by a new pairing'))
      const result = await call<{ code: string; expiresAt: number }>({ t: 'pair' })
      let resolveDone!: () => void
      let rejectDone!: (e: PontraError) => void
      const done = new Promise<void>((resolve, reject) => {
        resolveDone = resolve
        rejectDone = reject
      })
      done.catch(() => {})
      pairing = { resolve: resolveDone, reject: rejectDone }
      return {
        code: result.code,
        expiresAt: new Date(result.expiresAt),
        cancel() {
          if (!pairing) return
          try {
            send({ t: 'pair.cancel' })
          } catch {
            // Already gone.
          }
          pairing.reject(new PontraError('pairing_rejected', 'Cancelled'))
          pairing = null
        },
        done,
      }
    },

    async reconnect() {
      await open()
      const done = new Promise<void>((resolve, reject) => {
        pairing = { resolve, reject }
      })
      await call({ t: 'reconnect' })
      await done
    },

    async disconnect() {
      try {
        await open()
        await call({ t: 'disconnect' })
      } finally {
        storage.removeItem(TOKEN_KEY)
        wasConnected = false
        setState('not-connected')
      }
    },

    async models() {
      await open()
      return call<ModelChoice[]>({ t: 'models' })
    },

    async selectModel(choice) {
      await open()
      const list = await call<ModelChoice[]>({ t: 'select', account: choice.account, model: choice.model })
      emit('models', list)
      return list
    },

    run({ prompt, context, tools = [], signal }) {
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
      const startedBy = recentClick() ? 'person' : 'site'
      const queue: TaskEvent[] = []
      let wake: (() => void) | null = null
      let finished = false
      let failure: PontraError | null = null
      let resolveResult!: (r: TaskResult) => void
      let rejectResult!: (e: PontraError) => void
      const result = new Promise<TaskResult>((resolve, reject) => {
        resolveResult = resolve
        rejectResult = reject
      })
      result.catch(() => {})
      const end = (value: TaskResult | null, error: PontraError | null) => {
        if (finished) return
        finished = true
        failure = error
        if (value) resolveResult(value)
        else rejectResult(error ?? new PontraError('failed'))
        wake?.()
      }
      const running: RunningTask = {
        tools: new Map(tools.map((t) => [t.name, t])),
        push(event) {
          queue.push(event)
          wake?.()
        },
        end,
      }
      const stop = () => {
        if (finished) return
        try {
          send({ t: 'stop', task: id })
        } catch {
          end(null, new PontraError('stopped'))
        }
      }
      signal?.addEventListener('abort', stop, { once: true })
      ;(async () => {
        try {
          await open()
          tasks.set(id, running)
          await call({
            t: 'run',
            task: id,
            prompt,
            context: context === undefined ? null : context,
            tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: jsonSchemaOf(t), ability: t.ability, readOnly: !!t.readOnly })),
            startedBy,
          })
        } catch (error) {
          tasks.delete(id)
          end(null, error instanceof PontraError ? error : new PontraError('failed', String(error)))
        }
      })()
      return {
        id,
        result,
        stop,
        [Symbol.asyncIterator]() {
          return {
            async next(): Promise<IteratorResult<TaskEvent>> {
              while (true) {
                if (queue.length) return { value: queue.shift()!, done: false }
                if (finished) {
                  if (failure && failure.code !== 'stopped') throw failure
                  return { value: undefined, done: true }
                }
                await new Promise<void>((resolve) => (wake = resolve))
                wake = null
              }
            },
            async return(): Promise<IteratorResult<TaskEvent>> {
              return { value: undefined, done: true }
            },
          }
        },
      }
    },

    on(event, listener) {
      let set = listeners.get(event)
      if (!set) listeners.set(event, (set = new Set()))
      set.add(listener)
      return () => void set.delete(listener)
    },

    close() {
      closed = true
      if (retryTimer) clearTimeout(retryTimer)
      socket?.close()
      socket = null
    },
  }
  return api
}
