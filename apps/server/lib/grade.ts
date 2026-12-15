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
  | { kind: "limited"; code: ErrorCode }
  | { kind: "rejected"; code: ErrorCode }
  | { kind: "waiting" }
  | { kind: "stale" }
  | { kind: "graded"; grade: number; findings: number };

/** What a machine's row says. What needs action comes first; an upload limit clears when its hour is over. */
export function machineStatus(m: MachineRow, now = Date.now()): MachineStatus {
  const code = m.last_rejected_code;
  if (m.revoked_at) return code === "ORG-INGEST-401" ? { kind: "revoked", code } : { kind: "revoked" };
  if (code === "ORG-INGEST-429") {
    if (m.upload_window_at && now - m.upload_window_at.getTime() < UPLOAD_WINDOW_MS) return { kind: "limited", code };
  } else if (code) return { kind: "rejected", code };
  if (!m.last_scan_at || m.headline === null) return { kind: "waiting" };
  if (now - m.last_scan_at.getTime() >= STALE_MS) return { kind: "stale" };
  return { kind: "graded", grade: m.headline, findings: m.findings };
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
