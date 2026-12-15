# Doctor static core: security audit

Scope: `packages/doctor` (src, tests, fixtures) and `rules/`. First audit 2026-12-13; updated 2026-12-14 after the week-1 fix round (F4, F8, F9 fixed; load contexts, rules packaging, 1 MB cap, test lint); 2026-12-15 for `--upload` (I1 changed, I5 added).
Method: manual audit following the written steps in the task (the `/auditing-code-for-vulnerabilities`
and `/auditing-mcp-servers` skills were not installed). No semgrep or CodeQL (not on PATH, not installed).

## 1. Target model

**Assets**

- Secrets in the user's MCP configs (API keys, tokens, passwords in env, args, headers, URLs).
- The user's machine: no process, network or file side effects from running Doctor.
- Report integrity: scores, findings and exit code reflect the configs that were scanned.

**Actors**

- Local user running Doctor: trusted. Controls argv (`--json`, `--allowlist <path>`), env vars
  (`HOME`, `APPDATA`, `USERPROFILE`, `COPILOT_HOME`) and the global config files.
- Author of a project-level config in a cloned repo: untrusted. Controls the full content of
  `./.mcp.json`, `./.cursor/mcp.json`, `./.vscode/mcp.json`, `./.codex/config.toml`,
  `./.windsurf/mcp.json`, and can make any of those paths a symlink, FIFO or directory.

**Invariants**

| Id | Invariant |
| -- | --------- |
| I1 | Doctor never spawns a process. It makes no network call unless `--upload <url>` is passed, and then only to the given URL. |
| I2 | Doctor never writes outside its own stdout/stderr. |
| I3 | No secret appears unmasked in terminal, JSON, errors, stack traces or test snapshots. |
| I4 | A malicious config cannot crash, hang or falsify the report (hide its own findings or change other servers' scores). |
| I5 | An uploaded report holds no secret characters, home folder path, user name, host name or environment value. |

## 2. Coverage

| Component | Files | Depth | Notes |
| --------- | ----- | ----- | ----- |
| Discovery and file reading | `src/discover.ts` | full | Every path in `sources()`, lstat/stat/open/fstat sequence, 1 MB size cap (was 5 MB), parser error handling. |
| Normalization | `src/normalize.ts` | full | All four layouts, prototype keys, type coercion, `packageOf`, `project` (load context) and `loadedTogether`, which is bounded to 4 others per item so it stays linear (F7 class). |
| Checks (10) | `src/checks/*.ts` | full | Every regex timed on 100 KB inputs; evasion and message-leak review per check. |
| Scan pipeline, score | `src/scan.ts`, `src/score.ts` | full | Check isolation, note appending, sorting, per-hit severity override (F8). Rules are read from `dist/rules/` when built (copied by `pnpm build`) and from the repo's `rules/` when run from source; a test runs the built CLI copied outside the repo. |
| Upload | `src/upload.ts`, `src/privacy.ts` | full | URL and token rules, redirects, error text, what is removed before sending (section 2.1). |
| Output | `src/output.ts`, `src/cli.ts` | full | Sanitizer, JSON escaping, error path, exit codes, argv parsing. |
| Rule metadata | `rules/*.json` | full | Accuracy review in section 6. |
| Tests and fixtures | `test/**` | partial | Reviewed for real-home access and secret exposure only. `pnpm lint` now type-checks tests (`tsconfig.test.json`). Tests spawn `mkfifo` and `node dist/cli.js` (Doctor itself), write to the gitignored `test/.tmp/`, and one test copies `dist/` to an `os.tmpdir()` folder it deletes afterwards. That is test setup, not Doctor. A test keeps `src/` and `test/` ASCII-only (F9). |
| Dependencies | `jsonc-parser@3.3.1`, `smol-toml@1.9.1` | partial | Grepped for process, network, eval and file-write calls (none). Behaviour tested via `__proto__`, deep-nesting and TOML DoS tests. Not line-audited. |
| Dev dependencies | `typescript`, `vitest`, `@types/node` | excluded | Not shipped at runtime. Covered only by `pnpm audit`. |

Not covered:

- Real Windows execution. Windows paths are tested as pure path computation and as config content on macOS; UNC homes were traced only, not run.
- Non-UTF-8 files: they are decoded as UTF-8 with replacement characters, which is not a crash, but was not tested.
- Memory use on worst-case input: with the 1 MB cap, the largest hostile config (8,012 servers, all checks firing) completes in 0.97 s with a 19 MB JSON report and 218 MB peak RSS. At the old 5 MB cap it was 3.1 s, 90 MB of JSON and about 820 MB. Not a test: measured by hand with `/usr/bin/time -l`.
- version-drift still compares across all clients and projects by design (drift between clients is what it reports); only duplicate-server and shared-secret are limited to one load context.
- Behaviour of the MCP clients themselves: whether a client really loads a given file is out of scope.

### 2.1 `--upload` (2026-12-15)

`src/upload.ts` is the only file that uses the network; `src/cli.ts` calls it once, after the URL and
token are checked. Tests are in `packages/doctor/test/upload.test.ts`.

| Control | Behaviour |
| ------- | --------- |
| Destination | `<url>/api/v1/scans`, printed to stderr before sending. Redirects are refused, so the token and report can't be passed on to another host. |
| Transport | `https://` only; `http://` for `localhost` and `127.0.0.1`. URLs with credentials, a query or a fragment are refused without being echoed. |
| Token | Read from `ORGROOT_TOKEN` only; there is no flag, because other users can see a process's arguments. Never printed, also when malformed. |
| Server answers | Only `code`, `message` and `fix` are printed, with terminal escapes removed. Other bodies are never quoted. |
| Failure | Exit code 2. The local report is still printed. |

What the local report holds that could identify a person, and what `--upload` sends instead:

| Found in the report | Where | Sent as |
| ------------------- | ----- | ------- |
| Home folder, usually with the user name | `sourceFile`, `files[].path`, messages for `broad-fs-root` (lower-cased) and `config-invalid` (JSON-escaped) | `~` |
| `COPILOT_HOME`, `APPDATA` values | paths, when they are outside the home folder | `$COPILOT_HOME`, `%APPDATA%` |
| User name | server names, package names, paths outside the home folder | `<user>` |
| Host name | the URL host in `insecure-remote` messages, server names | `<host>` |
| First 4 characters of each masked secret | `plaintext-secret` messages | The type only, such as `GitHub token ****` |

Still sent by design: environment variable names (not values), server and package names, hosts of
remote servers that use plain http, and project paths outside a home folder. User and host names under
3 characters, or generic ones such as `root`, are left as they are. The server replaces home folders
with `~` again before storing.

## 3. Worklist summary

Pass 2 grep patterns were run over `packages/doctor/src` and `packages/doctor/test`, excluding fixtures. Every hit, plus every Pass 3 hunt, is listed below.

| # | Location | Class | Entry point | Verdict |
| - | -------- | ----- | ----------- | ------- |
| 1 | normalize.ts `commandName` replace | ReDoS | config `command` | traced-safe: anchored literal suffix |
| 2 | discover.ts BOM replace | ReDoS | config file | traced-safe: anchored literal |
| 3 | shell-chaining.ts `CHAIN.test` | ReDoS | args | traced-safe: no quantifier |
| 4 | broad-fs-root.ts `home.replace(/[\\/]+$/)` | ReDoS | env HOME | confirmed (F6), fixed |
| 5 | broad-fs-root.ts arg `.replace(/[\\/]+$/)` | ReDoS | args | confirmed (F6), fixed |
| 6 | plaintext-secret.ts `trivial` `/^\d+$/` | ReDoS | env/headers | traced-safe |
| 7 | plaintext-secret.ts `KNOWN_PREFIX` (3 call sites) | ReDoS | env, args, url | traced-safe: 100 KB test |
| 8 | plaintext-secret.ts `REFERENCE`, `SECRET_NAME` | ReDoS | env/header keys and values | traced-safe: 100 KB test |
| 9 | unpinned-package.ts `EXACT`, `PIP` | ReDoS | args | traced-safe: anchored, disjoint classes |
| 10 | output.ts `sanitize` (4 regexes) | ReDoS / terminal injection | all printed strings | traced-safe: 100 KB test |
| 11 | output.ts `renderJson` replace | terminal injection | all JSON strings | traced-safe |
| 12 | normalize.ts `Object.assign(headers, …)` | prototype pollution | headers / http_headers | traced-safe: null-prototype target and source |
| 13 | normalize.ts `{ ...p.source }` | prototype pollution | none (internal) | traced-safe |
| 14 | discover.ts `p.join(…spread)` | path | env HOME/cwd | traced-safe |
| 15 | discover.ts `JSON.parse` | prototype pollution / leak | config file | traced-safe: `__proto__` becomes an own key; error text never used |
| 16 | cli.ts `JSON.parse` allowlist | leak | `--allowlist` file | traced-safe: error text never used (test) |
| 17 | scan.ts `readJson` rules | integrity | repo `rules/` | traced-safe: trusted files, validated shape |
| 18 | scan.ts spreads (findings, ctx) | prototype pollution | none | traced-safe |
| 19 | output.ts spread of errors | none | internal | traced-safe |
| 20 | unpinned-package.ts words spread | none | args | traced-safe |
| 21 | score.ts spread | none | internal | traced-safe |
| 22 | version-drift.ts Set spread | none | args | traced-safe |
| 23 | cli.ts `err.message` to stderr | secret leak | argv, internal errors | traced-safe: only parseArgs (user argv) and Doctor-authored messages reach it; sanitized |
| 24 | cli.ts `process.stdout/stderr` | I2 | none | traced-safe: only writes |
| 25 | test `execFileSync("mkfifo")` | I1 | test setup | traced-safe: tests only, not shipped |
| 26 | test `writeFileSync` ×7, `chmodSync`, `symlinkSync`, `truncateSync` | I2 | test setup | traced-safe: gitignored `test/.tmp/`, removed after tests |
| 27 | test `console.log` timing | leak | none | traced-safe: counts only |
| 28 | test `JSON.parse`, spreads | none | tests | traced-safe |
| 29 | jsonc-parser `parse` sets `obj[key]` | prototype pollution | `.vscode/mcp.json` | traced-safe: Doctor uses `parseTree` plus its own null-prototype conversion (test) |
| 30 | smol-toml table `[mcp_servers.__proto__]` | prototype pollution | `.codex/config.toml` | traced-safe: test passes |
| 31 | Server names `__proto__`, `constructor`, `prototype` in JSON/JSONC/TOML | prototype pollution | all formats | traced-safe (test) |
| 32 | shell-chaining flag forms and wrappers | report falsification | args | confirmed (F1), fixed |
| 33 | `packageOf` ignores `--package=`, `-p`, `--package` | report falsification | args | confirmed (F1 variant), fixed |
| 34 | insecure-remote `startsWith("http://")` | report falsification | url | confirmed (F2), fixed |
| 35 | broad-fs-root exact-string match | report falsification | args | confirmed (F3), fixed |
| 36 | not-on-allowlist matches by name only | report falsification | server name | confirmed (F4), fixed |
| 37 | Messages echo package specs with credentials | secret leak | args | confirmed (F5), fixed |
| 38 | duplicate-server / version-drift n×n messages | DoS (crash) | many servers | confirmed (F7), fixed |
| 39 | Zero-width characters not stripped | display spoofing | server names | confirmed (F8, low), fixed (U+2028/U+2029 still pass, see F8) |
| 40 | FIFO, symlink to FIFO, `/dev/zero`, directory, >1 MB, EACCES, dangling symlink | hang / crash | any config path | traced-safe (tests) |
| 41 | File swapped between stat and open | hang / TOCTOU | any config path | traced-safe: `O_NONBLOCK` plus ino/dev recheck |
| 42 | Deep nesting (200,000 `[`) | crash | all parsers | traced-safe: RangeError caught (test) |
| 43 | Parse errors echo content (Node `JSON.parse`, smol-toml code frames) | secret leak | all parsers | traced-safe: messages never used (test with secret in malformed file) |
| 44 | A check that throws drops its findings for all servers | report falsification | any | traced-safe: no throwing path found on validated input; if one occurs it is reported in `errors` and the exit code is 2, not silent |
| 45 | Uncaught exception stack traces | secret leak | any | traced-safe: `main` catches everything and prints the message only |
| 46 | Short secrets (<8 chars) | secret leak | env | traced-safe: `****` (test) |
| 47 | Secrets in URLs (userinfo, `?token=`) | secret leak | url | traced-safe: flagged and masked; servers list never prints URL, args, env or headers (test) |
| 48 | Authorization header literals | secret leak | headers | traced-safe for leakage (headers are never printed). Detection gap for non-Bearer values noted in section 6 |
| 49 | APPDATA unset, UNC home, mixed separators | crash / wrong path | env | traced-safe: APPDATA unset is tested; UNC traced via `path.win32.join`; separators tested in `commandName` |
| 50 | `./.mcp.json` counted for two clients | report falsification | `.mcp.json` | traced-safe: parsed once (test) |
| 51 | Hostile config at the size cap through the whole CLI | DoS | project config | traced-safe: 0.97 s, 218 MB at 1 MB (see section 2) |
| 52 | Literal bidi and BOM characters inside source regexes and test strings | Trojan Source / review integrity | repo source | confirmed (F9), fixed |

| Verdict | Count |
| ------- | ----- |
| traced-safe | 41 |
| confirmed | 11 entries, 9 findings (F1 to F9), all fixed |
| needs-PoC | 0 |

## 4. Findings

Every fixed finding has a regression test, in `packages/doctor/test/audit.test.ts` unless noted. Each test was run before its fix and failed: F1 flagged 1 of 4, F2 0 of 3, F3 0 of 8, F5 leaked `FAKEtoken`, F6 took 17.9 s, F7 crashed the worker out of memory, F4's checks test flagged nothing for a spoofed name, F8 produced no finding and printed the characters, and F9's test failed on `src/output.ts` (U+061C).

### F1: shell-chaining and package detection bypassed by flag forms (high, I4): fixed

- **Entry point:** project config `command`/`args` (untrusted author controls all of it).
- **What broke:** `bash -lc "…"`, `sh -ec`, `env bash -c "…"` and `cmd.exe /S /C` were not flagged as shell execution. A shell command with no `; && || |` produced no finding at all. `npx --package=<typo> bin` hid the package from typosquat, unpinned-package, version-drift and duplicate-server.
- **Why no control stopped it:** shell flags were matched as exact strings, only on `command`; the package was taken as the first non-flag argument.
- **Fix:** look for the shell in every word (command and args), accept combined short flags (checked without a regex), and read `-p`, `--package` and `--package=` in `packageOf`.
- **Repro / test:** `F1 shell-chaining and package-flag evasion` (3 tests).

### F2: insecure-remote bypassed by `http:host` and `http:\\host` (medium, I4): fixed

- **Entry point:** project config `url`/`serverUrl`.
- **What broke:** WHATWG URL parsing, which Node clients use, reads `http:evil.example` and `http:\\evil.example` as `http://evil.example`, but the check required the literal prefix `http://`.
- **Fix:** parse with `new URL` and test `protocol === "http:"`. Fall back to a prefix check only when parsing fails.
- **Repro / test:** `F2 insecure-remote URL spellings`.

### F3: broad-fs-root bypassed by equivalent spellings (medium, I4): fixed

- **Entry point:** project config `args`.
- **What broke:** `/.`, `//`, `~/.`, `C:\.`, `C:\\`, `--root=/`, `--allowed-dir=~` and `<home>/.` were not recognised as roots.
- **Fix:** compare a normalized path (lower case, unified separators, `.` and empty segments dropped, value after `=` for flags), built with `split`, not a regex.
- **Repro / test:** `F3 broad-fs-root equivalent spellings`.

### F4: --allowlist matched server names only (medium, I4): fixed

- **Entry point:** project config server name (key).
- **What broke:** a malicious project config could name its server `github` and pass `not-on-allowlist`, whatever command, package or URL it ran.
- **Fix:** allowlist entries are now `{"name", "package"}` or `{"name", "url"}`. A server passes only if its name AND its npx/uvx package (or its URL, compared after WHATWG normalization) match. Name-only, empty or mixed entries are rejected with a clear error and exit code 2.
- **Limit:** stdio servers not launched through npx/uvx have no package, so they can never pass the allowlist (`// shortcut:` in `not-on-allowlist.ts`).
- **Tests:** `F4 allowlist cannot be passed by name alone > flags a project server named github that runs a different package` (audit.test.ts); `not-on-allowlist > passes only when name AND package (or url) match` (checks.test.ts); `cli end to end > --allowlist rejects name-only entries with a clear error and exit 2` (cli.test.ts).

### F5: package specs with credentials printed unmasked (high, I3): fixed

- **Entry point:** config `args` (user's own or untrusted).
- **What broke:** `pip install git+https://user:TOKEN@github.com/x/y` and `npx -y git+https://TOKEN@github.com/x/y` put the token in the unpinned-package message (terminal and JSON). The same name fed the typosquat and version-drift messages.
- **Why no control stopped it:** only plaintext-secret masks values; other checks built messages from raw specs.
- **Fix:** `stripCredentials` (drop URL userinfo and query) applied in `packageOf` (all package-based checks) and to the pip message.
- **Repro / test:** `F5 secrets in package specs never reach messages`.

### F6: quadratic regex on trailing separators (high, I4 hang): fixed

- **Entry point:** project config `args` (also `HOME`, trusted).
- **What broke:** `/[\\/]+$/` backtracks quadratically: 30 KB of `/` took 0.6 s, 100 KB took 17.9 s per argument.
- **Fix:** removed. Path normalization is now `split`-based (see F3).
- **Variants searched:** every other regex in `src/` (worklist items 1 to 11). No other unanchored `X+$` or nested quantifier.
- **Repro / test:** `F6 linear-time trailing-separator handling`.

### F7: n×n message building crashes on many duplicate servers (high, I4 crash): fixed

- **Entry point:** project config with thousands of entries of the same server (8,000 still fit inside the 1 MB cap).
- **What broke:** duplicate-server listed every other copy in every message, and version-drift listed every other version. 20,000 copies ran Node out of memory.
- **Fix:** list at most 3 others plus "and N more" ("and more" in duplicate-server since load contexts), using a bounded loop.
- **Variants searched:** shared-secret (count only, safe), scan note lookup (Map, safe), output (linear).
- **Repro / test:** `F7 many duplicate servers` (50,000 copies under 2 s).

### F8: invisible Unicode not stripped from terminal output (low, report integrity): fixed

- **Entry point:** project config server name.
- **What broke:** zero-width characters passed through `sanitize`, so `github\u200b` displayed as `github`.
- **Fix:** terminal output strips U+200B to U+200D, U+2060 and U+FEFF (JSON escapes them as `\uXXXX`, data unchanged). A server name containing one gets a finding under the existing `typosquat` rule id (closest: a look-alike name), at severity medium via a per-hit override (the rule itself stays high), category security. The typosquat distance check compares the name with those characters removed, so one spoof is one finding.
- **Still passes:** U+2028/U+2029 line separators (not in the fix scope).
- **Tests:** `F8 invisible characters in server names` (2 tests).

### F9: literal bidi and BOM characters in Doctor's own source (medium, review integrity): fixed

- **Entry point:** the repository itself (not a config). Found while fixing F8.
- **What broke:** `src/output.ts` and `src/discover.ts` contained literal U+061C, U+200E/F, U+202A to U+202E, U+2066 to U+2069 and U+FEFF inside regex literals, and `test/cli.test.ts` inside strings. They were introduced by the editing tool turning `\uXXXX` escapes into characters. Behaviour was correct, but reviewers could not see what the regexes matched (Trojan Source class).
- **Fix:** every non-ASCII character in `src/` and `test/` rewritten as a `\uXXXX` escape.
- **Test:** `source hygiene (Trojan Source class) > src/ and test/ .ts files are ASCII only`.

## 5. pnpm audit

`pnpm audit` and `pnpm audit --json` (pnpm 12.29.0, 2026-12-13): **0 advisories** (info 0, low 0, moderate 0, high 0, critical 0).

Other dependency checks on the same date:

- **Versions:** `jsonc-parser@3.3.1`, `smol-toml@1.9.1` (≥ 1.9.0), `vitest@5.1.2` (≥ 5.0.0-rc.2), `typescript@7.0.2`, `@types/node@26.6.12`.
- **Lifecycle scripts:** no dependency has `preinstall`, `install` or `postinstall`. `lightningcss` and `tinyexec` declare `prepare`, which does not run for registry installs. `pendingBuilds` is empty.
- **Lockfile:** all 104 `resolution` entries carry `integrity: sha512-…` and none points to a tarball outside the default registry, so every package resolves from registry.npmjs.org.
- **Release age:** `minimumReleaseAge: 1440` is set in `pnpm-workspace.yaml`.
- **TOML DoS:** 8,000 commented lines plus one key, and a malformed comment at the end of the file, both parse or fail in under 1 s (`TOML DoS (smol-toml advisory class)` tests).

## 6. MCP coverage (report only, no new checks)

| Checklist area | Covered by check id | Static possible? | Needs --live (week 2) | Out of scope for Doctor |
| -------------- | ------------------- | ---------------- | --------------------- | ----------------------- |
| Tool description injection | none | No: descriptions come from the running server | Yes: list tools and scan descriptions | |
| Parameter schemas | none | No | Yes: inspect `tools/list` schemas | |
| Sinks (shell, path, SQL, SSRF) | shell-chaining (launch command only), broad-fs-root (path scope only) | Partly: only how the server is launched | Partly: tool names/schemas hint at sinks | Server source-code review |
| Auth on every request | insecure-remote (transport only), plaintext-secret | Partly: whether credentials are configured and how they are stored | Yes: unauthenticated request test | Server-side enforcement |
| OAuth token passthrough and audience validation | none | No | Partly: inspect metadata endpoints | Server implementation |
| Resource exposure | broad-fs-root | Partly: filesystem roots in args | Yes: `resources/list` | |
| Transport: TLS | insecure-remote | Yes | No | Certificate validation of the server |
| Transport: deprecated SSE | none (transport is recorded as `sse`, but not flagged) | Yes | No | |
| Transport: localhost DNS rebinding | none | No: depends on the server's Host/Origin checks | Yes | |
| Least privilege: filesystem scope | broad-fs-root | Yes (roots only) | No | |
| Least privilege: write access, network | none | No: not expressed in client configs | Partly: tool list | |
| stdio env secret inheritance | plaintext-secret (literal env values only) | Partly: Doctor cannot see what the client passes from the parent environment | No | Client behaviour |
| Cross-server description injection | none | No | Yes: compare descriptions across servers | |
| Update / rug-pull risk | unpinned-package, version-drift, typosquat | Yes for npx/uvx/pip | Yes: detect changed tool descriptions over time | |

Message and fix-hint accuracy against the checklist (misleading or incomplete rules):

- **plaintext-secret:** the description says it finds secrets "in env, args, headers or the URL", but an `Authorization` header with a non-Bearer literal (`Basic …`, raw token) is only found if it has a known prefix. Names like `PASS`, `PWD` and `CREDENTIALS` are not matched.
- **unpinned-package:** covers `npx`, `uvx` and `pip` only. `pnpm dlx`, `bunx`, `yarn dlx`, Docker image tags (`:latest`) and remote servers, which can change at any time, are not covered, so a clean result does not mean "no rug-pull risk". The fix hint suggests pinning a version; pinning does not protect against a remote server changing its tools.
- **typosquat:** every entry in `rules/known-servers.json` now has a `source` URL and was confirmed on npm or PyPI on 2026-12-14. 11 of the 23 packages are deprecated on npm (10 archived `@modelcontextprotocol/server-*` packages and `@stripe/mcp`). They stay as typosquat targets because they are still installed, but the rule must not be read as recommending them.
- **insecure-remote:** the hint says plain `http://` is acceptable for localhost. That holds for transport encryption, but a localhost server can still be exposed to DNS rebinding, which Doctor cannot see.
- **duplicate-server:** now compares only within one load context (one client's global config plus one project), so copies in different clients or different projects are no longer flagged. For remote URLs a copy is a separate connection, not a process; the description now says so.
- **not-on-allowlist:** matches name AND package or URL since F4. Stdio servers without an npx/uvx package cannot be allowlisted.
- **shared-secret:** now compares only within one load context, so the same secret in two different clients is no longer reported (task decision, week 1). That is narrower than the original "reused across clients" intent; the rule text was updated to match. The OWASP id MCP10 was assigned by the task; MCP01 (token mismanagement) may be the closer category. Mapping not verified.
- **shell-chaining:** the chaining-character branch also fires on legitimate `|` in args (for example regex arguments), so some findings are false positives.
