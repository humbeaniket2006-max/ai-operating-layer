import { createHash } from "node:crypto";
import type { Provider } from "./cost/sync";
import type { TeamNode } from "./brain-shared";
import { sql, type Sql } from "./db";
import { listTeams } from "./tokens";

/** Letters, digits, spaces and common punctuation; 1 to 64 characters. */
export const TEAM_NAME = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} &.,'()+_-]{0,63}$/u;

/** One ltree label from a team name: "R&D Tools" is r_d_tools. Letters outside a-z are lost, so a short hash keeps such names apart. */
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

/** Teams, without the company root, with their number of machines that have a working token. */
export const teamsWithMachines = (db: Sql = sql()) => db<TeamRow[]>`
  select t.id, t.name, t.path::text as path, count(m.id)::int as machines
  from teams t left join machines m on m.team_id = t.id and m.revoked_at is null
  where t.path <> ''
  group by t.id order by t.name, t.id`;

/** The places a card or a person can be: the whole company, then every team. */
export const teamNodes = async (db: Sql = sql()): Promise<TeamNode[]> => [{ path: "", name: "Whole company" }, ...(await listTeams(db)).map(({ path, name }) => ({ path, name }))];

/** Create a team, under the team at path `parent` or at the top; null when its path is taken or the parent is gone. */
export async function createTeam(name: string, db: Sql = sql(), parent = ""): Promise<{ id: string; path: string } | null> {
  const [row] = await db<{ id: string; path: string }[]>`
    insert into teams (path, name) select ${parent}::ltree || ${teamPath(name)}::ltree, ${name}
    where ${parent} = '' or exists (select from teams where path = ${parent}::ltree)
    on conflict (path) do nothing returning id, path::text as path`;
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
