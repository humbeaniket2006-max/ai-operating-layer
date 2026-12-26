import { constants } from "node:fs";
import { lstat, open, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { parseTree, type Node, type ParseError } from "jsonc-parser";
import { parse as parseToml } from "smol-toml";
import type { Finding, ScanEnv } from "./types.js";

export const MAX_BYTES = 1024 * 1024; // 1 MB: real MCP configs are a few KB

/** How the servers are stored in the file. */
export type Layout = "claude-json" | "mcpServers" | "servers" | "mcp_servers";

export interface Source {
  client: string;
  scope: "global" | "project";
  path: string;
  format: "json" | "jsonc" | "toml";
  layout: Layout;
  /** Extra context appended to findings from this file and shown in the files list. */
  note?: string;
  /** Project the file belongs to: cwd for project-scope files. */
  project?: string;
}

export interface FileStatus {
  path: string;
  client: string;
  scope: "global" | "project";
  status: "read" | "not-a-regular-file" | "too-large" | "unparseable" | "unreadable";
  note?: string;
}

export interface Parsed {
  source: Source;
  data: Record<string, unknown>;
}

/** Every config path Doctor reads, for one machine. Pure: no file access. */
export function sources(e: ScanEnv): Source[] {
  const p = e.platform === "win32" ? path.win32 : path.posix;
  const h = (...s: string[]) => p.join(e.home, ...s);
  const c = (...s: string[]) => p.join(e.cwd, ...s);
  const out: Source[] = [];
  const add = (client: string, scope: Source["scope"], file: string, format: Source["format"], layout: Layout, note?: string) => {
    const s: Source = { client, scope, path: file, format, layout };
    if (note) s.note = note;
    if (scope === "project") s.project = e.cwd;
    out.push(s);
  };

  // Claude Code, verified: https://code.claude.com/docs/en/mcp
  // ~/.claude.json holds user scope (top-level mcpServers) and local scope (projects[<path>].mcpServers).
  add("claude-code", "global", h(".claude.json"), "json", "claude-json");
  // ./.mcp.json is read by Claude Code (https://code.claude.com/docs/en/mcp) and by VS Code Copilot
  // (https://code.visualstudio.com/docs/agent-customization/migrate-customizations). Parsed once, both clients.
  add("claude-code+vscode", "project", c(".mcp.json"), "json", "mcpServers");

  // Claude Desktop, verified: https://modelcontextprotocol.io/docs/develop/connect-local-servers
  if (e.platform === "darwin") add("claude-desktop", "global", h("Library", "Application Support", "Claude", "claude_desktop_config.json"), "json", "mcpServers");
  else if (e.platform === "win32") {
    // APPDATA unset: skip rather than guess a path.
    if (e.env.APPDATA) add("claude-desktop", "global", p.join(e.env.APPDATA, "Claude", "claude_desktop_config.json"), "json", "mcpServers");
  } else add("claude-desktop", "global", h(".config", "Claude", "claude_desktop_config.json"), "json", "mcpServers");

  // Cursor, verified: https://cursor.com/help/customization/mcp
  add("cursor", "global", h(".cursor", "mcp.json"), "json", "mcpServers");
  add("cursor", "project", c(".cursor", "mcp.json"), "json", "mcpServers");

  // Codex, verified: https://developers.openai.com/codex/mcp
  add("codex", "global", h(".codex", "config.toml"), "toml", "mcp_servers");
  add("codex", "project", c(".codex", "config.toml"), "toml", "mcp_servers", "Codex loads a project .codex/config.toml only for trusted projects");

  // VS Code portable format, verified: https://code.visualstudio.com/docs/agent-customization/migrate-customizations
  // $COPILOT_HOME/mcp-config.json, else ~/.copilot/mcp-config.json.
  add("vscode", "global", e.env.COPILOT_HOME ? p.join(e.env.COPILOT_HOME, "mcp-config.json") : h(".copilot", "mcp-config.json"), "json", "mcpServers");
  // VS Code legacy format (key "servers", JSONC), deprecated, same doc as above.
  add("vscode", "project", c(".vscode", "mcp.json"), "jsonc", "servers", "deprecated VS Code format");
  // VS Code legacy profile mcp.json in the Code User folder: UNVERIFIED per-OS paths.
  const codeUser =
    e.platform === "darwin" ? h("Library", "Application Support", "Code", "User")
    : e.platform === "win32" ? (e.env.APPDATA ? p.join(e.env.APPDATA, "Code", "User") : undefined)
    : h(".config", "Code", "User");
  if (codeUser) add("vscode", "global", p.join(codeUser, "mcp.json"), "jsonc", "servers", "deprecated VS Code format");

  // Windsurf global, verified: https://docs.windsurf.com/windsurf/cascade/mcp
  // Windows %USERPROFILE%\.codeium\windsurf\mcp_config.json: UNVERIFIED.
  const wsHome = e.platform === "win32" && e.env.USERPROFILE ? e.env.USERPROFILE : e.home;
  add("windsurf", "global", p.join(wsHome, ".codeium", "windsurf", "mcp_config.json"), "json", "mcpServers");
  // ./.windsurf/mcp.json: UNVERIFIED.
  add("windsurf", "project", c(".windsurf", "mcp.json"), "json", "mcpServers");
  return out;
}

export type ReadResult =
  | { kind: "missing" }
  | { kind: "not-a-regular-file" }
  | { kind: "too-large" }
  | { kind: "unreadable"; code: string }
  | { kind: "ok"; text: string };

/**
 * Read a regular file of at most MAX_BYTES without following it into a FIFO or device.
 * Symlinks are followed only when they point at a regular file.
 */
export async function readRegularFile(file: string): Promise<ReadResult> {
  try {
    let st = await lstat(file);
    if (st.isSymbolicLink()) st = await stat(file);
    if (!st.isFile()) return { kind: "not-a-regular-file" };
    if (st.size > MAX_BYTES) return { kind: "too-large" };
    // O_NONBLOCK: if the path was swapped for a FIFO after stat, open does not block.
    const fh = await open(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    try {
      const fst = await fh.stat();
      if (!fst.isFile() || fst.ino !== st.ino || fst.dev !== st.dev) return { kind: "not-a-regular-file" };
      // Read at most MAX_BYTES + 1 even if the file grows while we read.
      const buf = Buffer.alloc(Math.min(fst.size, MAX_BYTES) + 1);
      let len = 0;
      for (;;) {
        const { bytesRead } = await fh.read(buf, len, buf.length - len, len);
        if (bytesRead === 0) break;
        len += bytesRead;
        if (len === buf.length) {
          if (len > MAX_BYTES) return { kind: "too-large" };
          break; // shortcut: a file that grows after fstat is read up to its fstat size, upgrade if configs are ever streamed
        }
      }
      return { kind: "ok", text: buf.toString("utf8", 0, len).replace(/^\ufeff/, "") };
    } finally {
      await fh.close();
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code ?? "UNKNOWN";
    if (code === "ENOENT" || code === "ENOTDIR") return { kind: "missing" };
    return { kind: "unreadable", code };
  }
}

/** JSONC tree to plain data. Objects have no prototype so "__proto__" stays a plain key. */
function treeToValue(n: Node): unknown {
  if (n.type === "object") {
    const o: Record<string, unknown> = Object.create(null);
    for (const prop of n.children ?? []) {
      const [k, v] = prop.children ?? [];
      if (k && v) o[String(k.value)] = treeToValue(v);
    }
    return o;
  }
  if (n.type === "array") return (n.children ?? []).map(treeToValue);
  return n.value;
}

/**
 * Parse config text. Returns undefined when the text is not a valid object.
 * Never returns parser error messages: they quote file content, which may hold secrets.
 */
export function parseConfig(text: string, format: Source["format"]): Record<string, unknown> | undefined {
  let data: unknown;
  try {
    if (format === "json") data = JSON.parse(text);
    else if (format === "toml") data = parseToml(text);
    else {
      const errors: ParseError[] = [];
      const tree = parseTree(text, errors, { allowTrailingComma: true });
      if (errors.length || !tree) return undefined;
      data = treeToValue(tree);
    }
  } catch {
    return undefined; // includes RangeError from very deep nesting
  }
  return typeof data === "object" && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : undefined;
}

const unreadable = (s: Source, message: string): Finding => ({
  checkId: "config-invalid",
  severity: "medium",
  category: "reliability",
  server: "",
  client: s.client,
  sourceFile: s.path,
  message,
  fixHint: "Fix or remove the file; Doctor skipped it, so servers in it were not checked.",
});

/** Read and parse every config that exists. One bad file never stops the rest. */
export async function discover(e: ScanEnv): Promise<{ parsed: Parsed[]; files: FileStatus[]; findings: Finding[] }> {
  const parsed: Parsed[] = [];
  const files: FileStatus[] = [];
  const findings: Finding[] = [];
  const seen = new Set<string>();
  for (const s of sources(e)) {
    const r = await readRegularFile(s.path);
    if (r.kind === "missing") continue;
    // In the home folder, a client's project config is its computer-wide one. Listed first, that one stays.
    const file = `${s.client} ${await realpath(s.path).catch(() => s.path)}`;
    if (seen.has(file)) continue;
    seen.add(file);
    const status = (st: FileStatus["status"]) =>
      files.push(s.note ? { path: s.path, client: s.client, scope: s.scope, status: st, note: s.note } : { path: s.path, client: s.client, scope: s.scope, status: st });
    if (r.kind === "not-a-regular-file") status("not-a-regular-file");
    else if (r.kind === "too-large") {
      status("too-large");
      findings.push(unreadable(s, `Config file is larger than ${MAX_BYTES} bytes and was skipped.`));
    } else if (r.kind === "unreadable") {
      status("unreadable");
      findings.push(unreadable(s, `Config file could not be read (${r.code}) and was skipped.`));
    } else {
      const data = parseConfig(r.text, s.format);
      if (!data) {
        status("unparseable");
        findings.push(unreadable(s, `Config file is not a valid ${s.format.toUpperCase()} object and was skipped.`));
      } else {
        status("read");
        parsed.push({ source: s, data });
      }
    }
  }
  return { parsed, files, findings };
}
