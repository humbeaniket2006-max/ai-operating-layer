# Configuration

Orgroot Server reads its configuration only from environment variables, normally from `.env`. The dashboard
never edits configuration and never shows a key. Restart the server after a change.

| Variable | Required | Purpose | Example |
|---|---|---|---|
| `ORGROOT_PUBLIC_URL` | Yes | Public URL of this instance, used for links and secure cookies | `https://orgroot.example.internal` |
| `DATABASE_URL` | Yes | Postgres connection string | `postgres://orgroot:change-me@db:5432/orgroot` |
| `ORGROOT_SECRET` | Yes | Signs sessions and hashes machine tokens | `(output of openssl rand -base64 48)` |
| `ORGROOT_ADMIN_PASSWORD` | Yes | Protects the dashboard | `(a long passphrase)` |
| `ANTHROPIC_ADMIN_KEY` | No | Reads Anthropic cost by workspace for AI cost by team | `sk-ant-admin01-...` |
| `OPENAI_ADMIN_KEY` | No | Reads OpenAI cost by project for AI cost by team | `sk-admin-...` |
| `ORGROOT_COST_SYNC_HOURS` | No | How often cost data is refreshed, in hours (default 6) | `6` |
| `ORGROOT_SCAN_RETENTION_DAYS` | No | How long scans are kept, in days; 0 keeps them forever (default 90) | `90` |
| `ORGROOT_TRUST_PROXY` | No | true when a reverse proxy in front of the server sets X-Forwarded-For; the sign-in limit then counts by that address (default false) | `true` |

- An empty value (`NAME=`) counts as not set.
- A missing or invalid required value stops the dashboard and the API. Every page then shows the variable,
  the problem and the fix, never the value. See `ORG-CFG-001` and `ORG-CFG-002` in [errors.md](errors.md).
- `ORGROOT_SECRET` must have at least 32 characters, `ORGROOT_ADMIN_PASSWORD` at least 12.
- `ORGROOT_COST_SYNC_HOURS` takes whole hours from 1 to 168.
- `ORGROOT_SCAN_RETENTION_DAYS` takes 0 (keep forever) or whole days from 7 to 3650. Older scans are deleted
  with their findings.
- The server refuses to start while `ORGROOT_SECRET`, `ORGROOT_ADMIN_PASSWORD` or the password in
  `DATABASE_URL` is still an example value, such as `change-me`.
- `ORGROOT_TRUST_PROXY` takes `true` or `false`. See [TLS and a reverse proxy](self-hosting.md#tls-and-a-reverse-proxy).
- Both provider keys must be admin keys. Without one, that provider's cost is left out; without both, AI
  cost is off.

`PORT` (default 3000) and `HOSTNAME` (the address to listen on) are read by Next.js.

## Postgres container

Only `docker-compose.yml` uses these. They must match `DATABASE_URL`.

| Variable | Required | Purpose | Example |
|---|---|---|---|
| `POSTGRES_USER` | With Compose | Database user | `orgroot` |
| `POSTGRES_PASSWORD` | With Compose | Database password | `change-me` |
| `POSTGRES_DB` | With Compose | Database name | `orgroot` |
