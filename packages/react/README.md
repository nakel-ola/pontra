# @pontra/react

React hooks for [`@pontra/web`](https://www.npmjs.com/package/@pontra/web): run AI tasks on your visitors' own Claude Code or Codex through [Pontra](https://pontra.dev).

```sh
npm install @pontra/web @pontra/react
```

```jsx
import { createPontra } from '@pontra/web'
import { usePontraState, useModels, useTask } from '@pontra/react'

// Create one client, outside your components.
const pontra = createPontra({
  app: { name: 'Fabrikam Desk' },
  abilities: [{ id: 'draft_reply', label: 'Write drafts in the reply box' }],
})

function Assistant() {
  const { state } = usePontraState(pontra)
  const { models, select } = useModels(pontra)
  const { run, stop, running, text, steps, error } = useTask(pontra)

  if (state === 'not-installed') return <a href="https://pontra.dev/download">Get Pontra</a>
  if (state === 'not-connected') return <button onClick={() => pontra.connect()}>Connect Pontra</button>

  return (
    <>
      <button disabled={running} onClick={() => run({ prompt: 'Draft a reply', tools })}>Draft a reply</button>
      {running && <button onClick={stop}>Stop</button>}
      <p>{text}</p>
      {error && <p>{error.message}</p>}
    </>
  )
}
```

- `usePontraState(pontra)` → `{ state, reason }`, kept in sync.
- `useModels(pontra)` → `{ models, select }`, loaded once connected.
- `useTask(pontra)` → `{ run, stop, running, text, steps, tokens, result, error }`.

Full guide: [pontra.dev/docs](https://pontra.dev/docs). MIT license.
