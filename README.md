<p align="center"><img src="brand/pontra-icon.svg" width="88" alt="Pontra"></p>

<h1 align="center">Pontra</h1>

<p align="center">Let websites use the AI you already pay for.<br>
<a href="https://pontra.dev">pontra.dev</a> · <a href="https://pontra.dev/download">Download</a> · <a href="https://pontra.dev/docs">Docs</a> · <a href="https://pontra.dev/blocked">Block list</a></p>

---

Pontra is a small desktop app for Mac, Windows and Linux. It lets websites you approve run tasks on the **Claude Code** or **Codex** already on your computer. They might draft a support reply, fill a spreadsheet or lay out a page. Your plan does the work, so the website doesn't need its own AI bill.

- **You approve each website,** and what it may do there. Trust it always, for 30 days, or for today.
- **The website never sees your login.** It sees only the name you gave the account, such as "Work".
- **Everything stays on your computer.** Websites talk to Pontra on `127.0.0.1`, and Pontra runs your own Claude Code or Codex.
- **A shared block list** stops websites that misuse people's AI. It's public, and website owners can appeal.

## For websites

Add the package, say what the AI may do on your site, and draw your own screens:

```sh
npm install @pontra/web        # and @pontra/react for hooks
```

```js
import { createPontra, tool } from '@pontra/web'

const pontra = createPontra({
  app: { name: 'Fabrikam Desk' },
  abilities: [{ id: 'draft_reply', label: 'Write drafts in the reply box' }],
})

await pontra.connect() // from a click: the person approves your site in Pontra

const task = pontra.run({
  prompt: 'Write a short, warm reply to this ticket.',
  tools: [
    tool({
      name: 'write_draft',
      ability: 'draft_reply',
      description: 'Put a draft in the reply box.',
      inputSchema: { type: 'object', properties: { body: { type: 'string' } }, required: ['body'] },
      run: ({ body }) => { replyBox.value = body; return 'Done' },
    }),
  ],
})
for await (const event of task) console.log(event)
```

See [`packages/web`](packages/web) and [`packages/react`](packages/react), the full guide at [pontra.dev/docs](https://pontra.dev/docs), and a working demo in [`examples/desk`](examples/desk).

## What's in this repo

| Path | What it is |
| --- | --- |
| [`crates/pontra-core`](crates/pontra-core) | The engine: local server, pairing, trust, abilities, budgets, block list, and running Claude Code and Codex. |
| [`crates/pontra-app`](crates/pontra-app) | The desktop app (Tauri 2): menu-bar popover, onboarding, settings, updates. Its screens are plain HTML/JS in `ui/`. |
| [`crates/pontra-cli`](crates/pontra-cli) | `pontra-dev`: Pontra without the app, for building and testing websites. |
| [`packages/web`](packages/web) | `@pontra/web`: the package websites install. Headless; the website draws every screen. |
| [`packages/react`](packages/react) | `@pontra/react`: React hooks on top of it. |
| [`examples/desk`](examples/desk) | A demo help desk that drafts replies with your AI. |
| [`site`](site) | pontra.dev: the website, the block list, reports and appeals (Next.js on Vercel). |
| [`scripts`](scripts) | Builds the bundled Claude adapter and makes releases. |
| [`docs/security`](docs/security) | Security audit reports. |

## Build it

You need Rust (stable), Node 22, pnpm 10 and [Bun](https://bun.sh). Bun builds the Claude adapter that ships inside the app.

```sh
pnpm install
pnpm build                     # @pontra/web and @pontra/react
cargo test --workspace         # engine tests
pnpm app:dev                   # build the desktop app and open it (macOS)
```

To build a website against Pontra without the app, run `cargo run -p pontra-cli -- --dev-mode`. Then serve the demo with `pnpm desk`.

On Linux, install the [Tauri system libraries](https://tauri.app/start/prerequisites/#linux) first.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) to get set up, and please report security problems privately as described in [SECURITY.md](SECURITY.md).

To report a website that misuses Pontra, use [pontra.dev/report](https://pontra.dev/report) or the Report button in the app.

## License

[MIT](LICENSE)
