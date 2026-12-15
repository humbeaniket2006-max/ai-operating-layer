import { cookies } from "next/headers";
import { z } from "zod";
import { env } from "./env";
import { readLimited, sameOrigin } from "./http";
import { errorResponse } from "./ingest";
import { SESSION_COOKIE, verifySession } from "./session";

// Shared by the dashboard's own API routes (/api/machines, /api/settings).

export const DB_MS = 10_000;
export const NO_STORE = { "cache-control": "no-store" };
export const id = z.string().regex(/^[1-9]\d{0,17}$/);

/** An answer about the user's input, shown next to the form. */
export const field = (status: number, message: string) => Response.json({ message }, { status, headers: NO_STORE });

/** proxy.ts guards the session first; repeated here like the app layout, plus the cross-site check. */
export async function refuse(request: Request): Promise<Response | undefined> {
  if (!sameOrigin(request, env().ORGROOT_PUBLIC_URL)) return field(403, "Cross-site request refused.");
  if (verifySession((await cookies()).get(SESSION_COOKIE)?.value, env().ORGROOT_SECRET) !== "valid") return errorResponse("ORG-AUTH-440");
}

/** The JSON body; undefined when it is too long or not JSON. */
export async function readJson(request: Request, max: number): Promise<unknown> {
  try {
    return JSON.parse((await readLimited(request, max)) ?? "");
  } catch {
    return undefined;
  }
}

export const dbFailed = (what: string, err: unknown) => {
  console.error(`ORG-DB-503 ${what} failed (${(err as { code?: string }).code ?? (err as Error).name})`);
  return errorResponse("ORG-DB-503");
};
