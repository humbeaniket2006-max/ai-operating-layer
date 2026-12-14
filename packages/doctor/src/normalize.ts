import type { Parsed } from "./discover.js";
import type { Finding, Server, Transport } from "./types.js";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const own = (o: Record<string, unknown>, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined);
const scalar = (v: unknown): string | undefined =>
  typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : undefined;

/** Copy a string map into a prototype-less object. Non-scalar values are dropped. */
function strMap(v: unknown): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  if (isObj(v)) for (const [k, val] of Object.entries(v)) {
    const s = scalar(val);
    if (s !== undefined) out[k] = s;
  }
  return out;
}

function transport(type: unknown, url: string | undefined): Transport {
  const t = typeof type === "string" ? type.toLowerCase() : "";
  if (t === "sse") return "sse";
  if (t === "http" || t === "streamable-http" || t === "streamablehttp") return "http";
  if (t === "stdio") return "stdio";
  return url ? "http" : "stdio";
}

function toServer(name: string, cfg: Record<string, unknown>, p: Parsed): Server {
  const s = p.source;
  const url = scalar(own(cfg, "url")) ?? scalar(own(cfg, "serverUrl")); // serverUrl: Windsurf remote
  const command = scalar(own(cfg, "command"));
  const rawArgs = own(cfg, "args");
  const headers = strMap(own(cfg, "headers"));
  // Codex literal header map; merged so plaintext-secret sees it.
  // UNVERIFIED: seen only in summaries of https://developers.openai.com/codex/config-reference and
  // https://developers.openai.com/codex/mcp ("Map of header names to static values"), not in verbatim doc text.
  Object.assign(headers, strMap(own(cfg, "http_headers")));
  const server: Server = {
    name,
    client: s.client,
    scope: s.scope,
    sourceFile: s.path,
    transport: transport(own(cfg, "type"), url),
    args: Array.isArray(rawArgs) ? rawArgs.map(scalar).filter((a): a is string => a !== undefined) : [],
    env: strMap(own(cfg, "env")),
    headers,
  };
  if (command !== undefined) server.command = command;
  if (url !== undefined) server.url = url;
  if (s.project !== undefined) server.project = s.project;
  return server;
}

function invalid(p: Parsed, server: string, message: string): Finding {
  return {
    checkId: "config-invalid",
    severity: "medium",
    category: "reliability",
    server,
    client: p.source.client,
    sourceFile: p.source.path,
    message,
    fixHint: "Fix the entry; Doctor skipped it, so it was not checked.",
  };
}

/** Map every parsed config to Server records. Entries that are not objects become findings. */
export function normalize(parsed: Parsed[]): { servers: Server[]; findings: Finding[] } {
  const servers: Server[] = [];
  const findings: Finding[] = [];
  const addMap = (p: Parsed, map: unknown, where: string) => {
    if (map === undefined) return;
    if (!isObj(map)) {
      findings.push(invalid(p, "", `${where} is not an object.`));
      return;
    }
    for (const [name, cfg] of Object.entries(map)) {
      if (isObj(cfg)) servers.push(toServer(name, cfg, p));
      else findings.push(invalid(p, name, `Server entry in ${where} is not an object.`));
    }
  };
  for (const p of parsed) {
    const d = p.data;
    switch (p.source.layout) {
      case "claude-json": {
        addMap(p, own(d, "mcpServers"), "mcpServers");
        const projects = own(d, "projects");
        if (isObj(projects)) for (const [proj, cfg] of Object.entries(projects)) {
          if (isObj(cfg)) addMap({ source: { ...p.source, scope: "project", project: proj }, data: cfg }, own(cfg, "mcpServers"), `projects[${JSON.stringify(proj)}].mcpServers`);
        }
        break;
      }
      case "mcpServers": addMap(p, own(d, "mcpServers"), "mcpServers"); break;
      case "servers": addMap(p, own(d, "servers"), "servers"); break;
      case "mcp_servers": addMap(p, own(d, "mcp_servers"), "mcp_servers"); break;
    }
  }
  return { servers, findings };
}

/** Drop URL userinfo (user:token@) and query from a package spec before it is used in a message. Linear regex. */
export const stripCredentials = (spec: string): string => spec.replace(/\/\/[^/@]*@/, "//").split("?")[0]!;

/** Base name of a command path on any OS, lower-cased, without .exe/.cmd/.bat/.ps1. */
export function commandName(command: string | undefined): string {
  if (!command) return "";
  const base = command.split(/[\\/]/).pop() ?? "";
  return base.toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, "");
}

/**
 * The package a server runs through npx or uvx, split into name and version.
 * Returns undefined when the server does not launch a package runner.
 */
export function packageOf(s: Server): { runner: string; name: string; version?: string } | undefined {
  const runner = commandName(s.command);
  if (runner !== "npx" && runner !== "uvx") return undefined;
  // The package is the value of uvx --from / npx -p / --package (or --package=), else the first non-flag arg.
  const flag = s.args.findIndex((a) => a === "--from" || a === "-p" || a === "--package");
  const raw = flag >= 0 ? s.args[flag + 1]
    : s.args.find((a) => a.startsWith("--package="))?.slice("--package=".length) ?? s.args.find((a) => !a.startsWith("-"));
  if (!raw) return undefined;
  const spec = stripCredentials(raw);
  if (runner === "uvx" && spec.includes("==")) {
    const i = spec.indexOf("==");
    return { runner, name: spec.slice(0, i), version: spec.slice(i + 2) };
  }
  const at = spec.lastIndexOf("@");
  return at > 0 ? { runner, name: spec.slice(0, at), version: spec.slice(at + 1) } : { runner, name: spec };
}

/**
 * For items that share a key (same server, same secret): the other items each one is loaded together with.
 * A load context is one client's global config plus one project, so items in different clients, or in two
 * different projects, never load together. At most 4 others per item are returned (callers print 3, then "more"),
 * which keeps this linear when a config repeats one server thousands of times.
 */
export function loadedTogether<T extends { server: Server }>(items: T[]): Map<T, T[]> {
  const byClient = new Map<string, { global: T[]; projects: Map<string, T[]> }>();
  for (const it of items)
    for (const c of it.server.client.split("+")) {
      let b = byClient.get(c);
      if (!b) byClient.set(c, (b = { global: [], projects: new Map() }));
      const p = it.server.project;
      if (p === undefined) b.global.push(it);
      else {
        const list = b.projects.get(p);
        if (list) list.push(it);
        else b.projects.set(p, [it]);
      }
    }
  const out = new Map<T, T[]>();
  for (const it of items) {
    const others: T[] = [];
    const take = (list: T[] | undefined) => {
      for (const o of list ?? []) {
        if (others.length >= 4) return;
        if (o !== it && !others.includes(o)) others.push(o);
      }
    };
    for (const c of it.server.client.split("+")) {
      const b = byClient.get(c)!;
      if (it.server.project !== undefined) {
        take(b.projects.get(it.server.project));
        take(b.global);
      } else {
        take(b.global);
        for (const list of b.projects.values()) {
          if (others.length >= 4) break;
          take(list);
        }
      }
    }
    if (others.length) out.set(it, others);
  }
  return out;
}
