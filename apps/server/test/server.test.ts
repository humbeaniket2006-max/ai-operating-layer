import { spawn, type ChildProcess } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Boots the built standalone server (as in the Docker image) with ORGROOT_SECRET missing.
// `pnpm test` runs `next build` first, so the build is always there.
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

  it("serves static assets normally and never logs a value", async () => {
    const img = await get("/images/glass-padlock.png");
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");
    await img.body?.cancel();
    expect(log).not.toContain("VALUE");
  });
});
