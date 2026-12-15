import { spawn, type ChildProcess } from "node:child_process";
import { cpSync, existsSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { hostname, userInfo } from "node:os";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
  }, 20_000);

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
    expect((await go("/", { headers: { cookie } })).headers.get("location")).toBe("/machines");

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
    const doctor = (args: string[], env: Record<string, string> = {}) =>
      new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
        const p = spawn(process.execPath, [CLI, "doctor", ...args], { cwd: `${machine}/project`, env: { HOME: `${machine}/home`, USERPROFILE: `${machine}/home`, NODE_ENV: "production", ...env } });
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
      const missing = await doctor(["--upload", base]);
      expect(missing.code).toBe(2);
      expect(missing.err).toContain("ORGROOT_TOKEN");
      expect(log).not.toContain(token);
    } finally {
      rmSync(machine, { recursive: true, force: true });
    }
  }, 30_000);

  it("shows the lock alert to the locked address only, with or without ?locked=1", async () => {
    const from = (ip: string) => ({ "x-forwarded-for": ip });
    for (let i = 0; i < 5; i++) await go("/api/session", { method: "POST", headers: { ...from("10.7.7.8"), "content-type": "application/x-www-form-urlencoded" }, body: "password=nope" });
    expect(await (await go("/login", { headers: from("10.7.7.8") })).text()).toContain("ORG-AUTH-429");
    expect(await (await go("/login?locked=1", { headers: from("10.7.7.9") })).text()).not.toContain("ORG-AUTH-429");
  });

  it("never logs the password or the secret", () => {
    expect(log).not.toContain("VALUE");
  });
});
