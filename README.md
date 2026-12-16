<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="design/brand/orgroot-glyph-light.svg">
    <img src="design/brand/orgroot-glyph.svg" alt="Orgroot" width="56" height="56">
  </picture>
</p>

<h1 align="center">orgroot</h1>

<p align="center">
  Checks MCP configs for exposed keys and risky launch commands, and grades each setup out of 100.<br>
  A read-only CLI, and a dashboard you host yourself.
</p>

<p align="center">
  <a href="https://github.com/humbeaniket2006-max/ai-operating-layer/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/humbeaniket2006-max/ai-operating-layer/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="Doctor license: Apache 2.0" src="https://img.shields.io/badge/doctor-Apache%202.0-111111"></a>
  <a href="apps/server/LICENSE"><img alt="Server license: AGPL 3.0" src="https://img.shields.io/badge/server-AGPL%203.0-111111"></a>
  <img alt="Node 22+" src="https://img.shields.io/badge/node-22%2B-111111">
  <!-- TODO after first npm publish:
  <a href="https://www.npmjs.com/package/@orgroot/doctor"><img alt="npm" src="https://img.shields.io/npm/v/@orgroot/doctor?color=111111"></a>
  -->
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#self-host-the-dashboard">Self-host</a> ·
  <a href="#what-doctor-checks">Checks</a> ·
  <a href="docs/">Docs</a> ·
  <a href="docs/security.md">Security</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<!-- TODO when a real recording exists (10 s scan of a real machine, secrets masked):
<p align="center">
  <img src="docs/media/doctor-scan.gif" alt="orgroot doctor scanning MCP configs and printing a grade" width="760">
</p>
-->

Orgroot reads the MCP configs behind Claude Code, Claude Desktop, Cursor, Codex, VS Code and Windsurf, finds keys stored in plain text and risky launch commands, and grades each setup out of 100. Run the CLI on one machine, or host the dashboard to see all machines and your AI cost by team.

![Overview page: organization grade, critical findings, machines by grade and findings by check](docs/media/overview.png)

*Demo data*

## Two ways to use it

| | Best for | Start |
|---|---|---|
| **Doctor CLI** | One developer checking their own machine, or a CI gate | [Quick start](#quick-start) |
| **Orgroot Server** | A team that wants all machines and AI cost by team in one place, on its own infrastructure | [Self-host](#self-host-the-dashboard) |

## Quick start

After the first npm publish (not available yet):

```bash
npx @orgroot/doctor doctor

# or install the orgroot command
npm install -g @orgroot/doctor
orgroot doctor
```

Until then, build it from source.

Requires Node 22 or newer. Node 25 and later don't include corepack: run `npm install -g corepack` first.

```bash
git clone https://github.com/humbeaniket2006-max/ai-operating-layer.git
cd ai-operating-layer
corepack enable pnpm
pnpm install && pnpm build
node packages/doctor/dist/cli.js doctor
```

```bash
# machine-readable output
node packages/doctor/dist/cli.js doctor --json

# only allow servers on your team's list
node packages/doctor/dist/cli.js doctor --allowlist allowlist.json
```

`allowlist.json` is a JSON array. A server matches by name and package, or by name and URL:

```json
[
  { "name": "github", "package": "@modelcontextprotocol/server-github" },
  { "name": "sentry", "url": "https://mcp.sentry.dev/mcp" }
]
```

| Exit code | Meaning |
|---|---|
| `0` | Scan finished, no critical findings |
| `1` | At least one critical finding (use it to fail CI) |
| `2` | Doctor could not run (bad flag, unreadable allowlist), or the upload failed |

## What Doctor checks

Static checks only. Doctor never starts a server and makes no network call unless you pass `--upload`.

| Check | OWASP MCP | Severity | Score |
|---|---|---|---|
| Plaintext secrets in env, args, headers or the URL | MCP01 | Critical | Auth |
| Shell chaining (`bash -c`, `;`, `&&`, `\|`) | MCP05 | High | Security |
| Unpinned packages (`npx -y`, `@latest`) | MCP04 | Medium | Reliability |
| Look-alike package names | MCP04 | High | Security |
| Remote servers over plain http | MCP07 | High | Auth |
| Broad filesystem roots (`/`, `~`, whole drives) | MCP02 | High | Security |
| Same server, different versions across clients | | Low | Reliability |
| Duplicate servers in one session | | Medium | Cost |
| One secret reused across configs | MCP10 | Medium | Auth |
| Servers not on your allowlist | MCP09 | Medium | Security |

### How the grade works

Security, Cost, Auth and Reliability each start at 100. Each finding subtracts points: critical 25, high 10, medium 5, low 2, down to 0. **The headline grade is the lowest of the four.**

## Self-host the dashboard

Orgroot Server runs on your infrastructure. Keys live only in your `.env`; the dashboard never asks for them and never shows them.

> The Docker setup is tested on amd64 (Intel, OrbStack) only; arm64 is untested. You can also [run from source](docs/self-hosting.md#run-from-source).

```bash
cp .env.example .env     # fill in the 4 required values and the Postgres password
docker compose up -d     # Postgres 16 + Orgroot Server on 127.0.0.1:3000
```

The server listens on this host only, so put a [reverse proxy with TLS](docs/self-hosting.md#tls-and-a-reverse-proxy) in front of it. Then open your URL, sign in with the admin password from `.env`, create a machine token on the Machines page, and on each machine run this in a clone built as in [Quick start](#quick-start):

```bash
export ORGROOT_TOKEN=orgr_mt_...
node packages/doctor/dist/cli.js doctor --upload https://orgroot.your-company.internal
```

The URL must be `https://`, except for localhost and 127.0.0.1.

| Sent to your server | Never sent |
|---|---|
| Scores, findings, client and server names, Doctor version, config file paths with your home folder shown as `~` | Secret values or any part of them, prompts, file contents, anything outside MCP configs |

Optional: add `ANTHROPIC_ADMIN_KEY` and `OPENAI_ADMIN_KEY` to see AI cost by team. Full list in [docs/configuration.md](docs/configuration.md). Every error the UI can show is in [docs/errors.md](docs/errors.md).

### Screenshots

All screenshots come from a running server filled with demo data for a made-up organization.

![Findings page: severity, check, server, machine, team and OWASP id](docs/media/findings.png)

*Demo data*

![Machine page: grade, four sub-scores, grade history and what to change](docs/media/machine.png)

*Demo data*

![AI cost page: cost by provider, day and team](docs/media/cost.png)

*Demo data*

## How it works

```mermaid
flowchart LR
  A["Doctor CLI<br/>on each machine"] -- "masked JSON report<br/>(--upload)" --> B["Orgroot Server<br/>ingest API"]
  B --> C[("Postgres<br/>your database")]
  C --> D["Dashboard<br/>machines · findings · cost"]
  E["Anthropic / OpenAI<br/>admin APIs"] -- "team-level cost<br/>(server-side keys)" --> B
```

## Design rules

- **Read-only.** A scan reads config files and nothing else. No MCP server is started, nothing is written.
- **Secrets stay where they are.** Values are masked in every output. An upload holds only the type of a secret, and the server refuses a report with an unmasked key it recognizes.
- **Self-hosted only.** No sign-up and no hosted service. Your data stays in your Postgres.
- **Team-level, not people-level.** Cost is reported by team. There are no per-person usage scores and no prompt text, anywhere.
- **Clear failures.** Every error shows what happened, the fix and a code listed in [docs/errors.md](docs/errors.md).

## Project status

| Module | What it does | Status |
|---|---|---|
| **Doctor** | Grades MCP setups on security, cost, auth and reliability | In preview |
| **Orgroot Server** | Self-hosted dashboard for all machines and AI cost by team | In preview |
| **Brain** | Company context as cards on an org tree, served over MCP | Planned |
| **Guard** | Notice-period access, leak detection, Safe Paste | Planned |
| **Pulse** | Team progress and AI cost dashboards | Planned |

<!-- Keep this table honest: "In preview" only when tests cover it. -->

## Repository

| Path | What it is | License |
|---|---|---|
| [`packages/doctor`](packages/doctor) | The CLI | Apache 2.0 |
| [`apps/server`](apps/server) | Dashboard and ingest API | AGPL 3.0 |
| [`rules`](rules) | Check metadata as JSON | Apache 2.0 |
| [`design`](design) | Design kit: tokens, components, screens | Apache 2.0 |
| [`docs`](docs) | Self-hosting, configuration, errors, security, architecture | Apache 2.0 |

## Documentation

- [Self-hosting](docs/self-hosting.md): Docker Compose, running from source, TLS, backups, upgrades
- [Configuration](docs/configuration.md): every environment variable
- [Errors and limits](docs/errors.md): every error code the UI can show
- [Security model](docs/security.md) and [audit notes](docs/security/)
- [Architecture](docs/architecture.md)
- [Known limitations](docs/known-limitations.md)

## Community

<!-- TODO when Discussions is turned on for the repository:
- Questions and ideas: [GitHub Discussions](https://github.com/humbeaniket2006-max/ai-operating-layer/discussions)
-->
- Questions and bugs: [GitHub Issues](https://github.com/humbeaniket2006-max/ai-operating-layer/issues)
- Security reports: see [SECURITY.md](SECURITY.md). Please don't open public issues for vulnerabilities.
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md)

## License

Doctor, the rules and the design kit are [Apache 2.0](LICENSE). Orgroot Server is [AGPL 3.0](apps/server/LICENSE).
