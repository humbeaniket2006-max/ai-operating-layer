import type { ReactNode } from "react";

export type BadgeKind = "crit" | "high" | "med" | "low" | "ok" | "off" | "neutral";

/** design/components.md › Badge: severity crit/high/med/low, status ok/off, neutral. */
export function Badge({ kind, children }: { kind: BadgeKind; children: ReactNode }) {
  return <span className={`badge ${kind}`}>{children}</span>;
}
