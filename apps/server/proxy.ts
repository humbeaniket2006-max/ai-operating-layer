import { NextResponse, type NextRequest } from "next/server";
import { configErrorHtml } from "./app/config-error";
import { CATALOG } from "./lib/errors";
import { startupProblems } from "./lib/env";

const NO_STORE = { "cache-control": "no-store" };

/**
 * While a required startup check fails, no page or API handler runs. Pages get the configuration error
 * document with status 503, built here. No rewrite: Next.js normalizes loopback hosts (127.0.0.1, [::1])
 * to "localhost" in the rewrite URL, the origin then differs from the Host header, and the rewrite becomes
 * an external proxy to itself, which hangs when the server is bound to 127.0.0.1 only.
 * API routes get 503 JSON with the catalog code. /api/health keeps its own handler.
 */
export async function proxy(request: NextRequest): Promise<Response> {
  const problems = await startupProblems();
  if (!problems.length) return NextResponse.next();
  const { pathname } = request.nextUrl;
  if (pathname === "/api/health") return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    const code = problems[0]!.code;
    return Response.json(
      { code, message: `${CATALOG[code].title}. This server is not ready.`, fix: "Fix the variables listed on the configuration error page or in the server log, then restart." },
      { status: 503, headers: NO_STORE },
    );
  }
  return new Response(configErrorHtml(problems), { status: 503, headers: { ...NO_STORE, "content-type": "text/html; charset=utf-8" } });
}

export const config = { matcher: ["/((?!_next/|images/|icon\\.svg).*)"] };
