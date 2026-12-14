import { NextResponse, type NextRequest } from "next/server";
import { CATALOG } from "./lib/errors";
import { startupProblems } from "./lib/env";

/**
 * While a required startup check fails, no page or API handler runs: pages are rewritten to an
 * unmatched path so only the root layout's configuration error page renders (page code, and later
 * its queries, never execute). API routes answer 503 with the catalog code. Health keeps its own handler.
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
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
  // Clone nextUrl so the rewrite stays internal; a URL built from request.url can point at another
  // host name for this server (localhost vs 127.0.0.1), which Next.js would fetch as an external proxy.
  const target = request.nextUrl.clone();
  target.pathname = "/_not-ready";
  target.search = "";
  return NextResponse.rewrite(target);
}

export const config = { matcher: ["/((?!_next/|images/|icon\\.svg).*)"] };
