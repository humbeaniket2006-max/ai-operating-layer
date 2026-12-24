# Brain

Brain keeps company knowledge as short cards. Each person's AI tools can search them, and get only the cards
that person may read. An admin manages cards and people in the dashboard; AI tools can only read.

## Set it up

1. **Settings:** add your teams. "Under" puts a team below another one.
2. **People:** add each person with a team and a level.
3. **Brain:** write cards. One fact or rule per card: up to 120 characters for the title, 2,000 for the body.
4. **People:** open a person, create a token, and give it to them only. It is shown once.

To check the result, choose a person under "View as" on the Brain page. It lists the cards their AI tools get.

## Who can read a card

All of these must hold:

| Rule | Detail |
|---|---|
| Team | The card belongs to the person's team or one above it, or is shared with their team or one above it. Level 5 also reads the teams below their own. |
| Level | High enough for the card's label |
| Status | Active or on notice. On notice, nothing above internal. |

| Label | Read by |
|---|---|
| Public | Every level |
| Basic | Level 2 and up |
| Internal | Level 3 and up |
| Confidential | Level 4 and up |
| Restricted | Level 5, only at the card's team or above it. Sharing has no effect. |

The levels are 1 Intern, 2 Fresher, 3 Junior, 4 Senior and 5 Manager.

Marking a person as exited revokes all their tokens. If they return, they need a new one.

A card past its "Valid until" date still comes up, with a warning. The Brain page lists these cards with their owners.

## Connect an AI tool

Use your server's address and the personal token. Over the internet, use https.

**Claude Code**

```bash
claude mcp add --transport http orgroot https://orgroot.example.internal/mcp \
  --header "Authorization: Bearer orgr_pt_..."
```

This writes the token to Claude Code's settings file. `claude mcp list` shows whether it connects.

**Cursor**, in `~/.cursor/mcp.json`, with the token in the environment variable `ORGROOT_BRAIN_TOKEN`:

```json
{
  "mcpServers": {
    "orgroot": {
      "url": "https://orgroot.example.internal/mcp",
      "headers": { "Authorization": "Bearer ${env:ORGROOT_BRAIN_TOKEN}" }
    }
  }
}
```

**Codex**, in `~/.codex/config.toml`, with the same variable:

```toml
[mcp_servers.orgroot]
url = "https://orgroot.example.internal/mcp"
bearer_token_env_var = "ORGROOT_BRAIN_TOKEN"
```

Connecting was tested with Claude Code 2.1.358. The Cursor and Codex settings follow their documentation and were not tested.
The Claude apps (web, desktop, mobile) need OAuth, which Brain doesn't have yet.

The tools are `search_cards` and `get_card`. Error codes are in [errors.md](errors.md), and what is stored in
[security.md](security.md).
