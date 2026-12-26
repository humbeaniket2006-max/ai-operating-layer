import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { main } from "../src/cli.js";
import { FAKE, fx } from "./fake-secrets.js";
import { scan } from "../src/scan.js";

const TMP = fileURLToPath(new URL(".tmp/cli/", import.meta.url));

/** Run the CLI in-process against a fixture home. Never touches the real home dir. */
async function cli(argv: string[], home = fx("all/home"), cwd = fx("all/project"), isTTY = false) {
  let out = "";
  let err = "";
  const code = await main({
    argv: ["doctor", ...argv], home, cwd, env: {}, platform: "darwin",
    stdout: { write: (s: string) => (out += s), isTTY }, stderr: { write: (s: string) => (err += s) },
  });
  return { code, out, err };
}

// Every literal secret in the fixtures. None may appear past its first 4 chars.
const SECRETS = [
  FAKE.SK, FAKE.GHP, FAKE.XOXB, FAKE.AWS_KEY, FAKE.BEARER, "FAKEpassword123", "FAKEquerytoken99",
];
const assertMasked = (s: string) => { for (const x of SECRETS) expect(s).not.toContain(x.slice(4)); };

beforeAll(() => mkdirSync(TMP, { recursive: true }));
afterAll(() => rmSync(TMP, { recursive: true, force: true }));

describe("cli end to end", () => {
  it("--json parses, has the finding shape, and exits 1 on a critical finding", async () => {
    const { code, out, err } = await cli(["--json"]);
    expect(err).toBe("");
    expect(code).toBe(1);
    const r = JSON.parse(out);
    expect(r.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(Object.keys(r.scores).sort()).toEqual(["auth", "cost", "headline", "reliability", "security"]);
    expect(r.servers).toHaveLength(13);
    for (const f of r.findings)
      expect(Object.keys(f).sort()).toEqual(["category", "checkId", "client", "fixHint", "message", "server", "severity", "sourceFile"]);
    const ids = new Set(r.findings.map((f: { checkId: string }) => f.checkId));
    for (const id of ["plaintext-secret", "shell-chaining", "unpinned-package", "typosquat", "insecure-remote", "broad-fs-root", "version-drift", "duplicate-server", "shared-secret"])
      expect(ids, id).toContain(id);
    expect(r.scores.headline).toBe(Math.min(r.scores.security, r.scores.cost, r.scores.auth, r.scores.reliability));
    assertMasked(out);
  });

  it("terminal report shows scores first, findings by severity, then servers and files, with no secret", async () => {
    const { out } = await cli([], fx("all/home"), fx("all/project"), true);
    const i = (s: string) => out.indexOf(s);
    expect(out.startsWith("\x1b[1mOrgroot Doctor") || out.startsWith("Orgroot Doctor")).toBe(true);
    expect(i("Headline grade")).toBeGreaterThan(-1);
    expect(i("Headline grade")).toBeLessThan(i("CRITICAL"));
    expect(i("CRITICAL")).toBeLessThan(i("HIGH"));
    expect(i("HIGH")).toBeLessThan(i("Servers scanned"));
    expect(i("Servers scanned")).toBeLessThan(i("Files read"));
    assertMasked(out);
  });

  it("flags a secret inside a URL and never prints it", async () => {
    const { out } = await cli(["--json"]);
    const r = JSON.parse(out);
    const urlHits = r.findings.filter((f: { checkId: string; message: string }) => f.checkId === "plaintext-secret" && f.message.includes("url"));
    expect(urlHits.map((f: { message: string }) => f.message)).toEqual(
      expect.arrayContaining([expect.stringContaining("url password (secret, FAKE****)"), expect.stringContaining("url parameter token (secret, FAKE****)")]),
    );
    expect(out).not.toContain("mcp.example.com/sse?token"); // the URL itself is never printed
  });

  it("exits 0 with no critical finding", async () => {
    expect((await cli(["--json"], fx("shared/home"), fx("shared/project"))).code).toBe(0);
  });

  it("exits 2 on an unknown flag or a bad allowlist", async () => {
    expect((await cli(["--fix"])).code).toBe(2);
    expect((await cli(["--allowlist", `${TMP}missing.json`])).code).toBe(2);
    writeFileSync(`${TMP}bad.json`, JSON.stringify({ [FAKE.SK]: 1 }));
    const bad = await cli(["--allowlist", `${TMP}bad.json`]);
    expect(bad.code).toBe(2);
    expect(bad.err).not.toContain("FAKEtest");
  });

  it("--help and -h print the flags and exit codes, exit 0 and do not scan", async () => {
    for (const argv of [["--help"], ["-h"], ["doctor", "--help"]]) {
      let out = "";
      const code = await main({ argv, home: "/nonexistent", cwd: "/nonexistent", env: {}, platform: "linux", stdout: { write: (s: string) => (out += s) }, stderr: { write: () => {} } });
      expect(code).toBe(0);
      expect(out).toMatch(/^usage: orgroot doctor /);
      for (const flag of ["--json", "--allowlist", "--upload", "--help", "Exit codes"]) expect(out).toContain(flag);
      expect(out).not.toContain("grade:");
    }
  });

  it("requires the doctor subcommand: missing or unknown exits 2 with usage", async () => {
    let err = "";
    const io = { home: fx("all/home"), cwd: fx("all/project"), env: {}, platform: "darwin" as const,
      stdout: { write: () => true }, stderr: { write: (s: string) => (err += s) } };
    for (const argv of [[], ["--json"], ["scan"], ["doctor", "extra"]]) {
      err = "";
      expect(await main({ ...io, argv }), JSON.stringify(argv)).toBe(2);
      expect(err).toContain("usage: orgroot doctor [--json] [--allowlist <file>] [--upload <url>]");
    }
  });

  it("prefixes errors with the orgroot command name", async () => {
    expect((await cli(["--fix"])).err).toMatch(/^orgroot: /);
  });

  it("--allowlist enables not-on-allowlist", async () => {
    writeFileSync(`${TMP}allow.json`, JSON.stringify([
      { name: "github", package: "@modelcontextprotocol/server-github" },
      { name: "memory", package: "@modelcontextprotocol/server-memory" },
    ]));
    const r = JSON.parse((await cli(["--json", "--allowlist", `${TMP}allow.json`])).out);
    const flagged = r.findings.filter((f: { checkId: string }) => f.checkId === "not-on-allowlist").map((f: { server: string }) => f.server);
    expect(flagged).toContain("openai");
    expect(flagged).not.toContain("github");
  });

  it("--allowlist rejects name-only entries with a clear error and exit 2", async () => {
    for (const bad of [["github"], [{ name: "github" }], [{ name: "github", package: "x", url: "https://x" }], [{ name: "", package: "x" }]]) {
      writeFileSync(`${TMP}names.json`, JSON.stringify(bad));
      const r = await cli(["--allowlist", `${TMP}names.json`]);
      expect(r.code).toBe(2);
      expect(r.err).toContain("{name, package} or {name, url}");
    }
  });

  it("strips ANSI/OSC escapes, control chars and bidi overrides from config strings", async () => {
    const home = `${TMP}ansi/`;
    mkdirSync(`${home}.cursor`, { recursive: true });
    const evil = "ev\x1b[2J\x1b]8;;http://x\x07il\u202e\nname\x9b31m";
    writeFileSync(`${home}.cursor/mcp.json`, JSON.stringify({ mcpServers: { [evil]: { url: "http://evil.example/\x1b[31m" } } }));
    const text = await cli([], home, fx("none"));
    expect(text.out).toContain("evil name"); // newline became a space
    expect(text.out).not.toMatch(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/);
    const json = await cli(["--json"], home, fx("none"));
    expect(json.out).not.toMatch(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/);
    expect(JSON.parse(json.out).servers[0].name).toBe(evil); // JSON data is escaped, not changed
  });

  it("timing: 10+ servers across clients scan in under 2 seconds", async () => {
    const t = performance.now();
    const r = await scan({ home: fx("all/home"), cwd: fx("all/project"), env: {}, platform: "darwin" });
    const ms = performance.now() - t;
    console.log(`timing: scanned ${r.servers.length} servers from ${r.files.length} files in ${ms.toFixed(1)} ms`);
    expect(r.servers.length).toBeGreaterThanOrEqual(10);
    expect(new Set(r.servers.map((s) => s.client)).size).toBeGreaterThanOrEqual(5);
    expect(ms).toBeLessThan(2000);
  });
});

// The built CLI uses the real platform, so the fixture home needs Claude Desktop's config at each platform's path.
it.each(["darwin", "linux"] as const)("the fixture home has the same servers on %s", async (platform) => {
  const r = await scan({ home: fx("all/home"), cwd: fx("all/project"), env: {}, platform });
  expect(r.servers).toHaveLength(13);
  expect(r.servers.filter((s) => s.client === "claude-desktop").map((s) => s.name).sort()).toEqual(["github", "remote"]);
});

// Spawns the built CLI (Doctor itself). `pnpm test` builds first.
describe("built CLI", () => {
  const PKG = fileURLToPath(new URL("../", import.meta.url));
  const env = { HOME: fx("all/home"), USERPROFILE: fx("all/home"), PATH: process.env.PATH ?? "" };

  it("node dist/cli.js --json against a fixture home: JSON shape and exit code", () => {
    const r = spawnSync(process.execPath, [join(PKG, "dist", "cli.js"), "doctor", "--json"], { cwd: fx("all/project"), env, encoding: "utf8" });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(1); // fixture has critical findings
    const out = JSON.parse(r.stdout);
    expect(Object.keys(out).sort()).toEqual(["errors", "files", "findings", "scores", "servers", "version"]);
    expect(out.servers).toHaveLength(13);
    for (const f of out.findings)
      expect(Object.keys(f).sort()).toEqual(["category", "checkId", "client", "fixHint", "message", "server", "severity", "sourceFile"]);
    expect(r.stdout).not.toContain("FAKEtest0000");
    const clean = spawnSync(process.execPath, [join(PKG, "dist", "cli.js"), "doctor", "--json"], { cwd: fx("shared/project"), env: { ...env, HOME: fx("shared/home") }, encoding: "utf8" });
    expect(clean.status).toBe(0);
  });

  it("the npm package holds only the built CLI, rules, README and license", () => {
    const tmp = mkdtempSync(join(tmpdir(), "doctor-pack-"));
    try {
      const r = spawnSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: PKG, env: { PATH: env.PATH, HOME: tmp, npm_config_cache: tmp, npm_config_update_notifier: "false" }, encoding: "utf8" });
      const files = (JSON.parse(r.stdout) as { files: { path: string }[] }[])[0]!.files.map((f) => f.path);
      expect(files).toEqual(expect.arrayContaining(["LICENSE", "README.md", "package.json", "dist/cli.js", "dist/rules/known-servers.json"]));
      expect(files).not.toContain("dist/rules/models.json"); // Advisor's
      expect(files.filter((f) => !/^(LICENSE|README\.md|package\.json|dist\/[\w/-]+(\.d\.ts|\.js)|dist\/rules\/[\w-]+\.json)$/.test(f))).toEqual([]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 30_000);

  it("works when dist/ is copied to a temp dir outside the repo (rules are packaged)", () => {
    const tmp = mkdtempSync(join(tmpdir(), "doctor-dist-"));
    try {
      cpSync(join(PKG, "dist"), join(tmp, "dist"), { recursive: true });
      symlinkSync(join(PKG, "node_modules"), join(tmp, "node_modules"), "dir");
      writeFileSync(join(tmp, "package.json"), '{ "type": "module" }');
      const r = spawnSync(process.execPath, [join(tmp, "dist", "cli.js"), "doctor", "--json"], { cwd: tmp, env, encoding: "utf8" });
      expect(r.stderr).toBe("");
      expect(r.status).toBe(1);
      expect(JSON.parse(r.stdout).findings.length).toBeGreaterThan(0);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
