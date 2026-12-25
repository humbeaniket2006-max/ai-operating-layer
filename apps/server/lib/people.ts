import type { Status } from "./brain-shared";
import { sql, type Sql } from "./db";
import { hashToken, newToken } from "./tokens";

/** Letters, digits, spaces and the punctuation of names; 1 to 80 characters. */
export const PERSON_NAME = /^\p{L}[\p{L}\p{M}\p{N} .,'’()-]{0,79}$/u;

const PREFIX = "orgr_pt_";
const TOKEN_RE = new RegExp(`^${PREFIX}[0-9A-Za-z]{43}$`);

/** Create a personal token, shown once. Null when there is no such person or they have exited. */
export async function createPersonalToken(personId: string, secret: string, db: Sql = sql()): Promise<{ id: string; token: string } | null> {
  const token = newToken(PREFIX);
  const [row] = await db<{ id: string }[]>`
    insert into personal_tokens (person_id, token_hash)
    select id, ${hashToken(token, secret, "personal")} from people where id = ${personId} and status <> 'exited' for share
    returning id`; // for share: waits for a change of this person, so an exit in progress leaves no working token
  return row ? { id: row.id, token } : null;
}

/** Revoke a personal token. False when there is no such token or it is already revoked. */
export async function revokePersonalToken(id: string, db: Sql = sql()): Promise<boolean> {
  return (await db`update personal_tokens set revoked_at = now() where id = ${id} and revoked_at is null`).count === 1;
}

/** Whose working token is this? Undefined when it is unknown or revoked, or the person has exited. */
export async function findPerson(token: string | undefined, secret: string, db: Sql = sql()): Promise<{ tokenId: string; personId: string } | undefined> {
  if (!token || !TOKEN_RE.test(token)) return undefined;
  const [row] = await db<{ tokenId: string; personId: string }[]>`
    select t.id as "tokenId", p.id as "personId" from personal_tokens t join people p on p.id = t.person_id
    where t.token_hash = ${hashToken(token, secret, "personal")} and t.revoked_at is null and p.status <> 'exited'`;
  return row;
}

export interface PersonRow {
  id: string;
  name: string;
  path: string;
  level: number;
  status: Status;
  /** Working tokens. */
  tokens: number;
}

export const listPeople = (db: Sql = sql()) => db<PersonRow[]>`
  select p.id, p.name, p.path::text as path, p.level, p.status, count(t.id)::int as tokens
  from people p left join personal_tokens t on t.person_id = p.id and t.revoked_at is null
  group by p.id order by p.status = 'exited', p.name, p.id`;

/** A person's working tokens, newest first. Only their date tells them apart; the token itself is not stored. */
export const listTokens = (personId: string, db: Sql = sql()) => db<{ id: string; created: string }[]>`
  select id, to_char(created_at at time zone 'utc', 'FMDD Mon YYYY') as created from personal_tokens
  where person_id = ${personId} and revoked_at is null order by id desc`;

export async function createPerson(p: { name: string; path: string; level: number }, db: Sql = sql()): Promise<string> {
  const [row] = await db<{ id: string }[]>`insert into people (name, path, level) values (${p.name}, ${p.path}::ltree, ${p.level}) returning id`;
  return row!.id;
}

/** Change team, level and status. Exiting also revokes every token, so a later return needs new ones. False when there is no such person. */
export async function updatePerson(id: string, p: { path: string; level: number; status: Status }, db: Sql = sql()): Promise<boolean> {
  return db.begin(async (tx) => {
    const { count } = await tx`update people set path = ${p.path}::ltree, level = ${p.level}, status = ${p.status} where id = ${id}`;
    if (p.status === "exited") await tx`update personal_tokens set revoked_at = now() where person_id = ${id} and revoked_at is null`;
    return count === 1;
  });
}
