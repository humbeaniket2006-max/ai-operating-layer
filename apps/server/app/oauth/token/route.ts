import { NO_STORE } from "../../../lib/api";
import { within } from "../../../lib/db";
import { readLimited } from "../../../lib/http";
import { exchange } from "../../../lib/oauth";

export const dynamic = "force-dynamic";

const DB_MS = 8_000; // Claude waits 10 seconds
const refuse = (error: string, status = 400) => Response.json({ error }, { status, headers: NO_STORE });

/** POST /oauth/token (form-encoded): a code or a refresh token for new tokens. Errors as in RFC 6749. */
export async function POST(request: Request): Promise<Response> {
  const body = await readLimited(request, 4096);
  if (body === null) return refuse("invalid_request", 413);
  try {
    const result = await within(exchange(new URLSearchParams(body)), DB_MS);
    return typeof result === "string" ? refuse(result, result === "slow_down" ? 429 : 400) : Response.json(result, { headers: NO_STORE });
  } catch (err) {
    console.error(`ORG-DB-503 POST /oauth/token failed (${(err as { code?: string }).code ?? (err as Error).name})`);
    return refuse("server_error", 503);
  }
}
