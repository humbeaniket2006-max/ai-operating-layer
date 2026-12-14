import type { ReactNode } from "react";
import pkg from "../../package.json";
import { Sidebar } from "../../components/Sidebar";
import { env, startupProblems } from "../../lib/env";

export const dynamic = "force-dynamic";

/** Sidebar shell. The session guard is added in Phase 3. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  if ((await startupProblems()).length) return null; // the root layout shows the configuration error page
  return (
    <div className="shell">
      {/* shortcut: status has no integrations yet; cost (Phase 6) and DB loss (Phase 3) feed attention */}
      <Sidebar host={new URL(env().ORGROOT_PUBLIC_URL).host} version={pkg.version} status={{ attention: [] }} />
      <main className="main">
        <div className="wrap">{children}</div>
      </main>
    </div>
  );
}
