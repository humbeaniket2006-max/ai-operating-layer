# Sign-in for the Claude apps: design

Status: built on 24 December 2026. Tested with a real Claude app on 25 December 2026. The official MCP client library signs in, reads a card and refreshes its token in the tests.

Claude on the web, desktop and mobile can't send a personal token. They connect with OAuth: Claude opens an
Orgroot page in the browser, the person confirms who they are, and Claude gets its own short-lived token.
Orgroot is both the MCP server and the authorization server.

## What the person does

1. In Claude, they add a custom connector with the address `https://<your server>/mcp`.
2. Claude opens Orgroot's "Connect" page (`design/screens/connect.html`).
3. They paste their personal token and choose Connect. Claude never sees that token.

## Decisions

| # | Topic | Decision | Why |
|---|---|---|---|
| 1 | Who the person is | They paste their personal token on the Connect page | No accounts, passwords or email to add. The admin already creates and revokes these tokens. |
| 2 | Revoking | An app's access belongs to the personal token it was connected with. Revoking that token, or marking the person as exited, cuts the app off at once. | One place to revoke, on the People page |
| 3 | Which apps | Only client IDs under `https://claude.ai/`, and only the redirect address `https://claude.ai/api/mcp/auth_callback`, both fixed in code | An authorization code can go nowhere else |
| 4 | Client documents | Orgroot does not download the client's metadata document. The addresses in 3 are pinned instead. | No outbound request that an attacker could steer (SSRF). The price: if Anthropic changes the address, Orgroot needs an update. The MCP specification says servers should download it, so this is a deliberate difference. |
| 5 | Claude Code | Keeps using a personal token in a header. Its `localhost` redirect is refused at first. | Any program on a computer can listen on localhost and pose as Claude Code |
| 6 | Registration endpoint | None | Open registration is deprecated in MCP 2026-07-28, and anyone could fill the database |
| 7 | Tokens | Random values, stored only as keyed hashes, like the other tokens | Can be revoked at once, unlike signed tokens (JWT) |

## Lifetimes

| Item | Valid for | Rules |
|---|---|---|
| Authorization code | 60 seconds | Works once. Bound to the client, the redirect address, the PKCE challenge and the resource. A second use revokes the connection. |
| Access token (`orgr_at_`) | 1 hour | Accepted by `/mcp` only |
| Refresh token (`orgr_rt_`) | 30 days from its last use | Replaced on every use. Using an old one revokes the connection. |

If an answer with a new refresh token is lost on the way, Claude tries the old one and the person has to
connect again. That is the price of noticing a stolen refresh token.

## Routes

| Route | Does |
|---|---|
| `GET /.well-known/oauth-protected-resource` and `.../mcp` | Names `<public URL>/mcp` and its authorization server |
| `GET /.well-known/oauth-authorization-server` | Endpoints, S256, public clients only, client ID documents supported, `iss` in answers |
| `GET /oauth/authorize` | The Connect page. An unknown client or redirect address gets an error page, never a redirect. |
| `POST /oauth/confirm` | Checks everything again, then the personal token, then redirects to Claude with the code, `state` and `iss` |
| `POST /oauth/token` | Exchanges a code or a refresh token. Form-encoded, at most 4 KB. |
| `POST /mcp` | Also accepts access tokens. Its 401 answer says where to find the metadata. |

## Threats

| Threat | Answer |
|---|---|
| A stolen code | PKCE with S256 is required, plus one use and 60 seconds |
| Someone else's site submits the form | The `Origin` check, and the form needs the personal token itself |
| The page inside a frame (clickjacking) | Already refused by `X-Frame-Options` and `frame-ancestors` |
| A token meant for another server | `resource` must be this server's `/mcp` address |
| A fake page that asks for the personal token | Not preventable by Orgroot. The page shows the server's address, and the guide says to paste the token only there. The admin can revoke it. |
| Someone sends a person the link of a sign-in they started in their own Claude account | Claude must check that `state` belongs to the browser that started the sign-in. Orgroot can't check it. The page tells people to close it if they didn't start from Claude. |
| Endless token requests that fill the database | 60 per minute for each personal token, then `429` with `slow_down` |
| A wrong server mixed in (mix-up) | `iss` in every redirect |
| Tokens in logs or addresses | Codes are in the redirect address, as OAuth requires, and die after one use. Tokens are never in an address or a log. |

The browser rule `form-action 'self'`, which every Orgroot page has, would block the redirect to Claude. The
Connect page alone also allows `https://claude.ai`.

**Privacy.** Expiry times in the database show roughly when a person's app was last active. Orgroot never
shows them, and deletes expired rows in a cleanup job.

## Before you open a server to the internet

Claude connects from Anthropic's servers, so the address must be public and use https. The admin sign-in then
becomes public too. Publish only the paths Claude needs; see [self-hosting](../self-hosting.md#connecting-the-claude-apps).

## Tests that must pass

- Wrong verifier, wrong client, wrong redirect address, wrong resource, expired code
- A code used twice and an old refresh token used again: both revoke the connection
- An old refresh token used again during a refresh: the connection still ends
- Revoked personal token and exited person: the app is refused at once
- Two parallel exchanges of one code, or of one refresh token: exactly one succeeds
- An access token does not open the dashboard or the upload API, and a refresh token does not open `/mcp`
- No code, token or verifier in the log
- A real Claude app returns a card. Run on 25 December 2026 with the Docker image behind a Cloudflare
  quick tunnel: sign-in works, a card comes back with its ID, and a restricted card stays hidden. How the app
  reacts to a revoked token was not observed; the tests cover the server's side.

## Not included

Company sign-in (Google, Microsoft, SAML), other AI apps with OAuth, a list of connected apps on the People
page, and scopes beyond reading cards.

## Sources

Read on 24 December 2026. Some pages were served as copies from October 2026.

- [MCP authorization, 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization), with its pages on client registration and security
- [Claude: authentication for connectors](https://claude.com/docs/connectors/building/authentication)
