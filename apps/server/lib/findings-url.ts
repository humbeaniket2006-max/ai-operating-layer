// Filters of the Findings page and their URL. No database here: the browser uses this file too.

export const SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];
export interface Filters {
  severity?: Severity;
  /** Team id, or "none" for machines without a team. */
  team?: string;
  client?: string;
  q?: string;
  page: number;
}

type Params = Record<string, string | string[] | undefined>;

/** Filters from the URL. Anything malformed is ignored rather than refused. */
export function parseFilters(p: Params): Filters {
  const one = (k: string) => (typeof p[k] === "string" ? (p[k] as string).replace(/\0/g, "").trim() : "");
  const severity = SEVERITIES.find((s) => s === one("severity"));
  const team = /^(?:none|[1-9]\d{0,17})$/.exec(one("team"))?.[0];
  const client = /^[a-z-]{1,40}$/.exec(one("client"))?.[0];
  const q = one("q").slice(0, 100);
  return { ...(severity && { severity }), ...(team && { team }), ...(client && { client }), ...(q && { q }), page: Math.max(1, Number(/^\d{1,6}$/.exec(one("page"))?.[0] ?? 1)) };
}

/** The URL for a set of filters; changing a filter goes back to page 1 unless a page is given. */
export function findingsHref(f: Partial<Filters>): string {
  const q = new URLSearchParams();
  for (const k of ["severity", "team", "client", "q"] as const) if (f[k]) q.set(k, f[k]);
  if (f.page && f.page > 1) q.set("page", String(f.page));
  return q.size ? `/findings?${q}` : "/findings";
}
