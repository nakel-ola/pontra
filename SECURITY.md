# Security

Pontra runs people's Claude Code and Codex accounts for websites they approve, so we take security reports seriously.

## Report a problem privately

Please **don't open a public issue.** Use one of these instead:

- **GitHub:** [Report a vulnerability](https://github.com/nakel-ola/pontra/security/advisories/new) (private).
- **Email:** safety@pontra.dev

Tell us what an attacker could do, how to reproduce it, and which version you tested. We'll reply within 3 working days, keep you updated, and credit you in the release notes if you'd like.

## What's in scope

- The desktop app and engine (`crates/`), including the local server on `127.0.0.1`, pairing, abilities, trust, budgets and the block list.
- `@pontra/web` and `@pontra/react`.
- pontra.dev and its API (`site/`): reports, the block list, appeals and the review pages.
- The release and update pipeline.

Examples that matter most: a website doing more than the person approved; a blocked website getting through; starting tasks without the person's consent; reaching files or a shell through the AI; tampering with updates or the block list; reading another person's appeal.

## Out of scope

- A website misusing abilities the person approved. Report the website at [pontra.dev/report](https://pontra.dev/report) instead.
- Problems in Claude Code or Codex themselves. Report those to Anthropic or OpenAI.
- Denial of service by sending lots of traffic to pontra.dev.

## Past audits

Audit reports are in [docs/security](docs/security).
