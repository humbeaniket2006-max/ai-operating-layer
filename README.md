# AI Operating Layer (PLATFORM)

An open-source monorepo of tools for running AI agents and MCP (Model Context
Protocol) setups on your own machine and in your team. "PLATFORM" is a
placeholder until the project name is chosen.

## Modules

| Module | Package             | Status      | What it does                                                   |
| ------ | ------------------- | ----------- | -------------------------------------------------------------- |
| Doctor | `packages/doctor`   | In progress | CLI that finds MCP configs, runs read-only checks, scores them |
| Brain  | (not created)       | Planned     |                                                                |
| Guard  | (not created)       | Planned     |                                                                |
| Pulse  | (not created)       | Planned     |                                                                |

## Doctor

Doctor reads MCP config files for Claude Code, Claude Desktop, Cursor, Codex,
VS Code and Windsurf (global configs in your home folder and project configs
in the current folder). It runs 10 static checks and prints four sub-scores
(Security, Cost, Auth, Reliability) and a headline grade, which is the lowest
sub-score.

Doctor is read-only. It never starts or connects to an MCP server, makes no
network calls, never writes to config files, and masks secret values in its
output.

### How to run

Requires Node 22 or newer and pnpm.

Node 22 to 24 ships corepack, so run `corepack enable pnpm`; on Node 25+ install corepack first (`npm install -g corepack`).

```sh
pnpm install
pnpm build
pnpm test
node packages/doctor/dist/cli.js            # colour terminal report
node packages/doctor/dist/cli.js --json     # same data as JSON
node packages/doctor/dist/cli.js --allowlist allowlist.json
```

`--allowlist` takes a JSON array of allowed server names, for example
`["github", "filesystem"]`.

Exit codes: `0` no critical findings, `1` at least one critical finding,
`2` internal error.

Check metadata (title, OWASP MCP Top 10 id, severity, fix hint) lives in
[`rules/`](rules/).

## License

Apache-2.0, see [LICENSE](LICENSE). Server modules (planned) will be licensed
AGPL-3.0; each such module will carry its own LICENSE file.
