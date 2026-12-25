import { z } from "zod";
import { dbFailed, DB_MS, field, id, NO_STORE, readJson, refuse } from "../../../lib/api";
import { LABEL_NAMES, MAX_BODY, MAX_TITLE, TEAM_PATH } from "../../../lib/brain-shared";
import { deleteCard, saveCard } from "../../../lib/cards";
import { within } from "../../../lib/db";
import { hasSecret } from "../../../lib/redact";

export const dynamic = "force-dynamic";

/** Left out: NUL, which Postgres can't hold, and Unicode tag characters, which spell out text that an AI tool reads and nobody sees. */
const UNSEEN = /[\0\u{E0000}-\u{E007F}]/gu;
const text = (max: number) => z.string().transform((s) => s.replace(UNSEEN, "").trim()).pipe(z.string().min(1).max(max));
const cardBody = z.strictObject({
  title: text(MAX_TITLE),
  body: text(MAX_BODY),
  path: z.string().regex(TEAM_PATH),
  label: z.enum(LABEL_NAMES),
  shared: z.array(z.string().regex(TEAM_PATH)).max(500),
  ownerId: id.nullable(),
  validUntil: z.iso.date().nullable(),
});

const MESSAGE: Record<string, string> = {
  title: `Use 1 to ${MAX_TITLE} characters.`,
  body: `Use 1 to ${MAX_BODY.toLocaleString("en")} characters.`,
  validUntil: "Use a date such as 2027-06-30, or leave it empty.",
};
/** An answer about one field, shown under it. */
const wrong = (name: string, message: string, status = 400) => Response.json({ message, field: name }, { status, headers: NO_STORE });

async function save(request: Request, cardId: string | null): Promise<Response> {
  const card = cardBody.safeParse(await readJson(request, 64 * 1024));
  if (!card.success) {
    const name = String(card.error.issues[0]?.path[0]);
    return MESSAGE[name] ? wrong(name, MESSAGE[name]) : field(400, "Send a complete card.");
  }
  for (const name of ["title", "body"] as const) if (hasSecret(card.data[name])) return wrong(name, "This text seems to hold a key or password. Remove it, then save again. Nothing was saved.", 422);
  try {
    const saved = await within(saveCard(cardId, card.data), DB_MS);
    return saved ? Response.json({ id: saved }, { status: cardId ? 200 : 201, headers: NO_STORE }) : field(404, "This card was deleted.");
  } catch (err) {
    if ((err as { code?: string }).code === "22008") return wrong("validUntil", MESSAGE.validUntil!); // a year Postgres doesn't have, such as 0000
    if ((err as { code?: string }).code === "23503") return field(400, "The chosen team or owner no longer exists. Reload the page.");
    return dbFailed("saving a card", err);
  }
}

/** POST /api/cards: create a card. */
export async function POST(request: Request): Promise<Response> {
  return (await refuse(request)) ?? save(request, null);
}

/** PUT /api/cards?id=N: replace a card. */
export async function PUT(request: Request): Promise<Response> {
  const refused = await refuse(request);
  if (refused) return refused;
  const card = id.safeParse(new URL(request.url).searchParams.get("id"));
  return card.success ? save(request, card.data) : field(400, "Unknown card.");
}

/** DELETE /api/cards?id=N */
export async function DELETE(request: Request): Promise<Response> {
  const refused = await refuse(request);
  if (refused) return refused;
  const card = id.safeParse(new URL(request.url).searchParams.get("id"));
  if (!card.success) return field(400, "Unknown card.");
  try {
    return (await within(deleteCard(card.data), DB_MS)) ? new Response(null, { status: 204, headers: NO_STORE }) : field(404, "This card was already deleted.");
  } catch (err) {
    return dbFailed("deleting a card", err);
  }
}
