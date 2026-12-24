import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Problem } from "../lib/env";
import { SESSION_MS, signSession } from "../lib/session";

const SECRET = "s".repeat(48);
let problems: Problem[] = [];
vi.mock("../lib/env", () => ({ startupProblems: async () => problems, env: () => ({ ORGROOT_SECRET: SECRET }) }));
const { proxy, config } = await import("../proxy");
const req = (path: string, cookie?: string) => {
  const r = new NextRequest(new URL(path, "http://localhost:3000"));
  if (cookie) r.cookies.set("orgroot_session", cookie);
  return r;
};
const passes = (r: Response) => r.headers.get("x-middleware-next") === "1";

describe("proxy while startup checks fail", () => {
  afterEach(() => {
    problems = [];
  });

  it("answers every page itself with 503 and the configuration error page, so no page code runs", async () => {
    problems = [{ code: "ORG-CFG-001", subject: "ORGROOT_SECRET", problem: "Missing", fix: "f" }];
    for (const p of ["/", "/machines", "/login", "/settings?x=1"]) {
      const r = await proxy(req(p));
      expect(r.status, p).toBe(503);
      expect(r.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(r.headers.get("cache-control")).toBe("no-store");
      expect(r.headers.get("x-middleware-rewrite")).toBeNull();
      expect(passes(r)).toBe(false);
      expect(await r.text()).toContain('<td class="mono">ORGROOT_SECRET</td>');
    }
  });

  it("answers API routes with 503 and the catalog code, leaving health to its handler", async () => {
    problems = [{ code: "ORG-CFG-003", subject: "DATABASE_URL", problem: "Can't connect", fix: "f" }];
    for (const p of ["/api/v1/scans", "/mcp", "/oauth/token", "/.well-known/oauth-authorization-server"]) {
      const r = await proxy(req(p));
      expect(r.status, p).toBe(503);
      expect(await r.json(), p).toMatchObject({ code: "ORG-CFG-003", message: "Database unreachable. This server is not ready." });
    }
    expect(passes(await proxy(req("/api/health")))).toBe(true);
  });

  it("does not run on static assets", () => {
    const re = new RegExp(`^${config.matcher[0]}$`);
    expect(re.test("/machines")).toBe(true);
    for (const p of ["/_next/static/x.js", "/images/glass-box.png", "/fonts/Geist-Variable.woff2", "/icon.svg"]) expect(re.test(p), p).toBe(false);
  });
});

describe("proxy session guard", () => {
  it("lets public paths through without a session", async () => {
    for (const p of ["/login", "/api/session", "/api/health", "/api/v1/scans", "/mcp", "/oauth/authorize", "/oauth/confirm", "/oauth/token", "/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-authorization-server"]) expect(passes(await proxy(req(p))), p).toBe(true);
  });

  it("sends pages without a valid session to /login with an absolute same-host Location (the adapter relativizes it)", async () => {
    for (const cookie of [undefined, "junk", signSession("o".repeat(48))]) {
      const r = await proxy(req("/machines", cookie));
      expect(r.status).toBe(307);
      expect(r.headers.get("location")).toBe("http://localhost:3000/login");
    }
  });

  it("adds the ORG-AUTH-440 notice when the session expired", async () => {
    const old = signSession(SECRET, Date.now() - SESSION_MS - 1);
    expect((await proxy(req("/", old))).headers.get("location")).toBe("http://localhost:3000/login?expired=1");
  });

  it("answers API routes without a session with 401 JSON", async () => {
    const r = await proxy(req("/api/machines"));
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ code: "ORG-AUTH-440", message: "Session expired.", fix: "Sign in again. Sessions last 12 hours." });
  });

  it("passes a valid session, and sends a signed-in visit to /login on to /", async () => {
    const ok = signSession(SECRET);
    expect(passes(await proxy(req("/machines", ok)))).toBe(true);
    expect(passes(await proxy(req("/api/machines", ok)))).toBe(true);
    expect((await proxy(req("/login", ok))).headers.get("location")).toBe("http://localhost:3000/");
  });
});
