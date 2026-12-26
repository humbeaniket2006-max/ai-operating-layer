# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this
project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Guide for connecting many machines, with a daily schedule for Linux and macOS. See `docs/self-hosting.md`.
- Servers page: every MCP server found in the latest scans, with its client, connection type, machines and teams.
- Sign-in for the Claude apps (OAuth). A person adds `https://<your server>/mcp` as a connector in Claude and
  confirms with their personal token. Tested with a real Claude app. See `docs/brain.md`.
- Security audit of Brain, `docs/security/brain-audit.md`. Saving a card now removes invisible Unicode tag
  characters, and a token can't be created for a person who is being marked as exited.
- Brain and People pages: write cards, set who can read them, add people, create and revoke their tokens, and
  see the cards one person can read. A card that seems to hold a key is refused. Teams can sit under other
  teams. See `docs/brain.md`.
- Brain MCP server at `POST /mcp`, with two read-only tools, `search_cards` and `get_card`. Each person has
  their own token and gets only the cards they may read.
- Groundwork for Brain: people and cards on the org tree, and an access rule in
  Postgres that decides which cards a person may read. It needs a database role, `orgroot_reader`. If the
  user in `DATABASE_URL` can't create roles, the server shows `ORG-CFG-006` after the upgrade, with the SQL
  to run. See `docs/self-hosting.md`.
- `@orgroot/advisor` 0.1.0, not yet published: an MCP server with one tool, `recommend_model`, that
  recommends a model and effort level for a task. Also `orgroot-advisor pick "<task>"` in the terminal.
  It detects the app it runs in and suggests only that company's models. Models, prices, effort levels and
  coding benchmark scores are in `rules/models.json`.
- Contributor License Agreement (`CLA.md`), a pull request template, and a Good first
  contributions section in `CONTRIBUTING.md`.

## [Doctor 0.1.1] - 2026-12-26

Only `@orgroot/doctor`. Orgroot Server stays at 0.1.0.

### Fixed

- Doctor: run from the home folder, it read the Cursor and Codex configs twice and reported duplicate servers that
  weren't there, which lowered the grade.

## [0.1.0] - 2026-12-17

First release: Doctor and Orgroot Server, both in preview.

### Added

- `orgroot doctor`: read-only scan of MCP configs for Claude Code, Claude Desktop, Cursor,
  Codex, VS Code and Windsurf, with 10 static checks and Security, Cost, Auth and Reliability
  scores. Flags: `--json`, `--allowlist <file>`.
- `--json` reports include the Doctor `version`.
- `orgroot --help` shows the flags and exit codes.
- npm package contents for `@orgroot/doctor`: the built CLI, check metadata, README and license only.
- `orgroot doctor --upload <url>` sends the report to your Orgroot Server, with the machine token
  from `ORGROOT_TOKEN`. Only over https (http for localhost and 127.0.0.1), only to that URL, and
  only with this flag. Home folder paths are sent as `~`; user names and host names are
  removed first, and a masked secret is sent as its type only ("GitHub token ****").
- Allowlist entries match on name and package, or name and URL.
- Check metadata in `rules/`, with a source URL for every known server.
- Static security audit of Doctor in `docs/security/doctor-static-audit.md`.
- AGPL-3.0 license for the server in `apps/server/LICENSE`.
- CI workflow: build, lint and test on Node 22 and 24, with a Postgres 16 service so the
  server's database tests run on every push.
- Design kit in `design/`: tokens, styles, component list, error catalog, brand marks, images
  and a static HTML screen for every page of the server.
- Orgroot Server (`apps/server`, AGPL-3.0):
  - Next.js app styled from the design kit, with every component in `design/components.md`
    and the sidebar shell (instance host, navigation, system status, version).
  - Configuration from `.env` only, validated at startup together with the database
    connection, the `ltree` extension and migrations. If a required check fails, every page
    answers 503 with a configuration error page that names the variable, the problem and the
    fix, never a value; API routes answer 503 with the error code.
  - Error catalog (`ORG-…` codes) shared by the UI, API and logs.
  - `GET /api/health` for container health checks.
  - Sign-in with the admin password from `.env`: a signed session cookie (HttpOnly,
    SameSite=Strict, Secure off localhost) that lasts 12 hours, a lock of 60 seconds after
    5 wrong attempts from one address, sign-out, and refusal of cross-site posts.
  - Error placements from the design kit: global and page banners, panel errors with retry
    and request ID, row status and toasts.
  - Machines page: create a machine token (shown once, stored only as a hash), see each
    machine's status, and revoke its token.
  - `POST /api/v1/scans`: takes Doctor's `--json` report with a machine token. Reports over
    256 KB, in an unknown format or holding an unmasked secret are refused and not stored;
    60 uploads per hour per machine. Home folder paths are stored as `~`.
  - Database schema for teams, machines, scans, findings and cost. Runs on PostgreSQL 13+
    with the `ltree` extension, without superuser rights, with row level security on.
  - Dockerfile (Node 22, non-root, standalone output) and `docker-compose.yml` with
    Postgres 16.
  - Overview: org grade, critical findings, machines by grade, findings by check and AI cost by
    team, from the latest scan of each machine seen in the last 7 days.
  - Findings page with severity, team and client filters, search and pages; a page per machine
    with sub-scores, the last 10 grades, each finding's fix, change team and revoke.
  - AI cost from the Anthropic and OpenAI admin APIs, as daily totals per workspace or project,
    refreshed every `ORGROOT_COST_SYNC_HOURS`. Cached data stays visible while a provider fails.
  - Settings: create teams and assign workspaces and projects to them. Values from `.env` are
    shown read-only; for keys, only whether they are set.
  - `ORGROOT_SCAN_RETENTION_DAYS` (default 90, 0 keeps forever): older scans are deleted.
  - Uploads from any client keep only the type of a masked secret.
- Docs: README, self-hosting, configuration, errors, security model, architecture and known
  limitations. A test checks them against the code: variables, error codes, checks and links.

### Security

- Audit of the server and the upload path in `docs/security/server-audit.md`.
- `ORGROOT_TRUST_PROXY`: `X-Forwarded-For` is ignored unless this is `true`. Before, anyone could forge it to get
  around the sign-in limit. Set it when a reverse proxy is in front of the server.
- The server refuses to start while the secret, the admin password or the database password is an example value.
- A `.env` file in a subfolder is no longer copied into the Docker image.
- At most 512 KB of a request is kept in memory before the token or session check (was 10 MB).
- Docker Compose publishes the server on `127.0.0.1` only, with a read-only file system and no capabilities.
- Security headers on every answer, and no public image resizer.
- The server image no longer contains `npm`, `corepack` and `yarn`, which had known vulnerabilities and were never used.

### Fixed

- Server: with Docker Compose, a secret or password left empty in `.env` took the comment next to it in
  `.env.example` as its value, so the server started with a publicly known one. Such values now count as
  missing, and the comments have moved to their own lines.
- Server tests run from a fresh clone; they needed a folder that only existed after earlier runs.
- Server: a machine over the upload limit shows when uploads are accepted again.
- Server: `ORG-DB-503` from the API, and so in the CLI, no longer says it retries by itself.
- Server: the cost sync stores the provider's currency and refuses anything but USD, keeping the
  cached data. The cost page says its numbers run through yesterday (UTC).
- Doctor reported a known key twice when it followed a flag (`--api-key sk-...`). One key is now one
  finding. Findings also name the key type.
- Server: an expired session shows the "Session expired" notice. The cookie used to disappear
  from the browser at the same moment, so the notice could never appear.
- Server: pages and `/api/health` answer within about 3 seconds when the database stops
  replying on an open connection, instead of hanging.
- Server: the sidebar no longer says "All systems working" while the database is down.
- Server: the sign-in lock alert follows the real lock, so it is gone once the lock ends.
- Server: the configuration error page uses Geist instead of the browser's default font.
- Doctor: names that contain "sk-", such as `task-management-server`, are no longer reported
  as secrets.
- Server: a failed migration names the migration file and, when rights are missing, says which;
  it could name a Postgres source file or blame the `ltree` extension.

### Changed

- The project is named Orgroot. The CLI package is `@orgroot/doctor` and the command is
  `orgroot doctor` (previously a placeholder name).
