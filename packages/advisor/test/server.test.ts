import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// `pnpm test` builds first, so these run the CLI that would be published.
const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const cli = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });

describe("server over stdio", () => {
  const client = new Client({ name: "test", version: "0.0.0" });
  const transport = new StdioClientTransport({ command: process.execPath, args: [CLI], stderr: "pipe" });
  let stderr = "";
  beforeAll(async () => {
    transport.stderr?.on("data", (d) => (stderr += String(d)));
    await client.connect(transport);
  });
  afterAll(() => client.close());

  it("lists one read-only tool that says what it does not do", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["recommend_model"]);
    expect(tools[0]!.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    expect(tools[0]!.description).toContain("does not switch the model");
    expect(tools[0]!.inputSchema.required).toEqual(["task"]);
  });

  it("returns structured content and one line", async () => {
    const r = await client.callTool({ name: "recommend_model", arguments: { task: "Fix the rounding in the payment refund handler", client: "claude-code", priority: "cost" } });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toMatchObject({ status: "recommendation", model: "claude-opus-5-6", effort: "high", how_to_switch: "Run /model claude-opus-5-6, then /effort high." });
    const [block] = r.content as { type: string; text: string }[];
    expect(block!.text).toMatch(/^Use claude-opus-5-6 at high effort/);
    expect(block!.text).not.toContain("\n");
  });

  it("returns a question for a vague task", async () => {
    const r = await client.callTool({ name: "recommend_model", arguments: { task: "fix it" } });
    expect(r.structuredContent).toMatchObject({ status: "question" });
  });

  it.each([
    ["no task", {}],
    ["a task over the limit", { task: "a ".repeat(2001) + "end" }],
    ["an unknown client", { task: "Add a filter", client: "notepad" }],
  ])("rejects %s and keeps running", async (_, args) => {
    const failed = await client.callTool({ name: "recommend_model", arguments: args }).then((r) => r.isError === true, () => true);
    expect(failed).toBe(true);
    expect((await client.listTools()).tools).toHaveLength(1);
  });

  it("never logs the task text", async () => {
    await client.callTool({ name: "recommend_model", arguments: { task: "Add ZEBRAWORD to the parser" } });
    expect(stderr).toContain("running on stdio");
    expect(stderr).not.toContain("ZEBRAWORD");
  });
});

describe("the connected app decides the company", () => {
  /** Connects under the given name, as an app would, and asks for a hard task. */
  async function ask(name: string, args: Record<string, unknown> = {}) {
    const client = new Client({ name, version: "1.0.0" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [CLI], stderr: "ignore" }));
    try {
      return (await client.callTool({ name: "recommend_model", arguments: { task: "Find a deadlock in the queue", ...args } })).structuredContent;
    } finally {
      await client.close();
    }
  }
  it.each([
    ["claude-code", "claude-opus-5-6"],
    ["claude-ai", "claude-opus-5-6"],
    ["codex-mcp-client", "gpt-6.3-astra"],
    ["antigravity-client", "gemini-4-neon"],
  ])("%s gets %s", async (name, model) => expect(await ask(name)).toMatchObject({ model, how_to_switch: expect.any(String) }));

  it("asks in an app with models from several companies, or an unknown one", async () => {
    for (const name of ["cursor-vscode", "some-new-app"]) expect(await ask(name)).toMatchObject({ status: "question" });
  });
  it("uses the company the calling model gives, and keeps the app's steps", async () => {
    expect(await ask("cursor-vscode", { provider: "anthropic" })).toMatchObject({ model: "claude-opus-5-6" });
    expect(await ask("claude-code", { provider: "anthropic" })).toMatchObject({ how_to_switch: expect.stringContaining("/model") });
  });
  it("a DeepSeek model running in another company's app gets DeepSeek models", async () => {
    expect(await ask("claude-code", { provider: "deepseek", task: "Add a date filter to the orders table" })).toMatchObject({ model: "deepseek-flash", effort: "high" });
  });
  it("a user can still ask about another app", async () => {
    expect(await ask("claude-code", { client: "codex" })).toMatchObject({ model: "gpt-6.3-astra" });
    expect(await ask("claude-code", { provider: "openai" })).toMatchObject({ model: "gpt-6.3-astra" });
  });
});

describe("cli", () => {
  it("pick prints one line, or JSON with --json", () => {
    const r = cli("pick", "fix a typo in the README", "--client", "claude-code");
    expect(r).toMatchObject({ status: 0, stderr: "" });
    expect(r.stdout).toMatch(/^Use claude-haiku-5-5 at low effort .*\n$/);
    expect(JSON.parse(cli("pick", "fix a typo in the README", "--provider", "openai", "--json").stdout)).toMatchObject({ status: "recommendation", effort: "low" });
  });
  it("--help shows the usage", () => expect(cli("--help").stdout).toContain("usage: orgroot-advisor"));
  it.each([[["pick"]], [["start"]], [["pick", "Add ZEBRAWORD", "--client", "ZEBRAWORD"]], [["pick", "x", "--ZEBRAWORD"]]])("%j exits 2 without repeating the input", (args) => {
    const r = cli(...args);
    expect(r).toMatchObject({ status: 2, stdout: "" });
    expect(r.stderr).toMatch(/^orgroot-advisor: /);
    expect(r.stderr).not.toContain("ZEBRAWORD");
  });
});
