import { sql, type Sql } from "../db";
import type { Env } from "../env";
import { fetchAnthropic } from "./anthropic";
import { CostError, type CostData } from "./http";
import { fetchOpenAI } from "./openai";

export const PROVIDERS = {
  anthropic: { label: "Anthropic", keyName: "ANTHROPIC_ADMIN_KEY", fetch: fetchAnthropic },
  openai: { label: "OpenAI", keyName: "OPENAI_ADMIN_KEY", fetch: fetchOpenAI },
} as const;
export type Provider = keyof typeof PROVIDERS;

/** Providers with a key in .env. */
export const enabledProviders = (e: Pick<Env, "ANTHROPIC_ADMIN_KEY" | "OPENAI_ADMIN_KEY">): Provider[] => (Object.keys(PROVIDERS) as Provider[]).filter((p) => e[PROVIDERS[p].keyName]);

/** The longest period the dashboard offers. Every sync reads all of it again, because providers correct past days. */
export const HISTORY_DAYS = 90;
const DAY_MS = 86_400_000;
const LEASE = "10 minutes";
const SYNC_MS = 5 * 60_000; // well under the lease, so a slow sync has ended before another may start
const BACKOFF_MS = 5 * 60_000;
const BACKOFF_MAX_MS = 6 * 3_600_000;

/** Start of today, UTC. Periods are whole days that have ended: providers report a day after it ends. */
export const today = (now = Date.now()) => new Date(Math.floor(now / DAY_MS) * DAY_MS);

/** 5 min, 10 min, 20 min ... up to 6 h. */
export const backoff = (failures: number) => Math.min(BACKOFF_MS * 2 ** Math.min(failures, 20), BACKOFF_MAX_MS);

async function store(provider: Provider, data: CostData, db: Sql) {
  await db.begin(async (tx) => {
    const sources = tx.json(data.sources);
    await tx`delete from cost_buckets where provider = ${provider}`;
    await tx`
      insert into cost_buckets (provider, source_id, day, usd_cents, currency)
      select ${provider}, b."sourceId", b.day, b.cents, b.currency from jsonb_to_recordset(${tx.json(data.buckets)}) as b("sourceId" text, day date, cents bigint, currency text)`;
    // Names change; the team mapping stays.
    await tx`
      insert into cost_sources (provider, source_id, label)
      select ${provider}, s.id, s.label from jsonb_to_recordset(${sources}) as s(id text, label text)
      on conflict (provider, source_id) do update set label = excluded.label`;
    await tx`delete from cost_sources where provider = ${provider} and source_id not in (select s.id from jsonb_to_recordset(${sources}) as s(id text))`;
    await tx`
      update cost_sync set last_success_at = now(), error_code = null, error_reason = null, error_at = null, next_attempt_at = null, failures = 0, running_until = null
      where provider = ${provider}`;
  });
}

/**
 * Sync one provider if it is due. The claim is one atomic statement, so only one sync per provider runs,
 * also across several servers. On an error the cached data stays, and the next attempt follows Retry-After
 * or the backoff.
 */
export async function syncProvider(provider: Provider, key: string, hours: number, db: Sql = sql()): Promise<"not-due" | "ok" | CostError["code"]> {
  const [claim] = await db<{ failures: number }[]>`
    insert into cost_sync (provider, running_until) values (${provider}, now() + ${LEASE}::interval)
    on conflict (provider) do update set running_until = excluded.running_until
      where (cost_sync.running_until is null or cost_sync.running_until < now())
        and (cost_sync.next_attempt_at is null or cost_sync.next_attempt_at <= now())
        and (cost_sync.error_code is not null or cost_sync.last_success_at is null or cost_sync.last_success_at <= now() - make_interval(hours => ${hours}))
    returning failures`;
  if (!claim) return "not-due";
  const to = today();
  try {
    const data = await PROVIDERS[provider].fetch(key, new Date(to.getTime() - HISTORY_DAYS * DAY_MS), to, AbortSignal.timeout(SYNC_MS));
    await store(provider, data, db);
    return "ok";
  } catch (err) {
    if (!(err instanceof CostError)) {
      // Our own database, not the provider: try again at the next tick.
      await db`update cost_sync set running_until = null where provider = ${provider}`.catch(() => {});
      throw err;
    }
    const { code, retryAfterMs, reason } = err;
    const wait = code === "ORG-COST-401" || code === "ORG-COST-403" ? hours * 3_600_000 : (retryAfterMs ?? backoff(claim.failures));
    await db`
      update cost_sync set error_code = ${code}, error_reason = ${reason ?? null}, error_at = coalesce(error_at, now()), next_attempt_at = now() + make_interval(secs => ${wait / 1000}),
        failures = failures + 1, running_until = null
      where provider = ${provider}`;
    console.error(`${code} ${PROVIDERS[provider].label} cost sync failed${reason ? ` (${reason} is not USD)` : ""}; next attempt in ${Math.ceil(wait / 60_000)} min`);
    return code;
  }
}

/** A rejected key is fixed in .env and takes a restart, so the first sync after one doesn't wait. */
export const retryKeyErrors = (db: Sql = sql()) => db`update cost_sync set next_attempt_at = null where error_code in ('ORG-COST-401', 'ORG-COST-403')`;
