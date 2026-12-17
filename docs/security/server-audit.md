# Orgroot Server and `--upload`: security audit

Date: 2026-12-15. Scope: `apps/server`, its Docker files, and Doctor's `--upload` path. The line numbers under
"Was at" are from commit `bcdc253`, the code before these fixes.

Method: manual review in four passes (target model, coverage, findings, fixes with tests). The
`/auditing-code-for-vulnerabilities` and `/auditing-mcp-servers` skills were not installed, so their written
steps were followed by hand. Every finding was reproduced before it was fixed, against the built server, a
built image or the parser itself. No static analyzer was used.

## 1. Target model

**Assets:** the admin password, `ORGROOT_SECRET`, provider admin keys, machine tokens, the reports and cost data
in Postgres.

**Attackers:** anyone on the network who can reach `/login` and `/api/v1/scans`; someone who holds one valid
machine token; a website the administrator visits while signed in.

| Id | Invariant | Result |
|---|---|---|
| S1 | No secret or key in a response, log or database row | Holds. F2 broke it for image files. |
| S2 | No access without a session or a valid token | Holds. F1 and F3 made guessing easier. |
| S3 | One machine can't write another machine's scans | Holds |
| S4 | Cost data is team-level only | Holds: daily totals per workspace or project. Settings shows those totals for the mapping. |

## 2. Findings

| Id | Severity | Finding | Status |
|---|---|---|---|
| F1 | High | A comment in `.env.example` became the secret and the password | Fixed in `bcdc253` |
| F2 | Medium | `apps/server/.env` was copied into the Docker image | Fixed |
| F3 | Medium | The sign-in limit could be avoided with a forged `X-Forwarded-For` | Fixed |
| F4 | Medium | 10 MB of every request was kept in memory before any check | Fixed |
| F5 | Medium | The server ran with example values such as `change-me` | Fixed |
| F6 | Low | The port was open on all network interfaces, without TLS | Fixed |
| F7 | Low | No security headers, so pages could be framed | Fixed |
| F8 | Low | The image resizer was open without sign-in | Fixed |
| F9 | Low | The server could change its own code in the container | Fixed |
| O1 to O7 | Low | See section 3 | Open, with reasons |

### F1. A comment became the secret and the password (High)
- **Was at:** `.env.example`, `ORGROOT_SECRET=  # 32+ random bytes...`; `apps/server/lib/env.ts` `blank()`.
- **Repro:** copy `.env.example`, leave both values empty, `docker compose up`. Compose passes the comment as the
  value. Both passed the length checks, and both are public.
- **Fix:** comments are on their own lines, and a value that is only a comment counts as missing.
- **Test:** `test/env.test.ts`, "treats a comment read as a value" and ".env.example has no comment after a value".

### F2. `.env` in the image (Medium)
- **Was at:** `.dockerignore:2`, which matched only `.env` in the root folder.
- **Repro:** put a `.env` in `apps/server`, build the image, look in `/app/apps/server`: the file is there with its
  values. Anyone who can pull the image could read them.
- **Fix:** `**/.env` and `**/.env.*` are ignored.
- **Test:** `test/deploy.test.ts`, "no .env file enters the image". It checks the ignore rules; it doesn't build an image.

### F3. Forged `X-Forwarded-For` (Medium)
- **Was at:** `apps/server/lib/session.ts:125`.
- **Repro:** 12 wrong passwords with a different header each time. Every answer said "4 attempts left" and no lock
  came. Only the limit of 50 per minute for the whole server was left.
- **Fix:** `ORGROOT_TRUST_PROXY`, off by default. While it is off, the header is replaced with the connection's
  address (`lib/client-address.ts`). When it is on, only the last address counts, which is the proxy's.
- **Test:** `test/server.test.ts`, one test for each mode, on the built server. Also checked through Caddy.

### F4. Memory use before authentication (Medium)
- **Was at:** `apps/server/next.config.ts`, a Next.js default: with a `proxy.ts`, up to 10 MB of each body is kept.
- **Repro:** 40 unauthenticated requests with 9 MB each raised memory from 107 MB to 367 MB.
- **Fix:** the limit is 512 KB. The same requests now raise it from 103 MB to 173 MB.
- **Test:** `test/server.test.ts`, "keeps at most 512 KB of a body in memory".

### F5. Example values accepted (Medium)
- **Was at:** `.env.example:10` and `:31`; `apps/server/lib/env.ts:73`.
- **Repro:** start with the database password `change-me`, or with the example password from the configuration table.
- **Fix:** the server shows the configuration error page (`ORG-CFG-002`) and names the variable.
  `POSTGRES_PASSWORD` is empty in `.env.example`, so Compose stops before it creates a database with a public password.
- **Test:** `test/env.test.ts`, "example values", for each of the three variables; `test/deploy.test.ts` for the
  compose file. Also checked with Compose.

### F6. Port open on every interface (Low)
- **Was at:** `docker-compose.yml:31`.
- **Repro:** port 3000 was published on `0.0.0.0`, so clients could go around the proxy, without TLS.
- **Fix:** `127.0.0.1:3000:3000`. Postgres was and is not published.
- **Test:** `test/deploy.test.ts`, "only the server's port is published". The LAN address no longer answers.

### F7. No security headers (Low)
- **Was at:** `apps/server/next.config.ts`.
- **Repro:** `curl -i /login` showed none. The SameSite=Strict cookie already stops framing from other sites, but not
  from a sibling subdomain.
- **Fix:** `Content-Security-Policy` (`frame-ancestors`, `base-uri`, `object-src`, `form-action`), `X-Frame-Options`,
  `X-Content-Type-Options` and `Referrer-Policy` on every answer.
- **Test:** `test/server.test.ts`, "sends the security headers".

### F8. Image resizer open to everyone (Low)
- **Was at:** `apps/server/next.config.ts`, a Next.js default (`/_next/image`).
- **Repro:** a signed-out request resized an image and wrote the result to disk.
- **Fix:** turned off; the images are small and already sized.
- **Test:** `test/server.test.ts`, "has no image resizer open to everyone".

### F9. Writable code in the container (Low)
- **Was at:** `apps/server/Dockerfile:23`, `COPY --chown=node:node`.
- **Repro:** the server's user could append to `server.js`.
- **Fix:** the files belong to root. Compose also sets a read-only file system, drops all capabilities, forbids new
  privileges and limits log size.
- **Test:** `test/deploy.test.ts` checks the Dockerfile. The compose settings were checked in a running container.

## 3. Open, with reasons

| Id | Issue | Why it stays open |
|---|---|---|
| O1 | 50 wrong passwords a minute, from 10 or more addresses, lock sign-in for everyone for 60 seconds. Without `ORGROOT_TRUST_PROXY`, five are enough when visitors share one address. | The limit protects the only password. Signed-in sessions and uploads keep working. |
| O2 | A well-formed but unknown token costs two small database statements, with no limit per address. | Nothing is stored. Limit requests in the proxy if needed. |
| O3 | A valid token can store 60 reports of 256 KB per hour, until the retention deletes them. | Needs a valid token. Revoke it, or lower `ORGROOT_SCAN_RETENTION_DAYS`. |
| O4 | The content security policy doesn't restrict scripts. | Next.js needs a nonce per request for that. No place was found where uploaded text becomes HTML. |
| O5 | Signing out doesn't end a copied session cookie. | Sessions end after 12 hours. Changing `ORGROOT_SECRET` ends all of them, and all machine tokens. |
| O6 | A slow client can hold a connection until Node's request timeout. | At most 512 KB of it is kept. A proxy should limit slow clients. |
| O7 | A request whose `Origin` matches its own `Host` is accepted, also for a host name that isn't the public URL. | Needed for localhost. Such a host name has no session cookie, so the request is not signed in. |

**Sign-in limit in memory: kept.** The audit found no way to clear it from the network, and Compose runs one process.
The weakness was the forged address (F3). It has to move to Postgres before more than one server process is supported;
this is marked in `lib/session.ts` and in the [self-hosting guide](../self-hosting.md#tls-and-a-reverse-proxy).

## 4. Coverage

| Area | What was checked | Result |
|---|---|---|
| Route guard | 13 paths (encoded, doubled, `.rsc`, `_next/data`, dot segments) and 7 headers (`x-middleware-subrequest`, `RSC`, `x-original-url` and others) while signed out | No way around it |
| Redirects | Forged `Host` and `X-Forwarded-Host` | Always a relative address |
| Sessions | Signing, comparison in constant time, age, cookie attributes, also over https | No finding |
| Cross-site requests | Origin check on each route that changes something | O7 |
| Machine tokens | Creation, storage as a keyed hash, lookup, revocation, reuse of a name | No finding |
| Upload limits | 256 KB, 60 per hour counted in one statement | F4, O2, O3 |
| JSON parsing | Nesting up to 120,000 levels, `__proto__`, unknown fields | Refused with `ORG-INGEST-400`, at most 60 ms |
| Regular expressions | 25 hostile patterns, up to 200 KB of JSON each, through the whole parser | At most 9 ms |
| Privacy filter and paths | `lib/ingest.ts`, `lib/redact.ts`, `packages/doctor/src/privacy.ts`: masked secrets, home folders, NUL and surrogates | No finding |
| `--upload` | URL rules, token from the environment only, redirects, error text, an untrusted certificate (refused) | No finding |
| SQL | Every query uses parameters; the only raw SQL is the migration files | No finding |
| HTML | React escapes uploaded text; `esc()` on the configuration page; no `dangerouslySetInnerHTML` | No finding |
| Cost sync | Fixed hosts, redirects refused, unknown fields dropped, error text never kept | No finding |
| Logs | Every `console` call: codes and names only | No finding |
| Image | Runs as `node` (uid 1000), only port 3000, no secret in the history or the unpacked files | F2, F9 |
| Base images | Trivy 0.77.0, 2026-12-17 | Package managers removed from the server image; the rest accepted, see section 5 |
| Compose | No password or default password; the database is not published | F5, F6 |
| Dependencies | `pnpm audit`, 2026-12-15 | No known vulnerabilities, so no high or critical ones to list |
| Caddy and https | Caddy 2.11 with a local certificate, sign-in, limit and upload through it | Works |
| `npm install -g corepack` | In a `node:26-slim` container | Works |
| GitHub Actions | Build, lint and all tests on Linux with Node 22 and 24, at `bf8f106` | Passes. The first run (`bcdc253`) failed: Doctor's tests assumed macOS paths. |

**Not checked**

- A certificate from a public authority, and proxies other than Caddy.
- arm64 and Windows.
- The real Anthropic and OpenAI APIs. Tests use recorded fixtures.
- The source of the dependencies, apart from the Next.js parts behind F3, F4 and F8.
- Load from many machines at once, and timing differences measured over a network.

## 5. Base images

Scanned on 2026-12-17 with Trivy 0.77.0 and its database of the same day. The numbers are different high and critical
CVEs.

| Image | Critical | High | Decision |
|---|---|---|---|
| Server, before | 2 | 45 | `npm`, `corepack` and `yarn` removed: the server never runs them |
| Server, now | 1 | 12 | Accepted, see below. None is in a Node package. |
| `postgres:16.16`, build of 2026-11-24 | 2 | 56 | Use the newer build: `docker compose pull db` |
| `postgres:16.16`, build of 2026-12-16 | 2 | 52 | Accepted, see below |

No newer tag helps: `22.24.0-slim` is the newest Node 22 image, and `16.16` the newest Postgres 16.

**Server: accepted.** All 13 are in Debian packages, and 6 of them have a Debian fix that the Node image doesn't
include yet.

- zlib (CVE-2023-45853, critical, and CVE-2026-85091), zstd: Node has its own copies and doesn't load these libraries.
- glibc, PAM, util-linux, shadow, acl, systemd: need a program with raised rights, or a local user. The server runs as
  `node`, and Compose forbids new privileges and drops all capabilities.
- ncurses, gzip, dpkg, perl: command line tools that the server never starts.

**Postgres: accepted.** The build of 2026-12-16 fixes glibc, OpenSSL and zstd. Of the 54 that stay, 31 are in `gosu`, and
only one of the other 23 has a Debian fix (shadow, CVE-2026-150246, which needs a local user).

- Go standard library (CVE-2025-68121, critical, and others): only in `gosu`, which changes the user at startup and
  opens no connection.
- libxml2 (CVE-2026-6653, critical, and others): reached through the `xml` type in SQL, which Orgroot doesn't use.
  Only someone with the database password can send SQL, and the port is not published.
- The others are in command line tools and libraries that need local access or a crafted file.

New builds bring new fixes, so fetch them with each [upgrade](../self-hosting.md#upgrades).

**Rebuild check, 2026-12-17.** The server image was rebuilt with only the base image, `corepack enable pnpm` and the
package-file layers cached. `pnpm install` ran again and downloaded all packages, and the app build and the final stage
were rebuilt. With Compose, the health check, sign-in, an upload from Doctor and the pages without provider keys work.

The same checks pass with the Postgres build of 2026-12-16. The scanned images:

| Image | Digest |
|---|---|
| `postgres:16.16` | `sha256:a58e0deb74f7f4e9241cabc21dc18b9ba9d1e6d311fe099edbfd52fc8692c811` |
| Server, built locally on `node:22.24.0-slim` | `sha256:b20e14e1e083a82ae08b0a899ef9c2d90147534270d2c274cce41811551bfe53` |
