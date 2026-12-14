import { packageOf } from "../normalize.js";
import type { CheckContext, Hit, Server } from "../types.js";

export const id = "version-drift";

export function run(servers: Server[], _ctx: CheckContext): Hit[] {
  // Map, not an object: package names are config-controlled.
  const byPkg = new Map<string, { server: Server; version: string }[]>();
  for (const server of servers) {
    const pkg = packageOf(server);
    if (!pkg?.version || pkg.version === "latest") continue;
    const list = byPkg.get(pkg.name) ?? [];
    list.push({ server, version: pkg.version });
    byPkg.set(pkg.name, list);
  }
  const hits: Hit[] = [];
  for (const [name, list] of byPkg) {
    const versions = [...new Set(list.map((x) => x.version))];
    if (versions.length < 2) continue;
    // List at most 3 other versions: linear even with thousands of distinct versions.
    const head = versions.slice(0, 4);
    for (const { server, version } of list) {
      const others = head.filter((v) => v !== version).slice(0, 3);
      const more = versions.length - 1 - others.length;
      hits.push({ server, message: `${name}@${version} here, but other configs pin ${others.join(", ")}${more ? ` and ${more} more` : ""}.` });
    }
  }
  return hits;
}
