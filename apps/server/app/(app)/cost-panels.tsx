import { Bar } from "../../components/Bar";
import { EmptyState } from "../../components/EmptyState";
import { money, type CostSummary } from "../../lib/cost/read";

/** ?days= if it is one of the offered periods, else 30. */
export const periodFrom = (value: string | string[] | undefined, options: readonly number[]) => options.find((d) => String(d) === value) ?? 30;

/** Shown wherever cost would be when .env has no provider key. */
export const CostOff = () => (
  <EmptyState image="cost-off" title="AI cost is off">
    Add ANTHROPIC_ADMIN_KEY or OPENAI_ADMIN_KEY to .env and restart to see cost by team.
  </EmptyState>
);

/** Before the first successful sync there is nothing to add up. */
export const CostWaiting = ({ failed }: { failed: boolean }) => (
  <EmptyState image="cost-off" title="No cost data yet">
    {failed ? "The first sync failed. The AI cost page says why and what to do." : "The first sync runs when the server starts and takes a few seconds."}
  </EmptyState>
);

/** One thick bar per team, relative to the highest; cost without a team last. Teams are the finest level there is. */
export function TeamBars({ summary }: { summary: CostSummary }) {
  const max = Math.max(1, summary.unassigned, ...summary.teams.map((t) => t.cents));
  const rows = [...summary.teams, { name: "Unassigned", cents: summary.unassigned, muted: true }];
  return (
    <div className="card-b stack" style={{ gap: 16 }}>
      {rows.map((t, i) => (
        <div key={`${i} ${t.name}`} style={{ display: "grid", gridTemplateColumns: "minmax(90px, 150px) minmax(0, 1fr) 90px", gap: 16, alignItems: "center", color: "muted" in t ? "var(--muted)" : undefined }}>
          <span style={{ overflowWrap: "anywhere" }}>{t.name}</span>
          <Bar thick accent={i === 0 && !("muted" in t)} share={t.cents / max} />
          <span className="num">{money(t.cents)}</span>
        </div>
      ))}
    </div>
  );
}
