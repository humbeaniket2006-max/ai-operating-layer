import type { ReactNode } from "react";

export type DotState = "ok" | "wait" | "off" | "failed";

/** design/components.md › StatusDot: ok, waiting (pulse), off, failed. Always paired with text. */
export function StatusDot({ state, children }: { state: DotState; children: ReactNode }) {
  return (
    <span className="status-line" style={state === "failed" ? { color: "var(--danger)" } : undefined}>
      <span className={state === "ok" ? "dot" : `dot ${state}`} aria-hidden="true" />
      {children}
    </span>
  );
}
