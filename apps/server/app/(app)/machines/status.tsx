import { StatusDot } from "../../../components/StatusDot";
import { utc } from "../../../lib/cost/read";
import { CATALOG, type ErrorCode } from "../../../lib/errors";
import { machineStatus, type MachineRow } from "../../../lib/grade";

const Code = ({ children }: { children: ErrorCode }) => (
  <span className="mono" style={{ fontSize: 12 }}>
    {children}
  </span>
);

/** A machine's state in words, with the catalog code of a refused upload. */
export function Status({ machine }: { machine: MachineRow }) {
  const s = machineStatus(machine);
  switch (s.kind) {
    case "revoked":
      return s.code ? (
        <StatusDot state="failed">
          Token revoked. Uploads are refused. · <Code>{s.code}</Code>
        </StatusDot>
      ) : (
        <StatusDot state="off">Token revoked</StatusDot>
      );
    case "limited":
      return (
        <span title={CATALOG[s.code].fix} style={{ color: "var(--accent-ink)" }}>
          <StatusDot state="wait">
            Upload limit reached (60 per hour). Accepting again at {utc(s.until)}. · <Code>{s.code}</Code>
          </StatusDot>
        </span>
      );
    case "rejected":
      return (
        <span title={`${CATALOG[s.code].title}. ${CATALOG[s.code].fix}`}>
          <StatusDot state="failed">
            Last upload rejected · <Code>{s.code}</Code>
          </StatusDot>
        </span>
      );
    case "waiting":
      return <StatusDot state="wait">Waiting for first scan</StatusDot>;
    case "stale":
      return <StatusDot state="off">Not seen in 7 days</StatusDot>;
    case "graded":
      return (
        <StatusDot state="ok">
          Grade {s.grade} · {s.findings} {s.findings === 1 ? "finding" : "findings"}
        </StatusDot>
      );
  }
}
