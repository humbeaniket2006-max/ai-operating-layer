import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { Button } from "../../../components/Button";
import { EmptyState, PanelError } from "../../../components/EmptyState";
import { Table } from "../../../components/Table";
import { parseFilters } from "../../../lib/findings-url";
import { panel } from "../../../lib/panel";
import { clientName } from "../../../lib/rules";
import { listServers, type ServerRow } from "../../../lib/servers";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Orgroot · Servers" };

const CONNECTION = { stdio: "Local (stdio)", http: "Remote (http)", sse: "Remote (sse)" } as const;
const SHOWN = 3;

// shortcut: every name is in the page, 1.7 MB when 500 machines share 20 servers; load the rest on click if installs grow past that.
function Machines({ list }: { list: ServerRow["machines"] }) {
  const links = (some: ServerRow["machines"]) =>
    some.map((m, i) => (
      <Fragment key={m.id}>
        {i > 0 && ", "}
        <Link href={`/machines/${m.id}`}>{m.name}</Link>
      </Fragment>
    ));
  return (
    <>
      {links(list.slice(0, SHOWN))}
      {list.length > SHOWN && (
        <details>
          <summary>+{list.length - SHOWN} more</summary>
          {links(list.slice(SHOWN))}
        </details>
      )}
    </>
  );
}

/** Servers (design/screens/servers.html): the MCP servers in every machine's latest scan. Names only: Doctor doesn't upload packages or URLs. */
export default async function ServersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { data: found, requestId } = await panel("Servers", listServers(parseFilters(await searchParams).page));
  const turn = (label: string, page: number) => {
    const on = page >= 1 && page <= found!.pageCount;
    return (
      <Button variant="secondary" small {...(on ? { href: page > 1 ? `/servers?page=${page}` : "/servers" } : { disabled: true })}>
        {label}
      </Button>
    );
  };
  return (
    <>
      <div className="head">
        <div>
          <div className="eyebrow">Servers</div>
          <h1 className="title">
            {found ? (
              <>
                {found.total} MCP {found.total === 1 ? "server" : "servers"}{" "}
                {found.total > 0 && (
                  <span className="soft">
                    across {found.machines} {found.machines === 1 ? "machine" : "machines"}.
                  </span>
                )}
              </>
            ) : (
              "Servers"
            )}
          </h1>
        </div>
      </div>
      <section className="card rise" style={{ marginTop: 24 }} aria-label="Servers">
        {!found ? (
          <PanelError requestId={requestId!} />
        ) : found.total === 0 ? (
          <EmptyState image="no-machines" title="No MCP servers">
            {found.scanned > 0 ? "No connected machine had an MCP server in its latest scan." : "No machine has a current scan. Servers appear here after Doctor runs with --upload."}
          </EmptyState>
        ) : (
          <>
            <Table columns={[{ label: "Server" }, { label: "Client" }, { label: "Connection" }, { label: "Machines" }, { label: "Teams" }]}>
              {found.rows.map((s, i) => (
                <tr key={i}>
                  <td>{s.name}</td>
                  <td>{clientName(s.client)}</td>
                  <td>{CONNECTION[s.transport]}</td>
                  <td className="mono">
                    <Machines list={s.machines} />
                  </td>
                  <td>{s.teams.map((t) => t ?? "No team").join(", ")}</td>
                </tr>
              ))}
            </Table>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 20px", borderTop: "1px solid var(--border-soft)", fontSize: 13, color: "var(--muted)" }}>
              <span>
                Showing {found.rows.length} of {found.total}
                {found.pageCount > 1 && ` · page ${found.page} of ${found.pageCount}`}
              </span>
              <div style={{ display: "flex", gap: 8 }}>
                {turn("Previous", found.page - 1)}
                {turn("Next", found.page + 1)}
              </div>
            </div>
          </>
        )}
      </section>
    </>
  );
}
