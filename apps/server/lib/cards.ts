import { asPerson } from "./brain";
import type { CardFilters, Label } from "./brain-shared";
import { sql, type Sql } from "./db";

// Cards as the admin sees and edits them. Reads for one person go through asPerson.

const MAX_ROWS = 200;

export interface CardRow {
  id: string;
  title: string;
  path: string;
  label: Label;
  owner: string | null;
  until: string | null;
  stale: boolean;
}

const row = (db: Sql) => db`
  c.id, c.title, c.path::text as path, c.label, o.name as owner, to_char(c.valid_until, 'FMDD Mon YYYY') as until, coalesce(c.valid_until < current_date, false) as stale
  from cards c left join people o on o.id = c.owner_id`;

/**
 * Cards for the list, newest first, with the counts around them. With `as`, Postgres says which cards that
 * person may read, by the same rule as for their AI tools.
 */
export async function listCards(f: CardFilters, db: Sql = sql()): Promise<{ rows: CardRow[]; matching: number; total: number; readable?: number }> {
  const ids = f.as === undefined ? undefined : (await asPerson(f.as, (tx) => tx<{ id: string }[]>`select id from cards`, db)).map((c) => c.id);
  const rows = await db<(CardRow & { matching: number })[]>`
    select count(*) over ()::int as matching, ${row(db)}
    where true
      ${f.team === undefined ? db`` : db`and c.path = ${f.team}::ltree`}
      ${f.label ? db`and c.label = ${f.label}` : db``}
      ${ids ? db`and c.id in (select x::bigint from jsonb_array_elements_text(${db.json(ids)}) x)` : db``}
      ${f.q ? db`and strpos(lower(c.title || ' ' || c.body), lower(${f.q})) > 0` : db``}
    order by c.id desc limit ${MAX_ROWS}`;
  const [t] = await db<{ n: number }[]>`select count(*)::int as n from cards`;
  return { rows: [...rows], matching: rows[0]?.matching ?? 0, total: t!.n, ...(ids && { readable: ids.length }) };
}

/** The 10 cards longest past their date, each with the number of all stale cards. */
export const staleCards = (db: Sql = sql()) => db<(CardRow & { all: number })[]>`select count(*) over ()::int as all, ${row(db)} where c.valid_until < current_date order by c.valid_until, c.id limit 10`;

export interface CardInput {
  title: string;
  body: string;
  path: string;
  label: Label;
  shared: string[];
  ownerId: string | null;
  /** YYYY-MM-DD */
  validUntil: string | null;
}

export async function getCard(id: string, db: Sql = sql()): Promise<(CardInput & { id: string }) | undefined> {
  const [c] = await db<(CardInput & { id: string })[]>`
    select id, title, body, path::text as path, label, to_jsonb(shared_with::text[]) as shared, owner_id as "ownerId", valid_until::text as "validUntil" from cards where id = ${id}`;
  return c;
}

/** Create a card, or change the one with this id. Undefined when that card is gone. Teams to share with that don't exist are left out. */
export async function saveCard(id: string | null, c: CardInput, db: Sql = sql()): Promise<string | undefined> {
  const shared = db`(select coalesce(array_agg(path), '{}') from teams where path <> '' and path::text in (select jsonb_array_elements_text(${db.json(c.shared)})))`;
  const [saved] = id
    ? await db<{ id: string }[]>`
        update cards set title = ${c.title}, body = ${c.body}, path = ${c.path}::ltree, label = ${c.label}, shared_with = ${shared},
          owner_id = ${c.ownerId}, valid_until = ${c.validUntil}, updated_at = now()
        where id = ${id} returning id`
    : await db<{ id: string }[]>`
        insert into cards (title, body, path, label, shared_with, owner_id, valid_until)
        values (${c.title}, ${c.body}, ${c.path}::ltree, ${c.label}, ${shared}, ${c.ownerId}, ${c.validUntil}) returning id`;
  return saved?.id;
}

export async function deleteCard(id: string, db: Sql = sql()): Promise<boolean> {
  return (await db`delete from cards where id = ${id}`).count === 1;
}
