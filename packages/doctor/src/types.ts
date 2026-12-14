export type Severity = "critical" | "high" | "medium" | "low";
export type Category = "security" | "cost" | "auth" | "reliability";
export type Transport = "stdio" | "http" | "sse";

export interface Server {
  name: string;
  client: string;
  scope: "global" | "project";
  sourceFile: string;
  /** Project path the server is loaded for (projects[path] in ~/.claude.json, or cwd for project files). Unset = global. */
  project?: string;
  transport: Transport;
  command?: string;
  args: string[];
  env: Record<string, string>;
  url?: string;
  headers: Record<string, string>;
}

export interface Finding {
  checkId: string;
  severity: Severity;
  category: Category;
  server: string;
  client: string;
  sourceFile: string;
  message: string;
  fixHint: string;
}

export interface Rule {
  id: string;
  title: string;
  owasp: string | null;
  category: Category;
  severity: Severity;
  description: string;
  fixHint: string;
}

/** Everything discovery needs from the outside world, injectable for tests. */
export interface ScanEnv {
  home: string;
  cwd: string;
  env: Record<string, string | undefined>;
  platform: NodeJS.Platform;
}

/** One --allowlist entry: a server passes only if its name AND package (or url) match. */
export type AllowEntry = { name: string; package: string } | { name: string; url: string };

export interface CheckContext {
  home: string;
  knownServers: { packages: string[]; names: string[] };
  allowlist?: AllowEntry[];
}

/** A check returns the servers it flags; scan.ts adds the rule metadata. */
export interface Hit {
  server: Server;
  message: string;
  /** Overrides the rule's severity for this hit only. */
  severity?: Severity;
}
