import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Problem } from "../lib/env";

let problems: Problem[] = [];
vi.mock("../lib/env", () => ({ startupProblems: async () => problems }));
const { proxy, config } = await import("../proxy");
const req = (path: string) => new NextRequest(new URL(path, "http://localhost:3000"));
const rewriteOf = (r: Response) => r.headers.get("x-middleware-rewrite");

describe("proxy while startup checks fail", () => {
  afterEach(() => {
    problems = [];
  });

  it("passes everything through when ready", async () => {
    for (const p of ["/", "/machines", "/api/v1/scans"]) {
      const r = await proxy(req(p));
      expect(r.headers.get("x-middleware-next")).toBe("1");
      expect(rewriteOf(r)).toBeNull();
    }
  });

  it("answers every page itself with 503 and the configuration error page, so no page code runs", async () => {
    problems = [{ code: "ORG-CFG-001", subject: "ORGROOT_SECRET", problem: "Missing", fix: "f" }];
    for (const p of ["/", "/machines", "/login", "/settings?x=1"]) {
      const r = await proxy(req(p));
      expect(r.status, p).toBe(503);
      expect(r.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(r.headers.get("cache-control")).toBe("no-store");
      expect(rewriteOf(r)).toBeNull();
      expect(r.headers.get("x-middleware-next")).toBeNull();
      expect(await r.text()).toContain('<td class="mono">ORGROOT_SECRET</td>');
    }
  });

  it("answers API routes with 503 and the catalog code, leaving health to its handler", async () => {
    problems = [{ code: "ORG-CFG-003", subject: "DATABASE_URL", problem: "Can't connect", fix: "f" }];
    const r = await proxy(req("/api/v1/scans"));
    expect(r.status).toBe(503);
    expect(await r.json()).toMatchObject({ code: "ORG-CFG-003", message: "Database unreachable. This server is not ready." });
    expect((await proxy(req("/api/health"))).headers.get("x-middleware-next")).toBe("1");
  });

  it("does not run on static assets", () => {
    const re = new RegExp(`^${config.matcher[0]}$`);
    expect(re.test("/machines")).toBe(true);
    for (const p of ["/_next/static/x.js", "/images/glass-box.png", "/icon.svg"]) expect(re.test(p), p).toBe(false);
  });
});
