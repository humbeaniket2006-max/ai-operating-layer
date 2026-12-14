import type { ReactNode } from "react";

/** design/components.md › StatTile: light, dark; note line muted, accent-ink or stale. One dark tile per page at most. */
export function StatTile({
  label,
  value,
  of,
  note,
  tone = "muted",
  dark,
}: {
  label: string;
  value: ReactNode;
  of?: ReactNode;
  note?: ReactNode;
  tone?: "muted" | "accent" | "stale";
  dark?: boolean;
}) {
  return (
    <div className={dark ? "stat dark rise" : "stat rise"}>
      <div className="k">{label}</div>
      <div className="v">
        {value}
        {of !== undefined && <span style={{ fontSize: 18, color: "var(--muted)" }}> / {of}</span>}
      </div>
      {note !== undefined && (
        <div className="n" style={tone === "muted" ? undefined : { color: "var(--accent-ink)" }}>
          {note}
        </div>
      )}
    </div>
  );
}
