import { commandName, packageOf } from "../normalize.js";
import type { CheckContext, Hit, Server } from "../types.js";

export const id = "duplicate-server";

/** Same URL, or same command + package (version ignored), or same command + args. */
function key(s: Server): string {
  if (s.url) return `url ${s.url.trim().toLowerCase()}`;
  const pkg = packageOf(s);
  return pkg ? `${pkg.runner} ${pkg.name}` : `${commandName(s.command)} ${JSON.stringify(s.args)}`;
}

export function run(servers: Server[], _ctx: CheckContext): Hit[] {
  const groups = new Map<string, Server[]>();
  for (const s of servers) {
    if (!s.url && !s.command) continue;
    const k = key(s);
    const g = groups.get(k);
    if (g) g.push(s);
    else groups.set(k, [s]);
  }
  const hits: Hit[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    // List at most 3 others: a config with thousands of copies must not build n*n strings.
    for (const server of group) {
      const others: string[] = [];
      for (const o of group) {
        if (o !== server) others.push(`${o.name} (${o.client})`);
        if (others.length === 3) break;
      }
      const more = group.length - 1 - others.length;
      hits.push({ server, message: `Same server is also registered as ${others.join(", ")}${more ? ` and ${more} more` : ""}.` });
    }
  }
  return hits;
}
