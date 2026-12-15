import { redirect } from "next/navigation";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { sql, within } from "../../lib/db";

export const dynamic = "force-dynamic";

/** Overview (design/screens/overview.html): the empty state, until a machine exists. */
export default async function OverviewPage() {
  // shortcut: with machines connected this goes to Machines, so it never claims there are none; Phase 6 builds the real Overview
  const [any] = await within(sql()`select 1 from machines limit 1`, 3000).catch(() => []);
  if (any) redirect("/machines");
  return (
    <>
      <div className="head">
        <div>
          <div className="eyebrow">Overview</div>
          <h1 className="title">
            Nothing to grade yet. <span className="soft">Connect a machine to start.</span>
          </h1>
        </div>
      </div>
      <section className="card rise" style={{ marginTop: 26 }} aria-label="Machines">
        <EmptyState image="no-machines" title="No machines yet" action={<Button href="/machines" small>Connect a machine</Button>}>
          Create a token and run Doctor with --upload. Results appear here within seconds.
        </EmptyState>
      </section>
    </>
  );
}
