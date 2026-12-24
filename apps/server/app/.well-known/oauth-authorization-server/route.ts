import { NO_STORE } from "../../../lib/api";
import { issuer, SCOPE } from "../../../lib/oauth";

export const dynamic = "force-dynamic";

/** RFC 8414. Claude uses its own client ID only if both the "none" method and client ID documents are listed. */
export const GET = () =>
  Response.json(
    {
      issuer: issuer(),
      authorization_endpoint: `${issuer()}/oauth/authorize`,
      token_endpoint: `${issuer()}/oauth/token`,
      scopes_supported: [SCOPE, "offline_access"],
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      token_endpoint_auth_methods_supported: ["none"],
      code_challenge_methods_supported: ["S256"],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    },
    { headers: NO_STORE },
  );
