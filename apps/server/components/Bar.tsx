/** design/components.md › Bar: default, accent, thick. Width is a share of 0..1. */
export function Bar({ share, accent, thick }: { share: number; accent?: boolean; thick?: boolean }) {
  const pct = Math.max(0, Math.min(1, share)) * 100;
  return (
    <div className={thick ? "bar thick" : "bar"}>
      <i className={accent ? "accent" : undefined} style={{ width: `${Number(pct.toFixed(2))}%` }} />
    </div>
  );
}

/** design/components.md › ColumnChart: one column per value, accent on the single item needing attention. */
export function ColumnChart({ values, accentIndex, label, height }: { values: readonly number[]; accentIndex?: number; label: string; height?: number }) {
  const max = Math.max(0, ...values);
  return (
    <div className="cols" role="img" aria-label={label} style={height ? { height } : undefined}>
      {values.map((v, i) => (
        <i key={i} className={i === accentIndex ? "accent" : undefined} style={{ height: `${max > 0 ? Number(((v / max) * 100).toFixed(2)) : 0}%` }} />
      ))}
    </div>
  );
}
