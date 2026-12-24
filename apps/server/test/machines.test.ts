import { readFileSync } from "node:fs";
import type { Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FAKE_GHP, FAKE_SK, runDoctor } from "./doctor";
import { testDb, url } from "./pg";

const ENV = vi.hoisted(() => ({ ORGROOT_PUBLIC_URL: "https://orgroot.example.internal", ORGROOT_SECRET: "s".repeat(48) }));
const holder = vi.hoisted(() => ({ db: undefined as unknown, cookie: undefined as string | undefined }));
vi.mock("../lib/env", () => ({ env: () => ENV }));
vi.mock("../lib/db", async (orig) => ({ ...(await orig<typeof import("../lib/db")>()), sql: () => holder.db }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (holder.cookie ? { value: holder.cookie } : undefined) }) }));
const { migrate, MIGRATIONS_DIR } = await import("../lib/db");
const { hashToken, MACHINE_NAME, newToken, TOKEN_RE } = await import("../lib/tokens");
const { hasSecret } = await import("../lib/redact");
const { MAX_REPORT_BYTES, parseReport } = await import("../lib/ingest");
const { ago, listMachines, machineStatus, STALE_MS } = await import("../lib/grade");
const { signSession } = await import("../lib/session");
const scans = await import("../app/api/v1/scans/route");
const machines = await import("../app/api/machines/route");

const FIXTURE = readFileSync(new URL("fixtures/doctor-report.json", import.meta.url), "utf8");
const report = () => JSON.parse(FIXTURE);
/** The fixture as the server keeps it: "~" for the home folder, and no character of a masked secret. */
const stored = () => JSON.parse(FIXTURE.replaceAll("/home/dev/", "~/").replace(/, [^,]{4}\*{4}\)/g, " ****)"));

describe("machine tokens", () => {
  it("are orgr_mt_ plus 32 random bytes in fixed-length base62", () => {
    expect(newToken()).toMatch(TOKEN_RE);
    expect(newToken()).not.toBe(newToken());
    expect(newToken(undefined, Buffer.alloc(32))).toBe(`orgr_mt_${"0".repeat(43)}`);
    // The largest value still fits, and decodes back: no bits are lost.
    const max = newToken(undefined, Buffer.alloc(32, 255)).slice(8);
    const digits = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    expect([...max].reduce((n, c) => n * 62n + BigInt(digits.indexOf(c)), 0n)).toBe(2n ** 256n - 1n);
  });

  it("hash depends on the token and on ORGROOT_SECRET", () => {
    const t = newToken();
    expect(hashToken(t, "a")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(t, "a")).not.toBe(hashToken(t, "b"));
    expect(hashToken(t, "a")).not.toBe(hashToken(newToken(), "a"));
  });

  it("machine names", () => {
    for (const ok of ["a", "aniket-laptop", "build runner.02", "büro_mac", "x".repeat(64)]) expect(MACHINE_NAME.test(ok), ok).toBe(true);
    for (const bad of ["", " a", "a ", "-a", "a\nb", "<b>", "a\u202eb", "x".repeat(65)]) expect(MACHINE_NAME.test(bad), bad).toBe(false);
  });
});

describe("hasSecret", () => {
  it("finds provider keys, machine tokens and URL passwords anywhere, including object keys", () => {
    for (const s of [FAKE_SK, `x ${FAKE_GHP} y`, newToken(), newToken("orgr_pt_"), "https://user:hunter2@host/x"]) {
      expect(hasSecret({ a: [{ b: s }] }), "value").toBe(true);
      expect(hasSecret({ [s]: 1 }), "key").toBe(true);
    }
  });
  it("accepts masked values and ordinary names", () => {
    for (const s of ["sk-F****", "****", "https://user:FAKE****@host", "https://user:****@host", "task-management-server", "disk-cleaner-mcp-server", "orgr_mt_…7c21", "http://host:8080/a@b"])
      expect(hasSecret(s), s).toBe(false);
    expect(hasSecret(report())).toBe(false);
  });
  it("is linear on long input", () => {
    const t = performance.now();
    for (const s of ["://a:".repeat(50_000), "sk-".repeat(80_000), "://" + "a".repeat(250_000)]) hasSecret(s);
    expect(performance.now() - t).toBeLessThan(1000);
  });
});

describe("parseReport", () => {
  it("the committed fixture is what the real CLI prints today, and it is accepted", async () => {
    expect(await runDoctor()).toBe(FIXTURE);
    expect(parseReport(FIXTURE)).toEqual({ report: stored() });
  });
  it.each([
    ["not JSON", "{"],
    ["not an object", "[]"],
    ["a missing field", JSON.stringify({ ...report(), version: undefined })],
    ["an unknown field", JSON.stringify({ ...report(), extra: 1 })],
    ["a score out of range", JSON.stringify({ ...report(), scores: { ...report().scores, auth: 101 } })],
    ["an unknown severity", JSON.stringify({ ...report(), findings: [{ ...report().findings[0], severity: "bad" }] })],
  ])("ORG-INGEST-400 for %s", (_, body) => expect(parseReport(body)).toEqual({ code: "ORG-INGEST-400" }));
  it("ORG-INGEST-422 for an unmasked secret, also in an unknown field", () => {
    const r = report();
    r.findings[0].message = `Literal secret (${FAKE_SK}).`;
    expect(parseReport(JSON.stringify(r))).toEqual({ code: "ORG-INGEST-422" });
    expect(parseReport(JSON.stringify({ ...report(), extra: FAKE_GHP }))).toEqual({ code: "ORG-INGEST-422" });
  });
});

describe("machineStatus and ago", () => {
  const now = Date.UTC(2026, 11, 15);
  const at = (ms: number) => new Date(now - ms);
  const m = { id: "1", name: "m", team: null, revoked_at: null, last_scan_at: at(0), last_rejected_at: null, last_rejected_code: null, upload_window_at: at(0), headline: 65, findings: 7 };
  it("covers every row in machines.html and errors.html", () => {
    expect(machineStatus(m, now)).toEqual({ kind: "graded", grade: 65, findings: 7 });
    expect(machineStatus({ ...m, last_scan_at: null, headline: null }, now)).toEqual({ kind: "waiting" });
    expect(machineStatus({ ...m, last_scan_at: at(STALE_MS) }, now)).toEqual({ kind: "stale" });
    expect(machineStatus({ ...m, last_rejected_code: "ORG-INGEST-422" }, now)).toEqual({ kind: "rejected", code: "ORG-INGEST-422" });
    expect(machineStatus({ ...m, revoked_at: at(0) }, now)).toEqual({ kind: "revoked" });
    expect(machineStatus({ ...m, revoked_at: at(0), last_rejected_code: "ORG-INGEST-401" }, now)).toEqual({ kind: "revoked", code: "ORG-INGEST-401" });
    expect(machineStatus({ ...m, last_rejected_code: "ORG-INGEST-429" }, now)).toEqual({ kind: "limited", code: "ORG-INGEST-429", until: new Date(m.upload_window_at!.getTime() + 3_600_000) });
    expect(machineStatus({ ...m, last_rejected_code: "ORG-INGEST-429", upload_window_at: at(3_600_000) }, now).kind).toBe("graded"); // the hour is over
  });
  it("formats ages", () => {
    expect([0, 59_000, 120_000, 3_600_000, 47 * 3_600_000, 8 * 86_400_000].map((d) => ago(at(d), now))).toEqual(["now", "now", "2 min", "1 h", "47 h", "8 d"]);
    expect(ago(null, now)).toBe("–");
  });
});

describe.skipIf(!url)("machines and ingest on Postgres (needs ORGROOT_TEST_DATABASE_URL)", () => {
  let t: Awaited<ReturnType<typeof testDb>>;
  let db: Sql;
  beforeAll(async () => {
    t = await testDb("ingest");
    db = t.db as unknown as Sql;
    holder.db = db;
    await migrate(t.db, MIGRATIONS_DIR);
  });
  afterAll(() => t?.drop());
  beforeEach(async () => {
    holder.cookie = signSession(ENV.ORGROOT_SECRET);
    await db`truncate teams, machines, scans, findings restart identity cascade`;
  });

  const create = (body: unknown, headers: Record<string, string> = {}) =>
    machines.POST(new Request("https://orgroot.example.internal/api/machines", { method: "POST", headers: { origin: ENV.ORGROOT_PUBLIC_URL, ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }));
  const revoke = (id: string) => machines.DELETE(new Request(`https://orgroot.example.internal/api/machines?id=${id}`, { method: "DELETE", headers: { origin: ENV.ORGROOT_PUBLIC_URL } }));
  const made = async (name = "laptop") => (await (await create({ name, teamId: null })).json()) as { id: string; token: string };
  const upload = (token: string | undefined, body: BodyInit = FIXTURE) =>
    scans.POST(new Request("https://orgroot.example.internal/api/v1/scans", { method: "POST", headers: token === undefined ? {} : { authorization: `Bearer ${token}` }, body, duplex: "half" } as RequestInit));
  const row = async () => (await listMachines())[0]!;
  const count = async () => (await db<{ n: number }[]>`select count(*)::int as n from scans`)[0]!.n;

  it("creates a token once and stores only its hash", async () => {
    const [team] = await db<{ id: string }[]>`insert into teams (path, name) values ('growth', 'Growth') returning id`;
    const r = await create({ name: " laptop ", teamId: team!.id });
    expect(r.status).toBe(201);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const { token } = (await r.json()) as { token: string };
    expect(token).toMatch(TOKEN_RE);
    const all = JSON.stringify(await db`select * from machines`);
    expect(all).toContain(hashToken(token, ENV.ORGROOT_SECRET));
    expect(all).not.toContain(token.slice(8));
    expect(await row()).toMatchObject({ name: "laptop", team: "Growth", headline: null });
  });

  it("refuses bad names, unknown teams, duplicates, cross-site posts and missing sessions", async () => {
    for (const body of ["{", { name: "", teamId: null }, { name: "<b>", teamId: null }, { name: "a", teamId: "1; drop" }, { name: "a" }, { name: "a", teamId: "99" }, { name: "x".repeat(5000), teamId: null }])
      expect((await create(body)).status, JSON.stringify(body).slice(0, 40)).toBe(400);
    await made("a");
    const dup = await create({ name: "a", teamId: null });
    expect(dup.status).toBe(409);
    expect(await dup.text()).not.toContain("orgr_mt_");
    expect((await create({ name: "b", teamId: null }, { origin: "https://evil.example" })).status).toBe(403);
    holder.cookie = undefined;
    expect((await create({ name: "b", teamId: null })).status).toBe(401);
    expect((await revoke("1")).status).toBe(401);
    expect(await listMachines()).toHaveLength(1);
  });

  it("stores the real CLI report: scan, findings, last_scan_at", async () => {
    const { id, token } = await made();
    const r = await upload(token);
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ id: "1", grade: 0, findings: report().findings.length });
    const [scan] = await db`select * from scans`;
    const { headline, security, cost, auth, reliability } = report().scores;
    expect(scan).toMatchObject({ machine_id: id, doctor_version: report().version, headline, security, cost, auth, reliability, report: stored() });
    const rows = await db`select check_id, severity, category, server, client from findings order by id`;
    expect([...rows]).toEqual(report().findings.map((f: Record<string, string>) => ({ check_id: f.checkId, severity: f.severity, category: f.category, server: f.server, client: f.client })));
    expect(machineStatus(await row())).toEqual({ kind: "graded", grade: 0, findings: report().findings.length });
  });

  it("the row shows the latest scan, and a report without findings is fine", async () => {
    const { token } = await made();
    await upload(token);
    const clean = { ...report(), findings: [], scores: { security: 100, cost: 100, auth: 100, reliability: 100, headline: 100 } };
    expect((await upload(token, JSON.stringify(clean))).status).toBe(201);
    expect(machineStatus(await row())).toEqual({ kind: "graded", grade: 100, findings: 0 });
  });

  it("stores raw home folders from any client as ~, in every part of the report", async () => {
    const { token } = await made();
    const r = report();
    r.findings[0].sourceFile = "/Users/alice/.cursor/mcp.json";
    r.findings[1].message = 'projects["/Users/alice/app"].mcpServers is not an object.';
    r.servers[0].sourceFile = "C:\\Users\\alice\\.codex\\config.toml";
    r.files[0].path = "/home/alice/.claude.json";
    r.errors = ["failed in /home/alice/x"];
    expect((await upload(token, JSON.stringify(r))).status).toBe(201);
    const [scan] = await db<{ report: ReturnType<typeof report> }[]>`select report from scans`;
    const kept = scan!.report;
    expect(kept.findings[0].sourceFile).toBe("~/.cursor/mcp.json");
    expect(kept.findings[1].message).toBe('projects["~/app"].mcpServers is not an object.');
    expect(kept.servers[0].sourceFile).toBe("~/.codex/config.toml");
    expect(kept.files[0].path).toBe("~/.claude.json");
    expect(kept.errors).toEqual(["failed in ~/x"]);
    expect(JSON.stringify(kept)).not.toMatch(/alice|\/Users\/|\/home\//);
  });

  it("keeps only the type of a masked secret, whatever form the client sends", async () => {
    const { token } = await made();
    const r = report();
    const sent = ["(sk-F****)", "(****)", "(secret, ****)", "(GitHub token, ghp_****)", "(GitHub token ****)"];
    sent.forEach((m, i) => (r.findings[i].message = `Literal secret in arg 1 ${m}.`));
    expect((await upload(token, JSON.stringify(r))).status).toBe(201);
    const [scan] = await db<{ report: ReturnType<typeof report> }[]>`select report from scans`;
    expect(scan!.report.findings.slice(0, 5).map((f: { message: string }) => f.message.slice(24))).toEqual(["(****).", "(****).", "(secret ****).", "(GitHub token ****).", "(GitHub token ****)."]);
  });

  it("stores names with NUL and lone surrogates, which Postgres can't hold, as U+FFFD", async () => {
    const { token } = await made();
    const r = report();
    r.findings[0].server = "a\0b\ud800c";
    expect((await upload(token, JSON.stringify(r))).status).toBe(201);
    expect((await db`select server from findings order by id limit 1`)[0]!.server).toBe("a�b�c");
  });

  it("ORG-INGEST-401: no token, malformed, unknown, another secret, revoked; nothing stored", async () => {
    const { id, token } = await made();
    for (const bad of [undefined, "", "junk", newToken(), `${token}x`]) {
      const r = await upload(bad);
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ code: "ORG-INGEST-401", message: "Machine token unknown or revoked.", fix: "Create a new token for that machine." });
    }
    expect((await revoke(id)).status).toBe(204);
    expect((await revoke(id)).status).toBe(404);
    expect(machineStatus(await row())).toEqual({ kind: "revoked" });
    expect((await upload(token)).status).toBe(401);
    expect(machineStatus(await row())).toEqual({ kind: "revoked", code: "ORG-INGEST-401" });
    expect(await count()).toBe(0);
  });

  it("a token writes only to its own machine, whatever the request says", async () => {
    const a = await made("a");
    const b = await made("b");
    expect((await upload(a.token)).status).toBe(201);
    expect((await upload(a.token, JSON.stringify({ ...report(), machine_id: b.id }))).status).toBe(400);
    expect([...(await db`select machine_id from scans`)]).toEqual([{ machine_id: a.id }]);
    expect((await listMachines()).find((m) => m.name === "b")).toMatchObject({ last_scan_at: null, last_rejected_code: null });
  });

  it("a new token for a revoked machine keeps its scans; the old token stays dead", async () => {
    const old = await made();
    await upload(old.token);
    await revoke(old.id);
    const next = await made();
    expect(next.id).toBe(old.id);
    expect(machineStatus(await row())).toEqual({ kind: "waiting" });
    expect((await upload(old.token)).status).toBe(401);
    expect((await upload(next.token)).status).toBe(201);
    expect(await count()).toBe(2);
  });

  it("ORG-INGEST-413 over 256 KB, with or without Content-Length; exactly 256 KB passes the size check", async () => {
    const { token } = await made();
    const over = "x".repeat(MAX_REPORT_BYTES + 1);
    expect((await upload(token, over)).status).toBe(413);
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(over));
        c.close();
      },
    });
    expect((await upload(token, stream)).status).toBe(413);
    expect(machineStatus(await row())).toEqual({ kind: "rejected", code: "ORG-INGEST-413" });
    expect((await upload(token, FIXTURE.padEnd(MAX_REPORT_BYTES, " "))).status).toBe(201);
  });

  it("ORG-INGEST-422 and 400: refused, not stored, not echoed or logged, shown on the row until the next good upload", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { token } = await made();
    const r = report();
    r.servers[0].name = FAKE_SK;
    const res = await upload(token, JSON.stringify(r));
    expect(res.status).toBe(422);
    const text = await res.text();
    expect(Object.keys(JSON.parse(text))).toEqual(["code", "message", "fix"]);
    expect(text).not.toContain(FAKE_SK.slice(4));
    expect(await count()).toBe(0);
    expect(machineStatus(await row())).toEqual({ kind: "rejected", code: "ORG-INGEST-422" });
    expect((await upload(token, "{}")).status).toBe(400);
    expect(machineStatus(await row())).toEqual({ kind: "rejected", code: "ORG-INGEST-400" });
    await upload(token);
    expect(machineStatus(await row()).kind).toBe("graded");
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it("ORG-INGEST-429 after 60 uploads in an hour, also in parallel, with the time it ends", async () => {
    const { token } = await made();
    const codes = (await Promise.all(Array.from({ length: 65 }, () => upload(token, "{}")))).map((r) => r.status);
    expect(codes.filter((c) => c === 400)).toHaveLength(60);
    expect(codes.filter((c) => c === 429)).toHaveLength(5);
    const r = await upload(token);
    const wait = Number(r.headers.get("retry-after"));
    expect(wait).toBeGreaterThan(3500);
    expect(wait).toBeLessThanOrEqual(3600);
    expect((await r.json()).message).toMatch(/^Too many uploads from one machine \(60 per hour\)\. Accepting again at \d{4}-\d\d-\d\dT[\d:.]+Z\.$/);
    expect(await count()).toBe(0);
    await db`update machines set upload_window_at = now() - interval '61 minutes'`;
    expect((await upload(token)).status).toBe(201);
  });

  it("ORG-DB-503 when the database fails, logging a code and never the report", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { token } = await made();
    await db`alter table findings rename to findings_gone`;
    try {
      const r = await upload(token);
      expect(r.status).toBe(503);
      // The dashboard retries by itself; a script or the CLI doesn't, so the API must not say so.
      expect(await r.json()).toEqual({ code: "ORG-DB-503", message: "Database connection lost.", fix: "Nothing was saved. Check that Postgres is running, then try again." });
      expect(await count()).toBe(0); // rolled back with the scan
      expect(err.mock.calls).toEqual([["ORG-DB-503 POST /api/v1/scans failed (42P01)"]]);
    } finally {
      await db`alter table findings_gone rename to findings`;
      err.mockRestore();
    }
  });
});
