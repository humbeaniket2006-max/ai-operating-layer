import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "../../../components/Badge";
import { Button } from "../../../components/Button";
import { EmptyState, PanelError } from "../../../components/EmptyState";
import { Table } from "../../../components/Table";
import { BADGE, listFindings } from "../../../lib/findings";
import { findingsHref, parseFilters } from "../../../lib/findings-url";
import { ago } from "../../../lib/grade";
import { panel } from "../../../lib/panel";
import { clientName, rule } from "../../../lib/rules";
import { listTeams } from "../../../lib/tokens";
import { Filters } from "./client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Orgroot · Findings" };

/** Findings (design/screens/findings.html): open findings of every machine's latest scan, filtered by the URL. */
export default async function FindingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const filters = parseFilters(await searchParams);
  const { page: _page, ...active } = filters;
  const { data, requestId } = await panel("Findings", Promise.all([listFindings(filters), listTeams()]));
  const [found, teams] = data ?? [];
  const turn = (label: string, page: number, on: boolean) =>
    on ? (
      <Button variant="secondary" small href={findingsHref({ ...active, page })}>
        {label}
      </Button>
    ) : (
      <Button variant="secondary" small disabled>
        {label}
      </Button>
    );
  return (
    <>
      <div className="head">
        <div>
          <div className="eyebrow">Findings</div>
          <h1 className="title">
            {found ? (
              <>
                {found.total} open {found.total === 1 ? "finding" : "findings"}{" "}
                {found.total > 0 && (
                  <span className="soft">
                    across {found.machines} {found.machines === 1 ? "machine" : "machines"}.
                  </span>
                )}
              </>
            ) : (
              "Findings"
            )}
          </h1>
        </div>
      </div>
      {found && found.total > 0 && <Filters value={active} counts={found.counts} teams={teams!.map(({ id, name }) => ({ id, name }))} clients={found.clients.map((id) => ({ id, name: clientName(id) }))} />}
      <section className="card rise" style={{ marginTop: 16 }} aria-label="Findings">
        {!found ? (
          <PanelError requestId={requestId!} />
        ) : found.total === 0 ? (
          <EmptyState image="no-findings" title="No open findings">
            {found.scanned > 0 ? "Every connected machine passed all checks in its latest scan." : "No machine has a current scan. Findings appear here after Doctor runs with --upload."}
          </EmptyState>
        ) : found.matching === 0 ? (
          <EmptyState
            image="no-findings"
            title="Nothing matches"
            action={
              <Button variant="secondary" small href="/findings">
                Clear filters
              </Button>
            }
          >
            No open finding matches these filters.
          </EmptyState>
        ) : (
          <>
            <Table columns={[{ label: "Severity" }, { label: "Check" }, { label: "Server" }, { label: "Machine" }, { label: "Team" }, { label: "OWASP" }, { label: "First seen", num: true }]}>
              {found.rows.map((f, i) => (
                <tr key={i}>
                  <td>
                    <Badge kind={BADGE[f.severity]}>{f.severity.toUpperCase()}</Badge>
                  </td>
                  <td className="mono">
                    <span title={rule(f.check_id).title}>{f.check_id}</span>
                  </td>
                  <td>{f.server}</td>
                  <td className="mono">
                    <Link href={`/machines/${f.machine_id}`}>{f.machine}</Link>
                  </td>
                  <td>{f.team ?? "–"}</td>
                  <td className="mono">{rule(f.check_id).owasp ?? "–"}</td>
                  <td className="num">{ago(f.first_seen)}</td>
                </tr>
              ))}
            </Table>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 20px", borderTop: "1px solid var(--border-soft)", fontSize: 13, color: "var(--muted)" }}>
              <span>
                Showing {found.rows.length} of {found.matching}
                {found.pageCount > 1 && ` · page ${found.page} of ${found.pageCount}`}
              </span>
              <div style={{ display: "flex", gap: 8 }}>
                {turn("Previous", found.page - 1, found.page > 1)}
                {turn("Next", found.page + 1, found.page < found.pageCount)}
              </div>
            </div>
          </>
        )}
      </section>
    </>
  );
}
