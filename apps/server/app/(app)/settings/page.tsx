import type { Metadata } from "next";
import Image from "next/image";
import { Badge } from "../../../components/Badge";
import { PanelError } from "../../../components/EmptyState";
import { Table } from "../../../components/Table";
import { listSources, money } from "../../../lib/cost/read";
import { enabledProviders, PROVIDERS } from "../../../lib/cost/sync";
import { env, ENV_VARS } from "../../../lib/env";
import { panel } from "../../../lib/panel";
import { teamNodes, teamsWithMachines } from "../../../lib/teams";
import { CostOff, CostWaiting } from "../cost-panels";
import { AddTeam, Mapping } from "./client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Orgroot · Settings" };

/** Settings (design/screens/settings.html): teams, and which team pays for which workspace or project. */
export default async function SettingsPage() {
  const e = env();
  const providers = enabledProviders(e);
  const [teams, sources] = await Promise.all([panel("Teams", Promise.all([teamsWithMachines(), teamNodes()]).then(([rows, nodes]) => ({ rows: [...rows], nodes }))), panel("Workspace mapping", listSources(providers).then((r) => [...r]))]);
  const days = e.ORGROOT_SCAN_RETENTION_DAYS;
  const values = [
    { name: "ORGROOT_SCAN_RETENTION_DAYS", value: days === 0 ? "0 · keep forever" : `${days} days` },
    { name: "ORGROOT_COST_SYNC_HOURS", value: `${e.ORGROOT_COST_SYNC_HOURS} ${e.ORGROOT_COST_SYNC_HOURS === 1 ? "hour" : "hours"}` },
    { name: "ORGROOT_TRUST_PROXY", value: String(e.ORGROOT_TRUST_PROXY) },
    // Whether a key is set, never the key or any part of it.
    ...Object.values(PROVIDERS).map((p) => ({ name: p.keyName, value: e[p.keyName] ? <Badge kind="ok">SET</Badge> : <Badge kind="off">NOT SET</Badge> })),
  ];
  return (
    <>
      <div className="head">
        <div style={{ flex: "1 1 420px" }}>
          <div className="eyebrow">Settings</div>
          <h1 className="title">
            Teams and workspace mapping <span className="soft">turn provider spend into team spend.</span>
          </h1>
        </div>
        <Image className="glass" src="/images/glass-knot-b.jpg" alt="" width={120} height={120} unoptimized />
      </div>
      <p className="lead">Keys and connection settings come only from your .env and cannot be changed here. This page maps what the providers report onto your teams.</p>
      <div className="row2" style={{ marginTop: 24, alignItems: "flex-start" }}>
        <section className="card" style={{ flex: "1 1 340px", minWidth: 0 }} aria-label="Teams">
          <div className="card-h">
            Teams {teams.data && <small>{teams.data.rows.length}</small>}
          </div>
          {teams.requestId !== undefined ? (
            <PanelError requestId={teams.requestId} />
          ) : (
            <>
              {teams.data.rows.length === 0 ? (
                <div className="card-b" style={{ color: "var(--text-2)" }}>
                  No teams yet. Add one, then assign machines and workspaces to it.
                </div>
              ) : (
                <Table minWidth={0} columns={[{ label: "Team" }, { label: "Path" }, { label: "Machines", num: true }]}>
                  {teams.data.rows.map((t) => (
                    <tr key={t.id}>
                      <td>{t.name}</td>
                      <td className="mono" style={{ overflowWrap: "anywhere" }}>
                        {t.path}
                      </td>
                      <td className="num">{t.machines}</td>
                    </tr>
                  ))}
                </Table>
              )}
              <AddTeam teams={teams.data.nodes} />
            </>
          )}
        </section>
        <section className="card" style={{ flex: "2 1 520px", minWidth: 0 }} aria-label="Workspace mapping">
          <div className="card-h">
            Provider workspaces and projects <small>found by the last cost sync</small>
          </div>
          {sources.requestId !== undefined ? (
            <PanelError requestId={sources.requestId} />
          ) : providers.length === 0 ? (
            <CostOff />
          ) : sources.data.length === 0 ? (
            <CostWaiting failed={false} />
          ) : (
            <Mapping
              teams={teams.data?.rows.map(({ id, name }) => ({ id, name })) ?? []}
              sources={sources.data.map((s) => ({ provider: s.provider, providerName: PROVIDERS[s.provider].label, id: s.source_id, label: s.label, teamId: s.team_id, cost: money(s.cents) }))}
            />
          )}
        </section>
      </div>
      <section className="card" style={{ marginTop: 14 }} aria-label="Values from .env">
        <div className="card-h">
          From .env <small>read-only · change the file and restart</small>
        </div>
        <Table columns={[{ label: "Variable" }, { label: "Purpose" }, { label: "Value", num: true }]}>
          {values.map((v) => (
            <tr key={v.name}>
              <td className="mono">{v.name}</td>
              <td>{ENV_VARS[v.name as keyof typeof ENV_VARS].purpose}</td>
              <td className="num">{v.value}</td>
            </tr>
          ))}
        </Table>
      </section>
    </>
  );
}
