#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { loadCatalog } from "./catalog.js";
import { recommend, toLine } from "./recommend.js";
import { createServer, InputSchema, MAX_TASK } from "./server.js";

const HELP = `usage: orgroot-advisor [pick "<task>" [--client <name> | --provider <name>] [--priority <name>] [--json]]

With no arguments, starts the MCP server on stdin and stdout.

  pick "<task>"      print a recommendation and exit
  --client <name>    claude-code, claude-desktop, codex, cursor or antigravity
  --provider <name>  anthropic, openai, google, deepseek, xai or mistral
  --priority <name>  cost, balanced (default) or quality
  --json             print the result as JSON
  -h, --help         show this help

It only recommends. It never switches the model, runs the task or makes a network call.
`;

export interface Io {
  argv: string[];
  stdout: { write(s: string): unknown };
  stderr: { write(s: string): unknown };
  serve(): void;
  now?: Date;
}

/** Returns the exit code: 0 ok, 2 wrong arguments or an internal error. */
export function main(io: Io): number {
  try {
    const { values, positionals } = parseArgs({
      args: io.argv,
      options: { help: { type: "boolean", short: "h" }, client: { type: "string" }, provider: { type: "string" }, priority: { type: "string" }, json: { type: "boolean" } },
      strict: true,
      allowPositionals: true,
    });
    if (values.help) {
      io.stdout.write(HELP);
      return 0;
    }
    if (io.argv.length === 0) {
      io.serve();
      return 0;
    }
    if (positionals[0] !== "pick" || positionals.length !== 2) throw new Error('expected: pick "<task>" (see --help)');
    const input = InputSchema.safeParse({ task: positionals[1], client: values.client, provider: values.provider, priority: values.priority });
    // The field only, never its value.
    if (!input.success) throw new Error(`invalid ${String(input.error.issues[0]?.path[0])} (see --help; a task can have up to ${MAX_TASK} characters)`);
    const result = recommend(input.data, loadCatalog(), io.now ?? new Date());
    io.stdout.write((values.json ? JSON.stringify(result, null, 2) : toLine(result)) + "\n");
    return 0;
  } catch (err) {
    // parseArgs repeats the argument it rejects, which could be task text.
    const usage = err instanceof Error && "code" in err && String(err.code).startsWith("ERR_PARSE_ARGS");
    io.stderr.write(`orgroot-advisor: ${usage ? "unknown or incomplete option (see --help)" : err instanceof Error ? err.message : "internal error"}\n`);
    return 2;
  }
}

const entry = process.argv[1];
if (entry && realpathSync(entry) === fileURLToPath(import.meta.url)) {
  process.exitCode = main({
    argv: process.argv.slice(2),
    stdout: process.stdout,
    stderr: process.stderr,
    serve() {
      const catalog = loadCatalog();
      serveStdio(() => createServer(catalog));
      process.stderr.write("orgroot-advisor: MCP server running on stdio\n");
    },
  });
}
