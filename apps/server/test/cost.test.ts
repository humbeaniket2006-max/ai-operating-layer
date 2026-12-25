import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchAnthropic } from "../lib/cost/anthropic";
import { CostError, retryAfter, toBuckets } from "../lib/cost/http";
import { fetchOpenAI } from "../lib/cost/openai";
import { costSummary, dayLabel, listSources, money, providerStates, utc } from "../lib/cost/read";
import { backoff, enabledProviders, retryKeyErrors, syncProvider, today } from "../lib/cost/sync";
import { migrate, type Sql } from "../lib/db";
import type { Env } from "../lib/env";
import { pruneScans, tick } from "../lib/jobs";
import { saveMapping } from "../lib/teams";
import { mockFetch, type Call } from "./mock-providers.mjs";
import { testDb, url } from "./pg";

const ANT = "sk-ant-admin" + "01-FAKE";
const OAI = "sk-admin-" + "FAKE";
const DAY = 86_400_000;
const to = today();
const from = new Date(to.getTime() - 90 * DAY);
const day = (n: number) => new Date(to.getTime() - n * DAY).toISOString().slice(0, 10);
const signal = () => AbortSignal.timeout(5000);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Anthropic cost report", () => {
  it("follows pages, reads cents, sums lines before rounding, and names workspaces", async () => {
    const calls: Call[] = [];
    vi.stubGlobal("fetch", mockFetch({}, calls));
    const r = await fetchAnthropic(ANT, from, to, signal());
    expect(r.buckets).toEqual([
      { sourceId: "wrkspc_eng", day: day(3), cents: 52101, currency: "USD" }, // 52000.4 + 100.4 cents: rounding each line first would give 52100
      { sourceId: "wrkspc_growth", day: day(3), cents: 21200, currency: "USD" },
      { sourceId: "default", day: day(1), cents: 8001, currency: "USD" },
      { sourceId: "wrkspc_old", day: day(1), cents: 123, currency: "USD" },
    ]);
    // An archived workspace stays only while it has cost.
    expect(r.sources).toEqual([
      { id: "wrkspc_eng", label: "eng-prod" },
      { id: "wrkspc_growth", label: "growth" },
      { id: "wrkspc_old", label: "old-content" },
      { id: "wrkspc_idle", label: "idle" },
      { id: "default", label: "Default workspace" },
    ]);
    expect(calls.map((c) => c.url.pathname)).toEqual(["/v1/organizations/cost_report", "/v1/organizations/cost_report", "/v1/organizations/workspaces", "/v1/organizations/workspaces"]);
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({ starting_at: from.toISOString(), ending_at: to.toISOString(), bucket_width: "1d", "group_by[]": "workspace_id", limit: "31" });
    expect(calls[1]!.url.searchParams.get("page")).toBe("page_2");
    expect(calls[3]!.url.searchParams.get("after_id")).toBe("wrkspc_growth");
    for (const c of calls) {
      expect(c.headers).toEqual({ "x-api-key": ANT, "anthropic-version": "2026-10-21" });
      expect(c.redirect).toBe("error");
      expect(c.url.href).not.toContain("sk-");
    }
  });
});

describe("OpenAI costs", () => {
  it("follows pages, turns dollars into cents, and keeps no user or API key field", async () => {
    const calls: Call[] = [];
    vi.stubGlobal("fetch", mockFetch({}, calls));
    const r = await fetchOpenAI(OAI, from, to, signal());
    expect(r.buckets).toEqual([
      { sourceId: "proj_build", day: day(2), cents: 6800, currency: "USD" },
      { sourceId: "proj_ads", day: day(1), cents: 3200, currency: "USD" },
      { sourceId: "none", day: day(1), cents: 150, currency: "USD" },
    ]);
    expect(r.sources).toEqual([
      { id: "proj_build", label: "build" },
      { id: "proj_ads", label: "ads" },
      { id: "none", label: "No project" },
    ]);
    expect(JSON.stringify(r)).not.toMatch(/PERSON|user|email|key/i);
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({ start_time: String(from.getTime() / 1000), end_time: String(to.getTime() / 1000), bucket_width: "1d", group_by: "project_id", limit: "180" });
    expect(calls.map((c) => c.url.searchParams.get("page") ?? c.url.searchParams.get("after"))).toEqual([null, "page_AAA", null, "proj_build"]);
    for (const c of calls) expect(c.headers).toEqual({ authorization: `Bearer ${OAI}` });
  });
});

describe("provider errors", () => {
  const failing = async (provider: "anthropic" | "openai", key: string, status: number, headers?: Record<string, string>) => {
    vi.stubGlobal("fetch", mockFetch({ [provider]: { status, headers } }));
    const err = await (provider === "anthropic" ? fetchAnthropic : fetchOpenAI)(key, from, to, signal()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CostError);
    expect(String((err as Error).stack) + JSON.stringify(err)).not.toMatch(/BODY-TEXT|FAKE/);
    return err as CostError;
  };

  it.each([
    ["anthropic", ANT, 401, "ORG-COST-401"],
    ["anthropic", "sk-ant-api03-" + "x", 401, "ORG-COST-403"], // a working key of the wrong kind
    ["anthropic", ANT, 403, "ORG-COST-403"],
    ["anthropic", ANT, 404, "ORG-COST-403"],
    ["anthropic", ANT, 429, "ORG-COST-429"],
    ["anthropic", ANT, 500, "ORG-COST-5XX"],
    ["anthropic", ANT, 529, "ORG-COST-5XX"],
    ["openai", OAI, 401, "ORG-COST-401"],
    ["openai", "sk-proj-" + "x", 401, "ORG-COST-403"],
    ["openai", OAI, 403, "ORG-COST-403"],
    ["openai", OAI, 429, "ORG-COST-429"],
    ["openai", OAI, 503, "ORG-COST-5XX"],
  ] as const)("%s %# answers %s -> code", async (provider, key, status, code) => {
    expect((await failing(provider, key, status)).code).toBe(code);
  });

  it("reads Retry-After as seconds or a date, at most a day", async () => {
    expect((await failing("openai", OAI, 429, { "retry-after": "90" })).retryAfterMs).toBe(90_000);
    const now = Date.parse("2026-12-15T12:00:00Z");
    expect(retryAfter("Tue, 15 Dec 2026 12:10:00 GMT", now)).toBe(600_000);
    expect(retryAfter("Tue, 15 Dec 2026 11:00:00 GMT", now)).toBe(0);
    expect(retryAfter("999999999")).toBe(DAY);
    expect(retryAfter("soon")).toBeUndefined();
    expect(retryAfter(null)).toBeUndefined();
  });

  it("no network, a body that isn't JSON, another shape or currency, and an endless cursor are ORG-COST-5XX", async () => {
    const json = (o: unknown) => async () => new Response(JSON.stringify(o));
    const result = (extra: object) => ({ data: [{ starting_at: "2026-12-14T00:00:00Z", results: [{ amount: "1", currency: "USD", workspace_id: null, ...extra }] }], has_more: false, next_page: null });
    for (const f of [
      async () => Promise.reject(new TypeError("fetch failed")),
      async () => new Response("<html>"),
      json({}),
      json(result({ amount: "1e9" })),
      json({ data: [], has_more: true, next_page: "again" }),
    ]) {
      vi.stubGlobal("fetch", f);
      await expect(fetchAnthropic(ANT, from, to, signal())).rejects.toMatchObject({ code: "ORG-COST-5XX" });
    }
  });
});

it("amounts, days and times are formatted the same everywhere", () => {
  expect([0, 42, 99, 100, 95049, 123456789, -250].map(money)).toEqual(["$0", "$0.42", "$0.99", "$1", "$950", "$1,234,568", "-$3"]);
  expect(dayLabel("2026-11-15")).toBe("15 Nov");
  const now = Date.parse("2026-12-15T16:00:00Z");
  expect(utc(new Date("2026-12-15T14:20:00Z"), now)).toBe("14:20 UTC");
  expect(utc(new Date("2026-12-14T11:02:00Z"), now)).toBe("14 Dec, 11:02 UTC");
  expect(toBuckets([])).toEqual([]);
  expect([0, 1, 2, 50].map(backoff)).toEqual([300_000, 600_000, 1_200_000, 21_600_000]);
});

describe.skipIf(!url)("cost sync (needs ORGROOT_TEST_DATABASE_URL)", () => {
  let t: Awaited<ReturnType<typeof testDb>>;
  let db: Sql;
  let log: ReturnType<typeof vi.spyOn>;
  const both = ["anthropic", "openai"] as const;
  beforeAll(async () => {
    t = await testDb("cost");
    db = t.db;
    await migrate(db);
  });
  afterAll(() => t?.drop());
  beforeEach(async () => {
    await db`truncate teams, machines, scans, findings, cost_buckets, cost_sources, cost_sync restart identity cascade`;
    log = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  const state = async (hours = 6) => (await providerStates([...both], hours, db))[1]!;

  it("stores daily totals and names, and nothing finer", async () => {
    vi.stubGlobal("fetch", mockFetch());
    expect(await syncProvider("anthropic", ANT, 6, db)).toBe("ok");
    expect(await syncProvider("openai", OAI, 6, db)).toBe("ok");
    expect(await db`select provider, source_id, day::text, usd_cents::int from cost_buckets order by 1, 2`).toHaveLength(7);
    const dump = JSON.stringify([await db`select * from cost_buckets`, await db`select * from cost_sources`, await db`select * from cost_sync`]);
    expect(dump).not.toMatch(/PERSON|FAKE|sk-/);
    expect(log).not.toHaveBeenCalled();
  });

  it("totals by day, provider and team; what isn't mapped is Unassigned; the mapping survives a sync", async () => {
    vi.stubGlobal("fetch", mockFetch());
    await syncProvider("anthropic", ANT, 6, db);
    await syncProvider("openai", OAI, 6, db);
    await db`insert into teams (path, name) values ('engineering', 'Engineering'), ('growth', 'Growth'), ('empty', 'Empty')`;
    expect(await saveMapping([{ provider: "anthropic", sourceId: "wrkspc_eng", teamId: "1" }, { provider: "openai", sourceId: "proj_build", teamId: "1" }, { provider: "anthropic", sourceId: "wrkspc_growth", teamId: "2" }, { provider: "openai", sourceId: "nope", teamId: "2" }], db)).toBe(3);
    const s = await costSummary([...both], 7, db);
    expect(s.days).toEqual([7, 6, 5, 4, 3, 2, 1].map(day));
    expect(s.perDay).toEqual([0, 0, 0, 0, 73301, 6800, 8001 + 123 + 3200 + 150]);
    expect(s.perProvider).toEqual({ anthropic: 81425, openai: 10150 });
    expect(s.total).toBe(91575);
    expect(s.teams).toEqual([{ name: "Engineering", cents: 58901 }, { name: "Growth", cents: 21200 }]);
    expect(s.unassigned).toBe(11474);
    expect((await costSummary(["openai"], 7, db)).total).toBe(10150); // a provider without a key no longer counts
    expect((await costSummary([], 7, db)).total).toBe(0);
    expect((await listSources(["anthropic"], db)).map((x) => [x.label, x.team_id, x.cents])).toEqual([["eng-prod", "1", 52101], ["growth", "2", 21200], ["Default workspace", null, 8001], ["old-content", null, 123], ["idle", null, 0]]);

    await db`update cost_sync set last_success_at = now() - interval '7 hours'`;
    await db`insert into cost_sources (provider, source_id, label) values ('anthropic', 'gone', 'gone')`;
    expect(await syncProvider("anthropic", ANT, 6, db)).toBe("ok");
    expect((await costSummary([...both], 7, db)).teams).toEqual(s.teams);
    expect(await db`select 1 from cost_sources where source_id = 'gone'`).toHaveLength(0);
  });

  it("syncs only when the cache is older than the interval, and only once at a time", async () => {
    const calls: Call[] = [];
    vi.stubGlobal("fetch", mockFetch({}, calls));
    const results = await Promise.all(Array.from({ length: 5 }, () => syncProvider("openai", OAI, 6, db)));
    expect(results.sort()).toEqual(["not-due", "not-due", "not-due", "not-due", "ok"]);
    expect(calls).toHaveLength(4);
    expect(await syncProvider("openai", OAI, 6, db)).toBe("not-due");
    await db`update cost_sync set last_success_at = now() - interval '5 hours 59 minutes'`;
    expect(await syncProvider("openai", OAI, 6, db)).toBe("not-due");
    await db`update cost_sync set last_success_at = now() - interval '6 hours'`;
    expect(await syncProvider("openai", OAI, 6, db)).toBe("ok");
    // A server that died during a sync holds the lease only until it runs out.
    await db`update cost_sync set last_success_at = null, running_until = now() + interval '1 minute'`;
    expect(await syncProvider("openai", OAI, 6, db)).toBe("not-due");
    await db`update cost_sync set running_until = now() - interval '1 second'`;
    expect(await syncProvider("openai", OAI, 6, db)).toBe("ok");
  });

  it("keeps cached data on every error, waits as told, then recovers", async () => {
    vi.stubGlobal("fetch", mockFetch());
    await syncProvider("openai", OAI, 6, db);
    for (const [status, code, seconds] of [[401, "ORG-COST-401", 21600], [403, "ORG-COST-403", 21600], [429, "ORG-COST-429", 1200], [500, "ORG-COST-5XX", 300]] as const) {
      await db`update cost_sync set last_success_at = now() - interval '6 hours', error_code = null, error_at = null, next_attempt_at = null, failures = 0`;
      vi.stubGlobal("fetch", mockFetch({ openai: { status, headers: status === 429 ? { "retry-after": "1200" } : undefined } }));
      expect(await syncProvider("openai", OAI, 6, db)).toBe(code);
      const s = await state();
      expect(s.error?.code).toBe(code);
      expect(Math.abs(s.error!.next.getTime() - Date.now() - seconds * 1000)).toBeLessThan(5000);
      expect(await syncProvider("openai", OAI, 6, db)).toBe("not-due");
      expect((await costSummary(["openai"], 7, db)).total).toBe(10150);
    }
    // Backoff doubles, and the start of the trouble stays.
    const since = (await state()).error!.since;
    await db`update cost_sync set next_attempt_at = now()`;
    await syncProvider("openai", OAI, 6, db);
    const again = (await state()).error!;
    expect(again.since).toEqual(since);
    expect(Math.abs(again.next.getTime() - Date.now() - 600_000)).toBeLessThan(5000);
    await db`update cost_sync set next_attempt_at = now()`;
    vi.stubGlobal("fetch", mockFetch());
    expect(await syncProvider("openai", OAI, 6, db)).toBe("ok");
    expect((await state()).error).toBeNull();
    const text = log.mock.calls.flat().join("\n");
    expect(text).toContain("ORG-COST-429 OpenAI cost sync failed; next attempt in 20 min");
    expect(text).not.toMatch(/BODY-TEXT|FAKE|sk-/);
  });

  it.each([["anthropic", ANT, 81425], ["openai", OAI, 10150]] as const)("%s: one amount that isn't USD refuses the whole answer and keeps the cached data", async (provider, key, cached) => {
    vi.stubGlobal("fetch", mockFetch());
    await syncProvider(provider, key, 6, db);
    expect((await db`select distinct currency from cost_buckets`).map((r) => r.currency)).toEqual(["USD"]);
    await db`update cost_sync set last_success_at = now() - interval '6 hours'`;
    vi.stubGlobal("fetch", mockFetch({ [provider]: { costs: `${provider}-costs-eur` } }));
    expect(await syncProvider(provider, key, 6, db)).toBe("ORG-COST-5XX");
    expect((await providerStates([provider], 6, db))[0]!.error).toMatchObject({ code: "ORG-COST-5XX", currency: true });
    expect((await costSummary([provider], 7, db)).total).toBe(cached);
    expect(String(log.mock.calls[0])).toContain("(currency is not USD); next attempt in 5 min");
    await db`update cost_sync set next_attempt_at = now()`;
    vi.stubGlobal("fetch", mockFetch());
    expect(await syncProvider(provider, key, 6, db)).toBe("ok");
    expect((await providerStates([provider], 6, db))[0]!.error).toBeNull();
  });

  it("a restart tries a rejected key at once, but still waits out a rate limit", async () => {
    vi.stubGlobal("fetch", mockFetch({ anthropic: { status: 401 }, openai: { status: 429, headers: { "retry-after": "600" } } }));
    await syncProvider("anthropic", ANT, 6, db);
    await syncProvider("openai", OAI, 6, db);
    await retryKeyErrors(db);
    vi.stubGlobal("fetch", mockFetch());
    expect(await syncProvider("anthropic", ANT, 6, db)).toBe("ok");
    expect(await syncProvider("openai", OAI, 6, db)).toBe("not-due");
  });

  it("ORG-COST-STALE: only when older than two intervals", async () => {
    await db`insert into cost_sync (provider, last_success_at) values ('openai', now() - interval '11 hours')`;
    expect((await state(6)).stale).toBe(false);
    expect((await state(5)).stale).toBe(true);
    expect((await providerStates(["anthropic"], 6, db))[0]).toMatchObject({ lastSync: null, error: null, stale: false, sources: 0 });
  });

  it("the timer's round syncs only providers with a key, deletes old scans and expired sign-ins, and one failure doesn't stop the rest", async () => {
    const calls: Call[] = [];
    vi.stubGlobal("fetch", mockFetch({}, calls));
    const e = { ANTHROPIC_ADMIN_KEY: undefined, OPENAI_ADMIN_KEY: OAI, ORGROOT_COST_SYNC_HOURS: 6, ORGROOT_SCAN_RETENTION_DAYS: 90 } as Env;
    expect(enabledProviders(e)).toEqual(["openai"]);
    await db`insert into teams (path, name) values ('', 'Everyone') on conflict do nothing`;
    await db`insert into people (name, path, level) values ('Test', '', 1)`;
    await db`insert into personal_tokens (person_id, token_hash) select id, 'h' from people`;
    await db`insert into oauth_grants (personal_token_id, client_id) select id, 'c' from personal_tokens`;
    await db`insert into oauth_secrets (hash, kind, grant_id, expires_at) select 'h', 'access', id, now() - interval '1 second' from oauth_grants`;
    await db`alter table scans rename to scans_gone`;
    try {
      await tick(e, db);
    } finally {
      await db`alter table scans_gone rename to scans`;
    }
    expect(new Set(calls.map((c) => c.provider))).toEqual(new Set(["openai"]));
    expect((await state()).lastSync).not.toBeNull();
    expect(await db`select 1 from oauth_grants`).toHaveLength(0);
    expect(log.mock.calls).toEqual([["ORG-DB-503 deleting old scans failed (42P01)"]]);
  });

  it("retention deletes scans past the limit with their findings; 0 keeps all", async () => {
    await db`insert into machines (name, token_hash) values ('m', 'h')`;
    for (const age of [1, 89, 91, 400]) {
      const [s] = await db`insert into scans (machine_id, received_at, doctor_version, headline, security, cost, auth, reliability, report) values (1, now() - make_interval(days => ${age}), '0.1.0', 1, 1, 1, 1, 1, '{}') returning id`;
      await db`insert into findings (scan_id, check_id, severity, category, server, client) values (${s!.id}, 'x', 'low', 'cost', 's', 'cursor')`;
    }
    expect(await pruneScans(0, db)).toBe(0);
    expect(await pruneScans(90, db)).toBe(2);
    expect((await db`select scan_id::int from findings order by 1`).map((r) => r.scan_id)).toEqual([1, 2]);
    expect(await db`select 1 from machines`).toHaveLength(1);
  });
});
