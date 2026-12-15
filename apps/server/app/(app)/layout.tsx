import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import pkg from "../../package.json";
import { Callout } from "../../components/Callout";
import { Sidebar } from "../../components/Sidebar";
import { providerStates } from "../../lib/cost/read";
import { enabledProviders } from "../../lib/cost/sync";
import { ping, within } from "../../lib/db";
import { env } from "../../lib/env";
import { CATALOG } from "../../lib/errors";
import { openCritical } from "../../lib/findings";
import { SESSION_COOKIE, verifySession } from "../../lib/session";

export const dynamic = "force-dynamic";

const DB_RETRY_SECONDS = 10;

/** Sidebar shell. proxy.ts guards the session first; this check repeats it in case a route is ever left out of its matcher. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = verifySession((await cookies()).get(SESSION_COOKIE)?.value, env().ORGROOT_SECRET);
  if (session !== "valid") redirect(session === "expired" ? "/login?expired=1" : "/login");
  const dbOk = await ping();
  // If this fails while the database answers, the sidebar shows no count and the page's own panels say what failed.
  const [critical, providers] = dbOk ? await within(Promise.all([openCritical(), providerStates(enabledProviders(env()), env().ORGROOT_COST_SYNC_HOURS)]), 3000).catch(() => [0, []] as const) : ([0, []] as const);
  const attention = [...(dbOk ? [] : [{ href: "/" }]), ...providers.filter((p) => p.error || p.stale).map(() => ({ href: "/cost" }))];
  const db = CATALOG["ORG-DB-503"];
  return (
    <div className="shell">
      <Sidebar host={new URL(env().ORGROOT_PUBLIC_URL).host} version={pkg.version} openCritical={critical} status={{ attention }} />
      <main className="main">
        <div className="wrap">
          {!dbOk && (
            <div style={{ marginBottom: 22 }}>
              <Callout tone="danger" title={`${db.title}.`} code="ORG-DB-503" retryEvery={DB_RETRY_SECONDS}>
                {db.impact} Retrying every {DB_RETRY_SECONDS} seconds.
              </Callout>
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
