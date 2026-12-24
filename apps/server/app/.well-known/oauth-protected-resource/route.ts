import { NO_STORE } from "../../../lib/api";
import { issuer, resource, SCOPE } from "../../../lib/oauth";

export const dynamic = "force-dynamic";

/** RFC 9728: which server issues tokens for /mcp. */
export const GET = () => Response.json({ resource: resource(), authorization_servers: [issuer()], scopes_supported: [SCOPE] }, { headers: NO_STORE });
