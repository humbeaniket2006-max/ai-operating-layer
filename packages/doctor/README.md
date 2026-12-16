# Orgroot Doctor

Finds keys stored in plain text and risky launch commands in the MCP configs of Claude Code, Claude Desktop,
Cursor, Codex, VS Code and Windsurf, and grades the setup out of 100.

```bash
npx @orgroot/doctor doctor
```

Or install the `orgroot` command:

```bash
npm install -g @orgroot/doctor
orgroot doctor
```

Requires Node 22 or newer.

| Flag | What it does |
|---|---|
| `--json` | Prints the report as JSON |
| `--allowlist <file>` | Reports servers that are not in this JSON list |
| `--upload <url>` | Also sends the masked report to your own Orgroot Server, with the token in `ORGROOT_TOKEN` |

Exit codes: `0` no critical findings, `1` at least one, `2` Doctor could not run or the upload failed.

A scan is read-only: it starts no MCP server, writes nothing, and makes no network call unless you pass `--upload`.
Secret values are masked in every output.

[Checks and grades](https://github.com/humbeaniket2006-max/ai-operating-layer#what-doctor-checks) ·
[Known limitations](https://github.com/humbeaniket2006-max/ai-operating-layer/blob/master/docs/known-limitations.md) ·
[Security](https://github.com/humbeaniket2006-max/ai-operating-layer/blob/master/SECURITY.md)
