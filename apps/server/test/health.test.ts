import { afterEach, describe, expect, it, vi } from "vitest";
import type { Problem } from "../lib/env";

const ping = vi.fn<() => Promise<boolean>>();
const problems = vi.fn<() => Promise<Problem[]>>();
vi.mock("../lib/db", () => ({ ping: () => ping() }));
vi.mock("../lib/env", () => ({ startupProblems: () => problems() }));
const { GET } = await import("../app/api/health/route");
import pkg from "../package.json";

describe("GET /api/health", () => {
  afterEach(() => {
    ping.mockReset();
    problems.mockReset();
  });

  it("returns 200 ok with version when ready and the database answers", async () => {
    problems.mockResolvedValue([]);
    ping.mockResolvedValue(true);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ status: "ok", version: pkg.version, db: "ok" });
  });

  it("returns 503 ORG-DB-503 when the database stops answering after startup", async () => {
    problems.mockResolvedValue([]);
    ping.mockResolvedValue(false);
    const res = await GET();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ status: "degraded", version: pkg.version, db: "unreachable", codes: ["ORG-DB-503"] });
  });

  it("returns 503 with the startup codes and no names or values when a required check failed", async () => {
    problems.mockResolvedValue([
      { code: "ORG-CFG-001", subject: "ORGROOT_SECRET", problem: "Missing", fix: "x" },
      { code: "ORG-CFG-002", subject: "ORGROOT_ADMIN_PASSWORD", problem: "Under 12 characters", fix: "y" },
    ]);
    const res = await GET();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ status: "error", version: pkg.version, db: "unchecked", codes: ["ORG-CFG-001", "ORG-CFG-002"] });
    expect(ping).not.toHaveBeenCalled();
  });

  it("reports db unreachable for ORG-CFG-003", async () => {
    problems.mockResolvedValue([{ code: "ORG-CFG-003", subject: "DATABASE_URL", problem: "Can't connect", fix: "z" }]);
    expect(await (await GET()).json()).toMatchObject({ db: "unreachable", codes: ["ORG-CFG-003"] });
  });
});
