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

describe("cli", () => {
  it("pick prints one line, or JSON with --json", () => {
    const r = cli("pick", "fix a typo in the README", "--client", "claude-code");
    expect(r).toMatchObject({ status: 0, stderr: "" });
    expect(r.stdout).toMatch(/^Use claude-haiku-5-5 at low effort .*\n$/);
    expect(JSON.parse(cli("pick", "fix a typo in the README", "--json").stdout)).toMatchObject({ status: "recommendation", effort: "low" });
  });
  it("--help shows the usage", () => expect(cli("--help").stdout).toContain("usage: orgroot-advisor"));
  it.each([[["pick"]], [["start"]], [["pick", "Add ZEBRAWORD", "--client", "ZEBRAWORD"]], [["pick", "x", "--ZEBRAWORD"]]])("%j exits 2 without repeating the input", (args) => {
    const r = cli(...args);
    expect(r).toMatchObject({ status: 2, stdout: "" });
    expect(r.stderr).toMatch(/^orgroot-advisor: /);
    expect(r.stderr).not.toContain("ZEBRAWORD");
  });
});
