import { NextResponse, type NextRequest } from "next/server";
import { configErrorHtml } from "./app/config-error";
import { CATALOG } from "./lib/errors";
import { env, startupProblems } from "./lib/env";
import { SESSION_COOKIE, verifySession } from "./lib/session";

const NO_STORE = { "cache-control": "no-store" };

/** Paths reachable without a session. /api/v1/* authenticates with machine tokens and /mcp with personal tokens instead; /oauth/* is how the Claude apps get theirs. */
const isPublic = (path: string) => path === "/login" || path === "/api/session" || path === "/api/health" || path === "/oauth/authorize" || path === "/oauth/confirm" || isMachine(path) || path.startsWith("/api/v1/");
/** Called by programs, not browsers, so their errors are JSON. */
const isMachine = (path: string) => path === "/mcp" || path === "/oauth/token" || path.startsWith("/.well-known/oauth-");

/**
 * Same-origin redirect. The Location must be absolute here: Next.js parses it with new URL() and no base
 * (a relative one fails with ERR_INVALID_URL and the request answers 500), then turns it back into a
 * relative Location because the host matches, so the browser keeps the host it used (127.0.0.1 included).
 */
const redirect = (request: NextRequest, path: string) =>
  new Response(null, { status: 307, headers: { location: new URL(path, request.nextUrl).href, ...NO_STORE } });

/**
 * Runs before every page and API route.
 * 1. While a required startup check fails, nothing else runs: pages get the configuration error document
 *    (503, built here; no rewrite, because Next.js normalizes loopback hosts such as 127.0.0.1 to
 *    "localhost" in a rewrite URL, the origin then differs from the Host header and the rewrite turns
 *    into an external proxy to itself, which hangs when the server is bound to 127.0.0.1 only).
 *    API routes get 503 JSON with the catalog code; /api/health keeps its own handler.
 * 2. Session guard: without a valid session, pages go to /login (with the ORG-AUTH-440 notice when the
 *    session expired) and API routes answer 401.
 */
export async function proxy(request: NextRequest): Promise<Response> {
  const { pathname } = request.nextUrl;
  const problems = await startupProblems();
  if (problems.length) {
    if (pathname === "/api/health") return NextResponse.next();
    if (pathname.startsWith("/api/") || isMachine(pathname)) {
      const code = problems[0]!.code;
      return Response.json(
        { code, message: `${CATALOG[code].title}. This server is not ready.`, fix: "Fix the variables listed on the configuration error page or in the server log, then restart." },
        { status: 503, headers: NO_STORE },
      );
    }
    return new Response(configErrorHtml(problems), { status: 503, headers: { ...NO_STORE, "content-type": "text/html; charset=utf-8" } });
  }

  const session = verifySession(request.cookies.get(SESSION_COOKIE)?.value, env().ORGROOT_SECRET);
  if (pathname === "/login" && session === "valid") return redirect(request, "/");
  if (isPublic(pathname) || session === "valid") return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    const e = CATALOG["ORG-AUTH-440"];
    return Response.json({ code: "ORG-AUTH-440", message: `${e.title}.`, fix: e.fix }, { status: 401, headers: NO_STORE });
  }
  return redirect(request, session === "expired" ? "/login?expired=1" : "/login");
}

export const config = { matcher: ["/((?!_next/|images/|fonts/|icon\\.svg).*)"] };
