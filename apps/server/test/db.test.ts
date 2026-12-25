import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate, MIGRATIONS_DIR, ping } from "../lib/db";
import { runStartupChecks } from "../lib/env";
import { opts, testDb, url } from "./pg";


describe("ping", () => {
  it("answers false when the database accepts the query but never replies", async () => {
    const frozen = (() => new Promise(() => {})) as unknown as postgres.Sql;
    expect(await ping(frozen, 20)).toBe(false);
  });
});

describe.skipIf(!url)("db (needs ORGROOT_TEST_DATABASE_URL)", () => {
  let main: Awaited<ReturnType<typeof testDb>>;
  let other: Awaited<ReturnType<typeof testDb>>;
  let db: postgres.Sql;
  const envFor = (databaseUrl: string) => ({ ORGROOT_PUBLIC_URL: "http://localhost:3000", DATABASE_URL: databaseUrl, ORGROOT_SECRET: "x".repeat(48), ORGROOT_ADMIN_PASSWORD: "correct horse battery" });

  beforeAll(async () => {
    main = await testDb("a");
    other = await testDb("b");
    db = main.db;
  });
  afterAll(async () => {
    await main?.drop();
    await other?.drop();
  });

  it("ping answers", async () => expect(await ping(db)).toBe(true));

  it("applies migrations once, enables ltree, and is a no-op the second time", async () => {
    expect(await migrate(db, MIGRATIONS_DIR)).toEqual(["0001_init.sql", "0002_cost_sync.sql", "0003_cost_currency.sql", "0004_brain.sql", "0005_brain_tokens.sql", "0006_brain_limits.sql", "0007_brain_oauth.sql"]);
    expect(await migrate(db, MIGRATIONS_DIR)).toEqual([]);
    const [ext] = await db`select 1 from pg_extension where extname = 'ltree'`;
    expect(ext).toBeTruthy();
  });

  it("the migration file itself starts with the extension and runs twice without error", async () => {
    const [file, ...next] = ["0001_init.sql", "0002_cost_sync.sql", "0003_cost_currency.sql", "0004_brain.sql", "0005_brain_tokens.sql", "0006_brain_limits.sql", "0007_brain_oauth.sql"].map((f) => readFileSync(join(MIGRATIONS_DIR, f), "utf8")) as [string, ...string[]];
    expect(file.startsWith("create extension if not exists ltree;")).toBe(true);
    await db.unsafe(file); // migrate() already ran it once above
    await db.unsafe(file);
    for (const f of next) await db.unsafe(f);
    const tables = await db<{ t: string; rls: boolean }[]>`select relname as t, relrowsecurity as rls from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1`;
    expect(tables.map((r) => r.t)).toEqual(["cards", "cost_buckets", "cost_sources", "cost_sync", "findings", "machines", "oauth_grants", "oauth_secrets", "orgroot_migrations", "people", "personal_tokens", "scans", "teams"]);
    expect(tables.every((r) => r.rls)).toBe(true);
  });

  it("the latest scan per machine uses its index", async () => {
    const plan = await db.begin(async (tx) => {
      await tx`set local enable_seqscan = off`;
      return tx`explain select id from scans where machine_id = 1 order by received_at desc, id desc limit 1`;
    });
    expect(JSON.stringify(plan)).toContain("scans_machine_latest");
    expect(JSON.stringify(plan)).not.toContain("Sort");
  });

  // As on managed Postgres (Supabase, RDS): the app's role owns the database but is not a superuser.
  it("needs no superuser: an ordinary owner role migrates, reads its rows, and other roles see none", async () => {
    const id = `${process.pid}`;
    const pw = randomBytes(16).toString("hex");
    const { admin } = other;
    const as = (user: string) => {
      const u = new URL(url!);
      u.username = user;
      u.password = pw;
      u.pathname = `/orgroot_t_${id}_own`;
      return postgres(u.toString(), opts);
    };
    await admin.unsafe(`create role orgroot_own_${id} login nosuperuser nocreatedb nocreaterole nobypassrls password '${pw}'`);
    await admin.unsafe(`create role orgroot_api_${id} login nosuperuser password '${pw}'`);
    await admin.unsafe(`grant orgroot_reader to orgroot_own_${id}`); // the one thing an administrator must do; the role exists since the first test
    await admin.unsafe(`create database orgroot_t_${id}_own owner orgroot_own_${id}`);
    const owner = as(`orgroot_own_${id}`);
    const api = as(`orgroot_api_${id}`);
    try {
      expect(await migrate(owner, MIGRATIONS_DIR)).toEqual(["0001_init.sql", "0002_cost_sync.sql", "0003_cost_currency.sql", "0004_brain.sql", "0005_brain_tokens.sql", "0006_brain_limits.sql", "0007_brain_oauth.sql"]);
      expect(await migrate(owner, MIGRATIONS_DIR)).toEqual([]);
      await owner`insert into teams (path, name) values ('growth', 'Growth')`;
      expect(await owner`select name from teams where path <> ''`).toHaveLength(1);
      // Even with every privilege granted, as hosted HTTP APIs do for their public roles.
      await owner.unsafe(`grant all on all tables in schema public to orgroot_api_${id}`);
      expect(await api`select name from teams`).toHaveLength(0);
      await expect(api`insert into teams (path, name) values ('x', 'x')`).rejects.toMatchObject({ code: "42501" });
    } finally {
      await owner.end();
      await api.end();
      await admin.unsafe(`drop database if exists orgroot_t_${id}_own with (force)`);
      await admin.unsafe(`drop role orgroot_own_${id}`);
      await admin.unsafe(`drop role orgroot_api_${id}`);
    }
  });

  it("a role without rights gets the code for what it lacks: ORG-CFG-005 for tables, not ltree", async () => {
    const role = `orgroot_weak_${process.pid}`;
    const pw = randomBytes(16).toString("hex");
    const weak = await testDb("weak");
    await weak.admin.unsafe(`create role ${role} login nosuperuser password '${pw}'`);
    await weak.db`revoke create on schema public from public`; // the default since Postgres 15
    const u = new URL(weak.url);
    u.username = role;
    u.password = pw;
    try {
      expect(await runStartupChecks(envFor(u.toString()))).toEqual([
        { code: "ORG-CFG-005", subject: "db/migrations", problem: "Migration failed (SQLSTATE 42501)", fix: "Use a role that owns the database, or grant it CREATE on schema public" },
      ]);
      await weak.db.unsafe(`grant create on schema public to ${role}`);
      expect((await runStartupChecks(envFor(u.toString()))).map((p) => p.code)).toEqual(["ORG-CFG-004"]); // now only CREATE on the database is missing
    } finally {
      const { admin } = weak;
      await weak.db.end();
      await admin.unsafe(`drop database ${weak.name} with (force)`);
      await admin.unsafe(`drop role ${role}`);
      await admin.end();
    }
  });

  it("startup checks pass on a reachable database with ltree", async () => {
    expect(await runStartupChecks(envFor(main.url))).toEqual([]);
  });

  it("reports ORG-CFG-004 when ltree disappears after migrations were recorded", async () => {
    await db`drop extension ltree cascade`;
    expect((await runStartupChecks(envFor(main.url))).map((p) => p.code)).toEqual(["ORG-CFG-004"]);
  });

  it("rolls back a failing migration completely and names its file", async () => {
    const tmp = fileURLToPath(new URL(".tmp/", import.meta.url));
    mkdirSync(tmp, { recursive: true }); // gitignored, so missing in a fresh clone
    const dir = mkdtempSync(join(tmp, "mig-"));
    const bad = other.db;
    try {
      writeFileSync(join(dir, "0001_ok.sql"), "create table a (id int);");
      writeFileSync(join(dir, "0002_bad.sql"), "create table b (id int); select nope;");
      await expect(migrate(bad, dir)).rejects.toMatchObject({ migration: "0002_bad.sql", code: "42703" });
      const [t] = await bad`select to_regclass('a') as a, to_regclass('orgroot_migrations') as m`;
      expect(t).toEqual({ a: null, m: null });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
