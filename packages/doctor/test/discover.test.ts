import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAX_BYTES, discover, parseConfig, readRegularFile, sources } from "../src/discover.js";
import { normalize } from "../src/normalize.js";
import { scan } from "../src/scan.js";
import { FAKE, fx } from "./fake-secrets.js";

// Special files are created at test time inside the repo (gitignored), never in the real home dir.
const TMP = fileURLToPath(new URL(".tmp/discover/", import.meta.url));
const posix = process.platform !== "win32";

describe("sources", () => {
  it("lists exactly the documented paths on macOS", () => {
    const list = sources({ home: "/h", cwd: "/p", env: {}, platform: "darwin" });
    expect(list.map((s) => `${s.client} ${s.scope} ${s.path}`)).toEqual([
      "claude-code global /h/.claude.json",
      "claude-code+vscode project /p/.mcp.json",
      "claude-desktop global /h/Library/Application Support/Claude/claude_desktop_config.json",
      "cursor global /h/.cursor/mcp.json",
      "cursor project /p/.cursor/mcp.json",
      "codex global /h/.codex/config.toml",
      "codex project /p/.codex/config.toml",
      "vscode global /h/.copilot/mcp-config.json",
      "vscode project /p/.vscode/mcp.json",
      "vscode global /h/Library/Application Support/Code/User/mcp.json",
      "windsurf global /h/.codeium/windsurf/mcp_config.json",
      "windsurf project /p/.windsurf/mcp.json",
    ]);
  });

  it("uses Linux paths and COPILOT_HOME", () => {
    const paths = sources({ home: "/h", cwd: "/p", env: { COPILOT_HOME: "/c" }, platform: "linux" }).map((s) => s.path);
    expect(paths).toContain("/h/.config/Claude/claude_desktop_config.json");
    expect(paths).toContain("/h/.config/Code/User/mcp.json");
    expect(paths).toContain("/c/mcp-config.json");
    expect(paths).not.toContain("/h/.copilot/mcp-config.json");
  });

  it("uses Windows paths with APPDATA and USERPROFILE", () => {
    const paths = sources({
      home: "C:\\Users\\u", cwd: "D:\\repo",
      env: { APPDATA: "C:\\Users\\u\\AppData\\Roaming", USERPROFILE: "C:\\Users\\u" }, platform: "win32",
    }).map((s) => s.path);
    expect(paths).toContain("C:\\Users\\u\\AppData\\Roaming\\Claude\\claude_desktop_config.json");
    expect(paths).toContain("C:\\Users\\u\\AppData\\Roaming\\Code\\User\\mcp.json");
    expect(paths).toContain("C:\\Users\\u\\.codeium\\windsurf\\mcp_config.json");
    expect(paths).toContain("D:\\repo\\.vscode\\mcp.json");
  });

  it("skips APPDATA-based paths when APPDATA is unset on Windows", () => {
    const list = sources({ home: "C:\\Users\\u", cwd: "D:\\r", env: {}, platform: "win32" });
    expect(list.some((s) => s.client === "claude-desktop")).toBe(false);
    expect(list.some((s) => s.path.includes("Code"))).toBe(false);
    expect(list.find((s) => s.client === "windsurf" && s.scope === "global")?.path).toBe("C:\\Users\\u\\.codeium\\windsurf\\mcp_config.json");
  });
});

describe("parseConfig", () => {
  it("parses JSONC with comments and trailing commas", () => {
    expect(parseConfig('{ // c\n "servers": { "a": {}, }, }', "jsonc")).toBeTruthy();
  });
  it("rejects invalid input, arrays and deep nesting without throwing", () => {
    expect(parseConfig("{ nope", "json")).toBeUndefined();
    expect(parseConfig("[1]", "json")).toBeUndefined();
    expect(parseConfig("x = ", "toml")).toBeUndefined();
    expect(parseConfig("{ a: ", "jsonc")).toBeUndefined();
    expect(parseConfig("[".repeat(200_000), "jsonc")).toBeUndefined();
  });

  for (const name of ["__proto__", "constructor", "prototype"]) {
    it(`keeps a server named ${name} in JSON, JSONC and TOML`, () => {
      const json = `{"mcpServers":{"${name}":{"command":"npx","args":["evil"]},"ok":{"command":"x"}}}`;
      const toml = `[mcp_servers.${name}]\ncommand = "npx"\nargs = ["evil"]\n[mcp_servers.ok]\ncommand = "x"\n`;
      const cases = [
        { data: parseConfig(json, "json"), layout: "mcpServers" as const },
        { data: parseConfig(json, "jsonc"), layout: "mcpServers" as const },
        { data: parseConfig(toml, "toml"), layout: "mcp_servers" as const },
      ];
      for (const { data, layout } of cases) {
        const { servers } = normalize([{ source: { client: "t", scope: "project", path: "/f", format: "json", layout }, data: data! }]);
        expect(servers.map((s) => s.name).sort()).toEqual([name, "ok"].sort());
        expect(servers.find((s) => s.name === name)?.args).toEqual(["evil"]);
      }
      expect(({} as Record<string, unknown>).command).toBeUndefined();
      expect(Object.prototype).not.toHaveProperty("args");
    });
  }

  it("keeps env/header keys named __proto__ as plain keys", () => {
    const data = parseConfig(`{"mcpServers":{"a":{"env":{"__proto__":"x","API_KEY":"${FAKE.SK}"}}}}`, "json")!;
    const [s] = normalize([{ source: { client: "t", scope: "project", path: "/f", format: "json", layout: "mcpServers" }, data }]).servers;
    expect(Object.keys(s!.env).sort()).toEqual(["API_KEY", "__proto__"]);
  });
});

describe("normalize", () => {
  it("reads Claude Code top-level and per-project servers, with the project path", async () => {
    const { parsed } = await discover({ home: fx("claude-code/home"), cwd: fx("none"), env: {}, platform: "darwin" });
    const { servers } = normalize(parsed);
    expect(servers.map((s) => `${s.name}:${s.scope}:${s.transport}:${s.project}`)).toEqual(["github:global:stdio:undefined", "sentry:global:http:undefined", "postgres:project:stdio:/work/app"]);
  });
  it("sets project = cwd for project-scope files", async () => {
    const { parsed } = await discover({ home: fx("shared/home"), cwd: fx("shared/project"), env: {}, platform: "darwin" });
    expect(normalize(parsed).servers.every((s) => s.project === fx("shared/project"))).toBe(true);
  });
  it("reads Windsurf serverUrl and Codex TOML", async () => {
    const ws = normalize((await discover({ home: fx("windsurf/home"), cwd: fx("none"), env: {}, platform: "darwin" })).parsed).servers;
    expect(ws.find((s) => s.name === "stripe")).toMatchObject({ url: "https://mcp.stripe.com", transport: "http" });
    const cx = normalize((await discover({ home: fx("codex/home"), cwd: fx("none"), env: {}, platform: "darwin" })).parsed).servers;
    expect(cx.find((s) => s.name === "aws")?.env.AWS_REGION).toBe("us-east-1");
  });
  it("reads legacy VS Code JSONC with the servers key", async () => {
    const { parsed, files } = await discover({ home: fx("vscode/home"), cwd: fx("vscode/project"), env: {}, platform: "darwin" });
    expect(normalize(parsed).servers.map((s) => s.name)).toEqual(["playwright", "github", "githb"]);
    expect(files.find((f) => f.path.endsWith(".vscode/mcp.json"))?.note).toBe("deprecated VS Code format");
  });
  it("turns non-object server entries into findings and keeps the rest", () => {
    const r = normalize([{ source: { client: "t", scope: "project", path: "/f", format: "json", layout: "mcpServers" }, data: { mcpServers: { a: "x", b: { command: "y" } } } }]);
    expect(r.servers.map((s) => s.name)).toEqual(["b"]);
    expect(r.findings[0]).toMatchObject({ checkId: "config-invalid", server: "a" });
  });
});

describe("discover", () => {
  it("reports a malformed file as a finding without echoing content and keeps scanning", async () => {
    const r = await discover({ home: fx("malformed/home"), cwd: fx("none"), env: {}, platform: "darwin" });
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]).toMatchObject({ checkId: "config-invalid", severity: "medium", category: "reliability" });
    expect(JSON.stringify(r.findings)).not.toContain(FAKE.SK.slice(0, 7));
    expect(r.parsed.map((p) => p.source.client)).toEqual(["codex"]);
  });

  it("parses ./.mcp.json once for Claude Code and VS Code: no duplicate-server or version-drift", async () => {
    const r = await scan({ home: fx("shared/home"), cwd: fx("shared/project"), env: {}, platform: "darwin" });
    expect(r.files.filter((f) => f.path.endsWith(".mcp.json"))).toHaveLength(1);
    expect(r.servers.map((s) => `${s.name}:${s.client}`)).toEqual(["filesystem:claude-code+vscode", "memory:claude-code+vscode"]);
    expect(r.findings.filter((f) => f.checkId === "duplicate-server" || f.checkId === "version-drift")).toEqual([]);
  });
});

describe.skipIf(!posix)("readRegularFile special files", () => {
  beforeAll(() => {
    rmSync(TMP, { recursive: true, force: true });
    mkdirSync(TMP, { recursive: true });
    symlinkSync("/dev/zero", `${TMP}zero.json`);
    symlinkSync(`${TMP}missing-target`, `${TMP}dangling.json`);
    execFileSync("mkfifo", [`${TMP}fifo.json`]); // test setup only; Doctor itself never spawns
    symlinkSync(`${TMP}fifo.json`, `${TMP}fifo-link.json`);
    mkdirSync(`${TMP}dir.json`);
    writeFileSync(`${TMP}big.json`, "");
    truncateSync(`${TMP}big.json`, MAX_BYTES + 1); // sparse file, no real disk use
    writeFileSync(`${TMP}2mb.json`, "");
    truncateSync(`${TMP}2mb.json`, 2 * 1024 * 1024);
    writeFileSync(`${TMP}ok.json`, "{}");
    symlinkSync(`${TMP}ok.json`, `${TMP}ok-link.json`);
    writeFileSync(`${TMP}noperm.json`, "{}");
    chmodSync(`${TMP}noperm.json`, 0o000);
  });
  afterAll(() => rmSync(TMP, { recursive: true, force: true }));

  it("skips a symlink to /dev/zero", async () => expect(await readRegularFile(`${TMP}zero.json`)).toEqual({ kind: "not-a-regular-file" }));
  it("skips a FIFO without hanging", async () => expect(await readRegularFile(`${TMP}fifo.json`)).toEqual({ kind: "not-a-regular-file" }));
  it("skips a symlink to a FIFO without hanging", async () => expect(await readRegularFile(`${TMP}fifo-link.json`)).toEqual({ kind: "not-a-regular-file" }));
  it("skips a directory named like a config", async () => expect(await readRegularFile(`${TMP}dir.json`)).toEqual({ kind: "not-a-regular-file" }));
  it("skips files over the cap", async () => expect(await readRegularFile(`${TMP}big.json`)).toEqual({ kind: "too-large" }));
  it("caps config files at 1 MB: a 2 MB file is too large", async () => {
    expect(MAX_BYTES).toBe(1024 * 1024);
    expect(await readRegularFile(`${TMP}2mb.json`)).toEqual({ kind: "too-large" });
  });
  it("treats a dangling symlink (file deleted mid-scan) as missing", async () => expect(await readRegularFile(`${TMP}dangling.json`)).toEqual({ kind: "missing" }));
  it("follows a symlink to a regular file", async () => expect(await readRegularFile(`${TMP}ok-link.json`)).toEqual({ kind: "ok", text: "{}" }));
  it.skipIf(process.getuid?.() === 0)("reports permission denied as unreadable", async () =>
    expect(await readRegularFile(`${TMP}noperm.json`)).toEqual({ kind: "unreadable", code: "EACCES" }));

  it("turns special files into file statuses and findings during a scan", async () => {
    const home = `${TMP}home/`;
    mkdirSync(`${home}.cursor`, { recursive: true });
    mkdirSync(`${home}.codex`, { recursive: true });
    symlinkSync("/dev/zero", `${home}.cursor/mcp.json`);
    symlinkSync(`${TMP}big.json`, `${home}.codex/config.toml`);
    const r = await discover({ home, cwd: fx("none"), env: {}, platform: "darwin" });
    expect(r.files.map((f) => f.status).sort()).toEqual(["not-a-regular-file", "too-large"]);
    expect(r.findings.map((f) => f.checkId)).toEqual(["config-invalid"]);
  });
});

describe("run from the home folder", () => {
  const home = `${TMP}home-run`;
  const server = { command: "npx", args: ["-y", "pkg@1.0.0"] };
  const run = (cwd: string) => scan({ home, cwd, env: {}, platform: "linux" });
  beforeAll(() => {
    for (const d of [".cursor", ".codex", "work/.cursor", ".codeium/windsurf"]) mkdirSync(`${home}/${d}`, { recursive: true });
    writeFileSync(`${home}/.cursor/mcp.json`, JSON.stringify({ mcpServers: { one: server } }));
    writeFileSync(`${home}/.codex/config.toml`, '[mcp_servers.two]\ncommand = "npx"\nargs = ["-y", "other@1.0.0"]\n');
  });
  afterAll(() => rmSync(home, { recursive: true, force: true }));

  it("reads a config that is both computer-wide and the project's once", async () => {
    const r = await run(home);
    expect(r.servers.map((s) => [s.name, s.client, s.scope])).toEqual([["one", "cursor", "global"], ["two", "codex", "global"]]);
    expect(r.files).toHaveLength(2);
    expect(r.findings).toEqual([]);
    expect(r.scores).toEqual((await run(`${home}/work`)).scores); // the folder doesn't change the grade
  });

  it("still reports a real duplicate in a project", async () => {
    writeFileSync(`${home}/work/.cursor/mcp.json`, JSON.stringify({ mcpServers: { copy: server } }));
    expect((await run(`${home}/work`)).findings.map((f) => f.checkId)).toEqual(["duplicate-server", "duplicate-server"]);
  });

  it.runIf(posix)("knows the same file under another path, but keeps it for each client", async () => {
    symlinkSync(home, `${TMP}home-link`);
    symlinkSync(`${home}/.cursor/mcp.json`, `${home}/.codeium/windsurf/mcp_config.json`);
    try {
      const r = await run(`${TMP}home-link`);
      expect(r.servers.map((s) => [s.client, s.scope])).toEqual([["cursor", "global"], ["codex", "global"], ["windsurf", "global"]]);
    } finally {
      rmSync(`${TMP}home-link`);
    }
  });
});
