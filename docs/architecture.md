# Architecture

```mermaid
flowchart LR
  A["Doctor CLI<br/>on each machine"] -- "report with --upload" --> B["POST /api/v1/scans"]
  subgraph S["Orgroot Server (one Node process)"]
    B
    D["Dashboard pages"]
    M["POST /mcp"]
    J["Timer, every 5 minutes"]
  end
  B --> C[("Postgres")]
  T["AI tools: Claude, Cursor, Codex"] -- "personal token or OAuth" --> M
  M -- "cards, as one person" --> C
  C --> D
  J -- "delete old scans and expired sign-ins, store cost" --> C
  J -- "server-side admin keys" --> E["Anthropic and OpenAI<br/>admin APIs"]
```

## Parts

| Path | What it does |
|---|---|
| `packages/doctor` | The CLI. Finds MCP config files, runs the checks and prints a report. With `--upload` it sends the report, with private parts removed. |
| `rules/` | Title, OWASP id, severity and fix of each check, as JSON. Used by Doctor and the dashboard. |
| `apps/server/app` | Next.js pages and API routes. |
| `apps/server/lib` | Configuration, database, sessions, tokens, ingest, grades, findings, cost sync, and Brain's card access and MCP server. |
| `apps/server/db/migrations` | SQL files, applied once each at startup. |
| `design/` | The design kit the dashboard is built from. Tests compare the app's styles, images and error texts with it. |

## A report's way in

1. Doctor scans and grades locally. Each category starts at 100 and loses points per finding; the lowest is the headline grade.
2. With `--upload` it replaces the home folder, user name and host name, and each masked secret with its type.
3. The server finds the machine by the hash of its token and counts the upload towards 60 per hour.
4. It refuses a report over 256 KB, with an unmasked key it recognizes, or in an unknown format.
5. It stores the scan and its findings in one transaction.

## What the dashboard counts

Grades and findings come from the latest scan of each machine that has a working token and uploaded in the
last 7 days. The organization's grade is the lowest of them.

## Cost sync

At startup and then every 5 minutes, the server checks which providers are due: those with a key in `.env`
whose data is older than `ORGROOT_COST_SYNC_HOURS`. A lease in the database lets only one sync per provider
run. Each sync reads the last 90 full days again and replaces the stored daily totals per workspace or
project. Nothing finer is stored. If a provider fails, the old data stays and the next attempt follows the
provider's `Retry-After`, or waits longer after each failure, up to 6 hours.

## How a card is read

1. An AI tool calls `/mcp` with a personal token, or with the access token of a connected Claude app. The server
   finds the person by the token's hash.
2. The search runs in a read-only transaction as `orgroot_reader`, a role that can read only `cards`.
3. Postgres applies the access rule, `card_visible()` in `0004_brain.sql`, to every card. The application code
   doesn't filter.
4. The tool gets up to 10 cards as JSON, with a warning on those past their date, or "not in the company brain".

"View as" on the Brain page uses the same path.

## Startup

The server checks `.env`, the database connection, the `ltree` extension, the migrations and the
`orgroot_reader` role, in that order.
If one fails, it keeps running but serves only a page that names the variable and the fix, with HTTP 503.
