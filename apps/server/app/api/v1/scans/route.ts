import { within } from "../../../../lib/db";
import { env } from "../../../../lib/env";
import { readLimited } from "../../../../lib/http";
import { authenticate, errorResponse, MAX_REPORT_BYTES, parseReport, recordRejected, storeScan } from "../../../../lib/ingest";

export const dynamic = "force-dynamic";

const DB_MS = 10_000;

/**
 * POST /api/v1/scans: one Doctor --json report, authenticated with a machine token
 * (Authorization: Bearer orgr_mt_...). Answers 201 {id, grade, findings}, or {code, message, fix}.
 */
export async function POST(request: Request): Promise<Response> {
  const token = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  try {
    const auth = await within(authenticate(token, env().ORGROOT_SECRET), DB_MS);
    if (!auth.ok) {
      if (auth.code === "ORG-INGEST-401") return errorResponse(auth.code, { headers: { "www-authenticate": "Bearer" } });
      await within(recordRejected(auth.machineId, auth.code), DB_MS);
      const seconds = Math.max(1, Math.ceil((auth.until.getTime() - Date.now()) / 1000));
      return errorResponse(auth.code, { detail: `Accepting again at ${auth.until.toISOString()}.`, headers: { "retry-after": String(seconds) } });
    }
    const reject = async (code: "ORG-INGEST-400" | "ORG-INGEST-413" | "ORG-INGEST-422") => {
      await within(recordRejected(auth.machineId, code), DB_MS);
      return errorResponse(code);
    };
    const body = await readLimited(request, MAX_REPORT_BYTES);
    if (body === null) return await reject("ORG-INGEST-413");
    const parsed = parseReport(body);
    if ("code" in parsed) return await reject(parsed.code);
    const id = await within(storeScan(auth.machineId, parsed.report), DB_MS);
    return Response.json({ id, grade: parsed.report.scores.headline, findings: parsed.report.findings.length }, { status: 201, headers: { "cache-control": "no-store" } });
  } catch (err) {
    // Error code only: Postgres messages can quote the row that failed.
    console.error(`ORG-DB-503 POST /api/v1/scans failed (${(err as { code?: string }).code ?? (err as Error).name})`);
    return errorResponse("ORG-DB-503");
  }
}
