import { describe, expect, it } from "vitest";
import { FAKE } from "./fake-secrets.js";
import { distance } from "../src/checks/typosquat.js";
import { isLiteralSecret, mask } from "../src/checks/plaintext-secret.js";
import { packageOf } from "../src/normalize.js";
import { sanitize } from "../src/output.js";
import { checks, loadKnownServers, loadRule } from "../src/scan.js";
import type { CheckContext, Server } from "../src/types.js";

const ctx: CheckContext = { home: "/Users/me", knownServers: loadKnownServers() };
let n = 0;
const srv = (p: Partial<Server>): Server => ({
  name: `s${n++}`, client: "cursor", scope: "global", sourceFile: `/f${n}`, transport: p.url ? "http" : "stdio",
  args: [], env: {}, headers: {}, ...p,
});
const run = (id: string, servers: Server[], c: CheckContext = ctx) => {
  const check = checks.find((x) => x.id === id);
  if (!check) throw new Error(id);
  return check.run(servers, c);
};

describe("rules", () => {
  it("every check has a valid rules/<id>.json", () => {
    for (const c of checks) expect(loadRule(c.id).id).toBe(c.id);
    expect(checks).toHaveLength(10);
  });
});

describe("plaintext-secret", () => {
  it("flags known prefixes, secret-named literals, Bearer literals, URL secrets, flag values", () => {
    const hits = run("plaintext-secret", [
      srv({ env: { OPENAI: FAKE.SK } }),
      srv({ env: { DB_PASSWORD: "hunter2isnotreal" } }),
      srv({ headers: { Authorization: `Bearer ${FAKE.BEARER}` } }),
      srv({ url: "https://u:FAKEpassword123@h.example/x" }),
      srv({ url: "https://h.example/x?token=FAKEquerytoken99" }),
      srv({ args: ["--api-key", "FAKEflagvalue1234"] }),
      srv({ args: ["--token=FAKEflagvalue1234"] }),
      srv({ args: [FAKE.AWS_KEY] }),
    ]);
    expect(hits).toHaveLength(8);
    expect(hits.map((h) => h.message).join(" ")).not.toMatch(/FAKEtest|hunter2is|FAKEbearer|FAKEpassword|FAKEquery|FAKEflag|IAFAKETEST/);
  });
  it("ignores ${VAR}, env references, input variables and non-secret values", () => {
    expect(run("plaintext-secret", [
      srv({ env: { GITHUB_TOKEN: "${GITHUB_TOKEN}", API_KEY: "$API_KEY", WIN_KEY: "%API_KEY%", MAX_TOKENS: "4096", REGION: "us-east-1" } }),
      srv({ headers: { Authorization: "Bearer ${input:gh-token}" } }),
      srv({ url: "https://h.example/x?page=2" }),
    ])).toEqual([]);
  });
  it("masks secrets as first 4 chars + ****, short ones as ****", () => {
    expect(mask("s" + "k-FAKEtest00")).toBe("s" + "k-F****");
    expect(mask("short")).toBe("****");
    expect(mask("1234567")).toBe("****");
    expect(isLiteralSecret("X", FAKE.GHP)).toBe(true);
    // Anthropic and OpenAI key shapes (placeholders), alone, inside an argument, and glued to other text.
    for (const key of ["s" + "k-ant-api03-FAKE" + "x".repeat(40), "s" + "k-ant-admin01-FAKE" + "x".repeat(40), "s" + "k-proj-FAKE" + "x".repeat(40)]) {
      expect(isLiteralSecret("X", key)).toBe(true);
      for (const p of [{ env: { X: key } }, { args: ["--x", key] }, { args: [`--x=${key}`] }, { headers: { X: key } }, { url: `https://h.example/?x=${key}` }, { args: [`prefix${key}`] }]) {
        const hits = run("plaintext-secret", [srv(p)]);
        expect(hits, Object.keys(p)[0]).toHaveLength(1); // one key, one finding
        expect(hits[0]!.message).not.toContain("FAKE");
      }
    }
    expect(run("plaintext-secret", [srv({ args: ["--api-key", FAKE.SK, "--token", "hunter2-hunter2", FAKE.GHP] })]).map((h) => h.message)).toEqual([
      "Literal secret in arg 2 (API key, sk-F****).",
      "Literal secret in arg 4 (secret, hunt****).",
      "Literal secret in arg 5 (GitHub token, ghp_****).",
    ]);
    // Ordinary names that contain "sk-" are not keys; a key glued to other text still is.
    for (const v of ["@acme/task-management-server", "Task-manager-for-everything", "disk-cleaner-mcp-server"]) expect(isLiteralSecret("X", v), v).toBe(false);
    for (const v of [`k=${FAKE.SK}`, `%3D${FAKE.SK}`, `/${FAKE.SK}`]) expect(isLiteralSecret("X", v), v).toBe(true);
  });
});

describe("shell-chaining", () => {
  it("flags shells with -c or /c and chaining characters", () => {
    expect(run("shell-chaining", [
      srv({ command: "bash", args: ["-c", "node s.js"] }),
      srv({ command: "C:\\Windows\\System32\\cmd.exe", args: ["/c", "s.exe"] }),
      srv({ command: "pwsh", args: ["-Command", "x"] }),
      srv({ command: "node", args: ["s.js", "&&", "rm"] }),
      srv({ command: "node", args: ["a|b"] }),
    ])).toHaveLength(5);
  });
  it("does not flag a direct command", () => {
    expect(run("shell-chaining", [srv({ command: "node", args: ["server.js", "--port", "3000"] }), srv({ command: "bash", args: ["script.sh"] })])).toEqual([]);
  });
});

describe("unpinned-package", () => {
  it("flags npx -y without a version, @latest, ranges, uvx and pip without a version", () => {
    expect(run("unpinned-package", [
      srv({ command: "npx", args: ["-y", "@modelcontextprotocol/server-github"] }),
      srv({ command: "npx", args: ["@playwright/mcp@latest"] }),
      srv({ command: "npx", args: ["-y", "pkg@^1.2.0"] }),
      srv({ command: "uvx", args: ["mcp-server-time"] }),
      srv({ command: "python", args: ["-m", "pip", "install", "mcp-x"] }),
      srv({ command: "node", args: ["x@latest"] }),
    ])).toHaveLength(6);
  });
  it("does not flag pinned versions", () => {
    expect(run("unpinned-package", [
      srv({ command: "npx", args: ["-y", "@scope/pkg@1.2.3"] }),
      srv({ command: "uvx", args: ["mcp-server-fetch==2025.4.7"] }),
      srv({ command: "uvx", args: ["--from", "pkg==1.0.0", "tool"] }),
      srv({ command: "pip", args: ["install", "mcp-x==1.0.0"] }),
      srv({ command: "node", args: ["server.js"] }),
    ])).toEqual([]);
  });
  it("splits package specs", () => {
    expect(packageOf(srv({ command: "npx", args: ["-y", "@s/p@1.0.0"] }))).toEqual({ runner: "npx", name: "@s/p", version: "1.0.0" });
    expect(packageOf(srv({ command: "npx", args: ["@s/p"] }))).toEqual({ runner: "npx", name: "@s/p" });
  });
});

describe("typosquat", () => {
  it("flags packages and names one or two edits from a known server", () => {
    expect(run("typosquat", [
      srv({ command: "npx", args: ["-y", "@modelcontextprotocol/server-filesytem@1.0.0"] }),
      srv({ name: "githb", command: "node" }),
      srv({ name: "playwrigth" }),
    ])).toHaveLength(3);
  });
  it("does not flag exact known names, unrelated or short names", () => {
    expect(run("typosquat", [
      srv({ name: "github", command: "npx", args: ["-y", "@modelcontextprotocol/server-github@0.6.2"] }),
      srv({ name: "my-company-tools" }),
      srv({ name: "gitx" }),
    ])).toEqual([]);
  });
  it("computes edit distance", () => {
    expect(distance("github", "githb")).toBe(1);
    expect(distance("kitten", "sitting")).toBe(3);
    expect(distance("a".repeat(100_000), "github")).toBe(3);
  });
});

describe("insecure-remote", () => {
  it("flags http:// to a non-local host", () => {
    expect(run("insecure-remote", [srv({ url: "http://10.0.0.5/mcp" }), srv({ url: "HTTP://mcp.example.com" })])).toHaveLength(2);
  });
  it("allows https and localhost", () => {
    expect(run("insecure-remote", [srv({ url: "https://x.example" }), srv({ url: "http://localhost:3000" }), srv({ url: "http://127.0.0.1/x" }), srv({ url: "http://[::1]:8/x" })])).toEqual([]);
  });
});

describe("broad-fs-root", () => {
  it("flags /, ~, C:\\, %USERPROFILE% and the home folder", () => {
    expect(run("broad-fs-root", ["/", "~", "C:\\", "c:/", "%USERPROFILE%", "/Users/me/"].map((a) => srv({ args: ["fs", a] })))).toHaveLength(6);
  });
  it("does not flag project folders", () => {
    expect(run("broad-fs-root", [srv({ args: ["/Users/me/project", "./src", "C:\\work\\app"] })])).toEqual([]);
  });
});

describe("version-drift", () => {
  it("flags the same package pinned to different versions", () => {
    const hits = run("version-drift", [
      srv({ command: "npx", args: ["-y", "@s/p@1.0.0"] }),
      srv({ client: "vscode", command: "npx", args: ["-y", "@s/p@2.0.0"] }),
    ]);
    expect(hits).toHaveLength(2);
  });
  it("does not flag same version or unpinned", () => {
    expect(run("version-drift", [
      srv({ command: "npx", args: ["@s/p@1.0.0"] }), srv({ command: "npx", args: ["@s/p@1.0.0"] }), srv({ command: "npx", args: ["@s/p"] }),
    ])).toEqual([]);
  });
});

describe("duplicate-server", () => {
  it("flags the same package or URL registered twice", () => {
    expect(run("duplicate-server", [
      srv({ command: "npx", args: ["-y", "@s/p@1.0.0"] }), srv({ command: "npx", args: ["@s/p@2.0.0"] }),
      srv({ url: "https://x.example/mcp" }), srv({ url: "https://X.example/mcp" }),
    ])).toHaveLength(4);
  });
  it("compares only within one load context (one client's global config + one project)", () => {
    const fs = { client: "claude-code", command: "npx", args: ["-y", "@s/fs@1.0.0"] };
    expect(run("duplicate-server", [srv({ ...fs, project: "/a" }), srv({ ...fs, project: "/b" })]), "two projects").toEqual([]);
    expect(run("duplicate-server", [srv(fs), srv({ ...fs, project: "/a" })]).map((h) => h.server.project), "global + project").toEqual([undefined, "/a"]);
    expect(run("duplicate-server", [srv(fs), srv({ ...fs, client: "cursor" })]), "different clients").toEqual([]);
    expect(run("duplicate-server", [srv({ ...fs, client: "claude-code+vscode", project: "/a" }), srv({ ...fs, client: "vscode" })]), "shared .mcp.json + vscode global").toHaveLength(2);
  });
  it("does not flag different servers", () => {
    expect(run("duplicate-server", [srv({ command: "npx", args: ["@s/a"] }), srv({ command: "npx", args: ["@s/b"] }), srv({ url: "https://a.example" })])).toEqual([]);
  });
});

describe("shared-secret", () => {
  const secret = FAKE.SK;
  it("flags one secret used in two configs without printing it", () => {
    const hits = run("shared-secret", [srv({ env: { K: secret } }), srv({ env: { OPENAI_API_KEY: secret }, project: "/a" })]);
    expect(hits).toHaveLength(2);
    expect(JSON.stringify(hits.map((h) => h.message))).not.toContain("FAKEtest");
  });
  it("compares only within one load context", () => {
    const c = { client: "claude-code", sourceFile: "/home/.claude.json" };
    expect(run("shared-secret", [srv({ ...c, env: { K: secret }, project: "/a" }), srv({ ...c, env: { K: secret }, project: "/b" })]), "two projects").toEqual([]);
    expect(run("shared-secret", [srv({ ...c, env: { K: secret } }), srv({ ...c, env: { K: secret }, project: "/a" })]), "global + project").toHaveLength(2);
    expect(run("shared-secret", [srv({ env: { K: secret } }), srv({ client: "codex", env: { K: secret } })]), "different clients").toEqual([]);
  });
  it("does not flag different secrets or one config", () => {
    const one = srv({ env: { A: secret } });
    expect(run("shared-secret", [one, { ...one, name: "other" }, srv({ env: { A: FAKE.SK2 } })])).toEqual([]);
  });
});

describe("not-on-allowlist", () => {
  it("passes only when name AND package (or url) match", () => {
    const allowlist = [{ name: "a", package: "@s/a" }, { name: "r", url: "https://r.example/mcp" }];
    const hits = run("not-on-allowlist", [
      srv({ name: "a", command: "npx", args: ["-y", "@s/a@1.0.0"] }),
      srv({ name: "a", command: "npx", args: ["-y", "@evil/a"] }),
      srv({ name: "r", url: "https://r.example/mcp" }),
      srv({ name: "r", url: "https://evil.example/mcp" }),
      srv({ name: "b" }),
    ], { ...ctx, allowlist });
    expect(hits.map((h) => `${h.server.name} ${h.server.args[1] ?? h.server.url ?? ""}`)).toEqual(["a @evil/a", "r https://evil.example/mcp", "b "]);
  });
  it("does nothing without --allowlist", () => {
    expect(run("not-on-allowlist", [srv({ name: "b" })])).toEqual([]);
  });
});

describe("ReDoS: 100 KB inputs", () => {
  const big = [
    "a".repeat(100_000), "-".repeat(100_000), "sk-".repeat(33_000), "${".repeat(50_000), "%a".repeat(50_000),
    "1.2.3-" + "a".repeat(100_000) + "!", "\x1b[" + "0".repeat(100_000), "\x1b]" + "x".repeat(100_000), "Bearer " + " ".repeat(100_000) + "x",
    "\x1b]".repeat(33_000), "C:".repeat(50_000),
  ];
  it("every check and sanitize stay fast on every input shape", () => {
    for (const v of big) {
      const servers = [
        srv({ name: v, command: v, args: [v, `--key=${v}`, "--token", v, "npx"], env: { [v]: v, API_KEY: v }, headers: { Authorization: v }, url: v }),
        srv({ command: "npx", args: ["-y", `pkg@${v}`] }),
        srv({ command: "pip", args: ["install", v] }),
        srv({ url: `https://h.example/?token=${v}` }),
      ];
      for (const c of checks) {
        const t = performance.now();
        c.run(servers, { ...ctx, allowlist: [] });
        expect(performance.now() - t, `${c.id} on ${JSON.stringify(v.slice(0, 8))}`).toBeLessThan(500);
      }
      const t = performance.now();
      sanitize(v);
      expect(performance.now() - t).toBeLessThan(500);
    }
  });
});

describe("rules/known-servers.json", () => {
  it("every entry names an https source (npm or PyPI page)", async () => {
    const { readFileSync } = await import("node:fs");
    const raw = JSON.parse(readFileSync(new URL("../../../rules/known-servers.json", import.meta.url), "utf8"));
    for (const list of [raw.packages, raw.names]) {
      expect(list.length).toBeGreaterThan(0);
      for (const e of list) expect(e.source, JSON.stringify(e)).toMatch(/^https:\/\/(www\.npmjs\.com\/package|pypi\.org\/project)\//);
    }
  });
});
