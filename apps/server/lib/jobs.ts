import { enabledProviders, PROVIDERS, retryKeyErrors, syncProvider } from "./cost/sync";
import { sql, type Sql } from "./db";
import { env, type Env } from "./env";
import { pruneOauth } from "./oauth";

const TICK_MS = 5 * 60_000;

/** Delete scans older than the retention, with their findings. 0 keeps everything. Returns how many went. */
export async function pruneScans(days: number, db: Sql = sql()): Promise<number> {
  if (days === 0) return 0;
  return (await db`delete from scans where received_at < now() - make_interval(days => ${days})`).count;
}

/** One round: delete old scans and expired sign-ins, and sync each provider that is due. One failing job never stops the others. */
export async function tick(e: Env = env(), db: Sql = sql()): Promise<void> {
  const jobs: [string, Promise<unknown>][] = [
    ["deleting old scans", pruneScans(e.ORGROOT_SCAN_RETENTION_DAYS, db)],
    ["deleting expired sign-ins", pruneOauth(db)],
    ...enabledProviders(e).map((p): [string, Promise<unknown>] => [`${PROVIDERS[p].label} cost sync`, syncProvider(p, e[PROVIDERS[p].keyName]!, e.ORGROOT_COST_SYNC_HOURS, db)]),
  ];
  const done = await Promise.allSettled(jobs.map(([, p]) => p));
  // Provider errors are handled and logged by the sync; what is left is the database.
  done.forEach((r, i) => {
    if (r.status === "rejected") console.error(`ORG-DB-503 ${jobs[i]![0]} failed (${(r.reason as { code?: string }).code ?? (r.reason as Error).name})`);
  });
}

/** Run a round now and every 5 minutes. Each provider still syncs only every ORGROOT_COST_SYNC_HOURS. */
export async function startJobs(): Promise<void> {
  setInterval(() => void tick(), TICK_MS).unref();
  await retryKeyErrors().catch(() => {}); // the round below reports a database that is down
  await tick();
}
