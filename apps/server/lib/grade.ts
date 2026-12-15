import type { Report } from "@orgroot/doctor/report";
import { sql, type Sql } from "./db";
import type { ErrorCode } from "./errors";

export interface MachineRow {
  id: string;
  name: string;
  team: string | null;
  revoked_at: Date | null;
  last_scan_at: Date | null;
  last_rejected_at: Date | null;
  last_rejected_code: ErrorCode | null;
  upload_window_at: Date | null;
  headline: number | null;
  findings: number;
}

/** Every machine with its latest grade and finding count. Waiting machines first, revoked last. */
export const listMachines = (db: Sql = sql()) => db<MachineRow[]>`
  select m.id, m.name, t.name as team, m.revoked_at, m.last_scan_at, m.last_rejected_at, m.last_rejected_code, m.upload_window_at,
         s.headline, (select count(*)::int from findings f where f.scan_id = s.id) as findings
  from machines m
  left join teams t on t.id = m.team_id
  left join lateral (select id, headline from scans where machine_id = m.id order by received_at desc, id desc limit 1) s on true
  order by m.revoked_at is not null, m.last_scan_at is not null, m.name`;

export const STALE_MS = 7 * 24 * 60 * 60 * 1000;
export const UPLOAD_WINDOW_MS = 60 * 60 * 1000;

export type MachineStatus =
  | { kind: "revoked"; code?: ErrorCode }
  | { kind: "limited"; code: ErrorCode; until: Date }
  | { kind: "rejected"; code: ErrorCode }
  | { kind: "waiting" }
  | { kind: "stale" }
  | { kind: "graded"; grade: number; findings: number };

/** What a machine's row says. What needs action comes first; an upload limit clears when its hour is over. */
export function machineStatus(m: MachineRow, now = Date.now()): MachineStatus {
  const code = m.last_rejected_code;
  if (m.revoked_at) return code === "ORG-INGEST-401" ? { kind: "revoked", code } : { kind: "revoked" };
  if (code === "ORG-INGEST-429") {
    const until = (m.upload_window_at?.getTime() ?? 0) + UPLOAD_WINDOW_MS;
    if (now < until) return { kind: "limited", code, until: new Date(until) };
  } else if (code) return { kind: "rejected", code };
  if (m.last_scan_at && now - m.last_scan_at.getTime() >= STALE_MS) return { kind: "stale" }; // its scans may be past the retention
  if (!m.last_scan_at || m.headline === null) return { kind: "waiting" };
  return { kind: "graded", grade: m.headline, findings: m.findings };
}

/** Grades under this are marked in tables. One critical finding is enough to get there. */
export const GRADE_LOW = 80;

export const CATEGORIES = ["security", "cost", "auth", "reliability"] as const;
export type Category = (typeof CATEGORIES)[number];
export type Scores = Record<Category, number>;
export const categoryName = (c: Category) => c[0]!.toUpperCase() + c.slice(1);

/** The category with the lowest score: the one that sets the headline grade. */
export const weakest = (s: Scores): Category => CATEGORIES.reduce((a, b) => (s[b] < s[a] ? b : a));

/**
 * The scans every number on the dashboard comes from: the latest one of each machine that has a working
 * token and was seen in the last 7 days (STALE_MS).
 */
export const currentScans = (db: Sql) => db`
  select distinct on (m.id) m.id as machine_id, m.name as machine, m.team_id, s.id as scan_id, s.headline, s.security, s.cost, s.auth, s.reliability
  from machines m join scans s on s.machine_id = m.id
  where m.revoked_at is null and m.last_scan_at > now() - interval '7 days'
  order by m.id, s.received_at desc, s.id desc`;

export interface OverviewRow extends Scores {
  id: string;
  name: string;
  team: string | null;
  last_scan_at: Date | null;
  headline: number | null;
  /** Check of its most severe finding. */
  top_check: string | null;
}

/** Every machine with a working token, lowest grade first; without a current scan (stale, waiting) last. */
export const gradedMachines = (db: Sql = sql()) => db<OverviewRow[]>`
  with c as (${currentScans(db)})
  select m.id, m.name, t.name as team, m.last_scan_at, c.headline, c.security, c.cost, c.auth, c.reliability, f.check_id as top_check
  from machines m
  left join teams t on t.id = m.team_id
  left join c on c.machine_id = m.id
  left join lateral (
    select check_id from findings where scan_id = c.scan_id
    order by array_position(array['critical', 'high', 'medium', 'low'], severity), id limit 1) f on true
  where m.revoked_at is null
  order by c.headline nulls last, m.last_scan_at is null, m.name`;

export interface MachineDetail {
  machine: MachineRow & { team_id: string | null };
  /** Latest stored scan; null before the first one, or when all are past the retention. */
  scan: (Scores & { headline: number; doctor_version: string; report: Report }) | null;
  /** Headline grades of the last 10 scans, oldest first. */
  history: number[];
}

/** One machine for its page; null if there is none with this id. */
export async function machineDetail(id: string, db: Sql = sql()): Promise<MachineDetail | null> {
  const [machine] = await db<MachineDetail["machine"][]>`
    select m.id, m.name, m.team_id, t.name as team, m.revoked_at, m.last_scan_at, m.last_rejected_at, m.last_rejected_code, m.upload_window_at,
           null::int as headline, 0 as findings
    from machines m left join teams t on t.id = m.team_id where m.id = ${id}`;
  if (!machine) return null;
  const [scan] = await db<NonNullable<MachineDetail["scan"]>[]>`
    select headline, security, cost, auth, reliability, doctor_version, report from scans where machine_id = ${id} order by received_at desc, id desc limit 1`;
  const history = await db<{ headline: number }[]>`select headline from scans where machine_id = ${id} order by received_at desc, id desc limit 10`;
  return {
    machine: { ...machine, headline: scan?.headline ?? null, findings: scan?.report.findings.length ?? 0 },
    scan: scan ?? null,
    history: history.map((h) => h.headline).reverse(),
  };
}

/** The last upload this server heard of, accepted or not. */
export function lastUpload(m: MachineRow): Date | null {
  const t = Math.max(m.last_scan_at?.getTime() ?? 0, m.last_rejected_at?.getTime() ?? 0);
  return t ? new Date(t) : null;
}

/** "now", "2 min", "1 h", "8 d"; an en dash for never. */
export function ago(at: Date | null, now = Date.now()): string {
  if (!at) return "–";
  const min = Math.floor((now - at.getTime()) / 60_000);
  if (min < 1) return "now";
  if (min < 60) return `${min} min`;
  return min < 48 * 60 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / (24 * 60))} d`;
}

/** ago() in a sentence: "just now", "2 min ago". */
export const agoText = (at: Date, now = Date.now()) => (ago(at, now) === "now" ? "just now" : `${ago(at, now)} ago`);
