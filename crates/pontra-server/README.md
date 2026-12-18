# pontra-server

The server behind api.pontra.dev. It does four things:

- **Block list.** `GET /v1/blocklist` serves the signed list that every Pontra app downloads. A reviewer's change re-signs it straight away.
- **Reports.** `POST /v1/reports` takes reports from the app's "Report this website" and from pontra.dev. Reports are private. Each address can send 10 an hour.
- **Public record.** `GET /v1/blocked?q=&status=all|blocked|appeal|unblocked` and `GET /v1/changes` power pontra.dev's "Blocked websites" page. They show each website, the reason and its status, never who reported it.
- **Appeals.** The owner of a blocked website proves it's theirs with a DNS TXT record or `/.well-known/pontra-verify.txt`, then says what changed:
  - `POST /v1/appeals` → `/v1/appeals/{id}/verify` → `/v1/appeals/{id}/submit`
  - `GET /v1/appeals/{id}?token=` shows the status.

A person decides everything at `/admin`. Nothing is blocked automatically.

## Run it

```sh
PONTRA_SIGNING_KEY=~/Documents/Development/pontra-keys/blocklist-signing.pem \
PONTRA_ADMIN_TOKEN=$(openssl rand -hex 20) \
cargo run -p pontra-server
```

Then open http://127.0.0.1:8787/admin and paste the token.

| Setting | What it does |
| --- | --- |
| `PONTRA_SIGNING_KEY` | The block list key (Ed25519, PKCS#8 PEM). It must match the key built into the app; the server warns if it doesn't. Keep it out of the repo. |
| `PONTRA_DB` | SQLite file. Default: `pontra-server.db`. |
| `PONTRA_ADDR` | Where to listen. Default: `127.0.0.1:8787`. |
| `PONTRA_ADMIN_TOKEN` | Turns on `/admin`. At least 24 characters. |
| `PONTRA_SALT` | Hashes reporters' addresses so floods can be spotted without storing them. Set it to keep counts across restarts. |
| `PONTRA_ALLOWED_ORIGINS` | Sites that may call the API from a browser. Default: `https://pontra.dev`. |
| `PONTRA_TRUST_PROXY=1` | Behind a proxy, read the sender's address from `X-Forwarded-For`. |
| `PONTRA_SITE_URL` | Used in email links. Default: `https://pontra.dev`. |
| `RESEND_API_KEY`, `PONTRA_MAIL_FROM`, `PONTRA_REVIEWERS_EMAIL` | Emails to website owners and reviewers. Without a key, emails are only logged. |

## Check a live list

To check a list the way the app does:

```sh
cargo run -p pontra-server --example check_list -- https://api.pontra.dev/v1/blocklist
```
