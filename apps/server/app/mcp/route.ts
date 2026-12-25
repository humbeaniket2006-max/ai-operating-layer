import { dbFailed, DB_MS, field } from "../../lib/api";
import { within } from "../../lib/db";
import { env } from "../../lib/env";
import { readLimited, sameOrigin } from "../../lib/http";
import { errorResponse } from "../../lib/ingest";
import { MAX_BODY, secondsToWait, serveMcp } from "../../lib/mcp";
import { challengeHeader, findCaller } from "../../lib/oauth";

export const dynamic = "force-dynamic";

/** POST /mcp: one MCP message, authenticated with a personal token or a connected app's access token (Authorization: Bearer ...). */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request, env().ORGROOT_PUBLIC_URL)) return field(403, "Cross-site request refused.");
  const token = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  let person;
  try {
    person = await within(findCaller(token), DB_MS);
  } catch (err) {
    return dbFailed("POST /mcp", err);
  }
  if (!person) return errorResponse("ORG-MCP-401", { headers: { "www-authenticate": challengeHeader() } });
  const wait = secondsToWait(person.tokenId);
  if (wait) return errorResponse("ORG-MCP-429", { headers: { "retry-after": String(wait) } });
  const body = await readLimited(request, MAX_BODY);
  if (body === null) return errorResponse("ORG-MCP-413");
  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return errorResponse("ORG-MCP-400");
  }
  // The SDK still accepts the batches of an old protocol version, which would get around the limit above.
  if (Array.isArray(message)) return errorResponse("ORG-MCP-400");
  return serveMcp(request, message, person.personId);
}
