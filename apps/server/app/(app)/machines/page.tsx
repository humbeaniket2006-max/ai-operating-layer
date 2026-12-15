import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PanelError } from "../../../components/EmptyState";
import { Table } from "../../../components/Table";
import { env } from "../../../lib/env";
import { ago, lastUpload, listMachines, machineStatus } from "../../../lib/grade";
import { panel } from "../../../lib/panel";
import { listTeams } from "../../../lib/tokens";
import { Connect, Poll, Revoke } from "./client";
import { Status } from "./status";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Orgroot · Machines" };

const POLL_SECONDS = 5;
/** Machines (design/screens/machines.html): create a token, run Doctor, then watch each machine's uploads. */
export default async function MachinesPage() {
  const { data, requestId } = await panel(
    "Machines",
    Promise.all([listMachines(), listTeams()]).then(([machines, teams]) => ({ machines: [...machines], teams: teams.map(({ id, name }) => ({ id, name })) })),
  );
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
                <td className="mono">
                  <Link href={`/machines/${m.id}`}>{m.name}</Link>
                </td>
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
