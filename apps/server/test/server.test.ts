import { spawn, type ChildProcess } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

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

const dbUrl = process.env.ORGROOT_TEST_DATABASE_URL;
if (process.env.CI && !dbUrl) throw new Error("ORGROOT_TEST_DATABASE_URL is required in CI");

// The proxy's redirects only fail inside Next.js's adapter (a relative Location threw ERR_INVALID_URL and
// every signed-out page answered 500), so the sign-in flow is checked on the built server too.
describe.skipIf(!dbUrl)("built server ready, bound to 127.0.0.1: sign-in flow", () => {
  let child: ChildProcess;
  let base = "";
  let log = "";
  const SECRET = "VALUE-" + "k".repeat(48);

  beforeAll(async () => {
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      ORGROOT_PUBLIC_URL: `http://localhost:${port}`,
      DATABASE_URL: dbUrl,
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

  afterAll(() => {
    child?.kill();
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
