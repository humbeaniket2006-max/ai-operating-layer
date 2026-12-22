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

## Contributor License Agreement

Before a pull request can be merged, you sign the
[Orgroot Contributor License Agreement](CLA.md). A bot links to it on your
first pull request; you sign once and it covers your later contributions.

You keep the copyright to your work. The agreement lets the maintainer
distribute your contribution under the project's licences, and under other
licences in future.

## Licences

Each part of the repository has its own licence:

| Part | Licence |
| --- | --- |
| `apps/server` | AGPL-3.0-only |
| Everything else, including `packages/doctor` and `rules/` | Apache-2.0 |

## Good first contributions

- Config paths for another client (Cline, Continue, Zed): add discovery in
  `packages/doctor`, with fixtures for each platform.
- A new static check: one file in `packages/doctor/src/checks/`, one rule file
  in `rules/`, and a positive and a negative test.
- Running Doctor on Windows or an ARM machine and reporting what breaks.

Open an issue first for anything larger, so we can agree on the approach.
