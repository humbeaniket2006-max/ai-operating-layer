import { z } from "zod";
import { dbFailed, DB_MS, field, id, NO_STORE, readJson, refuse } from "../../../lib/api";
import { within } from "../../../lib/db";
import { env } from "../../../lib/env";
import { createMachine, MACHINE_NAME, revokeMachine, setTeam } from "../../../lib/tokens";

export const dynamic = "force-dynamic";

const createBody = z.strictObject({ name: z.string().trim().regex(MACHINE_NAME), teamId: id.nullable() });
const teamBody = z.strictObject({ id, teamId: id.nullable() });

/** POST /api/machines {name, teamId}: create a machine. The only response that ever holds its token. */
export async function POST(request: Request): Promise<Response> {
  const refused = await refuse(request);
  if (refused) return refused;
  const json = await readJson(request, 4096);
  if (json === undefined) return field(400, "Send a machine name and a team.");
  const body = createBody.safeParse(json);
  if (!body.success) return field(400, "Use 1 to 64 letters, digits, spaces, dots, dashes or underscores, starting with a letter or digit.");
  try {
    const made = await within(createMachine(body.data.name, body.data.teamId, env().ORGROOT_SECRET), DB_MS);
    if (!made) return field(409, "This machine already has a token. Revoke it first, or use another name.");
    return Response.json({ id: made.id, name: body.data.name, token: made.token }, { status: 201, headers: NO_STORE });
  } catch (err) {
    if ((err as { code?: string }).code === "23503") return field(400, "That team no longer exists. Reload the page.");
    return dbFailed("creating a machine token", err);
  }
}

/** PATCH /api/machines {id, teamId}: move a machine to another team, or to none. */
export async function PATCH(request: Request): Promise<Response> {
  const refused = await refuse(request);
  if (refused) return refused;
  const body = teamBody.safeParse(await readJson(request, 4096));
  if (!body.success) return field(400, "Send a machine and a team.");
  try {
    return (await within(setTeam(body.data.id, body.data.teamId), DB_MS)) ? new Response(null, { status: 204, headers: NO_STORE }) : field(404, "This machine no longer exists.");
  } catch (err) {
    if ((err as { code?: string }).code === "23503") return field(400, "That team no longer exists. Reload the page.");
    return dbFailed("changing a machine's team", err);
  }
}

/** DELETE /api/machines?id=N: revoke a machine's token. */
export async function DELETE(request: Request): Promise<Response> {
  const refused = await refuse(request);
  if (refused) return refused;
  const machine = id.safeParse(new URL(request.url).searchParams.get("id"));
  if (!machine.success) return field(400, "Unknown machine.");
  try {
    return (await within(revokeMachine(machine.data), DB_MS)) ? new Response(null, { status: 204, headers: NO_STORE }) : field(404, "This token is already revoked.");
  } catch (err) {
    return dbFailed("revoking a machine token", err);
  }
}
