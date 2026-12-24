import { createHash, timingSafeEqual } from "node:crypto";
import type { TransactionSql } from "postgres";
import { sql, type Sql } from "./db";
import { env } from "./env";
import { secondsToWait } from "./mcp";
import { findPerson } from "./people";
import { hashToken, newToken } from "./tokens";

// OAuth for the Claude apps. The design, with the reasons and threats, is docs/security/brain-oauth.md.
// Spec: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
// Claude: https://claude.com/docs/connectors/building/authentication

export const SCOPE = "cards:read";
/** The one address a code is ever sent to. Pinned here, so no client document is downloaded. */
export const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const CLIENT_ID = /^https:\/\/claude\.ai\/[\w./-]{1,200}$/;
const PREFIX = { code: "orgr_ac_", access: "orgr_at_", refresh: "orgr_rt_" } as const;
type Kind = keyof typeof PREFIX;
const SECONDS: Record<Kind, number> = { code: 60, access: 3600, refresh: 30 * 86_400 };

/** The authorization server's name, and the MCP address its tokens are for. */
export const issuer = () => new URL(env().ORGROOT_PUBLIC_URL).origin;
export const resource = () => `${issuer()}/mcp`;
/** WWW-Authenticate of a 401 from /mcp: where a client finds the sign-in. */
export const challengeHeader = () => `Bearer resource_metadata="${issuer()}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"`;

export type Params = Record<string, string | string[] | undefined>;
export const PARAMS = ["client_id", "redirect_uri", "response_type", "code_challenge", "code_challenge_method", "state", "resource"] as const;

/** Back to Claude with a code or an error. */
export function callbackUrl(answer: Record<string, string>, state: string | undefined): string {
  const url = new URL(CALLBACK);
  for (const [k, v] of Object.entries({ ...answer, ...(state !== undefined && { state }), iss: issuer() })) url.searchParams.set(k, v);
  return url.href;
}

/**
 * Check an authorization request. "unknown": the client or its address is not Claude's, so the browser must
 * not be sent there. `redirect`: it is Claude, but the request is wrong; tell Claude.
 */
export function checkRequest(p: Params): "unknown" | { redirect: string } | { clientId: string; challenge: string; state: string | undefined } {
  const one = (k: (typeof PARAMS)[number]) => (typeof p[k] === "string" ? p[k] : undefined);
  const clientId = one("client_id") ?? "";
  if (!CLIENT_ID.test(clientId) || one("redirect_uri") !== CALLBACK) return "unknown";
  const state = one("state");
  const wrong = (error: string) => ({ redirect: callbackUrl({ error }, state) });
  if (one("response_type") !== "code") return wrong("unsupported_response_type");
  const challenge = one("code_challenge") ?? "";
  if (one("code_challenge_method") !== "S256" || !/^[\w-]{43}$/.test(challenge)) return wrong("invalid_request");
  if (!isThisServer(p.resource)) return wrong("invalid_target");
  return { clientId, challenge, state };
}

/** A missing `resource` is fine: this server issues tokens for its own /mcp only. */
const isThisServer = (r: string | string[] | null | undefined) => r === undefined || r === null || (typeof r === "string" && URL.canParse(r) && new URL(r).href === resource());

async function issue(tx: TransactionSql, kind: Kind, grantId: string, challenge: string | null = null): Promise<string> {
  const token = newToken(PREFIX[kind]);
  await tx`insert into oauth_secrets (hash, kind, grant_id, expires_at, challenge)
    values (${hashToken(token, env().ORGROOT_SECRET, "oauth")}, ${kind}, ${grantId}, now() + make_interval(secs => ${SECONDS[kind]}), ${challenge})`;
  return token;
}

/** Connect an app with a personal token. The code for Claude, or undefined when the token doesn't work. */
export async function connect(personalToken: string, clientId: string, challenge: string, db: Sql = sql()): Promise<string | undefined> {
  const person = await findPerson(personalToken, env().ORGROOT_SECRET, db);
  if (!person) return undefined;
  return db.begin(async (tx) => {
    const [grant] = await tx<{ id: string }[]>`insert into oauth_grants (personal_token_id, client_id) values (${person.tokenId}, ${clientId}) returning id`;
    return issue(tx, "code", grant!.id, challenge);
  });
}

type Tokens = { access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; scope: string };
type TokenError = "invalid_request" | "invalid_grant" | "invalid_target" | "unsupported_grant_type" | "slow_down";

/** POST /oauth/token: a code or a refresh token for new tokens. */
export async function exchange(form: URLSearchParams, db: Sql = sql()): Promise<Tokens | TokenError> {
  const grantType = form.get("grant_type");
  if (grantType !== "authorization_code" && grantType !== "refresh_token") return "unsupported_grant_type";
  const kind = grantType === "refresh_token" ? "refresh" : "code";
  const secret = form.get(kind === "code" ? "code" : "refresh_token");
  if (!secret) return "invalid_request";
  if (!isThisServer(form.get("resource"))) return "invalid_target";
  return db.begin(async (tx) => {
    const hash = hashToken(secret, env().ORGROOT_SECRET, "oauth");
    // One use of a connection at a time, so a parallel second use sees the first. Locking only the code or token
    // let a refresh and the replay of an older token deadlock, and Postgres could then undo the revocation.
    await tx`select from oauth_grants where id = (select grant_id from oauth_secrets where hash = ${hash}) for update`;
    const [s] = await tx<{ grant_id: string; token_id: string; client_id: string; challenge: string | null; used: boolean; ok: boolean }[]>`
      select s.grant_id, t.id as token_id, g.client_id, s.challenge, s.used_at is not null as used,
        s.expires_at > now() and t.revoked_at is null and p.status <> 'exited' as ok
      from oauth_secrets s join oauth_grants g on g.id = s.grant_id
        join personal_tokens t on t.id = g.personal_token_id join people p on p.id = t.person_id
      where s.hash = ${hash} and s.kind = ${kind}`;
    if (!s) return "invalid_grant";
    if (s.used) {
      // Used twice: one of the two users is not Claude. Nobody keeps access.
      await tx`delete from oauth_grants where id = ${s.grant_id}`;
      return "invalid_grant";
    }
    // Used tokens are kept until they expire, to notice a second use, so a loop would fill the table.
    if (secondsToWait(`oauth:${s.token_id}`)) return "slow_down";
    await tx`update oauth_secrets set used_at = now() where hash = ${hash}`; // spent even if a check below fails
    if (!s.ok || form.get("client_id") !== s.client_id) return "invalid_grant";
    if (kind === "code" && (form.get("redirect_uri") !== CALLBACK || !verifies(form.get("code_verifier"), s.challenge!))) return "invalid_grant";
    return {
      access_token: await issue(tx, "access", s.grant_id),
      token_type: "Bearer",
      expires_in: SECONDS.access,
      refresh_token: await issue(tx, "refresh", s.grant_id),
      scope: SCOPE,
    };
  });
}

function verifies(verifier: string | null, challenge: string): boolean {
  return /^[\w.~-]{43,128}$/.test(verifier ?? "") && timingSafeEqual(createHash("sha256").update(verifier!).digest(), Buffer.from(challenge, "base64url"));
}

/** Who is calling /mcp: a personal token, or the access token of a connected app. */
export async function findCaller(token: string | undefined, db: Sql = sql()): Promise<{ tokenId: string; personId: string } | undefined> {
  if (!token?.startsWith(PREFIX.access)) return findPerson(token, env().ORGROOT_SECRET, db);
  const [row] = await db<{ tokenId: string; personId: string }[]>`
    select t.id as "tokenId", p.id as "personId"
    from oauth_secrets s join oauth_grants g on g.id = s.grant_id
      join personal_tokens t on t.id = g.personal_token_id join people p on p.id = t.person_id
    where s.hash = ${hashToken(token, env().ORGROOT_SECRET, "oauth")} and s.kind = 'access' and s.expires_at > now()
      and t.revoked_at is null and p.status <> 'exited'`;
  return row;
}

/** Delete expired codes and tokens, then connections that have none left. */
export async function pruneOauth(db: Sql = sql()): Promise<void> {
  await db`delete from oauth_secrets where expires_at < now()`;
  await db`delete from oauth_grants g where not exists (select from oauth_secrets s where s.grant_id = g.id)`;
}
