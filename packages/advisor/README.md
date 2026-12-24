# Orgroot Advisor

Tells you which AI model to use for a coding task, and at what effort level, before you start. It is an MCP server, so you
ask from Claude Code, Claude Desktop, Codex, Cursor or Antigravity.

It only recommends. It never switches the model, runs the task, calls an AI model or sends the task text anywhere. You choose.

**Use it before you start.** The model that is already running answers your question, so asking costs a little on that model.
Any saving starts when you switch for the work that follows.

**It stays with the models you are on.** In Claude apps it suggests only Claude models, in Codex only GPT models and in
Antigravity only Gemini models. It knows from the name the app gives when it connects. Cursor offers several companies'
models, so there the calling model says which it is, or Advisor asks you. DeepSeek, Grok and Mistral work the same way.

| Work | Claude | GPT | Gemini |
|---|---|---|---|
| Small: a typo, a rename | Haiku 5.5 | Luna | Helium in Antigravity, Flash-Lite elsewhere |
| Everyday: a feature, tests | Sonnet 5.6 | Sol | Helium |
| Hard or risky: a race condition, payments | Opus 5.6 | Astra | Neon |

| Work | DeepSeek | Grok | Mistral |
|---|---|---|---|
| Small | V4.1 Flash | Grok 4.7 | Mistral 5 Nano |
| Everyday | V4.1 Flash | Grok 4.7, with a warning | Mistral 5 Flash, with a warning |
| Hard or risky | V4.1 Flash, with a warning | Grok 4.7, with a warning | Mistral 5 Flash, with a warning |

The warning means no model from that company scored high enough for that level of work. You still get its strongest one.

## Example

```text
$ npx @orgroot/advisor@0.1.0 pick "Find a race condition in the job queue" --client claude-code
Use claude-opus-5-6 at high effort (medium confidence). Rated high complexity, low risk and low context size from the
words in the task. Claude Opus 5.6 is the smallest available model for this level of work. It scored 59 out of 100 in
coding tests at this effort, at about $2.06 a task. Cheaper: claude-opus-5-6 at medium. Less reasoning: fewer checks
before it answers. In coding tests it scored 58 against 59, at about $1.64 a task instead of $2.06. To switch: Run
/model claude-opus-5-6, then /effort high.
```

The real output is one line. In an app, ask: "Which model should I use to add a date filter to the orders table?"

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
| `client` | `claude-code`, `claude-desktop`, `codex`, `cursor` or `antigravity`. Only needed to ask about an app other than the connected one. |
| `provider` | `anthropic`, `openai`, `google`, `deepseek`, `xai` or `mistral`. Answers stay within it. |
| `available_models` | The models you can use. Nothing else is recommended. |
| `priority` | `cost`, `balanced` (default) or `quality` |
| `complexity`, `risk`, `context_size` | `low`, `medium` or `high`, rated by the calling model. These replace the estimate from the text. |

It returns `model`, `effort`, `reason`, `cheaper_option`, `confidence`, `how_to_switch` where the steps are confirmed,
`catalog_date` and `warnings`. A task that is too vague gets one question back instead.

## How it decides

The same input gives the same answer until the catalog changes or passes 60 days old.

1. It keeps only the models of the company you are on.
2. It takes the ratings supplied, or estimates them from English words in the task.
3. Complexity and priority set the model step and the starting effort.
4. Medium risk needs at least step 2 and medium effort. High risk needs step 3 and at least high effort, whatever the priority.
   If none of your `available_models` reaches that, it names the strongest one, with low confidence and a warning.
5. Effort goes up to the first level with a score of at least 45 for step 2 or 50 for step 3, if the model has one.

| Priority | Low complexity | Medium | High |
|---|---|---|---|
| `cost` | step 1, low | step 2, low | step 3, medium |
| `balanced` | step 1, low | step 2, medium | step 3, high |
| `quality` | step 2, medium | step 3, high | step 3, xhigh |

Work rated high for both complexity and risk gets at least `xhigh` effort where the model has it. A high context size needs at least step 2.

The steps follow the [Artificial Analysis Coding Agent Index](https://artificialanalysis.ai/agents/coding-agents/comparisons/claude-code-vs-codex),
which gives each model a score out of 100 and an average API cost per task. Five models are used only when nothing else
you have is strong enough:

- **Claude Fable 5.2** scored no higher than Opus 5.6 at any effort level, at a higher cost per task.
- **GPT-6.1 Terra** scored the same as Sol at max effort and cost more per task.
- **Gemini 4 Carbon** scored the same as Neon at high effort, at more than twice the cost per task.
- **DeepSeek V4 Pro** costs over three times as much per token as V4.1 Flash, and has no score.
- **Mistral Large 4** scored lower than Mistral 5 Flash, at twice the cost per task.

Models, prices, scores, effort levels and their sources are in [`rules/models.json`](../../rules/models.json).
To update a model, change its entry and set `verified_on` to the day you checked the source.

## Limits

- **It can miss risky work.** Without ratings it only matches English words. Rate `risk` yourself when a mistake could do harm.
- **One benchmark decides the steps.** It uses hard, multi-step tasks, so it says little about small ones. Your own code may give a different order.
- **Some scores are missing.** Haiku, Luna, Terra and the Mistral 5 models have a score at max effort only, Grok at xhigh only, and Flash-Lite and
  DeepSeek V4 Pro have none.
- **Mistral 5 Nano and Flash** always get max effort. It is the only level we could confirm.
- **Meta's Muse models are not included.** We could not confirm a current price.
- **The score limits (45 and 50) are our choice.**
- **Prices are API list prices.** Subscription limits and credits work differently, so the lowest-priced model may not use the least of your plan.
- **Cost per task is an average** over the benchmark, not a quote for your task.
- **Your plan may not include a model or effort level.** Pass `available_models` to rule models out.
- **Cursor:** the steps for changing effort could not be confirmed, so `how_to_switch` is left out.
- **Antigravity:** its Claude models are left out, because their effort levels are not documented there.
- After 60 days without an update to the catalog, every answer carries a warning.
