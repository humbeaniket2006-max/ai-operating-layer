# Orgroot Advisor

Tells you which AI model to use for a coding task, and at what effort level, before you start. It is an MCP server, so you
ask from Claude Code, Claude Desktop, Codex, Cursor or Antigravity.

It only recommends. It never switches the model, runs the task, calls an AI model or sends the task text anywhere. You choose.

**Use it before you start.** The model that is already running answers your question, so asking costs a little on that model.
Any saving starts when you switch for the work that follows.

## Example

```text
$ npx @orgroot/advisor@0.1.0 pick "Fix the rounding in the payment refund handler" --client claude-code
Use claude-opus-5-6 at high effort (medium confidence). Rated medium complexity, high risk and low context size from the
words in the task. Claude Opus 5.6 is the lowest-priced option that clears the bar, which high risk raises. No cheaper
option is suitable. To switch: Run /model claude-opus-5-6, then /effort high.
```

The real output is one line. In a client, ask: "Which model should I use to add a date filter to the orders table?"

## Setup

Requires Node 22 or newer. Version 0.1.0 is not on npm yet, so these commands work once it is published. Until then, run
`pnpm install && pnpm build` in this repository and use `node` with the full path to `packages/advisor/dist/cli.js`.

**Claude Code**

```bash
claude mcp add orgroot-advisor -- npx -y @orgroot/advisor@0.1.0
```

**Codex**

```bash
codex mcp add orgroot-advisor -- npx -y @orgroot/advisor@0.1.0
```

**Claude Desktop, Cursor and Antigravity** use the same JSON:

```json
{
  "mcpServers": {
    "orgroot-advisor": {
      "command": "npx",
      "args": ["-y", "@orgroot/advisor@0.1.0"]
    }
  }
}
```

| Client | File |
|---|---|
| Claude Desktop | Settings > Developer > Edit Config opens `claude_desktop_config.json`. Restart the app afterwards. |
| Cursor | `~/.cursor/mcp.json`, or `.cursor/mcp.json` in a project |
| Antigravity | `~/.gemini/config/mcp_config.json` |

Keep the version pinned. Doctor reports unpinned packages.

## The tool: `recommend_model`

| Input | What it is |
|---|---|
| `task` | Required. Up to 4,000 characters. |
| `client` | `claude-code`, `claude-desktop`, `codex`, `cursor` or `antigravity`. Limits the answer to models that client offers. |
| `available_models` | The models you can use. Nothing else is recommended. |
| `priority` | `cost`, `balanced` (default) or `quality` |
| `complexity`, `risk`, `context_size` | `low`, `medium` or `high`, rated by the calling model. These replace the estimate from the text. |

It returns `model`, `effort`, `reason`, `cheaper_option`, `confidence`, `how_to_switch` where the steps are confirmed,
`catalog_date` and `warnings`. A task that is too vague gets one question back instead.

## How it decides

The same input gives the same answer until the catalog changes or passes 60 days old.

1. It takes the ratings supplied, or estimates them from English words in the task.
2. Complexity and priority set the lowest model tier and effort it will accept.
3. Medium risk needs at least tier 2 and medium effort. High risk needs at least tier 3 and high effort, whatever the priority.
   If none of your `available_models` reaches that, it names the strongest one, with low confidence and a warning.
4. It picks the lowest-priced model that qualifies, counting three input tokens for each output token.

| Priority | Low complexity | Medium | High |
|---|---|---|---|
| `cost` | tier 1, low | tier 2, low | tier 3, medium |
| `balanced` | tier 1, low | tier 2, medium | tier 3, high |
| `quality` | tier 2, medium | tier 3, high | tier 4, high |

Work rated high for both complexity and risk gets at least `xhigh` effort where the model has it. A high context size needs at least tier 2.

Models, prices, effort levels and their sources are in [`rules/models.json`](../../rules/models.json).
To update a model, change its entry and set `verified_on` to the day you checked the source.

## Limits

- **It can miss risky work.** Without ratings it only matches English words. Rate `risk` yourself when a mistake could do harm.
- **Tiers are our judgement**, not a benchmark or a vendor rating.
- **Prices are API list prices.** Subscription limits and credits work differently, so the lowest-priced model may not use the least of your plan.
- **Price is per token.** It does not predict how many tokens a task will use.
- **Your plan may not include a model or effort level.** Pass `available_models` to rule models out.
- **Cursor:** the steps for changing effort could not be confirmed, so `how_to_switch` is left out.
- **Antigravity:** its Claude models are left out, because their effort levels are not documented there.
- After 60 days without an update to the catalog, every answer carries a warning.
