import { z } from "zod";
import { dbFailed, DB_MS, field, id, NO_STORE, readJson, refuse } from "../../../lib/api";
import { STATUS_NAMES, TEAM_PATH } from "../../../lib/brain-shared";
import { within } from "../../../lib/db";
import { createPerson, PERSON_NAME, updatePerson } from "../../../lib/people";

export const dynamic = "force-dynamic";

const place = { path: z.string().regex(TEAM_PATH), level: z.number().int().min(1).max(5) };
const createBody = z.strictObject({ name: z.string().trim().normalize("NFC").regex(PERSON_NAME), ...place });
const updateBody = z.strictObject({ id, ...place, status: z.enum(STATUS_NAMES) });

/** POST /api/people {name, path, level}: add a person. */
export async function POST(request: Request): Promise<Response> {
  const refused = await refuse(request);
  if (refused) return refused;
  const body = createBody.safeParse(await readJson(request, 4096));
  if (!body.success) return field(400, "Use a name of 1 to 80 letters, spaces or simple punctuation, starting with a letter.");
  try {
    return Response.json({ id: await within(createPerson(body.data), DB_MS) }, { status: 201, headers: NO_STORE });
  } catch (err) {
    if ((err as { code?: string }).code === "23503") return field(400, "That team no longer exists. Reload the page.");
    return dbFailed("adding a person", err);
  }
}

/** PATCH /api/people {id, path, level, status}: change a person. "exited" also revokes their tokens. */
export async function PATCH(request: Request): Promise<Response> {
  const refused = await refuse(request);
  if (refused) return refused;
  const body = updateBody.safeParse(await readJson(request, 4096));
  if (!body.success) return field(400, "Send a person, a team, a level and a status.");
  try {
    return (await within(updatePerson(body.data.id, body.data), DB_MS)) ? new Response(null, { status: 204, headers: NO_STORE }) : field(404, "This person no longer exists.");
  } catch (err) {
    if ((err as { code?: string }).code === "23503") return field(400, "That team no longer exists. Reload the page.");
    return dbFailed("changing a person", err);
  }
}
