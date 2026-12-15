import type { Metadata } from "next";
import Link from "next/link";
import { Bar } from "../../components/Bar";
import { Button } from "../../components/Button";
import { EmptyState, PanelError } from "../../components/EmptyState";
import { StatTile } from "../../components/StatTile";
import { Table } from "../../components/Table";
import { costSummary, money, providerStates, type ProviderState } from "../../lib/cost/read";
import { enabledProviders } from "../../lib/cost/sync";
import { env } from "../../lib/env";
import { findingsByCheck } from "../../lib/findings";
import { ago, agoText, categoryName, GRADE_LOW, gradedMachines, STALE_MS, weakest, type OverviewRow } from "../../lib/grade";
import { panel } from "../../lib/panel";
import { rule } from "../../lib/rules";
import { CostOff, CostWaiting, periodFrom, TeamBars } from "./cost-panels";
import { Period } from "./period";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Orgroot · Overview" };

const PERIODS = [7, 30] as const;
const ROWS = 10; // the lowest grades; the Machines page lists them all
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Note under the AI cost tile: what needs attention first, else who is included. */
function costNote(states: ProviderState[]): string {
  if (!states.length) return "No provider key in .env";
  const bad = states.find((s) => s.error) ?? states.find((s) => s.stale);
  if (bad?.error?.code === "ORG-COST-401") return `${bad.label} key rejected · ORG-COST-401`;
  if (bad) return bad.lastSync ? `${bad.label} stale · last sync ${agoText(bad.lastSync)} · ${bad.error?.code ?? "ORG-COST-STALE"}` : `${bad.label}: no data yet · ${bad.error?.code}`;
  return states.some((s) => s.lastSync) ? states.map((s) => s.label).join(" and ") : "Waiting for first sync";
}

const isStale = (m: OverviewRow) => m.last_scan_at !== null && Date.now() - m.last_scan_at.getTime() >= STALE_MS;

/** Overview (design/screens/overview.html): the latest scan of every machine, and AI cost by team. */
export default async function OverviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const days = periodFrom((await searchParams).days, PERIODS);
  const providers = enabledProviders(env());
  const [machines, checks, cost] = await Promise.all([
    panel("Overview machines", gradedMachines().then((r) => [...r])),
    panel("Findings by check", findingsByCheck().then((r) => [...r])),
    panel("Overview cost", Promise.all([costSummary(providers, days), providerStates(providers, env().ORGROOT_COST_SYNC_HOURS)])),
  ]);
  const all = machines.data ?? [];
  const graded = all.filter((m) => m.headline !== null);
  const stale = all.filter(isStale).length;
  const waiting = all.length - graded.length - stale;
  const teams = new Set(graded.map((m) => m.team).filter(Boolean)).size;
  const lowest = graded[0];
  const critical = checks.data?.filter((c) => c.critical > 0) ?? [];
  const criticalCount = critical.reduce((n, c) => n + c.critical, 0);
  const [summary, states] = cost.data ?? [];
  const synced = states?.some((s) => s.lastSync) ?? false;
  const none = machines.data !== undefined && all.length === 0;
  const mostFrequent = Math.max(1, ...(checks.data ?? []).map((c) => c.n));
  return (
    <>
      <div className="head">
        <div>
          <div className="eyebrow">Overview</div>
          <h1 className="title">
            {machines.requestId ? (
              "Overview"
            ) : none ? (
              <>
                Nothing to grade yet. <span className="soft">Connect a machine to start.</span>
              </>
            ) : graded.length === 0 ? (
              <>
                No current grades. <span className="soft">Run Doctor with --upload on your machines.</span>
              </>
            ) : (
              <>
                {plural(graded.length, "machine")}
                {teams > 0 && `, ${plural(teams, "team")}`} <span className="soft">graded by their weakest score.</span>
              </>
            )}
          </h1>
        </div>
        {providers.length > 0 && <Period path="/" options={PERIODS} value={days} />}
      </div>
      {!none && (
        <>
          <div className="grid-stats" style={{ marginTop: 26 }}>
            <StatTile label="Org grade" value={lowest?.headline ?? "–"} tone={lowest ? "accent" : "muted"} note={lowest ? `Lowest machine · limited by ${categoryName(weakest(lowest))}` : "No current scan"} />
            <StatTile
              label="Critical findings"
              value={checks.data && lowest ? criticalCount : "–"}
              note={!checks.data || !lowest ? "No current scan" : criticalCount === 0 ? "None in the latest scans" : critical.length === 1 ? (critical[0]!.check_id === "plaintext-secret" ? "All plaintext secrets" : `All ${critical[0]!.check_id}`) : `From ${critical.length} checks`}
            />
            <StatTile
              label="Machines scanned"
              value={machines.data ? graded.length : "–"}
              of={machines.data ? all.length : undefined}
              note={machines.requestId ? "Not loaded" : [stale > 0 && `${stale} not seen in 7 days`, waiting > 0 && `${waiting} waiting for a scan`].filter(Boolean).join(" · ") || "All seen in the last 7 days"}
            />
            <StatTile dark label={`AI cost · ${days} days`} value={summary && synced ? money(summary.total) : "–"} note={states ? costNote(states) : "Not loaded"} />
          </div>
          <div className="row2" style={{ marginTop: 14 }}>
            <section className="card rise" style={{ flex: "2 1 520px", minWidth: 0, animationDelay: ".24s" }} aria-label="Machines">
              <div className="card-h">
                Machines <small>{all.length > ROWS ? <Link href="/machines">Lowest {ROWS} of {all.length} · all machines</Link> : "sorted by grade"}</small>
              </div>
              {machines.requestId !== undefined ? (
                <PanelError requestId={machines.requestId} />
              ) : (
                <Table columns={[{ label: "Machine" }, { label: "Team" }, { label: "Grade", num: true }, { label: "Top finding" }, { label: "Last scan", num: true }]}>
                  {all.slice(0, ROWS).map((m) => (
                    <tr key={m.id} className={isStale(m) ? "stale" : undefined}>
                      <td className="mono">
                        <Link href={`/machines/${m.id}`}>{m.name}</Link>
                      </td>
                      <td>{m.team ?? "–"}</td>
                      <td className={m.headline !== null && m.headline < GRADE_LOW ? "num grade-low" : "num"}>{m.headline ?? "–"}</td>
                      <td>{isStale(m) ? "Not seen in 7 days" : m.headline === null ? "Waiting for first scan" : m.top_check ? rule(m.top_check).title : "No findings"}</td>
                      <td className="num">{ago(m.last_scan_at)}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </section>
            <section className="card rise" style={{ flex: "1 1 300px", minWidth: 0, animationDelay: ".3s" }} aria-label="Findings by check">
              <div className="card-h">Findings by check</div>
              {checks.requestId !== undefined ? (
                <PanelError requestId={checks.requestId} />
              ) : checks.data.length === 0 ? (
                graded.length > 0 ? (
                  <EmptyState image="no-findings" title="No open findings">
                    Every connected machine passed all checks in its latest scan.
                  </EmptyState>
                ) : (
                  <EmptyState image="no-findings" title="No current scan">
                    Findings appear here after a machine uploads a scan.
                  </EmptyState>
                )
              ) : (
                <div className="card-b stack" style={{ gap: 14, fontSize: 13.5 }}>
                  {checks.data.map((c, i) => (
                    <div key={c.check_id}>
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <span className="mono">{c.check_id}</span>
                        <span>{c.n}</span>
                      </div>
                      <Bar share={c.n / mostFrequent} accent={i === 0 && c.critical > 0} />
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
      {none && (
        <section className="card rise" style={{ marginTop: 26 }} aria-label="Machines">
          <EmptyState
            image="no-machines"
            title="No machines yet"
            action={
              <Button href="/machines" small>
                Connect a machine
              </Button>
            }
          >
            Create a token and run Doctor with --upload. Results appear here within seconds.
          </EmptyState>
        </section>
      )}
      {(!none || providers.length > 0) && (
        <section className="card rise" style={{ marginTop: 14, animationDelay: ".36s" }} aria-label="AI cost by team">
          <div className="card-h">
            AI cost by team · {days} days{" "}
            <small>
              <Link href="/cost">Open AI cost</Link>
            </small>
          </div>
          {cost.requestId !== undefined ? <PanelError requestId={cost.requestId} /> : !providers.length ? <CostOff /> : synced ? <TeamBars summary={summary!} /> : <CostWaiting failed={states!.some((s) => s.error)} />}
        </section>
      )}
    </>
  );
}
