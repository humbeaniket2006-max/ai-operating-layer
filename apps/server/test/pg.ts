import postgres from "postgres";

// Needs a disposable Postgres server. Each suite creates its own databases (extensions such as ltree are
// per database, so sharing one would let runs interfere) and drops them afterwards.
export const url = process.env.ORGROOT_TEST_DATABASE_URL;
// CI provides a postgres service (.github/workflows/ci.yml); there these tests must run, never skip.
if (process.env.CI && !url) throw new Error("ORGROOT_TEST_DATABASE_URL is required in CI");

export const opts = { max: 4, onnotice: () => {} } as const;

/** A fresh, empty database for one suite; drop() closes and removes it. */
export async function testDb(suffix: string) {
  const admin = postgres(url!, opts);
  const name = `orgroot_t_${process.pid}_${suffix}`;
  await admin.unsafe(`drop database if exists ${name} with (force)`);
  await admin.unsafe(`create database ${name}`);
  const u = new URL(url!);
  u.pathname = `/${name}`;
  const db = postgres(u.toString(), opts);
  return {
    db,
    url: u.toString(),
    name,
    admin,
    async drop() {
      await db.end();
      await admin.unsafe(`drop database if exists ${name} with (force)`);
      await admin.end();
    },
  };
}
