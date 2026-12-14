import type { Category, Finding, Severity } from "./types.js";

export const PENALTY: Record<Severity, number> = { critical: 25, high: 10, medium: 5, low: 2 };

export type Scores = Record<Category, number> & { headline: number };

/** Each category starts at 100, loses points per finding, floors at 0. Headline = lowest sub-score. */
export function score(findings: Pick<Finding, "severity" | "category">[]): Scores {
  const s: Record<Category, number> = { security: 100, cost: 100, auth: 100, reliability: 100 };
  for (const f of findings) s[f.category] = Math.max(0, s[f.category] - PENALTY[f.severity]);
  return { ...s, headline: Math.min(s.security, s.cost, s.auth, s.reliability) };
}
