# Errors and limits

Configuration and keys live only in `.env`. The UI never asks for a key, never edits one, and never shows a value. It only reports problems, in plain words, with the exact fix.

## Rules for every error

1. **What happened** in one short sentence, starting with the thing that failed ("Anthropic rejected ANTHROPIC_ADMIN_KEY.").
2. **Impact**: what the user is now seeing (cached data, nothing saved, uploads refused).
3. **Fix**: the exact variable name, command or action. If it fixes itself, say when ("Retrying at 14:20 IST").
4. **Code** in Geist Mono, e.g. `ORG-COST-429`, matching this table and the server log.
5. Never show secret values, stack traces, SQL or provider response bodies. Log details server-side with a request ID.
6. Blocking problems use `--danger`; degraded but working uses the warn callout.
7. Use the narrowest placement: full page > global banner > page banner > panel > row > toast.
8. Every error has a matching test that renders it.

## Placement

| Placement | Use for | Component |
|---|---|---|
| Full page | Required `.env` problems at startup. Replaces the whole UI. | `screens/config-error.html` |
| Global banner | Instance-wide runtime problems (database lost). Top of every page. | `.callout.danger` with retry |
| Page banner | One integration failing (one provider). Top of the affected page and a stale label on its numbers elsewhere. | `.callout.danger` or `.callout.warn` |
| Panel | One panel failed to load; the rest of the page works. | `.empty` with retry and request ID |
| Row | One machine's uploads failing. | Status cell with red or orange dot |
| Toast | Result of a user action. | `.toast` |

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
