# Security model

This page covers Orgroot Server and the upload path. Doctor itself is covered by the
[static audit](security/doctor-static-audit.md), and the server by its [own audit](security/server-audit.md). To report a vulnerability, see [SECURITY.md](../SECURITY.md).

## What is stored, and where

| Data | Where | Shown |
|---|---|---|
| Secrets found by Doctor | Only on the machine they were found on. The server gets the type, such as "GitHub token \*\*\*\*". | The type |
| Provider admin keys | `.env` on the server. Sent only to that provider's API. | Whether a key is set |
| Admin password, `ORGROOT_SECRET` | `.env` on the server | Never |
| Machine tokens | An HMAC-SHA256 hash, keyed with `ORGROOT_SECRET` | Once, when created |
| Personal tokens for Brain | An HMAC-SHA256 hash, keyed with `ORGROOT_SECRET` | Once, when created |
| Codes and tokens of connected Claude apps | An HMAC-SHA256 hash, keyed with `ORGROOT_SECRET`, and an expiry time. Deleted after they expire. | Only to Claude |
| Brain cards and people | Postgres. No searches, last-used times or usage counts are stored. | Cards: to the people allowed to read them, over `/mcp` |
| Reports | Postgres: scores, findings, client and server names, config paths with the home folder as `~` | On the dashboard |
| AI cost | Postgres: a daily total per workspace or project | By team. No user, API key or prompt data is stored. |

Reports also hold names of environment variables (not their values), package names, hosts of remote servers
that use plain http, and project paths outside a home folder. The audit lists the [exact replacements](security/doctor-static-audit.md).

## Who can reach what

| Route | Protection |
|---|---|
| `/login`, `/api/session`, `/api/health` | Open |
| `POST /api/v1/scans` | A machine token |
| `POST /mcp` | A personal token, or the access token of a connected Claude app |
| `/.well-known/oauth-*` | Open: addresses only |
| `/oauth/authorize`, `/oauth/confirm` | Open. Connecting needs a personal token. |
| `POST /oauth/token` | A code or a refresh token |
| All other pages and API routes | A signed-in session |

## Threats

**Abuse of the upload API.** Without a valid token nothing is stored. With one, a machine can add scans only
to itself, at most 60 uploads per hour of 256 KB each. A report with a key the server recognizes, or with
unknown fields, is refused, and its content is neither stored nor logged. A stolen token can still send false
results for its own machine.

**Token theft.** A machine token can't read anything. A personal token reads the cards its person may read,
and nothing else. Revoking it takes effect at once. The database holds only keyed
hashes, so a copy of the database without `ORGROOT_SECRET` doesn't reveal or allow tokens. Doctor takes its
token only from an environment variable, because other users of a computer can see command-line arguments,
and sends it only to the address you pass, without following redirects.

**Connected Claude apps.** A code is sent only to `https://claude.ai/api/mcp/auth_callback`, works once within
60 seconds, and needs the PKCE verifier that Claude kept. An access token works for one hour, on `/mcp` only. A
refresh token is replaced on every use. A code or refresh token used twice ends the connection. A fake page
could still ask a person for their personal token, so they should check the address first. The
[design](security/brain-oauth.md) lists the decisions and threats.

**Session theft.** The session cookie is signed, HttpOnly, SameSite=Strict and, except on localhost, Secure.
A session ends after 12 hours. Changes from other sites are refused by their Origin. Signing out removes the
cookie from that browser; a copied cookie stays valid until its 12 hours are over or `ORGROOT_SECRET` changes.

**Guessing the password.** Five wrong attempts in a minute lock an address for 60 seconds, and 50 lock
sign-in for everyone for 60 seconds. `X-Forwarded-For` counts only with
`ORGROOT_TRUST_PROXY=true`; see [TLS and a reverse proxy](self-hosting.md#tls-and-a-reverse-proxy).

**Server-side request forgery.** The server makes outbound requests only to `api.anthropic.com` and
`api.openai.com`. The hosts are fixed in the code, redirects are refused, and no address comes from a user, a
report or `.env`.

**Database access by others.** Row level security is on for every table. The only policy is on `cards`, for
`orgroot_reader`. Other roles than the owner see no rows, even if they were granted access.

**Reading cards.** The server's own database user sees every card, so cards are read for a person as
`orgroot_reader`, in a read-only transaction. That role can read only `cards`, and Postgres decides which ones.
The dashboard's admin sees and edits every card. A card that holds a key in a known format is refused; a
password in plain words can't be recognized. Invisible Unicode tag characters are removed.

The MCP server at `/mcp` has two tools, both read-only. Access is checked again on every request, so a revoked
token or an exited person loses access at once. A hidden card and a missing card get the same answer.

**Instructions inside cards.** The AI tool reads card text, so a card could try to give it instructions. The
server sends cards as JSON and tells the AI tool to treat them as information, but it can't enforce that.
Orgroot controls which cards an AI tool receives, not what the tool then does or writes.

**Leaks through errors.** Pages, API answers and logs hold error codes and names of variables, never values,
SQL or a provider's response text.

## Not protected against

- Someone with access to the server's `.env` or its process.
- Someone who controls a machine that Doctor runs on. They can change that machine's results.
- Traffic without TLS. Use a [reverse proxy](self-hosting.md#tls-and-a-reverse-proxy).

The [server audit](security/server-audit.md) and the [Brain audit](security/brain-audit.md) list what was checked,
what wasn't, and what stays open.
