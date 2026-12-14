const R = 54;
const C = 2 * Math.PI * R;

/** design/components.md › ScoreRing: 0 to 100, accent stroke, role="img" with the grade in aria-label. */
export function ScoreRing({ value, size = 132, caption }: { value: number; size?: number; caption?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div style={{ position: "relative", width: size, height: size }}>
      <svg viewBox="0 0 132 132" width={size} height={size} role="img" aria-label={`${caption ? `${caption[0]!.toUpperCase()}${caption.slice(1)} grade` : "Grade"} ${v} of 100`}>
        <circle cx="66" cy="66" r={R} fill="none" stroke="var(--border-soft)" strokeWidth="10" />
        <circle cx="66" cy="66" r={R} fill="none" stroke="var(--accent)" strokeWidth="10" strokeLinecap="round" strokeDasharray={C.toFixed(1)} strokeDashoffset={(C * (1 - v / 100)).toFixed(1)} transform="rotate(-90 66 66)" />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", textAlign: "center" }} aria-hidden="true">
        <div>
          <div style={{ fontSize: size >= 120 ? 38 : 26, letterSpacing: "-.04em", lineHeight: 1 }}>{v}</div>
          {caption && <div style={{ fontSize: 11, color: "var(--muted)" }}>{caption}</div>}
        </div>
      </div>
    </div>
  );
}
