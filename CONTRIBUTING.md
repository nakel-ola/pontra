# Contributing to Pontra

Thanks for helping. Bug fixes, docs and small improvements can go straight to a pull request. For anything bigger, such as a new feature, a new ability type or a protocol change, please open an issue first so we can agree on the approach.

## Get set up

You need Rust (stable), Node 22, pnpm 10 and [Bun](https://bun.sh). On Linux, also install the [Tauri system libraries](https://tauri.app/start/prerequisites/#linux).

```sh
pnpm install
pnpm build                    # @pontra/web and @pontra/react
cargo test --workspace
```

- **Desktop app:** `pnpm app:dev` builds a debug app and opens it (macOS). Its screens are plain HTML/JS in `crates/pontra-app/ui`. Run `node crates/pontra-app/preview/serve.mjs` to work on them in a browser with sample data.
- **A website against Pontra:** `cargo run -p pontra-cli -- --dev-mode` runs Pontra without the app, with localhost allowed. Then run `pnpm desk` for the demo help desk.
- **pontra.dev (`site/`):** see [site/README.md](site/README.md). Its tests need a local Postgres.

## Before you open a pull request

Run what CI runs:

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
pnpm build && pnpm test
pnpm --filter pontra-site exec tsc --noEmit   # if you changed site/
pnpm --filter pontra-site test                # needs Postgres
```

- Keep each pull request to one change, and add a test when you fix a bug or add behavior to `pontra-core` or `site/`.
- Start commit messages with a [Conventional Commits](https://www.conventionalcommits.org) prefix: `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `build:`, `chore:`, `perf:` or `style:`. A scope is optional, e.g. `fix(core):`.
- Write UI text plainly, for people who aren't developers. Pontra is for any website, so keep site-specific names out of the app.

## Changes that need extra care

Pontra runs someone's AI account on behalf of websites, so some areas get a closer review:

- **Trust and consent:** pairing, abilities, "Ask me before", budgets, trust expiry and the block list (`pontra-core`). A website must never be able to do more than the person approved.
- **The local server and origin checks:** `server.rs` and `origin.rs`.
- **How Claude Code and Codex are started,** and which of their tools are turned off.
- **Releases and updates:** `scripts/` and `.github/workflows/`.

If you find a security problem, please don't open a public issue. See [SECURITY.md](SECURITY.md).

## Code of conduct

Everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
