import { dbFailed, DB_MS, field } from "../../../lib/api";
import { within } from "../../../lib/db";
import { env } from "../../../lib/env";
import { readLimited, sameOrigin } from "../../../lib/http";
import { callbackUrl, checkRequest, connect, PARAMS } from "../../../lib/oauth";

export const dynamic = "force-dynamic";

const seeOther = (location: string) => new Response(null, { status: 303, headers: { location, "cache-control": "no-store", "referrer-policy": "no-referrer" } });

/** POST /oauth/confirm: the Connect form. Everything is checked again; nothing from the page is trusted. */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request, env().ORGROOT_PUBLIC_URL)) return field(403, "Cross-site request refused.");
  const body = await readLimited(request, 16 * 1024);
  if (body === null) return field(413, "Request too large.");
  const form = new URLSearchParams(body);
  const params = Object.fromEntries(PARAMS.flatMap((k) => (form.has(k) ? [[k, form.get(k)!]] : [])));
  const back = `/oauth/authorize?${new URLSearchParams(params)}`; // never the token
  const checked = checkRequest(params);
  if (checked === "unknown") return seeOther(back);
  if ("redirect" in checked) return seeOther(checked.redirect);
  try {
    const code = await within(connect((form.get("token") ?? "").trim(), checked.clientId, checked.challenge), DB_MS);
    return seeOther(code ? callbackUrl({ code }, checked.state) : `${back}&refused=1`);
  } catch (err) {
    return dbFailed("connecting an app", err);
  }
}
