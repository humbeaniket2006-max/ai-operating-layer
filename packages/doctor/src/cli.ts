#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { homedir, hostname, userInfo } from "node:os";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { readRegularFile } from "./discover.js";
import { renderJson, renderText, sanitize } from "./output.js";
import { forUpload } from "./privacy.js";
import { scan } from "./scan.js";
import type { AllowEntry, ScanEnv } from "./types.js";
import { ingestUrl, machineToken, upload } from "./upload.js";

export interface Io extends ScanEnv {
  argv: string[];
  stdout: { write(s: string): unknown; isTTY?: boolean };
  stderr: { write(s: string): unknown };
  /** Account and machine names, removed from uploaded reports. */
  user?: string;
  host?: string;
  /** Called only with --upload. */
  fetch?: typeof fetch;
}

const str = (o: object, k: string): string | undefined => {
  const v: unknown = Object.hasOwn(o, k) ? (o as Record<string, unknown>)[k] : undefined;
  return typeof v === "string" && v !== "" ? v : undefined;
};

/** Validate --allowlist: entries must be {name, package} or {name, url}. Name-only entries are rejected. */
async function readAllowlist(file: string): Promise<AllowEntry[]> {
  const r = await readRegularFile(file);
  if (r.kind !== "ok") throw new Error(`--allowlist file could not be read (${r.kind})`);
  let list: unknown;
  try { list = JSON.parse(r.text); } catch { /* reported below without echoing content */ }
  const shape = "--allowlist must be a JSON array of {name, package} or {name, url} entries; name-only entries are not accepted";
  if (!Array.isArray(list)) throw new Error(shape);
  return list.map((x: unknown, i) => {
    const o = typeof x === "object" && x !== null && !Array.isArray(x) ? x : {};
    const name = str(o, "name"), pkg = str(o, "package"), url = str(o, "url");
    if (!name || (pkg === undefined) === (url === undefined)) throw new Error(`${shape} (entry ${i + 1})`);
    return pkg !== undefined ? { name, package: pkg } : { name, url: url! };
  });
}

const USAGE = "usage: orgroot doctor [--json] [--allowlist <file>] [--upload <url>]";
const HELP = `${USAGE}

Reads the MCP configs on this machine and grades them. Read-only; no network call without --upload.

  --json              print the report as JSON
  --allowlist <file>  report servers that are not in this JSON list
  --upload <url>      also send the masked report to your Orgroot Server (token in ORGROOT_TOKEN)
  -h, --help          show this help

Exit codes: 0 no critical findings, 1 at least one, 2 Doctor could not run or the upload failed.
`;

/** `orgroot doctor [flags]`. Returns the exit code: 0 ok, 1 critical finding, 2 internal error or failed upload. */
export async function main(io: Io): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args: io.argv,
      options: { help: { type: "boolean", short: "h" }, json: { type: "boolean" }, allowlist: { type: "string" }, upload: { type: "string" } },
      strict: true,
      allowPositionals: true,
    });
    if (values.help) {
      io.stdout.write(HELP);
      return 0;
    }
    if (positionals.length !== 1 || positionals[0] !== "doctor") throw new Error(USAGE);
    // Checked before scanning, so a wrong URL or a missing token fails at once and nothing is sent.
    const target = values.upload === undefined ? undefined : { url: ingestUrl(values.upload), token: machineToken(io.env) };
    const allowlist = values.allowlist === undefined ? undefined : await readAllowlist(values.allowlist);
    const report = await scan(io, allowlist);
    const color = !values.json && io.stdout.isTTY === true && !io.env.NO_COLOR;
    io.stdout.write(values.json ? renderJson(report) + "\n" : renderText(report, color));
    if (target) {
      // stderr, so --json output on stdout stays plain JSON.
      io.stderr.write(`Uploading this report to ${target.url.href}\n`);
      await upload(target.url, target.token, forUpload(report, io), io.fetch ?? fetch);
      io.stderr.write("Uploaded. See it on your server's Machines page.\n");
    }
    if (report.errors.length) return 2;
    return report.findings.some((f) => f.severity === "critical") ? 1 : 0;
  } catch (err) {
    // Message only, never a stack trace. Our messages do not include config content.
    io.stderr.write(`orgroot: ${sanitize(err instanceof Error ? err.message : "internal error")}\n`);
    return 2;
  }
}

/** The account name; userInfo() throws when the user id has no entry, as in some containers. */
const userName = () => {
  try {
    return userInfo().username;
  } catch {
    return "";
  }
};

const entry = process.argv[1];
if (entry && realpathSync(entry) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main({
    argv: process.argv.slice(2),
    home: homedir(),
    cwd: process.cwd(),
    env: process.env,
    platform: process.platform,
    user: userName(),
    host: hostname(),
    stdout: process.stdout,
    stderr: process.stderr,
  });
}
