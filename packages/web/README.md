# @pontra/web

Run AI tasks on your visitors' own **Claude Code** or **Codex**, through the [Pontra](https://pontra.dev) app on their computer. Their plan does the work, so you don't pay for the AI.

The package is headless. It tells you the connection state and streams results; you draw every screen.

```sh
npm install @pontra/web
```

## Use it

```js
import { createPontra, tool, ToolRefused } from '@pontra/web'

// 1. Say who you are and what the AI may do on your site.
const pontra = createPontra({
  app: { name: 'Fabrikam Desk' },
  abilities: [
    { id: 'read_ticket', label: 'Read the ticket you have open' },
    { id: 'draft_reply', label: 'Write drafts in the reply box' },
    { id: 'apply_credit', label: 'Add store credit to an order', optional: true },
  ],
})

// 2. Show the right screen for each state.
pontra.on('state', ({ state }) => render(state))
// not-installed · not-connected · browser-blocked · pairing · awaiting-approval
// connected · running · offline · limit · revoked

// 3. Connect from a click. The person approves your site in Pontra.
button.onclick = async () => {
  const pairing = await pontra.connect()
  showCode(pairing.code) // they check the code matches
}

// 4. Run a task with tools that act on your page.
const task = pontra.run({
  prompt: 'Read the open ticket and write a short, warm reply.',
  tools: [
    tool({
      name: 'write_draft',
      ability: 'draft_reply',
      description: 'Replace the reply box with a draft.',
      inputSchema: { type: 'object', properties: { body: { type: 'string' } }, required: ['body'] },
      run: ({ body }) => {
        if (!body.trim()) throw new ToolRefused('body is empty')
        replyBox.value = body
        return 'Draft is in the reply box.'
      },
    }),
  ],
})

for await (const event of task) {
  // { type: 'text', delta } · { type: 'step', tool, status } · { type: 'usage', tokens }
}
const result = await task.result
```

Each tool needs an `ability`. The AI can only call tools whose ability the person turned on, and Pontra asks the person first when they chose "Ask me before".

## Good to know

- Pontra is contacted only after a click, or if this browser has paired before, so visitors who don't use Pontra never see a browser prompt.
- Errors are `PontraError`s with a `code`, such as `limit`, `stopped`, `revoked` or `not_allowed`.
- `pontra.models()` and `pontra.selectModel()` let visitors pick which of their accounts and models your site uses.
- For local development, run Pontra in developer mode so `localhost` is allowed.

Full guide: [pontra.dev/docs](https://pontra.dev/docs) · React hooks: [`@pontra/react`](https://www.npmjs.com/package/@pontra/react) · Demo: [examples/desk](https://github.com/nakel-ola/pontra/tree/main/examples/desk)

MIT license.
