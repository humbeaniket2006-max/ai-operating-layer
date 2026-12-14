import type { ReactNode } from "react";

/** design/components.md › Callout: warn, ok, danger. role="status" for warn/ok, role="alert" for danger. */
export function Callout({ tone, title, code, action, children }: { tone: "warn" | "ok" | "danger"; title?: ReactNode; code?: string; action?: ReactNode; children?: ReactNode }) {
  const role = tone === "danger" ? "alert" : "status";
  if (title === undefined && code === undefined && action === undefined) {
    return (
      <div className={`callout ${tone}`} role={role}>
        {children}
      </div>
    );
  }
  return (
    <div className={`callout ${tone}`} role={role} style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: action ? "center" : "flex-start" }}>
      {title !== undefined && <strong>{title}</strong>}
      <span style={{ flex: 1, minWidth: 240 }}>
        {children}
        {code && (
          <>
            {" "}
            <span className="mono">{code}</span>
          </>
        )}
      </span>
      {action}
    </div>
  );
}
