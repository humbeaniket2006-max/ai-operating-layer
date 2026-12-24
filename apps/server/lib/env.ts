import { z } from "zod";
import type { Sql } from "./db";
import type { ErrorCode } from "./errors";

/** Every variable Orgroot Server reads. Also the source for the configuration table in the docs. */
export const ENV_VARS = {
  ORGROOT_PUBLIC_URL: {
    required: true,
    purpose: "Public URL of this instance, used for links and secure cookies",
    rule: "Not an http:// or https:// URL",
    fix: "Set the full URL people open, e.g. https://orgroot.example.internal",
    example: "https://orgroot.example.internal",
  },
  DATABASE_URL: {
    required: true,
    purpose: "Postgres connection string",
    rule: "Not a postgres:// or postgresql:// URL",
    fix: "Use postgres://user:password@host:5432/database",
    example: "postgres://orgroot:change-me@db:5432/orgroot",
  },
  ORGROOT_SECRET: {
    required: true,
    purpose: "Signs sessions and hashes machine tokens",
    rule: "Under 32 characters",
    fix: "Add 32+ random bytes: openssl rand -base64 48",
    example: "(output of openssl rand -base64 48)",
  },
  ORGROOT_ADMIN_PASSWORD: {
    required: true,
    purpose: "Protects the dashboard",
    rule: "Under 12 characters",
    fix: "Set a password of 12 or more characters",
    example: "(a long passphrase)",
  },
  ANTHROPIC_ADMIN_KEY: {
    required: false,
    purpose: "Reads Anthropic cost by workspace for AI cost by team",
    rule: "",
    fix: "",
    example: "sk-ant-admin01-...",
  },
  OPENAI_ADMIN_KEY: {
    required: false,
    purpose: "Reads OpenAI cost by project for AI cost by team",
    rule: "",
    fix: "",
    example: "sk-admin-...",
  },
  ORGROOT_COST_SYNC_HOURS: {
    required: false,
    purpose: "How often cost data is refreshed, in hours (default 6)",
    rule: "Not a whole number from 1 to 168",
    fix: "Set a whole number of hours from 1 to 168, or remove it to use 6",
    example: "6",
  },
  ORGROOT_SCAN_RETENTION_DAYS: {
    required: false,
    purpose: "How long scans are kept, in days; 0 keeps them forever (default 90)",
    rule: "Not 0 or a whole number from 7 to 3650",
    fix: "Set 0 to keep scans forever, or a whole number of days from 7 to 3650",
    example: "90",
  },
  ORGROOT_TRUST_PROXY: {
    required: false,
    purpose: "true when a reverse proxy in front of the server sets X-Forwarded-For; the sign-in limit then counts by that address (default false)",
    rule: "Not true or false",
    fix: "Set true behind a reverse proxy, or false",
    example: "true",
  },
} as const;

export type EnvName = keyof typeof ENV_VARS;

// Empty values (KEY= in .env) count as unset. So does a bare comment: Docker Compose reads "KEY=  # text" as
// the value "# text", and a comment from .env.example must never become the secret or the password.
const blank = (v: unknown) => (typeof v === "string" && /^\s*(?:#\s.*)?$/.test(v) ? undefined : v);
/** The password in a connection string; undefined when there is none or the URL can't be read. */
function urlPassword(url: string): string | undefined {
  try {
    return decodeURIComponent(new URL(url).password);
  } catch {
    return undefined;
  }
}

/** Still a value from .env.example or the docs. Those are public, so the server must not run with them. */
function isExample(name: "DATABASE_URL" | "ORGROOT_SECRET" | "ORGROOT_ADMIN_PASSWORD", value: string): boolean {
  const secret = name === "DATABASE_URL" ? urlPassword(value) : value.trim();
  return secret !== undefined && (secret === ENV_VARS[name].example || /^change[-_ ]?me(?![a-z])/i.test(secret));
}

const optional = z.preprocess(blank, z.string().trim().optional());

const schema = z.object({
  ORGROOT_PUBLIC_URL: z.preprocess(blank, z.url({ protocol: /^https?$/ })),
  DATABASE_URL: z.preprocess(blank, z.string().regex(/^postgres(?:ql)?:\/\//).refine((v) => !isExample("DATABASE_URL", v))),
  ORGROOT_SECRET: z.preprocess(blank, z.string().min(32).refine((v) => !isExample("ORGROOT_SECRET", v))),
  ORGROOT_ADMIN_PASSWORD: z.preprocess(blank, z.string().min(12).refine((v) => !isExample("ORGROOT_ADMIN_PASSWORD", v))),
  ANTHROPIC_ADMIN_KEY: optional,
  OPENAI_ADMIN_KEY: optional,
  ORGROOT_COST_SYNC_HOURS: z.preprocess(blank, z.coerce.number().int().min(1).max(168).default(6)),
  // At least 7 days, the time after which a machine counts as not seen: shorter would delete scans still in use.
  ORGROOT_SCAN_RETENTION_DAYS: z.preprocess(blank, z.coerce.number().int().refine((n) => n === 0 || (n >= 7 && n <= 3650)).default(90)),
  ORGROOT_TRUST_PROXY: z.preprocess(blank, z.enum(["true", "false"]).default("false").transform((v) => v === "true")),
});

export type Env = z.infer<typeof schema>;

/** One startup problem, as shown on the configuration error page. Never holds a value. */
export interface Problem {
  code: Extract<ErrorCode, `ORG-CFG-${string}`>;
  /** Variable name, or the migration file for ORG-CFG-005. */
  subject: string;
  problem: string;
  fix: string;
}

/** Validate the environment. Problems name the variable and the rule it broke, never its value. */
export function parseEnv(src: Record<string, string | undefined>): { ok: true; env: Env } | { ok: false; problems: Problem[] } {
  const r = schema.safeParse(src);
  if (r.success) return { ok: true, env: r.data };
  const names = [...new Set(r.error.issues.map((i) => String(i.path[0])))].filter((n): n is EnvName => n in ENV_VARS);
  return {
    ok: false,
    problems: names.map((n) => {
      const missing = blank(src[n]) === undefined;
      if (!missing && (n === "DATABASE_URL" || n === "ORGROOT_SECRET" || n === "ORGROOT_ADMIN_PASSWORD") && isExample(n, src[n]!)) {
        const db = n === "DATABASE_URL";
        return { code: "ORG-CFG-002", subject: n, problem: db ? "Password is still the example value" : "Still the example value", fix: db ? "Set your own database password, the same one in DATABASE_URL and POSTGRES_PASSWORD" : ENV_VARS[n].fix };
      }
      return { code: missing ? "ORG-CFG-001" : "ORG-CFG-002", subject: n, problem: missing ? "Missing" : ENV_VARS[n].rule, fix: ENV_VARS[n].fix };
    }),
  };
}

/** Server-log text for a list of problems (names and rules only). */
export function describeProblems(problems: Problem[]): string {
  return [
    `Orgroot Server is not ready: ${problems.length} problem(s) found at startup. Values are not shown.`,
    ...problems.map((p) => `  ${p.code} ${p.subject}: ${p.problem}. Fix: ${p.fix}`),
  ].join("\n");
}

let cached: Env | undefined;

/** The validated environment. Throws if invalid; callers run only after startupProblems() is empty. */
export function env(): Env {
  if (!cached) {
    const r = parseEnv(process.env);
    if (!r.ok) throw new Error(describeProblems(r.problems));
    cached = r.env;
  }
  return cached;
}

/** Reason text for a failed connection. Built from the error code and host:port only; never credentials. */
export function connectionProblem(err: unknown, databaseUrl: string): string {
  const code = (err as { code?: string }).code ?? "";
  let at = "";
  try {
    const u = new URL(databaseUrl);
    at = ` at ${u.hostname}:${u.port || "5432"}`;
  } catch {
    // Unparseable URLs are caught by the schema; keep the message generic.
  }
  const reasons: Record<string, string> = {
    ECONNREFUSED: `connection refused${at}`,
    ENOTFOUND: `host not found${at}`,
    EAI_AGAIN: `host not found${at}`,
    ETIMEDOUT: `timed out${at}`,
    CONNECT_TIMEOUT: `timed out${at}`,
    "28P01": "user name or password rejected",
    "28000": "user not allowed to connect",
    "3D000": "database does not exist",
  };
  return `Can't connect: ${reasons[code] ?? `connection failed${at}`}`;
}

/** ORG-CFG-006, with the SQL for this server's own database user. */
async function reader(db: Sql): Promise<Problem> {
  const [me] = await db<{ name: string }[]>`select quote_ident(current_user) as name`;
  return {
    code: "ORG-CFG-006",
    subject: "DATABASE_URL",
    problem: "Database role orgroot_reader missing or not granted",
    fix: `As a database administrator, run CREATE ROLE orgroot_reader NOLOGIN; if it doesn't exist, then GRANT orgroot_reader TO ${me!.name};`,
  };
}

type Check = () => Promise<Problem[]>;

/**
 * Required checks, in order: environment, database reachable, ltree available, migrations applied, orgroot_reader usable.
 * Stops at the first failing stage, since later checks depend on it.
 */
export async function runStartupChecks(src: Record<string, string | undefined> = process.env): Promise<Problem[]> {
  const parsed = parseEnv(src);
  if (!parsed.ok) return parsed.problems;
  const { default: postgres } = await import("postgres");
  const { migrate } = await import("./db");
  const { asPerson } = await import("./brain");
  const db = postgres(parsed.env.DATABASE_URL, { max: 1, connect_timeout: 5, onnotice: () => {} });
  try {
    try {
      await db`select 1`;
    } catch (err) {
      return [{ code: "ORG-CFG-003", subject: "DATABASE_URL", problem: connectionProblem(err, parsed.env.DATABASE_URL), fix: "Check the host and port, and that Postgres is running" }];
    }
    const ltree = { code: "ORG-CFG-004", subject: "DATABASE_URL", problem: "ltree extension missing", fix: "Run CREATE EXTENSION ltree; as a database owner." } as const;
    const [avail] = await db`select exists(select 1 from pg_available_extensions where name = 'ltree') as ok`;
    if (!avail?.ok) return [ltree];
    try {
      await migrate(db);
    } catch (err) {
      const e = err as { code?: string; migration?: string };
      if (e.code === "OR006") return [await reader(db)]; // raised by 0004_brain.sql
      const denied = e.code === "42501";
      const [has] = await db`select exists(select 1 from pg_extension where extname = 'ltree') as ok`;
      if (denied && e.migration && !has?.ok) return [ltree]; // CREATE EXTENSION needs CREATE on the database
      return [
        {
          code: "ORG-CFG-005",
          subject: e.migration ?? "db/migrations",
          problem: `Migration failed${e.code ? ` (SQLSTATE ${e.code})` : ""}`,
          fix: denied ? "Use a role that owns the database, or grant it CREATE on schema public" : "Restore from backup or fix and restart",
        },
      ];
    }
    const [installed] = await db`select exists(select 1 from pg_extension where extname = 'ltree') as ok`;
    if (!installed?.ok) return [ltree];
    try {
      await asPerson("", (tx) => tx`select from cards limit 0`, db); // the role is not part of a backup, so a restore can lack it
    } catch {
      return [await reader(db)];
    }
    return [];
  } finally {
    await db.end({ timeout: 1 });
  }
}

const KEY = Symbol.for("orgroot.startup");
type Holder = { [KEY]?: Promise<Problem[]> };

/**
 * Startup problems, computed once per process and shared by instrumentation, layouts and API routes.
 * A required-check failure needs a restart after the fix, as the page says.
 */
export function startupProblems(check: Check = () => runStartupChecks()): Promise<Problem[]> {
  const g = globalThis as Holder;
  g[KEY] ??= check();
  return g[KEY];
}

/** Test hook: forget the cached result. */
export function resetStartupForTests(): void {
  delete (globalThis as Holder)[KEY];
  cached = undefined;
}
