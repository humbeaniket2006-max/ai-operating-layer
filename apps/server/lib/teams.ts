import { createHash } from "node:crypto";
import type { Provider } from "./cost/sync";
import { sql, type Sql } from "./db";

/** Letters, digits, spaces and common punctuation; 1 to 64 characters. */
export const TEAM_NAME = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} &.,'()+_-]{0,63}$/u;

/** ltree path of a top-level team: "R&D Tools" is r_d_tools. Letters outside a-z are lost, so a short hash keeps such names apart. */
export function teamPath(name: string): string {
  const plain = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const slug = plain.replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return /[^\0-\x7f]/.test(plain) || !slug ? [slug, createHash("sha256").update(name.normalize("NFC")).digest("hex").slice(0, 8)].filter(Boolean).join("_") : slug;
}

export interface TeamRow {
  id: string;
  name: string;
  path: string;
  machines: number;
}

/** Teams with their number of machines that have a working token. */
export const teamsWithMachines = (db: Sql = sql()) => db<TeamRow[]>`
  select t.id, t.name, t.path::text as path, count(m.id)::int as machines
  from teams t left join machines m on m.team_id = t.id and m.revoked_at is null
  group by t.id order by t.name, t.id`;

/** Create a team; null when its path is taken. */
export async function createTeam(name: string, db: Sql = sql()): Promise<{ id: string; path: string } | null> {
  const [row] = await db<{ id: string; path: string }[]>`
    insert into teams (path, name) values (${teamPath(name)}::ltree, ${name}) on conflict (path) do nothing returning id, path::text as path`;
  return row ?? null;
}

/** Assign workspaces and projects to teams, all or nothing. Returns how many were found. */
export async function saveMapping(rows: { provider: Provider; sourceId: string; teamId: string | null }[], db: Sql = sql()): Promise<number> {
  const r = await db`
    update cost_sources s set team_id = x."teamId"
    from jsonb_to_recordset(${db.json(rows)}) as x(provider text, "sourceId" text, "teamId" bigint)
    where s.provider = x.provider and s.source_id = x."sourceId"`;
  return r.count;
}
