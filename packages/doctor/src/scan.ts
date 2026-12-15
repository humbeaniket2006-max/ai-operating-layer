import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as broadFsRoot from "./checks/broad-fs-root.js";
import * as duplicateServer from "./checks/duplicate-server.js";
import * as insecureRemote from "./checks/insecure-remote.js";
import * as notOnAllowlist from "./checks/not-on-allowlist.js";
import * as plaintextSecret from "./checks/plaintext-secret.js";
import * as sharedSecret from "./checks/shared-secret.js";
import * as shellChaining from "./checks/shell-chaining.js";
import * as typosquat from "./checks/typosquat.js";
import * as unpinnedPackage from "./checks/unpinned-package.js";
import * as versionDrift from "./checks/version-drift.js";
import { discover, type FileStatus } from "./discover.js";
import { normalize } from "./normalize.js";
import { score, type Scores } from "./score.js";
import type { AllowEntry, CheckContext, Finding, Rule, ScanEnv, Server } from "./types.js";

export const checks = [
  plaintextSecret, shellChaining, unpinnedPackage, typosquat, insecureRemote,
  broadFsRoot, versionDrift, duplicateServer, sharedSecret, notOnAllowlist,
];

// Built: dist/rules/ (copied by `pnpm build`). Run from src/*.ts (tests): the repo's rules/, the source of truth.
const RULES_DIR = new URL(import.meta.url.endsWith(".ts") ? "../../../rules/" : "./rules/", import.meta.url);
const readJson = (file: string): unknown => JSON.parse(readFileSync(fileURLToPath(new URL(file, RULES_DIR)), "utf8"));

// package.json sits one level above both src/ and dist/.
export const VERSION = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;

const SEVERITIES = ["critical", "high", "medium", "low"];
const CATEGORIES = ["security", "cost", "auth", "reliability"];

export function loadRule(id: string): Rule {
  const r = readJson(`${id}.json`) as Rule;
  if (r?.id !== id || !SEVERITIES.includes(r.severity) || !CATEGORIES.includes(r.category) || typeof r.fixHint !== "string")
    throw new Error(`rules/${id}.json is invalid`);
  return r;
}

export function loadKnownServers(): CheckContext["knownServers"] {
  const k = readJson("known-servers.json") as { packages?: unknown; names?: unknown };
  const names = (list: unknown): string[] => {
    if (!Array.isArray(list) || !list.every((e) => typeof e?.name === "string" && typeof e?.source === "string"))
      throw new Error("rules/known-servers.json is invalid");
    return list.map((e: { name: string }) => e.name);
  };
  return { packages: names(k?.packages), names: names(k?.names) };
}

export interface Report {
  /** Doctor version that produced the report. */
  version: string;
  scores: Scores;
  findings: Finding[];
  servers: Pick<Server, "name" | "client" | "scope" | "transport" | "sourceFile">[];
  files: FileStatus[];
  /** Internal errors (a check that threw). Non-empty means exit code 2. */
  errors: string[];
}

const ORDER = { critical: 0, high: 1, medium: 2, low: 3 };

export async function scan(e: ScanEnv, allowlist?: AllowEntry[]): Promise<Report> {
  const { parsed, files, findings } = await discover(e);
  const norm = normalize(parsed);
  findings.push(...norm.findings);
  const ctx: CheckContext = { home: e.home, knownServers: loadKnownServers(), ...(allowlist ? { allowlist } : {}) };
  const errors: string[] = [];
  for (const check of checks) {
    const rule = loadRule(check.id);
    try {
      for (const { server, message, severity } of check.run(norm.servers, ctx))
        findings.push({
          checkId: rule.id, severity: severity ?? rule.severity, category: rule.category,
          server: server.name, client: server.client, sourceFile: server.sourceFile, message, fixHint: rule.fixHint,
        });
    } catch (err) {
      // Name only: a message could quote config content.
      errors.push(`check ${check.id} failed (${(err as Error)?.name ?? "Error"})`);
    }
  }
  const notes = new Map(files.filter((f) => f.note).map((f) => [f.path, f.note]));
  for (const f of findings) {
    const note = notes.get(f.sourceFile);
    if (note) f.message += ` [${note}]`;
  }
  findings.sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || a.checkId.localeCompare(b.checkId));
  return {
    version: VERSION,
    scores: score(findings),
    findings,
    servers: norm.servers.map(({ name, client, scope, transport, sourceFile }) => ({ name, client, scope, transport, sourceFile })),
    files,
    errors,
  };
}
