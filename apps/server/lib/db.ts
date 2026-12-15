import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { env } from "./env";

export type Sql = postgres.Sql;

let client: Sql | undefined;

/** Shared connection pool, created on first use. */
export function sql(): Sql {
  client ??= postgres(env().DATABASE_URL, { max: 10, connect_timeout: 5, onnotice: () => {} });
  return client;
}

/**
 * Reject if a query takes longer than `ms`. connect_timeout only covers new connections: on an open one,
 * a frozen or unreachable host would otherwise hang the request instead of showing ORG-DB-503.
 */
export async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error("database did not answer in time"), { code: "TIMEOUT" })), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** True when the database answers a trivial query in time. */
export async function ping(db: Sql = sql(), timeoutMs = 3000): Promise<boolean> {
  return within(db`select 1`.then(() => true), timeoutMs).catch(() => false);
}

export const MIGRATIONS_DIR = join(process.cwd(), "db", "migrations");

/**
 * Apply db/migrations/*.sql in name order, once each, recording them in orgroot_migrations.
 * Runs in one transaction under an advisory lock, so two starting servers cannot race.
 */
export async function migrate(db: Sql = sql(), dir: string = MIGRATIONS_DIR): Promise<string[]> {
  // Not traced: the Dockerfile copies db/migrations next to server.js explicitly.
  const files = readdirSync(/*turbopackIgnore: true*/ dir).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  await db.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('orgroot_migrations'))`;
    await tx`create table if not exists orgroot_migrations (name text primary key, applied_at timestamptz not null default now())`;
    await tx`alter table orgroot_migrations enable row level security`; // same reason as in 0001_init.sql
    const done = new Set((await tx<{ name: string }[]>`select name from orgroot_migrations`).map((r) => r.name));
    for (const f of files) {
      if (done.has(f)) continue;
      try {
        await tx.unsafe(readFileSync(/*turbopackIgnore: true*/ join(/*turbopackIgnore: true*/ dir, f), "utf8"));
      } catch (err) {
        throw Object.assign(err as object, { migration: f }); // named on the configuration error page; not "file", which Postgres errors already use
      }
      await tx`insert into orgroot_migrations (name) values (${f})`;
      applied.push(f);
    }
  });
  return applied;
}
