# Contributing

## Setup

```sh
corepack enable pnpm
pnpm install
pnpm build
pnpm test
pnpm lint   # type-check
```

## Ground rules

- Doctor must stay read-only: no process spawning, no writes to config files, and
  no network calls except the one `--upload` makes to the URL the user passes. Pull requests that break this are not merged.
- Never print or store a secret value. Use the existing masking helper.
- Tests must not read your real home directory. Pass a fixture home dir,
  cwd, env and platform to discovery.
- New runtime dependencies need an issue first explaining why the Node standard
  library is not enough.
- Each check is one file in `packages/doctor/src/checks/` plus one metadata
  file in `rules/`, with at least one positive and one negative test.

## Pull requests

Keep them small and focused. Describe what changed and how you tested it.
Run `pnpm build && pnpm test && pnpm lint` before opening one.

By contributing you agree that your contribution is licensed under the
license of the part you change: AGPL-3.0-only for `apps/server`, Apache-2.0 for
everything else (including `packages/doctor` and `rules/`).
