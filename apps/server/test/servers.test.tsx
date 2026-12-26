import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sql } from "../lib/db";
import { testDb, url } from "./pg";

const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("../lib/db", async (orig) => ({ ...(await orig<typeof import("../lib/db")>()), sql: () => holder.db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
const { migrate } = await import("../lib/db");
const { storeScan } = await import("../lib/ingest");
const { listServers } = await import("../lib/servers");
const { default: Servers } = await import("../app/(app)/servers/page");

const html = async (p: Record<string, string> = {}) => renderToStaticMarkup(await Servers({ searchParams: Promise.resolve(p) })).replaceAll("&#x27;", "'");
const text = (s: string) => s.replace(/<[^>]+>/g, "|").replace(/\|[\s|,]*/g, "|");

describe.skipIf(!url)("Servers page (needs ORGROOT_TEST_DATABASE_URL)", () => {
  let t: Awaited<ReturnType<typeof testDb>>;
  let db: Sql;
  beforeAll(async () => {
    t = await testDb("servers");
    holder.db = db = t.db;
    await migrate(db);
    await db`insert into teams (path, name) values ('growth', 'Growth'), ('engineering', 'Engineering')`;
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    await db`truncate machines cascade`;
  });
  afterAll(() => t?.drop());

  type S = [name: string, client?: string, transport?: string, file?: string];
  async function scan(id: string, servers: S[], daysAgo = 0) {
    const report = { version: "0.1.0", scores: { security: 100, cost: 100, auth: 100, reliability: 100, headline: 100 }, findings: [], files: [], errors: [], servers: servers.map(([name, client = "cursor", transport = "stdio", file = "~/secret-folder/mcp.json"]) => ({ name, client, scope: "global", transport, sourceFile: file })) };
    const s = await storeScan(id, report as never, db);
    await db`update scans set received_at = now() - make_interval(days => ${daysAgo}) where id = ${s}`;
    await db`update machines set last_scan_at = (select max(received_at) from scans where machine_id = ${id}) where id = ${id}`;
  }
  async function machine(name: string, team: string | null, servers: S[], daysAgo = 0) {
    const [m] = await db<{ id: string }[]>`insert into machines (name, token_hash, team_id) values (${name}, ${name}, (select id from teams where name = ${team})) returning id`;
    await scan(m!.id, servers, daysAgo);
    return m!.id;
  }

  it("one row per name, client and connection, most machines first; a machine counts once", async () => {
    const a = await machine("a", "Growth", [["github", "claude-code+vscode"], ["github", "claude-code+vscode", "stdio", "~/other.json"], ["zed"]]);
    const b = await machine("b", null, [["github", "claude-code+vscode"], ["github", "cursor"], ["github", "claude-code+vscode", "http"], ["Notion", "future", "sse"]]);
    await machine("empty", "Growth", []);
    const found = await listServers(1);
    expect(found).toMatchObject({ total: 5, machines: 2, scanned: 3, page: 1, pageCount: 1 });
    expect(found.rows[0]).toEqual({ name: "github", client: "claude-code+vscode", transport: "stdio", machines: [{ id: a, name: "a" }, { id: b, name: "b" }], teams: ["Growth", null] });
    expect(found.rows.slice(1).every((r) => r.machines.length === 1)).toBe(true);

    const out = await html();
    expect(text(out)).toContain("|5 MCP servers |across 2 machines.|");
    expect(text(out)).toContain("|github|Claude Code, VS Code|Local (stdio)|a|b|Growth, No team|");
    expect(text(out)).toContain("|github|Claude Code, VS Code|Remote (http)|b|No team|");
    expect(text(out)).toContain("|Notion|future|Remote (sse)|b|No team|");
    expect(out).toContain(`<a href="/machines/${a}">a</a>`);
    expect(out).not.toMatch(/secret-folder|other\.json/); // names, never paths
  });

  it("leaves out revoked machines, machines not seen for 7 days, and older scans", async () => {
    const live = await machine("live", null, [["old-server"]], 3);
    await scan(live, [["new-server"]]);
    await machine("stale", null, [["stale-server"]], 8);
    const gone = await machine("gone", null, [["gone-server"]]);
    await db`update machines set revoked_at = now() where id = ${gone}`;
    expect((await listServers(1)).rows.map((r) => r.name)).toEqual(["new-server"]);
    expect(text(await html())).toContain("|1 MCP server |across 1 machine.|");
  });

  it("shows three machines and the rest behind '+N more'", async () => {
    for (const n of ["m1", "m2", "m3"]) await machine(n, "Growth", [["github"]]);
    expect(await html()).not.toContain("<details>");
    for (const n of ["m4", "m5"]) await machine(n, "Engineering", [["github"]]);
    expect(text(await html())).toContain("|m1|m2|m3|+2 more|m4|m5|Engineering, Growth|");
  });

  it("pages of 25, clamped to the last", async () => {
    await machine("m", null, Array.from({ length: 26 }, (_, i): S => [`s${String(i).padStart(2, "0")}`]));
    const first = await html({ page: "junk" });
    expect(text(first)).toContain("|Showing 25 of 26 · page 1 of 2|");
    expect(first).toContain('disabled="">Previous</button>');
    expect(first).toContain('href="/servers?page=2">Next</a>');
    const last = await html({ page: "99" });
    expect(text(last)).toContain("|s25|");
    expect(text(last)).toContain("|Showing 1 of 26 · page 2 of 2|");
    expect(last).toContain('href="/servers">Previous</a>');
    expect(last).toContain('disabled="">Next</button>');
  });

  it("empty states say why", async () => {
    expect(await html()).toContain("No machine has a current scan. Servers appear here after Doctor runs with --upload.");
    await machine("m", null, []);
    expect(await html()).toContain("No connected machine had an MCP server in its latest scan.");
  });

  it("shows markup in a server name as text", async () => {
    await machine("m", null, [['<img src=x onerror="alert(1)">']]);
    expect(await html()).toContain("<td>&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</td>");
  });

  it("a database failure stays in the panel, with a request ID", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await db`alter table scans rename to gone`;
    try {
      const out = await html();
      expect(out).toContain("ORG-UI-500");
      expect(out).toContain(/req_\w{6}/.exec(String(log.mock.calls[0]![0]))![0]);
    } finally {
      await db`alter table gone rename to scans`;
    }
  });
});
