import { tilde } from "@orgroot/doctor/privacy";
import type { Report } from "@orgroot/doctor/report";
import { z } from "zod";
import { sql, type Sql } from "./db";
import { CATALOG, type ErrorCode } from "./errors";
import { UPLOAD_WINDOW_MS } from "./grade";
import { hasSecret } from "./redact";
import { hashToken, TOKEN_RE } from "./tokens";

export const MAX_REPORT_BYTES = 256 * 1024;
export const MAX_UPLOADS = 60; // per machine per hour

const grade = z.number().int().min(0).max(100);
const category = z.enum(["security", "cost", "auth", "reliability"]);
const scope = z.enum(["global", "project"]);

// Doctor's --json report. Strict: an unknown field means Doctor and the server differ (ORG-INGEST-400),
// and nothing is stored that this version doesn't know about. The annotation ties it to Doctor's type.
export const reportSchema: z.ZodType<Report> = z.strictObject({
  version: z.string().regex(/^\d+\.\d+\.\d+[0-9A-Za-z.+-]{0,32}$/),
  scores: z.strictObject({ security: grade, cost: grade, auth: grade, reliability: grade, headline: grade }),
  findings: z.array(
    z.strictObject({
      checkId: z.string().min(1),
      severity: z.enum(["critical", "high", "medium", "low"]),
      category,
      server: z.string(),
      client: z.string(),
      sourceFile: z.string(),
      message: z.string(),
      fixHint: z.string(),
    }),
  ),
  servers: z.array(z.strictObject({ name: z.string(), client: z.string(), scope, transport: z.enum(["stdio", "http", "sse"]), sourceFile: z.string() })),
  files: z.array(
    z.strictObject({
      path: z.string(),
      client: z.string(),
      scope,
      status: z.enum(["read", "not-a-regular-file", "too-large", "unparseable", "unreadable"]),
      note: z.string().exactOptional(),
    }),
  ),
  errors: z.array(z.string()),
});

/** "(GitHub token, ghp_****)" in a local report becomes "(GitHub token ****)": no character of a secret is kept. */
const typeOnly = (s: string) => s.replace(/\((?:([\w ]{1,40}), )?[^]{0,4}\*{4}\)/g, (_m, type?: string) => (type ? `(${type} ****)` : "(****)"));

/**
 * Every string, before it is checked and stored. Doctor's --upload already does the first two; an older or
 * modified client may not: masked secrets keep only their type, and home folders become "~". NUL and lone
 * surrogates, which Postgres can't hold, become U+FFFD.
 */
const storable = (_key: string, v: unknown) => (typeof v === "string" ? tilde(typeOnly(v.replace(/\0|\p{Surrogate}/gu, "\ufffd"))) : v);

/** Parse a report body: the report, or the catalog code that refuses it. */
export function parseReport(body: string): { report: Report } | { code: "ORG-INGEST-400" | "ORG-INGEST-422" } {
  let json: unknown;
  try {
    json = JSON.parse(body, storable);
  } catch {
    return { code: "ORG-INGEST-400" };
  }
  // Before the format check: a secret in an unknown field is still a secret worth reporting as one.
  if (hasSecret(json)) return { code: "ORG-INGEST-422" };
  const r = reportSchema.safeParse(json);
  return r.success ? { report: r.data } : { code: "ORG-INGEST-400" };
}

export type Auth = { ok: true; machineId: string } | { ok: false; code: "ORG-INGEST-401" } | { ok: false; code: "ORG-INGEST-429"; machineId: string; until: Date };

/**
 * Find the machine by token hash and count this upload, in one statement, so parallel uploads can't slip
 * past the limit. Every authenticated upload counts, accepted or not.
 */
export async function authenticate(token: string | undefined, secret: string, db: Sql = sql()): Promise<Auth> {
  if (!token || !TOKEN_RE.test(token)) return { ok: false, code: "ORG-INGEST-401" };
  const hash = hashToken(token, secret);
  const [m] = await db<{ id: string; upload_count: number; upload_window_at: Date }[]>`
    update machines set
      upload_count = case when upload_window_at > now() - interval '1 hour' then least(upload_count + 1, ${MAX_UPLOADS + 1}::int) else 1 end,
      upload_window_at = case when upload_window_at > now() - interval '1 hour' then upload_window_at else now() end
    where token_hash = ${hash} and revoked_at is null
    returning id, upload_count, upload_window_at`;
  if (!m) {
    // A revoked machine that is still uploading shows as such on its row.
    await db`update machines set last_rejected_at = now(), last_rejected_code = 'ORG-INGEST-401' where token_hash = ${hash}`;
    return { ok: false, code: "ORG-INGEST-401" };
  }
  if (m.upload_count > MAX_UPLOADS) return { ok: false, code: "ORG-INGEST-429", machineId: m.id, until: new Date(m.upload_window_at.getTime() + UPLOAD_WINDOW_MS) };
  return { ok: true, machineId: m.id };
}

/** Remember why a machine's last upload was refused, for its row on Machines. */
export async function recordRejected(machineId: string, code: ErrorCode, db: Sql = sql()): Promise<void> {
  await db`update machines set last_rejected_at = now(), last_rejected_code = ${code} where id = ${machineId}`;
}

/** Store the scan and its findings, all or nothing. */
export async function storeScan(machineId: string, r: Report, db: Sql = sql()): Promise<string> {
  return db.begin(async (tx) => {
    const s = r.scores;
    const [scan] = await tx<{ id: string }[]>`
      insert into scans (machine_id, doctor_version, headline, security, cost, auth, reliability, report)
      values (${machineId}, ${r.version}, ${s.headline}, ${s.security}, ${s.cost}, ${s.auth}, ${s.reliability}, ${tx.json(r as never)})
      returning id`;
    const rows = r.findings.map((f) => ({ check_id: f.checkId, severity: f.severity, category: f.category, server: f.server, client: f.client }));
    if (rows.length)
      await tx`
        insert into findings (scan_id, check_id, severity, category, server, client)
        select ${scan!.id}::bigint, f.* from jsonb_to_recordset(${tx.json(rows)}) as f(check_id text, severity text, category text, server text, client text)`;
    await tx`update machines set last_scan_at = now(), last_rejected_at = null, last_rejected_code = null where id = ${machineId}`;
    return scan!.id;
  });
}

// The catalog's fix describes the dashboard's banner, which retries by itself. Whoever called the API has to.
const DB_FIX = "Nothing was saved. Check that Postgres is running, then try again.";

/** Error body for the CLI and scripts: the catalog's words, never the payload. */
export function errorResponse(code: ErrorCode, opts: { status?: number; detail?: string; headers?: Record<string, string> } = {}): Response {
  const e = CATALOG[code];
  return Response.json(
    { code, message: `${e.title}.${opts.detail ? ` ${opts.detail}` : ""}`, fix: code === "ORG-DB-503" ? DB_FIX : e.fix },
    { status: opts.status ?? e.status, headers: { "cache-control": "no-store", ...opts.headers } },
  );
}
