import { env } from "../../../lib/env";
import { readLimited, sameOrigin } from "../../../lib/http";
import { clientIp, loginLimiter, passwordMatches, sessionCookie, signSession } from "../../../lib/session";

export const dynamic = "force-dynamic";

const MAX_BODY = 4096; // a password form; anything bigger is not a sign-in

/** 303 to a same-origin path. A relative Location keeps whatever host the browser used. */
const seeOther = (location: string, cookie?: string) =>
  new Response(null, { status: 303, headers: { location, "cache-control": "no-store", ...(cookie ? { "set-cookie": cookie } : {}) } });

function serialize(value: string, maxAge: number): string {
  const c = sessionCookie(env().ORGROOT_PUBLIC_URL);
  return [`${c.name}=${value}`, `Path=${c.path}`, `Max-Age=${maxAge}`, "HttpOnly", "SameSite=Strict", ...(c.secure ? ["Secure"] : [])].join("; ");
}

/**
 * POST /api/session: sign in (form field "password") or sign out (intent=logout).
 * Results go back to /login as query flags; the password is never echoed or logged.
 */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request, env().ORGROOT_PUBLIC_URL)) return new Response("Cross-site request refused.", { status: 403 });
  const body = await readLimited(request, MAX_BODY);
  if (body === null) return new Response("Request too large.", { status: 413 });
  const form = new URLSearchParams(body); // the login and sign-out forms post application/x-www-form-urlencoded
  if (form.get("intent") === "logout") return seeOther("/login", serialize("", 0));

  const limiter = loginLimiter();
  const ip = clientIp(request.headers);
  if (limiter.check(ip).locked) return seeOther("/login?locked=1");

  const password = form.get("password");
  const { ORGROOT_ADMIN_PASSWORD, ORGROOT_SECRET } = env();
  if (password !== null && passwordMatches(password, ORGROOT_ADMIN_PASSWORD, ORGROOT_SECRET)) {
    limiter.succeed(ip);
    return seeOther("/", serialize(signSession(ORGROOT_SECRET), sessionCookie(env().ORGROOT_PUBLIC_URL).maxAge));
  }
  const after = limiter.fail(ip);
  return seeOther(after.locked ? "/login?locked=1" : `/login?error=1&left=${after.left}`);
}
