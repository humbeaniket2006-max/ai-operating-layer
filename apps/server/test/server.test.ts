import { createHash } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { cpSync, existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { hostname, userInfo } from "node:os";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPersonalToken } from "../lib/people";
import { CLI, fixtureMachine } from "./doctor";
import { testDb, url as dbUrl } from "./pg";

// Boots the built standalone server (as in the Docker image), bound to 127.0.0.1 while the public URL
// says localhost. `pnpm test` runs `next build` first, so the build is always there.
const dir = fileURLToPath(new URL("../.next/standalone/apps/server/", import.meta.url));
const PASSWORD = "VALUE-correct-horse-battery";

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

describe("built server in configuration-error mode, bound to 127.0.0.1", () => {
  let child: ChildProcess;
  let base = "";
  let log = "";

  beforeAll(async () => {
    expect(existsSync(`${dir}server.js`), "run `next build` first").toBe(true);
    // As the Dockerfile does: standalone output does not include public/.
    cpSync(fileURLToPath(new URL("../public", import.meta.url)), `${dir}public`, { recursive: true });
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      ORGROOT_PUBLIC_URL: `http://localhost:${port}`,
      DATABASE_URL: "postgres://orgroot:VALUE-db-pw@127.0.0.1:1/orgroot",
      ORGROOT_ADMIN_PASSWORD: PASSWORD,
    };
    child = spawn(process.execPath, ["server.js"], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout!.on("data", (d) => (log += d));
    child.stderr!.on("data", (d) => (log += d));
    for (let i = 0; i < 100; i++) {
      if (log.includes("ORG-CFG-001")) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(log).toContain("ORG-CFG-001 ORGROOT_SECRET: Missing");
    // The first request loads the proxy, slowly when all suites start at once; the 2 s below are for answering.
    await (await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(15_000) })).body?.cancel();
  }, 30_000);

  afterAll(() => {
    child?.kill();
  });

  const get = (path: string, init?: RequestInit) => fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(2000), redirect: "manual" });

  it.each(["/", "/machines", "/login", "/does-not-exist"])("%s answers 503 with the configuration error page within 2 s", async (path) => {
    const t0 = performance.now();
    const res = await get(path);
    const html = await res.text();
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(res.status).toBe(503);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(html).toContain("Server not ready · ORG-CFG-001");
    expect(html).toContain('<td class="mono">ORGROOT_SECRET</td>');
    expect(html).toContain('src="/images/glass-padlock.png" alt="" width="96" height="96"');
    expect(html).toContain("--accent: #E8743B;"); // tokens inlined
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(html).not.toContain("VALUE");
  });

  it("answers the same for a Host header naming a loopback IP or the public name", async () => {
    for (const host of ["127.0.0.1", "localhost", "orgroot.example.internal"]) {
      const res = await get("/", { headers: { host } });
      expect(res.status, host).toBe(503);
      await res.body?.cancel();
    }
  });

  it("health and API routes answer 503 JSON with the code", async () => {
    const health = await get("/api/health");
    expect(health.status).toBe(503);
    expect(await health.json()).toMatchObject({ status: "error", codes: ["ORG-CFG-001"] });
    const api = await get("/api/v1/scans", { method: "POST", body: "{}" });
    expect(api.status).toBe(503);
    expect(await api.json()).toMatchObject({ code: "ORG-CFG-001" });
  });

  it("serves the Geist fonts the page names", async () => {
    const html = await (await get("/")).text();
    const urls = [...html.matchAll(/url\("(\/fonts\/[^"]+)"\)/g)].map((m) => m[1]!);
    expect(urls).toHaveLength(2);
    for (const u of urls) {
      const res = await get(u);
      expect(res.status, u).toBe(200);
      expect(res.headers.get("content-type"), u).toBe("font/woff2");
      await res.body?.cancel();
    }
  });

  it("serves static assets normally and never logs a value", async () => {
    const img = await get("/images/glass-padlock.png");
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");
    await img.body?.cancel();
    expect(log).not.toContain("VALUE");
  });
});


// The proxy's redirects only fail inside Next.js's adapter (a relative Location threw ERR_INVALID_URL and
// every signed-out page answered 500), so the sign-in flow is checked on the built server too.
describe.skipIf(!dbUrl)("built server ready, bound to 127.0.0.1: sign-in flow", () => {
  let child: ChildProcess;
  let base = "";
  let log = "";
  const SECRET = "VALUE-" + "k".repeat(48);
  let database: Awaited<ReturnType<typeof testDb>>;

  beforeAll(async () => {
    database = await testDb("server");
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      ORGROOT_PUBLIC_URL: `http://localhost:${port}`,
      DATABASE_URL: database.url,
      ORGROOT_SECRET: SECRET,
      ORGROOT_TRUST_PROXY: "true",
      ORGROOT_ADMIN_PASSWORD: PASSWORD,
    };
    child = spawn(process.execPath, ["server.js"], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout!.on("data", (d) => (log += d));
    child.stderr!.on("data", (d) => (log += d));
    for (let i = 0; i < 100; i++) {
      const ok = await fetch(`${base}/api/health`).then((r) => r.status === 200, () => false);
      if (ok) break;
      await new Promise((r) => setTimeout(r, 100));
    }
  }, 20_000);

  afterAll(async () => {
    child?.kill();
    await database?.drop();
  });

  const go = (path: string, init?: RequestInit) => fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(5000), redirect: "manual" });
  const signIn = (password: string, origin = base) =>
    go("/api/session", { method: "POST", headers: { origin, "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": "10.7.7.7" }, body: new URLSearchParams({ password }) });

  it("redirects signed-out pages to /login with a relative Location, keeping the 127.0.0.1 host", async () => {
    for (const path of ["/", "/machines"]) {
      const r = await go(path);
      expect(r.status, path).toBe(307);
      expect(r.headers.get("location"), path).toBe("/login");
    }
    expect((await go("/login")).status).toBe(200);
  });

  it("signs in from the 127.0.0.1 origin, serves the dashboard, bounces /login, then signs out", async () => {
    expect((await signIn(PASSWORD, "https://evil.example")).status).toBe(403);
    const r = await signIn(PASSWORD);
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/");
    const setCookie = r.headers.get("set-cookie")!;
    expect(setCookie).toMatch(/^orgroot_session=v1\.[^;]+; Path=\/; Max-Age=604800; HttpOnly; SameSite=Strict$/);
    const cookie = setCookie.split(";")[0]!;
    const home = await go("/", { headers: { cookie } });
    expect(home.status).toBe(200);
    expect(await home.text()).toContain("Sign out");
    const login = await go("/login", { headers: { cookie } });
    expect(login.status).toBe(307);
    expect(login.headers.get("location")).toBe("/");
    const out = await go("/api/session", { method: "POST", headers: { cookie, "content-type": "application/x-www-form-urlencoded" }, body: "intent=logout" });
    expect(out.status).toBe(303);
    expect(out.headers.get("set-cookie")).toMatch(/^orgroot_session=; .*Max-Age=0/);
  });

  it("connects a machine end to end: token, upload, row on Machines, revoke", async () => {
    const cookie = (await signIn(PASSWORD)).headers.get("set-cookie")!.split(";")[0]!;
    const json = { cookie, origin: base, "content-type": "application/json" };
    expect((await go("/api/machines", { method: "POST", headers: { origin: base }, body: "{}" })).status).toBe(401);
    const made = await go("/api/machines", { method: "POST", headers: json, body: JSON.stringify({ name: "build-runner", teamId: null }) });
    expect(made.status).toBe(201);
    const { id, token } = (await made.json()) as { id: string; token: string };
    expect(token).toMatch(/^orgr_mt_[0-9A-Za-z]{43}$/);
    const page = async () => (await (await go("/machines", { headers: { cookie } })).text()).replaceAll("<!-- -->", "");
    expect(await page()).toContain("Waiting for first scan");
    expect(await page()).not.toContain(token);

    // No session cookie: the proxy lets /api/v1/* through and the token decides.
    const upload = (t: string) => go("/api/v1/scans", { method: "POST", headers: { authorization: `Bearer ${t}`, "content-type": "application/json" }, body: readFileSync(new URL("fixtures/doctor-report.json", import.meta.url)) });
    const r = await upload(token);
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({ grade: 0, findings: 17 });
    expect(await page()).toContain("Grade 0 · 17 findings");
    expect((await go("/", { headers: { cookie } })).status).toBe(200); // Overview itself, no redirect to Machines

    expect((await go(`/api/machines?id=${id}`, { method: "DELETE", headers: { cookie, origin: "https://evil.example" } })).status).toBe(403);
    expect((await go(`/api/machines?id=${id}`, { method: "DELETE", headers: { cookie, origin: base } })).status).toBe(204);
    expect((await upload(token)).status).toBe(401);
    expect(await page()).toContain("Token revoked. Uploads are refused.");
    expect(log).not.toContain(token);
  });

  it("the real CLI scans a machine, uploads, and the scan shows on Machines with ~ paths only", async () => {
    const cookie = (await signIn(PASSWORD)).headers.get("set-cookie")!.split(";")[0]!;
    const made = await go("/api/machines", { method: "POST", headers: { cookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ name: "cli-laptop", teamId: null }) });
    const { id, token } = (await made.json()) as { id: string; token: string };
    const machine = fixtureMachine();
    // Inside the home folder, so every path must be shown as ~ wherever this repo is checked out.
    renameSync(`${machine}/project`, `${machine}/home/project`);
    const doctor = (args: string[], env: Record<string, string> = {}) =>
      new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
        const p = spawn(process.execPath, [CLI, "doctor", ...args], { cwd: `${machine}/home/project`, env: { HOME: `${machine}/home`, USERPROFILE: `${machine}/home`, NODE_ENV: "production", ...env } });
        let out = "";
        let err = "";
        p.stdout.on("data", (d) => (out += d));
        p.stderr.on("data", (d) => (err += d));
        p.on("close", (code) => resolve({ code, out, err }));
      });
    try {
      const r = await doctor(["--json", "--upload", base], { ORGROOT_TOKEN: token });
      expect(r.err).toBe(`Uploading this report to ${base}/api/v1/scans\nUploaded. See it on your server's Machines page.\n`);
      expect(r.code).toBe(1); // critical findings, as without --upload
      const local = JSON.parse(r.out) as { scores: { headline: number }; findings: unknown[] };

      const html = (await (await go("/machines", { headers: { cookie } })).text()).replaceAll("<!-- -->", "");
      expect(html).toContain("cli-laptop");
      expect(html).toContain(`Grade ${local.scores.headline} · ${local.findings.length} findings`);
      const [row] = await database.db<{ report: { findings: { checkId: string; message: string; sourceFile: string }[]; servers: { sourceFile: string }[]; files: { path: string }[] } }[]>`select report from scans where machine_id = ${id}`;
      const { findings, servers, files } = row!.report;
      const paths = [...findings.map((f) => f.sourceFile), ...servers.map((s) => s.sourceFile), ...files.map((f) => f.path)];
      expect(paths.length).toBeGreaterThan(20);
      expect(paths.filter((p) => !p.startsWith("~/"))).toEqual([]);
      for (const text of [JSON.stringify(row!.report), html]) {
        expect(text).not.toContain(machine);
        expect(text).not.toMatch(/\/(?:Users|home)\/\w/);
        expect(text).not.toMatch(/FAKE|sk-F|ghp_|xoxb|AKIA/); // not even the 4 characters the local report shows
      }
      const secrets = findings.filter((f) => f.checkId === "plaintext-secret").map((f) => f.message);
      expect(secrets.length).toBeGreaterThan(0);
      for (const m of secrets) expect(m).toMatch(/^Literal secret in [\w ]+ \((?:API key|GitHub token|Slack token|AWS access key|bearer token|secret) \*{4}\)\.$/);
      for (const name of [userInfo().username, hostname()]) if (name.length > 5) expect(JSON.stringify(row!.report).toLowerCase()).not.toContain(name.toLowerCase());

      const refused = await doctor(["--upload", base], { ORGROOT_TOKEN: `orgr_mt_${"0".repeat(43)}` });
      expect(refused.code).toBe(2);
      expect(refused.err).toContain("orgroot: upload refused: ORG-INGEST-401 Machine token unknown or revoked. Fix: Create a new token for that machine.");
      await database.db`alter table machines rename to machines_gone`;
      const down = await doctor(["--upload", base], { ORGROOT_TOKEN: token }).finally(() => database.db`alter table machines_gone rename to machines`);
      expect(down.code).toBe(2);
      expect(down.err).toContain("orgroot: upload refused: ORG-DB-503 Database connection lost. Fix: Nothing was saved. Check that Postgres is running, then try again.");
      expect(down.err).not.toMatch(/retr(?:y|ies)/i); // the CLI sends once
      const missing = await doctor(["--upload", base]);
      expect(missing.code).toBe(2);
      expect(missing.err).toContain("ORGROOT_TOKEN");
      expect(log).not.toContain(token);
    } finally {
      rmSync(machine, { recursive: true, force: true });
    }
  }, 30_000);

  it("with ORGROOT_TRUST_PROXY, counts by the last address, which the proxy added; earlier ones can't be used to get around it", async () => {
    const wrong = (xff: string) => go("/api/session", { method: "POST", headers: { "x-forwarded-for": xff, "content-type": "application/x-www-form-urlencoded" }, body: "password=nope" });
    const to: (string | null)[] = [];
    for (let i = 0; i < 5; i++) to.push((await wrong(`6.6.6.${i}, 10.7.7.10`)).headers.get("location"));
    expect(to).toEqual([4, 3, 2, 1].map((n) => `/login?error=1&left=${n}`).concat("/login?locked=1"));
    expect((await wrong("10.7.7.11")).headers.get("location")).toBe("/login?error=1&left=4");
  });

  it("shows the lock alert to the locked address only, with or without ?locked=1", async () => {
    const from = (ip: string) => ({ "x-forwarded-for": ip });
    for (let i = 0; i < 5; i++) await go("/api/session", { method: "POST", headers: { ...from("10.7.7.8"), "content-type": "application/x-www-form-urlencoded" }, body: "password=nope" });
    expect(await (await go("/login", { headers: from("10.7.7.8") })).text()).toContain("ORG-AUTH-429");
    expect(await (await go("/login?locked=1", { headers: from("10.7.7.9") })).text()).not.toContain("ORG-AUTH-429");
  });

  it("answers the new pages on a server without provider keys", async () => {
    const cookie = (await signIn(PASSWORD)).headers.get("set-cookie")!.split(";")[0]!;
    const [m] = await database.db<{ id: string }[]>`select id from machines where name = 'cli-laptop'`;
    for (const [path, has] of [["/", "Org grade"], ["/servers", "MCP server"], ["/findings", "open findings"], [`/machines/${m!.id}`, "Headline grade"], ["/cost", "AI cost is off"], ["/settings", "ORGROOT_SCAN_RETENTION_DAYS"]] as const) {
      const r = await go(path, { headers: { cookie } });
      expect(r.status, path).toBe(200);
      expect((await r.text()).replaceAll("<!-- -->", ""), path).toContain(has);
    }
    expect((await go("/machines/999999", { headers: { cookie } })).status).toBe(404);
    expect((await go("/findings")).status).toBe(307);
    expect((await go("/servers")).headers.get("location")).toMatch(/\/login$/);
  });

  it("serves Brain cards over /mcp without a session, and logs neither the search nor the token", async () => {
    const [p] = await database.db<{ id: string }[]>`insert into people (name, path, level) values ('Test', '', 1) returning id`;
    await database.db`insert into cards (path, label, title, body) values ('', 'public', 'Wifi', 'The guest network is called VALUE-lobby.')`;
    const { token } = (await createPersonalToken(p!.id, SECRET, database.db))!;
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    try {
      expect(JSON.stringify(await client.callTool({ name: "search_cards", arguments: { query: "guest wifi qwertysearch" } }))).toContain("VALUE-lobby");
    } finally {
      await client.close();
    }
    expect((await go("/mcp", { method: "POST", body: "{}" })).status).toBe(401);
    expect((await go("/mcp")).status).toBe(405);
    expect(log).not.toMatch(/qwertysearch|orgr_pt_/);
  });

  it("connects a Claude app over HTTP, and logs no code, token or verifier", async () => {
    const [p] = await database.db<{ id: string }[]>`insert into people (name, path, level) values ('App', '', 1) returning id`;
    const { token } = (await createPersonalToken(p!.id, SECRET, database.db))!;
    const unauthorized = await go("/mcp", { method: "POST", body: "{}" });
    const metadata = /resource_metadata="([^"]+)"/.exec(unauthorized.headers.get("www-authenticate")!)![1]!;
    const { resource, authorization_servers } = await (await go(new URL(metadata).pathname)).json();
    expect(await (await go("/.well-known/oauth-authorization-server")).json()).toMatchObject({ issuer: authorization_servers[0], code_challenge_methods_supported: ["S256"], client_id_metadata_document_supported: true });

    const verifier = "verifier-".padEnd(43, "x");
    const back = "https://claude.ai/api/mcp/auth_callback";
    const request = { client_id: "https://claude.ai/oauth/mcp-client-metadata", redirect_uri: back, response_type: "code", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", state: "s", resource };
    const page = await go(`/oauth/authorize?${new URLSearchParams(request)}`);
    expect([page.status, page.headers.get("content-security-policy")]).toEqual([200, "frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self' https://claude.ai"]);
    expect((await go("/login")).headers.get("content-security-policy")).toContain("form-action 'self'"); // every other page: nowhere else
    expect((await go("/login")).headers.get("content-security-policy")).not.toContain("claude.ai");

    const sent = await go("/oauth/confirm", { method: "POST", headers: { origin: authorization_servers[0] }, body: new URLSearchParams({ ...request, token }) });
    const code = new URL(sent.headers.get("location")!).searchParams.get("code")!;
    const form = { grant_type: "authorization_code", code, client_id: request.client_id, redirect_uri: back, code_verifier: verifier, resource };
    const tokens = await (await go("/oauth/token", { method: "POST", body: new URLSearchParams(form) })).json();
    const list = () => go("/mcp", { method: "POST", headers: { authorization: `Bearer ${tokens.access_token}`, accept: "application/json, text/event-stream", "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' });
    expect((await list()).status).toBe(200);
    expect((await go("/people", { headers: { authorization: `Bearer ${tokens.access_token}` } })).status).toBe(307);
    expect((await go("/oauth/token", { method: "POST", body: new URLSearchParams(form) })).status).toBe(400);
    expect((await list()).status).toBe(401);
    expect(log).not.toMatch(/orgr_|verifier-/);
  });

  it("never logs the password or the secret", () => {
    expect(log).not.toContain("VALUE");
  });
});

// Dashboard end to end: the real CLI uploads, the server's own timer syncs cost, and the pages show both.
// The providers are test/mock-providers.mjs, loaded into the server process: fixtures only, any other host fails.
describe.skipIf(!dbUrl)("built server with provider keys: dashboard, findings, machine, cost, settings", () => {
  const KEYS = { ANTHROPIC_ADMIN_KEY: "sk-ant-admin" + "01-VALUE-9f2c", OPENAI_ADMIN_KEY: "sk-admin-" + "VALUE-77aa" };
  let child: ChildProcess;
  let base = "";
  let log = "";
  let cookie = "";
  let database: Awaited<ReturnType<typeof testDb>>;
  const seen: string[] = []; // every response body

  const go = async (path: string, init: RequestInit = {}) => {
    const r = await fetch(`${base}${path}`, { ...init, headers: { cookie, origin: base, ...init.headers }, signal: AbortSignal.timeout(5000), redirect: "manual" });
    const raw = await r.text();
    seen.push(raw, JSON.stringify([...r.headers]));
    return { status: r.status, raw, text: raw.replaceAll("<!-- -->", "").replaceAll("&#x27;", "'").replaceAll("&amp;", "&") };
  };
  const send = (path: string, method: string, body: unknown) => go(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  beforeAll(async () => {
    database = await testDb("e2e");
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      ORGROOT_PUBLIC_URL: `http://localhost:${port}`,
      DATABASE_URL: database.url,
      ORGROOT_SECRET: "VALUE-" + "k".repeat(48),
      ORGROOT_ADMIN_PASSWORD: PASSWORD,
      ...KEYS,
      ORGROOT_SCAN_RETENTION_DAYS: "30",
      NODE_OPTIONS: `--import=${new URL("mock-providers.mjs", import.meta.url).href}`,
      ORGROOT_TEST_PROVIDER_STATUS: JSON.stringify({ openai: { status: 429, headers: { "retry-after": "1200" } } }),
    };
    child = spawn(process.execPath, ["server.js"], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout!.on("data", (d) => (log += d));
    child.stderr!.on("data", (d) => (log += d));
    // Ready once the first sync is done: one provider stored, the other refused.
    for (let i = 0; i < 100; i++) {
      const rows = await database.db`select 1 from cost_sync where last_success_at is not null or error_code is not null`.catch(() => []);
      if (rows.length === 2) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const signIn = await fetch(`${base}/api/session`, { method: "POST", redirect: "manual", headers: { origin: base, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ password: PASSWORD }) });
    cookie = signIn.headers.get("set-cookie")!.split(";")[0]!;
  }, 30_000);

  afterAll(async () => {
    child?.kill();
    await database?.drop();
  });

  it("goes from an empty server to graded machines and cost by team", async () => {
    const empty = await go("/");
    expect(empty.status).toBe(200);
    expect(empty.text).toContain("No machines yet");

    // Settings: a team, then the mapping of what the sync found.
    const team = await send("/api/settings", "POST", { name: "Growth" });
    expect(team.status).toBe(201);
    const teamId = (JSON.parse(team.raw) as { id: string }).id;
    const before = (await go("/settings")).text;
    for (const x of ["eng-prod", "Default workspace", "Unassigned", "30 days", "From .env"]) expect(before).toContain(x);
    expect((await send("/api/settings", "PUT", { mapping: [{ provider: "anthropic", sourceId: "wrkspc_eng", teamId }] })).status).toBe(204);

    // A machine, scanned by the real CLI.
    const made = JSON.parse((await send("/api/machines", "POST", { name: "e2e-laptop", teamId: null })).raw) as { id: string; token: string };
    const machine = fixtureMachine();
    try {
      const code = await new Promise((resolve) => {
        const env = { HOME: `${machine}/home`, USERPROFILE: `${machine}/home`, NODE_ENV: "production", ORGROOT_TOKEN: made.token } as const;
        spawn(process.execPath, [CLI, "doctor", "--upload", base], { cwd: `${machine}/project`, env, stdio: "ignore" }).on("close", resolve);
      });
      expect(code).toBe(1);
    } finally {
      rmSync(machine, { recursive: true, force: true });
    }
    expect((await send("/api/machines", "PATCH", { id: made.id, teamId })).status).toBe(204);

    const home = (await go("/?days=7")).text;
    for (const x of ["1 machine, 1 team", "Org grade", `href="/machines/${made.id}"`, "plaintext-secret", "AI cost by team · 7 days", "$521", "OpenAI: no data yet · ORG-COST-429"]) expect(home).toContain(x);
    expect(home).toMatch(/aria-label="\d+ open critical"/);
    expect(home).toContain("1 integration needs attention");

    const findings = (await go("/findings?severity=critical&q=E2E")).text;
    expect(findings).toContain("plaintext-secret");
    expect(findings).toContain("MCP01");
    expect(findings).not.toContain('class="badge high"');
    expect((await go("/findings?q=nothing-like-this")).text).toContain("Nothing matches");

    const detail = (await go(`/machines/${made.id}`)).text;
    for (const x of ["e2e-laptop", "Machine · Growth", "Headline grade", "(API key ****)", "then rotate the exposed secret"]) expect(detail).toContain(x);

    const cost = (await go("/cost")).text;
    for (const x of ["$814 in the last 30 days", "across 1 team.", "Synced just now · 5 workspaces", "OpenAI: rate limit reached.", "There is no data from it yet.", "ORG-COST-429", "$521 · 64% of total"]) expect(cost).toContain(x);
  }, 30_000);

  it("never sends or logs a key, a secret's characters, a person or a provider's error text", () => {
    expect(seen.length).toBeGreaterThan(15);
    for (const x of [...seen, log]) expect(x).not.toMatch(/VALUE|9f2c|77aa|FAKE|PERSON|person@|BODY-TEXT|sk-F|ghp_F/);
    expect(log).toContain("ORG-COST-429 OpenAI cost sync failed; next attempt in 20 min");
    expect(log).not.toContain("unexpected request");
  });

  it("sends the security headers on pages, API answers and static files", async () => {
    for (const path of ["/login", "/machines", "/api/health", "/api/v1/scans", "/images/glass-key.png"]) {
      const r = await fetch(base + path, { redirect: "manual" });
      await r.body?.cancel();
      expect(r.headers.get("content-security-policy"), path).toContain("frame-ancestors 'none'");
      expect([r.headers.get("x-frame-options"), r.headers.get("x-content-type-options"), r.headers.get("referrer-policy")], path).toEqual(["DENY", "nosniff", "same-origin"]);
    }
  });

  it("has no image resizer open to everyone", async () => {
    const r = await fetch(`${base}/_next/image?url=%2Fimages%2Fstill-life.jpg&w=3840&q=75`);
    await r.body?.cancel();
    expect(r.status).toBe(404);
  });

  it("keeps at most 512 KB of a body in memory before the token check, and still answers 413 for a large report", async () => {
    const body = "x".repeat(2_000_000);
    const anonymous = await fetch(`${base}/api/v1/scans`, { method: "POST", body });
    expect(anonymous.status).toBe(401);
    await anonymous.body?.cancel();
    expect(log).toContain("Request body exceeded 512KB for /api/v1/scans");
    const { token } = JSON.parse((await send("/api/machines", "POST", { name: "large-report", teamId: null })).raw) as { token: string };
    const large = await fetch(`${base}/api/v1/scans`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body });
    expect(large.status).toBe(413);
    expect(await large.json()).toMatchObject({ code: "ORG-INGEST-413" });
  });

  // Last: it locks sign-in for this server.
  it("without ORGROOT_TRUST_PROXY, ignores X-Forwarded-For: a new address in each request doesn't help", async () => {
    const to: (string | null)[] = [];
    for (let i = 0; i < 6; i++) {
      const r = await fetch(`${base}/api/session`, { method: "POST", redirect: "manual", headers: { "x-forwarded-for": `10.9.9.${i}`, "content-type": "application/x-www-form-urlencoded" }, body: "password=nope" });
      to.push(r.headers.get("location"));
    }
    expect(to).toEqual([4, 3, 2, 1].map((n) => `/login?error=1&left=${n}`).concat("/login?locked=1", "/login?locked=1"));
  });
});
