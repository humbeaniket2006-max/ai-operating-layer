import { cookies } from "next/headers";
import { z } from "zod";
import { within } from "../../../lib/db";
import { env } from "../../../lib/env";
import { readLimited, sameOrigin } from "../../../lib/http";
import { errorResponse } from "../../../lib/ingest";
import { SESSION_COOKIE, verifySession } from "../../../lib/session";
import { createMachine, MACHINE_NAME, revokeMachine } from "../../../lib/tokens";

export const dynamic = "force-dynamic";

const DB_MS = 10_000;
const NO_STORE = { "cache-control": "no-store" };
const id = z.string().regex(/^[1-9]\d{0,17}$/);
const createBody = z.strictObject({ name: z.string().trim().regex(MACHINE_NAME), teamId: id.nullable() });
const field = (status: number, message: string) => Response.json({ message }, { status, headers: NO_STORE });

/** proxy.ts guards the session first; repeated here like the app layout, plus the cross-site check. */
async function refuse(request: Request): Promise<Response | undefined> {
  if (!sameOrigin(request, env().ORGROOT_PUBLIC_URL)) return field(403, "Cross-site request refused.");
  if (verifySession((await cookies()).get(SESSION_COOKIE)?.value, env().ORGROOT_SECRET) !== "valid") return errorResponse("ORG-AUTH-440");
}

const dbFailed = (what: string, err: unknown) => {
  console.error(`ORG-DB-503 ${what} failed (${(err as { code?: string }).code ?? (err as Error).name})`);
  return errorResponse("ORG-DB-503");
};

/** POST /api/machines {name, teamId}: create a machine. The only response that ever holds its token. */
export async function POST(request: Request): Promise<Response> {
  const refused = await refuse(request);
  if (refused) return refused;
  const raw = await readLimited(request, 4096);
  let json: unknown;
  try {
    json = JSON.parse(raw ?? "");
  } catch {
    return field(400, "Send a machine name and a team.");
  }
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
