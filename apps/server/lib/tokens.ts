import { createHmac, randomBytes } from "node:crypto";
import { sql, type Sql } from "./db";

const PREFIX = "orgr_mt_";
const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const LENGTH = 43; // 62^43 > 2^256, so 32 random bytes always fit

export const TOKEN_RE = new RegExp(`^${PREFIX}[0-9A-Za-z]{${LENGTH}}$`);

/** `orgr_mt_`, or another prefix, + 32 random bytes in base62, padded to a fixed length. */
export function newToken(prefix = PREFIX, bytes: Buffer = randomBytes(32)): string {
  let n = BigInt(`0x${bytes.toString("hex")}`);
  let s = "";
  for (let i = 0; i < LENGTH; i++) {
    s = BASE62[Number(n % 62n)] + s;
    n /= 62n;
  }
  return prefix + s;
}

/** The only form a token is stored in. Keyed with ORGROOT_SECRET, so a database copy alone is useless. */
export const hashToken = (token: string, secret: string, kind: "machine" | "personal" | "oauth" = "machine"): string => createHmac("sha256", secret).update(`${kind}-token:${token}`).digest("hex");

/** Letters, digits, dot, dash, underscore and inner spaces; 1 to 64 characters. */
export const MACHINE_NAME = /^[\p{L}\p{N}](?:[\p{L}\p{N}._ -]{0,62}[\p{L}\p{N}._-])?$/u;

/**
 * Create a machine and its token. A revoked machine of the same name gets the new token and keeps its
 * history; its old token stops matching. Returns null when the name already has a working token.
 */
export async function createMachine(name: string, teamId: string | null, secret: string, db: Sql = sql()): Promise<{ id: string; token: string } | null> {
  const token = newToken();
  const [row] = await db<{ id: string }[]>`
    insert into machines (name, team_id, token_hash) values (${name}, ${teamId}, ${hashToken(token, secret)})
    on conflict (name) do update
      set token_hash = excluded.token_hash, team_id = excluded.team_id, created_at = now(), revoked_at = null,
          last_scan_at = null, last_rejected_at = null, last_rejected_code = null, upload_window_at = null, upload_count = 0
      where machines.revoked_at is not null
    returning id`;
  return row ? { id: row.id, token } : null;
}

/** Revoke a machine's token. False when there is no such machine or it is already revoked. */
export async function revokeMachine(id: string, db: Sql = sql()): Promise<boolean> {
  return (await db`update machines set revoked_at = now() where id = ${id} and revoked_at is null`).count === 1;
}

/** Move a machine to a team, or to none. False when there is no such machine. */
export async function setTeam(id: string, teamId: string | null, db: Sql = sql()): Promise<boolean> {
  return (await db`update machines set team_id = ${teamId} where id = ${id}`).count === 1;
}

/** Every team except the company root, named with the teams above it: "Sales › Field sales". */
export const listTeams = (db: Sql = sql()) => db<{ id: string; path: string; name: string }[]>`
  select t.id, t.path::text as path, (select string_agg(a.name, ' › ' order by nlevel(a.path)) from teams a where a.path @> t.path and a.path <> '') as name
  from teams t where t.path <> '' order by name, t.id`;
