import { randomBytes } from "node:crypto";
import type { Metadata } from "next";
import { EmptyState, PanelError } from "../../../components/EmptyState";
import { StatusDot } from "../../../components/StatusDot";
import { Table } from "../../../components/Table";
import { within } from "../../../lib/db";
import { env } from "../../../lib/env";
import { CATALOG, type ErrorCode } from "../../../lib/errors";
import { ago, lastUpload, listMachines, machineStatus, type MachineRow } from "../../../lib/grade";
import { listTeams } from "../../../lib/tokens";
import { Connect, Poll, Revoke } from "./client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Orgroot · Machines" };

const POLL_SECONDS = 5;
const Code = ({ children }: { children: ErrorCode }) => (
  <span className="mono" style={{ fontSize: 12 }}>
    {children}
  </span>
);

function Status({ machine }: { machine: MachineRow }) {
  const s = machineStatus(machine);
  switch (s.kind) {
    case "revoked":
      return s.code ? (
        <StatusDot state="failed">
          Token revoked. Uploads are refused. · <Code>{s.code}</Code>
        </StatusDot>
      ) : (
        <StatusDot state="off">Token revoked</StatusDot>
      );
    case "limited":
      return (
        <span title={CATALOG[s.code].fix} style={{ color: "var(--accent-ink)" }}>
          <StatusDot state="wait">
            Upload limit reached · <Code>{s.code}</Code>
          </StatusDot>
        </span>
      );
    case "rejected":
      return (
        <span title={`${CATALOG[s.code].title}. ${CATALOG[s.code].fix}`}>
          <StatusDot state="failed">
            Last upload rejected · <Code>{s.code}</Code>
          </StatusDot>
        </span>
      );
    case "waiting":
      return <StatusDot state="wait">Waiting for first scan</StatusDot>;
    case "stale":
      return <StatusDot state="off">Not seen in 7 days</StatusDot>;
    case "graded":
      return (
        <StatusDot state="ok">
          Grade {s.grade} · {s.findings} {s.findings === 1 ? "finding" : "findings"}
        </StatusDot>
      );
  }
}

/** Machines (design/screens/machines.html): create a token, run Doctor, then watch each machine's uploads. */
export default async function MachinesPage() {
  let data: { machines: MachineRow[]; teams: { id: string; name: string }[] } | undefined;
  let requestId = "";
  try {
    const [machines, teams] = await within(Promise.all([listMachines(), listTeams()]), 5000);
    data = { machines: [...machines], teams: teams.map(({ id, name }) => ({ id, name })) };
  } catch (err) {
    requestId = `req_${randomBytes(3).toString("hex")}`;
    console.error(`ORG-UI-500 ${requestId} Machines panel failed (${(err as { code?: string }).code ?? (err as Error).name})`);
  }
  const active = data?.machines.filter((m) => !m.revoked_at) ?? [];
  const waiting = active.filter((m) => !m.last_scan_at).length;
  return (
    <>
      <div className="head">
        <div>
          <div className="eyebrow">Machines</div>
          <h1 className="title">
            Connect a machine. <span className="soft">Doctor scans locally and sends this server results, never secrets.</span>
          </h1>
        </div>
      </div>
      <Connect publicUrl={env().ORGROOT_PUBLIC_URL.replace(/\/+$/, "")} teams={data?.teams ?? []} />
      <section className="card rise" style={{ marginTop: 14, animationDelay: ".16s" }} aria-label="Machines">
        <div className="card-h">
          <span>
            <span className="mono" style={{ color: "var(--muted)", marginRight: 12 }}>
              03
            </span>
            Machines
          </span>
          {data && (
            <small>
              {active.length} {active.length === 1 ? "token" : "tokens"} · {waiting} waiting
            </small>
          )}
        </div>
        {!data ? (
          <PanelError requestId={requestId} />
        ) : data.machines.length === 0 ? (
          <EmptyState image="no-machines" title="No machines yet">
            Create a token above and run Doctor with --upload. Results appear here within seconds.
          </EmptyState>
        ) : (
          <Table columns={[{ label: "Machine" }, { label: "Team" }, { label: "Status" }, { label: "Last upload", num: true }, { label: "" }]}>
            {data.machines.map((m) => (
              <tr key={m.id} className={m.revoked_at || machineStatus(m).kind === "stale" ? "stale" : undefined}>
                {/* shortcut: plain name; link it to /machines/[id] when that page exists (Phase 6) */}
                <td className="mono">{m.name}</td>
                <td>{m.team ?? "–"}</td>
                <td>
                  <Status machine={m} />
                </td>
                <td className="num">{ago(lastUpload(m))}</td>
                <td className="num">
                  <Revoke id={m.id} name={m.name} revoked={m.revoked_at !== null} />
                </td>
              </tr>
            ))}
          </Table>
        )}
      </section>
      {waiting > 0 && <Poll seconds={POLL_SECONDS} />}
    </>
  );
}
