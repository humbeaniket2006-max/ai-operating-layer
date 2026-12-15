import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "../../../../components/Badge";
import { Bar, ColumnChart } from "../../../../components/Bar";
import { EmptyState, PanelError } from "../../../../components/EmptyState";
import { ScoreRing } from "../../../../components/ScoreRing";
import { Table } from "../../../../components/Table";
import { env } from "../../../../lib/env";
import { BADGE } from "../../../../lib/findings";
import { agoText, CATEGORIES, categoryName, machineDetail, machineStatus, weakest } from "../../../../lib/grade";
import { panel } from "../../../../lib/panel";
import { clientName } from "../../../../lib/rules";
import { listTeams } from "../../../../lib/tokens";
import { Revoke } from "../client";
import { Status } from "../status";
import { ChangeTeam } from "./client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Orgroot · Machine" };

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** Machine detail (design/screens/machine.html): its latest scan, grade history and findings with their fixes. */
export default async function MachinePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[1-9]\d{0,17}$/.test(id)) notFound();
  const { data, requestId } = await panel("Machine", Promise.all([machineDetail(id), listTeams()]));
  const back = (
    <Link href="/machines" style={{ fontSize: 13, textDecoration: "none" }}>
      ← Machines
    </Link>
  );
  if (!data)
    return (
      <>
        {back}
        <section className="card rise" style={{ marginTop: 28 }} aria-label="Machine">
          <PanelError requestId={requestId!} />
        </section>
      </>
    );
  const [detail, teams] = data;
  if (!detail) notFound();
  const { machine: m, scan, history } = detail;
  const limit = scan && weakest(scan);
  const status = machineStatus(m).kind;
  const servers = scan?.report.servers ?? [];
  const clients = new Set(servers.flatMap((s) => s.client.split("+"))).size;
  const findings = scan?.report.findings ?? [];
  const kept = env().ORGROOT_SCAN_RETENTION_DAYS;
  return (
    <>
      {back}
      <div className="head" style={{ marginTop: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div className="eyebrow">Machine · {m.team ?? "No team"}</div>
          <h1 className="title mono" style={{ fontSize: 34, overflowWrap: "anywhere" }}>
            {m.name}
          </h1>
          <p className="lead" style={{ marginTop: 8 }}>
            {scan && m.last_scan_at ? `Last scan ${agoText(m.last_scan_at)} · Doctor ${scan.doctor_version} · ${plural(clients, "client")} · ${plural(servers.length, "server")}` : "No scan to show"}
          </p>
          {status !== "graded" && (
            <div style={{ marginTop: 8, fontSize: 14 }}>
              <Status machine={m} />
            </div>
          )}
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <ChangeTeam id={m.id} teamId={m.team_id} teams={teams.map(({ id, name }) => ({ id, name }))} />
          <Revoke id={m.id} name={m.name} revoked={m.revoked_at !== null} full />
        </div>
      </div>
      {!scan ? (
        <section className="card rise" style={{ marginTop: 28 }} aria-label="Grade">
          {m.last_scan_at ? (
            <EmptyState image="no-machines" title="No scans kept">
              Scans older than {kept} days are deleted. Run Doctor with --upload on this machine to see its grade again.
            </EmptyState>
          ) : (
            <EmptyState image="no-machines" title="Waiting for first scan">
              Run Doctor with --upload on this machine. Its grade appears here within seconds.
            </EmptyState>
          )}
        </section>
      ) : (
        <>
          <div className="row2" style={{ marginTop: 28 }}>
            <section className="card rise" style={{ flex: "1 1 320px", minWidth: 0 }} aria-label="Grade">
              <div className="card-h">Grade</div>
              <div className="card-b" style={{ display: "flex", gap: 28, alignItems: "center", flexWrap: "wrap" }}>
                <ScoreRing value={scan.headline} caption="headline" />
                <div className="stack" style={{ flex: 1, minWidth: 180, gap: 10, fontSize: 13 }}>
                  {CATEGORIES.map((c) => {
                    const low = c === limit && scan[c] < 100;
                    return (
                      <div key={c}>
                        <div style={{ display: "flex", justifyContent: "space-between", color: low ? "var(--accent-ink)" : undefined, fontWeight: low ? 500 : undefined }}>
                          <span style={low ? undefined : { color: "var(--muted)" }}>{categoryName(c)}</span>
                          <span>{scan[c]}</span>
                        </div>
                        <Bar share={scan[c] / 100} accent={low} />
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
            <section className="card rise" style={{ flex: "1 1 360px", minWidth: 0, animationDelay: ".06s" }} aria-label="Grade history">
              <div className="card-h">
                Headline grade, last 10 scans <small>lowest of four</small>
              </div>
              <div className="card-b">
                <ColumnChart values={history} max={100} accentIndex={history.length - 1} label={`Headline grades of the last ${plural(history.length, "scan")}, oldest first: ${history.join(", ")}`} />
                <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, fontSize: 12, color: "var(--muted)" }}>
                  <span>{history.length > 1 ? `${history.length} scans ago` : ""}</span>
                  <span>latest</span>
                </div>
              </div>
            </section>
          </div>
          <section className="card rise" style={{ marginTop: 14, animationDelay: ".12s" }} aria-label="Findings on this machine">
            <div className="card-h">
              Findings <small>{findings.length} open · secret values are never sent to this server</small>
            </div>
            {findings.length === 0 ? (
              <EmptyState image="no-findings" title="No open findings">
                This machine passed all checks in its latest scan.
              </EmptyState>
            ) : (
              <Table columns={[{ label: "Severity" }, { label: "Check" }, { label: "Server" }, { label: "Client" }, { label: "What to change" }]}>
                {findings.map((f, i) => (
                  <tr key={i}>
                    <td>
                      <Badge kind={BADGE[f.severity]}>{f.severity.toUpperCase()}</Badge>
                    </td>
                    <td className="mono">{f.checkId}</td>
                    <td>{f.server}</td>
                    <td>{clientName(f.client)}</td>
                    <td style={{ overflowWrap: "anywhere" }}>
                      {f.message}
                      <div style={{ color: "var(--muted)", fontSize: 13 }}>{f.fixHint}</div>
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </section>
        </>
      )}
    </>
  );
}
