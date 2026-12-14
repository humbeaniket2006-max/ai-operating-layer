import { packageOf } from "../normalize.js";
import type { CheckContext, Hit, Server } from "../types.js";

export const id = "typosquat";

const INVISIBLE = /[\u200b-\u200d\u2060\ufeff]/g;

/** Levenshtein distance, or 3 when it is certainly above 2. O(len) for long strings: lengths that differ by >2 exit early. */
export function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

const near = (x: string, list: string[]) => (list.includes(x) ? undefined : list.find((k) => distance(x, k) <= 2));

export function run(servers: Server[], ctx: CheckContext): Hit[] {
  const hits: Hit[] = [];
  for (const server of servers) {
    const pkg = packageOf(server)?.name.toLowerCase();
    const pkgMatch = pkg ? near(pkg, ctx.knownServers.packages) : undefined;
    // shortcut: names under 5 chars are skipped (git/time/fetch collide too easily); upgrade with a per-name allowlist.
    // Compare the name without invisible chars; flag them separately (medium) so one spoof is one finding.
    const visible = server.name.replace(INVISIBLE, "");
    const name = visible.toLowerCase();
    const nameMatch = name.length >= 5 ? near(name, ctx.knownServers.names) : undefined;
    if (visible !== server.name)
      hits.push({ server, severity: "medium", message: "Server name contains invisible zero-width characters, so it can display as a different name." });
    if (pkgMatch) hits.push({ server, message: `Package ${pkg} is one or two edits away from the known server ${pkgMatch}.` });
    else if (nameMatch) hits.push({ server, message: `Server name is one or two edits away from the known server ${nameMatch}.` });
  }
  return hits;
}
