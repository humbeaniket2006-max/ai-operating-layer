# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this
project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- `orgroot doctor`: read-only scan of MCP configs for Claude Code, Claude Desktop, Cursor,
  Codex, VS Code and Windsurf, with 10 static checks and Security, Cost, Auth and Reliability
  scores. Flags: `--json`, `--allowlist <file>`.
- Allowlist entries match on name and package, or name and URL.
- Check metadata in `rules/`, with a source URL for every known server.
- Static security audit of Doctor in `docs/security/doctor-static-audit.md`.
- AGPL-3.0 license for the upcoming server in `apps/server/LICENSE`.
- CI workflow: build, lint and test on Node 22 and 24.

### Changed

- The project is named Orgroot. The CLI package is `@orgroot/doctor` and the command is
  `orgroot doctor` (previously a placeholder name).
