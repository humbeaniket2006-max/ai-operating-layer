import { spawn } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { main } from "../src/cli.js";
import { forUpload, tilde } from "../src/privacy.js";
import { scan, type Report } from "../src/scan.js";
import { ingestUrl } from "../src/upload.js";
import { FAKE, fx } from "./fake-secrets.js";

const TMP = fileURLToPath(new URL(".tmp/upload/", import.meta.url));
afterAll(() => rmSync(TMP, { recursive: true, force: true }));
afterEach(() => vi.restoreAllMocks());

const TOKEN = `orgr_mt_${"FAKE".repeat(10)}abc`;
const reply = (status: number, body: unknown = {}, headers = {}) => vi.fn(async (_to: URL | RequestInfo, _init?: RequestInit) => new Response(JSON.stringify(body), { status, headers }));

async function cli(argv: string[], o: { fetch?: typeof fetch; env?: Record<string, string>; home?: string; cwd?: string } = {}) {
  let out = "";
  let err = "";
  const code = await main({
    argv: ["doctor", ...argv], home: o.home ?? fx("all/home"), cwd: o.cwd ?? fx("all/project"), env: o.env ?? { ORGROOT_TOKEN: TOKEN }, platform: "darwin",
    stdout: { write: (s: string) => (out += s) }, stderr: { write: (s: string) => (err += s) }, ...(o.fetch ? { fetch: o.fetch } : {}),
  });
  return { code, out, err };
}

describe("no network without --upload (I1)", () => {
  it("never calls fetch, even with ORGROOT_TOKEN set", async () => {
    const injected = reply(201);
    const real = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network"));
    for (const argv of [[], ["--json"]]) expect((await cli(argv, { fetch: injected })).code).toBe(1);
    expect(injected).not.toHaveBeenCalled();
    expect(real).not.toHaveBeenCalled();
  });

  it("only upload.ts and the one call in cli.ts can reach the network", () => {
    const src = fileURLToPath(new URL("../src/", import.meta.url));
    const users = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"))
      .filter((f) => /\bfetch\b|node:(?:https?|http2|net|tls|dgram|dns|child_process)|WebSocket|EventSource/.test(readFileSync(src + f, "utf8").replace(/\/\/.*$/gm, "")));
    expect(users.sort()).toEqual(["cli.ts", "upload.ts"]);
  });
});

describe("--upload", () => {
  it("sends the report to <url>/api/v1/scans once, says where first, and keeps output and exit code", async () => {
    // The project is inside the home folder, so every path must be sent as ~ wherever this repo is checked out.
    const home = `${TMP}machine`;
    cpSync(fx("all/home"), home, { recursive: true });
    cpSync(fx("all/project"), `${home}/project`, { recursive: true });
    const plain = await cli(["--json"], { home, cwd: `${home}/project` });
    const order: string[] = [];
    const fetch = vi.fn(async () => (order.push("sent"), new Response("{}", { status: 201 })));
    const io = { home, cwd: `${home}/project`, env: { ORGROOT_TOKEN: ` ${TOKEN}\n` }, platform: "darwin" as const };
    let out = "";
    const code = await main({ ...io, argv: ["doctor", "--json", "--upload", "https://orgroot.example.internal/"], fetch, stdout: { write: (s: string) => (out += s) }, stderr: { write: (s: string) => order.push(s) } });
    expect(code).toBe(1); // unchanged: the fixture has critical findings
    expect(out).toBe(plain.out);
    expect(order).toEqual(["Uploading this report to https://orgroot.example.internal/api/v1/scans\n", "sent", "Uploaded. See it on your server's Machines page.\n"]);
    const [to, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
    expect(to.href).toBe("https://orgroot.example.internal/api/v1/scans");
    expect(init).toMatchObject({ method: "POST", redirect: "manual", headers: { authorization: `Bearer ${TOKEN}` } });
    const sent = JSON.parse(init.body as string) as Report;
    const local = JSON.parse(plain.out) as Report;
    expect(Object.keys(sent)).toEqual(Object.keys(local));
    expect(sent.scores).toEqual(local.scores);
    expect(sent.findings).toHaveLength(local.findings.length);
    expect(plain.out).toContain(home);
    expect(init.body).not.toContain(home);
  });

  it("exits 0 after an upload without critical findings", async () => {
    expect((await cli(["--upload", "https://o.example"], { home: fx("shared/home"), cwd: fx("shared/project"), fetch: reply(201) })).code).toBe(0);
  });

  it("needs ORGROOT_TOKEN: missing, empty or malformed exits 2, sends nothing and never prints it", async () => {
    for (const env of [{}, { ORGROOT_TOKEN: " " }, { ORGROOT_TOKEN: "orgr_mt_FAKEshort" }, { ORGROOT_TOKEN: `${TOKEN}\nx` }] as Record<string, string>[]) {
      const fetch = reply(201);
      const r = await cli(["--upload", "https://o.example"], { env, fetch });
      expect(r.code).toBe(2);
      expect(r.err).toContain("ORGROOT_TOKEN");
      expect(r.err).not.toContain("FAKE");
      expect(r.out).toBe("");
      expect(fetch).not.toHaveBeenCalled();
    }
  });

  it("has no --token flag", async () => {
    const r = await cli(["--upload", "https://o.example", "--token", TOKEN], { fetch: reply(201) });
    expect(r.code).toBe(2);
    expect(r.err).not.toContain(TOKEN);
  });

  it("refuses http for any host but localhost and 127.0.0.1, and URLs with credentials, query or other schemes", async () => {
    for (const ok of ["https://o.example", "http://localhost:3000", "http://127.0.0.1:3000/", "https://o.example/base/"]) expect(ingestUrl(ok).pathname, ok).toMatch(/^(\/base)?\/api\/v1\/scans$/);
    for (const bad of ["http://o.example", "http://10.0.0.5:3000", "http://localhost.evil.example", "http://127.0.0.1.evil.example", "http://0.0.0.0", "ftp://localhost", "file:///etc", "o.example", "", "https://u:FAKEpw@o.example", "https://o.example/?t=FAKEpw"]) {
      const fetch = reply(201);
      const r = await cli(["--upload", bad], { fetch });
      expect(r.code, bad).toBe(2);
      expect(r.err, bad).toMatch(/^orgroot: --upload /);
      expect(r.err).not.toContain("FAKEpw");
      expect(fetch).not.toHaveBeenCalled();
    }
  });

  it("prints the server's code, message and fix exactly, exits 2, and strips terminal escapes", async () => {
    const r = await cli(["--upload", "https://o.example"], { fetch: reply(401, { code: "ORG-INGEST-401", message: "Machine token unknown or revoked.", fix: "Create a new token for that machine." }) });
    expect(r.code).toBe(2);
    expect(r.err).toContain("orgroot: upload refused: ORG-INGEST-401 Machine token unknown or revoked. Fix: Create a new token for that machine.\n");
    expect(r.out).toContain("Headline grade"); // the local report still prints
    const evil = await cli(["--upload", "https://o.example"], { fetch: reply(400, { code: "X", message: "a\x1b[2Jb", fix: "c\x07" }) });
    expect(evil.err).not.toMatch(/[\x00-\x09\x0b-\x1f]/);
  });

  it("explains redirects, non-Orgroot answers and network errors, with exit 2 and no token", async () => {
    const cases: [typeof fetch, string][] = [
      [reply(308, {}, { location: "https://evil.example" }), "redirects elsewhere"],
      [vi.fn(async () => new Response("<html>secret</html>", { status: 502 })), "answered HTTP 502 without an Orgroot error"],
      [reply(200, null), "answered HTTP 200 without an Orgroot error"],
      [vi.fn(async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }); }), "could not reach https://o.example (ECONNREFUSED)"],
      [vi.fn(async () => { throw new DOMException(TOKEN, "TimeoutError"); }), "no answer in 30 seconds"],
      [vi.fn(async () => { throw new Error(TOKEN); }), "network error"],
    ];
    for (const [fetch, text] of cases) {
      const r = await cli(["--upload", "https://o.example"], { fetch });
      expect(r.code, text).toBe(2);
      expect(r.err).toContain(text);
      expect(r.err).not.toContain(TOKEN);
      expect(r.err).not.toContain("secret");
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });

  it("the built CLI talks to the given server only, and doesn't follow its redirect", async () => {
    const hits: string[] = [];
    const listen = (handler: (req: IncomingMessage) => { status: number; location?: string }) =>
      new Promise<{ url: string; close: () => void }>((resolve) => {
        const s = createServer((req, res) => {
          const a = handler(req);
          req.resume().on("end", () => res.writeHead(a.status, a.location ? { location: a.location } : {}).end("{}"));
        });
        s.listen(0, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, close: () => s.close() }));
      });
    const other = await listen(() => (hits.push("other"), { status: 201 }));
    const given = await listen((req) => (hits.push(`${req.method} ${req.url} ${req.headers.authorization}`), { status: 307, location: other.url }));
    const run = (args: string[]) =>
      new Promise<number | null>((resolve) =>
        spawn(process.execPath, [fileURLToPath(new URL("../dist/cli.js", import.meta.url)), "doctor", ...args], {
          cwd: fx("shared/project"), env: { HOME: fx("shared/home"), USERPROFILE: fx("shared/home"), ORGROOT_TOKEN: TOKEN }, stdio: "ignore",
        }).on("close", resolve));
    try {
      expect(await run([])).toBe(0);
      expect(hits).toEqual([]);
      expect(await run(["--upload", given.url])).toBe(2);
      expect(hits).toEqual([`POST /api/v1/scans Bearer ${TOKEN}`]);
    } finally {
      given.close();
      other.close();
    }
  });
});

describe("what leaves the machine", () => {
  it("tilde: any user's home folder on any OS, in paths and inside messages", () => {
    const cases: [string, string][] = [
      ["/Users/alice/.cursor/mcp.json", "~/.cursor/mcp.json"],
      ["/home/alice/.claude.json", "~/.claude.json"],
      ["C:\\Users\\Alice Smith\\AppData\\Roaming\\Claude\\x.json", "~/AppData/Roaming/Claude/x.json"],
      ["c:/users/alice/x", "~/x"],
      ["/mnt/c/Users/alice/x", "~/x"],
      ["/Users/a(b)/x", "~/x"],
      ["/Users/alice", "~"],
      ['projects["/Users/alice/app"].mcpServers is not an object.', 'projects["~/app"].mcpServers is not an object.'],
      ['projects["C:\\\\Users\\\\alice\\\\app"].mcpServers', 'projects["~/app"].mcpServers'],
      ["the whole home folder (/users/alice). [note about .codex/config.toml]", "the whole home folder (~). [note about .codex/config.toml]"],
      ["/work/app/.mcp.json", "/work/app/.mcp.json"],
      ["https://host/home/page/x", "https://host/home/page/x"],
      ["~/x", "~/x"],
    ];
    for (const [from, to] of cases) {
      expect(tilde(from), from).toBe(to);
      expect(tilde(to), "stable").toBe(to);
    }
    const t = performance.now();
    for (const s of ["/Users/".repeat(40_000), "/".repeat(250_000), "/home/" + "a".repeat(250_000) + '"']) tilde(s);
    expect(performance.now() - t).toBeLessThan(1000);
  });

  it("removes home, user name, host name, environment folders and secret prefixes; keeps what the server needs", async () => {
    const home = `${TMP}people/alice`;
    const cwd = "/nowhere";
    mkdirSync(`${home}/.cursor`, { recursive: true });
    mkdirSync(`${TMP}corp/copilot`, { recursive: true });
    writeFileSync(`${home}/.cursor/mcp.json`, JSON.stringify({ mcpServers: {
      "alice-notes": { command: "npx", args: ["-y", "@alice/notes"], env: { API_TOKEN: "hunter2-hunter2", OPENAI_API_KEY: FAKE.SK } },
      files: { command: "npx", args: ["-y", "fs@1.0.0", home] },
      lan: { url: "http://Alices-Mac.local:8080/mcp" },
    } }));
    writeFileSync(`${home}/.claude.json`, JSON.stringify({ projects: { [`${home}/app`]: { mcpServers: [] } } }));
    writeFileSync(`${TMP}corp/copilot/mcp-config.json`, JSON.stringify({ mcpServers: { x: { command: "x" } } }));
    const env = { COPILOT_HOME: `${TMP}corp/copilot` };
    const local = await scan({ home, cwd, env, platform: "darwin" });
    const sent = forUpload(local, { home, env, user: "alice", host: "Alices-Mac.local" });
    const text = JSON.stringify(sent);
    expect(text).not.toMatch(/alice/i);
    expect(text).not.toContain(TMP);
    expect(text).not.toContain("hunt");
    expect(text).not.toContain("sk-F");
    expect(sent.files.map((f) => f.path).sort()).toEqual(["$COPILOT_HOME/mcp-config.json", "~/.claude.json", "~/.cursor/mcp.json"]);
    expect(sent.servers.map((s) => s.name)).toEqual(expect.arrayContaining(["<user>-notes", "files", "lan"]));
    const messages = sent.findings.map((f) => f.message).join("\n");
    expect(messages).toContain("Literal secret in env API_TOKEN (secret ****).");
    expect(messages).toContain("Literal secret in env OPENAI_API_KEY (API key ****).");
    expect(messages).toContain("whole home folder (~).");
    expect(messages).toContain("plain http:// (<host>).");
    expect(messages).toContain('projects["~/app"].mcpServers is not an object.');
    expect(sent.scores).toEqual(local.scores);
    expect(JSON.stringify(local)).toContain("hunt****"); // the local report is unchanged
  });

  it("sends each secret's type and none of its characters", async () => {
    const secrets: Record<string, [string, string]> = {
      A: [FAKE.SK, "API key"],
      B: ["s" + "k-ant-FAKEtest00000000", "Anthropic key"],
      C: ["s" + "k-ant-admin01-FAKEtest00", "Anthropic admin key"],
      D: ["s" + "k-proj-FAKEtest00000000", "OpenAI key"],
      E: [FAKE.GHP, "GitHub token"],
      F: [FAKE.XOXB, "Slack token"],
      G: [FAKE.AWS_KEY, "AWS access key"],
      H: ["AI" + "zaFAKEtest" + "0".repeat(27), "Google API key"],
      I: [`Bearer ${FAKE.BEARER}`, "bearer token"],
      J: ["hunter2-hunter2", "secret"],
    };
    const home = `${TMP}types`;
    mkdirSync(`${home}/.cursor`, { recursive: true });
    const env = Object.fromEntries(Object.entries(secrets).map(([k, [v]]) => [`${k}_TOKEN`, v]));
    writeFileSync(`${home}/.cursor/mcp.json`, JSON.stringify({ mcpServers: { x: { command: "x", env } } }));
    const fetch = reply(201);
    await cli(["--upload", "https://o.example"], { fetch, home, cwd: "/nowhere" });
    const body = fetch.mock.calls[0]![1]!.body as string;
    const messages = (JSON.parse(body) as Report).findings.filter((f) => f.checkId === "plaintext-secret").map((f) => f.message);
    expect(messages.sort()).toEqual(Object.entries(secrets).map(([k, [, type]]) => `Literal secret in env ${k}_TOKEN (${type} ****).`));
    for (const [v] of Object.values(secrets)) expect(body).not.toContain(v.replace("Bearer ", "").slice(0, 4));
  });

  it("leaves generic or very short account names alone", async () => {
    const r: Report = { version: "1.0.0", scores: { security: 1, cost: 1, auth: 1, reliability: 1, headline: 1 }, findings: [], servers: [{ name: "root-server-al", client: "cursor", scope: "global", transport: "stdio", sourceFile: "/x" }], files: [], errors: [] };
    for (const user of ["root", "al", "", undefined]) expect(forUpload(r, { home: "/", env: {}, ...(user === undefined ? {} : { user }) })).toEqual(r);
  });
});
