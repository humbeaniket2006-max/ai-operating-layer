import { sql, type Sql } from "./db";
import { SEVERITIES, type Filters, type Severity } from "./findings-url";
import { currentScans } from "./grade";

export const BADGE = { critical: "crit", high: "high", medium: "med", low: "low" } as const;
export const PAGE_SIZE = 25;

export interface FindingRow {
  severity: Severity;
  check_id: string;
  server: string;
  client: string;
  machine_id: string;
  machine: string;
  team: string | null;
  first_seen: Date;
}

export interface FindingsPage {
  /** All open findings, before any filter, and how many machines they are on. */
  total: number;
  machines: number;
  /** Machines with a current scan, with or without findings. */
  scanned: number;
  /** Per severity, with the other filters applied. */
  counts: Record<Severity, number>;
  clients: string[];
  rows: FindingRow[];
  page: number;
  pageCount: number;
  /** Findings that match every filter. */
  matching: number;
}

/** Open findings: those of each machine's current scan, most severe first. */
export async function listFindings(f: Filters, db: Sql = sql()): Promise<FindingsPage> {
  const open = db`
    with c as (${currentScans(db)}), o as (
      select f.id, f.severity, f.check_id, f.server, f.client, c.machine_id, c.machine, c.team_id from findings f join c on c.scan_id = f.scan_id)`;
  const like = `%${(f.q ?? "").replace(/[\\%_]/g, "\\$&")}%`;
  const match = db`
    ${f.team === "none" ? db`team_id is null` : f.team ? db`team_id = ${f.team}` : db`true`}
    and ${f.client ? db`${f.client} = any(string_to_array(client, '+'))` : db`true`}
    and ${f.q ? db`(server ilike ${like} or machine ilike ${like})` : db`true`}`;

  const [all] = await db<{ total: number; machines: number; scanned: number; clients: string[] }[]>`
    ${open} select count(*)::int as total, count(distinct machine_id)::int as machines, (select count(*)::int from c) as scanned,
      coalesce((select array_agg(distinct x order by x) from o, unnest(string_to_array(client, '+')) x), '{}') as clients from o`;
  const bySeverity = await db<{ severity: Severity; n: number }[]>`${open} select severity, count(*)::int as n from o where ${match} group by severity`;
  const counts = Object.fromEntries(SEVERITIES.map((s) => [s, bySeverity.find((r) => r.severity === s)?.n ?? 0])) as Record<Severity, number>;
  const matching = f.severity ? counts[f.severity] : SEVERITIES.reduce((n, s) => n + counts[s], 0);
  const pageCount = Math.max(1, Math.ceil(matching / PAGE_SIZE));
  const page = Math.min(f.page, pageCount);
  // First seen: the oldest kept scan of this machine with the same check, server and client.
  const rows = await db<FindingRow[]>`
    ${open}, p as (
      select * from o where ${match} and ${f.severity ? db`severity = ${f.severity}` : db`true`}
      order by array_position(array['critical', 'high', 'medium', 'low'], severity), machine, id limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE})
    select p.severity, p.check_id, p.server, p.client, p.machine_id, p.machine, t.name as team,
      (select min(s.received_at) from scans s join findings x on x.scan_id = s.id
       where s.machine_id = p.machine_id and x.check_id = p.check_id and x.server = p.server and x.client = p.client) as first_seen
    from p left join teams t on t.id = p.team_id
    order by array_position(array['critical', 'high', 'medium', 'low'], p.severity), p.machine, p.id`;
  return { total: all!.total, machines: all!.machines, scanned: all!.scanned, clients: all!.clients, counts, rows: [...rows], page, pageCount, matching };
}

/** Open findings per check: checks with critical findings first, then the most frequent. */
export const findingsByCheck = (db: Sql = sql()) => db<{ check_id: string; n: number; critical: number }[]>`
  with c as (${currentScans(db)})
  select f.check_id, count(*)::int as n, (count(*) filter (where f.severity = 'critical'))::int as critical
  from findings f join c on c.scan_id = f.scan_id
  group by f.check_id
  order by bool_or(f.severity = 'critical') desc, n desc, f.check_id`;

/** Open critical findings, for the sidebar. */
export async function openCritical(db: Sql = sql()): Promise<number> {
  const [r] = await db<{ n: number }[]>`with c as (${currentScans(db)}) select count(*)::int as n from findings f join c on c.scan_id = f.scan_id where f.severity = 'critical'`;
  return r!.n;
}
