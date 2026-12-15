import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sql } from "../lib/db";
import { testDb, url } from "./pg";

const KEYS = { ANTHROPIC_ADMIN_KEY: "sk-ant-admin" + "01-FAKEKEY-9f2c", OPENAI_ADMIN_KEY: "sk-admin-" + "FAKEKEY-77aa" };
const ENV = vi.hoisted(() => ({}) as Record<string, unknown>);
const holder = vi.hoisted(() => ({ db: undefined as unknown, cookie: undefined as string | undefined }));
vi.mock("../lib/env", async (orig) => ({ ...(await orig<typeof import("../lib/env")>()), env: () => ENV }));
vi.mock("../lib/db", async (orig) => ({ ...(await orig<typeof import("../lib/db")>()), sql: () => holder.db, ping: async () => true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (holder.cookie ? { value: holder.cookie } : undefined) }) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  usePathname: () => "/",
  redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); },
  notFound: () => { throw new Error("NOT_FOUND"); },
}));
const { migrate } = await import("../lib/db");
const { parseReport, storeScan } = await import("../lib/ingest");
const { gradedMachines, listMachines, machineStatus, weakest } = await import("../lib/grade");
const { findingsByCheck, listFindings, openCritical } = await import("../lib/findings");
const { findingsHref, parseFilters } = await import("../lib/findings-url");
const { teamPath } = await import("../lib/teams");
const { clientName, rule } = await import("../lib/rules");
const { signSession } = await import("../lib/session");
const machinesApi = await import("../app/api/machines/route");
const settingsApi = await import("../app/api/settings/route");
const { default: Overview } = await import("../app/(app)/page");
const { default: Machine } = await import("../app/(app)/machines/[id]/page");
const { default: Findings } = await import("../app/(app)/findings/page");
const { default: Cost } = await import("../app/(app)/cost/page");
const { default: Settings } = await import("../app/(app)/settings/page");
const { default: Layout } = await import("../app/(app)/layout");

const FIXTURE = readFileSync(new URL("fixtures/doctor-report.json", import.meta.url), "utf8");
const html = (el: React.ReactNode) => renderToStaticMarkup(el).replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
const text = (s: string) => s.replace(/<[^>]+>/g, "|").replace(/\|[\s|]*/g, "|");
const q = (p: Record<string, string> = {}) => ({ searchParams: Promise.resolve(p) });
const pages = {
  overview: async (p?: Record<string, string>) => html(await Overview(q(p))),
  findings: async (p?: Record<string, string>) => html(await Findings(q(p))),
  cost: async (p?: Record<string, string>) => html(await Cost(q(p))),
  settings: async () => html(await Settings()),
  machine: async (id: string) => html(await Machine({ params: Promise.resolve({ id }) })),
};

it("weakest names the lowest score, the first one on a tie", () => {
  expect(weakest({ security: 80, cost: 95, auth: 65, reliability: 93 })).toBe("auth");
  expect(weakest({ security: 50, cost: 50, auth: 50, reliability: 50 })).toBe("security");
});

it("every rule Doctor has is known here, with its OWASP id", () => {
  for (const id of ["broad-fs-root", "duplicate-server", "insecure-remote", "not-on-allowlist", "plaintext-secret", "shared-secret", "shell-chaining", "typosquat", "unpinned-package", "version-drift"])
    expect(rule(id).title, id).not.toBe(id);
  expect(rule("plaintext-secret").owasp).toBe("MCP01");
  expect(rule("future-check")).toEqual({ title: "future-check", owasp: null });
  expect(clientName("claude-code+vscode")).toBe("Claude Code, VS Code");
  expect(clientName("new-client")).toBe("new-client");
});

it("team paths are valid ltree labels, and different names get different paths", () => {
  expect([" R&D Tools", "Équipe", "ops-2"].map((n) => teamPath(n.trim()))).toEqual(["r_d_tools", "equipe", "ops_2"]);
  const other = ["設計", "開発", "設計 2", "開発 2"].map(teamPath);
  expect(new Set(other).size).toBe(4);
  for (const p of other) expect(p).toMatch(/^[a-z0-9_]+$/);
});

it("findings filters come from the URL; junk is ignored", () => {
  expect(parseFilters({ severity: "high", team: "none", client: "cursor", q: " a%b ", page: "3" })).toEqual({ severity: "high", team: "none", client: "cursor", q: "a%b", page: 3 });
  expect(parseFilters({ severity: "x", team: "1;drop", client: "<b>", q: "", page: "-1" })).toEqual({ page: 1 });
  expect(parseFilters({ q: ["a", "b"], page: "0" })).toEqual({ page: 1 });
  expect(findingsHref({ severity: "low", q: "a b", page: 2 })).toBe("/findings?severity=low&q=a+b&page=2");
  expect(findingsHref({ team: "", page: 1 })).toBe("/findings");
});

describe.skipIf(!url)("dashboard (needs ORGROOT_TEST_DATABASE_URL)", () => {
  let t: Awaited<ReturnType<typeof testDb>>;
  let db: Sql;
  beforeAll(async () => {
    t = await testDb("dash");
    db = t.db;
    holder.db = db;
    await migrate(db);
  });
  afterAll(() => t?.drop());
  beforeEach(async () => {
    vi.restoreAllMocks();
    for (const k of Object.keys(ENV)) delete ENV[k];
    Object.assign(ENV, { ORGROOT_PUBLIC_URL: "https://orgroot.example.internal", ORGROOT_SECRET: "s".repeat(48), ORGROOT_COST_SYNC_HOURS: 6, ORGROOT_SCAN_RETENTION_DAYS: 90 });
    holder.cookie = signSession(ENV.ORGROOT_SECRET as string);
    await db`truncate teams, machines, scans, findings, cost_buckets, cost_sources, cost_sync restart identity cascade`;
  });

  type F = [check: string, severity: string, server: string, client?: string];
  /** A machine with one scan, `daysAgo` days old. */
  async function machine(name: string, o: { team?: string; scores?: [number, number, number, number]; findings?: F[]; daysAgo?: number; revoked?: boolean } = {}) {
    const [m] = await db<{ id: string }[]>`insert into machines (name, token_hash, team_id) values (${name}, ${name}, (select id from teams where name = ${o.team ?? null})) returning id`;
    if (o.scores) await scan(m!.id, o.scores, o.findings, o.daysAgo);
    if (o.revoked) await db`update machines set revoked_at = now() where id = ${m!.id}`;
    return m!.id;
  }
  async function scan(id: string, [security, cost, auth, reliability]: [number, number, number, number], findings: F[] = [], daysAgo = 0) {
    const report = { version: "0.1.0", scores: { security, cost, auth, reliability, headline: Math.min(security, cost, auth, reliability) }, servers: [], files: [], errors: [], findings: findings.map(([checkId, severity, server, client = "cursor"]) => ({ checkId, severity, category: "auth", server, client, sourceFile: "~/x", message: "m", fixHint: "f" })) };
    const s = await storeScan(id, report as never, db);
    await db`update scans set received_at = now() - make_interval(days => ${daysAgo}) where id = ${s}`;
    await db`update machines set last_scan_at = (select max(received_at) from scans where machine_id = ${id}) where id = ${id}`;
  }
  const seed = async () => {
    await db`insert into teams (path, name) values ('growth', 'Growth'), ('engineering', 'Engineering')`;
    const a = await machine("laptop", { team: "Growth", scores: [100, 100, 20, 100], findings: [["plaintext-secret", "critical", "old"]], daysAgo: 3 });
    await scan(a, [80, 95, 65, 93], [["unpinned-package", "medium", "browser"], ["plaintext-secret", "critical", "github"], ["plaintext-secret", "critical", "slack"]]);
    await machine("runner", { team: "Engineering", scores: [70, 100, 100, 100], findings: [["shell-chaining", "high", "deploy", "claude-code+vscode"], ["unpinned-package", "medium", "100%_x"], ["unpinned-package", "medium", "b"], ["unpinned-package", "medium", "c"]] });
    await machine("clean", { scores: [100, 100, 100, 100] });
    await machine("ipad", { team: "Design", scores: [10, 10, 10, 10], findings: [["typosquat", "high", "x"]], daysAgo: 8 });
    await machine("gone", { scores: [5, 5, 5, 5], findings: [["plaintext-secret", "critical", "y"]], revoked: true });
    await machine("new");
    return a;
  };

  it("numbers come from the latest scan of machines seen in the last 7 days with a working token", async () => {
    await seed();
    expect((await gradedMachines()).map((m) => [m.name, m.headline, m.top_check])).toEqual([["laptop", 65, "plaintext-secret"], ["runner", 70, "shell-chaining"], ["clean", 100, null], ["ipad", null, null], ["new", null, null]]);
    expect(await openCritical()).toBe(2);
    expect([...(await findingsByCheck())]).toEqual([{ check_id: "plaintext-secret", n: 2, critical: 2 }, { check_id: "unpinned-package", n: 4, critical: 0 }, { check_id: "shell-chaining", n: 1, critical: 0 }]);
  });

  it("a revoked machine with a new token has no grade until it uploads again", async () => {
    const id = await machine("a", { scores: [50, 50, 50, 50], revoked: true });
    await db`update machines set revoked_at = null, last_scan_at = null where id = ${id}`;
    expect((await gradedMachines())[0]!.headline).toBeNull();
  });

  it("Overview: tiles, machines by grade, findings by check", async () => {
    await seed();
    const out = await pages.overview();
    const s = text(out);
    expect(s).toContain("|3 machines, 2 teams |graded by their weakest score.|");
    expect(s).toContain("|Org grade|65|Lowest machine · limited by Auth|");
    expect(s).toContain("|Critical findings|2|All plaintext secrets|");
    expect(s).toContain("|Machines scanned|3|/ 5|1 not seen in 7 days · 1 waiting for a scan|");
    expect(s).toContain("|AI cost · 30 days|–|No provider key in .env|");
    expect(s).toContain("|laptop|Growth|65|Secret stored in plain text|now|");
    expect(s).toContain("|clean|–|100|No findings|now|");
    expect(s).toContain("|ipad|–|–|Not seen in 7 days|8 d|");
    expect(s).toContain("|new|–|–|Waiting for first scan|–|");
    expect(out).toContain('<a href="/machines/1">laptop</a>');
    expect(out).toContain('<td class="num grade-low">70</td>');
    expect(out).toContain('<td class="num">100</td>');
    expect(out).toContain('<i class="accent" style="width:50%"></i>'); // 2 of 4, the only accented check
    expect(s).toContain("AI cost is off");
    expect(out).not.toContain("aria-label=\"Period\""); // nothing to choose a period for
  });

  it("Overview shows the 10 lowest grades and links to the rest", async () => {
    for (let i = 0; i < 12; i++) await machine(`m${i}`, { scores: [100 - i, 100, 100, 100] });
    const out = await pages.overview();
    expect(text(out)).toContain("Lowest 10 of 12 · all machines");
    expect(out.match(/href="\/machines\/\d+"/g)).toHaveLength(10);
  });

  it("empty states: no machines, only waiting machines, no findings, nothing matches", async () => {
    const empty = await pages.overview();
    expect(empty).toContain("Nothing to grade yet.");
    expect(empty).toContain("<h3>No machines yet</h3>");
    expect(empty).not.toContain("Org grade");
    expect(await pages.findings()).toContain("No machine has a current scan.");
    await machine("new");
    const waiting = text(await pages.overview());
    expect(waiting).toContain("No current grades.");
    expect(waiting).toContain("|Org grade|–|No current scan|");
    expect(waiting).toContain("|Critical findings|–|");
    await machine("clean", { scores: [100, 100, 100, 100] });
    for (const out of [await pages.overview(), await pages.findings()]) expect(out).toContain("Every connected machine passed all checks in its latest scan.");
    await machine("bad", { scores: [1, 1, 1, 1], findings: [["typosquat", "high", "x"]] });
    const none = await pages.findings({ q: "zzz" });
    expect(none).toContain("<h3>Nothing matches</h3>");
    expect(none).toContain("1 open finding ");
  });

  it("findings: severity counts follow the other filters; team, client and search narrow the list", async () => {
    await seed();
    const names = async (f: Record<string, string>) => (await listFindings(parseFilters(f))).rows.map((r) => r.server);
    const all = await listFindings(parseFilters({}));
    expect(all).toMatchObject({ total: 7, machines: 2, scanned: 3, matching: 7, counts: { critical: 2, high: 1, medium: 4, low: 0 }, clients: ["claude-code", "cursor", "vscode"] });
    expect(all.rows.map((r) => r.severity)).toEqual(["critical", "critical", "high", "medium", "medium", "medium", "medium"]);
    expect(await names({ severity: "critical" })).toEqual(["github", "slack"]);
    expect((await listFindings(parseFilters({ severity: "critical", team: "2" }))).counts).toEqual({ critical: 0, high: 1, medium: 3, low: 0 });
    expect(await names({ client: "vscode" })).toEqual(["deploy"]);
    expect(await names({ team: "none" })).toEqual([]);
    expect(await names({ q: "LAPTOP", severity: "medium" })).toEqual(["browser"]);
    expect(await names({ q: "%" })).toEqual(["100%_x"]); // wildcards are literal
    expect(await names({ q: "'; drop table findings; --" })).toEqual([]);
  });

  it("findings: pages of 25, clamped to the last; first seen is the oldest scan with the same finding", async () => {
    const id = await machine("m", { scores: [1, 1, 1, 1], findings: [["typosquat", "high", "s0"]], daysAgo: 5 });
    await scan(id, [1, 1, 1, 1], Array.from({ length: 30 }, (_, i): F => ["typosquat", "high", `s${i}`]));
    const p = await listFindings(parseFilters({ page: "99" }));
    expect([p.page, p.pageCount, p.rows.length, p.matching]).toEqual([2, 2, 5, 30]);
    const out = await pages.findings();
    expect(text(out)).toContain("|s0|m|–|MCP04|5 d|");
    expect(text(out)).toContain("|s1|m|–|MCP04|now|");
    expect(text(out)).toContain("|Showing 25 of 30 · page 1 of 2|");
    expect(out).toContain('<button class="btn secondary sm" type="button" disabled="">Previous</button>');
    expect(out).toContain('href="/findings?page=2">Next</a>');
    expect(await pages.findings({ page: "2", severity: "high" })).toContain('href="/findings?severity=high">Previous</a>');
  });

  it("machine page: ring, sub-scores, last 10 grades, and findings with type-only secrets and the fix", async () => {
    await db`insert into teams (path, name) values ('growth', 'Growth')`;
    const id = await machine("laptop", { team: "Growth" });
    for (let i = 0; i < 11; i++) await scan(id, [50 + i, 100, 100, 100], [], 11 - i);
    // Posted straight from `orgroot doctor --json`, not --upload: it still has the first 4 characters.
    expect(FIXTURE).toContain("(API key, sk-F****)");
    const parsed = parseReport(FIXTURE);
    if (!("report" in parsed)) throw new Error(parsed.code);
    await storeScan(id, parsed.report, db);
    const out = await pages.machine(id);
    const s = text(out);
    expect(s).toContain("|Machine · Growth|laptop|Last scan just now · Doctor 0.0.0 · ");
    expect(out).toContain('aria-label="Headline grade 0 of 100"');
    expect(s).toContain("|Auth|0|");
    expect(out).toContain("Headline grades of the last 10 scans, oldest first: 52, 53, 54, 55, 56, 57, 58, 59, 60, 0");
    expect(out).toContain('<i style="height:52%"></i>'); // out of 100, not of the highest
    expect(s).toContain("Literal secret in env OPENAI_API_KEY (API key ****).");
    expect(s).toContain("then rotate the exposed secret.");
    expect(s).toContain("|Change team|");
    expect(s).toContain("|Revoke token|");
    const [row] = await db`select report::text as r from scans order by id desc limit 1`;
    for (const x of [out, row!.r as string]) expect(x).not.toMatch(/sk-F|FAKE|ghp_|\/home\//);
  });

  it("machine page: waiting, scans past the retention, unknown and malformed ids", async () => {
    const id = await machine("new");
    expect(await pages.machine(id)).toContain("<h3>Waiting for first scan</h3>");
    await db`update machines set last_scan_at = now() - interval '100 days' where id = ${id}`;
    const pruned = await pages.machine(id);
    expect(pruned).toContain("Scans older than 90 days are deleted.");
    expect(machineStatus((await listMachines())[0]!)).toEqual({ kind: "stale" });
    for (const bad of ["999", "0", "abc", "1'"]) await expect(pages.machine(bad), bad).rejects.toThrow("NOT_FOUND");
  });

  it("cost page: totals, tiles, banners and teams", async () => {
    Object.assign(ENV, KEYS);
    expect(await pages.cost()).not.toContain("Through yesterday");
    expect(text(await pages.cost())).toContain("The first sync runs when the server starts");
    await db`insert into teams (path, name) values ('engineering', 'Engineering'), ('growth', 'Growth')`;
    await db`insert into cost_sources values ('anthropic', 'w1', 'eng-prod', 1), ('anthropic', 'w2', 'growth', 2), ('openai', 'p1', 'build', null)`;
    await db`insert into cost_buckets (provider, source_id, day, usd_cents, currency) values ('anthropic', 'w1', (now() at time zone 'utc')::date - 1, 60000, 'USD'), ('anthropic', 'w2', (now() at time zone 'utc')::date - 20, 20000, 'USD'), ('openai', 'p1', (now() at time zone 'utc')::date - 2, 20000, 'USD')`;
    await db`insert into cost_sync (provider, last_success_at, error_code, error_at, next_attempt_at) values
      ('anthropic', now() - interval '12 minutes', null, null, null), ('openai', now() - interval '6 hours', 'ORG-COST-429', now(), now() + interval '20 minutes')`;
    const out = await pages.cost();
    const s = text(out);
    expect(s).toContain("|$1,000 in the last 30 days |across 2 teams.|");
    expect(s).toContain("|Through yesterday (UTC)|");
    expect(s).toContain("|Anthropic|$800|Synced 12 min ago · 2 workspaces|");
    expect(s).toContain("|OpenAI|$200|Stale · last sync 6 h ago|");
    expect(s).toContain("|Highest team|Engineering|$600 · 60% of total|");
    expect(s).toMatch(/\|OpenAI: rate limit reached\.\|Showing data from 6 h ago\. Orgroot retries automatically after .*\d\d:\d\d UTC\. \|ORG-COST-429\|/);
    expect(s).toContain("|Engineering|$600|Growth|$200|Unassigned|$200|");
    expect(out).toMatch(/aria-label="Daily cost over 30 days, highest on \d+ \w+ at \$600"/);
    expect((out.match(/class="cols".*?<\/div>/)![0].match(/<i/g) ?? []).length).toBe(30);
    expect(text(await pages.cost({ days: "7" }))).toContain("|$800 in the last 7 days |across 1 team.|");
    expect(text(await pages.cost({ days: "12" }))).toContain("in the last 30 days");
    const home = text(await pages.overview({ days: "7" }));
    expect(home).toContain("AI cost by team · 7 days");
    await machine("m", { scores: [1, 1, 1, 1] });
    expect(text(await pages.overview())).toContain("|AI cost · 30 days|$1,000|OpenAI stale · last sync 6 h ago · ORG-COST-429|");
  });

  it.each([
    ["ORG-COST-401", "Anthropic rejected ANTHROPIC_ADMIN_KEY.", "Replace the key in .env and restart.", "danger"],
    ["ORG-COST-403", "ANTHROPIC_ADMIN_KEY can't read costs.", "put it in .env and restart.", "warn"],
    ["ORG-COST-429", "Anthropic: rate limit reached.", "Orgroot retries automatically after", "warn"],
    ["ORG-COST-5XX", "Anthropic is unavailable.", "Orgroot retries automatically after", "warn"],
  ])("%s: what failed, what is shown, the fix and the code", async (code, title, fix, tone) => {
    ENV.ANTHROPIC_ADMIN_KEY = KEYS.ANTHROPIC_ADMIN_KEY;
    await db`insert into cost_sync (provider, error_code, error_at, next_attempt_at) values ('anthropic', ${code}, now(), now())`;
    const first = await pages.cost();
    expect(first).toContain(`class="callout ${tone}"`);
    for (const x of [title, fix, code, "There is no data from it yet.", "No cost data yet"]) expect(first).toContain(x);
    await db`update cost_sync set last_success_at = now() - interval '2 hours'`;
    const cached = await pages.cost();
    expect(cached).toContain("Showing data from 2 h ago.");
    expect(cached).toContain("Stale · last sync 2 h ago");
  });

  it("a currency other than USD is named in the banner", async () => {
    ENV.OPENAI_ADMIN_KEY = KEYS.OPENAI_ADMIN_KEY;
    await db`insert into cost_sync (provider, error_code, error_reason, error_at, next_attempt_at, last_success_at) values ('openai', 'ORG-COST-5XX', 'currency', now(), now(), now() - interval '6 hours')`;
    const s = text(await pages.cost());
    expect(s).toContain("|OpenAI reported a currency other than USD.|Orgroot adds up US dollars only, so this answer was not stored. Showing data from 6 h ago. ");
    expect(s).not.toContain("is unavailable");
  });

  it("ORG-COST-STALE: the tile says so with its code, and the sidebar points at AI cost", async () => {
    ENV.OPENAI_ADMIN_KEY = KEYS.OPENAI_ADMIN_KEY;
    await db`insert into cost_sync (provider, last_success_at) values ('openai', now() - interval '13 hours')`;
    expect(text(await pages.cost())).toContain("Stale · last sync 13 h ago|· ORG-COST-STALE|");
    await seed();
    expect(text(await pages.overview())).toContain("OpenAI stale · last sync 13 h ago · ORG-COST-STALE");
    const shell = html(await Layout({ children: null }));
    expect(shell).toContain('aria-label="2 open critical">2</span>');
    expect(shell).toMatch(/href="\/cost"[^>]*><span class="dot wait" aria-hidden="true"><\/span>1 integration needs attention/);
    await db`update cost_sync set last_success_at = now()`;
    expect(html(await Layout({ children: null }))).toContain("All systems working");
  });

  it("settings: teams, mapping, and .env values without any key", async () => {
    const off = await pages.settings();
    expect(off).toContain("No teams yet.");
    expect(off).toContain("<h3>AI cost is off</h3>");
    Object.assign(ENV, KEYS, { ORGROOT_SCAN_RETENTION_DAYS: 0 });
    await db`insert into teams (path, name) values ('growth', 'Growth')`;
    await machine("a", { team: "Growth" });
    await machine("b", { team: "Growth", revoked: true });
    expect(await pages.settings()).toContain("<h3>No cost data yet</h3>");
    await db`insert into cost_sources values ('anthropic', 'w1', 'eng-prod', 1)`;
    await db`insert into cost_buckets (provider, source_id, day, usd_cents, currency) values ('anthropic', 'w1', (now() at time zone 'utc')::date - 1, 52000, 'USD')`;
    const s = text(await pages.settings());
    expect(s).toContain("|Growth|growth|1|");
    expect(s).toContain("|Anthropic|eng-prod|Growth|Unassigned|$520|");
    expect(s).toMatch(/\|ORGROOT_SCAN_RETENTION_DAYS\|[^|]+\|0 · keep forever\|/);
    expect(s).toMatch(/\|ORGROOT_COST_SYNC_HOURS\|[^|]+\|6 hours\|/);
    expect(s).toMatch(/\|ANTHROPIC_ADMIN_KEY\|[^|]+\|SET\|/);
  });

  it("no page holds a key, or any character of one", async () => {
    Object.assign(ENV, KEYS);
    const id = await seed();
    await db`insert into cost_sync (provider, error_code, error_at, next_attempt_at, last_success_at) values ('anthropic', 'ORG-COST-401', now(), now(), now()), ('openai', 'ORG-COST-403', now(), now(), null)`;
    for (const out of [await pages.overview(), await pages.findings(), await pages.cost(), await pages.settings(), await pages.machine(id), html(await Layout({ children: null }))]) expect(out).not.toMatch(/FAKEKEY|9f2c|77aa/);
  });

  it("ORG-UI-500: each panel fails on its own, with an id that is in the log", async () => {
    await seed();
    Object.assign(ENV, KEYS);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await db`alter table cost_buckets rename to gone`;
    try {
      const out = await pages.overview();
      expect(text(out)).toContain("|Org grade|65|");
      const id = /req_[0-9a-f]{6}/.exec(out)![0];
      expect(out.match(/This panel didn't load/g)).toHaveLength(1);
      expect(log.mock.calls.flat().join()).toContain(`ORG-UI-500 ${id} Overview cost panel failed (42P01)`);
      expect(await pages.cost()).toContain("This panel didn't load");
      const settings = await pages.settings();
      expect(settings.match(/This panel didn't load/g)).toHaveLength(1);
      expect(settings).toContain("Add team");
    } finally {
      await db`alter table gone rename to cost_buckets`;
    }
    await db`alter table scans rename to gone`;
    try {
      for (const out of [await pages.findings(), await pages.machine("1")]) expect(out).toContain("This panel didn't load");
      const out = await pages.overview();
      expect(out.match(/This panel didn't load/g)).toHaveLength(2);
      expect(text(out)).toContain("|Org grade|–|");
    } finally {
      await db`alter table gone rename to scans`;
    }
  });

  describe("API", () => {
    const call = (fn: (r: Request) => Promise<Response>, method: string, body: unknown, headers: Record<string, string> = {}) =>
      fn(new Request("https://orgroot.example.internal/api/x", { method, headers: { origin: "https://orgroot.example.internal", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }));
    const team = (name: unknown) => call(settingsApi.POST, "POST", { name });
    const map = (mapping: unknown, headers?: Record<string, string>) => call(settingsApi.PUT, "PUT", { mapping }, headers);

    it("creates a team; a taken name, a bad name and unknown fields are refused", async () => {
      const made = await team("  R&D Tools ");
      expect(made.status).toBe(201);
      expect(await made.json()).toEqual({ id: "1", path: "r_d_tools", name: "R&D Tools" });
      expect((await team("r d tools")).status).toBe(409);
      for (const bad of ["", " ", "<b>", "a\nb", "x".repeat(65), 5, null]) expect((await team(bad)).status, String(bad)).toBe(400);
      expect((await call(settingsApi.POST, "POST", { name: "A", ANTHROPIC_ADMIN_KEY: "x" })).status).toBe(400);
      expect((await call(settingsApi.POST, "POST", "not json")).status).toBe(400);
      expect(await db`select 1 from teams`).toHaveLength(1);
    });

    it("saves and clears a mapping; an unknown team changes nothing", async () => {
      await team("Growth");
      await db`insert into cost_sources (provider, source_id, label) values ('anthropic', 'w1', 'a'), ('openai', 'p1', 'b')`;
      const teams = async () => (await db`select team_id from cost_sources order by provider`).map((r) => r.team_id);
      expect((await map([{ provider: "anthropic", sourceId: "w1", teamId: "1" }])).status).toBe(204);
      expect(await teams()).toEqual(["1", null]);
      expect((await map([{ provider: "anthropic", sourceId: "w1", teamId: null }, { provider: "openai", sourceId: "p1", teamId: "9" }])).status).toBe(400);
      expect(await teams()).toEqual(["1", null]);
      expect((await map([{ provider: "anthropic", sourceId: "w1", teamId: null }])).status).toBe(204);
      expect(await teams()).toEqual([null, null]);
      for (const bad of [[], "x", [{ provider: "other", sourceId: "w1", teamId: null }]]) expect((await map(bad)).status).toBe(400);
    });

    it("moves a machine to another team", async () => {
      await team("Growth");
      const id = await machine("m");
      const move = (b: unknown) => call(machinesApi.PATCH, "PATCH", b);
      expect((await move({ id, teamId: "1" })).status).toBe(204);
      expect((await listMachines())[0]!.team).toBe("Growth");
      expect((await move({ id, teamId: null })).status).toBe(204);
      expect((await listMachines())[0]!.team).toBeNull();
      expect((await move({ id: "99", teamId: null })).status).toBe(404);
      expect((await move({ id, teamId: "99" })).status).toBe(400);
      expect((await move({ id: "x" })).status).toBe(400);
    });

    it("needs a session and the same origin, and answers ORG-DB-503 without details", async () => {
      const calls = (h?: Record<string, string>) => [call(settingsApi.POST, "POST", { name: "A" }, h), map([{ provider: "openai", sourceId: "p", teamId: null }], h), call(machinesApi.PATCH, "PATCH", { id: "1", teamId: null }, h)];
      for (const r of await Promise.all(calls({ origin: "https://evil.example" }))) expect(r.status).toBe(403);
      vi.spyOn(console, "error").mockImplementation(() => {});
      await db`alter table teams rename to gone`;
      try {
        const r = await team("A");
        expect(r.status).toBe(503);
        expect(await r.text()).not.toMatch(/relation|teams/);
      } finally {
        await db`alter table gone rename to teams`;
      }
      holder.cookie = undefined;
      for (const r of await Promise.all(calls())) expect(r.status).toBe(401);
      expect(await db`select 1 from teams`).toHaveLength(0);
    });
  });
});
