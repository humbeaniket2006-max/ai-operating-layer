import { z } from "zod";
import { dbFailed, DB_MS, field, id, NO_STORE, readJson, refuse } from "../../../../lib/api";
import { within } from "../../../../lib/db";
import { env } from "../../../../lib/env";
import { createPersonalToken, revokePersonalToken } from "../../../../lib/people";

export const dynamic = "force-dynamic";

/** POST /api/people/tokens {personId}: create a personal token. The only response that ever holds it. */
export async function POST(request: Request): Promise<Response> {
  const refused = await refuse(request);
  if (refused) return refused;
  const body = z.strictObject({ personId: id }).safeParse(await readJson(request, 4096));
  if (!body.success) return field(400, "Unknown person.");
  try {
    const made = await within(createPersonalToken(body.data.personId, env().ORGROOT_SECRET), DB_MS);
    return made ? Response.json(made, { status: 201, headers: NO_STORE }) : field(409, "This person has exited or no longer exists.");
  } catch (err) {
    return dbFailed("creating a personal token", err);
  }
}

/** DELETE /api/people/tokens?id=N: revoke a personal token. */
export async function DELETE(request: Request): Promise<Response> {
  const refused = await refuse(request);
  if (refused) return refused;
  const token = id.safeParse(new URL(request.url).searchParams.get("id"));
  if (!token.success) return field(400, "Unknown token.");
  try {
    return (await within(revokePersonalToken(token.data), DB_MS)) ? new Response(null, { status: 204, headers: NO_STORE }) : field(404, "This token is already revoked.");
  } catch (err) {
    return dbFailed("revoking a personal token", err);
  }
}
