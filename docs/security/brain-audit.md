# Brain: security audit

Date: 2026-12-25. Scope: everything Brain added to `apps/server`: the access rule and migrations `0004` to `0007`,
`/mcp`, sign-in for the Claude apps, personal tokens, and the Brain and People pages with their API routes. The code
is `70de591`, before the fixes to F1 and F2.

Method: manual review with the written steps of the `/auditing-mcp-servers` and `/auditing-code-for-vulnerabilities`
skills, then attempts to break the built server on Postgres 16. No static analyzer was used. The review was done by
the same AI assistant that wrote the code, so it is not an independent audit.

## 1. Target model

**Assets:** the cards, who may read them, personal tokens, and the tokens of connected apps.

**Attackers:** a person who wants cards above their level or from another team; someone who has left; someone with a
stolen token or code; a website that a person visits; text inside a card.

| Id | Invariant | Result |
|---|---|---|
| B1 | A person's AI tools get only the cards the access rule allows | Holds |
| B2 | Revoking a token or marking a person as exited ends access at once, and for good | Holds. F1 broke "for good" in a rare case. |
| B3 | A hidden card and a missing card can't be told apart by the answer | Holds for the content. O1 is about its timing. |
| B4 | No search text, card text or token in a log. No usage of one person is stored. | Holds |
| B5 | An admin sees everything a card tells an AI tool | F2 broke it |

## 2. Findings

| Id | Severity | Finding | Status |
|---|---|---|---|
| F1 | Low | A token created while its person was being marked as exited stayed valid after a return | Fixed |
| F2 | Low | A card could hold text that nobody sees but an AI tool reads | Fixed |
| E1 | Medium | A stolen refresh token used during a normal refresh could keep the connection alive | Fixed in `ed68152`, before release |
| E2 | Low | Token requests had no limit, so one user could fill the database | Fixed in `ed68152`, before release |
| E3 | Low | A batch of messages counted as one request and got around the limit | Fixed in `7769b33`, before release |
| O1 to O7 | Low | See section 3 | Open, with reasons |

E1 to E3 were found in the reviews after each build phase.

### F1. A token that outlives an exit (Low)
- **Was at:** `apps/server/lib/people.ts`, `createPersonalToken()`.
- **Repro:** mark a person as exited in one transaction and create a token for them before it ends. The token was
  made after the others were revoked. It didn't work while the person was exited, but did if they came back.
- **Fix:** creating a token waits for a change of the same person, then checks the status again.
- **Test:** `test/mcp.test.ts`, "a token created while the person is being marked as exited is refused".

### F2. Invisible text in a card (Low)
- **Was at:** `apps/server/app/api/cards/route.ts`.
- **Repro:** paste text with Unicode tag characters (U+E0000 to U+E007F) into a card. The dashboard shows nothing, but
  `/mcp` delivers them, and they can spell out instructions. An admin could paste them unknowingly from a website.
- **Fix:** these characters are removed when a card is saved. Cards saved before the fix, or with SQL, keep them.
- **Test:** `test/brain-pages.test.tsx`, "saves, changes and deletes a card".

## 3. Open, with reasons

| Id | Issue | Why it stays open |
|---|---|---|
| O1 | Card IDs are counted up, so gaps show that other cards exist. In the database, a hidden card takes about 70 microseconds longer than a missing one. | It tells that a card exists, not what it says. |
| O2 | A card can contain instructions in plain words. The server tells the AI tool to treat cards as information, but can't enforce it. | Only the admin writes cards. Orgroot decides which cards an AI tool gets, not what the tool then does. |
| O3 | A key is recognized only in known formats. "The password is ..." is saved. | Plain words can't be recognized reliably. |
| O4 | A card shared with another team shows its own team's path to that team. | The AI tool needs it to say where a rule comes from. Choose team names with that in mind. |
| O5 | Personal tokens don't expire. | The admin revokes them. An app's access does expire. |
| O6 | The connect command puts the token into the shell history and Claude Code's settings file. | It is how Claude Code takes a header. The token reads one person's cards and can be revoked. |
| O7 | Restoring an old backup also restores tokens that were revoked, and people who had exited, since then. | A restore does what it says. The [guide](../self-hosting.md#backups) says to check both afterwards. |

## 4. Coverage

| Area | What was checked | Result |
|---|---|---|
| Access rule | Every mix of level, label, status and position, in tests; four people on the built server | No finding |
| Mixing people up | 216 answers to four people on 12 parallel connections | Each person got only their own cards |
| Tool input | SQL in a search, a text or huge number as an ID, extra arguments such as `personId` and `role` | Refused, ignored or treated as words |
| Tools | Two, both read-only. Descriptions match what they do. No resources or prompts. | No finding |
| Route guard | 26 paths (encoded, doubled, dot segments) with 5 methods, signed out, with a personal token, and with 3 headers that have bypassed such guards elsewhere | Nothing served, nothing changed |
| Tokens | Creation, hashing, lookup, revocation, use in the wrong place | F1 |
| Sign-in for the Claude apps | The list in [brain-oauth.md](brain-oauth.md#tests-that-must-pass), in tests; the Connect page in Chrome | E1, E2 |
| Token passthrough, SSRF | The server sends a caller's token nowhere, and Brain makes no outbound request | No finding |
| Other sites | Origin check on `/mcp`, the Connect form and the pages' API routes | No finding |
| Logs | Read after all of the above | No token, search or card text |
| Dependencies | `pnpm audit`, 2026-12-25 | No known vulnerabilities |

**Not checked**

- Cursor and Codex. A real Claude app was tested after the audit, on 2026-12-25; see [brain-oauth.md](brain-oauth.md#tests-that-must-pass).
- How well a model answers from cards, or resists instructions in one.
- Postgres 13 to 15, Supabase, and a real reverse proxy with the path list.
- Load from many people at once, and timing measured over a network.
