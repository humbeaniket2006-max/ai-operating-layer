import { sql, type Sql } from "./db";
import { currentScans } from "./grade";

export const PAGE_SIZE = 25;

export interface ServerRow {
  name: string;
  client: string;
  transport: "stdio" | "http" | "sse";
  machines: { id: string; name: string }[];
  /** Teams of those machines; null for machines without one, last. */
  teams: (string | null)[];
}

export interface ServersPage {
  total: number;
  /** Machines that have at least one server. */
  machines: number;
  /** Machines with a current scan, with or without servers. */
  scanned: number;
  rows: ServerRow[];
  page: number;
  pageCount: number;
}

/** The MCP servers in every machine's current scan. A server set up in several files of one machine counts once. */
export async function listServers(wanted: number, db: Sql = sql()): Promise<ServersPage> {
  const found = db`
    with c as (${currentScans(db)}), o as (
      select distinct e->>'name' as name, e->>'client' as client, e->>'transport' as transport, c.machine_id, c.machine, c.team_id
      from c join scans s on s.id = c.scan_id cross join jsonb_array_elements(s.report->'servers') e)`;
  const [all] = await db<{ total: number; machines: number; scanned: number }[]>`
    ${found} select count(distinct (name, client, transport))::int as total, count(distinct machine_id)::int as machines, (select count(*)::int from c) as scanned from o`;
  const pageCount = Math.max(1, Math.ceil(all!.total / PAGE_SIZE));
  const page = Math.min(wanted, pageCount);
  const rows = await db<ServerRow[]>`
    ${found} select o.name, client, transport,
      json_agg(json_build_object('id', machine_id::text, 'name', machine) order by machine, machine_id) as machines,
      array_agg(distinct t.name order by t.name) as teams
    from o left join teams t on t.id = o.team_id
    group by o.name, client, transport
    order by count(*) desc, o.name, client, transport limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`;
  return { ...all!, rows: [...rows], page, pageCount };
}
