![Orgroot](design/images/scene-tablet.jpg)

# orgroot

Orgroot is a self-hosted toolkit for checking how a team's AI tools are set up. It runs on your
own machines and your own infrastructure: no accounts, no hosted service, no telemetry.

## Components

| Component | Path | Status | What it does |
| --------- | ---- | ------ | ------------ |
| Doctor | `packages/doctor` | Available | `orgroot doctor`: a read-only CLI that finds MCP configs and scores them |
| Server | `apps/server` | In development | Self-hosted dashboard and ingest API for Doctor results |
| Brain, Guard, Pulse | | Planned | |

## Doctor

Doctor reads MCP config files for Claude Code, Claude Desktop, Cursor, Codex, VS Code and
Windsurf: global configs in your home folder and project configs in the current folder. It runs
10 static checks and prints four sub-scores (Security, Cost, Auth, Reliability) and a headline
grade, which is the lowest sub-score.

Doctor is read-only. It never starts or connects to an MCP server, makes no network call unless you
pass `--upload`, never writes to config files, and masks secret values in its output.

### Run it

Requires Node 22 or newer and pnpm. Node 22 to 24 ships corepack, so run `corepack enable pnpm`;
on Node 25+ install corepack first (`npm install -g corepack`).

```sh
pnpm install
pnpm build
pnpm exec orgroot doctor                        # colour terminal report
pnpm exec orgroot doctor --json                 # same data as JSON
pnpm exec orgroot doctor --allowlist allow.json
ORGROOT_TOKEN=... pnpm exec orgroot doctor --upload https://orgroot.example.internal
```

`--upload` sends the report to your own Orgroot Server and nowhere else. The token comes from the
server's Machines page and is read only from `ORGROOT_TOKEN`. The URL must be `https://`, except for
localhost and 127.0.0.1. Before sending, your home folder becomes `~`, your user and host names are
removed, and a masked secret is sent as its type only, such as "GitHub token ****".

`--allowlist` takes a JSON array of entries that match a server by name and package, or by
name and URL:

```json
[
  { "name": "github", "package": "@modelcontextprotocol/server-github" },
  { "name": "sentry", "url": "https://mcp.sentry.dev/mcp" }
]
```

Exit codes: `0` no critical findings, `1` at least one critical finding, `2` usage or internal
error, or a failed upload.

Check metadata (title, OWASP MCP Top 10 id, severity, fix hint) lives in [`rules/`](rules/).
The security audit of Doctor is in
[`docs/security/doctor-static-audit.md`](docs/security/doctor-static-audit.md).

## License

Orgroot uses two licenses:

- Everything outside `apps/` is licensed under Apache-2.0, including the Doctor CLI
  (`packages/doctor`) and the check rules (`rules/`). See [LICENSE](LICENSE).
- The server (`apps/server`) is licensed under AGPL-3.0-only. See
  [apps/server/LICENSE](apps/server/LICENSE). If you run a modified server for others over a
  network, you must offer them its source.
