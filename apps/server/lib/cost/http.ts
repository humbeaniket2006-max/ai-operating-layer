import type { z } from "zod";
import type { ErrorCode } from "../errors";

/** What a sync stores: names and daily totals per workspace or project. Never a person, a key or a model. */
export interface CostData {
  sources: { id: string; label: string }[];
  buckets: { sourceId: string; day: string; cents: number; currency: "USD" }[];
}

export type CostCode = Extract<ErrorCode, "ORG-COST-401" | "ORG-COST-403" | "ORG-COST-429" | "ORG-COST-5XX">;

/** A provider failure as a catalog code. Never holds a key, a URL or a response body. */
export class CostError extends Error {
  constructor(
    readonly code: CostCode,
    readonly retryAfterMs?: number,
    readonly reason?: "currency",
  ) {
    super(code);
  }
}

const REQUEST_MS = 30_000;
const MAX_PAGES = 60;

/** Retry-After is seconds or an HTTP date. At most a day, so a bad value can't stop the sync for good. */
export function retryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const ms = /^\d+$/.test(value.trim()) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), 86_400_000) : undefined;
}

/** Providers answer an ordinary key with 401, 403 or 404, so the key's prefix decides which fix to show. */
function codeFor(status: number, adminKey: boolean): CostCode {
  if (status === 401) return adminKey ? "ORG-COST-401" : "ORG-COST-403";
  if (status === 403 || status === 404) return "ORG-COST-403";
  return status === 429 ? "ORG-COST-429" : "ORG-COST-5XX";
}

/** One GET, parsed. Fields the schema doesn't name (user, API key, model) are dropped here and never kept. */
export async function getJson<T>(url: URL, opts: { headers: Record<string, string>; adminKey: boolean; signal: AbortSignal }, schema: z.ZodType<T>): Promise<T> {
  let res: Response;
  let json: unknown;
  try {
    // redirect: "error", so the key is never sent to another host.
    res = await fetch(url, { headers: opts.headers, redirect: "error", cache: "no-store", signal: AbortSignal.any([opts.signal, AbortSignal.timeout(REQUEST_MS)]) });
    if (res.ok) json = await res.json();
    else await res.body?.cancel();
  } catch {
    throw new CostError("ORG-COST-5XX");
  }
  if (!res.ok) throw new CostError(codeFor(res.status, opts.adminKey), retryAfter(res.headers.get("retry-after")));
  const r = schema.safeParse(json);
  if (!r.success) throw new CostError("ORG-COST-5XX");
  return r.data;
}

/** Follow a cursor until the provider says there is no more. A page cap stops a cursor that never ends. */
export async function pages<T>(get: (cursor: string | undefined) => Promise<{ items: T[]; next: string | null }>): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const { items, next } = await get(cursor);
    all.push(...items);
    if (!next) return all;
    cursor = next;
  }
  throw new CostError("ORG-COST-5XX");
}

/**
 * Sum amounts per source and day, then round to whole cents, so fractions of a cent aren't lost per line.
 * Amounts in another currency can't be added to dollars: one of them refuses the whole answer.
 */
export function toBuckets(rows: { sourceId: string; day: string; cents: number; currency: string }[]): CostData["buckets"] {
  const sums = new Map<string, CostData["buckets"][number]>();
  for (const r of rows) {
    const currency = r.currency.toUpperCase();
    if (currency !== "USD") throw new CostError("ORG-COST-5XX", undefined, "currency");
    const key = `${r.day} ${r.sourceId}`;
    const s = sums.get(key);
    if (s) s.cents += r.cents;
    else sums.set(key, { ...r, currency });
  }
  return [...sums.values()].map((s) => ({ ...s, cents: Math.round(s.cents) }));
}

/** Current names, plus any source that has cost but is no longer listed. Archived ones without cost are left out. */
export function toSources(listed: { id: string; name: string; archived: boolean }[], buckets: CostData["buckets"], fallback: { id: string; label: string }): CostData["sources"] {
  const withCost = new Set(buckets.map((b) => b.sourceId));
  const out = new Map(listed.filter((s) => !s.archived || withCost.has(s.id)).map((s) => [s.id, s.name || s.id]));
  for (const id of withCost) if (!out.has(id)) out.set(id, id === fallback.id ? fallback.label : id);
  return [...out].map(([id, label]) => ({ id, label }));
}
