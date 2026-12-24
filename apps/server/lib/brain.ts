import type { TransactionSql } from "postgres";
import { sql, type Sql } from "./db";

/**
 * Read cards as one person. The only way to read cards for someone: the pool's own role owns the tables and
 * sees every card. Here the queries run as orgroot_reader, so Postgres returns only what card_visible() in
 * 0004_brain.sql allows. Role and person end with the transaction, before the connection is reused.
 */
export const asPerson = <T>(personId: string, read: (tx: TransactionSql) => Promise<T>, db: Sql = sql()) =>
  db.begin("read only", async (tx) => {
    await tx`select set_config('orgroot.person_id', ${personId}, true)`;
    await tx`set local role orgroot_reader`;
    return read(tx);
  });
