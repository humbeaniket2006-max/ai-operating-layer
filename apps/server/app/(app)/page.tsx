import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";

export const dynamic = "force-dynamic";

/** Overview (design/screens/overview.html). Machines and scans arrive in Phase 4; until then the empty state is the true state. */
export default function OverviewPage() {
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
