import pkg from "../../../package.json";
import { ping } from "../../../lib/db";
import { startupProblems } from "../../../lib/env";

export const dynamic = "force-dynamic";

/** Container health check: 200 when ready and the database answers; 503 with error codes otherwise. */
export async function GET(): Promise<Response> {
  const headers = { "cache-control": "no-store" };
  const problems = await startupProblems();
  if (problems.length) {
    const codes = [...new Set(problems.map((p) => p.code))];
    const db = problems.some((p) => p.code === "ORG-CFG-003") ? "unreachable" : problems.some((p) => p.code === "ORG-CFG-001" || p.code === "ORG-CFG-002") ? "unchecked" : "ok";
    return Response.json({ status: "error", version: pkg.version, db, codes }, { status: 503, headers });
  }
  const db = await ping();
  return Response.json(
    db ? { status: "ok", version: pkg.version, db: "ok" } : { status: "degraded", version: pkg.version, db: "unreachable", codes: ["ORG-DB-503"] },
    { status: db ? 200 : 503, headers },
  );
}
