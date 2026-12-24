// Labels, levels and filters of Brain. No database here: the browser uses this file too.

export const MAX_TITLE = 120;
export const MAX_BODY = 2000;

/** From least to most sensitive. Level 1 reads the first, level 5 all; card_visible() in 0004_brain.sql decides. */
export const LABELS = {
  public: "Public · every level",
  basic: "Basic · level 2 and up",
  internal: "Internal · level 3 and up",
  confidential: "Confidential · level 4 and up",
  restricted: "Restricted · level 5, this team or above",
} as const;
export type Label = keyof typeof LABELS;
export const LABEL_NAMES = Object.keys(LABELS) as [Label, ...Label[]];

export const LEVELS = ["Intern", "Fresher", "Junior", "Senior", "Manager"] as const;
export const levelName = (level: number) => `${level} · ${LEVELS[level - 1]}`;

export const STATUSES = { active: "Active", notice: "On notice", exited: "Exited" } as const;
export type Status = keyof typeof STATUSES;
export const STATUS_NAMES = Object.keys(STATUSES) as [Status, ...Status[]];

/** A team by its place in the tree; the whole company has path "". */
export type TeamNode = { path: string; name: string };

/** An ltree path as teamPath() makes them, or "" for the whole company. */
export const TEAM_PATH = /^(?:[a-z0-9_]{1,100}(?:\.[a-z0-9_]{1,100}){0,30})?$/;

export interface CardFilters {
  /** Team path; "" is a filter too: cards of the whole company. */
  team?: string;
  label?: Label;
  /** Person id: only the cards this person may read. */
  as?: string;
  q?: string;
}

/** Filters from the URL. Anything malformed is ignored rather than refused. */
export function parseCardFilters(p: Record<string, string | string[] | undefined>): CardFilters {
  const one = (k: string) => (typeof p[k] === "string" ? p[k].replace(/\0/g, "").trim() : undefined);
  const team = one("team");
  const label = LABEL_NAMES.find((l) => l === one("label"));
  const as = /^[1-9]\d{0,17}$/.exec(one("as") ?? "")?.[0];
  const q = one("q")?.slice(0, 100);
  return { ...(team !== undefined && TEAM_PATH.test(team) && { team }), ...(label && { label }), ...(as && { as }), ...(q && { q }) };
}

export function cardsHref(f: CardFilters): string {
  const q = new URLSearchParams();
  if (f.team !== undefined) q.set("team", f.team);
  for (const k of ["label", "as", "q"] as const) if (f[k]) q.set(k, f[k]);
  return q.size ? `/brain?${q}` : "/brain";
}
