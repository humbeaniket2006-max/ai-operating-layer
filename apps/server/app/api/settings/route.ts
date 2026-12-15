import { z } from "zod";
import { dbFailed, DB_MS, field, id, NO_STORE, readJson, refuse } from "../../../lib/api";
import { within } from "../../../lib/db";
import { createTeam, saveMapping, TEAM_NAME } from "../../../lib/teams";

export const dynamic = "force-dynamic";

// Teams and the mapping only. Strict: a key or a setting can't be sent here, those come from .env.
const teamBody = z.strictObject({ name: z.string().trim().normalize("NFC").regex(TEAM_NAME) });
const mappingBody = z.strictObject({
  mapping: z.array(z.strictObject({ provider: z.enum(["anthropic", "openai"]), sourceId: z.string().min(1).max(200), teamId: id.nullable() })).min(1).max(1000),
});

/** POST /api/settings {name}: create a team. */
export async function POST(request: Request): Promise<Response> {
  const refused = await refuse(request);
  if (refused) return refused;
  const body = teamBody.safeParse(await readJson(request, 4096));
  if (!body.success) return field(400, "Use 1 to 64 letters, digits, spaces or simple punctuation, starting with a letter or digit.");
  try {
    const made = await within(createTeam(body.data.name), DB_MS);
    return made ? Response.json({ ...made, name: body.data.name }, { status: 201, headers: NO_STORE }) : field(409, "A team with this name already exists.");
  } catch (err) {
    return dbFailed("creating a team", err);
  }
}

/** PUT /api/settings {mapping}: assign provider workspaces and projects to teams. */
export async function PUT(request: Request): Promise<Response> {
  const refused = await refuse(request);
  if (refused) return refused;
  const body = mappingBody.safeParse(await readJson(request, 256 * 1024));
  if (!body.success) return field(400, "Send the workspaces and projects to assign.");
  try {
    await within(saveMapping(body.data.mapping), DB_MS); // a source that is gone since the page loaded is skipped
    return new Response(null, { status: 204, headers: NO_STORE });
  } catch (err) {
    if ((err as { code?: string }).code === "23503") return field(400, "A chosen team no longer exists. Reload the page.");
    return dbFailed("saving the mapping", err);
  }
}
