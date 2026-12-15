import { sql, type Sql } from "../db";
import type { ErrorCode } from "../errors";
import { PROVIDERS, today, type Provider } from "./sync";

const DAY_MS = 86_400_000;

export interface ProviderState {
  provider: Provider;
  label: string;
  /** Null before the first successful sync. */
  lastSync: Date | null;
  error: { code: ErrorCode; currency: boolean; since: Date; next: Date } | null;
  /** ORG-COST-STALE: older than two sync intervals. */
  stale: boolean;
  sources: number;
}

/** Sync state of each configured provider. */
export async function providerStates(providers: Provider[], hours: number, db: Sql = sql(), now = Date.now()): Promise<ProviderState[]> {
  if (!providers.length) return [];
  const rows = await db<{ provider: Provider; last_success_at: Date | null; error_code: ErrorCode | null; error_reason: string | null; error_at: Date | null; next_attempt_at: Date | null; sources: number }[]>`
    select c.*, (select count(*)::int from cost_sources s where s.provider = c.provider) as sources from cost_sync c where c.provider in ${db(providers)}`;
  return providers.map((provider) => {
    const r = rows.find((x) => x.provider === provider);
    const lastSync = r?.last_success_at ?? null;
    return {
      provider,
      label: PROVIDERS[provider].label,
      lastSync,
      error: r?.error_code ? { code: r.error_code, currency: r.error_reason === "currency", since: r.error_at ?? new Date(now), next: r.next_attempt_at ?? new Date(now) } : null,
      stale: lastSync !== null && now - lastSync.getTime() > 2 * hours * 3_600_000,
      sources: r?.sources ?? 0,
    };
  });
}

export interface CostSummary {
  days: string[];
  total: number;
  perDay: number[];
  perProvider: Partial<Record<Provider, number>>;
  /** Teams with cost, highest first. Cost of sources without a team is in `unassigned`. */
  teams: { name: string; cents: number }[];
  unassigned: number;
}

/** Cost in cents for the last `n` whole UTC days, by day, provider and team. There is nothing finer to show. */
export async function costSummary(providers: Provider[], n: number, db: Sql = sql(), now = Date.now()): Promise<CostSummary> {
  const end = today(now).getTime();
  const days = Array.from({ length: n }, (_, i) => new Date(end - (n - i) * DAY_MS).toISOString().slice(0, 10));
  const rows = providers.length
    ? await db<{ provider: Provider; day: string; team: string | null; cents: number }[]>`
        select b.provider, b.day::text as day, t.name as team, sum(b.usd_cents)::float8 as cents
        from cost_buckets b
        left join cost_sources s on s.provider = b.provider and s.source_id = b.source_id
        left join teams t on t.id = s.team_id
        where b.provider in ${db(providers)} and b.day >= ${days[0]!}::date and b.day <= ${days[n - 1]!}::date
        group by b.provider, b.day, t.id`
    : [];
  const sum: CostSummary = { days, total: 0, perDay: days.map(() => 0), perProvider: Object.fromEntries(providers.map((p) => [p, 0])), teams: [], unassigned: 0 };
  const teams = new Map<string, number>();
  for (const r of rows) {
    sum.total += r.cents;
    sum.perDay[days.indexOf(r.day)]! += r.cents;
    sum.perProvider[r.provider]! += r.cents;
    if (r.team === null) sum.unassigned += r.cents;
    else teams.set(r.team, (teams.get(r.team) ?? 0) + r.cents);
  }
  sum.teams = [...teams].map(([name, cents]) => ({ name, cents })).filter((t) => t.cents !== 0).sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
  return sum;
}

export interface SourceRow {
  provider: Provider;
  source_id: string;
  label: string;
  team_id: string | null;
  cents: number;
}

/** Every workspace and project found by the last sync, with its cost in the last 30 days, highest first. */
export const listSources = (providers: Provider[], db: Sql = sql(), now = Date.now()) =>
  providers.length
    ? db<SourceRow[]>`
        select s.provider, s.source_id, s.label, s.team_id, coalesce(sum(b.usd_cents), 0)::float8 as cents
        from cost_sources s
        left join cost_buckets b on b.provider = s.provider and b.source_id = s.source_id
          and b.day >= ${new Date(today(now).getTime() - 30 * DAY_MS).toISOString()}::date and b.day < ${today(now).toISOString()}::date
        where s.provider in ${db(providers)}
        group by s.provider, s.source_id
        order by s.provider, cents desc, s.label`
    : Promise.resolve<SourceRow[]>([]);

/** $1,234 from a dollar up, $0.42 below it. */
export function money(cents: number): string {
  const usd = cents / 100;
  const digits = usd !== 0 && Math.abs(usd) < 1 ? 2 : 0;
  return usd.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** "14:20 UTC", with the date when it isn't today: "14 Dec, 11:02 UTC". */
export function utc(at: Date, now = Date.now()): string {
  const time = `${at.toISOString().slice(11, 16)} UTC`;
  return at.toISOString().slice(0, 10) === new Date(now).toISOString().slice(0, 10) ? time : `${dayLabel(at)}, ${time}`;
}

/** "15 Nov". */
export const dayLabel = (day: Date | string) => new Date(day).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
