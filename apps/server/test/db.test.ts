import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate, MIGRATIONS_DIR, ping } from "../lib/db";
import { runStartupChecks } from "../lib/env";

// Needs a disposable Postgres server. Each run creates its own databases (extensions such as ltree are
// per database, so sharing one would let runs interfere) and drops them afterwards.
const url = process.env.ORGROOT_TEST_DATABASE_URL;
// CI provides a postgres service (.github/workflows/ci.yml); there these tests must run, never skip.
if (process.env.CI && !url) throw new Error("ORGROOT_TEST_DATABASE_URL is required in CI");
const opts = { max: 1, onnotice: () => {} } as const;

describe("ping", () => {
  it("answers false when the database accepts the query but never replies", async () => {
    const frozen = (() => new Promise(() => {})) as unknown as postgres.Sql;
    expect(await ping(frozen, 20)).toBe(false);
  });
});

describe.skipIf(!url)("db (needs ORGROOT_TEST_DATABASE_URL)", () => {
  const admin = postgres(url!, opts);
  const names = { main: `orgroot_t_${process.pid}_a`, bad: `orgroot_t_${process.pid}_b` };
  const dbUrl = (name: string) => {
    const u = new URL(url!);
    u.pathname = `/${name}`;
    return u.toString();
  };
  let db: postgres.Sql;

  beforeAll(async () => {
    for (const n of Object.values(names)) {
      await admin.unsafe(`drop database if exists ${n}`);
      await admin.unsafe(`create database ${n}`);
    }
    db = postgres(dbUrl(names.main), opts);
  });
  afterAll(async () => {
    await db?.end();
    for (const n of Object.values(names)) await admin.unsafe(`drop database if exists ${n} with (force)`);
    await admin.end();
  });

  it("ping answers", async () => expect(await ping(db)).toBe(true));

  it("applies migrations once, enables ltree, and is a no-op the second time", async () => {
    expect(await migrate(db, MIGRATIONS_DIR)).toEqual(["0001_init.sql"]);
    expect(await migrate(db, MIGRATIONS_DIR)).toEqual([]);
    const [ext] = await db`select 1 from pg_extension where extname = 'ltree'`;
    expect(ext).toBeTruthy();
  });

  it("startup checks pass on a reachable database with ltree", async () => {
    const env = { ORGROOT_PUBLIC_URL: "http://localhost:3000", DATABASE_URL: dbUrl(names.main), ORGROOT_SECRET: "x".repeat(48), ORGROOT_ADMIN_PASSWORD: "correct horse battery" };
    expect(await runStartupChecks(env)).toEqual([]);
  });

  it("reports ORG-CFG-004 when ltree disappears after migrations were recorded", async () => {
    await db`drop extension ltree`;
    const env = { ORGROOT_PUBLIC_URL: "http://localhost:3000", DATABASE_URL: dbUrl(names.main), ORGROOT_SECRET: "x".repeat(48), ORGROOT_ADMIN_PASSWORD: "correct horse battery" };
    expect((await runStartupChecks(env)).map((p) => p.code)).toEqual(["ORG-CFG-004"]);
    await db`create extension ltree`;
  });

  it("rolls back a failing migration completely and names its file", async () => {
    const dir = mkdtempSync(join(fileURLToPath(new URL(".tmp/", import.meta.url)), "mig-"));
    const bad = postgres(dbUrl(names.bad), opts);
    try {
      writeFileSync(join(dir, "0001_ok.sql"), "create table a (id int);");
      writeFileSync(join(dir, "0002_bad.sql"), "create table b (id int); select nope;");
      await expect(migrate(bad, dir)).rejects.toMatchObject({ file: "0002_bad.sql", code: "42703" });
      const [t] = await bad`select to_regclass('a') as a, to_regclass('orgroot_migrations') as m`;
      expect(t).toEqual({ a: null, m: null });
    } finally {
      await bad.end();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
