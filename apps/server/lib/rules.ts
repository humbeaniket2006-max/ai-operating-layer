import broadFsRoot from "@orgroot/doctor/rules/broad-fs-root.json";
import duplicateServer from "@orgroot/doctor/rules/duplicate-server.json";
import insecureRemote from "@orgroot/doctor/rules/insecure-remote.json";
import notOnAllowlist from "@orgroot/doctor/rules/not-on-allowlist.json";
import plaintextSecret from "@orgroot/doctor/rules/plaintext-secret.json";
import sharedSecret from "@orgroot/doctor/rules/shared-secret.json";
import shellChaining from "@orgroot/doctor/rules/shell-chaining.json";
import typosquat from "@orgroot/doctor/rules/typosquat.json";
import unpinnedPackage from "@orgroot/doctor/rules/unpinned-package.json";
import versionDrift from "@orgroot/doctor/rules/version-drift.json";

// rules/*.json, through Doctor's package. config-invalid is Doctor's own notice and has no rule file.
const RULES = new Map<string, { title: string; owasp: string | null }>(
  [broadFsRoot, duplicateServer, insecureRemote, notOnAllowlist, plaintextSecret, sharedSecret, shellChaining, typosquat, unpinnedPackage, versionDrift].map((r) => [r.id, r]),
);
RULES.set("config-invalid", { title: "Config file can't be read", owasp: null });

/** Title and OWASP MCP Top 10 id of a check. A check from a newer Doctor shows its id. */
export const rule = (checkId: string) => RULES.get(checkId) ?? { title: checkId, owasp: null };

const CLIENTS: Record<string, string> = { "claude-code": "Claude Code", "claude-desktop": "Claude Desktop", codex: "Codex", cursor: "Cursor", vscode: "VS Code", windsurf: "Windsurf" };

/** "claude-code+vscode" (a file both clients read) becomes "Claude Code, VS Code". */
export const clientName = (client: string) => client.split("+").map((c) => CLIENTS[c] ?? c).join(", ");
