# Errors and limits

Every error in the dashboard, the API and the CLI has one of these codes. The same code is in the server log.
Errors never show a secret value, a stack trace, SQL or a provider's response text.

A panel error also shows a request ID, such as `req_7f3a91`. Search the server log for it.

## Catalog

| Area | Code | What happened | Where it shows | Fix shown to the user |
|---|---|---|---|---|
| Startup | `ORG-CFG-001` | Required variable missing | Full page | Add the variable named on the page to .env, then restart. |
| Startup | `ORG-CFG-002` | Variable has an invalid value | Full page | Shows the rule it broke, e.g. ORGROOT_SECRET under 32 bytes, password under 12 characters, ORGROOT_PUBLIC_URL not a URL. |
| Startup | `ORG-CFG-003` | Database unreachable | Full page | Check DATABASE_URL host, port and credentials, and that Postgres is running. |
| Startup | `ORG-CFG-004` | ltree extension missing | Full page | Run CREATE EXTENSION ltree; as a database owner. |
| Startup | `ORG-CFG-005` | Migration failed | Full page | Names the migration file. Restore from backup or fix and restart. |
| Startup | `ORG-CFG-006` | Database role orgroot_reader missing or not granted | Full page | Run CREATE ROLE orgroot_reader NOLOGIN; and GRANT orgroot_reader TO the user in DATABASE_URL; as a database administrator. |
| Runtime | `ORG-DB-503` | Database connection lost | Global banner | Nothing new is saved. Retries every 10 seconds and clears itself. |
| AI cost | `ORG-COST-401` | Provider key rejected | Banner on AI cost + overview tile | Replace ANTHROPIC_ADMIN_KEY or OPENAI_ADMIN_KEY in .env and restart. |
| AI cost | `ORG-COST-403` | Key is not an admin key, or the organization cannot use the cost API | Banner on AI cost | Create an admin key in the provider console. Anthropic admin keys start sk-ant-admin01-. |
| AI cost | `ORG-COST-429` | Provider rate limit reached | Banner on AI cost, stale label on numbers | Waits for the provider's Retry-After, shows the retry time, keeps cached data. |
| AI cost | `ORG-COST-5XX` | Provider unavailable | Banner on AI cost | Retries with backoff, shows the age of cached data. |
| AI cost | `ORG-COST-STALE` | Cost data older than twice the sync interval | Stale label on tiles | Usually follows one of the codes above. |
| Ingest | `ORG-INGEST-401` | Machine token unknown or revoked | Row status on Machines + CLI message | Create a new token for that machine. |
| Ingest | `ORG-INGEST-413` | Report larger than 256 KB | Row status + CLI message | Usually a broken config file on that machine. Run orgroot doctor locally to see it. |
| Ingest | `ORG-INGEST-422` | Report contained an unmasked secret, rejected and not stored | Row status + CLI message | Update Doctor on that machine; masking should have caught it. Report it as a bug. |
| Ingest | `ORG-INGEST-429` | Too many uploads from one machine (60 per hour) | Row status + CLI message | Wait for the time shown, or reduce how often the CLI runs. |
| Ingest | `ORG-INGEST-400` | Report format not recognised | Row status + CLI message | Doctor and server versions differ. Update one of them. |
| Brain | `ORG-MCP-400` | Message not recognised | Answer to the AI tool | Send one JSON-RPC message per request. |
| Brain | `ORG-MCP-401` | Personal token unknown or revoked | Answer to the AI tool | Ask your Orgroot admin for a new personal token. |
| Brain | `ORG-MCP-413` | Message larger than 16 KB | Answer to the AI tool | Send a shorter search. |
| Brain | `ORG-MCP-429` | Too many requests with one personal token (60 per minute) | Answer to the AI tool | Wait for the seconds in Retry-After, then try again. |
| Auth | `ORG-AUTH-401` | Wrong admin password | Inline on the field | Shows attempts left before the lock. |
| Auth | `ORG-AUTH-429` | Too many sign-in attempts | Alert on login | Locked for 60 seconds from that address. |
| Auth | `ORG-AUTH-440` | Session expired | Login page notice | Sign in again. Sessions last 12 hours. |
| Any page | `ORG-UI-500` | A panel failed to load | Inside that panel only | Retry button and a request ID that matches the server log. |

Notes:

- `ORG-DB-503`: only the dashboard retries by itself. The CLI sends a report once; run it again.
- `ORG-COST-5XX`: also shown when a provider reports a currency other than USD. The banner says so.
- Configuration errors (`ORG-CFG-…`) need a restart after the fix. See [configuration](configuration.md).

## Limits

| Limit | Value | Error |
|---|---|---|
| Upload size | 256 KB per report | `ORG-INGEST-413` |
| Uploads per machine | 60 per hour | `ORG-INGEST-429` |
| Brain message size | 16 KB per request, 500 characters per search | `ORG-MCP-413` |
| Brain requests | 60 per minute per personal token | `ORG-MCP-429` |
| Sign-in attempts | 5 per minute per IP, then 60 s lock | `ORG-AUTH-429` |
| Session length | 12 hours | `ORG-AUTH-440` |
| Provider rate limits | Set by Anthropic and OpenAI; Orgroot obeys Retry-After | `ORG-COST-429` |
| Cost sync | Every `ORGROOT_COST_SYNC_HOURS` (default 6) | `ORG-COST-STALE` after 2 intervals |
| Scan retention | `ORGROOT_SCAN_RETENTION_DAYS` (default 90, 0 keeps forever) | |
