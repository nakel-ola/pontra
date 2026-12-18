# pontra.dev

The website and the server in one Next.js app, deployed on Vercel.

**Pages**

| Address | Page |
| --- | --- |
| `/` | Home |
| `/download` | Download |
| `/docs` | Developer docs |
| `/safety` | Why websites get blocked |
| `/report` | Report a website |
| `/privacy` | Privacy |
| `/blocked` | The public list of blocked websites |
| `/appeal` | Appeal a block |
| `/appeals/[id]` | Status of one appeal |

**Server**

| Route | What it does |
| --- | --- |
| `GET /v1/blocklist` | The signed list every Pontra app downloads. A reviewer's change re-signs it straight away. |
| `POST /v1/reports` | Reports from the app and from `/report`. Private. 10 an hour per address. |
| `GET /v1/blocked`, `GET /v1/changes` | The public record: website, reason, status and history. Never who reported it. |
| `POST /v1/appeals` → `/v1/appeals/[id]/verify` → `/v1/appeals/[id]/submit` | Appeals. The owner proves the website is theirs with a DNS TXT record or `/.well-known/pontra-verify.txt`. |
| `/admin` | Where a person reviews reports and appeals. Nothing is blocked automatically. |
| `/updates/<os>-<arch>.json` | Where the app looks for updates. `scripts/release-updates.mjs` writes these into `public/updates`. |

## Deploy on Vercel

1. Import the repo into Vercel and set **Root Directory** to `site`.
2. In **Storage**, add **Neon** (Postgres). Vercel sets `DATABASE_URL` for you. The tables create themselves on the first request.
3. In **Settings › Environment Variables**, add `PONTRA_SIGNING_KEY`: paste the whole `blocklist-signing.pem`. Also add `PONTRA_ADMIN_TOKEN` and `PONTRA_SALT`, and the email settings when you have them. `.env.example` lists every setting.
4. Add the `pontra.dev` domain.
5. Check the live list the way the app does:

   ```sh
   cargo run -p pontra-core --example check_list -- https://pontra.dev/v1/blocklist
   ```

## Run it on your computer

```sh
createdb pontra_site_dev
cp .env.example .env.local   # fill in PONTRA_SIGNING_KEY and PONTRA_ADMIN_TOKEN
pnpm dev                     # http://localhost:3100
```

## Tests

The tests use a local Postgres database called `pontra_site_test`.

```sh
createdb pontra_site_test
pnpm test
```

## Where the pages came from

The pages started as the designs on the Pontra canvas, which were converted to React. The Blocked websites, Appeal and Appeal status pages, plus the Report and Download forms, were then wired to the server.
