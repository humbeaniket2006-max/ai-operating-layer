import { commandName, loadedTogether, packageOf } from "../normalize.js";
import type { CheckContext, Hit, Server } from "../types.js";

export const id = "duplicate-server";

/** Same URL, or same command + package (version ignored), or same command + args. */
function key(s: Server): string {
  if (s.url) return `url ${s.url.trim().toLowerCase()}`;
  const pkg = packageOf(s);
  return pkg ? `${pkg.runner} ${pkg.name}` : `${commandName(s.command)} ${JSON.stringify(s.args)}`;
}

export function run(servers: Server[], _ctx: CheckContext): Hit[] {
  const groups = new Map<string, { server: Server }[]>();
  for (const server of servers) {
    if (!server.url && !server.command) continue;
    const k = key(server);
    const g = groups.get(k);
    if (g) g.push({ server });
    else groups.set(k, [{ server }]);
  }
  const hits: Hit[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    // Only copies loaded together (same client, global + one project) count as duplicates.
    for (const [{ server }, others] of loadedTogether(group)) {
      const names = others.slice(0, 3).map((o) => `${o.server.name} (${o.server.client})`);
      hits.push({ server, message: `Same server is also registered as ${names.join(", ")}${others.length > 3 ? " and more" : ""}.` });
    }
  }
  return hits;
}
