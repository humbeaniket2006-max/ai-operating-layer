import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asPerson } from "../lib/brain";
import { migrate, MIGRATIONS_DIR } from "../lib/db";
import { runStartupChecks } from "../lib/env";
import { createTeam, teamsWithMachines } from "../lib/teams";
import { listTeams } from "../lib/tokens";
import { opts, testDb, url } from "./pg";

const LABELS = ["public", "basic", "internal", "confidential", "restricted"];
// Everyone in the matrix sits at acme.sales. How many labels, from public up, levels 1 to 5 may read there.
const PLACES = {
  own: { path: "acme.sales", shared: "{}", active: [1, 2, 3, 4, 5], notice: [1, 2, 3, 3, 3] },
  above: { path: "acme", shared: "{}", active: [1, 2, 3, 4, 4], notice: [1, 2, 3, 3, 3] },
  root: { path: "", shared: "{}", active: [1, 2, 3, 4, 4], notice: [1, 2, 3, 3, 3] },
  sibling: { path: "acme.design", shared: "{}", active: [0, 0, 0, 0, 0], notice: [0, 0, 0, 0, 0] },
  shared: { path: "acme.design", shared: "{acme.sales}", active: [1, 2, 3, 4, 4], notice: [1, 2, 3, 3, 3] },
  sharedAbove: { path: "other", shared: "{other.x,acme}", active: [1, 2, 3, 4, 4], notice: [1, 2, 3, 3, 3] },
  sharedElsewhere: { path: "acme.design", shared: "{acme.sales.emea}", active: [0, 0, 0, 0, 0], notice: [0, 0, 0, 0, 0] },
  below: { path: "acme.sales.emea", shared: "{}", active: [0, 0, 0, 0, 5], notice: [0, 0, 0, 0, 3] },
};

describe.skipIf(!url)("Brain access (needs ORGROOT_TEST_DATABASE_URL)", () => {
  let t: Awaited<ReturnType<typeof testDb>>;
  let db: postgres.Sql;
  const people: Record<string, string> = {};
  const titles = (id: string, on = db) => asPerson(id, async (tx) => (await tx<{ title: string }[]>`select title from cards order by title`).map((r) => r.title), on);

  beforeAll(async () => {
    t = await testDb("brain");
    db = t.db;
    await migrate(db, MIGRATIONS_DIR);
    for (const path of ["acme", "acme.sales", "acme.design", "acme.sales.emea", "other"]) await db`insert into teams (path, name) values (${path}, ${path})`;
    for (const status of ["active", "notice", "exited"])
      for (let level = 1; level <= 5; level++) {
        const [p] = await db<{ id: string }[]>`insert into people (name, path, level, status) values ('Test', 'acme.sales', ${level}, ${status}) returning id`;
        people[`${status}${level}`] = p!.id;
      }
    for (const [place, c] of Object.entries(PLACES))
      for (const label of LABELS) await db`insert into cards (path, label, shared_with, title, body) values (${c.path}, ${label}, ${c.shared}::text::ltree[], ${`${place} ${label}`}, 'b')`;
  });
  afterAll(() => t?.drop());

  it.each(["active", "notice", "exited"] as const)("%s: every level sees exactly the labels it should, everywhere on the tree", async (status) => {
    for (let level = 1; level <= 5; level++) {
      const want = Object.entries(PLACES).flatMap(([place, c]) => LABELS.slice(0, status === "exited" ? 0 : c[status][level - 1]).map((l) => `${place} ${l}`));
      expect(await titles(people[`${status}${level}`]!), `level ${level}`).toEqual(want.sort());
    }
  });

  it("a level 5 at the root sees every card", async () => {
    const [p] = await db<{ id: string }[]>`insert into people (name, path, level) values ('Test', '', 5) returning id`;
    expect(await titles(p!.id)).toHaveLength(Object.keys(PLACES).length * LABELS.length);
  });

  it("shows nothing without a person or for an unknown one, and fails for an id that is no number", async () => {
    expect(await titles("")).toEqual([]);
    expect(await titles("999999")).toEqual([]);
    await expect(titles("1 or 1=1")).rejects.toMatchObject({ code: "22P02" });
  });

  it("can't read people or any other table, and can't write", async () => {
    const id = people.active5!;
    for (const table of ["people", "machines", "teams"]) await expect(asPerson(id, (tx) => tx.unsafe(`select * from ${table}`), db)).rejects.toMatchObject({ code: "42501" });
    await expect(asPerson(id, (tx) => tx`delete from cards`, db)).rejects.toThrow();
    // Not only because asPerson is read-only: the role itself has no write privilege.
    const [r] = await db`select has_table_privilege('orgroot_reader', 'cards', 'insert, update, delete, truncate') as w`;
    expect(r!.w).toBe(false);
  });

  it("concurrent reads on a shared pool never mix people", async () => {
    const ids = Array.from({ length: 60 }, (_, i) => people[`active${(i % 5) + 1}`]!);
    const alone = Object.fromEntries(await Promise.all([...new Set(ids)].map(async (id) => [id, await titles(id)])));
    const got = await Promise.all(ids.map((id) => asPerson(id, async (tx) => {
      await tx`select pg_sleep(0.005)`;
      return (await tx<{ title: string }[]>`select title from cards order by title`).map((r) => r.title);
    }, db)));
    got.forEach((g, i) => expect(g).toEqual(alone[ids[i]!]));
  });

  it("the role and the person are gone after commit and after an error", async () => {
    const one = postgres(t.url, { ...opts, max: 1 });
    try {
      const state = async () => (await one`select current_user = session_user as owner, coalesce(current_setting('orgroot.person_id', true), '') as person`)[0];
      await titles(people.active5!, one);
      expect(await state()).toEqual({ owner: true, person: "" });
      await expect(asPerson(people.active5!, async () => { throw new Error("stop"); }, one)).rejects.toThrow("stop");
      expect(await state()).toEqual({ owner: true, person: "" });
    } finally {
      await one.end();
    }
  });

  it("a team with cards can't be deleted, so its cards never move up the tree", async () => {
    await expect(db`delete from teams where path = 'acme.sales.emea'`).rejects.toMatchObject({ code: "23503" });
  });

  it("keeps the company root out of team lists, and creates teams under a parent", async () => {
    expect((await listTeams(db)).map((r) => r.name)).not.toContain("Company");
    expect((await teamsWithMachines(db)).map((r) => r.path)).not.toContain("");
    expect((await createTeam("Field Ops", db, "acme.sales"))?.path).toBe("acme.sales.field_ops");
    expect((await createTeam("Field Ops", db))?.path).toBe("field_ops");
    expect(await createTeam("Field Ops", db, "acme.sales")).toBeNull();
    expect(await createTeam("Field Ops", db, "gone")).toBeNull();
  });

  // Roles are shared by the whole Postgres server, so these use their own users and, to create it, their own reader role.
  describe("without a superuser", () => {
    const pw = randomBytes(16).toString("hex");
    async function withOwner(suffix: string, attrs: string, run: (o: { url: string; db: postgres.Sql; user: string }) => Promise<void>) {
      const user = `orgroot_${suffix}_${process.pid}`;
      const name = `orgroot_t_${process.pid}_${suffix}`;
      await t.admin.unsafe(`create role ${user} login nosuperuser ${attrs} password '${pw}'`);
      await t.admin.unsafe(`create database ${name} owner ${user}`);
      const u = new URL(url!);
      Object.assign(u, { username: user, password: pw, pathname: `/${name}` });
      const own = postgres(u.toString(), opts);
      try {
        await run({ url: u.toString(), db: own, user });
      } finally {
        await own.end();
        await t.admin.unsafe(`drop database ${name} with (force)`);
        await t.admin.unsafe(`drop role ${user}`);
      }
    }
    const env = (databaseUrl: string) => ({ ORGROOT_PUBLIC_URL: "http://localhost:3000", DATABASE_URL: databaseUrl, ORGROOT_SECRET: "x".repeat(48), ORGROOT_ADMIN_PASSWORD: "correct horse battery" });

    it("a user with CREATEROLE creates the role and can use it", async () => {
      const role = `orgroot_reader_${process.pid}`;
      const tmp = fileURLToPath(new URL(".tmp/", import.meta.url));
      mkdirSync(tmp, { recursive: true });
      const dir = mkdtempSync(join(tmp, "role-"));
      try {
        for (const f of readdirSync(MIGRATIONS_DIR)) writeFileSync(join(dir, f), readFileSync(join(MIGRATIONS_DIR, f), "utf8").replaceAll("orgroot_reader", role));
        await withOwner("creator", "createrole", async (o) => {
          await migrate(o.db, dir);
          await o.db`insert into cards (path, label, title, body) values ('', 'public', 't', 'b')`;
          const [p] = await o.db<{ id: string }[]>`insert into people (name, path, level) values ('Test', '', 1) returning id`;
          const seen = (id: string) => o.db.begin(async (tx) => {
            await tx`select set_config('orgroot.person_id', ${id}, true)`;
            await tx.unsafe(`set local role ${role}`);
            return (await tx`select from cards`).length;
          });
          expect([await seen(p!.id), await seen("")]).toEqual([1, 0]);
          await o.db.unsafe(`drop owned by ${role}`);
          await o.db.unsafe(`drop role ${role}`);
        });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("a user without it gets ORG-CFG-006 with the SQL to run, and that SQL fixes it", async () => {
      await withOwner("plain", "nocreaterole", async (o) => {
        const problems = await runStartupChecks(env(o.url));
        expect(problems).toMatchObject([{ code: "ORG-CFG-006", subject: "DATABASE_URL" }]);
        const grant = `GRANT orgroot_reader TO ${o.user};`;
        expect(problems[0]!.fix).toContain(grant);
        expect(await o.db`select to_regclass('teams') as t`).toEqual([{ t: null }]); // rolled back
        await t.admin.unsafe(grant);
        expect(await runStartupChecks(env(o.url))).toEqual([]);
        await t.admin.unsafe(`REVOKE orgroot_reader FROM ${o.user}`); // as after a restore on another server
        expect((await runStartupChecks(env(o.url))).map((p) => p.code)).toEqual(["ORG-CFG-006"]);
      });
    });
  });
});
