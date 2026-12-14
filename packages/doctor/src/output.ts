import { styleText } from "node:util";
import type { Report } from "./scan.js";

// All linear: each pattern is a fixed prefix plus disjoint character classes.
const CSI = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const OSC = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?/g;
const CONTROL = /[\x00-\x1f\x7f-\x9f]/g; // C0, DEL, C1 (includes \n, \r, \t and stray ESC)
// Bidi overrides plus zero-width chars (U+200B-U+200D, U+2060, U+FEFF) that make a name display as another.
const BIDI = /[\u061c\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;

/** Remove escape sequences, control chars and bidi overrides from a config-derived string. */
export const sanitize = (s: string): string =>
  s.replace(CSI, "").replace(OSC, "").replace(CONTROL, " ").replace(BIDI, "");

/** JSON for stdout. JSON.stringify escapes C0 but not DEL, C1 or bidi chars: escape those too. Data is unchanged. */
export const renderJson = (r: Report): string =>
  JSON.stringify(r, null, 2).replace(/[\x7f-\x9f\u061c\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

type Fmt = Parameters<typeof styleText>[0];

export function renderText(r: Report, color: boolean): string {
  const c = (fmt: Fmt, s: string) => (color ? styleText(fmt, s, { validateStream: false }) : s);
  const sevFmt: Record<string, Fmt> = { critical: ["bold", "red"], high: "red", medium: "yellow", low: "cyan" };
  const scoreFmt = (n: number): Fmt => (n >= 90 ? "green" : n >= 70 ? "yellow" : "red");
  const out: string[] = [];
  const { scores } = r;
  out.push(c("bold", "PLATFORM Doctor: MCP config report"), "");
  out.push(`Headline grade: ${c(["bold", scoreFmt(scores.headline)].flat() as Fmt, `${scores.headline}/100`)} (lowest sub-score)`);
  for (const k of ["security", "cost", "auth", "reliability"] as const)
    out.push(`  ${k.padEnd(12)} ${c(scoreFmt(scores[k]), String(scores[k]).padStart(3))}`);
  out.push("", c("bold", `Findings (${r.findings.length})`));
  for (const sev of ["critical", "high", "medium", "low"] as const) {
    const list = r.findings.filter((f) => f.severity === sev);
    if (!list.length) continue;
    out.push("", c(sevFmt[sev]!, `${sev.toUpperCase()} (${list.length})`));
    for (const f of list) {
      out.push(`  [${f.checkId}] ${sanitize(f.server) || "(file)"} (${sanitize(f.client)})`);
      out.push(`    ${sanitize(f.message)}`, `    file: ${sanitize(f.sourceFile)}`, `    fix:  ${sanitize(f.fixHint)}`);
    }
  }
  if (r.errors.length) out.push("", c(["bold", "red"], "Internal errors"), ...r.errors.map((e) => `  ${sanitize(e)}`));
  out.push("", c("bold", `Servers scanned (${r.servers.length})`));
  for (const s of r.servers) out.push(`  ${sanitize(s.name)}  ${s.client}  ${s.scope}  ${s.transport}  ${sanitize(s.sourceFile)}`);
  out.push("", c("bold", `Files read (${r.files.length})`));
  for (const f of r.files) out.push(`  ${f.status.padEnd(18)} ${f.client.padEnd(18)} ${sanitize(f.path)}${f.note ? `  (${f.note})` : ""}`);
  return out.join("\n") + "\n";
}
