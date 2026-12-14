import type { CheckContext, Hit, Server } from "../types.js";

export const id = "insecure-remote";

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function run(servers: Server[], _ctx: CheckContext): Hit[] {
  const hits: Hit[] = [];
  for (const server of servers) {
    if (!server.url) continue;
    // Parse like a client would: WHATWG URL reads "http:host" and "http:\\host" as http://host.
    let u: URL | undefined;
    try { u = new URL(server.url.trim()); } catch { /* handled below */ }
    if (u ? u.protocol !== "http:" || LOCAL.has(u.hostname) : !server.url.trim().toLowerCase().startsWith("http:")) continue;
    hits.push({ server, message: `Remote server uses plain http:// (${u?.hostname ?? "unparseable URL"}).` });
  }
  return hits;
}
