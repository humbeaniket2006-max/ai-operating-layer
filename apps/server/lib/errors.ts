/**
 * The error catalog from design/errors.md. Every error the UI or API shows comes from here.
 * title = "What happened", fix = "Fix shown to the user", placement = "Where it shows".
 * impact = what the user is now seeing (errors.md rule 2).
 */
export type Placement = "full-page" | "global-banner" | "page-banner" | "panel" | "row" | "inline" | "login-alert" | "login-notice" | "tile" | "api";

export interface CatalogEntry {
  readonly code: string;
  readonly area: "Startup" | "Runtime" | "AI cost" | "Ingest" | "Auth" | "Brain" | "Any page";
  readonly title: string;
  readonly impact: string;
  readonly fix: string;
  readonly where: string;
  readonly placement: Placement;
  /** HTTP status when the error is returned by an API route. */
  readonly status: number;
}

const entries = [
  { code: "ORG-CFG-001", area: "Startup", title: "Required variable missing", impact: "The dashboard and ingest API are not running. No data was read or changed.", fix: "Add the variable named on the page to .env, then restart.", where: "Full page", placement: "full-page", status: 503 },
  { code: "ORG-CFG-002", area: "Startup", title: "Variable has an invalid value", impact: "The dashboard and ingest API are not running. No data was read or changed.", fix: "Shows the rule it broke, e.g. ORGROOT_SECRET under 32 bytes, password under 12 characters, ORGROOT_PUBLIC_URL not a URL.", where: "Full page", placement: "full-page", status: 503 },
  { code: "ORG-CFG-003", area: "Startup", title: "Database unreachable", impact: "The dashboard and ingest API are not running. No data was read or changed.", fix: "Check DATABASE_URL host, port and credentials, and that Postgres is running.", where: "Full page", placement: "full-page", status: 503 },
  { code: "ORG-CFG-004", area: "Startup", title: "ltree extension missing", impact: "The dashboard and ingest API are not running. No data was read or changed.", fix: "Run CREATE EXTENSION ltree; as a database owner.", where: "Full page", placement: "full-page", status: 503 },
  { code: "ORG-CFG-005", area: "Startup", title: "Migration failed", impact: "The dashboard and ingest API are not running. The failed migration was rolled back.", fix: "Names the migration file. Restore from backup or fix and restart.", where: "Full page", placement: "full-page", status: 503 },
  { code: "ORG-CFG-006", area: "Startup", title: "Database role orgroot_reader missing or not granted", impact: "The dashboard and ingest API are not running. No cards were read or changed.", fix: "Run CREATE ROLE orgroot_reader NOLOGIN; and GRANT orgroot_reader TO the user in DATABASE_URL; as a database administrator.", where: "Full page", placement: "full-page", status: 503 },
  { code: "ORG-DB-503", area: "Runtime", title: "Database connection lost", impact: "Nothing new is being saved.", fix: "Nothing new is saved. Retries every 10 seconds and clears itself.", where: "Global banner", placement: "global-banner", status: 503 },
  { code: "ORG-COST-401", area: "AI cost", title: "Provider key rejected", impact: "Cost from this provider stopped updating. Cached data is still shown.", fix: "Replace ANTHROPIC_ADMIN_KEY or OPENAI_ADMIN_KEY in .env and restart.", where: "Banner on AI cost + overview tile", placement: "page-banner", status: 502 },
  { code: "ORG-COST-403", area: "AI cost", title: "Key is not an admin key, or the organization cannot use the cost API", impact: "Cost from this provider is not available. Cached data is still shown.", fix: "Create an admin key in the provider console. Anthropic admin keys start sk-ant-admin01-.", where: "Banner on AI cost", placement: "page-banner", status: 502 },
  { code: "ORG-COST-429", area: "AI cost", title: "Provider rate limit reached", impact: "Showing cached data until the retry time.", fix: "Waits for the provider's Retry-After, shows the retry time, keeps cached data.", where: "Banner on AI cost, stale label on numbers", placement: "page-banner", status: 502 },
  { code: "ORG-COST-5XX", area: "AI cost", title: "Provider unavailable", impact: "Showing cached data until the provider answers.", fix: "Retries with backoff, shows the age of cached data.", where: "Banner on AI cost", placement: "page-banner", status: 502 },
  { code: "ORG-COST-STALE", area: "AI cost", title: "Cost data older than twice the sync interval", impact: "Cost numbers may be out of date.", fix: "Usually follows one of the codes above.", where: "Stale label on tiles", placement: "tile", status: 200 },
  { code: "ORG-INGEST-401", area: "Ingest", title: "Machine token unknown or revoked", impact: "Uploads from this machine are refused.", fix: "Create a new token for that machine.", where: "Row status on Machines + CLI message", placement: "row", status: 401 },
  { code: "ORG-INGEST-413", area: "Ingest", title: "Report larger than 256 KB", impact: "The report was rejected and not stored.", fix: "Usually a broken config file on that machine. Run orgroot doctor locally to see it.", where: "Row status + CLI message", placement: "row", status: 413 },
  { code: "ORG-INGEST-422", area: "Ingest", title: "Report contained an unmasked secret, rejected and not stored", impact: "The report was rejected and not stored.", fix: "Update Doctor on that machine; masking should have caught it. Report it as a bug.", where: "Row status + CLI message", placement: "row", status: 422 },
  { code: "ORG-INGEST-429", area: "Ingest", title: "Too many uploads from one machine (60 per hour)", impact: "Uploads from this machine are refused until the limit resets.", fix: "Wait for the time shown, or reduce how often the CLI runs.", where: "Row status + CLI message", placement: "row", status: 429 },
  { code: "ORG-INGEST-400", area: "Ingest", title: "Report format not recognised", impact: "The report was rejected and not stored.", fix: "Doctor and server versions differ. Update one of them.", where: "Row status + CLI message", placement: "row", status: 400 },
  { code: "ORG-MCP-400", area: "Brain", title: "Message not recognised", impact: "The request was refused.", fix: "Send one JSON-RPC message per request.", where: "Answer to the AI tool", placement: "api", status: 400 },
  { code: "ORG-MCP-401", area: "Brain", title: "Personal token unknown or revoked", impact: "No cards can be read with this token.", fix: "Ask your Orgroot admin for a new personal token.", where: "Answer to the AI tool", placement: "api", status: 401 },
  { code: "ORG-MCP-413", area: "Brain", title: "Message larger than 16 KB", impact: "The request was refused.", fix: "Send a shorter search.", where: "Answer to the AI tool", placement: "api", status: 413 },
  { code: "ORG-MCP-429", area: "Brain", title: "Too many requests with one personal token (60 per minute)", impact: "Requests with this token are refused until the limit resets.", fix: "Wait for the seconds in Retry-After, then try again.", where: "Answer to the AI tool", placement: "api", status: 429 },
  { code: "ORG-AUTH-401", area: "Auth", title: "Wrong admin password", impact: "You are not signed in.", fix: "Shows attempts left before the lock.", where: "Inline on the field", placement: "inline", status: 401 },
  { code: "ORG-AUTH-429", area: "Auth", title: "Too many sign-in attempts", impact: "Sign-in is refused from this address for 60 seconds.", fix: "Locked for 60 seconds from that address.", where: "Alert on login", placement: "login-alert", status: 429 },
  { code: "ORG-AUTH-440", area: "Auth", title: "Session expired", impact: "You were signed out.", fix: "Sign in again. Sessions last 12 hours.", where: "Login page notice", placement: "login-notice", status: 401 },
  { code: "ORG-UI-500", area: "Any page", title: "A panel failed to load", impact: "The rest of the page works.", fix: "Retry button and a request ID that matches the server log.", where: "Inside that panel only", placement: "panel", status: 500 },
] as const satisfies readonly CatalogEntry[];

export type ErrorCode = (typeof entries)[number]["code"];

export const CATALOG: Readonly<Record<ErrorCode, CatalogEntry>> = Object.fromEntries(entries.map((e) => [e.code, e])) as Record<ErrorCode, CatalogEntry>;

