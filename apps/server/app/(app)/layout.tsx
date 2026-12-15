import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import pkg from "../../package.json";
import { Callout } from "../../components/Callout";
import { Sidebar } from "../../components/Sidebar";
import { ping } from "../../lib/db";
import { env } from "../../lib/env";
import { CATALOG } from "../../lib/errors";
import { SESSION_COOKIE, verifySession } from "../../lib/session";

export const dynamic = "force-dynamic";

const DB_RETRY_SECONDS = 10;

/** Sidebar shell. proxy.ts guards the session first; this check repeats it in case a route is ever left out of its matcher. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = verifySession((await cookies()).get(SESSION_COOKIE)?.value, env().ORGROOT_SECRET);
  if (session !== "valid") redirect(session === "expired" ? "/login?expired=1" : "/login");
  const dbOk = await ping();
  const db = CATALOG["ORG-DB-503"];
  return (
    <div className="shell">
      {/* shortcut: status covers the database only; provider cost (Phase 6) adds integrations */}
      <Sidebar host={new URL(env().ORGROOT_PUBLIC_URL).host} version={pkg.version} status={{ attention: dbOk ? [] : [{ href: "/" }] }} />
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
