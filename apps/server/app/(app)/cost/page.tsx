import type { Metadata } from "next";
import { ColumnChart } from "../../../components/Bar";
import { Callout } from "../../../components/Callout";
import { PanelError } from "../../../components/EmptyState";
import { StatTile } from "../../../components/StatTile";
import { costSummary, dayLabel, money, providerStates, utc, type ProviderState } from "../../../lib/cost/read";
import { enabledProviders, PROVIDERS } from "../../../lib/cost/sync";
import { env } from "../../../lib/env";
import { agoText } from "../../../lib/grade";
import { panel } from "../../../lib/panel";
import { CostOff, CostWaiting, periodFrom, TeamBars } from "../cost-panels";
import { Period } from "../period";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Orgroot · AI cost" };

const PERIODS = [7, 30, 90] as const;

/** One provider's problem: what failed, what is shown now, and the fix (design/errors.md). */
function ProviderBanner({ state: s }: { state: ProviderState }) {
  if (!s.error) return null;
  const { code, since, next } = s.error;
  const key = PROVIDERS[s.provider].keyName;
  const shown = s.lastSync ? `Showing data from ${agoText(s.lastSync)}.` : "There is no data from it yet.";
  const retry = `Orgroot retries automatically after ${utc(next)}.`;
  switch (code) {
    case "ORG-COST-401":
      return (
        <Callout tone="danger" title={`${s.label} rejected ${key}.`} code={code}>
          The key was revoked or is wrong. Cost from {s.label} stopped on {dayLabel(since)}, {since.toISOString().slice(11, 16)} UTC. {shown} Replace the key in .env and restart.
        </Callout>
      );
    case "ORG-COST-403":
      return (
        <Callout tone="warn" title={`${key} can't read costs.`} code={code}>
          It is not an admin key, or the organization cannot use the cost API. {shown} Create {s.provider === "anthropic" ? "an admin key in the Anthropic Console (it starts sk-ant-admin01-)" : "one under Organization › Admin keys"}, put it in .env and restart.
        </Callout>
      );
    case "ORG-COST-429":
      return (
        <Callout tone="warn" title={`${s.label}: rate limit reached.`} code={code}>
          {shown} {retry}
        </Callout>
      );
    default:
      if (s.error.currency)
        return (
          <Callout tone="warn" title={`${s.label} reported a currency other than USD.`} code={code}>
            Orgroot adds up US dollars only, so this answer was not stored. {shown} {retry}
          </Callout>
        );
      return (
        <Callout tone="warn" title={`${s.label} is unavailable.`} code={code}>
          {shown} {retry}
        </Callout>
      );
  }
}

const sourceCount = (s: ProviderState) => `${s.sources} ${s.provider === "anthropic" ? "workspace" : "project"}${s.sources === 1 ? "" : "s"}`;

function ProviderTile({ state: s, cents }: { state: ProviderState; cents: number }) {
  if (!s.lastSync) return <StatTile label={s.label} value="–" note={s.error ? "No data yet" : "Waiting for first sync"} tone={s.error ? "stale" : "muted"} />;
  if (s.error || s.stale)
    return (
      <StatTile
        label={s.label}
        value={money(cents)}
        tone="stale"
        note={
          <>
            Stale · last sync {agoText(s.lastSync)}
            {s.stale && <span className="mono"> · ORG-COST-STALE</span>}
          </>
        }
      />
    );
  return <StatTile label={s.label} value={money(cents)} note={`Synced ${agoText(s.lastSync)} · ${sourceCount(s)}`} />;
}

/** AI cost (design/screens/cost.html): team-level cost reported by the providers, from the daily cache. */
export default async function CostPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const days = periodFrom((await searchParams).days, PERIODS);
  const providers = enabledProviders(env());
  const { data, requestId } = await panel("AI cost", Promise.all([costSummary(providers, days), providerStates(providers, env().ORGROOT_COST_SYNC_HOURS)]));
  const [sum, states] = data ?? [];
  const synced = states?.some((s) => s.lastSync) ?? false;
  const top = sum?.teams[0];
  const peak = sum && sum.total > 0 ? sum.perDay.indexOf(Math.max(...sum.perDay)) : -1;
  return (
    <>
      <div className="head">
        <div>
          <div className="eyebrow">AI cost</div>
          <h1 className="title">
            {sum && synced ? (
              <>
                {money(sum.total)} in the last {days} days{" "}
                {sum.teams.length > 0 && (
                  <span className="soft">
                    across {sum.teams.length} {sum.teams.length === 1 ? "team" : "teams"}.
                  </span>
                )}
              </>
            ) : (
              <>
                AI cost <span className="soft">by team, from your providers.</span>
              </>
            )}
          </h1>
          {synced && (
            <p className="lead" style={{ marginTop: 8 }}>
              Through yesterday (UTC)
            </p>
          )}
        </div>
        {providers.length > 0 && <Period path="/cost" options={PERIODS} value={days} />}
      </div>
      {states?.some((s) => s.error) && (
        <div className="stack" style={{ marginTop: 22 }}>
          {states.map((s) => (
            <ProviderBanner key={s.provider} state={s} />
          ))}
        </div>
      )}
      {!sum || !states || !synced ? (
        <section className="card rise" style={{ marginTop: 22 }} aria-label="AI cost">
          {requestId !== undefined ? <PanelError requestId={requestId} /> : providers.length === 0 ? <CostOff /> : <CostWaiting failed={states!.some((s) => s.error)} />}
        </section>
      ) : (
        <>
          <div className="grid-stats" style={{ marginTop: 14 }}>
            {states.map((s) => (
              <ProviderTile key={s.provider} state={s} cents={sum.perProvider[s.provider] ?? 0} />
            ))}
            <StatTile dark label="Highest team" value={top?.name ?? "–"} note={top ? `${money(top.cents)} · ${Math.round((top.cents / sum.total) * 100)}% of total` : "Assign workspaces to teams in Settings"} />
          </div>
          <section className="card rise" style={{ marginTop: 14, animationDelay: ".18s" }} aria-label="Daily cost">
            <div className="card-h">
              Daily cost <small>all providers</small>
            </div>
            <div className="card-b">
              <ColumnChart values={sum.perDay} accentIndex={peak} label={peak < 0 ? `No cost in the last ${days} days` : `Daily cost over ${days} days, highest on ${dayLabel(sum.days[peak]!)} at ${money(sum.perDay[peak]!)}`} />
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, fontSize: 12, color: "var(--muted)" }}>
                <span>{dayLabel(sum.days[0]!)}</span>
                <span>{dayLabel(sum.days.at(-1)!)}</span>
              </div>
            </div>
          </section>
          <section className="card rise" style={{ marginTop: 14, animationDelay: ".24s" }} aria-label="Cost by team">
            <div className="card-h">
              By team <small>team-level only · nothing here is per person</small>
            </div>
            <TeamBars summary={sum} />
          </section>
        </>
      )}
    </>
  );
}
