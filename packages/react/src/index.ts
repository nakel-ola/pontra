/**
 * React hooks for @pontra/web. Create one client with `createPontra` (outside
 * your components) and pass it to the hooks.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ModelChoice, Pontra, PontraError, Reason, State, Task, TaskEvent, TaskResult, ToolDefinition } from '@pontra/web'

/** The connection state, kept in sync. */
export function usePontraState(pontra: Pontra): { state: State; reason?: Reason } {
  const subscribe = useCallback((notify: () => void) => pontra.on('state', notify), [pontra])
  const state = useSyncExternalStore(subscribe, () => pontra.state, () => pontra.state)
  const reason = useSyncExternalStore(subscribe, () => pontra.reason, () => pontra.reason)
  return { state, reason }
}

/** The model choices, loaded once connected and updated when the person changes them in Pontra. */
export function useModels(pontra: Pontra): { models: ModelChoice[]; select: (choice: { account: string; model: string }) => Promise<void> } {
  const { state } = usePontraState(pontra)
  const [models, setModels] = useState<ModelChoice[]>([])
  useEffect(() => pontra.on('models', setModels), [pontra])
  useEffect(() => {
    if (state !== 'connected') return
    let live = true
    pontra.models().then((list) => live && setModels(list), () => {})
    return () => {
      live = false
    }
  }, [pontra, state])
  const select = useCallback(async (choice: { account: string; model: string }) => setModels(await pontra.selectModel(choice)), [pontra])
  return { models, select }
}

export interface TaskState {
  running: boolean
  text: string
  steps: { tool: string; status: string }[]
  tokens: number
  result: TaskResult | null
  error: PontraError | null
}

const idle: TaskState = { running: false, text: '', steps: [], tokens: 0, result: null, error: null }

/** Runs tasks and collects their streamed text, steps and result. */
export function useTask(pontra: Pontra): TaskState & {
  run: (options: { prompt: string; context?: unknown; tools?: ToolDefinition[] }) => Promise<TaskResult | null>
  stop: () => void
} {
  const [task, setTask] = useState<TaskState>(idle)
  const current = useRef<Task | null>(null)
  const run = useCallback(
    async (options: { prompt: string; context?: unknown; tools?: ToolDefinition[] }) => {
      const t = pontra.run(options)
      current.current = t
      setTask({ ...idle, running: true })
      const apply = (event: TaskEvent) =>
        setTask((s) => {
          if (event.type === 'text') return { ...s, text: s.text + event.delta }
          if (event.type === 'usage') return { ...s, tokens: event.tokens }
          if (event.type === 'step') {
            const steps = [...s.steps]
            const last = steps.findLastIndex((x) => x.tool === event.tool && (x.status === 'running' || x.status === 'waiting'))
            if (last >= 0 && event.status !== 'running') steps[last] = { tool: event.tool, status: event.status }
            else if (last < 0) steps.push({ tool: event.tool, status: event.status })
            return { ...s, steps }
          }
          return s
        })
      try {
        for await (const event of t) apply(event)
        const result = await t.result
        setTask((s) => ({ ...s, running: false, result, tokens: result.tokens }))
        return result
      } catch (error) {
        setTask((s) => ({ ...s, running: false, error: error as PontraError }))
        return null
      } finally {
        if (current.current === t) current.current = null
      }
    },
    [pontra],
  )
  const stop = useCallback(() => current.current?.stop(), [])
  return { ...task, run, stop }
}
